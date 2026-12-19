import { z } from 'zod';
import { REMOTE_NAME_REGEX } from '../artifact/artifact.schema.mjs';

export const scaffoldRemoteConfigSchema = {
  appDir: z.string().describe('Thư mục app con mới (tương đối theo workspace hoặc tuyệt đối)'),
  name: z
    .string()
    .regex(REMOTE_NAME_REGEX)
    .describe('Tên Module Federation remote (vd: remote_orders)'),
  label: z.string().describe('Tên hiển thị trên Dashboard'),
  exposedModule: z.string().optional().default('./App'),
  owner: z.string().optional().default(''),
  icon: z.string().optional().default('🧩'),
  color: z.string().optional().default('#2563eb'),
};

export const daggerBuildSchema = {
  appDir: z.string().describe('Thư mục app con (vd: agent-app, chi-dao-app)'),
  publish: z.boolean().optional().default(true).describe('Tự động publish sau khi build'),
};
