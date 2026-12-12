import { DEFAULT_RENDER_SETTINGS, MAX_CUSTOM_PALETTE, RENDER_LIMITS } from '../constants/render';
import type { ColorMode, FitMode, PaletteId, RenderSettings, ResolutionCap } from '../types/render';

const HEX = /^#[0-9a-fA-F]{6}$/;
const FONT = /^[\w\s,'"\-.]{1,120}$/;
const COLOR_MODES: ColorMode[] = ['neon-green', 'electric-blue', 'purple', 'white', 'monochrome', 'original', 'custom'];
const PALETTES: PaletteId[] = ['standard', 'extended', 'blocks', 'binary', 'custom'];
const FITS: FitMode[] = ['contain', 'cover', 'stretch'];
const RESOLUTIONS: ResolutionCap[] = ['native', '1080p', '720p', '480p'];

function num(key: keyof typeof RENDER_LIMITS, v: unknown, int = false): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${key} must be a number`);
  const [lo, hi] = RENDER_LIMITS[key];
  const clamped = Math.min(hi, Math.max(lo, v));
  return int ? Math.round(clamped) : clamped;
}

function oneOf<T extends string>(name: string, v: unknown, list: readonly T[]): T {
  if (typeof v !== 'string' || !list.includes(v as T)) throw new Error(`${name} is invalid`);
  return v as T;
}

/** Removes duplicates and control characters from a user palette and enforces the size limit. */
export function cleanPalette(input: string): string {
  const seen = new Set<string>();
  for (const ch of Array.from(input)) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 32 || code === 127) continue;
    seen.add(ch);
  }
  return Array.from(seen).slice(0, MAX_CUSTOM_PALETTE).join('');
}

/** Validates a partial update coming from the renderer or an imported file. Unknown keys are rejected. */
export function validateRenderPatch(patch: unknown): Partial<RenderSettings> {
  if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) throw new Error('Render settings must be an object');
  const out: Partial<RenderSettings> = {};
  for (const [key, v] of Object.entries(patch as Record<string, unknown>)) {
    switch (key) {
      case 'fps':
        out.fps = num('fps', v, true);
        break;
      case 'cellSize':
        out.cellSize = num('cellSize', v);
        break;
      case 'charAspect':
        out.charAspect = num('charAspect', v);
        break;
      case 'spacing':
        out.spacing = num('spacing', v);
        break;
      case 'brightness':
        out.brightness = num('brightness', v);
        break;
      case 'contrast':
        out.contrast = num('contrast', v);
        break;
      case 'gamma':
        out.gamma = num('gamma', v);
        break;
      case 'edge':
        out.edge = num('edge', v);
        break;
      case 'smoothing':
        out.smoothing = num('smoothing', v);
        break;
      case 'font':
        if (typeof v !== 'string' || !FONT.test(v)) throw new Error('font is invalid');
        out.font = v;
        break;
      case 'paletteId':
        out.paletteId = oneOf('paletteId', v, PALETTES);
        break;
      case 'customPalette': {
        if (typeof v !== 'string') throw new Error('customPalette must be text');
        const cleaned = cleanPalette(v);
        if (cleaned.length < 2) throw new Error('A custom palette needs at least 2 different characters');
        out.customPalette = cleaned;
        break;
      }
      case 'reverse':
        if (typeof v !== 'boolean') throw new Error('reverse must be a boolean');
        out.reverse = v;
        break;
      case 'colorMode':
        out.colorMode = oneOf('colorMode', v, COLOR_MODES);
        break;
      case 'customColor':
      case 'background':
        if (typeof v !== 'string' || !HEX.test(v)) throw new Error(`${key} must be #RRGGBB`);
        out[key] = v.toLowerCase();
        break;
      case 'fit':
        out.fit = oneOf('fit', v, FITS);
        break;
      case 'resolution':
        out.resolution = oneOf('resolution', v, RESOLUTIONS);
        break;
      default:
        throw new Error(`Unknown render setting: ${key}`);
    }
  }
  return out;
}

export function mergeRender(base: RenderSettings, patch: Partial<RenderSettings>): RenderSettings {
  return { ...base, ...patch };
}

/** Returns a complete, valid settings object from stored JSON, falling back to defaults field by field. */
export function sanitizeStoredRender(raw: unknown): RenderSettings {
  const result: RenderSettings = { ...DEFAULT_RENDER_SETTINGS };
  if (typeof raw !== 'object' || raw === null) return result;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    try {
      Object.assign(result, validateRenderPatch({ [k]: v }));
    } catch {
      /* keep default */
    }
  }
  return result;
}
