import vue from '@vitejs/plugin-vue';
import { resolve } from 'path';
import { defineConfig } from 'vite';
import { getResolveAliases } from '../shared/resolve-aliases.mts';
import { nxReadySignal } from '@nx/vite/plugins/nx-ready-signal.plugin';

export default defineConfig({
  root: resolve(import.meta.dirname),
  plugins: [
    vue({
      template: {
        compilerOptions: {
          // Treat tbw-* tags as custom elements (web components), not Vue components
          isCustomElement: (tag) => tag.startsWith('tbw-'),
        },
      },
    }),
    nxReadySignal(),
  ],
  resolve: {
    alias: getResolveAliases(import.meta.dirname, { includeVue: true }),
  },
  server: {
    port: 4100,
    open: false,
  },
  build: {
    outDir: resolve(import.meta.dirname, '../../dist/demos/vue'),
    emptyOutDir: true,
  },
});
