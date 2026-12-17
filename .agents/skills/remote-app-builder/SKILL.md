---
name: remote-app-builder
description: >-
  Use this skill whenever the user asks to create/scaffold a new Module Federation
  artifact app (from artifact-example), or whenever modifying any artifact app in
  DashboardApp. Automatically builds (via Dagger or local build) and publishes the
  updated artifact to Dashboard immediately after every code change.
---

# Remote Artifact Builder & Auto-Publisher

Skill tạo mới và cập nhật các **artifact app (Module Federation Remote)** trong `DashboardApp`, dựa trên template chuẩn [artifact-example](file:///Users/votiendat/WorkSpace/DashboardApp/artifact-example), và **tự động build + publish lên Dashboard ngay sau mỗi lần thay đổi code**.

---

## Quy tắc bắt buộc: Sửa là Build & Publish ngay

Mỗi khi tạo mới hoặc chỉnh sửa bất kỳ file nào trong một artifact app (`artifact-example/` hoặc app mới):

1. **Ưu tiên build & publish qua Dagger (`dagger_build`)**:
   - Nếu `dagger-engine` đang chạy (`tcp://localhost:1234`), gọi MCP **`dagger_build`** với `{ "appDir": "<appDir>" }` (dùng chung `dashboard-npm-cache`, không tải lại dependencies và tự động publish lên Dashboard).
2. **Hoặc build local + publish**:
   ```bash
   cd <appDir> && npm run typecheck && npm run build
   ```
   Sau đó gọi MCP **`publish_remote`** với `{ "appDir": "<appDir>" }` (hoặc `node ../mcp/src/cli/publish.mjs .`).
3. **Tuyệt đối KHÔNG tạo thư mục `scripts/`** (`publish.mjs` hay `selfRegisterPlugin.mjs`) bên trong app con — mọi logic build/publish đã gom tập trung trong `ci/` và `mcp/`.
4. **Xác nhận**:
   - Gọi MCP `list_remotes` hoặc `dashboard_status` để kiểm tra artifact mới đã lên Dashboard (`http://localhost:3001`).

> Không kết thúc tác vụ chỉnh sửa artifact khi chưa build & publish lên Dashboard!

---

## Quy trình tạo artifact mới (từ `artifact-example/`)

### Bước 1: Copy khung từ `artifact-example/`

Copy `artifact-example/` (bỏ `node_modules/` và `dist/`) sang `<new-app>/`.

Cấu trúc chuẩn tối giản của một artifact:

```text
<new-app>/
├── package.json
├── tsconfig.json
├── rsbuild.config.ts
├── module-federation.config.ts
├── remote.meta.json
└── src/
    ├── index.tsx           # Async boundary: import('./bootstrap')
    ├── bootstrap.tsx       # Standalone mount cho dev/preview độc lập
    ├── App.tsx             # Component chính expose qua "./App", dùng @astryxdesign/core
    ├── astryx-themes.ts
    ├── types/
    │   └── assets.d.ts
    └── db/                 # BẮT BUỘC: Toàn bộ dữ liệu qua SQLite3 (sql.js)
        └── sqliteClient.ts # Khởi tạo sql.js WASM + các hàm query/CRUD SQL
```

### Bước 2: Cập nhật `remote.meta.json` & `package.json`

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
    "tags": ["artifact", "sqlite"]
  }
  ```
- `name` phải khớp regex `^[A-Za-z_][A-Za-z0-9_]*$` (chỉ dùng chữ, số, `_`; không dùng dấu `-`).
- `src/index.tsx` **bắt buộc** chỉ chứa `import('./bootstrap');` để tránh lỗi `#RUNTIME-006` (`Invalid loadShareSync`) của Module Federation.

### Bước 3: Bắt buộc dùng hoàn toàn SQLite3 (`sql.js`) cho dữ liệu

- **Không** hardcode dữ liệu mock/tĩnh trực tiếp trong `App.tsx` hay state giả bằng mảng/JSON.
- Mọi bảng (`CREATE TABLE`), dữ liệu mẫu ban đầu, truy vấn lọc/thống kê (`SELECT`, `COUNT`, `GROUP BY`...) và thao tác thêm/sửa/xoá (`INSERT`, `UPDATE`, `DELETE`) đều phải thực hiện qua SQLite3 trong `src/db/sqliteClient.ts`.
- `rsbuild.config.ts` đã cấu hình rule `/\.(wasm|db)$/` để copy file `.wasm` và `.db` vào `dist/`.

### Bước 4: Giao diện dùng `@astryxdesign/core`

- Mọi UI mới (layout, card, button, table, banner, badge, selector...) dùng `@astryxdesign/core`.

### Bước 5: Build & Publish

- Gọi MCP `dagger_build` (`{ "appDir": "<new-app>" }`), hoặc `npm install && npm run typecheck && npm run build` rồi gọi MCP `publish_remote`.
