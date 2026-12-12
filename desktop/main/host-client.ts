import { spawn, type ChildProcessByStdio } from 'node:child_process';
import { EventEmitter } from 'node:events';
import type { Readable, Writable } from 'node:stream';

export type HostMessage = Record<string, unknown>;

interface Pending {
  resolve: (m: HostMessage) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * Talks to the native wallpaper host over line-delimited JSON on stdin/stdout.
 * Events: 'event' (message with an "event" field), 'exit' (code).
 */
export class HostClient extends EventEmitter {
  private child: ChildProcessByStdio<Writable, Readable, Readable> | null = null;
  private buffer = '';
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  ready: HostMessage | null = null;

  constructor(private readonly command: string, private readonly args: string[] = []) {
    super();
  }

  get running(): boolean {
    return this.child !== null;
  }

  /** Spawns the host and resolves with its 'ready' event. */
  start(timeoutMs = 8000): Promise<HostMessage> {
    if (this.child && this.ready) return Promise.resolve(this.ready);
    return new Promise((resolve, reject) => {
      const child = spawn(this.command, this.args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      this.child = child;
      this.ready = null;
      this.buffer = '';
      const timer = setTimeout(() => {
        cleanup();
        this.stop();
        reject(new Error('The wallpaper host did not start in time'));
      }, timeoutMs);
      const onEvent = (m: HostMessage) => {
        if (m.event === 'ready') {
          cleanup();
          this.ready = m;
          resolve(m);
        }
      };
      const onExit = () => {
        cleanup();
        reject(new Error('The wallpaper host exited before it was ready'));
      };
      const cleanup = () => {
        clearTimeout(timer);
        this.off('event', onEvent);
        this.off('exit', onExit);
      };
      this.on('event', onEvent);
      this.on('exit', onExit);

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => this.onData(chunk));
      child.stderr.on('data', (d: Buffer) => console.warn('[host]', d.toString().trim()));
      child.stdin.on('error', () => undefined);
      child.on('error', (err) => {
        cleanup();
        this.child = null;
        reject(err);
      });
      child.on('close', (code) => {
        if (this.child === child) this.child = null;
        this.ready = null;
        for (const [id, p] of this.pending) {
          clearTimeout(p.timer);
          p.reject(new Error('The wallpaper host stopped'));
          this.pending.delete(id);
        }
        this.emit('exit', code);
      });
    });
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    let nl: number;
    while ((nl = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, nl).trim();
      this.buffer = this.buffer.slice(nl + 1);
      if (!line) continue;
      let msg: HostMessage;
      try {
        msg = JSON.parse(line) as HostMessage;
      } catch {
        console.warn('[host] unparsable line', line.slice(0, 200));
        continue;
      }
      if (typeof msg.id === 'number' && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id)!;
        this.pending.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.ok === false) p.reject(new Error(typeof msg.error === 'string' ? msg.error : 'Host command failed'));
        else p.resolve(msg);
      } else if (typeof msg.event === 'string') {
        this.emit('event', msg);
      }
    }
  }

  request(cmd: string, payload: HostMessage = {}, timeoutMs = 6000): Promise<HostMessage> {
    const child = this.child;
    if (!child) return Promise.reject(new Error('The wallpaper host is not running'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Host command "${cmd}" timed out`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      child.stdin.write(`${JSON.stringify({ cmd, id, ...payload })}\n`, (err) => {
        if (err) {
          clearTimeout(timer);
          this.pending.delete(id);
          reject(err);
        }
      });
    });
  }

  /** Asks the host to detach everything and exit; kills it if it does not. */
  async stop(): Promise<void> {
    const child = this.child;
    if (!child) return;
    await new Promise<void>((resolve) => {
      const kill = setTimeout(() => {
        child.kill();
        resolve();
      }, 2000);
      child.once('close', () => {
        clearTimeout(kill);
        resolve();
      });
      try {
        child.stdin.write('{"cmd":"quit"}\n');
        child.stdin.end();
      } catch {
        child.kill();
      }
    });
  }
}
