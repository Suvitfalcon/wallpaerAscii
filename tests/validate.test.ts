import { describe, expect, it } from 'vitest';
import { validateProfileName, validateSetting } from '../shared/utils/validate';

describe('validateSetting', () => {
  it('accepts valid values', () => {
    expect(validateSetting('closeToTray', false)).toBe(false);
    expect(validateSetting('performancePreset', 'high')).toBe('high');
    expect(validateSetting('accentTheme', 'custom')).toBe('custom');
    expect(validateSetting('customAccent', '#AABBCC')).toBe('#aabbcc');
  });

  it('rejects wrong types and unknown values', () => {
    expect(() => validateSetting('closeToTray', 'yes')).toThrow();
    expect(() => validateSetting('performancePreset', 'ultra')).toThrow();
    expect(() => validateSetting('accentTheme', 'red')).toThrow();
    expect(() => validateSetting('customAccent', 'green')).toThrow();
    expect(() => validateSetting('nope' as never, true)).toThrow();
  });
});

describe('validateProfileName', () => {
  it('trims and bounds names', () => {
    expect(validateProfileName('  Work  ')).toBe('Work');
    expect(() => validateProfileName('')).toThrow();
    expect(() => validateProfileName('x'.repeat(49))).toThrow();
    expect(() => validateProfileName(42)).toThrow();
  });
});
