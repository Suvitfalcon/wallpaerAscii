import type { GlyphLayerData } from '../widget-engine/text-buffer';
import { ATLAS_GRID, type GlyphAtlas } from './glyph-atlas.web';

export interface LayerPlacement {
  x: number;
  y: number;
  w: number;
  h: number;
  opacity: number;
  /** Fraction of each cell's width left empty between characters (0..0.9). */
  gap: number;
  /** Translucent plate drawn behind empty cells so widget text stays readable over busy video. */
  backdrop?: { rgb: number; alpha: number };
}

export interface GlyphRenderer {
  readonly kind: 'webgl2' | 'canvas2d';
  resize(w: number, h: number): void;
  setAtlas(atlas: GlyphAtlas): void;
  begin(background: number): void;
  drawLayer(key: object, layer: GlyphLayerData, p: LayerPlacement): void;
  end(): void;
  dispose(): void;
}

const VS = `#version 300 es
uniform vec4 u_rect;
uniform vec2 u_canvas;
out vec2 v_uv;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
  v_uv = c;
  vec2 px = u_rect.xy + c * u_rect.zw;
  gl_Position = vec4(px.x / u_canvas.x * 2.0 - 1.0, 1.0 - px.y / u_canvas.y * 2.0, 0.0, 1.0);
}`;

const FS = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D u_idx;
uniform sampler2D u_fg;
uniform sampler2D u_bg;
uniform sampler2D u_atlas;
uniform vec2 u_grid;
uniform vec2 u_atlasGrid;
uniform vec2 u_atlasCell;
uniform vec2 u_glyphFrac;
uniform float u_opacity;
uniform vec4 u_backdrop;
in vec2 v_uv;
out vec4 o;
void main() {
  vec2 g = v_uv * u_grid;
  ivec2 c = clamp(ivec2(floor(g)), ivec2(0), ivec2(u_grid) - 1);
  vec2 f = fract(g);
  float ai = floor(texelFetch(u_idx, c, 0).r * 255.0 + 0.5);
  vec2 acell = vec2(mod(ai, u_atlasGrid.x), floor(ai / u_atlasGrid.x));
  vec2 gl = (f - 0.5) / u_glyphFrac + 0.5;
  float a = 0.0;
  if (gl.x >= 0.0 && gl.x <= 1.0 && gl.y >= 0.0 && gl.y <= 1.0) {
    vec2 e = 0.5 / u_atlasCell;
    vec2 auv = (acell + clamp(gl, e, 1.0 - e)) / u_atlasGrid;
    a = texture(u_atlas, auv).a;
  }
  vec4 fg = texelFetch(u_fg, c, 0);
  vec4 bg = texelFetch(u_bg, c, 0);
  if (bg.a == 0.0) bg = u_backdrop;
  vec3 pm = bg.rgb * bg.a * (1.0 - a) + fg.rgb * a;
  float alpha = a + bg.a * (1.0 - a);
  o = vec4(pm, alpha) * u_opacity;
}`;

interface LayerCache {
  idx: WebGLTexture;
  fg: WebGLTexture;
  bg: WebGLTexture;
  cols: number;
  rows: number;
  version: number;
  scratchFg: Uint8Array;
  scratchBg: Uint8Array;
  lastUsed: number;
}

export function rgbOf(n: number): [number, number, number] {
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

class WebGLGlyphRenderer implements GlyphRenderer {
  readonly kind = 'webgl2' as const;
  private gl: WebGL2RenderingContext;
  private prog!: WebGLProgram;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private atlasTex: WebGLTexture | null = null;
  private atlas: GlyphAtlas | null = null;
  private readonly layers = new Map<object, LayerCache>();
  private lost = false;
  private frame = 0;
  private w = 1;
  private h = 1;
  private vao: WebGLVertexArrayObject | null = null;

  constructor(private readonly canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.gl = gl;
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onRestored);
    this.init();
  }

  private onLost = (e: Event) => {
    e.preventDefault();
    this.lost = true;
  };

  private onRestored = () => {
    this.layers.clear();
    this.atlasTex = null;
    this.init();
    this.lost = false;
    if (this.atlas) this.setAtlas(this.atlas);
  };

  private compile(type: number, src: string): WebGLShader {
    const gl = this.gl;
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`Shader error: ${gl.getShaderInfoLog(s)}`);
    return s;
  }

  private init(): void {
    const gl = this.gl;
    const prog = gl.createProgram()!;
    gl.attachShader(prog, this.compile(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, this.compile(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`Program error: ${gl.getProgramInfoLog(prog)}`);
    this.prog = prog;
    for (const n of ['u_rect', 'u_canvas', 'u_idx', 'u_fg', 'u_bg', 'u_atlas', 'u_grid', 'u_atlasGrid', 'u_atlasCell', 'u_glyphFrac', 'u_opacity', 'u_backdrop']) {
      this.u[n] = gl.getUniformLocation(prog, n);
    }
    this.vao = gl.createVertexArray();
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  }

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
    this.gl.viewport(0, 0, w, h);
  }

  private tex(): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  setAtlas(atlas: GlyphAtlas): void {
    const gl = this.gl;
    this.atlas = atlas;
    if (this.lost) return;
    if (this.atlasTex) gl.deleteTexture(this.atlasTex);
    const t = this.tex();
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas.canvas);
    this.atlasTex = t;
  }

  begin(background: number): void {
    if (this.lost) return;
    const gl = this.gl;
    this.frame++;
    const [r, g, b] = rgbOf(background);
    gl.clearColor(r, g, b, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
  }

  private upload(key: object, layer: GlyphLayerData): LayerCache {
    const gl = this.gl;
    let c = this.layers.get(key);
    const n = layer.cols * layer.rows;
    if (!c || c.cols !== layer.cols || c.rows !== layer.rows) {
      if (c) for (const t of [c.idx, c.fg, c.bg]) gl.deleteTexture(t);
      c = {
        idx: this.tex(), fg: this.tex(), bg: this.tex(), cols: layer.cols, rows: layer.rows, version: -1,
        scratchFg: new Uint8Array(n * 4), scratchBg: new Uint8Array(n * 4), lastUsed: this.frame
      };
      this.layers.set(key, c);
    }
    c.lastUsed = this.frame;
    if (c.version === layer.version) return c;
    c.version = layer.version;

    const { scratchFg, scratchBg } = c;
    const fg = layer.fg, bg = layer.bg;
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      const f = fg[i];
      scratchFg[j] = (f >> 16) & 255;
      scratchFg[j + 1] = (f >> 8) & 255;
      scratchFg[j + 2] = f & 255;
      scratchFg[j + 3] = 255;
      const b = bg ? bg[i] : -1;
      if (b < 0) {
        scratchBg[j + 3] = 0;
      } else {
        scratchBg[j] = (b >> 16) & 255;
        scratchBg[j + 1] = (b >> 8) & 255;
        scratchBg[j + 2] = b & 255;
        scratchBg[j + 3] = 255;
      }
    }
    gl.bindTexture(gl.TEXTURE_2D, c.idx);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, layer.cols, layer.rows, 0, gl.RED, gl.UNSIGNED_BYTE, layer.idx);
    gl.bindTexture(gl.TEXTURE_2D, c.fg);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, layer.cols, layer.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, scratchFg);
    gl.bindTexture(gl.TEXTURE_2D, c.bg);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, layer.cols, layer.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, scratchBg);
    return c;
  }

  drawLayer(key: object, layer: GlyphLayerData, p: LayerPlacement): void {
    if (this.lost || !this.atlas || !this.atlasTex || layer.cols < 1 || layer.rows < 1) return;
    const gl = this.gl;
    const c = this.upload(key, layer);
    const u = this.u;
    gl.uniform4f(u.u_rect, p.x, p.y, p.w, p.h);
    gl.uniform2f(u.u_canvas, this.w, this.h);
    gl.uniform2f(u.u_grid, layer.cols, layer.rows);
    gl.uniform2f(u.u_atlasGrid, ATLAS_GRID, this.atlas.rows);
    gl.uniform2f(u.u_atlasCell, this.atlas.gw, this.atlas.gh);
    gl.uniform2f(u.u_glyphFrac, Math.max(0.1, 1 - p.gap), 1);
    gl.uniform1f(u.u_opacity, p.opacity);
    const bd = p.backdrop;
    gl.uniform4f(u.u_backdrop, bd ? ((bd.rgb >> 16) & 255) / 255 : 0, bd ? ((bd.rgb >> 8) & 255) / 255 : 0, bd ? (bd.rgb & 255) / 255 : 0, bd ? bd.alpha : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, c.idx);
    gl.uniform1i(u.u_idx, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, c.fg);
    gl.uniform1i(u.u_fg, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, c.bg);
    gl.uniform1i(u.u_bg, 2);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.uniform1i(u.u_atlas, 3);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  end(): void {
    // Release textures of layers that have not been drawn for a while (removed widgets, old grids).
    if (this.frame % 120 !== 0) return;
    const gl = this.gl;
    for (const [k, c] of this.layers) {
      if (this.frame - c.lastUsed > 240) {
        for (const t of [c.idx, c.fg, c.bg]) gl.deleteTexture(t);
        this.layers.delete(k);
      }
    }
  }

  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.layers.clear();
  }
}

const cssCache = new Map<number, string>();
function css(n: number): string {
  let s = cssCache.get(n);
  if (!s) {
    s = `#${n.toString(16).padStart(6, '0')}`;
    if (cssCache.size > 4096) cssCache.clear();
    cssCache.set(n, s);
  }
  return s;
}

/** CPU fallback used when WebGL 2 is unavailable. Same inputs, slower output. */
class Canvas2DGlyphRenderer implements GlyphRenderer {
  readonly kind = 'canvas2d' as const;
  private ctx: CanvasRenderingContext2D;
  private atlas: GlyphAtlas | null = null;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('No rendering context is available');
    this.ctx = ctx;
  }

  resize(): void {
    /* canvas size is set by the caller */
  }

  setAtlas(atlas: GlyphAtlas): void {
    this.atlas = atlas;
  }

  begin(background: number): void {
    this.ctx.globalAlpha = 1;
    this.ctx.fillStyle = css(background);
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
  }

  drawLayer(_key: object, layer: GlyphLayerData, p: LayerPlacement): void {
    const atlas = this.atlas;
    if (!atlas) return;
    const ctx = this.ctx;
    const cw = p.w / layer.cols, ch = p.h / layer.rows;
    ctx.globalAlpha = p.opacity;
    ctx.font = `${Math.max(4, ch * atlas.fontScale)}px ${atlas.opts.font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let y = 0; y < layer.rows; y++) {
      for (let x = 0; x < layer.cols; x++) {
        const i = y * layer.cols + x;
        const b = layer.bg ? layer.bg[i] : -1;
        if (b >= 0) {
          ctx.fillStyle = css(b);
          ctx.fillRect(p.x + x * cw, p.y + y * ch, Math.ceil(cw), Math.ceil(ch));
        } else if (p.backdrop && p.backdrop.alpha > 0) {
          ctx.globalAlpha = p.opacity * p.backdrop.alpha;
          ctx.fillStyle = css(p.backdrop.rgb);
          ctx.fillRect(p.x + x * cw, p.y + y * ch, Math.ceil(cw), Math.ceil(ch));
          ctx.globalAlpha = p.opacity;
        }
        const idx = layer.idx[i];
        if (idx === 0) continue;
        ctx.fillStyle = css(layer.fg[i]);
        ctx.fillText(atlas.charOf(idx), p.x + x * cw + cw / 2, p.y + y * ch + ch / 2 + ch * 0.03);
      }
    }
    ctx.globalAlpha = 1;
  }

  end(): void {
    /* nothing to flush */
  }

  dispose(): void {
    /* nothing to release */
  }
}

/** WebGL 2 when available (and not disabled), otherwise the Canvas 2D fallback. */
export function createRenderer(canvas: HTMLCanvasElement, preferFallback = false): GlyphRenderer {
  if (!preferFallback) {
    // Probe on a throw-away canvas so a failure still leaves the real canvas free for the 2D fallback.
    const probe = document.createElement('canvas').getContext('webgl2');
    if (probe) {
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'default' });
      if (gl) return new WebGLGlyphRenderer(canvas, gl);
    }
  }
  return new Canvas2DGlyphRenderer(canvas);
}
