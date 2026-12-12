export type ColorMode = 'neon-green' | 'electric-blue' | 'purple' | 'white' | 'monochrome' | 'original' | 'custom';
export type PaletteId = 'standard' | 'extended' | 'blocks' | 'binary' | 'custom';
export type FitMode = 'contain' | 'cover' | 'stretch';
export type ResolutionCap = 'native' | '1080p' | '720p' | '480p';
export type MediaType = 'video' | 'image';

export interface RenderSettings {
  /** Output / decode frame rate. */
  fps: number;
  /** Character cell height in CSS pixels (lower = denser). */
  cellSize: number;
  /** Cell width / height. */
  charAspect: number;
  /** Extra horizontal gap between characters in CSS pixels. */
  spacing: number;
  font: string;
  paletteId: PaletteId;
  /** Characters sparse to dense (dimmest to brightest) used when paletteId === 'custom'. */
  customPalette: string;
  /** Reverse the brightness mapping (for light backgrounds). */
  reverse: boolean;
  brightness: number;
  contrast: number;
  gamma: number;
  colorMode: ColorMode;
  customColor: string;
  /** Edge-enhanced rendering strength, 0 = off. */
  edge: number;
  /** Temporal smoothing, 0 = off. */
  smoothing: number;
  fit: FitMode;
  resolution: ResolutionCap;
  background: string;
}

export interface MediaInfo {
  width: number;
  height: number;
  /** Display aspect ratio (width / height), SAR and rotation applied. */
  aspect: number;
  fps: number;
  durationSec: number;
  codec: string;
}

export interface WallpaperRecord {
  id: number;
  profileId: number;
  sourcePath: string;
  originalName: string;
  type: MediaType;
  isActive: boolean;
  createdAt: string;
  info: MediaInfo;
}

/** Values the stage really uses after the performance manager (battery saver, dynamic quality) has had its say. */
export interface EffectiveRender {
  fps: number;
  cellSize: number;
  resolution: ResolutionCap;
  /** 0 = full quality; higher = reduced by dynamic quality / battery saver. */
  qualityLevel: number;
}

export interface GridLayout {
  cols: number;
  rows: number;
  contentCols: number;
  contentRows: number;
  padX: number;
  padY: number;
  cropX: number;
  cropY: number;
}
