/**
 * Sorting Module
 *
 * Handles column sorting state transitions and row ordering.
 */

import type { ColumnConfig, GridHost, InternalGrid, SortHandler, SortState } from '../types';
import { announce, getA11yMessage } from './aria';
import { SORT_HANDLER_ERROR, warnDiagnostic } from './diagnostics';
import { tryResolveRowId } from './row-manager';
import { accessorCacheRevision, createFieldReader, isPlainField, resolveCellValue } from './value-accessor';

/**
 * Default comparator used when no column-level `sortComparator` is configured.
 * Pushes `null`/`undefined`, `NaN`, and invalid `Date` values to the start and
 * compares remaining values via `>` / `<`, with numbers ordered before strings.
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
 *   // Server-side sort for the "salary" column, client-side for everything else.
 *   // The response is used as an ordering of the grid's rows (matched by row ID).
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
 * Apply a sync sort result to grid and update UI.
 */
function finalizeSortResult<T>(grid: GridHost<T>, sortedRows: T[], col: ColumnConfig<T>, dir: 1 | -1): void {
  grid._rows = sortedRows;
  // A direct sort only reorders: advance the row-model key's sort slots (#710) unless another
  // input (e.g. a pending row mutation) is still unprocessed.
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
 * Rebuild the row model for the current `_sortState`. Row-structure plugins (grouping, tree, …)
 * rebuild through the scheduler — RenderPhase.ROWS = 4 runs reapplyCoreSort on the base rows, then
 * processRows. Otherwise rebuild synchronously from the source rather than restoring a snapshot:
 * plugin row processing keeps filtered membership and editing's active row, and the source keeps
 * its own objects when a custom `sortHandler` returned fresh ones (#714).
 */
function rebuildSortedView(grid: GridHost): void {
  if (hasRowStructurePlugins(grid)) grid._requestSchedulerPhase(4);
  else {
    grid._schedulerProcessRows();
    rerenderSortedRows(grid);
  }
}

// #region Async sortHandler — commit on success (#743, #917)
/** Result positions of one row: a single index, or every index when the row repeats. */
type Ranks = number | number[];

/** An async result kept as ranks per row, so rebuilds reapply it without calling the handler. */
interface SortOrder {
  state: SortState;
  result: unknown[];
  byRow: Map<unknown, Ranks>;
  /** Built on the first row that is not one of the result's objects (e.g. the server sent copies). */
  byId?: Map<string, Ranks>;
  /** The `getRowId` and `accessorCacheRevision` that `byId` was built with; either changing rebuilds it. */
  idOf?: unknown;
  idRevision?: number;
  /** A sync result handed to the next rebuild only: the source rows it was computed from. */
  source?: unknown[];
  /** `accessorCacheRevision` when the one-shot result was computed; an in-place update moves it. */
  revision?: number;
}

/** Per-grid async bookkeeping. `_sortState` only ever holds the committed sort. */
interface AsyncSort {
  /** Token of the latest in-flight request: any other request that settles is stale. */
  request?: symbol;
  /** Sort the in-flight request commits on success; the header marks it busy. */
  pending?: SortState;
  /** Sort set by `initialSort` or `applyState` and not applied yet; an async one is requested. */
  restored?: SortState;
  /** Sort the rows on screen reflect; it stays in place while a restored async sort is pending. */
  committed?: SortState | null;
  /** Restored sort whose request rejected; `initialSort` is not seeded again after it. */
  failed?: SortState;
  /** The user picked a sort, so `initialSort` is not seeded again. */
  sorted?: boolean;
  order?: SortOrder;
}

const asyncSorts = new WeakMap<object, AsyncSort>();

function asyncSortOf(grid: object): AsyncSort {
  let s = asyncSorts.get(grid);
  if (!s) asyncSorts.set(grid, (s = {}));
  return s;
}

function sameSort(a: SortState | null | undefined, b: SortState | null | undefined): boolean {
  return !!a && !!b && a.field === b.field && a.direction === b.direction;
}

function isPromise(value: unknown): value is Promise<unknown[]> {
  return !!value && typeof (value as Promise<unknown[]>).then === 'function';
}

/** The sort an in-flight async request will commit, if any. */
export function pendingSort(grid: object): SortState | undefined {
  return asyncSorts.get(grid)?.pending;
}

/** Drop the in-flight async request, if any, without touching the committed sort. */
export function cancelPendingSort(grid: InternalGrid): void {
  const s = asyncSorts.get(grid);
  if (!s?.pending) return;
  s.request = s.pending = undefined;
  grid._schedulerRequestHeader();
}

/**
 * Whether `initialSort` may be seeded: not once the user has sorted, while a request is in flight
 * (an async sort leaves `_sortState` alone until it commits), or after a restored request failed.
 */
export function canSeedInitialSort(grid: object): boolean {
  const s = asyncSorts.get(grid);
  return !s?.sorted && !s?.pending && !s?.failed;
}

/**
 * Set a sort restored by `initialSort` or `applyState`; it supersedes any other request in flight,
 * and may retry one that failed. The next rebuild applies it as before; with an async handler that
 * rebuild requests it instead, and it commits only on success.
 */
export function restoreSort(grid: InternalGrid, state: SortState | null): void {
  const s = asyncSortOf(grid);
  if (!sameSort(state, s.pending)) cancelPendingSort(grid);
  s.failed = undefined;
  // A cleared sort cannot fail: it is committed at once, so a later async restore keeps it.
  if (!state) {
    s.sorted = false;
    s.committed = null;
  }
  grid._sortState = state;
  s.restored = state ?? undefined;
}

/** Record that the rows now reflect `state`: it is committed, and no longer an unapplied restore. */
function markApplied(s: AsyncSort | undefined, state: SortState | null): void {
  if (!s) return;
  s.committed = state;
  if (s.restored === state) s.restored = undefined;
}

/** Keep the committed sort while a restored async sort is pending, and sort `rows` by it. */
function keepCommittedSort<T>(grid: InternalGrid<T>, s: AsyncSort, rows: T[]): T[] {
  grid._sortState = s.committed ?? null;
  return grid._sortState ? reapplyCoreSort(grid, rows) : rows;
}

function addRank<K>(map: Map<K, Ranks>, key: K, index: number): void {
  const ranks = map.get(key);
  if (ranks === undefined) map.set(key, index);
  else if (typeof ranks === 'number') map.set(key, [ranks, index]);
  else ranks.push(index);
}

function toSortOrder(state: SortState, result: unknown[], source?: unknown[]): SortOrder {
  const byRow = new Map<unknown, Ranks>();
  // A one-shot result is handed over as is; only a kept order needs ranks.
  if (!source) result.forEach((row, i) => addRank(byRow, row, i));
  return { state, result, byRow, source, revision: accessorCacheRevision };
}

/** The first of `ranks` that is still free in `placed`. */
function freeRank(ranks: Ranks | undefined, placed: unknown[]): number | undefined {
  if (typeof ranks === 'number') return placed[ranks] === undefined ? ranks : undefined;
  return ranks?.find((i) => placed[i] === undefined);
}

/**
 * Order `rows` by a committed result: by row identity, else by row ID. Rows the result does not
 * contain keep their relative order after the ranked ones, so no row appears or vanishes.
 */
function applySortOrder<T>(grid: InternalGrid<T>, rows: T[], order: SortOrder): T[] {
  const getRowId = grid.effectiveConfig?.getRowId as ((row: unknown) => string) | undefined;
  const placed: T[] = [];
  const rest: T[] = [];
  for (const row of rows) {
    // A repeated row takes its next free position. A row the result holds as a copy, or whose
    // identity positions are all taken, falls back to its row ID.
    let rank = freeRank(order.byRow.get(row), placed);
    if (rank === undefined) {
      let byId = order.byId;
      // Row IDs can change in place (`updateRow`), and any in-place update moves the revision.
      if (!byId || order.idOf !== getRowId || order.idRevision !== accessorCacheRevision) {
        const ids = (byId = order.byId = new Map<string, Ranks>());
        order.idOf = getRowId;
        order.idRevision = accessorCacheRevision;
        order.result.forEach((r, i) => {
          const id = tryResolveRowId(r, getRowId);
          if (id !== undefined) addRank(ids, id, i);
        });
      }
      const id = tryResolveRowId(row, getRowId);
      if (id !== undefined) rank = freeRank(byId.get(id), placed);
    }
    if (rank === undefined) rest.push(row);
    else placed[rank] = row;
  }
  const sorted: T[] = [];
  // `placed` is sparse: for…of yields its holes as undefined.
  for (const row of placed) if (row !== undefined) sorted.push(row);
  return rest.length ? sorted.concat(rest) : sorted;
}

/**
 * Track an async request. Only the latest request may settle: on success it commits its sort and
 * order; on rejection the committed sort is left as it is, so there is nothing to roll back.
 */
function requestAsyncSort(grid: GridHost, s: AsyncSort, state: SortState, result: Promise<unknown[]>): void {
  const request = (s.request = Symbol());
  s.pending = state;
  const fail = (reason: unknown) => {
    if (s.request !== request) return;
    s.request = s.pending = undefined;
    if (sameSort(s.restored, state)) s.failed = state;
    grid._schedulerRequestHeader();
    warnDiagnostic(
      SORT_HANDLER_ERROR,
      `sortHandler failed for "${state.field}" (${String(reason)}); kept the previous sort.`,
      grid.id,
    );
  };
  result.then((rows) => {
    if (!Array.isArray(rows)) return fail('not an array');
    if (s.request !== request) return;
    s.request = s.pending = s.restored = undefined;
    s.committed = state;
    s.order = toSortOrder(state, rows);
    grid._sortState = state;
    grid.__sortEpoch = undefined;
    rebuildSortedView(grid);
    // The direct rebuild emits `data-change` synchronously; a listener may have cleared the sort
    // (dropping this record) or committed a newer one, and that change has announced itself.
    if (asyncSorts.get(grid) !== s || s.committed !== state) return;
    emitSortChange(grid, grid._columns.find((c) => c.field === state.field) ?? { field: state.field }, state.direction);
  }, fail);
}
// #endregion

/**
 * Cycle sort state for a column: none -> ascending -> descending -> none.
 * Restores original row order when clearing sort.
 */
export function toggleSort(grid: GridHost, col: ColumnConfig<any>): void {
  // Cycle from the request in flight, if any: it is what the header shows as busy.
  const current = pendingSort(grid) ?? grid._sortState;
  if (!current || current.field !== col.field) applySort(grid, col, 1);
  else if (current.direction === 1) applySort(grid, col, -1);
  else grid.sort(null);
}

/**
 * Clear the core sort and rebuild the unsorted row model from the source. Shared by the header
 * click cycle and `grid.sort(null)`; `col` only names the column in the announcement and the
 * `sort-change` event.
 */
export function clearSort(grid: GridHost, col: ColumnConfig): void {
  // Invalidate the request in flight first: its callbacks hold the record, not the map entry.
  const s = asyncSorts.get(grid);
  if (s) s.request = s.pending = undefined;
  asyncSorts.delete(grid);
  grid._sortState = null;
  rebuildSortedView(grid);
  emitSortChange(grid, col, 0);
}

/**
 * Re-apply the committed core sort to rows during #rebuildRowModel. A committed async result is
 * reapplied as its remembered order; the handler is never called again for it (#743).
 */
export function reapplyCoreSort<T>(grid: InternalGrid<T>, rows: T[]): T[] {
  const state = grid._sortState;
  if (!state) {
    markApplied(asyncSorts.get(grid), null);
    return rows;
  }

  const s = asyncSorts.get(grid);
  if (s) {
    const order = s.order;
    if (order && sameSort(order.state, state)) {
      if (!order.source) {
        markApplied(s, state);
        return applySortOrder(grid, rows, order);
      }
      s.order = undefined;
      // A sync result from `applySort`: hand it over as is, as the handler's output always was —
      // unless the rows changed since (source replaced, or updated in place), in which case the
      // handler sorts the current rows below.
      if (order.source === grid.sourceRows && order.revision === accessorCacheRevision) {
        markApplied(s, state);
        return order.result as T[];
      }
    }
    // A restored sort whose request is in flight stays uncommitted.
    if (s.restored === state && sameSort(s.pending, state)) return keepCommittedSort(grid, s, rows);
  }

  const handler: SortHandler<any> = grid.effectiveConfig?.sortHandler ?? builtInSort;
  let result: unknown[] | Promise<unknown[]> = rows;

  // Reference equality gate: builtInSort is public API and must not mutate its input,
  // but internally we can bypass the copy when we know the caller already made one.
  // Do NOT replace with duck-typing or string comparison — the identity check is intentional.
  if (handler === builtInSort) {
    // Fast path: caller (#rebuildRowModel) already passed a copy of #rows.
    executeBuiltInSortInPlace(rows, state.field, state.direction, grid._columns as ColumnConfig<any>[]);
  } else result = handler(rows, state, grid._columns as ColumnConfig<any>[]);

  if (isPromise(result)) {
    if (s?.restored === state) {
      // `initialSort` / `applyState` with an async handler: request it; it commits on success.
      // The handler may have sorted `rows` in place, so the uncommitted view starts from the source.
      requestAsyncSort(grid as GridHost<T>, s, state, result);
      return keepCommittedSort(grid, s, [...grid.sourceRows]);
    }
    // Not a sort core commits (e.g. Tree drives `_sortState` for its indicator and sorts its own
    // levels): keep the rows, and never leave the rejection unhandled.
    result.then(undefined, () => undefined);
    return rows;
  }
  markApplied(s, state);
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
 * A sync result commits at once. An async result commits only when it resolves and is still the
 * latest request; until then the committed sort, rows and indicator stay as they were.
 *
 * When row-model plugins are active (grouping, tree, pivot), delegates to the render
 * scheduler so the full pipeline (reapplyCoreSort → processRows) runs on base rows.
 * This prevents sorting from corrupting plugin-generated row structures.
 */
export function applySort(grid: GridHost, col: ColumnConfig<any>, dir: 1 | -1): void {
  const state: SortState = { field: col.field, direction: dir };
  const s = asyncSortOf(grid);
  // An explicit sort supersedes any request in flight and any restore not applied yet, and ends
  // `initialSort` seeding. An unapplied restore never reached the rows: fall back to the committed sort.
  if (s.restored && grid._sortState === s.restored) grid._sortState = s.committed ?? null;
  s.request = s.pending = s.failed = undefined;
  s.sorted = true;
  const columns = grid._columns as ColumnConfig<any>[];
  const handler: SortHandler<any> = grid.effectiveConfig?.sortHandler ?? builtInSort;
  const isBuiltIn = handler === builtInSort;

  if (hasRowStructurePlugins(grid)) {
    // A custom handler is asked here, once, on the base rows: an async result can then commit on
    // success, and a sync one is handed to the rebuild instead of calling the handler again. The
    // committed order stays in place until its replacement commits.
    let order: SortOrder | undefined;
    if (!isBuiltIn) {
      const result = handler([...grid.sourceRows], state, columns);
      if (isPromise(result)) {
        requestAsyncSort(grid, s, state, result);
        grid._schedulerRequestHeader();
        return;
      }
      order = toSortOrder(state, result as unknown[], grid.sourceRows);
    }
    s.order = order;
    s.committed = grid._sortState = state;
    grid._requestSchedulerPhase(4);
    emitSortChange(grid, col, dir);
    return;
  }

  // Fast path: no row-model plugins — sort _rows directly.
  const previousSort = grid._sortState;
  const sortRevision = accessorCacheRevision;
  // Same-field flips can reuse the previous stable result unless a row mutation invalidated it.
  const needsSourceOrder = previousSort
    ? previousSort.field !== col.field || grid.__sortEpoch !== sortRevision || !isBuiltIn
    : grid._rows !== grid.sourceRows;
  const input = needsSourceOrder ? rowsInSourceOrder(grid) : grid._rows;

  // Reference equality gate — see comment in reapplyCoreSort above.
  if (isBuiltIn) {
    // Sort a copy, never `_rows` in place: `_rows` can BE the consumer's `rows`
    // array (core hands `#rows` through when unsorted) or a plugin stage's cached
    // result (e.g. Filtering's `cachedResult`, reused while its input is unchanged).
    // The O(n) copy is small next to the O(n log n) sort.
    s.committed = grid._sortState = state;
    s.order = undefined;
    grid._rows = needsSourceOrder ? input : input.slice();
    executeBuiltInSortInPlace(grid._rows as any[], col.field, dir, columns);
    grid.__sortEpoch = sortRevision;
    finalizeSortResult(grid, grid._rows, col, dir);
    return;
  }

  // A custom handler may sort in place: never hand it `_rows`, which can be the consumer's source
  // array or a plugin stage's cache (same rule as the built-in path above).
  const result = handler(needsSourceOrder ? input : input.slice(), state, columns);
  if (isPromise(result)) {
    requestAsyncSort(grid, s, state, result);
    grid._schedulerRequestHeader();
    return;
  }
  s.committed = grid._sortState = state;
  s.order = undefined;
  grid.__sortEpoch = undefined;
  finalizeSortResult(grid, result as unknown[], col, dir);
}
