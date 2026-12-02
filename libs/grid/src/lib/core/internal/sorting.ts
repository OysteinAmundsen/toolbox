/**
 * Sorting Module
 *
 * Handles column sorting state transitions and row ordering.
 */

import type { ColumnConfig, GridHost, InternalGrid, SortHandler, SortState } from '../types';
import { announce, getA11yMessage } from './aria';
import { SORT_HANDLER_ERROR, warnDiagnostic } from './diagnostics';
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
function finalizeSortResult<T>(grid: GridHost<T>, sortedRows: T[], col: ColumnConfig<T>, dir: 1 | -1): void {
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
  sortTokens.set(grid, (sortTokens.get(grid) ?? 0) + 1);
  grid._sortState = null;
  // When row-model plugins are active (grouping, tree, etc.), delegate to the render scheduler:
  // RenderPhase.ROWS = 4 rebuilds the row model, which skips reapplyCoreSort when `_sortState` is
  // null, then runs processRows to rebuild groups. Direct `_rows` manipulation would corrupt them.
  if (hasRowStructurePlugins(grid)) grid._requestSchedulerPhase(4);
  else {
    // Rebuild synchronously from the source rather than restoring a snapshot: plugin row
    // processing keeps filtered membership and editing's active row, and the source keeps its own
    // objects when a custom/async `sortHandler` returned fresh ones (#714).
    grid._schedulerProcessRows();
    rerenderSortedRows(grid);
  }
  emitSortChange(grid, col, 0);
}

// #region Async sortHandler (#743)
// Scope (DECIDED, see grid-data-pipeline.md): an async result is applied only to the interactive
// sort that requested it (`applySort`). Row-model rebuilds are synchronous and never wait for, cache
// or replay a server sort — server-owned ordering belongs to ServerSidePlugin.

/** Per-grid sort counter: a result applies only while its request is the grid's latest sort. */
const sortTokens = new WeakMap<object, number>();

/**
 * Per grid, the handler + sort that last returned a Promise: rebuilds don't call it again (no request
 * per rebuild). Keyed by sort too, so a mixed handler keeps sorting its synchronous columns.
 */
const asyncSorts = new WeakMap<object, { handler: unknown; field: string; direction: 1 | -1 }>();

function isKnownAsync(grid: object, handler: unknown, sort: SortState): boolean {
  const known = asyncSorts.get(grid);
  return !!known && known.handler === handler && known.field === sort.field && known.direction === sort.direction;
}

function isThenable(value: unknown): value is PromiseLike<unknown[]> {
  return !!value && typeof (value as PromiseLike<unknown>).then === 'function';
}

// #endregion

/**
 * Re-apply the current core sort to rows during #rebuildRowModel.
 * Returns rows unchanged if no core sort is active.
 *
 * An async `sortHandler` cannot be awaited here: the rows keep the current view's order (rows the
 * view doesn't have yet go last) and the handler is not called again by later rebuilds (#743).
 */
export function reapplyCoreSort<T>(grid: InternalGrid<T>, rows: T[]): T[] {
  if (!grid._sortState) return rows;

  const handler: SortHandler<any> = grid.effectiveConfig?.sortHandler ?? builtInSort;

  // Reference equality gate: builtInSort is public API and must not mutate its input,
  // but internally we can bypass the copy when we know the caller already made one.
  // Do NOT replace with duck-typing or string comparison — the identity check is intentional.
  if (handler === builtInSort) {
    // Fast path: caller (#rebuildRowModel) already passed a copy of #rows.
    executeBuiltInSortInPlace(
      rows,
      grid._sortState!.field,
      grid._sortState!.direction,
      grid._columns as ColumnConfig<any>[],
    );
    return rows;
  }

  const sort = grid._sortState;
  if (isKnownAsync(grid, handler, sort)) return orderByLists(rows, [grid._rows, rows]);
  const result = handler(rows, sort, grid._columns as ColumnConfig<any>[]);
  if (!isThenable(result)) return result as T[];
  asyncSorts.set(grid, { handler, field: sort.field, direction: sort.direction });
  // Same rule as plugins' sortHandler fallback: never leave the rejection unhandled.
  void Promise.resolve(result).catch(() => undefined);
  return orderByLists(rows, [grid._rows, rows]);
}

/**
 * The members of `rows` ordered by their first appearance across `lists`. Counts occurrences, so
 * repeated references keep their multiplicity and rows missing from `rows` stay excluded.
 */
function orderByLists<T>(rows: T[], lists: T[][]): T[] {
  const remaining = new Map<T, number>();
  for (const row of rows) remaining.set(row, (remaining.get(row) || 0) + 1);
  const ordered: T[] = [];
  for (const list of lists) {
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

function rowsInSourceOrder<T>(grid: GridHost<T>): T[] {
  // Filtered rows stay excluded; rows the source does not know keep their view order.
  const rows = grid._rows;
  return orderByLists(rows, [grid.query?.<T[]>('sortSource')[0] ?? grid.sourceRows, rows]);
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
  const previousSort = grid._sortState;
  const token = (sortTokens.get(grid) ?? 0) + 1;
  sortTokens.set(grid, token);
  grid._sortState = { field: col.field, direction: dir };

  // When row-model plugins are active, delegate to the render scheduler.
  // #rebuildRowModel will call reapplyCoreSort on the base rows, then processRows
  // rebuilds groups/trees on the sorted data.
  if (hasRowStructurePlugins(grid)) {
    // RenderPhase.ROWS = 4
    grid._requestSchedulerPhase(4);
    emitSortChange(grid, col, dir);
    return;
  }

  // Fast path: no row-model plugins — sort _rows directly.
  const columns = grid._columns as ColumnConfig<any>[];

  // Get custom handler from effectiveConfig, or use built-in
  const handler: SortHandler<any> = grid.effectiveConfig?.sortHandler ?? builtInSort;
  const isBuiltIn = handler === builtInSort;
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
    grid._rows = needsSourceOrder ? input : input.slice();
    executeBuiltInSortInPlace(grid._rows as any[], col.field, dir, columns);
    grid.__sortEpoch = sortRevision;
    finalizeSortResult(grid, grid._rows, col, dir);
    return;
  }

  grid.__sortEpoch = undefined;
  // A custom handler may sort in place: never hand it `_rows`, which can be the consumer's source
  // array or a plugin stage's cache (same rule as the built-in path above).
  const sort: SortState = { field: col.field, direction: dir };
  const view = grid._rows;
  const result = handler(needsSourceOrder ? input : input.slice(), sort, columns);

  if (!isThenable(result)) {
    // The handler answers this sort synchronously now: let rebuilds call it again.
    if (isKnownAsync(grid, handler, sort)) asyncSorts.delete(grid);
    finalizeSortResult(grid, result as unknown[], col, dir);
    return;
  }
  asyncSorts.set(grid, { handler, ...sort });
  // Only the grid's latest sort may apply or clear: a newer sort, a clear, or a column-state restore
  // (which writes `_sortState` directly) makes this response stale.
  const isLatest = () =>
    sortTokens.get(grid) === token && grid._sortState?.field === col.field && grid._sortState.direction === dir;
  Promise.resolve(result).then(
    (sortedRows) => {
      if (!isLatest()) return;
      // The view changed meanwhile (rebuild, insert, remove): order the current rows by the result
      // instead of replacing them, so no row reappears or goes missing.
      const current = grid._rows;
      finalizeSortResult(grid, current === view ? sortedRows : orderByLists(current, [sortedRows, current]), col, dir);
    },
    (error: unknown) => {
      if (!isLatest()) return;
      let reason = 'non-Error rejection';
      try {
        if (error instanceof Error) reason = error.message;
      } catch {
        // A throwing `message` getter must not skip the clear below.
      }
      warnDiagnostic(
        SORT_HANDLER_ERROR,
        `sortHandler rejected for "${col.field}"; the sort was cleared. ${reason}`,
        grid.id,
      );
      grid.sort(null);
    },
  );
}
