import { z } from 'zod';
import { api } from '../api.mjs';
import { errorResult, REMOTE_NAME_REGEX, textResult } from '../utils.mjs';

export function registerUnregisterRemoteTool(server) {
  server.tool(
    'unregister_remote',
    'Huỷ đăng ký và xoá bundle (nếu có) của một app con khỏi Dashboard.',
    {
      name: z.string().regex(REMOTE_NAME_REGEX).describe('Tên remote cần xoá (vd: remote_agent)'),
      dashboardUrl: z.string().optional(),
    },
    async ({ name, dashboardUrl }) => {
      try {
        const data = await api.delete(`/api/artifacts/${encodeURIComponent(name)}`, {
          baseUrl: dashboardUrl,
        });
        return textResult(data);
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );
}
