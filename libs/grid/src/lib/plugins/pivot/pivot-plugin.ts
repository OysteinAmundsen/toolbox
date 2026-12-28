/**
 * Pivot Plugin (Class-based)
 *
 * Provides pivot table functionality for tbw-grid.
 * Transforms flat data into grouped, aggregated pivot views.
 * Includes a tool panel for interactive pivot configuration.
 */

import { announce, getA11yMessage } from '../../core/internal/aria';
import { FORMAT_ERROR } from '../../core/internal/diagnostics';
import { getDirection, resolveInlinePosition, type TextDirection } from '../../core/internal/utils';
import {
  BaseGridPlugin,
  HeaderClickEvent,
  type GridElement,
  type PluginDependency,
  type PluginManifest,
  type PluginQuery,
} from '../../core/plugin/base-plugin';
import type { ColumnConfig, ColumnInternal, GridConfig } from '../../core/types';
import { isEditorKeyTarget } from '../shared/form-field-target';
import { tryFormat } from '../shared/format-value';
import { gridIconHTML } from '../shared/grid-icon';
import {
  applyCellStickyOffset,
  getColumnPinned,
  PINNED_OFFSETS_CHANGE,
  reorderColumnsForPinning,
  type PinnedCellOffset,
  type StickyOffsets,
} from '../shared/pin-order';
import type { ToolPanelDefinition } from '../shell/types';
import * as pivotEngine from './pivot-engine';
import { createValueKeys, validatePivotConfig } from './pivot-model';
import { renderPivotPanel, type FieldInfo, type PanelCallbacks } from './pivot-panel';
import * as pivotRows from './pivot-rows';
import type {
  AggFunc,
  ExpandCollapseAnimation,
  PivotConfig,
  PivotConfigChangeDetail,
  PivotResult,
  PivotRow,
  PivotSortConfig,
  PivotSortDir,
  PivotStateChangeDetail,
  PivotToggleDetail,
  PivotValueField,
} from './types';

// Import CSS as inline string (Vite handles this)
import styles from './pivot.css?inline';

function sameKeys(a: readonly string[] | null, b: readonly string[]): boolean {
  return a !== null && a.length === b.length && a.every((key, i) => key === b[i]);
}

/**
 * Whether any row exposes `field`, as a literal key or a dotted path (`readCellField` semantics).
 * Uses `in`, so inherited getters and non-enumerable properties count.
 */
function readsSourceField(rows: readonly unknown[], field: string): boolean {
  if (rows.some((row) => row != null && typeof row === 'object' && field in row)) return true;
  if (!field.includes('.')) return false;
  const path = field.split('.');
  return rows.some((row) => {
    let value: unknown = row;
    for (const segment of path) {
      if (segment === '__proto__' || segment === 'constructor' || segment === 'prototype') return false;
      if (value == null || typeof value !== 'object' || !(segment in value)) return false;
      value = (value as Record<string, unknown>)[segment];
    }
    return true;
  });
}

/**
 * Pivot Table Plugin for tbw-grid
 *
 * Transforms flat data into a pivot table view with grouped rows, grouped columns,
 * and aggregated values. Includes an interactive tool panel for configuring
 * row groups, column groups, and value aggregations at runtime.
 *
 * ## Installation
 *
 * ```ts
 * import { PivotPlugin } from '@toolbox-web/grid/plugins/pivot';
 * ```
 *
 * ## Aggregation Functions
 *
 * `sum`, `avg`, `count`, `min`, `max`, `first`, `last`
 *
 * ## CSS Custom Properties
 *
 * | Property | Default | Description |
 * |----------|---------|-------------|
 * | `--tbw-pivot-group-bg` | `var(--tbw-color-row-alt)` | Group row background |
 * | `--tbw-pivot-grand-total-bg` | `var(--tbw-color-header-bg)` | Grand total row |
 *
 * @example Basic Pivot Table
 * ```ts
 * import '@toolbox-web/grid';
 * import { PivotPlugin } from '@toolbox-web/grid/plugins/pivot';
 *
 * grid.gridConfig = {
 *   columns: [...],
 *   plugins: [
 *     new PivotPlugin({
 *       rowGroupFields: ['region', 'product'],
 *       columnGroupFields: ['quarter'],
 *       valueFields: [{ field: 'sales', aggFunc: 'sum', header: 'Total' }],
 *     }),
 *   ],
 * };
 * ```
 *
 * @example Programmatic-Only (No Tool Panel)
 * ```ts
 * new PivotPlugin({
 *   showToolPanel: false,
 *   rowGroupFields: ['category'],
 *   valueFields: [{ field: 'amount', aggFunc: 'sum' }],
 * })
 * ```
 *
 * @see {@link PivotConfig} for all configuration options
 * @see {@link PivotValueField} for value field structure
 *
 * @internal Extends BaseGridPlugin
 * @since 0.1.1
 */
export class PivotPlugin extends BaseGridPlugin<PivotConfig> {
  /**
   * Plugin manifest declaring incompatibilities with other plugins.
   * @internal
   */
  static override readonly manifest: PluginManifest = {
    modifiesRowStructure: true,
    hookPriority: {
      // Run before MultiSortPlugin so pivot columns are intercepted first
      // when MultiSort is NOT present; non-pivot columns fall through.
      onHeaderClick: -10,
      // Run AFTER MultiSortPlugin's processRows so MultiSort sorts raw rows
      // (a no-op for pivot fields) before Pivot builds and sorts its own rows.
      processRows: 100,
    },
    incompatibleWith: [
      {
        name: 'groupingRows',
        reason:
          'PivotPlugin creates its own aggregated row and column structure. ' +
          'Row grouping cannot be applied on top of pivot-generated rows.',
      },
      {
        name: 'tree',
        reason:
          'PivotPlugin replaces the entire row and column structure with aggregated pivot data. ' +
          'Tree hierarchy cannot coexist with pivot aggregation.',
      },
      {
        name: 'serverSide',
        reason:
          'PivotPlugin requires the full dataset to compute aggregations. ' +
          'ServerSidePlugin lazy-loads rows in blocks, so pivot aggregation cannot be performed client-side.',
      },
    ],
    queries: [
      { type: 'sort:get-sort-config', description: 'Returns the current pivot sort configuration' },
      {
        type: 'columns:is-replaced',
        description:
          'True while pivot replaces the whole column layout, so per-row utility columns are omitted. With a field as context: true if the current columns are pivot output that hides that source column',
      },
      {
        type: 'rows:is-generated-field',
        description: 'True for a pivot output field (label, value, total), which only exists on pivot rows',
      },
      {
        type: 'rows:generated-rows',
        description: 'Every built pivot row as a field map, unfiltered and ignoring expansion (filter panel values)',
      },
    ],
  };

  /**
   * Plugin dependencies.
   *
   * - `multiSort` (optional): when present, Pivot queries its sort model to
   *   apply sorting to pivot columns.
   * - `filtering` (optional): Pivot queries `filter:get-predicate` to filter its
   *   rows by filters on pivot columns, which source rows cannot match (#622).
   * - `shell` (optional, warn): only when the pivot tool panel is enabled
   *   (`showToolPanel: true`, the default) does Pivot need a shell host for
   *   its panel. Soft dependency — recommends but does not require. The shell
   *   auto-registers today; this only surfaces once auto-register is removed
   *   at v3 (#370).
   */
  static override readonly dependencies: PluginDependency[] = [
    { name: 'multiSort', required: false, reason: 'Queries sort model for pivot column sorting' },
    { name: 'filtering', required: false, reason: 'Queries filter:get-predicate to filter pivot rows' },
    {
      name: 'shell',
      required: false,
      severity: 'warn',
      when: (cfg) => (cfg as PivotConfig).showToolPanel === true,
      reason: 'PivotPlugin renders its tool panel in a shell host when showToolPanel is enabled',
    },
  ];

  /** @internal */
  readonly name = 'pivot';
  /** @internal */
  override readonly styles = styles;

  /** Tool panel ID for shell integration */
  static readonly PANEL_ID = 'pivot';

  /** @internal */
  protected override get defaultConfig(): Partial<PivotConfig> {
    return {
      active: true,
      showTotals: true,
      showGrandTotal: true,
      showToolPanel: true,
      animation: 'slide',
    };
  }

  // #region Internal State
  private isActive = false;
  private hasInitialized = false;
  private pivotResult: PivotResult | null = null;
  /** Column keys the last `processColumns` built columns for; a row update that changes them needs a COLUMNS pass (#608). */
  private renderedColumnKeys: readonly string[] | null = null;
  private fieldHeaderMap: Map<string, string> = new Map();
  private expandedKeys: Set<string> = new Set();
  private defaultExpanded: boolean | number | string | string[] = true;
  /** Tracks whether user has manually interacted with expand/collapse */
  private userHasToggledExpand = false;
  private originalColumns: Array<{ field: string; header: string }> = [];
  /** Pre-pivot column configs, restored on disable (COLUMNS passes re-seed from pivot output). */
  private sourceColumns: ColumnConfig[] = [];
  /** Source fields are snapshotted before the first row pass, then refreshed by orderColumns. */
  private sourceColumnFields = new Set<string>();
  private sourceFieldRows: readonly unknown[] | null = null;
  /** Per-field "readable on a source row" result (hits AND misses) for `sourceFieldRows` (#622). */
  private sourceFieldOwnership = new Map<string, boolean>();
  /** Hidden pivot-generated columns by field, captured in `orderColumns` for `processColumns` to re-hide (#609). */
  private hiddenPivotColumns = new Map<string, ColumnInternal>();
  /** Sticky offsets per pinned rendered field, shared by every pivot row; see `resolvePinPlan` (#613). */
  private pinPlan: { columns: readonly ColumnConfig[]; cells: Map<string, PinnedCellOffset> } | null = null;
  private panelContainer: HTMLElement | null = null;
  private grandTotalFooter: HTMLElement | null = null;
  private previousVisibleKeys = new Set<string>();
  private keysToAnimate = new Set<string>();
  /** Cached value formatters keyed by value field name */
  private valueFormatters: Map<number, (value: number) => string> = new Map();
  /** Value fields whose column `format` already logged TBW062 (warn once per field, not per rebuild) */
  private formatErrorFields = new Set<string>();
  /** Column totals for percentage mode */
  private columnTotals: Record<string, number> = {};
  /** Current interactive sort state for pivot columns (managed by onHeaderClick) */
  private activeSortField: string | null = null;
  private activeSortDir: PivotSortDir | null = null;

  /**
   * Check if the plugin has valid pivot configuration (at least value fields).
   */
  private hasValidPivotConfig(): boolean {
    return (this.config.valueFields?.length ?? 0) > 0;
  }

  /**
   * Get expand/collapse animation style from plugin config.
   * Uses base class isAnimationEnabled to respect grid-level settings.
   */
  private get animationStyle(): ExpandCollapseAnimation {
    if (!this.isAnimationEnabled) return false;
    return this.config.animation ?? 'slide';
  }

  // #endregion

  // #region Lifecycle

  /** @internal */
  override attach(grid: GridElement): void {
    super.attach(grid);
    this.sourceColumnFields = new Set(grid.effectiveConfig.columns?.map((column) => column.field) ?? []);
    this.on(PINNED_OFFSETS_CHANGE, () => {
      this.pinPlan = null;
    });
    // Rows mutated in place keep the array identity: drop the ownership cache on editor commits and
    // rollbacks (plugin bus only, no DOM `cell-change`) and on every `updateRow`/`updateRows`.
    const forgetSourceFields = () => {
      this.sourceFieldRows = null;
    };
    this.on('cell-edit-committed', forgetSourceFields);
    this.on('cell-edit-reverted', forgetSourceFields);
    this.gridElement?.addEventListener('cell-change', forgetSourceFields, { signal: this.disconnectSignal });
  }

  override processConfig(config: GridConfig): void {
    // `{ ...grid.gridConfig }` assigned while pivoting carries pivot output, not source columns (#766).
    if (config.columns?.some((column) => column.field === '__pivotLabel')) return;
    this.sourceColumnFields = new Set(config.columns?.map((column) => column.field) ?? []);
  }

  /** @internal */
  override detach(): void {
    this.isActive = false;
    this.hasInitialized = false;
    this.pivotResult = null;
    this.renderedColumnKeys = null;
    this.fieldHeaderMap.clear();
    this.originalColumns = [];
    this.sourceColumns = [];
    this.sourceColumnFields.clear();
    this.sourceFieldRows = null;
    this.sourceFieldOwnership.clear();
    this.hiddenPivotColumns.clear();
    this.pinPlan = null;
    this.panelContainer = null;
    this.cleanupGrandTotalFooter();
    this.previousVisibleKeys.clear();
    this.keysToAnimate.clear();
    this.userHasToggledExpand = false;
    this.valueFormatters.clear();
    this.formatErrorFields.clear();
    this.columnTotals = {};
    this.activeSortField = null;
    this.activeSortDir = null;
    this.config.sortRows = undefined;
  }

  // #endregion

  // #region Shell Integration

  /** @internal */
  override getToolPanel(): ToolPanelDefinition | undefined {
    // Allow users to disable the tool panel for programmatic-only pivot
    // Check userConfig first (works before attach), then merged config
    const showToolPanel = this.config?.showToolPanel ?? this.userConfig?.showToolPanel ?? true;
    if (showToolPanel === false) {
      return undefined;
    }

    return {
      id: PivotPlugin.PANEL_ID,
      title: this.t('pivot.panelTitle', 'Pivot'),
      icon: gridIconHTML(this.grid?.gridConfig?.icons, 'pivot'),
      tooltip: 'Configure pivot table',
      order: 90,
      render: (container) => this.renderPanel(container),
    };
  }

  // #endregion

  // #region Hooks

  /** @internal */
  override processRows(rows: readonly unknown[]): pivotEngine.PivotDataRow[] {
    // Rows render after this in every ROWS+ flush. Drop the pin plan first: a direction change
    // keeps the column array, so its identity key would replay the old side (#613).
    this.pinPlan = null;

    // Auto-enable pivot if config.active is true and we have valid pivot fields
    if (!this.hasInitialized && this.config.active !== false && this.hasValidPivotConfig()) {
      this.hasInitialized = true;
      this.isActive = true;
    }

    if (!this.isActive) {
      return [...rows] as pivotEngine.PivotDataRow[];
    }

    const errors = validatePivotConfig(this.config);
    if (errors.length > 0) {
      this.warn(`Config errors: ${errors.join(', ')}`);
      return [...rows] as pivotEngine.PivotDataRow[];
    }

    this.buildFieldHeaderMap();
    this.buildValueFormatters();
    this.defaultExpanded = this.config.defaultExpanded ?? true;

    // Build pivot first so we have the rows structure
    this.pivotResult = pivotEngine.buildPivot(rows as pivotEngine.PivotDataRow[], this.config);
    // A ROWS-only flush (grid.rows update) skips processColumns, so new or vanished keys would keep
    // stale columns. The scheduler serves this request in the current flush (#608).
    if (!sameKeys(this.renderedColumnKeys, this.pivotResult.columnKeys)) this.requestColumnsRender();

    // When MultiSort is active, apply its sort model to pivot rows.
    // This overrides config.sortRows when MultiSort has active sorts.
    const multiSortConfigs = this.getMultiSortConfigs();
    if (multiSortConfigs) {
      pivotEngine.sortPivotMulti(this.pivotResult.rows, multiSortConfigs, this.config.valueFields ?? []);
    }

    // Initialize expanded state with defaults if first build AND user hasn't manually toggled
    // This prevents re-expanding when user collapses all groups
    if (this.expandedKeys.size === 0 && !this.userHasToggledExpand) {
      const allKeys = pivotEngine.getAllGroupKeys(this.pivotResult.rows);
      this.expandedKeys = pivotEngine.resolveDefaultExpanded(this.defaultExpanded, allKeys);
    }

    // Cache column totals for percentage mode
    if (this.config.valueDisplayMode && this.config.valueDisplayMode !== 'raw') {
      this.columnTotals = pivotEngine.getColumnTotals(
        this.pivotResult.rows,
        this.pivotResult.columnKeys,
        this.config.valueFields ?? [],
      );
    }

    // Return flattened pivot rows respecting expanded state
    const indentWidth = this.config.indentWidth ?? 20;
    const flattenedDefExpanded = this.defaultExpanded === true || this.defaultExpanded === undefined;
    const flatRows: pivotEngine.PivotDataRow[] = pivotEngine
      .flattenPivotRowsWithCacheKeys(this.filterPivotTree(this.pivotResult), this.expandedKeys, flattenedDefExpanded)
      .map(({ row: pr, cacheKey }) => ({
        ...pivotRows.createPivotRowIdentity(pr.rowKey, `pivot:row:${cacheKey}`),
        __pivotLabel: pr.rowLabel,
        __pivotDepth: pr.depth,
        __pivotIsGroup: pr.isGroup,
        __pivotHasChildren: Boolean(pr.children?.length),
        __pivotExpanded: this.expandedKeys.has(pr.rowKey),
        __pivotRowCount: pr.rowCount ?? 0,
        __pivotIndent: pr.depth * indentWidth,
        __pivotTotal: pr.total,
        ...pr.values,
      }));

    // Track which rows are newly visible (for animation)
    this.keysToAnimate.clear();
    const currentVisibleKeys = new Set<string>();
    for (const row of flatRows) {
      const key = row.__pivotRowKey as string;
      currentVisibleKeys.add(key);
      // Animate non-root rows that weren't previously visible
      if (!this.previousVisibleKeys.has(key) && (row.__pivotDepth as number) > 0) {
        this.keysToAnimate.add(key);
      }
    }
    this.previousVisibleKeys = currentVisibleKeys;

    // Grand total: include in row model when configured, otherwise rendered as sticky footer
    if (this.config.grandTotalInRowModel && this.config.showGrandTotal && this.pivotResult) {
      flatRows.push({
        ...pivotRows.createPivotRowIdentity('__grandTotal', 'pivot:grand-total'),
        __pivotLabel: 'Grand Total',
        __pivotIsGrandTotal: true,
        __pivotDepth: 0,
        __pivotTotal: this.pivotResult.grandTotal,
        ...this.pivotResult.totals,
      });
    }

    return flatRows;
  }

  /**
   * Cache the full source list (hidden included) and swap it back in for stale pivot output, so
   * hidden columns keep their place once pivot stops producing columns (#605).
   * While pivoting, hidden pivot columns are pulled out for `processColumns` to re-hide (#609).
   * @internal
   */
  override orderColumns(columns: readonly ColumnConfig[]): ColumnConfig[] {
    this.hiddenPivotColumns.clear();
    if (!columns.some((c) => c.field === '__pivotLabel')) {
      this.sourceColumns = [...columns];
      this.sourceColumnFields = new Set(columns.map((column) => column.field));
      return [...columns];
    }
    // Hidden source columns ride along in pivot output; adopt their latest objects (applyColumnState clones).
    const current = new Map(columns.map((c) => [c.field, c]));
    this.sourceColumns = this.sourceColumns.map((c) => current.get(c.field) ?? c);
    this.sourceColumnFields = new Set(this.sourceColumns.map((column) => column.field));
    // processRows already ran this flush, so pivotResult reflects the current config.
    const pivoting = this.isActive && this.pivotResult !== null;
    if (!pivoting) {
      return this.sourceColumns.length === 0 ? [...columns] : [...this.sourceColumns];
    }
    // processColumns only sees visible columns and regenerates every pivot column, so a hidden one
    // would come back visible (interleaveHiddenColumns skips fields already in its output). Removing
    // it here also drops a hidden column whose key no longer exists.
    const sourceFields = new Set(this.sourceColumns.map((c) => c.field));
    const result: ColumnConfig[] = [];
    for (const col of columns) {
      if (col.hidden && !sourceFields.has(col.field)) this.hiddenPivotColumns.set(col.field, col as ColumnInternal);
      else result.push(col);
    }
    return result;
  }

  /** @internal */
  override processColumns(columns: readonly ColumnConfig[]): ColumnConfig[] {
    if (!this.isActive || !this.pivotResult) {
      this.renderedColumnKeys = null;
      return [...columns];
    }
    this.renderedColumnKeys = this.pivotResult.columnKeys;

    const pivotColumns: ColumnConfig[] = [];

    // Row label column
    const rowGroupHeaders = (this.config.rowGroupFields ?? []).map((f) => this.fieldHeaderMap.get(f) ?? f).join(' / ');
    pivotColumns.push({
      field: '__pivotLabel',
      header: rowGroupHeaders || 'Group',
      width: 200,
      sortable: true,
    });

    // Value columns for each column key
    const valueFields = this.config.valueFields ?? [];
    for (const colKey of this.pivotResult.columnKeys) {
      const valueKeys = createValueKeys([colKey], valueFields);
      for (let valueIndex = 0; valueIndex < valueFields.length; valueIndex++) {
        const vf = valueFields[valueIndex];
        const valueKey = valueKeys[valueIndex];
        const valueHeader = vf.header || this.fieldHeaderMap.get(vf.field) || vf.field;
        const aggLabel = typeof vf.aggFunc === 'function' ? 'custom' : vf.aggFunc;
        const formatter = this.valueFormatters.get(valueIndex);
        pivotColumns.push({
          field: valueKey,
          header: `${colKey} - ${valueHeader} (${aggLabel})`,
          width: 120,
          type: 'number',
          sortable: true,
          ...(formatter ? { format: (v: unknown) => (v != null ? formatter(Number(v)) : '') } : {}),
        } as ColumnConfig);
      }
    }

    // Totals column
    if (this.config.showTotals) {
      pivotColumns.push({
        field: '__pivotTotal',
        header: 'Total',
        width: 100,
        type: 'number',
        sortable: true,
      });
    }

    return this.carryRuntimeState(pivotColumns as ColumnInternal[], columns as readonly ColumnInternal[]);
  }

  /**
   * Core re-feeds the previous output each COLUMNS pass: keep runtime widths, visibility and pin
   * of surviving fields on the regenerated pivot columns.
   */
  private carryRuntimeState(pivotColumns: ColumnInternal[], columns: readonly ColumnInternal[]): ColumnConfig[] {
    const previous = new Map<string, ColumnInternal>();
    for (const col of [...columns, ...this.hiddenPivotColumns.values()]) {
      previous.set(col.field, col);
    }
    let pinned = false;
    for (const col of pivotColumns) {
      // merge() never sees pivot columns, so seed the reset target here.
      col.__originalWidth = typeof col.width === 'number' ? col.width : undefined;
      if (this.hiddenPivotColumns.has(col.field)) col.hidden = true;
      const prev = previous.get(col.field);
      if (!prev) continue;
      if (prev.pinned != null) {
        col.pinned = prev.pinned;
        pinned = true;
      }
      if (prev.__renderedWidth === undefined) continue;
      col.width = prev.width;
      col.__renderedWidth = prev.__renderedWidth;
      col.__userResized = prev.__userResized;
    }

    // PinnedColumnsPlugin moved the pin to the edge before this hook ran, but regeneration
    // restored pivot order. Re-apply the edge order here instead of changing hook priority,
    // which would reorder other plugins' processColumns relative to Pivot (#613).
    if (!pinned) return pivotColumns;
    const host = this.gridElement;
    return reorderColumnsForPinning(pivotColumns, host ? getDirection(host) : 'ltr');
  }

  /** @internal */
  override renderRow(row: Record<string, unknown>, rowEl: HTMLElement, rowIndex: number): boolean {
    if (!this.renderPivotRow(row as pivotRows.PivotRowData, rowEl, rowIndex)) return false;
    this.applyPinnedOffsets(rowEl);
    return true;
  }

  private renderPivotRow(pivotRow: pivotRows.PivotRowData, rowEl: HTMLElement, rowIndex: number): boolean {
    // Handle grand total row in row model (when grandTotalInRowModel is true)
    if (pivotRow.__pivotIsGrandTotal) {
      return pivotRows.renderPivotGrandTotalRow(pivotRow, rowEl, this.gridColumns, this.translate);
    }

    // Handle pivot group row (has children)
    if (pivotRow.__pivotRowKey && pivotRow.__pivotHasChildren) {
      return pivotRows.renderPivotGroupRow(pivotRow, rowEl, {
        columns: this.gridColumns,
        rowIndex,
        onToggle: (key) => this.toggle(key),
        setIcon: (el, iconKey) => this.setIcon(el, iconKey),
      });
    }

    // Handle pivot leaf row (no children but in pivot mode)
    if (pivotRow.__pivotRowKey !== undefined && this.isActive) {
      return pivotRows.renderPivotLeafRow(pivotRow, rowEl, this.gridColumns, rowIndex);
    }

    // Clean up any leftover pivot styling from pooled row elements
    this.cleanupPivotStyling(rowEl);

    return false;
  }

  /**
   * Custom rows skip core's `afterCellRender`, so cells recreated outside `afterRender` (scroll
   * recycling) would lose PinnedColumns' sticky styling. Re-apply its cached offsets from the
   * shared pin plan; unpinned grids return after one identity check (#613).
   */
  private applyPinnedOffsets(rowEl: HTMLElement): void {
    const plan = this.resolvePinPlan();
    if (plan.size === 0) return;
    for (const cell of rowEl.children) {
      const field = cell.getAttribute('data-field');
      const pin = field ? plan.get(field) : undefined;
      if (pin) applyCellStickyOffset(cell as HTMLElement, pin.left, pin.right);
    }
  }

  /**
   * Sticky offset per pinned rendered field, for the side it is CURRENTLY pinned to: Pinned's
   * cache keeps entries after an unpin and holds the old side after a side switch until its next
   * measure, and `applyStickyOffsets` would not clear a replayed old side (#613). Rebuilt only when
   * the rendered column array changes, Pinned re-measures (`PINNED_OFFSETS_CHANGE`), or a full
   * render runs (`afterRender`, which also covers a direction change).
   */
  private resolvePinPlan(): ReadonlyMap<string, PinnedCellOffset> {
    const columns = this.gridColumns;
    if (this.pinPlan?.columns === columns) return this.pinPlan.cells;
    const cells = new Map<string, PinnedCellOffset>();
    let offsets: StickyOffsets | undefined;
    let direction: TextDirection | undefined;
    for (const col of columns) {
      const pinned = getColumnPinned(col);
      if (!pinned) continue;
      offsets ??= this.grid?.query?.<StickyOffsets>('getStickyOffsets', null)?.[0];
      if (!offsets) break;
      // Only logical pins need the direction: one computed-style read per plan, none for left/right.
      const host = this.gridElement;
      const side =
        pinned === 'left' || pinned === 'right'
          ? pinned
          : resolveInlinePosition(pinned, (direction ??= host ? getDirection(host) : 'ltr'));
      const px = side === 'left' ? offsets.left[col.field] : offsets.right[col.field];
      if (px === undefined) continue;
      cells.set(col.field, side === 'left' ? { left: px, right: undefined } : { left: undefined, right: px });
    }
    this.pinPlan = { columns, cells };
    return cells;
  }

  /**
   * Remove pivot-specific classes, attributes, and inline styles from a row element.
   * Called when pivot mode is disabled to clean up reused DOM elements.
   * Clears innerHTML so the grid's default renderer can rebuild the row.
   */
  private cleanupPivotStyling(rowEl: HTMLElement): void {
    // Check if this row was previously rendered by pivot (has pivot classes)
    const wasPivotRow =
      rowEl.classList.contains('pivot-group-row') ||
      rowEl.classList.contains('pivot-leaf-row') ||
      rowEl.classList.contains('pivot-grand-total-row');

    if (wasPivotRow) {
      // Remove pivot row classes and restore the default grid row class
      rowEl.classList.remove('pivot-group-row', 'pivot-leaf-row', 'pivot-grand-total-row');
      rowEl.classList.add('data-grid-row');

      // Remove pivot-specific attributes
      rowEl.removeAttribute('data-pivot-depth');

      // Clear the row content so the default renderer can rebuild it
      rowEl.innerHTML = '';
    }
  }

  /** @internal */
  override onKeyDown(event: KeyboardEvent): boolean | void {
    // SPACE toggles expansion on pivot group rows
    if (event.key !== ' ') return;
    if (!this.isActive) return;
    // Inputs (e.g. the pivot tool panel or a custom renderer) own Space (#546).
    if (isEditorKeyTarget(event, this.grid)) return;

    const focusRow = this.grid._focusRow;
    const row = this.rows[focusRow] as Record<string, unknown> | undefined;

    // Only handle SPACE on pivot group rows with children
    if (!row?.__pivotIsGroup || !row.__pivotHasChildren) return;

    event.preventDefault();
    this.toggle(row.__pivotRowKey as string);

    // Restore focus styling after render completes via render pipeline
    this.requestRenderWithFocus();
    return true;
  }

  /** @internal */
  override handleQuery(query: PluginQuery): unknown {
    if (query.type === 'sort:get-sort-config') {
      // When MultiSort is driving sort state, return its translated config
      const multiConfigs = this.getMultiSortConfigs();
      if (multiConfigs) return multiConfigs;
      return this.config.sortRows ?? null;
    }
    // Pivot rows are aggregates drawn by renderRow, so a utility column added after Pivot's
    // processColumns (expander, drag handle) would be an empty cell; its owner skips it (#616).
    if (query.type === 'columns:is-replaced') {
      // With a field: is it a source column behind the pivot output? Asked about the current columns,
      // which stay pivot output between a `refresh()`/`disablePivot()` and the next column pass (#766).
      return query.context == null
        ? this.replacesColumns()
        : this.renderedColumnKeys !== null && this.sourceColumnFields.has(query.context as string);
    }
    // Filtering applies filters on these fields to pivot rows, not source rows (#622).
    if (query.type === 'rows:is-generated-field') return this.isGeneratedField(query.context as string);
    if (query.type === 'rows:generated-rows') {
      const result = this.replacesColumns() ? this.pivotResult : null;
      return result ? pivotEngine.flattenPivotRows(result.rows).map(pivotEngine.pivotRowFields) : undefined;
    }
    return undefined;
  }

  /**
   * A pivot output field exists only on pivot rows. Answered while pivot is off too, so a filter
   * on one stays dormant instead of emptying the source rows. A source field wins a name clash.
   */
  private isGeneratedField(field: string): boolean {
    if (!this.isPivotField(field)) return false;
    return !this.sourceColumnFields.has(field) && !this.hasSourceDataField(field);
  }

  /**
   * Cached per field for the current source-row array, so a miss (every generated field) scans the
   * rows once, not on every Filtering query. Row inserts/removes replace the array; in-place
   * updates and edits drop the cache (see `attach`), as does `refresh()`.
   */
  private hasSourceDataField(field: string): boolean {
    const rows = this.sourceRows;
    if (rows !== this.sourceFieldRows) {
      this.sourceFieldRows = rows;
      this.sourceFieldOwnership.clear();
    }
    let owned = this.sourceFieldOwnership.get(field);
    if (owned === undefined) {
      owned = readsSourceField(rows, field);
      this.sourceFieldOwnership.set(field, owned);
    }
    return owned;
  }

  /**
   * Apply filters on pivot output fields after aggregation; Filtering skips them on source rows
   * (#622). Only fields the current build outputs count, so a filter on a column key that left
   * the data cannot hide every row.
   */
  private filterPivotTree(result: PivotResult): PivotRow[] {
    let outputFields: Set<string> | undefined;
    const select = (field: string) => (outputFields ??= this.getOutputFields(result)).has(field);
    const keep = this.grid?.query?.<(row: pivotEngine.PivotDataRow) => boolean>('filter:get-predicate', select)?.[0];
    return keep
      ? pivotEngine.filterPivotRows(result.rows, (row) => keep(pivotEngine.pivotRowFields(row)))
      : result.rows;
  }

  private getOutputFields(result: PivotResult): Set<string> {
    const fields = new Set(['__pivotLabel']);
    if (this.config.showTotals) fields.add('__pivotTotal');
    const valueFields = this.config.valueFields ?? [];
    for (const colKey of result.columnKeys) {
      for (const key of createValueKeys([colKey], valueFields)) fields.add(key);
    }
    return fields;
  }

  /** Whether `processColumns` replaces the columns; processRows already ran on COLUMNS flushes. */
  private replacesColumns(): boolean {
    return this.isActive && this.pivotResult !== null;
  }

  /** @internal */
  override onHeaderClick(event: HeaderClickEvent): boolean {
    if (!this.isActive) return false;

    const field = event.field;

    // Only handle clicks on pivot-generated columns
    if (!this.isPivotField(field)) return false;

    // When MultiSort is present, let it handle the click (supports shift-click
    // for multi-column sort). PivotPlugin reads MultiSort's sort model in processRows.
    if (this.isMultiSortActive()) return false;

    // Map the clicked column to a PivotSortConfig
    const sortConfig = this.mapFieldToSortConfig(field);
    if (!sortConfig) return false;

    // Toggle direction: none → asc → desc → none
    const currentDir = this.activeSortDir;
    const currentField = this.activeSortField;
    let newDir: PivotSortDir | null;

    if (currentField !== field) {
      // Different column — start ascending
      newDir = 'asc';
    } else if (currentDir === 'asc') {
      newDir = 'desc';
    } else {
      newDir = null; // Clear sort
    }

    this.activeSortField = newDir ? field : null;
    this.activeSortDir = newDir;

    // Apply to pivot config
    if (newDir) {
      this.config.sortRows = { ...sortConfig, direction: newDir };
    } else {
      this.config.sortRows = undefined;
    }

    this.emit<PivotConfigChangeDetail>('pivot-config-change', {
      property: 'sortRows',
    });

    // Row sort leaves the column layout unchanged, so skip the COLUMNS pass.
    this.requestRender();

    // Announce for screen readers
    const gridEl = this.gridElement;
    if (gridEl) {
      const colHeader = event.column.header ?? field;
      if (newDir) {
        announce(
          gridEl,
          getA11yMessage(gridEl, 'sortApplied', colHeader, newDir === 'asc' ? 'ascending' : 'descending'),
        );
      } else {
        announce(gridEl, getA11yMessage(gridEl, 'sortCleared'));
      }
    }

    return true;
  }

  /** Check if a field belongs to a pivot-generated column. */
  private isPivotField(field: string): boolean {
    return field === '__pivotLabel' || field === '__pivotTotal' || field.includes('|');
  }

  /** Check whether the MultiSort plugin is loaded alongside Pivot. */
  private isMultiSortActive(): boolean {
    const results = this.grid?.query?.('sort:get-model', null);
    return Array.isArray(results) && results.length > 0;
  }

  /**
   * Read MultiSort's sort model and translate entries to PivotSortConfig[].
   * Returns null when MultiSort is not present or has no active sorts.
   */
  private getMultiSortConfigs(): PivotSortConfig[] | null {
    const results = this.grid?.query?.('sort:get-model', null);
    if (!results || results.length === 0) return null;

    const sortModel = results[0] as Array<{ field: string; direction: 'asc' | 'desc' }>;
    if (!Array.isArray(sortModel) || sortModel.length === 0) return null;

    const configs: PivotSortConfig[] = [];
    for (const entry of sortModel) {
      if (!this.isPivotField(entry.field)) continue;
      const base = this.mapFieldToSortConfig(entry.field);
      if (base) {
        configs.push({ ...base, direction: entry.direction });
      }
    }
    return configs.length > 0 ? configs : null;
  }

  /** Map a pivot column field to the appropriate PivotSortConfig (without direction). */
  private mapFieldToSortConfig(field: string): Omit<PivotSortConfig, 'direction'> | null {
    if (field === '__pivotLabel') {
      return { by: 'label' };
    }
    if (field === '__pivotTotal') {
      return { by: 'value' };
    }
    // Value columns use format: colKey|field[|aggFunc[|n]] (from createValueKeys).
    // Preserve the full value key so sorting targets the exact pivot column
    // the user clicked, rather than collapsing distinct columns like
    // "Q1|sales" and "Q2|sales" into the same "sales" config.
    if (field.includes('|')) {
      return { by: 'value', valueField: field };
    }
    return null;
  }

  /** @internal */
  override afterRender(): void {
    // A full render can follow a direction change, which the pin plan's column key cannot see.
    this.pinPlan = null;

    // Render grand total as a sticky pinned footer when pivot is active
    // Skip when grandTotalInRowModel is true (grand total is already in the row model)
    if (this.isActive && this.config.showGrandTotal && this.pivotResult && !this.config.grandTotalInRowModel) {
      this.renderGrandTotalFooter();
    } else {
      this.cleanupGrandTotalFooter();
    }

    // Update sort indicators on pivot header cells.
    // When MultiSort is active it manages all indicators (including unsorted state).
    if (this.isActive && !this.isMultiSortActive()) {
      this.updateSortIndicators();
    }

    // Apply animations to newly visible rows
    const style = this.animationStyle;
    if (style === false || this.keysToAnimate.size === 0) return;

    const body = this.gridElement?.querySelector('.rows');
    if (!body) return;

    const animClass = style === 'fade' ? 'tbw-pivot-fade-in' : 'tbw-pivot-slide-in';
    for (const rowEl of body.querySelectorAll('.pivot-group-row, .pivot-leaf-row')) {
      const key = (rowEl as HTMLElement).dataset.pivotKey;
      if (key && this.keysToAnimate.has(key)) {
        rowEl.classList.add(animClass);
        rowEl.addEventListener('animationend', () => rowEl.classList.remove(animClass), { once: true });
      }
    }
    this.keysToAnimate.clear();
  }

  /**
   * Update sort indicator icons on pivot header cells.
   * Core's indicator rendering reads `_sortState`, which doesn't reflect pivot sort.
   * We manage indicators directly, following the same pattern as MultiSortPlugin.
   */
  private updateSortIndicators(): void {
    const gridEl = this.gridElement;
    if (!gridEl) return;

    // Derive effective sort state: interactive state takes priority,
    // then fall back to programmatic config.sortRows.
    const effectiveField = this.activeSortField;
    const effectiveDir = this.activeSortDir;
    const programmatic = !effectiveField ? this.config.sortRows : null;

    const headerCells = gridEl.querySelectorAll('.header-row .cell[data-field]');
    for (const cell of headerCells) {
      const field = cell.getAttribute('data-field');
      if (!field || !this.isPivotField(field)) continue;

      let sortDir: 'asc' | 'desc' | null = null;

      if (effectiveField === field) {
        // Interactive sort is active on this column
        sortDir = effectiveDir;
      } else if (programmatic) {
        // Programmatic sortRows — match by sort type
        if (programmatic.by === 'label' && field === '__pivotLabel') {
          sortDir = programmatic.direction ?? 'asc';
        } else if (programmatic.by === 'value' && field === '__pivotTotal' && !programmatic.valueField) {
          sortDir = programmatic.direction ?? 'asc';
        } else if (programmatic.by === 'value' && programmatic.valueField && field === programmatic.valueField) {
          sortDir = programmatic.direction ?? 'asc';
        }
      }

      this.updateSortIndicator(cell, sortDir);
    }
  }

  /**
   * Render the grand total row as a sticky footer pinned to the bottom.
   */
  private renderGrandTotalFooter(): void {
    if (!this.pivotResult) return;

    const gridEl = this.gridElement;
    if (!gridEl) return;

    // Find the scroll container to append the footer
    const container =
      gridEl.querySelector('.tbw-scroll-area') ??
      gridEl.querySelector('.tbw-grid-content') ??
      gridEl.querySelector('.tbw-grid-root');
    if (!container) return;

    // Create footer if it doesn't exist
    if (!this.grandTotalFooter) {
      this.grandTotalFooter = document.createElement('div');
      container.appendChild(this.grandTotalFooter);
    }

    // Build the row data for grand total
    const grandTotalRow: pivotRows.PivotRowData = {
      __pivotRowKey: '__grandTotal',
      __pivotLabel: 'Grand Total',
      __pivotIsGrandTotal: true,
      __pivotTotal: this.pivotResult.grandTotal,
      ...this.pivotResult.totals,
    };

    // Render the grand total row into the footer
    pivotRows.renderPivotGrandTotalRow(grandTotalRow, this.grandTotalFooter, this.gridColumns, this.translate);
    // The shared row renderer overwrites className, so the footer class is re-added on every render (#634)
    this.grandTotalFooter.classList.add('pivot-grand-total-footer');
    // Footer is outside the grid's role=grid element — use presentation role
    this.grandTotalFooter.setAttribute('role', 'presentation');
  }

  /**
   * Remove the grand total footer element.
   */
  private cleanupGrandTotalFooter(): void {
    if (this.grandTotalFooter) {
      this.grandTotalFooter.remove();
      this.grandTotalFooter = null;
    }
  }

  // #endregion

  // #region Expand/Collapse API

  toggle(key: string): void {
    this.userHasToggledExpand = true;
    const wasExpanded = this.expandedKeys.has(key);
    if (wasExpanded) {
      this.expandedKeys.delete(key);
    } else {
      this.expandedKeys.add(key);
    }
    this.emitToggle(key, !wasExpanded);
    this.requestRender();
  }

  /**
   * Expand a specific pivot group row, revealing its children.
   *
   * @param key - The pivot row key (hierarchical path, e.g. `'Engineering'` or `'Engineering||Frontend'`)
   */
  expand(key: string): void {
    this.userHasToggledExpand = true;
    this.expandedKeys.add(key);
    this.emitToggle(key, true);
    this.requestRender();
  }

  /**
   * Collapse a specific pivot group row, hiding its children.
   *
   * @param key - The pivot row key to collapse
   */
  collapse(key: string): void {
    this.userHasToggledExpand = true;
    this.expandedKeys.delete(key);
    this.emitToggle(key, false);
    this.requestRender();
  }

  /**
   * Expand all pivot group rows, revealing the full hierarchy.
   */
  expandAll(): void {
    this.userHasToggledExpand = true;
    this.expandAllKeys();
    this.requestRender();
  }

  /**
   * Collapse all pivot group rows, showing only top-level groups.
   */
  collapseAll(): void {
    this.userHasToggledExpand = true;
    this.expandedKeys.clear();
    this.requestRender();
  }

  /**
   * Add all group keys from the current pivot result to expandedKeys.
   */
  private expandAllKeys(): void {
    if (!this.pivotResult) return;
    const allKeys = pivotEngine.getAllGroupKeys(this.pivotResult.rows);
    for (const key of allKeys) {
      this.expandedKeys.add(key);
    }
  }

  /**
   * Check whether a specific pivot group row is currently expanded.
   *
   * @param key - The pivot row key to check
   * @returns `true` if the group is expanded
   */
  isExpanded(key: string): boolean {
    return this.expandedKeys.has(key);
  }

  /**
   * Get all currently expanded group keys.
   *
   * @returns Array of expanded pivot row keys
   */
  getExpandedGroups(): string[] {
    return [...this.expandedKeys];
  }

  // #endregion

  // #region Public API

  /**
   * Enable pivot mode.
   *
   * Captures the original column set (if not already captured) and activates
   * the pivot transformation. The grid will re-render with pivot columns and rows.
   *
   * @example
   * ```ts
   * const pivot = grid.getPluginByName('pivot');
   * pivot.enablePivot();
   * ```
   */
  enablePivot(): void {
    if (this.originalColumns.length === 0) {
      this.captureOriginalColumns();
    }
    this.isActive = true;
    this.emit<PivotStateChangeDetail>('pivot-state-change', { active: true });
    this.requestColumnsRender();
  }

  /**
   * Disable pivot mode and restore the original grid columns.
   *
   * The grid reverts to its normal tabular layout with the original column definitions.
   */
  disablePivot(): void {
    this.isActive = false;
    this.pivotResult = null;
    this.emit<PivotStateChangeDetail>('pivot-state-change', { active: false });
    this.requestColumnsRender();
  }

  /**
   * Check whether pivot mode is currently active.
   *
   * @returns `true` if the grid is in pivot mode
   */
  isPivotActive(): boolean {
    return this.isActive;
  }

  /**
   * Get the current pivot computation result.
   *
   * Returns the full {@link PivotResult} with rows, column keys, totals,
   * and grand total. Returns `null` if pivot is inactive or not yet computed.
   *
   * @returns The computed pivot result, or `null`
   */
  getPivotResult(): PivotResult | null {
    return this.pivotResult;
  }

  /**
   * Set the fields used for row grouping (vertical axis).
   *
   * Triggers a re-render with the new pivot structure.
   *
   * @param fields - Array of field names to group rows by
   *
   * @example
   * ```ts
   * const pivot = grid.getPluginByName('pivot');
   * pivot.setRowGroupFields(['region', 'department']);
   * ```
   */
  setRowGroupFields(fields: string[]): void {
    this.config.rowGroupFields = fields;
    this.emitConfigChange('rowGroupFields');
    this.refresh();
  }

  /**
   * Set the fields whose unique values become column headers (horizontal axis).
   *
   * Triggers a re-render with the new pivot column structure.
   *
   * @param fields - Array of field names for column grouping
   *
   * @example
   * ```ts
   * const pivot = grid.getPluginByName('pivot');
   * pivot.setColumnGroupFields(['quarter']);
   * ```
   */
  setColumnGroupFields(fields: string[]): void {
    this.config.columnGroupFields = fields;
    this.emitConfigChange('columnGroupFields');
    this.refresh();
  }

  /**
   * Set the value fields and their aggregation functions.
   *
   * Each value field defines which data field to aggregate and how.
   * Triggers a re-render with the new aggregation.
   *
   * @param fields - Array of {@link PivotValueField} definitions
   *
   * @example
   * ```ts
   * const pivot = grid.getPluginByName('pivot');
   * pivot.setValueFields([
   *   { field: 'revenue', aggFunc: 'sum', header: 'Total Revenue' },
   *   { field: 'orders', aggFunc: 'count', header: '# Orders' },
   * ]);
   * ```
   */
  setValueFields(fields: PivotValueField[]): void {
    this.config.valueFields = fields;
    this.emitConfigChange('valueFields');
    this.refresh();
  }

  /**
   * Force re-computation of the pivot result.
   *
   * Clears the cached pivot result and triggers a full re-render.
   * Assigning `grid.rows` already rebuilds the pivot, including columns for added or
   * removed column keys; call this after mutating row objects in place.
   */
  refresh(): void {
    this.pivotResult = null;
    this.sourceFieldRows = null;
    // The pivot columns derive from the rebuilt result, so processColumns must re-run (#605).
    this.requestColumnsRender();
  }

  // #endregion

  // #region Tool Panel API

  /**
   * Resolve the shell plugin (#370). The pivot tool panel lives in the shell,
   * so panel open/close/toggle is delegated to the ShellPlugin instance rather
   * than core `grid.*` shell delegates (removed in v3).
   */
  #shell() {
    return this.grid.getPluginByName('shell');
  }

  /**
   * Show the pivot tool panel.
   * Opens the tool panel and ensures this section is expanded.
   */
  showPanel(): void {
    const shell = this.#shell();
    shell?.openToolPanel();
    // Ensure our section is expanded
    if (!shell?.expandedToolPanelSections.includes(PivotPlugin.PANEL_ID)) {
      shell?.toggleToolPanelSection(PivotPlugin.PANEL_ID);
    }
  }

  /**
   * Hide the tool panel.
   */
  hidePanel(): void {
    this.#shell()?.closeToolPanel();
  }

  /**
   * Toggle the pivot tool panel section.
   */
  togglePanel(): void {
    const shell = this.#shell();
    // If tool panel is closed, open it first
    if (!shell?.isToolPanelOpen) {
      shell?.openToolPanel();
    }
    shell?.toggleToolPanelSection(PivotPlugin.PANEL_ID);
  }

  /**
   * Check if the pivot panel section is currently expanded.
   */
  isPanelVisible(): boolean {
    const shell = this.#shell();
    return !!shell?.isToolPanelOpen && shell.expandedToolPanelSections.includes(PivotPlugin.PANEL_ID);
  }

  // #endregion

  // #region Private Helpers

  /** Rendered (visible, possibly windowed) columns: pivot rows must match the header/template tracks. */
  private get gridColumns(): ColumnConfig[] {
    return this.visibleColumns;
  }

  /**
   * Refresh pivot and update tool panel if active.
   */
  private refreshIfActive(): void {
    if (this.isActive) this.refresh();
    this.refreshPanel();
  }

  private buildFieldHeaderMap(): void {
    const availableFields = this.getAvailableFields();
    this.fieldHeaderMap.clear();
    for (const field of availableFields) {
      this.fieldHeaderMap.set(field.field, field.header);
    }
  }

  private getAvailableFields(): FieldInfo[] {
    if (this.originalColumns.length > 0) {
      return this.originalColumns;
    }
    return this.captureOriginalColumns();
  }

  private captureOriginalColumns(): FieldInfo[] {
    try {
      const columns = this.grid.getAllColumns?.() ?? this.grid.columns ?? [];
      this.originalColumns = columns
        .filter((col: { field: string }) => !col.field.startsWith('__pivot'))
        .map((col: { field: string; header?: string }) => ({
          field: col.field,
          header: col.header ?? col.field,
        }));
      return this.originalColumns;
    } catch {
      return [];
    }
  }

  private renderPanel(container: HTMLElement): (() => void) | void {
    this.panelContainer = container;

    if (this.originalColumns.length === 0) {
      this.captureOriginalColumns();
    }

    const callbacks: PanelCallbacks = {
      onTogglePivot: (enabled) => {
        if (enabled) {
          this.enablePivot();
        } else {
          this.disablePivot();
        }
        this.refreshPanel();
      },
      onAddFieldToZone: (field, zone) => {
        this.addFieldToZone(field, zone);
        this.emitConfigChange(zone === 'rowGroups' ? 'rowGroupFields' : 'columnGroupFields', field, zone);
      },
      onRemoveFieldFromZone: (field, zone) => {
        this.removeFieldFromZone(field, zone);
        this.emitConfigChange(zone === 'rowGroups' ? 'rowGroupFields' : 'columnGroupFields', field, zone);
      },
      onReorderFieldInZone: (field, zone, newIndex) => {
        this.reorderFieldInZone(field, zone, newIndex);
        this.emitConfigChange(zone === 'rowGroups' ? 'rowGroupFields' : 'columnGroupFields', field, zone);
      },
      onMoveFieldBetweenZones: (field, fromZone, toZone) => {
        this.moveFieldBetweenZones(field, fromZone, toZone);
        this.emitConfigChange(toZone === 'rowGroups' ? 'rowGroupFields' : 'columnGroupFields', field, toZone);
      },
      onAddValueField: (field, aggFunc) => {
        this.addValueField(field, aggFunc);
        this.emitConfigChange('valueFields', field, 'values');
      },
      onRemoveValueField: (field) => {
        this.removeValueField(field);
        this.emitConfigChange('valueFields', field, 'values');
      },
      onUpdateValueAggFunc: (field, aggFunc) => {
        this.updateValueAggFunc(field, aggFunc);
        this.emitConfigChange('valueFields', field, 'values');
      },
      onOptionChange: (option, value) => {
        this.config[option] = value;
        this.emitConfigChange(option);
        if (this.isActive) this.refresh();
      },
      getAvailableFields: () => this.getAvailableFields(),
    };

    return renderPivotPanel(
      container,
      this.config,
      this.isActive,
      callbacks,
      this.translate,
      gridIconHTML(this.grid?.gridConfig?.icons, 'close'),
    );
  }

  private refreshPanel(): void {
    if (!this.panelContainer) return;
    this.panelContainer.innerHTML = '';
    this.renderPanel(this.panelContainer);
  }

  private addFieldToZone(field: string, zoneType: 'rowGroups' | 'columnGroups'): void {
    if (zoneType === 'rowGroups') {
      const current = this.config.rowGroupFields ?? [];
      if (!current.includes(field)) {
        this.config.rowGroupFields = [...current, field];
      }
    } else {
      const current = this.config.columnGroupFields ?? [];
      if (!current.includes(field)) {
        this.config.columnGroupFields = [...current, field];
      }
    }

    this.removeFromOtherZones(field, zoneType);
    this.refreshIfActive();
  }

  private removeFieldFromZone(field: string, zoneType: 'rowGroups' | 'columnGroups'): void {
    if (zoneType === 'rowGroups') {
      this.config.rowGroupFields = (this.config.rowGroupFields ?? []).filter((f) => f !== field);
    } else {
      this.config.columnGroupFields = (this.config.columnGroupFields ?? []).filter((f) => f !== field);
    }

    this.refreshIfActive();
  }

  private reorderFieldInZone(field: string, zoneType: 'rowGroups' | 'columnGroups', newIndex: number): void {
    const fields =
      zoneType === 'rowGroups' ? [...(this.config.rowGroupFields ?? [])] : [...(this.config.columnGroupFields ?? [])];
    const oldIndex = fields.indexOf(field);
    if (oldIndex === -1 || oldIndex === newIndex) return;
    fields.splice(oldIndex, 1);
    fields.splice(newIndex > oldIndex ? newIndex - 1 : newIndex, 0, field);
    if (zoneType === 'rowGroups') {
      this.config.rowGroupFields = fields;
    } else {
      this.config.columnGroupFields = fields;
    }
    this.refreshIfActive();
  }

  private moveFieldBetweenZones(
    field: string,
    fromZone: 'rowGroups' | 'columnGroups',
    toZone: 'rowGroups' | 'columnGroups',
  ): void {
    // Remove from source
    if (fromZone === 'rowGroups') {
      this.config.rowGroupFields = (this.config.rowGroupFields ?? []).filter((f) => f !== field);
    } else {
      this.config.columnGroupFields = (this.config.columnGroupFields ?? []).filter((f) => f !== field);
    }
    // Add to target
    if (toZone === 'rowGroups') {
      this.config.rowGroupFields = [...(this.config.rowGroupFields ?? []), field];
    } else {
      this.config.columnGroupFields = [...(this.config.columnGroupFields ?? []), field];
    }
    this.refreshIfActive();
  }

  private removeFromOtherZones(field: string, targetZone: 'rowGroups' | 'columnGroups' | 'values'): void {
    if (targetZone !== 'rowGroups') {
      this.config.rowGroupFields = (this.config.rowGroupFields ?? []).filter((f) => f !== field);
    }
    if (targetZone !== 'columnGroups') {
      this.config.columnGroupFields = (this.config.columnGroupFields ?? []).filter((f) => f !== field);
    }
    if (targetZone !== 'values') {
      this.config.valueFields = (this.config.valueFields ?? []).filter((v) => v.field !== field);
    }
  }

  private addValueField(field: string, aggFunc: AggFunc): void {
    const current = this.config.valueFields ?? [];
    if (!current.some((v) => v.field === field)) {
      this.config.valueFields = [...current, { field, aggFunc }];
    }

    this.removeFromOtherZones(field, 'values');
    this.refreshIfActive();
  }

  private removeValueField(field: string): void {
    this.config.valueFields = (this.config.valueFields ?? []).filter((v) => v.field !== field);
    this.refreshIfActive();
  }

  private updateValueAggFunc(field: string, aggFunc: AggFunc): void {
    const valueFields = this.config.valueFields ?? [];
    const fieldIndex = valueFields.findIndex((v) => v.field === field);
    if (fieldIndex >= 0) {
      valueFields[fieldIndex] = { ...valueFields[fieldIndex], aggFunc };
      this.config.valueFields = [...valueFields];
    }
    if (this.isActive) this.refresh();
  }

  // #region Event Helpers

  private emitToggle(key: string, expanded: boolean): void {
    const flatRow = this.rows.find((r) => (r as pivotEngine.PivotDataRow).__pivotRowKey === key) as
      pivotEngine.PivotDataRow | undefined;
    this.emit<PivotToggleDetail>('pivot-toggle', {
      key,
      expanded,
      label: (flatRow?.__pivotLabel as string) ?? key,
      depth: (flatRow?.__pivotDepth as number) ?? 0,
    });
  }

  private emitConfigChange(property: string, field?: string, zone?: 'rowGroups' | 'columnGroups' | 'values'): void {
    this.emit<PivotConfigChangeDetail>('pivot-config-change', { property, field, zone });
  }

  // #endregion

  // #region Value Formatting

  /**
   * Build value formatters from PivotValueField.format or original column format.
   * Keyed by `valueFields` index — the same field may appear multiple times with
   * different aggregators and formatters.
   */
  private buildValueFormatters(): void {
    this.valueFormatters.clear();
    const valueFields = this.config.valueFields ?? [];
    for (let index = 0; index < valueFields.length; index++) {
      const vf = valueFields[index];
      if (vf.format) {
        this.valueFormatters.set(index, vf.format);
      } else {
        // Check if the original column had a format function
        const origCol = this.originalColumns.find((c) => c.field === vf.field);
        if (origCol) {
          const allCols = this.grid.getAllColumns?.() ?? this.grid.columns ?? [];
          const col = allCols.find((c: { field: string }) => c.field === vf.field) as
            { field: string; format?: (value: unknown, row: unknown) => string } | undefined;
          if (col?.format) {
            const fmt = col.format;
            // Aggregates have no source row, so `row` is undefined; a row-reading
            // formatter falls back to the raw number (warned once per value field).
            const onError = (error: unknown) => {
              if (this.formatErrorFields.has(vf.field)) return;
              this.formatErrorFields.add(vf.field);
              this.warn(FORMAT_ERROR, `Format error in column '${vf.field}' while formatting pivot values: ${error}`);
            };
            this.valueFormatters.set(index, (v: number) => tryFormat(fmt, v, undefined, onError) ?? String(v));
          }
        }
      }
    }
  }

  // #endregion
}
