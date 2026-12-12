import type { MediaInfo, MediaType } from '../../shared/types/render';

export const VIDEO_EXTS = ['.mp4', '.mov', '.webm', '.mkv', '.avi', '.m4v', '.wmv', '.flv', '.gif', '.mpg', '.mpeg', '.ts', '.ogv'];
export const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.bmp', '.webp', '.tif', '.tiff'];

export function mediaTypeForExt(ext: string): MediaType | null {
  const e = ext.toLowerCase();
  if (IMAGE_EXTS.includes(e)) return 'image';
  if (VIDEO_EXTS.includes(e)) return 'video';
  return null;
}

/** Parses the stderr text printed by `ffmpeg -i <file>` (no ffprobe is bundled). */
export function parseProbe(stderr: string): MediaInfo | null {
  const lines = stderr.split(/\r?\n/);
  const videoLine = lines.find((l) => /Stream #\d+:\d+.*: Video:/.test(l) && !/attached pic/i.test(l));
  if (!videoLine) return null;

  const size = videoLine.match(/,\s*(\d{2,5})x(\d{2,5})/);
  if (!size) return null;
  let width = parseInt(size[1], 10);
  let height = parseInt(size[2], 10);

  const sar = videoLine.match(/SAR (\d+):(\d+)/);
  let aspect = width / height;
  if (sar) {
    const n = parseInt(sar[1], 10), d = parseInt(sar[2], 10);
    if (n > 0 && d > 0) aspect = (width * n) / (height * d);
  }

  const rot = stderr.match(/rotation of (-?[\d.]+) degrees/);
  if (rot) {
    const deg = Math.abs(Math.round(parseFloat(rot[1]))) % 180;
    if (deg === 90) {
      [width, height] = [height, width];
      aspect = 1 / aspect;
    }
  }

  const fpsMatch = videoLine.match(/(\d+(?:\.\d+)?) fps/) ?? videoLine.match(/(\d+(?:\.\d+)?) tbr/);
  const fps = fpsMatch ? parseFloat(fpsMatch[1]) : 25;

  const dur = stderr.match(/Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/);
  const durationSec = dur ? parseInt(dur[1], 10) * 3600 + parseInt(dur[2], 10) * 60 + parseFloat(dur[3]) : 0;

  const codec = videoLine.match(/Video:\s*([^\s,(]+)/)?.[1] ?? 'unknown';
  return { width, height, aspect, fps: Math.min(Math.max(fps, 1), 240), durationSec, codec };
}
