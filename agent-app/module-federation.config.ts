import type { ModuleFederationOptions } from '@module-federation/rsbuild-plugin';
import meta from './remote.meta.json';

// `name` và `exposes` lấy từ remote.meta.json -> luôn khớp với thông tin tự đăng ký lên Dashboard
const mfConfig: ModuleFederationOptions = {
  name: meta.name,
  exposes: {
    [meta.exposedModule]: './src/App.tsx',
  },
  shared: {
    react: { singleton: true, requiredVersion: '^19.0.0' },
    'react-dom': { singleton: true, requiredVersion: '^19.0.0' },
  },
};

export default mfConfig;
