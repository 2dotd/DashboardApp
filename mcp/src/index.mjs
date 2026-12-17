#!/usr/bin/env node
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { registerAllTools } from './tools/index.mjs';

const DEFAULT_LIFECYCLE_URL = (process.env.LIFECYCLE_URL ?? 'http://localhost:4000').replace(/\/+$/, '');
const WORKSPACE_ROOT = path.resolve(process.env.DASHBOARD_WORKSPACE ?? path.resolve(import.meta.dirname, '..', '..'));

const textResult = (obj) => ({
  content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }],
});

const errorResult = (msg) => ({
  isError: true,
  content: [{ type: 'text', text: msg }],
});

async function apiJson(baseUrl, endpoint, init) {
  const base = (baseUrl || DEFAULT_LIFECYCLE_URL).replace(/\/+$/, '');
  const res = await fetch(`${base}${endpoint}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error ?? `HTTP ${res.status} từ ${base}${endpoint}`);
  }
  return data;
}

const server = new McpServer({
  name: 'dashboard-app-mcp',
  version: '1.0.0',
});

registerAllTools(server);

// 7. Liệt kê các app được quản lý bởi Core Lifecycle Manager (Go + SQLite CAS)
server.tool(
  'lifecycle_list_apps',
  'Liệt kê tất cả app full-stack đang được Core Lifecycle Manager quản lý cùng trạng thái online/version và thống kê SQLite/CAS.',
  {
    lifecycleUrl: z.string().optional().describe('URL Lifecycle Manager (mặc định http://localhost:4000)'),
  },
  async ({ lifecycleUrl }) => {
    try {
      const base = (lifecycleUrl || DEFAULT_LIFECYCLE_URL).replace(/\/+$/, '');
      const [apps, stats] = await Promise.all([apiJson(base, '/api/apps'), apiJson(base, '/api/stats')]);
      return textResult({ ok: true, lifecycleUrl: base, stats: stats.stats, apps: apps.apps });
    } catch (err) {
      return errorResult(err instanceof Error ? err.message : String(err));
    }
  },
);

// 8. Upload thư mục code local -> tăng version (+1), lưu diff vào SQLite, build & chạy Blue/Green
server.tool(
  'lifecycle_deploy_folder',
  'Đẩy một thư mục code local lên Core Lifecycle Manager để lưu version mới (+1), tính diff, biên dịch và chạy Blue/Green.',
  {
    appName: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/).describe('ID ứng dụng (vd: order-service)'),
    dirPath: z.string().describe('Đường dẫn thư mục code (tương đối theo workspace hoặc tuyệt đối)'),
    label: z.string().optional().describe('Tên hiển thị'),
    note: z.string().optional().describe('Ghi chú thay đổi (changelog)'),
    lifecycleUrl: z.string().optional(),
  },
  async ({ appName, dirPath, label, note, lifecycleUrl }) => {
    try {
      const base = (lifecycleUrl || DEFAULT_LIFECYCLE_URL).replace(/\/+$/, '');
      const resolvedDir = path.isAbsolute(dirPath) ? dirPath : path.resolve(WORKSPACE_ROOT, dirPath);
      const data = await apiJson(base, '/api/apps/upload-local', {
        method: 'POST',
        body: JSON.stringify({ appName, label: label || appName, note: note || '', dirPath: resolvedDir }),
      });
      return textResult(data);
    } catch (err) {
      return errorResult(`Lifecycle deploy thất bại: ${err instanceof Error ? err.message : String(err)}`);
    }
  },
);

// 9. Revert về version trước đó
server.tool(
  'lifecycle_revert_app',
  'Revert một app về phiên bản ready liền trước (tự rebuild nếu artifact đang COLD).',
  {
    appName: z.string().describe('ID ứng dụng'),
    lifecycleUrl: z.string().optional(),
  },
  async ({ appName, lifecycleUrl }) => {
    try {
      const base = (lifecycleUrl || DEFAULT_LIFECYCLE_URL).replace(/\/+$/, '');
      const data = await apiJson(base, `/api/apps/${encodeURIComponent(appName)}/revert`, { method: 'POST' });
      return textResult(data);
    } catch (err) {
      return errorResult(err instanceof Error ? err.message : String(err));
    }
  },
);

// 10. Forward tiến lên version mới hơn
server.tool(
  'lifecycle_forward_app',
  'Tiến lên phiên bản ready mới hơn sau khi đã revert.',
  {
    appName: z.string().describe('ID ứng dụng'),
    lifecycleUrl: z.string().optional(),
  },
  async ({ appName, lifecycleUrl }) => {
    try {
      const base = (lifecycleUrl || DEFAULT_LIFECYCLE_URL).replace(/\/+$/, '');
      const data = await apiJson(base, `/api/apps/${encodeURIComponent(appName)}/forward`, { method: 'POST' });
      return textResult(data);
    } catch (err) {
      return errorResult(err instanceof Error ? err.message : String(err));
    }
  },
);

// 11. Xem diff đã lưu trong SQLite của một version
server.tool(
  'lifecycle_get_diff',
  'Xem danh sách file thay đổi và unified diff đã lưu trong SQLite cho một version cụ thể.',
  {
    appName: z.string().describe('ID ứng dụng'),
    version: z.number().int().positive().describe('Số version (vd: 2)'),
    lifecycleUrl: z.string().optional(),
  },
  async ({ appName, version, lifecycleUrl }) => {
    try {
      const base = (lifecycleUrl || DEFAULT_LIFECYCLE_URL).replace(/\/+$/, '');
      const data = await apiJson(base, `/api/apps/${encodeURIComponent(appName)}/versions/${version}`);
      return textResult(data);
    } catch (err) {
      return errorResult(err instanceof Error ? err.message : String(err));
    }
  },
);

// 12. Chạy Hot/Cold Retention & Mark-and-Sweep GC
server.tool(
  'lifecycle_run_gc',
  'Dọn các artifact lạnh (COLD) quá giới hạn giữ nóng và thu hồi các chunk Zstd mồ côi khỏi External CAS.',
  {
    hotArtifactLimit: z.number().int().positive().optional().describe('Cập nhật giới hạn giữ nóng (tuỳ chọn)'),
    lifecycleUrl: z.string().optional(),
  },
  async ({ hotArtifactLimit, lifecycleUrl }) => {
    try {
      const base = (lifecycleUrl || DEFAULT_LIFECYCLE_URL).replace(/\/+$/, '');
      const data = await apiJson(base, '/api/gc', {
        method: 'POST',
        body: JSON.stringify(hotArtifactLimit ? { hotArtifactLimit } : {}),
      });
      return textResult(data);
    } catch (err) {
      return errorResult(err instanceof Error ? err.message : String(err));
    }
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
