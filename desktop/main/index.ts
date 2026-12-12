import { app, BrowserWindow, desktopCapturer, Menu, nativeImage, net, powerMonitor, session, shell, Tray } from 'electron';
import path from 'node:path';
import { IPC } from '@shared/constants/ipc';
import type { AppSettings, SettingsKey } from '@shared/types/settings';
import { ffmpegVersion, resolveFfmpegPath } from '../../engines/video-engine/ffmpeg.node';
import { SystemMonitor } from '../../engines/system-engine/monitor.node';
import { WeatherService } from '../../engines/system-engine/weather';
import { openDatabase } from './database';
import { ImportExportService } from './import-export';
import { registerIpc } from './ipc';
import { MediaService } from './media';
import { RenderStateService } from './render-state';
import {
  CustomWidgetRepository, KvRepository, ProfileRepository, RenderRepository, SettingsRepository, ThemeRepository, WallpaperRepository, WidgetRepository
} from './repositories';
import { SdkServices } from './sdk-services';
import { VideoService } from './video-service';
import { listDisplays, WallpaperManager } from './wallpaper-manager';

app.setName('ASCII LIVE');

const DEV_URL = process.env.VITE_DEV_SERVER_URL ?? null;
const START_HIDDEN = process.argv.includes('--hidden');
const RENDERER_HTML = path.join(__dirname, '../renderer/index.html');

let settingsWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let shutdownDone = false;
let closeToTray = true;
let manager: WallpaperManager;
let currentSettings: AppSettings;
let gpuName = '';
let settingsRepo: SettingsRepository;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showSettingsWindow());
  app.whenReady().then(bootstrap).catch((err) => {
    console.error('Fatal startup error:', err);
    app.exit(1);
  });
}

function isTrustedUrl(url: string): boolean {
  return DEV_URL ? url.startsWith(DEV_URL) : url.startsWith('file://');
}

function secureWebPreferences(preload: string): Electron.WebPreferences {
  return {
    preload,
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    spellcheck: false
  };
}

async function bootstrap(): Promise<void> {
  const userData = app.getPath('userData');
  const databasePath = path.join(userData, 'ascii-live.sqlite');
  const db = openDatabase(databasePath);
  const kv = new KvRepository(db);
  const settings = new SettingsRepository(db);
  settingsRepo = settings;
  const profiles = new ProfileRepository(db);
  const render = new RenderRepository(kv);
  const wallpapers = new WallpaperRepository(db);
  const widgets = new WidgetRepository(db);
  const custom = new CustomWidgetRepository(db);
  const themes = new ThemeRepository(db);
  themes.seed();

  const ffmpegPath = resolveFfmpegPath();
  let ffmpegVer = 'checking...';
  void ffmpegVersion(ffmpegPath).then((v) => (ffmpegVer = v));
  void app.getGPUInfo('basic').then((info) => {
    const devices = (info as { gpuDevice?: { active?: boolean; deviceString?: string }[] }).gpuDevice ?? [];
    gpuName = devices.find((d) => d.active)?.deviceString ?? devices[0]?.deviceString ?? '';
  }).catch(() => undefined);

  hardenSession();

  const state = new RenderStateService({ profiles, settings, render, wallpapers, widgets, custom, themes, kv });
  const media = new MediaService(ffmpegPath, path.join(userData, 'library'), wallpapers);
  const video = new VideoService(ffmpegPath, wallpapers);
  const weather = new WeatherService((url) => net.fetch(url) as never);
  const monitor = new SystemMonitor(weather, () => gpuName);
  const sdk = new SdkServices(custom, path.join(userData, 'widget-data'), (url, init) => net.fetch(url, init) as never);
  const io = new ImportExportService({ profiles, render, wallpapers, widgets, custom, state, monitorIds: () => listDisplays().map((d) => d.id) });

  currentSettings = settings.getAll();
  manager = new WallpaperManager({
    kv,
    userDataPath: userData,
    hostExePath: app.isPackaged
      ? path.join(process.resourcesPath, 'native', 'ascii-live-wallpaper-host.exe')
      : path.join(app.getAppPath(), 'native/windows-wallpaper-host/build/ascii-live-wallpaper-host.exe'),
    preloadPath: path.join(__dirname, '../preload/index.js'),
    devUrl: DEV_URL,
    rendererHtml: RENDERER_HTML,
    getSettings: () => currentSettings,
    secureWebPreferences
  });

  const broadcast = (channel: string, ...args: unknown[]) => {
    for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send(channel, ...args);
  };
  const syncNeeds = () => monitor.setNeeds(state.needs());
  const afterStateChange = () => {
    syncNeeds();
    const ids = listDisplays();
    const primary = ids.find((d) => d.primary)?.id;
    if (primary) state.syncMonitors(primary, ids.map((d) => d.id));
  };

  state.on('changed', (s, originId?: number) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.isDestroyed() || win.webContents.id === originId) continue;
      win.webContents.send(IPC.stateChanged, s);
    }
    syncNeeds();
  });
  manager.on('status', (s) => {
    if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.webContents.send(IPC.wallpaperStatusChanged, s);
    refreshTray();
  });
  monitor.on('snapshot', (snap) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.isDestroyed()) continue;
      if (win === settingsWindow && !win.isVisible()) continue;
      win.webContents.send(IPC.systemSnapshot, snap);
    }
  });

  registerIpc({
    settings, profiles, wallpapers, custom, themes, state, media, video, manager, monitor, sdk, io,
    databasePath,
    ffmpeg: { path: ffmpegPath, version: () => ffmpegVer },
    gpuName: () => gpuName,
    isTrustedSender: (event) => isTrustedUrl(event.senderFrame?.url ?? ''),
    onSettingsApplied: (s, key) => {
      currentSettings = s;
      applySettings(s, key, state);
    },
    broadcastSettings: (s) => {
      currentSettings = s;
      broadcast(IPC.settingsChanged, s);
      state.commit();
      refreshTray();
    },
    afterStateChange
  });

  setupAudioLoopback();
  applySettings(currentSettings, 'launchAtStartup', state);
  state.setOnBattery(powerMonitor.isOnBatteryPower());
  powerMonitor.on('on-battery', () => state.setOnBattery(true));
  powerMonitor.on('on-ac', () => state.setOnBattery(false));
  manager.wireSystemEvents();
  manager.on('monitors-changed', afterStateChange);

  afterStateChange();
  monitor.start();
  createTray();
  if (!START_HIDDEN) showSettingsWindow();
  if (currentSettings.wallpaperEnabled) void manager.enable();

  app.on('activate', () => showSettingsWindow());
  app.on('window-all-closed', () => {
    if (!closeToTray) app.quit();
  });
  app.on('before-quit', (event) => {
    quitting = true;
    if (shutdownDone) return;
    event.preventDefault();
    shutdownDone = true;
    monitor.stop();
    video.stopAll();
    void manager.shutdown().finally(() => {
      db.close();
      app.quit();
    });
  });
}

function applySettings(s: AppSettings, key: SettingsKey, state: RenderStateService): void {
  closeToTray = s.closeToTray;
  if (app.isPackaged && key === 'launchAtStartup') {
    app.setLoginItemSettings({ openAtLogin: s.launchAtStartup, args: s.launchAtStartup ? ['--hidden'] : [] });
  }
  if (key === 'monitorMode' || key === 'disabledMonitors') manager.scheduleReconcile(100);
  if (key === 'batterySaver' || key === 'accentTheme' || key === 'customAccent') state.commit();
}

/** Deny every permission request and block remote content; the app only ever loads its own UI. */
function hardenSession(): void {
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  app.on('web-contents-created', (_e, contents) => {
    contents.on('will-navigate', (event, url) => {
      if (!isTrustedUrl(url)) event.preventDefault();
    });
    contents.setWindowOpenHandler(({ url }) => {
      if (/^https:\/\//.test(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
  });
}

/** Lets our own pages capture the system audio output (for the music visualizer) without a picker. */
function setupAudioLoopback(): void {
  session.defaultSession.setDisplayMediaRequestHandler(
    async (request, callback) => {
      try {
        if (!isTrustedUrl(request.frame?.url ?? '')) return callback({});
        const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
        if (!sources[0]) return callback({});
        callback({ video: sources[0], audio: 'loopback' });
      } catch {
        callback({});
      }
    },
    { useSystemPicker: false }
  );
}

function showSettingsWindow(): void {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    if (settingsWindow.isMinimized()) settingsWindow.restore();
    settingsWindow.show();
    settingsWindow.focus();
    return;
  }

  settingsWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1080,
    minHeight: 680,
    show: false,
    frame: false,
    backgroundColor: '#0a0a0a',
    title: 'ASCII LIVE',
    webPreferences: secureWebPreferences(path.join(__dirname, '../preload/index.js'))
  });

  settingsWindow.once('ready-to-show', () => settingsWindow?.show());
  settingsWindow.on('close', (event) => {
    if (!quitting && closeToTray) {
      event.preventDefault();
      settingsWindow?.hide();
    }
  });
  settingsWindow.on('closed', () => {
    settingsWindow = null;
  });

  if (DEV_URL) void settingsWindow.loadURL(DEV_URL);
  else void settingsWindow.loadFile(RENDERER_HTML);
}

function createTray(): void {
  const size = 16;
  const buf = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const edge = i % size === 0 || i % size === size - 1 || i < size || i >= size * (size - 1);
    buf.writeUInt8(edge ? 0x66 : 0x22, i * 4);
    buf.writeUInt8(0xff, i * 4 + 1);
    buf.writeUInt8(0x00, i * 4 + 2);
    buf.writeUInt8(0xff, i * 4 + 3);
  }
  tray = new Tray(nativeImage.createFromBitmap(buf, { width: size, height: size }));
  tray.setToolTip('ASCII LIVE');
  tray.on('click', showSettingsWindow);
  refreshTray();
}

function refreshTray(): void {
  if (!tray) return;
  const enabled = currentSettings?.wallpaperEnabled ?? false;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open ASCII LIVE', click: showSettingsWindow },
      {
        label: enabled ? 'Turn live wallpaper off' : 'Turn live wallpaper on',
        enabled: manager?.supported ?? false,
        click: () => {
          const next = !enabled;
          void (next ? manager.enable() : manager.disable()).then(() => {
            currentSettings = settingsRepo.set('wallpaperEnabled', manager.isEnabled);
            for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send(IPC.settingsChanged, currentSettings);
            refreshTray();
          });
        }
      },
      { type: 'separator' },
      { label: 'Quit ASCII LIVE (restores your wallpaper)', click: () => app.quit() }
    ])
  );
}
