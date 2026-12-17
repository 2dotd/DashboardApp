import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { WORKSPACE_ROOT } from '../config.mjs';
import { errorResult, REMOTE_NAME_REGEX, textResult } from '../utils.mjs';

export function registerScaffoldRemoteConfigTool(server) {
  server.tool(
    'scaffold_remote_config',
    'Tạo nhanh remote.meta.json và module-federation.config.ts cho một app con mới để kết nối vào Dashboard.',
    {
      appDir: z.string().describe('Thư mục app con mới (tương đối theo workspace hoặc tuyệt đối)'),
      name: z.string().regex(REMOTE_NAME_REGEX).describe('Tên Module Federation remote (vd: remote_orders)'),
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
}
