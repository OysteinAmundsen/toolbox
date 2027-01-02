/**
 * Selection Plugin (Class-based)
 *
 * Provides selection functionality for tbw-grid.
 * Supports three modes:
 * - 'cell': Single cell selection (default). No border, just focus highlight.
 * - 'row': Row selection. Clicking a cell selects the entire row.
 * - 'range': Range selection. Shift+click or drag to select rectangular cell ranges.
 */

import { GridClasses } from '../../core/constants';
import { announce, getA11yMessage } from '../../core/internal/aria';
import { getPrimaryPointer } from '../../core/internal/pointer-modality';
import { isHeaderControlEvent } from '../../core/internal/utils';
import type { GridElement, HeaderClickEvent, PluginManifest, PluginQuery } from '../../core/plugin/base-plugin';
import { BaseGridPlugin, CellClickEvent, CellMouseEvent } from '../../core/plugin/base-plugin';
import { isExpanderColumn, isUtilityColumn } from '../../core/plugin/expander-column';
import type { ColumnConfig, GridHost } from '../../core/types';
import type { ContextMenuParams, HeaderContextMenuItem } from '../context-menu/types';
import {
  createDragAlternativeMenu,
  type DragAlternativeAction,
  type DragAlternativeMenu,
} from '../shared/drag-alternative-menu';
import {
  isEditorKeyTarget,
  isFormFieldKeyTarget,
  isOutsideRowsKeyTarget,
  isTextEntryKeyTarget,
} from '../shared/form-field-target';
import {
  computeKeyboardExtension,
  fieldsBetween,
  normalizeMode,
  selectableColumnFields,
  type NormalizedModeConfig,
} from './column-selection';
import {
  createRangeFromAnchor,
  getAllCellsInRanges,
  isCellInAnyRange,
  normalizeRange,
  rangesEqual,
  toPublicRanges,
} from './range-selection';
import styles from './selection.css?inline';
import { RangeCornerHandles, SelectionToolbar, type RangeCorner, type RangeRect } from './touch-selection';
import type {
  CellRange,
  InternalCellRange,
  SelectionAxis,
  SelectionChangeDetail,
  SelectionConfig,
  SelectionMode,
  SelectionResult,
} from './types';

/**
 * Resolve the primary in-row mode from a config that may be a single string
 * or an array. Used by `configRules` (which run before `attach()` populates
 * the cached normalized mode). Falls back to `'cell'` on invalid input —
 * `attach()` will throw the proper error message later.
 */
function primaryModeOf(mode: SelectionMode | SelectionMode[] | undefined): SelectionMode {
  if (typeof mode === 'string') return mode;
  if (Array.isArray(mode)) {
    const other = mode.find((m) => m !== 'column');
    if (other) return other;
    if (mode.includes('column')) return 'column';
  }
  return 'cell';
}

/** Special field name for the selection checkbox column */
const CHECKBOX_COLUMN_FIELD = '__tbw_checkbox';

/** Selection's column index spaces (see `SelectionPlugin#columnSpace`). */
interface ColumnSpace {
  rendered: readonly ColumnConfig[];
  all: readonly ColumnConfig[];
  toAll: readonly number[] | null;
  toRendered: readonly number[] | null;
}

/**
 * Order band for the range-extension item contributed to the context menu.
 * `insertGroupSeparators` groups by the tens digit, so 60 keeps it in its own
 * group below column move (50-53).
 */
const EXTEND_ITEM_ORDER = 60;

/** Keys that move grid focus — selection reacts to these in cell/range mode. */
const NAV_KEYS: readonly string[] = [
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Tab',
  'Home',
  'End',
  'PageUp',
  'PageDown',
];

/**
 * Build the selection change event detail for the current state.
 *
 * `axis` decides which axis "won" — when both row and column are populated
 * (which can only happen in transient states inside mutual-exclusion handling),
 * `axis` is the source of truth for which one to report.
 */
function buildSelectionEvent(
  configuredMode: SelectionMode | SelectionMode[],
  axis: SelectionAxis,
  primary: SelectionMode,
  state: {
    selectedCell: { row: number; col: number } | null;
    selected: Set<number>;
    ranges: InternalCellRange[];
    selectedColumns: Set<string>;
  },
  colCount: number,
  visibleColumnFieldsInOrder: readonly string[],
): SelectionChangeDetail {
  // Column axis active → ignore in-row state, report column field names in
  // visible-column order. WHY: `Set` insertion order reflects toggle history
  // (so the same selection emits different orderings depending on how the
  // user reached it), which makes `selection-change.detail.selectedColumns`
  // non-deterministic for consumers. Filtering the visible field list keeps
  // the event detail stable and consistent with `getSelectedColumns()`.
  if (axis === 'column' && state.selectedColumns.size > 0) {
    return {
      mode: configuredMode,
      activeAxis: 'column',
      ranges: [],
      selectedColumns: visibleColumnFieldsInOrder.filter((f) => state.selectedColumns.has(f)),
    };
  }

  if (primary === 'cell' && state.selectedCell) {
    return {
      mode: configuredMode,
      activeAxis: 'cell',
      ranges: [
        {
          from: { row: state.selectedCell.row, col: state.selectedCell.col },
          to: { row: state.selectedCell.row, col: state.selectedCell.col },
        },
      ],
      selectedColumns: [],
    };
  }

  if (primary === 'row' && state.selected.size > 0) {
    // Sort rows and merge contiguous indices into minimal ranges
    const sorted = [...state.selected].sort((a, b) => a - b);
    const ranges: CellRange[] = [];
    let start = sorted[0];
    let end = start;
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] === end + 1) {
        end = sorted[i];
      } else {
        ranges.push({ from: { row: start, col: 0 }, to: { row: end, col: colCount - 1 } });
        start = sorted[i];
        end = start;
      }
    }
    ranges.push({ from: { row: start, col: 0 }, to: { row: end, col: colCount - 1 } });
    return { mode: configuredMode, activeAxis: 'row', ranges, selectedColumns: [] };
  }

  if (primary === 'range' && state.ranges.length > 0) {
    return {
      mode: configuredMode,
      activeAxis: 'range',
      ranges: toPublicRanges(state.ranges),
      selectedColumns: [],
    };
  }

  return { mode: configuredMode, activeAxis: 'none', ranges: [], selectedColumns: [] };
}

/**
 * Selection Plugin for tbw-grid
 *
 * Adds cell, row, and range selection capabilities to the grid with full keyboard support.
 * Whether you need simple cell highlighting or complex multi-range selections, this plugin has you covered.
 *
 * ## Installation
 *
 * ```ts
 * import { SelectionPlugin } from '@toolbox-web/grid/plugins/selection';
 * ```
 *
 * ## Selection Modes
 *
 * Configure the plugin with one of three modes via {@link SelectionConfig}:
 *
 * - **`'cell'`** - Single cell selection (default). Click cells to select individually.
 * - **`'row'`** - Full row selection. Click anywhere in a row to select the entire row.
 * - **`'range'`** - Rectangular selection. Click and drag or Shift+Click to select ranges.
 *
 * ## Keyboard Shortcuts
 *
 * | Shortcut | Action |
 * |----------|--------|
 * | `Arrow Keys` | Move selection |
 * | `Shift + Arrow` | Extend selection (range mode) |
 * | `Ctrl/Cmd + Click` | Toggle selection (multi-select) |
 * | `Shift + Click` | Extend to clicked cell/row |
 * | `Ctrl/Cmd + A` | Select all (range mode) |
 * | `Escape` | Clear selection |
 *
 * > **Note:** When `multiSelect: false`, Ctrl/Shift modifiers are ignored —
 * > clicks always select a single item.
 *
 * ## CSS Custom Properties
 *
 * | Property | Description |
 * |----------|-------------|
 * | `--tbw-focus-background` | Focused row background |
 * | `--tbw-range-selection-bg` | Range selection fill |
 * | `--tbw-range-border-color` | Range selection border |
 *
 * @example Basic row selection
 * ```ts
 * grid.gridConfig = {
 *   columns: [...],
 *   plugins: [new SelectionPlugin({ mode: 'row' })],
 * };
 * ```
 *
 * @example Range selection with event handling
 * ```ts
 * grid.gridConfig = {
 *   plugins: [new SelectionPlugin({ mode: 'range' })],
 * };
 *
 * grid.on('selection-change', ({ mode, ranges }) => {
 *   console.log(`Selected ${ranges.length} ranges in ${mode} mode`);
 * });
 * ```
 *
 * @example Programmatic selection control
 * ```ts
 * const plugin = grid.getPluginByName('selection');
 *
 * // Get current selection
 * const selection = plugin.getSelection();
 * console.log(selection.ranges);
 *
 * // Set selection programmatically
 * plugin.setRanges([{ from: { row: 0, col: 0 }, to: { row: 5, col: 3 } }]);
 *
 * // Clear all selection
 * plugin.clearSelection();
 * ```
 *
 * @see {@link SelectionMode} for detailed mode descriptions
 * @see {@link SelectionConfig} for configuration options
 * @see {@link SelectionResult} for the selection result structure
 * @see {@link SelectionConfig} for interactive examples in the docs site
 * @since 0.1.1
 */
export class SelectionPlugin extends BaseGridPlugin<SelectionConfig> {
  /**
   * Plugin manifest - declares queries and configuration validation rules.
   * @internal
   */
  static override readonly manifest: PluginManifest<SelectionConfig> = {
    hookPriority: {
      // Inject the checkbox before pinned-columns reorders and applies sticky offsets.
      processColumns: -20,
    },
    queries: [
      { type: 'getSelection', description: 'Get the current selection state' },
      { type: 'selectRows', description: 'Select specific rows by index (row mode only)' },
      {
        type: 'getSelectedRowIndices',
        description: 'Get sorted array of row indices touched by the current selection (works in all modes)',
      },
      { type: 'getSelectedRows', description: 'Get actual row objects for the current selection (works in all modes)' },
      { type: 'getSelectedColumns', description: 'Get field names of selected columns (column mode only)' },
      { type: 'selectColumns', description: 'Select specific columns by field name (column mode only)' },
      {
        type: 'selectContextMenuTarget',
        description:
          'Move the selection to the cell a context menu was invoked on unless it is already selected; returns getSelectedRowIndices()',
      },
      {
        type: 'getContextMenuItems',
        description: 'Contribute the non-dragging range-extension action (WCAG 2.2 SC 2.5.7)',
      },
    ],
    configRules: [
      {
        id: 'selection/range-dblclick',
        severity: 'warn',
        message:
          `"triggerOn: 'dblclick'" has no effect when mode is "range".\n` +
          `  → Range selection uses drag interaction (mousedown → mousemove), not click events.\n` +
          `  → The "triggerOn" option only affects "cell" and "row" selection modes.`,
        check: (config) => primaryModeOf(config.mode) === 'range' && config.triggerOn === 'dblclick',
      },
      {
        id: 'selection/column-checkbox',
        severity: 'warn',
        message:
          `"checkbox: true" only renders in row mode.\n` +
          `  → Column selection has no checkbox UI; activate columns via Ctrl+Click on a header or Ctrl+Space on a focused cell.`,
        check: (config) => !!config.checkbox && primaryModeOf(config.mode) !== 'row',
      },
    ],
  };

  /** @internal */
  readonly name = 'selection';
  /** @internal */
  override readonly styles = styles;

  /** @internal */
  protected override get defaultConfig(): Partial<SelectionConfig> {
    return {
      mode: 'cell',
      triggerOn: 'click',
      enabled: true,
      multiSelect: true,
      touchMode: 'transient',
    };
  }

  // #region Touch Selection State (#304)

  /**
   * True while touch selection mode is active — long-press entered it, plain
   * taps now toggle instead of replacing, and the selection toolbar is shown.
   *
   * Read-only for consumers; drive it with {@link exitTouchSelection}.
   *
   * @since 3.5.0
   */
  get touchSelectionActive(): boolean {
    return this.#touchActive;
  }

  #touchActive = false;
  /**
   * Whether the *current* range was started by a finger/stylus. Gates the
   * corner handles: on desktop they would sit inside other ranges (multi-range
   * is mouse-only) and get in the way of normal drag-selection.
   */
  #rangeFromCoarsePointer = false;
  readonly #toolbar = new SelectionToolbar();
  readonly #cornerHandles = new RangeCornerHandles();

  // #endregion

  // #region Non-dragging range alternatives (WCAG 2.2 SC 2.5.7)

  /** Corner waiting for the tap that will place it, set by tapping its handle. */
  #armedCorner: RangeCorner | null = null;
  /**
   * Last cell the user deliberately anchored with a *primary* interaction.
   * Kept separate from {@link cellAnchor} because opening a context menu outside
   * the range re-anchors that one so the menu targets the invoked cell (see
   * `#selectContextMenuTarget`) — which would leave "Extend selection to here"
   * with nothing to extend from.
   */
  #extendAnchor: { row: number; col: number } | null = null;
  #extendMenu: DragAlternativeMenu | null = null;

  // #endregion

  // #region Internal State
  /** Row selection state (row mode) */
  private selected = new Set<number>();
  private lastSelected: number | null = null;
  private anchor: number | null = null;

  /** Range selection state (range mode) */
  private ranges: InternalCellRange[] = [];
  private activeRange: InternalCellRange | null = null;
  private cellAnchor: { row: number; col: number } | null = null;
  private isDragging = false;

  /** Pending keyboard navigation update (processed in afterRender) */
  private pendingKeyboardUpdate: { shiftKey: boolean; focus?: { row: number; col: number } } | null = null;

  /** Pending row-mode keyboard update (processed in afterRender) */
  private pendingRowKeyUpdate: { shiftKey: boolean } | null = null;

  /** Cell selection state (cell mode) */
  private selectedCell: { row: number; col: number } | null = null;

  /**
   * Column selection state (column mode / `['row','column']` array mode).
   * Stored as field-name strings so selection survives column pinning,
   * reordering, and virtualization recycling.
   */
  private selectedColumns = new Set<string>();
  /** Anchor column for Ctrl+Shift+click range extension. */
  private columnAnchor: string | null = null;
  /** Head column for Ctrl+Shift+Arrow keyboard extension. */
  private columnHead: string | null = null;
  /** Which axis last won. Drives `SelectionChangeDetail.activeAxis` and mutual exclusion. */
  private activeAxis: SelectionAxis = 'none';

  /**
   * Normalized mode config, computed once in `attach()`. All mode checks in this
   * plugin go through `this.#mode` rather than `this.config.mode` so the
   * single-string vs. array distinction is resolved in exactly one place.
   */
  #mode: NormalizedModeConfig = { primary: 'cell', columnEnabled: false, bothAxes: false };

  /** Last synced focus row — used to detect when grid focus moves so selection follows */
  private lastSyncedFocusRow = -1;
  /** Last synced focus col (cell mode) */
  private lastSyncedFocusCol = -1;

  /** Debounce timer for selection announcements */
  private announceTimer: ReturnType<typeof setTimeout> | null = null;
  /** Set by Shift/Ctrl+Space so the next announcement names the rows/columns selected. */
  #pendingSpanAnnouncement: { axis: 'row' | 'column'; count: number } | null = null;
  /** Range built by Shift/Ctrl+Space; Shift+Arrow keeps its spanned axis full while it is still `activeRange`. */
  #spanRange: { axis: 'row' | 'column'; range: InternalCellRange } | null = null;

  /** True when selection was explicitly set (click/keyboard) — prevents #syncSelectionToFocus from overwriting */
  private explicitSelection = false;

  // #endregion

  // #region Private Helpers - Selection Enabled Check

  /**
   * Check if selection is enabled at the grid level.
   * Grid-wide `selectable: false` or plugin's `enabled: false` disables all selection.
   */
  private isSelectionEnabled(): boolean {
    // Check plugin config first
    if (this.config.enabled === false) return false;
    // Check grid-level config
    return this.grid.effectiveConfig?.selectable !== false;
  }

  // #endregion

  // #region Private Helpers - Selectability

  /**
   * Check if a row/cell is selectable.
   * Returns true if selectable, false if not.
   */
  private checkSelectable(rowIndex: number, colIndex?: number): boolean {
    // -1: a rendered column with no selection-space index (see #columnSpace) is never selectable.
    if (colIndex !== undefined && colIndex < 0) return false;
    const { isSelectable } = this.config;
    if (!isSelectable) return true; // No callback = all selectable

    const row = this.rows[rowIndex];
    if (!row) return false;

    // colIndex is a selection-space index (see #columnSpace)
    const column = colIndex !== undefined ? this.#columnSpace().all[colIndex] : undefined;
    return isSelectable(row, rowIndex, column, colIndex);
  }

  /**
   * Check if an entire row is selectable (for row mode).
   */
  private isRowSelectable(rowIndex: number): boolean {
    return this.checkSelectable(rowIndex);
  }

  /**
   * Check if a cell is selectable (for cell/range modes).
   */
  private isCellSelectable(rowIndex: number, colIndex: number): boolean {
    return this.checkSelectable(rowIndex, colIndex);
  }

  // #endregion

  // #region Column index space (#633)

  /** Cached {@link #columnSpace} result, rebuilt when the rendered column array changes. */
  #colSpace: ColumnSpace | null = null;

  /**
   * The column index space of all selection state (ranges, anchors, `selectedCell`) and of the
   * public `col` coordinates: `all` = every visible column, never narrowed by column windowing
   * (ColumnVirtualization), so selection survives horizontal scrolling. `data-col` and
   * `_focusCol` index the RENDERED columns; convert with {@link #toAllCol} / {@link #toRenderedCol}
   * at the DOM boundary only. `toAll` (rendered → all) and `toRendered` (all → rendered, -1 when
   * outside the window) are `null` when nothing is windowed and both spaces are identical.
   * Rebuilt per rendered array, i.e. once per window move.
   */
  #columnSpace(): ColumnSpace {
    const rendered = this.visibleColumns;
    if (this.#colSpace?.rendered === rendered) return this.#colSpace;
    const all = this.columns.filter((c) => !c.hidden);
    let space: ColumnSpace = { rendered, all: rendered, toAll: null, toRendered: null };
    if (all.length !== rendered.length) {
      // Object identity first (the `windowColumns` contract: a subset of the same objects), then
      // the field when it is unique, so a plugin that clones its window still maps. A cloned column
      // whose field is shared cannot be resolved; only that column maps to -1 (unselectable),
      // the rest of the window keeps full-list semantics.
      const byObject = new Map(all.map((c, i) => [c, i]));
      const byField = new Map<string, number>();
      for (let i = 0; i < all.length; i++) byField.set(all[i].field, byField.has(all[i].field) ? -1 : i);
      const toAll = rendered.map((c) => byObject.get(c) ?? byField.get(c.field) ?? -1);
      const toRendered = new Array<number>(all.length).fill(-1);
      toAll.forEach((a, r) => {
        if (a >= 0) toRendered[a] = r;
      });
      space = { rendered, all, toAll, toRendered };
    }
    this.#colSpace = space;
    return space;
  }

  /** Rendered index (`data-col`, `_focusCol`) → selection-space index; -1 when there is none. */
  #toAllCol(renderedIndex: number): number {
    if (renderedIndex < 0) return -1;
    const { toAll } = this.#columnSpace();
    return toAll ? (toAll[renderedIndex] ?? -1) : renderedIndex;
  }

  /** Selection-space index → rendered index (`data-col`); -1 when the column is outside the rendered window. */
  #toRenderedCol(col: number): number {
    const { toRendered } = this.#columnSpace();
    return toRendered ? (toRendered[col] ?? -1) : col;
  }

  /** The focused cell in selection space (column -1 while it is scrolled out of the rendered window). */
  #focusCell(): { row: number; col: number } {
    return { row: this.grid._focusRow, col: this.#toAllCol(this.grid._focusCol) };
  }

  // #endregion

  // #region Lifecycle

  /** @internal */
  override attach(grid: GridElement): void {
    super.attach(grid);

    // Pooled rows may carry markers painted by another instance while this one
    // was detached — the first pass after (re)attach must always wipe.
    this.#paintedMarks = true;

    // Resolve the user-supplied mode (string OR array) into a single normalized
    // shape. Throws on invalid combinations (e.g. ['row', 'cell']).
    this.#mode = normalizeMode(this.config.mode);

    // Subscribe to events that invalidate selection
    // When rows change due to filtering/grouping/tree/sort operations, selection indices become invalid
    this.on('filter-change', () => this.clearSelectionSilent());
    this.on('filter-result-commit', () => this.clearSelectionSilent());
    this.on('group-toggle', () => this.clearSelectionSilent());
    this.on('tree-expand', () => this.clearSelectionSilent());
    this.on('sort-change', () => this.clearSelectionSilent());

    // Auto-select the row currently being edited so consumers of getSelectedRows()
    // / selectedRows() always see the row the user is actually working with.
    // Issue #284: editing and selection were independent, so a row could be in
    // edit mode while selectedRows() returned a stale (or different) row.
    // Only meaningful in row mode — cell mode tracks single-cell focus, range
    // mode is for bulk selection. We listen to `edit-open` (broadcast by
    // EditingPlugin) — `edit-close` is intentionally ignored so existing
    // selections are preserved when the user finishes editing.
    this.on<{ rowIndex: number; row: unknown }>('edit-open', ({ rowIndex, row }) => {
      if (!this.isSelectionEnabled()) return;
      if (row == null || rowIndex < 0) return;
      if (this.#mode.primary !== 'row') return;
      if (!this.isRowSelectable(rowIndex)) return;
      if (this.selected.has(rowIndex)) return;
      // multiSelect: false → replace; otherwise add to existing set so
      // multi-selection is preserved when the user enters edit on one row.
      if (this.config.multiSelect === false) {
        this.selected.clear();
      }
      this.selected.add(rowIndex);
      this.lastSelected = rowIndex;
      this.anchor = rowIndex;
      this.explicitSelection = true;
      this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
      this.requestAfterRender();
    });

    // Source-row collection replaced from outside (host swapped `[rows]`).
    // `data-change` also fires for in-place cell edits, so gate on sourceRowCount
    // changing — the only signal that the source collection actually grew/shrank.
    // Without this, stored row indices resolve against a different array and
    // getSelectedRows() silently returns the wrong rows.
    let lastSourceRowCount = -1;
    grid.addEventListener(
      'data-change',
      ((event: CustomEvent<{ sourceRowCount: number }>) => {
        if (!this.isOwnTarget(event)) return;
        const { sourceRowCount } = event.detail;
        const hasSelection = this.selected.size > 0 || this.ranges.length > 0 || this.selectedCell !== null;
        if (lastSourceRowCount !== -1 && sourceRowCount !== lastSourceRowCount && hasSelection) {
          this.clearSelectionSilent();
        }
        lastSourceRowCount = sourceRowCount;
      }) as EventListener,
      { signal: this.disconnectSignal },
    );

    // A host sync (#1080) swaps new rows into the view (same order), and its rebuild can re-sort
    // or re-filter them. Once a rebuilt view replaces the swapped one (not on a cascade's earlier
    // `row-set-change`), follow the selected rows by ID.
    let swapped: readonly unknown[] | undefined;
    let syncedSource: unknown;
    // Whether the pending sync changed any value (a nested Tree row reports its parent, and a
    // second sync may replace a row again, so this is not tracked per row).
    let changed = false;
    this.on('row-sync', (rows) => {
      swapped = this.rows;
      syncedSource = rows;
    });
    grid.addEventListener(
      'cell-change',
      ((event: CustomEvent<{ source: string }>) => {
        if (swapped && this.isOwnTarget(event) && event.detail.source === 'sync') changed = true;
      }) as EventListener,
      { signal: this.disconnectSignal },
    );
    this.on('row-set-change', () => {
      if (!swapped || this.rows === swapped) return;
      const view = swapped;
      const source = syncedSource;
      const valuesChanged = changed;
      swapped = syncedSource = undefined; // hold no host data past the rebuild
      // Reset before `#followRows`: its synchronous `selection-change` may start the next sync.
      changed = false;
      // A `rows` replacement overtook the sync before this rebuild (any length), or the sync dropped
      // rows added through the API (`data-change` clears): it is not a sync to follow.
      if (this.sourceRows !== source) return;
      if (lastSourceRowCount !== -1 && this.sourceRows.length !== lastSourceRowCount) return;
      this.#followRows(view, valuesChanged);
    });

    // SC 2.5.7 fallback: without a ContextMenuPlugin there is no menu to
    // contribute "Extend selection to here" to, so host a bare one. Delegated
    // rather than per-cell — cells are recycled on every render.
    grid.addEventListener(
      'contextmenu',
      ((event: MouseEvent) => {
        if (!this.isOwnTarget(event)) return;
        if (this.#contextMenuPlugin()) return; // the real menu owns this gesture
        const cell = (event.target as Element | null)?.closest?.<HTMLElement>('.cell[data-row][data-col]');
        if (!cell) return;
        const row = parseInt(cell.getAttribute('data-row') ?? '-1', 10);
        const col = this.#toAllCol(parseInt(cell.getAttribute('data-col') ?? '-1', 10));
        const actions = this.#extendActions(row, col);
        if (!actions) return;
        event.preventDefault();
        this.#openExtendMenu(cell, actions);
      }) as EventListener,
      { signal: this.disconnectSignal },
    );
  }

  /**
   * Handle queries from other plugins.
   * @internal
   */
  override handleQuery(query: PluginQuery): unknown {
    if (query.type === 'getSelection') {
      return this.getSelection();
    }
    if (query.type === 'getSelectedRowIndices') {
      return this.getSelectedRowIndices();
    }
    if (query.type === 'getSelectedRows') {
      return this.getSelectedRows();
    }
    if (query.type === 'selectRows') {
      this.selectRows(query.context as number[]);
      return true;
    }
    if (query.type === 'getSelectedColumns') {
      return this.getSelectedColumns();
    }
    if (query.type === 'selectColumns') {
      const fields = query.context as string[];
      this.#setColumnSelection(fields);
      return true;
    }
    if (query.type === 'selectContextMenuTarget') {
      const { rowIndex, colIndex } = query.context as { rowIndex: number; colIndex: number };
      this.#selectContextMenuTarget(rowIndex, this.#toAllCol(colIndex));
      return this.getSelectedRowIndices();
    }
    if (query.type === 'getContextMenuItems') {
      const params = query.context as ContextMenuParams | undefined;
      if (!params || params.isHeader) return undefined;
      const actions = this.#extendActions(params.rowIndex, this.#toAllCol(params.columnIndex));
      if (!actions) return undefined;
      return actions.map((action, i): HeaderContextMenuItem => ({
        id: `selection-extend-${i}`,
        label: action.label,
        disabled: action.disabled,
        action: () => action.run(),
        order: EXTEND_ITEM_ORDER + i,
      }));
    }
    return undefined;
  }

  /** @internal */
  override detach(): void {
    // Clear aria-multiselectable that we set on the role=grid element.
    // Other lifecycle teardown happens below.
    const rowsBodyEl = this.gridElement?.querySelector('.rows-body');
    rowsBodyEl?.removeAttribute('aria-multiselectable');

    this.#toolbar.destroy();
    this.#cornerHandles.destroy();
    this.#extendMenu?.dispose();
    this.#extendMenu = null;
    this.#armedCorner = null;
    this.#extendAnchor = null;
    this.#touchActive = false;

    this.selected.clear();
    this.ranges = [];
    this.activeRange = null;
    this.cellAnchor = null;
    this.isDragging = false;
    this.selectedCell = null;
    this.selectedColumns.clear();
    this.columnAnchor = null;
    this.columnHead = null;
    this.activeAxis = 'none';
    this.pendingKeyboardUpdate = null;
    this.pendingRowKeyUpdate = null;
    this.lastSyncedFocusRow = -1;
    this.lastSyncedFocusCol = -1;
    // Cancel the debounced screen-reader announcement so it can't fire after
    // teardown (the callback reaches `announce()` → `requestAnimationFrame`,
    // which is undefined once the host/DOM env is gone — surfaces as an
    // "Unhandled Error: requestAnimationFrame is not defined" in tests).
    if (this.announceTimer) {
      clearTimeout(this.announceTimer);
      this.announceTimer = null;
    }
  }

  /**
   * Clear selection without emitting an event.
   * Used when selection is invalidated by external changes (filtering, grouping, etc.)
   *
   * Column selection is intentionally PRESERVED here — it tracks field names,
   * not row indices, so it stays valid across filter/sort/group changes. Use
   * {@link clearSelection} (public) or {@link #clearAllAxesSilent} for a full wipe.
   */
  private clearSelectionSilent(): void {
    this.selected.clear();
    this.ranges = [];
    this.activeRange = null;
    this.cellAnchor = null;
    this.selectedCell = null;
    this.lastSelected = null;
    this.anchor = null;
    this.lastSyncedFocusRow = -1;
    this.lastSyncedFocusCol = -1;
    if (this.activeAxis !== 'column') {
      this.activeAxis = 'none';
    }
    this.requestAfterRender();
  }

  /**
   * Move a row-indexed selection from `view` (the swapped view its indices refer to, holding the
   * new row objects) to where its rows are in the rebuilt view, by ID. A row that left the view is
   * deselected. Ranges cover positions, not rows, so a range selection with a moved row is
   * cleared. `selection-change` follows when the selection moved or the sync `changed` values:
   * the selected rows may be new objects with new values.
   */
  #followRows(view: readonly unknown[], changed: boolean): void {
    const host: GridHost = this.grid;
    type Keyed = { __rowCacheKey?: unknown } | undefined;
    const to = (index: number | null | undefined): number | null => {
      if (index == null) return null;
      const row = view[index];
      // The same entry at an index both views hold (an untouched ID-less Tree child, a `null`) stays.
      if (index < view.length && index < this.rows.length && this.rows[index] === row) return index;
      // A synthetic row (e.g. a group header) has no real ID: it stays if its stable key does.
      const key = (row as Keyed)?.__rowCacheKey;
      if (key != null) return (this.rows[index] as Keyed)?.__rowCacheKey === key ? index : null;
      let id: string | undefined;
      try {
        id = row == null ? undefined : this.grid.getRowId(row);
      } catch {
        // a row without an ID cannot be followed
      }
      return id == null ? null : (host._getRowEntry(id)?.index ?? null);
    };
    const moved = (index: number | null | undefined) => index != null && to(index) !== index;
    // Range anchors (Shift+click/Arrow, "Extend selection to here") start from their record, not
    // from its old index; cleared when it left the view.
    const follow = (anchor: { row: number; col: number } | null) => {
      const row = anchor && to(anchor.row);
      return anchor && row != null ? { ...anchor, row } : null;
    };
    this.#extendAnchor = follow(this.#extendAnchor);
    this.cellAnchor = follow(this.cellAnchor);
    const indices = [...this.selected, this.selectedCell?.row, this.anchor, this.lastSelected];
    if (!this.ranges.length && indices.every((index) => index == null)) return;
    // Only indices in either view: a programmatic range may extend past either end.
    const last = Math.max(view.length, this.rows.length) - 1;
    const inRanges = (test: (index: number) => boolean) =>
      this.ranges.some(({ startRow, endRow }) => {
        const end = Math.min(last, Math.max(startRow, endRow));
        for (let index = Math.max(0, Math.min(startRow, endRow)); index <= end; index++) {
          if (test(index)) return true;
        }
        return false;
      });
    let quiet = false;
    if (inRanges(moved)) {
      const cellAnchor = this.cellAnchor;
      this.clearSelectionSilent();
      this.cellAnchor = cellAnchor; // the next Shift+click still extends from the (followed) anchor
    } else if (indices.some(moved)) {
      this.selected = new Set([...this.selected].map(to).filter((index): index is number => index != null));
      this.anchor = to(this.anchor);
      this.lastSelected = to(this.lastSelected);
      const row = this.selectedCell && to(this.selectedCell.row);
      this.selectedCell = row == null || !this.selectedCell ? null : { ...this.selectedCell, row };
    } else if (!changed) {
      return; // same rows with the same values
    } else {
      quiet = true; // only values changed: consumers need the new rows, screen readers hear nothing new
    }
    this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent(quiet));
    this.requestAfterRender();
  }

  // #endregion

  // #region Touch Selection Mode (#304)

  /**
   * True when a press originated from a finger or stylus.
   *
   * Prefers the per-event `pointerType` over the `(pointer: coarse)` media
   * query so that a hybrid device (e.g. a Surface with both a touchscreen and
   * a mouse) keeps mouse chords working while touch gets the long-press idiom.
   */
  #isCoarseEvent(e: MouseEvent): boolean {
    const pointerType = (e as PointerEvent).pointerType;
    if (pointerType === 'touch' || pointerType === 'pen') return true;
    if (pointerType === 'mouse') return false;
    return getPrimaryPointer() === 'coarse';
  }

  /**
   * Enter touch selection mode, seeding it with `rowIndex`.
   *
   * Long-pressing a row while already in the mode range-extends from the
   * anchor instead — that branch is handled by the caller.
   */
  #enterTouchSelection(rowIndex: number): boolean {
    if (!this.isRowSelectable(rowIndex)) return false;
    this.#touchActive = true;
    this.selected.clear();
    this.selected.add(rowIndex);
    this.anchor = rowIndex;
    this.lastSelected = rowIndex;
    this.explicitSelection = true;
    this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
    this.requestAfterRender();
    return true;
  }

  /**
   * Leave touch selection mode.
   *
   * With the default `touchMode: 'transient'` this also clears the selection —
   * the mode *is* the selection, as in Gmail. With `touchMode: 'sticky'` the
   * selection survives so a later round can build on it.
   *
   * No-op when the mode is not active.
   *
   * @since 3.5.0
   */
  exitTouchSelection(): void {
    if (!this.#touchActive) return;
    this.#touchActive = false;
    if ((this.config.touchMode ?? 'transient') === 'transient') {
      this.selected.clear();
      this.anchor = null;
      this.lastSelected = null;
      this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
    }
    this.requestAfterRender();
  }

  /** Range-extend from the touch anchor to `rowIndex` (second long-press). */
  #extendTouchSelection(rowIndex: number): void {
    const anchor = this.anchor ?? rowIndex;
    const start = Math.min(anchor, rowIndex);
    const end = Math.max(anchor, rowIndex);
    for (let i = start; i <= end; i++) {
      if (this.isRowSelectable(i)) this.selected.add(i);
    }
    this.lastSelected = rowIndex;
    this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
    this.requestAfterRender();
  }

  /** The `ContextMenuPlugin` instance, when one is registered. */
  #contextMenuPlugin(): { showMenu(x: number, y: number, params: Record<string, unknown>): void } | undefined {
    const plugin = this.grid?.getPluginByName?.('contextMenu') ?? this.grid?.getPluginByName?.('context-menu');
    const candidate = plugin as { showMenu?: unknown } | undefined;
    return typeof candidate?.showMenu === 'function'
      ? (candidate as { showMenu(x: number, y: number, params: Record<string, unknown>): void })
      : undefined;
  }

  /** Resolve the rendered cell element for a (row, selection-space col) pair; null when it is not rendered. */
  #cellFor(row: number, col: number): HTMLElement | null {
    const renderedCol = this.#toRenderedCol(col);
    if (renderedCol < 0) return null;
    const selector = `.cell[data-row="${row}"][data-col="${renderedCol}"]`;
    const body = this.grid._bodyEl;
    // Own rows only — a nested grid may render the same (row, col) pair.
    if (body) return body.querySelector<HTMLElement>(`:scope > .data-grid-row > ${selector}`);
    return this.gridElement?.querySelector<HTMLElement>(selector) ?? null;
  }

  /** Resolve the (row, selection-space col) of the cell under a viewport coordinate. */
  #cellAtPoint(clientX: number, clientY: number): { row: number; col: number } | null {
    const host = this.gridElement;
    const doc = host?.ownerDocument;
    const el = doc?.elementFromPoint?.(clientX, clientY);
    const cell = (el as Element | null)?.closest?.('.cell[data-row][data-col]');
    // `elementFromPoint` is document-wide: when several grids share a page the
    // drag can wander over a *different* grid's cells. Only accept cells that
    // belong to this grid instance — and not to a grid nested inside it.
    if (!cell || !host?.contains?.(cell)) return null;
    const owner = cell.closest('tbw-grid, [data-tbw-grid]');
    if (owner && owner !== host && host.contains(owner)) return null;
    const row = parseInt(cell.getAttribute('data-row') ?? '-1', 10);
    const col = this.#toAllCol(parseInt(cell.getAttribute('data-col') ?? '-1', 10));
    return row >= 0 && col >= 0 ? { row, col } : null;
  }

  /** Move one corner of the active range while its handle is dragged. */
  #resizeRangeCorner(corner: RangeCorner, row: number, col: number): void {
    const current = this.ranges[this.ranges.length - 1];
    if (!current) return;
    const normalized = normalizeRange(current);
    const anchor =
      corner === 'start'
        ? { row: normalized.endRow, col: normalized.endCol }
        : { row: normalized.startRow, col: normalized.startCol };
    const next = createRangeFromAnchor(anchor, { row, col });
    if (rangesEqual(current, next)) return;
    this.ranges[this.ranges.length - 1] = next;
    this.activeRange = next;
    this.cellAnchor = anchor;
    this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
    this.requestAfterRender();
  }

  // #endregion
  // #region Non-dragging range alternatives (WCAG 2.2 SC 2.5.7)

  /**
   * The single-pointer alternative to paint-dragging a range: click the first
   * cell as usual, then open the context menu on the opposite corner and pick
   * "Extend selection to here".
   *
   * Returns `null` — not an empty array — when the action does not apply, so
   * the plugin contributes nothing rather than a dead entry.
   */
  #extendActions(rowIndex: number, colIndex: number): DragAlternativeAction[] | null {
    if (this.#mode.primary !== 'range') return null;
    if (!this.isSelectionEnabled()) return null;
    if (rowIndex < 0 || colIndex < 0) return null;
    if (!this.isCellSelectable(rowIndex, colIndex)) return null;
    const anchor = this.#extendAnchor;
    if (!anchor) return null;
    if (anchor.row === rowIndex && anchor.col === colIndex) return null;
    return [
      {
        label: 'Extend selection to here',
        run: () => this.#extendSelectionTo(rowIndex, colIndex),
      },
    ];
  }

  /** Replace the active range with the rectangle from {@link #extendAnchor} to (row, col). */
  #extendSelectionTo(row: number, col: number): void {
    const anchor = this.#extendAnchor;
    if (!anchor) return;
    const next = createRangeFromAnchor(anchor, { row, col });
    this.ranges = [next];
    this.activeRange = next;
    this.cellAnchor = anchor;
    this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
    this.requestAfterRender();
  }

  /**
   * Fallback menu for when no `ContextMenuPlugin` is registered. The alternative
   * to a drag must exist whether or not an optional plugin is installed, so the
   * shared bare menu stands in — but it must never stack on top of the real one.
   */
  #openExtendMenu(anchor: HTMLElement, actions: DragAlternativeAction[]): void {
    this.#extendMenu ??= createDragAlternativeMenu('tbw-range-extend-menu', 'tbw-range-extend-menu');
    this.#extendMenu.open(anchor, 'Selection', actions);
  }

  /**
   * Arm (or disarm) a range corner after its handle was tapped rather than
   * dragged. The next cell click places the corner.
   */
  #armRangeCorner(corner: RangeCorner): void {
    this.#armedCorner = this.#armedCorner === corner ? null : corner;
    this.#cornerHandles.setArmed(this.#armedCorner);
    if (this.gridElement) {
      announce(
        this.gridElement,
        this.#armedCorner ? 'Select a cell to place the selection corner' : 'Selection corner placement cancelled',
      );
    }
  }

  /** Clear any armed corner. Returns `true` when something was actually cleared. */
  #disarmRangeCorner(): boolean {
    if (!this.#armedCorner) return false;
    this.#armedCorner = null;
    this.#cornerHandles.setArmed(null);
    return true;
  }

  // #endregion
  // #region Touch chrome

  /**
   * Render (or tear down) the touch chrome: the selection-mode toolbar and the
   * range corner handles. Called from `afterRender()`.
   *
   * The toolbar follows `#touchActive`, which can only have been set by a
   * coarse-pointer long-press — the modality check happens once, per event, at
   * entry. Re-testing the `(pointer: coarse)` media query here would break
   * hybrid devices (a Surface reports a fine primary pointer even while the
   * user is touching the screen). The corner handles follow the same rule via
   * `#rangeFromCoarsePointer`: they exist because touch has no Shift/Ctrl, so a
   * mouse-started range never gets them.
   */
  #renderTouchChrome(container: HTMLElement | null): void {
    if (!container) return;

    if (this.#touchActive) {
      this.#toolbar.show(container, this.selected.size, this.#contextMenuPlugin() !== undefined, {
        selectAll: () => this.selectAll(),
        clear: () => this.clearSelection(),
        done: () => this.exitTouchSelection(),
        more: (btn) => this.#openOverflowMenu(btn),
      });
    } else {
      this.#toolbar.destroy();
    }

    const active =
      this.#rangeFromCoarsePointer && this.#mode.primary === 'range' && this.ranges.length > 0
        ? this.ranges[this.ranges.length - 1]
        : null;
    const rect: RangeRect | null = active ? normalizeRange(active) : null;
    if (!rect) this.#disarmRangeCorner();
    this.#cornerHandles.render(container, rect, (row, col) => this.#cellFor(row, col), {
      cellAt: (x, y) => this.#cellAtPoint(x, y),
      resize: (corner, row, col) => this.#resizeRangeCorner(corner, row, col),
      commit: () => this.requestAfterRender(),
      arm: (corner) => this.#armRangeCorner(corner),
    });
  }

  /**
   * Surface the `ContextMenuPlugin` items from the toolbar's "More…" button, so
   * touch users don't lose the actions a mouse user reaches by right-clicking.
   */
  #openOverflowMenu(anchorEl: HTMLElement): void {
    const menu = this.#contextMenuPlugin();
    if (!menu) return;
    const rect = anchorEl.getBoundingClientRect?.();
    const rowIndex = this.lastSelected ?? -1;
    menu.showMenu(rect?.left ?? 0, rect?.bottom ?? 0, {
      row: rowIndex >= 0 ? this.rows[rowIndex] : null,
      rowIndex,
      // ContextMenuParams.selectedRows is a list of row *indices*, not row objects.
      selectedRows: this.getSelectedRowIndices(),
    });
  }

  // #endregion
  // #region Event Handlers

  /** @internal */
  override onCellClick(event: CellClickEvent): boolean {
    // Skip all selection if disabled at grid level or plugin level
    if (!this.isSelectionEnabled()) return false;

    // Skip if event type doesn't match configured trigger.
    // This allows dblclick mode to only select on double-click.
    const { triggerOn = 'click' } = this.config;
    if (event.originalEvent.type !== triggerOn) return false;

    switch (this.#mode.primary) {
      case 'cell':
        return this.#clickSelectCell(event);
      case 'row':
        return this.#clickSelectRow(event);
      case 'range':
        return this.#clickSelectRange(event);
      default:
        return false;
    }
  }

  /**
   * CELL MODE: single-cell selection. Skips utility columns and non-selectable
   * cells, and only emits when the selection actually changed.
   */
  #clickSelectCell(event: CellClickEvent): boolean {
    const { rowIndex } = event;
    const colIndex = this.#toAllCol(event.colIndex);

    // Check if this is a utility column (expander columns, etc.)
    // event.column is already resolved from _visibleColumns in the event builder.
    // Allow the event to propagate, but don't select utility cells.
    if (event.column && isUtilityColumn(event.column)) return false;
    if (!this.isCellSelectable(rowIndex, colIndex)) return false;

    const currentCell = this.selectedCell;
    // Same cell already selected
    if (currentCell && currentCell.row === rowIndex && currentCell.col === colIndex) return false;

    this.selectedCell = { row: rowIndex, col: colIndex };
    this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
    this.requestAfterRender();
    return false;
  }

  /** ROW MODE: multi-select with Shift/Ctrl, checkbox toggle, or single select. */
  #clickSelectRow(event: CellClickEvent): boolean {
    const { rowIndex, originalEvent, column } = event;
    if (!this.isRowSelectable(rowIndex)) return false;

    const multiSelect = this.config.multiSelect !== false;
    const shiftKey = originalEvent.shiftKey && multiSelect;
    // While touch selection mode is active a plain tap toggles, exactly as if
    // Ctrl were held — that is the whole point of the mode. Mouse chords are
    // untouched, so a hybrid device supports both at once.
    const ctrlKey = (originalEvent.ctrlKey || originalEvent.metaKey || this.#touchActive) && multiSelect;
    const isCheckbox = column?.checkboxColumn === true;

    if (shiftKey && this.anchor !== null) {
      // Shift+Click: Range select from anchor to clicked row
      const start = Math.min(this.anchor, rowIndex);
      const end = Math.max(this.anchor, rowIndex);
      if (!ctrlKey) this.selected.clear();
      for (let i = start; i <= end; i++) {
        if (this.isRowSelectable(i)) this.selected.add(i);
      }
    } else if (ctrlKey || (isCheckbox && multiSelect)) {
      // Ctrl+Click or checkbox click: Toggle individual row
      if (this.selected.has(rowIndex)) this.selected.delete(rowIndex);
      else this.selected.add(rowIndex);
      this.anchor = rowIndex;
    } else {
      // Plain click (or any click when multiSelect is false): select only clicked row.
      // Same row already selected → nothing to do.
      if (this.selected.size === 1 && this.selected.has(rowIndex)) return false;
      this.selected.clear();
      this.selected.add(rowIndex);
      this.anchor = rowIndex;
    }

    this.lastSelected = rowIndex;
    this.explicitSelection = true;
    this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
    this.requestAfterRender();
    return false;
  }

  /** RANGE MODE: Shift+click extends the selection, plain click starts a new one. */
  #clickSelectRange(event: CellClickEvent): boolean {
    const { rowIndex, originalEvent } = event;
    const colIndex = this.#toAllCol(event.colIndex);

    // Skip utility columns and non-selectable cells - don't start selection from them
    if (event.column && isUtilityColumn(event.column)) return false;
    if (!this.isCellSelectable(rowIndex, colIndex)) return false;

    // A tapped (not dragged) corner handle is waiting for a destination — this
    // click places it instead of starting a new selection (SC 2.5.7).
    if (this.#armedCorner) {
      const corner = this.#armedCorner;
      this.#disarmRangeCorner();
      this.#resizeRangeCorner(corner, rowIndex, colIndex);
      return true;
    }

    // A tap never reaches `onCellMouseDown` (coarse presses only dispatch it
    // after a long-press), so the handle gate has to be updated here too.
    this.#rangeFromCoarsePointer = this.#isCoarseEvent(originalEvent);

    const shiftKey = originalEvent.shiftKey;
    const ctrlKey = (originalEvent.ctrlKey || originalEvent.metaKey) && this.config.multiSelect !== false;

    if (shiftKey && this.cellAnchor) {
      // Extend selection from anchor
      const newRange = createRangeFromAnchor(this.cellAnchor, { row: rowIndex, col: colIndex });

      // Check if range actually changed
      const currentRange = this.ranges.length > 0 ? this.ranges[this.ranges.length - 1] : null;
      if (currentRange && rangesEqual(currentRange, newRange)) return false;

      if (!ctrlKey) this.ranges = [newRange];
      else if (this.ranges.length > 0) this.ranges[this.ranges.length - 1] = newRange;
      else this.ranges.push(newRange);
      this.activeRange = newRange;
    } else {
      const newRange: InternalCellRange = {
        startRow: rowIndex,
        startCol: colIndex,
        endRow: rowIndex,
        endCol: colIndex,
      };
      if (ctrlKey) {
        this.ranges.push(newRange);
      } else {
        // Plain click - only emit if the same single-cell range isn't already selected
        if (this.ranges.length === 1 && rangesEqual(this.ranges[0], newRange)) return false;
        this.ranges = [newRange];
      }
      this.activeRange = newRange;
      this.cellAnchor = { row: rowIndex, col: colIndex };
      this.#extendAnchor = { row: rowIndex, col: colIndex };
    }

    this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
    this.requestAfterRender();
    return false;
  }

  /** @internal */
  override onKeyDown(event: KeyboardEvent): boolean {
    // Skip all selection if disabled at grid level or plugin level
    if (!this.isSelectionEnabled()) return false;

    if (this.#mode.columnEnabled && this.#keyColumnAxis(event)) return true;

    const mode = this.#mode.primary;

    // Escape unwinds one step at a time: an armed range corner first, then
    // touch selection mode, then the selection itself.
    if (event.key === 'Escape' && this.#disarmRangeCorner()) return true;

    // Escape leaves touch selection mode first (an external keyboard is the
    // documented escape hatch), and only clears selection on a second press.
    if (event.key === 'Escape' && this.#touchActive) {
      this.exitTouchSelection();
      return true;
    }

    // Escape clears selection in all modes
    if (event.key === 'Escape') return this.#keyClearSelection(mode);

    const isNavKey = NAV_KEYS.includes(event.key);
    // Core skips navigation for keys from a header control, and for any key while focus is parked
    // outside the column window (#633) — there is no new focus to select from either.
    if (isNavKey && (this.grid._focusCol < 0 || isHeaderControlEvent(event))) return false;
    const leftToControl = isNavKey ? this.#watchControlKey(event) : () => false;
    switch (mode) {
      case 'cell':
        return isNavKey ? this.#keyNavCellMode(leftToControl) : false;
      case 'row':
        return this.#keyRowMode(event);
      case 'range':
        return this.#keyRangeMode(event, isNavKey);
      default:
        return false;
    }
  }

  /**
   * Column-axis keyboard chords (only reachable when `columnEnabled`):
   * - **Ctrl/⌘+Space** — WAI-ARIA Grid: toggle column selection for the focused
   *   column. Per spec the key is `' '`; some older hosts report `'Spacebar'`.
   * - **Ctrl/⌘+Shift+ArrowLeft/Right** — extend column selection along the
   *   visible columns.
   *
   * @returns `true` when the chord was consumed.
   */
  #keyColumnAxis(event: KeyboardEvent): boolean {
    const ctrlOrMeta = event.ctrlKey || event.metaKey;
    if (!ctrlOrMeta) return false;
    // Editors keep their own Ctrl+Space / Ctrl+Shift+Arrow (word selection) behaviour, toolbar controls theirs.
    if (isOutsideRowsKeyTarget(event, this.grid)) return false;
    if (isFormFieldKeyTarget(event) || this.grid.query<boolean>('isEditing').some(Boolean)) return false;

    if (event.key === ' ' || event.key === 'Spacebar') {
      const column = this.visibleColumns[this.grid._focusCol];
      if (!column || isUtilityColumn(column) || typeof column.field !== 'string') return false;
      event.preventDefault();
      event.stopPropagation();
      this.selectColumn(column.field, { toggle: true });
      return true;
    }

    if (
      event.shiftKey &&
      this.activeAxis === 'column' &&
      this.config.multiSelect !== false &&
      (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
    ) {
      const fields = selectableColumnFields(this.#columnSpace().all);
      const direction = event.key === 'ArrowLeft' ? 'left' : 'right';
      const newHead = computeKeyboardExtension(this.columnHead, fields, direction);
      if (newHead === null || this.columnAnchor === null) return false;
      event.preventDefault();
      event.stopPropagation();
      this.selectColumn(newHead, { range: true });
      return true;
    }

    return false;
  }

  /** Escape: clear the active axis. Defers to EditingPlugin while an edit is open. */
  #keyClearSelection(mode: SelectionMode): boolean {
    // If editing is active, let the EditingPlugin cancel the active edit first
    if (this.grid.query<boolean>('isEditing').some(Boolean)) return false;

    // Column axis — clear it only; a single Escape clears the *active* axis when
    // both axes are configured.
    if (this.activeAxis === 'column') {
      this.selectedColumns.clear();
      this.columnAnchor = null;
      this.columnHead = null;
      this.activeAxis = 'none';
    } else if (mode === 'cell') {
      this.selectedCell = null;
    } else if (mode === 'row') {
      this.selected.clear();
      this.anchor = null;
    } else if (mode === 'range') {
      this.ranges = [];
      this.activeRange = null;
      this.cellAnchor = null;
    }

    this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
    this.requestAfterRender();
    return true;
  }

  /**
   * Keep the selection when a navigation key turns out to belong to the control it was pressed in
   * (form field, editor, toolbar). Whether it does is decided after this hook, by core or by a plugin
   * that replaces core's navigation (Responsive cards), so compare the focused cell afterwards.
   * `defaultPrevented` cannot tell: the control may cancel a key it handles itself. Must run before
   * the mode handler, which queues its update for the next render.
   *
   * @returns Whether the key was left to the control; only valid in a microtask queued after this call.
   */
  #watchControlKey(event: KeyboardEvent): () => boolean {
    if (
      !isEditorKeyTarget(event, this.grid) &&
      !isOutsideRowsKeyTarget(event, this.grid) &&
      !this.queryBoolean('isEditing', event.target)
    ) {
      return () => false;
    }
    const { anchor, cellAnchor, explicitSelection, pendingRowKeyUpdate, pendingKeyboardUpdate } = this;
    const { row, col } = this.#focusCell();
    const leftToControl = () => {
      const now = this.#focusCell();
      return now.row === row && now.col === col;
    };
    queueMicrotask(() => {
      if (!leftToControl()) return;
      Object.assign(this, { anchor, cellAnchor, explicitSelection, pendingRowKeyUpdate, pendingKeyboardUpdate });
    });
    return leftToControl;
  }

  /** CELL MODE: selection follows focus (but respects selectability). */
  #keyNavCellMode(leftToControl: () => boolean): boolean {
    // Use queueMicrotask so grid's handler runs first and updates focusRow/focusCol
    queueMicrotask(() => {
      if (leftToControl()) return;
      const { row: focusRow, col: focusCol } = this.#focusCell();
      // Only select if the cell is selectable; clear when navigating to a non-selectable cell
      this.selectedCell = this.isCellSelectable(focusRow, focusCol) ? { row: focusRow, col: focusCol } : null;
      this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
      this.requestAfterRender();
    });
    return false; // Let grid handle navigation
  }

  /** ROW MODE: Arrow/Page/Ctrl+Home/End move selection, Shift extends, Ctrl+A selects all. */
  #keyRowMode(event: KeyboardEvent): boolean {
    const multiSelect = this.config.multiSelect !== false;
    const isRowNavKey =
      event.key === 'ArrowUp' ||
      event.key === 'ArrowDown' ||
      event.key === 'PageUp' ||
      event.key === 'PageDown' ||
      ((event.ctrlKey || event.metaKey) && (event.key === 'Home' || event.key === 'End'));

    if (isRowNavKey) {
      const shiftKey = event.shiftKey && multiSelect;

      // Set anchor SYNCHRONOUSLY before grid moves focus
      if (shiftKey && this.anchor === null) this.anchor = this.grid._focusRow;

      // Mark explicit selection SYNCHRONOUSLY so #syncSelectionToFocus
      // won't overwrite the anchor if afterRender fires before our update
      this.explicitSelection = true;

      // Store pending update — processed in afterRender when grid has updated focusRow
      this.pendingRowKeyUpdate = { shiftKey };

      // Schedule afterRender (grid's refreshVirtualWindow(false) may skip it)
      queueMicrotask(() => this.requestAfterRender());
      return false; // Let grid handle navigation
    }

    return this.#keySelectAll(event, multiSelect);
  }

  /**
   * RANGE MODE: Shift+Arrow extends, plain Arrow resets, Ctrl+A selects all.
   * Tab always navigates without extending (even with Shift).
   */
  #keyRangeMode(event: KeyboardEvent, isNavKey: boolean): boolean {
    if (!isNavKey) return this.#keyRangeSpan(event) || this.#keySelectAll(event, this.config.multiSelect !== false);

    const shouldExtend = event.shiftKey && event.key !== 'Tab';

    // Capture anchor BEFORE grid moves focus (synchronous)
    // This ensures the anchor is the starting point, not the destination
    if (shouldExtend && !this.cellAnchor) {
      this.cellAnchor = this.#focusCell();
    }

    // Mark pending update - will be processed in afterRender when grid updates focus
    const pending: { shiftKey: boolean; focus?: { row: number; col: number } } = { shiftKey: shouldExtend };
    this.pendingKeyboardUpdate = pending;

    // Schedule afterRender to run after grid's keyboard handler completes.
    // Grid's refreshVirtualWindow(false) skips afterRender for performance,
    // so we explicitly request it to process pendingKeyboardUpdate. The microtask runs right after
    // the grid moved focus, so the destination is captured before anything re-windows.
    queueMicrotask(() => {
      pending.focus = this.#focusCell();
      this.requestAfterRender();
    });

    return false; // Let grid handle navigation
  }

  /**
   * WAI-ARIA APG grid chords in range mode:
   * - **Shift+Space** — select the row(s) spanned by the active range (or the focused row).
   * - **Ctrl/⌘+Space** — select the spanned column(s); only when the column axis is not
   *   configured (otherwise {@link #keyColumnAxis} owns it).
   *
   * Skipped for form-field targets and while an edit is open so editors still type spaces.
   */
  #keyRangeSpan(event: KeyboardEvent): boolean {
    if (event.key !== ' ' && event.key !== 'Spacebar') return false;
    const ctrlOrMeta = event.ctrlKey || event.metaKey;
    let axis: 'row' | 'column';
    if (event.shiftKey && !ctrlOrMeta) axis = 'row';
    else if (ctrlOrMeta && !event.shiftKey && !this.#mode.columnEnabled) axis = 'column';
    else return false;
    if (event.altKey) return false;
    if (isFormFieldKeyTarget(event)) return false;
    if (this.grid.query<boolean>('isEditing').some(Boolean)) return false;

    const rowCount = this.rows.length;
    const colCount = this.#columnSpace().all.length;
    if (rowCount === 0 || colCount === 0) return false;

    const focus = this.#focusCell();
    // Focus parked outside the column window (#633): the key came from a control or the header, and
    // there is no focused column to span from.
    if (focus.col < 0) return false;
    const span = this.activeRange
      ? normalizeRange(this.activeRange)
      : { startRow: focus.row, startCol: focus.col, endRow: focus.row, endCol: focus.col };
    const range: InternalCellRange =
      axis === 'row'
        ? { startRow: span.startRow, startCol: 0, endRow: span.endRow, endCol: colCount - 1 }
        : { startRow: 0, startCol: span.startCol, endRow: rowCount - 1, endCol: span.endCol };

    event.preventDefault();
    event.stopPropagation();

    // Anchor on the corner farthest from focus so a following Shift+Arrow keeps the far edge.
    const anchor = {
      row: Math.abs(focus.row - range.startRow) >= Math.abs(focus.row - range.endRow) ? range.startRow : range.endRow,
      col: Math.abs(focus.col - range.startCol) >= Math.abs(focus.col - range.endCol) ? range.startCol : range.endCol,
    };
    this.ranges = [range];
    this.activeRange = range;
    this.#spanRange = { axis, range };
    this.cellAnchor = anchor;
    this.#extendAnchor = anchor;
    this.#pendingSpanAnnouncement = {
      axis,
      count: axis === 'row' ? range.endRow - range.startRow + 1 : range.endCol - range.startCol + 1,
    };
    this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
    this.requestAfterRender();
    return true;
  }

  /** Ctrl/⌘+A: select all (skipped while editing, in a text field, and when single-select). */
  #keySelectAll(event: KeyboardEvent, multiSelect: boolean): boolean {
    if (!multiSelect || event.shiftKey || event.key?.toLowerCase() !== 'a' || !(event.ctrlKey || event.metaKey))
      return false;
    if (isTextEntryKeyTarget(event) || this.grid.query<boolean>('isEditing').some(Boolean)) return false;
    event.preventDefault();
    event.stopPropagation();
    this.selectAll();
    return true;
  }

  /** @internal */
  override onCellMouseDown(event: CellMouseEvent): boolean | void {
    // Skip all selection if disabled at grid level or plugin level
    if (!this.isSelectionEnabled()) return;

    // ROW MODE — touch selection entry (#304).
    //
    // `event-delegation.ts` only dispatches `mousedown` for a coarse pointer
    // *after* a 400 ms long-press has elapsed, so reaching here with a coarse
    // event already means "the user held the row down". Header presses are
    // excluded — they belong to the column header menu (#270).
    if (this.#mode.primary === 'row') {
      if (event.rowIndex === undefined || event.rowIndex < 0) return;
      if (this.config.multiSelect === false) return;
      if (!this.#isCoarseEvent(event.originalEvent)) return;
      if (event.column && isUtilityColumn(event.column)) return;
      if (this.#touchActive) {
        this.#extendTouchSelection(event.rowIndex);
        return true;
      }
      return this.#enterTouchSelection(event.rowIndex) || undefined;
    }

    if (this.#mode.primary !== 'range') return;
    if (event.rowIndex === undefined || event.colIndex === undefined) return;
    if (event.rowIndex < 0) return; // Header

    // A tapped corner handle owns the next press: swallow it so no drag starts
    // and the range is not reset before `onCellClick` places the corner.
    if (this.#armedCorner) return true;

    this.#rangeFromCoarsePointer = this.#isCoarseEvent(event.originalEvent);

    // Skip utility columns (expander columns, etc.)
    // event.column is already resolved from _visibleColumns in the event builder
    if (event.column && isUtilityColumn(event.column)) {
      return; // Don't start selection on utility columns
    }

    // Skip non-selectable cells - don't start drag from them
    const colIndex = this.#toAllCol(event.colIndex);
    if (!this.isCellSelectable(event.rowIndex, colIndex)) {
      return;
    }

    // Let onCellClick handle shift+click for range extension
    if (event.originalEvent.shiftKey && this.cellAnchor) {
      return;
    }

    // Start drag selection
    this.isDragging = true;
    const rowIndex = event.rowIndex;

    // When multiSelect is false, Ctrl+click starts a new single range instead of adding
    const ctrlKey = (event.originalEvent.ctrlKey || event.originalEvent.metaKey) && this.config.multiSelect !== false;

    const newRange: InternalCellRange = {
      startRow: rowIndex,
      startCol: colIndex,
      endRow: rowIndex,
      endCol: colIndex,
    };

    // Check if selection is actually changing (for non-Ctrl clicks)
    if (!ctrlKey && this.ranges.length === 1 && rangesEqual(this.ranges[0], newRange)) {
      // Same cell already selected, just update anchor for potential drag
      this.cellAnchor = { row: rowIndex, col: colIndex };
      this.#extendAnchor = { row: rowIndex, col: colIndex };
      return true;
    }

    this.cellAnchor = { row: rowIndex, col: colIndex };
    this.#extendAnchor = { row: rowIndex, col: colIndex };

    if (!ctrlKey) {
      this.ranges = [];
    }

    this.ranges.push(newRange);
    this.activeRange = newRange;

    this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
    this.requestAfterRender();
    return true;
  }

  /**
   * Point the selection at the cell a context menu was invoked on — however it
   * was invoked: mouse right-click, touch long-press, Shift+F10, the ContextMenu
   * key, or a synthesised `contextmenu`. A target already inside the selection
   * keeps it, so the menu acts on all of it; otherwise the selection moves to
   * the target row (row mode) or cell (cell/range mode), as file managers and
   * spreadsheets do. `#extendAnchor` is left alone so "Extend selection to here"
   * still extends from the last primary anchor rather than from the target.
   */
  #selectContextMenuTarget(rowIndex: number, colIndex: number): void {
    if (rowIndex < 0 || !this.isSelectionEnabled()) return;
    const column = this.#columnSpace().all[colIndex];
    // Column axis (mixed modes): a cell in a selected column is part of the selection.
    if (this.activeAxis === 'column' && this.selectedColumns.has(column?.field ?? '')) return;
    const mode = this.#mode.primary;

    if (mode === 'row') {
      if (!this.selected.has(rowIndex)) this.selectRows([rowIndex]);
      return;
    }
    if (mode !== 'cell' && mode !== 'range') return;

    if (!column || isUtilityColumn(column) || !this.isCellSelectable(rowIndex, colIndex)) return;

    if (mode === 'cell') {
      const current = this.selectedCell;
      if (current && current.row === rowIndex && current.col === colIndex) return;
      this.selectedCell = { row: rowIndex, col: colIndex };
    } else {
      if (isCellInAnyRange(rowIndex, colIndex, this.ranges)) return;
      const range: InternalCellRange = { startRow: rowIndex, startCol: colIndex, endRow: rowIndex, endCol: colIndex };
      this.ranges = [range];
      this.activeRange = range;
      this.cellAnchor = { row: rowIndex, col: colIndex };
    }

    this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
    this.requestAfterRender();
  }

  /** @internal */
  override onCellMouseMove(event: CellMouseEvent): boolean | void {
    // Skip all selection if disabled at grid level or plugin level
    if (!this.isSelectionEnabled()) return;

    if (this.#mode.primary !== 'range') return;
    if (!this.isDragging || !this.cellAnchor) return;
    if (event.rowIndex === undefined || event.colIndex === undefined) return;
    if (event.rowIndex < 0) return;

    // When dragging, clamp to first data column (skip utility columns)
    const { all } = this.#columnSpace();
    let targetCol = this.#toAllCol(event.colIndex);
    // A column without a selection-space index (see #columnSpace): keep the drag, leave the range.
    if (targetCol < 0) return true;
    const column = all[targetCol];
    if (column && isUtilityColumn(column)) {
      // Find the first non-utility visible column
      const firstDataCol = all.findIndex((col) => !isUtilityColumn(col));
      if (firstDataCol >= 0) {
        targetCol = firstDataCol;
      }
    }

    const newRange = createRangeFromAnchor(this.cellAnchor, { row: event.rowIndex, col: targetCol });

    // Only update and emit if the range actually changed
    const currentRange = this.ranges.length > 0 ? this.ranges[this.ranges.length - 1] : null;
    if (currentRange && rangesEqual(currentRange, newRange)) {
      return true; // Range unchanged, no need to update
    }

    if (this.ranges.length > 0) {
      this.ranges[this.ranges.length - 1] = newRange;
    } else {
      this.ranges.push(newRange);
    }
    this.activeRange = newRange;

    this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
    this.requestAfterRender();
    return true;
  }

  /** @internal */
  override onCellMouseUp(_event: CellMouseEvent): boolean | void {
    // Skip all selection if disabled at grid level or plugin level
    if (!this.isSelectionEnabled()) return;

    if (this.#mode.primary !== 'range') return;
    if (this.isDragging) {
      this.isDragging = false;
      return true;
    }
  }

  /**
   * Header click handler — drives column-axis selection.
   *
   * - Plain click (and plain Shift+click): defer to MultiSort / core sort by
   *   returning `false`. Header-click sort behavior is unchanged.
   * - **Ctrl/Cmd+click**: toggle selection of the clicked column (or replace,
   *   when `multiSelect: false`).
   * - **Ctrl/Cmd+Shift+click**: extend selection from the column anchor to the
   *   clicked column. Avoids the plain `Shift+click` chord owned by MultiSort.
   *
   * No-ops when column selection isn't enabled or when the clicked column is
   * a utility column (`utility: true`).
   * @internal
   */
  override onHeaderClick(event: HeaderClickEvent): boolean | void {
    if (!this.isSelectionEnabled()) return false;
    if (!this.#mode.columnEnabled) return false;
    if (event.column && isUtilityColumn(event.column)) return false;

    const e = event.originalEvent;
    const ctrlKey = e.ctrlKey || e.metaKey;
    if (!ctrlKey) return false; // Plain / Shift click → sort path

    const field = event.field;
    if (!field) return false;

    e.preventDefault();
    if (typeof e.stopPropagation === 'function') e.stopPropagation();

    const range = e.shiftKey === true && this.config.multiSelect !== false && this.columnAnchor !== null;
    this.selectColumn(field, range ? { range: true } : { toggle: true });
    return true; // Handled — suppress sort
  }

  // #region Checkbox Column

  /**
   * Inject checkbox column when `checkbox: true` and mode is `'row'`.
   * @internal
   */
  override processColumns(columns: ColumnConfig[]): ColumnConfig[] {
    if (this.config.checkbox && this.#mode.primary === 'row') {
      // Check if checkbox column already exists
      if (columns.some((col) => col.field === CHECKBOX_COLUMN_FIELD)) {
        return columns;
      }
      const checkboxCol = this.#createCheckboxColumn();
      // Insert after the expander or any leading left-pinned columns.
      const expanderIdx = columns.findIndex(isExpanderColumn);
      const firstUnpinnedIdx = columns.findIndex(
        (column) => (column as ColumnConfig & { pinned?: string }).pinned !== 'left',
      );
      const leftPinnedEnd = firstUnpinnedIdx < 0 ? columns.length : firstUnpinnedIdx;
      const insertAt = expanderIdx >= 0 ? Math.max(expanderIdx + 1, leftPinnedEnd) : leftPinnedEnd;
      return [...columns.slice(0, insertAt), checkboxCol, ...columns.slice(insertAt)];
    }
    return columns;
  }

  /**
   * Create the checkbox utility column configuration.
   */
  #createCheckboxColumn(): ColumnConfig & { pinned: 'left' } {
    return {
      field: CHECKBOX_COLUMN_FIELD,
      header: '',
      width: 32,
      pinned: 'left',
      resizable: false,
      sortable: false,
      lockPosition: true,
      utility: true,
      checkboxColumn: true,
      headerRenderer: () => {
        // A label, not a div: it forwards the pointer to the checkbox natively,
        // so the target is the whole 32px cell without inflating the box (SC 2.5.8).
        const container = document.createElement('label');
        container.className = 'tbw-checkbox-header';
        // Hide "select all" checkbox in single-select mode
        if (this.config.multiSelect === false) return container;
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'tbw-select-all-checkbox';
        // The wrapping label names the checkbox implicitly AND gives the
        // otherwise-empty `columnheader` cell screen-reader-visible text.
        const labelText = document.createElement('span');
        labelText.className = 'tbw-sr-only';
        labelText.textContent = getA11yMessage(this.gridElement, 'selectAllRows');
        checkbox.addEventListener('click', (e) => {
          e.stopPropagation(); // Prevent header sort
          if ((e.target as HTMLInputElement).checked) {
            this.selectAll();
          } else {
            this.clearSelection();
          }
        });
        // The label's own click keeps bubbling after it forwards to the
        // checkbox; stop it so the header cell sees nothing.
        container.addEventListener('click', (e) => e.stopPropagation());
        container.append(checkbox, labelText);
        return container;
      },
      renderer: (ctx) => {
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'tbw-select-row-checkbox';
        // Set initial checked state from current selection
        const cellEl = ctx.cellEl;
        const rowIndex = cellEl ? parseInt(cellEl.getAttribute('data-row') ?? '-1', 10) : -1;
        if (rowIndex >= 0) {
          checkbox.checked = this.selected.has(rowIndex);
        }
        checkbox.setAttribute('aria-label', getA11yMessage(this.gridElement, 'selectRow', Math.max(rowIndex, 0)));
        return checkbox;
      },
    };
  }

  /**
   * Update checkbox checked states to reflect current selection.
   * Called from #applySelectionClasses; scoped to own rows/header so a nested
   * grid's checkboxes are left alone. `#createCheckboxColumn()` returns the
   * input itself as cell content, so it is a DIRECT child of the cell — a
   * descendant combinator would reach a nested grid rendered inside a cell.
   */
  #updateCheckboxStates(scopes: readonly HTMLElement[], header: HTMLElement | null): void {
    for (const scope of scopes) {
      const rowCheckboxes = scope.querySelectorAll<HTMLInputElement>(
        ':scope > .data-grid-row > .cell > .tbw-select-row-checkbox',
      );
      rowCheckboxes.forEach((checkbox) => {
        const cell = checkbox.closest('.cell');
        const rowIndex = cell ? SelectionPlugin.#dataRowOf(cell) : -1;
        if (rowIndex >= 0) {
          checkbox.checked = this.selected.has(rowIndex);
        }
      });
    }

    // Update header select-all checkbox
    const headerCheckbox = header?.querySelector<HTMLInputElement>('.tbw-select-all-checkbox') ?? null;
    if (headerCheckbox) {
      const rowCount = this.rows.length;
      let selectableCount = 0;
      if (this.config.isSelectable) {
        for (let i = 0; i < rowCount; i++) {
          if (this.isRowSelectable(i)) selectableCount++;
        }
      } else {
        selectableCount = rowCount;
      }
      const allSelected = selectableCount > 0 && this.selected.size >= selectableCount;
      const someSelected = this.selected.size > 0;
      headerCheckbox.checked = allSelected;
      headerCheckbox.indeterminate = someSelected && !allSelected;
    }
  }

  // #endregion

  /**
   * True when focus is currently inside the grid host (data-has-focus is set on focusin).
   * Used to determine whether selection should follow the focus cursor.
   */
  #gridHasFocus(): boolean {
    return this.gridElement?.hasAttribute('data-has-focus') ?? false;
  }

  /**
   * Sync selection state to the grid's current focus position.
   * In row mode, keeps `selected` in sync with `_focusRow`.
   * In cell mode, keeps `selectedCell` in sync with `_focusRow`/`_focusCol`.
   * Only updates when the focus has changed since the last sync.
   * Skips when `explicitSelection` is set (click/keyboard set selection directly).
   *
   * Issue #392: selection must be a deliberate user action. The grid's focus
   * cursor defaults to (0,0) even before focus enters the grid, so following it
   * unconditionally auto-selects row 0 / cell 0,0 on first render. Only follow
   * focus when focus is genuinely inside the grid. Always advance the synced
   * markers so the resting position is treated as already-synced (tabbing in and
   * landing on the default cell must not select it).
   */
  #syncSelectionToFocus(mode: string): void {
    // Selection space: a window move re-indexes `_focusCol` but must not count as a focus change.
    const { row: focusRow, col: focusCol } = this.#focusCell();

    // Only follow focus when the grid actually has focus. Otherwise, keep the
    // synced markers in step so the resting position is not retroactively selected
    // when focus enters the grid later.
    if (!this.#gridHasFocus()) {
      this.lastSyncedFocusRow = focusRow;
      this.lastSyncedFocusCol = focusCol;
      return;
    }

    if (mode === 'row') {
      // Skip auto-sync when selection was explicitly set (Shift/Ctrl click, keyboard)
      if (this.explicitSelection) {
        this.explicitSelection = false;
        this.lastSyncedFocusRow = focusRow;
        return;
      }

      if (focusRow !== this.lastSyncedFocusRow) {
        this.lastSyncedFocusRow = focusRow;
        if (this.isRowSelectable(focusRow)) {
          if (!this.selected.has(focusRow) || this.selected.size !== 1) {
            this.selected.clear();
            this.selected.add(focusRow);
            this.lastSelected = focusRow;
            this.anchor = focusRow;
            this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
          }
        }
      }
    }

    if (mode === 'cell') {
      // Focus parked outside the column window (#633): nothing to follow until it comes back.
      if (focusCol < 0) return;
      if (this.explicitSelection) {
        this.explicitSelection = false;
        this.lastSyncedFocusRow = focusRow;
        this.lastSyncedFocusCol = focusCol;
        return;
      }

      if (focusRow !== this.lastSyncedFocusRow || focusCol !== this.lastSyncedFocusCol) {
        this.lastSyncedFocusRow = focusRow;
        this.lastSyncedFocusCol = focusCol;
        if (this.isCellSelectable(focusRow, focusCol)) {
          const cur = this.selectedCell;
          if (!cur || cur.row !== focusRow || cur.col !== focusCol) {
            this.selectedCell = { row: focusRow, col: focusCol };
            this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
          }
        }
      }
    }
  }

  // #region Selection Class Application

  /**
   * Whether the previous pass painted any marker (`.selected`, `.row-focus`,
   * `.column-selected`, edge classes, `data-selectable`) on POOLED rows. This
   * plugin is the only writer of those, so when it is `false` no pooled element
   * can carry one and the body wipe is skipped — the common "scroll with nothing
   * selected" frame then costs one attribute read per row instead of a
   * full-DOM class walk.
   *
   * Starts `true`: a replacement instance (e.g. `gridConfig` swapping a row-mode
   * plugin for a cell-mode one) inherits pooled rows still carrying the previous
   * instance's classes, so the first pass must always wipe.
   *
   * Does NOT cover the sticky overlay — a cached clone can be re-attached with
   * stale markers after this went `false`, so that scope is wiped every pass.
   */
  #paintedMarks = true;

  /** `data-row` of a cell, or -1 when absent (plugin-rendered rows such as group headers). */
  static #dataRowOf(cell: Element): number {
    return parseInt(cell.getAttribute('data-row') ?? '-1', 10);
  }

  /**
   * This grid's own row containers: the pooled-row container (`.rows`, a.k.a.
   * `_bodyEl`) plus StickyRows' `.tbw-sticky-rows` overlay (a `.rows` sibling in
   * `.rows-viewport`). Sticky clones are `cloneNode` captures of pooled rows —
   * they keep `.data-grid-row` and `data-row` cells, and a displayed clone is
   * RETAINED while its source row is scrolled out of the window, so it must be
   * painted here or it shows a stale selection (PR #582 review).
   *
   * Every DOM query in the paint passes MUST be anchored on these with a
   * `:scope >` child combinator (and on `.header` for header cells). The grid
   * renders in light DOM, so a nested grid — a master-detail panel or a cell
   * renderer — sits INSIDE these containers; an unscoped `querySelectorAll('.cell')`
   * from the host reaches the child grid's cells too and wipes its selection on
   * every parent render / scroll frame.
   */
  #ownScopes(gridEl: HTMLElement): HTMLElement[] {
    const body = this.grid._bodyEl ?? gridEl.querySelector<HTMLElement>('.rows');
    if (!body) return [];
    const sticky = body.parentElement?.querySelector<HTMLElement>(':scope > .tbw-sticky-rows');
    return sticky ? [body, sticky] : [body];
  }

  /** Own rows (pooled + sticky clones), in DOM order. Excludes detail rows and nested grids. */
  static #ownRows(scopes: readonly HTMLElement[]): HTMLElement[] {
    return scopes.flatMap((scope) => Array.from(scope.querySelectorAll<HTMLElement>(':scope > .data-grid-row')));
  }

  /** Own data cells, in DOM order. Excludes detail rows and nested grids. */
  static #ownCells(scopes: readonly HTMLElement[]): HTMLElement[] {
    return scopes.flatMap((scope) =>
      Array.from(scope.querySelectorAll<HTMLElement>(':scope > .data-grid-row > .cell')),
    );
  }

  /** `clearCellFocus` limited to own cells — the shared util is a descendant query and would reach a nested grid. */
  static #clearOwnCellFocus(scopes: readonly HTMLElement[]): void {
    for (const scope of scopes) {
      for (const cell of scope.querySelectorAll(':scope > .data-grid-row > .cell.cell-focus')) {
        cell.classList.remove('cell-focus');
      }
    }
  }

  /** Rendered-column index from a cell's `data-col`, or -1. */
  static #colIndexOf(cell: Element): number {
    return parseInt(cell.getAttribute('data-col') ?? '-1', 10);
  }

  /**
   * Apply CSS selection classes to row/cell elements.
   * Shared by afterRender and onScrollRender.
   */
  #applySelectionClasses(): void {
    const gridEl = this.gridElement;
    if (!gridEl) return;
    const scopes = this.#ownScopes(gridEl);
    if (scopes.length === 0) return;

    const mode = this.#mode.primary;
    const columnEnabled = this.#mode.columnEnabled;
    const hasSelectableCallback = !!this.config.isSelectable;

    // Reflect multi-select capability on the role=grid element so screen readers
    // announce the grid as multi-selectable. WAI-ARIA requires aria-multiselectable
    // on the element carrying role="grid" — that's `.rows-body` in our render tree,
    // not the host. `multiSelect` defaults to true; only `false` opts out.
    const rowsBodyEl = gridEl.querySelector('.rows-body');
    if (rowsBodyEl) {
      const multi = this.config.multiSelect !== false ? 'true' : 'false';
      if (rowsBodyEl.getAttribute('aria-multiselectable') !== multi) {
        rowsBodyEl.setAttribute('aria-multiselectable', multi);
      }
    }

    // Own `.header` precedes any nested grid in document order, so the first match is ours.
    const header = gridEl.querySelector<HTMLElement>('.header');
    const rows = SelectionPlugin.#ownRows(scopes);

    // Pooled rows are wiped only when the previous pass painted something; the
    // sticky overlay (scopes[1], ≤ maxStacked rows) is wiped every pass because a
    // cached clone can be re-attached carrying markers from before the flag reset.
    const wipeScopes = this.#paintedMarks ? scopes : scopes.slice(1);
    if (wipeScopes.length > 0) {
      this.#clearSelectionMarks(wipeScopes, this.#paintedMarks ? header : null, hasSelectableCallback, columnEnabled);
    }

    // Row baseline — pooled rows keep the attribute across frames, so compare before writing.
    for (const row of rows) {
      if (row.getAttribute('aria-selected') !== 'false') row.setAttribute('aria-selected', 'false');
    }

    let painted = false;
    if (mode === 'row') {
      // Row selection takes precedence over cell-focus styling.
      SelectionPlugin.#clearOwnCellFocus(scopes);
      painted = this.#paintRowSelection(scopes, header, rows, hasSelectableCallback);
    } else if ((mode === 'cell' || mode === 'range') && hasSelectableCallback) {
      // Column-only mode never flags cells: `isSelectable` is not enforced there,
      // so the disabled styling would lie.
      painted = this.#paintUnselectableCells(scopes);
    }

    if (mode === 'range' && this.ranges.length > 0) {
      // The plugin owns focus styling while a range exists.
      SelectionPlugin.#clearOwnCellFocus(scopes);
      painted = this.#paintRanges(scopes) || painted;
    }

    // CELL MODE: the grid's native .cell-focus styling handles the highlight.

    if (columnEnabled && this.selectedColumns.size > 0) {
      painted = this.#paintColumnSelection(scopes, header) || painted;
    }

    this.#paintedMarks = painted;
  }

  /**
   * Remove every marker the previous pass painted.
   *
   * Stale `aria-selected` is reset ONLY on cells that carried `.selected` /
   * `.column-selected` before the wipe — range/column passes set
   * `aria-selected="true"` and core only touches the attribute when focus
   * moves, so a cell that lost selection would otherwise keep it. Clearing
   * it unconditionally would also blow away the focused-cell marker core's
   * keyboard handler / row renderer set, regressing keyboard a11y.
   */
  #clearSelectionMarks(
    scopes: readonly HTMLElement[],
    header: HTMLElement | null,
    hasSelectableCallback: boolean,
    columnEnabled: boolean,
  ): void {
    for (const cell of SelectionPlugin.#ownCells(scopes)) {
      const hadSelectionMarker =
        cell.classList.contains(GridClasses.SELECTED) || cell.classList.contains('column-selected');
      cell.classList.remove(GridClasses.SELECTED, 'top', 'bottom', 'first', 'last', 'column-selected');
      if (hadSelectionMarker) cell.removeAttribute('aria-selected');
      if (hasSelectableCallback) cell.removeAttribute('data-selectable');
    }
    for (const row of SelectionPlugin.#ownRows(scopes)) {
      row.classList.remove(GridClasses.SELECTED, 'row-focus');
      if (hasSelectableCallback) row.removeAttribute('data-selectable');
    }
    if (columnEnabled && header) {
      for (const cell of header.querySelectorAll('.header-row > .cell')) {
        cell.classList.remove('column-selected');
        cell.removeAttribute('aria-selected');
      }
    }
  }

  /** ROW MODE: `.selected .row-focus` + `aria-selected` on selected rows, checkbox sync. */
  #paintRowSelection(
    scopes: readonly HTMLElement[],
    header: HTMLElement | null,
    rows: readonly HTMLElement[],
    hasSelectableCallback: boolean,
  ): boolean {
    let painted = false;
    for (const row of rows) {
      const first = row.querySelector(':scope > .cell[data-row]');
      // Plugin-rendered rows (group headers) carry no data-row and are never row-selectable.
      if (!first) continue;
      const rowIndex = SelectionPlugin.#dataRowOf(first);
      if (rowIndex < 0) continue;
      if (hasSelectableCallback && !this.isRowSelectable(rowIndex)) {
        row.setAttribute('data-selectable', 'false');
        painted = true;
      }
      if (this.selected.has(rowIndex)) {
        row.classList.add(GridClasses.SELECTED, 'row-focus');
        row.setAttribute('aria-selected', 'true');
        painted = true;
      }
    }
    if (this.config.checkbox) this.#updateCheckboxStates(scopes, header);
    return painted;
  }

  /**
   * CELL/RANGE MODE with `isSelectable`: flag cells the callback rejects.
   * Keys on `data-row` only — `getRowIndexFromCell`'s `aria-rowindex` fallback
   * would resolve group-header cells and hand synthetic rows to the consumer's
   * `isSelectable`.
   */
  #paintUnselectableCells(scopes: readonly HTMLElement[]): boolean {
    let painted = false;
    for (const cell of SelectionPlugin.#ownCells(scopes)) {
      const rowIndex = SelectionPlugin.#dataRowOf(cell);
      const colIndex = this.#toAllCol(SelectionPlugin.#colIndexOf(cell));
      if (rowIndex >= 0 && colIndex >= 0 && !this.isCellSelectable(rowIndex, colIndex)) {
        cell.setAttribute('data-selectable', 'false');
        painted = true;
      }
    }
    return painted;
  }

  /**
   * RANGE MODE: `.selected` + edge classes. Edges come from neighbour checks so
   * single, multi and irregular ranges all get correct borders. Only rows
   * inside the ranges' combined row span are visited; cells without `data-row`
   * (full-width group headers) never paint.
   */
  #paintRanges(scopes: readonly HTMLElement[]): boolean {
    const normalizedRanges = this.ranges.map(normalizeRange);
    let minRow = Infinity;
    let maxRow = -Infinity;
    for (const r of normalizedRanges) {
      if (r.startRow < minRow) minRow = r.startRow;
      if (r.endRow > maxRow) maxRow = r.endRow;
    }
    const isInSelection = (r: number, c: number): boolean => {
      for (const range of normalizedRanges) {
        if (r >= range.startRow && r <= range.endRow && c >= range.startCol && c <= range.endCol) return true;
      }
      return false;
    };

    let painted = false;
    const { all } = this.#columnSpace();
    for (const cell of SelectionPlugin.#ownCells(scopes)) {
      const rowIndex = SelectionPlugin.#dataRowOf(cell);
      if (rowIndex < minRow || rowIndex > maxRow) continue;
      // Ranges are in selection space; data-col indexes the rendered window. Utility columns never paint.
      const colIndex = this.#toAllCol(SelectionPlugin.#colIndexOf(cell));
      if (colIndex < 0) continue;
      const column = all[colIndex];
      if (column && isUtilityColumn(column)) continue;
      if (!isInSelection(rowIndex, colIndex)) continue;

      cell.classList.add(GridClasses.SELECTED);
      cell.setAttribute('aria-selected', 'true');
      if (!isInSelection(rowIndex - 1, colIndex)) cell.classList.add('top');
      if (!isInSelection(rowIndex + 1, colIndex)) cell.classList.add('bottom');
      if (!isInSelection(rowIndex, colIndex - 1)) cell.classList.add('first');
      if (!isInSelection(rowIndex, colIndex + 1)) cell.classList.add('last');
      painted = true;
    }
    return painted;
  }

  /**
   * COLUMN AXIS: `.column-selected` + `aria-selected` on the header cell and
   * every data cell of a selected column. Columns are resolved per render from
   * the rendered index (`data-col`) because `selectedColumns` stores fields, so
   * the paint survives pinning, reordering and column-window moves.
   */
  #paintColumnSelection(scopes: readonly HTMLElement[], header: HTMLElement | null): boolean {
    const selectedByIndex: boolean[] = this.visibleColumns.map(
      (c) => typeof c.field === 'string' && this.selectedColumns.has(c.field) && !isUtilityColumn(c),
    );
    let painted = false;
    const mark = (cell: Element): void => {
      const colIndex = SelectionPlugin.#colIndexOf(cell);
      if (colIndex < 0 || !selectedByIndex[colIndex]) return;
      cell.classList.add('column-selected');
      cell.setAttribute('aria-selected', 'true');
      painted = true;
    };
    if (header) for (const cell of header.querySelectorAll('.header-row > .cell[data-col]')) mark(cell);
    for (const cell of SelectionPlugin.#ownCells(scopes)) mark(cell);
    return painted;
  }

  // #endregion

  /** @internal */
  override afterRender(): void {
    // Skip rendering selection if disabled at grid level or plugin level
    if (!this.isSelectionEnabled()) return;

    const gridEl = this.gridElement;
    if (!gridEl) return;

    const container = gridEl.querySelector('.tbw-grid-root');
    const mode = this.#mode.primary;

    // Process pending row keyboard navigation update (row mode)
    // This runs AFTER the grid has updated focusRow
    if (this.pendingRowKeyUpdate && mode === 'row') {
      const { shiftKey } = this.pendingRowKeyUpdate;
      this.pendingRowKeyUpdate = null;

      const focusRow = this.grid._focusRow;

      if (shiftKey && this.anchor !== null) {
        // Shift+nav: Extend selection from anchor to new focus
        this.selected.clear();
        const start = Math.min(this.anchor, focusRow);
        const end = Math.max(this.anchor, focusRow);
        for (let i = start; i <= end; i++) {
          if (this.isRowSelectable(i)) {
            this.selected.add(i);
          }
        }
      } else {
        // Plain nav: Single select
        if (this.isRowSelectable(focusRow)) {
          this.selected.clear();
          this.selected.add(focusRow);
          this.anchor = focusRow;
        } else {
          this.selected.clear();
        }
      }

      this.lastSelected = focusRow;
      this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
    }

    // Process pending keyboard navigation update (range mode)
    // This runs AFTER the grid has updated focusRow/focusCol
    if (this.pendingKeyboardUpdate && mode === 'range') {
      const { shiftKey, focus } = this.pendingKeyboardUpdate;
      this.pendingKeyboardUpdate = null;

      // The destination captured right after the key (selection space): a horizontal scroll before
      // this render can re-window and park the live focus (#633).
      const { row: currentRow, col: currentCol } = focus ?? this.#focusCell();

      if (currentCol < 0) {
        // No destination column to select from — leave the selection as it is.
      } else if (shiftKey && this.cellAnchor) {
        // Extend selection from anchor to current focus
        let newRange = createRangeFromAnchor(this.cellAnchor, { row: currentRow, col: currentCol });
        const span = this.#spanRange;
        if (span && span.range === this.activeRange) {
          newRange =
            span.axis === 'row'
              ? { ...newRange, startCol: 0, endCol: this.#columnSpace().all.length - 1 }
              : { ...newRange, startRow: 0, endRow: this.rows.length - 1 };
          span.range = newRange;
        }
        this.ranges = [newRange];
        this.activeRange = newRange;
      } else if (!shiftKey) {
        // Without shift, clear selection (cell-focus will show instead)
        this.ranges = [];
        this.activeRange = null;
        this.cellAnchor = { row: currentRow, col: currentCol }; // Reset anchor to current position
      }

      this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
    }

    // Sync selection to grid's focus position.
    // This ensures selection follows keyboard navigation (Tab, arrows, etc.)
    // regardless of which plugin moved the focus.
    this.#syncSelectionToFocus(mode);

    // Set data attribute on host for CSS variable scoping
    this.gridElement.setAttribute('data-selection-mode', mode);

    // Toggle .selecting class during drag to prevent text selection
    if (container) {
      container.classList.toggle('selecting', this.isDragging);
    }

    this.#applySelectionClasses();
    this.#renderTouchChrome(container as HTMLElement | null);
  }

  /**
   * Called after scroll-triggered row rendering.
   * Reapplies selection classes to recycled DOM elements.
   * @internal
   */
  override onScrollRender(): void {
    // Skip rendering selection classes if disabled
    if (!this.isSelectionEnabled()) return;

    this.#applySelectionClasses();
  }

  // #endregion

  // #region Public API

  /**
   * Get the current selection as a unified result.
   * Works for all selection modes and always returns ranges.
   *
   * @example
   * ```ts
   * const selection = plugin.getSelection();
   * if (selection.ranges.length > 0) {
   *   const { from, to } = selection.ranges[0];
   *   // For cell mode: from === to (single cell)
   *   // For row mode: from.col = 0, to.col = lastCol (full row)
   *   // For range mode: rectangular selection
   * }
   * ```
   */
  getSelection(): SelectionResult {
    // A read must not (re)schedule the screen-reader announcement or consume a pending one.
    const event = this.#buildEvent(true);
    return {
      mode: this.config.mode,
      activeAxis: event.activeAxis,
      ranges: event.ranges,
      selectedColumns: event.selectedColumns,
      anchor: this.cellAnchor,
    };
  }

  /**
   * Get all selected cells across all ranges.
   */
  getSelectedCells(): Array<{ row: number; col: number }> {
    return getAllCellsInRanges(this.ranges);
  }

  /**
   * Check if a specific cell is in range selection.
   */
  isCellSelected(row: number, col: number): boolean {
    return isCellInAnyRange(row, col, this.ranges);
  }

  /**
   * Select all selectable rows (row mode) or all cells (range mode).
   *
   * In row mode, selects every row where `isSelectable` returns true (or all rows if no callback).
   * In range mode, creates a single range spanning all rows and visible columns,
   * including columns that column virtualization has not rendered.
   * Array modes resolve to their row/range axis. Has no effect in cell mode.
   *
   * @example
   * ```ts
   * const plugin = grid.getPluginByName('selection');
   * plugin.selectAll(); // Selects everything in current mode
   * ```
   */
  selectAll(): void {
    const mode = this.#mode.primary;

    // Single-select mode: selectAll is a no-op
    if (this.config.multiSelect === false) return;

    if (mode === 'row') {
      this.selected.clear();
      for (let i = 0; i < this.rows.length; i++) {
        if (this.isRowSelectable(i)) {
          this.selected.add(i);
        }
      }
      this.explicitSelection = true;
      this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
      this.requestAfterRender();
    } else if (mode === 'range') {
      const rowCount = this.rows.length;
      const colCount = this.#columnSpace().all.length;
      if (rowCount > 0 && colCount > 0) {
        const allRange: InternalCellRange = {
          startRow: 0,
          startCol: 0,
          endRow: rowCount - 1,
          endCol: colCount - 1,
        };
        this.ranges = [allRange];
        this.activeRange = allRange;
        this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
        this.requestAfterRender();
      }
    }
  }

  /**
   * Select specific rows by index (row mode only).
   * Replaces the current selection with the provided row indices.
   * Indices that are out of bounds or fail the `isSelectable` check are ignored.
   *
   * @param indices - Array of row indices to select
   *
   * @example
   * ```ts
   * const plugin = grid.getPluginByName('selection');
   * plugin.selectRows([0, 2, 4]); // Select rows 0, 2, and 4
   * ```
   */
  selectRows(indices: number[]): void {
    if (this.#mode.primary !== 'row') return;
    // In single-select mode, only use the last index
    const effectiveIndices =
      this.config.multiSelect === false && indices.length > 1 ? [indices[indices.length - 1]] : indices;
    this.selected.clear();
    for (const idx of effectiveIndices) {
      if (idx >= 0 && idx < this.rows.length && this.isRowSelectable(idx)) {
        this.selected.add(idx);
      }
    }
    this.anchor = effectiveIndices.length > 0 ? effectiveIndices[effectiveIndices.length - 1] : null;
    this.explicitSelection = true;
    this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
    this.requestAfterRender();
  }

  /**
   * Get the indices of all rows touched by the current selection.
   * Returns indices sorted in ascending order.
   *
   * Works across all selection modes:
   * - **Row mode**: The selected row indices.
   * - **Cell mode**: The row index of the selected cell, or `[]`.
   * - **Range mode**: The unique row indices that intersect any selected range.
   *
   * Indices refer to the grid's processed (sorted/filtered) row array.
   *
   * @example
   * ```ts
   * const plugin = grid.getPluginByName('selection');
   * const rows = plugin.getSelectedRowIndices(); // [0, 2, 4]
   * ```
   */
  getSelectedRowIndices(): number[] {
    const mode = this.#mode.primary;

    if (mode === 'row') {
      return [...this.selected].sort((a, b) => a - b);
    }

    const rowCount = this.rows.length;

    if (mode === 'cell' && this.selectedCell) {
      const { row } = this.selectedCell;
      return row >= 0 && row < rowCount ? [row] : [];
    }

    if (mode === 'range' && this.ranges.length > 0) {
      // Merge clamped row intervals instead of Set + sort — a select-all range on a
      // large grid is read on every context-menu invocation / drag start (#541).
      const intervals: Array<[number, number]> = [];
      for (const range of this.ranges) {
        const minRow = Math.max(0, Math.min(range.startRow, range.endRow));
        const maxRow = Math.min(rowCount - 1, Math.max(range.startRow, range.endRow));
        if (minRow <= maxRow) intervals.push([minRow, maxRow]);
      }
      intervals.sort((a, b) => a[0] - b[0]);
      const result: number[] = [];
      let next = 0;
      for (const [minRow, maxRow] of intervals) {
        for (let r = Math.max(minRow, next); r <= maxRow; r++) result.push(r);
        next = Math.max(next, maxRow + 1);
      }
      return result;
    }

    return [];
  }

  /**
   * Get the actual row objects for the current selection.
   *
   * Works across all selection modes:
   * - **Row mode**: Returns the row objects for all selected rows.
   * - **Cell mode**: Returns the single row containing the selected cell, or `[]`.
   * - **Range mode**: Returns the unique row objects that intersect any selected range.
   *
   * Row objects are resolved from the grid's processed (sorted/filtered) row array,
   * so they always reflect the current visual order.
   *
   * @example
   * ```ts
   * const plugin = grid.getPluginByName('selection');
   * const selected = plugin.getSelectedRows(); // [{ id: 1, name: 'Alice' }, ...]
   * ```
   */
  getSelectedRows<T = unknown>(): T[] {
    const rows = this.rows;
    return this.getSelectedRowIndices()
      .filter((i) => i >= 0 && i < rows.length)
      .map((i) => rows[i]) as T[];
  }

  /**
   * Replace the entire column-axis selection with `fields` in a single
   * batched operation. Filters out unknown / utility / hidden fields against
   * the current visible columns, updates `selectedColumns` once, sets the
   * anchor/head to the last accepted field (or null when empty), emits
   * `selection-change` exactly once, and schedules a single render.
   *
   * Used by the `selectColumns` plugin query so external callers wiring
   * many fields at once don't pay N×emit + N×requestAfterRender.
   */
  #setColumnSelection(fields: readonly string[]): void {
    if (!this.#mode.columnEnabled) return;

    const visible = selectableColumnFields(this.#columnSpace().all);
    const allowed = new Set(visible);
    // Preserve caller order but de-duplicate and filter unknowns/utility cols.
    const accepted: string[] = [];
    const seen = new Set<string>();
    for (const f of fields) {
      if (!allowed.has(f) || seen.has(f)) continue;
      seen.add(f);
      accepted.push(f);
    }

    this.#enforceMutualExclusion('column');

    this.selectedColumns.clear();
    for (const f of accepted) this.selectedColumns.add(f);
    const last = accepted.length > 0 ? accepted[accepted.length - 1] : null;
    this.columnAnchor = last;
    this.columnHead = last;
    this.activeAxis = this.selectedColumns.size > 0 ? 'column' : 'none';

    this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
    this.requestAfterRender();
  }

  /**
   * Toggle, add, or replace a column in the column-axis selection.
   *
   * Column selection is identified by **field name**, so it survives column
   * pinning, reordering, and virtualization recycling. The column must be
   * present in the grid's visible columns and must not be a utility column.
   *
   * Only available when `mode` includes `'column'`. With `multiSelect: false`,
   * `range`/`toggle` options are ignored and the call always replaces the
   * current selection with the single column.
   *
   * @param field - The column field name to select.
   * @param options.range - When true and a `columnAnchor` exists, selects
   *   every column from anchor to `field` inclusive (Ctrl+Shift+Click semantics).
   * @param options.toggle - When true, removes `field` if already selected;
   *   otherwise adds it. Without `toggle`, plain calls replace the selection.
   * @since 2.8.0
   */
  selectColumn(field: string, options: { range?: boolean; toggle?: boolean } = {}): void {
    if (!this.#mode.columnEnabled) return;
    const fields = selectableColumnFields(this.#columnSpace().all);
    if (!fields.includes(field)) return;

    this.#enforceMutualExclusion('column');

    const multiSelect = this.config.multiSelect !== false;
    if (!multiSelect) {
      this.selectedColumns.clear();
      this.selectedColumns.add(field);
      this.columnAnchor = field;
      this.columnHead = field;
    } else if (options.range && this.columnAnchor) {
      const range = fieldsBetween(this.columnAnchor, field, fields);
      this.selectedColumns.clear();
      for (const f of range) this.selectedColumns.add(f);
      this.columnHead = field;
    } else if (options.toggle) {
      if (this.selectedColumns.has(field)) {
        this.selectedColumns.delete(field);
      } else {
        this.selectedColumns.add(field);
      }
      this.columnAnchor = field;
      this.columnHead = field;
    } else {
      this.selectedColumns.clear();
      this.selectedColumns.add(field);
      this.columnAnchor = field;
      this.columnHead = field;
    }

    this.activeAxis = this.selectedColumns.size > 0 ? 'column' : 'none';
    this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
    this.requestAfterRender();
  }

  /**
   * Remove a column from the column-axis selection. No-op if `field` isn't selected.
   * @since 2.8.0
   */
  deselectColumn(field: string): void {
    if (!this.#mode.columnEnabled) return;
    if (!this.selectedColumns.delete(field)) return;
    if (this.selectedColumns.size === 0) {
      this.columnAnchor = null;
      this.columnHead = null;
      if (this.activeAxis === 'column') this.activeAxis = 'none';
    }
    this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
    this.requestAfterRender();
  }

  /**
   * Select every selectable column. No-op when `multiSelect: false` or column
   * mode isn't enabled.
   * @since 2.8.0
   */
  selectAllColumns(): void {
    if (!this.#mode.columnEnabled) return;
    if (this.config.multiSelect === false) return;
    const fields = selectableColumnFields(this.#columnSpace().all);
    if (fields.length === 0) return;
    this.#enforceMutualExclusion('column');
    this.selectedColumns.clear();
    for (const f of fields) this.selectedColumns.add(f);
    this.columnAnchor = fields[0];
    this.columnHead = fields[fields.length - 1];
    this.activeAxis = 'column';
    this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
    this.requestAfterRender();
  }

  /**
   * Clear column-axis selection only. Leaves any row/cell/range selection intact.
   * @since 2.8.0
   */
  clearColumnSelection(): void {
    if (this.selectedColumns.size === 0) return;
    this.selectedColumns.clear();
    this.columnAnchor = null;
    this.columnHead = null;
    if (this.activeAxis === 'column') this.activeAxis = 'none';
    this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
    this.requestAfterRender();
  }

  /**
   * Get the field names of all currently selected columns, in visible-column
   * order. Returns an empty array when the column axis is inactive or empty.
   * @since 2.8.0
   */
  getSelectedColumns(): readonly string[] {
    if (this.selectedColumns.size === 0) return [];
    const fields = selectableColumnFields(this.#columnSpace().all);
    return fields.filter((f) => this.selectedColumns.has(f));
  }

  /**
   * Clear all selection (every axis).
   */
  clearSelection(): void {
    this.selectedCell = null;
    this.selected.clear();
    this.anchor = null;
    this.ranges = [];
    this.activeRange = null;
    this.cellAnchor = null;
    this.selectedColumns.clear();
    this.columnAnchor = null;
    this.columnHead = null;
    this.activeAxis = 'none';
    this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
    this.requestAfterRender();
  }

  /**
   * Set selected ranges programmatically.
   */
  setRanges(ranges: CellRange[]): void {
    this.ranges = ranges.map((r) => ({
      startRow: r.from.row,
      startCol: r.from.col,
      endRow: r.to.row,
      endCol: r.to.col,
    }));
    this.activeRange = this.ranges.length > 0 ? this.ranges[this.ranges.length - 1] : null;
    this.emit<SelectionChangeDetail>('selection-change', this.#buildEvent());
    this.requestAfterRender();
  }

  // #endregion

  // #region Private Helpers

  #buildEvent(quiet = false): SelectionChangeDetail {
    // Derive the axis from current state so all existing in-row code paths
    // (which mutate state then emit) report the correct axis without needing
    // to pre-set `this.activeAxis` themselves. Mutual exclusion is enforced
    // separately in {@link #enforceMutualExclusion}.
    const primary = this.#mode.primary;
    const inRowPopulated =
      (primary === 'row' && this.selected.size > 0) ||
      (primary === 'cell' && this.selectedCell !== null) ||
      (primary === 'range' && this.ranges.length > 0);

    // Mutual exclusion: in `bothAxes` mode, the user just mutated the in-row
    // axis (we know because `#buildEvent` is called from the in-row code paths
    // immediately after state changes) — so clear stale column selection. The
    // column-axis code paths call `#enforceMutualExclusion('column')`
    // explicitly BEFORE mutating; they then update `activeAxis` to 'column'
    // so the in-row state seen here is empty and this branch doesn't trigger.
    if (this.#mode.bothAxes && inRowPopulated && this.selectedColumns.size > 0) {
      this.selectedColumns.clear();
      this.columnAnchor = null;
      this.columnHead = null;
      if (this.gridElement) {
        announce(this.gridElement, getA11yMessage(this.gridElement, 'selectionAxisChanged', 'row'));
      }
    }

    let axis: SelectionAxis;
    if (inRowPopulated) {
      // In-row state always wins when populated — column-axis paths clear
      // in-row state via #enforceMutualExclusion before mutating columns.
      if (primary === 'row') axis = 'row';
      else if (primary === 'cell') axis = 'cell';
      else axis = 'range';
    } else if (this.selectedColumns.size > 0) {
      axis = 'column';
    } else {
      axis = 'none';
    }
    this.activeAxis = axis;

    const event = buildSelectionEvent(
      this.config.mode,
      axis,
      primary,
      {
        selectedCell: this.selectedCell,
        selected: this.selected,
        ranges: this.ranges,
        selectedColumns: this.selectedColumns,
      },
      this.columns.length,
      selectableColumnFields(this.#columnSpace().all),
    );
    if (quiet) return event;
    // Debounced screen reader announcement for selection changes
    const span = this.#pendingSpanAnnouncement;
    this.#pendingSpanAnnouncement = null;
    if (this.announceTimer) clearTimeout(this.announceTimer);
    this.announceTimer = setTimeout(() => {
      if (span) {
        announce(this.gridElement, getA11yMessage(this.gridElement, 'rangeSpanSelected', span.axis, span.count));
      } else if (event.activeAxis === 'column') {
        const cols = event.selectedColumns;
        if (cols.length === 1) {
          const field = cols[0];
          const col = this.columns.find((c) => c.field === field);
          const label = (typeof col?.header === 'string' && col.header) || field;
          announce(this.gridElement, getA11yMessage(this.gridElement, 'columnSelected', label));
        } else if (cols.length > 1) {
          announce(this.gridElement, getA11yMessage(this.gridElement, 'columnSelectionChanged', cols.length));
        } else {
          announce(this.gridElement, getA11yMessage(this.gridElement, 'columnSelectionCleared'));
        }
      } else {
        const count = event.activeAxis === 'row' ? this.selected.size : event.ranges.length;
        if (count > 0) {
          announce(this.gridElement, getA11yMessage(this.gridElement, 'selectionChanged', count));
        }
      }
    }, 150);
    return event;
  }

  /**
   * Enforce row↔column mutual exclusion when both axes are configured
   * (`mode: ['row', 'column']` etc.). Call BEFORE mutating the destination
   * axis so its data won't be wiped along with the inactive axis.
   *
   * Single-string-mode configs are no-ops (the inactive axis can't have data
   * because there's no UI path to populate it). The in-row → column path is
   * called explicitly by the column-axis code; the column → in-row path is
   * handled automatically inside {@link #buildEvent} (which runs on every
   * in-row state change immediately before emitting).
   */
  #enforceMutualExclusion(toAxis: 'row' | 'cell' | 'range' | 'column'): void {
    if (!this.#mode.bothAxes) return;
    if (toAxis === 'column') {
      const hadInRow = this.selected.size > 0 || this.selectedCell !== null || this.ranges.length > 0;
      if (!hadInRow) return;
      this.selected.clear();
      this.lastSelected = null;
      this.anchor = null;
      this.selectedCell = null;
      this.ranges = [];
      this.activeRange = null;
      this.cellAnchor = null;
      if (this.gridElement) {
        announce(this.gridElement, getA11yMessage(this.gridElement, 'selectionAxisChanged', 'column'));
      }
    }
    // Column → in-row flip is handled inside #buildEvent (auto-detected by
    // observing populated in-row state with stale columns).
  }

  // #endregion
}
