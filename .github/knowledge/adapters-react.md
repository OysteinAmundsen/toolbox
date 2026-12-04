---
domain: adapters-react
related: [adapters, adapters-vue, adapters-angular, grid-core, grid-features]
---

# React Adapter — Mental Model

> Shared adapter facts (conformance, parity, bridge registries, event/feature wiring, shell-content wrappers) live in [adapters.md](adapters.md).

## react-adapter

- OWNS: `columnRegistries` WeakMap, `fieldRegistries` Map (fallback), portal manager
- BRIDGE: React portal — `createPortal(component, container)` mounts into cell DOM
- KEY FILES: `react-grid-adapter.ts`, `portal-bridge.ts`, `react-column-config.ts`, `use-grid.ts`, `portal-manager.tsx`, `data-grid.tsx`
- DECIDED (#256): `createNodeBridge<TCtx>(reactFn)` in `portal-bridge.ts` = canonical `(ctx) => ReactNode → HTMLElement | null` wrapper (`display:contents` + `renderToContainer`); `grouping-columns` uses it. `pinned-rows` and `grouping-rows` maintain cached portal hosts; `filtering` stays inline (per-container key tracking shape mismatch).
- INVARIANT: `createNodeBridge` MUST `instanceof Node`-check the user-fn return and passthrough DOM nodes. WHY: vanilla helpers (`rowCountPanel()`, `filteredCountPanel()`) return `HTMLElement`; without check `PortalBoundary` throws "Objects are not valid as a React child". Same rule in Vue `teleport-bridge.ts`.
- DECIDED (#250, Apr 2026): `<tbw-grid>` inline `ref` in `data-grid.tsx` syncs ONCE via `initialSyncDoneRef = useRef(false)`. WHY: React detaches/reattaches refs each render (called with `null` then element); without gate, every parent re-render re-assigned `grid.gridConfig`, rebuilding `effectiveConfig.columns` and wiping runtime `col.hidden`. `if (!previous)` insufficient (detach leaves `previous===null`). Test: `data-grid.spec.tsx > does not re-assign gridConfig on parent re-render`.
- INVARIANT (#823): React `createRenderer(element)` resolves the latest callback by field within the owning grid, including after element replacement; never consult another grid's field renderer. Type registries cache the owning grid too, so keyed `<GridType>` replacements resolve against the original grid after their marker detaches. Equality for freshly detected feature records tracks nested values and callback identities, preserving stable results without hiding callback changes.
- DECIDED (May 2026, employee-management): `detectChildComponentFeatures` (`data-grid.tsx`) auto-derives `responsive: true` / `masterDetail: {showExpandColumn, animation}` from `<GridResponsiveCard>` / `<GridDetailPanel>`. `mergedFeatureProps` MUST strip child-detected entries already keyed in `gridConfig.features` — bare-bones child config wins core's manual-wins dedup (`grid.ts` `#initializePlugins`) and drops the user's full config → TBW110.
- INVARIANT (#828): core `set columns` never runs `adapter.processConfig`, so the `columns` prop MUST be wrapped by the adapter before assignment (React: `processGridConfig({ columns })?.columns` in `data-grid.tsx`; Angular: `adapter.processColumn` in `grid.directive.ts`). Kept on the `columns` setter, NOT folded into `gridConfig` — reassigning `gridConfig` wipes runtime column state (#250). Vue folds into `mergedConfig` instead.
- INVARIANT (#828, React + Vue): `getTypeDefault` destructures `{ renderer, editor, filterPanelRenderer, ...rest }` and spreads `rest` — never rebuild the object from a field allow-list. Core copies `rest` keys (`width`, `cellClass`, …) onto columns at merge (#942, grid-core.md); Angular's `TypeDefaultRegistration` only declares the 4 bridged fields.
- INVARIANT (#942): `DataGrid`'s ref callback attaches `__frameworkAdapter` + `setTypeDefaults` BEFORE the first `gridConfig` assignment. A later first attach (old passive-effect path) makes core rebuild populated columns, discarding runtime column state. Test: `data-grid.spec.tsx` "attaches the adapter and type defaults before the first gridConfig assignment".
- INVARIANT (#957, React + Vue): one adapter serves many grids (React: module-level `globalAdapter`), so provider maps live in `typeDefaultsByGrid: WeakMap<gridEl, map|null>`. `DataGrid` MUST call `setTypeDefaults(map, gridEl)`; `getTypeDefault(type, gridEl)` reads that grid's entry (a registered `null` means "no provider", never another grid's map). An unscoped `setTypeDefaults(map)` only sets the fallback for unregistered grids. Test: `data-grid.spec.tsx` "keeps each grid on its own GridTypeProvider…".
- INVARIANT (#828): `wrapReactRenderer` passes an `HTMLElement` result through (like loading/empty wrappers + `createNodeBridge`); strings stay React text (a string is a `ReactNode`), so `columns`/`gridConfig.columns` string renderers render escaped text, not HTML. Cell renderer/editor wrappers pass `ctx.grid` to `renderToContainer`; header + header-label wrappers (no grid in ctx, and core calls them BEFORE appending the header cell) reserve a key and mount in a microtask once attached (`mountWhenAttached`, skipped if already disconnected). WHY: the fresh container is detached, and the bridge's single-PM fallback fails with ≥2 grids, mounting in an isolated root without React providers.
- INVARIANT (#826): every `renderToContainer` call for a fresh (detached) or out-of-grid container MUST pass the owning grid. The single-PM fallback silently picks an isolated `createRoot` (no providers) once ≥2 DataGrids mount. Sources: cell ctx → `ctx.grid`; loading/empty → `processGridConfig(config, getGrid)` (DataGrid passes `() => gridRef.current`); feature-config renderers (filter panel in `document.body`, group header, config `detailRenderer`/`cardRenderer`) → `createGridResolver()` in `portal-bridge.ts`, which wraps the plugin instance's `attach` to capture its grid (`owner.track(new XPlugin(...))` + `owner.resolve()`); `createNodeBridge(fn, getGrid)`. A changed `gridConfig.features` value re-runs the factory, but core's `#gateFeatureInstance` keeps the cached instance and calls `refreshUserConfigFrom(fresh)` — the fresh closures' resolver is never attached, so `track` also wraps `refreshUserConfigFrom` to point the adopted resolver at the adopting instance's grid. Hence factories MUST `track` EVERY returned instance (including `true`/no-renderer branches): an untracked cached instance cannot hand its grid on. Fallback with ≥2 PMs and no grid warns once (`[tbw-grid:react]`). Vue has the same gap (`teleport-bridge.ts`), tracked in #832.
- DECIDED (#828): `onRowsChange` is `@deprecated` (remove in v4) and inert — core emits no `rows-change`. Not mapped to `data-change` + `grid.rows`: those are processed (sorted/filtered) rows, and `onRowsChange={setRows}` would write them back into source state. Warns once per page.

## portal-manager (#250, #330, #332)

- OWNS: portal map keyed by container; `PortalBoundary` per portal (class component, `componentDidCatch` drops entry + re-renders).
- DECIDED (#250): `PortalBoundary` wrapping is required. WHY: React 18+/19 routes `flushSync`-commit exceptions to nearest descendant boundary, NOT back to caller — `try/catch` around `flushSync` cannot recover.
- DECIDED (#250): `releaseCell` resolves containers via `cellEl.querySelectorAll('.react-cell-renderer, .react-cell-editor')` + `containerToKey` reverse index → `removeFromContainer(key, {sync:true})` + `untrackPortal(key)` → `cleanupConfigRootsIn(cellEl)`. Defense in depth: `wrapReactRenderer` + `createRenderer` validate `cellEl.contains(cached.container)` before WeakMap reuse.
- INVARIANT (#518): config-based loading portals are registered in `mountedPortals` as `.react-loading-renderer`; `cleanupConfigRootsIn` includes this class, and `ReactGridAdapter.unmount(overlay)` delegates into that cleanup. Editor injection temporarily moves the loading overlay outside the cell while `releaseCell` flushes, keeping its portal connected; permanent removal still unmounts it.
- DECIDED (#330): `PortalManager.{beginBatch,endBatch}` on handle; `portal-bridge.ts` re-exports `beginPortalBatch`/`endPortalBatch`; `GridAdapter.beginBatch/endBatch` delegate. While batched, `removePortal(key,sync=true)` deletes entry but SKIPS `flushSync`. Kills `flushSync was called from inside a lifecycle method` warning storm on grouping changes.
- INVARIANT (#330): bulk-teardown sites MUST detach every container AFTER per-cell release and BEFORE `endBatch()`, else deferred unmount against wiped container reproduces original `removeChild NotFoundError`. Test: `portal-manager.spec.tsx > beginBatch / endBatch`.
- DECIDED (#332): every deferred path guarded by `unmountedRef` set in `useLayoutEffect` cleanup (NOT `useEffect` — passive runs after commit, leaves window for queued `flushSync`). WHY: host tree unmount (route change) leaves pending `queueMicrotask(scheduleFlush)` / rAF (`schedulePrune`) which re-enter `createPortal` against torn-down providers → context hooks throw per row × column. Cleanup cancels rAF + clears `portalsRef`; methods become no-ops. Mount re-arms for StrictMode double-invoke. NOT MIRRORED in Vue/Angular. Tests: `portal-manager.spec.tsx > host-tree unmount cleanup` (3 cases).
- INVARIANT: render-time filter skips portals with `container.isConnected === false`.
- TESTS: `react-column-config.spec.ts > evicts cache and creates fresh container...`; `react-grid-adapter.spec.ts > evicts stale cache... > also unmounts renderer portals inside the cell`; `rows.spec.ts > releases cells when pool shrinks`; `portal-manager.spec.ts > isolates a crashing portal (#250)`.

## react-overlay-editors (`useGridOverlay`)

- OWNS: nothing — pure hook. Delegates to `grid.registerExternalFocusContainer(panel)` / `unregisterExternalFocusContainer(panel)`.
- GRID RESOLUTION (in order): 1) explicit `gridElement` option, 2) `panelRef.current.closest('tbw-grid')`, 3) `GridElementContext`.
- INVARIANT: portaled panels can't use path 2 — path 3 is safety net (React preserves context across portals).
- INVARIANT: hook is intentionally minimal — no synthetic Tab, Escape, outside-click. ~0.1 kB gz (#251).
- DECIDED (#251): React ships no `BaseOverlayEditor` equivalent (no React class idiom). `ColumnEditorContext.grid` covers class-style editors calling `registerExternalFocusContainer` directly.
- DECIDED (#251): `EditingPlugin` ARIA-expanded fallback (see [grid-plugins.md](grid-plugins.md)) means most combobox/autocomplete editors work WITHOUT the hook — provided trigger sets `aria-expanded="true"` + `aria-controls="<panel-id>"`. Use hook for non-combobox overlays.

## adapter drift guards

- OWNS: `_eventPropsCoverCore` at EOF of `libs/grid-react/src/lib/event-props.ts` — forward-only complement to the `satisfies` clause. Catches a new `DataGridEventMap` key that has no `EVENT_PROP_MAP` entry. Widen `_IntentionallyOmittedEvents` there to consciously skip.
- INVARIANT: `grid-react` has a `typecheck` target (`bunx tsc -p libs/grid-react/tsconfig.lib.json --noEmit`) wired into `build.dependsOn`, so both React guards actually FAIL the build. Do not remove it.

## adapter-feature-props (forward-only drift guard, React-only)

- OWNS: `FeatureConfig` (in `@toolbox-web/grid/all`) is augmented by every side-effect feature import. Canonical core registry.
- OWNS: hand-maintained `FeatureProps<TRow>` in `libs/grid-react/src/lib/feature-props.ts`. EOF guard: `type _MissingReactProps = Exclude<keyof FeatureConfig, keyof FeatureProps>; type _AssertFeaturePropsCoverCore = [_MissingReactProps] extends [never] ? true : ['Missing React props for core features:', _MissingReactProps];`
- INVARIANT: forward-only by design. React props intentionally richer (shorthand unions, React-node renderers, React-only options like `SSRProps.ssr`). Reverse direction not checked.
- DECIDED: Vue/Angular don't have this guard yet — same pattern would work. Angular `FeatureProps` deliberately not mirrored (signal-inputs idiom).
- DECIDED: `SSRProps.ssr` is `@deprecated`. React adapter no longer uses dynamic imports (features = synchronous side-effect imports, SSR-safe by construction). Setting `ssr={true}` only skips React-side plugin instantiation; `<tbw-grid>` still needs CE polyfill server-side. Remove in future major. Mirror in Vue's `feature-props.ts`.

## react-internal-helpers

- INVARIANT (#685): feature-prop memoization tracks nested callback identities; live group and pinned renderers register refresh on actual rendering (not plugin construction, which StrictMode can discard), then update connected portals after React commit without rebuilding the row model. Group output-type changes replace only that host; pinned output-type changes use `requestAfterRender` and release the old portal. Structural changes and other callbacks reconfigure plugins.
- `createPortalContainer(className)` in `react-column-config.ts`; `makeFlushFocusedInput(container)` (shared shape with Vue, separately implemented). NOT extracted to shared package — keeps each adapter tree-shakeable.
- `FEATURE_KEYS` hoisted to module scope in `data-grid.tsx` (was per-render 24-element alloc).
- GOTCHA (2026-08 parity sweep): in `react-grid-adapter.ts` the core `HeaderRenderer`/`HeaderLabelRenderer` aliases resolve **non-generic** (`TS2315: Type 'HeaderRenderer' is not generic`). Use structural fn types instead: `(ctx: HeaderCellContext<TRow>) => HTMLElement`.

## consumer-gridconfig-pitfalls

- TENSION: a NEW `gridConfig.features` reference makes core `#updatePluginConfigs` `detachAll()` + re-attach every plugin (`featuresChanged` is a ref check). PinnedRows `detach()` removes its footer → viewport grows → a ResizeObserver row-height fitter changes `rowHeight` → new `useMemo` config with inline `features` → loop (calendar demo "shiver", e2e `cross-framework-calendar` legend missing, only under CPU load). Consumers MUST keep `features` referentially stable (module const / separate memo) when other config keys are reactive. Same applies to Angular `computed()`.
- GOTCHA: `DataGrid` applies `gridConfig` in a passive `useEffect`, so `setState` from a ResizeObserver lands ≥1 frame (≈100 ms in dev with many cell portals) late. If the observer also writes `--tbw-row-height` directly, the faux-vscroll spacer (config `rowHeight`) and the painted rows disagree → transient scrollbar. Fix: `flushSync(() => setRowHeight(h))` inside the RO callback (not in effects). See `demos/react/src/demos/calendar/hooks/useDynamicRowHeight.ts`.
