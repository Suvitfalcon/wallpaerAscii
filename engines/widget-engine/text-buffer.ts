import type { BorderStyle } from '../../shared/types/widgets';
import { ASCII_COUNT, ASCII_FIRST, ASCII_LAST } from '../ascii-engine/palettes';

/** One drawable grid of glyphs. Wallpaper frames and widgets both produce this shape. */
export interface GlyphLayerData {
  cols: number;
  rows: number;
  /** Atlas index per cell. ASCII characters use code - 32. */
  idx: Uint8Array;
  /** Packed 0xRRGGBB foreground. */
  fg: Uint32Array;
  /** Packed 0xRRGGBB background, or -1 for transparent. */
  bg: Int32Array | null;
  version: number;
}

const BORDERS: Record<Exclude<BorderStyle, 'none'>, { tl: string; tr: string; bl: string; br: string; h: string; v: string; jl: string; jr: string }> = {
  plain: { tl: '+', tr: '+', bl: '+', br: '+', h: '-', v: '|', jl: '+', jr: '+' },
  double: { tl: '#', tr: '#', bl: '#', br: '#', h: '=', v: '#', jl: '#', jr: '#' },
  dots: { tl: '.', tr: '.', bl: "'", br: "'", h: '.', v: ':', jl: ':', jr: ':' },
  rounded: { tl: '.', tr: '.', bl: "'", br: "'", h: '-', v: '|', jl: '|', jr: '|' }
};

export const SPARK_RAMP = ' .:-=+*#%@';

export function toAtlasIndex(ch: string): number {
  const c = ch.charCodeAt(0);
  return c >= ASCII_FIRST && c <= ASCII_LAST ? c - ASCII_FIRST : '?'.charCodeAt(0) - ASCII_FIRST;
}

export function hexToNumber(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return Number.isFinite(n) ? n : 0xffffff;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export class TextBuffer implements GlyphLayerData {
  cols = 0;
  rows = 0;
  idx = new Uint8Array(0);
  fg = new Uint32Array(0);
  bg: Int32Array = new Int32Array(0);
  version = 0;
  defaultFg = 0x00ff66;

  constructor(cols = 1, rows = 1) {
    this.resize(cols, rows);
  }

  resize(cols: number, rows: number): void {
    cols = Math.max(1, Math.floor(cols));
    rows = Math.max(1, Math.floor(rows));
    if (cols === this.cols && rows === this.rows) return;
    this.cols = cols;
    this.rows = rows;
    this.idx = new Uint8Array(cols * rows);
    this.fg = new Uint32Array(cols * rows);
    this.bg = new Int32Array(cols * rows).fill(-1);
  }

  clear(fg = this.defaultFg): void {
    this.defaultFg = fg;
    this.idx.fill(0);
    this.fg.fill(fg);
    this.bg.fill(-1);
  }

  touch(): void {
    this.version++;
  }

  put(x: number, y: number, ch: string, fg?: number, bg?: number): void {
    if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) return;
    const i = y * this.cols + x;
    this.idx[i] = toAtlasIndex(ch);
    this.fg[i] = fg ?? this.defaultFg;
    if (bg !== undefined) this.bg[i] = bg;
  }

  /** Writes text starting at x, clipped to the buffer. Returns the x after the last character. */
  text(x: number, y: number, s: string, fg?: number): number {
    for (let i = 0; i < s.length; i++) this.put(x + i, y, s[i], fg);
    return x + s.length;
  }

  textRight(xRight: number, y: number, s: string, fg?: number): void {
    this.text(xRight - s.length, y, s, fg);
  }

  center(y: number, s: string, fg?: number, x0 = 0, width = this.cols): void {
    this.text(x0 + Math.floor((width - s.length) / 2), y, s, fg);
  }

  hline(x: number, y: number, w: number, ch = '-', fg?: number): void {
    for (let i = 0; i < w; i++) this.put(x + i, y, ch, fg);
  }

  vline(x: number, y: number, h: number, ch = '|', fg?: number): void {
    for (let i = 0; i < h; i++) this.put(x, y + i, ch, fg);
  }

  fillRect(x: number, y: number, w: number, h: number, ch = ' ', fg?: number): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.put(x + i, y + j, ch, fg);
  }

  box(x: number, y: number, w: number, h: number, style: BorderStyle, fg?: number): void {
    if (style === 'none' || w < 2 || h < 2) return;
    const b = BORDERS[style];
    this.hline(x + 1, y, w - 2, b.h, fg);
    this.hline(x + 1, y + h - 1, w - 2, b.h, fg);
    this.vline(x, y + 1, h - 2, b.v, fg);
    this.vline(x + w - 1, y + 1, h - 2, b.v, fg);
    this.put(x, y, b.tl, fg);
    this.put(x + w - 1, y, b.tr, fg);
    this.put(x, y + h - 1, b.bl, fg);
    this.put(x + w - 1, y + h - 1, b.br, fg);
  }

  /** A progress bar like [#####-----] over `w` cells (brackets included). */
  bar(x: number, y: number, w: number, frac: number, fillChars: string, fg?: number, emptyFg?: number): void {
    if (w < 3) return;
    const f = Math.min(1, Math.max(0, Number.isFinite(frac) ? frac : 0));
    const inner = w - 2;
    const filled = Math.round(inner * f);
    const full = fillChars[0] ?? '#';
    const empty = fillChars[1] ?? '-';
    this.put(x, y, '[', fg);
    for (let i = 0; i < inner; i++) this.put(x + 1 + i, y, i < filled ? full : empty, i < filled ? fg : (emptyFg ?? fg));
    this.put(x + w - 1, y, ']', fg);
  }

  /** Sparkline of values scaled to [0, max]. */
  spark(x: number, y: number, w: number, values: number[], max: number, fg?: number): void {
    const n = Math.min(w, values.length);
    const start = values.length - n;
    for (let i = 0; i < n; i++) {
      const v = max > 0 ? Math.min(1, Math.max(0, values[start + i] / max)) : 0;
      this.put(x + w - n + i, y, SPARK_RAMP[Math.min(SPARK_RAMP.length - 1, Math.floor(v * SPARK_RAMP.length))], fg);
    }
  }

  /** Plain-text dump for tests and debugging. */
  lines(): string[] {
    const out: string[] = [];
    for (let y = 0; y < this.rows; y++) {
      let s = '';
      for (let x = 0; x < this.cols; x++) {
        const i = this.idx[y * this.cols + x];
        s += i < ASCII_COUNT ? String.fromCharCode(i + ASCII_FIRST) : '?';
      }
      out.push(s);
    }
    return out;
  }
}
