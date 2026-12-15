# DashboardApp — Module Federation 2.0 Host (App Lớn)

Ứng dụng Host (App Lớn) xây dựng bằng **Rsbuild + React 19 + TypeScript + Astryx + Module Federation 2.0** (`@module-federation/rsbuild-plugin` & `@module-federation/enhanced/runtime`).

App con (Remote) chỉ cần khai báo cấu hình vào `public/remotes.json` (hoặc thêm trực tiếp trên giao diện Host) là Host sẽ tự động gọi `registerRemotes` và `loadRemote` để tải và hiển thị app con.

## 1. Cấu trúc dự án

- [module-federation.config.ts](module-federation.config.ts) — Cấu hình Module Federation cho Host (`dashboard_host`, `shared` React singleton).
- [src/index.tsx](src/index.tsx) — **Async boundary**: chỉ `import('./bootstrap')`. Không import React/Astryx/shared module ở file này, nếu không sẽ lỗi `RUNTIME-006 (loadShareSync)` và trang trắng.
- [src/bootstrap.tsx](src/bootstrap.tsx) — Setup thật của app (Astryx CSS + `Theme`, `ReactDOM.createRoot`).
- [rsbuild.config.ts](rsbuild.config.ts) — Cấu hình Rsbuild dev server (port `3001`) & build.
- [public/remotes.json](public/remotes.json) — Danh sách cấu hình các app con mặc định.
- [src/services/remoteRegistry.ts](src/services/remoteRegistry.ts) — Đăng ký runtime (`registerRemotes`) và tải module (`loadRemote`).
- [src/components/RemoteAppView.tsx](src/components/RemoteAppView.tsx) — Render app con với `React.lazy`, `Suspense` và `ErrorBoundary`.
- [src/components/RemoteManager.tsx](src/components/RemoteManager.tsx) — Giao diện thêm/bật/tắt/xóa cấu hình app con ngay trên trình duyệt.
- [Dockerfile](Dockerfile) & [nginx.conf](nginx.conf) — Multi-stage Docker build phục vụ bản production qua Nginx.

## 2. Chạy ở máy local

```bash
npm install
npm run dev
```

Mở trình duyệt tại `http://localhost:3000`.

## 3. Cấu hình App Con để load lên App Lớn

### Cách A: Cấu hình trong `public/remotes.json`

```json
{
  "remotes": [
    {
      "id": "demo-analytics",
      "name": "remote_analytics",
      "label": "Analytics App",
      "entry": "http://localhost:3001/mf-manifest.json",
      "exposedModule": "./App",
      "description": "App con Analytics",
      "enabled": true
    }
  ]
}
```

### Cách B: Thêm trực tiếp trên UI của App Lớn

Vào tab **Cấu hình App Con** → điền `Remote Name`, `Manifest / Entry URL` (`http://.../mf-manifest.json`), `Exposed Module` (`./App`) → bấm **Đăng ký & Lưu App Con**.

### Cấu hình mẫu phía App Con (Rsbuild)

```ts
// module-federation.config.ts (trong App Con)
import type { ModuleFederationOptions } from '@module-federation/rsbuild-plugin';

const mfConfig: ModuleFederationOptions = {
  name: 'remote_analytics',
  exposes: {
    './App': './src/App.tsx',
  },
  shared: {
    react: { singleton: true, requiredVersion: '^18.3.1' },
    'react-dom': { singleton: true, requiredVersion: '^18.3.1' },
  },
};

export default mfConfig;
```

> Lưu ý: App con cần bật CORS (`Access-Control-Allow-Origin: *`) để Host từ origin khác có thể fetch `mf-manifest.json` và các chunk JS.

## 4. Build & Chạy bằng Docker

Build image:

```bash
docker build -t dashboard-host-app .
```

Chạy container (mount `remotes.json` từ ngoài để thêm/sửa app con mà không cần rebuild image):

```bash
docker run -d \
  -p 3000:80 \
  -v $(pwd)/public/remotes.json:/usr/share/nginx/html/remotes.json:ro \
  --name dashboard-host-app \
  dashboard-host-app
```

Hoặc dùng Docker Compose:

```bash
docker compose up -d --build
```
