/**
 * In-memory registry cho các app con (Module Federation remotes).
 *
 * Có 2 kiểu app con:
 *  1. Tự đăng ký (heartbeat): app con tự gọi POST /api/remotes/register khi
 *     khởi động và lặp lại định kỳ. Quá TTL không thấy heartbeat -> "offline",
 *     quá PURGE thì xoá khỏi registry.
 *  2. Publish bundle: app con build xong gọi POST /api/remotes/publish, bundle
 *     được ghi vào REMOTES_DIR (volume) và dashboard phục vụ tại
 *     /remotes/<name>/...  Kiểu này KHÔNG hết hạn (persisted) và tự nạp lại
 *     khi server khởi động.
 *
 * Dùng chung cho:
 *  - Production server (server/index.mjs)
 *  - Dev server của Rsbuild (rsbuild.config.ts -> dev.setupMiddlewares)
 */
import {
  entryPathFor,
  isRemoteName,
  listBundles,
  removeBundle,
  saveBundle,
} from './remotesStore.mjs';
import {
  deleteRemoteRecord,
  getRemoteRecord,
  listRemoteRecords,
  upsertRemoteRecord,
} from './registryDb.mjs';

const TTL_MS = Number(process.env.REGISTRY_TTL_MS ?? 30_000);
const PURGE_MS = Number(process.env.REGISTRY_PURGE_MS ?? 10 * 60_000);
const MAX_BODY_BYTES = 64 * 1024;
// Bundle app con ~vài trăm KB -> base64 phình ~4/3; 30MB là dư cho demo.
const MAX_PUBLISH_BYTES = Number(process.env.PUBLISH_MAX_BYTES ?? 30 * 1024 * 1024);
const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const FALLBACK_ORIGIN = (process.env.PUBLIC_BASE_URL ?? 'http://localhost:3001').replace(/\/+$/, '');

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function sendJson(res, status, data) {
  res.writeHead(status, {
    ...CORS_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

function readJsonBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error(`Payload quá lớn (giới hạn ${Math.round(limit / 1024 / 1024)}MB)`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

const str = (v, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : undefined);

/** Metadata hiển thị trên UI của Host (dùng chung cho register & publish). */
function sanitizeMeta(body, name) {
  return {
    name,
    label: str(body?.label, 80) || name,
    exposedModule: str(body?.exposedModule, 80) || './App',
    description: str(body?.description, 500) || '',
    version: str(body?.version, 40) || '0.0.0',
    owner: str(body?.owner, 80) || '',
    icon: str(body?.icon, 8) || name.slice(0, 2).toUpperCase(),
    color: str(body?.color, 20) || '#3b82f6',
    tags: Array.isArray(body?.tags)
      ? body.tags.map((t) => str(t, 30)).filter(Boolean).slice(0, 10)
      : [],
    homepage: str(body?.homepage, 500) || '',
  };
}

function normalizePayload(body) {
  const name = str(body?.name, 64);
  const entry = str(body?.entry, 500);

  if (!name || !NAME_RE.test(name)) {
    throw new Error('"name" là bắt buộc và chỉ gồm chữ, số, dấu gạch dưới (vd: remote_avm).');
  }
  if (!entry || !/^https?:\/\//.test(entry)) {
    throw new Error('"entry" là bắt buộc và phải là URL http(s) tới mf-manifest.json hoặc remoteEntry.js.');
  }

  return { ...sanitizeMeta(body, name), entry };
}

function normalizePublish(body) {
  const name = str(body?.name, 64);
  if (!name || !NAME_RE.test(name)) {
    throw new Error('"name" là bắt buộc và chỉ gồm chữ, số, dấu gạch dưới (vd: remote_avm).');
  }
  if (!Array.isArray(body?.files) || body.files.length === 0) {
    throw new Error('"files" rỗng — chạy `npm run build` trước khi publish.');
  }
  if (!body.files.some((f) => String(f?.path ?? '').replace(/^\/+/, '') === 'mf-manifest.json')) {
    throw new Error('Bundle thiếu "mf-manifest.json" — bản build chưa đúng cấu hình Module Federation.');
  }
  return { name, files: body.files, meta: sanitizeMeta(body, name) };
}

/** Origin mà trình duyệt dùng để gọi dashboard (để build entry tuyệt đối). */
function originOf(req) {
  const host = req.headers?.host;
  if (!host) return FALLBACK_ORIGIN;
  const proto = String(req.headers['x-forwarded-proto'] ?? 'http').split(',')[0].trim();
  return `${proto}://${host}`;
}

let publishedLoaded = false;

/** Nạp lại các bundle đã publish từ volume (mỗi lần server khởi động). */
async function loadPublishedBundles() {
  if (publishedLoaded) return;
  publishedLoaded = true;

  for (const bundle of await listBundles()) {
    const name = String(bundle.meta?.name ?? bundle.name);
    if (!isRemoteName(name) || getRemoteRecord(name)) continue;
    upsertRemoteRecord({
      ...sanitizeMeta(bundle.meta, name),
      entry: '',
      entryPath: entryPathFor(name),
      persisted: true,
      registeredAt: bundle.updatedAt ?? Date.now(),
      lastSeen: Date.now(),
    });
    console.log(`[registry] nạp lại bundle đã publish: ${name} (${bundle.dir})`);
  }
}

function snapshot(origin) {
  const now = Date.now();
  const list = [];
  for (const r of listRemoteRecords()) {
    if (!r.persisted && now - r.lastSeen > PURGE_MS) {
      deleteRemoteRecord(r.name);
      console.log(`[registry] purged ${r.name} (no heartbeat for ${Math.round(PURGE_MS / 1000)}s)`);
      continue;
    }
    list.push({
      ...r,
      entry: r.persisted ? `${origin}${r.entryPath}` : r.entry,
      status: r.persisted || now - r.lastSeen <= TTL_MS ? 'online' : 'offline',
    });
  }
  return list.sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * Xử lý các request /api/remotes*. Trả về true nếu request đã được xử lý.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 */
export async function handleRegistryRequest(req, res) {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const { pathname } = url;
  if (pathname !== '/api/remotes' && !pathname.startsWith('/api/remotes/')) {
    return false;
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return true;
  }

  try {
    await loadPublishedBundles();

    // Danh sách app con đã đăng ký
    if (req.method === 'GET' && pathname === '/api/remotes') {
      sendJson(res, 200, {
        ttlMs: TTL_MS,
        serverTime: Date.now(),
        remotes: snapshot(originOf(req)),
      });
      return true;
    }

    // Đăng ký / heartbeat (idempotent)
    if (req.method === 'POST' && pathname === '/api/remotes/register') {
      const payload = normalizePayload(await readJsonBody(req));
      const now = Date.now();
      const existing = getRemoteRecord(payload.name);
      const isNew = !existing || existing.entry !== payload.entry || existing.version !== payload.version;
      const wasOffline = existing && now - existing.lastSeen > TTL_MS;

      // Bundle đã publish thì heartbeat từ container cũ không được ghi đè entry
      if (existing?.persisted) {
        sendJson(res, 409, {
          ok: false,
          error: `"${payload.name}" đang được publish từ bundle; xoá bundle trước nếu muốn app tự đăng ký.`,
          entry: `${originOf(req)}${existing.entryPath}`,
        });
        return true;
      }

      const record = {
        ...payload,
        registeredAt: isNew ? now : existing.registeredAt,
        lastSeen: now,
      };
      upsertRemoteRecord(record);

      if (isNew) {
        console.log(`[registry] registered ${payload.name}@${payload.version} -> ${payload.entry}`);
      } else if (wasOffline) {
        console.log(`[registry] ${payload.name} is back online`);
      }

      sendJson(res, 200, { ok: true, heartbeatMs: Math.floor(TTL_MS / 3), remote: { ...record, status: 'online' } });
      return true;
    }

    // Publish bundle build từ app con -> lưu vào volume, serve tại /remotes/<name>/
    if (req.method === 'POST' && pathname === '/api/remotes/publish') {
      const { name, files, meta } = normalizePublish(await readJsonBody(req, MAX_PUBLISH_BYTES));
      await saveBundle(name, files, meta);

      const now = Date.now();
      const existing = getRemoteRecord(name);
      const record = {
        ...meta,
        entry: '',
        entryPath: entryPathFor(name),
        persisted: true,
        registeredAt: existing?.registeredAt ?? now,
        lastSeen: now,
      };
      upsertRemoteRecord(record);

      const entry = `${originOf(req)}${record.entryPath}`;
      console.log(`[registry] published ${name}@${record.version} -> ${entry} (${files.length} files)`);
      sendJson(res, 200, {
        ok: true,
        entry,
        files: files.length,
        remote: { ...record, entry, status: 'online' },
      });
      return true;
    }

    // Huỷ đăng ký (app con gọi khi tắt) — kèm xoá bundle nếu có
    const match = pathname.match(/^\/api\/remotes\/([A-Za-z_][A-Za-z0-9_]*)$/);
    if (req.method === 'DELETE' && match) {
      const name = match[1];
      const removed = deleteRemoteRecord(name);
      const filesRemoved = await removeBundle(name);
      if (removed || filesRemoved) console.log(`[registry] unregistered ${name} (bundle removed: ${filesRemoved})`);
      sendJson(res, removed || filesRemoved ? 200 : 404, { ok: removed || filesRemoved, filesRemoved });
      return true;
    }

    sendJson(res, 404, { ok: false, error: 'Not found' });
  } catch (err) {
    sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
  }
  return true;
}

/** Connect-style middleware cho Rsbuild dev server. */
export function registryMiddleware(req, res, next) {
  handleRegistryRequest(req, res)
    .then((handled) => {
      if (!handled) next();
    })
    .catch(next);
}
