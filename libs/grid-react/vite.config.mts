/// <reference types='vitest' />
import react from '@vitejs/plugin-react';
import { copyFileSync } from 'fs';
import * as path from 'path';
import { defineConfig, type Plugin } from 'vite';
import dts from 'vite-plugin-dts';
import { bundleBudget } from '../../tools/vite-bundle-budget.mts';
import { rewriteDtsSpecifiers } from '../../tools/vite-dts-esm-specifiers.mts';

// These options were migrated by @nx/vite:convert-to-inferred from the project.json file.
const configValues = { default: {}, development: {}, production: {} };

// Determine the correct configValue to use based on the configuration
const nxConfiguration = process.env.NX_TASK_TARGET_CONFIGURATION ?? 'default';

const options = {
  ...configValues.default,
  ...(configValues[nxConfiguration] ?? {}),
};

const outDir = path.resolve(import.meta.dirname, '../../dist/libs/grid-react');

// Resolve @toolbox-web/grid paths for tests (source, so tests pass without building grid first)
const gridSrcPath = path.resolve(import.meta.dirname, '../../libs/grid/src');

/** Copy README.md to dist for npm publishing */
function copyReadme(): Plugin {
  return {
    name: 'copy-readme',
    writeBundle() {
      try {
        copyFileSync(path.resolve(import.meta.dirname, 'README.md'), path.resolve(outDir, 'README.md'));
      } catch {
        /* ignore */
      }
    },
  };
}

/** Copy LICENSE to dist — MIT requires the notice to ship with every copy of the software. */
function copyLicense(): Plugin {
  return {
    name: 'copy-license',
    writeBundle() {
      copyFileSync(path.resolve(import.meta.dirname, 'LICENSE'), path.resolve(outDir, 'LICENSE'));
    },
  };
}

/**
 * Copy package.json to dist for npm publishing and `yalc push`.
 * The inferred `@nx/vite/plugin` build does NOT emit a package.json (the old
 * `@nx/vite:build` executor did), and `link:push` skips any dist dir without one.
 */
function copyPackageJson(): Plugin {
  return {
    name: 'copy-package-json',
    writeBundle() {
      try {
        copyFileSync(path.resolve(import.meta.dirname, 'package.json'), path.resolve(outDir, 'package.json'));
      } catch {
        /* ignore */
      }
    },
  };
}

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/libs/grid-react',
  plugins: [
    react(),
    dts({
      entryRoot: 'src',
      tsconfigPath: path.join(import.meta.dirname, 'tsconfig.lib.json'),
      // Preserve @toolbox-web/grid imports in .d.ts output instead of resolving to relative paths
      pathsToAliases: false,
      afterBuild: rewriteDtsSpecifiers, // ESM-valid `.js` specifiers for node16/nodenext consumers (#659)
    }),
    copyReadme(),
    copyLicense(),
    copyPackageJson(),
    bundleBudget({
      outDir,
      budgets: [{ path: 'index.js', maxSize: 50 * 1024 }],
    }),
  ],
  build: {
    outDir: '../../dist/libs/grid-react',
    emptyOutDir: true,
    reportCompressedSize: true,
    commonjsOptions: {
      transformMixedEsModules: true,
    },
    lib: {
      // Multiple entry points: main index + all feature modules
      entry: {
        index: 'src/index.ts',
        'features/clipboard': 'src/features/clipboard.ts',
        'features/column-virtualization': 'src/features/column-virtualization.ts',
        'features/context-menu': 'src/features/context-menu.ts',
        'features/editing': 'src/features/editing.ts',
        'features/export': 'src/features/export.ts',
        'features/filtering': 'src/features/filtering.ts',
        'features/grouping-columns': 'src/features/grouping-columns.ts',
        'features/grouping-rows': 'src/features/grouping-rows.ts',
        'features/index': 'src/features/index.ts',
        'features/master-detail': 'src/features/master-detail.ts',
        'features/multi-sort': 'src/features/multi-sort.ts',
        'features/pinned-columns': 'src/features/pinned-columns.ts',
        'features/pinned-rows': 'src/features/pinned-rows.ts',
        'features/pivot': 'src/features/pivot.ts',
        'features/print': 'src/features/print.ts',
        'features/reorder-columns': 'src/features/reorder-columns.ts',
        'features/responsive': 'src/features/responsive.ts',
        'features/row-drag-drop': 'src/features/row-drag-drop.ts',
        'features/selection': 'src/features/selection.ts',
        'features/server-side': 'src/features/server-side.ts',
        'features/shell': 'src/features/shell.ts',
        'features/sticky-rows': 'src/features/sticky-rows.ts',
        'features/tooltip': 'src/features/tooltip.ts',
        'features/tree': 'src/features/tree.ts',
        'features/undo-redo': 'src/features/undo-redo.ts',
        'features/visibility': 'src/features/visibility.ts',
      },
      name: '@toolbox-web/grid-react',
      formats: ['es' as const],
    },
    rollupOptions: {
      external: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        '@toolbox-web/grid',
        '@toolbox-web/grid/all',
        /^@toolbox-web\/grid/,
      ],
      output: {
        // Preserve the entry structure
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
      },
    },
  },
  test: {
    name: '@toolbox-web/grid-react',
    watch: false,
    globals: true,
    environment: 'jsdom',
    include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    reporters: process.env.CI
      ? [
          'default',
          ['github-actions', { jobSummary: { enabled: false } }],
          '../../tools/vitest-github-summary-reporter.ts',
        ]
      : ['default'],
    coverage: {
      reportsDirectory: '../../coverage/libs/grid-react',
      provider: 'v8' as const,
      reporter: ['text', 'json-summary'],
      thresholds: { statements: 70, branches: 70, functions: 70, lines: 70 },
    },
    alias: [
      // Resolve @toolbox-web/grid-react feature imports to local source (for tests)
      {
        find: /^@toolbox-web\/grid-react\/features\/(.+)$/,
        replacement: path.join(import.meta.dirname, 'src/features/$1.ts'),
      },
      {
        find: '@toolbox-web/grid-react/features',
        replacement: path.join(import.meta.dirname, 'src/features/index.ts'),
      },
      // Resolve plugin imports to grid source (so tests pass without building grid)
      {
        find: /^@toolbox-web\/grid\/plugins\/(.+)$/,
        replacement: path.join(gridSrcPath, 'lib/plugins/$1/index.ts'),
      },
      // Resolve @toolbox-web/grid/features/* to grid source
      {
        find: /^@toolbox-web\/grid\/features\/(.+)$/,
        replacement: path.join(gridSrcPath, 'lib/features/$1.ts'),
      },
      // Resolve @toolbox-web/grid/all to grid source
      { find: '@toolbox-web/grid/all', replacement: path.join(gridSrcPath, 'all.ts') },
      // Resolve @toolbox-web/grid to grid source
      { find: '@toolbox-web/grid', replacement: path.join(gridSrcPath, 'public.ts') },
    ],
  },
}));
