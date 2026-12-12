import { describe, expect, it } from 'vitest';
import { DEFAULT_RENDER_SETTINGS } from '@shared/constants/render';
import { parseMemAvailable, parseNetstatE, parseNvidiaSmi, parseProcNetDev, pushHistory } from '../engines/system-engine/parsers';
import { describeWeatherCode, parseForecast, parseGeocode } from '../engines/system-engine/weather';
import { DynamicQuality, effectiveRender, presetFor } from '../engines/system-engine/performance';
import { planReconcile } from '../desktop/main/reconcile';

describe('system parsers (real formats)', () => {
  it('parses /proc/net/dev and ignores loopback', () => {
    const t = parseProcNetDev(`Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo:  500000    10    0    0    0     0          0         0   500000    10    0    0    0     0       0          0
  eth0: 1000000   100    0    0    0     0          0         0   250000    80    0    0    0     0       0          0`);
    expect(t).toEqual({ rx: 1000000, tx: 250000 });
  });
  it('parses `netstat -e` output', () => {
    expect(parseNetstatE(`Interface Statistics

                           Received            Sent

Bytes                    123456789        98765432
Unicast packets             100000           90000`)).toEqual({ rx: 123456789, tx: 98765432 });
  });
  it('parses nvidia-smi csv and rejects junk', () => {
    expect(parseNvidiaSmi('NVIDIA GeForce RTX 3060, 37, 1024, 12288, 55\n')).toMatchObject({ name: 'NVIDIA GeForce RTX 3060', usage: 37, memUsedBytes: 1024 * 1048576, temp: 55 });
    expect(parseNvidiaSmi('[N/A], [N/A]')).toBeNull();
    expect(parseNvidiaSmi('')).toBeNull();
  });
  it('reads MemAvailable', () => {
    expect(parseMemAvailable('MemTotal: 100 kB\nMemAvailable:    2048 kB\n')).toBe(2048 * 1024);
    expect(parseMemAvailable('nothing')).toBeNull();
  });
  it('keeps history bounded', () => {
    const a: number[] = [];
    for (let i = 0; i < 100; i++) pushHistory(a, i, 60);
    expect(a.length).toBe(60);
    expect(a[59]).toBe(99);
  });
});

describe('weather mapping (Open-Meteo shapes)', () => {
  it('maps WMO codes', () => {
    expect(describeWeatherCode(0).icon).toBe('sun');
    expect(describeWeatherCode(63).icon).toBe('rain');
    expect(describeWeatherCode(75).icon).toBe('snow');
    expect(describeWeatherCode(95).icon).toBe('storm');
  });
  it('parses geocoding and forecast responses and rejects bad ones', () => {
    expect(parseGeocode({ results: [{ name: 'Pune', latitude: 18.5, longitude: 73.8 }] })).toEqual({ name: 'Pune', lat: 18.5, lon: 73.8 });
    expect(parseGeocode({})).toBeNull();
    const w = parseForecast({
      current: { temperature_2m: 28.4, apparent_temperature: 30, relative_humidity_2m: 60, wind_speed_10m: 12, weather_code: 2 },
      daily: { temperature_2m_max: [31], temperature_2m_min: [22] }
    }, 'Pune', 1000);
    expect(w).toMatchObject({ city: 'Pune', tempC: 28.4, humidity: 60, hiC: 31, loC: 22 });
    expect(parseForecast({ nope: true }, 'x', 0)).toBeNull();
  });
});

describe('performance manager', () => {
  const s = { ...DEFAULT_RENDER_SETTINGS, fps: 60, cellSize: 10 };
  it('does nothing at level 0 on AC power', () => {
    expect(effectiveRender(s, 0, { onBattery: false, batterySaver: true })).toMatchObject({ fps: 60, cellSize: 10, qualityLevel: 0 });
  });
  it('battery saver caps the frame rate', () => {
    const e = effectiveRender(s, 0, { onBattery: true, batterySaver: true });
    expect(e.fps).toBeLessThanOrEqual(15);
    expect(e.qualityLevel).toBeGreaterThanOrEqual(1);
    expect(effectiveRender(s, 0, { onBattery: true, batterySaver: false }).fps).toBe(60);
  });
  it('higher levels lower fps then grow cells', () => {
    const l2 = effectiveRender(s, 2, { onBattery: false, batterySaver: false });
    expect(l2.fps).toBeLessThan(60);
    expect(l2.cellSize).toBeGreaterThan(10);
  });
  it('presetFor recognises presets and custom values', () => {
    expect(presetFor({ ...DEFAULT_RENDER_SETTINGS })).toBe('balanced');
    expect(presetFor({ ...DEFAULT_RENDER_SETTINGS, fps: 37 })).toBe('custom');
  });
  it('DynamicQuality drops after sustained slow frames and recovers after a long calm', () => {
    const q = new DynamicQuality(3, 5);
    const slow = { avgFrameMs: 40, fps: 12, targetFps: 30, monitorId: 'a', visible: true };
    const calm = { avgFrameMs: 3, fps: 30, targetFps: 30, monitorId: 'a', visible: true };
    q.report(slow); q.report(slow);
    expect(q.level).toBe(0);
    expect(q.report(slow)).toBe(true);
    expect(q.level).toBe(1);
    for (let i = 0; i < 5; i++) q.report(calm);
    expect(q.level).toBe(0);
  });
  it('ignores reports from hidden windows', () => {
    const q = new DynamicQuality(1, 1);
    expect(q.report({ avgFrameMs: 999, fps: 1, targetFps: 30, monitorId: 'a', visible: false })).toBe(false);
  });
});

describe('planReconcile', () => {
  const d = (id: string, x: number, primary = false) => ({ id, primary, x, y: 0, w: 1920, h: 1080 });
  it('creates windows for new displays and removes stale ones', () => {
    const p = planReconcile([d('1', 0, true), d('2', 1920)], [{ id: '3', x: 0, y: 0, w: 1, h: 1 }], { mode: 'all', disabled: [] });
    expect(p.create.map((x) => x.id)).toEqual(['1', '2']);
    expect(p.remove).toEqual(['3']);
  });
  it('honours primary-only and disabled monitors', () => {
    expect(planReconcile([d('1', 0, true), d('2', 1920)], [], { mode: 'primary', disabled: [] }).create.map((x) => x.id)).toEqual(['1']);
    expect(planReconcile([d('1', 0, true), d('2', 1920)], [], { mode: 'all', disabled: ['2'] }).create.map((x) => x.id)).toEqual(['1']);
  });
  it('moves windows whose display rectangle changed', () => {
    const p = planReconcile([d('1', 0, true)], [{ id: '1', x: 0, y: 0, w: 1280, h: 720 }], { mode: 'all', disabled: [] });
    expect(p.move.map((x) => x.id)).toEqual(['1']);
    expect(p.create).toEqual([]);
  });
});
