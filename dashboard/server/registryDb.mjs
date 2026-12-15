/**
 * SQLite3 persistence cho Registry của Dashboard (dùng node:sqlite có sẵn trong Node 22).
 * Lưu danh sách app con đã đăng ký / publish vào `<REMOTES_DIR>/registry.db`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { REMOTES_DIR } from './remotesStore.mjs';

export const DB_PATH = path.resolve(
  process.env.REGISTRY_DB_PATH ?? path.join(REMOTES_DIR, 'registry.db'),
);

let db = null;

function getDb() {
  if (db) return db;

  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  db = new DatabaseSync(DB_PATH);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS remotes (
      name TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      exposed_module TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      version TEXT NOT NULL DEFAULT '0.0.0',
      owner TEXT NOT NULL DEFAULT '',
      icon TEXT NOT NULL DEFAULT '',
      color TEXT NOT NULL DEFAULT '#3b82f6',
      tags_json TEXT NOT NULL DEFAULT '[]',
      homepage TEXT NOT NULL DEFAULT '',
      entry TEXT NOT NULL DEFAULT '',
      entry_path TEXT NOT NULL DEFAULT '',
      persisted INTEGER NOT NULL DEFAULT 0,
      registered_at INTEGER NOT NULL,
      last_seen INTEGER NOT NULL
    );
  `);
  console.log(`[registry-db] SQLite3 ready at ${DB_PATH}`);
  return db;
}

function rowToRecord(row) {
  if (!row) return null;
  let tags = [];
  try {
    tags = JSON.parse(row.tags_json || '[]');
  } catch {
    tags = [];
  }
  return {
    name: row.name,
    label: row.label,
    exposedModule: row.exposed_module,
    description: row.description,
    version: row.version,
    owner: row.owner,
    icon: row.icon,
    color: row.color,
    tags,
    homepage: row.homepage,
    entry: row.entry,
    entryPath: row.entry_path || undefined,
    persisted: Boolean(row.persisted),
    registeredAt: row.registered_at,
    lastSeen: row.last_seen,
  };
}

export function getRemoteRecord(name) {
  const row = getDb().prepare('SELECT * FROM remotes WHERE name = ?').get(name);
  return rowToRecord(row);
}

export function listRemoteRecords() {
  const rows = getDb().prepare('SELECT * FROM remotes').all();
  return rows.map(rowToRecord);
}

export function upsertRemoteRecord(record) {
  getDb()
    .prepare(
      `INSERT INTO remotes (
        name, label, exposed_module, description, version, owner, icon, color,
        tags_json, homepage, entry, entry_path, persisted, registered_at, last_seen
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?
      )
      ON CONFLICT(name) DO UPDATE SET
        label = excluded.label,
        exposed_module = excluded.exposed_module,
        description = excluded.description,
        version = excluded.version,
        owner = excluded.owner,
        icon = excluded.icon,
        color = excluded.color,
        tags_json = excluded.tags_json,
        homepage = excluded.homepage,
        entry = excluded.entry,
        entry_path = excluded.entry_path,
        persisted = excluded.persisted,
        registered_at = excluded.registered_at,
        last_seen = excluded.last_seen`,
    )
    .run(
      record.name,
      record.label,
      record.exposedModule ?? './App',
      record.description ?? '',
      record.version ?? '0.0.0',
      record.owner ?? '',
      record.icon ?? '',
      record.color ?? '#3b82f6',
      JSON.stringify(record.tags ?? []),
      record.homepage ?? '',
      record.entry ?? '',
      record.entryPath ?? '',
      record.persisted ? 1 : 0,
      record.registeredAt,
      record.lastSeen,
    );
}

export function deleteRemoteRecord(name) {
  const info = getDb().prepare('DELETE FROM remotes WHERE name = ?').run(name);
  return Number(info.changes ?? 0) > 0;
}
