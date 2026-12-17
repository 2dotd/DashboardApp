/**
 * Production server cho Dashboard Host:
 *  - Phục vụ bundle tĩnh trong ./dist (SPA fallback)
 *  - Registry API /api/remotes để app con tự đăng ký (xem registryCore.mjs)
 *
 * Không phụ thuộc thư viện ngoài, chỉ dùng Node built-in.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleRegistryRequest } from './registryCore.mjs';
import { servePublished } from './remotesStore.mjs';
import { handleLifecycleProxy } from './lifecycleProxy.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(process.env.DIST_DIR ?? path.join(__dirname, '..', 'dist'));
const PORT = Number(process.env.PORT ?? 80);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

function serveFile(res, filePath, cacheControl) {
  const stream = fs.createReadStream(filePath);
  stream.on('open', () => {
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath)] ?? 'application/octet-stream',
      'Cache-Control': cacheControl,
    });
    stream.pipe(res);
  });
  stream.on('error', () => {
    res.writeHead(404);
    res.end('Not found');
  });
}

function serveStatic(req, res) {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  const decoded = decodeURIComponent(pathname);
  const filePath = path.join(DIST_DIR, decoded);

  // chống path traversal
  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (err, stat) => {
    if (!err && stat.isFile()) {
      const cache = decoded.startsWith('/static/')
        ? 'public, max-age=31536000, immutable'
        : 'no-store';
      serveFile(res, filePath, cache);
      return;
    }
    // SPA fallback
    serveFile(res, path.join(DIST_DIR, 'index.html'), 'no-store');
  });
}

const server = http.createServer(async (req, res) => {
  try {
    if (await handleLifecycleProxy(req, res)) return;
    if (await handleRegistryRequest(req, res)) return;

    // Bundle app con đã publish: /remotes/<name>/*
    const { pathname } = new URL(req.url ?? '/', 'http://localhost');
    if (pathname.startsWith('/remotes/')) {
      if (await servePublished(req, res)) return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      res.end('Method not allowed');
      return;
    }
    serveStatic(req, res);
  } catch (err) {
    console.error('[server] error', err);
    if (!res.headersSent) res.writeHead(500);
    res.end('Internal error');
  }
});

server.listen(PORT, () => {
  console.log(`[server] Dashboard Host listening on :${PORT} (dist: ${DIST_DIR})`);
  console.log('[server] Registry API: GET /api/remotes, POST /api/remotes/register, DELETE /api/remotes/:name');
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => server.close(() => process.exit(0)));
}
