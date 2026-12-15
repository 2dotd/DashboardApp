import type { ModuleFederationOptions } from '@module-federation/rsbuild-plugin';

const mfConfig: ModuleFederationOptions = {
  name: 'dashboard_host',
  // Remotes are registered dynamically at runtime via `registerRemotes`
  // from `/remotes.json` or the Host UI, so child apps only need to be configured.
  remotes: {},
  shared: {
    react: {
      singleton: true,
      requiredVersion: '^19.0.0',
    },
    'react-dom': {
      singleton: true,
      requiredVersion: '^19.0.0',
    },
  },
};

export default mfConfig;
