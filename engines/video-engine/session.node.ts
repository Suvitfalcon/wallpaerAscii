import { spawn, type ChildProcessByStdio } from 'node:child_process';
import { EventEmitter } from 'node:events';
import type { Readable } from 'node:stream';
import type { GridLayout } from '../../shared/types/render';
import { buildDecodeArgs } from './ffmpeg-args';

export interface SessionOptions {
  ffmpegPath: string;
  filePath: string;
  isImage: boolean;
  fps: number;
  grid: GridLayout;
  /** Maximum decoded frames waiting to be shown. */
  queueSize?: number;
  hwaccel?: boolean;
  startPaused?: boolean;
}

export interface SessionStats {
  queued: number;
  produced: number;
  delivered: number;
  poolSize: number;
}

/**
 * Decodes one media file with FFmpeg and releases frames at the video's real frame rate.
 *
 * Memory is bounded: decoded frames wait in a queue of at most `queueSize` buffers drawn from a
 * reusable pool, and ffmpeg's stdout is paused whenever the queue is full so it can never run ahead.
 *
 * Events: 'frame' (index, ptsMs, data) - `data` is only valid during the callback.
 *         'error' (message), 'warn' (message), 'idle' (single-frame image delivered).
 */
export class VideoSession extends EventEmitter {
  private child: ChildProcessByStdio<null, Readable, Readable> | null = null;
  private readonly frameSize: number;
  private readonly frameMs: number;
  private readonly maxQueue: number;
  private queue: Buffer[] = [];
  private pool: Buffer[] = [];
  private poolCreated = 0;
  private current: Buffer;
  private fill = 0;
  private timer: NodeJS.Timeout | null = null;
  private paused: boolean;
  private stopped = false;
  private baseTime = 0;
  private produced = 0;
  private delivered = 0;
  private stderrText = '';
  private hwaccel: boolean;

  constructor(private readonly opts: SessionOptions) {
    super();
    this.frameSize = opts.grid.cols * opts.grid.rows * 3;
    this.frameMs = 1000 / Math.max(1, opts.fps);
    this.maxQueue = Math.max(2, opts.queueSize ?? 6);
    this.paused = opts.startPaused ?? false;
    this.hwaccel = opts.hwaccel ?? true;
    this.current = this.acquire();
  }

  get stats(): SessionStats {
    return { queued: this.queue.length, produced: this.produced, delivered: this.delivered, poolSize: this.poolCreated };
  }

  start(): void {
    if (this.child || this.stopped) return;
    this.stderrText = '';
    const args = buildDecodeArgs({
      filePath: this.opts.filePath,
      isImage: this.opts.isImage,
      fps: this.opts.fps,
      grid: this.opts.grid,
      hwaccel: this.hwaccel
    });
    const child = spawn(this.opts.ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    this.child = child;
    child.stdout.on('data', (chunk: Buffer) => this.onData(chunk));
    child.stderr.on('data', (d: Buffer) => {
      if (this.stderrText.length < 4000) this.stderrText += d.toString();
    });
    child.on('error', (err) => this.fail(`Could not start FFmpeg: ${err.message}`));
    child.on('close', (code) => {
      if (this.child !== child) return;
      this.child = null;
      if (this.stopped) return;
      if (this.opts.isImage && this.produced > 0) return;
      if (this.produced === 0 && this.hwaccel && !this.opts.isImage) {
        this.emit('warn', 'Hardware decoding failed, retrying with software decoding');
        this.hwaccel = false;
        this.start();
        return;
      }
      if (code !== 0) this.fail(this.stderrText.trim().split('\n').slice(-3).join(' ') || `FFmpeg exited with code ${code}`);
    });
    if (this.paused) child.stdout.pause();
  }

  pause(): void {
    if (this.paused || this.stopped) return;
    this.paused = true;
    this.clearTimer();
    this.child?.stdout.pause();
  }

  resume(): void {
    if (!this.paused || this.stopped) return;
    this.paused = false;
    this.baseTime = performance.now() - this.delivered * this.frameMs;
    this.child?.stdout.resume();
    this.schedule();
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.clearTimer();
    this.queue = [];
    const child = this.child;
    this.child = null;
    if (child) {
      child.stdout.removeAllListeners('data');
      child.kill('SIGKILL');
    }
    this.removeAllListeners();
  }

  private acquire(): Buffer {
    const b = this.pool.pop();
    if (b) return b;
    this.poolCreated++;
    return Buffer.allocUnsafe(this.frameSize);
  }

  private onData(chunk: Buffer): void {
    let off = 0;
    while (off < chunk.length) {
      const n = Math.min(this.frameSize - this.fill, chunk.length - off);
      chunk.copy(this.current, this.fill, off, off + n);
      this.fill += n;
      off += n;
      if (this.fill === this.frameSize) {
        this.queue.push(this.current);
        this.produced++;
        this.current = this.acquire();
        this.fill = 0;
      }
    }
    if (this.queue.length >= this.maxQueue) this.child?.stdout.pause();
    this.schedule();
  }

  private schedule(): void {
    if (this.timer || this.paused || this.stopped || this.queue.length === 0) return;
    const now = performance.now();
    if (this.delivered === 0 && this.baseTime === 0) this.baseTime = now;
    // Single images are shown immediately.
    const due = this.opts.isImage ? now : this.baseTime + this.delivered * this.frameMs;
    if (now - due > this.frameMs * 3) this.baseTime = now - this.delivered * this.frameMs; // re-anchor after a stall
    const delay = Math.max(0, due - now);
    this.timer = setTimeout(() => {
      this.timer = null;
      const frame = this.queue.shift();
      if (!frame || this.stopped) return;
      const index = this.delivered++;
      try {
        this.emit('frame', index, Math.round(index * this.frameMs), frame);
      } finally {
        this.pool.push(frame);
      }
      if (this.opts.isImage) {
        this.emit('idle');
        return;
      }
      if (this.queue.length <= Math.floor(this.maxQueue / 2) && !this.paused) this.child?.stdout.resume();
      this.schedule();
    }, delay);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private fail(message: string): void {
    if (this.stopped) return;
    this.emit('error', message);
  }
}
