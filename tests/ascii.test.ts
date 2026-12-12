import { describe, expect, it } from 'vitest';
import { DEFAULT_RENDER_SETTINGS } from '@shared/constants/render';
import { asciiIndex, buildRamp, rampIndexFor, SPEC_PALETTE_DENSE_TO_SPARSE } from '../engines/ascii-engine/palettes';
import { computeGrid } from '../engines/ascii-engine/layout';
import { FrameProcessor, type ProcessParams } from '../engines/ascii-engine/processor';

function params(over: Partial<ProcessParams> = {}, reverse = false): ProcessParams {
  const ramp = buildRamp('standard', '', reverse);
  return {
    rampAtlas: Uint8Array.from(ramp.map((c) => asciiIndex(c))),
    brightness: 0, contrast: 1, gamma: 1, edge: 0, smoothing: 0, colorMode: 'neon-green', customColor: '#00ff66',
    edgeAtlas: { dash: asciiIndex('-'), pipe: asciiIndex('|'), slash: asciiIndex('/'), backslash: asciiIndex('\\') },
    debug: 'off', ...over
  };
}
const solid = (n: number, v: number) => new Uint8Array(n * 3).fill(v);

describe('palettes', () => {
  it('standard ramp is the spec palette reversed with a leading space (sparse → dense)', () => {
    const r = buildRamp('standard', '', false);
    expect(r[0]).toBe(' ');
    expect(r[1]).toBe('.');
    expect(r[r.length - 1]).toBe('@');
    expect(r.length).toBe(SPEC_PALETTE_DENSE_TO_SPARSE.length + 1);
  });
  it('reverse flips the ramp', () => {
    const a = buildRamp('standard', '', false), b = buildRamp('standard', '', true);
    expect(b).toEqual([...a].reverse());
  });
  it('custom palette is de-duplicated and falls back when too short', () => {
    expect(buildRamp('custom', ' .:..:', false)).toEqual([' ', '.', ':']);
    expect(buildRamp('custom', 'x', false)).toEqual([' ', '#']);
  });
  it('rampIndexFor clamps', () => {
    expect(rampIndexFor(-1, 10)).toBe(0);
    expect(rampIndexFor(0.5, 10)).toBe(5);
    expect(rampIndexFor(1, 10)).toBe(9);
    expect(rampIndexFor(7, 10)).toBe(9);
  });
});

describe('FrameProcessor', () => {
  const run = (rgb: Uint8Array, p: ProcessParams, cols = 4, rows = 4) => {
    const pr = new FrameProcessor();
    pr.resize(cols, rows);
    pr.process(rgb, p, 1);
    return pr;
  };
  it('white maps to the densest glyph and black to a space', () => {
    expect(String.fromCharCode(run(solid(16, 255), params()).idx[5] + 32)).toBe('@');
    expect(String.fromCharCode(run(solid(16, 0), params()).idx[5] + 32)).toBe(' ');
  });
  it('reverse swaps them', () => {
    expect(String.fromCharCode(run(solid(16, 255), params({}, true)).idx[5] + 32)).toBe(' ');
  });
  it('uses the spec luminance weights', () => {
    const rgb = new Uint8Array(16 * 3);
    for (let i = 0; i < 16; i++) { rgb[i * 3] = 255; }
    expect(run(rgb, params()).rawLuma[0]).toBe(Math.round(0.299 * 255));
  });
  it('brightness and contrast shift the mapping', () => {
    const base = run(solid(16, 100), params()).rampPos[0];
    expect(run(solid(16, 100), params({ brightness: 0.4 })).rampPos[0]).toBeGreaterThan(base);
  });
  it('original colour mode keeps source colour; presets use the preset', () => {
    const rgb = new Uint8Array(16 * 3);
    for (let i = 0; i < 16; i++) { rgb[i * 3] = 200; rgb[i * 3 + 1] = 10; rgb[i * 3 + 2] = 20; }
    const c = run(rgb, params({ colorMode: 'original' })).fg[0];
    const [r, g, b] = [(c >> 16) & 255, (c >> 8) & 255, c & 255];
    expect(r).toBeGreaterThan(150);
    expect(r).toBeGreaterThan(g * 10);
    expect(b).toBeGreaterThan(g);
    const n = run(rgb, params({ colorMode: 'neon-green' })).fg[0];
    expect((n >> 16) & 255).toBe(0);
    expect((n >> 8) & 255).toBeGreaterThan(70); // dim pixels are dimmed but stay green
  });
  it('a vertical edge produces a "|" glyph', () => {
    const cols = 8, rows = 8, rgb = new Uint8Array(cols * rows * 3);
    for (let y = 0; y < rows; y++) for (let x = cols / 2; x < cols; x++) rgb.fill(255, (y * cols + x) * 3, (y * cols + x) * 3 + 3);
    const pr = run(rgb, params({ edge: 1 }), cols, rows);
    const ch = String.fromCharCode(pr.idx[3 * cols + 4] + 32) + String.fromCharCode(pr.idx[3 * cols + 3] + 32);
    expect(ch).toContain('|');
    expect(pr.edgeMask[3 * cols + 4] || pr.edgeMask[3 * cols + 3]).toBe(1);
  });
  it('temporal smoothing blends with the previous frame', () => {
    const pr = new FrameProcessor();
    pr.resize(4, 4);
    pr.process(solid(16, 0), params({ smoothing: 0.5 }), 1);
    pr.process(solid(16, 255), params({ smoothing: 0.5 }), 2);
    expect(pr.luma[0]).toBeGreaterThan(0.3);
    expect(pr.luma[0]).toBeLessThan(0.7);
  });
  it('ignores a frame that is too small instead of reading out of bounds', () => {
    const pr = new FrameProcessor();
    pr.resize(4, 4);
    expect(() => pr.process(new Uint8Array(5), params(), 1)).not.toThrow();
  });
});

describe('computeGrid', () => {
  const base = { canvasW: 1920, canvasH: 1080, cellH: 10, charAspect: 0.55, spacing: 0 };
  it('stretch fills the canvas', () => {
    const g = computeGrid({ ...base, fit: 'stretch', mediaAspect: 4 / 3 });
    expect(g.contentCols).toBe(g.cols);
    expect(g.padX + g.cropX).toBe(0);
  });
  it('contain letterboxes a narrow video with horizontal padding', () => {
    const g = computeGrid({ ...base, fit: 'contain', mediaAspect: 4 / 3 });
    expect(g.padX).toBeGreaterThan(0);
    expect(g.padY).toBe(0);
    expect(g.contentCols + 2 * g.padX).toBeLessThanOrEqual(g.cols + 1);
  });
  it('cover crops a narrow video vertically', () => {
    const g = computeGrid({ ...base, fit: 'cover', mediaAspect: 4 / 3 });
    expect(g.cropY).toBeGreaterThan(0);
    expect(g.contentRows).toBeGreaterThan(g.rows);
  });
  it('caps the number of cells', () => {
    const g = computeGrid({ ...base, canvasW: 7680, canvasH: 4320, cellH: 4, fit: 'stretch', mediaAspect: null });
    expect(g.cols * g.rows).toBeLessThanOrEqual(160_000 * 1.02);
  });
  it('defaults are sane', () => {
    expect(DEFAULT_RENDER_SETTINGS.fps).toBe(30);
  });
});
