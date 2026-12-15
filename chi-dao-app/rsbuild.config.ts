import { defineConfig } from '@rsbuild/core';
import { pluginReact } from '@rsbuild/plugin-react';
import { pluginModuleFederation } from '@module-federation/rsbuild-plugin';
import mfConfig from './module-federation.config';
import { pluginSelfRegister } from './scripts/selfRegisterPlugin.mjs';

export default defineConfig({
  plugins: [
    pluginReact(),
    pluginModuleFederation(mfConfig),
    pluginSelfRegister(),
  ],
  server: {
    port: 3003,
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
    title: 'Quản lý chỉ đạo — Văn phòng HĐQT',
  },
});
