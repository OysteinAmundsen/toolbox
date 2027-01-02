/**
 * Multi-Sort Plugin (Class-based)
 *
 * Provides multi-column sorting capabilities for tbw-grid.
 * Supports shift+click for adding secondary sort columns.
 */

import { announce, getA11yMessage } from '../../core/internal/aria';
import { isOwnTarget } from '../../core/internal/utils';
import { BaseGridPlugin, HeaderClickEvent, type PluginManifest, type PluginQuery } from '../../core/plugin/base-plugin';
import type { ColumnState, GridHost } from '../../core/types';
import type { RowMoveQuery } from '../shared/row-move';
import { getSortDirection, getSortIndex, sortRowsInPlace, toggleSort } from './multi-sort';
import styles from './multi-sort.css?inline';
import type { MultiSortConfig, SortModel } from './types';

/**
 * Multi-Sort Plugin for tbw-grid
 *
 * Enables sorting by multiple columns at once—hold Shift and click additional column
 * headers to build up a sort stack. Priority badges show the sort order, so users
 * always know which column takes precedence.
 *
 * ## Installation
 *
 * ```ts
 * import { MultiSortPlugin } from '@toolbox-web/grid/plugins/multi-sort';
 * ```
 *
 * ## Keyboard Shortcuts
 *
 * | Shortcut | Action |
 * |----------|--------|
 * | `Click header` | Sort by column (clears other sorts) |
 * | `Shift + Click` | Add column to multi-sort stack |
 * | `Ctrl + Click` | Toggle sort direction |
 *
 * ## Events
 *
 * | Event | Detail | Description |
 * |-------|--------|-------------|
 * | `sort-change` | `{ sortModel: SortModel[] }` | Fired when sort changes |
 *
 * @example Basic Multi-Column Sorting
 * ```ts
 * import { queryGrid } from '@toolbox-web/grid';
 * import { MultiSortPlugin } from '@toolbox-web/grid/plugins/multi-sort';
 *
 * const grid = queryGrid('tbw-grid');
 * grid.gridConfig = {
 *   columns: [
 *     { field: 'name', header: 'Name', sortable: true },
 *     { field: 'department', header: 'Department', sortable: true },
 *     { field: 'salary', header: 'Salary', type: 'number', sortable: true },
 *   ],
 *   plugins: [new MultiSortPlugin({ maxSortColumns: 3, showSortIndex: true })],
 * };
 *
 * grid.on('sort-change', ({ sortModel }) => {
 *   console.log('Active sorts:', sortModel);
 * });
 * ```
 *
 * @example Initial Sort Configuration
 * ```ts
 * new MultiSortPlugin({
 *   initialSort: [
 *     { field: 'department', direction: 'asc' },
 *     { field: 'salary', direction: 'desc' },
 *   ],
 * })
 * ```
 *
 * @see {@link MultiSortConfig} for all configuration options
 * @see {@link SortModel} for the sort model structure
 *
 * @internal Extends BaseGridPlugin
 * @since 0.1.1
 */
export class MultiSortPlugin extends BaseGridPlugin<MultiSortConfig> {
  /**
   * Plugin manifest declaring query types this plugin responds to.
   * @internal
   */
  static override readonly manifest: PluginManifest = {
    queries: [
      { type: 'sort:get-model', description: 'Returns the current multi-sort model as SortModel[]' },
      { type: 'sort:set-model', description: 'Sets the multi-sort model from context (SortModel[])' },
      { type: 'rows:resolve-move', description: 'Vetoes row reorders while a sort model controls the order' },
    ],
  };

  /** @internal */
  readonly name = 'multiSort';
  /** @internal */
  override readonly styles = styles;

  /** @internal */
  protected override get defaultConfig(): Partial<MultiSortConfig> {
    return {
      maxSortColumns: 3,
      showSortIndex: true,
    };
  }

  // #region Internal State
  private sortModel: SortModel[] = [];
  /** Cached sort result — returned as-is while a row edit is active to prevent
   *  the edited row from jumping to a new sorted position mid-edit. Row data
   *  mutations are still visible because the array holds shared object refs. */
  private cachedSortResult: unknown[] | null = null;
  /** Guards deferred sort-change broadcast during applyColumnState batch. */
  #pendingStateBroadcast = false;
  /** Snapshot of sortModel taken at the start of an applyColumnState batch,
   *  used by the deferred broadcast to skip when the model didn't change. */
  #preBatchSortModel: SortModel[] = [];

  /** Typed internal grid accessor. */
  get #internalGrid(): GridHost {
    return this.grid;
  }

  /**
   * Clear the core `_sortState` so that only this plugin's `processRows`
   * sorting applies.  `ConfigManager.applyState()` always sets the core sort
   * state when restoring from storage, even when a plugin handles sorting.
   * Without this, the stale core state leaks into `collectState()` and
   * `reapplyCoreSort()` after the plugin clears its own model.
   */
  private clearCoreSortState(): void {
    this.#internalGrid._sortState = null;
  }

  /**
   * Remove sorts on fields that are owned by the grouping plugin.
   * GroupingRowsPlugin handles group header ordering independently, so
   * multi-sort should only sort by non-grouped data columns.
   */
  #filterGroupedFields(model: SortModel[]): SortModel[] {
    const results = this.grid?.query?.('grouping:get-grouped-fields', null);
    if (!Array.isArray(results) || results.length === 0) return model;

    const groupedFields = results[0] as string[];
    if (!Array.isArray(groupedFields) || groupedFields.length === 0) return model;

    const groupedSet = new Set(groupedFields);
    const filtered = model.filter((s) => !groupedSet.has(s.field));
    return filtered.length === model.length ? model : filtered;
  }
  // #endregion

  // #region Lifecycle

  /** @internal */
  override detach(): void {
    this.sortModel = [];
    this.cachedSortResult = null;
  }
  // #endregion

  // #region Query System

  /** @internal */
  override handleQuery(query: PluginQuery): unknown {
    switch (query.type) {
      case 'sort:get-model':
        return [...this.sortModel];
      case 'sort:set-model': {
        const model = query.context;
        if (!Array.isArray(model)) return false;
        this.sortModel = [...model] as SortModel[];
        this.clearCoreSortState();
        this.broadcast('sort-change', { sortModel: [...this.sortModel] });
        this.requestRender();
        return true;
      }
      case 'rows:resolve-move':
        // The next rebuild re-sorts, undoing a manual reorder (#663).
        return (query.context as RowMoveQuery).op === 'move' && this.sortModel.length > 0 ? false : undefined;
      default:
        return undefined;
    }
  }

  // #endregion

  // #region Hooks

  /** @internal */
  override processRows(rows: readonly unknown[]): unknown[] {
    // Nothing to sort: hand the input on untouched. A copy here would give every
    // render an O(n) slice and make ServerSide's `_rows !== managedNodes` check
    // treat each block load as a derived row model (#521).
    if (this.sortModel.length === 0) {
      this.cachedSortResult = null;
      return rows as unknown[];
    }

    // A ServerSide data source in `sortMode: 'server'` already sorted the rows
    // (via `getRows({ sortModel })`) with its own collation / computed keys, and
    // its loading placeholders sit at their block positions — keep that order (#521).
    if (this.grid?.query?.<'server' | 'local'>('datasource:sort-mode', null)?.[0] === 'server') {
      this.cachedSortResult = null;
      return rows as unknown[];
    }

    // Freeze sort order while a row is actively being edited (row mode only).
    // Re-sorting mid-edit would move the edited row to a new index while the
    // editors remain at the old position, causing data/UI mismatch.
    // In grid mode (_isGridEditMode) sorting is safe — afterCellRender
    // re-injects editors into the re-sorted cells.
    // We return the cached previous sort result (same object references, so
    // in-place value mutations are already visible) instead of unsorted input.
    const grid = this.#internalGrid;
    if (!grid._isGridEditMode && typeof grid._activeEditRows === 'number' && grid._activeEditRows !== -1) {
      const frozen = this.cachedSortResult && this.#refreshFrozen(this.cachedSortResult, rows);
      if (frozen) return [...(this.cachedSortResult = frozen)];
    }

    // Sort a copy: with no earlier copying stage the input IS the consumer's
    // `rows` array (`grid.sourceRows`) — sorting it in place reordered their data
    // and left nothing to restore when the sort is cleared. The copy is O(n)
    // next to the O(n log n) sort. A pre-resolved comparator chain avoids
    // column lookup on every pair comparison.
    // Exclude fields owned by the grouping plugin — group header order is handled
    // by GroupingRowsPlugin, so multi-sort should only affect within-group data order.
    const effectiveModel = this.#filterGroupedFields(this.sortModel);

    const mutableRows = [...rows];
    if (effectiveModel.length > 0) {
      sortRowsInPlace(mutableRows, effectiveModel, this.columns);
    }
    this.cachedSortResult = mutableRows;
    return mutableRows;
  }

  /**
   * The frozen sort order with the incoming row objects: a host sync (#1080) or a `rows`
   * replacement hands new objects for the same rows, matched by identity, then by ID.
   * `null` when the rows no longer match the cached order (re-sort instead).
   */
  #refreshFrozen(cached: unknown[], rows: readonly unknown[]): unknown[] | null {
    if (cached.length !== rows.length) return null;
    const live = new Set(rows);
    if (cached.every((row) => live.has(row))) return cached;
    const idOf = (row: unknown): string | undefined => {
      try {
        return this.grid.getRowId(row);
      } catch {
        return undefined; // a row without an ID cannot be matched
      }
    };
    const byId = new Map<string, unknown>();
    for (const row of rows) {
      // `for…of` reads a hole as `undefined` (no ID), unlike `rows.map`, which keeps it.
      const id = idOf(row);
      if (id !== undefined) byId.set(id, row);
    }
    let missed = false;
    const fresh = cached.map((row) => {
      if (live.has(row)) return row;
      const id = idOf(row);
      if (id === undefined || !byId.has(id)) {
        missed = true;
        return undefined;
      }
      return byId.get(id);
    });
    return missed ? null : fresh;
  }

  /** @internal */
  override onHeaderClick(event: HeaderClickEvent): boolean {
    const column = this.columns.find((c) => c.field === event.field);
    if (!column?.sortable) return false;

    const shiftKey = event.originalEvent.shiftKey;
    const maxColumns = this.config.maxSortColumns ?? 3;

    this.sortModel = toggleSort(this.sortModel, event.field, shiftKey, maxColumns);
    this.clearCoreSortState();

    this.broadcast('sort-change', { sortModel: [...this.sortModel] });
    this.requestRender();
    this.grid?.requestStateChange?.();

    // Announce for screen readers
    if (this.sortModel.length > 0) {
      const labels = this.sortModel.map((s) => {
        const col = this.columns.find((c) => c.field === s.field);
        return `${col?.header ?? s.field} ${s.direction === 'asc' ? 'ascending' : 'descending'}`;
      });
      announce(this.gridElement!, getA11yMessage(this.gridElement!, 'sortApplied', labels.join(', then '), ''));
    } else {
      announce(this.gridElement!, getA11yMessage(this.gridElement!, 'sortCleared'));
    }

    return true;
  }

  /** @internal */
  override afterRender(): void {
    const gridEl = this.gridElement;
    if (!gridEl) return;

    const showIndex = this.config.showSortIndex !== false;

    const headerCells = gridEl.querySelectorAll('.header-row .cell[data-field]');
    headerCells.forEach((cell) => {
      const field = cell.getAttribute('data-field');
      // Own header cells only: a nested grid's header matches the same selector (grid-pitfalls #13).
      if (!field || !isOwnTarget(gridEl, cell)) return;

      const sortIndex = getSortIndex(this.sortModel, field);
      const sortDir = getSortDirection(this.sortModel, field);

      // Remove existing sort index badge (always clean up)
      cell.querySelector('.sort-index')?.remove();

      if (sortDir) {
        const indicator = this.updateSortIndicator(cell, sortDir);

        // Add sort index badge if multiple columns sorted and showSortIndex is enabled
        if (showIndex && this.sortModel.length > 1 && sortIndex !== undefined) {
          const badge = document.createElement('span');
          badge.className = 'sort-index';
          badge.textContent = String(sortIndex);
          if (indicator.nextSibling) {
            cell.insertBefore(badge, indicator.nextSibling);
          } else {
            cell.appendChild(badge);
          }
        }
      } else if (cell.classList.contains('sortable')) {
        this.updateSortIndicator(cell, null);
      }
    });
  }
  // #endregion

  // #region Public API

  /**
   * Get the current sort model.
   * @returns Copy of the current sort model
   */
  getSortModel(): SortModel[] {
    return [...this.sortModel];
  }

  /**
   * Set the sort model programmatically.
   * @param model - New sort model to apply
   */
  setSortModel(model: SortModel[]): void {
    this.sortModel = [...model];
    this.clearCoreSortState();
    this.broadcast('sort-change', { sortModel: [...model] });
    this.requestRender();
    this.grid?.requestStateChange?.();
    if (model.length > 0) {
      const labels = model.map((s) => {
        const col = this.columns.find((c) => c.field === s.field);
        return `${col?.header ?? s.field} ${s.direction === 'asc' ? 'ascending' : 'descending'}`;
      });
      announce(this.gridElement!, getA11yMessage(this.gridElement!, 'sortApplied', labels.join(', then '), ''));
    }
  }

  /**
   * Clear all sorting.
   */
  clearSort(): void {
    this.sortModel = [];
    this.clearCoreSortState();
    this.broadcast('sort-change', { sortModel: [] });
    this.requestRender();
    this.grid?.requestStateChange?.();
    announce(this.gridElement!, getA11yMessage(this.gridElement!, 'sortCleared'));
  }

  /**
   * Get the sort index (1-based) for a specific field.
   * @param field - Field to check
   * @returns 1-based index or undefined if not sorted
   */
  getSortIndex(field: string): number | undefined {
    return getSortIndex(this.sortModel, field);
  }

  /**
   * Get the sort direction for a specific field.
   * @param field - Field to check
   * @returns Sort direction or undefined if not sorted
   */
  getSortDirection(field: string): 'asc' | 'desc' | undefined {
    return getSortDirection(this.sortModel, field);
  }
  // #endregion

  // #region Column State Hooks

  /**
   * Return sort state for a column if it's in the sort model.
   * @internal
   */
  override getColumnState(field: string): Partial<ColumnState> | undefined {
    const index = this.sortModel.findIndex((s) => s.field === field);
    if (index === -1) return undefined;

    const sortEntry = this.sortModel[index];
    return {
      sort: {
        direction: sortEntry.direction,
        priority: index,
      },
    };
  }

  /**
   * Apply sort state from column state.
   * Rebuilds the sort model from all column states.
   * @internal
   */
  override applyColumnState(field: string, state: ColumnState): void {
    // Snapshot model before mutation so the microtask can skip a no-op
    // broadcast/render when nothing actually changed.
    if (!this.#pendingStateBroadcast) {
      this.#preBatchSortModel = [...this.sortModel];
    }

    if (!state.sort) {
      // Remove this field from sortModel if it exists
      this.sortModel = this.sortModel.filter((s) => s.field !== field);
    } else {
      // Find existing entry or add new one
      const existingIndex = this.sortModel.findIndex((s) => s.field === field);
      const newEntry: SortModel = {
        field,
        direction: state.sort.direction,
      };

      if (existingIndex !== -1) {
        // Update existing entry
        this.sortModel[existingIndex] = newEntry;
      } else {
        // Add at the correct priority position
        this.sortModel.splice(state.sort.priority, 0, newEntry);
      }
    }

    // Clear core sort state — this plugin exclusively handles sorting via
    // processRows. The core _sortState is set by ConfigManager.applyState()
    // before plugins run; null it so reapplyCoreSort() is a no-op.
    this.clearCoreSortState();

    // Broadcast sort-change + force a row re-render after state restoration.
    // Both are deferred to a microtask so per-column calls coalesce into one
    // event and one render. The render handles the "sort cleared" case that
    // core's width-only fast path cannot detect (core only inspects the
    // *incoming* state, not what the plugin's model became). Skip entirely
    // when the model is unchanged so unrelated state restores stay cheap.
    if (!this.#pendingStateBroadcast) {
      this.#pendingStateBroadcast = true;
      queueMicrotask(() => {
        this.#pendingStateBroadcast = false;
        const prev = this.#preBatchSortModel;
        this.#preBatchSortModel = [];
        if (sortModelEquals(prev, this.sortModel)) return;
        this.broadcast('sort-change', { sortModel: [...this.sortModel] });
        this.requestRender();
      });
    }
  }
  // #endregion
}

/** Shallow equality for two sort models (order-sensitive). */
function sortModelEquals(a: SortModel[], b: SortModel[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].field !== b[i].field || a[i].direction !== b[i].direction) return false;
  }
  return true;
}
