---
name: run-e2e
description: Run the toolbox-web Playwright e2e suites — docs-demo tests, cross-framework parity tests, performance-regression and stability tests. Covers starting demo servers, the various run commands, and updating visual baselines.
---

# Run E2E Suites

Two Playwright e2e suites exist. This skill is the **runbook** — how to execute them and manage servers/baselines. For how to _write_ e2e tests (conventions, utilities, selectors, wait strategies), see the auto-applied `e2e-testing` instruction.

| Suite               | Location         | Purpose                                                            | Server                         |
| ------------------- | ---------------- | ------------------------------------------------------------------ | ------------------------------ |
| **Docs demos**      | `apps/docs-e2e/` | Every Astro demo page renders and works correctly                  | Auto-starts Astro on port 4450 |
| **Cross-framework** | `e2e/`           | Visual/functional parity across Vanilla, React, Angular, Vue demos | Manual server start required   |

## Docs demo tests

Auto-starts the Astro dev server — no manual setup:

```bash
bun nx e2e docs-e2e
# Agent / scripted runs: one spec, no HTML report server, stderr captured separately
PLAYWRIGHT_HTML_OPEN=never bun nx e2e docs-e2e -- tests/<file>.spec.ts > tmp/e2e.txt 2> tmp/e2e.err
```

On a local failure Playwright serves the HTML report on :9323 and waits for Ctrl+C. The command never returns, and an interrupted run can leave the port busy for the next one, which then exits 1 with no tests run. `PLAYWRIGHT_HTML_OPEN=never` prevents both.

**`browserType.launch: Executable doesn't exist at …ms-playwright\chromium_headless_shell-NNNN`** — every test fails in ~3 ms. A Playwright bump needs a new browser build; run `bunx playwright install chromium` once, then re-run. Environment issue, not a test bug.

**Quick visual check of a demo** (e.g. new CSS): drop a throwaway `apps/docs-e2e/tests/tmp-*.spec.ts` with `test.use({ deviceScaleFactor: 3 })` and `locator.screenshot({ path: '<ABSOLUTE path>/tmp/x.png' })`, run it with the command above, view the PNG, then delete the spec. Relative screenshot paths do not resolve against the spec or the repo root — use an absolute path.

**Asserting a pseudo-element's geometry** (e.g. a `[data-icon]::before` glyph's alignment): `::before` has no DOM rect, and its host span's rect can be centred while the glyph isn't. Read the box via CDP: `newCDPSession(page)` → `DOM.getDocument({ depth: -1, pierce: true })` → `DOM.querySelector` → `DOM.describeNode({ nodeId, depth: 1 })` → `pseudoElements.find(p => p.pseudoType === 'before')` → `DOM.getBoxModel({ backendNodeId })`. Example: `context-menu.spec.ts` (#935).

## Promo recording (`@promo`)

The `@promo` tests in `apps/docs-e2e/tests/promo/` are **normal CI tests** that also double as
the source clips for the promo video. They run as part of `bun nx e2e docs-e2e` at full speed;
the promo config only layers on the visual/pacing extras.

```bash
bun run promo            # → nx run docs-e2e:e2e:promo
PROMO_HEADED=1 bun run promo     # watch it, to debug a scene; never cut a reel from this
```

What the promo config changes (`apps/docs-e2e/playwright.promo.config.ts`):

| Setting                              | Why                                                                                |
| ------------------------------------ | ---------------------------------------------------------------------------------- |
| `process.env.PW_PROMO_OVERLAY = '1'` | Set in the config, not a shell prefix, so Git Bash / cmd.exe / Nx all behave       |
| `grep: /@promo/`, `workers: 1`       | Scenes record in declaration order so clips can be stitched                        |
| `--force-device-scale-factor=1.5`    | Native 1080p capture of a 720p layout — see below                                  |
| `viewport: null` + `--window-size`   | Page is 1592x720 (`1280 + 312`); the 312px control rail is cropped by the stitcher |
| `colorScheme: 'dark'`                | The demos already support it, and it matches the stage                             |
| headless by default                  | Browser chrome would shrink the capture; `PROMO_HEADED=1` for debugging            |
| `slowMo: 16`                         | One video frame: the frame time for `glidePointer()`. Pacing lives in `beat()`     |
| `video: 'off'`                       | `tests/promo/fixture.ts` records with `page.screencast` (60 fps, exact start time) |
| `astro build && astro preview`       | Records the built site — no HMR client, no dev overlay, minified assets            |

> **Never raise the resolution with `deviceScaleFactor` or a larger `size`.** Under an emulated scale
> the screencast still delivers CSS-px frames and pastes them into the top-left of a grey canvas. Only
> the browser flag gives a native frame. A scale of 2 works too but halves the captured frame rate.

> The frame geometry lives in `apps/docs-e2e/tests/promo/stage.ts`, shared by the config, the
> recorder and the stitcher.
> Clips land in `apps/docs-e2e/promo-output/<test>/video.webm` — one per test.

> Video clips are large. Do not commit `promo-output/`.

### Stitching the clips into one video

```bash
bun run promo:stitch     # → promo-output/promo-reel.mp4  (whatever promo-cut.json says)
bun run promo:full       # → promo-output/promo-full.mp4  (every scene, untrimmed)
bun run promo:init       # re-derive promo-cut.json from the recording — DISCARDS the edit
```

The reel is **not** the recording concatenated, and it is **not** computed. It is assembled from
`apps/docs-e2e/promo-cut.json`, a checked-in edit list:

```jsonc
{
  "sequence": [
    {
      "scene": "Pivot tables",
      "in": 0.1,
      "out": 3.05,
      "caption": "Pivot tables — usually a paid add-on",
      "zoom": { "scale": 1.15, "x": 0, "y": 0 },
      "transition": "slideleft",
    },
    { "scene": "Column filtering", "in": 0, "out": 3.9, "speed": 1.2, "skip": true },
  ],
}
```

Times are seconds from the start of that scene's `clip()` window, so **the edit survives a
re-record**: `bun run promo` → `bun run promo:stitch`, no `--init`. Retiming, reordering, rewording,
speeding up or reframing a shot is a JSON edit and needs no re-record at all. Every field is
documented in `e2e-promo.instructions.md` → "The edit list".

The file is derived on first run from the recorded `clip()` marks. `--init` regenerates it and
**throws the current edit away**. The stitcher runs under **Node**, not Bun: it renders captions with
Playwright, and Bun hangs launching a browser on Windows.
`--xfade=<seconds>` overrides the 0.3 s dissolve; `--xfade=0` gives hard cuts.

### Reviewing the result

A reel is faster to review as a contact sheet than as a video:

```bash
cd apps/docs-e2e/promo-output
ffmpeg -y -v error -i promo-reel.mp4 -vf "fps=1,scale=440:-1,tile=7x7" -frames:v 1 ../../../tmp/reel-sheet.png
ffmpeg -y -v error -ss 17.9 -i promo-reel.mp4 -frames:v 1 ../../../tmp/frame.png   # one full-res frame
```

What to look for: every tile filled edge to edge (grey bands mean the scale trap above), captions
clear of whatever is being clicked, and each result still on screen in the tile _after_ it appears.

To find dead air, list the frozen spans. Anything over ~1 s that is not a card or a result is a
`speed` or trim candidate:

```bash
ffmpeg -hide_banner -i promo-reel.mp4 -vf "freezedetect=n=0.0008:d=0.7" -f null -
```

Requires ffmpeg, which is **not** a project dependency. The script looks at `$FFMPEG`, then `PATH`,
then the winget install location (`%LOCALAPPDATA%/Microsoft/WinGet/Packages/Gyan.FFmpeg*/*/bin`
— winget does not put it on the PATH of already-open shells), then `node_modules/ffmpeg-static`.
Install with `winget install Gyan.FFmpeg` or `bun add -d ffmpeg-static`. Without it the script still
prints the ordered clip list and exits 1.

**"http://localhost:4450 is already used"** — Astro 7's `astro dev` daemonizes itself when it
detects an AI-agent environment (`am-i-vibing`: `TERM_PROGRAM=vscode` **and** `GIT_PAGER=cat`, which
every VS Code integrated terminal sets), so a previous run could leave a daemon holding the port.
Both `docs-e2e:serve` and the Playwright `webServer` now clear `GIT_PAGER` to force the foreground
path, but a daemon started before that fix (or by a bare `bunx astro dev`) still needs stopping.
The promo config deliberately refuses to reuse a dev server, because recording against one would
capture the HMR client. Stop the daemon and re-run:

```bash
cd apps/docs-e2e && bunx astro dev stop
```

## Cross-framework tests

Demo servers must be running first (these tests do **not** auto-start servers).

```bash
# Option 1: start the 4 demo servers in a separate terminal, then run tests
bun run demo              # vanilla=4000, react=4300, angular=4200, vue=4100
bun nx e2e e2e            # run tests against the running servers

# Option 2: build + start dist servers + wait for ports + test (CI-friendly)
bun run e2e:full
```

If a run fails with connection-refused / timeout on ports 4000/4100/4200/4300, the demo servers aren't up — start them (Option 1) or use `e2e:full` (Option 2).

**Cold dev servers flake on the first run.** Right after `bun run demo`, the first parallel run can fail on the React demo with `Element is not attached to the DOM` or a header drag that never lands. The header is replaced under the test. Re-run (or `--repeat-each=3 --workers=1` for the affected tests) before treating it as a real failure. A failure that reproduces on warm servers is genuine.

## Update visual baselines

Only after intentionally changing rendered output. Review the regenerated PNGs before committing.

```bash
bun nx e2e:update-snapshots e2e
```

`e2e/snapshots/` is **gitignored** — local baselines never leave your machine, because a
snapshot is only comparable to one captured on the same OS + Chrome build.

On CI the baseline comes from the Actions cache instead, driven by `TBW_VISUAL_MODE`:

| Context                   | Mode      | Behaviour                                                  |
| ------------------------- | --------- | ---------------------------------------------------------- |
| push to `main` / `2.x`    | `write`   | reference captures rewrite, the rest compare; saves cache  |
| pull request              | `compare` | restores the newest trunk baseline and compares against it |
| PR labelled `skip-visual` | `skip`    | bypasses all visual comparisons                            |

Parity specs share one snapshot name across demos; only the `isReference` capture
(`demoName === REFERENCE_DEMO`, vanilla) may write it. Never pass `--update-snapshots` —
it lets every demo overwrite the shared baseline and hides parity drift.

So a PR that intentionally changes rendering **will fail** the visual checks: inspect the
diff in the `playwright-report` artifact, then add the `skip-visual` label and **re-run the
job** (labelling alone does not re-trigger CI). The trunk run after merge overwrites the
baseline. Cache misses (first run, 7-day eviction, Chrome major bump) are graceful —
comparisons are skipped, not failed. Details: [e2e/README.md](../../../e2e/README.md) →
"Visual Baselines on CI".

## Performance-regression tests

Part of the regular `e2e` suite. Compares the **current build** against the **latest published release** (loaded from CDN) in the same browser session. A regression requires both **>10% slower** and an increase of at least **20 ms** for operation latency or **4 ms per frame** for scroll. Scroll uses the median ratio of three interleaved pairs after a warm-up pair; its delta is median released time × (median pair ratio − 1), not the difference between measured medians. Up to two retries absorb transient noise.

```bash
# Requires a build first (for the local UMD bundle)
bun nx build grid

# Run the self-comparison tests (no demo server needed)
bunx playwright test --config=e2e/playwright.config.ts performance-regression
```

| Env var            | Purpose                                                     |
| ------------------ | ----------------------------------------------------------- |
| `PERF_CDN_VERSION` | Override CDN version to compare against (default: `latest`) |
| `PERF_RUN_ID`      | Unique ID for the output file (`perf-metrics-{runId}.json`) |

**A self-comparison fails in CI but passes locally?** CI runs 4 workers on 4 vCPUs, so the comparison shares the CPU. Before touching the gate, prove which it is:

1. **Same-code spread.** In a throwaway script, load the local UMD and the CDN UMD on two pages and record single samples interleaved, unthrottled and with CDP `Emulation.setCPUThrottlingRate` 4–6. Similar medians plus a wide per-sample spread mean noise, not a regression.
2. **False-positive rate.** Repeat the gate's exact statistic about 12 times under 4× throttling with every core busy (spawn one `bun -e "for(;;){}"` per logical core; stop them by PID afterwards). Count how often it flags.
3. **Sensitivity.** Inject a known slowdown on the local page only, by wrapping `requestAnimationFrame` with a 10–30 ms busy-wait. A candidate statistic must flag it in every run, unloaded and loaded.

Change the statistic only if it passes both 2 and 3. The precedent is #665, where `min` failed 6/12 and the paired-ratio median 0/14, and both caught the injected slowdown.

## Grid-stability tests

Structural assertions against the vanilla demo (virtualization bounds, zero JS errors, no memory/DOM leaks). Fast, deterministic, part of the regular `e2e` suite — no separate command needed.

| File                                       | Purpose                                     |
| ------------------------------------------ | ------------------------------------------- |
| `e2e/tests/performance-regression.spec.ts` | Self-comparison benchmarks (no demo needed) |
| `e2e/tests/grid-stability.spec.ts`         | Structural stability tests (vanilla demo)   |
| `e2e/tests/perf-metrics-helper.ts`         | Metric accumulator + flush utility          |

## Diagnosing a CI failure

Both Playwright configs must keep the `['list']` and `['github']` reporters in their
CI reporter arrays. `github-summary-reporter.ts` writes **only** to
`$GITHUB_STEP_SUMMARY` and prints nothing to stdout, so with it alone the job log
contains zero information about which test failed. `['github']` is what produces the
`::error file=…` annotation.

`bun run e2e` uses `--output-style=stream`; without it Nx buffers each task into a
collapsed `##[group]` and a failing task's output never reaches the log.

Retrieval recipe (Git Bash — write to a file, never pipe through `tail`/`head`):

```bash
gh run view <RUN_ID> --json jobs --jq '.jobs[] | select(.conclusion=="failure") | "\(.name) \(.databaseId)"'
gh api repos/OysteinAmundsen/toolbox/check-runs/<JOB_ID>/annotations --jq '.[] | "\(.path):\(.start_line) \(.message)"'
gh run view <RUN_ID> --job <JOB_ID> --log > tmp/ci.log   # then read_file the slice
gh run download <RUN_ID> -n playwright-report -D tmp/pw-report
```

The `playwright-report` artifact covers **both** suites (root `playwright-report/`
plus `apps/docs-e2e/playwright-report/` and both `test-results/` dirs) — keep all
four paths in `.github/workflows/ci.yml`, otherwise a `docs-e2e` failure ships no
traces or screenshots.
