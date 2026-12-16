import { defineConfig } from '@rsbuild/core';
import { pluginReact } from '@rsbuild/plugin-react';
import { pluginModuleFederation } from '@module-federation/rsbuild-plugin';
import mfConfig from './module-federation.config';

export default defineConfig({
  plugins: [
    pluginReact(),
    pluginModuleFederation(mfConfig),
  ],
  server: {
    port: 3002,
    headers: {
      'Access-Control-Allow-Origin': '*',
    },
  },
  output: {
    assetPrefix: 'auto',
  },
  tools: {
    rspack: {
      module: {
        rules: [
          {
            test: /\.(wasm|db)$/,
            type: 'asset/resource',
          },
        ],
      },
    },
  },
  html: {
    title: 'Agent App — Module Federation Remote',
  },
});
