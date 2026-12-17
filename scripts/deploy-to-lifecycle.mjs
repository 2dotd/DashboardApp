#!/usr/bin/env node
/**
 * Đẩy thư mục app con (vd: chi-dao-app, agent-app) lên Core Lifecycle Manager (:4000)
 * để lưu Version Control (+1), tính unified diff trong SQLite, build nhanh bằng npm-cache
 * và tự động publish bundle Module Federation sang Dashboard Host (:3001).
 *
 * Cách dùng:
 *   node scripts/deploy-to-lifecycle.mjs chi-dao-app "Thêm 3 biểu đồ mới"
 *   node scripts/deploy-to-lifecycle.mjs agent-app "Initial v1"
 */
import fs from 'node:fs/promises';
import path from 'node:path';

const LIFECYCLE_URL = (process.env.LIFECYCLE_URL ?? 'http://localhost:4000').replace(/\/+$/, '');
const IGNORE = new Set(['node_modules', '.git', 'dist', '.rsbuild', '.cache', '@mf-types']);

async function collectFiles(dir, base = dir, out = []) {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (IGNORE.has(entry.name)) continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await collectFiles(abs, base, out);
    } else if (entry.isFile()) {
      out.push({
        abs,
        rel: path.relative(base, abs).split(path.sep).join('/'),
      });
    }
  }
  return out;
}

async function main() {
  const [appDirArg, ...noteParts] = process.argv.slice(2);
  if (!appDirArg) {
    console.error('Usage: node scripts/deploy-to-lifecycle.mjs <app-dir> [changelog note]');
    process.exit(1);
  }
  const appDir = path.resolve(appDirArg);
  const note = noteParts.join(' ').trim();

  let appName = path.basename(appDir);
  let label = appName;
  try {
    const meta = JSON.parse(await fs.readFile(path.join(appDir, 'remote.meta.json'), 'utf8'));
    if (meta.name) appName = meta.name;
    if (meta.label) label = meta.label;
  } catch {
    /* optional remote.meta.json */
  }

  const files = await collectFiles(appDir);
  const form = new FormData();
  form.append('appName', appName);
  form.append('label', label);
  form.append('note', note || `Deploy ${appName}`);

  for (const f of files) {
    const raw = await fs.readFile(f.abs);
    form.append('paths', `${appName}/${f.rel}`);
    form.append('files', new Blob([raw]), path.basename(f.rel));
  }

  console.log(`[deploy] Uploading ${appName} (${files.length} files) -> ${LIFECYCLE_URL}/api/apps/upload ...`);
  const res = await fetch(`${LIFECYCLE_URL}/api/apps/upload`, {
    method: 'POST',
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    console.error(`[deploy] FAILED: ${data.error ?? `HTTP ${res.status}`}`);
    if (data.version?.buildLog) {
      console.error(data.version.buildLog);
    }
    process.exit(1);
  }

  console.log(
    `[deploy] OK: ${data.app.name} -> v${data.version.versionNum} (${data.app.runtimeState}, build ${data.version.buildDurationMs}ms, +${data.version.filesAdded} ~${data.version.filesModified} -${data.version.filesDeleted})`,
  );
}

main().catch((err) => {
  console.error('[deploy] Error:', err);
  process.exit(1);
});
