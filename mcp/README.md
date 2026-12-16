# DashboardApp MCP Server (`dashboard-app-mcp`)

MCP server giúp Claude (hoặc OpenCode / Antigravity) tự động kiểm tra, đăng ký, publish và quản lý các app con Module Federation trong `DashboardApp`.

## Các tool cung cấp

- `dashboard_status` — Kiểm tra Dashboard (`http://localhost:3001` mặc định) và danh sách app con.
- `list_remotes` — Liệt kê các app con đã đăng ký / đã publish.
- `register_remote` — Đăng ký một app con đang chạy tại `entry` (`mf-manifest.json`) vào Dashboard.
- `publish_remote` — Đọc `dist/` + `remote.meta.json` của app con và push thẳng bundle lên Dashboard (`/api/remotes/publish`).
- `unregister_remote` — Huỷ đăng ký và xoá bundle của app con khỏi Dashboard.
- `scaffold_remote_config` — Tạo nhanh `remote.meta.json` và `module-federation.config.ts` cho app con mới.

## Cài đặt

```bash
cd /Users/votiendat/WorkSpace/DashboardApp/mcp
npm install
```

## Kết nối vào Claude Code (`~/.claude/mcp.json`)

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
