/**
 * Rsbuild plugin: app con tự đăng ký vào Dashboard Host khi chạy
 * `npm run dev` hoặc `npm run preview`, và gửi heartbeat định kỳ.
 *
 * Biến môi trường:
 *   REGISTRY_URL        Địa chỉ Dashboard (mặc định http://localhost:3001)
 *   PUBLIC_URL          URL mà trình duyệt truy cập app con (mặc định http://localhost:<port>)
 *   HEARTBEAT_INTERVAL  Số giây giữa 2 lần heartbeat (mặc định 10)
 *   SELF_REGISTER=false Tắt tự đăng ký
 *
 * Khi chạy trong Docker, việc đăng ký do docker/40-self-register.sh đảm nhiệm.
 */
import fs from 'node:fs';
import path from 'node:path';

const PREFIX = '[self-register]';

export function pluginSelfRegister(options = {}) {
  const metaPath = path.resolve(options.metaPath ?? 'remote.meta.json');

  return {
    name: 'plugin-self-register',
    setup(api) {
      if (process.env.SELF_REGISTER === 'false') return;

      const registryUrl = (process.env.REGISTRY_URL ?? 'http://localhost:3001').replace(/\/+$/, '');
      const intervalMs = Number(process.env.HEARTBEAT_INTERVAL ?? 10) * 1000;
      let timer = null;
      let state = 'init'; // init | ok | fail
      let payload = null;

      const register = async () => {
        try {
          const res = await fetch(`${registryUrl}/api/artifacts/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
          if (state !== 'ok') {
            console.log(`${PREFIX} ✔ ${payload.name}@${payload.version} đã đăng ký vào ${registryUrl} (entry ${payload.entry})`);
          }
          state = 'ok';
        } catch (err) {
          if (state !== 'fail') {
            console.warn(`${PREFIX} ✖ chưa kết nối được Dashboard ${registryUrl} (${err.message}). Sẽ thử lại mỗi ${intervalMs / 1000}s...`);
          }
          state = 'fail';
        }
      };

      const start = ({ port }) => {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        const publicUrl = (process.env.PUBLIC_URL ?? `http://localhost:${port}`).replace(/\/+$/, '');
        payload = { ...meta, entry: `${publicUrl}/mf-manifest.json` };
        register();
        timer = setInterval(register, intervalMs);
        timer.unref?.();
      };

      const stop = async () => {
        if (timer) clearInterval(timer);
        timer = null;
        if (!payload || state !== 'ok') return;
        try {
          await fetch(`${registryUrl}/api/artifacts/${payload.name}`, { method: 'DELETE' });
          console.log(`${PREFIX} đã huỷ đăng ký ${payload.name}`);
        } catch {
          /* registry có TTL, bỏ qua */
        }
      };

      api.onAfterStartDevServer(start);
      api.onAfterStartProdServer(start);
      api.onCloseDevServer(stop);

      for (const sig of ['SIGINT', 'SIGTERM']) {
        process.once(sig, () => {
          stop().finally(() => process.exit(0));
        });
      }
    },
  };
}
