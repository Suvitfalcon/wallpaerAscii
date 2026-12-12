import { ASCII_COUNT, ASCII_FIRST, MAX_ATLAS_GLYPHS } from './palettes';

export interface AtlasOptions {
  font: string;
  /** Desired glyph height in pixels (quantised internally). */
  cellH: number;
  charAspect: number;
  /** Characters beyond printable ASCII (block elements etc.). */
  extra: string[];
}

export const ATLAS_GRID = 16;

export function atlasKey(o: AtlasOptions): string {
  return `${o.font}|${quantiseCellH(o.cellH)}|${o.charAspect.toFixed(2)}|${o.extra.join('')}`;
}

export function quantiseCellH(h: number): number {
  return Math.min(64, Math.max(16, Math.round(h / 8) * 8));
}

/**
 * A texture atlas of glyphs drawn white-on-transparent. Printable ASCII always occupies indices 0..94
 * (index = char code - 32), so widget text buffers can store ASCII straight as atlas indices.
 */
export class GlyphAtlas {
  readonly canvas: HTMLCanvasElement;
  readonly chars: string[] = [];
  readonly gw: number;
  readonly gh: number;
  readonly rows: number;
  /** Font size as a fraction of glyph height, used by the 2D fallback renderer. */
  readonly fontScale: number;
  readonly key: string;
  private readonly index = new Map<string, number>();

  constructor(readonly opts: AtlasOptions) {
    this.key = atlasKey(opts);
    for (let c = 0; c < ASCII_COUNT; c++) this.chars.push(String.fromCharCode(ASCII_FIRST + c));
    for (const ch of opts.extra) {
      if (this.chars.length >= MAX_ATLAS_GLYPHS) break;
      if (!this.chars.includes(ch)) this.chars.push(ch);
    }
    this.chars.forEach((c, i) => this.index.set(c, i));

    this.gh = quantiseCellH(opts.cellH);
    this.gw = Math.max(8, Math.round(this.gh * opts.charAspect));
    this.rows = Math.ceil(this.chars.length / ATLAS_GRID);
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.gw * ATLAS_GRID;
    this.canvas.height = this.gh * this.rows;

    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas is not available');
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.font = `100px ${opts.font}`;
    const advance = ctx.measureText('M').width / 100 || 0.6;
    const fontPx = Math.min(this.gh * 0.82, (this.gw / advance) * 0.98);
    this.fontScale = fontPx / this.gh;
    ctx.font = `${fontPx}px ${opts.font}`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    this.chars.forEach((ch, i) => {
      if (ch === ' ') return;
      const cx = (i % ATLAS_GRID) * this.gw + this.gw / 2;
      const cy = Math.floor(i / ATLAS_GRID) * this.gh + this.gh / 2 + this.gh * 0.03;
      ctx.fillText(ch, cx, cy);
    });
  }

  /** Atlas index for a character; unknown characters map to '?'. */
  indexOf(ch: string): number {
    return this.index.get(ch) ?? this.index.get('?') ?? 0;
  }

  charOf(i: number): string {
    return this.chars[i] ?? '?';
  }
}
