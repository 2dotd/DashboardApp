import initSqlJs, { type Database } from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm';
import dbUrl from './chi-dao.db';
import type { CreateDauMucInput, DauMucItem } from '../types/chidao';

const STORAGE_KEY = 'chi_dao_master_sqlite_v1';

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
      CREATE TABLE IF NOT EXISTS dau_muc_chi_dao (
        ma_dau_muc TEXT PRIMARY KEY,
        ma_chi_dao TEXT NOT NULL,
        ten_viec TEXT NOT NULL,
        noi_dung_goc TEXT NOT NULL DEFAULT '',
        ten_nguon TEXT NOT NULL DEFAULT '',
        ten_nhom TEXT NOT NULL DEFAULT '',
        ten_don_vi TEXT NOT NULL DEFAULT '',
        nguoi_phu_trach TEXT NOT NULL DEFAULT '',
        nguoi_ra_chi_dao TEXT NOT NULL DEFAULT '',
        ngay_chi_dao TEXT NOT NULL DEFAULT '',
        han_hien_thi TEXT NOT NULL DEFAULT '',
        tinh_trang_han TEXT NOT NULL DEFAULT '',
        trang_thai TEXT NOT NULL DEFAULT '',
        uu_tien INTEGER NOT NULL DEFAULT 2,
        loai_yeu_cau TEXT NOT NULL DEFAULT ''
      );
    `);
    saveToStorage(db);
    return db;
  })();

  return dbPromise;
}

export async function listDauMuc(): Promise<DauMucItem[]> {
  const db = await getDb();
  const stmt = db.prepare('SELECT * FROM dau_muc_chi_dao ORDER BY ma_dau_muc DESC');
  const items: DauMucItem[] = [];
  while (stmt.step()) {
    const row = stmt.getAsObject();
    items.push({
      ma_dau_muc: String(row.ma_dau_muc),
      ma_chi_dao: String(row.ma_chi_dao ?? ''),
      ten_viec: String(row.ten_viec ?? ''),
      noi_dung_goc: String(row.noi_dung_goc ?? ''),
      ten_nguon: String(row.ten_nguon ?? ''),
      ten_nhom: String(row.ten_nhom ?? ''),
      ten_don_vi: String(row.ten_don_vi ?? ''),
      nguoi_phu_trach: String(row.nguoi_phu_trach ?? ''),
      nguoi_ra_chi_dao: String(row.nguoi_ra_chi_dao ?? ''),
      ngay_chi_dao: String(row.ngay_chi_dao ?? ''),
      han_hien_thi: String(row.han_hien_thi ?? ''),
      tinh_trang_han: String(row.tinh_trang_han ?? 'Chưa rõ'),
      trang_thai: String(row.trang_thai ?? 'chua_trien_khai'),
      uu_tien: Number(row.uu_tien ?? 2),
      loai_yeu_cau: String(row.loai_yeu_cau ?? ''),
    });
  }
  stmt.free();
  return items;
}

export async function updateTrangThai(maDauMuc: string, trangThai: string): Promise<void> {
  const db = await getDb();
  db.run('UPDATE dau_muc_chi_dao SET trang_thai = ? WHERE ma_dau_muc = ?', [trangThai, maDauMuc]);
  saveToStorage(db);
}

export async function createDauMuc(input: CreateDauMucInput): Promise<DauMucItem> {
  const db = await getDb();
  const seq = Date.now().toString().slice(-4);
  const today = new Date().toISOString().slice(0, 10);
  const item: DauMucItem = {
    ma_dau_muc: `CD-2026-${seq}-01`,
    ma_chi_dao: `CD-2026-${seq}`,
    ten_viec: input.ten_viec.trim(),
    noi_dung_goc: input.ten_viec.trim(),
    ten_nguon: input.ten_nguon,
    ten_nhom: input.ten_nhom,
    ten_don_vi: input.ten_don_vi,
    nguoi_phu_trach: input.nguoi_phu_trach.trim(),
    nguoi_ra_chi_dao: 'Văn phòng HĐQT',
    ngay_chi_dao: today,
    han_hien_thi: input.han_hien_thi,
    tinh_trang_han: 'Còn hạn',
    trang_thai: 'da_giao_dau_moi',
    uu_tien: input.uu_tien,
    loai_yeu_cau: 'Một lần',
  };

  db.run(
    'INSERT INTO dau_muc_chi_dao VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      item.ma_dau_muc,
      item.ma_chi_dao,
      item.ten_viec,
      item.noi_dung_goc,
      item.ten_nguon,
      item.ten_nhom,
      item.ten_don_vi,
      item.nguoi_phu_trach,
      item.nguoi_ra_chi_dao,
      item.ngay_chi_dao,
      item.han_hien_thi,
      item.tinh_trang_han,
      item.trang_thai,
      item.uu_tien,
      item.loai_yeu_cau,
    ],
  );
  saveToStorage(db);
  return item;
}

export async function resetDb(): Promise<DauMucItem[]> {
  localStorage.removeItem(STORAGE_KEY);
  dbPromise = null;
  return listDauMuc();
}
