# DashboardApp MCP Server (`dashboard-app-mcp`)

MCP server giúp Antigravity / Claude / OpenCode tự động kiểm tra, đăng ký, publish và quản lý các Module Federation artifact trong `DashboardApp`.

## Các tool cung cấp

- `dashboard_status` — Kiểm tra Dashboard (`http://localhost:3001` mặc định) và danh sách artifact hiện có.
- `list_artifacts` — Liệt kê các artifact đã đăng ký / đã publish.
- `register_artifact` — Đăng ký một artifact đang chạy tại `entry` (`mf-manifest.json`) vào Dashboard.
- `unregister_artifact` — Huỷ đăng ký và xoá bundle của artifact khỏi Dashboard.
- `publish_artifact` — Đọc `dist/` + `remote.meta.json` của app con và push thẳng bundle lên Dashboard (`/api/artifacts/publish`).
- `clean_artifacts` — Xoá hàng loạt artifact trên Dashboard (theo `names` hoặc giữ lại `keep`).
- `scaffold_artifact_config` — Tạo nhanh `remote.meta.json` và `module-federation.config.ts` cho app con mới.
- `dagger_build` — Build app con qua Dagger Engine với shared npm cache và tự động publish lên Dashboard.

## Cài đặt

```bash
cd /Users/votiendat/WorkSpace/DashboardApp/mcp
npm install
```

## Kết nối vào Antigravity (`~/.gemini/config/mcp_config.json`)

```json
{
  "mcpServers": {
    "dashboard-app": {
      "command": "node",
      "args": ["/Users/votiendat/WorkSpace/DashboardApp/mcp/src/index.mjs"],
      "env": {
        "DASHBOARD_URL": "http://localhost:3001"
      }
    }
  }
}
```
