import { z } from 'zod';

export const REMOTE_NAME_REGEX = /^[A-Za-z_][A-Za-z0-9_]*$/;

export const dashboardStatusSchema = {};

export const listRemotesSchema = {};

export const registerRemoteSchema = {
  name: z
    .string()
    .regex(REMOTE_NAME_REGEX)
    .describe('Tên Module Federation remote (vd: remote_orders)'),
  entry: z
    .string()
    .url()
    .describe('URL tới mf-manifest.json (vd: http://localhost:3004/mf-manifest.json)'),
  label: z.string().optional().describe('Tên hiển thị trên card Dashboard'),
  exposedModule: z.string().optional().default('./App').describe('Module expose (mặc định ./App)'),
  description: z.string().optional().describe('Mô tả ngắn'),
  version: z.string().optional().default('1.0.0'),
  owner: z.string().optional().default(''),
  icon: z.string().optional().default('🧩'),
  color: z.string().optional().default('#2563eb'),
  tags: z.array(z.string()).optional().default([]),
};

export const unregisterRemoteSchema = {
  name: z
    .string()
    .regex(REMOTE_NAME_REGEX)
    .describe('Tên remote cần xoá (vd: remote_agent)'),
};

export const publishRemoteSchema = {
  appDir: z
    .string()
    .describe('Đường dẫn thư mục app con (vd: agent-app, chi-dao-app hoặc đường dẫn tuyệt đối)'),
};

export const cleanArtifactsSchema = {
  names: z
    .array(z.string().regex(REMOTE_NAME_REGEX))
    .optional()
    .describe('Danh sách tên artifact cần xoá (bỏ trống để xoá toàn bộ trừ `keep`)'),
  keep: z
    .array(z.string().regex(REMOTE_NAME_REGEX))
    .optional()
    .default([])
    .describe('Danh sách tên artifact muốn giữ lại'),
};
