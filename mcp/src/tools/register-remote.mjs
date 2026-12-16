import { z } from 'zod';
import { api } from '../api.mjs';
import { errorResult, REMOTE_NAME_REGEX, textResult } from '../utils.mjs';

export function registerRegisterRemoteTool(server) {
  server.tool(
    'register_remote',
    'Đăng ký một app con Module Federation đang chạy tại entry URL (mf-manifest.json) vào Dashboard.',
    {
      name: z.string().regex(REMOTE_NAME_REGEX).describe('Tên Module Federation remote (vd: remote_orders)'),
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
        const data = await api.post('/api/artifacts/register', payload, { baseUrl: dashboardUrl });
        return textResult(data);
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );
}
