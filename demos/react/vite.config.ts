import react from '@vitejs/plugin-react';
import { resolve } from 'path';
import { defineConfig } from 'vite';
import { getResolveAliases } from '../shared/resolve-aliases.mts';
import { nxReadySignal } from '@nx/vite/plugins/nx-ready-signal.plugin';

export default defineConfig({
  root: resolve(import.meta.dirname),
  plugins: [react(), nxReadySignal()],
  resolve: {
    alias: getResolveAliases(import.meta.dirname, { includeReact: true }),
  },
  server: {
    port: 4300,
    open: false,
  },
  build: {
    outDir: resolve(import.meta.dirname, '../../dist/demos/react'),
    emptyOutDir: true,
  },
});
