import type { ColorMode, EffectiveRender, RenderSettings, WallpaperRecord } from './render';
import type { PerformancePreset } from './settings';
import type { CustomWidgetDef, WidgetInstance } from './widgets';

export interface RenderState {
  rev: number;
  profileId: number;
  profileName: string;
  wallpaper: WallpaperRecord | null;
  settings: RenderSettings;
  effective: EffectiveRender;
  preset: PerformancePreset;
  accent: string;
  widgets: WidgetInstance[];
  customWidgets: CustomWidgetDef[];
}

export interface ThemeDef {
  id: number;
  name: string;
  builtin: boolean;
  accent: string;
  wallpaperColor: ColorMode;
  customColor: string;
  widgetColor: string;
  widgetAccent: string;
}
