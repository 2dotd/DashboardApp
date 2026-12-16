#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const DEFAULT_DASHBOARD_URL = (process.env.DASHBOARD_URL ?? 'http://localhost:3001').replace(/\/+$/, '');
const WORKSPACE_ROOT = path.resolve(process.env.DASHBOARD_WORKSPACE ?? path.resolve(import.meta.dirname, '..', '..'));

const textResult = (obj) => ({
  content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }],
});

const errorResult = (msg) => ({
  isError: true,
  content: [{ type: 'text', text: msg }],
});

async function apiJson(dashboardUrl, endpoint, init) {
  const base = (dashboardUrl || DEFAULT_DASHBOARD_URL).replace(/\/+$/, '');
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

const server = new McpServer({
  name: 'dashboard-app-mcp',
  version: '1.0.0',
});

// 1. Kiểm tra trạng thái Dashboard
server.tool(
  'dashboard_status',
  'Kiểm tra Dashboard Host có đang chạy không và xem danh sách app con hiện có.',
  {
    dashboardUrl: z.string().optional().describe('URL Dashboard (mặc định http://localhost:3001)'),
  },
  async ({ dashboardUrl }) => {
    try {
      const base = (dashboardUrl || DEFAULT_DASHBOARD_URL).replace(/\/+$/, '');
      const data = await apiJson(base, '/api/remotes');
      return textResult({
        ok: true,
        dashboardUrl: base,
        totalRemotes: data.remotes?.length ?? 0,
        remotes: data.remotes ?? [],
      });
    } catch (err) {
      return errorResult(`Không kết nối được Dashboard: ${err instanceof Error ? err.message : String(err)}`);
    }
  },
);

// 2. Liệt kê app con đã đăng ký
server.tool(
  'list_remotes',
  'Liệt kê tất cả app con đã đăng ký hoặc đã publish trên Dashboard.',
  {
    dashboardUrl: z.string().optional().describe('URL Dashboard (mặc định http://localhost:3001)'),
  },
  async ({ dashboardUrl }) => {
    try {
      const data = await apiJson(dashboardUrl, '/api/remotes');
      return textResult(data);
    } catch (err) {
      return errorResult(err instanceof Error ? err.message : String(err));
    }
  },
);

// 3. Đăng ký app con (runtime registration)
server.tool(
  'register_remote',
  'Đăng ký một app con Module Federation đang chạy tại entry URL (mf-manifest.json) vào Dashboard.',
  {
    name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/).describe('Tên Module Federation remote (vd: remote_orders)'),
    entry: z.string().url().describe('URL tới mf-manifest.json (vd: http://localhost:3004/mf-manifest.json)'),
    label: z.string().optional().describe('Tên hiển thị trên card Dashboard'),
    exposedModule: z.string().optional().default('./App').describe('Module expose (mặc định ./App)'),
    description: z.string().optional().describe('Mô tả ngắn'),
    version: z.string().optional().default('1.0.0'),
    owner: z.string().optional().default(''),
    icon: z.string().optional().default('🧩'),
    color: z.string().optional().default('#2563eb'),
    tags: z.array(z.string()).optional().default([]),
    dashboardUrl: z.string().optional(),
  },
  async ({ dashboardUrl, ...payload }) => {
    try {
      const data = await apiJson(dashboardUrl, '/api/remotes/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      return textResult(data);
    } catch (err) {
      return errorResult(err instanceof Error ? err.message : String(err));
    }
  },
);

// 4. Publish bundle dist/ của app con thẳng lên Dashboard
server.tool(
  'publish_remote',
  'Đọc dist/ (đã build) và remote.meta.json của một app con rồi publish thẳng lên Dashboard.',
  {
    appDir: z.string().describe('Đường dẫn thư mục app con (vd: agent-app, chi-dao-app hoặc đường dẫn tuyệt đối)'),
    dashboardUrl: z.string().optional(),
  },
  async ({ appDir, dashboardUrl }) => {
    try {
      const resolvedDir = path.isAbsolute(appDir) ? appDir : path.resolve(WORKSPACE_ROOT, appDir);
      const distDir = path.join(resolvedDir, 'dist');
      const metaPath = path.join(resolvedDir, 'remote.meta.json');

      await fs.access(path.join(distDir, 'mf-manifest.json'));
      const meta = JSON.parse(await fs.readFile(metaPath, 'utf8'));
      const files = await collectFiles(distDir);

      const payload = {
        ...meta,
        files: await Promise.all(
          files.map(async (f) => ({
            path: f.path,
            data: (await fs.readFile(f.abs)).toString('base64'),
          })),
        ),
      };

      const data = await apiJson(dashboardUrl, '/api/remotes/publish', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      return textResult(data);
    } catch (err) {
      return errorResult(`Publish thất bại: ${err instanceof Error ? err.message : String(err)}`);
    }
  },
);

// 5. Huỷ đăng ký / xoá bundle app con
server.tool(
  'unregister_remote',
  'Huỷ đăng ký và xoá bundle (nếu có) của một app con khỏi Dashboard.',
  {
    name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/).describe('Tên remote cần xoá (vd: remote_agent)'),
    dashboardUrl: z.string().optional(),
  },
  async ({ name, dashboardUrl }) => {
    try {
      const data = await apiJson(dashboardUrl, `/api/remotes/${encodeURIComponent(name)}`, {
        method: 'DELETE',
      });
      return textResult(data);
    } catch (err) {
      return errorResult(err instanceof Error ? err.message : String(err));
    }
  },
);

// 6. Tạo khung cấu hình Module Federation + remote.meta.json cho app con mới
server.tool(
  'scaffold_remote_config',
  'Tạo nhanh remote.meta.json và module-federation.config.ts cho một app con mới để kết nối vào Dashboard.',
  {
    appDir: z.string().describe('Thư mục app con mới (tương đối theo workspace hoặc tuyệt đối)'),
    name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/).describe('Tên Module Federation remote (vd: remote_orders)'),
    label: z.string().describe('Tên hiển thị trên Dashboard'),
    exposedModule: z.string().optional().default('./App'),
    owner: z.string().optional().default(''),
    icon: z.string().optional().default('🧩'),
    color: z.string().optional().default('#2563eb'),
  },
  async ({ appDir, name, label, exposedModule, owner, icon, color }) => {
    try {
      const resolvedDir = path.isAbsolute(appDir) ? appDir : path.resolve(WORKSPACE_ROOT, appDir);
      await fs.mkdir(resolvedDir, { recursive: true });

      const meta = {
        name,
        label,
        exposedModule,
        description: `${label} (Module Federation Remote)`,
        version: '1.0.0',
        owner,
        icon,
        color,
        tags: [],
      };
      const metaPath = path.join(resolvedDir, 'remote.meta.json');
      await fs.writeFile(metaPath, JSON.stringify(meta, null, 2) + '\n', 'utf8');

      const mfConfig = `import type { ModuleFederationOptions } from '@module-federation/rsbuild-plugin';
import meta from './remote.meta.json';

const mfConfig: ModuleFederationOptions = {
  name: meta.name,
  exposes: {
    [meta.exposedModule]: './src/App.tsx',
  },
  shared: {
    react: { singleton: true, requiredVersion: '^19.0.0' },
    'react-dom': { singleton: true, requiredVersion: '^19.0.0' },
  },
};

export default mfConfig;
`;
      const mfPath = path.join(resolvedDir, 'module-federation.config.ts');
      await fs.writeFile(mfPath, mfConfig, 'utf8');

      return textResult({
        ok: true,
        created: [metaPath, mfPath],
        nextStep: 'Build app con (`npm run build`) rồi gọi tool `publish_remote` hoặc `register_remote`.',
      });
    } catch (err) {
      return errorResult(err instanceof Error ? err.message : String(err));
    }
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
