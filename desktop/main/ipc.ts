import { app, BrowserWindow, ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron';
import { IPC } from '@shared/constants/ipc';
import type { AppInfo, AppSettings, SettingsKey } from '@shared/types/settings';
import type { GpuInfo, PerfReport } from '@shared/types/system';
import type { WidgetLayout } from '@shared/types/widgets';
import { validateCustomWidget } from '@shared/utils/widget-validate';
import { SCHEMA_VERSION } from './database';
import { listDisplays, type WallpaperManager } from './wallpaper-manager';
import type { ImportExportService } from './import-export';
import type { MediaService } from './media';
import type {
  CustomWidgetRepository, ProfileRepository, SettingsRepository, ThemeRepository, WallpaperRepository
} from './repositories';
import type { RenderStateService } from './render-state';
import type { SdkServices } from './sdk-services';
import type { VideoService } from './video-service';
import type { SystemMonitor } from '../../engines/system-engine/monitor.node';

export interface IpcDeps {
  settings: SettingsRepository;
  profiles: ProfileRepository;
  wallpapers: WallpaperRepository;
  custom: CustomWidgetRepository;
  themes: ThemeRepository;
  state: RenderStateService;
  media: MediaService;
  video: VideoService;
  manager: WallpaperManager;
  monitor: SystemMonitor;
  sdk: SdkServices;
  io: ImportExportService;
  databasePath: string;
  ffmpeg: { path: string; version: () => string };
  gpuName: () => string;
  isTrustedSender: (event: { senderFrame?: { url: string } | null }) => boolean;
  onSettingsApplied: (settings: AppSettings, key: SettingsKey) => void;
  broadcastSettings: (s: AppSettings) => void;
  afterStateChange: () => void;
}

export function registerIpc(d: IpcDeps): void {
  const handle = <T>(channel: string, fn: (event: IpcMainInvokeEvent, ...args: unknown[]) => T | Promise<T>) => {
    ipcMain.handle(channel, (event, ...args) => {
      if (!d.isTrustedSender(event)) throw new Error('Untrusted IPC sender');
      return fn(event, ...args);
    });
  };
  const origin = (e: IpcMainInvokeEvent) => e.sender.id;
  const windowOf = (wc: WebContents) => BrowserWindow.fromWebContents(wc);
  const profileId = () => d.profiles.active().id;

  handle(IPC.appInfo, (): AppInfo => ({
    name: app.getName(),
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    userDataPath: app.getPath('userData'),
    databasePath: d.databasePath,
    schemaVersion: SCHEMA_VERSION,
    ffmpegPath: d.ffmpeg.path,
    ffmpegVersion: d.ffmpeg.version()
  }));

  // ---- app settings ----
  handle(IPC.settingsGetAll, () => d.settings.getAll());
  handle(IPC.settingsSet, (_e, key, value) => {
    const k = key as SettingsKey;
    if (k === 'performancePreset' && value !== 'custom') {
      d.state.applyPreset(value as 'low' | 'balanced' | 'high');
      d.afterStateChange();
      return d.settings.getAll();
    }
    const updated = d.settings.set(k, value);
    d.onSettingsApplied(updated, k);
    d.broadcastSettings(updated);
    return updated;
  });

  // ---- profiles ----
  const switchedProfiles = () => {
    d.state.quality.reset();
    d.state.commit();
    d.afterStateChange();
  };
  handle(IPC.profilesList, () => d.profiles.list());
  handle(IPC.profilesCreate, (_e, name) => d.profiles.create(name));
  handle(IPC.profilesRename, (_e, id, name) => d.profiles.rename(id, name));
  handle(IPC.profilesActivate, (_e, id) => {
    const list = d.profiles.activate(id);
    switchedProfiles();
    return list;
  });
  handle(IPC.profilesDelete, (_e, id) => {
    const list = d.profiles.delete(id);
    switchedProfiles();
    return list;
  });

  // ---- render state ----
  handle(IPC.stateGet, () => d.state.build());
  handle(IPC.renderPatch, (e, patch) => d.state.patchRender(patch, origin(e)));
  handle(IPC.renderPreset, (e, preset) => {
    const s = d.state.applyPreset(preset as 'low' | 'balanced' | 'high', origin(e));
    return s;
  });

  // ---- wallpapers ----
  handle(IPC.wallpaperPick, async (e) => {
    const rec = await d.media.pickAndImport(windowOf(e.sender), profileId(), d.settings.getAll().copyMedia);
    if (rec) {
      d.state.commit();
      d.afterStateChange();
    }
    return rec;
  });
  handle(IPC.wallpaperList, () => d.wallpapers.list(profileId()));
  handle(IPC.wallpaperActivate, (e, id) => {
    if (typeof id !== 'number') throw new Error('Invalid id');
    d.wallpapers.activate(profileId(), id);
    return d.state.commit(origin(e));
  });
  handle(IPC.wallpaperRemove, async (e, id) => {
    if (typeof id !== 'number') throw new Error('Invalid id');
    const rec = d.wallpapers.remove(profileId(), id);
    if (rec) {
      d.media.forget(rec.id);
      await d.media.cleanup(rec).catch(() => undefined);
    }
    return d.state.commit(origin(e));
  });
  handle(IPC.wallpaperThumb, (_e, id) => {
    if (typeof id !== 'number') throw new Error('Invalid id');
    return d.media.thumbnail(id);
  });
  handle(IPC.wallpaperStatus, () => d.manager.status());
  handle(IPC.wallpaperSetEnabled, async (_e, enabled) => {
    if (typeof enabled !== 'boolean') throw new Error('enabled must be a boolean');
    d.settings.set('wallpaperEnabled', enabled);
    if (enabled) await d.manager.enable();
    else await d.manager.disable();
    if (enabled && !d.manager.isEnabled) d.settings.set('wallpaperEnabled', false);
    d.broadcastSettings(d.settings.getAll());
    d.afterStateChange();
    return d.manager.status();
  });
  handle(IPC.wallpaperRestore, async () => {
    await d.manager.restoreOriginal();
    return d.manager.status();
  });

  // ---- video ----
  handle(IPC.videoStart, (e, req) => d.video.start(e.sender, req));
  handle(IPC.videoControl, (e, id, action) => d.video.control(e.sender, id, action));

  // ---- widgets ----
  handle(IPC.widgetsCreate, (e, input) => {
    const s = d.state.createWidget(input as never, origin(e));
    d.afterStateChange();
    return s;
  });
  handle(IPC.widgetsUpdate, (e, id, patch) => {
    const s = d.state.updateWidget(id, patch, origin(e));
    d.afterStateChange();
    return s;
  });
  handle(IPC.widgetsLayout, (e, id, monitorId, layout) => d.state.setWidgetLayout(id, monitorId, layout as WidgetLayout | null, origin(e)));
  handle(IPC.widgetsDuplicate, (e, id) => d.state.duplicateWidget(id, origin(e)));
  handle(IPC.widgetsRemove, (e, id) => {
    const s = d.state.removeWidget(id, origin(e));
    d.afterStateChange();
    return s;
  });

  handle(IPC.customList, () => d.custom.list());
  handle(IPC.customSave, (_e, def) => {
    validateCustomWidget(def);
    const list = d.custom.save(def);
    d.state.commit();
    return list;
  });
  handle(IPC.customRemove, (_e, id) => {
    const list = d.custom.remove(id);
    d.state.commit();
    return list;
  });
  handle(IPC.customPermissions, (_e, id, perms) => {
    const list = d.custom.setPermissions(id, perms);
    d.state.commit();
    return list;
  });

  // ---- themes ----
  handle(IPC.themesList, () => d.themes.list());
  handle(IPC.themesApply, (e, id) => {
    const s = d.state.applyTheme(id, origin(e));
    d.broadcastSettings(d.settings.getAll());
    d.afterStateChange();
    return s;
  });
  handle(IPC.themesSave, (_e, name) => {
    const s = d.state.build();
    const first = s.widgets[0];
    return d.themes.save(name, {
      accent: s.accent,
      wallpaperColor: s.settings.colorMode,
      customColor: s.settings.customColor,
      widgetColor: first?.style.color ?? s.accent,
      widgetAccent: first?.style.accent ?? s.accent
    });
  });
  handle(IPC.themesDelete, (_e, id) => d.themes.remove(id));

  // ---- system ----
  handle(IPC.systemGet, () => d.monitor.snapshot);
  handle(IPC.systemDisplays, () => listDisplays());
  handle(IPC.systemGpu, (): GpuInfo => ({ featureStatus: app.getGPUFeatureStatus() as unknown as Record<string, string>, renderer: d.gpuName() }));

  // ---- sdk ----
  handle(IPC.sdkFetch, (_e, id, url) => d.sdk.fetch(id, url));
  handle(IPC.sdkFsRead, (_e, id, name) => d.sdk.fsRead(id, name));
  handle(IPC.sdkFsWrite, (_e, id, name, data) => d.sdk.fsWrite(id, name, data));
  handle(IPC.sdkFsList, (_e, id) => d.sdk.fsList(id));

  // ---- import / export ----
  handle(IPC.dataExport, (e) => d.io.exportToFile(windowOf(e.sender)));
  handle(IPC.dataImport, async (e) => {
    const done = await d.io.importFromFile(windowOf(e.sender));
    if (!done) return null;
    d.afterStateChange();
    void e;
    return d.state.build();
  });

  // ---- audio loopback ----
  handle(IPC.audioCapture, async (e) => {
    // getDisplayMedia needs a user gesture; executing with userGesture=true satisfies it for our own page.
    await e.sender.executeJavaScript('window.__alStartAudio ? window.__alStartAudio() : Promise.resolve(false)', true);
    return true;
  });

  // ---- fire-and-forget messages ----
  ipcMain.on(IPC.perfReport, (e: IpcMainEvent, report: PerfReport) => {
    if (!d.isTrustedSender(e) || typeof report !== 'object' || report === null) return;
    const r: PerfReport = {
      avgFrameMs: Number(report.avgFrameMs) || 0,
      fps: Number(report.fps) || 0,
      targetFps: Number(report.targetFps) || 0,
      monitorId: String(report.monitorId ?? '').slice(0, 64),
      visible: report.visible === true
    };
    d.manager.recordPerf(r);
    if (d.manager.isEnabled && !d.manager.isWallpaperContents(e.sender.id)) return;
    d.state.perf(r);
  });
  ipcMain.on(IPC.windowMinimize, (e) => BrowserWindow.fromWebContents(e.sender)?.minimize());
  ipcMain.on(IPC.windowToggleMaximize, (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win) win.isMaximized() ? win.unmaximize() : win.maximize();
  });
  ipcMain.on(IPC.windowClose, (e) => BrowserWindow.fromWebContents(e.sender)?.close());
}
