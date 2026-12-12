import { COLOR_PRESETS } from '../../shared/constants/render';
import type { ColorMode } from '../../shared/types/render';
import { luminance, rampIndexFor } from './palettes';

export type DebugView = 'off' | 'luma' | 'index';

export interface ProcessParams {
  /** Atlas index of each ramp character, sparse to dense. */
  rampAtlas: Uint8Array;
  brightness: number;
  contrast: number;
  gamma: number;
  edge: number;
  smoothing: number;
  colorMode: ColorMode;
  customColor: string;
  /** Atlas indices for edge glyphs: - | / \ */
  edgeAtlas: { dash: number; pipe: number; slash: number; backslash: number };
  debug: DebugView;
}

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function resolveBaseColor(mode: ColorMode, custom: string): [number, number, number] | null {
  if (mode === 'original') return null;
  if (mode === 'custom') return hexToRgb(custom);
  return COLOR_PRESETS[mode].rgb;
}

function heat(t: number): number {
  // blue -> cyan -> green -> yellow -> red
  const x = Math.min(1, Math.max(0, t)) * 4;
  let r = 0, g = 0, b = 0;
  if (x < 1) { b = 255; g = x * 255; }
  else if (x < 2) { g = 255; b = (2 - x) * 255; }
  else if (x < 3) { g = 255; r = (x - 2) * 255; }
  else { r = 255; g = (4 - x) * 255; }
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
}

/**
 * Converts a decoded RGB frame (one pixel per character cell) into glyph indices and colours.
 * All buffers are reused between frames.
 */
export class FrameProcessor {
  cols = 0;
  rows = 0;
  /** Atlas index per cell. */
  idx = new Uint8Array(0);
  /** Packed 0xRRGGBB foreground per cell. */
  fg = new Uint32Array(0);
  /** Raw source luminance 0..255 (before brightness/contrast/gamma). */
  rawLuma = new Uint8Array(0);
  /** Adjusted and smoothed luminance 0..1 that drove the mapping. */
  luma = new Float32Array(0);
  /** Ramp position chosen for each cell (before edge override). */
  rampPos = new Uint8Array(0);
  /** 1 where an edge glyph replaced the luminance glyph. */
  edgeMask = new Uint8Array(0);
  /** Processor output has no per-cell background. */
  bg: Int32Array | null = null;
  version = 0;
  frameNumber = 0;

  private prevRgb = new Float32Array(0);
  private havePrev = false;

  resize(cols: number, rows: number): void {
    if (cols === this.cols && rows === this.rows) return;
    const n = cols * rows;
    this.cols = cols;
    this.rows = rows;
    this.idx = new Uint8Array(n);
    this.fg = new Uint32Array(n);
    this.rawLuma = new Uint8Array(n);
    this.luma = new Float32Array(n);
    this.rampPos = new Uint8Array(n);
    this.edgeMask = new Uint8Array(n);
    this.prevRgb = new Float32Array(n * 3);
    this.havePrev = false;
  }

  process(rgb: Uint8Array, p: ProcessParams, frameNumber: number): void {
    const n = this.cols * this.rows;
    if (rgb.length < n * 3) return;
    this.frameNumber = frameNumber;
    const rampLen = p.rampAtlas.length;
    const base = resolveBaseColor(p.colorMode, p.customColor);
    const inv = 1 / Math.max(0.05, p.gamma);
    const s = this.havePrev ? p.smoothing : 0;
    const keep = s, take = 1 - s;

    for (let i = 0; i < n; i++) {
      const o = i * 3;
      let r = rgb[o], g = rgb[o + 1], b = rgb[o + 2];
      if (s > 0) {
        r = this.prevRgb[o] * keep + r * take;
        g = this.prevRgb[o + 1] * keep + g * take;
        b = this.prevRgb[o + 2] * keep + b * take;
      }
      this.prevRgb[o] = r;
      this.prevRgb[o + 1] = g;
      this.prevRgb[o + 2] = b;

      this.rawLuma[i] = Math.round(luminance(rgb[o], rgb[o + 1], rgb[o + 2]));
      let l = luminance(r, g, b) / 255;
      l = (l - 0.5) * p.contrast + 0.5 + p.brightness;
      l = l < 0 ? 0 : l > 1 ? 1 : l;
      l = Math.pow(l, inv);
      this.luma[i] = l;
    }
    this.havePrev = true;

    const edgeOn = p.edge > 0 && this.cols >= 3 && this.rows >= 3;
    this.edgeMask.fill(0);
    if (edgeOn) this.detectEdges(p);

    for (let i = 0; i < n; i++) {
      const l = this.luma[i];
      const pos = rampIndexFor(l, rampLen);
      this.rampPos[i] = pos;
      const isEdge = this.edgeMask[i] !== 0;
      this.idx[i] = isEdge ? this.tmpEdgeAtlas(i, p) : p.rampAtlas[pos];

      let color: number;
      if (p.debug === 'luma') color = heat(l);
      else if (p.debug === 'index') color = heat(rampLen > 1 ? pos / (rampLen - 1) : 0);
      else {
        const o = i * 3;
        let r: number, g: number, b: number;
        if (base) {
          const k = 0.3 + 0.7 * l;
          r = base[0] * k; g = base[1] * k; b = base[2] * k;
        } else {
          const raw = luminance(this.prevRgb[o], this.prevRgb[o + 1], this.prevRgb[o + 2]);
          const gain = Math.min(3, Math.max(0.3, (l * 255 + 20) / (raw + 20)));
          r = this.prevRgb[o] * gain; g = this.prevRgb[o + 1] * gain; b = this.prevRgb[o + 2] * gain;
        }
        if (isEdge) { r = r + (255 - r) * 0.35; g = g + (255 - g) * 0.35; b = b + (255 - b) * 0.35; }
        color = (Math.min(255, r) << 16) | (Math.min(255, g) << 8) | Math.min(255, b);
      }
      this.fg[i] = color >>> 0;
    }
    this.version++;
  }

  private edgeDir = new Uint8Array(0);

  private detectEdges(p: ProcessParams): void {
    const { cols, rows, luma } = this;
    if (this.edgeDir.length !== cols * rows) this.edgeDir = new Uint8Array(cols * rows);
    const threshold = 0.05 + 0.45 * (1 - p.edge);
    for (let y = 1; y < rows - 1; y++) {
      for (let x = 1; x < cols - 1; x++) {
        const i = y * cols + x;
        const tl = luma[i - cols - 1], t = luma[i - cols], tr = luma[i - cols + 1];
        const l = luma[i - 1], r = luma[i + 1];
        const bl = luma[i + cols - 1], bt = luma[i + cols], br = luma[i + cols + 1];
        const gx = tr + 2 * r + br - (tl + 2 * l + bl);
        const gy = bl + 2 * bt + br - (tl + 2 * t + tr);
        const mag = Math.sqrt(gx * gx + gy * gy) / 4;
        if (mag < threshold) continue;
        // Edge direction is perpendicular to the gradient.
        let deg = (Math.atan2(gy, gx) * 180) / Math.PI + 90;
        deg = ((deg % 180) + 180) % 180;
        // 0 '-', 1 '\', 2 '|', 3 '/'
        this.edgeDir[i] = deg < 22.5 || deg >= 157.5 ? 0 : deg < 67.5 ? 1 : deg < 112.5 ? 2 : 3;
        this.edgeMask[i] = 1;
      }
    }
  }

  private tmpEdgeAtlas(i: number, p: ProcessParams): number {
    switch (this.edgeDir[i]) {
      case 0: return p.edgeAtlas.dash;
      case 1: return p.edgeAtlas.backslash;
      case 2: return p.edgeAtlas.pipe;
      default: return p.edgeAtlas.slash;
    }
  }
}
