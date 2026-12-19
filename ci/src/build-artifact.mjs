import path from 'node:path';
import { connect } from '@dagger.io/dagger';
import { artifactService } from '../../mcp/src/modules/artifact/artifact.service.mjs';

const WORKSPACE_ROOT = path.resolve(import.meta.dirname, '..', '..');
const DEFAULT_RUNNER_HOST = 'tcp://localhost:1234';

/**
 * Build một remote app (agent-app, chi-dao-app, ...) bằng Dagger
 * sử dụng shared npm cache volume (/root/.npm) để không phải tải lại dependencies,
 * sau đó xuất dist/ và publish lên Dashboard.
 */
export async function buildAndPublishWithDagger({
  appDir,
  dashboardUrl = process.env.REGISTRY_URL ?? 'http://localhost:3001',
  publish = true,
}) {
  const resolvedAppDir = path.isAbsolute(appDir)
    ? appDir
    : path.resolve(WORKSPACE_ROOT, appDir);
  const appName = path.basename(resolvedAppDir);

  if (!process.env._EXPERIMENTAL_DAGGER_RUNNER_HOST) {
    process.env._EXPERIMENTAL_DAGGER_RUNNER_HOST = DEFAULT_RUNNER_HOST;
  }

  const startedAt = Date.now();

  await connect(
    async (client) => {
      const npmCache = client.cacheVolume('dashboard-npm-cache');
      const source = client.host().directory(resolvedAppDir, {
        exclude: ['node_modules', 'dist', '.git'],
      });

      const built = client
        .container()
        .from('node:22-alpine')
        .withMountedCache('/root/.npm', npmCache)
        .withWorkdir('/app')
        .withDirectory('/app', source)
        .withExec([
          'sh',
          '-c',
          'if [ -f package-lock.json ]; then npm ci --prefer-offline --no-audit --no-fund; else npm install --prefer-offline --no-audit --no-fund; fi',
        ])
        .withExec([
          'sh',
          '-c',
          'if npm run | grep -q "typecheck"; then npm run typecheck; fi',
        ])
        .withExec(['npm', 'run', 'build']);

      await built.directory('/app/dist').export(path.join(resolvedAppDir, 'dist'));
    },
    { LogOutput: process.stderr },
  );

  let publishResult = null;
  if (publish) {
    publishResult = await artifactService.publishArtifact({
      appDir: resolvedAppDir,
      dashboardUrl,
    });
  }

  return {
    ok: true,
    appName,
    appDir: resolvedAppDir,
    durationMs: Date.now() - startedAt,
    published: publishResult,
  };
}
