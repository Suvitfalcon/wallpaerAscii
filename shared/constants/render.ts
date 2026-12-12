import type { ColorMode, RenderSettings, ResolutionCap } from '../types/render';
import type { PerformancePreset } from '../types/settings';

export const DEFAULT_RENDER_SETTINGS: RenderSettings = {
  fps: 30,
  cellSize: 10,
  charAspect: 0.55,
  spacing: 0,
  font: 'Cascadia Mono, Consolas, "Courier New", monospace',
  paletteId: 'standard',
  customPalette: ' .:-=+*#%@',
  reverse: false,
  brightness: 0,
  contrast: 1.15,
  gamma: 1,
  colorMode: 'neon-green',
  customColor: '#00ff66',
  edge: 0,
  smoothing: 0.25,
  fit: 'cover',
  resolution: '1080p',
  background: '#000000'
};

export const PERF_PRESET_VALUES: Record<
  Exclude<PerformancePreset, 'custom'>,
  Pick<RenderSettings, 'fps' | 'cellSize' | 'resolution' | 'smoothing'>
> = {
  low: { fps: 15, cellSize: 14, resolution: '720p', smoothing: 0.3 },
  balanced: { fps: 30, cellSize: 10, resolution: '1080p', smoothing: 0.25 },
  high: { fps: 60, cellSize: 8, resolution: 'native', smoothing: 0.2 }
};

export const RESOLUTION_HEIGHT: Record<ResolutionCap, number> = {
  native: Infinity,
  '1080p': 1080,
  '720p': 720,
  '480p': 480
};

export const RENDER_LIMITS = {
  fps: [1, 60],
  cellSize: [4, 40],
  charAspect: [0.3, 1],
  spacing: [0, 10],
  brightness: [-1, 1],
  contrast: [0, 3],
  gamma: [0.2, 3],
  edge: [0, 1],
  smoothing: [0, 0.95]
} as const;

/** Hard cap on grid cells so a very dense setting can never exhaust memory. */
export const MAX_GRID_CELLS = 160_000;
export const MAX_CUSTOM_PALETTE = 128;

export const COLOR_PRESETS: Record<Exclude<ColorMode, 'original' | 'custom'>, { label: string; rgb: [number, number, number] }> = {
  'neon-green': { label: 'Neon Green', rgb: [0, 255, 102] },
  'electric-blue': { label: 'Electric Blue', rgb: [47, 155, 255] },
  purple: { label: 'Purple', rgb: [178, 102, 255] },
  white: { label: 'White', rgb: [242, 242, 242] },
  monochrome: { label: 'Monochrome', rgb: [176, 176, 176] }
};

export const FONT_CHOICES = [
  { label: 'Cascadia Mono', value: 'Cascadia Mono, Consolas, "Courier New", monospace' },
  { label: 'Consolas', value: 'Consolas, "Courier New", monospace' },
  { label: 'Courier New', value: '"Courier New", Courier, monospace' },
  { label: 'Lucida Console', value: '"Lucida Console", Monaco, monospace' },
  { label: 'JetBrains Mono', value: '"JetBrains Mono", Consolas, monospace' },
  { label: 'System monospace', value: 'monospace' }
];

/** Widget cell aspect is shared with the wallpaper atlas. */
export const MIN_CELL_PX = 4;
