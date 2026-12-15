import initSqlJs, { type Database } from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm';
import dbUrl from './agent.db';
import type { CreateFindingInput, FindingItem, FindingStatus } from '../types/finding';

const STORAGE_KEY = 'agent_app_sqlite_v1';

let dbPromise: Promise<Database> | null = null;

function saveToStorage(db: Database): void {
  try {
    const bytes = db.export();
    let bin = '';
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    localStorage.setItem(STORAGE_KEY, btoa(bin));
  } catch {
    /* ignore storage quota errors */
  }
}

function loadFromStorage(): Uint8Array | undefined {
  try {
    const encoded = localStorage.getItem(STORAGE_KEY);
    if (!encoded) return undefined;
    const bin = atob(encoded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  } catch {
    return undefined;
  }
}

async function getDb(): Promise<Database> {
  if (dbPromise) return dbPromise;

  dbPromise = (async () => {
    const SQL = await initSqlJs({ locateFile: () => wasmUrl });
    let bytes = loadFromStorage();
    if (!bytes) {
      const res = await fetch(dbUrl);
      if (res.ok) {
        bytes = new Uint8Array(await res.arrayBuffer());
      }
    }

    const db = bytes ? new SQL.Database(bytes) : new SQL.Database();

    db.run(`
      CREATE TABLE IF NOT EXISTS findings (
        id TEXT PRIMARY KEY,
        asset_name TEXT NOT NULL,
        asset_type TEXT NOT NULL,
        ip_or_host TEXT NOT NULL,
        cve TEXT NOT NULL,
        severity TEXT NOT NULL,
        cvss REAL NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        owner TEXT NOT NULL,
        detected_at TEXT NOT NULL
      );
    `);

    saveToStorage(db);
    return db;
  })();

  return dbPromise;
}

function queryFindings(db: Database): FindingItem[] {
  const stmt = db.prepare(
    `SELECT id, asset_name, asset_type, ip_or_host, cve, severity, cvss, status, owner, detected_at
     FROM findings ORDER BY id DESC`,
  );
  const items: FindingItem[] = [];
  while (stmt.step()) {
    const row = stmt.getAsObject();
    items.push({
      id: String(row.id),
      assetName: String(row.asset_name),
      assetType: String(row.asset_type),
      ipOrHost: String(row.ip_or_host),
      cve: String(row.cve),
      severity: row.severity as FindingItem['severity'],
      cvss: Number(row.cvss ?? 0),
      status: row.status as FindingStatus,
      owner: String(row.owner),
      detectedAt: String(row.detected_at),
    });
  }
  stmt.free();
  return items;
}

export async function listFindings(): Promise<FindingItem[]> {
  const db = await getDb();
  return queryFindings(db);
}

export async function createFinding(input: CreateFindingInput): Promise<FindingItem> {
  const db = await getDb();
  const id = `AVM-${Date.now().toString().slice(-4)}`;
  const today = new Date().toISOString().slice(0, 10);
  const item: FindingItem = {
    id,
    cve: input.cve.trim(),
    assetName: input.assetName.trim(),
    assetType: 'Service',
    ipOrHost: 'localhost',
    severity: input.severity,
    cvss: Number(input.cvss ?? 5.0),
    status: 'Open',
    owner: input.owner?.trim() || 'Security Team',
    detectedAt: today,
  };

  db.run(
    `INSERT INTO findings (id, asset_name, asset_type, ip_or_host, cve, severity, cvss, status, owner, detected_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [item.id, item.assetName, item.assetType, item.ipOrHost, item.cve, item.severity, item.cvss, item.status, item.owner, item.detectedAt],
  );
  saveToStorage(db);
  return item;
}

export async function updateFindingStatus(id: string, status: FindingStatus): Promise<void> {
  const db = await getDb();
  db.run('UPDATE findings SET status = ? WHERE id = ?', [status, id]);
  saveToStorage(db);
}

export async function deleteFinding(id: string): Promise<void> {
  const db = await getDb();
  db.run('DELETE FROM findings WHERE id = ?', [id]);
  saveToStorage(db);
}
