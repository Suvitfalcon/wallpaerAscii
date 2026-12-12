import type { PaletteId } from '../../shared/types/render';

/** The reference palette from the product spec, ordered densest (darkest ink) to sparsest. */
export const SPEC_PALETTE_DENSE_TO_SPARSE =
  '@#W8&BM$*oahkbdpqwm' + 'ZO0QLCJUYXzcvunxrjf' + 't/\\|()1{}[]?-_+~<>i' + '!lI;:,"^`\'.';

/** Luminance weights from the spec: L = 0.299R + 0.587G + 0.114B. */
export function luminance(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Ramp characters ordered from sparsest (used for dark pixels) to densest (bright pixels). */
export function buildRamp(id: PaletteId, custom: string, reverse: boolean): string[] {
  let ramp: string[];
  switch (id) {
    case 'standard':
      ramp = [' ', ...Array.from(SPEC_PALETTE_DENSE_TO_SPARSE).reverse()];
      break;
    case 'extended':
      ramp = [' ', ...Array.from(SPEC_PALETTE_DENSE_TO_SPARSE).reverse(), '░', '▒', '▓', '█'];
      break;
    case 'blocks':
      ramp = [' ', '░', '▒', '▓', '█'];
      break;
    case 'binary':
      ramp = [' ', '0', '1'];
      break;
    case 'custom':
      ramp = Array.from(new Set(Array.from(custom)));
      if (ramp.length < 2) ramp = [' ', '#'];
      break;
  }
  return reverse ? [...ramp].reverse() : ramp;
}

/** Maps luminance 0..1 to a ramp index. */
export function rampIndexFor(l: number, rampLength: number): number {
  const i = Math.floor(l * rampLength);
  return i < 0 ? 0 : i >= rampLength ? rampLength - 1 : i;
}

export const EDGE_CHARS = { dash: '-', pipe: '|', slash: '/', backslash: '\\' } as const;

/** Atlas index of a printable ASCII character. Extra glyphs are appended after these. */
export const ASCII_FIRST = 32;
export const ASCII_LAST = 126;
export const ASCII_COUNT = ASCII_LAST - ASCII_FIRST + 1;
export const MAX_ATLAS_GLYPHS = 256;

export function asciiIndex(ch: string): number {
  const code = ch.charCodeAt(0);
  return code >= ASCII_FIRST && code <= ASCII_LAST ? code - ASCII_FIRST : -1;
}
