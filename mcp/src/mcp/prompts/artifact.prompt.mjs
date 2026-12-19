import { z } from 'zod';

export function registerArtifactPrompts(server) {
  server.prompt(
    'scaffold_artifact_guide',
    'Hướng dẫn tạo mới và publish một Module Federation artifact app trong DashboardApp.',
    {
      appName: z.string().describe('Tên thư mục app con mới (vd: job-list-app)'),
    },
    ({ appName }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `Hãy tạo mới Module Federation artifact app '${appName}' từ template 'artifact-example/':`,
              '1. Copy artifact-example/ (bỏ node_modules/ và dist/) sang ' + appName + '/.',
              '2. Cập nhật remote.meta.json (name khớp ^[A-Za-z_][A-Za-z0-9_]*$).',
              '3. Lưu toàn bộ dữ liệu qua SQLite3 (sql.js) trong src/db/sqliteClient.ts.',
              '4. Xây dựng UI bằng @astryxdesign/core.',
              `5. Gọi tool dagger_build với { "appDir": "${appName}" } để build & publish lên Dashboard.`,
            ].join('\n'),
          },
        },
      ],
    }),
  );
}
