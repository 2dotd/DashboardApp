/**
 * Kho bundle của app con (published remotes).
 *
 * Luồng:
 *   app con: npm run build && npm run publish:remote
 *     -> POST /api/remotes/publish { name, ...meta, files: [{ path, data(base64) }] }
 *   dashboard: ghi file vào REMOTES_DIR (docker volume) và phục vụ tại
 *     /remotes/<name>/...  (entry: /remotes/<name>/mf-manifest.json)
 *
 * Nhờ vậy app con chỉ cần build + publish, không cần container/port riêng.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

export const REMOTES_DIR = path.resolve(process.env.REMOTES_DIR ?? '.remotes-store');

const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

export const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export const isRemoteName = (name) => NAME_RE.test(String(name ?? ''));
export const entryPathFor = (name) => `/remotes/${name}/mf-manifest.json`;
const bundleDir = (name) => path.join(REMOTES_DIR, name);

export async function ensureStore() {
  await fsp.mkdir(REMOTES_DIR, { recursive: true });
}

/**
 * Ghi bundle mới cho 1 app (thay thế bundle cũ).
 * @param {string} name tên remote (vd: remote_cic)
 * @param {Array<{path: string, data: string}>} files danh sách file, data là base64
 * @param {object} meta nội dung remote.meta.json
 */
export async function saveBundle(name, files, meta) {
  if (!isRemoteName(name)) throw new Error(`Tên remote không hợp lệ: ${name}`);
  await ensureStore();

  const tmp = path.join(REMOTES_DIR, `.tmp-${name}-${Date.now()}`);
  await fsp.mkdir(tmp, { recursive: true });

  try {
    for (const file of files) {
      const rel = String(file?.path ?? '').replace(/^[/\\]+/, '').replace(/\\/g, '/');
      if (!rel || rel.split('/').includes('..')) {
        throw new Error(`Đường dẫn file không hợp lệ: ${rel || '(rỗng)'}`);
      }
      const abs = path.join(tmp, rel);
      if (!abs.startsWith(tmp + path.sep)) {
        throw new Error(`Đường dẫn file không hợp lệ: ${rel}`);
      }
      await fsp.mkdir(path.dirname(abs), { recursive: true });
      await fsp.writeFile(abs, Buffer.from(String(file.data ?? ''), 'base64'));
    }

    await fsp.writeFile(
      path.join(tmp, 'remote.meta.json'),
      `${JSON.stringify(meta, null, 2)}\n`,
      'utf8',
    );

    const target = bundleDir(name);
    await fsp.rm(target, { recursive: true, force: true });
    await fsp.rename(tmp, target);
  } catch (err) {
    await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
    throw err;
  }

  return bundleDir(name);
}

export async function removeBundle(name) {
  if (!isRemoteName(name)) return false;
  const dir = bundleDir(name);
  if (!fs.existsSync(dir)) return false;
  try {
    await fsp.rm(dir, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}

/** Đọc lại toàn bộ bundle đã publish (dùng khi server khởi động). */
export async function listBundles() {
  let entries = [];
  try {
    entries = await fsp.readdir(REMOTES_DIR, { withFileTypes: true });
  } catch {
    return [];
  }

  const bundles = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !isRemoteName(entry.name)) continue;
    const dir = bundleDir(entry.name);
    const manifest = path.join(dir, 'mf-manifest.json');
    if (!fs.existsSync(manifest)) continue;

    let meta = { name: entry.name, label: entry.name };
    try {
      meta = JSON.parse(await fsp.readFile(path.join(dir, 'remote.meta.json'), 'utf8'));
    } catch {
      /* remote.meta.json là tuỳ chọn */
    }
    const stat = await fsp.stat(manifest);
    bundles.push({ name: entry.name, dir, meta, updatedAt: stat.mtimeMs });
  }
  return bundles;
}

/**
 * Phục vụ file bundle tại /remotes/<name>/<file>.
 * @returns {Promise<boolean>} true nếu request đã được xử lý
 */
export async function servePublished(req, res) {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  if (!pathname.startsWith('/remotes/')) return false;

  const send = (status, headers, body) => {
    res.writeHead(status, { ...CORS_HEADERS, ...headers });
    res.end(body);
  };

  if (req.method === 'OPTIONS') {
    send(204, {});
    return true;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    send(405, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Method not allowed');
    return true;
  }

  const [, , rawName, ...rest] = pathname.split('/');
  const name = decodeURIComponent(rawName ?? '');
  const rel = decodeURIComponent(rest.join('/'));

  if (!isRemoteName(name) || !rel || rel.includes('..')) {
    send(404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Not found');
    return true;
  }

  const dir = bundleDir(name);
  const filePath = path.join(dir, rel);
  if (!filePath.startsWith(dir + path.sep)) {
    send(403, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Forbidden');
    return true;
  }

  let stat;
  try {
    stat = await fsp.stat(filePath);
  } catch {
    send(404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Not found');
    return true;
  }
  if (!stat.isFile()) {
    send(404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Not found');
    return true;
  }

  const cache = rel === 'mf-manifest.json' || rel === 'remote.meta.json'
    ? 'no-store'
    : rel.startsWith('static/')
      ? 'public, max-age=31536000, immutable'
      : 'no-cache';

  res.writeHead(200, {
    ...CORS_HEADERS,
    'Content-Type': MIME[path.extname(filePath)] ?? 'application/octet-stream',
    'Cache-Control': cache,
    'Content-Length': stat.size,
  });
  if (req.method === 'HEAD') {
    res.end();
    return true;
  }
  fs.createReadStream(filePath)
    .on('error', () => res.destroy())
    .pipe(res);
  return true;
}

/** Connect-style middleware (dùng cho Rsbuild dev server). */
export function remotesStaticMiddleware(req, res, next) {
  servePublished(req, res)
    .then((handled) => {
      if (!handled) next();
    })
    .catch(next);
}
