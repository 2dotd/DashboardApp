import { z } from 'zod';
import { buildAndPublishWithDagger } from '../../../ci/src/build-artifact.mjs';
import { errorResult, textResult } from '../utils.mjs';

export function registerDaggerBuildTool(server) {
  server.tool(
    'dagger_build',
    'Ra lệnh cho Dagger Engine (docker compose) build một app con với shared npm cache và tự động publish lên Dashboard.',
    {
      appDir: z.string().describe('Thư mục app con (vd: agent-app, chi-dao-app)'),
      dashboardUrl: z.string().optional().describe('URL Dashboard (mặc định http://localhost:3001)'),
      publish: z.boolean().optional().default(true).describe('Tự động publish sau khi build'),
    },
    async ({ appDir, dashboardUrl, publish }) => {
      try {
        const result = await buildAndPublishWithDagger({ appDir, dashboardUrl, publish });
        return textResult(result);
      } catch (err) {
        return errorResult(`Dagger build thất bại: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  );
}
