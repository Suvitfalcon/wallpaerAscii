import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, SCHEMA_VERSION } from '../desktop/main/database';
import { ProfileRepository, SettingsRepository } from '../desktop/main/repositories';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ascii-live-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('database', () => {
  it('creates all required tables and a default profile', () => {
    const db = openDatabase(path.join(dir, 't.sqlite'));
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((t) => t.name);
    for (const t of ['profiles', 'wallpapers', 'widgets', 'widget_layouts', 'themes', 'user_preferences', 'custom_widgets']) {
      expect(tables).toContain(t);
    }
    expect(db.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION);
    expect(new ProfileRepository(db).list()).toMatchObject([{ name: 'Default', isActive: true }]);
    db.close();
  });

  it('persists settings across reopen and falls back to defaults', () => {
    const file = path.join(dir, 'p.sqlite');
    let db = openDatabase(file);
    expect(new SettingsRepository(db).getAll().performancePreset).toBe('balanced');
    new SettingsRepository(db).set('performancePreset', 'low');
    db.close();

    db = openDatabase(file);
    expect(new SettingsRepository(db).getAll().performancePreset).toBe('low');
    expect(() => new SettingsRepository(db).set('performancePreset', 'bogus')).toThrow();
    db.close();
  });

  it('manages profiles', () => {
    const db = openDatabase(path.join(dir, 'pr.sqlite'));
    const repo = new ProfileRepository(db);
    const after = repo.create('Gaming');
    expect(after).toHaveLength(2);
    expect(() => repo.create('Gaming')).toThrow(/already exists/);
    const gaming = after.find((p) => p.name === 'Gaming')!;
    expect(repo.activate(gaming.id).find((p) => p.isActive)?.name).toBe('Gaming');
    expect(() => repo.activate(999)).toThrow();
    db.close();
  });
});
