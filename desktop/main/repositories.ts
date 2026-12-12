import type Database from 'better-sqlite3';
import { DEFAULT_SETTINGS } from '@shared/constants/defaults';
import { DEFAULT_RENDER_SETTINGS } from '@shared/constants/render';
import type { MediaInfo, MediaType, RenderSettings, WallpaperRecord } from '@shared/types/render';
import type { AppSettings, ProfileSummary, SettingsKey } from '@shared/types/settings';
import type { ThemeDef } from '@shared/types/state';
import type {
  CustomWidgetDef,
  WidgetCreateInput,
  WidgetInstance,
  WidgetLayout,
  WidgetPatch,
  WidgetPermission,
  WidgetStyle,
  WidgetType
} from '@shared/types/widgets';
import { BUILTIN_THEMES } from '../../engines/theme-engine/themes';
import { mergeRender, sanitizeStoredRender, validateRenderPatch } from '@shared/utils/render-validate';
import { validateProfileName, validateSetting } from '@shared/utils/validate';
import {
  DEFAULT_WIDGET_STYLE,
  validateConfig,
  validateCustomWidget,
  validateLayout,
  validatePermissions,
  validateStylePatch,
  validateWidgetPatch,
  validateWidgetType
} from '@shared/utils/widget-validate';

/** Free-form JSON values kept in user_preferences next to the validated app settings. */
export class KvRepository {
  constructor(private readonly db: Database.Database) {}

  get<T>(key: string, fallback: T): T {
    const row = this.db.prepare('SELECT value_json FROM user_preferences WHERE key = ?').get(key) as { value_json: string } | undefined;
    if (!row) return fallback;
    try {
      return JSON.parse(row.value_json) as T;
    } catch {
      return fallback;
    }
  }

  set(key: string, value: unknown): void {
    this.db
      .prepare('INSERT INTO user_preferences (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json')
      .run(key, JSON.stringify(value));
  }

  delete(key: string): void {
    this.db.prepare('DELETE FROM user_preferences WHERE key = ?').run(key);
  }
}

export class SettingsRepository {
  constructor(private readonly db: Database.Database) {}

  getAll(): AppSettings {
    const rows = this.db.prepare('SELECT key, value_json FROM user_preferences').all() as { key: string; value_json: string }[];
    const result: AppSettings = { ...DEFAULT_SETTINGS };
    for (const row of rows) {
      if (!(row.key in DEFAULT_SETTINGS)) continue;
      try {
        const key = row.key as SettingsKey;
        (result as unknown as Record<string, unknown>)[key] = validateSetting(key, JSON.parse(row.value_json));
      } catch {
        // A corrupt or outdated stored value falls back to the default.
      }
    }
    return result;
  }

  set<K extends SettingsKey>(key: K, value: unknown): AppSettings {
    const clean = validateSetting(key, value);
    this.db
      .prepare('INSERT INTO user_preferences (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json')
      .run(key, JSON.stringify(clean));
    return this.getAll();
  }
}

export class ProfileRepository {
  constructor(private readonly db: Database.Database) {}

  list(): ProfileSummary[] {
    const rows = this.db.prepare('SELECT id, name, is_active, created_at FROM profiles ORDER BY id').all() as {
      id: number; name: string; is_active: number; created_at: string;
    }[];
    return rows.map((r) => ({ id: r.id, name: r.name, isActive: r.is_active === 1, createdAt: r.created_at }));
  }

  active(): ProfileSummary {
    const all = this.list();
    return all.find((p) => p.isActive) ?? all[0];
  }

  create(name: unknown): ProfileSummary[] {
    const clean = validateProfileName(name);
    try {
      this.db.prepare('INSERT INTO profiles (name) VALUES (?)').run(clean);
    } catch (err) {
      if (err instanceof Error && /UNIQUE/.test(err.message)) throw new Error('A profile with that name already exists');
      throw err;
    }
    return this.list();
  }

  /** Creates a profile and returns its id. */
  createReturningId(name: unknown): number {
    const clean = validateProfileName(name);
    let candidate = clean;
    for (let n = 2; this.db.prepare('SELECT 1 FROM profiles WHERE name = ?').get(candidate); n++) candidate = `${clean} (${n})`.slice(0, 48);
    return Number(this.db.prepare('INSERT INTO profiles (name) VALUES (?)').run(candidate).lastInsertRowid);
  }

  rename(id: unknown, name: unknown): ProfileSummary[] {
    if (typeof id !== 'number' || !Number.isInteger(id)) throw new Error('Invalid profile id');
    const clean = validateProfileName(name);
    try {
      this.db.prepare('UPDATE profiles SET name = ? WHERE id = ?').run(clean, id);
    } catch (err) {
      if (err instanceof Error && /UNIQUE/.test(err.message)) throw new Error('A profile with that name already exists');
      throw err;
    }
    return this.list();
  }

  delete(id: unknown): ProfileSummary[] {
    if (typeof id !== 'number' || !Number.isInteger(id)) throw new Error('Invalid profile id');
    const all = this.list();
    if (all.length <= 1) throw new Error('You need at least one profile');
    const target = all.find((p) => p.id === id);
    if (!target) throw new Error('Profile not found');
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM profiles WHERE id = ?').run(id);
      this.db.prepare('DELETE FROM user_preferences WHERE key = ?').run(`render.${id}`);
      if (target.isActive) this.db.prepare('UPDATE profiles SET is_active = 1 WHERE id = (SELECT MIN(id) FROM profiles)').run();
    })();
    return this.list();
  }

  activate(id: unknown): ProfileSummary[] {
    if (typeof id !== 'number' || !Number.isInteger(id)) throw new Error('Invalid profile id');
    const exists = this.db.prepare('SELECT 1 FROM profiles WHERE id = ?').get(id);
    if (!exists) throw new Error('Profile not found');
    this.db.transaction(() => {
      this.db.prepare('UPDATE profiles SET is_active = 0').run();
      this.db.prepare('UPDATE profiles SET is_active = 1 WHERE id = ?').run(id);
    })();
    return this.list();
  }
}

/** Per-profile render settings live in user_preferences as render.<profileId>. */
export class RenderRepository {
  constructor(private readonly kv: KvRepository) {}

  get(profileId: number): RenderSettings {
    return sanitizeStoredRender(this.kv.get<unknown>(`render.${profileId}`, DEFAULT_RENDER_SETTINGS));
  }

  patch(profileId: number, patch: unknown): RenderSettings {
    const clean = validateRenderPatch(patch);
    const merged = mergeRender(this.get(profileId), clean);
    this.kv.set(`render.${profileId}`, merged);
    return merged;
  }
}

interface WallpaperRow {
  id: number; profile_id: number; source_path: string; source_type: MediaType; settings_json: string; is_active: number; created_at: string;
}

export class WallpaperRepository {
  constructor(private readonly db: Database.Database) {}

  private map(r: WallpaperRow): WallpaperRecord {
    const meta = JSON.parse(r.settings_json) as { originalName?: string; info?: MediaInfo };
    return {
      id: r.id,
      profileId: r.profile_id,
      sourcePath: r.source_path,
      originalName: meta.originalName ?? r.source_path,
      type: r.source_type,
      isActive: r.is_active === 1,
      createdAt: r.created_at,
      info: meta.info ?? { width: 0, height: 0, aspect: 16 / 9, fps: 30, durationSec: 0, codec: 'unknown' }
    };
  }

  list(profileId: number): WallpaperRecord[] {
    return (this.db.prepare('SELECT * FROM wallpapers WHERE profile_id = ? ORDER BY id DESC').all(profileId) as WallpaperRow[]).map((r) => this.map(r));
  }

  get(id: number): WallpaperRecord | null {
    const r = this.db.prepare('SELECT * FROM wallpapers WHERE id = ?').get(id) as WallpaperRow | undefined;
    return r ? this.map(r) : null;
  }

  active(profileId: number): WallpaperRecord | null {
    const r = this.db.prepare('SELECT * FROM wallpapers WHERE profile_id = ? AND is_active = 1').get(profileId) as WallpaperRow | undefined;
    return r ? this.map(r) : null;
  }

  add(profileId: number, input: { sourcePath: string; originalName: string; type: MediaType; info: MediaInfo }): WallpaperRecord {
    const id = this.db.transaction(() => {
      this.db.prepare('UPDATE wallpapers SET is_active = 0 WHERE profile_id = ?').run(profileId);
      return Number(
        this.db
          .prepare('INSERT INTO wallpapers (profile_id, source_path, source_type, settings_json, is_active) VALUES (?, ?, ?, ?, 1)')
          .run(profileId, input.sourcePath, input.type, JSON.stringify({ originalName: input.originalName, info: input.info })).lastInsertRowid
      );
    })();
    return this.get(id)!;
  }

  activate(profileId: number, id: number): void {
    const row = this.db.prepare('SELECT 1 FROM wallpapers WHERE id = ? AND profile_id = ?').get(id, profileId);
    if (!row) throw new Error('Wallpaper not found');
    this.db.transaction(() => {
      this.db.prepare('UPDATE wallpapers SET is_active = 0 WHERE profile_id = ?').run(profileId);
      this.db.prepare('UPDATE wallpapers SET is_active = 1 WHERE id = ?').run(id);
    })();
  }

  remove(profileId: number, id: number): WallpaperRecord | null {
    const rec = this.get(id);
    if (!rec || rec.profileId !== profileId) throw new Error('Wallpaper not found');
    this.db.prepare('DELETE FROM wallpapers WHERE id = ?').run(id);
    if (rec.isActive) this.db.prepare('UPDATE wallpapers SET is_active = 1 WHERE id = (SELECT MAX(id) FROM wallpapers WHERE profile_id = ?)').run(profileId);
    return rec;
  }

  /** True if any other row still points at this file (library copies are shared across profiles). */
  isPathUsed(path: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM wallpapers WHERE source_path = ?').get(path);
  }
}

interface WidgetRow { id: number; profile_id: number; type: WidgetType; config_json: string; visible: number; locked: number }
interface LayoutRow { widget_id: number; monitor_id: string; x: number; y: number; width: number; height: number; z_index: number }

interface WidgetEnvelope { name?: string; config?: Record<string, unknown>; style?: Partial<WidgetStyle>; opacity?: number; refreshMs?: number }

export class WidgetRepository {
  constructor(private readonly db: Database.Database) {}

  private build(r: WidgetRow, layouts: LayoutRow[]): WidgetInstance {
    let env: WidgetEnvelope = {};
    try {
      env = JSON.parse(r.config_json) as WidgetEnvelope;
    } catch { /* defaults */ }
    const map: Record<string, WidgetLayout> = {};
    for (const l of layouts) map[l.monitor_id] = { x: l.x, y: l.y, w: l.width, h: l.height, z: l.z_index };
    return {
      id: r.id,
      type: r.type,
      name: env.name ?? r.type,
      config: env.config ?? {},
      style: { ...DEFAULT_WIDGET_STYLE, ...env.style },
      visible: r.visible === 1,
      locked: r.locked === 1,
      opacity: env.opacity ?? 1,
      refreshMs: env.refreshMs ?? 1000,
      layouts: map
    };
  }

  list(profileId: number): WidgetInstance[] {
    const rows = this.db.prepare('SELECT * FROM widgets WHERE profile_id = ? ORDER BY id').all(profileId) as WidgetRow[];
    if (rows.length === 0) return [];
    const layouts = this.db
      .prepare(`SELECT * FROM widget_layouts WHERE widget_id IN (${rows.map(() => '?').join(',')})`)
      .all(...rows.map((r) => r.id)) as LayoutRow[];
    return rows.map((r) => this.build(r, layouts.filter((l) => l.widget_id === r.id)));
  }

  get(id: number): WidgetInstance | null {
    const r = this.db.prepare('SELECT * FROM widgets WHERE id = ?').get(id) as WidgetRow | undefined;
    if (!r) return null;
    return this.build(r, this.db.prepare('SELECT * FROM widget_layouts WHERE widget_id = ?').all(id) as LayoutRow[]);
  }

  private owned(profileId: number, id: unknown): WidgetInstance {
    if (typeof id !== 'number' || !Number.isInteger(id)) throw new Error('Invalid widget id');
    const row = this.db.prepare('SELECT profile_id FROM widgets WHERE id = ?').get(id) as { profile_id: number } | undefined;
    if (!row || row.profile_id !== profileId) throw new Error('Widget not found');
    return this.get(id)!;
  }

  private writeLayout(widgetId: number, monitorId: string, l: WidgetLayout): void {
    this.db
      .prepare(
        `INSERT INTO widget_layouts (widget_id, monitor_id, x, y, width, height, z_index) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(widget_id, monitor_id) DO UPDATE SET x=excluded.x, y=excluded.y, width=excluded.width, height=excluded.height, z_index=excluded.z_index`
      )
      .run(widgetId, monitorId, l.x, l.y, l.w, l.h, l.z);
  }

  create(
    profileId: number,
    input: WidgetCreateInput,
    defs: { label: string; size: { w: number; h: number }; refreshMs: number; config: Record<string, unknown>; style: WidgetStyle }
  ): WidgetInstance {
    const type = validateWidgetType(input.type);
    if (!Array.isArray(input.monitorIds) || input.monitorIds.length === 0 || input.monitorIds.length > 32) throw new Error('Choose at least one monitor');
    const count = this.list(profileId).length;
    const cascade = count % 6;
    const layout = validateLayout({
      x: 0.05 + cascade * 0.04,
      y: 0.08 + cascade * 0.05,
      w: defs.size.w,
      h: defs.size.h,
      z: count,
      ...input.layout
    });
    const env: WidgetEnvelope = {
      name: (input.name ?? defs.label).slice(0, 40),
      config: validateConfig({ ...defs.config, ...(input.config ?? {}) }),
      style: { ...defs.style, ...validateStylePatch(input.style ?? {}) },
      opacity: 1,
      refreshMs: input.refreshMs ?? defs.refreshMs
    };
    const id = this.db.transaction(() => {
      const wid = Number(this.db.prepare('INSERT INTO widgets (profile_id, type, config_json) VALUES (?, ?, ?)').run(profileId, type, JSON.stringify(env)).lastInsertRowid);
      for (const m of input.monitorIds) this.writeLayout(wid, String(m).slice(0, 64), layout);
      return wid;
    })();
    return this.get(id)!;
  }

  update(profileId: number, id: unknown, patchRaw: unknown): WidgetInstance {
    const cur = this.owned(profileId, id);
    const patch: WidgetPatch = validateWidgetPatch(patchRaw);
    const env: WidgetEnvelope = {
      name: patch.name ?? cur.name,
      config: patch.config ?? cur.config,
      style: { ...cur.style, ...(patch.style ?? {}) },
      opacity: patch.opacity ?? cur.opacity,
      refreshMs: patch.refreshMs ?? cur.refreshMs
    };
    this.db
      .prepare('UPDATE widgets SET config_json = ?, visible = ?, locked = ? WHERE id = ?')
      .run(JSON.stringify(env), (patch.visible ?? cur.visible) ? 1 : 0, (patch.locked ?? cur.locked) ? 1 : 0, cur.id);
    return this.get(cur.id)!;
  }

  setLayout(profileId: number, id: unknown, monitorId: unknown, layout: unknown): WidgetInstance {
    const cur = this.owned(profileId, id);
    if (typeof monitorId !== 'string' || monitorId.length < 1 || monitorId.length > 64) throw new Error('Invalid monitor id');
    if (layout === null) this.db.prepare('DELETE FROM widget_layouts WHERE widget_id = ? AND monitor_id = ?').run(cur.id, monitorId);
    else this.writeLayout(cur.id, monitorId, validateLayout(layout));
    return this.get(cur.id)!;
  }

  duplicate(profileId: number, id: unknown): WidgetInstance {
    const cur = this.owned(profileId, id);
    const newId = this.db.transaction(() => {
      const env: WidgetEnvelope = { name: `${cur.name} copy`.slice(0, 40), config: cur.config, style: cur.style, opacity: cur.opacity, refreshMs: cur.refreshMs };
      const wid = Number(
        this.db.prepare('INSERT INTO widgets (profile_id, type, config_json, visible, locked) VALUES (?, ?, ?, ?, 0)').run(profileId, cur.type, JSON.stringify(env), cur.visible ? 1 : 0).lastInsertRowid
      );
      for (const [m, l] of Object.entries(cur.layouts)) this.writeLayout(wid, m, validateLayout({ ...l, x: l.x + 0.03, y: l.y + 0.04, z: l.z + 1 }));
      return wid;
    })();
    return this.get(newId)!;
  }

  remove(profileId: number, id: unknown): void {
    const cur = this.owned(profileId, id);
    this.db.prepare('DELETE FROM widgets WHERE id = ?').run(cur.id);
  }

  /** Copies the primary monitor's layouts to a newly connected monitor when it has none. */
  cloneLayoutsForMonitor(profileId: number, fromMonitor: string, toMonitor: string): void {
    for (const w of this.list(profileId)) {
      if (w.layouts[toMonitor]) continue;
      const src = w.layouts[fromMonitor] ?? Object.values(w.layouts)[0];
      if (src) this.writeLayout(w.id, toMonitor, src);
    }
  }
}

interface CustomRow { id: number; name: string; kind: 'builder' | 'code'; definition: string; permissions: string; updated_at: string }

export class CustomWidgetRepository {
  constructor(private readonly db: Database.Database) {}

  private map(r: CustomRow): CustomWidgetDef {
    let perms: WidgetPermission[] = [];
    let language: 'js' | 'ts' = 'js';
    try {
      const p = JSON.parse(r.permissions) as { permissions?: WidgetPermission[]; language?: 'js' | 'ts' } | WidgetPermission[];
      if (Array.isArray(p)) perms = p;
      else {
        perms = p.permissions ?? [];
        language = p.language === 'ts' ? 'ts' : 'js';
      }
    } catch { /* none */ }
    return { id: r.id, name: r.name, kind: r.kind, definition: r.definition, language, permissions: perms, updatedAt: r.updated_at };
  }

  list(): CustomWidgetDef[] {
    return (this.db.prepare('SELECT * FROM custom_widgets ORDER BY name').all() as CustomRow[]).map((r) => this.map(r));
  }

  get(id: number): CustomWidgetDef | null {
    const r = this.db.prepare('SELECT * FROM custom_widgets WHERE id = ?').get(id) as CustomRow | undefined;
    return r ? this.map(r) : null;
  }

  save(input: unknown): CustomWidgetDef[] {
    const def = validateCustomWidget(input);
    const id = (input as { id?: unknown }).id;
    const meta = JSON.stringify({ permissions: def.permissions, language: def.language });
    try {
      if (typeof id === 'number') {
        // Changing the code never keeps previously granted permissions unless the caller re-grants them.
        const prev = this.get(id);
        const keep = prev && prev.definition === def.definition ? prev.permissions : [];
        const permsJson = JSON.stringify({ permissions: def.kind === 'code' ? (def.permissions.length ? def.permissions : keep) : [], language: def.language });
        this.db.prepare("UPDATE custom_widgets SET name = ?, kind = ?, definition = ?, permissions = ?, updated_at = datetime('now') WHERE id = ?").run(def.name, def.kind, def.definition, permsJson, id);
      } else {
        this.db.prepare('INSERT INTO custom_widgets (name, kind, definition, permissions) VALUES (?, ?, ?, ?)').run(def.name, def.kind, def.definition, meta);
      }
    } catch (e) {
      if (e instanceof Error && /UNIQUE/.test(e.message)) throw new Error('A custom widget with that name already exists');
      throw e;
    }
    return this.list();
  }

  setPermissions(id: unknown, perms: unknown): CustomWidgetDef[] {
    if (typeof id !== 'number') throw new Error('Invalid id');
    const cur = this.get(id);
    if (!cur) throw new Error('Custom widget not found');
    const clean = validatePermissions(perms);
    this.db.prepare('UPDATE custom_widgets SET permissions = ? WHERE id = ?').run(JSON.stringify({ permissions: cur.kind === 'code' ? clean : [], language: cur.language }), id);
    return this.list();
  }

  remove(id: unknown): CustomWidgetDef[] {
    if (typeof id !== 'number') throw new Error('Invalid id');
    this.db.prepare('DELETE FROM custom_widgets WHERE id = ?').run(id);
    return this.list();
  }
}

interface ThemeRow { id: number; name: string; theme_json: string; is_builtin: number }

export class ThemeRepository {
  constructor(private readonly db: Database.Database) {}

  seed(): void {
    const ins = this.db.prepare('INSERT OR IGNORE INTO themes (name, theme_json, is_builtin) VALUES (?, ?, 1)');
    for (const t of BUILTIN_THEMES) ins.run(t.name, JSON.stringify(t));
  }

  private map(r: ThemeRow): ThemeDef {
    const t = JSON.parse(r.theme_json) as Omit<ThemeDef, 'id' | 'builtin'>;
    return { ...t, id: r.id, name: r.name, builtin: r.is_builtin === 1 };
  }

  list(): ThemeDef[] {
    return (this.db.prepare('SELECT * FROM themes ORDER BY is_builtin DESC, id').all() as ThemeRow[]).map((r) => this.map(r));
  }

  get(id: unknown): ThemeDef {
    if (typeof id !== 'number') throw new Error('Invalid theme id');
    const r = this.db.prepare('SELECT * FROM themes WHERE id = ?').get(id) as ThemeRow | undefined;
    if (!r) throw new Error('Theme not found');
    return this.map(r);
  }

  save(name: unknown, t: Omit<ThemeDef, 'id' | 'builtin' | 'name'>): ThemeDef[] {
    if (typeof name !== 'string' || name.trim().length < 1 || name.length > 40) throw new Error('Theme name must be 1–40 characters');
    const body = JSON.stringify({ name: name.trim(), ...t });
    try {
      this.db.prepare('INSERT INTO themes (name, theme_json, is_builtin) VALUES (?, ?, 0)').run(name.trim(), body);
    } catch (e) {
      if (e instanceof Error && /UNIQUE/.test(e.message)) throw new Error('A theme with that name already exists');
      throw e;
    }
    return this.list();
  }

  remove(id: unknown): ThemeDef[] {
    const t = this.get(id);
    if (t.builtin) throw new Error('Built-in themes cannot be deleted');
    this.db.prepare('DELETE FROM themes WHERE id = ?').run(t.id);
    return this.list();
  }
}
