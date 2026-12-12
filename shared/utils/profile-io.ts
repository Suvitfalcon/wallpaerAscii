import type { MediaInfo, MediaType, RenderSettings } from '../types/render';
import type { CustomWidgetDef, WidgetLayout, WidgetStyle, WidgetType } from '../types/widgets';
import { validateRenderPatch } from './render-validate';
import { DEFAULT_WIDGET_STYLE, validateConfig, validateCustomWidget, validateLayout, validateStylePatch, validateWidgetType } from './widget-validate';

export const EXPORT_FORMAT = 'ascii-live-profile';
export const EXPORT_VERSION = 1;
export const MAX_IMPORT_BYTES = 4 * 1024 * 1024;

export interface ExportedWidget {
  type: WidgetType;
  name: string;
  config: Record<string, unknown>;
  style: WidgetStyle;
  visible: boolean;
  locked: boolean;
  opacity: number;
  refreshMs: number;
  /** Layout shared by all monitors on import (monitor ids differ between machines). */
  layout: WidgetLayout;
}

export interface ExportedProfile {
  format: typeof EXPORT_FORMAT;
  version: typeof EXPORT_VERSION;
  name: string;
  render: Partial<RenderSettings>;
  wallpaper: { sourcePath: string; originalName: string; type: MediaType; info: MediaInfo } | null;
  widgets: ExportedWidget[];
  customWidgets: Pick<CustomWidgetDef, 'name' | 'kind' | 'definition' | 'language'>[];
}

function obj(v: unknown, what: string): Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error(`${what} must be an object`);
  return v as Record<string, unknown>;
}

function str(v: unknown, what: string, max: number): string {
  if (typeof v !== 'string' || v.length < 1 || v.length > max) throw new Error(`${what} must be 1–${max} characters`);
  return v;
}

function num(v: unknown, what: string, lo: number, hi: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new Error(`${what} is out of range`);
  return v;
}

/** Parses and strictly validates an exported profile. Throws a readable error for anything unexpected. */
export function parseProfileImport(text: string): ExportedProfile {
  if (text.length > MAX_IMPORT_BYTES) throw new Error('That file is too large to be a profile');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON');
  }
  const o = obj(raw, 'Profile');
  if (o.format !== EXPORT_FORMAT) throw new Error('This is not an ASCII LIVE profile file');
  if (o.version !== EXPORT_VERSION) throw new Error(`Unsupported profile version ${String(o.version)}`);

  const widgetsRaw = o.widgets ?? [];
  if (!Array.isArray(widgetsRaw) || widgetsRaw.length > 100) throw new Error('A profile can hold up to 100 widgets');
  const customRaw = o.customWidgets ?? [];
  if (!Array.isArray(customRaw) || customRaw.length > 50) throw new Error('A profile can hold up to 50 custom widgets');

  let wallpaper: ExportedProfile['wallpaper'] = null;
  if (o.wallpaper !== null && o.wallpaper !== undefined) {
    const w = obj(o.wallpaper, 'wallpaper');
    if (w.type !== 'video' && w.type !== 'image') throw new Error('wallpaper.type is invalid');
    const i = obj(w.info, 'wallpaper.info');
    wallpaper = {
      sourcePath: str(w.sourcePath, 'wallpaper.sourcePath', 1024),
      originalName: str(w.originalName, 'wallpaper.originalName', 120),
      type: w.type,
      info: {
        width: num(i.width, 'width', 1, 20000),
        height: num(i.height, 'height', 1, 20000),
        aspect: num(i.aspect, 'aspect', 0.05, 20),
        fps: num(i.fps, 'fps', 1, 240),
        durationSec: num(i.durationSec, 'duration', 0, 1e7),
        codec: str(i.codec, 'codec', 40)
      }
    };
  }

  const widgets: ExportedWidget[] = widgetsRaw.map((wr, n) => {
    const w = obj(wr, `widget ${n}`);
    const style = { ...DEFAULT_WIDGET_STYLE, ...validateStylePatch(w.style ?? {}) };
    return {
      type: validateWidgetType(w.type),
      name: str(w.name, 'widget name', 40),
      config: validateConfig(w.config ?? {}),
      style,
      visible: w.visible !== false,
      locked: w.locked === true,
      opacity: num(w.opacity ?? 1, 'opacity', 0.05, 1),
      refreshMs: Math.round(num(w.refreshMs ?? 1000, 'refreshMs', 100, 60000)),
      layout: validateLayout(w.layout)
    };
  });

  const customWidgets = customRaw.map((cr) => {
    const c = validateCustomWidget({ ...obj(cr, 'custom widget'), permissions: [] });
    return { name: c.name, kind: c.kind, definition: c.definition, language: c.language };
  });

  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    name: str(o.name, 'profile name', 48),
    render: validateRenderPatch(o.render ?? {}),
    wallpaper,
    widgets,
    customWidgets
  };
}
