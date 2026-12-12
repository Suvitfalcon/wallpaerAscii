import type { ThemeDef } from '../../shared/types/state';

export type BuiltinTheme = Omit<ThemeDef, 'id' | 'builtin'>;

/** Themes installed on first run. Each one sets the app accent, the wallpaper colour and widget colours together. */
export const BUILTIN_THEMES: BuiltinTheme[] = [
  { name: 'Neon Matrix', accent: '#00ff66', wallpaperColor: 'neon-green', customColor: '#00ff66', widgetColor: '#00ff66', widgetAccent: '#b8ffd6' },
  { name: 'Electric Blue', accent: '#2f9bff', wallpaperColor: 'electric-blue', customColor: '#2f9bff', widgetColor: '#2f9bff', widgetAccent: '#bfe0ff' },
  { name: 'Purple Haze', accent: '#b266ff', wallpaperColor: 'purple', customColor: '#b266ff', widgetColor: '#b266ff', widgetAccent: '#e3c9ff' },
  { name: 'Paper White', accent: '#f2f2f2', wallpaperColor: 'white', customColor: '#f2f2f2', widgetColor: '#f2f2f2', widgetAccent: '#ffffff' },
  { name: 'Monochrome', accent: '#9a9a9a', wallpaperColor: 'monochrome', customColor: '#b0b0b0', widgetColor: '#b0b0b0', widgetAccent: '#e0e0e0' },
  { name: 'Original Colours', accent: '#00ff66', wallpaperColor: 'original', customColor: '#00ff66', widgetColor: '#e8e8e8', widgetAccent: '#00ff66' },
  { name: 'Amber Terminal', accent: '#ffb000', wallpaperColor: 'custom', customColor: '#ffb000', widgetColor: '#ffb000', widgetAccent: '#ffe0a0' }
];
