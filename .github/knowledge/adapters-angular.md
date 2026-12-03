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
- INVARIANT (#813): renderer refs are indexed by owning container (`viewRefsByContainer`/`componentRefsByContainer` WeakMaps — NO strong container set). Inside a batch, `releaseCell`/`unmount` queue renderer refs (`pending*` Map ref→container); outermost `endBatch(gridEl)` destroys + evicts the index entry only if the DOM is no longer live (`isConnected` or inside `gridEl`), so a cached Responsive card host moved to a surviving row on shift+shrink keeps its state. Editor pools are always destroyed immediately. Core `releasePooledRow` calls `releaseCell` UNCONDITIONALLY (no child guard): a custom-row wrapper/host may hold only text, an `@if` comment anchor, or nothing (empty-template component); hot-path cell guards keep `firstElementChild` (data-cell content is always element-wrapped). Tests: `angular-grid-adapter.spec.ts` "batched releaseCell keeps…", "evicts container index entries…".
- BRIDGE: `createEmbeddedView(template, ctx)` + `syncRootNodes(viewRef, container)` — compares `viewRef.rootNodes` vs `container.childNodes`, replaces all if different (handles `@if`/`@for`).
- TENSION: two renderer syntaxes (`*tbwRenderer` structural directive vs nested `tbw-grid-column-view`); registration requires manual DI setup (not auto like React/Vue).
- DECIDED (#256): `mountComponentRenderer<TCtx>(componentClass, mapInputs, pool)` is the canonical primitive for mounting a standalone component into a cell/header/panel → `{ hostElement, componentRef }`. All `createComponent*Renderer` methods are thin wrappers; the cell cache (WeakMap pool reuse) and editor wiring stay AROUND it.
- DECIDED (May 2026): `mountComponentRenderer` and `createTrackedEmbeddedView<TCtx>(template, context)` are public `@internal` (typedoc-excluded) so feature secondary entries can mount user components without reaching into adapter privates. `setComponentInputs` stays private.
- DECIDED (#402): feature secondary entries that mount templates MUST derive the `TemplateRef` type from a getter (`ReturnType<typeof getStructuralEditorTemplate>`), NEVER a local `import type { TemplateRef } from '@angular/core'`. WHY: the local import resolves through Bun's `.bun/` cache during ng-packagr build → brand-incompatible `TemplateRef` vs the built adapter `.d.ts` (build-and-deploy.md § dual-package hazard).
- INVARIANT (#402): in `features/editing/src/index.ts` the cast target MUST be `ReturnType<typeof getStructuralEditorTemplate>` — its `StructuralEditorContext` has `any` defaults, so a generic `GridEditorContext<TValue, TRow>` stays bivariantly assignable at `createEditorTemplateView(template, context)` under `strictFunctionTypes`. RULED OUT: `ReturnType<typeof getEditorTemplate>` → `GridEditorContext<unknown, unknown>`, where `onCommit: (value: TValue) => void` is not assignable to `(value: unknown) => void` (TS2345, broke CI on #402).
- DECIDED (Jun 2026, filtering): secondary-entry filter-panel APIs MUST derive the params type from the adapter surface (`ReturnType<FilterPanel['params']>`), not by importing `FilterPanelParams` from `@toolbox-web/grid/plugins/filtering`. WHY: ng-packagr/CI can resolve `@toolbox-web/grid` symbols from mixed physical roots → structurally-equal generics go brand-incompatible → TS2416/TS2345 on `BaseFilterPanel.params`.
- DECIDED (#427): the template-editor bridge in `features/editing/src/index.ts` MUST resolve the `FormControl` via `getFormArrayContext(gridEl) ?? getLazyFormContext(gridEl)`. WHY: `GridFormArray` and `GridLazyForm` each store their `FormArrayContext` under a SEPARATE module-local `Symbol('formArrayContext')` (NOT shared, despite the comment) → checking only `getFormArrayContext` silently returns `undefined` for a `[lazyForm]` grid and a control-based editor shows its fallback value.
- INVARIANT (GridFormArray): FormArray indices are source-order; `grid.rows` and event/editor indices are processed display-order. Keep row→control and row→ID WeakMaps across snapshots; resolve by current control identity, then unique stable row ID for replaced controls. Rebuild control→index and ID→control maps each snapshot so removed/ambiguous rows do not resolve. Collect IDs only when a callback or `id`/`_id` fallback exists; configured callback errors propagate. `cell-commit.detail.row` is authoritative for filtered rows (`rowIndex: -1`); `row-commit.detail.row` is authoritative while a reordered snapshot is pending. Tests: `grid-form-array.directive.spec.ts`.
- INVARIANT (#427): creating the lazy FormGroup (via `getControl`) on editor mount ALSO activates `GridLazyForm.#handleRowCommit`; an invalid FormGroup calls `event.preventDefault()`, core REVERTS the whole row and skips the FormGroup delete (stale cached group). An over-strict validator in the consumer's `lazyForm` factory therefore blocks EVERY commit for that row, not just the offending field.
- INVARIANT (`gridConfig.features` renderer bridging): `processConfig` (the `set gridConfig` interceptor) MUST run `getFeatureConfigPreprocessor(name)` over every `gridConfig.features.<name>` object, exactly as it bridges `columns`/`typeDefaults`/`loadingRenderer`/`emptyRenderer` — else those component-class renderers reach the core plugin factory raw → `TypeError: Class constructor … cannot be invoked without 'new'` at afterRender. The directive-input path bridges these in `createFeaturePlugins`. Idempotent; booleans/non-objects skipped. Test: `angular-grid-adapter.spec.ts` "bridges a component-class groupHeaderRenderer inside gridConfig.features.groupingColumns".

## event payload contract (camelCase output = UNWRAPPED detail)

- INVARIANT: Angular camelCase outputs (`(cellClick)`, `(cellCommit)`, …) emit the **unwrapped `*Detail`**, NOT the native `CustomEvent` — `Grid.setupEventListeners` does `this[outputName].emit((e as CustomEvent).detail)` and outputs are typed `output<CellClickDetail<any>>()`. So `$event.value`, NOT `$event.detail.value` (same contract as React `EventHandler<T>`). To get the native `CustomEvent` (for `preventDefault()`), bind KEBAB-case (`(cell-commit)`). Vue `@event` always delivers the native `CustomEvent`. Docs have drifted here; the directive code is authoritative.

## per-feature directives (v3.0.0, #260)

- DECIDED (May 2026): each plugin's `[input]`/`(output)` lives in an attribute-selector directive `features/<name>/src/grid-<name>.directive.ts` (e.g. `selector: 'tbw-grid[filtering], tbw-grid[filterChange]'`). WHY: every `input()`/`output()` on `Grid` ships `ɵɵdefineDirective` metadata into core whether imported or not. BONUS: compile-time guarantee (`Can't bind to 'filtering' since it isn't a known property of 'tbw-grid'`) — STRONGER than React/Vue (silent drop) and WC core (runtime throw). RULED OUT: Angular `hostDirectives` (static metadata bakes into `Grid.ɵɵdefineDirective`, breaks tree-shake); side-effect auto-registration (the standalone compiler resolves statically from the consumer's `imports`).
- DECIDED (v3.0.0, #260): the deprecated per-feature `Grid` inputs/outputs are REMOVED. `Grid` now declares ONLY the core surface — input `gridConfig`; outputs `cellClick`, `rowClick`, `cellActivate`, `cellChange`, `dataChange`, `sortChange`, `columnResize`, `columnResizeReset`, `columnStateChange`, `tbwScroll`, `render` — plus `TbwRenderer`. `peerDependencies."@toolbox-web/grid"` = `^3.0.0-beta` (release-versioning.md #411).
- DECIDED (claims registry = sole source): `src/lib/internal/feature-claims.ts` holds per-element claims (`WeakMap<HTMLElement, Map<name, configGetter>>` + `WeakMap<HTMLElement, Set<eventName>>`). Directive ctor calls `registerFeatureClaim(grid, name, () => this.input())` + `claimEvent(grid, eventName)`; `Grid.createFeaturePlugins` reads config ONLY from `getFeatureClaim(...)?.()`; `Grid.setupEventListeners` skips `isEventClaimed`. Reading the getter inside an effect transitively tracks the directive's signal — all directives at a node construct before any `effect()` (microtask). `ngOnDestroy` calls `unregister*`. The pre-v3 "directive wins / `(filterChange)` goes silent" asymmetry is GONE.
- DECIDED: `gridConfig.features` and per-feature directives COMPOSE. On event-only binding (`<tbw-grid (filterChange)="…"/>` without `[filtering]`), `registerFeatureClaim` returns `undefined` → `createFeaturePlugins` skips → core's `createPluginsFromFeatures` creates the plugin → the directive's `addEventListener('filter-change')` still fires.
- INVARIANT: every feature MUST appear as `addPlugin('<name>')` in `Grid.createFeaturePlugins`, else its directive sets a claim nobody reads. Also append `export type { _Augmentation as _<Name>Augmentation } from '@toolbox-web/grid/features/<name>';` to `lib/internal/feature-augmentations.ts`.
- INVARIANT (event coverage guard): removing an output from `eventOutputMap` REQUIRES adding its DOM event name to the `_intentionallyOmittedEvents` union in `grid.directive.ts`, else `_assertEventOutputMapCoversCore` fails the build. As of v3 that union lists the 31 feature-owned DOM events surfaced by per-feature directives, plus `tree-expand`/`tree-load-start`/`tree-load-end`/`tree-load-error` (no tree directive yet → consumers use `addEventListener`; React/Vue DO surface them) and the internal-plumbing events `mount-external-editor`/`mount-external-view`/`column-reorder-request`.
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
- INVARIANT: both bridges (component `wireEditorCallbacks`, template `features/editing` bridge) use `createEditorWiring`. Per synchronous turn (reset by microtask): an explicit `onCommit`/output call suppresses EVERY DOM commit event (explicit value wins); a DOM event suppresses later events whose target is INSIDE its target (composed `BaseGridEditor` forwarding an inner one dispatches one event per level, outermost first; correlate structurally, NOT by value — a transforming wrapper changes it). Plain `commit`/`cancel` DOM events stay as the third-party fallback; all are `stopPropagation`'d at the host/container. RULED OUT: outer editor stopping inner events — breaks wrappers that don't forward.

## overlay editors (`BaseOverlayEditor`)

- OWNS: the panel element (moved to `document.body` to escape grid overflow clipping) and `_abortCtrl: AbortController` for all listeners.
- DISMISSAL (all call abstract `onOverlayOutsideClick()`; the subclass decides commit vs cancel): `pointerdown` outside panel+host; `tbw-scroll` on the closest `<tbw-grid>`; the cell losing `cell-focus` via MutationObserver → `hideOverlay()` (cancel path).
- INVARIANT: all listeners share `_abortCtrl.signal` — `teardownOverlay()` aborts them at once. Handlers guard on `_isOpen && _panel` (listeners attach eagerly in `initOverlay()`).
- DECIDED (#234): scroll → DISMISS, not reposition. WHY: matches click-outside semantics; consumes the public `tbw-scroll`.
- TENSION: anchor positioning uses CSS Anchor (`anchor-name`) when supported, else `_positionWithJs()` (only on open).

## CVA editors (`BaseGridEditorCVA`)

- INVARIANT: `displayValue` precedence = `_committed` → `currentValue()` → `cvaValue()`. `commitBoth()` sets `_committed = { value }` (wrapped so a committed `null` stays distinguishable); `onExternalValueChange()` (grid) and `writeValue()` (form) clear it. Subclasses overriding `onExternalValueChange()` MUST call `super` or it is never discarded.
- DECIDED (2026-02): an editor's own commit outranks its `value` input. WHY: `EditingPlugin`'s `cell-change` listener skips `source === 'user'`, so a cell's own commit is never echoed back; in row mode editors stay mounted and the input goes stale — normalising editors (day → full date) reverted on tab-out.
- RULED OUT: dropping the plugin's `source === 'user'` skip — it deliberately avoids clobbering in-progress typing in the originating editor.
- INVARIANT: cell-cancel / cascade / undo-redo reach the editor through `EditingPlugin`'s `#editorValueCallbacks` directly (not the `cell-change` listener), so they bypass the `source === 'user'` skip and do clear `_committed`.
- INVARIANT: precedence lives in the exported-but-not-barrelled `resolveEditorDisplayValue()` so it is unit-testable — this package avoids TestBed, so `BaseGridEditor` field initializers (`inject()`/`input()`) cannot run in specs.
- TENSION: a direct `control.setValue()` in FormArray mode clears neither path (no `cell-change`, and `[control]` is a plain input, not an `NG_VALUE_ACCESSOR` binding, so no `writeValue`), so `_committed` can shadow it.

## feature bridges

- DECIDED: Angular `registerTemplateBridge` callbacks (master-detail, responsive) MUST look up via `(grid as any).getPluginByName?.(name)`, NOT scan `gridConfig.plugins` — feature-resolver plugins live only in `PluginManager`, so scanning emitted spurious "is not configured" warnings.
- INVARIANT: `angular-grid-adapter.spec.ts` registers bridges/preprocessors INLINE in `beforeAll` from `./internal/feature-bridges` and `./internal/feature-extensions` — NOT via a barrel side-effect import (that would define `tbw-grid` and trip ResizeObserver in jsdom).
- INVARIANT: feature secondary VALUE imports MUST go through the `@toolbox-web/grid-angular` barrel, NOT relative `../../../src/lib/...` — ng-packagr fails `TS6059: File … is not under 'rootDir'` (template typecheck generates `.ngtypecheck.ts` outside the secondary's rootDir). Type-only imports may use relative paths.
- INVARIANT (PR #533): the master-detail component-class preprocessor caches `mount()` results per row but reuses one ONLY while `componentRef.hostView.destroyed` is false — core MasterDetail `adapter.unmount()`s the panel on collapse, scroll-out, and async re-render, destroying the ref; returning the cached host would show a dead component. Cache value typed `ReturnType<typeof mount>` (a local `@angular/core` type import is brand-incompatible under ng-packagr). Test: `features/master-detail/src/index.spec.ts`.

## testing

- INVARIANT: this project deliberately avoids `TestBed` — bootstrapping platform-browser-dynamic adds 3–5 s per spec file and is unnecessary for component-free logic.
- PATTERN: for `inject()`-constructed classes (`GridTypeRegistry`, `BaseOverlayEditor`), instantiate without the ctor via `Object.create(MyClass.prototype)` and seed private fields.
- PATTERN: for `AngularGridAdapter`, mock `createComponent` from `@angular/core` plus the seven template-registry getter modules (`./directives/grid-detail-view.directive`, `grid-responsive-card.directive`, `grid-tool-panel.directive`, `grid-column-view.directive`, `grid-column-editor.directive`, `structural-directives`, `./grid-type-registry`). The mocked `createComponent` MUST write its `hostElement` option onto `componentRef.location.nativeElement` so the adapter's `cellEl.contains(...)` cleanup checks succeed.
- PATTERN: for directives using `inject()` + `effect()` + `input()` field initialisers (e.g. `GridFormArray`), `vi.mock('@angular/core', …)` to replace the three primitives. Full recipe in [testing-patterns.instructions.md](../instructions/testing-patterns.instructions.md).
- INVARIANT: `angular-grid-adapter.conformance.spec.ts` MUST start with `import '@angular/compiler';` (the adapter transitively imports partially-compiled `@angular/forms`) and use `GridAdapter.prototype` because the ctor requires DI.
- DECIDED (#237): with V8 coverage only LOADED files appear in the denominator — adding `import { GridAdapter }` to a conformance spec dropped grid-angular from ~80 % to ~33 %. Restoration path = real unit tests using the patterns above, NOT a lowered threshold or an exclude. `grid.directive.ts` (1581 lines) is intentionally NOT unit-tested (covered by demo apps + Playwright); importing it would double the V8-visible project size.

## ng-packagr secondary-entry rules

- INVARIANT: ng-packagr 21 forbids primary depending on secondary. Direction is secondary → primary ONLY. Blocks "physically move the directive into the feature folder, then re-export from the main barrel".
- INVARIANT: NEVER re-export a directive via a relative path (`export { GridDetailView } from '../features/master-detail/src/...'`) — it emits the file into BOTH bundles → two directive classes, two registries, cross-bundle bridge breaks at runtime.
- DECIDED: feature-specific directives that cannot move yet (e.g. `GridDetailView`) use soft-deprecation — source stays in `src/lib/directives/`, the main `index.ts` re-exports it with a `MOVE-IN-V2:` marker (NOT `@deprecated`, which would warn correct-feature consumers), and the feature entry re-exports from `@toolbox-web/grid-angular` so the canonical path works. Physical move queued in release-versioning.md § v3.0.0 cleanup plan.

## tsconfig paths & typedoc

- INVARIANT: the `tsconfig.base.json` mappings `@toolbox-web/grid-angular` → `dist/libs/grid-angular/index.d.ts` and `.../features/*` → `dist/libs/grid-angular/features/*.d.ts` are STALE — ng-packagr 21 emits to `dist/libs/grid-angular/types/…`. Broken since the ng-packagr migration (`5a6f3fb4`); most consumers do not notice because they read sources via project references or `package.json#exports` at runtime. Do NOT "fix" the global mapping without auditing every typecheck/typedoc/build target — several work BECAUSE the mapping resolves to nothing.
- DECIDED: `libs/grid-angular/tsconfig.typedoc.json` overrides `paths` to point at SOURCE (`./src/index.ts`, `./features/*/src/index.ts`) so typedoc never depends on built dist; without it typedoc fails with 30+ TS2307 cascades. Mirror this for any future "read source across the primary/secondary boundary" tooling.

## bundle-size gotchas

- INVARIANT: `feature-augmentations.ts` MUST use `//` line comments only, NEVER JSDoc (`/** */`). ng-packagr's fesm is unminified, so terser preserves every JSDoc block verbatim — a 28-line JSDoc header there added ~1500 B to `fesm2022/toolbox-web-grid-angular.mjs` and pushed the bundle 223 B over its 276 480-byte budget.
- RULED OUT (`FeatureName` derivation): `import type {} from '@toolbox-web/grid/features/<name>'` — Prettier and `organize-imports` strip empty-brace imports as unused, so the file ends up containing only its `//` header, `FeatureName` collapses to `never`, and every `addPlugin('selection', …)` fails TS2345. Named type re-exports survive formatters because they have a real exported binding.

## column shorthand

- DECIDED (#276): the shorthand helpers (`parseColumnShorthand`/`normalizeColumns`/`hasColumnShorthands`/`applyColumnDefaults` + type `ColumnShorthand`) moved to core `core/internal/column-shorthand.ts` and are exported from `public.ts`. grid-angular's `column-shorthand.ts` is now a THIN RE-EXPORT from `@toolbox-web/grid` — type-identical, since Angular never consumed them internally and its shorthand API already typed against core `ColumnConfig`. Only React keeps typed wrappers (widened `ColumnConfig`).

## broken targets

- GOTCHA: `grid-angular:typecheck` is pre-existing-broken and unused — it typechecks spec files under `moduleResolution: node16` and emits ~40 `TS2835`/`TS2307` in files nobody touched. It is NOT part of the `lint test build` gate, and `grid-angular:build:production` passes. Do not try to fix it incidentally as part of unrelated work.

## testing directives without TestBed

- INVARIANT: this project has NO TestBed. Directives that use `inject()` are constructed directly in specs by mocking Angular's primitives:
  ```ts
  vi.mock('@angular/core', async () => ({
    ...(await vi.importActual('@angular/core')),
    inject: (t) => injectResolver(t),
    effect: (cb) => {
      cb();
      return { destroy: () => undefined };
    },
  }));
  ```
  `import '@angular/compiler';` must come first. `injectResolver` switches on the real token identity (`token === TemplateRef`), so import the real `ElementRef`/`TemplateRef` AFTER the `vi.mock` call. Established by `inject-grid.spec.ts`; now also `grid-column-header.directive.spec.ts` and `structural-directives.spec.ts`.
- GOTCHA: `effect(cb)` mocked as "run immediately" is sufficient for registration-style directives (`TbwRenderer`, `TbwHeader`, `TbwHeaderLabel`) because their effect body only reads the DOM, not signals. Do NOT reuse this mock for a directive whose effect depends on `input()` — `input()` values cannot be set outside TestBed, which is why `grid.directive.ts` (990 lines, 30+ inputs) is still ~1% covered.
- INVARIANT: `bun nx test grid-angular --coverage` enforces a 70% threshold on all four metrics. `grid.directive.ts` alone holds ~180 uncovered statements / ~77 branches, so the project sits within ~1pp of the line at all times — ANY new uncovered file tips it red. This includes a file FIRST LOADED by a new spec: a spec importing `features/<name>/src/index.ts` must cover that whole file, not just the one path under test (#526: a one-test undo-redo spec loaded 98 stmts/37 branches → 69.72/68.52; fixed by covering all of `injectGridUndoRedo` — afterNextRender/MutationObserver paths via captured `afterNextRender` callbacks). Measure with `coverage/libs/grid-angular/coverage-summary.json` (per-file `total - covered`) rather than reading the truncated terminal table.
- DECIDED (2026-09): the 70% gate (failing at `grid-3.7.0`) was cleared by fully covering the structural-directive family, NOT by lowering the threshold; `grid.directive.ts` remains the standing debt.
