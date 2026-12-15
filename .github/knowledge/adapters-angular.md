---
domain: adapters-angular
related: [adapters, adapters-react, adapters-vue, grid-core, grid-features, build-and-deploy, release-versioning]
---

# Angular Adapter — Mental Model

> Shared adapter facts (conformance, parity, bridge registries, event/feature wiring, shell-content wrappers) → adapters.md.

## vitest transform (vite 8 = rolldown/oxc)

- DECIDED (Jul 2026, #439): `libs/grid-angular/vitest.config.mts` MUST set `oxc: { decorator: { legacy: true } }`. WHY: vite 8 transforms TS with OXC, which ignores `experimentalDecorators` → decorators stay inline and vite's SSR import rewrite mangles them → `SyntaxError` at load (whole suite fails, so removal is self-guarding).
- RULED OUT: `experimentalDecorators` in tsconfig (OXC ignores it; grid-angular `tsconfig.json` has `include: []`); `esbuild.tsconfigRaw` (vite 8's `convertEsbuildConfigToOxcConfig` maps only jsx/define/banner/footer).

## angular-grid-adapter

- OWNS: `viewRefs`, `componentRefs`, per-cell editor tracking. KEY FILES: `angular-grid-adapter.ts`, `angular-column-config.ts`, `inject-grid.ts`, `directives/grid.directive.ts`.
- INVARIANT (#812): each `Grid` owns one `GridAdapter` on `tbw-grid.__frameworkAdapter`; `ngOnInit` never calls `GridElement.registerAdapter()` and `ngOnDestroy` destroys it + removes the property. Shared core adapter lookup prefers this instance before the module registry.
- INVARIANT (#518): `createComponentLoadingRenderer()` stores loader refs in `componentRefs`, not the editor-specific pools swept by `releaseCell()`. Core must call `unmount(overlay)` before removing a custom loading overlay; Angular's `unmount destroys component refs inside the container` spec covers the lifecycle.
- INVARIANT (#813): renderer refs index by owning container (`viewRefsByContainer`/`componentRefsByContainer` WeakMaps; no strong container set). Batches queue `releaseCell`/`unmount`; outermost `endBatch(gridEl)` destroys + evicts only when the DOM is no longer live (`isConnected`/inside grid), preserving Responsive hosts moved to surviving rows. Editors destroy immediately. Core `releasePooledRow` calls `releaseCell` unconditionally (custom-row hosts may hold text, `@if` anchors, or be empty); cell hot-path guards require `firstElementChild`. Tests: `angular-grid-adapter.spec.ts` "batched releaseCell keeps…", "evicts container index entries…".
- BRIDGE: `createEmbeddedView(template, ctx)` + `syncRootNodes(viewRef, container)` — compares `viewRef.rootNodes` vs `container.childNodes`, replaces all if different (handles `@if`/`@for`).
- TENSION: two renderer syntaxes (`*tbwRenderer` structural directive vs nested `tbw-grid-column-view`); registration requires manual DI setup (not auto like React/Vue).
- DECIDED (#256): `mountComponentRenderer<TCtx>(componentClass, mapInputs, pool)` is the canonical primitive for mounting a standalone component into a cell/header/panel → `{ hostElement, componentRef }`. All `createComponent*Renderer` methods are thin wrappers; the cell cache (WeakMap pool reuse) and editor wiring stay AROUND it.
- DECIDED (May 2026): `mountComponentRenderer` and `createTrackedEmbeddedView<TCtx>(template, context)` are public `@internal` (typedoc-excluded) so feature secondary entries can mount user components without reaching into adapter privates. `setComponentInputs` stays private.
- DECIDED (#402): feature secondary entries that mount templates MUST derive the `TemplateRef` type from a getter (`ReturnType<typeof getStructuralEditorTemplate>`), NEVER a local `import type { TemplateRef } from '@angular/core'`. WHY: the local import resolves through Bun's `.bun/` cache during ng-packagr build → brand-incompatible `TemplateRef` vs the built adapter `.d.ts` (build-and-deploy.md § dual-package hazard).
- INVARIANT (#402): `features/editing/src/index.ts` MUST cast to `ReturnType<typeof getStructuralEditorTemplate>`; its `StructuralEditorContext` defaults keep generic `GridEditorContext<TValue, TRow>` assignable at `createEditorTemplateView` under `strictFunctionTypes`. RULED OUT: `getEditorTemplate` → `GridEditorContext<unknown, unknown>` makes `onCommit(TValue)` incompatible with `onCommit(unknown)` (TS2345, #402).
- DECIDED (Jun 2026, filtering): secondary-entry filter-panel APIs MUST derive the params type from the adapter surface (`ReturnType<FilterPanel['params']>`), not by importing `FilterPanelParams` from `@toolbox-web/grid/plugins/filtering`. WHY: ng-packagr/CI can resolve `@toolbox-web/grid` symbols from mixed physical roots → structurally-equal generics go brand-incompatible → TS2416/TS2345 on `BaseFilterPanel.params`.
- DECIDED (#427): the template-editor bridge in `features/editing/src/index.ts` MUST resolve the `FormControl` via `getFormArrayContext(gridEl) ?? getLazyFormContext(gridEl)`. WHY: `GridFormArray` and `GridLazyForm` each store their `FormArrayContext` under a SEPARATE module-local `Symbol('formArrayContext')` (NOT shared, despite the comment) → checking only `getFormArrayContext` silently returns `undefined` for a `[lazyForm]` grid and a control-based editor shows its fallback value.
- INVARIANT (GridFormArray): FormArray indices are source-order; `grid.rows` and event/editor indices are processed-order. Keep row→control and row→ID WeakMaps across snapshots; resolve current control identity, then unique stable ID for replaced controls. Rebuild reverse maps each snapshot so removed/ambiguous rows do not resolve. Collect IDs only when a callback or `id`/`_id` fallback exists; callback errors propagate. `cell-commit.detail.row` is authoritative for filtered rows; `row-commit.detail.row` while a reordered snapshot is pending. Test: `grid-form-array.directive.spec.ts`.
- INVARIANT (#427): creating a lazy FormGroup via `getControl` activates `GridLazyForm.#handleRowCommit`; an invalid group prevents the commit, so core reverts the row and skips group deletion (stale cache). An over-strict consumer validator therefore blocks every commit for that row.
- INVARIANT (`gridConfig.features` renderer bridging): the `gridConfig` setter's `processConfig` MUST preprocess every `features.<name>` object via `getFeatureConfigPreprocessor`, just like columns/typeDefaults/loadingRenderer/emptyRenderer; otherwise raw component classes throw at afterRender. Directive claims use the same preprocessor in `createFeaturePlugins`. Idempotent; skip booleans/non-objects. Test: `angular-grid-adapter.spec.ts` "bridges a component-class groupHeaderRenderer inside gridConfig.features.groupingColumns".

## event payload contract (camelCase output = UNWRAPPED detail)

- INVARIANT: Angular camelCase outputs (`(cellClick)`, `(cellCommit)`, …) emit unwrapped `*Detail` (`$event.value`), not `CustomEvent`; `Grid.setupEventListeners` emits `.detail`. Bind kebab-case (e.g. `(cell-commit)`) for the native event and `preventDefault()`. React also unwraps; Vue delivers the native event. Directive code is authoritative where docs drift.
- DECIDED (#815, precedent `tbwScroll` #234): outputs named like a grid DOM event get a `tbw` prefix (`tbwCopy`/`tbwPaste`/`tbwUndo`/`tbwRedo`/`tbwRender`). WHY: Angular also adds a native DOM listener for the binding → handler got the native event, the `CustomEvent` AND the detail. Old names = `@deprecated` aliases on the same listener. Clipboard `wire` drops non-`CustomEvent`s (bubbling native copy/paste emitted `undefined`). `Grid.eventListeners` keyed by OUTPUT name (two outputs share `render`).
- TOOLING (template-binding repro): specs mock `@angular/core`. Scratch JIT repro: `import '@angular/compiler'` + `TestBed` host template; emulate the CLI transform for signal `output()`s with `Dir.propDecorators = { name: [{ type: Output }] }` before first use.

## per-feature directives (v3.0.0, #260)

- DECIDED (May 2026): each plugin's `[input]`/`(output)` lives in an attribute-selector directive under `features/<name>/src/`; putting every `input()`/`output()` on `Grid` ships all feature metadata to core. This also gives Angular a compile-time missing-directive error (React/Vue silently drop; core throws at runtime). RULED OUT: `hostDirectives` (static metadata defeats tree-shaking) and side-effect auto-registration (standalone compiler resolves consumer imports statically).
- DECIDED (v3.0.0, #260): the deprecated per-feature `Grid` inputs/outputs are REMOVED. `Grid` now declares ONLY the core surface — input `gridConfig`; outputs `cellClick`, `rowClick`, `cellActivate`, `cellChange`, `dataChange`, `sortChange`, `columnResize`, `columnResizeReset`, `columnStateChange`, `tbwScroll`, `tbwRender` (+ deprecated `render`, #815) — plus `TbwRenderer`. `peerDependencies."@toolbox-web/grid"` = `^3.0.0-beta` (release-versioning.md #411).
- DECIDED (claims registry = sole source): `feature-claims.ts` holds per-element config getters/events in WeakMaps. Feature directive constructors register `() => this.input()` and claim events; `Grid.createFeaturePlugins` reads claims, `setupEventListeners` skips claimed events, and `ngOnDestroy` unregisters. `Grid.featurePlugins` is computed from claim getters, tracking their input signals; the config effect consumes the cache and re-merges unrelated `gridConfig`/core inputs without rebuilding plugins. Same-node directives construct before effects run. Test: `grid-feature-toggle.spec.ts` covers state retention and feature-config invalidation. The pre-v3 "directive wins / `(filterChange)` goes silent" asymmetry is gone.
- DECIDED: `gridConfig.features` and per-feature directives COMPOSE. On event-only binding (`<tbw-grid (filterChange)="…"/>` without `[filtering]`), `registerFeatureClaim` returns `undefined` → `createFeaturePlugins` skips → core's `createPluginsFromFeatures` creates the plugin → the directive's `addEventListener('filter-change')` still fires.
- INVARIANT: every feature MUST appear as `addPlugin('<name>')` in `Grid.createFeaturePlugins`, else its directive sets a claim nobody reads. Also append `export type { _Augmentation as _<Name>Augmentation } from '@toolbox-web/grid/features/<name>';` to `lib/internal/feature-augmentations.ts`.
- INVARIANT (event coverage guard): removing an `eventOutputMap` entry requires its DOM event in `grid.directive.ts`'s `_intentionallyOmittedEvents`, or `_assertEventOutputMapCoversCore` fails. The union covers 31 feature-owned events, four tree events (no Angular tree directive; use `addEventListener`; React/Vue surface them), and three internal-plumbing events.
- DECIDED (Feb 2026): `_assertEventOutputMapCoversCore` MUST be `private readonly … = true`, NEVER `declare private …` — a `declare`d property is only a type annotation, so the guard was inert from introduction until Feb 2026 and 7 events drifted in unnoticed. Assigning `true` is what forces the conditional to collapse. Same trap as React's `_featurePropsCoverCore`. Verify by deleting one union member — you must get `Type 'boolean' is not assignable to type ['Missing Angular outputs…', '<event>']`.
- INVARIANT (shell augmentation): `grid-header-content.directive.ts` + `grid-toolbar-content.directive.ts` MUST keep `import type {} from '@toolbox-web/grid/plugins/shell';` — it activates the `PluginNameMap['shell']` augmentation so `grid.getPluginByName('shell')?.register{Header,Toolbar}Content(…)` type-checks. DO NOT delete as "unused": it compiled green in v2 only via the transitive augmentation from auto-imported shell; at v3 the shell is tree-shaken out of core and the augmentation vanishes → TS error on `GridPlugin`. Tests cannot catch its removal. REGRESSED in #382 (import dropped, comment kept); restored in #383 — the comment without the import is a red flag.
- TENSION: claims-registry helpers must be re-exported from the package barrel (ng-packagr forbids relative secondary→primary), are `@internal`/typedoc-excluded, and cannot be tree-shaken out for zero-feature-directive consumers.

### Directive selector / event ownership

Class is `Grid<Name>Directive`; selector input is `[<name>]` — EXCEPT `export`, whose TS field is `exportFeature` with `alias: 'export'`.

- selection → `selection-change`
- editing → `cell-commit`, `cell-cancel`, `row-commit`, `changed-rows-reset`, `edit-open`, `before-edit-close`, `edit-close`, `dirty-change`, `baselines-captured`
- clipboard → `copy`, `paste`
- contextMenu → `context-menu-open`
- reorderColumns → `column-move`
- visibility → `column-visibility`
- rowDragDrop → `row-move`, `row-drag-start`, `row-drag-end`, `row-drop`, `row-transfer`
- reorderRows → none; alias of rowDragDrop, events owned there to avoid duplicate listeners
- groupingRows → `group-toggle`, `group-expand`, `group-collapse`
- tree → `tree-expand`
- masterDetail → `detail-expand`
- responsive → `responsive-change`
- undoRedo → `undo`, `redo`
- export → `export-complete`
- print → `print-start`, `print-complete`
- No owned events: multiSort, pinnedColumns, groupingColumns, columnVirtualization, pinnedRows, pivot, serverSide, stickyRows, tooltip

- STAYS ON `Grid`: `cellChange`, `dataChange` (non-editing paths also emit); `sort-change` (single-column sort emits without the multiSort plugin); `columnStateChange` (multi-source aggregate — `visibility` owns only `column-visibility`).
- NOTE: `baselines-captured` is surfaced as `(baselinesCaptured)` on `GridEditingDirective` (React `onBaselinesCaptured`, Vue `@baselines-captured`).
- NOTE: `CellCommitEvent`/`RowCommitEvent` interfaces are still DEFINED and exported from `grid.directive.ts` (public API consumed by `GridEditingDirective`, which owns the `(cellCommit)`/`(rowCommit)` outputs).

## editor commit/cancel wiring (`editor-wiring.ts`)

- DECIDED (#817): `BaseGridEditor.commitValue()`/`cancelEdit()` emit the output AND dispatch private `tbw-editor-commit`/`tbw-editor-cancel` (`EDITOR_*_EVENT`), NEVER `commit`/`cancel`. WHY: Angular `(commit)` on a component host ALSO adds a native DOM listener (same as #815) → handler got the raw `CustomEvent`, committed as the cell value (3 commits, 3 undo entries).
- INVARIANT: component and template editor bridges both use `createEditorWiring`. Per synchronous turn (reset by microtask), explicit `onCommit`/output suppresses DOM commit events (explicit value wins); a DOM event suppresses later events targeted inside it, covering composed `BaseGridEditor` forwarding. Correlate by target containment, not value (wrappers may transform values). Plain `commit`/`cancel` remain third-party fallbacks and stop at host/container. RULED OUT: outer editor stopping inner events (breaks non-forwarding wrappers).

## overlay editors (`BaseOverlayEditor`)

- OWNS: the panel element (moved to `document.body` to escape grid overflow clipping) and `_abortCtrl: AbortController` for all listeners.
- DISMISSAL (all call abstract `onOverlayOutsideClick()`; the subclass decides commit vs cancel): `pointerdown` outside panel+host; `tbw-scroll` on the closest `<tbw-grid>`; the cell losing `cell-focus` via MutationObserver → `hideOverlay()` (cancel path).
- INVARIANT: all listeners share `_abortCtrl.signal` — `teardownOverlay()` aborts them at once. Handlers guard on `_isOpen && _panel` (listeners attach eagerly in `initOverlay()`).
- DECIDED (#234): scroll → DISMISS, not reposition. WHY: matches click-outside semantics; consumes the public `tbw-scroll`.
- TENSION: anchor positioning uses CSS Anchor (`anchor-name`) when supported, else `_positionWithJs()` (only on open).

## CVA editors (`BaseGridEditorCVA`)

- INVARIANT: `displayValue` precedence = `_committed` → `currentValue()` → `cvaValue()`. `commitBoth()` wraps `_committed` so committed `null` is distinguishable; grid `onExternalValueChange()` and form `writeValue()` clear it. Overrides MUST call `super`.
- DECIDED (2026-02): an editor's own commit outranks its `value` input. WHY: `EditingPlugin`'s `cell-change` listener skips `source === 'user'`, so a cell's own commit is never echoed back; in row mode editors stay mounted and the input goes stale — normalising editors (day → full date) reverted on tab-out.
- RULED OUT: dropping the plugin's `source === 'user'` skip — it deliberately avoids clobbering in-progress typing in the originating editor.
- INVARIANT: cell-cancel, cascade and undo-redo reach editors through `EditingPlugin.#editorValueCallbacks`, bypassing the `source === 'user'` `cell-change` skip and clearing `_committed`.
- INVARIANT: precedence is unit-tested via exported, non-barrelled `resolveEditorDisplayValue()`; specs avoid TestBed because `BaseGridEditor` field initializers (`inject()`/`input()`) cannot run directly.
- TENSION: direct `control.setValue()` in FormArray mode emits no `cell-change` and `[control]` is not an `NG_VALUE_ACCESSOR`, so `_committed` can shadow it.

## feature bridges

- DECIDED: Angular `registerTemplateBridge` callbacks (master-detail, responsive) MUST look up via `(grid as any).getPluginByName?.(name)`, NOT scan `gridConfig.plugins` — feature-resolver plugins live only in `PluginManager`, so scanning emitted spurious "is not configured" warnings.
- INVARIANT: `angular-grid-adapter.spec.ts` registers bridges/preprocessors INLINE in `beforeAll` from `./internal/feature-bridges` and `./internal/feature-extensions` — NOT via a barrel side-effect import (that would define `tbw-grid` and trip ResizeObserver in jsdom).
- INVARIANT: feature secondary VALUE imports MUST go through the `@toolbox-web/grid-angular` barrel, NOT relative `../../../src/lib/...` — ng-packagr fails `TS6059: File … is not under 'rootDir'` (template typecheck generates `.ngtypecheck.ts` outside the secondary's rootDir). Type-only imports may use relative paths.
- INVARIANT (PR #533): the master-detail component-class preprocessor caches `mount()` results per row but reuses one ONLY while `componentRef.hostView.destroyed` is false — core MasterDetail `adapter.unmount()`s the panel on collapse, scroll-out, and async re-render, destroying the ref; returning the cached host would show a dead component. Cache value typed `ReturnType<typeof mount>` (a local `@angular/core` type import is brand-incompatible under ng-packagr). Test: `features/master-detail/src/index.spec.ts`.

## feature accessors (`src/lib/grid-target.ts`, #891)

- OWNS: `GridTarget` = selector | element | `ElementRef` | `{ element }` (the `Grid` directive's public `element` getter) | `Signal` of these. `injectGridTarget(target, bind)` + `onGridPluginReady()` are the shared plumbing of all five `injectGrid<Feature>()` accessors (exported `@internal` via the barrel, because secondaries must import values from it).
- INVARIANT: selector targets keep the FIRST match (host-scoped `querySelector`, MutationObserver until found) — pre-#891 behaviour; other targets re-resolve on every call and rebind (`bind` cleanup resets `isReady` + state signals) when the grid changes. Signal targets are tracked by an `effect` (`target()` tracked, `getGrid` `untracked`), so `viewChild(Grid)` follows `@if`/`@defer`.
- INVARIANT: `viewChild()` is only legal as a class field initializer — docs/examples MUST use `grid = viewChild(Grid); x = injectGridExport(this.grid)`, never `injectGridExport(viewChild(Grid))`.
- DECIDED (#891): `Grid.element` lands here; `exportAs: 'tbwGrid'` + `ready()`/plugin lookup stay with #894. `injectGrid()` stays selector-only (parity with React `useGrid`). Tests: `grid-target.spec.ts`. React twin: `useGridTarget` (#827); Vue twin: `useGridTarget` in `use-grid.ts`.

## testing

- INVARIANT: NO `TestBed` (platform-browser-dynamic costs 3–5 s per spec). `inject()`-using code is constructed directly with `vi.mock('@angular/core', …)` replacing `inject`/`effect`/`afterNextRender`; `import '@angular/compiler';` first; import real `ElementRef`/`TemplateRef` AFTER the mock (resolvers switch on token identity). Reference specs: `inject-grid.spec.ts`, `grid-target.spec.ts`, `structural-directives.spec.ts`; recipe in [testing-patterns.instructions.md](../instructions/testing-patterns.instructions.md).
- PATTERN: `inject()`-constructed classes (`GridTypeRegistry`, `BaseOverlayEditor`) → `Object.create(MyClass.prototype)` + seed private fields.
- PATTERN: `AngularGridAdapter` → mock `createComponent` plus the seven template-registry getter modules (`grid-detail-view`, `grid-responsive-card`, `grid-tool-panel`, `grid-column-view`, `grid-column-editor`, `structural-directives`, `grid-type-registry`); the mocked `createComponent` MUST write `hostElement` onto `componentRef.location.nativeElement` (adapter cleanup uses `cellEl.contains`).
- GOTCHA: an "run immediately" `effect` mock suffices for registration-style directives (`TbwRenderer`, `TbwHeader`) whose effect reads only the DOM; `input()` values cannot be set outside TestBed, so `grid.directive.ts` stays ~1% covered (demo apps + Playwright cover it).
- INVARIANT: `angular-grid-adapter.conformance.spec.ts` MUST start with `import '@angular/compiler';` (transitive partially-compiled `@angular/forms`) and use `GridAdapter.prototype` (ctor needs DI).
- DECIDED (#237): V8 coverage counts only LOADED files — importing `GridAdapter` into a conformance spec dropped coverage ~80 % → ~33 %. Fix = real unit tests, NEVER a lowered threshold or exclude. `grid.directive.ts` is intentionally not imported by specs.
- INVARIANT: `bun nx test grid-angular --coverage` enforces 70% on all four metrics, and `grid.directive.ts` (~180 uncovered stmts) keeps the project ~1pp above it — ANY newly loaded, uncovered file tips it red, including a file first loaded by a new spec (#526: cover the whole `features/<name>/src/index.ts` a spec imports). Feature accessor specs mock the barrel to `src/lib/grid-target` (`vi.mock('@toolbox-web/grid-angular', () => import(...))`) and capture `afterNextRender`/`effect` callbacks. Measure via `coverage/libs/grid-angular/coverage-summary.json`.
- DECIDED (2026-09): the 70% gate (failing at `grid-3.7.0`) was cleared by fully covering the structural-directive family, NOT by lowering the threshold; `grid.directive.ts` remains the standing debt.

## ng-packagr secondary-entry rules

- INVARIANT: ng-packagr 21 forbids primary depending on secondary. Direction is secondary → primary ONLY. Blocks "physically move the directive into the feature folder, then re-export from the main barrel".
- INVARIANT: NEVER re-export a directive via a relative path (`export { GridDetailView } from '../features/master-detail/src/...'`) — it emits the file into BOTH bundles → two directive classes, two registries, cross-bundle bridge breaks at runtime.
- DECIDED: feature-specific directives that cannot move yet (e.g. `GridDetailView`) use soft-deprecation — source stays in `src/lib/directives/`, the main `index.ts` re-exports it with a `MOVE-IN-V2:` marker (NOT `@deprecated`, which would warn correct-feature consumers), and the feature entry re-exports from `@toolbox-web/grid-angular` so the canonical path works. Physical move queued in release-versioning.md § v3.0.0 cleanup plan.

## tsconfig paths & typedoc

- INVARIANT: `tsconfig.base.json` maps `@toolbox-web/grid-angular` (+ `features/*`) to `dist/libs/grid-angular/*.d.ts`, which is STALE — ng-packagr 21 emits to `dist/.../types/…` (since `5a6f3fb4`). Do NOT "fix" it without auditing every typecheck/typedoc/build target; several work BECAUSE it resolves to nothing.
- DECIDED: `tsconfig.typedoc.json` maps `paths` to SOURCE (`./src/index.ts`, `./features/*/src/index.ts`) — typedoc never needs dist (else 30+ TS2307). Also the working tsconfig for ad-hoc type probes of feature entries (`bunx tsc -p libs/grid-angular/tsconfig.typedoc.json --noEmit`).

## bundle-size gotchas

- INVARIANT: `feature-augmentations.ts` MUST use `//` line comments only, NEVER JSDoc (`/** */`). ng-packagr's fesm is unminified, so terser preserves every JSDoc block verbatim — a 28-line JSDoc header there added ~1500 B to `fesm2022/toolbox-web-grid-angular.mjs` and pushed the bundle 223 B over its 276 480-byte budget.
- RULED OUT (`FeatureName` derivation): `import type {} from '@toolbox-web/grid/features/<name>'` — Prettier and `organize-imports` strip empty-brace imports as unused, so the file ends up containing only its `//` header, `FeatureName` collapses to `never`, and every `addPlugin('selection', …)` fails TS2345. Named type re-exports survive formatters because they have a real exported binding.

## column shorthand

- DECIDED (#276): shorthand helpers (`parseColumnShorthand`/`normalizeColumns`/`hasColumnShorthands`/`applyColumnDefaults`, `ColumnShorthand`) live in core `core/internal/column-shorthand.ts` (exported from `public.ts`); grid-angular's `column-shorthand.ts` is a thin re-export. Only React keeps typed wrappers (widened `ColumnConfig`).

## broken targets

- GOTCHA: `grid-angular:typecheck` is pre-existing-broken and unused — it typechecks spec files under `moduleResolution: node16` and emits ~40 `TS2835`/`TS2307` in files nobody touched. It is NOT part of the `lint test build` gate, and `grid-angular:build:production` passes. Do not try to fix it incidentally as part of unrelated work.
