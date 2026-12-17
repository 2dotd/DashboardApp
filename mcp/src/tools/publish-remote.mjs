import { z } from 'zod';
import { publishArtifact } from '../services/publish-artifact.mjs';
import { errorResult, textResult } from '../utils.mjs';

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
        const data = await publishArtifact({ appDir, dashboardUrl });
        return textResult(data);
      } catch (err) {
        return errorResult(`Publish thất bại: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  );
}
