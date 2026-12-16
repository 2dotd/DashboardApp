import type { ModuleFederationOptions } from '@module-federation/rsbuild-plugin';
import meta from './remote.meta.json';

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
