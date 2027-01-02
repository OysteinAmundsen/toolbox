---
domain: grid-plugins-catalog-data
related:
  [
    grid-plugins,
    grid-plugins-catalog-ui,
    grid-plugin-pinned-columns,
    grid-plugin-server-side,
    grid-plugin-pivot,
    grid-core,
    grid-data-pipeline,
    grid-features,
  ]
---

# Plugin Catalog — Data & Model Plugins

> Plugin system (manager, lifecycle, hooks, manifest) → grid-plugins.md. ServerSide → grid-plugin-server-side.md. Pivot → grid-plugin-pivot.md. Row hierarchy (Hierarchy, Tree, GroupingRows) → grid-plugins-hierarchy.md. Shell → grid-plugins-shell.md. Interaction/display plugins (MasterDetail, Reordering, Responsive, Tooltip, StickyRows) → grid-plugins-catalog-ui.md; Selection, ContextMenu → grid-plugin-selection.md. Editing → grid-plugins-editing.md; UndoRedo → grid-plugin-undo-redo.md.

## Row-Transforming (`modifiesRowStructure: true`)

### ServerSide

→ grid-plugin-server-side.md (block cache, placeholders, viewport fill, AbortSignal + child-fetch contract, `data-src`). Cross-refs kept here: MultiSort #521 and Filtering #520 honour `datasource:sort-mode`/`filter-mode`; row-identity rule below.

### Pivot

→ grid-plugin-pivot.md (column regeneration, runtime-state carry, source restore, pinned pivot cells, utility-column omission, value keys, panel a11y).

### row-identity (ALL row-model plugins)

- DECIDED (Apr 2026): plugins MUST NOT spread/clone row objects in `processRows`. Output is either `===` the input refs or genuinely synthetic (group headers, pivot aggregates, ServerSide `__loading`/`managedNodes`). Decorate via parallel structures — `WeakMap<row,meta>` or wrappers (`RenderRow{kind:'data',row}`). WHY: `updateRow(s)` mutates `_rows[i]` in place; the next `processRows` rebuild discards clones. Audit: `expect(grid._rows[i]).toBe(sourceRows[i])`. Tests: `tree-row-update.spec.ts`.
- DECIDED (Apr 2026, sortHandler dispatch): plugins sorting USER DATA ROWS MUST resolve through `gridConfig.sortHandler ?? builtInSort`; async handlers can't be awaited in sync `processRows` → fall back to `builtInSort` (honors `sortComparator` + `valueAccessor`). EXCEPTIONS: GroupingRows (group nodes by agg), Pivot (row keys), clipboard/context-menu/excel-styles (indices), ServerSide (`managedNodes` is plugin-owned). Rules: (1) shallow-copy `[...rows]` when input could be user-owned (`TreePlugin#sortLevel`, MultiSort); (2) a Promise-returning handler needs `void result.catch(() => undefined)` BEFORE the sync fallback, and MUST NOT splice the resolved result into `managedNodes` async. PENDING: MultiSort `sortRowsInPlace` ignores `sortHandler` (signature mismatch).
- DECIDED (Apr 2026, public sort API): `column.sortComparator` is RECOMMENDED — survives every sort path (core/multi-sort/tree/server-side `sortMode:'local'`). `gridConfig.sortHandler` is an escape hatch only (bypassed by MultiSort, one field at a time). Server-side: `dataSource.getRows({sortModel})`.

## Column-Transforming

PinnedColumns → grid-plugin-pinned-columns.md.

### ColumnVirtualization / Visibility

- ColumnVirtualization — OWNS: scroll window (`startCol`/`endCol`/`#leftPadding`), widths/offsets, focus follow/park (#633). HOOKS: `windowColumns` (+ onScroll, afterRender, onKeyDown). QUERIES: `revealColumn` (column/field → scroll into window), `offWindowFocus` (parked column → core `focusedCell.field`).
  - INVARIANT (#633 focus): when `windowColumns` narrows either window, `#followFocus` remaps `_focusCol` by identity; unwindowed indices stay full-list. Off-window focus parks at `-1` while that value remains unchanged (any other write clears the park; hidden/removed column → 0). `onKeyDown` (priority −100, never claims keys) reveals via `_focusColumn` only for non-modifier keys from the host or an own body `.cell`; headers/in-cell controls keep their keys (sync re-render would detach them, PR #644). Unrevealable → 0; `detach` restores a full-list index. Test: `integration/column-virtualization-selection.spec.ts`.
  - DECIDED (#603): `windowColumns` is the sole windowing stage, called lazily from `_visibleColumns` after `processColumns`; `_columns`, `grid.columns`, `#baseColumns`, APIs and exports stay full-list. RULED OUT (#604): feeding the window back into `processColumns`, feedback heuristics, `'getFullColumns'` query. Test: `integration/column-virtualization-data-collection.spec.ts`.
  - INVARIANT: pinned/utility columns are never windowed out (`pinned ?? meta.pinned`); `#leftPadding` = `offset(startCol)` minus their pre-window widths. CV pads its own header/data rows inline and publishes `--tbw-column-window-offset` for other plugins' rows (GroupingColumns, PinnedRows); those rows use the variable because inline padding loses to hook order. Every consuming stylesheet resets it per host (`tbw-grid, [data-tbw-grid]`) so nested/versioned grids keep independent offsets. Width changes fall back from `#applyColumnState`'s fast path to `#setup()` when rendered fields change.
  - INVARIANT: DOM-index consumers use `visibleColumns` (MasterDetail span, GroupingRows, PinnedColumns offsets, Pivot cells/footers). Traversals across columns resolve a field/full-list index, then walk the full visible list: the rendered list is window + pins, so stepping it can land on pinned-right columns.
  - DECIDED (#633): TWO index spaces — RENDERED (`data-col`, `_focusCol`, `ContextMenuParams.columnIndex`, `CellClickEvent.colIndex`) vs SELECTION (`columns.filter(!hidden)`: Selection state, `CellRange.col`, Clipboard, ARIA); equal without windowing. A range from `c10` to rendered-adjacent pinned `c179` spans all columns (`#639 r13`). Navigation (core Arrow/Tab/Home/End, Editing Tab, `beginCellEdit`) uses the full visible list + `_focusColumn`; editor rows re-window by field (grid-render-pipeline.md). Selection → grid-plugin-selection.md; focus → above + grid-core.md. Open: #635 Responsive cards.
  - DECIDED (#642): `aria-colcount` = full visible count; `aria-colindex` = each rendered column's 1-based position in the full visible (SELECTION) list, not the rendered window. `_visibleColumns` cache miss resolves window members identity-first, then by field via `indexOfColumn`, and stores `_ariaColIndex` only when windowed (unset → `i + 1`, zero per-cell lookup); `header.ts`/`rows.ts` stamp via `aria.ts#ariaColIndex`; `_updateAriaCounts(rowCount)` reads the count itself. Test: `integration/column-virtualization-aria.spec.ts`.
  - INVARIANT: hide/show recounts `isVirtualized`; `afterRender` clears stale styles once. `onScroll` stores `scrollLeft` but requests a window render only when range/total width changes (including in-place width edits).
  - DECIDED (#641): Host `ResizeObserver` + own `column-resize`/`column-resize-reset` → `#onGeometryChange`; core RO only requests VIRTUALIZATION. Fresh `#windowSource` measure: range change re-windows/rebuilds header; same range + any per-column width change (not total) → `#window(source)` + `requestAfterRender()` (STYLE pass; PR #675). PinnedColumns re-measures on resize (#676). During resize, rAF polling preserves pointer-captured handles. INVARIANT: re-window drops/re-indexes `_visibleColumns`; cross-frame consumers key by column. Width popover captures field at tap, cancels on detach, resolves `_columns` per use (off-window; QA index 3: `c19`→`c20`). Tests: `integration/column-virtualization-resize.spec.ts`, `resize.spec.ts`.
  - DECIDED (PR #639 r12/#645): `onScroll`/`revealColumn` → `requestColumnWindowRender` → HEADER + `_schedulerRewindow` (cache, window epoch, template), never mergeConfig/processRows/processColumns or `data-change`. Horizontal scroll rAF flushes it before paint; pending COLUMNS subsumes it. Rows retain overlapping cells via `rewindowRow` → grid-render-pipeline.md. No larger default overscan or faux horizontal scroller: preserve native scrolling and the existing DOM bound. Tests: `column-virtualization-recycling.spec.ts`, `e2e/tests/column-virtualization-performance.spec.ts` (200 columns × 1k rows, bidirectional steps through 10 viewports/frame).
- Visibility — OWNS: hidden column set. HOOKS: processColumns. Requires shell (`static dependencies` `{name:'shell',required:true}`; throws TBW020 otherwise).
- DECIDED (#449, SC 2.5.7): panel drag handles double as click triggers (`createDragAlternativeMenu('tbw-visibility-move-menu', …)`, Move up/down/to top/to bottom). Column entries route through `requestColumnMove(field, from, dropIndex)`, which replays the drop handler's math VERBATIM (`dropIndex>from ? dropIndex-1 : dropIndex` → `targetField` in the non-utility list → `findIndex` in FULL order → emit `column-reorder-request`) so click and drag can never diverge; "down" is `from+2` (insert-before index). Group entries reuse `executeGroupDrop` against a neighbour from `currentFragments()` (extracted out of `rebuildToggles`, recomputed per click so a stale panel can't move the wrong block). Owner: `visibility-plugin.ts`. Tests: `visibility-plugin.spec.ts` + `group-drag.spec.ts` › "click-only … move menu (SC 2.5.7)".
- DECIDED (#651): Visibility `searchable:false` by default; matches `header || field` (trimmed, case-insensitive substring). Filter AFTER `currentFragments()` to preserve boundaries; group toggles target matches, Show All stays global, panel moves disabled during search. OWNS: transient instance query, stable input/polite status outside list rebuilds; `afterRender` compares rendered snapshots — INVARIANT: snapshot build stays O(n) (one first-wins field→config `Map` for `canMoveColumn`, no per-column `grid.columns.find`; PR #653). Shell rebuilds the panel on every config merge (see `grid-plugins-shell` TENSION) → cleanup captures a focused search's caret; next render restores it only if focus was dropped (own root focuses nothing; each ancestor root focuses nothing, `<body>`, or the shadow host on the path — browsers may leave that host as `document.activeElement`); `getToolPanel().onClose` (close/collapse, never config-refresh) clears a pending restore so a reopened panel never grabs focus. Tests: `visibility-plugin.spec.ts`, `integration/visibility-search-columns.spec.ts`, docs-e2e `visibility-and-print.spec.ts`.

### GroupingColumns

OWNS: column group structure. HOOKS: processColumns.

- INVARIANT (PR #639 r13): body `group-end` classes (`afterCellRender`) come from `#groupEndsFor(visibleColumns)`, cached on the RENDERED array's identity: the last column of every rendered group except the last. `afterRender`'s freshly merged groups always overwrite it, and `refresh()` drops it (a live `group` edit keeps the same array). A CV re-window rebuilds cells without `processColumns`, so a set written there (or in the old `column-move` precompute, removed) was a stale window's.
- DECIDED (Jul 2026): `#getStableColumnGrouping` is a 3-tier chain `#groupsFromResolvedDefs() ?? #groupsFromActiveGroups() ?? #groupsFromInlineColumns()` then `#sortGroupFieldsByDisplayOrder`. Tier order is load-bearing and MUST use `??` (not `||`) — tier 1 legitimately returns `[]` when every declarative def is filtered out and must short-circuit. Module-level `mergeInlineGroup(map, col)` is the shared inline-`group` upsert; tier 2 folds hidden columns into the SAME Map before `Array.from`.

## Sorting & Filtering

### MultiSort

OWNS: `sortModel[]`, cached sort result. HOOKS: processRows, onHeaderClick. QUERIES: `sort:get-model`, `sort:set-model`. EVENTS: `sort-change`.

- INVARIANT: MultiSort is the AUTHORITATIVE sort source — Tree and GroupingRows must query `sort:get-model` when it is loaded, never keep independent sort state.
- TENSION: caches the sort during a row edit so the edited row doesn't jump. The frozen order takes the INCOMING row objects (`#refreshFrozen`: identity, then ID; no match → re-sort), else a host sync (#1080) or same-length `rows =` mid-edit reverted rows to old objects.
- DECIDED (#521): `processRows`: empty model OR `datasource:sort-mode` `'server'` → return input UNTOUCHED (data source sorted via `getRows({sortModel})`, placeholders keep block positions; a copy made ServerSide see every block load as derived). Else sort ONE own copy (`[...rows]` + `sortRowsInPlace`). WHY: plugin-manager does NOT copy between stages — input may BE consumer `grid.sourceRows`; in-place sort reordered it and `clearSort()` couldn't restore. Tests: `integration/server-side-sorting.spec.ts`, `multi-sort-source-rows.spec.ts`.
- Tree honors `datasource:sort-mode` too (#524) → grid-plugins-hierarchy.md (Tree).

### Filtering

OWNS: `filterModels` Map, cached unique values. HOOKS: processRows, afterRender, onHeaderClick, afterCellRender. EVENTS: `filter-change`. Generated-field filters (`rows:is-generated-field`) skip `processRows`; the generator asks `filter:get-predicate` (#622 → grid-plugin-pivot.md).

- INVARIANT: numeric ops (`greaterThan`/`>=`/`<`/`<=`/`between`) MUST exclude blanks (null/undefined/''/NaN) before coercion (`null >= 0` is true, `Number('') === 0`). Blanks match ONLY the explicit `blank` operator; NaN counts as blank.
- DECIDED (Apr 2026): the number filter panel's Apply clears the filter when both bounds are still data-derived defaults (else `between(dataMin,dataMax)` excludes blank rows).
- DECIDED (#930): Number/date panels expose `between`, `>=`, `<=`, `blank`. With an active filter, unchanged Apply closes only if no control changed; edited bounds replace it, and restoring both bounds to data-derived defaults clears it even when a filter is active. Default bounds with no active filter also mean no filter.
- DECIDED (#856): `filter-change` is synchronous. Local `filteredRowCount` uses `lastInput.rows` or replacement `sourceRows`, then restores cache fields; async handler reports `rows.length`. Pivot generated fields stay post-aggregation. Test: `filtering-edit-cache.spec.ts`.
- DECIDED (#995/#1003): Cascade values use rows filtered by other source-field filters; generated fields stay full-data. No local cascade with custom `filterHandler`/ServerSide server mode. `valuesHandler` receives other filters; `in`/`notIn` retain hidden selections. First Apply without an active set filter: `panelValuesAreCascaded` chooses `in` when narrowed, else `notIn`. Multi-value `filterValue` always uses `notIn`; `in` may retain rows matching unchecked values. Scan pre-filter rows incl. ServerSide-local `lastInput` (#1030). `getFilterPanelValues` returns panel-path values; `getUniqueValues` stays all-data. Refresh on filter/data changes; errors reject. Default `'all'`; no cascade in `processRows`. Tests/docs: Filtering.
- INVARIANT (#762): Dates use local civil days. `toNumeric`/`toUpperBound` share panel thresholds/exact-instant bounds; date-only and `Date`/epoch-ms stay distinct. Tests cover Oslo, New_York and Apia's skipped day.
- DECIDED (Apr 2026): Unique values use `sourceRows` or loaded non-placeholder `grid.rows`; async `valuesHandler` supplies full server data.
- DECIDED (#919): context-menu/header filter panels share `openPanel`; header/cell targets use quick `in`/`notIn`/ranges/blank actions, and actions call `applyFiltersInternal` to honour `filterHandler`.
- INVARIANT (#952): outside `click`/captured `contextmenu` dismisses the header panel; pointer scroll does not. `afterRender` re-anchors rebuilt own-grid header buttons. Test: `integration/filter-panel-dismiss.spec.ts`.
- DECIDED (#520): After `filterHandler` passthrough, server mode returns input; local filtering retains `__loading`.
- INVARIANT (PR #525): `cachedInputRows` alone is insufficient; `attach()` clears it on edit commit/revert and DOM `cell-change`. Test: `integration/filtering-edit-cache.spec.ts`.
- DECIDED (#765/#764): Async handler receives `sourceRows`; `processRows` passes through; uncached. Latest wins; data/filter/detach invalidate; restore supersedes. Restore reruns handler; result replaces rows, clears `aria-busy`. Internal `filter-result-commit` clears Selection without another `filter-change`/ServerSide refetch. `valuesHandler` errors clear/report; counts use `sourceRows`; set/clear preserves A11y. Tests: Filtering.
- DECIDED (#1054): rows changed in place while a request is pending (`cell-change`, `cell-edit-committed`/`-reverted`) replace the response's copies; the handler still owns membership. IDs are captured per source row when the request starts (events carry later/earlier IDs, or one another row now holds), shared IDs are never matched; `sourceRows` objects returned by reference stay; top level only (Tree children: #1083). Like async `sortHandler` (#743), never re-call. RULED OUT: dropping the response (active filter over unfiltered rows); re-running the handler (never settles under live updates; the server may lack the edit). Test: `filtering-edit-cache.spec.ts`.
- INVARIANT (#763): Restore/removal MUST sync `excludedValues` with `filters`; stale `notIn` checkbox state can clear on unchanged Apply. Test: `integration/grid.integration.spec.ts`.
- DECIDED (#766): a changed restore calls `requestRender()` itself (core only restyles when order/visibility/sort are unchanged). A restored filter without a column waits in `awaitingColumn`, inactive (not in `getFilters()`, `filterHandler`, `getRows`); the first `processRows`/`afterRender` that finds the column applies it. Generated fields (Pivot) never wait locally (dormant, #622); with `filterHandler`, which gets every filter, they wait for the column. Discarded by direct filter calls, a new restore of the field, and reset (`onColumnStateOrderApplied(true)`). RULED OUT: dropping it in `applyColumnState` or after a render: "columns are settled" is not decidable (pre-inference #735, same-tick `grid.columns`, late light DOM, Pivot columns without rows). Pivot answers `columns:is-replaced` with a field for source columns it hides. Open: #1105 (removing a column keeps its active filter). Test: `integration/filtering-column-state-restore.spec.ts`.
- DECIDED (Jul 2026, `compileFilter`): blank → set (`Set`/negate) → numeric → text → true. Keep specialized closures; shared comparator variants are slower. File: [filter-model.ts](libs/grid/src/lib/plugins/filtering/filter-model.ts).

## Pinned Rows

### PinnedRows

OWNS: pinned row positions (top/bottom), info bar (counts/panels), aggregation rows. HOOKS: afterRender. READS: `grid.sourceRows` (`totalRows`), `grid.rows` (`filteredRows`), filter plugin `cachedResult` (preferred), selection plugin `selected`.

- INVARIANT: `filteredRows` derives live post-filter count; `buildContext` does not use the `rows` argument.
- INVARIANT: aggregations use `grid.sourceRows`, not filtered/synthetic rows. Filtering changes counts, not totals.
- DECIDED (#255): `slots[]` replaces legacy aggregation/panel fields; `render => PanelSlot`, otherwise `AggregationSlot`; legacy synthesis is byte-compatible. `PanelRender` may return `null`; top/bottom slots use pinned header/footer wrappers.
- INVARIANT: built-in count panels are exported with hardcoded English; i18n consumers provide custom renderers.
- DECIDED (#685): `renderPanelSlot/populateSlotWrapper` reconcile anonymous and reused slots by identity to retain framework DOM and avoid remount loops.
- INVARIANT (#798): aggregation rows are not `.data-grid-row`s, so PinnedColumns never styles them. `applyAggregationPins` runs on `PINNED_OFFSETS_CHANGE`, which MUST fire after EVERY measure, even with unchanged offsets (cells are rebuilt per render). Z-order: label 1 < values 2 < pinned cells 3 < label copy 4. The `aria-hidden` copy is a clip window over the leading pinned EMPTY cells (after any unpinned utility column), with the text sticky inside; it carries `sticky-left` so `clearStickyPositions()` disables it, and is rebuilt per measure. Responsive-collapsed columns count as empty, read from HEADER cells (marked before the event in either plugin order; no `responsive` dependency, which would reorder `features` key handlers). RULED OUT: raising/widening the label (covers scrolling values). Opaque cells of Responsive-hidden columns must collapse → Responsive marks them in its PinnedRows microtask. Tests: `integration/pinned-rows-pinned-columns.spec.ts`, `responsive.spec.ts`; paint order needs a browser.
- TENSION: `afterRender` rebuild does not subscribe to selection-change, so selected count waits for another render. Fix: subscribe and `requestRender()`.

## Export

### Clipboard

OWNS: clipboard buffer. HOOKS: onKeyDown (Ctrl/⌘+C only); paste = native `paste` listener on the host. NO cut (Ctrl+X) — never document it until implemented. DEPENDS: selection (optional).

- DECIDED (#1001): Copy stores WYSIWYG + `{rawRows,fields,copyId}`; HTML embeds ID/data (legacy v1 may omit ID). Valid HTML: ID match → memory (`Date`-safe), else payload. Text: exact text + row-count match → memory, else parse. Handler clones; equal text ≠ origin. Keep [payload codec](libs/grid/src/lib/plugins/clipboard/clipboard-payload.ts) separate from `copy.ts`/`paste.ts` (TDZ).
- DECIDED (Jul 2026, `fillSelection`): default `false`; tile only within bounded selection. `#handleNativePaste` sets `PasteDetail.fillSelection` only with bounds and widens fields; handler iterates them. Never grow grid; skip non-editable cells; `detail.rows` stays source. RULED OUT: pre-tiling `parsed`.
- DECIDED (Jul 2026, paste target): bounds = min/max of all ranges (incl. N single cells/reversed drags); `isMultiCell` iff axis ∈ {range,row} and bounds span >1. No ranges → `anchor ?? {0,0}`; resolve visible-index anchor by field, then walk full visible columns. Bounded paste uses selected rendered columns.
- DECIDED (Jul 2026 + Aug 2026 #453, copy target): bounds from all ranges; blank text/HTML/raw values outside them except explicit `options.columns`/`rowIndices`. Use captured absolute indices (`resolveColumns()` omits hidden/utility columns). No ranges: resolve active field from visible-index anchor or focused `data-field`; never mix index spaces.
- INVARIANT (row copy): row-axis Ctrl-clicks select whole-row ranges; columns aren't selection-derived. `#resolveData` drops uncovered rows in their min/max span.
- DECIDED (Sep 2026 #488, axis not mode): shape decisions use `selectionAxis(sel) = sel.activeAxis ?? (typeof sel.mode === 'string' ? sel.mode : undefined)`, never `sel.mode` alone (array modes break paste bounds/row-copy gaps).
- DECIDED (Jul 2026, header strip): strip `parsed[0]` only when headers are on, data follows, and every cell matches a column's `header || field`; external/partial pastes remain.
- INVARIANT (paste editability): write only cells approved by `getCellEditableResolver` (`rowEditable` + `editable` bool/function), resolved against pre-paste rows. No EditingPlugin → false → no-op.
- DECIDED (Jul 2026, paste routes): rows with resolvable `getRowId` use `grid.updateRows(updates, 'paste')` (dirty/undo/validation/veto); id-less or newly-grown rows use `Object.assign`.
- DECIDED (Jul 2026, per-column `onPaste`): sync only; `false` skips, `{value}` rewrites. Source is `'paste'`; `PasteCellContext.sourceField` is the source field (undefined externally); column defs never cross grids.
- DECIDED (Jul 2026, `paste-rejected`): one event per paste (`'column'` / `'cell'`); editability skips are silent. Custom handlers call `resolveColumnPaste` + `emitPasteRejected`. Parity: three directives + Angular `_intentionallyOmittedEvents`.
- DECIDED (Nov 2025, perf): `parseClipboardText` extracts each cell with one `normalized.slice(cellStart, i)`; `formatDelimitedValue`/`formatCsvValue` dispatch strings before `Date`. Bench: `clipboard.bench.ts` (live `getSelectionAsText` path).
- INVARIANT (text parser): quotes open only at `cellStart`; unquoted embedded quotes stay literal. Normalize input/configured CRLF/CR to LF before matching; parser stays synchronous for native paste.
- DECIDED (Oct 2026, copy text owner): `copy.ts` only holds `copyToClipboard`; `ClipboardPlugin#buildDisplayGrid` builds HTML/plain rows and headers. `formatDelimitedValue` applies `quoteStrings`/`escapeFormulas` only to raw strings; other values and `processCell` output stay verbatim. Headers auto-quote, never escape. Spec: `clipboard.spec.ts > copy text formatting`.

### Export

OWNS: export format/state. Download methods (`exportCsv`/`exportExcel`/`exportJson`) AND data accessors (`export()`/`formatCsv()`/`formatExcel()`/`getResolvedColumns()`) for ExcelJS/server hand-off. `mode: 'raw' | 'formatted'` (default raw).

- INVARIANT (#776): export resolves only real data rows. Restricted exports (`rowIndices` / `onlySelected`) filter synthetic `__isGroupRow` headers and `__loading` placeholders without expanding group membership. Unrestricted exports consume expanded visible descendants in display order and flatten only collapsed `__isGroupRow` headers through `__groupRows`; repeated row references remain repeated occurrences.
- DECIDED (Jul 2026): `buildExcelXml` orchestrates only — `buildStylesXml` (pre-registers dynamic `cellStyle` results so data-cell style IDs exist), `buildColumnWidthsXml`, `buildPluginHeaderRowsXml` (group headers, `span>1` → `ss:MergeAcross="span-1"`), `buildHeaderRowXml`, `buildDataRowsXml` (+ pure `toExcelData(value)` → `{type,displayValue}`). `includeHeaders !== false` gates BOTH header helpers.
- DECIDED (#240): plugins MUST NOT import from `core/internal/rows.ts` at module scope (its module-level `document.createElement('template')` crashes happy-dom-less tests + pollutes plugin bundles) — inline small helpers like `resolveFormat`.
- DECIDED (#240): pre-resolving rows for downstream `buildCsv`/`buildExcelXml` (which re-call `resolveCellValue`) MUST strip `column.valueAccessor` from the passed columns — accessors mis-resolve against a synthetic `Record<string,unknown>` keyed by `field`.
- DECIDED (audit 2026-08-07, CWE-1236): `formatDelimitedValue(value, opts)` in `plugins/shared/data-collection.ts` is the single delimited-text formatter for CSV export + clipboard copy. Prefixes `'` onto **string** values starting with `= + - @ TAB CR`, default ON, opt out via `CsvOptions.escapeFormulas` / `ClipboardConfig.escapeFormulas`. `quoting` is tri-state `'auto'|'always'|'never'`. `formatCsvValue` remains a thin wrapper; clipboard calls it from `#buildDisplayGrid` (see Clipboard). PERF: `buildCsv`/`#buildDisplayGrid` build the options object ONCE outside the loops. Spec: `plugins/shared/data-collection-security.spec.ts`.
- INVARIANT (#866): formatted values are strings, so formatted-mode `exportCsv` escapes in `#buildExportData` via `escapeFormulaText` — every string output EXCEPT a number/bigint/Date raw's formatted text that `processCell` left unchanged AND matches `SIGNED_NUMBER_TEXT_RE` (whole-shape: sign, optional currency, digit-led mantissa, optional scientific exponent with `+`/`-` sign, optional trailing currency/%/≤3-letter code — a `format` fn can return arbitrary row data; a char blacklist let `-$A$1`/`- A1` through) — then calls `buildCsv` with `escapeFormulas:false` and a `processHeader` wrapper that escapes headers. Default-escape, exempt only the safe case (an inverted "raw is string" gate let array formatters, `processCell` output and headers through). `formatCsv(export({mode:'formatted'}))` still escapes type-blind (pure formatter has no raw values). Tests cover negative and positive exponent signs. Keep the numeric regex free of overlapping whitespace quantifiers: the exponent group owns trailing whitespace, while the mantissa owns unexponented whitespace, so rejected 32k-character suffixes stay linear.
- NOTE: `plugins/export/excel.ts` is NOT formula-injectable (writes `ss:Type="String"`); grid-to-grid paste uses the structured `text/html` payload.

### Print

OWNS: print styling, `VirtualState.limitRows`/`parkedRow` while printing; exposes print methods. No shell dependency.

- DECIDED (#864, PR #1056): `maxRows` caps the RENDERED window (`limitRows` + `bypassThreshold = Infinity`), never `_rows`. RULED OUT: slicing `grid.rows` (wrong rows under a sort, clears selection); rendering all and hiding the excess in CSS (50k rows blocked 7–10 s vs ~0.2 s). `limitRows` is bypass-only: no option sets `VirtualState.enabled = false`.
- INVARIANT (#864): the row-mode edit row past the limit is PARKED — spliced out of `_rowPool`, left in the DOM with `data-print-hide` — then re-pooled so `relocateEditRow` slots it back. `limitRows` decides this BEFORE each capped render, by row identity: repairing in `afterRender` misses rows leaving the cap and lets a copy steal the editor's value callback. Siblings move, never the row (focus). `VirtualState.parkedRow` keeps it visible to `findRenderedRowElement`, so Editing can still commit/tear it down. Once its edit closes, the row returns to the pool. Grid mode, and hiding print columns (body rebuild), leave the focused editor to core, which blurs it (#1058 → grid-render-pipeline.md). Tests: `print.spec.ts` › maxRows output.
- GOTCHA: print-hiding a row needs `!important` in `@layer tbw-base` (reversed layer order), or Responsive card mode's `display` wins.
