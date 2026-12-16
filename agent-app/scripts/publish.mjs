#!/usr/bin/env node
/**
 * Publish bundle đã build (dist/) sang Dashboard Host.
 *
 * Cách dùng:
 *   npm run build            # tạo dist/ + mf-manifest.json
 *   npm run publish:remote   # đẩy dist sang dashboard
 *   # hoặc gộp: npm run build:publish
 *
 * ENV:
 *   REGISTRY_URL  địa chỉ Dashboard (mặc định http://localhost:3001)
 *
 * Dashboard sẽ lưu bundle vào volume (REMOTES_DIR) và phục vụ tại
 *   <REGISTRY_URL>/remotes/<name>/mf-manifest.json
 */
import fs from 'node:fs/promises';
import path from 'node:path';

const DIST_DIR = path.resolve('dist');
const META_FILE = path.resolve('remote.meta.json');
const REGISTRY_URL = (process.env.REGISTRY_URL ?? 'http://localhost:3001').replace(/\/+$/, '');

async function collectFiles(dir, base = dir, out = []) {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await collectFiles(abs, base, out);
    } else if (entry.isFile()) {
      out.push({
        abs,
        path: path.relative(base, abs).split(path.sep).join('/'),
      });
    }
  }
  return out;
}

async function main() {
  try {
    await fs.access(path.join(DIST_DIR, 'mf-manifest.json'));
  } catch {
    throw new Error('Chưa có dist/mf-manifest.json — chạy `npm run build` trước.');
  }

  const meta = JSON.parse(await fs.readFile(META_FILE, 'utf8'));
  const files = await collectFiles(DIST_DIR);
  const payload = { ...meta, files: [] };

  for (const file of files) {
    payload.files.push({
      path: file.path,
      data: (await fs.readFile(file.abs)).toString('base64'),
    });
  }

  const target = `${REGISTRY_URL}/api/artifacts/publish`;
  console.log(`[publish] ${meta.name}@${meta.version} -> ${target} (${files.length} files)`);

  const res = await fetch(target, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(body.error ?? `HTTP ${res.status}`);
  }

  console.log(`[publish] ✔ đã publish ${body.files ?? files.length} files`);
  console.log(`[publish] entry: ${body.entry}`);
  console.log('[publish] Dashboard sẽ tự hiện app con, không cần container riêng.');
}

main().catch((err) => {
  console.error(`[publish] ✖ thất bại: ${err.message}`);
  if (String(err.message).includes('fetch failed')) {
    console.error(`[publish] Kiểm tra Dashboard đã chạy chưa: ${REGISTRY_URL}`);
  }
  process.exit(1);
});
