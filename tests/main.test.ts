import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HostClient } from '../desktop/main/host-client';
import { openDatabase } from '../desktop/main/database';
import { CustomWidgetRepository, ProfileRepository, ThemeRepository, WallpaperRepository, WidgetRepository } from '../desktop/main/repositories';
import { isBlockedHost, SdkServices } from '../desktop/main/sdk-services';
import { parseProfileImport } from '@shared/utils/profile-io';
import { validateCustomWidget, validatePanelDefinition, validatePermissions, validateStylePatch, validateWidgetPatch, validateLayout } from '@shared/utils/widget-validate';
import { validateRenderPatch } from '@shared/utils/render-validate';
import { DEFAULT_WIDGET_STYLE } from '@shared/utils/widget-validate';
import { WIDGET_REGISTRY, GALLERY_TYPES, defaultConfig } from '../engines/widget-engine/registry';
import { TextBuffer } from '../engines/widget-engine/text-buffer';
import { emptySystemData } from '../engines/widget-engine/empty-data';
import { hexToNumber } from '../engines/widget-engine/text-buffer';
import { buildSandboxHtml, buildWorkerSource, SANDBOX_BOOT_SCRIPT } from '../engines/widget-engine/sandbox/prelude';

let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'al-main-')); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('HostClient (against a fake host speaking the real protocol)', () => {
  const fake = path.join(import.meta.dirname, 'fixtures', 'fake-host.mjs');
  it('starts, correlates request/response, surfaces events and errors, and shuts down', async () => {
    const c = new HostClient(process.execPath, [fake]);
    const ready = await c.start(5000);
    expect(ready.event).toBe('ready');
    const events: string[] = [];
    c.on('event', (m) => events.push(String(m.event)));
    const q = await c.request('query');
    expect(q.ok).toBe(true);
    await expect(c.request('fail')).rejects.toThrow('nope');
    const a = await c.request('attach', { monitor: '1' });
    expect(a.hwnd).toBe('12345');
    await new Promise((r) => setTimeout(r, 100));
    expect(events).toContain('explorer-restarted');
    await expect(c.request('hang', {}, 150)).rejects.toThrow(/timed out/);
    await c.stop();
    expect(c.running).toBe(false);
    await expect(c.request('query')).rejects.toThrow(/not running/);
  });
  it('fails cleanly when the executable does not exist', async () => {
    const c = new HostClient(path.join(dir, 'nope.exe'));
    await expect(c.start(2000)).rejects.toBeTruthy();
  });
});

describe('SDK network rules', () => {
  it('blocks loopback, private, link-local and local-name hosts', () => {
    for (const h of ['localhost', '127.0.0.1', '10.1.2.3', '192.168.0.5', '172.16.9.9', '169.254.169.254', '[::1]', 'printer.local', 'intranet', '0.0.0.0', 'foo.localhost']) {
      expect(isBlockedHost(h), h).toBe(true);
    }
    for (const h of ['example.com', 'api.github.com', '8.8.8.8', '172.32.0.1']) expect(isBlockedHost(h), h).toBe(false);
  });

  it('enforces stored permissions, https-only, per-widget file folder and name rules', async () => {
    const db = openDatabase(path.join(dir, 'a.sqlite'));
    const custom = new CustomWidgetRepository(db);
    custom.save({ name: 'net', kind: 'code', definition: 'widget({})', language: 'js', permissions: ['network'] });
    custom.save({ name: 'fs', kind: 'code', definition: 'widget({})', language: 'js', permissions: ['filesystem'] });
    custom.save({ name: 'none', kind: 'code', definition: 'widget({})', language: 'js', permissions: [] });
    const list = custom.list();
    const id = (n: string) => list.find((x) => x.name === n)!.id;
    const calls: string[] = [];
    const sdk = new SdkServices(custom, path.join(dir, 'data'), async (url) => { calls.push(url); return { status: 200, headers: { get: () => null }, text: async () => 'hello' }; });

    expect(await sdk.fetch(id('none'), 'https://example.com')).toMatchObject({ ok: false });
    expect(await sdk.fetch(id('net'), 'http://example.com')).toMatchObject({ ok: false });
    expect(await sdk.fetch(id('net'), 'https://127.0.0.1/x')).toMatchObject({ ok: false });
    expect(await sdk.fetch(id('net'), 'https://example.com/x')).toEqual({ ok: true, status: 200, text: 'hello' });
    expect(calls).toEqual(['https://example.com/x']);

    expect(() => sdk.fsRead(id('net'), 'a.txt')).toThrow(/permission/);
    expect(sdk.fsWrite(id('fs'), 'a.txt', 'data')).toBe(true);
    expect(sdk.fsRead(id('fs'), 'a.txt')).toBe('data');
    expect(sdk.fsList(id('fs'))).toEqual(['a.txt']);
    expect(() => sdk.fsRead(id('fs'), '../secret')).toThrow();
    expect(() => sdk.fsWrite(id('fs'), '..\\x', 'd')).toThrow();
    expect(() => sdk.fsWrite(id('fs'), 'big.txt', 'x'.repeat(300 * 1024))).toThrow();
    db.close();
  });
});

describe('validators', () => {
  it('render patch rejects unknown keys and clamps numbers', () => {
    expect(() => validateRenderPatch({ evil: 1 })).toThrow();
    expect(validateRenderPatch({ fps: 9999 }).fps).toBeLessThanOrEqual(60);
    expect(() => validateRenderPatch({ paletteId: 'nope' })).toThrow();
    expect(() => validateRenderPatch({ customColor: 'red' })).toThrow();
  });
  it('widget style / layout / patch / permissions / panel definitions', () => {
    expect(() => validateStylePatch({ color: 'green' })).toThrow();
    expect(() => validateStylePatch({ fill: 'a' })).toThrow();
    expect(validateStylePatch({ fill: '#-', color: '#FF0000' })).toEqual({ fill: '#-', color: '#ff0000' });
    expect(validateLayout({ x: 0.1, y: 0.1, w: 100, h: 0.1, z: 0 }).w).toBeLessThanOrEqual(1.5);
    expect(() => validateWidgetPatch({ visible: 'yes' })).toThrow();
    expect(validatePermissions(['network'])).toEqual(['network']);
    expect(() => validatePermissions(['root'])).toThrow();
    expect(() => validatePanelDefinition('not json')).toThrow();
    expect(() => validateCustomWidget({ name: '', kind: 'code', definition: 'x', language: 'js', permissions: [] })).toThrow();
    expect(() => validateCustomWidget({ name: 'x', kind: 'code', definition: 'x'.repeat(300000), language: 'js', permissions: [] })).toThrow();
  });
  const good = { format: 'ascii-live-profile', version: 1, name: 'P', render: { fps: 20 }, wallpaper: null, widgets: [], customWidgets: [] };
  it('profile import accepts a valid file', () => {
    expect(parseProfileImport(JSON.stringify(good)).name).toBe('P');
  });
  it('profile import rejects wrong format, versions, junk and oversized input', () => {
    expect(() => parseProfileImport('{')).toThrow();
    expect(() => parseProfileImport(JSON.stringify({ ...good, format: 'x' }))).toThrow();
    expect(() => parseProfileImport(JSON.stringify({ ...good, version: 99 }))).toThrow();
    expect(() => parseProfileImport(JSON.stringify({ ...good, render: { evil: 1 } }))).toThrow();
    expect(() => parseProfileImport(JSON.stringify({ ...good, widgets: [{ type: 'rm -rf' }] }))).toThrow();
    expect(() => parseProfileImport('x'.repeat(5 * 1024 * 1024))).toThrow();
  });
  it('imported code widgets lose their permissions', () => {
    const p = parseProfileImport(JSON.stringify({ ...good, customWidgets: [{ name: 'c', kind: 'code', definition: 'widget({})', language: 'js', permissions: ['network', 'filesystem'] }] }));
    expect(p.customWidgets[0]).not.toHaveProperty('permissions');
  });
});

describe('repositories', () => {
  it('wallpapers: add, activate (only one active), remove', () => {
    const db = openDatabase(path.join(dir, 'w.sqlite'));
    const pid = new ProfileRepository(db).active().id;
    const wr = new WallpaperRepository(db);
    const info = { width: 10, height: 10, aspect: 1, fps: 24, durationSec: 3, codec: 'h264' };
    const a = wr.add(pid, { sourcePath: 'a.mp4', originalName: 'a.mp4', type: 'video', info });
    const b = wr.add(pid, { sourcePath: 'b.png', originalName: 'b.png', type: 'image', info });
    wr.activate(pid, a.id);
    expect(wr.active(pid)?.id).toBe(a.id);
    wr.activate(pid, b.id);
    expect(wr.list(pid).filter((w) => w.isActive).map((w) => w.id)).toEqual([b.id]);
    expect(wr.get(a.id)?.info.fps).toBe(24);
    wr.remove(pid, b.id);
    expect(wr.get(b.id)).toBeNull();
    db.close();
  });
  it('widgets: create with per-monitor layouts, update, duplicate, remove, persist across reopen', () => {
    const file = path.join(dir, 'x.sqlite');
    let db = openDatabase(file);
    const pid = new ProfileRepository(db).active().id;
    const wr = new WidgetRepository(db);
    const defs = { label: 'Clock', size: { w: 0.2, h: 0.2 }, refreshMs: 1000, config: {}, style: DEFAULT_WIDGET_STYLE };
    const w = wr.create(pid, { type: 'clock', monitorIds: ['1', '2'] }, defs);
    expect(Object.keys(w.layouts).sort()).toEqual(['1', '2']);
    wr.setLayout(pid, w.id, '2', { x: 0.5, y: 0.5, w: 0.3, h: 0.3, z: 4 });
    expect(wr.get(w.id)!.layouts['2'].x).toBe(0.5);
    expect(wr.get(w.id)!.layouts['1'].x).not.toBe(0.5);
    wr.update(pid, w.id, { name: 'Mine', opacity: 0.5, style: { color: '#123456' } });
    const d = wr.duplicate(pid, w.id);
    expect(d.id).not.toBe(w.id);
    expect(d.name).toContain('Mine');
    db.close();
    db = openDatabase(file);
    const again = new WidgetRepository(db).list(pid);
    expect(again.length).toBe(2);
    expect(again[0]).toMatchObject({ name: 'Mine', opacity: 0.5, style: { color: '#123456' } });
    new WidgetRepository(db).remove(pid, w.id);
    expect(new WidgetRepository(db).list(pid).length).toBe(1);
    db.close();
  });
  it('themes: builtin seeded and protected, custom saved and deleted', () => {
    const db = openDatabase(path.join(dir, 't.sqlite'));
    const th = new ThemeRepository(db);
    th.seed();
    const list = th.list();
    expect(list.length).toBeGreaterThanOrEqual(7);
    expect(() => th.remove(list.find((t) => t.builtin)!.id)).toThrow();
    const after = th.save('Mine', { accent: '#112233', wallpaperColor: 'custom', customColor: '#112233', widgetColor: '#112233', widgetAccent: '#ffffff' });
    const mine = after.find((t) => t.name === 'Mine')!;
    expect(mine.builtin).toBe(false);
    expect(() => th.save('Mine', { accent: '#112233', wallpaperColor: 'custom', customColor: '#112233', widgetColor: '#112233', widgetAccent: '#ffffff' })).toThrow();
    expect(th.remove(mine.id).some((t) => t.name === 'Mine')).toBe(false);
    db.close();
  });
  it('custom widgets: unique names, permissions update, delete', () => {
    const db = openDatabase(path.join(dir, 'c.sqlite'));
    const cr = new CustomWidgetRepository(db);
    const list = cr.save({ name: 'A', kind: 'code', definition: 'widget({})', language: 'ts', permissions: [] });
    expect(list[0].language).toBe('ts');
    expect(() => cr.save({ name: 'A', kind: 'code', definition: 'x', language: 'js', permissions: [] })).toThrow();
    expect(cr.setPermissions(list[0].id, ['network'])[0].permissions).toEqual(['network']);
    expect(cr.remove(list[0].id)).toEqual([]);
    db.close();
  });
});

describe('widgets render real, non-empty output', () => {
  it.each(GALLERY_TYPES)('%s draws something and stays inside its buffer', (type) => {
    const buf = new TextBuffer(40, 14);
    const data = { ...emptySystemData(), time: Date.UTC(2026, 0, 15, 13, 45, 30) };
    buf.clear(0x00ff66);
    WIDGET_REGISTRY[type].render({ buf, cols: 40, rows: 14, config: defaultConfig(type), style: DEFAULT_WIDGET_STYLE, data, now: data.time, color: hexToNumber('#00ff66'), accent: 0xffffff, dim: 0x007f33, state: {} });
    expect(buf.idx.some((v) => v !== 0)).toBe(true);
    expect(buf.idx.every((v) => v <= 94)).toBe(true);
  });
  it('terminal widget expands {tokens} from real data', () => {
    const buf = new TextBuffer(50, 8);
    const data = { ...emptySystemData(), host: { ...emptySystemData().host, user: 'alice' } };
    buf.clear(0x00ff66);
    WIDGET_REGISTRY.terminal.render({ buf, cols: 50, rows: 8, config: defaultConfig('terminal'), style: DEFAULT_WIDGET_STYLE, data, now: 0, color: 0xffffff, accent: 0xffffff, dim: 0x777777, state: {} });
    expect(buf.lines().join('\n')).toContain('alice@');
  });
});

describe('sandbox page', () => {
  it('has one constant boot script and never embeds author code', () => {
    const html = buildSandboxHtml();
    expect(html).toContain(SANDBOX_BOOT_SCRIPT);
    expect(html).toContain("default-src 'none'");
    expect(html).not.toContain('widget(');
    expect(buildWorkerSource('widget({name:"x"})')).toContain('widget({name:"x"})');
  });
});
