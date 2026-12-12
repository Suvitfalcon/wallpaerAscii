import type { AccentTheme, AppSettings, PerformancePreset } from '../types/settings';

export const DEFAULT_SETTINGS: AppSettings = {
  launchAtStartup: false,
  closeToTray: true,
  performancePreset: 'balanced',
  accentTheme: 'neon-green',
  customAccent: '#00ff66',
  batterySaver: true,
  wallpaperEnabled: false,
  monitorMode: 'all',
  disabledMonitors: [],
  pauseWhenObscured: true,
  copyMedia: true
};

export const PERFORMANCE_PRESETS: readonly PerformancePreset[] = ['low', 'balanced', 'high', 'custom'];

export const ACCENT_THEMES: Record<Exclude<AccentTheme, 'custom'>, { label: string; color: string }> = {
  'neon-green': { label: 'Neon Green', color: '#00ff66' },
  'electric-blue': { label: 'Electric Blue', color: '#2f9bff' },
  purple: { label: 'Purple', color: '#b266ff' },
  white: { label: 'White', color: '#f2f2f2' },
  monochrome: { label: 'Monochrome', color: '#9a9a9a' }
};

export const APP_TAGLINE = 'Every Frame. Every Character. Your Desktop.';
