import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { api } from '../api.mjs';
import { WORKSPACE_ROOT } from '../config.mjs';
import { collectFiles, errorResult, textResult } from '../utils.mjs';

export function registerPublishRemoteTool(server) {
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

        const data = await api.post('/api/artifacts/publish', payload, { baseUrl: dashboardUrl });
        return textResult(data);
      } catch (err) {
        return errorResult(`Publish thất bại: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  );
}
