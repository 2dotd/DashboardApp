import fs from 'node:fs/promises';
import path from 'node:path';
import { api } from '../api.mjs';
import { WORKSPACE_ROOT } from '../config.mjs';
import { collectFiles } from '../utils.mjs';

export async function publishArtifact({ appDir, dashboardUrl }) {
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

  return api.post('/api/artifacts/publish', payload, { baseUrl: dashboardUrl });
}
