import { defineConfig } from '@rsbuild/core';
import { pluginReact } from '@rsbuild/plugin-react';
import { pluginModuleFederation } from '@module-federation/rsbuild-plugin';
import mfConfig from './module-federation.config';

const coreTarget = 'http://127.0.0.1:8080';

export default defineConfig({
  plugins: [pluginReact(), pluginModuleFederation(mfConfig)],
  resolve: {
    alias: {
      '@': './src',
    },
  },
  server: {
    port: 3001,
    headers: {
      'Access-Control-Allow-Origin': '*',
    },
    proxy: {
      '/api': coreTarget,
      '/artifacts': coreTarget,
    },
  },
  html: {
    title: 'DashboardApp — Module Federation Host',
    tags: [
      {
        tag: 'link',
        attrs: {
          rel: 'icon',
          type: 'image/svg+xml',
          href: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%230f766e'/%3E%3Cpath d='M8 10h7v7H8zm9 0h7v7h-7zm-9 9h7v7H8zm9 0h7v7h-7z' fill='white'/%3E%3C/svg%3E",
        },
      },
    ],
  },
});
