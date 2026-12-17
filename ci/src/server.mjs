import http from 'node:http';
import { buildAndPublishWithDagger } from './build-artifact.mjs';

const PORT = Number(process.env.CI_PORT ?? 3099);

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    return sendJson(res, 204, {});
  }

  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);

  if (req.method === 'GET' && url.pathname === '/health') {
    return sendJson(res, 200, {
      ok: true,
      daggerRunner: process.env._EXPERIMENTAL_DAGGER_RUNNER_HOST ?? 'tcp://localhost:1234',
    });
  }

  const match = url.pathname.match(/^\/build\/([A-Za-z0-9_-]+)$/);
  if (req.method === 'POST' && match) {
    const appDir = match[1];
    try {
      const result = await buildAndPublishWithDagger({ appDir });
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, 500, {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return sendJson(res, 404, { ok: false, error: 'Not found' });
});

server.listen(PORT, () => {
  console.log(`[dagger-ci] HTTP trigger listening at http://localhost:${PORT}`);
  console.log(`[dagger-ci] Example: curl -X POST http://localhost:${PORT}/build/agent-app`);
});
