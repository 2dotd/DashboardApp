import { z } from 'zod';
import { api } from '../api.mjs';
import { DEFAULT_DASHBOARD_URL } from '../config.mjs';
import { errorResult, textResult } from '../utils.mjs';

export function registerDashboardStatusTool(server) {
  server.tool(
    'dashboard_status',
    'Kiểm tra Dashboard Host có đang chạy không và xem danh sách app con hiện có.',
    {
      dashboardUrl: z.string().optional().describe('URL Dashboard (mặc định http://localhost:3001)'),
    },
    async ({ dashboardUrl }) => {
      try {
        const base = (dashboardUrl || DEFAULT_DASHBOARD_URL).replace(/\/+$/, '');
        const data = await api.get('/api/artifacts', { baseUrl: base });
        const artifacts = data.artifacts ?? data.remotes ?? [];
        return textResult({
          ok: true,
          dashboardUrl: base,
          totalArtifacts: artifacts.length,
          artifacts,
        });
      } catch (err) {
        return errorResult(
          `Không kết nối được Dashboard: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    },
  );
}
