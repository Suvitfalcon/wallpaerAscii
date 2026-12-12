export type PerformancePreset = 'low' | 'balanced' | 'high' | 'custom';

export type AccentTheme = 'neon-green' | 'electric-blue' | 'purple' | 'white' | 'monochrome' | 'custom';

export interface AppSettings {
  /** Register ASCII LIVE to start with Windows (user-controlled, off by default). */
  launchAtStartup: boolean;
  /** Closing the settings window hides it to the tray; the app and the wallpaper keep running. */
  closeToTray: boolean;
  performancePreset: PerformancePreset;
  accentTheme: AccentTheme;
  /** Hex colour used when accentTheme === 'custom'. */
  customAccent: string;
  /** Reduce frame rate / quality on battery power. */
  batterySaver: boolean;
  /** Whether the live wallpaper is switched on. Restored after restarting Windows. */
  wallpaperEnabled: boolean;
  /** Which monitors get the wallpaper. */
  monitorMode: 'all' | 'primary';
  /** Monitor ids switched off by the user. */
  disabledMonitors: string[];
  /** Pause rendering on a monitor while a window covers it. */
  pauseWhenObscured: boolean;
  /** Copy imported media into the app library so the wallpaper survives the original being moved. */
  copyMedia: boolean;
}

export type SettingsKey = keyof AppSettings;

export interface ProfileSummary {
  id: number;
  name: string;
  isActive: boolean;
  createdAt: string;
}

export interface AppInfo {
  name: string;
  version: string;
  platform: string;
  arch: string;
  electron: string;
  chrome: string;
  node: string;
  userDataPath: string;
  databasePath: string;
  schemaVersion: number;
  ffmpegPath: string;
  ffmpegVersion: string;
}
