import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Schema migrations. Each entry runs once, in order, inside a transaction.
 * PRAGMA user_version records how many have been applied.
 */
const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE profiles (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL UNIQUE,
    is_active   INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE wallpapers (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id    INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    source_path   TEXT NOT NULL,
    source_type   TEXT NOT NULL CHECK (source_type IN ('video','image')),
    settings_json TEXT NOT NULL DEFAULT '{}',
    is_active     INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE widgets (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id    INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    type          TEXT NOT NULL,
    config_json   TEXT NOT NULL DEFAULT '{}',
    visible       INTEGER NOT NULL DEFAULT 1,
    locked        INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE widget_layouts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    widget_id   INTEGER NOT NULL REFERENCES widgets(id) ON DELETE CASCADE,
    monitor_id  TEXT NOT NULL DEFAULT 'primary',
    x           REAL NOT NULL,
    y           REAL NOT NULL,
    width       REAL NOT NULL,
    height      REAL NOT NULL,
    z_index     INTEGER NOT NULL DEFAULT 0,
    UNIQUE (widget_id, monitor_id)
  );

  CREATE TABLE themes (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL UNIQUE,
    theme_json  TEXT NOT NULL,
    is_builtin  INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE user_preferences (
    key         TEXT PRIMARY KEY,
    value_json  TEXT NOT NULL
  );

  CREATE TABLE custom_widgets (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT NOT NULL UNIQUE,
    kind          TEXT NOT NULL CHECK (kind IN ('builder','code')),
    definition    TEXT NOT NULL,
    permissions   TEXT NOT NULL DEFAULT '[]',
    updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX idx_widgets_profile ON widgets(profile_id);
  CREATE INDEX idx_wallpapers_profile ON wallpapers(profile_id);

  INSERT INTO profiles (name, is_active) VALUES ('Default', 1);
  `
];

export const SCHEMA_VERSION = MIGRATIONS.length;

export function openDatabase(filePath: string): Database.Database {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const db = new Database(filePath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}

function migrate(db: Database.Database): void {
  const current = db.pragma('user_version', { simple: true }) as number;
  for (let v = current; v < MIGRATIONS.length; v++) {
    const apply = db.transaction(() => {
      db.exec(MIGRATIONS[v]);
      db.pragma(`user_version = ${v + 1}`);
    });
    apply();
  }
}
