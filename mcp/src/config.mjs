import path from 'node:path';

export const DEFAULT_DASHBOARD_URL = (
  process.env.DASHBOARD_URL ?? 'http://localhost:3001'
).replace(/\/+$/, '');

export const WORKSPACE_ROOT = path.resolve(
  process.env.DASHBOARD_WORKSPACE ?? path.resolve(import.meta.dirname, '..', '..'),
);
