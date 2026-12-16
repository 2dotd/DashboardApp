import { z } from 'zod';
import { api } from '../api.mjs';
import { errorResult, textResult } from '../utils.mjs';

export function registerListRemotesTool(server) {
  server.tool(
    'list_remotes',
    'Liệt kê tất cả app con đã đăng ký hoặc đã publish trên Dashboard.',
    {
      dashboardUrl: z.string().optional().describe('URL Dashboard (mặc định http://localhost:3001)'),
    },
    async ({ dashboardUrl }) => {
      try {
        const data = await api.get('/api/artifacts', { baseUrl: dashboardUrl });
        return textResult(data);
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );
}
