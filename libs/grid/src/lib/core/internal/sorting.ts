/**
 * Sorting Module
 *
 * Handles column sorting state transitions and row ordering.
 */

import type { ColumnConfig, GridHost, InternalGrid, SortState } from '../types';
import { announce, getA11yMessage } from './aria';
import {
  accessorCacheRevision,
  createFieldReader,
  hasAccessorCacheInvalidationSince,
  isPlainField,
  resolveCellValue,
} from './value-accessor';

type SortHandlerReference = (rows: never[], state: never, columns: never[]) => unknown;

interface SortSnapshot {
  state: SortState | null;
  rows: unknown[];
  src: unknown[] | null;
  rev: number;
  accessRev: number;
  ctx: unknown[];
  col: unknown[];
  pipe: boolean;
  rebuild?: boolean;
}

interface SortReplay extends SortSnapshot {
  handler: SortHandlerReference;
}

interface AsyncSortRequest {
  base: SortSnapshot;
  rows: readonly unknown[];
  rev: number;
  pipe: boolean;
}

interface AsyncSortState {
  request?: AsyncSortRequest;
  replay?: SortReplay;
  applied?: SortSnapshot;
  prior?: SortState | null;
  change?: { column: ColumnConfig<any>; direction: 1 | -1 };
  ready?: boolean;
}

const asyncSortStates = new WeakMap<object, AsyncSortState>();

function getAsyncSortState(grid: GridHost): AsyncSortState {
  let state = asyncSortStates.get(grid);
  if (!state) {
    state = {};
    asyncSortStates.set(grid, state);
  }
  return state;
}

function currentDataRevision(grid: GridHost): number {
  return grid.__rowDataRevision ?? 0;
}

function sameSortKey(a: unknown[], b: unknown[]): boolean {
  return a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
}

function makeSortSnapshot<T>(
  grid: GridHost<T>,
  state: SortState | null,
  rows: unknown[],
  pipeline: boolean,
  sourceRows: T[] | null = grid.sourceRows,
  dataRevision = currentDataRevision(grid),
  accessorRevision = accessorCacheRevision,
): SortSnapshot {
  return {
    state: state ? { ...state } : null,
    rows: rows.slice(),
    src: sourceRows,
    rev: dataRevision,
    accessRev: accessorRevision,
    ctx: grid._sortContextKey(),
    col: grid._sortColumnKey(),
    pipe: pipeline,
  };
}

function sortSnapshotDataIsStale<T>(grid: GridHost<T>, snapshot: SortSnapshot): boolean {
  return (
    snapshot.src !== grid.sourceRows ||
    snapshot.rev !== currentDataRevision(grid) ||
    hasAccessorCacheInvalidationSince(snapshot.src, snapshot.accessRev)
  );
}

function sortSnapshotIsStale<T>(grid: GridHost<T>, snapshot: SortSnapshot, checkContext = true): boolean {
  return (
    sortSnapshotDataIsStale(grid, snapshot) ||
    (checkContext && !sameSortKey(snapshot.ctx, grid._sortContextKey())) ||
    !sameSortKey(snapshot.col, grid._sortColumnKey())
  );
}

function cancelAsyncSort(grid: GridHost, preserveSortChange = false, clearApplied = false): void {
  const state = asyncSortStates.get(grid);
  if (state) {
    state.request = undefined;
    state.replay = undefined;
    if (clearApplied) {
      state.applied = undefined;
      state.prior = undefined;
    }
    if (!preserveSortChange) {
      state.change = undefined;
      state.ready = false;
    }
  }
  grid.__asyncSortPending = false;
}

function beginAsyncSort<T>(
  grid: GridHost<T>,
  rows: T[],
  state: SortState,
  pipeline: boolean,
  inputRows: readonly unknown[],
): AsyncSortRequest {
  const inputAccessorRev = accessorCacheRevision;
  const asyncState = getAsyncSortState(grid);
  const applied = asyncState.applied;
  const appliedState = applied ? applied.state : asyncState.prior;
  const appliedCanRestore =
    appliedState !== undefined && (!applied || sameSortKey(applied.col, grid._sortColumnKey()));
  const appliedContextMatches =
    appliedCanRestore && (!applied || sameSortKey(applied.ctx, grid._sortContextKey()));
  const appliedCanReuse = applied && !sortSnapshotIsStale(grid, applied) && applied.pipe === pipeline;
  const rollback = appliedCanReuse
    ? applied
    : makeSortSnapshot(
        grid,
        appliedCanRestore ? (appliedState ?? null) : null,
        appliedCanRestore ? grid.sourceRows : rows,
        (appliedCanRestore && !appliedContextMatches) || pipeline,
      );
  if (appliedCanRestore && !appliedCanReuse) rollback.rebuild = true;
  const request = { base: rollback, rows: inputRows, rev: inputAccessorRev, pipe: pipeline };
  asyncState.request = request;
  asyncState.replay = undefined;
  grid.__asyncSortPending = true;
  return request;
}

function requestMatches<T>(
  grid: GridHost<T>,
  request: AsyncSortRequest,
  state: SortState,
  handler: SortHandlerReference,
  restartStale = true,
  checkContext = true,
): boolean {
  const asyncState = asyncSortStates.get(grid);
  if (
    asyncState?.request !== request ||
    grid._sortState?.field !== state.field ||
    grid._sortState.direction !== state.direction ||
    (!request.pipe && hasRowStructurePlugins(grid)) ||
    (grid.effectiveConfig?.sortHandler ?? builtInSort) !== handler
  ) {
    return false;
  }
  if (
    !sortSnapshotIsStale(grid, request.base, checkContext) &&
    !hasAccessorCacheInvalidationSince(request.rows, request.rev)
  ) {
    return true;
  }
  if (restartStale) {
    cancelAsyncSort(grid, true);
    grid._requestSchedulerPhase(4);
  }
  return false;
}

function saveAppliedSort<T>(
  grid: GridHost<T>,
  state: SortState | null,
  rows: unknown[],
  pipeline: boolean,
  snapshotRows = true,
): void {
  const asyncState = getAsyncSortState(grid);
  asyncState.prior = state;
  asyncState.applied = snapshotRows ? makeSortSnapshot(grid, state, rows, pipeline) : undefined;
}

function restoreSortAfterRejection<T>(
  grid: GridHost<T>,
  request: AsyncSortRequest,
  state: SortState,
  handler: SortHandlerReference,
): void {
  let rollback = request.base;
  if (!requestMatches(grid, request, state, handler, true, false)) return;
  if (!sameSortKey(rollback.ctx, grid._sortContextKey())) {
    rollback = {
      ...rollback,
      rows: grid.sourceRows.slice(),
      src: grid.sourceRows,
      ctx: grid._sortContextKey(),
      pipe: true,
      rebuild: true,
    };
  }

  const asyncState = getAsyncSortState(grid);
  if (
    rollback.rebuild &&
    rollback.state?.field === state.field &&
    rollback.state.direction === state.direction
  ) {
    grid._sortState = null;
    cancelAsyncSort(grid, false, true);
    asyncState.prior = null;
    grid._requestSchedulerPhase(4);
    return;
  }
  cancelAsyncSort(grid);
  grid._sortState = rollback.state;
  asyncState.applied = rollback;
  if (rollback.pipe) {
    if (rollback.state) {
      if (!rollback.rebuild) asyncState.replay = { ...rollback, handler };
      grid.__asyncSortPending = true;
    }
    grid._requestSchedulerPhase(4);
  } else {
    grid._rows = rollback.rows.slice() as T[];
    if (rollback.rebuild && rollback.state) grid._requestSchedulerPhase(4);
    else rerenderSortedRows(grid);
  }
}

/**
 * Default comparator used when no column-level `sortComparator` is configured.
 * Pushes `null`/`undefined` to the start and compares remaining values via `>` / `<`.
 *
 * Use this as a fallback inside a custom `sortComparator` when you only need
 * special handling for certain values:
 *
 * @example
 * ```typescript
 * import { defaultComparator } from '@toolbox-web/grid';
 *
 * const column = {
 *   field: 'priority',
 *   sortComparator: (a, b, rowA, rowB) => {
 *     // Pin "urgent" to the top, then fall back to default ordering
 *     if (a === 'urgent') return -1;
 *     if (b === 'urgent') return 1;
 *     return defaultComparator(a, b);
 *   },
 * };
 * ```
 *
 * @see {@link BaseColumnConfig.sortComparator} for column-level comparators
 * @see {@link builtInSort} for the full sort handler that uses this comparator
 * @category Factory Functions
 * @since 0.2.7
 */
export function defaultComparator(a: unknown, b: unknown): number {
  const aBlank =
    a == null || (typeof a === 'number' && Number.isNaN(a)) || (a instanceof Date && Number.isNaN(a.getTime()));
  const bBlank =
    b == null || (typeof b === 'number' && Number.isNaN(b)) || (b instanceof Date && Number.isNaN(b.getTime()));
  if (aBlank && bBlank) return 0;
  if (aBlank) return -1;
  if (bBlank) return 1;
  const av = a instanceof Date ? a.getTime() : a;
  const bv = b instanceof Date ? b.getTime() : b;
  const aNumeric = typeof av === 'number' || typeof av === 'bigint' || typeof av === 'boolean';
  const bNumeric = typeof bv === 'number' || typeof bv === 'bigint' || typeof bv === 'boolean';
  if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
  return av > bv ? 1 : av < bv ? -1 : 0;
}

/**
 * The default `sortHandler` used when none is provided in {@link GridConfig.sortHandler}.
 * Reads each column's `sortComparator` (falling back to {@link defaultComparator})
 * and returns a sorted copy of the rows array.
 *
 * **Contract:** This function is non-mutating — it copies the input array
 * (`[...rows].sort()`) before sorting and returns the new array. Public callers
 * may pass any array safely; internal callers that already own a mutable copy
 * should bypass this function and sort in place to avoid the extra allocation.
 * The non-mutation guarantee is part of the public API and must be preserved.
 *
 * Use this as a fallback inside a custom `sortHandler` when you only need to
 * intercept sorting for specific columns or add pre/post-processing:
 *
 * @example
 * ```typescript
 * import { builtInSort } from '@toolbox-web/grid';
 * import type { SortHandler } from '@toolbox-web/grid';
 *
 * const customSort: SortHandler<Employee> = (rows, state, columns) => {
 *   // Server-side sort for the "salary" column, client-side for everything else
 *   if (state.field === 'salary') {
 *     return fetch(`/api/employees?sort=${state.field}&dir=${state.direction}`)
 *       .then(res => res.json());
 *   }
 *   return builtInSort(rows, state, columns);
 * };
 *
 * grid.gridConfig = { sortHandler: customSort };
 * ```
 *
 * @see {@link GridConfig.sortHandler} for configuring the handler
 * @see {@link defaultComparator} for the comparator used per column
 * @category Factory Functions
 * @since 0.2.7
 */
export function builtInSort<T>(rows: T[], sortState: SortState, columns: ColumnConfig<T>[]): T[] {
  const sorted = [...rows];
  executeBuiltInSortInPlace(sorted, sortState.field, sortState.direction, columns as ColumnConfig<any>[]);
  return sorted;
}

/**
 * Sort an array in-place using the default comparator with direction folded in.
 * Shared between the public `builtInSort` (which copies first) and the internal
 * fast paths in `applySort` / `reapplyCoreSort` (which skip the copy).
 *
 * Pins `__loading` placeholder rows (e.g. ServerSidePlugin under `sortMode: 'local'`)
 * to the end regardless of direction.
 */
function sortInPlace(rows: any[], field: string, direction: 1 | -1): void {
  // A plain top-level key is a monomorphic inline property load — cheaper read
  // than any indirection we could add. This comparator MUST stay fully inlined
  // (no shared helper call): it runs ~2·N·log N times, so even one extra call
  // per compare is measurable. See the INVARIANT in `.github/knowledge/grid-core.md`.
  if (isPlainField(field)) {
    rows.sort((rA: any, rB: any) => {
      const pinned = pinLoadingRows(rA, rB);
      if (pinned !== 0) return pinned;
      const a = rA[field];
      const b = rB[field];
      const aBlank =
        a == null || (typeof a === 'number' && Number.isNaN(a)) || (a instanceof Date && Number.isNaN(a.getTime()));
      const bBlank =
        b == null || (typeof b === 'number' && Number.isNaN(b)) || (b instanceof Date && Number.isNaN(b.getTime()));
      if (aBlank && bBlank) return 0;
      if (aBlank) return -direction;
      if (bBlank) return direction;
      const av = a instanceof Date ? a.getTime() : a;
      const bv = b instanceof Date ? b.getTime() : b;
      const aNumeric = typeof av === 'number' || typeof av === 'bigint' || typeof av === 'boolean';
      const bNumeric = typeof bv === 'number' || typeof bv === 'bigint' || typeof bv === 'boolean';
      if (aNumeric !== bNumeric) return aNumeric ? -direction : direction;
      return av > bv ? direction : av < bv ? -direction : 0;
    });
    return;
  }
  // Nested dotted path: each read walks the path, so hoist the extraction out
  // of the comparator (decorate-sort-undecorate). Touches every row once
  // instead of ~2·N·log N times.
  sortByExtractedKeys(rows, createFieldReader(field), direction);
}

/**
 * Decorate-sort-undecorate: extract every row's sort key once, sort an index
 * array, then permute the rows in place.
 *
 * Used when the key extraction is more than a single property load (nested
 * dotted paths, `valueAccessor`). Sorting indices keeps the sort **stable**,
 * because `Array.prototype.sort` is stable and equal keys fall back to
 * ascending index order — i.e. the original row order.
 */
function sortByExtractedKeys(rows: any[], read: (row: unknown) => unknown, direction: 1 | -1): void {
  const n = rows.length;
  if (n < 2) return;

  const keys = new Array<unknown>(n);
  // `Uint8Array` keeps the placeholder flags off the JS heap's boxed path.
  const loading = new Uint8Array(n);
  const order = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const row = rows[i];
    order[i] = i;
    const key = read(row);
    keys[i] = key instanceof Date ? key.getTime() : key;
    // Same test as `pinLoadingRows`, applied once per row instead of per compare.
    loading[i] = (row as { __loading?: unknown } | null)?.__loading === true ? 1 : 0;
  }

  // Inlined for the same reason as `sortInPlace` — this runs ~2·N·log N times.
  order.sort((ia, ib) => {
    const la = loading[ia];
    const lb = loading[ib];
    if (la !== lb) return la ? 1 : -1;
    const a = keys[ia];
    const b = keys[ib];
    const aBlank = a == null || (typeof a === 'number' && Number.isNaN(a));
    const bBlank = b == null || (typeof b === 'number' && Number.isNaN(b));
    if (aBlank && bBlank) return 0;
    if (aBlank) return -direction;
    if (bBlank) return direction;
    const aNumeric = typeof a === 'number' || typeof a === 'bigint' || typeof a === 'boolean';
    const bNumeric = typeof b === 'number' || typeof b === 'bigint' || typeof b === 'boolean';
    if (aNumeric !== bNumeric) return aNumeric ? -direction : direction;
    return (a as number) > (b as number) ? direction : (a as number) < (b as number) ? -direction : 0;
  });

  const sorted = new Array<unknown>(n);
  for (let i = 0; i < n; i++) sorted[i] = rows[order[i]];
  for (let i = 0; i < n; i++) rows[i] = sorted[i];
}

/**
 * Sort an array in-place using `column.valueAccessor` to extract each cell value.
 * Mirrors {@link sortInPlace} but routes value reads through the accessor +
 * shared per-row cache. Used when no `sortComparator` is configured.
 *
 * Pins `__loading` placeholder rows to the end regardless of direction.
 */
function sortInPlaceWithAccessor(rows: any[], column: ColumnConfig<any>, direction: 1 | -1): void {
  sortByExtractedKeys(rows, (row) => resolveCellValue(row, column), direction);
}

/**
 * Pin `__loading` placeholder rows to the end of the sorted array regardless
 * of sort direction. Returns 0 when neither row is a placeholder.
 *
 * Applied only on the built-in default-comparator paths. Custom column
 * `sortComparator` callbacks receive the row pair and own placeholder handling.
 *
 * @internal
 */
function pinLoadingRows(a: unknown, b: unknown): number {
  const aLoading = (a as { __loading?: unknown } | null)?.__loading === true;
  const bLoading = (b as { __loading?: unknown } | null)?.__loading === true;
  if (aLoading === bLoading) return 0;
  return aLoading ? 1 : -1;
}

/**
 * Execute the built-in sort on rows in-place, using a column-level custom
 * comparator when present, otherwise the default comparator.
 *
 * Shared by the public {@link builtInSort} (which copies first) and the internal
 * fast paths in `applySort` / `reapplyCoreSort` (which sort the live array).
 */
function executeBuiltInSortInPlace(rows: any[], field: string, direction: 1 | -1, columns: ColumnConfig<any>[]): void {
  const col = columns.find((c) => c.field === field);
  const customComparator = col?.sortComparator;
  if (customComparator) {
    // Custom comparator path — keep the indirect call.
    // sortComparator wins over valueAccessor (per-column override).
    if (col?.valueAccessor) {
      rows.sort(
        (rA: any, rB: any) =>
          customComparator(resolveCellValue(rA, col), resolveCellValue(rB, col), rA, rB) * direction,
      );
    } else {
      const read = createFieldReader(field);
      rows.sort((rA: any, rB: any) => customComparator(read(rA), read(rB), rA, rB) * direction);
    }
  } else if (col?.valueAccessor) {
    // valueAccessor path — extract values via the accessor.
    sortInPlaceWithAccessor(rows, col, direction);
  } else {
    // Fast path — inline default comparator and fold direction to avoid
    // ~20M indirect function calls + multiplications at 1M rows.
    sortInPlace(rows, field, direction);
  }
}

/**
 * Rebuild every rendered row after `_rows` was reordered: bump the epoch and invalidate pooled
 * rows (templated cells must reflect the new order), re-render the header (sort indicators,
 * `aria-sort`) and refresh the window.
 */
function rerenderSortedRows(grid: GridHost): void {
  grid.__rowRenderEpoch++;
  for (const row of grid._rowPool) row.__epoch = -1;
  grid._schedulerRenderHeader();
  grid.refreshVirtualWindow(true);
}

/**
 * Apply sort result to grid and update UI.
 * Called after sync or async sort completes.
 */
function finalizeSortResult<T>(
  grid: GridHost<T>,
  sortedRows: T[],
  col: ColumnConfig<T>,
  dir: 1 | -1,
  snapshotRows = true,
): void {
  cancelAsyncSort(grid);
  saveAppliedSort(grid, grid._sortState, sortedRows, false, snapshotRows);
  grid._rows = sortedRows;
  // A direct sort only reorders: advance the row-model key's sort slots (#710) unless another
  // input (e.g. a pending row mutation) is still unprocessed. This also preserves async
  // (server) results, which a rebuild cannot reproduce.
  grid._markRowModelCurrent?.(true);
  rerenderSortedRows(grid);
  emitSortChange(grid, col, dir);
}

/**
 * Emit sort-change event, aria announcement, and state change request.
 * Shared by both the direct sort path and the scheduler-delegated path.
 *
 * Emits to BOTH channels:
 * - DOM CustomEvent — for external consumers (`grid.addEventListener('sort-change', …)`).
 * - Plugin event bus — for plugins that subscribe via `this.on('sort-change', …)`
 *   (e.g. ServerSidePlugin purges its block cache on sort change). Without the
 *   plugin-bus emit, the core sort path silently bypasses every plugin listener
 *   while MultiSortPlugin (which uses `broadcast()`) works correctly.
 */
function emitSortChange<T>(grid: GridHost<T>, col: ColumnConfig<T>, dir: 1 | -1 | 0): void {
  const detail = { field: col.field, direction: dir };
  grid.dispatchEvent(new CustomEvent('sort-change', { detail }));
  grid._pluginManager?.emitPluginEvent?.('sort-change', detail);
  announce(
    grid,
    getA11yMessage(
      grid,
      dir === 0 ? 'sortCleared' : 'sortApplied',
      col.header ?? col.field,
      dir === 1 ? 'ascending' : 'descending',
    ),
  );
  // Trigger state change after sort applied
  grid.requestStateChange?.();
}

export function emitPendingSortChange(grid: GridHost): void {
  const asyncState = asyncSortStates.get(grid);
  const pending = asyncState?.change;
  if (!asyncState || !pending || !asyncState.ready) return;
  asyncState.change = undefined;
  asyncState.ready = false;
  if (grid._sortState?.field !== pending.column.field || grid._sortState.direction !== pending.direction) return;
  emitSortChange(grid, pending.column, pending.direction);
}

/**
 * Check whether the grid has plugins that inject synthetic rows into `_rows`
 * (group headers, tree nodes, pivot aggregates, etc.).
 * When true, sorting must go through the render scheduler so the full row-model
 * pipeline (reapplyCoreSort → processRows) runs on the base rows instead of
 * directly mutating _rows which would corrupt plugin-generated row structures.
 *
 * This intentionally ignores plugins that only filter or reorder rows (Filtering,
 * MultiSort) — direct in-place sorting is safe for those.
 */
function hasRowStructurePlugins(grid: GridHost): boolean {
  return grid._pluginManager?._hasRowStructurePlugins ?? false;
}

/**
 * Cycle sort state for a column: none -> ascending -> descending -> none.
 * Restores original row order when clearing sort.
 */
export function toggleSort(grid: GridHost, col: ColumnConfig<any>): void {
  if (!grid._sortState || grid._sortState.field !== col.field) applySort(grid, col, 1);
  else if (grid._sortState.direction === 1) applySort(grid, col, -1);
  else grid.sort(null);
}

/**
 * Clear the core sort and rebuild the unsorted row model from the source. Shared by the header
 * click cycle and `grid.sort(null)`; `col` only names the column in the announcement and the
 * `sort-change` event.
 */
export function clearSort(grid: GridHost, col: ColumnConfig): void {
  cancelAsyncSort(grid, false, true);
  grid._sortState = null;
  // When row-model plugins are active (grouping, tree, etc.), delegate to the render scheduler:
  // RenderPhase.ROWS = 4 rebuilds the row model, which skips reapplyCoreSort when `_sortState` is
  // null, then runs processRows to rebuild groups. Direct `_rows` manipulation would corrupt them.
  if (hasRowStructurePlugins(grid)) {
    saveAppliedSort(grid, null, grid.sourceRows, true, false);
    grid._requestSchedulerPhase(4);
  }
  else {
    // Rebuild synchronously from the source rather than restoring a snapshot: plugin row
    // processing keeps filtered membership and editing's active row, and the source keeps its own
    // objects when a custom/async `sortHandler` returned fresh ones (#714).
    grid._schedulerProcessRows();
    saveAppliedSort(grid, null, grid._rows, false, false);
    rerenderSortedRows(grid);
  }
  emitSortChange(grid, col, 0);
}

/**
 * Re-apply the current core sort to rows during #rebuildRowModel.
 * Async results are cached for one pass through the row pipeline.
 */
export function reapplyCoreSort<T>(grid: InternalGrid<T>, rows: T[]): T[] {
  const host = grid as GridHost<T>;
  if (!grid._sortState) {
    cancelAsyncSort(host, false, true);
    return rows;
  }

  const state = { ...grid._sortState };
  const handler = grid.effectiveConfig?.sortHandler ?? builtInSort;
  const asyncState = asyncSortStates.get(host);
  const replay = asyncState?.replay;
  if (replay) {
    if (
      replay.state?.field === state.field &&
      replay.state.direction === state.direction &&
      !sortSnapshotIsStale(host, replay) &&
      replay.handler === handler
    ) {
      asyncState.replay = undefined;
      asyncState.applied = replay;
      host.__asyncSortPending = false;
      asyncState.ready = true;
      return replay.rows.slice() as T[];
    }
    asyncState.replay = undefined;
    host.__asyncSortPending = asyncState.request !== undefined;
  }

  const pendingRequest = asyncState?.request;
  if (pendingRequest?.pipe && requestMatches(host, pendingRequest, state, handler, false)) return rows;

  const applied = asyncState?.applied;
  if (
    applied &&
    !applied.rebuild &&
    applied.state?.field === state.field &&
    applied.state.direction === state.direction &&
    !sortSnapshotIsStale(host, applied)
  ) {
    return applied.rows.slice() as T[];
  }

  // Reference equality gate: builtInSort is public API and must not mutate its input,
  // but internally we can bypass the copy when we know the caller already made one.
  // Do NOT replace with duck-typing or string comparison — the identity check is intentional.
  if (handler === builtInSort) {
    cancelAsyncSort(host, true);
    // Fast path: caller (#rebuildRowModel) already passed a copy of #rows.
    executeBuiltInSortInPlace(
      rows,
      state.field,
      state.direction,
      grid._columns as ColumnConfig<any>[],
    );
    saveAppliedSort(host, state, rows, true, false);
    if (asyncState) asyncState.ready = true;
    return rows;
  }

  const handlerRows = rows.slice();
  const request = beginAsyncSort(
    host,
    rows.slice(),
    state,
    true,
    handlerRows,
  );
  const result = handler(handlerRows, state, grid._columns as ColumnConfig<any>[]);
  if (result && typeof (result as Promise<unknown[]>).then === 'function') {
    (result as Promise<unknown[]>).then(
      (sortedRows) => {
        if (!requestMatches(host, request, state, handler)) return;
        const current = getAsyncSortState(host);
        current.request = undefined;
        current.replay = {
          ...request.base,
          state,
          rows: sortedRows,
          pipe: true,
          rebuild: false,
          handler,
        };
        host.__asyncSortPending = true;
        host._requestSchedulerPhase(4);
      },
      () => restoreSortAfterRejection(host, request, state, handler),
    );
    return rows;
  }
  if (!requestMatches(host, request, state, handler)) return rows;
  cancelAsyncSort(host, true);
  saveAppliedSort(host, state, result as T[], true);
  if (asyncState) asyncState.ready = true;
  return result as T[];
}

function rowsInSourceOrder<T>(grid: GridHost<T>): T[] {
  // Count occurrences so filtered rows stay excluded, even when source references repeat.
  const rows = grid._rows;
  const remaining = new Map<T, number>();
  for (const row of rows) remaining.set(row, (remaining.get(row) || 0) + 1);
  const source = grid.query?.<T[]>('sortSource')[0] ?? grid.sourceRows;
  const ordered: T[] = [];
  for (const list of [source, rows]) {
    for (const row of list) {
      const count = remaining.get(row);
      if (count) {
        remaining.set(row, count - 1);
        ordered.push(row);
      }
    }
    if (ordered.length === rows.length) break;
  }
  return ordered;
}

/**
 * Apply a concrete sort direction to rows.
 *
 * Uses custom sortHandler from gridConfig if provided, otherwise uses built-in sorting.
 * Supports both sync and async handlers (for server-side sorting).
 *
 * When row-model plugins are active (grouping, tree, pivot), delegates to the render
 * scheduler so the full pipeline (reapplyCoreSort → processRows) runs on base rows.
 * This prevents sorting from corrupting plugin-generated row structures.
 */
export function applySort(grid: GridHost, col: ColumnConfig<any>, dir: 1 | -1): void {
  const pendingSourceRows = grid.__rowsPending === true;
  const previousSort = grid._sortState;
  grid._sortState = { field: col.field, direction: dir };

  // When row-model plugins are active, delegate to the render scheduler.
  // #rebuildRowModel will call reapplyCoreSort on the base rows, then processRows
  // rebuilds groups/trees on the sorted data.
  if (pendingSourceRows || hasRowStructurePlugins(grid)) {
    cancelAsyncSort(grid);
    if (pendingSourceRows) grid.__sortEpoch = undefined;
    // RenderPhase.ROWS = 4
    grid._requestSchedulerPhase(4);
    emitSortChange(grid, col, dir);
    return;
  }

  // Fast path: no row-model plugins — sort _rows directly.
  const columns = grid._columns as ColumnConfig<any>[];

  // Get custom handler from effectiveConfig, or use built-in
  const handler = grid.effectiveConfig?.sortHandler ?? builtInSort;
  const isBuiltIn = handler === builtInSort;
  const sortRevision = accessorCacheRevision;
  // Same-field flips can reuse the previous stable result unless a row mutation invalidated it.
  const needsSourceOrder = previousSort
    ? previousSort.field !== col.field || grid.__sortEpoch !== sortRevision || !isBuiltIn
    : grid._rows !== grid.sourceRows;
  const input = needsSourceOrder ? rowsInSourceOrder(grid) : grid._rows;
  const state = { field: col.field, direction: dir };

  // Reference equality gate — see comment in reapplyCoreSort above.
  if (isBuiltIn) {
    cancelAsyncSort(grid);
    // Sort a copy, never `_rows` in place: `_rows` can BE the consumer's `rows`
    // array (core hands `#rows` through when unsorted) or a plugin stage's cached
    // result (e.g. Filtering's `cachedResult`, reused while its input is unchanged).
    // The O(n) copy is small next to the O(n log n) sort.
    grid._rows = needsSourceOrder ? input : input.slice();
    executeBuiltInSortInPlace(grid._rows as any[], col.field, dir, columns);
    grid.__sortEpoch = sortRevision;
    finalizeSortResult(grid, grid._rows, col, dir, false);
    return;
  }

  grid.__sortEpoch = undefined;
  cancelAsyncSort(grid);
  // A custom handler may sort in place: never hand it `_rows`, which can be the consumer's source
  // array or a plugin stage's cache (same rule as the built-in path above).
  const handlerRows = needsSourceOrder ? input : input.slice();
  const request = beginAsyncSort(
    grid,
    grid._rows.slice(),
    state,
    false,
    handlerRows,
  );
  const asyncState = getAsyncSortState(grid);
  asyncState.change = { column: col, direction: dir };
  asyncState.ready = false;
  const result = handler(handlerRows, state, columns);

  // Handle async (Promise) or sync result
  if (result && typeof (result as Promise<unknown[]>).then === 'function') {
    (result as Promise<unknown[]>).then((sortedRows) => {
      if (!requestMatches(grid, request, state, handler)) return;
      finalizeSortResult(grid, sortedRows, col, dir);
    }, () => restoreSortAfterRejection(grid, request, state, handler));
  } else {
    if (!requestMatches(grid, request, state, handler)) return;
    cancelAsyncSort(grid, true);
    finalizeSortResult(grid, result as unknown[], col, dir);
  }
}
