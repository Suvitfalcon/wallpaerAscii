import type { RenderSettings, WallpaperRecord } from './render';
import type { AppInfo, AppSettings, PerformancePreset, ProfileSummary, SettingsKey } from './settings';
import type { RenderState, ThemeDef } from './state';
import type {
  DisplayInfo,
  FramePacket,
  GpuInfo,
  PerfReport,
  SdkFetchResult,
  StreamError,
  StreamRequest,
  StreamStarted,
  SystemData,
  WallpaperStatus
} from './system';
import type { CustomWidgetDef, WidgetCreateInput, WidgetLayout, WidgetPatch, WidgetPermission } from './widgets';

type Unsub = () => void;

/** The only surface the renderer can use to talk to the main process (exposed by the preload script). */
export interface AsciiLiveApi {
  getAppInfo(): Promise<AppInfo>;
  getSettings(): Promise<AppSettings>;
  setSetting<K extends SettingsKey>(key: K, value: AppSettings[K]): Promise<AppSettings>;
  onSettingsChanged(listener: (settings: AppSettings) => void): Unsub;

  listProfiles(): Promise<ProfileSummary[]>;
  createProfile(name: string): Promise<ProfileSummary[]>;
  activateProfile(id: number): Promise<ProfileSummary[]>;
  renameProfile(id: number, name: string): Promise<ProfileSummary[]>;
  deleteProfile(id: number): Promise<ProfileSummary[]>;

  window: { minimize(): void; toggleMaximize(): void; close(): void };

  /** Current render state (settings, wallpaper, widgets) for the active profile. */
  getState(): Promise<RenderState>;
  onState(listener: (state: RenderState) => void): Unsub;
  patchRender(patch: Partial<RenderSettings>): Promise<RenderState>;
  applyPreset(preset: Exclude<PerformancePreset, 'custom'>): Promise<RenderState>;
  onPause(listener: (paused: boolean, reasons: string[]) => void): Unsub;
  reportPerf(report: PerfReport): void;

  wallpaper: {
    pickAndImport(): Promise<WallpaperRecord | null>;
    list(): Promise<WallpaperRecord[]>;
    activate(id: number): Promise<RenderState>;
    remove(id: number): Promise<RenderState>;
    thumbnail(id: number): Promise<string | null>;
    status(): Promise<WallpaperStatus>;
    setEnabled(enabled: boolean): Promise<WallpaperStatus>;
    restoreOriginal(): Promise<WallpaperStatus>;
    onStatus(listener: (s: WallpaperStatus) => void): Unsub;
  };

  video: {
    start(req: StreamRequest): Promise<StreamStarted>;
    control(sessionId: number, action: 'pause' | 'play' | 'stop'): Promise<void>;
    onFrame(listener: (f: FramePacket) => void): Unsub;
    onError(listener: (e: StreamError) => void): Unsub;
  };

  widgets: {
    create(input: WidgetCreateInput): Promise<RenderState>;
    update(id: number, patch: WidgetPatch): Promise<RenderState>;
    setLayout(id: number, monitorId: string, layout: WidgetLayout | null): Promise<RenderState>;
    duplicate(id: number): Promise<RenderState>;
    remove(id: number): Promise<RenderState>;
  };
  custom: {
    list(): Promise<CustomWidgetDef[]>;
    save(def: Omit<CustomWidgetDef, 'id' | 'updatedAt'> & { id?: number }): Promise<CustomWidgetDef[]>;
    remove(id: number): Promise<CustomWidgetDef[]>;
    setPermissions(id: number, perms: WidgetPermission[]): Promise<CustomWidgetDef[]>;
  };

  themes: {
    list(): Promise<ThemeDef[]>;
    apply(id: number): Promise<RenderState>;
    saveCurrent(name: string): Promise<ThemeDef[]>;
    remove(id: number): Promise<ThemeDef[]>;
  };

  system: {
    get(): Promise<SystemData>;
    onSnapshot(listener: (s: SystemData) => void): Unsub;
    displays(): Promise<DisplayInfo[]>;
    gpu(): Promise<GpuInfo>;
  };

  sdk: {
    fetch(widgetId: number, url: string): Promise<SdkFetchResult>;
    fsRead(widgetId: number, name: string): Promise<string | null>;
    fsWrite(widgetId: number, name: string, data: string): Promise<boolean>;
    fsList(widgetId: number): Promise<string[]>;
  };

  data: {
    exportProfile(): Promise<string | null>;
    importProfile(): Promise<RenderState | null>;
  };

  audio: { requestCapture(): Promise<boolean> };
}
