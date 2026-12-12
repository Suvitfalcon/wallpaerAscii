import type {
  BorderStyle,
  CustomWidgetDef,
  PanelDefinition,
  WidgetLayout,
  WidgetPatch,
  WidgetPermission,
  WidgetStyle,
  WidgetType
} from '../types/widgets';

export const WIDGET_TYPES: readonly WidgetType[] = [
  'clock', 'calendar', 'cpu', 'ram', 'gpu', 'network', 'weather', 'music', 'goals', 'battery', 'storage', 'terminal', 'panel', 'code'
];
export const BORDER_STYLES: readonly BorderStyle[] = ['plain', 'double', 'dots', 'rounded', 'none'];
export const MAX_CONFIG_BYTES = 64 * 1024;
export const MAX_CODE_BYTES = 200 * 1024;

const HEX = /^#[0-9a-fA-F]{6}$/;

export const DEFAULT_WIDGET_STYLE: WidgetStyle = {
  border: 'plain',
  fill: '#-',
  color: '#00ff66',
  accent: '#b8ffd6',
  fontSize: 14
};

function clamp(n: unknown, lo: number, hi: number, name: string): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error(`${name} must be a number`);
  return Math.min(hi, Math.max(lo, n));
}

export function validateWidgetType(t: unknown): WidgetType {
  if (typeof t !== 'string' || !WIDGET_TYPES.includes(t as WidgetType)) throw new Error('Unknown widget type');
  return t as WidgetType;
}

export function validateLayout(l: unknown): WidgetLayout {
  if (typeof l !== 'object' || l === null) throw new Error('Layout must be an object');
  const o = l as Record<string, unknown>;
  return {
    x: clamp(o.x, -0.5, 1.5, 'x'),
    y: clamp(o.y, -0.5, 1.5, 'y'),
    w: clamp(o.w, 0.03, 1.5, 'w'),
    h: clamp(o.h, 0.03, 1.5, 'h'),
    z: Math.round(clamp(o.z ?? 0, -1000, 1000, 'z'))
  };
}

export function validateStylePatch(s: unknown): Partial<WidgetStyle> {
  if (typeof s !== 'object' || s === null) throw new Error('Style must be an object');
  const out: Partial<WidgetStyle> = {};
  for (const [k, v] of Object.entries(s as Record<string, unknown>)) {
    switch (k) {
      case 'border':
        if (typeof v !== 'string' || !BORDER_STYLES.includes(v as BorderStyle)) throw new Error('border is invalid');
        out.border = v as BorderStyle;
        break;
      case 'fill':
        if (typeof v !== 'string' || Array.from(v).length !== 2 || /[^\x21-\x7e]/.test(v)) {
          throw new Error('fill must be two visible ASCII characters');
        }
        out.fill = v;
        break;
      case 'color':
      case 'accent':
        if (typeof v !== 'string' || !HEX.test(v)) throw new Error(`${k} must be #RRGGBB`);
        out[k] = v.toLowerCase();
        break;
      case 'fontSize':
        out.fontSize = Math.round(clamp(v, 8, 40, 'fontSize'));
        break;
      default:
        throw new Error(`Unknown style key: ${k}`);
    }
  }
  return out;
}

export function validateConfig(c: unknown): Record<string, unknown> {
  if (typeof c !== 'object' || c === null || Array.isArray(c)) throw new Error('Config must be an object');
  const json = JSON.stringify(c);
  if (json.length > MAX_CONFIG_BYTES) throw new Error('Widget config is too large');
  return JSON.parse(json) as Record<string, unknown>;
}

export function validateWidgetPatch(p: unknown): WidgetPatch {
  if (typeof p !== 'object' || p === null) throw new Error('Patch must be an object');
  const out: WidgetPatch = {};
  for (const [k, v] of Object.entries(p as Record<string, unknown>)) {
    switch (k) {
      case 'name':
        if (typeof v !== 'string' || v.trim().length < 1 || v.length > 40) throw new Error('name must be 1–40 characters');
        out.name = v.trim();
        break;
      case 'config':
        out.config = validateConfig(v);
        break;
      case 'visible':
      case 'locked':
        if (typeof v !== 'boolean') throw new Error(`${k} must be a boolean`);
        out[k] = v;
        break;
      case 'opacity':
        out.opacity = clamp(v, 0.05, 1, 'opacity');
        break;
      case 'refreshMs':
        out.refreshMs = Math.round(clamp(v, 100, 60000, 'refreshMs'));
        break;
      case 'style':
        out.style = validateStylePatch(v);
        break;
      default:
        throw new Error(`Unknown widget field: ${k}`);
    }
  }
  return out;
}

export function validatePermissions(p: unknown): WidgetPermission[] {
  if (!Array.isArray(p)) throw new Error('permissions must be a list');
  const out = new Set<WidgetPermission>();
  for (const v of p) {
    if (v !== 'network' && v !== 'filesystem') throw new Error('Unknown permission');
    out.add(v);
  }
  return [...out];
}

export function validatePanelDefinition(json: string): PanelDefinition {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error('Panel definition is not valid JSON');
  }
  if (typeof raw !== 'object' || raw === null) throw new Error('Panel definition must be an object');
  const o = raw as Record<string, unknown>;
  if (typeof o.title !== 'string' || o.title.length > 40) throw new Error('Panel title must be up to 40 characters');
  if (!Array.isArray(o.rows) || o.rows.length > 24) throw new Error('Panel needs up to 24 rows');
  const rows = o.rows.map((r) => {
    const row = r as Record<string, unknown>;
    if (typeof row.label !== 'string' || row.label.length > 24) throw new Error('Row label is invalid');
    if (typeof row.source !== 'string' || row.source.length > 40) throw new Error('Row source is invalid');
    if (row.display !== 'value' && row.display !== 'bar' && row.display !== 'spark') throw new Error('Row display is invalid');
    return { label: row.label, source: row.source, display: row.display } as PanelDefinition['rows'][number];
  });
  return { title: o.title, rows };
}

export function validateCustomWidget(input: unknown): Omit<CustomWidgetDef, 'id' | 'updatedAt'> {
  if (typeof input !== 'object' || input === null) throw new Error('Custom widget must be an object');
  const o = input as Record<string, unknown>;
  if (typeof o.name !== 'string' || o.name.trim().length < 1 || o.name.length > 40) throw new Error('Name must be 1–40 characters');
  if (o.kind !== 'builder' && o.kind !== 'code') throw new Error('kind is invalid');
  if (typeof o.definition !== 'string' || o.definition.length > MAX_CODE_BYTES) throw new Error('Definition is missing or too large');
  const language = o.language === 'ts' ? 'ts' : 'js';
  if (o.kind === 'builder') validatePanelDefinition(o.definition);
  return {
    name: o.name.trim(),
    kind: o.kind,
    definition: o.definition,
    language,
    permissions: o.kind === 'code' ? validatePermissions(o.permissions ?? []) : []
  };
}
