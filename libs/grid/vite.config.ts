/// <reference types="vitest" />
import { copyFileSync, mkdirSync, readdirSync, readFileSync } from 'fs';
import { browserslistToTargets, Features } from 'lightningcss';
import { dirname, resolve } from 'path';
import cleanup from 'rollup-plugin-cleanup';
import { build, type BuildOptions, defineConfig, type LibraryOptions, type Plugin } from 'vite';
import dts from 'vite-plugin-dts';
import { gzipSync } from 'zlib';
import { bundleBudget } from '../../tools/vite-bundle-budget.mts';
import { assertSingleStateCopy, coreImports } from '../../tools/vite-core-imports.mts';
import { rewriteDtsSpecifiers } from '../../tools/vite-dts-esm-specifiers.mts';
import { hoistCoreStyles, oxcPostMinify } from '../../tools/vite-post-minify.mts';

// These options were migrated by @nx/vite:convert-to-inferred from the project.json file.
const configValues = { default: {}, development: {}, production: {} };

// Determine the correct configValue to use based on the configuration
const nxConfiguration = process.env.NX_TASK_TARGET_CONFIGURATION ?? 'default';

const options = {
  ...configValues.default,
  ...(configValues[nxConfiguration] ?? {}),
};

// Read package.json version for build-time injection
const pkg = JSON.parse(readFileSync(resolve(import.meta.dirname, 'package.json'), 'utf-8'));
const gridVersion = pkg.version;

// Build-time defines. MUST be applied to the main config AND every nested
// programmatic build() below — those use `configFile: false`, so they do NOT
// inherit the top-level `define`. Without this, secondary entries
// (features/registry.js, plugins/*/index.js) ship the literal `__GRID_VERSION__`
// and fall back to 'dev' at runtime, collapsing per-version registry isolation
// into a single shared `@dev` symbol (gh: multi-version coexistence).
const gridDefine = { __GRID_VERSION__: JSON.stringify(gridVersion) };

/**
 * Shared CSS config applied to the main build AND every nested programmatic
 * build() below (those use `configFile: false`, so they do NOT inherit the
 * top-level `css`).
 *
 * The default CSS minifier (lightningcss) LOWERS `light-dark()` into
 * `var(--lightningcss-light,…) var(--lightningcss-dark,…)` toggle vars whose
 * defining `:root` rule is only emitted alongside the CSS that declared them.
 * Plugin styles are injected as STANDALONE adopted stylesheets
 * (`grid.registerStyles` → `document.adoptedStyleSheets`), so that toggle root
 * is absent and every `light-dark()` colour silently drops — the tooltip lost
 * its background, border, and arrow after the Vite 8 upgrade. Excluding the
 * LightDark feature keeps `light-dark()` verbatim; the grid targets modern
 * browsers that support it natively (it also relies on CSS anchor positioning /
 * `@position-try`, which cannot be polyfilled anyway).
 */
/**
 * Browser floor for CSS output — MUST match the "Browser Support" table in
 * `apps/docs/src/content/docs/grid/platform.mdx` (raising it is a breaking change).
 *
 * Vite's default `cssTarget` (Chrome 87 / Safari 14) made lightningcss emit
 * `-webkit-mask-*` etc. for browsers the grid never supported — and Vite runs
 * lightningcss twice (transform, then `cssMinify`), so each pass re-prefixed the
 * previous output (`-webkit-mask-image` ×3 in `index.js`). Declaring the real
 * floor ships exactly the prefixes the supported browsers need. Both knobs are
 * required: `css.lightningcss.targets` drives the transform pass and
 * `build.cssTarget` the minify pass.
 */
const cssBrowserTargets = ['chrome123', 'edge123', 'firefox121', 'safari17.5'];

const cssConfig = {
  transformer: 'lightningcss' as const,
  lightningcss: {
    exclude: Features.LightDark,
    // Native nesting increases style recalculation cost for wide grids.
    include: Features.Nesting,
    targets: browserslistToTargets(cssBrowserTargets.map((t) => t.replace(/^([a-z]+)/, '$1 '))),
  },
};

/**
 * Shared terser options for the main build AND every nested `build()` below.
 *
 * `passes: 3` lets terser re-run its compressor over its own output; the second
 * and third passes fold inlined constants, collapse the now-single-use
 * temporaries that pass 1 created, and drop branches that only became dead
 * after inlining. Measured on core `index.js`: −0.9 kB raw / −0.3 kB gz versus
 * the default single pass, with no semantic change (no `unsafe_*` flags). Passes
 * beyond 3 did not move the size.
 */
const terserOptions = { compress: { passes: 3 } };

/**
 * Post-terser passes for EVERY build (main + nested): oxc re-minify, then lift the
 * core stylesheet string to the top of the ES module. See `tools/vite-post-minify.mts`.
 */
const postMinify = (): Plugin[] => [oxcPostMinify(), hoistCoreStyles()];

const outDir = resolve(import.meta.dirname, '../../dist/libs/grid');
const pluginsDir = resolve(import.meta.dirname, 'src/lib/plugins');
const featuresDir = resolve(import.meta.dirname, 'src/lib/features');

/** Auto-discover plugin names from filesystem */
const pluginNames = readdirSync(pluginsDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && d.name !== 'all' && d.name !== 'shared')
  .map((d) => d.name);

/** Auto-discover feature module names from filesystem (all .ts files except registry and specs) */
const featureNames = readdirSync(featuresDir)
  .filter((f) => f.endsWith('.ts') && !f.includes('.spec.') && f !== 'registry.ts')
  .map((f) => f.replace('.ts', ''));

/** Convert plugin name to UMD global: "pinned-rows" -> "TbwGridPlugin_pinnedRows" */
const toUmdGlobal = (name: string) =>
  'TbwGridPlugin_' +
  name
    .split('-')
    .map((p, i) => (i === 0 ? p : p[0].toUpperCase() + p.slice(1)))
    .join('');

/** Format bytes to human-readable size */
const formatSize = (bytes: number) => (bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(2)} kB`);

/** Get file size with gzip */
const getFileSizes = (path: string) => {
  try {
    const content = readFileSync(path);
    return { size: content.length, gzip: gzipSync(content).length };
  } catch {
    return null;
  }
};

/** Shared build options factory */
const libBuild = (opts: { entry: string; outDir: string; lib: LibraryOptions } & Partial<BuildOptions>) =>
  build({
    configFile: false,
    logLevel: 'warn',
    define: gridDefine,
    css: cssConfig,
    plugins: postMinify(),
    build: { emptyOutDir: false, sourcemap: true, ...opts },
  });

/** Externalize plugin hard dependencies in per-plugin ESM builds (core imports: see `coreImports`). */
function externalizeCore(): Plugin {
  return {
    name: 'externalize-core',
    enforce: 'pre',
    resolveId(source, importer) {
      const norm = importer?.replace(/\\/g, '/');
      if (!norm?.includes('/plugins/')) return null;
      // A hard dependency on another plugin (`import { HierarchyPlugin } from '../hierarchy'`)
      // stays a separate module so the consumer's bundler includes it once.
      if (importer && source.startsWith('../')) {
        const target = resolve(dirname(importer), source).replace(/\\/g, '/');
        const dep = target.match(/\/lib\/plugins\/([\w-]+)$/)?.[1];
        const own = norm.match(/\/lib\/plugins\/([\w-]+)\//)?.[1];
        if (dep && dep !== own && dep !== 'shared') {
          return { id: `@toolbox-web/grid/plugins/${dep}`, external: true };
        }
      }
      return null;
    },
  };
}

/**
 * Per-symbol core import routing for per-plugin bundles (ESM + UMD): public API
 * comes from `@toolbox-web/grid` (one shared instance), internal helpers inline.
 * See tools/vite-core-imports.mts.
 */
const pluginCoreImports = (group: string, allowedExternals?: (id: string) => boolean) =>
  coreImports({
    publicEntry: resolve(import.meta.dirname, 'src/index.ts'),
    publicId: '@toolbox-web/grid',
    srcRoot: resolve(import.meta.dirname, 'src'),
    coreRoot: resolve(import.meta.dirname, 'src/lib/core'),
    tsconfig: resolve(import.meta.dirname, 'tsconfig.lib.json'),
    coreBundle: resolve(outDir, 'index.js'),
    group,
    allowedExternals,
  });

/** Copy theme CSS files to dist/themes from shared libs/themes */
function copyThemes(): Plugin {
  return {
    name: 'copy-themes',
    writeBundle() {
      const src = resolve(import.meta.dirname, '../../libs/themes');
      const dest = resolve(outDir, 'themes');
      try {
        mkdirSync(dest, { recursive: true });
        readdirSync(src)
          .filter((f) => f.endsWith('.css'))
          .forEach((f) => copyFileSync(resolve(src, f), resolve(dest, f)));
      } catch {
        /* ignore */
      }
    },
  };
}

/** Copy README.md to dist for npm publishing */
function copyReadme(): Plugin {
  return {
    name: 'copy-readme',
    writeBundle() {
      try {
        copyFileSync(resolve(import.meta.dirname, 'README.md'), resolve(outDir, 'README.md'));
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
      copyFileSync(resolve(import.meta.dirname, 'LICENSE'), resolve(outDir, 'LICENSE'));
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
        copyFileSync(resolve(import.meta.dirname, 'package.json'), resolve(outDir, 'package.json'));
      } catch {
        /* ignore */
      }
    },
  };
}

/** Build each plugin as separate ES/CJS modules (parallel, no dts - types bundled in main) */
function buildPluginModules(): Plugin {
  return {
    name: 'build-plugin-modules',
    async writeBundle() {
      // Pre-create ALL plugin directories synchronously before parallel builds
      // This eliminates race conditions when multiple parallel builds start simultaneously
      // First ensure the parent directories exist
      mkdirSync(resolve(outDir, 'lib/plugins'), { recursive: true });
      for (const name of pluginNames) {
        try {
          mkdirSync(resolve(outDir, `lib/plugins/${name}`), { recursive: true });
        } catch {
          // Ignore EEXIST errors from parallel operations
        }
      }

      // Build all plugins in parallel for speed (directories already exist)
      await Promise.all(
        pluginNames.map(async (name) => {
          const dir = resolve(outDir, `lib/plugins/${name}`);
          await build({
            configFile: false,
            logLevel: 'silent',
            define: gridDefine,
            css: cssConfig,
            plugins: [
              pluginCoreImports('esm-plugins', (id) => id.startsWith('@toolbox-web/grid/plugins/')),
              externalizeCore(),
              ...postMinify(),
            ],
            build: {
              outDir: dir,
              emptyOutDir: false,
              sourcemap: true,
              minify: 'terser',
              terserOptions,
              cssTarget: cssBrowserTargets,
              lib: {
                entry: resolve(pluginsDir, `${name}/index.ts`),
                formats: ['es'],
                fileName: () => 'index.js',
              },
            },
          });
        }),
      );
      assertSingleStateCopy('esm-plugins');

      // Print plugin sizes summary
      console.log('\n\x1b[36mPlugin modules:\x1b[0m');
      for (const name of pluginNames.sort()) {
        const esFile = resolve(outDir, `lib/plugins/${name}/index.js`);
        const sizes = getFileSizes(esFile);
        if (sizes) {
          const pad = name.padEnd(20);
          console.log(`  ${pad} ${formatSize(sizes.size).padStart(10)} │ gzip: ${formatSize(sizes.gzip)}`);
        }
      }
    },
  };
}

/** Externalize core + plugin imports in feature builds */
function externalizeForFeatures(): Plugin {
  return {
    name: 'externalize-for-features',
    enforce: 'pre',
    resolveId(source, importer) {
      const norm = importer?.replace(/\\/g, '/');
      if (!norm?.includes('/features/')) return null;

      // Don't externalize utils/diagnostics — small utilities that should be inlined.
      if (source.endsWith('core/internal/diagnostics') || source.endsWith('core/internal/utils')) return null;
      if (source.includes('/core/') || source.startsWith('../../core/') || source.startsWith('../core/')) {
        return { id: '@toolbox-web/grid', external: true };
      }

      // Plugin imports → @toolbox-web/grid/plugins/<name>
      const pluginMatch = source.match(/\/plugins\/([\w-]+)/);
      if (pluginMatch) {
        return { id: `@toolbox-web/grid/plugins/${pluginMatch[1]}`, external: true };
      }

      // Registry import from feature modules → @toolbox-web/grid/features/registry
      if (source === './registry' || source.endsWith('/features/registry')) {
        return { id: '@toolbox-web/grid/features/registry', external: true };
      }

      return null;
    },
  };
}

/** Build feature registry + feature modules as separate ES entry points (parallel) */
function buildFeatureModules(): Plugin {
  return {
    name: 'build-feature-modules',
    async writeBundle() {
      const featDir = resolve(outDir, 'lib/features');
      mkdirSync(featDir, { recursive: true });

      // Build registry first (features depend on it)
      await build({
        configFile: false,
        logLevel: 'silent',
        define: gridDefine,
        css: cssConfig,
        plugins: [externalizeForFeatures(), ...postMinify()],
        build: {
          outDir: featDir,
          emptyOutDir: false,
          sourcemap: true,
          minify: 'terser',
          terserOptions,
          cssTarget: cssBrowserTargets,
          lib: {
            entry: resolve(featuresDir, 'registry.ts'),
            formats: ['es'],
            fileName: () => 'registry.js',
          },
        },
      });

      // Build all feature modules in parallel
      await Promise.all(
        featureNames.map((name) =>
          build({
            configFile: false,
            logLevel: 'silent',
            define: gridDefine,
            css: cssConfig,
            plugins: [externalizeForFeatures(), ...postMinify()],
            build: {
              outDir: featDir,
              emptyOutDir: false,
              sourcemap: true,
              minify: 'terser',
              terserOptions,
              cssTarget: cssBrowserTargets,
              lib: {
                entry: resolve(featuresDir, `${name}.ts`),
                formats: ['es'],
                fileName: () => `${name}.js`,
              },
            },
          }),
        ),
      );

      // Print feature sizes summary
      console.log('\n\x1b[36mFeature modules:\x1b[0m');
      const registrySizes = getFileSizes(resolve(featDir, 'registry.js'));
      if (registrySizes) {
        console.log(
          `  ${'registry'.padEnd(20)} ${formatSize(registrySizes.size).padStart(10)} │ gzip: ${formatSize(registrySizes.gzip)}`,
        );
      }
      for (const name of featureNames.sort()) {
        const sizes = getFileSizes(resolve(featDir, `${name}.js`));
        if (sizes) {
          const pad = name.padEnd(20);
          console.log(`  ${pad} ${formatSize(sizes.size).padStart(10)} │ gzip: ${formatSize(sizes.gzip)}`);
        }
      }
    },
  };
}

/** Build UMD bundles for CDN usage */
function buildUmdBundles(): Plugin {
  return {
    name: 'build-umd-bundles',
    async writeBundle() {
      // Ensure base output directory exists (may not exist yet when writeBundle fires on CI)
      mkdirSync(outDir, { recursive: true });

      const umd = resolve(outDir, 'umd');
      const umdPlugins = resolve(umd, 'plugins');
      mkdirSync(umdPlugins, { recursive: true });

      // Core + All-in-one UMD
      await libBuild({
        outDir: umd,
        minify: 'terser',
        terserOptions,
        cssTarget: cssBrowserTargets,
        entry: '',
        lib: {
          entry: resolve(import.meta.dirname, 'src/index.ts'),
          name: 'TbwGrid',
          formats: ['umd'],
          fileName: () => 'grid.umd.js',
        },
      });
      await libBuild({
        outDir: umd,
        minify: 'terser',
        terserOptions,
        cssTarget: cssBrowserTargets,
        entry: '',
        lib: {
          entry: resolve(import.meta.dirname, 'src/all.ts'),
          name: 'TbwGrid',
          formats: ['umd'],
          fileName: () => 'grid.all.umd.js',
        },
      });

      // Individual plugin UMDs (parallel). Public core API resolves to the
      // `TbwGrid` global; internal helpers are inlined (see pluginCoreImports).
      // DEPRECATED (remove in v4): a plugin's hard dependency on another plugin
      // (`../hierarchy`) is not externalized, so it is INLINED into the
      // dependent UMD file. v4 externalizes it to the dependency's own
      // `TbwGridPlugin_<name>` global instead (documented in umd-readme.md).
      await Promise.all(
        pluginNames.map((name) =>
          build({
            configFile: false,
            logLevel: 'silent',
            define: gridDefine,
            css: cssConfig,
            plugins: [pluginCoreImports('umd-plugins'), ...postMinify()],
            build: {
              outDir: umdPlugins,
              emptyOutDir: false,
              sourcemap: true,
              minify: 'terser',
              terserOptions,
              cssTarget: cssBrowserTargets,
              lib: {
                entry: resolve(pluginsDir, `${name}/index.ts`),
                name: toUmdGlobal(name),
                formats: ['umd'],
                fileName: () => `${name}.umd.js`,
              },
              rollupOptions: {
                output: {
                  globals: { '@toolbox-web/grid': 'TbwGrid' },
                },
              },
            },
          }),
        ),
      );
      assertSingleStateCopy('umd-plugins');

      // Print UMD sizes summary
      console.log('\n\x1b[36mUMD bundles:\x1b[0m');
      for (const file of ['grid.umd.js', 'grid.all.umd.js']) {
        const sizes = getFileSizes(resolve(umd, file));
        if (sizes) {
          const pad = file.padEnd(20);
          console.log(`  ${pad} ${formatSize(sizes.size).padStart(10)} │ gzip: ${formatSize(sizes.gzip)}`);
        }
      }
      console.log('\n\x1b[36mUMD plugins:\x1b[0m');
      for (const name of pluginNames.sort()) {
        const sizes = getFileSizes(resolve(umdPlugins, `${name}.umd.js`));
        if (sizes) {
          const pad = `${name}.umd.js`.padEnd(25);
          console.log(`  ${pad} ${formatSize(sizes.size).padStart(10)} │ gzip: ${formatSize(sizes.gzip)}`);
        }
      }

      // Copy CDN usage README
      copyFileSync(resolve(import.meta.dirname, 'src/umd-readme.md'), resolve(umd, 'README.md'));
    },
  };
}

/**
 * Build the all-in-one ESM bundle (`all.js`) as a SEPARATE single-entry build.
 *
 * Vite 8 replaced Rollup with Rolldown, which — unlike Rollup with
 * `preserveEntrySignatures: 'allow-extension'` — hoists code shared between the
 * `index` and `all` entries into a common `aggregators-*.js` chunk when they are
 * built together, collapsing `index.js` into a ~1 kB re-export stub. That breaks
 * the self-contained-entry contract (multi-version `__GRID_VERSION__` isolation)
 * AND defeats the `index.js` bundle-budget / forbidden-symbol checks. Building
 * `all` on its own (one entry) leaves nothing to hoist, so both `index.js` and
 * `all.js` stay self-contained.
 */
function buildAllBundle(): Plugin {
  return {
    name: 'build-all-bundle',
    async writeBundle() {
      await build({
        configFile: false,
        logLevel: 'warn',
        define: gridDefine,
        css: cssConfig,
        plugins: postMinify(),
        build: {
          outDir,
          emptyOutDir: false,
          sourcemap: true,
          minify: 'terser',
          terserOptions,
          cssTarget: cssBrowserTargets,
          lib: {
            entry: resolve(import.meta.dirname, 'src/all.ts'),
            formats: ['es'],
            fileName: () => 'all.js',
          },
          rollupOptions: {
            plugins: [cleanup({ comments: 'none', extensions: ['ts', 'js'] })],
          },
          target: 'es2022',
        },
      });
      const sizes = getFileSizes(resolve(outDir, 'all.js'));
      if (sizes) {
        console.log('\n\x1b[36mAll-in-one bundle:\x1b[0m');
        console.log(
          `  ${'all.js'.padEnd(20)} ${formatSize(sizes.size).padStart(10)} │ gzip: ${formatSize(sizes.gzip)}`,
        );
      }
    },
  };
}

export default defineConfig(({ command }) => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/libs/grid',
  define: gridDefine,
  css: cssConfig,
  plugins: [
    dts({
      entryRoot: 'src',
      tsconfigPath: resolve(import.meta.dirname, 'tsconfig.lib.json'),
      rollupTypes: false, // Disable type bundling to avoid import() resolution errors
      skipDiagnostics: false, // Fail build on TypeScript errors
      afterBuild: rewriteDtsSpecifiers, // ESM-valid `.js` specifiers for node16/nodenext consumers (#659)
    }),
    // Only run build-specific plugins during actual build, not during tests
    ...(command === 'build'
      ? [
          copyThemes(),
          copyReadme(),
          copyLicense(),
          copyPackageJson(),
          ...postMinify(),
          buildPluginModules(),
          buildFeatureModules(),
          buildAllBundle(),
          buildUmdBundles(),
          bundleBudget({
            outDir,
            budgets: [
              // Core: warn at 45 kB gzip, hard fail at 53 kB gzip / 175 kB raw (temporary: 52 kB gz for #910,
              // +1 kB gz / +0.5 kB raw for #1062 smooth scrolling + middle-click autoscroll and #1124's
              // linear template scanner, after dedupe passes; 175 kB raw approved for #1080's host row sync).
              // Keep core lean — push features to plugins unless they cost performance.
              { path: 'index.js', maxSize: 175 * 1024, maxGzip: 53 * 1024, warnGzip: 45 * 1024 },
              // Plugins: 60 kB raw ceiling (raised from 55 kB for PR #993 so feature-rich
              // plugins — Editing, Filtering — keep room to grow). This is headroom, not a
              // target: still shrink plugins where possible and push new surface behind
              // separate query types (zero core cost) rather than growing a plugin.
              { path: 'lib/plugins/*/index.js', maxSize: 60 * 1024, exclude: ['lib/plugins/editing/index.js'] },
              // Editing: 61 kB — it sat ~18 B under 60 kB when #1016 routed UndoRedo's keyboard
              // gate through Editing's `isEditing` query (editor ownership lives in Editing only).
              // 64 kB since PR #1024: hierarchy-aware dirty tracking for #1018 adds ~3 kB even
              // with all Tree logic kept behind queries in the Tree plugin; 65 kB after #1039
              // (+~0.9 kB) left it 425 B over. Biggest reclaimable cost: core's inlined sanitize.ts.
              { path: 'lib/plugins/editing/index.js', maxSize: 65 * 1024 },
            ],
            // #259/#370 v3: the shell is opt-in and MUST tree-shake out of core.
            // Assert the shell *controller logic* never leaks into index.js. We key
            // on the public ShellPlugin method names — terser preserves property/
            // method names (only `mangle.properties` would rename them, which is off),
            // so these survive minification and uniquely identify the shell bundle.
            // Note: do NOT use `tbw-shell-header` (the core `--tbw-shell-header-*` CSS
            // tokens still ship in index.js), the `ShellController`/`ShellPlugin` class names
            // (mangled away in both chunks), or `getToolPanels` (substring also
            // present in core) — all give false readings. See vite.config build proof.
            // #721 extended the list with the shell's DOM-builder markup and state/config
            // property names (verified absent from index.js): the builders still live
            // in core `dom-builder.ts` but must stay tree-shaken out of the core chunk.
            forbiddenSymbols: [
              {
                path: 'index.js',
                symbols: [
                  'openToolPanel',
                  'registerHeaderContent',
                  'unregisterHeaderContent',
                  'registerToolPanel',
                  'toggleToolPanel',
                  'registerToolbarContent',
                  'isToolPanelOpen',
                  'closeOnClickOutside',
                  'lightDomTitle',
                  'tbw-accordion',
                  'tbw-toolbar-btn',
                  'data-panel-toggle',
                ],
                reason: 'shell must tree-shake out of core index.js (#259/#370/#721)',
              },
            ],
          }),
        ]
      : []),
  ],
  build: {
    outDir,
    reportCompressedSize: true,
    commonjsOptions: { transformMixedEsModules: true },
    lib: {
      // Build ONLY the `index` (core) entry in the main build. With a single
      // entry Rolldown keeps it self-contained (no shared `aggregators-*` chunk),
      // so `index.js` is the full core again and the bundle-budget / forbidden-
      // symbol checks on it stay meaningful. The `all` bundle is built separately
      // (buildAllBundle) for the same self-containment reason.
      entry: {
        index: resolve(import.meta.dirname, 'src/index.ts'),
      },
      formats: ['es'],
      fileName: (_format, name) => `${name}.js`,
    },
    rollupOptions: {
      plugins: [
        cleanup({
          comments: 'none', // Remove all comments
          extensions: ['ts', 'js'],
        }),
      ],
      output: {
        // Force each entry to be self-contained (duplicate shared code)
        manualChunks: undefined,
        chunkFileNames: undefined,
      },
      // This is the key: tell Rollup NOT to share code between entries
      preserveEntrySignatures: 'allow-extension',
      makeAbsoluteExternalsRelative: false,
    },
    sourcemap: true,
    minify: 'terser',
    terserOptions,
    cssTarget: cssBrowserTargets,
    target: 'es2022',
  },
  test: {
    name: '@toolbox-web/grid',
    globals: true,
    environment: 'happy-dom',
    // `test/**` holds the shared spec helpers (`test/helpers.ts`) and their own spec.
    include: ['src/**/*.spec.ts', 'src/**/__tests__/**/*.spec.ts', 'test/**/*.spec.ts'],
    benchmark: {
      include: ['src/**/*.bench.ts'],
    },
    setupFiles: ['./test/setup.ts'],
    // Some integration specs do an in-body `await import(...)` of a plugin/feature
    // module to trigger lazy factory registration. Under a saturated CI run the
    // cold OXC (vite 8) transform of that module can exceed the default 5s test
    // timeout, causing spurious timeouts (e.g. empty-state / server-side specs).
    // A higher ceiling absorbs that transform cost without masking real hangs.
    testTimeout: 15000,
    reporters: process.env.CI
      ? [
          'default',
          ['github-actions', { jobSummary: { enabled: false } }],
          '../../tools/vitest-github-summary-reporter.ts',
        ]
      : ['default'],
    // Isolate test files to prevent module initialization race conditions
    isolate: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'lcov', 'json-summary'],
      reportsDirectory: '../../coverage/libs/grid',
      thresholds: { statements: 70, branches: 70, functions: 70, lines: 70 },
    },
  },
}));
