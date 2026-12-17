import { z } from 'zod';
import { api } from '../api.mjs';
import { errorResult, REMOTE_NAME_REGEX, textResult } from '../utils.mjs';

export function registerCleanArtifactsTool(server) {
  server.tool(
    'clean_artifacts',
    'Xoá hàng loạt artifact trên Dashboard (xoá theo danh sách `names`, hoặc xoá tất cả trừ danh sách `keep`).',
    {
      names: z
        .array(z.string().regex(REMOTE_NAME_REGEX))
        .optional()
        .describe('Danh sách tên artifact cần xoá (bỏ trống để xoá toàn bộ trừ `keep`)'),
      keep: z
        .array(z.string().regex(REMOTE_NAME_REGEX))
        .optional()
        .default([])
        .describe('Danh sách tên artifact muốn giữ lại'),
      dashboardUrl: z.string().optional().describe('URL Dashboard (mặc định http://localhost:3001)'),
    },
    async ({ names, keep, dashboardUrl }) => {
      try {
        const keepSet = new Set(keep);
        const listRes = await api.get('/api/artifacts', { baseUrl: dashboardUrl });
        const current = (listRes.artifacts ?? listRes.remotes ?? []).map((a) => a.name);

        const targets = (names && names.length > 0 ? names : current).filter(
          (name) => !keepSet.has(name),
        );

        const deleted = [];
        const failed = [];

        for (const name of targets) {
          try {
            await api.delete(`/api/artifacts/${encodeURIComponent(name)}`, {
              baseUrl: dashboardUrl,
            });
            deleted.push(name);
          } catch (err) {
            failed.push({
              name,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }

        const afterRes = await api.get('/api/artifacts', { baseUrl: dashboardUrl });
        const remaining = (afterRes.artifacts ?? afterRes.remotes ?? []).map((a) => a.name);

        return textResult({
          ok: failed.length === 0,
          deleted,
          failed,
          remaining,
        });
      } catch (err) {
        return errorResult(
          `Clean artifacts thất bại: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    },
  );
}
