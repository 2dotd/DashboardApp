import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../config/env.mjs';
import { resolveWorkspaceDir } from '../../infrastructure/fs/files.mjs';
import { buildAndPublishWithDagger } from '../../../../ci/src/build-artifact.mjs';

export function createScaffoldService({ daggerBuilder = buildAndPublishWithDagger } = {}) {
  return {
    async scaffoldArtifactConfig({ appDir, name, label, exposedModule, owner, icon, color }) {
      const resolvedDir = resolveWorkspaceDir(appDir);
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

      return {
        ok: true,
        created: [metaPath, mfPath],
        nextStep: 'Build app con (`npm run build`) rồi gọi tool `publish_remote` hoặc `register_remote`.',
      };
    },

    async runDaggerBuild({ appDir, publish }) {
      return daggerBuilder({ appDir, dashboardUrl: env.dashboardUrl, publish });
    },
  };
}

export const scaffoldService = createScaffoldService();
