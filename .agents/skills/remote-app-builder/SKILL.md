---
name: remote-app-builder
description: >-
  Use this skill whenever the user asks to create/scaffold a new Module Federation
  remote app (similar to agent-app or chi-dao-app), or whenever modifying any
  remote app in DashboardApp. Automatically builds and publishes the updated app
  to Dashboard immediately after every code change.
---

# Remote App Builder & Auto-Publisher

Skill tạo mới và cập nhật các **app con (Module Federation Remote)** trong `DashboardApp`, theo đúng kiến trúc của `agent-app` / `chi-dao-app`, và **tự động build + publish lên Dashboard ngay sau mỗi lần thay đổi code**.

---

## Quy tắc bắt buộc: Sửa là Publish ngay

Mỗi khi tạo mới hoặc chỉnh sửa bất kỳ file nào trong một app con (`agent-app/`, `chi-dao-app/`, hoặc app con mới):

1. **Build & Typecheck**:
   ```bash
   cd <appDir> && npm run typecheck && npm run build
   ```
2. **Publish ngay lên Dashboard**:
   - **Ưu tiên dùng MCP `dashboard-app`**: gọi tool `publish_remote` với `{ "appDir": "<appDir>" }` (ví dụ `"agent-app"`, `"chi-dao-app"`, `"orders-app"`).
   - **Hoặc nếu chạy CLI**: `cd <appDir> && node ../mcp/src/cli/publish.mjs .` (với `REGISTRY_URL=http://localhost:3001`).
   - **Tuyệt đối KHÔNG tạo thư mục `scripts/`** (`publish.mjs` hay `selfRegisterPlugin.mjs`) bên trong app con — mọi logic publish/register đã gom tập trung trong `mcp/`.
3. **Xác nhận**:
   - Gọi MCP `list_remotes` hoặc `dashboard_status` để kiểm tra app và version mới đã lên Dashboard (`http://localhost:3001`).

> Không kết thúc tác vụ chỉnh sửa app con khi chưa chạy `npm run build` + `publish_remote`!
> Nếu cần tách thành một version mới trên trang Admin/Preview, tăng `version` trong `remote.meta.json` trước khi build & publish.

---

## Quy trình tạo app con mới (giống `agent-app` / `chi-dao-app`)

### Bước 1: Tạo khung từ app mẫu hoặc MCP `scaffold_remote_config`

Có thể copy khung từ `agent-app/` (bỏ `node_modules/`, `dist/`, `.data/`) sang `<new-app>/`, hoặc gọi MCP `scaffold_remote_config` để tạo `remote.meta.json` và `module-federation.config.ts`.

Cấu trúc chuẩn của một app con:

```text
<new-app>/
├── package.json
├── tsconfig.json
├── rsbuild.config.ts
├── module-federation.config.ts
├── remote.meta.json
├── Dockerfile
├── nginx.conf
└── src/
    ├── index.tsx           # Async boundary: import('./bootstrap')
    ├── bootstrap.tsx       # Standalone mount cho dev/preview độc lập
    ├── App.tsx             # Component chính expose qua "./App", dùng @astryxdesign/core
    ├── HostBridge.tsx      # Nhận props/toast/user từ Dashboard Host
    ├── astryx-themes.ts
    └── db/                 # BẮT BUỘC: Toàn bộ dữ liệu qua SQLite3 (sql.js)
        ├── <app>.db        # File SQLite3 nhúng/khởi tạo sẵn
        └── sqliteClient.ts # Khởi tạo sql.js WASM + các hàm query/CRUD SQL
```

### Bước 2: Chuẩn `remote.meta.json` & `module-federation.config.ts`

- `remote.meta.json`:
  ```json
  {
    "name": "remote_<ten_app>",
    "label": "<Tên Hiển Thị>",
    "exposedModule": "./App",
    "description": "<Mô tả ngắn hiển thị trên card Dashboard>",
    "version": "1.0.0",
    "owner": "<Team>",
    "icon": "🧩",
    "color": "#2563eb",
    "tags": ["remote"]
  }
  ```
- `name` phải khớp regex `^[A-Za-z_][A-Za-z0-9_]*$` (chỉ dùng chữ, số, `_`; không dùng dấu `-`).
- `module-federation.config.ts` đọc `meta.name` và `meta.exposedModule` từ `remote.meta.json`, share `react` và `react-dom` với `singleton: true, requiredVersion: '^19.0.0'`.
- `src/index.tsx` **bắt buộc** chỉ chứa `import('./bootstrap');` để tránh lỗi `#RUNTIME-006` (`Invalid loadShareSync`) của Module Federation.

### Bước 3: Bắt buộc dùng hoàn toàn SQLite3 (`sql.js`) cho dữ liệu

Mọi app con **BẮT BUỘC** phải dùng hoàn toàn **SQLite3** (`sql.js` WASM) cho toàn bộ tầng dữ liệu:

- **Không** hardcode dữ liệu mock/tĩnh trực tiếp trong `App.tsx` hay state giả bằng mảng/JSON.
- Mọi bảng, dữ liệu mẫu ban đầu (`.db` hoặc `CREATE TABLE` + `INSERT` seed), truy vấn lọc/thống kê (`SELECT`, `COUNT`, `GROUP BY`...) và thao tác thêm/sửa/xoá (`INSERT`, `UPDATE`, `DELETE`) đều phải thực hiện qua SQLite3 trong `src/db/sqliteClient.ts` (tham khảo `agent-app/src/db/sqliteClient.ts` và `chi-dao-app/src/db/sqliteClient.ts`).
- Đảm bảo `rsbuild.config.ts` copy file `.wasm` của `sql.js` và `.db` (nếu có) vào `dist/` để chạy được cả standalone lẫn khi publish lên Dashboard.

### Bước 4: Giao diện dùng `@astryxdesign/core`

- Mọi UI mới (layout, card, button, table, banner, badge, selector...) dùng `@astryxdesign/core` (tham khảo `agent-app/src/App.tsx`).

### Bước 5: Cài dependencies, Build & Publish

```bash
cd <new-app>
npm install
npm run typecheck && npm run build
```

Sau đó gọi ngay MCP `publish_remote` với `appDir: "<new-app>"` và kiểm tra bằng `dashboard_status`.
