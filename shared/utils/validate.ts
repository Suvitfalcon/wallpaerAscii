import { ACCENT_THEMES, DEFAULT_SETTINGS, PERFORMANCE_PRESETS } from '../constants/defaults';
import type { AppSettings, SettingsKey } from '../types/settings';

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/**
 * Validates one settings value coming over IPC. Returns the cleaned value,
 * or throws if it is not acceptable. The renderer is never trusted.
 */
export function validateSetting<K extends SettingsKey>(key: K, value: unknown): AppSettings[K] {
  if (!(key in DEFAULT_SETTINGS)) throw new Error(`Unknown setting: ${String(key)}`);

  switch (key) {
    case 'launchAtStartup':
    case 'closeToTray':
    case 'batterySaver':
    case 'wallpaperEnabled':
    case 'pauseWhenObscured':
    case 'copyMedia':
      if (typeof value !== 'boolean') throw new Error(`${key} must be a boolean`);
      return value as AppSettings[K];
    case 'performancePreset':
      if (typeof value !== 'string' || !PERFORMANCE_PRESETS.includes(value as never)) {
        throw new Error('performancePreset is invalid');
      }
      return value as AppSettings[K];
    case 'monitorMode':
      if (value !== 'all' && value !== 'primary') throw new Error('monitorMode is invalid');
      return value as AppSettings[K];
    case 'disabledMonitors':
      if (!Array.isArray(value) || value.length > 32 || value.some((v) => typeof v !== 'string' || v.length > 64)) {
        throw new Error('disabledMonitors must be a short list of ids');
      }
      return [...new Set(value as string[])] as AppSettings[K];
    case 'accentTheme':
      if (typeof value !== 'string' || !(value === 'custom' || value in ACCENT_THEMES)) {
        throw new Error('accentTheme is invalid');
      }
      return value as AppSettings[K];
    case 'customAccent':
      if (typeof value !== 'string' || !HEX_COLOR.test(value)) throw new Error('customAccent must be #RRGGBB');
      return value.toLowerCase() as AppSettings[K];
    default:
      throw new Error(`Unhandled setting: ${String(key)}`);
  }
}

export function validateProfileName(name: unknown): string {
  if (typeof name !== 'string') throw new Error('Profile name must be text');
  const trimmed = name.trim();
  if (trimmed.length < 1 || trimmed.length > 48) throw new Error('Profile name must be 1–48 characters');
  return trimmed;
}
