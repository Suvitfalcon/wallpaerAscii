import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildDecodeArgs } from '../engines/video-engine/ffmpeg-args';
import { mediaTypeForExt, parseProbe } from '../engines/video-engine/probe';
import { VideoSession } from '../engines/video-engine/session.node';
import { probeFile, resolveFfmpegPath } from '../engines/video-engine/ffmpeg.node';
import { validateStreamRequest } from '../desktop/main/video-service';

const grid = { cols: 32, rows: 18, contentCols: 32, contentRows: 18, padX: 0, padY: 0, cropX: 0, cropY: 0 };
let dir = '';
let ffmpeg = '';
let video = '';
let image = '';

beforeAll(() => {
  ffmpeg = resolveFfmpegPath();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'al-video-'));
  video = path.join(dir, 't.mp4');
  image = path.join(dir, 't.png');
  execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10:duration=1', '-pix_fmt', 'yuv420p', video]);
  execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=white:size=64x64:duration=0.1', '-frames:v', '1', image]);
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('probe', () => {
  it('parses dimensions, fps, duration and codec from ffmpeg output', () => {
    const info = parseProbe(`  Duration: 00:00:12.50, start: 0.000000, bitrate: 1000 kb/s
    Stream #0:0: Video: h264 (High), yuv420p, 1920x1080 [SAR 1:1 DAR 16:9], 30 fps, 30 tbr`);
    expect(info).toMatchObject({ width: 1920, height: 1080, fps: 30, durationSec: 12.5, codec: 'h264' });
    expect(info!.aspect).toBeCloseTo(16 / 9, 3);
  });
  it('returns null for text with no video stream', () => {
    expect(parseProbe('Stream #0:0: Audio: aac')).toBeNull();
  });
  it('classifies extensions', () => {
    expect(mediaTypeForExt('.MP4')).toBe('video');
    expect(mediaTypeForExt('.png')).toBe('image');
    expect(mediaTypeForExt('.exe')).toBeNull();
  });
  it('probes a real file', async () => {
    const info = await probeFile(ffmpeg, video);
    expect(info.width).toBe(160);
    expect(info.height).toBe(90);
    expect(Math.round(info.fps)).toBe(10);
  });
});

describe('ffmpeg args', () => {
  it('loops forever for video, outputs raw rgb24 and never writes a file', () => {
    const a = buildDecodeArgs({ filePath: 'x.mp4', isImage: false, fps: 30, grid, hwaccel: false });
    expect(a).toContain('-stream_loop');
    expect(a.join(' ')).toContain('rgb24');
    expect(a[a.length - 1]).toBe('pipe:1');
  });
  it('does not loop images', () => {
    expect(buildDecodeArgs({ filePath: 'x.png', isImage: true, fps: 30, grid, hwaccel: false })).not.toContain('-stream_loop');
  });
  it('adds hwaccel only when asked', () => {
    expect(buildDecodeArgs({ filePath: 'x.mp4', isImage: false, fps: 30, grid, hwaccel: true })).toContain('-hwaccel');
    expect(buildDecodeArgs({ filePath: 'x.mp4', isImage: false, fps: 30, grid, hwaccel: false })).not.toContain('-hwaccel');
  });
});

describe('VideoSession (real ffmpeg)', () => {
  const frameBytes = grid.cols * grid.rows * 3;

  it('delivers frames of exactly cols*rows*3 bytes, looping past the end of the file', async () => {
    const s = new VideoSession({ ffmpegPath: ffmpeg, filePath: video, isImage: false, fps: 30, grid, hwaccel: false });
    const sizes: number[] = [];
    await new Promise<void>((resolve, reject) => {
      s.on('frame', (_i: number, _pts: number, data: Buffer) => { sizes.push(data.length); if (sizes.length >= 25) resolve(); });
      s.on('error', reject);
      s.start();
      setTimeout(() => reject(new Error('timeout')), 15000);
    });
    s.stop();
    expect(sizes.every((n) => n === frameBytes)).toBe(true);
    expect(sizes.length).toBeGreaterThanOrEqual(25); // the clip is only 10 frames long: it must have looped
  }, 20000);

  it('keeps its queue bounded while paused and resumes', async () => {
    const s = new VideoSession({ ffmpegPath: ffmpeg, filePath: video, isImage: false, fps: 30, grid, hwaccel: false, queueSize: 4, startPaused: true });
    s.on('error', () => undefined);
    s.start();
    await new Promise((r) => setTimeout(r, 1200));
    expect(s.stats.queued).toBeLessThanOrEqual(4);
    expect(s.stats.poolSize).toBeLessThanOrEqual(8);
    let got = 0;
    s.on('frame', () => got++);
    expect(got).toBe(0);
    s.resume();
    await new Promise((r) => setTimeout(r, 600));
    s.stop();
    expect(got).toBeGreaterThan(3);
  }, 10000);

  it('paces frames at roughly the requested fps', async () => {
    const s = new VideoSession({ ffmpegPath: ffmpeg, filePath: video, isImage: false, fps: 20, grid, hwaccel: false });
    let n = 0;
    s.on('frame', () => n++);
    s.on('error', () => undefined);
    s.start();
    await new Promise((r) => setTimeout(r, 1500));
    s.stop();
    expect(n).toBeGreaterThan(15);
    expect(n).toBeLessThan(40);
  }, 8000);

  it('delivers a single frame for an image and reports idle', async () => {
    const s = new VideoSession({ ffmpegPath: ffmpeg, filePath: image, isImage: true, fps: 30, grid, hwaccel: false });
    const frames: Buffer[] = [];
    s.on('frame', (_i: number, _p: number, d: Buffer) => frames.push(Buffer.from(d)));
    const idle = new Promise<void>((r) => s.on('idle', () => r()));
    s.on('error', () => undefined);
    s.start();
    await idle;
    s.stop();
    expect(frames.length).toBe(1);
    expect(frames[0].length).toBe(frameBytes);
    expect(frames[0][0]).toBeGreaterThan(240); // a white image decodes to white
  }, 10000);

  it('reports an error for a missing file', async () => {
    const s = new VideoSession({ ffmpegPath: ffmpeg, filePath: path.join(dir, 'missing.mp4'), isImage: false, fps: 30, grid, hwaccel: false });
    const msg = await new Promise<string>((resolve) => { s.on('error', resolve); s.start(); });
    s.stop();
    expect(msg.length).toBeGreaterThan(0);
  }, 10000);
});

describe('validateStreamRequest', () => {
  const ok = { wallpaperId: 1, fps: 30, ...grid, paused: false };
  it('accepts a valid request', () => expect(() => validateStreamRequest(ok)).not.toThrow());
  it('rejects absurd grids and bad types', () => {
    expect(() => validateStreamRequest({ ...ok, cols: 100000, rows: 100000 })).toThrow();
    expect(() => validateStreamRequest({ ...ok, fps: 'fast' })).toThrow();
    expect(() => validateStreamRequest(null)).toThrow();
  });
});
