import { RESOLUTION_HEIGHT } from '@shared/constants/render';
import type { GridLayout } from '@shared/types/render';
import type { RenderState } from '@shared/types/state';
import type { FramePacket, SystemData } from '@shared/types/system';
import type { WidgetInstance } from '@shared/types/widgets';
import { computeGrid, sameGrid } from '../../../../engines/ascii-engine/layout';
import { GlyphAtlas, atlasKey, quantiseCellH } from '../../../../engines/ascii-engine/glyph-atlas.web';
import { buildRamp } from '../../../../engines/ascii-engine/palettes';
import { FrameProcessor, hexToRgb, type DebugView, type ProcessParams } from '../../../../engines/ascii-engine/processor';
import { createRenderer, type GlyphRenderer } from '../../../../engines/ascii-engine/renderer.web';
import { emptySystemData } from '../../../../engines/widget-engine/empty-data';
import { WIDGET_REGISTRY } from '../../../../engines/widget-engine/registry';
import { compileWidgetSource, SandboxedWidget } from '../../../../engines/widget-engine/sandbox/host.web';
import { TextBuffer, hexToNumber } from '../../../../engines/widget-engine/text-buffer';
import { ensureAudio, sensors, startBattery } from './sensors.web';

export type StageMode = 'wallpaper' | 'preview' | 'editor' | 'inspector';

export interface StageOptions {
  monitorId: string;
  mode: StageMode;
  /** CSS width of the real monitor; preview stages scale everything by cssWidth / referenceWidth so the grid matches. */
  referenceWidth?: number;
  preferFallback?: boolean;
  onStats?: (s: StageStats) => void;
}

export interface StageStats {
  fps: number;
  frameMs: number;
  cols: number;
  rows: number;
  renderer: 'webgl2' | 'canvas2d';
  frame: number;
  progressSec: number;
  durationSec: number;
  playing: boolean;
  externallyPaused: boolean;
  streamError: string | null;
  hasWallpaper: boolean;
}

export interface CellInfo {
  kind: 'wallpaper' | 'widget';
  col: number;
  row: number;
  cols: number;
  rows: number;
  char: string;
  code: number;
  hex: string;
  rawLuma: number | null;
  adjLuma: number | null;
  rampPos: number | null;
  rampLength: number | null;
  edge: boolean;
  frame: number;
  paletteId: string;
  ramp: string;
  color: string;
  widgetName?: string;
  /** Cell rectangle in CSS pixels relative to the canvas. */
  rect: { x: number; y: number; w: number; h: number };
}

interface WidgetRuntime {
  inst: WidgetInstance;
  buf: TextBuffer;
  state: Record<string, unknown>;
  last: number;
  dirty: boolean;
  place: { x: number; y: number; w: number; h: number; cellW: number; cellH: number };
  sandbox?: SandboxedWidget;
  sandboxKey?: string;
}

const emptyBridge = {
  fetch: (id: number, url: string) => window.asciiLive.sdk.fetch(id, url),
  fsRead: (id: number, n: string) => window.asciiLive.sdk.fsRead(id, n),
  fsWrite: (id: number, n: string, d: string) => window.asciiLive.sdk.fsWrite(id, n, d),
  fsList: (id: number) => window.asciiLive.sdk.fsList(id)
};

export class StageController {
  readonly renderer: GlyphRenderer;
  private atlas: GlyphAtlas | null = null;
  private readonly processor = new FrameProcessor();
  private state: RenderState | null = null;
  private sys: SystemData = emptySystemData();
  private readonly widgets = new Map<number, WidgetRuntime>();
  private raf = 0;
  private dirty = true;
  private disposed = false;

  private cssW = 1;
  private cssH = 1;
  private pxW = 1;
  private pxH = 1;
  private pxPerCss = 1;
  private designScale = 1;

  private sessionId = 0;
  private streamKey = '';
  private startTimer: number | undefined;
  private readonly grids = new Map<number, GridLayout>();
  private pending: FramePacket | null = null;
  private lastRgb: Uint8Array | null = null;
  private lastIndex = 0;
  private needsReprocess = false;

  private userPlaying = true;
  private externalPaused = false;
  private visible = true;
  private debug: DebugView = 'off';

  private frameMsEma = 0;
  private drawsInWindow = 0;
  private framesInWindow = 0;
  private windowStart = performance.now();
  private lastStats = 0;
  private lastReport = 0;
  private measuredFps = 0;
  private streamError: string | null = null;
  private readonly unsubs: (() => void)[] = [];

  constructor(private readonly canvas: HTMLCanvasElement, private readonly opts: StageOptions) {
    this.renderer = createRenderer(canvas, opts.preferFallback);
    const api = window.asciiLive;
    this.unsubs.push(
      api.video.onFrame((f) => {
        if (f.sessionId !== this.sessionId) return;
        this.pending = f;
        this.dirty = true;
      }),
      api.video.onError((e) => {
        if (e.sessionId === this.sessionId) this.streamError = e.message;
      })
    );
    if (opts.mode === 'wallpaper') this.unsubs.push(api.onPause((paused) => this.setExternalPaused(paused)));
    startBattery();
    this.resize();
    this.raf = requestAnimationFrame(this.loop);
  }

  // ---- inputs -------------------------------------------------------------------------------------------------

  setState(s: RenderState): void {
    const prev = this.state;
    this.state = s;
    this.ensureAtlas();
    this.syncWidgets();
    if (!prev || prev.wallpaper?.id !== s.wallpaper?.id) this.lastRgb = null;
    this.ensureStream();
    this.needsReprocess = true;
    this.dirty = true;
  }

  setSystem(d: SystemData): void {
    this.sys = d;
  }

  setDebug(v: DebugView): void {
    this.debug = v;
    this.needsReprocess = true;
    this.dirty = true;
  }

  setPlaying(p: boolean): void {
    this.userPlaying = p;
    this.applyPlayback();
  }

  setExternalPaused(p: boolean): void {
    this.externalPaused = p;
    this.applyPlayback();
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.applyPlayback();
    this.dirty = true;
  }

  /** Re-reads the canvas size and device pixel ratio. Call from a ResizeObserver. */
  resize(): void {
    const dpr = window.devicePixelRatio || 1;
    this.cssW = Math.max(1, this.canvas.clientWidth);
    this.cssH = Math.max(1, this.canvas.clientHeight);
    let w = this.cssW * dpr;
    let h = this.cssH * dpr;
    const cap = this.state ? RESOLUTION_HEIGHT[this.state.effective.resolution] : Infinity;
    if (h > cap) {
      w *= cap / h;
      h = cap;
    }
    this.pxW = Math.max(16, Math.round(w));
    this.pxH = Math.max(16, Math.round(h));
    this.pxPerCss = this.pxW / this.cssW;
    this.designScale = this.opts.referenceWidth ? this.cssW / this.opts.referenceWidth : 1;
    if (this.canvas.width !== this.pxW || this.canvas.height !== this.pxH) {
      this.canvas.width = this.pxW;
      this.canvas.height = this.pxH;
    }
    this.renderer.resize(this.pxW, this.pxH);
    this.ensureAtlas();
    this.layoutWidgets();
    this.ensureStream();
    this.dirty = true;
  }

  // ---- derived values -----------------------------------------------------------------------------------------

  private wallCellPx(): number {
    return Math.max(2, (this.state?.effective.cellSize ?? 10) * this.designScale * this.pxPerCss);
  }

  private rampChars(): string[] {
    const s = this.state?.settings;
    return s ? buildRamp(s.paletteId, s.customPalette, s.reverse) : [' ', '#'];
  }

  private ensureAtlas(): void {
    const s = this.state;
    if (!s) return;
    let maxCell = this.wallCellPx();
    for (const rt of this.widgets.values()) maxCell = Math.max(maxCell, rt.place.cellH);
    const extra = this.rampChars().filter((c) => c.charCodeAt(0) > 126 || c.length > 1);
    const opts = { font: s.settings.font, cellH: maxCell, charAspect: s.settings.charAspect, extra };
    if (this.atlas && this.atlas.key === atlasKey(opts)) return;
    try {
      this.atlas = new GlyphAtlas(opts);
      this.renderer.setAtlas(this.atlas);
      this.needsReprocess = true;
      this.dirty = true;
    } catch (e) {
      this.streamError = e instanceof Error ? e.message : String(e);
    }
  }

  private params(): ProcessParams | null {
    const s = this.state?.settings;
    const atlas = this.atlas;
    if (!s || !atlas) return null;
    const ramp = this.rampChars();
    return {
      rampAtlas: Uint8Array.from(ramp.map((c) => atlas.indexOf(c))),
      brightness: s.brightness,
      contrast: s.contrast,
      gamma: s.gamma,
      edge: s.edge,
      smoothing: this.state!.settings.smoothing,
      colorMode: s.colorMode,
      customColor: s.customColor,
      edgeAtlas: { dash: atlas.indexOf('-'), pipe: atlas.indexOf('|'), slash: atlas.indexOf('/'), backslash: atlas.indexOf('\\') },
      debug: this.debug
    };
  }

  // ---- video stream -------------------------------------------------------------------------------------------

  private shouldPlay(): boolean {
    return this.userPlaying && !this.externalPaused && this.visible && this.state?.wallpaper?.type === 'video';
  }

  private ensureStream(): void {
    const s = this.state;
    if (!s || !s.wallpaper) {
      this.stopStream();
      return;
    }
    const grid = computeGrid({
      canvasW: this.pxW,
      canvasH: this.pxH,
      cellH: this.wallCellPx(),
      charAspect: s.settings.charAspect,
      spacing: s.settings.spacing * this.designScale * this.pxPerCss,
      fit: s.settings.fit,
      mediaAspect: s.wallpaper.info.aspect
    });
    const fps = s.wallpaper.type === 'image' ? 1 : s.effective.fps;
    const key = `${s.wallpaper.id}|${grid.cols}x${grid.rows}|${grid.contentCols}x${grid.contentRows}|${grid.padX},${grid.padY},${grid.cropX},${grid.cropY}|${fps}`;
    if (key === this.streamKey) return;
    this.streamKey = key;
    window.clearTimeout(this.startTimer);
    this.startTimer = window.setTimeout(() => void this.startStream(grid, fps, key), 120);
  }

  private async startStream(grid: GridLayout, fps: number, key: string): Promise<void> {
    const wp = this.state?.wallpaper;
    if (!wp || this.disposed) return;
    try {
      this.streamError = null;
      const { sessionId } = await window.asciiLive.video.start({
        wallpaperId: wp.id,
        fps,
        cols: grid.cols,
        rows: grid.rows,
        contentCols: grid.contentCols,
        contentRows: grid.contentRows,
        padX: grid.padX,
        padY: grid.padY,
        cropX: grid.cropX,
        cropY: grid.cropY,
        paused: !this.shouldPlay() && wp.type === 'video'
      });
      if (this.disposed || key !== this.streamKey) {
        void window.asciiLive.video.control(sessionId, 'stop');
        return;
      }
      this.grids.clear();
      this.grids.set(sessionId, grid);
      this.sessionId = sessionId;
    } catch (e) {
      this.streamError = e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e);
    }
  }

  private stopStream(): void {
    window.clearTimeout(this.startTimer);
    this.streamKey = '';
    if (this.sessionId) void window.asciiLive.video.control(this.sessionId, 'stop').catch(() => undefined);
    this.sessionId = 0;
    this.pending = null;
    this.lastRgb = null;
    this.processor.resize(0, 0);
    this.dirty = true;
  }

  private applyPlayback(): void {
    if (!this.sessionId) return;
    void window.asciiLive.video.control(this.sessionId, this.shouldPlay() ? 'play' : 'pause').catch(() => undefined);
  }

  // ---- widgets ------------------------------------------------------------------------------------------------

  private syncWidgets(): void {
    const s = this.state;
    if (!s) return;
    const seen = new Set<number>();
    for (const inst of s.widgets) {
      if (!inst.visible || !inst.layouts[this.opts.monitorId]) continue;
      seen.add(inst.id);
      let rt = this.widgets.get(inst.id);
      if (!rt) {
        rt = { inst, buf: new TextBuffer(8, 4), state: {}, last: 0, dirty: true, place: { x: 0, y: 0, w: 0, h: 0, cellW: 1, cellH: 1 } };
        this.widgets.set(inst.id, rt);
      }
      rt.inst = inst;
      rt.dirty = true;
      this.syncSandbox(rt);
      if (inst.type === 'music') ensureAudio();
    }
    for (const [id, rt] of this.widgets) {
      if (seen.has(id)) continue;
      rt.sandbox?.dispose();
      this.widgets.delete(id);
    }
    this.layoutWidgets();
  }

  private syncSandbox(rt: WidgetRuntime): void {
    if (rt.inst.type !== 'code') return;
    const def = this.state?.customWidgets.find((c) => c.id === rt.inst.config.customWidgetId);
    if (!def) {
      rt.sandbox?.dispose();
      rt.sandbox = undefined;
      rt.sandboxKey = undefined;
      return;
    }
    const key = `${def.id}|${def.updatedAt}|${def.permissions.join()}|${def.language}`;
    if (rt.sandboxKey === key) return;
    rt.sandbox?.dispose();
    rt.sandboxKey = key;
    try {
      rt.sandbox = new SandboxedWidget(def.id, compileWidgetSource(def), def.permissions, emptyBridge, rt.buf);
      rt.sandbox.onChange = () => (this.dirty = true);
    } catch (e) {
      rt.sandbox = undefined;
      rt.state.error = e instanceof Error ? e.message : String(e);
    }
  }

  private layoutWidgets(): void {
    const s = this.state;
    if (!s) return;
    for (const rt of this.widgets.values()) {
      const l = rt.inst.layouts[this.opts.monitorId];
      if (!l) continue;
      const cellH = Math.max(4, rt.inst.style.fontSize * this.designScale * this.pxPerCss);
      const cellW = cellH * s.settings.charAspect;
      const cols = Math.max(4, Math.floor((l.w * this.pxW) / cellW));
      const rows = Math.max(3, Math.floor((l.h * this.pxH) / cellH));
      rt.place = { x: l.x * this.pxW, y: l.y * this.pxH, w: cols * cellW, h: rows * cellH, cellW, cellH };
      if (rt.buf.cols !== cols || rt.buf.rows !== rows) {
        rt.buf.resize(cols, rows);
        rt.dirty = true;
      }
    }
    this.ensureAtlas();
  }

  private fullData(now: number): SystemData {
    return { ...this.sys, time: now, battery: sensors.battery, audio: sensors.audio };
  }

  private updateWidgets(now: number): boolean {
    let changed = false;
    let data: SystemData | null = null;
    for (const rt of this.widgets.values()) {
      const due = rt.dirty || now - rt.last >= rt.inst.refreshMs;
      if (!due) continue;
      rt.last = now;
      rt.dirty = false;
      changed = true;
      data ??= this.fullData(Date.now());
      const { buf, inst } = rt;
      if (inst.type === 'code') {
        if (!rt.sandbox) {
          buf.clear(hexToNumber(inst.style.color));
          buf.text(1, 1, rt.state.error ? 'ERROR' : 'Widget missing', 0xff5555);
          buf.touch();
        } else {
          rt.sandbox.tick({ cols: buf.cols, rows: buf.rows, config: inst.config, data, style: inst.style, now: data.time });
        }
        continue;
      }
      const def = WIDGET_REGISTRY[inst.type];
      const color = hexToNumber(inst.style.color);
      buf.clear(color);
      try {
        def.render({ buf, cols: buf.cols, rows: buf.rows, config: inst.config, style: inst.style, data, now: data.time, color, accent: hexToNumber(inst.style.accent), dim: (color >> 1) & 0x7f7f7f, state: rt.state });
      } catch (e) {
        buf.text(1, 1, 'RENDER ERROR', 0xff5555);
        console.error(`Widget ${inst.name} failed`, e);
      }
      buf.touch();
    }
    return changed;
  }

  // ---- draw loop ----------------------------------------------------------------------------------------------

  private loop = (): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    if (!this.visible) return;
    const now = performance.now();
    const widgetsChanged = this.updateWidgets(now);
    if (this.dirty || this.pending || widgetsChanged || this.needsReprocess) this.draw(now);
    this.emitStats(now);
  };

  private draw(now: number): void {
    const t0 = performance.now();
    const params = this.params();
    if (this.pending) {
      const f = this.pending;
      this.pending = null;
      const grid = this.grids.get(f.sessionId);
      if (grid && params && f.data.length === grid.cols * grid.rows * 3) {
        this.processor.resize(grid.cols, grid.rows);
        this.lastRgb = f.data;
        this.lastIndex = f.index;
        this.processor.process(f.data, params, f.index);
        this.needsReprocess = false;
        this.framesInWindow++;
      }
    } else if (this.needsReprocess && this.lastRgb && params && this.processor.cols > 0) {
      // Settings changed while paused or on a still image: redraw the last frame with the new look.
      const keepSmooth = { ...params, smoothing: 0 };
      this.processor.process(this.lastRgb, keepSmooth, this.lastIndex);
    }
    this.needsReprocess = false;
    this.dirty = false;

    const r = this.renderer;
    const bg = hexToRgb(this.state?.settings.background ?? '#000000');
    r.begin((bg[0] << 16) | (bg[1] << 8) | bg[2]);
    if (this.state?.wallpaper && this.processor.cols > 0) {
      const gap = Math.min(0.9, ((this.state.settings.spacing * this.designScale * this.pxPerCss) / Math.max(1, this.pxW / this.processor.cols)));
      r.drawLayer(this.processor, this.processor, { x: 0, y: 0, w: this.pxW, h: this.pxH, opacity: 1, gap });
    }
    const ordered = [...this.widgets.values()].sort((a, b) => (a.inst.layouts[this.opts.monitorId]?.z ?? 0) - (b.inst.layouts[this.opts.monitorId]?.z ?? 0));
    const plate = { rgb: (bg[0] << 16) | (bg[1] << 8) | bg[2], alpha: 0.72 };
    for (const rt of ordered) r.drawLayer(rt, rt.buf, { ...rt.place, opacity: rt.inst.opacity, gap: 0, backdrop: plate });
    r.end();

    const cost = performance.now() - t0;
    this.frameMsEma = this.frameMsEma === 0 ? cost : this.frameMsEma * 0.9 + cost * 0.1;
    this.drawsInWindow++;
    void now;
  }

  private emitStats(now: number): void {
    if (now - this.windowStart >= 1000) {
      const secs = (now - this.windowStart) / 1000;
      this.measuredFps = this.framesInWindow / secs;
      this.framesInWindow = 0;
      this.drawsInWindow = 0;
      this.windowStart = now;
    }
    const mode = this.opts.mode;
    if ((mode === 'wallpaper' || mode === 'preview') && now - this.lastReport > 2000) {
      this.lastReport = now;
      const wp = this.state?.wallpaper;
      const target = wp && wp.type === 'video' && this.shouldPlay() ? this.state!.effective.fps : 0;
      window.asciiLive.reportPerf({ avgFrameMs: this.frameMsEma, fps: this.measuredFps, targetFps: target, monitorId: this.opts.monitorId, visible: this.visible });
    }
    if (this.opts.onStats && now - this.lastStats > 250) {
      this.lastStats = now;
      const info = this.state?.wallpaper?.info;
      const fps = this.state?.effective.fps ?? 30;
      const dur = info?.durationSec ?? 0;
      this.opts.onStats({
        fps: Math.round(this.measuredFps * 10) / 10,
        frameMs: Math.round(this.frameMsEma * 100) / 100,
        cols: this.processor.cols,
        rows: this.processor.rows,
        renderer: this.renderer.kind,
        frame: this.lastIndex,
        progressSec: dur > 0 ? (this.lastIndex / fps) % dur : 0,
        durationSec: dur,
        playing: this.shouldPlay(),
        externallyPaused: this.externalPaused,
        streamError: this.streamError,
        hasWallpaper: !!this.state?.wallpaper
      });
    }
  }

  // ---- inspector ----------------------------------------------------------------------------------------------

  inspectAt(clientX: number, clientY: number): CellInfo | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const fx = (clientX - rect.left) / rect.width;
    const fy = (clientY - rect.top) / rect.height;
    if (fx < 0 || fx >= 1 || fy < 0 || fy >= 1) return null;
    const px = fx * this.pxW, py = fy * this.pxH;
    const toCss = (v: number) => (v / this.pxW) * rect.width;
    const s = this.state;
    const atlas = this.atlas;
    if (!s || !atlas) return null;

    const widgets = [...this.widgets.values()].sort((a, b) => (b.inst.layouts[this.opts.monitorId]?.z ?? 0) - (a.inst.layouts[this.opts.monitorId]?.z ?? 0));
    for (const rt of widgets) {
      const p = rt.place;
      if (px < p.x || py < p.y || px >= p.x + p.w || py >= p.y + p.h) continue;
      const col = Math.floor((px - p.x) / p.cellW), row = Math.floor((py - p.y) / p.cellH);
      const i = row * rt.buf.cols + col;
      const ch = atlas.charOf(rt.buf.idx[i]);
      const code = ch.codePointAt(0) ?? 0;
      return {
        kind: 'widget', col, row, cols: rt.buf.cols, rows: rt.buf.rows, char: ch, code, hex: `0x${code.toString(16).toUpperCase().padStart(2, '0')}`,
        rawLuma: null, adjLuma: null, rampPos: null, rampLength: null, edge: false, frame: this.lastIndex, paletteId: 'widget (ASCII)', ramp: '',
        color: `#${rt.buf.fg[i].toString(16).padStart(6, '0')}`, widgetName: rt.inst.name,
        rect: { x: toCss(p.x + col * p.cellW), y: toCss(p.y + row * p.cellH), w: toCss(p.cellW), h: toCss(p.cellH) }
      };
    }

    const pr = this.processor;
    if (!s.wallpaper || pr.cols === 0) return null;
    const col = Math.min(pr.cols - 1, Math.floor(fx * pr.cols));
    const row = Math.min(pr.rows - 1, Math.floor(fy * pr.rows));
    const i = row * pr.cols + col;
    const ch = atlas.charOf(pr.idx[i]);
    const code = ch.codePointAt(0) ?? 0;
    const ramp = this.rampChars();
    return {
      kind: 'wallpaper', col, row, cols: pr.cols, rows: pr.rows, char: ch, code, hex: `0x${code.toString(16).toUpperCase().padStart(2, '0')}`,
      rawLuma: pr.rawLuma[i], adjLuma: pr.luma[i], rampPos: pr.rampPos[i], rampLength: ramp.length, edge: pr.edgeMask[i] === 1,
      frame: pr.frameNumber, paletteId: s.settings.paletteId, ramp: ramp.join(''), color: `#${pr.fg[i].toString(16).padStart(6, '0')}`,
      rect: { x: (col / pr.cols) * rect.width, y: (row / pr.rows) * rect.height, w: rect.width / pr.cols, h: rect.height / pr.rows }
    };
  }

  /** Histogram of adjusted luminance over the current frame (for the debug view). */
  lumaHistogram(bins = 32): number[] {
    const out = new Array<number>(bins).fill(0);
    const l = this.processor.luma;
    for (let i = 0; i < this.processor.cols * this.processor.rows; i++) out[Math.min(bins - 1, Math.floor(l[i] * bins))]++;
    return out;
  }

  /** How many cells used each ramp character in the current frame. */
  charUsage(): { char: string; count: number }[] {
    const ramp = this.rampChars();
    const counts = new Array<number>(ramp.length).fill(0);
    const pos = this.processor.rampPos;
    for (let i = 0; i < this.processor.cols * this.processor.rows; i++) if (!this.processor.edgeMask[i]) counts[pos[i]]++;
    return ramp.map((char, k) => ({ char, count: counts[k] }));
  }

  get grid(): { cols: number; rows: number } {
    return { cols: this.processor.cols, rows: this.processor.rows };
  }

  /** Atlas size actually used, for diagnostics. */
  get atlasCellH(): number {
    return this.atlas?.gh ?? quantiseCellH(16);
  }

  /** Used by tests and the e2e check. */
  snapshotLayer(): { cols: number; rows: number; lines: string[] } {
    const pr = this.processor;
    const lines: string[] = [];
    for (let y = 0; y < pr.rows; y++) {
      let line = '';
      for (let x = 0; x < pr.cols; x++) line += this.atlas?.charOf(pr.idx[y * pr.cols + x]) ?? '?';
      lines.push(line);
    }
    return { cols: pr.cols, rows: pr.rows, lines };
  }

  destroy(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.clearTimeout(this.startTimer);
    if (this.sessionId) void window.asciiLive.video.control(this.sessionId, 'stop').catch(() => undefined);
    for (const u of this.unsubs) u();
    for (const rt of this.widgets.values()) rt.sandbox?.dispose();
    this.widgets.clear();
    this.renderer.dispose();
  }
}

export { sameGrid };
