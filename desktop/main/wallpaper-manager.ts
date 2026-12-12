import { BrowserWindow, powerMonitor, screen, type Display } from 'electron';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { IPC } from '@shared/constants/ipc';
import type { AppSettings } from '@shared/types/settings';
import type { DisplayInfo, PerfReport, WallpaperStatus, WindowStatus } from '@shared/types/system';
import { HostClient, type HostMessage } from './host-client';
import type { KvRepository } from './repositories';
import { planReconcile, sameRect, type DisplayRect } from './reconcile';

export interface ManagerDeps {
  kv: KvRepository;
  userDataPath: string;
  hostExePath: string;
  preloadPath: string;
  /** Dev server URL, or null in production. */
  devUrl: string | null;
  rendererHtml: string;
  getSettings: () => AppSettings;
  secureWebPreferences: (preload: string) => Electron.WebPreferences;
}

interface Managed {
  id: string;
  win: BrowserWindow;
  hwnd: string;
  rect: { x: number; y: number; w: number; h: number };
  attached: boolean;
  reasons: Set<string>;
  fps: number;
}

export function displayLabel(d: Display, primary: boolean): string {
  return `${Math.round(d.size.width * d.scaleFactor)}x${Math.round(d.size.height * d.scaleFactor)} at ${Math.round(d.scaleFactor * 100)}%${primary ? ' (primary)' : ''}`;
}

export function listDisplays(): DisplayInfo[] {
  const primaryId = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d) => ({
    id: String(d.id),
    label: displayLabel(d, d.id === primaryId),
    primary: d.id === primaryId,
    x: d.bounds.x,
    y: d.bounds.y,
    width: d.bounds.width,
    height: d.bounds.height,
    scaleFactor: d.scaleFactor,
    pxWidth: Math.round(d.size.width * d.scaleFactor),
    pxHeight: Math.round(d.size.height * d.scaleFactor)
  }));
}

function physicalRect(d: Display): { x: number; y: number; w: number; h: number } {
  const r = process.platform === 'win32' ? screen.dipToScreenRect(null, d.bounds) : d.bounds;
  return { x: r.x, y: r.y, w: r.width, h: r.height };
}

/**
 * Owns one frameless window per monitor and hands each to the native host, which places it in the
 * Windows wallpaper layer (behind desktop icons). Nothing else on the desktop is touched.
 */
export class WallpaperManager extends EventEmitter {
  private host: HostClient | null = null;
  private readonly windows = new Map<string, Managed>();
  private enabled = false;
  private busy: Promise<void> = Promise.resolve();
  private reconcileTimer: NodeJS.Timeout | null = null;
  private hostMode = '';
  private hostBuild = 0;
  private message = '';
  private fpsByMonitor = new Map<string, number>();
  private globalReasons = new Set<string>();
  private recovering = false;

  constructor(private readonly d: ManagerDeps) {
    super();
    this.message = this.supported ? 'Off' : 'Live wallpaper hosting needs Windows 10 or 11. Preview and editing still work here.';
  }

  get supported(): boolean {
    return process.platform === 'win32' && fs.existsSync(this.d.hostExePath);
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  originalWallpaper(): string | null {
    return this.d.kv.get<string | null>('originalWallpaper', null);
  }

  status(): WallpaperStatus {
    const windows: WindowStatus[] = [...this.windows.values()].map((w) => ({
      monitorId: w.id,
      attached: w.attached,
      paused: w.reasons.size > 0 || this.globalReasons.size > 0,
      pauseReasons: [...w.reasons, ...this.globalReasons],
      fps: this.fpsByMonitor.get(w.id) ?? 0
    }));
    return {
      supported: this.supported,
      enabled: this.enabled,
      hostRunning: !!this.host?.running,
      hostMode: this.hostMode,
      hostBuild: this.hostBuild,
      windows,
      originalWallpaper: this.originalWallpaper(),
      message: this.message
    };
  }

  private emitStatus(): void {
    this.emit('status', this.status());
  }

  /** Serialises enable/disable/reconcile so overlapping triggers never race. */
  private queue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.busy.then(fn, fn);
    this.busy = run.then(() => undefined, () => undefined);
    return run;
  }

  async enable(): Promise<void> {
    return this.queue(async () => {
      if (!this.supported) {
        this.message = 'Live wallpaper hosting needs Windows 10 or 11 and the native host (ascii-live-wallpaper-host.exe).';
        this.emitStatus();
        return;
      }
      try {
        await this.ensureHost();
        await this.rememberOriginal();
        this.enabled = true;
        await this.reconcileNow(true);
        this.message = this.windows.size > 0 ? 'Running' : 'No monitors selected';
      } catch (e) {
        this.enabled = false;
        this.message = `Could not start: ${e instanceof Error ? e.message : String(e)}`;
        await this.teardownWindows();
      }
      this.emitStatus();
    });
  }

  async disable(): Promise<void> {
    return this.queue(async () => {
      this.enabled = false;
      await this.teardownWindows();
      await this.restoreOriginalNow();
      await this.stopHost();
      this.message = 'Off';
      this.emitStatus();
    });
  }

  /** Called when the app quits: windows go away and the user's wallpaper is repainted. */
  async shutdown(): Promise<void> {
    return this.queue(async () => {
      this.enabled = false;
      if (this.reconcileTimer) clearTimeout(this.reconcileTimer);
      await this.teardownWindows();
      await this.restoreOriginalNow();
      await this.stopHost();
    });
  }

  async restoreOriginal(): Promise<void> {
    return this.queue(async () => {
      await this.restoreOriginalNow();
      this.emitStatus();
    });
  }

  scheduleReconcile(delay = 600): void {
    if (!this.enabled) return;
    if (this.reconcileTimer) clearTimeout(this.reconcileTimer);
    this.reconcileTimer = setTimeout(() => void this.queue(() => this.reconcileNow(false)).then(() => this.emitStatus()), delay);
  }

  setGlobalPause(reason: string, on: boolean): void {
    const had = this.globalReasons.has(reason);
    if (on === had) return;
    if (on) this.globalReasons.add(reason);
    else this.globalReasons.delete(reason);
    for (const w of this.windows.values()) this.pushPause(w);
    this.emitStatus();
  }

  recordPerf(r: PerfReport): void {
    this.fpsByMonitor.set(r.monitorId, r.fps);
  }

  /** The wallpaper window that sent an IPC message, if any. */
  isWallpaperContents(id: number): boolean {
    for (const w of this.windows.values()) if (!w.win.isDestroyed() && w.win.webContents.id === id) return true;
    return false;
  }

  contents(): Electron.WebContents[] {
    return [...this.windows.values()].filter((w) => !w.win.isDestroyed()).map((w) => w.win.webContents);
  }

  // ---- host process -------------------------------------------------------------------------------------------

  private async ensureHost(): Promise<HostClient> {
    if (this.host?.running) return this.host;
    const host = new HostClient(this.d.hostExePath);
    host.on('event', (m: HostMessage) => this.onHostEvent(m));
    host.on('exit', () => {
      if (this.host === host) this.host = null;
      if (this.enabled && !this.recovering) void this.recoverHost();
    });
    this.host = host;
    const ready = await host.start();
    this.hostMode = String(ready.mode ?? '');
    this.hostBuild = Number(ready.build ?? 0);
    return host;
  }

  private async stopHost(): Promise<void> {
    const h = this.host;
    this.host = null;
    if (h) await h.stop();
  }

  private async recoverHost(): Promise<void> {
    this.recovering = true;
    try {
      await new Promise((r) => setTimeout(r, 1000));
      await this.queue(async () => {
        if (!this.enabled) return;
        await this.teardownWindows(false);
        await this.ensureHost();
        await this.reconcileNow(true);
        this.message = 'Running (host restarted)';
      });
    } catch (e) {
      this.message = `Host stopped: ${e instanceof Error ? e.message : String(e)}`;
      this.enabled = false;
    } finally {
      this.recovering = false;
      this.emitStatus();
    }
  }

  private onHostEvent(m: HostMessage): void {
    switch (m.event) {
      case 'reattached': {
        const lost = Array.isArray(m.lost) ? (m.lost as string[]) : [];
        const lostIds = [...this.windows.values()].filter((w) => lost.includes(w.hwnd)).map((w) => w.id);
        if (lostIds.length > 0) {
          void this.queue(async () => {
            for (const id of lostIds) await this.destroyWindow(id, false);
            await this.reconcileNow(false);
          }).then(() => this.emitStatus());
        }
        break;
      }
      case 'display-changed':
        this.scheduleReconcile();
        break;
      case 'session':
        this.setGlobalPause('locked', m.state === 'lock');
        break;
      case 'obscured': {
        const mons = Array.isArray(m.monitors) ? (m.monitors as { x: number; y: number; w: number; h: number; obscured: boolean }[]) : [];
        const pauseOn = this.d.getSettings().pauseWhenObscured;
        for (const w of this.windows.values()) {
          const match = mons.find((mon) => sameRect(mon, w.rect));
          this.setReason(w, 'covered', !!match && match.obscured && pauseOn);
        }
        this.emitStatus();
        break;
      }
      default:
        break;
    }
  }

  // ---- windows ------------------------------------------------------------------------------------------------

  private async reconcileNow(forceAll: boolean): Promise<void> {
    if (!this.enabled || !this.host) return;
    const screens = screen.getAllDisplays();
    const primaryId = screen.getPrimaryDisplay().id;
    const rects: DisplayRect[] = screens.map((d) => ({ id: String(d.id), primary: d.id === primaryId, ...physicalRect(d) }));
    const s = this.d.getSettings();
    const plan = planReconcile(
      rects,
      [...this.windows.values()].map((w) => ({ id: w.id, ...w.rect })),
      { mode: s.monitorMode, disabled: s.disabledMonitors }
    );
    for (const id of plan.remove) await this.destroyWindow(id, true);
    for (const r of plan.create) await this.createWindow(r, screens.find((d) => String(d.id) === r.id)!);
    for (const r of plan.move) {
      const w = this.windows.get(r.id);
      if (!w) continue;
      await this.host.request('move', { hwnd: w.hwnd, x: r.x, y: r.y, w: r.w, h: r.h });
      w.rect = { x: r.x, y: r.y, w: r.w, h: r.h };
    }
    if (forceAll) for (const w of this.windows.values()) await this.host.request('move', { hwnd: w.hwnd, ...w.rect }).catch(() => undefined);
    this.emit('monitors-changed');
  }

  private async createWindow(r: DisplayRect, display: Display): Promise<void> {
    const host = this.host;
    if (!host) return;
    const win = new BrowserWindow({
      x: display.bounds.x,
      y: display.bounds.y,
      width: display.bounds.width,
      height: display.bounds.height,
      show: false,
      frame: false,
      skipTaskbar: true,
      focusable: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      hasShadow: false,
      backgroundColor: '#000000',
      title: 'ASCII LIVE Wallpaper',
      webPreferences: { ...this.d.secureWebPreferences(this.d.preloadPath), backgroundThrottling: false }
    });
    const query = { mode: 'wallpaper', monitor: r.id };
    try {
      if (this.d.devUrl) await win.loadURL(`${this.d.devUrl}?${new URLSearchParams(query).toString()}`);
      else await win.loadFile(this.d.rendererHtml, { query });
      const buf = win.getNativeWindowHandle();
      const hwnd = buf.length >= 8 ? buf.readBigUInt64LE(0).toString() : String(buf.readUInt32LE(0));
      const m: Managed = { id: r.id, win, hwnd, rect: { x: r.x, y: r.y, w: r.w, h: r.h }, attached: false, reasons: new Set(), fps: 0 };
      this.windows.set(r.id, m);
      await host.request('attach', { hwnd, x: r.x, y: r.y, w: r.w, h: r.h });
      m.attached = true;
      win.on('closed', () => {
        if (this.windows.get(r.id)?.win === win) this.windows.delete(r.id);
      });
      this.pushPause(m);
    } catch (e) {
      this.windows.delete(r.id);
      if (!win.isDestroyed()) win.destroy();
      throw e;
    }
  }

  private async destroyWindow(id: string, detach: boolean): Promise<void> {
    const w = this.windows.get(id);
    if (!w) return;
    this.windows.delete(id);
    if (detach && this.host?.running) await this.host.request('detach', { hwnd: w.hwnd }).catch(() => undefined);
    if (!w.win.isDestroyed()) w.win.destroy();
  }

  private async teardownWindows(detach = true): Promise<void> {
    for (const id of [...this.windows.keys()]) await this.destroyWindow(id, detach);
  }

  private setReason(w: Managed, reason: string, on: boolean): void {
    if (on === w.reasons.has(reason)) return;
    if (on) w.reasons.add(reason);
    else w.reasons.delete(reason);
    this.pushPause(w);
  }

  private pushPause(w: Managed): void {
    if (w.win.isDestroyed()) return;
    const reasons = [...w.reasons, ...this.globalReasons];
    w.win.webContents.send(IPC.renderPause, reasons.length > 0, reasons);
  }

  // ---- original wallpaper -------------------------------------------------------------------------------------

  private async rememberOriginal(): Promise<void> {
    if (!this.host) return;
    const stored = this.d.kv.get<string | null>('originalWallpaper', null);
    if (stored !== null) return;
    const r = await this.host.request('get-wallpaper');
    const p = typeof r.path === 'string' ? r.path : '';
    this.d.kv.set('originalWallpaper', p);
    try {
      fs.writeFileSync(path.join(this.d.userDataPath, 'original-wallpaper.txt'), p, 'utf8');
    } catch (e) {
      console.warn('Could not save original wallpaper path', e);
    }
  }

  private async restoreOriginalNow(): Promise<void> {
    const p = this.d.kv.get<string | null>('originalWallpaper', null);
    if (p === null || !this.supported) return;
    try {
      const host = this.host?.running ? this.host : await this.ensureHost();
      await host.request('set-wallpaper', { path: p });
    } catch (e) {
      console.warn('Could not restore the original wallpaper', e);
    }
  }

  // ---- OS event wiring ----------------------------------------------------------------------------------------

  wireSystemEvents(): void {
    const re = () => this.scheduleReconcile();
    screen.on('display-added', re);
    screen.on('display-removed', re);
    screen.on('display-metrics-changed', re);
    powerMonitor.on('lock-screen', () => this.setGlobalPause('locked', true));
    powerMonitor.on('unlock-screen', () => this.setGlobalPause('locked', false));
    powerMonitor.on('suspend', () => this.setGlobalPause('sleeping', true));
    powerMonitor.on('resume', () => {
      this.setGlobalPause('sleeping', false);
      this.scheduleReconcile(1500);
    });
  }
}
