import { defineConfig, devices } from '@playwright/test';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { SCALE, VIEWPORT } from './tests/promo/stage';

const _dirname = dirname(fileURLToPath(import.meta.url));
const PORT = 4450;
const ASTRO_CLI = resolve(_dirname, '../../node_modules/astro/bin/astro.mjs');

/**
 * Promo recording config.
 *
 * Intentionally **standalone** rather than `defineConfig(baseConfig, …)`: that
 * merge does not let an override replace `webServer`, so the base config's
 * `astro dev` command kept winning.
 *
 * The overlay flag is set here rather than as a shell prefix so it behaves
 * identically under Git Bash, cmd.exe and the Nx target. Playwright evaluates
 * the config before loading any spec, so `PROMO` in `tests/promo/overlay.ts`
 * picks it up.
 */
process.env.PW_PROMO_OVERLAY = '1';

/**
 * Headless by default: the capture is only exactly 1920x1080 (plus rail) when
 * the window has no browser chrome eating into it. `PROMO_HEADED=1` shows the
 * browser for debugging a scene; do not cut a reel from that run.
 */
const HEADLESS = process.env.PROMO_HEADED !== '1' || !!process.env.CI;

export default defineConfig({
  testDir: resolve(_dirname, 'tests'),
  grep: /@promo/,
  // Scenes must record in declaration order so the clips can be stitched.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  outputDir: resolve(_dirname, 'promo-output'),
  // The JSON report is what `tools/stitch-promo.ts` reads to recover clip order
  // and paths — the output directory names are hashed and unordered.
  reporter: [['list'], ['json', { outputFile: resolve(_dirname, 'promo-output/report.json') }]],

  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(process.env.CI ? { channel: 'chrome' as const } : {}),
        // The frame is set by the browser flags below; see SCALE in tests/promo/stage.ts.
        viewport: null,
        deviceScaleFactor: undefined,
      },
    },
  ],

  use: {
    baseURL: `http://localhost:${PORT}`,
    headless: HEADLESS,
    colorScheme: 'dark',
    launchOptions: {
      // Per-protocol-call delay, and therefore the frame time of
      // `glidePointer()`. One video frame: any slower and the cursor visibly hops.
      // Scene pacing belongs in `beat()` / `clip()`.
      slowMo: 16,
      args: [
        `--force-device-scale-factor=${SCALE}`,
        `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
        '--window-position=0,0',
      ],
      // Headless hides scrollbars; the grid's own is what shows how far a fling travelled.
      ignoreDefaultArgs: ['--hide-scrollbars'],
    },
    // Recorded by the promo fixture instead — see tests/promo/fixture.ts.
    video: 'off',
    screenshot: 'off',
    trace: 'off',
  },

  /*
   * Record against the built site: no HMR client, no dev overlay, minified
   * assets. `astro build` runs as a separate step in the Nx target.
   *
   * `preview` — not `dev`: Astro 7's dev command daemonizes (it prints
   * "Stop: astro dev stop" and forks), so the process Playwright tracks exits
   * instantly and it reports "Process from config.webServer exited early"
   * while a stray server keeps holding the port.
   *
   * The CLI is invoked through its .mjs entry rather than `bun astro` so there
   * is no bun shim in between for Playwright to lose track of.
   */
  webServer: {
    command: `node ${JSON.stringify(ASTRO_CLI)} preview --port ${PORT}`,
    cwd: resolve(_dirname),
    port: PORT,
    // Fail loudly rather than silently recording against a stale dev server.
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
