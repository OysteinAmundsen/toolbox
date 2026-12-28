import { FOCUSABLE_EDITOR_SELECTOR, GridClasses } from '../constants';
import type {
  ColumnInternal,
  ColumnViewRenderer,
  GridHost,
  InternalGrid,
  RowElementInternal,
  TypeDefault,
} from '../types';
import { ariaColIndex } from './aria';
import {
  CELL_CLASS_ERROR,
  FORMAT_ERROR,
  ROW_CLASS_ERROR,
  VIEW_DISPATCH_ERROR,
  VIEW_MOUNT_ERROR,
  warnDiagnostic,
} from './diagnostics';
import { ensureCellVisible } from './keyboard';
import { parkCellLoadingOverlay, removeCellLoadingOverlay, setCellLoadingState, setRowLoadingState } from './loading';
import { RenderPhase } from './render-scheduler';
import { clearRowForRebuild, releasePooledRow } from './row-teardown';
import { isCellEditable, isSyntheticRow } from './row-utils';
import { evalTemplateString, finalCellScrub, setSanitizedHTML } from './sanitize';
import { blurWithin, booleanCellHTML, clearCellFocus, formatDateValue, getRowIndexFromCell } from './utils';
import { resolveCellValue } from './value-accessor';

/** Callback type for plugin row rendering hook */
export type RenderRowHook = (row: any, rowEl: HTMLElement, rowIndex: number) => boolean;

// #region Type Defaults Resolution
/** The framework adapter's app-level type default for `col.type`, if any. */
function adapterTypeDefault<TRow>(grid: InternalGrid<TRow>, col: ColumnInternal<TRow>) {
  return col.type ? grid.__frameworkAdapter?.getTypeDefault?.<TRow>(col.type, grid._hostElement) : undefined;
}

/**
 * Resolves the renderer for a column using the priority chain:
 * 1. Column-level (`column.renderer` / `column.viewRenderer`)
 *    NOTE: typeDefaults from gridConfig are applied to columns at config merge time
 *    (`ConfigManager.#applyTypeDefaultsToColumns()`), so they already appear as `col.renderer`.
 * 2. App-level (framework adapter's `getTypeDefault`, registered dynamically)
 * 3. Returns undefined (caller uses built-in or fallback)
 */
export function resolveRenderer<TRow>(
  grid: InternalGrid<TRow>,
  col: ColumnInternal<TRow>,
): ColumnViewRenderer<TRow, unknown> | undefined {
  return col.renderer || col.viewRenderer || adapterRenderer(adapterTypeDefault(grid, col)) || undefined;
}

/** An adapter type default's renderer; `viewRenderer` is an alias, as on columns. */
function adapterRenderer<TRow>(typeDefault: TypeDefault<TRow> | undefined) {
  return typeDefault?.renderer || typeDefault?.viewRenderer;
}

/**
 * Resolves the format function for a column using the priority chain:
 * 1. Column-level (`column.format`) — typeDefaults are merged in at config time, as above.
 * 2. App-level (framework adapter's `getTypeDefault`)
 * 3. Returns undefined (caller uses built-in or fallback)
 */
export function resolveFormat<TRow>(
  grid: InternalGrid<TRow>,
  col: ColumnInternal<TRow>,
): ((value: unknown, row: TRow) => string) | undefined {
  return (col.format || adapterTypeDefault(grid, col)?.format || undefined) as
    ((value: unknown, row: TRow) => string) | undefined;
}
// #endregion

// #region DOM State Helpers
// `FOCUSABLE_EDITOR_SELECTOR` now lives in `../constants` (a leaf module) to break
// the rows ↔ keyboard cycle; re-exported here for backward-compatible importers.
export { FOCUSABLE_EDITOR_SELECTOR };

/**
 * Check if a row element has any cells in editing mode.
 * This is a DOM-level check used for virtualization recycling.
 */
function hasEditingCells(rowEl: RowElementInternal): boolean {
  return (rowEl.__editingCellCount ?? 0) > 0;
}

/**
 * Clear all editing state from a row element.
 * Called when a row element is recycled for a different data row.
 */
function clearEditingState(rowEl: RowElementInternal): void {
  rowEl.__editingCellCount = 0;
  rowEl.removeAttribute('data-has-editing');
  // Clear editing class from all cells
  const cells = rowEl.querySelectorAll(`.cell.${GridClasses.EDITING}`);
  cells.forEach((cell) => cell.classList.remove(GridClasses.EDITING));
}
// #endregion

// #region Template Cloning System
// Using template cloning is 3-4x faster than document.createElement + setAttribute
// for repetitive element creation because the browser can skip parsing.

/**
 * Cell template for cloning. Pre-configured with static attributes.
 * Dynamic attributes (data-col, data-row, etc.) are set after cloning.
 */
const cellTemplate = document.createElement('template');
cellTemplate.innerHTML = '<div class="cell" role="gridcell" part="cell" aria-selected="false"></div>';

/**
 * Row template for cloning. Pre-configured with static attributes.
 * Dynamic attributes (data-row) and children (cells) are set after cloning.
 */
const rowTemplate = document.createElement('template');
rowTemplate.innerHTML = '<div class="data-grid-row" role="row" part="row"></div>';

/**
 * Create a cell element from template. Significantly faster than createElement + setAttribute.
 */
function createCellFromTemplate(): HTMLDivElement {
  return cellTemplate.content.firstElementChild!.cloneNode(true) as HTMLDivElement;
}

/**
 * Create a row element from template. Significantly faster than createElement + setAttribute.
 */
export function createRowFromTemplate(): HTMLDivElement {
  return rowTemplate.content.firstElementChild!.cloneNode(true) as HTMLDivElement;
}
// #endregion

// #region Row Rendering
/**
 * Invalidate the cell cache (call when rows or columns change).
 */
export function invalidateCellCache(grid: InternalGrid): void {
  grid.__cellsDirty = true;
  grid.__hasSpecialColumns = undefined; // Reset fast-path check
}

/**
 * Remove the classes a previous `rowClass` / `cellClass` invocation applied.
 * The applied set is recorded on the element as `data-dynamic-classes` so we can
 * drop exactly those and leave structural classes (`cell`, `cell-focus`, …) alone.
 */
function clearDynamicClasses(el: HTMLElement): void {
  const prev = el.getAttribute('data-dynamic-classes');
  if (!prev) return;
  const parts = prev.split(' ');
  for (let i = 0; i < parts.length; i++) {
    if (parts[i]) el.classList.remove(parts[i]);
  }
}

/**
 * Apply the result of a `rowClass` / `cellClass` callback and record the applied
 * set so the next render can remove it. Accepts the raw callback return value
 * (space-separated string or array).
 */
function applyDynamicClasses(el: HTMLElement, result: string | string[] | undefined | null): void {
  const classes = typeof result === 'string' ? result.split(/\s+/) : result;
  if (!classes || classes.length === 0) {
    el.removeAttribute('data-dynamic-classes');
    return;
  }
  let applied = '';
  for (let i = 0; i < classes.length; i++) {
    const c = classes[i];
    if (c && typeof c === 'string') {
      el.classList.add(c);
      applied += (applied ? ' ' : '') + c;
    }
  }
  el.setAttribute('data-dynamic-classes', applied);
}

/** Invoke the `afterCellRender` plugin hook for a freshly rendered/patched cell. */
function emitAfterCellRender(
  grid: GridHost,
  rowEl: HTMLElement,
  cell: HTMLElement,
  col: ColumnInternal,
  colIndex: number,
  rowData: any,
  rowIndex: number,
  value: unknown,
): void {
  grid._pluginManager?.afterCellRender({
    row: rowData,
    rowIndex,
    column: col,
    colIndex,
    value,
    cellElement: cell,
    rowElement: rowEl,
  });
}

/**
 * This grid's header rows (`role="row"` children of its `.header`), in DOM order.
 * Scoped to `_headerRowEl`'s parent so a nested grid (detail panel, cell renderer)
 * with its own header rows is never counted. A header taken out of the
 * accessibility tree (`aria-hidden="true"` — the Responsive plugin in card mode,
 * where it is also `display: none`) contributes no rows. `null` when the host has
 * no cached header ref (test mocks).
 *
 * This is a PLUGIN contract, read when `syncHeaderRowCount` runs after plugin
 * `afterRender` hooks — a plugin that hides its header writes the attribute in
 * `afterRender` and the count follows in the same frame. `.header` is internal
 * DOM, not public API: an attribute flipped on it from outside a render is not
 * observed, and the count catches up on the next render.
 */
function ownHeaderRows(grid: GridHost): NodeListOf<Element> | null {
  const header = grid._headerRowEl?.parentElement;
  return header ? header.querySelectorAll(':scope:not([aria-hidden="true"]) > [role="row"]') : null;
}

/**
 * Probe the DOM for the number of header rows above the data rows (1, or 2 when
 * a column-group header row is present). Zero is legitimate: `renderHeader`
 * drops `role="row"` from a header with no columns, so nothing is advertised
 * that a screen reader cannot reach. Hosts without a header ref (test mocks)
 * count as a single header row.
 */
function probeHeaderRowCount(grid: GridHost): number {
  return ownHeaderRows(grid)?.length ?? 1;
}

/**
 * Number of header rows above the data rows, cached on the grid and used to
 * offset `aria-rowindex`. The cache is refreshed by {@link syncHeaderRowCount}
 * after plugin `afterRender` hooks — the only place header structure changes.
 */
function resolveHeaderRowCount(grid: GridHost): number {
  let headerRowCount = grid.__cachedHeaderRowCount;
  if (headerRowCount === undefined) {
    headerRowCount = probeHeaderRowCount(grid);
    grid.__cachedHeaderRowCount = headerRowCount;
  }
  return headerRowCount;
}

/**
 * Re-sync `aria-rowindex` with the header structure after plugins have mutated
 * the header DOM (#583).
 *
 * `GroupingColumnsPlugin.afterRender()` inserts/removes `.header-group-row`
 * AFTER `renderHeader` stamped `.header-row` as row 1 and `renderVisibleRows`
 * stamped the data rows with the then-current header count, so both can be
 * stale by one. This numbers the header rows 1..n in DOM order and, when the
 * count changed, shifts every pooled data row by the delta — in the same frame,
 * without requesting another ROWS render. The per-row `__ariaRowIndex` guard
 * keeps subsequent renders consistent with the shifted values.
 *
 * @returns true when the header row count changed and data rows were re-stamped
 */
export function syncHeaderRowCount(grid: GridHost): boolean {
  const headerRows = ownHeaderRows(grid);
  if (headerRows) {
    for (let i = 0; i < headerRows.length; i++) {
      const index = String(i + 1);
      if (headerRows[i].getAttribute('aria-rowindex') !== index) headerRows[i].setAttribute('aria-rowindex', index);
    }
  }

  const previous = grid.__cachedHeaderRowCount;
  const current = headerRows?.length ?? 1;
  if (previous === current) return false;
  grid.__cachedHeaderRowCount = current;
  if (previous === undefined) return false;

  const delta = current - previous;
  for (const rowEl of grid._rowPool) {
    if (rowEl.__ariaRowIndex === undefined) continue;
    rowEl.__ariaRowIndex += delta;
    rowEl.setAttribute('aria-rowindex', String(rowEl.__ariaRowIndex));
  }
  return true;
}

/**
 * Blur a focused editor whose pooled element is about to be released or to render another row, so that
 * its draft is committed (#1058). Runs before any row is rendered: a row that only changes slots then
 * gets its new editor from the committed value.
 *
 * @returns `true` when a commit handler re-rendered or rebuilt the rows synchronously (`insertRow`,
 *   `setColumnVisible`, `sort`, …), so the calling pass is outdated and must stop. Its caller still
 *   writes geometry and ARIA counts for the old rows, which the pass requested here corrects.
 */
function commitDroppedEditor(grid: GridHost, start: number, needed: number): boolean {
  const editRow = grid._activeEditRows ?? -1;
  if (!grid._isGridEditMode && editRow < 0) return false;
  const renderEpoch = grid.__rowRenderEpoch;
  // Same verdict as `reconcileRow`: an element at the edit row's index keeps its editors.
  const dropped = grid._rowPool.filter(
    (el, i) =>
      hasEditingCells(el) && (i >= needed || (el.__rowDataRef !== grid._rows[start + i] && editRow !== start + i)),
  );
  if (!blurWithin(dropped) || grid.__rowRenderEpoch === renderEpoch) return false;
  grid._requestSchedulerPhase(RenderPhase.VIRTUALIZATION);
  return true;
}

/**
 * Grow / shrink the recyclable row pool to exactly `needed` elements.
 *
 * The live edit row is relocated between the grow and the shrink, so an edit
 * element sitting in a trailing slot is moved into the window instead of being
 * released (#572).
 *
 * Excess elements are released BEFORE detaching so framework adapters (React
 * portals, Vue teleports, Angular EmbeddedViewRefs) can unmount cleanly.
 * Skipping this leaves portals tracked against detached containers, causing
 * `removeChild` crashes on the next commit (#250). The whole shrink is wrapped
 * in `beginBatch` / `endBatch` so adapters can defer per-cell sync commits to a
 * single render at the end (#330).
 *
 * @returns `false` when the render pass must stop, see {@link commitDroppedEditor}
 */
function syncRowPool(grid: GridHost, start: number, needed: number, bodyEl: HTMLElement | null): boolean {
  // Note: click/dblclick handlers are delegated at grid level, so pooled rows
  // need no per-element listeners. Template cloning beats createElement 3-4x.
  while (grid._rowPool.length < needed) {
    grid._rowPool.push(createRowFromTemplate());
  }
  relocateEditRow(grid, start, needed, bodyEl);
  if (commitDroppedEditor(grid, start, needed)) return false;
  if (grid._rowPool.length <= needed) return true;

  const adapter = grid.__frameworkAdapter;
  adapter?.beginBatch?.(grid);
  try {
    for (let i = needed; i < grid._rowPool.length; i++) {
      const el = grid._rowPool[i];
      releasePooledRow(adapter, el);
      if (el.parentNode === bodyEl) el.remove();
    }
    grid._rowPool.length = needed;
  } finally {
    adapter?.endBatch?.(grid);
  }
  return true;
}

/**
 * Clear loading state from a pooled row's cells, releasing adapter-mounted loader
 * content before those cells are reused or discarded.
 *
 * Wrapped in `beginBatch`/`endBatch` like the pool-shrink and rebuild paths: each
 * `unmount` can force a synchronous framework commit, and a scroll render can
 * recycle many loading cells at once (#330).
 */
function releaseLoadingCells(grid: GridHost, rowEl: RowElementInternal, cells: ArrayLike<Element>): void {
  const adapter = grid.__frameworkAdapter;
  adapter?.beginBatch?.(grid);
  try {
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i] as HTMLElement;
      if (cell.classList.contains('tbw-cell-loading')) {
        setCellLoadingState(cell, false, undefined, adapter);
      }
    }
    rowEl.__hasCellLoading = false;
  } finally {
    adapter?.endBatch?.(grid);
  }
}

/** Restore a plugin-owned custom row element (group row, detail row, …) to the default row shape. */
function resetCustomRow(rowEl: RowElementInternal): void {
  if (!rowEl.__isCustomRow) return;
  rowEl.className = 'data-grid-row';
  rowEl.setAttribute('role', 'row');
  rowEl.__isCustomRow = false;
}

/**
 * True when the row's structure looks valid but an `externalView` placeholder has
 * gone missing — the cell must be rebuilt so the placeholder can be re-mounted.
 * Matches cells by their `data-col` attribute (the row may not have been rendered
 * by the default path).
 */
function hasMissingExternalView(rowEl: HTMLElement, columns: ColumnInternal[], colLen: number): boolean {
  for (let c = 0; c < colLen; c++) {
    if (!columns[c].externalView) continue;
    if (!rowEl.querySelector(`.cell[data-col="${c}"] [data-external-view]`)) return true;
  }
  return false;
}

/**
 * Positional variant of {@link hasMissingExternalView} for the patch path, where
 * the cell list is known to be in column order. An open editor replaces the
 * placeholder, so an editing cell is not missing one (#1066) — unless its row
 * stopped being editable in grid mode, where only a rebuild closes the editor.
 */
function hasMissingExternalViewCell(
  grid: GridHost,
  children: HTMLCollection,
  columns: ColumnInternal[],
  len: number,
  rowData: unknown,
): boolean {
  for (let i = 0; i < len; i++) {
    const col = columns[i];
    if (!col.externalView || children[i].querySelector('[data-external-view]')) continue;
    if (!children[i].classList.contains(GridClasses.EDITING)) return true;
    if (grid._isGridEditMode && !isCellEditable(grid.effectiveConfig, col, rowData)) return true;
  }
  return false;
}

/**
 * Bring a pooled row element in sync with `rowData`, choosing between a full
 * rebuild (`renderInlineRow`) and an in-place patch (`fastPatchRow`).
 *
 * Live editors are the complicating factor: a recycled element may still carry
 * editors belonging to a *different* data row, in which case they must be cleared
 * and the row rebuilt. If this IS the actively edited row, `EditingPlugin`'s
 * `onScrollRender()` re-injects editors after this returns.
 */
function reconcileRow(
  grid: GridHost,
  rowEl: RowElementInternal,
  rowData: any,
  rowIndex: number,
  epoch: number | undefined,
  structureValid: boolean,
  dataRefChanged: boolean,
  contentDirty: boolean | undefined,
): void {
  const hasEditing = hasEditingCells(rowEl);
  // In grid edit mode every row carries editors — but only rows that were NOT
  // recycled (same data ref) still own them. A recycled row must rebuild so
  // afterCellRender can re-evaluate per-cell editability for the new row data.
  // In row mode, an element still bound to the same row keeps its editors too:
  // `relocateEditRow` moved it here, and `_activeEditRows` can lag behind when
  // rows were spliced without running processRows (insertRow/removeRow, #572).
  const isActivelyEditedRow =
    (!dataRefChanged && (!!grid._isGridEditMode || (grid._activeEditRows ?? -1) >= 0)) ||
    grid._activeEditRows === rowIndex;

  if (!structureValid || (hasEditing && !isActivelyEditedRow)) {
    const windowOnly = epoch !== undefined && grid.__windowEpoch === epoch && !dataRefChanged && !rowEl.__isCustomRow;
    if ((hasEditing && isActivelyEditedRow) || windowOnly) {
      // Re-key editors/window cells instead of patching by position. An outgoing editor may
      // commit on blur, so its row must still patch non-editing cells and derived values.
      rewindowRow(grid, rowEl, rowData, rowIndex, windowOnly && !contentDirty && !hasEditing);
    } else {
      resetCustomRow(rowEl);
      if (hasEditing) clearEditingState(rowEl);
      renderInlineRow(grid, rowEl, rowData, rowIndex);
    }
    rowEl.__epoch = epoch;
    rowEl.__rowDataRef = rowData;
    return;
  }

  fastPatchRow(grid, rowEl, rowData, rowIndex);
  if (dataRefChanged) rowEl.__rowDataRef = rowData;
}

/**
 * Move the pooled element holding the live row-mode editors to the slot its row
 * renders at now (#572). The pool is positional (`_rowPool[i]` ↔ `_rows[start + i]`),
 * so when the edit row changes index (reorder, insert/remove above it, scroll) its
 * editors — and the user's uncommitted draft — would otherwise be cleared and
 * re-injected from the committed row data.
 *
 * The neighbours are moved in the DOM, never the edit element: detaching it would
 * blur a focused editor. Keyed on the element's row reference rather than
 * `_activeEditRows`, which lags on paths that skip processRows. Also moves the
 * grid's focus row along with the editor, even when the pool slot is unchanged.
 */
function relocateEditRow(grid: GridHost, start: number, needed: number, bodyEl: HTMLElement | null): void {
  if (grid._isGridEditMode || (grid._activeEditRows ?? -1) < 0 || !bodyEl) return;
  const pool = grid._rowPool;
  const rows = grid._rows;
  // Scan the whole pool: a shrinking window leaves the edit element in a trailing slot.
  let from = 0;
  while (from < pool.length && !hasEditingCells(pool[from])) from++;
  if (from === pool.length) return;
  const editEl = pool[from];
  const ref = editEl.__rowDataRef;
  if (editEl.parentNode !== bodyEl) return;
  let to = 0;
  while (to < needed && rows[start + to] !== ref) to++;
  // Row left the window (or the data): normal recycling clears the editors.
  if (to === needed) return;

  // The focus cursor follows the editor that holds DOM focus — moved BEFORE the
  // cells are patched, so `cell-focus`/`aria-selected` land on the right row. Its
  // cells still carry the index it was last rendered at. Runs even when the slot
  // is unchanged: the row index and the window start can shift by the same offset.
  if (grid._focusRow === Number(editEl.firstElementChild?.getAttribute('data-row'))) grid._focusRow = start + to;
  if (from === to) return;

  pool.splice(from, 1);
  pool.splice(to, 0, editEl);
  if (from < to) {
    for (let i = from; i < to; i++) bodyEl.insertBefore(pool[i], editEl);
  } else {
    const next = editEl.nextSibling;
    for (let i = to + 1; i <= from; i++) bodyEl.insertBefore(pool[i], next);
  }
}

/** Toggle the `changed` class from EditingPlugin's dirty-row id set. */
function applyChangedClass(grid: GridHost, rowEl: HTMLElement, rowData: any): void {
  let isChanged = false;
  const changedRowIdSet = grid._changedRowIdSet;
  if (changedRowIdSet && changedRowIdSet.size > 0) {
    try {
      const rowId = grid.getRowId?.(rowData);
      if (rowId) isChanged = changedRowIdSet.has(rowId);
    } catch {
      // Row has no ID - not tracked as changed
    }
  }
  if (isChanged !== rowEl.classList.contains('changed')) {
    rowEl.classList.toggle('changed', isChanged);
  }
}

/** Apply the configured `rowClass` callback, replacing any classes it added last render. */
function applyRowClass(grid: GridHost, rowEl: HTMLElement, rowData: any): void {
  const rowClassFn = grid.effectiveConfig?.rowClass;
  if (!rowClassFn) return;
  clearDynamicClasses(rowEl);
  try {
    applyDynamicClasses(rowEl, rowClassFn(rowData));
  } catch (e) {
    warnDiagnostic(ROW_CLASS_ERROR, `rowClass callback error: ${e}`, grid.id);
    rowEl.removeAttribute('data-dynamic-classes');
  }
}

type RowHeightFn = (row: unknown, index: number) => number | undefined;

/** The consumer's per-row height callback, when variable heights are active. */
function variableRowHeightFn(grid: GridHost): RowHeightFn | null {
  const rowHeight = grid.effectiveConfig?.rowHeight;
  return grid._virtualization?.variableHeights && typeof rowHeight === 'function' ? (rowHeight as RowHeightFn) : null;
}

/** Row-level state of a default-rendered row, applied once its cells are up to date. */
function finishDataRow(
  grid: GridHost,
  rowEl: RowElementInternal,
  rowData: unknown,
  rowIndex: number,
  varHeightFn: RowHeightFn | null,
  hasRowHook: boolean,
): void {
  applyChangedClass(grid, rowEl, rowData);
  applyRowClass(grid, rowEl, rowData);

  // Apply per-row variable height via --tbw-row-height CSS custom property.
  // Cells bind to this variable (min-height: var(--tbw-row-height)), so setting
  // it on the row element makes both the row and its cells respect the override.
  // The `measureRowHeight` guard in virtualization-manager.ts prevents this from corrupting s.rowHeight.
  // Plugin-synthesized rows skip the consumer callback and use plugin, measured, or default height.
  if (varHeightFn) {
    const h = isSyntheticRow(rowData) ? undefined : varHeightFn(rowData, rowIndex);
    if (h !== undefined && h > 0) {
      const override = `${h}px`;
      rowEl.style.setProperty('--tbw-row-height', override);
      rowEl.__rowHeightOverride = override;
    } else {
      rowEl.style.removeProperty('--tbw-row-height');
      rowEl.__rowHeightOverride = undefined;
    }
  }

  // Call row-level plugin hook if any plugin registered it
  if (hasRowHook) grid._pluginManager?.afterRowRender({ row: rowData, rowIndex, rowElement: rowEl });
}

/**
 * Render `_rows[rowIndex]` into a new element that is not part of the row pool, for a plugin that
 * shows a row outside the render window. Skips `afterCellRender`: it binds live state to the cell
 * (Editing mounts editors). The caller releases adapter views when it discards the element.
 */
export function renderDetachedRow(grid: GridHost, rowIndex: number): HTMLElement {
  const rowData = grid._rows[rowIndex];
  const rowEl: RowElementInternal = createRowFromTemplate();
  if (!grid._pluginManager?.renderRow(rowData, rowEl, rowIndex)) {
    renderInlineRow(grid, rowEl, rowData, rowIndex, false);
    finishDataRow(grid, rowEl, rowData, rowIndex, variableRowHeightFn(grid), true);
  } else if (!isSyntheticRow(rowData)) {
    applyRowClass(grid, rowEl, rowData);
    // Pooled cards get their row state from plugins' `afterRender`, which never visits this element.
    grid._pluginManager.afterRowRender({ row: rowData, rowIndex, rowElement: rowEl });
  }
  return rowEl;
}

/**
 * Render / patch the visible window of rows [start, end) using a recyclable DOM pool.
 * Newly required row elements are created and appended; excess are detached.
 * Uses an epoch counter to force full row rebuilds when structural changes (like columns) occur.
 * @param renderRowHook - Optional callback that plugins can use to render custom rows (e.g., group rows).
 *                        If it returns true, default rendering is skipped for that row.
 */
export function renderVisibleRows(
  grid: GridHost,
  start: number,
  end: number,
  epoch?: number,
  renderRowHook?: RenderRowHook,
): void {
  const contentDirty = grid.__cellsDirty;
  grid.__cellsDirty = false;
  const needed = Math.max(0, end - start);
  const bodyEl = grid._bodyEl;
  const columns = grid._visibleColumns;
  const colLen = columns.length;
  const headerRowCount = resolveHeaderRowCount(grid);

  // One outer batch spans pool reconciliation AND the render pass: a shrink releases rows whose
  // adapter-cached content (e.g. Angular card components) may be re-mounted into a surviving row
  // below, so deferred teardown must not flush until the final window is mounted.
  const adapter = grid.__frameworkAdapter;
  adapter?.beginBatch?.(grid);
  try {
    if (!syncRowPool(grid, start, needed, bodyEl)) return;

    // Check if any plugin has a renderRow hook (cache this)
    const hasRenderRowPlugins = renderRowHook && grid.__hasRenderRowPlugins !== false;

    // Check if any plugin wants row-level hooks (avoid overhead when not needed)
    const hasRowHook = grid._pluginManager?.hasAfterRowRenderHook() ?? false;

    // Plugin-rendered rows need rowClass re-applied after the hook, so hoist the check.
    const hasRowClass = !!grid.effectiveConfig?.rowClass;

    // Cache variable-height function for per-row CSS variable override
    const varHeightFn = variableRowHeightFn(grid);

    for (let i = 0; i < needed; i++) {
      const rowIndex = start + i;
      const rowData = grid._rows[rowIndex];
      const rowEl = grid._rowPool[i] as RowElementInternal;
      if (!varHeightFn && rowEl.__rowHeightOverride) {
        if (rowEl.style.getPropertyValue('--tbw-row-height') === rowEl.__rowHeightOverride) {
          rowEl.style.removeProperty('--tbw-row-height');
        }
        rowEl.__rowHeightOverride = undefined;
      }

      // aria-rowindex is 1-based and accounts for header rows. Pooled rows keep the
      // same index across most renders (only scrolling shifts them), so guard the
      // write — an unconditional `setAttribute` costs a string allocation plus an
      // attribute mutation per row per frame.
      const ariaRowIndex = rowIndex + headerRowCount + 1;
      if (rowEl.__ariaRowIndex !== ariaRowIndex) {
        rowEl.__ariaRowIndex = ariaRowIndex;
        rowEl.setAttribute('aria-rowindex', String(ariaRowIndex));
      }

      // Let plugins handle custom row rendering (e.g., group rows)
      const dataRefChanged = rowEl.__rowDataRef !== rowData;
      if (dataRefChanged && rowEl.__hasCellLoading) {
        releaseLoadingCells(grid, rowEl, rowEl.children);
      }

      if (hasRenderRowPlugins) {
        // Custom renderers wipe the row via replaceChildren(), so a cell holding an
        // adapter-mounted loader has to be released first — even when the row object is
        // unchanged (e.g. toggling ResponsivePlugin's card layout). The hook may still
        // decline the row, so snapshot the cells now and only release once it claims it.
        if (rowEl.__rowHeightOverride && isSyntheticRow(rowData)) {
          if (rowEl.style.getPropertyValue('--tbw-row-height') === rowEl.__rowHeightOverride) {
            rowEl.style.removeProperty('--tbw-row-height');
          }
          rowEl.__rowHeightOverride = undefined;
        }
        const loadingCells = rowEl.__hasCellLoading ? Array.from(rowEl.children) : undefined;
        const wasBusy = rowEl.hasAttribute('aria-busy');
        // A recycled element can still carry the previous row's loading state (a
        // placeholder's spinner + aria-busy). Custom renderers replace children and
        // classes but don't own it; grid.setRowLoading() state is re-applied after render.
        if (dataRefChanged && wasBusy) setRowLoadingState(rowEl, false, undefined, grid.__frameworkAdapter);
        // An active `setRowLoading()` overlay is wiped by the same replaceChildren(); the
        // post-pass replay mounts a fresh one, so the wiped loader must be unmounted.
        const rowLoader =
          wasBusy && rowEl.hasAttribute('aria-busy')
            ? rowEl.querySelector<HTMLElement>(':scope > .tbw-row-loading-overlay')
            : null;
        if (renderRowHook!(rowData, rowEl, rowIndex)) {
          if (loadingCells) releaseLoadingCells(grid, rowEl, loadingCells);
          if (rowLoader && rowLoader.parentNode !== rowEl) grid.__frameworkAdapter?.unmount?.(rowLoader);
          rowEl.__epoch = epoch;
          rowEl.__rowDataRef = rowData;
          // Custom renderers assign `className` wholesale (responsive cards, pivot rows), so
          // rowClass has to run AFTER the hook — it would otherwise be wiped, or never applied.
          if (hasRowClass && !isSyntheticRow(rowData)) applyRowClass(grid, rowEl, rowData);
          if (rowEl.parentNode !== bodyEl) bodyEl.appendChild(rowEl);
          continue;
        }
      }

      let cellCount = rowEl.children.length;
      // Loading overlay is a non-cell child appended at the end — exclude from cell count
      // to avoid false structure-invalid detection that causes unnecessary full rebuilds.
      if (cellCount > colLen && rowEl.lastElementChild?.classList.contains('tbw-row-loading-overlay')) {
        cellCount--;
      }

      // A plugin-rendered custom row (group header, loading placeholder) has foreign
      // cell structure even when its cell count happens to match (single-column grids).
      let structureValid = rowEl.__epoch === epoch && cellCount === colLen && !rowEl.__isCustomRow;
      // A valid-looking structure can still have lost an external-view placeholder
      // when the element was recycled for a different row.
      if (structureValid && dataRefChanged && hasMissingExternalView(rowEl, columns, colLen)) {
        structureValid = false;
      }

      reconcileRow(grid, rowEl, rowData, rowIndex, epoch, structureValid, dataRefChanged, contentDirty);

      finishDataRow(grid, rowEl, rowData, rowIndex, varHeightFn, hasRowHook);

      if (rowEl.parentNode !== bodyEl) bodyEl.appendChild(rowEl);
    }
  } finally {
    adapter?.endBatch?.(grid);
  }
}
// #endregion

// #region Row Patching
/**
 * True when at least one visible column needs the full render path (custom
 * renderer, template, external view, formatter, cell class, or a `date`/`boolean`
 * built-in). Cached on the grid — `invalidateCellCache()` resets it.
 *
 * NOTE: typeDefaults are applied to columns at config merge time by
 * `ConfigManager.#applyTypeDefaultsToColumns()`, so a matching typeDefault already
 * shows up as `col.renderer`/`col.format`. Only adapter-level defaults need a lookup.
 */
function hasSpecialColumns(grid: GridHost, columns: ColumnInternal[], colsLen: number): boolean {
  const cached = grid.__hasSpecialColumns;
  if (cached !== undefined) return cached;

  let special = false;
  for (let i = 0; i < colsLen; i++) {
    const col = columns[i];
    // Adapter-level type defaults (framework adapters); cached per grid, so the eager lookup is cheap.
    const typeDefault = adapterTypeDefault(grid, col);
    if (
      col.__viewTemplate ||
      col.__compiledView ||
      col.renderer ||
      col.viewRenderer ||
      col.externalView ||
      col.format ||
      col.cellClass ||
      col.type === 'date' ||
      col.type === 'boolean' ||
      adapterRenderer(typeDefault) ||
      typeDefault?.format
    ) {
      special = true;
      break;
    }
  }
  grid.__hasSpecialColumns = special;
  return special;
}

/**
 * Sync a cell's focus ring. Must be data-driven (from `_focusRow`/`_focusCol`),
 * never derived from the DOM element, because pooled elements are recycled.
 */
function patchCellFocus(cell: HTMLElement, shouldHaveFocus: boolean): void {
  const hasFocus = cell.classList.contains('cell-focus');
  if (shouldHaveFocus === hasFocus) return;
  cell.classList.toggle('cell-focus', shouldHaveFocus);
  cell.setAttribute('aria-selected', String(shouldHaveFocus));
}

/** Apply the column's `cellClass` callback, replacing any classes it added last render. */
function applyCellClass(grid: GridHost, cell: HTMLElement, col: ColumnInternal, rowData: any, rowIndex: number): void {
  const cellClassFn = col.cellClass;
  if (!cellClassFn) return;
  clearDynamicClasses(cell);
  try {
    const value = resolveCellValue(rowData, col, rowIndex);
    applyDynamicClasses(cell, cellClassFn(value, rowData, col));
  } catch (e) {
    warnDiagnostic(CELL_CLASS_ERROR, `cellClass callback error for column '${col.field}': ${e}`, grid.id);
    cell.removeAttribute('data-dynamic-classes');
  }
}

/**
 * Ultra-fast patch loop for grids with no special columns — plain `textContent`
 * assignment with no renderer/format/template resolution at all.
 */
function patchPlainCells(
  grid: GridHost,
  rowEl: HTMLElement,
  children: HTMLCollection,
  columns: ColumnInternal[],
  minLen: number,
  rowData: any,
  rowIndex: number,
  rowIndexStr: string,
  hasCellHook: boolean,
): void {
  const focusRow = grid._focusRow;
  const focusCol = grid._focusCol;
  const hasLoaders = (rowEl as RowElementInternal).__hasCellLoading === true;

  for (let i = 0; i < minLen; i++) {
    const cell = children[i] as HTMLElement;

    // Update data-row for click handling — editing cells too: a relocated edit
    // row (#572) must report its new index, or a click restarts the edit elsewhere.
    if (cell.getAttribute('data-row') !== rowIndexStr) {
      cell.setAttribute('data-row', rowIndexStr);
    }

    // Skip cells in edit mode - they have editors that must be preserved
    if (cell.classList.contains(GridClasses.EDITING)) continue;

    // Same row object: an active loader is kept, not remounted.
    const loader = hasLoaders ? parkCellLoadingOverlay(cell) : null;
    // Release editor views if cell has element children (indicating prior editor/renderer DOM).
    // Plain text cells (textContent-only) have no element children, so this is a fast O(1) skip.
    if (cell.firstElementChild) grid.__frameworkAdapter?.releaseCell?.(cell);

    const col = columns[i];
    const value = resolveCellValue(rowData, col, rowIndex);
    cell.textContent = String(value ?? '');
    if (loader) cell.appendChild(loader);
    // aria-selected only valid for gridcell, not checkbox (but this path has no special cols)
    patchCellFocus(cell, focusRow === rowIndex && focusCol === i);

    if (hasCellHook) emitAfterCellRender(grid, rowEl, cell, col, i, rowData, rowIndex, value);
  }
}

/** Matches template source that tries to reach the prototype/proxy machinery. */
const UNSAFE_TEMPLATE_RE = /Reflect\.|\bProxy\b|ownKeys\(/;

/**
 * Evaluate a column's view template — the compiled `__compiledView` first, then the
 * inline light-DOM `__viewTemplate` — shared by the build and patch paths so both
 * keep the same template precedence and blocking rules.
 *
 * @returns the template HTML; `null` when the sanitizer's static analysis (compiled)
 * or {@link UNSAFE_TEMPLATE_RE} (inline) rejected it; `undefined` when `col` has no template.
 */
function viewTemplateHtml(
  col: ColumnInternal,
  rowData: Record<string, unknown> | null,
  value: unknown,
): string | null | undefined {
  const compiled = col.__compiledView;
  if (compiled) {
    const output = compiled({ row: rowData, value, field: col.field, column: col });
    return compiled.__blocked ? null : output;
  }
  const tpl = col.__viewTemplate;
  if (tpl) {
    const rawTpl = tpl.innerHTML;
    return UNSAFE_TEMPLATE_RE.test(rawTpl) ? null : evalTemplateString(rawTpl, { row: rowData, value });
  }
  return undefined;
}

/**
 * Write the output of a compiled or inline view template into the cell.
 *
 * `html` is `null` when the template was rejected by the sanitizer's static
 * analysis (compiled templates) or by {@link UNSAFE_TEMPLATE_RE} (inline
 * templates); the cell is then blanked rather than rendered.
 */
function applyTemplateOutput(grid: GridHost, cell: HTMLElement, html: string | null): void {
  if (html === null) {
    cell.textContent = '';
    return;
  }
  // Release any framework views before replacing innerHTML
  if (cell.firstElementChild) grid.__frameworkAdapter?.releaseCell?.(cell);
  setSanitizedHTML(cell, html);
  finalCellScrub(cell);
}

/**
 * Write a plain (non-rendered, non-templated) value into the cell using the
 * format priority chain: `column.format` → `typeDefaults` → adapter → built-in
 * type formatting.
 */
function applyFormattedValue(grid: GridHost, cell: HTMLElement, col: ColumnInternal, rowData: any, value: unknown) {
  // Release editor views if cell has element children (indicating prior editor/renderer DOM).
  // Plain text cells (textContent-only) have no element children, so this is a fast O(1) skip.
  if (cell.firstElementChild) grid.__frameworkAdapter?.releaseCell?.(cell);

  const formatFn = resolveFormat(grid, col);
  if (formatFn) {
    let displayStr: string;
    try {
      const formatted = formatFn(value, rowData);
      displayStr = String(formatted ?? '');
    } catch (e) {
      // Log format errors as warnings (user configuration issue)
      warnDiagnostic(FORMAT_ERROR, `Format error in column '${col.field}': ${e}`, grid.id);
      displayStr = String(value ?? '');
    }
    cell.textContent = displayStr;
  } else renderPlainValue(cell, col, value, false);
}

/**
 * Re-render a single cell's content on the standard (special-column) patch path.
 * Dispatches over the renderer → compiled template → inline template → external
 * view → formatted/plain value priority chain, then fires `afterCellRender` once
 * for whichever branch produced the content.
 *
 * Parameters are kept flat rather than bundled into a context object: this runs
 * once per cell on the patch path, so an options object would allocate per cell.
 */
function patchCellContent(
  grid: GridHost,
  rowEl: HTMLElement,
  cell: HTMLElement,
  col: ColumnInternal,
  colIndex: number,
  rowData: any,
  rowIndex: number,
  hasCellHook: boolean,
): void {
  // Renderer priority chain: column → typeDefaults → adapter → built-in.
  const cellRenderer = resolveRenderer(grid, col);
  // External views manage their own state; do not evaluate accessors or disturb their loaders.
  if (col.externalView && !cellRenderer && !col.__compiledView && !col.__viewTemplate) return;
  const value = resolveCellValue(rowData, col, rowIndex);
  // Same row object: an active loader is kept, not remounted. The row breadcrumb
  // skips the per-cell DOM query for rows that never showed a cell loader.
  const loader = (rowEl as RowElementInternal).__hasCellLoading ? parkCellLoadingOverlay(cell) : null;

  if (cellRenderer) {
    // Must re-invoke to get updated content.
    renderViaRenderer(grid, cell, col, cellRenderer, value, rowData, true);
  } else {
    // Compiled / inline view template — re-evaluate with current row data.
    const html = viewTemplateHtml(col, rowData, value);
    if (html !== undefined) applyTemplateOutput(grid, cell, html);
    else applyFormattedValue(grid, cell, col, rowData, value);
  }
  if (loader) cell.appendChild(loader);

  if (hasCellHook) emitAfterCellRender(grid, rowEl, cell, col, colIndex, rowData, rowIndex, value);
}

/**
 * Fast patch path for an already-rendered row: updates plain text cells whose data changed
 * while skipping cells with external views, templates, or active editors.
 *
 * Optimized for scroll performance - avoids querySelectorAll in favor of children access.
 */
function fastPatchRow(grid: GridHost, rowEl: HTMLElement, rowData: any, rowIndex: number): void {
  const children = rowEl.children;
  const columns = grid._visibleColumns;
  const colsLen = columns.length;
  const childLen = children.length;
  const minLen = colsLen < childLen ? colsLen : childLen;
  const rowIndexStr = String(rowIndex);

  // Check if any plugin wants cell-level hooks (avoid overhead when not needed)
  const hasCellHook = grid._pluginManager?.hasAfterCellRenderHook() ?? false;

  if (!hasSpecialColumns(grid, columns, colsLen)) {
    patchPlainCells(grid, rowEl, children, columns, minLen, rowData, rowIndex, rowIndexStr, hasCellHook);
    return;
  }

  // A missing external-view placeholder means the row must be rebuilt wholesale.
  if (hasMissingExternalViewCell(grid, children, columns, minLen, rowData)) {
    renderInlineRow(grid, rowEl, rowData, rowIndex);
    return;
  }

  const focusRow = grid._focusRow;
  const focusCol = grid._focusCol;

  for (let i = 0; i < minLen; i++) {
    const col = columns[i];
    const cell = children[i] as HTMLElement;

    // Update data-row for click handling
    if (cell.getAttribute('data-row') !== rowIndexStr) {
      cell.setAttribute('data-row', rowIndexStr);
    }

    // Check editing state once — reused for the focus guard and the content skip below.
    const isEditing = cell.classList.contains(GridClasses.EDITING);

    // Skip focus sync for editing cells — their focus state is managed by the
    // navigation system (ensureCellVisible), not the render pipeline. Toggling
    // here would fire MutationObservers (e.g., overlay editors) causing
    // premature overlay teardown during re-renders triggered by resize.
    if (!isEditing) patchCellFocus(cell, focusRow === rowIndex && focusCol === i);

    applyCellClass(grid, cell, col, rowData, rowIndex);

    // Skip content update for cells in edit mode — the editor owns the DOM.
    if (isEditing) continue;

    patchCellContent(grid, rowEl, cell, col, i, rowData, rowIndex, hasCellHook);
  }
}
// #endregion

// #region Cell Rendering
/** Clone the cell template and stamp the per-cell identity attributes. */
function buildCellElement(grid: GridHost, col: ColumnInternal, colIndex: number, rowIndex: number): HTMLDivElement {
  // Template cloning is 3-4x faster than createElement + setAttribute.
  const cell = createCellFromTemplate();
  // role/class/part are already set in the template; only dynamic attrs here.
  cell.setAttribute('aria-colindex', ariaColIndex(grid, colIndex));
  cell.setAttribute('data-col', String(colIndex));
  cell.setAttribute('data-row', String(rowIndex));
  cell.setAttribute('data-field', col.field); // Field name for column identification
  cell.setAttribute('data-header', col.header ?? col.field); // Header text for responsive CSS
  if (col.type) cell.setAttribute('data-type', col.type);
  return cell;
}

/** Render via a column/type/adapter view renderer. Returns true if innerHTML was used. */
function renderViaRenderer(
  grid: GridHost,
  cell: HTMLElement,
  col: ColumnInternal,
  viewRenderer: ColumnViewRenderer<any>,
  value: unknown,
  rowData: any,
  replacing?: boolean,
): boolean {
  // Pass cellEl for framework adapters that want to cache per-cell
  const produced = viewRenderer({
    row: rowData,
    value,
    field: col.field,
    column: col,
    grid: grid as any,
    cellEl: cell,
  });
  const adapter = replacing ? grid.__frameworkAdapter : undefined;
  if (typeof produced === 'string') {
    adapter?.releaseCell?.(cell);
    // Sanitize HTML from viewRenderer to prevent XSS from user-controlled data
    setSanitizedHTML(cell, produced);
    return true;
  }
  if (produced instanceof Node) {
    // Skip when the container is already a child of the cell — the framework
    // adapter reused it and has re-rendered in place.
    if (produced.parentElement !== cell) {
      adapter?.releaseCell?.(cell);
      cell.replaceChildren(produced);
    }
  } else if (produced == null) {
    adapter?.releaseCell?.(cell);
    // Renderer returned null/undefined - show raw value
    cell.textContent = String(value ?? '');
  }
  // If produced is truthy but not a string or Node (e.g., framework placeholder),
  // don't modify the cell - the framework adapter handles rendering.
  return false;
}

/** Insert an external-view placeholder and mount it (directly or via event). */
function mountExternalView(grid: GridHost, cell: HTMLElement, col: ColumnInternal, value: unknown, rowData: any): void {
  const spec = col.externalView!;
  const placeholder = document.createElement('div');
  placeholder.setAttribute('data-external-view', '');
  placeholder.setAttribute('data-field', col.field);
  cell.appendChild(placeholder);
  const context = { row: rowData, value, field: col.field, column: col, grid: grid as any };

  if (spec.mount) {
    try {
      spec.mount({ placeholder, context, spec });
    } catch (e) {
      // Log mount errors as warnings (user configuration issue)
      warnDiagnostic(VIEW_MOUNT_ERROR, `External view mount error for column '${col.field}': ${e}`, grid.id);
    }
  } else {
    queueMicrotask(() => {
      try {
        grid.dispatchEvent(
          new CustomEvent('mount-external-view', {
            bubbles: true,
            composed: true,
            detail: { placeholder, spec, context },
          }),
        );
      } catch (e) {
        // Log dispatch errors as warnings
        warnDiagnostic(
          VIEW_DISPATCH_ERROR,
          `External view event dispatch error for column '${col.field}': ${e}`,
          grid.id,
        );
      }
    });
  }
  placeholder.setAttribute('data-mounted', '');
}

/** Plain value rendering — no renderer/template configured. */
function renderPlainValue(cell: HTMLElement, col: ColumnInternal, value: unknown, formatted: boolean): void {
  // A formatted value is already a display string; use it verbatim.
  if (!formatted && col.type === 'date') {
    cell.textContent = formatDateValue(value);
  } else if (!formatted && col.type === 'boolean') {
    // Wrap checkbox in span to satisfy ARIA: gridcell can contain checkbox
    cell.innerHTML = booleanCellHTML(!!value);
  } else {
    cell.textContent = String(value ?? '');
  }
}

/**
 * Fill a freshly built cell with content. Precedence: view renderer → external
 * view → compiled template → light-DOM template → plain value.
 * Returns true when `innerHTML` was used and the cell needs scrubbing.
 */
function renderCellContent(
  grid: GridHost,
  cell: HTMLElement,
  col: ColumnInternal,
  value: unknown,
  rowData: any,
  formatted: boolean,
): boolean {
  // Resolve renderer using priority chain: column → typeDefaults → adapter → built-in
  const viewRenderer = resolveRenderer(grid, col);
  if (viewRenderer) return renderViaRenderer(grid, cell, col, viewRenderer, value, rowData);

  if (col.externalView) {
    mountExternalView(grid, cell, col, value, rowData);
    return false;
  }

  const html = viewTemplateHtml(col, rowData, value);
  if (html === null) {
    // Blocked template: forcefully clear any residual whitespace text nodes for deterministic emptiness.
    cell.textContent = '';
    cell.setAttribute('data-blocked-template', '');
    return false;
  }
  if (html !== undefined) {
    // Sanitize template output to prevent XSS
    setSanitizedHTML(cell, html);
    return true;
  }

  renderPlainValue(cell, col, value, formatted);
  return false;
}

/** Post-render scrub for cells whose content came from `innerHTML`. */
function scrubRenderedCell(cell: HTMLElement, needsSanitization: boolean): void {
  // Only run expensive sanitization when we used innerHTML with user content
  if (needsSanitization) {
    finalCellScrub(cell);
    // Defensive: if forbidden tokens leaked via async or framework hydration, scrub again.
    const textContent = cell.textContent || '';
    if (/Proxy|Reflect\.ownKeys/.test(textContent)) {
      cell.textContent = textContent.replace(/Proxy|Reflect\.ownKeys/g, '').trim();
      if (/Proxy|Reflect\.ownKeys/.test(cell.textContent || '')) cell.textContent = '';
    }
  }
  // If anything at all remains (e.g. 'function () { [native code] }'), blank it.
  if (cell.hasAttribute('data-blocked-template') && (cell.textContent || '').trim().length) {
    cell.textContent = '';
  }
}

/**
 * Mark keyboard-navigable cells. Event handlers are wired by delegation in
 * `setupCellEventDelegation()`, so only tabindex is set here.
 */
function applyCellTabIndex(cell: HTMLElement, _col: ColumnInternal, _rowData: any): void {
  cell.tabIndex = -1;
}

/**
 * Full reconstruction of a row's set of cells including templated, external view, and formatted content.
 * Attaches event handlers for editing and accessibility per cell.
 */
export function renderInlineRow(
  grid: GridHost,
  rowEl: HTMLElement,
  rowData: any,
  rowIndex: number,
  // Check if any plugin wants cell-level hooks (avoid overhead when not needed)
  hasCellHook = grid._pluginManager?.hasAfterCellRenderHook() ?? false,
): void {
  clearRowForRebuild(grid, rowEl);

  // Pre-cache values used in the loop
  const columns = grid._visibleColumns;
  const colsLen = columns.length;

  // Use DocumentFragment for batch DOM insertion
  const fragment = document.createDocumentFragment();

  for (let colIndex = 0; colIndex < colsLen; colIndex++) {
    fragment.appendChild(renderCell(grid, rowEl, columns[colIndex], colIndex, rowData, rowIndex, hasCellHook));
  }

  // Single DOM operation to append all cells
  rowEl.appendChild(fragment);
}

/** Build and fill one cell of `rowEl` (not yet inserted), including focus state and plugin hooks. */
function renderCell(
  grid: GridHost,
  rowEl: HTMLElement,
  col: ColumnInternal,
  colIndex: number,
  rowData: unknown,
  rowIndex: number,
  hasCellHook: boolean,
): HTMLDivElement {
  const cell = buildCellElement(grid, col, colIndex, rowIndex);

  let value = resolveCellValue(rowData, col, rowIndex);
  // Resolve format using priority chain: column → typeDefaults → adapter
  const formatFn = resolveFormat(grid, col);
  if (formatFn) {
    try {
      value = formatFn(value, rowData);
    } catch (e) {
      // Log format errors as warnings (user configuration issue)
      warnDiagnostic(FORMAT_ERROR, `Format error in column '${col.field}': ${e}`, grid.id);
    }
  }

  const needsSanitization = renderCellContent(grid, cell, col, value, rowData, !!formatFn);
  scrubRenderedCell(cell, needsSanitization);
  applyCellTabIndex(cell, col, rowData);

  // Initialize focus state (must match fastPatchRow for consistent behavior)
  patchCellFocus(cell, grid._focusRow === rowIndex && grid._focusCol === colIndex);

  // Apply cellClass callback if configured
  applyCellClass(grid, cell, col, rowData, rowIndex);

  // Call cell-level plugin hook if any plugin registered it
  if (hasCellHook) emitAfterCellRender(grid, rowEl, cell, col, colIndex, rowData, rowIndex, value);
  return cell;
}

/**
 * Reconcile a moved column window or live editing row by field. Window-only moves keep renderer
 * content; definition/data changes still patch it. Editors always keep their drafts and focus.
 */
function rewindowRow(
  grid: GridHost,
  rowEl: RowElementInternal,
  rowData: unknown,
  rowIndex: number,
  windowOnly: boolean,
): void {
  const columns = grid._visibleColumns;
  // null marks a wanted field whose existing cell has not been found.
  const kept = new Map<string, HTMLElement | null>();
  for (const col of columns) kept.set(col.field, null);
  const dropped: HTMLElement[] = [];
  for (const child of rowEl.children) {
    const cell = child as HTMLElement;
    if (!cell.classList.contains('cell')) continue;
    const field = cell.getAttribute('data-field') ?? '';
    if (kept.get(field) === null) kept.set(field, cell);
    else dropped.push(cell);
  }
  const active = rowEl.ownerDocument.activeElement as HTMLElement | null;
  if (blurWithin(dropped)) {
    // Keep keyboard focus in the grid (the host carries it while cell focus is virtual), so the next
    // key still reaches the grid and reveals the parked column.
    const now = rowEl.ownerDocument.activeElement;
    if (!now || now === rowEl.ownerDocument.body) grid._hostElement.focus({ preventScroll: true });
  }
  if (dropped.length > 0) {
    const adapter = grid.__frameworkAdapter;
    // One adapter batch (as in `clearRowForRebuild`): released portals commit once, not per cell.
    adapter?.beginBatch?.(grid);
    try {
      for (const cell of dropped) {
        if (cell.classList.contains(GridClasses.EDITING)) {
          rowEl.__editingCellCount = Math.max(0, (rowEl.__editingCellCount ?? 0) - 1);
        }
        // Same release order as `releasePooledRow`: an adapter-rendered cell loader, then the cell's views.
        removeCellLoadingOverlay(cell, adapter);
        if (cell.firstElementChild) adapter?.releaseCell?.(cell);
        cell.remove();
      }
    } finally {
      adapter?.endBatch?.(grid);
    }
  }
  // This row's own bookkeeping only: `clearEditingState` queries descendants, and a nested grid in a
  // kept renderer cell owns its own `.editing` cells.
  if (!rowEl.__editingCellCount) {
    rowEl.__editingCellCount = 0;
    rowEl.removeAttribute('data-has-editing');
  }

  const hasCellHook = grid._pluginManager?.hasAfterCellRenderHook() ?? false;
  const rowIndexStr = String(rowIndex);
  let next = rowEl.firstElementChild;
  for (let i = 0; i < columns.length; i++) {
    const col = columns[i];
    const cell = kept.get(col.field);
    kept.delete(col.field);
    if (!cell) {
      rowEl.insertBefore(renderCell(grid, rowEl, col, i, rowData, rowIndex, hasCellHook), next);
      continue;
    }
    // Kept cells keep their relative order under a window move; only a reorder moves one.
    if (cell !== next) rowEl.insertBefore(cell, next);
    next = cell.nextElementSibling;
    // `aria-colindex` is absolute: hiding an off-window column shifts it without moving `data-col` (#642).
    cell.setAttribute('data-col', String(i));
    cell.setAttribute('aria-colindex', ariaColIndex(grid, i));
    if (cell.getAttribute('data-row') !== rowIndexStr) cell.setAttribute('data-row', rowIndexStr);
    // As in `fastPatchRow`: editing cells keep `cellClass` current, but their focus and content belong to the editor.
    applyCellClass(grid, cell, col, rowData, rowIndex);
    if (cell.classList.contains(GridClasses.EDITING)) continue;
    patchCellFocus(cell, grid._focusRow === rowIndex && grid._focusCol === i);
    if (!windowOnly) patchCellContent(grid, rowEl, cell, col, i, rowData, rowIndex, hasCellHook);
    else if (hasCellHook) {
      emitAfterCellRender(grid, rowEl, cell, col, i, rowData, rowIndex, resolveCellValue(rowData, col, rowIndex));
    }
  }
  // A reorder moved a kept cell holding the focused editor; a DOM move drops focus (the input and
  // its draft survive the move), so give it back.
  if (active && rowEl.contains(active) && rowEl.ownerDocument.activeElement !== active) {
    active.focus({ preventScroll: true });
  }
}
// #endregion

// #region Interaction
/**
 * Handle click / double click interaction to focus cells.
 * Edit triggering is handled by EditingPlugin via onCellClick hook.
 */
export function handleRowClick(grid: GridHost, e: MouseEvent, rowEl: HTMLElement): void {
  if ((e.target as HTMLElement)?.closest('.resize-handle')) return;
  const firstCell = rowEl.querySelector('.cell[data-row]') as HTMLElement | null;
  const rowIndex = getRowIndexFromCell(firstCell);
  if (rowIndex < 0) return;
  const rowData = grid._rows[rowIndex];
  if (!rowData) return;

  // Dispatch row click to plugin system first (e.g., for master-detail expansion)
  if (grid._dispatchRowClick?.(e, rowIndex, rowData, rowEl)) {
    return;
  }

  const cellEl = (e.target as HTMLElement)?.closest('.cell[data-col]') as HTMLElement | null;
  if (cellEl) {
    const colIndex = Number(cellEl.getAttribute('data-col'));
    if (!isNaN(colIndex)) {
      // Dispatch to plugin system first - if handled (e.g., edit triggered), stop propagation
      if (grid._dispatchCellClick?.(e, rowIndex, colIndex, cellEl)) {
        return;
      }

      // Always update focus to the clicked cell
      const focusChanged = grid._focusRow !== rowIndex || grid._focusCol !== colIndex;
      grid._focusRow = rowIndex;
      grid._focusCol = colIndex;

      // If clicking an already-editing cell, just update focus styling and return
      if (cellEl.classList.contains(GridClasses.EDITING)) {
        if (focusChanged) {
          // Update .cell-focus class to reflect new focus
          clearCellFocus(grid._bodyEl);
          cellEl.classList.add('cell-focus');
        }
        // Prefer the actual click target when it's a focusable element inside the
        // cell. This preserves user intent — e.g., clicking an <input> inside a
        // mat-chip-grid should focus that input, not the first chip row (which
        // also matches FOCUSABLE_EDITOR_SELECTOR via [tabindex]).
        const target = e.target as HTMLElement;
        const editor =
          cellEl.contains(target) && target.matches(FOCUSABLE_EDITOR_SELECTOR)
            ? target
            : (cellEl.querySelector(FOCUSABLE_EDITOR_SELECTOR) as HTMLElement | null);
        try {
          editor?.focus({ preventScroll: true });
        } catch {
          /* empty */
        }
        return;
      }

      ensureCellVisible(grid);
    }
  }
}
// #endregion
