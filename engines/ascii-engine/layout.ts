import { MAX_GRID_CELLS } from '../../shared/constants/render';
import type { FitMode, GridLayout } from '../../shared/types/render';

export interface GridArgs {
  canvasW: number;
  canvasH: number;
  /** Cell height in canvas pixels. */
  cellH: number;
  charAspect: number;
  /** Gap in canvas pixels. */
  spacing: number;
  fit: FitMode;
  /** Source display aspect (w/h), or null for stretch / unknown. */
  mediaAspect: number | null;
}

export function computeGrid(a: GridArgs): GridLayout {
  let cellH = Math.max(2, a.cellH);
  let cellW = Math.max(2, cellH * a.charAspect + a.spacing);
  let cols = Math.max(8, Math.floor(a.canvasW / cellW));
  let rows = Math.max(4, Math.floor(a.canvasH / cellH));

  if (cols * rows > MAX_GRID_CELLS) {
    const k = Math.sqrt((cols * rows) / MAX_GRID_CELLS);
    cellH *= k;
    cellW *= k;
    cols = Math.max(8, Math.floor(a.canvasW / cellW));
    rows = Math.max(4, Math.floor(a.canvasH / cellH));
  }

  const grid: GridLayout = { cols, rows, contentCols: cols, contentRows: rows, padX: 0, padY: 0, cropX: 0, cropY: 0 };
  if (a.fit === 'stretch' || !a.mediaAspect || a.mediaAspect <= 0) return grid;

  const canvasAspect = a.canvasW / a.canvasH;
  const wider = a.mediaAspect > canvasAspect;
  if (a.fit === 'contain') {
    const fracW = wider ? 1 : a.mediaAspect / canvasAspect;
    const fracH = wider ? canvasAspect / a.mediaAspect : 1;
    grid.contentCols = Math.max(1, Math.min(cols, Math.round(cols * fracW)));
    grid.contentRows = Math.max(1, Math.min(rows, Math.round(rows * fracH)));
    grid.padX = Math.floor((cols - grid.contentCols) / 2);
    grid.padY = Math.floor((rows - grid.contentRows) / 2);
  } else {
    const fracW = wider ? a.mediaAspect / canvasAspect : 1;
    const fracH = wider ? 1 : canvasAspect / a.mediaAspect;
    grid.contentCols = Math.max(cols, Math.round(cols * fracW));
    grid.contentRows = Math.max(rows, Math.round(rows * fracH));
    grid.cropX = Math.floor((grid.contentCols - cols) / 2);
    grid.cropY = Math.floor((grid.contentRows - rows) / 2);
  }
  return grid;
}

export function sameGrid(a: GridLayout | null, b: GridLayout | null): boolean {
  if (!a || !b) return a === b;
  return (
    a.cols === b.cols && a.rows === b.rows && a.contentCols === b.contentCols && a.contentRows === b.contentRows &&
    a.padX === b.padX && a.padY === b.padY && a.cropX === b.cropX && a.cropY === b.cropY
  );
}
