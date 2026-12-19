import {
  dashboardStatusSchema,
  listRemotesSchema,
} from '../../modules/artifact/artifact.schema.mjs';
import { artifactService } from '../../modules/artifact/artifact.service.mjs';
import { withToolHandler } from '../mappers/mcp-response.mapper.mjs';

export function registerDashboardTools(server, service = artifactService) {
  server.tool(
    'dashboard_status',
    'Kiểm tra Dashboard Host có đang chạy không và xem danh sách app con hiện có.',
    dashboardStatusSchema,
    withToolHandler(() => service.getDashboardStatus(), 'Không kết nối được Dashboard'),
  );

  server.tool(
    'list_remotes',
    'Liệt kê tất cả app con đã đăng ký hoặc đã publish trên Dashboard.',
    listRemotesSchema,
    withToolHandler(() => service.listRemotes()),
  );
}
