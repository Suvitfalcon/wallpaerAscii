import type { GridLayout } from '../../shared/types/render';

export interface DecodeArgs {
  filePath: string;
  isImage: boolean;
  fps: number;
  grid: GridLayout;
  hwaccel: boolean;
}

/**
 * Builds the ffmpeg command line that decodes a file into raw rgb24 frames, one pixel per
 * ASCII cell, already resized/cropped/padded for the chosen aspect-ratio fit.
 * Videos loop forever with -stream_loop so looping is seamless; images produce a single frame.
 */
export function buildDecodeArgs(a: DecodeArgs): string[] {
  const g = a.grid;
  const filters: string[] = [];
  if (!a.isImage) filters.push(`fps=${a.fps}`);
  filters.push(`scale=${g.contentCols}:${g.contentRows}:flags=area`);
  if (g.cropX > 0 || g.contentCols > g.cols || g.contentRows > g.rows) {
    filters.push(`crop=${g.cols}:${g.rows}:${g.cropX}:${g.cropY}`);
  }
  if (g.padX > 0 || g.padY > 0 || g.contentCols < g.cols || g.contentRows < g.rows) {
    filters.push(`pad=${g.cols}:${g.rows}:${g.padX}:${g.padY}:black`);
  }
  return [
    '-hide_banner', '-loglevel', 'error', '-nostdin',
    ...(a.hwaccel && !a.isImage ? ['-hwaccel', 'auto'] : []),
    ...(a.isImage ? [] : ['-stream_loop', '-1']),
    '-i', a.filePath,
    '-an', '-sn', '-dn',
    '-vf', filters.join(','),
    ...(a.isImage ? ['-frames:v', '1'] : []),
    '-pix_fmt', 'rgb24',
    '-f', 'rawvideo',
    'pipe:1'
  ];
}
