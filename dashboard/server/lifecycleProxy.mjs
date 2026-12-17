/**
 * Reverse proxy từ Dashboard Host sang Go Core Lifecycle Manager:
 *   - /api/lifecycle/*  ->  ${LIFECYCLE_URL}/api/*
 *   - /live/*           ->  ${LIFECYCLE_URL}/live/*
 *
 * Chỉ dùng Node built-in (node:http / node:https), stream trực tiếp body
 * nên hỗ trợ upload folder lớn & reverse-proxy live app không cần CORS.
 */
import http from 'node:http';
import https from 'node:https';

const LIFECYCLE_URL = (process.env.LIFECYCLE_URL ?? 'http://localhost:4000').replace(/\/+$/, '');

function resolveTargetPath(rawUrl) {
  if (rawUrl === '/api/lifecycle' || rawUrl.startsWith('/api/lifecycle/') || rawUrl.startsWith('/api/lifecycle?')) {
    return rawUrl.replace(/^\/api\/lifecycle/, '/api');
  }
  if (rawUrl === '/lifecycle' || rawUrl.startsWith('/lifecycle/') || rawUrl.startsWith('/lifecycle?')) {
    return rawUrl.replace(/^\/lifecycle/, '') || '/';
  }
  if (rawUrl === '/live' || rawUrl.startsWith('/live/')) {
    return rawUrl;
  }
  return null;
}

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @returns {Promise<boolean>}
 */
export function handleLifecycleProxy(req, res) {
  const targetPath = resolveTargetPath(req.url ?? '/');
  if (!targetPath) return Promise.resolve(false);

  return new Promise((resolve) => {
    const target = new URL(targetPath, LIFECYCLE_URL);
    const client = target.protocol === 'https:' ? https : http;

    const proxyReq = client.request(
      target,
      {
        method: req.method,
        headers: {
          ...req.headers,
          host: target.host,
        },
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers);
        proxyRes.pipe(res);
        proxyRes.on('end', () => resolve(true));
      },
    );

    proxyReq.on('error', (err) => {
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            ok: false,
            error: `Không kết nối được Lifecycle Manager (${LIFECYCLE_URL}): ${err.message}`,
          }),
        );
      }
      resolve(true);
    });

    req.pipe(proxyReq);
  });
}

/** Connect-style middleware cho Rsbuild dev server. */
export function lifecycleProxyMiddleware(req, res, next) {
  handleLifecycleProxy(req, res)
    .then((handled) => {
      if (!handled) next();
    })
    .catch(next);
}
