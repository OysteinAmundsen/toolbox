/* eslint-disable max-lines */
/**
 * Filtering Plugin (Class-based)
 *
 * Provides comprehensive filtering functionality for tbw-grid.
 * Supports text, number, date, set, and boolean filters with caching.
 * Includes UI with filter buttons in headers and dropdown filter panels.
 */

import { announce, getA11yMessage } from '../../core/internal/aria';
import { FORMAT_ERROR } from '../../core/internal/diagnostics';
import { tryResolveRowId } from '../../core/internal/row-manager';
import { isOwnTarget } from '../../core/internal/utils';
import { createFieldReader, resolveCellValue } from '../../core/internal/value-accessor';
import {
  BaseGridPlugin,
  type GridElement,
  type PluginDependency,
  type PluginManifest,
  type PluginQuery,
} from '../../core/plugin/base-plugin';
import { isUtilityColumn } from '../../core/plugin/expander-column';
import type { CellChangeDetail, ColumnConfig, ColumnState } from '../../core/types';
import type { ContextMenuParams, ContextMenuSubPanelContext, HeaderContextMenuItem } from '../context-menu/types';
import { gridIconHTML } from '../shared/grid-icon';
import { focusWasDropped, isFocused } from '../shared/focus-state';
import type { RowMoveQuery } from '../shared/row-move';
import {
  BLANK_FILTER_VALUE,
  compileFilters,
  computeFilterCacheKey,
  filterRows,
  getUniqueValues,
  getUniqueValuesBatch,
  normalizeValuesHandlerResult,
} from './filter-model';
import { renderDateFilterPanel } from './filter-panel-date';
import { copyColumnStateFilterValue, sameFilterState } from './filter-state';
import { renderDefaultFilterPanel, type FilterValueLabelSource } from './filter-panel-default';
import { closeOnOutsidePress } from './filter-panel-dismiss';
import { renderNumberFilterPanel } from './filter-panel-number';
import { el } from './filter-panel-shared';
import * as filterPanelA11y from './filter-panel-a11y';
import styles from './filtering.css?inline';
import filterPanelStyles from './FilteringPlugin.css?inline';
import { clearFilterItems, quickFilterMenu, resolveQuickFilter } from './quick-filter';
import { keepChangedRows, settleAsyncFilterHandler, type PendingFilterRequest } from './async-filter-handler';
import type { BlankMode, FilterChangeDetail, FilterConfig, FilterModel, FilterPanelParams } from './types';

/** A data-source loading placeholder (e.g. ServerSide's `{ __loading: true, __index }`). */
const isLoadingRow = (row: Record<string, unknown>): boolean => row.__loading === true;

/** Detail of Editing's `cell-edit-reverted`, which also fires when there was nothing to restore. */
interface RevertedDetail {
  row?: unknown;
  /** Whether `row` got other values; for `revertAll()`, the rows that did. */
  changed: boolean | readonly unknown[];
}

/**
 * Filtering Plugin for tbw-grid
 *
 * Adds column header filters with text search, dropdown options, and custom filter panels.
 * Supports both **local filtering** for small datasets and **async handlers** for server-side
 * filtering on large datasets.
 *
 * ## Installation
 *
 * ```ts
 * import { FilteringPlugin } from '@toolbox-web/grid/plugins/filtering';
 * ```
 *
 * ## Column Configuration
 *
 * | Property | Type | Description |
 * |----------|------|-------------|
 * | `filterable` | `boolean` | Enable filtering for this column |
 * | `filterType` | `'text' \| 'select' \| 'number' \| 'date'` | Filter UI type |
 * | `filterOptions` | `unknown[]` | Predefined options for select filters |
 *
 * ## CSS Custom Properties
 *
 * | Property | Default | Description |
 * |----------|---------|-------------|
 * | `--tbw-filter-panel-bg` | `var(--tbw-color-panel-bg)` | Panel background |
 * | `--tbw-filter-panel-fg` | `var(--tbw-color-fg)` | Panel text color |
 * | `--tbw-filter-panel-border` | `var(--tbw-color-border)` | Panel border |
 * | `--tbw-filter-active-color` | `var(--tbw-color-accent)` | Active filter indicator |
 * | `--tbw-filter-input-bg` | `var(--tbw-color-bg)` | Input background |
 * | `--tbw-filter-input-focus` | `var(--tbw-color-accent)` | Input focus border |
 *
 * @example Basic Usage with Filterable Columns
 * ```ts
 * import { queryGrid } from '@toolbox-web/grid';
 * import { FilteringPlugin } from '@toolbox-web/grid/plugins/filtering';
 *
 * const grid = queryGrid('tbw-grid');
 * grid.gridConfig = {
 *   columns: [
 *     { field: 'name', header: 'Name', filterable: true },
 *     { field: 'status', header: 'Status', filterable: true, filterType: 'select' },
 *     { field: 'email', header: 'Email', filterable: true },
 *   ],
 *   plugins: [new FilteringPlugin({ debounceMs: 300 })],
 * };
 * grid.rows = data;
 * ```
 *
 * @example Column Formatters in Filter Panel
 * When a column defines a `format` function, the built-in set filter panel
 * displays formatted labels instead of raw values. Search within the panel
 * also matches against the formatted text.
 * ```ts
 * grid.gridConfig = {
 *   columns: [
 *     {
 *       field: 'price',
 *       filterable: true,
 *       format: (value) => `$${Number(value).toFixed(2)}`,
 *       // Filter checkboxes show "$9.99" instead of "9.99"
 *     },
 *   ],
 *   plugins: [new FilteringPlugin()],
 * };
 * ```
 *
 * @example Server-Side Filtering with Async Handlers
 * ```ts
 * new FilteringPlugin({
 *   // Fetch unique values from server for filter dropdown
 *   valuesHandler: async (field, column) => {
 *     const response = await fetch(`/api/distinct-values?field=${field}`);
 *     return response.json();
 *   },
 *   // Apply filters on the server
 *   filterHandler: async (filters, currentRows) => {
 *     const response = await fetch('/api/data', {
 *       method: 'POST',
 *       body: JSON.stringify({ filters }),
 *     });
 *     return response.json();
 *   },
 * });
 * ```
 *
 * @see {@link FilterConfig} for all configuration options
 * @see {@link FilterModel} for filter data structure
 * @see {@link FilterPanelParams} for custom panel renderer parameters
 *
 * @internal Extends BaseGridPlugin
 * @since 0.1.1
 */
export class FilteringPlugin extends BaseGridPlugin<FilterConfig> {
  /**
   * `contextMenu` (optional, warn): only needed when `showInContextMenu` is set.
   * @internal
   */
  static override readonly dependencies: PluginDependency[] = [
    {
      name: 'contextMenu',
      required: false,
      severity: 'warn',
      when: (cfg) => !!(cfg as FilterConfig | undefined)?.showInContextMenu,
      reason: 'FilteringPlugin adds filter actions to the context menu when showInContextMenu is enabled',
    },
  ];

  /**
   * Plugin manifest - declares events emitted by this plugin.
   * @internal
   */
  static override readonly manifest: PluginManifest = {
    events: [
      {
        type: 'filter-change',
        description: 'Emitted when filter criteria change. Broadcast to both DOM consumers and plugin bus.',
      },
      {
        type: 'filter-result-commit',
        description: 'Internal notification after an async restored-filter result replaces the current rows.',
      },
    ],
    queries: [
      {
        type: 'getContextMenuItems',
        description: 'Contributes the filtering slot to the header (and, with showInContextMenu, cell) context menu',
      },
      {
        type: 'filter:get-predicate',
        description:
          'Compiles the active filters on generated fields selected by the context `(field) => boolean` into one row predicate',
      },
      {
        type: 'rows:resolve-move',
        description: 'Vetoes row reorders while an async `filterHandler` owns the displayed rows',
      },
    ],
  };

  /** @internal */
  readonly name = 'filtering';
  /** @internal */
  override readonly styles = styles;

  /** @internal */
  protected override get defaultConfig(): Partial<FilterConfig> {
    return {
      debounceMs: 300,
      caseSensitive: false,
      valuesMode: 'all',
    };
  }

  /**
   * Check if filtering is enabled at the grid level.
   * Grid-wide `filterable: false` disables filtering for all columns.
   */
  private isFilteringEnabled(): boolean {
    return this.grid.effectiveConfig?.filterable !== false;
  }

  /**
   * Check if a specific column is filterable, respecting both grid-level and column-level settings.
   */
  private isColumnFilterable(col: { filterable?: boolean; field?: string }): boolean {
    if (!this.isFilteringEnabled()) return false;
    return col.filterable !== false;
  }

  /**
   * Whether a row-model plugin generates `field` on its own rows (Pivot's label, value and total
   * columns). Source rows never carry it, so filters on it are skipped in {@link processRows} and
   * applied by that plugin through `filter:get-predicate` (#622).
   */
  private isGeneratedField(field: string): boolean {
    return this.queryBoolean('rows:is-generated-field', field);
  }

  /**
   * Resolve the row set used to compute filter unique values.
   *
   * Default source is `sourceRows` (raw user input — `grid.#rows`). When a plugin
   * owns the data instead (e.g. `ServerSidePlugin` returns its own `managedNodes`
   * from `processRows`), `sourceRows` is empty and we fall back to the processed
   * `grid.rows` with placeholder rows excluded. This lets users filter by values
   * that have actually been loaded so far without having to wire a `valuesHandler`.
   * A generated field reads the generating plugin's unfiltered rows instead.
   */
  private getDataRows(generated = false): Record<string, unknown>[] {
    if (generated) {
      return this.grid.query?.<Record<string, unknown>[]>('rows:generated-rows', null)?.[0] ?? [];
    }
    const source = this.sourceRows as Record<string, unknown>[];
    if (source.length > 0) return source;
    const processed = this.rows as Record<string, unknown>[];
    if (processed.length === 0) return processed;
    // Skip placeholder rows (e.g. ServerSidePlugin's `{ __loading: true, __index }`).
    return processed.filter((r) => r != null && (r as { __loading?: unknown }).__loading !== true);
  }

  private getOtherActiveFilters(field: string): FilterModel[] {
    return [...this.filters.values()].filter(
      (filter) => filter.field !== field && !this.isGeneratedField(filter.field),
    );
  }

  /** Whether other active filters narrowed the values the panel for `field` lists (mirrors {@link getPanelValueRows}). */
  private panelValuesAreCascaded(field: string): boolean {
    if (this.config.valuesMode !== 'cascading' || !this.getOtherActiveFilters(field).length) return false;
    if (this.config.valuesHandler) return true;
    if (this.isGeneratedField(field) || this.config.filterHandler) return false;
    return this.getDataSourceFilterMode() !== 'server';
  }

  private getDataSourceFilterMode(): 'server' | 'local' | undefined {
    return this.grid.query?.<'server' | 'local'>('datasource:filter-mode', null)?.[0];
  }

  /**
   * Unfiltered loaded rows under ServerSide `filterMode: 'local'`, where `grid.rows` is already
   * filtered: the last `processRows` input without placeholders. `null` in any other mode.
   */
  private getLocalModeInputRows(dataSourceMode = this.getDataSourceFilterMode()): Record<string, unknown>[] | null {
    if (dataSourceMode !== 'local' || !this.lastInput?.rows.length) return null;
    return this.lastInput.rows.filter(
      (row) => row != null && (row as { __loading?: unknown }).__loading !== true,
    ) as Record<string, unknown>[];
  }

  /**
   * Resolve the source rows for a filter panel. Cascading mode excludes the
   * panel field and applies every other active filter before extracting values.
   */
  private getPanelValueRows(field: string): Record<string, unknown>[] {
    const dataSourceMode = this.getDataSourceFilterMode();
    const preFilterRows = this.config.valuesMode === 'cascading' ? this.getLocalModeInputRows(dataSourceMode) : null;
    const rows = preFilterRows ?? this.getDataRows(this.isGeneratedField(field));
    if (this.config.valuesMode !== 'cascading' || this.isGeneratedField(field)) return rows;

    if (this.config.filterHandler || dataSourceMode === 'server') {
      this.warn(
        `valuesMode: 'cascading' cannot be derived locally for field '${field}' when filterHandler or ServerSide filterMode is 'server'; use valuesHandler with context.filters`,
      );
      return rows;
    }

    const others = this.getOtherActiveFilters(field);
    if (!others.length) return rows;
    return filterRows(rows, others, this.config.caseSensitive, this.getFilterValues());
  }

  /**
   * Build a map of field → filterValue extractor for columns that have one.
   * Falls back to {@link ColumnConfig.valueAccessor} when `filterValue` is
   * absent, so accessor-defined columns filter correctly out of the box.
   * Documented precedence: filterValue → valueAccessor → row[field].
   * Used to pass array-aware value extraction to the pure filter functions.
   */
  private getFilterValues():
    Map<string, (value: unknown, row: Record<string, unknown>) => unknown | unknown[]> | undefined {
    const columns = this.grid.effectiveConfig?.columns;
    if (!columns) return undefined;

    let map: Map<string, (value: unknown, row: Record<string, unknown>) => unknown | unknown[]> | undefined;
    for (const col of columns) {
      if (!col.field) continue;
      const extractor = this.getFilterExtractor(col);
      if (extractor) {
        if (!map) map = new Map();
        map.set(col.field, extractor);
      }
    }
    return map;
  }

  /**
   * Resolve a per-column filter-value extractor with documented precedence:
   * `filterValue` → `valueAccessor` → undefined (callers fall back to `row[field]`).
   */
  private getFilterExtractor(
    col: ColumnConfig,
  ): ((value: unknown, row: Record<string, unknown>) => unknown | unknown[]) | undefined {
    const { filterValue } = col;
    // Loading placeholders (ServerSide under `filterMode: 'local'`) hold no data; give
    // them the same `undefined` a plain field read would, without calling consumer code.
    if (filterValue) return (v, row) => (row.__loading === true ? undefined : filterValue(v, row));
    if (col.valueAccessor) return (_v, row) => resolveCellValue(row, col);
    return undefined;
  }

  // #region Internal State
  private filters: Map<string, FilterModel> = new Map();
  /** Set by `applyColumnState()` when a restore changed `filters`; consumed by `onColumnStateOrderApplied()`. */
  private columnStateFiltersChanged = false;
  /**
   * Restored filters whose column does not exist (yet), by field (#766). They are not active: the
   * first render that finds the column applies them (it may be inferred from the first rows, or
   * assigned in the same tick). A direct filter call, a new restore of the field or a reset discards them.
   */
  private awaitingColumn: Map<string, FilterModel> = new Map();
  private cachedResult: unknown[] | null = null;
  private cacheKey: string | null = null;
  private filterHandlerRequest = 0;
  /**
   * The pending `filterHandler` request, `null` when there is none. Its response predates the rows
   * changed in place since it started, so those replace the response's copies (#1054).
   */
  private pendingRequest: PendingFilterRequest | null = null;
  /**
   * Reference to the input rows used to compute {@link cachedResult}.
   * Upstream stages produce a new array when they reorder or reshape rows, but
   * the SAME array is passed through when nothing upstream changed it (core with
   * no sort, MultiSort with no model, ServerSide's `managedNodes`) — including
   * after an in-place mutation, so edit/revert/`cell-change` signals clear this
   * reference (see `attach`).
   */
  private cachedInputRows: readonly unknown[] | null = null;
  /**
   * Last pipeline input to {@link processRows} and the `sourceRows` it came from; the `filter-change`
   * row count (#856) is computed from it. A different `source` means `grid.rows` was replaced since.
   */
  private lastInput: { rows: readonly unknown[]; source: readonly unknown[] } | null = null;
  private openPanelField: string | null = null;
  private panelElement: HTMLElement | null = null;
  /** Element that owns the CSS/JS anchor name for the open header panel. */
  private panelAnchorElement: HTMLElement | null = null;
  /** Filter button that opened the panel. */
  private panelButtonElement: HTMLElement | null = null;
  private pendingFocusField: string | null = null;
  private panelHeaderPanel = false;
  private panelFlyoutClose: (() => void) | null = null;
  private searchText: Map<string, string> = new Map();
  private excludedValues: Map<string, Set<unknown>> = new Map();
  private panelAbortController: AbortController | null = null; // For panel-scoped listeners
  private panelOutsideCleanup: (() => void) | null = null;
  private closingFilterPanel = false;
  private globalStylesInjected = false;

  /**
   * Cache of `field -> ColumnConfig` lookups, built lazily on first use after
   * the columns array reference changes. Replaces O(n) `.find((c) => c.field === field)`
   * scans on every filter operation, panel render, and unique-value extraction — noticeable
   * on grids with many columns (50+).
   */
  private columnLookup: Map<string, ColumnConfig> | null = null;
  private columnLookupRef: readonly ColumnConfig[] | null = null;
  // #endregion

  /**
   * O(1) column lookup by field name. Rebuilds the cache when the underlying
   * `effectiveConfig.columns` array reference changes (the merge step always
   * produces a new array, so reference identity is a sufficient invalidation
   * signal — no need for explicit hooks).
   */
  private getColumnByField(field: string): ColumnConfig | undefined {
    const cols = this.grid.effectiveConfig?.columns as readonly ColumnConfig[] | undefined;
    if (!cols) return undefined;
    let lookup = this.columnLookup;
    if (cols !== this.columnLookupRef || !lookup) {
      lookup = new Map<string, ColumnConfig>();
      for (const c of cols) {
        if (c.field) lookup.set(c.field, c);
      }
      this.columnLookup = lookup;
      this.columnLookupRef = cols;
    }
    return lookup.get(field);
  }

  /**
   * Compute the inclusion (selected) map from the current filters and excluded values.
   * For `notIn` filters this is: uniqueValues \ excludedValues.
   * For `in` filters this is the filter's own value array (no data scan needed).
   * Only includes entries for fields that have a set filter.
   */
  private computeSelected(): Record<string, unknown[]> {
    const selected: Record<string, unknown[]> = {};

    // Collect `notIn` fields that need unique value lookups
    const notInFields: {
      field: string;
      filterValue?: (value: unknown, row: Record<string, unknown>) => unknown | unknown[];
    }[] = [];

    for (const [field, filter] of this.filters) {
      if (filter.type !== 'set') continue;
      if (filter.operator === 'in' && Array.isArray(filter.value)) {
        // For `in` filters, the selected values ARE the filter values — no data scan needed
        selected[field] = filter.value;
        continue;
      }
      if (filter.operator === 'notIn') {
        const col = this.getColumnByField(field);
        notInFields.push({ field, filterValue: col ? this.getFilterExtractor(col) : undefined });
      }
    }

    if (notInFields.length > 0) {
      // Single pass per row set: source rows, and generated rows for generated fields (#622)
      const source: typeof notInFields = [];
      const generated: typeof notInFields = [];
      for (const entry of notInFields) (this.isGeneratedField(entry.field) ? generated : source).push(entry);
      const uniqueMap = new Map([
        ...(source.length ? getUniqueValuesBatch(this.getDataRows(), source) : []),
        ...(generated.length ? getUniqueValuesBatch(this.getDataRows(true), generated) : []),
      ]);
      for (const { field } of notInFields) {
        const excluded = this.excludedValues.get(field);
        const unique = uniqueMap.get(field) ?? [];
        selected[field] = excluded ? unique.filter((v) => !excluded.has(v)) : unique;
      }
    }

    return selected;
  }

  /**
   * Sync excludedValues map from a filter model (for set filters).
   * For `notIn` filters, the excluded values are stored directly.
   * For `in` filters, the complement is computed (allUnique - inValues)
   * so that the filter panel UI can render checked/unchecked states correctly.
   */
  /**
   * Drop the memoized filtered result. Called whenever filter state or input
   * data changes, so the next {@link processRows} call recomputes.
   */
  private invalidateCache(): void {
    this.cachedResult = null;
    this.cacheKey = null;
    this.cachedInputRows = null;
  }

  /**
   * Emit `filter-change` to consumers and plugins, then optionally request a
   * column-state save. `silent` skips the public DOM event but still notifies
   * plugins via the internal plugin-event bus so they stay in sync.
   * Omit `filteredRowCount` on the local path: it is computed by an extra filter pass now (#856).
   */
  private notifyFilterChange(filters: FilterModel[], silent: boolean | undefined, filteredRowCount?: number): void {
    if (silent) {
      this.emitPluginEvent('filter-change', { filters });
      return;
    }
    this.broadcast<FilterChangeDetail>('filter-change', {
      filters,
      filteredRowCount: filteredRowCount ?? this.localFilteredRowCount(),
      selected: this.computeSelected(),
    });
    if (this.config.trackColumnState) {
      this.grid.requestStateChange?.();
    }
  }

  /**
   * Run the filter pass on the input of the last pipeline pass. When `grid.rows` was
   * replaced since (its render is still queued), count the new source rows instead.
   * The pass must not prime the cache: a same-tick `grid.columns` change (e.g. a new
   * `filterValue`) would otherwise make the next render serve a stale result. Nor may it activate
   * awaiting filters: the reported `filters` do not include them.
   */
  private localFilteredRowCount(): number {
    const { lastInput, sourceRows, cachedResult, cacheKey, cachedInputRows, awaitingColumn } = this;
    this.awaitingColumn = new Map();
    const count = this.processRows(lastInput?.source === sourceRows ? lastInput.rows : sourceRows).length;
    Object.assign(this, { lastInput, cachedResult, cacheKey, cachedInputRows, awaitingColumn });
    return count;
  }

  private syncExcludedValues(field: string, filter: FilterModel | null): void {
    if (!filter) {
      this.excludedValues.delete(field);
    } else if (filter.type === 'set' && filter.operator === 'notIn' && Array.isArray(filter.value)) {
      this.excludedValues.set(field, new Set(filter.value));
    } else if (filter.type === 'set' && filter.operator === 'in' && Array.isArray(filter.value)) {
      // For `in` filters we need the complement (excluded = allUnique - included)
      // so the filter panel can render correct checkbox states.
      if (this.isGeneratedField(field)) {
        this.excludedValues.delete(field);
        return;
      }
      // This requires data to be loaded. If no rows are available yet, defer —
      // the complement will be computed lazily when the panel opens.
      const sourceRows = this.getDataRows();
      if (!sourceRows || sourceRows.length === 0) {
        this.excludedValues.delete(field);
        return;
      }
      const inValues = filter.value as unknown[];
      const included: Set<unknown> = new Set(inValues.map((v) => (v == null ? BLANK_FILTER_VALUE : v)));
      const unique = this.getUniqueValues(field);
      const excluded: Set<unknown> = new Set(unique.filter((v) => !included.has(v)));
      this.excludedValues.set(field, excluded);
    } else if (filter.type === 'set') {
      // Other set operators may have different semantics; clear for safety
      this.excludedValues.delete(field);
    }
  }
  // #region Lifecycle
  /** @internal */
  override attach(grid: GridElement): void {
    super.attach(grid);
    this.injectGlobalStyles();
    const onRowsChanged = (rows: readonly unknown[]) => {
      this.cachedInputRows = null;
      rows.forEach((row) => this.pendingRequest?.changed.add(row));
    };
    // Both events also fire for a write of NaN over NaN, which changes nothing.
    const onValueChanged = ({ row, oldValue, newValue }: Pick<CellChangeDetail, 'row' | 'oldValue' | 'newValue'>) =>
      onRowsChanged(Object.is(oldValue, newValue) ? [] : [row]);
    this.on('cell-edit-committed', onValueChanged);
    this.on('cell-edit-reverted', ({ row, changed }: RevertedDetail) =>
      onRowsChanged(changed === true ? [row] : changed || []),
    );
    this.gridElement?.addEventListener(
      'cell-change',
      (event) => {
        if (!this.isOwnTarget(event)) return;
        onValueChanged((event as CustomEvent<CellChangeDetail>).detail);
      },
      { signal: this.disconnectSignal },
    );
  }

  /** @internal */
  override detach(): void {
    this.closeFilterPanel(false);
    ++this.filterHandlerRequest;
    this.pendingRequest = null;
    if (!this.grid.loading) this.gridElement?.removeAttribute('aria-busy');
    super.detach();
    this.filters.clear();
    this.awaitingColumn.clear();
    this.columnStateFiltersChanged = false;
    this.invalidateCache();
    this.lastInput = null;
    this.columnLookup = null;
    this.columnLookupRef = null;
    this.searchText.clear();
    this.excludedValues.clear();
  }
  // #endregion
  // #region Query System

  /**
   * Handle inter-plugin queries.
   * Contributes filter-related items to the header context menu.
   * @internal
   */
  override handleQuery(query: PluginQuery): unknown {
    if (query.type === 'filter:get-model') {
      // ServerSidePlugin enrichment: expose the active filter map keyed by field
      // for inclusion in `GetRowsParams.filterModel`. Returning `undefined` lets
      // the caller treat "no filter" identically to "plugin not loaded".
      if (!this.filters.size) return undefined;
      return Object.fromEntries(this.filters);
    }

    if (query.type === 'getContextMenuItems') {
      const params = query.context as ContextMenuParams;
      const column = params.column as ColumnConfig;
      if (!column?.field || !this.isColumnFilterable(column)) return undefined;
      const slot = !isUtilityColumn(column) && this.menuTarget(params.isHeader ? 'header' : 'cells');
      if (!params.isHeader) return slot ? this.cellMenuItems(params, column) : undefined;

      if (slot) {
        return [
          {
            id: 'filtering/open-filter-panel',
            label: this.t('filter.contextMenuLabel', 'Filters'),
            icon: this.menuIcon(),
            order: 20,
            action: () => undefined,
            subPanel: (container, ctx) => this.mountFlyoutPanel(column, container, ctx),
          },
        ] satisfies HeaderContextMenuItem[];
      }

      const [clearColumn, clearAll] = this.clearMenuItems(column.field);
      // One slot (#922): a lone applicable action renders inline, both share a flyout.
      if (clearColumn && clearAll) {
        return [
          {
            id: 'filtering/clear-filters',
            label: this.t('filter.clearFilters', 'Clear Filters'),
            icon: this.menuIcon('close'),
            order: 20,
            action: () => undefined,
            subMenu: [clearColumn, clearAll],
          },
        ] satisfies HeaderContextMenuItem[];
      }
      const lone = clearColumn ?? clearAll;
      return lone ? [lone] : undefined;
    }

    if (query.type === 'filter:get-predicate') {
      return this.compileGeneratedFilters(query.context as (field: string) => boolean);
    }
    if (query.type === 'rows:resolve-move') {
      // `processRows` serves the handler's cached result, so a manual reorder could not stick (#663).
      const op = (query.context as RowMoveQuery).op;
      return op === 'move' && this.config.filterHandler && this.filters.size ? false : undefined;
    }
    return undefined;
  }

  /**
   * Compile the active filters on generated fields that `select` accepts, for the plugin that
   * generates those rows (Pivot filters its aggregated rows after building them, #622).
   * `undefined` when none apply, or when an async `filterHandler` owns every filter.
   */
  private compileGeneratedFilters(
    select: (field: string) => boolean,
  ): ((row: Record<string, unknown>) => boolean) | undefined {
    if (this.config.filterHandler || !this.filters.size) return undefined;
    const filters = [...this.filters.values()].filter((f) => select(f.field) && this.isGeneratedField(f.field));
    if (!filters.length) return undefined;
    return compileFilters(filters, this.config.caseSensitive, this.getFilterValues());
  }

  /** Whether `showInContextMenu` enables the `header` or `cells` slot. */
  private menuTarget(target: 'header' | 'cells'): boolean {
    const option = this.config.showInContextMenu;
    return option && typeof option === 'object' ? !!option[target] : !!option;
  }

  /** The applicable clear actions for `field` — see {@link clearFilterItems}. */
  private clearMenuItems(field: string, clearColumnLabel?: string) {
    const t = this.translate;
    const clearColumn = () => this.clearFieldFilter(field);
    const clearAll = () => this.clearAllFilters();
    return clearFilterItems(
      t,
      this.filters.has(field),
      this.filters.size,
      clearColumn,
      clearAll,
      this.menuIcon('close'),
      clearColumnLabel,
    );
  }

  /**
   * The cell slot: `Filter ▸` with quick filters on the right-clicked cell's value, followed by
   * the applicable clear actions. The value is resolved like the panel's value list
   * (`filterValue` → `valueAccessor` → field, then `format`), so both produce the same filter.
   */
  private cellMenuItems(params: ContextMenuParams, column: ColumnConfig): HeaderContextMenuItem[] | undefined {
    const row = params.row as Record<string, unknown> | null;
    if (params.rowIndex < 0 || !row || row.__isGroupRow === true || row.__loading === true) return undefined;

    const field = column.field;
    const quick = resolveQuickFilter(column, row, this.getFilterExtractor(column), (error) =>
      this.warn(FORMAT_ERROR, `Format error in column '${field}' while labelling a filter value: ${error}`),
    );
    return quickFilterMenu(
      this.translate,
      quick,
      (filter) => this.applyQuickFilter(field, filter),
      (value) => this.excludeValue(field, value),
      this.clearMenuItems(field, this.t('filter.clearColumn', 'Clear Column Filter')),
      this.menuIcon(),
    );
  }

  /**
   * A menu slot's icon (#934, #938): the `gridConfig.icons.<key>` override, else the CSS default
   * (`data-icon="<key>"`) — `filter` like the header button, `close` for the clear actions.
   */
  private menuIcon(key: 'filter' | 'close' = 'filter'): string {
    return gridIconHTML(this.grid?.gridConfig?.icons, key);
  }

  /** Replace `field`'s filter, through the same path as the panel's Apply (incl. `filterHandler`). */
  private applyQuickFilter(field: string, filter: Omit<FilterModel, 'field'>): void {
    const model: FilterModel = { ...filter, field };
    this.filters.set(field, model);
    this.excludedValues.delete(field);
    this.syncExcludedValues(field, model);
    this.applyFiltersInternal();
  }

  /**
   * Untick `value` in `field`'s set filter, editing the filter's own value list so selections
   * outside the loaded rows survive: removed from an `in` list, added to a `notIn` list;
   * any other filter is replaced by `notIn [value]`.
   */
  private excludeValue(field: string, value: unknown): void {
    const current = this.filters.get(field);
    const list = current?.type === 'set' && Array.isArray(current.value) ? current.value : [];
    const op = current?.type === 'set' ? current.operator : undefined;
    if (op === 'in') {
      this.applyQuickFilter(field, {
        ...current,
        type: 'set',
        operator: 'in',
        value: list.filter((v) => ![value].includes(v ?? BLANK_FILTER_VALUE)), // SameValueZero, like the set predicate
      });
      return;
    }
    const excluded = op === 'notIn' ? list : [];
    const next = excluded.includes(value) ? excluded : [...excluded, value];
    this.applyQuickFilter(field, { ...(op === 'notIn' && current), type: 'set', operator: 'notIn', value: next });
  }

  /**
   * Mount `column`'s filter panel into a context-menu flyout. Closing the panel (Apply,
   * Clear, `closePanel()`) closes the menu; the returned cleanup — run by ContextMenu when
   * the flyout closes — tears the panel down without closing the menu again.
   */
  private mountFlyoutPanel(column: ColumnConfig, container: HTMLElement, ctx: ContextMenuSubPanelContext): () => void {
    const panel = this.openPanel(column.field, column, container, true);
    // A renderer that applied/closed synchronously already tore the panel down: close the menu too.
    if (this.panelElement !== panel) ctx.close();
    else this.panelFlyoutClose = ctx.close;
    return () => {
      if (this.panelElement !== panel) return;
      this.panelFlyoutClose = null;
      this.closeFilterPanel();
    };
  }

  // #endregion
  // #region Hooks
  /** @internal */
  override processRows(rows: readonly unknown[]): unknown[] {
    this.applyAwaitingFilters();
    this.lastInput = { rows, source: this.sourceRows };
    if (!this.filters.size) return rows as unknown[];
    const filterList = [...this.filters.values()];

    // If using async filterHandler, processRows becomes a passthrough
    // Actual filtering happens in applyFiltersAsync and rows are set directly on grid
    if (this.config?.filterHandler) {
      return rows as unknown[];
    }

    // A ServerSide data source in `filterMode: 'server'` already applied the
    // filter (via `getRows({ filterModel })`) with its own semantics, and its
    // loading placeholders must keep their slots. In `'local'` mode the loaded
    // rows are filtered here, but placeholders pass until their block loads so
    // the scroll height (and the fetch of the next block) survives (#520).
    const dataSourceMode = this.grid.query?.<'server' | 'local'>('datasource:filter-mode', null)?.[0];
    if (dataSourceMode === 'server') return rows as unknown[];
    const keep = dataSourceMode === 'local' ? isLoadingRow : undefined;

    // A generated field (e.g. Pivot's `k0|sales`) is absent from these source rows, so its filter
    // would drop every row; the generating plugin applies it to its own rows instead (#622).
    const sourceFilters = filterList.filter((f) => !this.isGeneratedField(f.field));

    // Check cache — also verify input rows haven't changed (e.g. due to sort).
    // Reference equality covers reorders/reshapes upstream; in-place mutations keep
    // the reference, so edit/revert/`cell-change` signals clear `cachedInputRows` (see attach).
    const newCacheKey = computeFilterCacheKey(sourceFilters);
    const inputUnchanged = rows === this.cachedInputRows;

    if (this.cacheKey === newCacheKey && this.cachedResult && inputUnchanged) {
      return this.cachedResult;
    }

    // When input rows changed, recompute excludedValues for `in` filters
    // so the filter panel checkboxes reflect newly appeared unique values.
    if (!inputUnchanged) {
      for (const [field, filter] of this.filters) {
        if (filter.type === 'set' && filter.operator === 'in') {
          this.syncExcludedValues(field, filter);
        }
      }
    }

    // Filter rows synchronously (worker support can be added later)
    const result = filterRows(
      rows as Record<string, unknown>[],
      sourceFilters,
      this.config.caseSensitive,
      this.getFilterValues(),
      keep,
    );

    // Update cache
    this.cachedResult = result;
    this.cacheKey = newCacheKey;
    this.cachedInputRows = rows;

    return result;
  }

  /** @internal */
  override afterRender(): void {
    const gridEl = this.gridElement;
    if (!gridEl) return;
    this.applyAwaitingFilters();

    // Find all header cells (using part attribute, not class)
    const headerCells = gridEl.querySelectorAll('[part~="header-cell"]');
    headerCells.forEach((cell) => {
      const colIndex = cell.getAttribute('data-col');
      // Own header cells only: a nested grid's cells share data-col indices (grid-pitfalls #13).
      if (colIndex === null || !isOwnTarget(gridEl, cell)) return;

      // Use visibleColumns since data-col is the index within _visibleColumns
      const col = this.visibleColumns[parseInt(colIndex, 10)] as ColumnConfig;
      if (!col || !this.isColumnFilterable(col)) return;

      // Skip utility columns (expander, selection checkbox, etc.)
      if (isUtilityColumn(col)) return;

      const field = col.field;
      if (!field) return;

      const hasFilter = this.filters.has(field);

      // Check if button already exists
      let filterBtn = cell.querySelector('.tbw-filter-btn') as HTMLButtonElement | null;

      if (filterBtn) {
        // Update active state and icon of existing button
        const wasActive = filterBtn.classList.contains('active');
        filterBtn.classList.toggle('active', hasFilter);
        (cell as HTMLElement).classList.toggle('filtered', hasFilter);
        if (hasFilter) {
          (cell as HTMLElement).setAttribute('aria-description', 'Filtered');
        } else {
          (cell as HTMLElement).removeAttribute('aria-description');
        }
        // Update icon if active state changed
        if (wasActive !== hasFilter) {
          this.setIcon(filterBtn, hasFilter ? 'filterActive' : 'filter');
        }
        this.keepPanelAnchor(field, filterBtn);
        this.restorePendingTrigger(field, filterBtn);
        return;
      }

      // Create filter button
      filterBtn = el('button', 'tbw-filter-btn');
      filterBtn.type = 'button';
      filterBtn.setAttribute('aria-label', `Filter ${col.header ?? field}`);
      filterBtn.setAttribute('aria-expanded', 'false');
      // Use grid icons configuration
      this.setIcon(filterBtn, hasFilter ? 'filterActive' : 'filter');

      // Mark button as active if filter exists
      if (hasFilter) {
        filterBtn.classList.add('active');
        (cell as HTMLElement).classList.add('filtered');
        (cell as HTMLElement).setAttribute('aria-description', 'Filtered');
      }

      filterBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleFilterPanel(field, col, filterBtn!);
      });

      // Insert before resize handle to maintain order: [label, sort-indicator, filter-btn, resize-handle]
      const resizeHandle = cell.querySelector('.resize-handle');
      if (resizeHandle) {
        cell.insertBefore(filterBtn, resizeHandle);
      } else {
        cell.appendChild(filterBtn);
      }
      this.keepPanelAnchor(field, filterBtn);
      this.restorePendingTrigger(field, filterBtn);
    });
  }

  // #endregion
  // #region Private Methods
  /**
   * Keep keyboard focus on a header trigger after its panel closed, across any number of header
   * renders (core's header-focus restoration skips filter buttons). Stays armed while the same
   * trigger owns focus, moves to a replacement only when focus was dropped, and is cancelled when
   * focus went to another control or intentionally left a connected trigger (`cancelPendingFocus`).
   */
  private restorePendingTrigger(field: string, button: HTMLElement): void {
    if (this.pendingFocusField !== field) return;
    filterPanelA11y.setFilterPanelTriggerClosed(button);
    if (isFocused(button)) button.classList.add('active');
    else if (focusWasDropped(button))
      filterPanelA11y.focusClosedFilterTrigger(button, () => this.cancelPendingFocus(field));
    else this.pendingFocusField = null;
  }

  private cancelPendingFocus(field: string | null): void {
    if (this.pendingFocusField === field) this.pendingFocusField = null;
  }
  /**
   * Keep an open header panel anchored to its column's current filter button. A header re-render
   * either resets the button's `.active` (which keeps it — the CSS anchor — visible) or rebuilds the
   * button entirely; either way the panel would lose its anchor and float unpositioned (#952).
   */
  private keepPanelAnchor(field: string, filterBtn: HTMLElement): void {
    const { panelElement: panel, panelButtonElement: current } = this;
    if (!panel || !current || this.openPanelField !== field) return;
    filterPanelA11y.setFilterPanelTriggerOpen(filterBtn, panel);
    if (current === filterBtn) return;
    this.panelAnchorElement?.style.removeProperty('anchor-name');
    this.panelButtonElement = filterBtn;
    this.panelAnchorElement = filterPanelA11y.positionFilterPanel(panel, filterBtn);
  }
  // #endregion
  // #region Public API
  /**
   * Set a filter on a specific field.
   * Pass null to remove the filter.
   * @param options - `{ silent: true }` applies the filter without emitting `filter-change`
   */
  setFilter(field: string, filter: Omit<FilterModel, 'field'> | null, options?: { silent?: boolean }): void {
    this.awaitingColumn.delete(field);
    if (filter === null) {
      this.filters.delete(field);
      this.syncExcludedValues(field, null);
    } else {
      const fullFilter = { ...filter, field };
      this.filters.set(field, fullFilter);
      this.syncExcludedValues(field, fullFilter);
    }
    if (!options?.silent) {
      const header = this.getColumnByField(field)?.header ?? field;
      announce(
        this.gridElement!,
        filter === null
          ? getA11yMessage(this.gridElement!, 'filterCleared', header)
          : getA11yMessage(this.gridElement!, 'filterApplied', header),
      );
    }
    if (this.config?.filterHandler) return this.applyFiltersInternal(options?.silent);
    this.invalidateCache();
    this.notifyFilterChange([...this.filters.values()], options?.silent);
    this.requestRender();
  }

  /**
   * Get the current filter for a field.
   */
  getFilter(field: string): FilterModel | undefined {
    return this.filters.get(field);
  }

  /**
   * Get all active filters.
   */
  getFilters(): FilterModel[] {
    return [...this.filters.values()];
  }

  /**
   * Alias for getFilters() to match functional API naming.
   */
  getFilterModel(): FilterModel[] {
    return this.getFilters();
  }

  /**
   * Set filters from an array (replaces all existing filters).
   * @param options - `{ silent: true }` applies filters without emitting `filter-change`
   */
  setFilterModel(filters: FilterModel[], options?: { silent?: boolean }): void {
    this.filters.clear();
    this.awaitingColumn.clear();
    this.excludedValues.clear();
    for (const filter of filters) {
      this.filters.set(filter.field, filter);
      this.syncExcludedValues(filter.field, filter);
    }
    if (this.config?.filterHandler) return this.applyFiltersInternal(options?.silent);
    this.invalidateCache();
    this.notifyFilterChange([...this.filters.values()], options?.silent);
    this.requestRender();
  }

  /**
   * Clear all filters.
   * @param options - `{ silent: true }` clears filters without emitting `filter-change`
   */
  clearAllFilters(options?: { silent?: boolean }): void {
    this.filters.clear();
    this.awaitingColumn.clear();
    this.excludedValues.clear();
    this.searchText.clear();

    this.applyFiltersInternal(options?.silent);
    if (!options?.silent) announce(this.gridElement!, getA11yMessage(this.gridElement!, 'allFiltersCleared'));
  }

  /**
   * Clear filter for a specific field.
   * @param options - `{ silent: true }` clears filter without emitting `filter-change`
   */
  clearFieldFilter(field: string, options?: { silent?: boolean }): void {
    this.filters.delete(field);
    this.awaitingColumn.delete(field);
    this.excludedValues.delete(field);
    this.searchText.delete(field);

    this.applyFiltersInternal(options?.silent);
    if (!options?.silent) {
      const header = this.getColumnByField(field)?.header ?? field;
      announce(this.gridElement!, getA11yMessage(this.gridElement!, 'filterCleared', header));
    }
  }

  /**
   * Check if a field has an active filter.
   */
  isFieldFiltered(field: string): boolean {
    return this.filters.has(field);
  }

  /**
   * Get the count of filtered rows (from cache).
   */
  getFilteredRowCount(): number {
    return this.config?.filterHandler ? this.sourceRows.length : (this.cachedResult?.length ?? this.rows.length);
  }

  /**
   * Get all active filters (alias for getFilters).
   */
  getActiveFilters(): FilterModel[] {
    return this.getFilters();
  }

  /**
   * Get unique values for a field (for set filter dropdowns).
   *
   * Prefers `sourceRows` (raw user input). When the user does not own the data
   * (e.g. `ServerSidePlugin` is active and `sourceRows` is empty), falls back
   * to the processed `rows` with placeholder/loading rows excluded so users get
   * filter values for whatever has been loaded so far.
   *
   * When a column has `filterValue`, individual extracted values are returned;
   * otherwise a `valueAccessor` column returns its accessor values.
   */
  getUniqueValues(field: string): unknown[] {
    const col = this.getColumnByField(field);
    // Same extractor precedence as filtering itself: filterValue → valueAccessor → field.
    const getter = col ? this.getFilterExtractor(col) : undefined;
    return getUniqueValues(this.getDataRows(this.isGeneratedField(field)), field, getter);
  }

  /**
   * Get a fresh snapshot of the values currently available in a field's filter panel.
   *
   * In cascading mode, local values are derived after applying every active filter
   * except the field's own filter. When configured, `valuesHandler` is used instead;
   * its failures are propagated to the caller.
   *
   * Local cascading is unavailable with a custom `filterHandler` or ServerSide
   * `filterMode: 'server'`; provide `valuesHandler` to derive values from other filters.
   *
   * Unlike {@link getUniqueValues}, this method reflects cascading panel values.
   * Consumers can refresh their snapshot on `filter-change` and after updating grid data.
   *
   * @param field The column field whose filter-panel values to retrieve.
   * @returns A promise that resolves to the current panel values.
   * @throws If `field` does not match a configured column, or if `valuesHandler` rejects.
   * @since 3.14.0
   */
  async getFilterPanelValues(field: string): Promise<unknown[]> {
    const column = this.getColumnByField(field);
    if (!column) {
      throw new Error(`Cannot get filter panel values for unknown field '${field}'`);
    }

    if (this.config.valuesHandler) {
      const entries = await this.config.valuesHandler(field, column, { filters: this.getOtherActiveFilters(field) });
      return normalizeValuesHandlerResult(entries, !this.getFilterExtractor(column)).values;
    }

    return getUniqueValues(this.getPanelValueRows(field), field, this.getFilterExtractor(column));
  }

  /**
   * Get set filters whose exclusion/inclusion list no longer matches any values
   * in the current data, effectively selecting zero rows.
   *
   * - `notIn`: stale when every current unique value is in the exclusion list (selected count = 0)
   * - `in`: stale when none of the included values exist in the current data
   */
  getStaleFilters(): FilterModel[] {
    const stale: FilterModel[] = [];
    for (const [field, filter] of this.filters) {
      if (filter.type !== 'set') continue;
      const unique = this.getUniqueValues(field);

      if (filter.operator === 'notIn' && Array.isArray(filter.value)) {
        const excluded = new Set(filter.value);
        const selectedCount = unique.filter((v) => !excluded.has(v)).length;
        if (selectedCount === 0) stale.push(filter);
      } else if (filter.operator === 'in' && Array.isArray(filter.value)) {
        const included = new Set(filter.value);
        const matchCount = unique.filter((v) => included.has(v)).length;
        if (matchCount === 0) stale.push(filter);
      }
    }
    return stale;
  }

  /**
   * Get the current blank mode for a field.
   * - `'all'` — no blank filter active
   * - `'blanksOnly'` — `blank` operator active
   * - `'nonBlanksOnly'` — `notBlank` operator active
   */
  getBlankMode(field: string): BlankMode {
    const filter = this.filters.get(field);
    if (filter?.operator === 'blank') return 'blanksOnly';
    if (filter?.operator === 'notBlank') return 'nonBlanksOnly';
    return 'all';
  }

  /**
   * Toggle blank filter mode for a field.
   *
   * Handles transitions:
   * - `'all'` → clears the filter entirely
   * - `'blanksOnly'` → sets `blank` operator, stashing any active filter in `valueTo`
   * - `'nonBlanksOnly'` → sets `notBlank` operator, stashing any active filter in `valueTo`
   *
   * When switching back to `'all'`, the stashed filter (if any) is restored.
   */
  toggleBlankFilter(field: string, mode: BlankMode): void {
    if (mode === 'all') {
      // Restore stashed filter if one was preserved
      const currentFilter = this.filters.get(field);
      if (currentFilter?.valueTo && typeof currentFilter.valueTo === 'object') {
        const stashed = currentFilter.valueTo as Omit<FilterModel, 'field'>;
        this.setFilter(field, stashed);
      } else {
        this.setFilter(field, null);
      }
      return;
    }

    const currentFilter = this.filters.get(field);
    // Stash the current non-blank filter so it can be restored
    const stash =
      currentFilter && currentFilter.operator !== 'blank' && currentFilter.operator !== 'notBlank'
        ? {
            type: currentFilter.type,
            operator: currentFilter.operator,
            value: currentFilter.value,
            valueTo: currentFilter.valueTo,
          }
        : currentFilter?.valueTo; // Preserve existing stash when toggling between blank modes

    this.setFilter(field, {
      type: currentFilter?.type ?? 'text',
      operator: mode === 'blanksOnly' ? 'blank' : 'notBlank',
      value: '',
      valueTo: stash,
    });
  }

  /**
   * Copy CSS classes and data attributes from grid to filter panel.
   * This ensures theme classes (e.g., .eds-theme) cascade to the panel.
   */
  // #endregion
  // #region Private Methods
  private copyGridThemeContext(panel: HTMLElement): void {
    const gridEl = this.gridElement;
    if (!gridEl) return;

    // Copy all CSS classes from grid to panel (except internal ones)
    for (const className of gridEl.classList) {
      // Skip internal classes that shouldn't be copied
      if (className.startsWith('tbw-') || className === 'selecting') continue;
      panel.classList.add(className);
    }

    // Copy data-theme attribute if present
    const theme = gridEl.dataset.theme;
    if (theme) {
      panel.dataset.theme = theme;
    }
  }

  /**
   * Inject global styles for filter panels rendered in light DOM.
   */
  private injectGlobalStyles(): void {
    if (this.globalStylesInjected) return;
    this.globalStylesInjected = true;
    // Only inject if we have valid CSS text (Vite's ?inline import)
    // When importing from source without Vite, the import is a module object, not a string
    if (typeof filterPanelStyles === 'string' && filterPanelStyles) {
      filterPanelA11y.ensureFilterPanelStyles(document, filterPanelStyles);
    }
  }

  /**
   * Toggle the filter panel for a field
   */
  private toggleFilterPanel(field: string, column: ColumnConfig, buttonEl: HTMLElement): void {
    // Close if already open (a context-menu flyout panel is replaced by the header one instead)
    if (this.openPanelField === field && !this.panelFlyoutClose) {
      this.closeFilterPanel();
      return;
    }
    this.openPanel(field, column, buttonEl);
  }

  /**
   * Open the filter panel for `field`, closing any open one. Both hosts share this builder,
   * so the panel looks and behaves the same in each:
   * - header button (`host` = the button): appended to the trigger's open shadow root,
   *   or to `document.body` otherwise, anchored below the header and closed on outside press;
   * - context-menu flyout (`host` = the flyout container, `inFlyout`): appended inline —
   *   ContextMenu owns positioning and dismissal.
   */
  private openPanel(field: string, column: ColumnConfig, host: HTMLElement, inFlyout = false): HTMLElement {
    this.closeFilterPanel(false);
    this.panelHeaderPanel = !inFlyout;

    const panel = filterPanelA11y.createFilterPanel(inFlyout ? undefined : () => this.closeFilterPanel());
    // Copy theme classes from grid to panel for proper theming
    this.copyGridThemeContext(panel);
    // Add animation class if animations are enabled
    if (this.isAnimationEnabled) {
      panel.classList.add('tbw-filter-panel-animated');
    }
    this.panelElement = panel;
    this.openPanelField = field;

    // If using async valuesHandler, show loading state while the values are fetched
    if (this.config.valuesHandler) {
      if (!inFlyout) {
        panel.tabIndex = -1;
        panel.focus();
      }
      panel.innerHTML = '<div class="tbw-filter-loading">Loading...</div>';
    }

    // Attach BEFORE rendering content so getListItemHeight() can read CSS variables from computed styles.
    if (inFlyout) {
      panel.classList.add('tbw-filter-panel-flyout');
      host.appendChild(panel);
    } else {
      filterPanelA11y.setFilterPanelTriggerOpen(host, panel);
      this.panelButtonElement = host;
      filterPanelA11y.appendFilterPanel(host, panel, filterPanelStyles);
      this.promoteToTopLayer(panel);
      this.panelAnchorElement = filterPanelA11y.positionFilterPanel(panel, host);
      const { signal } = (this.panelAbortController = new AbortController());
      this.panelOutsideCleanup = closeOnOutsidePress(
        panel,
        () => this.panelButtonElement ?? host,
        () => this.closeFilterPanel(false),
        signal,
      );
    }

    // Cascade status belongs to the value snapshot: Apply must not re-evaluate it after other filters changed.
    const cascaded = this.panelValuesAreCascaded(field);
    if (this.config.valuesHandler) {
      if (!inFlyout) {
        panel.tabIndex = -1;
        panel.focus();
      }
      this.config
        .valuesHandler(field, column, { filters: this.getOtherActiveFilters(field) })
        .then((entries) => {
          // Bail when this panel was closed (or replaced) meanwhile
          if (this.panelElement !== panel) return;
          panel.innerHTML = '';
          const { values, labels } = normalizeValuesHandlerResult(entries, !this.getFilterExtractor(column));
          const panelRoot = panel.getRootNode() as Document | ShadowRoot;
          this.renderPanelContent(field, column, panel, values, cascaded, { labels }, panelRoot.activeElement === panel);
        })
        .catch((error: unknown) => {
          if (this.panelElement !== panel) return;
          panel.innerHTML = '';
          this.warn(
            `valuesHandler failed for field '${field}': ${error instanceof Error ? error.message : String(error)}`,
          );
        });
      return panel;
    }

    // Sync path: get unique values from locally available rows (raw input or
    // plugin-managed processed rows when a plugin owns the data, e.g. ServerSide).
    // The first row per value lets the panel call `column.format(value, row)` with a real row.
    const rowsByValue = new Map<unknown, Record<string, unknown>>();
    const uniqueValues = getUniqueValues(
      this.getPanelValueRows(field),
      field,
      this.getFilterExtractor(column),
      rowsByValue,
    );
    this.renderPanelContent(field, column, panel, uniqueValues, cascaded, { rows: rowsByValue });
    return panel;
  }

  /**
   * The panel's excluded-value set for `field`, created on first use. An `in` filter stores its
   * complement against `uniqueValues`: generated values can change without a source-row change, and
   * `valuesHandler` values are not the loaded rows, so those complements refresh on every panel
   * open; other source-field complements initialize once.
   */
  private resolveCascadingExcludedValues(
    currentFilter: FilterModel | undefined,
    uniqueValues: unknown[],
  ): Set<unknown> | null {
    if (
      this.config.valuesMode !== 'cascading' ||
      (currentFilter?.operator !== 'in' && currentFilter?.operator !== 'notIn')
    ) return null;
    if (currentFilter.operator === 'in' && Array.isArray(currentFilter.value)) {
      const included = new Set<unknown>(
        currentFilter.value.map((value) => (value == null ? BLANK_FILTER_VALUE : value)),
      );
      const excluded = new Set(uniqueValues.filter((value) => !included.has(value)));
      this.excludedValues.set(currentFilter.field, excluded);
      return excluded;
    }
    if (currentFilter.operator === 'notIn' && Array.isArray(currentFilter.value)) {
      const excluded = new Set(currentFilter.value);
      const visibleExcluded = new Set(uniqueValues.filter((value) => excluded.has(value)));
      this.excludedValues.set(currentFilter.field, excluded);
      return visibleExcluded;
    }
    return null;
  }

  private resolveExcludedValues(field: string, uniqueValues: unknown[]): Set<unknown> {
    const currentFilter = this.filters.get(field);
    const cascadingExcluded = this.resolveCascadingExcludedValues(currentFilter, uniqueValues);
    if (cascadingExcluded) return cascadingExcluded;
    if (
      currentFilter?.operator === 'in' &&
      currentFilter.type === 'set' &&
      Array.isArray(currentFilter.value) &&
      (this.isGeneratedField(field) || !!this.config.valuesHandler || !this.excludedValues.has(field))
    ) {
      const included = new Set<unknown>(currentFilter.value.map((v) => (v == null ? BLANK_FILTER_VALUE : v)));
      this.excludedValues.set(field, new Set(uniqueValues.filter((v) => !included.has(v))));
    }
    let excludedSet = this.excludedValues.get(field);
    if (!excludedSet) {
      excludedSet = new Set();
      this.excludedValues.set(field, excludedSet);
    }
    return excludedSet;
  }

  /**
   * Render filter panel content with given values
   */
  private renderPanelContent(
    field: string,
    column: ColumnConfig,
    panel: HTMLElement,
    uniqueValues: unknown[],
    cascaded: boolean,
    labelSource: Omit<FilterValueLabelSource, 'onFormatError'>,
    moveFocus = true,
  ): void {
    const excludedSet = this.resolveExcludedValues(field, uniqueValues);

    // Get current search text
    const currentSearchText = this.searchText.get(field) ?? '';

    // Create panel params for custom renderer
    const params: FilterPanelParams = {
      field,
      column,
      uniqueValues,
      excludedValues: excludedSet,
      searchText: currentSearchText,
      currentFilter: this.filters.get(field),
      applySetFilter: (excluded: unknown[], valueTo?: unknown) => {
        this.closeAfterFilterChange(field, () =>
          this.applySetFilter(field, excluded, valueTo, uniqueValues, cascaded),
        );
      },
      applyTextFilter: (operator, value, valueTo) => {
        this.closeAfterFilterChange(field, () => this.applyTextFilter(field, operator, value, valueTo));
      },
      clearFilter: () => {
        this.closeAfterFilterChange(field, () => this.clearFieldFilter(field));
      },
      closePanel: () => this.closeFilterPanel(),
      t: this.translate,
    };

    // Use custom renderer or default
    // Custom renderer can return undefined to fall back to default panel for specific columns
    // Resolution order: plugin config → typeDefaults (gridConfig, then framework adapter) → built-in
    let usedCustomRenderer = false;

    // 1. Check plugin-level filterPanelRenderer
    if (this.config.filterPanelRenderer) {
      this.config.filterPanelRenderer(panel, params);
      // If renderer added content to panel, it handled rendering
      usedCustomRenderer = panel.children.length > 0;
    }

    // 2. Check typeDefaults for this column's type: gridConfig first, then the
    //    framework adapter's app-level defaults (GridTypeProvider / provideGridTypeDefaults).
    //    The header panel may live outside the grid element, so the adapter needs the owning grid explicitly.
    if (!usedCustomRenderer && column.type) {
      const filterPanelRenderer =
        this.grid.effectiveConfig.typeDefaults?.[column.type]?.filterPanelRenderer ??
        this.grid.__frameworkAdapter?.getTypeDefault?.(column.type, this.gridElement)?.filterPanelRenderer;
      if (filterPanelRenderer) {
        filterPanelRenderer(panel, params);
        usedCustomRenderer = panel.children.length > 0;
      }
    }

    // 3. Fall back to built-in type-specific panel renderers
    //    filterType takes precedence over column.type so consumers can
    //    e.g. show a set filter for a numeric column.
    if (!usedCustomRenderer) {
      const columnType = column.filterType ?? column.type;
      if (columnType === 'number') {
        renderNumberFilterPanel(panel, params, uniqueValues, this.filters);
      } else if (columnType === 'date') {
        renderDateFilterPanel(panel, params, uniqueValues, this.filters);
      } else {
        renderDefaultFilterPanel(
          panel,
          params,
          uniqueValues,
          excludedSet,
          { caseSensitive: this.config.caseSensitive, debounceMs: this.config.debounceMs },
          this.searchText,
          {
            ...labelSource,
            onFormatError: (error) =>
              this.warn(FORMAT_ERROR, `Format error in column '${field}' while labelling filter values: ${error}`),
          },
        );
      }
    }
    if (moveFocus && this.panelHeaderPanel && this.panelElement === panel) {
      filterPanelA11y.focusFirstFilterPanelControl(panel);
    }
  }

  /**
   * Promote the (already-appended) panel into the top layer via the Popover API.
   * Top-layer placement keeps the panel above dialog/overlay stacking contexts.
   */
  private promoteToTopLayer(panel: HTMLElement): void {
    if (typeof panel.showPopover !== 'function') return;
    panel.setAttribute('popover', 'manual');
    try {
      panel.showPopover();
    } catch {
      // Not connected or already open — ignore.
    }
  }

  /** Hide a panel previously promoted with {@link promoteToTopLayer}. */
  private dismissTopLayer(panel: HTMLElement): void {
    if (panel.hasAttribute('popover') && typeof panel.hidePopover === 'function') {
      try {
        panel.hidePopover();
      } catch {
        // Not currently shown — ignore.
      }
    }
  }

  /** Apply a panel mutation, then close and restore the filter trigger. */
  private closeAfterFilterChange(field: string, change: () => void): void {
    change();
    this.closeFilterPanel();
  }

  /** Close the filter panel and optionally restore focus to the header trigger. */
  private closeFilterPanel(restoreFocus = true): void {
    if (this.closingFilterPanel) return;
    this.closingFilterPanel = true;
    if (!restoreFocus) this.pendingFocusField = null;
    const flyoutClose = this.panelFlyoutClose;
    this.panelFlyoutClose = null;
    const field = this.openPanelField;
    if (restoreFocus && this.panelHeaderPanel && field) this.pendingFocusField = field;
    const panel = this.panelElement;
    if (panel) {
      this.dismissTopLayer(panel);
      this.grid.__frameworkAdapter?.unmount?.(panel);
      panel.remove();
    }
    if (this.panelAnchorElement) {
      this.panelAnchorElement.style.removeProperty('anchor-name');
    }
    this.panelAnchorElement = null;
    if (this.panelButtonElement) {
      const button = this.panelButtonElement;
      if (!field || !this.filters.has(field)) button.classList.remove('active');
      filterPanelA11y.setFilterPanelTriggerClosed(button);
      if (restoreFocus && this.panelHeaderPanel && button.isConnected) {
        filterPanelA11y.focusClosedFilterTrigger(button, () => this.cancelPendingFocus(field));
      }
    }
    this.panelElement = null;
    this.panelButtonElement = null;
    this.openPanelField = null;
    this.panelOutsideCleanup?.();
    this.panelOutsideCleanup = null;
    this.panelAbortController?.abort();
    this.panelAbortController = null;
    flyoutClose?.();
    this.closingFilterPanel = false;
  }

  /**
   * Apply a set filter from the panel's excluded (unchecked) values.
   * Preserves the original operator: if the current filter uses `in`,
   * the included values are computed and stored as `in`; otherwise `notIn` is used.
   * `uniqueValues` = the values the panel listed (e.g. from `valuesHandler`); defaults to the loaded rows'.
   */
  private mergeCascadingSetFilter(
    currentFilter: FilterModel | undefined,
    excluded: unknown[],
    uniqueValues: unknown[],
  ): { type: FilterModel['type']; operator: 'in' | 'notIn'; value: unknown[]; excluded: unknown[] } | null {
    if (
      this.config.valuesMode !== 'cascading' ||
      (currentFilter?.operator !== 'in' && currentFilter?.operator !== 'notIn')
    ) return null;
    const visible = new Set(uniqueValues);
    if (currentFilter.operator === 'in' && Array.isArray(currentFilter.value)) {
      const prevIncluded = new Set<unknown>(
        currentFilter.value.map((value) => (value == null ? BLANK_FILTER_VALUE : value)),
      );
      const panelExcluded = new Set(excluded);
      const included = new Set<unknown>([
        ...[...prevIncluded].filter((value) => !visible.has(value)),
        ...[...visible].filter((value) => !panelExcluded.has(value)),
      ]);
      return {
        type: currentFilter.type,
        operator: 'in',
        value: [...included],
        excluded: [...visible].filter((value) => !included.has(value)),
      };
    }
    if (currentFilter.operator === 'notIn' && Array.isArray(currentFilter.value)) {
      const prevExcluded = new Set<unknown>(currentFilter.value);
      const mergedExcluded = [
        ...[...prevExcluded].filter((value) => !visible.has(value)),
        ...excluded.filter((value) => visible.has(value)),
      ];
      return { type: currentFilter.type, operator: 'notIn', value: mergedExcluded, excluded: mergedExcluded };
    }
    return null;
  }

  /**
   * First cascading apply (no `in`/`notIn` yet) while other filters narrowed the panel: a `notIn`
   * complement would let every value hidden by those filters back in once they widen, so store the
   * checked values instead (#1030). Columns whose `filterValue` yields several values per cell keep
   * `notIn`: there `in` would keep rows that also carry an unchecked value.
   */
  private cascadedFirstInclusion(
    field: string,
    currentFilter: FilterModel | undefined,
    excluded: unknown[],
    uniqueValues: unknown[],
    cascaded: boolean,
  ): FilterModel | null {
    if (!excluded.length || currentFilter?.operator === 'in' || currentFilter?.operator === 'notIn') return null;
    if (!cascaded || this.hasMultiValueCells(field)) return null;
    const excludedSet = new Set(excluded);
    return { field, type: 'set', operator: 'in', value: uniqueValues.filter((value) => !excludedSet.has(value)) };
  }

  /** Whether any loaded row's `filterValue` extracts more than one value for `field`. */
  private hasMultiValueCells(field: string): boolean {
    const column = this.getColumnByField(field);
    const extract = column?.filterValue && this.getFilterExtractor(column);
    if (!extract) return false;
    const read = createFieldReader(field);
    return (this.getLocalModeInputRows() ?? this.getDataRows()).some((row) => {
      const values = extract(read(row), row);
      return Array.isArray(values) && values.length > 1;
    });
  }

  /** `cascaded` = whether other filters narrowed `uniqueValues` when the panel captured them. */
  private applySetFilter(
    field: string,
    excluded: unknown[],
    valueTo?: unknown,
    uniqueValues?: unknown[],
    cascaded = this.panelValuesAreCascaded(field),
  ): void {
    const { filter, panelExcluded } = this.resolveSetFilter(field, excluded, uniqueValues, cascaded);
    // Panel checkbox state
    this.excludedValues.set(field, new Set(panelExcluded));
    if (filter) this.filters.set(field, valueTo !== undefined ? { ...filter, valueTo } : filter);
    else this.filters.delete(field);
    this.applyFiltersInternal();
  }

  /** The filter a set-panel apply stores (`null` = no filter) and the panel's resulting excluded values. */
  private resolveSetFilter(
    field: string,
    excluded: unknown[],
    uniqueValues: unknown[] | undefined,
    cascaded: boolean,
  ): { filter: FilterModel | null; panelExcluded: unknown[] } {
    const currentFilter = this.filters.get(field);
    const cascading = uniqueValues ? this.mergeCascadingSetFilter(currentFilter, excluded, uniqueValues) : null;
    if (cascading) {
      const { excluded: panelExcluded, ...model } = cascading;
      const cleared = model.operator === 'notIn' && model.value.length === 0;
      return { filter: cleared ? null : { field, ...model }, panelExcluded };
    }
    const firstInclusion = uniqueValues && this.cascadedFirstInclusion(field, currentFilter, excluded, uniqueValues, cascaded);
    if (firstInclusion) return { filter: firstInclusion, panelExcluded: excluded };
    // No exclusions = no filter
    if (!excluded.length) return { filter: null, panelExcluded: excluded };
    // Preserve the original operator through the panel round-trip
    if (currentFilter?.operator === 'in') {
      const excludedSet = new Set(excluded);
      const value = (uniqueValues ?? this.getUniqueValues(field)).filter((v) => !excludedSet.has(v));
      return { filter: { field, type: 'set', operator: 'in', value }, panelExcluded: excluded };
    }
    return { filter: { field, type: 'set', operator: 'notIn', value: excluded }, panelExcluded: excluded };
  }

  /**
   * Apply a text/number/date filter.
   * Resolves the filter type from the column definition so that numeric and
   * date operators use the correct type in the filter model.
   */
  private applyTextFilter(
    field: string,
    operator: FilterModel['operator'],
    value: string | number,
    valueTo?: string | number,
  ): void {
    const col = this.getColumnByField(field);
    const type = col?.filterType ?? (col?.type as FilterModel['type']) ?? 'text';

    this.filters.set(field, {
      field,
      type,
      operator,
      value,
      valueTo,
    });

    this.applyFiltersInternal();
  }

  /**
   * Internal method to apply filters (sync or async based on config)
   * @param silent - When true, suppress the `filter-change` consumer event
   * @param notifyChange - Set false when an existing synchronous notification already covers this change
   */
  private applyFiltersInternal(silent?: boolean, notifyChange = true): void {
    this.invalidateCache();
    const filterList = [...this.filters.values()];
    if (this.config.filterHandler) {
      const request = ++this.filterHandlerRequest;
      const sourceRows = this.sourceRows;
      const getRowId = this.grid.effectiveConfig?.getRowId;
      const pending: PendingFilterRequest = {
        // A copy, so that `ids` still lines up when the handler sorts `currentRows` in place.
        sourceRows: sourceRows.slice(),
        ids: sourceRows.map((row) => tryResolveRowId(row, getRowId)),
        changed: new Set(),
      };
      this.pendingRequest = pending;
      // Ends the pending state; false when `grid.rows` was replaced meanwhile, which makes the outcome obsolete.
      const settle = (): boolean => {
        this.pendingRequest = null;
        if (!this.grid.loading) this.gridElement.removeAttribute('aria-busy');
        return sourceRows === this.sourceRows;
      };
      this.gridElement.setAttribute('aria-busy', 'true');
      settleAsyncFilterHandler(
        () => this.config.filterHandler!(filterList, this.sourceRows as unknown[]),
        () => request === this.filterHandlerRequest,
        (result) => {
          if (!settle()) return;
          const rows = keepChangedRows(result, pending, getRowId);
          this.grid.rows = rows;
          if (!notifyChange) this.emitPluginEvent('filter-result-commit', {});
          if (notifyChange) this.notifyFilterChange(filterList, silent, rows.length);
          this.requestRender();
        },
        (error) => {
          if (!settle()) return;
          this.warn(`filterHandler failed: ${error instanceof Error ? error.message : String(error)}`);
          this.requestRender();
        },
      );
      return;
    }

    // Sync path: emit event and re-render (processRows will handle filtering)
    if (notifyChange) this.notifyFilterChange(filterList, silent);
    this.requestRender();
  }

  /**
   * Return filter state for a column if it has an active filter.
   * Only contributes state when `trackColumnState` is enabled.
   * @internal
   */
  // #endregion
  // #region Column State Hooks
  override getColumnState(field: string): Partial<ColumnState> | undefined {
    if (!this.config.trackColumnState) return undefined;

    const filterModel = this.filters.get(field);
    if (!filterModel) return undefined;

    return {
      filter: {
        type: filterModel.type,
        operator: filterModel.operator,
        value: copyColumnStateFilterValue(filterModel.value),
        valueTo: copyColumnStateFilterValue(filterModel.valueTo),
      },
    };
  }

  /**
   * Apply filter state from column state.
   * Only applies state when `trackColumnState` is enabled. A filter for a column the grid does not
   * have could never be cleared from the header, so it waits in `awaitingColumn` instead (#766).
   * @internal
   */
  override applyColumnState(field: string, state: ColumnState): void {
    if (!this.config.trackColumnState) return;
    this.awaitingColumn.delete(field);

    const { filter } = state;
    if (filter) {
      // Reconstruct the FilterModel from the stored state
      const filterModel: FilterModel = {
        field,
        type: filter.type,
        operator: filter.operator as FilterModel['operator'],
        value: copyColumnStateFilterValue(filter.value),
        valueTo: copyColumnStateFilterValue(filter.valueTo),
      };
      if (this.hasColumn(field)) return this.restoreFilter(filterModel);
      this.awaitingColumn.set(field, filterModel);
    }

    // No filter, or none that can apply yet: the state still replaces the current one.
    if (this.filters.delete(field)) {
      this.syncExcludedValues(field, null);
      this.columnStateFiltersChanged = true;
      this.invalidateCache();
    }
  }

  /** Activate a filter from column state, flagging it for {@link onColumnStateOrderApplied} if it changed anything. */
  private restoreFilter(filterModel: FilterModel): void {
    const { field } = filterModel;
    const previous = this.filters.get(field);
    if (previous && sameFilterState(previous, filterModel)) return;

    this.filters.set(field, filterModel);
    this.syncExcludedValues(field, filterModel);
    this.columnStateFiltersChanged = true;
    // Invalidate cache so filter is reapplied
    this.invalidateCache();
  }

  /**
   * Whether `field` is a configured column, visible or not, including one that Pivot currently
   * replaces (its filter still applies to the source rows), or a field Pivot generates. A generated
   * field without a column is harmless locally, where its filter stays dormant (#622), but a
   * `filterHandler` gets every active filter: there it must be a column of the current output.
   */
  private hasColumn(field: string): boolean {
    return (
      !!this.getColumnByField(field) ||
      (!this.config.filterHandler && this.isGeneratedField(field)) ||
      this.queryBoolean('columns:is-replaced', field)
    );
  }

  /**
   * Activate the awaiting filters whose column exists by now. Runs in the row pass, which already
   * filters with them, and after the render, for columns built from the rows (Pivot). The
   * notification follows in a microtask, once the render is done.
   */
  private applyAwaitingFilters(): void {
    for (const [field, filterModel] of this.awaitingColumn) {
      if (!this.hasColumn(field)) continue;
      this.awaitingColumn.delete(field);
      this.restoreFilter(filterModel);
      queueMicrotask(() => this.onColumnStateOrderApplied());
    }
  }

  /**
   * Re-filter and notify plugins once per column-state restore that changed the filter model, so
   * a server-side data source refetches with it (#647). Requests the render itself: core only
   * restyles after a restore that left order, visibility and sort alone (#766). Plugin bus only: a
   * restore is not a user edit, so no public `filter-change` and no state-change request.
   * @internal
   */
  override onColumnStateOrderApplied(reset?: boolean): void {
    if (reset) this.awaitingColumn.clear();
    if (!this.columnStateFiltersChanged) return;
    this.columnStateFiltersChanged = false;
    if (this.config.filterHandler) {
      this.applyFiltersInternal(true, false);
    } else {
      ++this.filterHandlerRequest;
      if (!this.grid.loading) this.gridElement?.removeAttribute('aria-busy');
      this.requestRender();
    }
    this.emitPluginEvent('filter-change', { filters: [...this.filters.values()], source: 'column-state' });
  }
  // #endregion
}
