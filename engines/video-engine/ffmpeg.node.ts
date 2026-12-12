import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { MediaInfo } from '../../shared/types/render';
import { parseProbe } from './probe';

/** Resolves the bundled ffmpeg binary, accounting for Electron's asar packaging. */
export function resolveFfmpegPath(): string {
  const override = process.env.ASCII_LIVE_FFMPEG;
  if (override && fs.existsSync(override)) return override;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const p = require('ffmpeg-static') as string | null;
  if (!p) throw new Error('ffmpeg-static did not provide a binary for this platform');
  return p.replace('app.asar', 'app.asar.unpacked');
}

function run(ffmpeg: string, args: string[], timeoutMs: number): Promise<{ stdout: Buffer; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    execFile(ffmpeg, args, { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, timeout: timeoutMs, windowsHide: true }, (err, stdout, stderr) => {
      const errCode = err ? (err as { code?: unknown }).code : 0;
      if (errCode === 'ENOENT') return reject(err);
      resolve({ stdout, stderr: stderr.toString(), code: typeof errCode === 'number' ? errCode : err ? 1 : 0 });
    });
  });
}

export async function ffmpegVersion(ffmpeg: string): Promise<string> {
  try {
    const r = await run(ffmpeg, ['-version'], 5000);
    return r.stdout.toString().split('\n')[0] ?? 'unknown';
  } catch {
    return 'unavailable';
  }
}

export async function probeFile(ffmpeg: string, file: string): Promise<MediaInfo> {
  // `ffmpeg -i file` exits with an error ("At least one output file must be specified") but prints the stream info.
  const r = await run(ffmpeg, ['-hide_banner', '-i', file], 15000);
  const info = parseProbe(r.stderr);
  if (!info) throw new Error('FFmpeg could not find a video stream in that file');
  return info;
}

/** Extracts one frame (about 10% in) as a PNG data URL for the import preview. */
export async function thumbnailDataUrl(ffmpeg: string, file: string, durationSec: number, width = 480): Promise<string> {
  const seek = durationSec > 1 ? Math.min(durationSec * 0.1, 10) : 0;
  const r = await run(
    ffmpeg,
    ['-hide_banner', '-loglevel', 'error', '-ss', String(seek), '-i', file, '-frames:v', '1', '-vf', `scale=${width}:-2`, '-f', 'image2pipe', '-vcodec', 'png', 'pipe:1'],
    20000
  );
  if (r.stdout.length === 0) throw new Error('Could not create a thumbnail');
  return `data:image/png;base64,${r.stdout.toString('base64')}`;
}

export function safeBaseName(file: string): string {
  return path.basename(file).replace(/[^\w.\- ]/g, '_').slice(0, 80);
}
