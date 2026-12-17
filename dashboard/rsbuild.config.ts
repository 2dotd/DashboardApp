import { defineConfig } from '@rsbuild/core';
import { pluginReact } from '@rsbuild/plugin-react';
import { pluginModuleFederation } from '@module-federation/rsbuild-plugin';
import mfConfig from './module-federation.config';
import { registryMiddleware } from './server/registryCore.mjs';
import { remotesStaticMiddleware } from './server/remotesStore.mjs';
import { lifecycleProxyMiddleware } from './server/lifecycleProxy.mjs';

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
  },
  dev: {
    // Registry API chạy chung với dev server -> app con có thể tự đăng ký khi `npm run dev`
    setupMiddlewares: [
      (middlewares) => {
        // /remotes/<name>/* : bundle app con đã publish (cùng origin với Host)
        middlewares.unshift(remotesStaticMiddleware);
        middlewares.unshift(registryMiddleware);
        middlewares.unshift(lifecycleProxyMiddleware);
      },
    ],
  },
  html: {
    title: 'DashboardApp — Module Federation Host',
  },
});
