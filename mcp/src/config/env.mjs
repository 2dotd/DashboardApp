import fs from 'node:fs';
import path from 'node:path';
import { stripTrailingSlashes } from '../shared/utils/url.mjs';

function loadDotEnv(envPath) {
  try {
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
      if (!(key in process.env)) {
        process.env[key] = val;
      }
    }
  } catch {
    /* .env is optional */
  }
}

const MCP_ROOT = path.resolve(import.meta.dirname, '..', '..');
loadDotEnv(path.join(MCP_ROOT, '.env'));

export const env = {
  dashboardUrl: stripTrailingSlashes(
    process.env.DASHBOARD_URL ?? process.env.REGISTRY_URL ?? 'http://localhost:3001',
  ),
  workspaceRoot: path.resolve(
    process.env.DASHBOARD_WORKSPACE && process.env.DASHBOARD_WORKSPACE.trim()
      ? process.env.DASHBOARD_WORKSPACE
      : path.resolve(MCP_ROOT, '..'),
  ),
  mcpTransport: (process.env.MCP_TRANSPORT ?? 'stdio').toLowerCase(),
  mcpHttpPort: Number(process.env.MCP_HTTP_PORT ?? 3005) || 3005,
  logLevel: (process.env.LOG_LEVEL ?? 'info').toLowerCase(),
};
