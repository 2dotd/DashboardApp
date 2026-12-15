import { defineConfig } from '@rsbuild/core';
import { pluginReact } from '@rsbuild/plugin-react';
import { pluginModuleFederation } from '@module-federation/rsbuild-plugin';
import mfConfig from './module-federation.config';
import { pluginSelfRegister } from './scripts/selfRegisterPlugin.mjs';

export default defineConfig({
  plugins: [
    pluginReact(),
    pluginModuleFederation(mfConfig),
    // Tự đăng ký vào Dashboard khi `npm run dev` / `npm run preview`
    pluginSelfRegister(),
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
