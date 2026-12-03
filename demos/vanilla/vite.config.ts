import { resolve } from 'path';
import { defineConfig } from 'vite';
import { bookingLogsApiPlugin } from '../shared/booking-logs/vite-plugin.mts';
import { getResolveAliases } from '../shared/resolve-aliases.mts';
import { nxReadySignal } from '@nx/vite/plugins/nx-ready-signal.plugin';

export default defineConfig({
  root: resolve(import.meta.dirname),
  resolve: {
    alias: getResolveAliases(import.meta.dirname),
  },
  plugins: [bookingLogsApiPlugin(), nxReadySignal()],
  server: {
    port: 4000,
    open: false,
  },
  build: {
    outDir: resolve(import.meta.dirname, '../../dist/demos/vanilla'),
    emptyOutDir: true,
  },
});
