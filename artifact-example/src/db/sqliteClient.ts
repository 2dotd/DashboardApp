import initSqlJs, { type Database } from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm';

const STORAGE_KEY = 'artifact_example_sqlite_v1';
let dbPromise: Promise<Database> | null = null;

export function saveToStorage(db: Database): void {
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

export async function getDb(): Promise<Database> {
  if (dbPromise) return dbPromise;

  dbPromise = (async () => {
    const SQL = await initSqlJs({ locateFile: () => wasmUrl });
    const bytes = loadFromStorage();
    const db = bytes ? new SQL.Database(bytes) : new SQL.Database();
    return db;
  })();

  return dbPromise;
}
