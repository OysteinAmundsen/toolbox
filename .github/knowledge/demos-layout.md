---
domain: demos-layout
related: [build-and-deploy, adapters]
---

# Demo Apps — Mental Model

> Shared routes and fixtures across framework demos. Build/serve wiring → build-and-deploy.md. Owns demo CSS aliases (`@demo/shared/*`) and the Astro prod demo-CSS leak.
> Read order for demo parity: shared fixtures → shell routes → E2E demo registry.

## demos layout

- All four frameworks use the route-based shell under `demos/<framework>/`; each shell bootstraps an idiomatic router and registers one lazy route per demo. Demos live at `src/demos/<demo-name>/`.
- INVARIANT: per-demo data/types/styles live in `demos/shared/<demo-name>/` so every framework imports identical fixtures via `@demo/shared/<demo-name>` — required for cross-framework parity tests in `e2e/`.
- INVARIANT: [demos/shared/resolve-aliases.mts](demos/shared/resolve-aliases.mts) enumerates demo names in a `demoNames` array; adding a demo = appending one string. The Angular esbuild plugin (`demos/angular/tools/esbuild-alias-plugin.mjs`) duplicates this logic (Angular bypasses Vite) — keep them in sync.
- INVARIANT: every shell loads routes lazily (`import()` for vanilla/Vue, `lazy()` for React, `loadComponent` for Angular).
- INVARIANT: `/` renders a demo index listing every registered route (unknown paths too) and returns 200, so CI `wait-on http://localhost:<port>` keeps working. E2E targets `localhost:<port>/employee-management` via `e2e/tests/utils.ts:DEMOS`.
- INVARIANT: the docs site imports the pure grid factory via `@demo/vanilla/<demo-name>` (→ `demos/vanilla/src/demos/<demo-name>/grid-factory.ts`), NOT the route module — keep factory (`createEmployeeGrid()`) separate from the route module's mount/teardown + control panel. React/Vue/Angular need no factory (docs does not import their adapters).
- Routers: vanilla = hand-rolled `shell/router.ts` (~50 LOC, pathname-based); React = `react-router-dom` v7; Vue = `vue-router` v4 (`createWebHistory()`); Angular = `provideRouter()` + `loadComponent`. DECIDED: framework demos double as reference setups so they use idiomatic routers; the vanilla demo is a fixture, so an extra dependency would be noise. Angular flattens to `demos/angular/src/` (no `src/app/` wrapper).

## demo-shared-aliases (`@demo/shared/*`)

- OWNS: cross-demo import paths used by `demos/{vanilla,react,vue,angular}` and by `apps/docs` Astro components consuming the same shared data/types/styles under `demos/shared/<demo-name>/`.
- WHERE: [demos/shared/resolve-aliases.mts](demos/shared/resolve-aliases.mts) (consumed by each demo's Vite config); [apps/docs/astro.config.mjs](apps/docs/astro.config.mjs) `vite.resolve.alias` block.
- INVARIANT: bare alias values MUST point at a **directory**, not a specific `index.ts` file. Vite's resolver appends unmatched subpath tails to the alias `replacement` (Node-style). With `find: '@demo/shared/calendar'` → `replacement: '.../calendar/index.ts'`, a postcss-import of `@demo/shared/calendar/demo-styles.css` resolves to `.../calendar/index.ts/demo-styles.css` (ENOENT). Directory form lets bare specifiers go through default index resolution AND subpath imports work naturally.
- DECIDED (May 2026): drop the dedicated per-file `@demo/shared/<name>/demo-styles.css` alias and the regex-anchored bare alias. One directory alias per demo covers both bare and subpath cases and matches the existing `employee-management` pattern. Verified with `bun nx run-many -t build -p demo-vanilla,demo-react,demo-vue,docs`.
- RULED OUT: regex-anchored `new RegExp(\`^@demo/shared/${name}$\`)` to disambiguate prefix-match. Works for Vite arrays but Astro's alias map is object-keyed, and the directory pattern is simpler and uniform across both consumers.

## demo-css-leak (Astro prod-bundle gotcha)

- INVARIANT: a demo's CSS MUST scope any `tbw-grid …` grid-override selector under the demo's container class (e.g. `.calendar-demo tbw-grid .data-grid-row > .cell`). A **bare** `tbw-grid .data-grid-row > .cell { … }` is a global rule that matches EVERY grid on EVERY page.
- WHY dev hides it: Astro **dev** only loads a component's CSS on routes that use that component, so the leak is invisible locally. Astro **production** bundles component CSS into shared `_astro/*.css` files that load on other pages too — so the leak only appears in the built/deployed site.
- SYMPTOM (gh: missing cell borders on `/grid/core/` in prod, fine locally): the calendar demo's unscoped `tbw-grid .data-grid-row > .cell { border: 1px solid var(--cal-color-cell-border) }` won the cascade over the grid's own equal-specificity `border-bottom: var(--tbw-row-divider)` rule. `--cal-color-cell-border` is only defined on `.calendar-demo`, so on other pages it was undefined → the whole `border` declaration invalid → cells rendered `0px none`.
- DECIDED (gh): scope all four `tbw-grid` selectors in [demos/shared/calendar/demo-styles.css](demos/shared/calendar/demo-styles.css) under `.calendar-demo`. The file header already claimed the styles were "scoped under `.calendar-demo`"; the border rules simply weren't. Verify via a **production** docs build + preview (dev won't reproduce): `bun nx build docs && bun nx preview docs` then inspect `.data-grid-row > .cell` border on a non-calendar page.
- NOTE: bare `tbw-grid …` selectors that end in a **demo-specific class** (e.g. booking-logs `tbw-grid .cell:focus-within .bl-trace-cell-show`) are harmless — that class exists on no other page — so they need no scoping.
