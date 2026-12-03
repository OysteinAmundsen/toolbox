import { resolve } from 'path';
import { defineConfig } from 'vite';
import { nxReadySignal } from '@nx/vite/plugins/nx-ready-signal.plugin';

export default defineConfig({
  plugins: [nxReadySignal()],
  resolve: {
    alias: {
      // Map @toolbox-web/grid imports to the local source
      '@toolbox-web/grid/all': resolve(import.meta.dirname, '../../libs/grid/src/all.ts'),
      '@toolbox-web/grid': resolve(import.meta.dirname, '../../libs/grid/src/index.ts'),
      // Map @toolbox-web/grid-angular to the local source
      '@toolbox-web/grid-angular': resolve(import.meta.dirname, '../../libs/grid-angular/src/index.ts'),
      // Map @demo/shared/employee-management imports to the shared folder
      '@demo/shared/employee-management/styles': resolve(
        import.meta.dirname,
        '../shared/employee-management/styles.ts',
      ),
      '@demo/shared/employee-management/demo-styles.css': resolve(
        import.meta.dirname,
        '../shared/employee-management/demo-styles.css',
      ),
      '@demo/shared/employee-management': resolve(
        import.meta.dirname,
        '../shared/employee-management/index.ts',
      ),
      '@demo/shared/calendar': resolve(import.meta.dirname, '../shared/calendar'),
      '@demo/shared/demo-index.css': resolve(import.meta.dirname, '../shared/demo-index.css'),
    },
  },
});
