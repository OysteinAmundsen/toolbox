/**
 * Editing Plugin
 *
 * Provides complete editing functionality for tbw-grid.
 * This plugin is FULLY SELF-CONTAINED - the grid has ZERO editing knowledge.
 *
 * The plugin:
 * - Owns all editing state (active cell, snapshots, changed rows)
 * - Uses event distribution (onCellClick, onKeyDown) to handle edit lifecycle
 * - Uses afterRender() hook to inject editors into cells
 * - Uses processColumns() to augment columns with editing metadata
 * - Emits its own events (cell-commit, row-commit, changed-rows-reset)
 *
 * Without this plugin, the grid cannot edit. With this plugin, editing
 * is fully functional without any core changes.
 */

import { GridDataAttrs } from '../../core/constants';
import { announce, getA11yMessage } from '../../core/internal/aria';
import { ensureCellVisible } from '../../core/internal/keyboard';
import { parkCellLoadingOverlay } from '../../core/internal/loading';
import { isCellEditable } from '../../core/internal/row-utils';
import { compileTemplate } from '../../core/internal/sanitize';
import { indexOfColumn, isHeaderControlEvent } from '../../core/internal/utils';
import { invalidateAccessorCache, readCellField, writeCellField } from '../../core/internal/value-accessor';
import type {
  AfterCellRenderContext,
  AfterRowRenderContext,
  PluginManifest,
  PluginQuery,
} from '../../core/plugin/base-plugin';
import { BaseGridPlugin, type CellClickEvent, type GridElement } from '../../core/plugin/base-plugin';
import type { CellEditablePredicate, CommitCellValueContext } from '../../core/plugin/types';
import type {
  CellChangeDetail,
  ColumnConfig,
  ColumnInternal,
  GridHost,
  InternalGrid,
  RowElementInternal,
  TypeDefault,
  UpdateSource,
} from '../../core/types';
import { claimSeedElement } from '../shared/attribute-seed';
import { isEditorKeyTarget, isInsideOpenAriaOverlay } from '../shared/form-field-target';
import { isStructuralToggleTarget } from '../shared/structural-toggle';
import styles from './editing.css?inline';
import { getInputValue, isSameEditorValue } from './editors';
import { CellValidationManager } from './internal/cell-validation';
import { type BaselinesCapturedDetail, type DirtyChangeDetail, type DirtyRowEntry } from './internal/dirty-tracking';
import { DirtyTrackingManager } from './internal/dirty-tracking-manager';
import { type EditorInjectionDeps, injectEditor as injectEditorImpl } from './internal/editor-injection';
import {
  clearEditingState,
  createRowSnapshot,
  detachRowSnapshot,
  findEditorControl,
  getEditorAncestor,
  hasRowChanged,
  isEnterOwnedByEditor,
  isEscapeForOpenOverlay,
  isSafePropertyKey,
  noopUpdateRow,
  restoreRowSnapshot,
  shouldPreventEditClose,
} from './internal/helpers';
import type {
  BeforeEditCloseDetail,
  CellCancelDetail,
  CellCommitDetail,
  ChangedRowsResetDetail,
  EditCloseDetail,
  EditingConfig,
  EditOpenDetail,
  EditorParams,
  RowCommitDetail,
} from './types';

// ============================================================================
// EditingPlugin
// ============================================================================

/**
 * Editing Plugin for tbw-grid
 *
 * Enables inline cell editing in the grid. Provides built-in editors for common data types
 * and supports custom editor functions for specialized input scenarios.
 *
 * ## Why Opt-In?
 *
 * Editing is delivered as a plugin rather than built into the core grid:
 *
 * - **Smaller bundle** — Apps that only display data don't pay for editing code
 * - **Clear intent** — Explicit plugin registration makes editing capability obvious
 * - **Runtime validation** — Using `editable: true` without the plugin throws a helpful error
 *
 * ## Installation
 *
 * ```ts
 * import { EditingPlugin } from '@toolbox-web/grid/plugins/editing';
 * ```
 *
 * ## Edit Triggers
 *
 * Configure how editing is triggered with the `editOn` option:
 *
 * | Value | Behavior |
 * |-------|----------|
 * | `'click'` | Single click enters edit mode (default) |
 * | `'dblclick'` | Double-click enters edit mode |
 *
 * ## Keyboard Shortcuts
 *
 * | Key | Action |
 * |-----|--------|
 * | `Enter` | Commit edit and move down |
 * | `Tab` | Commit edit and move right |
 * | `Escape` | Cancel edit, restore original value |
 * | `Arrow Keys` | Navigate between cells (when not editing) |
 *
 * @example Basic editing with double-click trigger
 * ```ts
 * grid.gridConfig = {
 *   columns: [
 *     { field: 'name', editable: true },
 *     { field: 'price', type: 'number', editable: true },
 *     { field: 'active', type: 'boolean', editable: true },
 *   ],
 *   plugins: [new EditingPlugin({ editOn: 'dblclick' })],
 * };
 *
 * grid.on('cell-commit', ({ field, oldValue, newValue }) => {
 *   console.log(`${field}: ${oldValue} → ${newValue}`);
 * });
 * ```
 *
 * @example Custom editor function
 * ```ts
 * columns: [
 *   {
 *     field: 'status',
 *     editable: true,
 *     editor: (ctx) => {
 *       const select = document.createElement('select');
 *       ['pending', 'active', 'completed'].forEach(opt => {
 *         const option = document.createElement('option');
 *         option.value = opt;
 *         option.textContent = opt;
 *         option.selected = ctx.value === opt;
 *         select.appendChild(option);
 *       });
 *       select.addEventListener('change', () => ctx.commit(select.value));
 *       return select;
 *     },
 *   },
 * ]
 * ```
 *
 * @see {@link EditingConfig} for configuration options
 * @see `ColumnEditorContext` for custom editor context
 * @see {@link EditingConfig} for interactive examples in the docs site
 * @since 0.4.0
 */
export class EditingPlugin<T = unknown> extends BaseGridPlugin<EditingConfig> {
  /**
   * Plugin manifest - declares owned properties for configuration validation.
   * @internal
   */
  static override readonly manifest: PluginManifest = {
    hookPriority: {
      // Run after every row-shaping plugin (ServerSide -10, Filtering/MultiSort 0,
      // Tree/GroupingRows 10) so the edit row's index matches the final rows BEFORE
      // DOM reconciliation preserves the editing row element (#570).
      processRows: 50,
    },
    ownedProperties: [
      {
        property: 'editable',
        level: 'column',
        description: 'the "editable" column property',
        isUsed: (v) => v === true || typeof v === 'function',
      },
      {
        property: 'editor',
        level: 'column',
        description: 'the "editor" column property',
      },
      {
        property: 'editorParams',
        level: 'column',
        description: 'the "editorParams" column property',
      },
      {
        property: 'nullable',
        level: 'column',
        description: 'the "nullable" column property (allows null values)',
      },
    ],
    events: [
      {
        type: 'cell-edit-committed',
        description: 'Emitted when a cell edit is committed (for plugin-to-plugin coordination)',
      },
      {
        type: 'cell-edit-reverted',
        description:
          'Emitted when row values are rolled back in place (revertRow/revertAll, row-edit cancel, grid-mode Escape) — not recorded as history',
      },
      {
        type: 'cell-edit-session-start',
        description: 'Emitted when grid mode snapshots a focused cell for Escape — the start of its rollback boundary',
      },
    ],
    queries: [
      {
        type: 'isEditing',
        description: 'Returns whether any cell is currently being edited',
      },
      {
        type: 'getCellEditableResolver',
        description:
          'Returns a predicate (field, row) => boolean resolving per-cell editability (rowEditable gate + column.editable true/false/function), for consumers like clipboard paste',
      },
      {
        type: 'commitCellValue',
        description:
          'Commits a single cell value coming from a core row mutation (updateRow/updateRows), running the full edit pipeline: cancelable cell-commit (validation/abortion), dirty tracking, history, and cascade. Returns true (applied), false (vetoed), or undefined (not handled).',
      },
      {
        type: 'getRowSubstitutes',
        description:
          'Returns a Map<rowId, row> of the in-progress row-mode edit row (or undefined when none), so structural plugins (Hierarchy) keep the edited object when rows are replaced with new objects at any nesting level',
      },
      {
        type: 'sortSource',
        description: 'Returns source rows with the in-progress row-mode edit substituted for sorting.',
      },
    ],
  };

  /** @internal */
  readonly name = 'editing';
  /** @internal */
  override readonly styles = styles;

  /** @internal */
  protected override get defaultConfig(): Partial<EditingConfig> {
    return {
      mode: 'row',
      editOn: 'click',
    };
  }

  /**
   * Whether the grid is in 'grid' mode (all cells always editable).
   */
  get #isGridMode(): boolean {
    return this.config.mode === 'grid';
  }

  /**
   * Resolve whether a given cell is editable.
   *
   * Resolution order:
   * 1. `gridConfig.rowEditable(row)` — row-level gate (if provided). Returns `false` → not editable.
   * 2. `column.editable` — `true`, `false`, or `(row) => boolean`.
   *
   * @returns `true` when the cell should be editable, `false` otherwise.
   */
  #isCellEditable(column: ColumnConfig<T>, row: T): boolean {
    return isCellEditable(this.#internalGrid.effectiveConfig, column, row);
  }

  /**
   * Check whether any column has editability configured (static `true` or a
   * function). This is used for quick checks where no specific row is available.
   */
  #hasEditableColumns(): boolean | undefined {
    return this.#internalGrid._columns?.some(
      ({ editable }: ColumnConfig<T>) => editable === true || typeof editable === 'function',
    );
  }

  // #region Editing State (fully owned by plugin)

  /** Currently active edit row index, or -1 if not editing */
  #activeEditRow = -1;

  /** Row ID of the currently active edit row (stable across _rows replacement) */
  #activeEditRowId: string | undefined;

  /** Reference to the row object at edit-open time. Used as fallback in
   *  #exitRowEdit when no row ID is available (prevents stale-index access). */
  #activeEditRowRef: T | undefined;

  /** Field of the single-cell edit (`beginCellEdit`), or null; `activeEditCol` resolves its rendered index. */
  #activeEditField: string | null = null;

  /** Snapshots of row data before editing started */
  #rowEditSnapshots = new Map<number, T>();

  /** Cells currently in edit mode: "rowIndex:field" (field, not rendered index — #640) */
  #editingCells = new Set<string>();

  /**
   * Marks columns whose declarative `editable` attribute and `<tbw-grid-column-editor>`
   * template were already read (see `claimSeedElement`). Replaced in `detach()` so a
   * re-attached instance re-seeds.
   */
  #seedOwner = {};

  /**
   * Value-change callbacks for active editors.
   * Keyed by "rowIndex:field" → callback that pushes updated values to the editor.
   * Populated during #injectEditor, cleaned up when editors are removed.
   */
  #editorValueCallbacks = new Map<string, (newValue: unknown) => void>();

  /** Flag to restore focus after next render (used when exiting edit mode) */
  #pendingFocusRestore = false;

  /** Row index pending animation after render, or -1 if none */
  #pendingRowAnimation = -1;

  /**
   * Cell validation manager — handles invalid-cell state tracking and DOM sync.
   * Initialized lazily in `attach()` since the sync callback needs grid access.
   */
  #validation!: CellValidationManager;

  /** Rendered cells carrying the invalid markers → the message each one shows. */
  readonly #invalidMarks = new WeakMap<Element, string>();

  /**
   * In grid mode, tracks whether an input field is currently focused.
   * When true: arrow keys work within input (edit mode).
   * When false: arrow keys navigate between cells (navigation mode).
   * Escape switches to navigation mode, Enter switches to edit mode.
   */
  #gridModeInputFocused = false;

  /**
   * In grid mode, when true, prevents inputs from auto-focusing.
   * This is set when Escape is pressed (navigation mode) and cleared
   * when Enter is pressed or user explicitly clicks an input.
   */
  #gridModeEditLocked = false;

  /**
   * Grid mode: true for the task in which `#onTabKey` left a boundary Tab to the browser (#882).
   * The host precedes its descendants in tab order, so that Tab can land on one of our editors;
   * `focusin` must accept it rather than bounce focus back to the host (which looped forever).
   */
  #gridModeTabYielded = false;

  /**
   * When true, only a single cell is being edited (triggered by F2 or `beginCellEdit`).
   * Tab and Arrow keys commit and close the editor instead of navigating to adjacent cells.
   */
  #singleCellEdit = false;

  /**
   * In grid mode, snapshot of the focused cell's value when the editor first
   * receives focus. Used to revert on Escape (cell-level cancel).
   */
  #gridModeCellSnapshot: { rowIndex: number; field: string; value: unknown } | null = null;

  // --- Dirty Tracking State (delegated to DirtyTrackingManager) ---

  /** Manages all dirty tracking state: baselines, changed/new/committed sets. */
  readonly #dirty = new DirtyTrackingManager<T>(
    (roots, baselines, accept) => this.#queryHierarchy({ roots, baselines, accept }),
    (row) => this.#safeGetRowId(row),
    (root) => this.#queryHierarchy({ all: true, roots: [root] }),
  );

  /** Replaced rows synced in this task by tracked ID, whose `dirty-change` waits for all their fields. */
  #syncedRows: Map<unknown, T> | undefined;

  /**
   * Cells currently mid-`cell-commit`, keyed `` `${rowId ?? rowIndex}\0${field}` ``.
   * A `cell-commit` listener commonly cascades by calling `updateRow`, which
   * routes back through this commit pipeline synchronously. When such a nested
   * update targets a cell already in this set, `#commitCellValue` returns early
   * (the outer commit owns the single apply + `cell-edit-committed`), preventing
   * the infinite `updateRow → cell-commit → updateRow` recursion WITHOUT any
   * consumer-side re-entrancy guard and WITHOUT duplicating history or bypassing
   * a pending `preventDefault()`.
   */
  readonly #committingCells = new Set<string>();

  // --- Editor Injection Deps (cached for #injectEditor delegation) ---

  /** Dependency bag created once in `attach()` and reused by every `#injectEditor` call. */
  #editorDeps!: EditorInjectionDeps<T>;

  /**
   * Narrows the grid to its row type `T`. `GridElement` is intentionally
   * non-generic, so this accessor re-applies the plugin's own `T`.
   */
  get #internalGrid(): GridHost<T> {
    return this.grid;
  }

  // Private aliases: the bundle repeats public names in full.
  get #host(): HTMLElement {
    return this.gridElement;
  }

  get #tracksDirty(): boolean | undefined {
    return this.config.dirtyTracking;
  }

  // #endregion

  // #region Lifecycle

  /** @internal */
  override attach(grid: GridElement): void {
    super.attach(grid);

    const signal = this.disconnectSignal;
    const internalGrid = this.#internalGrid;

    // Initialize cell validation manager with DOM sync callback
    this.#validation = new CellValidationManager((rowId) => this.#syncInvalidRows(rowId));

    // Initialize editor injection deps (cached for all #injectEditor calls)
    this.#editorDeps = {
      grid: internalGrid,
      isGridMode: this.#isGridMode,
      config: this.config,
      editingCells: this.#editingCells,
      editorValueCallbacks: this.#editorValueCallbacks,
      isEditSessionActive: () => this.#activeEditRow !== -1,
      // Row mode: editors survive their row moving to another index (#572), so the index
      // they captured at injection can be stale — both callbacks target the active edit row.
      commitCellValue: (ri, col, val, row) => this.#commitCellValue(this.#editorRow(ri), col, val, row),
      writeField: (row, field, value) => this.#writeField(row, field, value),
      exitRowEdit: (ri, revert) => {
        ri = this.#editorRow(ri);
        if (ri !== -1) this.#exitRowEdit(ri, revert);
      },
    };

    // Inject editing state and methods onto grid for backward compatibility
    this.#syncGridEditState();

    // Inject changedRows getter
    Object.defineProperty(grid, 'changedRows', {
      get: () => this.changedRows,
      configurable: true,
    });

    // Inject changedRowIds getter (new ID-based API)
    Object.defineProperty(grid, 'changedRowIds', {
      get: () => this.changedRowIds,
      configurable: true,
    });

    // Inject raw Set for O(1) lookup in the render hot path
    Object.defineProperty(grid, '_changedRowIdSet', {
      get: () => this.#dirty.changedRowIds,
      configurable: true,
    });

    // Inject resetChangedRows method
    (grid as any).resetChangedRows = (silent?: boolean) => this.resetChangedRows(silent);

    this.#attachRowModeListeners(signal, internalGrid);

    // In grid mode, request a full render to trigger afterCellRender hooks
    if (this.#isGridMode) {
      internalGrid._isGridEditMode = true;
      this.#host.classList.add('tbw-grid-mode');
      this.requestRender();
      this.#attachGridModeListeners(signal, internalGrid);
    }
  }

  /**
   * Document-level Escape/click-outside handling, the optional focus trap, external
   * `cell-change` push-down into open editors, and undo/redo dirty re-evaluation.
   * Registered unconditionally — each handler self-guards on `#isGridMode` / its
   * own config flag.
   */
  #attachRowModeListeners(signal: AbortSignal, internalGrid: GridHost<T>): void {
    // Document-level Escape to cancel editing (only in 'row' mode)
    const handleEscape = (e: Event): void => {
      if ((e as KeyboardEvent).key !== 'Escape' || !this.isOwnTarget(e)) return;
      if (this.#isGridMode) {
        if (this.#gridModeInputFocused) {
          const cell = this.#gridModeEditorCell(e.target);
          if (cell) this.#handleGridModeEscape(e as KeyboardEvent, cell);
        }
        return;
      }
      if (this.#activeEditRow === -1) return;
      // #558: this capture listener runs before the editor's own handlers,
      // so an open combobox/listbox would otherwise be torn down with the
      // whole row. Let the overlay consume this Escape; the next one cancels.
      if (isEscapeForOpenOverlay(e as KeyboardEvent, this.#rowElement())) return;
      if (shouldPreventEditClose(this.config, e as KeyboardEvent)) return;
      this.#exitRowEdit(this.#activeEditRow, true);
    };
    const escapeOptions = { capture: true, signal };
    document.addEventListener('keydown', handleEscape, escapeOptions);
    if (this.#isGridMode) {
      // The root sees shadow targets before retargeting; a document root deduplicates the listener above.
      this.#host.getRootNode().addEventListener('keydown', handleEscape, escapeOptions);
    }

    // Click outside to commit editing (only in 'row' mode)
    // Use queueMicrotask to allow pending change events to fire first.
    // This is important for Angular/React editors where the (change) event
    // fires after mousedown but before mouseup/click.
    document.addEventListener(
      'mousedown',
      (e: MouseEvent) => {
        // In grid mode, clicking outside doesn't exit edit mode
        if (this.#isGridMode) return;
        if (this.#activeEditRow === -1) return;
        const rowEl = this.#rowElement();
        if (!rowEl) return;
        if (e.composedPath().includes(rowEl)) return;

        // Check if click is inside a registered external focus container
        // (e.g., overlays, datepickers, dropdowns at <body> level).
        // Only check targets OUTSIDE the grid — clicks on other rows inside
        // the grid should still commit the active edit row.
        //
        // ARIA-expanded fallback (#251): when the click target lives inside
        // an overlay declared by an open combobox/listbox in the active edit
        // row (aria-expanded="true" + aria-controls=<id>), treat it as part
        // of the editor. Covers Downshift / Headless UI / MUI Autocomplete
        // panels that opt out of registerExternalFocusContainer.
        const target = e.target as Node | null;
        if (
          target &&
          !this.#host.contains(target) &&
          (this.grid.containsFocus?.(target) || isInsideOpenAriaOverlay(target, rowEl))
        ) {
          return;
        }

        if (shouldPreventEditClose(this.config, e)) return;

        // Delay exit to allow pending change/commit events to fire
        queueMicrotask(() => this.commitActiveRowEdit());
      },
      { signal },
    );

    // Focus trap: when enabled, prevent focus from leaving the grid
    // while a row is being edited. If focus moves outside the grid
    // (and its registered external containers), reclaim it.
    if (this.config.focusTrap) {
      this.#host.addEventListener(
        'focusout',
        (e: FocusEvent) => {
          // Only trap in row mode when actively editing
          if (this.#isGridMode) return;
          if (this.#activeEditRow === -1) return;

          const related = e.relatedTarget as Node | null;
          // Focus going to an external container or another element inside the grid is fine
          if (related && (this.grid.containsFocus?.(related) || this.#host.contains(related))) return;

          // Focus left the grid entirely — reclaim it
          queueMicrotask(() => {
            // Re-check in case editing was committed in the meantime
            if (this.#activeEditRow === -1) return;
            this.#focusCurrentCellEditor();
          });
        },
        { signal },
      );
    }

    // Listen for external row mutations to push updated values to active editors.
    // When field A commits and sets field B via updateRow(), field B's editor
    // (if open) must reflect the new value.
    this.#host.addEventListener(
      'cell-change',
      (e: Event) => {
        if (!this.isOwnTarget(e)) return;
        const detail = (e as CustomEvent<CellChangeDetail<T>>).detail;
        // Core applied this one itself: a field without a column, or a transaction.
        // `rowId` is the ID before the whole update, which may change the ID more than once. Nothing to
        // move from it if the row still has it, or if another row (maybe a filtered-out one) took it over.
        if (this.#validation.hasAny) {
          const { row, rowId } = detail;
          const isTaken = () => this.#safeGetRowId(row) === rowId || internalGrid._getSourceRowEntry(rowId);
          this.#followRowId(row, this.#validation.rememberedId(row as object) ?? (isTaken() ? undefined : rowId));
        }
        // Only push updates from cascade/api sources — not from the editor's own commit
        if (detail.source === 'user') return;
        this.#editorValueCallbacks.get(`${detail.rowIndex}:${detail.field}`)?.(detail.newValue);
      },
      { signal },
    );

    // Core wrote a field that changed the row's ID: one without a column, or in a transaction.
    this.on('row-id-change', ({ row, from }: { row: T; from: string | undefined }) =>
      this.#follow(row, this.#dirty.displacedId(row) ?? from),
    );

    // Rows were processed, added or removed: an ID that a row waits for may be free now.
    this.on('row-set-change', () => {
      this.#yieldIds();
      this.#dirty.settle(this.#liveRows);
    });

    // ServerSide blocks can land via an in-place swap + lightweight refresh that
    // never runs processRows and emits no `data-change`: row IDs can be taken or free now.
    // With dirty tracking, also capture the baselines on arrival — otherwise
    // the loaded rows have no original and an edit could never be reverted.
    // That refresh skips afterRender() on the virtualized path, so request a
    // STYLE pass to emit `baselines-captured` post-render (drained once, so a
    // coalesced full render still emits a single event).
    this.on('datasource:data', (detail: { rows: readonly T[] }) => {
      this.#yieldIds([]); // the view still has the rows from before
      this.#dirty.settle(() => this.#liveRows([]));
      if (this.#tracksDirty && this.#captureBaselines(detail.rows)) this.requestAfterRender();
    });

    // --- Dirty tracking: listen for undo/redo events to re-evaluate dirty state ---
    if (this.#tracksDirty) {
      type HistoryEdit = { rowIndex: number; rowId?: string };
      const handleUndoRedo = (e: Event) => {
        const action = (e as CustomEvent).detail?.action as
          (HistoryEdit & { type: 'cell-edit' }) | { type: 'compound'; actions: HistoryEdit[] } | undefined;
        if (!action) return;
        const edits = action.type === 'compound' ? action.actions : [action];
        const seen = new Set<string>();
        for (const edit of edits) {
          // Resolve by id (#526) — the display index is stale once the view is sorted/filtered.
          // O(1) visible-map lookup only: rows outside the view were already re-evaluated by
          // the 'history' branch of #handleCommitCellValue, so a source scan would buy nothing.
          const row = (
            edit.rowId !== undefined ? this.#internalGrid._getRowEntry(edit.rowId)?.row : this.rows[edit.rowIndex]
          ) as T | undefined;
          if (!row) continue;
          const rowId = edit.rowId ?? this.#safeGetRowId(row);
          if (!rowId || seen.has(rowId)) continue;
          seen.add(rowId);
          const dirty = this.#dirty.isRowDirty(rowId, row);
          this.#emitDirtyChange(rowId, row, dirty ? 'modified' : 'pristine');
        }
      };
      this.#host.addEventListener('undo', handleUndoRedo, { signal });
      this.#host.addEventListener('redo', handleUndoRedo, { signal });

      // Listen for row-inserted events to auto-mark new rows for dirty tracking
      this.on('row-inserted', (detail: { row: T; index: number }) => {
        const rowId = this.#safeGetRowId(detail.row);
        if (rowId != null) {
          this.#yieldIds();
          this.markAsNew(String(rowId));
        }
      });
    }
  }

  /** First hierarchy query result, or `undefined` without a responder. */
  #queryRows<R>(type: string, context: unknown): R | undefined {
    return this.#internalGrid.query?.<R>(type, context)?.[0];
  }

  /** The rendered element of a row, by default the one in edit. */
  #rowElement(rowIndex = this.#activeEditRow) {
    return this.#internalGrid.findRenderedRowElement?.(rowIndex);
  }

  /** Ask a hierarchy plugin for source rows; `undefined` without one. */
  #queryHierarchy<R>(context: unknown): R | undefined {
    return this.#queryRows('rows:resolve-source-rows', context);
  }

  /** The ID the row's changes are tracked under; `undefined` for a row without an ID. */
  #trackedId(row: T): string | undefined {
    return this.#dirty.trackedId(row);
  }

  /** Compare a row with its baseline after a write that is no edit: report it, and unmark it if it matches. */
  #refreshDirty(row: T): void {
    const rowId = this.#trackedId(row);
    if (rowId == null) return;
    const dirty = this.#dirty.isRowDirty(rowId, row);
    if (!dirty) this.#dirty.changedRowIds.delete(rowId);
    this.#emitDirtyChange(rowId, row, dirty ? 'modified' : 'pristine');
  }

  /** Lazily snapshot a non-new row before a programmatic or interactive write. */
  #captureRowBaseline(row: T): void {
    if (!this.#tracksDirty) return;
    const rowId = this.#trackedId(row);
    if (rowId != null && !this.#dirty.newRowIds.has(rowId)) this.#dirty.capture([row], () => rowId);
  }

  /**
   * Capture dirty-tracking baselines for `rows` (first-write-wins; rows without an id are skipped).
   * @returns whether any new baseline was captured
   */
  #captureBaselines(rows: readonly T[]): boolean {
    const editId = this.#activeEditRowId;
    // Tracked already, under another ID than its own: a displaced row, and the copy that replaced the
    // row in edit before that was renamed (it gets the original back when the edit row is gone).
    const copyId = this.#trackedId(this.#activeEditRowRef as T) !== editId && editId;
    const idOf = (row: T) => {
      const id = this.#safeGetRowId(row);
      return id === copyId || this.#dirty.displacedId(row) !== undefined ? undefined : id;
    };
    return !!this.#internalGrid.getRowId && this.#dirty.capture(rows, idOf);
  }

  /**
   * Grid-mode ("spreadsheet") editing wiring: focus/blur tracking that distinguishes
   * navigation mode from edit mode, Escape-to-navigation, and click-to-unlock.
   * Only registered when `editing.mode === 'grid'`.
   */
  #attachGridModeListeners(signal: AbortSignal, internalGrid: GridHost<T>): void {
    // Every listener below is bound on the host, so a nested <tbw-grid>
    // (master-detail panel, cell renderer) bubbles its focus/key/mouse events
    // through here too. Its host has tabindex=0 and so matches
    // FOCUSABLE_EDITOR_SELECTOR: unguarded, focusing the child in navigation
    // mode blurs it straight back to us (#585).

    // Track focus/blur on inputs to maintain navigation vs edit mode state
    this.#host.addEventListener(
      'focusin',
      (e: FocusEvent) => {
        if (!this.isOwnTarget(e)) return;
        const target = e.target as HTMLElement;
        // Ignore focus on the grid element itself — it has tabindex=0 so it
        // matches FOCUSABLE_EDITOR_SELECTOR, but blurring + re-focusing it
        // would cause infinite recursion.
        if (target === this.#host) return;
        const cell = this.#gridModeEditorCell(target);
        if (cell) {
          // If edit is locked (navigation mode), blur the input immediately — unless the browser
          // moved focus here for a boundary Tab we yielded: that is the user tabbing on (#882).
          if (this.#gridModeEditLocked) {
            if (!this.#gridModeTabYielded) {
              target.blur();
              this.#host.focus();
              return;
            }
            this.#gridModeEditLocked = false;
          }

          // Snapshot cell value on initial focus or when moving to a different cell.
          // This allows Escape to revert the cell to its pre-edit value. Identity is row + FIELD:
          // a column window move re-indexes a retained editor (#640), so an index match can name
          // another column.
          const focusRow = Number(cell.dataset.row);
          const focusCol = Number(cell.dataset.col);
          const column = internalGrid._visibleColumns?.[focusCol];
          const snap = this.#gridModeCellSnapshot;
          if (column?.field && (!snap || snap.rowIndex !== focusRow || snap.field !== column.field)) {
            const rowData = internalGrid._rows?.[focusRow];
            if (rowData) {
              const field = column.field as string;
              this.#gridModeCellSnapshot = {
                rowIndex: focusRow,
                field,
                value: readCellField(rowData, field),
              };
              // Escape reverts to this snapshot: tell history where the rollback boundary starts.
              this.emitPluginEvent('cell-edit-session-start', {
                rowId: this.#safeGetRowId(rowData as T),
                rowIndex: focusRow,
                row: rowData,
                field,
              });
            }
          }

          this.#gridModeInputFocused = true;
        } else {
          // Focus can reach non-editor chrome (e.g. the Visibility search) via an
          // external overlay whose focusout never bubbles here, so drop the edit
          // state now — otherwise Escape there would revert the previous cell.
          this.#gridModeInputFocused = false;
          this.#gridModeCellSnapshot = null;
        }
      },
      { signal },
    );

    this.#host.addEventListener(
      'focusout',
      (e: FocusEvent) => {
        if (!this.isOwnTarget(e)) return;
        const related = e.relatedTarget as HTMLElement | null;
        // Focus moving INTO a nested grid leaves our editor, even though the
        // child's host/editors match FOCUSABLE_EDITOR_SELECTOR (#585).
        // Intra-editor focus moves MUST NOT flip the flag — the editor
        // is still logically focused. Cases observed in the wild:
        //   - Native <select> opening: SELECT → child OPTION
        //   - Native <select> popup ArrowDown: OPTION → sibling OPTION
        //   - Framework editors moving focus to inner popup descendants
        // Detect via two ancestry checks: (a) `target` contains `related`
        // (parent-to-descendant), or (b) `related` lives inside an
        // editor element (input/select/textarea/contenteditable) — this
        // covers OPTION-to-OPTION and any other intra-editor traversal.
        // Exclude `gridElement` itself: it has tabindex=0 and so matches
        // FOCUSABLE_EDITOR_SELECTOR, but focus moving to the grid host
        // means we ARE leaving the editor — the explicit Escape/Enter
        // paths handle that by setting the flag to false themselves.
        if (!this.#gridModeEditorCell(related)) {
          this.#gridModeInputFocused = false;
          // Clear cell snapshot when leaving edit mode normally (not via Escape)
          this.#gridModeCellSnapshot = null;
        }
      },
      { signal },
    );

    // Handle click on inputs - unlock edit mode when user explicitly clicks
    this.#host.addEventListener(
      'mousedown',
      (e: MouseEvent) => {
        if (!this.isOwnTarget(e)) return;
        const target = e.target as HTMLElement;
        if (this.#gridModeEditorCell(target)) {
          this.#gridModeEditLocked = false; // User clicked input - allow edit
        }
      },
      { signal },
    );
  }

  /**
   * The editing cell whose editor owns `target`, or `null` when `target` is not
   * part of one of OUR editors. Owned: inside the cell's `.tbw-editor-host`
   * (through shadow roots), inside a popup the cell's editor ARIA-owns
   * (`aria-expanded` + `aria-controls`, in or outside the grid), or — outside the
   * grid only — inside a registered external focus container.
   */
  #gridModeEditorCell(target: EventTarget | null): HTMLElement | null {
    // A nested grid (e.g. a read-only grid inside a custom editor) is never our
    // editor, even though walking up from it reaches our `.tbw-editor-host` (#585).
    if (!(target instanceof Node) || !this.isOwnTarget(target)) return null;
    let element = target instanceof Element ? target : null;
    while (element) {
      const host = element.closest('.tbw-editor-host');
      const cell = host?.closest<HTMLElement>('.cell.editing[data-row][data-col]');
      if (cell && this.isOwnTarget(cell)) return cell;
      const root = element.getRootNode();
      element = root instanceof ShadowRoot ? root.host : null;
    }
    const cell = this.#gridModeSnapshotCell();
    if (!cell) return null;
    if (isInsideOpenAriaOverlay(target, cell)) return cell;
    // `containsFocus` also matches in-grid chrome (e.g. the Visibility search), so it
    // only vouches for targets outside the grid.
    return !this.#host.contains(target) && this.grid.containsFocus?.(target) ? cell : null;
  }

  #gridModeSnapshotCell(): HTMLElement | null {
    const snapshot = this.#gridModeCellSnapshot;
    if (!snapshot) return null;
    const row = this.#rowElement(snapshot.rowIndex);
    return (
      row?.querySelector<HTMLElement>(
        `:scope > .cell.editing[data-col="${indexOfColumn(this.#internalGrid._visibleColumns, snapshot.field)}"]`,
      ) ?? null
    );
  }

  #handleGridModeEscape(event: KeyboardEvent, cell: HTMLElement): void {
    if (isEscapeForOpenOverlay(event, cell)) return;
    if (shouldPreventEditClose(this.config, event)) {
      queueMicrotask(() => {
        if (!this.#gridModeInputFocused) return;
        this.#enterGridModeNavigation();
        this.#host.focus();
      });
      return;
    }
    this.#enterGridModeNavigation();
    this.#host.focus();
    event.preventDefault();
    event.stopPropagation();
  }

  /** @internal */
  override detach(): void {
    const internalGrid = this.#internalGrid;
    internalGrid._isGridEditMode = false;
    this.#host.classList.remove('tbw-grid-mode');
    this.#resetActiveEdit();
    this.#rowEditSnapshots.clear();
    this.#dirty.clear();
    this.#syncedRows = undefined; // a queued sync report belongs to this attachment
    this.clearAllInvalid();
    this.#editingCells.clear();
    this.#editorValueCallbacks.clear();
    this.#gridModeInputFocused = false;
    this.#gridModeEditLocked = false;
    this.#gridModeTabYielded = false;
    this.#gridModeCellSnapshot = null;
    this.#seedOwner = {};
    super.detach();
  }

  /**
   * Handle plugin queries.
   * @internal
   */
  override handleQuery(query: PluginQuery): unknown {
    if (query.type === 'isEditing') {
      // Grid mode is always editing — unless a key target is given as context (UndoRedo, #1016):
      // then only a key owned by one of our editors belongs to the open edit.
      return this.#isGridMode
        ? query.context == null || !!this.#gridModeEditorCell(query.context as EventTarget)
        : this.#activeEditRow !== -1;
    }
    if (query.type === 'getCellEditableResolver') {
      // Return a predicate that applies the plugin's full per-cell editability
      // resolution (rowEditable gate + column.editable true/false/function).
      // Fields are mapped to columns once; consumers (e.g. clipboard paste)
      // then ask per cell without importing editing-owned config.
      const columns = (this.#internalGrid.effectiveConfig?.columns as ColumnConfig<T>[] | undefined) ?? [];
      const byField = new Map<string, ColumnConfig<T>>();
      for (const col of columns) byField.set(col.field, col);
      const resolver: CellEditablePredicate = (field, row) => {
        const col = byField.get(field);
        return col ? this.#isCellEditable(col, row as T) : false;
      };
      return resolver;
    }
    if (query.type === 'commitCellValue') {
      return this.#handleCommitCellValue(query.context as CommitCellValueContext);
    }
    const isSubstitutes = query.type === 'getRowSubstitutes';
    if (isSubstitutes || query.type === 'sortSource') {
      const id = this.#activeEditRowId;
      const edited = this.#activeEditRowRef;
      if (this.#activeEditRow === -1 || this.#isGridMode || !id || !edited) return undefined;
      // Swap the in-progress row in BEFORE Tree builds the hierarchy, so its keys,
      // indent and aria-level are built around this object (#570).
      if (isSubstitutes) return new Map<string, unknown>([[id, edited]]);
      const source = this.sourceRows;
      const index = source.findIndex((row) => this.#safeGetRowId(row) === id);
      if (index === -1 || source[index] === edited) return undefined;
      const result = source.slice();
      result[index] = edited;
      return result;
    }
    return undefined;
  }

  /**
   * Answer the core `commitCellValue` query dispatched from `updateRow`/
   * `updateRows`. Routes the change through the full edit pipeline so
   * programmatic mutations participate in validation, dirty tracking, history,
   * and cascade — exactly like an interactive edit.
   *
   * @returns `true` when applied, `false` when a `cell-commit` handler vetoed
   *   it (abortion), or `undefined` when the field/row can't be resolved (core
   *   then applies the value directly).
   * @internal
   */
  #handleCommitCellValue(ctx: CommitCellValueContext): boolean | undefined {
    const internalGrid = this.#internalGrid;
    const columns = (internalGrid._visibleColumns as ColumnConfig<T>[] | undefined) ?? [];
    const column =
      columns.find((c) => c.field === ctx.field) ??
      (internalGrid._columns as ColumnConfig<T>[] | undefined)?.find((c) => c.field === ctx.field);
    const rowData =
      (ctx.row as T | undefined) ??
      (ctx.rowId != null ? internalGrid._getRowEntry(ctx.rowId)?.row : undefined) ??
      (internalGrid._rows?.[ctx.rowIndex] as T | undefined);

    if (ctx.source === 'sync') {
      // Declarative host sync (a framework adapter replacing its `rows` prop in
      // place). Authoritative external data, NOT a user edit: apply the value and
      // re-baseline the cell so the new value is the pristine truth — the row is
      // never marked dirty and no undo/redo history is recorded (and no cascade).
      // Handled before the column guard so non-column fields (dirty tracking
      // snapshots the whole row) are re-baselined too.
      if (!rowData || !isSafePropertyKey(ctx.field)) return undefined;
      // Resolve the baseline owner BEFORE writing so a synced ID change still finds it.
      // A hierarchy plugin may name the nested row that owns a dotted write (its baseline
      // is shared by every ancestor snapshot) plus the remaining path segments.
      // A replaced row's ID is the adapter-matched `ctx.rowId`: `getRowId` may change with `rows`.
      const rowId = this.#tracksDirty ? (ctx.replaced ? ctx.rowId : this.#trackedId(rowData)) : undefined;
      // A literal dotted key the host dropped is no path into the hierarchy.
      const droppedKey = ctx.replaced && ctx.field.includes('.') && !Object.hasOwn(rowData as object, ctx.field);
      const owner =
        rowId == null || droppedKey
          ? undefined
          : this.#queryRows<{ row: T; path: string[]; structural: boolean }>('rows:resolve-sync-owner', {
              row: rowData,
              field: ctx.field,
              values: [ctx.oldValue, ctx.newValue],
            });
      let target: T = owner?.row ?? rowData;
      const targetId = target === rowData ? rowId : this.#trackedId(target);
      const previousId = this.#validation.hasAny ? this.#safeGetRowId(target) : undefined;
      // A replaced row already holds the value (it may be frozen): never write into it.
      if (!ctx.replaced) this.#writeField(rowData, ctx.field, ctx.newValue, targetId != null);
      if (targetId != null) {
        const value = ctx.newValue;
        // A replaced row's field is an own key, never a path (a literal dotted key stays literal).
        const path = owner?.path ?? (ctx.replaced ? [ctx.field] : ctx.field);
        this.#dirty.rebaselineCell(targetId, path, value, owner?.structural, target);
        // A whole-row replacement leaves the written object in the owner's place.
        if (owner && !owner.path.length) target = value as T;
        this.#dirty.displaced.delete(targetId); // the owner may be another object now
        this.#follow(target, targetId, true);
        const syncedId = previousId == null ? undefined : this.#safeGetRowId(target);
        if (syncedId != null && syncedId !== previousId) {
          this.#validation.moveRow(previousId as string, syncedId); // a nested owner: `#writeField` only follows `rowData`
        }
        if (!ctx.replaced) {
          for (const changedRow of new Set([rowData, target])) this.#refreshDirty(changedRow);
        } else {
          // A replaced row already holds every synced value: report it once all are re-baselined,
          // and only its latest replacement (a row synced twice in one task).
          const pending = (this.#syncedRows ??= new Map());
          if (!pending.size) {
            queueMicrotask(() => {
              if (this.#syncedRows !== pending) return; // detached since
              this.#syncedRows = undefined;
              const signal = this.disconnectSignal; // a `dirty-change` listener may detach mid-report
              // The current row (filtered-out ones too): a later sync of equal values commits nothing
              // to record it, and a row renamed mid-sync may be pending under both IDs.
              const rows = new Map<T, unknown>(); // current row → its pending key
              const resolve = this.#createSourceRowResolver(); // hidden rows are indexed once
              pending.forEach((row, id) => {
                let current: T | undefined;
                try {
                  current = typeof id === 'string' ? resolve(id) : undefined;
                } catch {
                  // the grid's `getRowId` cannot read the rows yet (it changes with them)
                }
                rows.set(current ?? row, id);
              });
              for (const [row, id] of rows) {
                if (signal.aborted) return;
                // A listener's nested sync queued this row again: that batch reports its current object.
                const requeued = this.#syncedRows as typeof pending | undefined; // not narrowed: listeners run
                if (!requeued?.has(id)) this.#refreshDirty(row);
              }
            });
          }
          for (const changedRow of [rowData, target])
            pending.set(this.#trackedId(changedRow) ?? changedRow, changedRow);
        }
      }
      return true;
    }
    if (rowData) this.#captureRowBaseline(rowData);
    if (!column || !rowData || !isSafePropertyKey(ctx.field)) return undefined; // core applies directly

    if (ctx.source === 'history') {
      // Undo/redo re-application: apply the value but DO NOT record a fresh
      // history entry or mark the row changed — the undo stack owns this change.
      // Recompute dirty so the row's changed flag reflects its baseline.
      this.#writeField(rowData, ctx.field, ctx.newValue);
      if (this.#tracksDirty) this.#refreshDirty(rowData);
      return true;
    }

    // Normal path: full commit pipeline (cancelable cell-commit for
    // validation/abortion, dirty tracking, history via cell-edit-committed,
    // cascade). #commitCellValue leaves the value unchanged when a handler
    // vetoes, so compare to detect abortion.
    this.#commitCellValue(ctx.rowIndex, column, ctx.newValue, rowData, ctx.source);
    return readCellField(rowData, ctx.field) === ctx.newValue;
  }

  // #endregion

  // #region Event Handlers (event distribution)

  /**
   * Handle cell clicks - start editing if configured for click mode.
   * Both click and dblclick events come through this handler.
   * Starts row-based editing (all editable cells in the row get editors).
   * @internal
   */
  override onCellClick(event: CellClickEvent): boolean | void {
    // In grid mode, all cells are already editable - no need to trigger row edit
    if (this.#isGridMode) return false;

    const internalGrid = this.#internalGrid;
    const editOn = this.config.editOn ?? internalGrid.effectiveConfig?.editOn;

    // Check if editing is disabled
    if (editOn === false || editOn === 'manual') return false;

    // Check if this is click or dblclick mode
    if (editOn !== 'click' && editOn !== 'dblclick') return false;

    // Check if the event type matches the edit mode
    const isDoubleClick = event.originalEvent.type === 'dblclick';
    if (editOn === 'click' && isDoubleClick) return false; // In click mode, only handle single clicks
    if (editOn === 'dblclick' && !isDoubleClick) return false; // In dblclick mode, only handle double clicks

    const { rowIndex } = event;

    // #559: a click on an editor of the row already in edit must not restart the
    // edit — beginBulkEdit's deferred focus would yank focus to `_focusCol` / the
    // first editor. Returning false lets core `handleRowClick` sync `_focusCol`
    // and focus the clicked editor.
    if (rowIndex === this.#activeEditRow && event.cellEl.classList.contains('editing')) return false;

    // #565: expand/collapse toggles belong to the expander plugin, never start an edit.
    if (isStructuralToggleTarget(event.originalEvent)) return false;

    // Check if any column in the row is potentially editable
    const hasEditableColumn = this.#hasEditableColumns();
    if (!hasEditableColumn) return false;

    // Row-level gate
    if (!this.#isRowEditable(internalGrid._rows[rowIndex] as T | undefined)) return false;

    // Start row-based editing (all editable cells get editors)
    event.originalEvent.stopPropagation();
    this.beginBulkEdit(rowIndex);
    return true; // Handled
  }

  /**
   * Handle keyboard events for edit lifecycle.
   * @internal
   */
  override onKeyDown(event: KeyboardEvent): boolean | void {
    switch (event.key) {
      case 'Escape':
        return this.#onEscapeKey(event);
      case 'ArrowUp':
      case 'ArrowDown':
      case 'ArrowLeft':
      case 'ArrowRight':
        return this.#onArrowKey(event);
      case 'Tab':
        return this.#onTabKey(event);
      case ' ':
      case 'Spacebar':
        return this.#onSpaceKey(event);
      case 'Enter':
        // Modified Enter (Shift/Ctrl/Alt/Meta) is not ours — don't block it.
        if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false;
        return this.#onEnterKey(event);
      case 'F2':
        return this.#onF2Key(event);
      default:
        // Don't block other keyboard events
        return false;
    }
  }

  /**
   * Escape: cancel the current edit (row mode) or leave edit mode (grid mode).
   *
   * Row mode defers to an open ARIA overlay (#558) and to `onBeforeEditClose`;
   * both verdicts are cached per event, so this bubble-phase path agrees with
   * the capture-phase document listener even after the overlay has closed.
   */
  #onEscapeKey(event: KeyboardEvent): boolean {
    // In grid mode: revert cell, blur input, enter navigation mode.
    if (this.#isGridMode && this.#gridModeInputFocused) {
      const cell = this.#gridModeEditorCell(event.target) ?? this.#gridModeSnapshotCell();
      if (isEscapeForOpenOverlay(event, cell)) return true;
      this.#enterGridModeNavigation();
      // Update focus styling
      this.requestAfterRender();
      return true;
    }

    // In row mode: cancel edit
    if (this.#activeEditRow !== -1 && !this.#isGridMode) {
      if (isEscapeForOpenOverlay(event, this.#rowElement())) return true;
      if (shouldPreventEditClose(this.config, event)) return true;
      this.#exitRowEdit(this.#activeEditRow, true);
      return true;
    }

    return false;
  }

  /**
   * Arrow keys — decides whether the grid navigates or the editor keeps the key.
   *
   * `#gridModeInputFocused` is a cached flag, so `event.target` is used as a
   * fallback: a stale flag (e.g. between a native `<select>` popup opening and
   * our focusout/focusin guard updating it) must not hijack ArrowUp/Down away
   * from a focused editor. Uses `closest()` (not `matches()`) so descendants of
   * an editor — most notably `<option>` children of an open native `<select>`
   * popup — also count as "keydown originating inside an editor".
   */
  #onArrowKey(event: KeyboardEvent): boolean {
    const arrowEditorAncestor = getEditorAncestor(event.target);
    const targetIsEditor = !!arrowEditorAncestor && arrowEditorAncestor !== this.#host;
    const isVertical = event.key === 'ArrowUp' || event.key === 'ArrowDown';

    // Grid mode, no editor focused: let the grid's default navigation handle it.
    if (this.#isGridMode && !this.#gridModeInputFocused && !targetIsEditor) return false;

    // Grid mode with a focused editor: ArrowUp/Down belong to the editor
    // (e.g. ArrowDown opens autocomplete/datepicker overlays, ArrowUp/Down
    // navigates options). Handled: block grid navigation, let event reach editor.
    if (this.#isGridMode && (this.#gridModeInputFocused || targetIsEditor) && isVertical) return true;

    // Arrow Up/Down while a row is in edit mode (row mode): the editor owns
    // the key. The grid does NOT commit + jump to an adjacent row — the user
    // must explicitly leave edit mode (Enter / Escape / Tab / click) before
    // arrow keys resume cell navigation. Rationale:
    //   - <input type="number"> spinners must work natively
    //   - <select> / native popups need ArrowUp/Down to traverse options
    //   - <textarea> needs ArrowUp/Down to move the caret between lines
    //   - Framework-adapter editors (Angular Material, MUI, etc.) commonly
    //     bind ArrowUp/Down for autocomplete, datepicker, number-stepper,
    //     and combobox interactions
    // Returning `true` blocks the core keyboard handler from running its
    // commit-and-navigate fallback (see `core/internal/keyboard.ts`'s
    // ArrowUp/Down switch case). The native event still reaches the focused
    // editor so it can consume it however it needs to.
    if (isVertical && this.#activeEditRow !== -1 && !this.#isGridMode) return true;

    return false;
  }

  /** Tab/Shift+Tab while editing: move to the next/previous editable cell. */
  #onTabKey(event: KeyboardEvent): boolean {
    if (this.#activeEditRow === -1 && !this.#isGridMode) return false;
    // A header control owns its Tab (native traversal), and while focus is parked outside a column
    // window (#633) the key cannot come from a cell either — never reveal-and-render under them.
    if (isHeaderControlEvent(event) || this.#internalGrid._focusCol < 0) return false;

    // In single-cell edit mode (F2), commit and close instead of navigating
    if (this.#singleCellEdit) {
      event.preventDefault();
      this.#exitRowEdit(this.#activeEditRow, false);
      return true;
    }

    if (this.#handleTabNavigation(!event.shiftKey)) {
      event.preventDefault();
      return true;
    }
    // At a boundary, claim the key without cancelling it: core navigation must not step onto a
    // read-only cell (in row mode, the edit just closed), and the browser moves focus on.
    if (this.#isGridMode) {
      // The browser moves focus after this keydown, within the same task.
      this.#gridModeTabYielded = true;
      setTimeout(() => (this.#gridModeTabYielded = false));
    }
    return true;
  }

  /** Space: toggle boolean cells (only when not editing — editors own their own space). */
  #onSpaceKey(event: KeyboardEvent): boolean {
    // Modified Space is a selection chord (Shift/Ctrl/⌘+Space) — never mutate data on it.
    if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false;
    // A grid-mode editor owns its Space (#845); claim the key without preventDefault so it
    // still reaches the editor but no later plugin (e.g. Tree expand) acts under it.
    if (this.#isGridMode && this.#gridModeEditorCell(event.target)) return true;
    // A row edit (`#activeEditRow`), any form field (e.g. a checkbox toggles natively) or a
    // control that already canceled Space (e.g. an inline popup option that closed itself) owns it.
    if (this.#activeEditRow !== -1 || isEditorKeyTarget(event, this.grid)) return false;

    const internalGrid = this.#internalGrid;
    const focusRow = internalGrid._focusRow;
    const focusCol = internalGrid._focusCol;
    if (focusRow < 0 || focusCol < 0) return false;

    const column = internalGrid._visibleColumns[focusCol];
    const rowData = internalGrid._rows[focusRow];
    if (!column || !rowData || column.type !== 'boolean') return false;
    if (!this.#isCellEditable(column as ColumnConfig<T>, rowData as T)) return false;

    const field = column.field;
    // Space on a cell we cannot safely write - don't block keyboard navigation
    if (!isSafePropertyKey(field)) return false;

    this.#commitCellValue(focusRow, column, !readCellField(rowData, field), rowData);
    event.preventDefault();
    // Re-render to update the UI
    this.requestRender();
    return true;
  }

  /** Enter (unmodified): start row edit, commit, or enter edit mode in grid mode. */
  #onEnterKey(event: KeyboardEvent): boolean {
    // In grid mode when not editing: focus the current cell's input
    if (this.#isGridMode && !this.#gridModeInputFocused) {
      this.#focusCurrentCellEditor();
      return true;
    }

    if (this.#isGridMode && this.#gridModeInputFocused) return this.#onEnterWhileEditorFocused(event);

    if (this.#activeEditRow !== -1) {
      // ARIA-expanded fallback (#251): when the focused control declares
      // an open overlay via aria-expanded="true" + aria-controls, defer
      // Enter to the overlay so combobox confirmation does not exit the
      // row. Mirrors the editor-injection.ts handler so the same guard
      // applies whether the editor host or the grid receives the event.
      const ariaTarget = event.target as HTMLElement | null;
      if (
        ariaTarget &&
        ariaTarget.getAttribute?.('aria-expanded') === 'true' &&
        ariaTarget.hasAttribute?.('aria-controls')
      ) {
        return false;
      }
      if (shouldPreventEditClose(this.config, event)) return true;
      // Already editing - let cell handlers deal with it
      return false;
    }

    return this.#beginRowEditFromEnter(event);
  }

  /**
   * Enter in grid mode while an editor (or its descendant — most notably an
   * `<option>` inside an open native `<select>` popup) has focus. Does NOT start
   * row-based editing or re-render. Two sub-cases:
   * - target is a **descendant** of an editor (popup option): let the browser's
   *   native commit-and-close run untouched — calling `beginBulkEdit` /
   *   re-rendering would destroy the open popup and abort the commit.
   * - target **is** the editor itself (focused SELECT after popup closed,
   *   focused INPUT with no popup): commit the current value, blur the editor,
   *   return focus to the grid so arrow keys resume cell navigation. Mirrors
   *   Escape but accepts the value instead of reverting.
   */
  #onEnterWhileEditorFocused(event: KeyboardEvent): boolean {
    const enterEditorAncestor = getEditorAncestor(event.target);
    if (enterEditorAncestor && enterEditorAncestor !== event.target) {
      // Descendant — let native commit fire; do not interfere. Return true so
      // core's Enter handler (which would dispatch cell-activate) does not also
      // run. We don't call preventDefault, so the browser still commits the popup.
      return true;
    }
    // Mirror of the editor-host guards (#250/#251) for the grid-mode path: an
    // editor that owns Enter — it called `preventDefault` or has an open
    // overlay — is confirming an option, not leaving the cell; blurring it
    // here would close that overlay. `defaultPrevented` alone cannot tell this
    // apart from the host's own commit (which also prevents), hence the marker.
    if (isEnterOwnedByEditor(event)) return true;
    // Editor itself — commit + blur + return to navigation mode.
    this.#gridModeCellSnapshot = null;
    const activeEl = document.activeElement as HTMLElement | null;
    if (activeEl && this.#host.contains(activeEl)) {
      activeEl.blur();
      this.#host.focus();
    }
    this.#gridModeInputFocused = false;
    this.#gridModeEditLocked = true;
    this.requestAfterRender();
    return true;
  }

  /**
   * Enter on a focused cell with no edit in progress: start row-based editing
   * (not just the focused cell), after giving consumers a cancelable
   * `cell-activate` event.
   */
  #beginRowEditFromEnter(event: KeyboardEvent): boolean {
    const internalGrid = this.#internalGrid;
    const editOn = this.config.editOn ?? internalGrid.effectiveConfig?.editOn;
    if (editOn === false || editOn === 'manual') return false;

    const focusRow = internalGrid._focusRow;
    const focusCol = internalGrid._focusCol;
    if (focusRow < 0) return false;

    // Check if ANY column in the row is potentially editable
    const hasEditableColumn = this.#hasEditableColumns();
    // Row-level gate. No editable columns - don't block keyboard navigation.
    const row = internalGrid._rows[focusRow];
    if (!hasEditableColumn || !this.#isRowEditable(row as T | undefined)) return false;

    // Emit cell-activate event BEFORE starting edit
    // This ensures consumers always get the activation event
    const column = internalGrid._visibleColumns[focusCol];
    const field = column?.field ?? '';
    const value = field && row ? readCellField(row, field) : undefined;
    const cellEl = this.#host.querySelector(`[data-row="${focusRow}"][data-col="${focusCol}"]`) as
      HTMLElement | undefined;

    const activateEvent = new CustomEvent('cell-activate', {
      cancelable: true,
      bubbles: true,
      detail: {
        rowIndex: focusRow,
        colIndex: focusCol,
        field,
        value,
        row,
        cellEl,
        trigger: 'keyboard' as const,
        originalEvent: event,
      },
    });
    this.#host.dispatchEvent(activateEvent);

    // If consumer canceled the activation, don't start editing
    if (activateEvent.defaultPrevented) {
      event.preventDefault();
      return true;
    }

    this.beginBulkEdit(focusRow);
    return true;
  }

  /** F2: begin single-cell edit on the focused cell. */
  #onF2Key(event: KeyboardEvent): boolean {
    if (this.#activeEditRow !== -1 || this.#isGridMode) return false;

    const internalGrid = this.#internalGrid;
    const editOn = this.config.editOn ?? internalGrid.effectiveConfig?.editOn;
    if (editOn === false) return false;

    const focusRow = internalGrid._focusRow;
    const focusCol = internalGrid._focusCol;
    if (focusRow < 0 || focusCol < 0) return false;

    const column = internalGrid._visibleColumns[focusCol];
    const rowData = internalGrid._rows[focusRow];
    if (!column || !rowData || !column.field) return false;
    if (!this.#isCellEditable(column as ColumnConfig<T>, rowData as T)) return false;

    event.preventDefault();
    this.beginCellEdit(focusRow, column.field);
    return true;
  }

  // #endregion

  // #region Render Hooks

  /**
   * Parse `data-*` attributes from a `<tbw-grid-type>` element into a camelCased map.
   */
  #readTypeParams(typeEl: HTMLElement): Record<string, unknown> {
    const params: Record<string, unknown> = {};
    for (const attr of [...typeEl.attributes]) {
      if (!attr.name.startsWith('data-')) continue;
      const key = attr.name
        .slice(5)
        .replace(/-([a-z])/g, (_m, letter: string) => letter.toUpperCase())
        .trim();
      if (!key) continue;
      params[key] = attr.value;
    }
    return params;
  }

  /**
   * Seed type-level editor defaults from declarative `<tbw-grid-type>` light-DOM.
   *
   * This mirrors the column-level `<tbw-grid-column-editor>` behavior: editor
   * templates are editing-plugin-owned and only become active when the editing
   * plugin is imported.
   */
  #seedTypeEditorsFromLightDom(): void {
    const internalGrid = this.#internalGrid;
    const host = internalGrid._hostElement;
    if (!host) return;

    const effectiveConfig = internalGrid.effectiveConfig;
    if (!effectiveConfig) return;

    const typeElements = [...host.children].filter((el) => el.tagName.toLowerCase() === 'tbw-grid-type');
    if (!typeElements.length) return;

    const adapter = internalGrid.__frameworkAdapter;
    const typeDefaults = (effectiveConfig.typeDefaults ??= {});

    for (let i = 0; i < typeElements.length; i++) {
      const typeEl = typeElements[i] as HTMLElement;
      const name = typeEl.getAttribute('name')?.trim();
      if (!name) continue;

      const existing = typeDefaults[name];
      // Programmatic (or already-seeded) editor always wins.
      if (existing?.editor) continue;

      const editorTpl = typeEl.querySelector('tbw-grid-column-editor') as HTMLElement | null;
      const editorTarget = (editorTpl ?? typeEl) as HTMLElement;

      let editor: TypeDefault<T>['editor'] | undefined = adapter?.canHandle?.(editorTarget)
        ? (adapter.createEditor?.(editorTarget) as TypeDefault<T>['editor'] | undefined)
        : undefined;

      if (!editor && editorTpl) {
        const params = this.#readTypeParams(typeEl);
        const compiled = compileTemplate(editorTpl.innerHTML, { keepMarkupWhenEmpty: true });
        editor = ((ctx) =>
          compiled({
            row: ctx.row as T,
            value: ctx.value,
            field: ctx.field,
            column: ctx.column as ColumnInternal<T>,
            typeDefault: params,
          })) as TypeDefault<T>['editor'];
      }

      if (!editor) continue;

      typeDefaults[name] = { ...(existing ?? {}), editor };
    }
  }

  /**
   * Process columns to merge type-level editorParams with column-level and to
   * read editing-owned attributes from declarative `<tbw-grid-column>` markup.
   *
   * Column-level params take precedence over type-level. Editing-owned
   * attributes (`editable`, `<tbw-grid-column-editor>` template) are parsed
   * here from `col.__element` rather than in core, so the grid carries no
   * editing knowledge (issue #272).
   * @internal
   */
  override processColumns(columns: ColumnConfig<T>[]): ColumnConfig<T>[] {
    const internalGrid = this.#internalGrid;
    this.#seedTypeEditorsFromLightDom();
    const typeDefaults = (internalGrid as any).effectiveConfig?.typeDefaults;
    const adapter = internalGrid.__frameworkAdapter;
    const hasTypeDefaults = !!typeDefaults || !!adapter?.getTypeDefault;

    return columns.map((col) => {
      // Read editing-owned attributes from the originating light-DOM element.
      // Each column is seeded at most once: the attribute supplies the INITIAL
      // value only, so config and later runtime changes always win and are not
      // overridden by re-reading the attribute on subsequent passes (#272).
      const el = claimSeedElement(col, '__editingSeed', this.#seedOwner);
      if (el) {
        // `??=` lets a programmatic config value (including an explicit
        // `editable: false`) win over the attribute on this first pass.
        const editable = el.getAttribute('editable');
        if (editable != null) col.editable ??= editable !== 'false';
        (col as ColumnInternal<T>).__editorTemplate ??=
          el.querySelector<HTMLElement>('tbw-grid-column-editor') ?? undefined;
      }

      if (!col.type || !hasTypeDefaults) return col;

      // Get type-level editorParams
      let typeEditorParams: EditorParams | undefined;

      // Check grid-level typeDefaults first
      if (typeDefaults?.[col.type]?.editorParams) {
        typeEditorParams = typeDefaults[col.type].editorParams;
      }

      // Then check app-level (adapter) typeDefaults
      if (!typeEditorParams && adapter?.getTypeDefault) {
        const appDefault = adapter.getTypeDefault<T>(col.type, internalGrid._hostElement);
        if (appDefault?.editorParams) {
          typeEditorParams = appDefault.editorParams;
        }
      }

      // No type-level params to merge
      if (!typeEditorParams) return col;

      // Merge: type-level as base, column-level wins on conflicts
      return {
        ...col,
        editorParams: { ...typeEditorParams, ...col.editorParams },
      };
    });
  }

  /**
   * Stabilize the actively edited row across `rows` array replacements and
   * capture dirty tracking baselines.
   *
   * Runs LAST in the row pipeline (`hookPriority.processRows: 50`), so `rows`
   * is the final flattened model (sorted, filtered, tree/group-flattened).
   *
   * **Editing stability:** When the consumer reassigns `grid.rows` while
   * editing, the full pipeline (sort, filter, group) runs on the new data.
   * This hook finds the edited row in the new array by ID, swaps in the
   * in-progress row reference (`#activeEditRowRef`) so editors survive, and
   * moves the edit index there before the DOM is reconciled. Nested rows are
   * swapped earlier by HierarchyPlugin (`getRowSubstitutes`, #570).
   *
   * **Dirty tracking baselines:** When `dirtyTracking` is enabled, captures
   * a `structuredClone` snapshot of each SOURCE row on first appearance
   * (first-write-wins) — `sourceRows`, not `rows`, so rows hidden by a filter
   * or a collapsed parent still get one. This prevents Angular's feedback loop
   * from overwriting baselines.
   *
   * @internal Plugin API — part of the render pipeline
   */
  override processRows(rows: readonly T[]): T[] {
    // --- Dirty tracking: capture baselines (first-write-wins) ---
    this.#dirty.yieldIds(() => this.#liveRows(rows as T[]), true);
    if (this.#tracksDirty) this.#captureBaselines(this.sourceRows);

    // --- Editing stability: swap in the in-progress row ---
    if (this.#activeEditRow === -1 || this.#isGridMode) return rows as T[];

    const editRowId = this.#activeEditRowId;
    const editRowRef = this.#activeEditRowRef;

    // Without a stable row ID we cannot match across array replacements
    if (!editRowId || !editRowRef) return rows as T[];
    this.#dirty.copyIds.set(editRowRef as object, editRowId);

    // Find the edited row's new position by ID
    let newIndex = -1;
    for (let i = 0; i < rows.length; i++) {
      if (this.#safeGetRowId(rows[i]) === editRowId) {
        newIndex = i;
        break;
      }
    }

    // Not rendered (removed, filtered out, parent collapsed): `afterRender` closes
    // the editor — the single "row gone" verdict, scheduled after this render.
    if (newIndex === -1) return rows as T[];

    let result = rows as T[];
    if (rows[newIndex] !== editRowRef) {
      // Swap in the in-progress row data to preserve editor state
      result = [...rows] as T[];
      result[newIndex] = editRowRef;
    }

    // Move index-keyed state BEFORE reconciliation: rows.ts keeps the live editor
    // on the element at `_activeEditRows`, so a stale index misplaces it (#570).
    if (this.#activeEditRow !== newIndex) {
      this.#migrateEditRowIndex(this.#activeEditRow, newIndex);
    }

    return result;
  }

  /**
   * After render, reapply editors to cells in edit mode.
   * This handles virtualization - when a row scrolls back into view,
   * we need to re-inject the editor.
   * @internal
   */
  override afterRender(): void {
    const internalGrid = this.#internalGrid;

    // Custom rows (a plugin's `renderRow`) get no `afterRowRender`.
    if (this.#validation.hasAny) this.#syncInvalidRows();

    // --- Editing stability: verify active edit row index ---
    // processRows already moved the index against the final rows; this is the
    // safety net for paths that skip processRows, and the single place that
    // decides a row was removed (#570).
    if (this.#activeEditRow !== -1 && this.#activeEditRowRef && !this.#isGridMode) {
      if (internalGrid._rows[this.#activeEditRow] !== this.#activeEditRowRef) {
        const newIndex = (internalGrid._rows as T[]).indexOf(this.#activeEditRowRef);
        if (newIndex !== -1) {
          this.#migrateEditRowIndex(this.#activeEditRow, newIndex);
        } else {
          // Row no longer in rendered set (filtered out or deleted)
          setTimeout(() => this.cancelActiveRowEdit(), 0);
          return;
        }
      }
    }

    // Restore focus after exiting edit mode
    if (this.#pendingFocusRestore) {
      this.#pendingFocusRestore = false;
      this.#restoreCellFocus(internalGrid);
    }

    // Animate the row after render completes (so the row element exists)
    if (this.#pendingRowAnimation !== -1) {
      const rowIndex = this.#pendingRowAnimation;
      this.#pendingRowAnimation = -1;
      internalGrid.animateRow?.(rowIndex, 'change');
    }

    // Emit baselines-captured event when new baselines were captured this cycle.
    // Emitted post-render so consumers can safely read grid.rows, query the DOM,
    // or call getOriginalRow() in their handler.
    const capturedCount = this.#dirty.drainCapturedFlag();
    if (capturedCount != null) {
      this.emit<BaselinesCapturedDetail>('baselines-captured', {
        count: capturedCount,
      });
    }

    // In 'grid' mode, editors are injected via afterCellRender hook during render
    if (this.#isGridMode) {
      this.#pruneGridModeEditState();
      return;
    }

    if (this.#editingCells.size === 0) return;

    // Re-inject editors for any editing cells that are visible ("rowIndex:field" keys)
    for (const cellKey of this.#editingCells) {
      const sep = cellKey.indexOf(':');
      const rowIndex = parseInt(cellKey.slice(0, sep), 10);
      const field = cellKey.slice(sep + 1);
      const colIndex = indexOfColumn(internalGrid._visibleColumns, field);
      if (colIndex < 0) continue;

      const cellEl = this.#getCell(rowIndex, colIndex);
      if (!cellEl || cellEl.classList.contains('editing')) continue;

      // Cell is visible but not in editing mode - reinject editor
      const rowData = internalGrid._rows[rowIndex];
      if (rowData) {
        this.#injectEditor(rowData, rowIndex, internalGrid._visibleColumns[colIndex], colIndex, cellEl, true);
      }
    }
  }

  /**
   * Grid mode: drop the `"rowIndex:field"` editing state (value-change callbacks and `#editingCells`
   * entries) of editors no longer rendered — rows or columns virtualized away — so retention
   * follows the rendered window instead of every cell ever shown. Row mode keeps its keys: they
   * drive re-injection of the edit row (#640).
   */
  #pruneGridModeEditState(): void {
    const callbacks = this.#editorValueCallbacks;
    const cells = this.#editingCells;
    if (callbacks.size === 0 && cells.size === 0) return;
    const grid = this.#internalGrid;
    const virt = grid._virtualization;
    const start = virt?.enabled ? (virt.start ?? 0) : 0;
    const end = virt?.enabled ? (virt.end ?? grid._rows.length) : grid._rows.length;
    const fields = new Set(grid._visibleColumns.map((c) => c.field));
    const rendered = (key: string): boolean => {
      const sep = key.indexOf(':');
      const row = Number(key.slice(0, sep));
      return row >= start && row < end && fields.has(key.slice(sep + 1));
    };
    for (const byCell of [callbacks, cells]) {
      for (const key of byCell.keys()) if (!rendered(key)) byCell.delete(key);
    }
  }

  /**
   * Hook called after each cell is rendered.
   * In grid mode, injects editors into editable cells during render (no DOM queries needed).
   * @internal
   */
  override afterCellRender(context: AfterCellRenderContext): void {
    const { row, rowIndex, column, colIndex, cellElement } = context;

    const editable = this.#isCellEditable(column as ColumnConfig<T>, row as T);

    // Set aria-readonly on non-editable cells so screen readers can distinguish
    if (!editable) {
      cellElement.setAttribute('aria-readonly', 'true');
      // In grid mode, tear down stale editors on cells that are no longer editable
      // (e.g., after virtualization recycles a row element for different row data)
      if (this.#isGridMode && cellElement.classList.contains('editing')) {
        cellElement.classList.remove('editing');
        const value = readCellField(row, (column as ColumnConfig<T>).field);
        cellElement.textContent = value == null ? '' : String(value);
      }
    } else {
      cellElement.removeAttribute('aria-readonly');
    }

    // Row mode: a bulk-edited row gains cells when a column window moves (#640) — give them editors.
    // Matched by row identity: `#activeEditRow` lags after an insert/remove above it (#572).
    if (!this.#isGridMode) {
      if (editable && row === this.#activeEditRowRef && !this.#singleCellEdit) {
        this.#injectEditor(
          row as T,
          rowIndex,
          column as ColumnConfig<T>,
          colIndex,
          cellElement,
          true,
          context.rowElement,
        );
      }
      return;
    }

    // Skip non-editable cells
    if (!editable) return;

    // Skip if already has editor
    if (cellElement.classList.contains('editing')) return;

    // Inject editor (don't track in editingCells - we're always editing in grid mode)
    // Pass rowElement so incrementEditingCount works even when cell is in a DocumentFragment
    this.#injectEditor(row as T, rowIndex, column as ColumnConfig<T>, colIndex, cellElement, true, context.rowElement);
  }

  /**
   * Re-apply the invalid-cell markers, then the dirty-tracking CSS classes, to each rendered row.
   *
   * - `tbw-cell-dirty` on individual cells whose value differs from baseline
   *   (applied on cell-commit, visible during editing)
   * - `tbw-row-dirty` on the row element only after the row edit session is
   *   committed (edit-close without cancel)
   * - `tbw-row-new` when a row was inserted via `insertRow()` with no baseline
   *
   * The classes are only applied when `dirtyTracking: true`.
   *
   * @internal Plugin API
   */
  override afterRowRender(context: AfterRowRenderContext): void {
    if (this.#validation.hasAny) this.#syncInvalidCells(context.rowElement, this.#invalidKey(context.row as T));
    if (!this.#tracksDirty && !this.#dirty.displaced.size) return;
    const rowId = this.#trackedId(context.row as T);
    // Core sets this class by the row's own ID, which is not the tracked one while a row waits for its ID.
    if (this.#dirty.displaced.size) {
      context.rowElement.classList.toggle('changed', this.#dirty.changedRowIds.has(rowId as string));
    }
    if (!this.#tracksDirty || rowId == null) return;

    const { isNew, isCommittedDirty, hasBaseline } = this.#dirty.getRowDirtyState(rowId, context.row as T);

    const el = context.rowElement;

    // Row-level classes (tbw-row-dirty only after row-commit AND data differs)
    el.classList.toggle('tbw-row-dirty', isCommittedDirty);
    el.classList.toggle('tbw-row-new', isNew);

    // Cell-level classes (tbw-cell-dirty on individual cells with changed values)
    // Only run the per-cell loop when the row has a baseline — avoids
    // querySelectorAll on the hot path for rows without dirty tracking state.
    if (hasBaseline) {
      el.querySelectorAll('.cell[data-field]').forEach((cell) => {
        const field = cell.getAttribute('data-field');
        if (field) {
          cell.classList.toggle('tbw-cell-dirty', this.#dirty.isCellDirty(rowId, context.row as T, field));
        }
      });
    } else {
      // Clean up stale tbw-cell-dirty classes on recycled row elements
      // that previously displayed a dirty row but now show a pristine one.
      el.querySelectorAll('.tbw-cell-dirty').forEach((cell) => cell.classList.remove('tbw-cell-dirty'));
    }
  }

  /**
   * On scroll render, reapply editors to recycled cells.
   * @internal
   */
  override onScrollRender(): void {
    this.afterRender();
  }

  // #endregion

  // #region Public API

  /**
   * Get all rows that have been modified, including rows hidden by active filters.
   * Uses ID-based lookup for stability when rows are reordered.
   */
  get changedRows(): T[] {
    return this.#dirty.getChangedRows(this.#createSourceRowResolver());
  }

  /**
   * Get IDs of all modified rows.
   */
  get changedRowIds(): string[] {
    return this.#dirty.getChangedRowIds();
  }

  /**
   * Get the currently active edit row index, or -1 if not editing.
   */
  get activeEditRow(): number {
    return this.#activeEditRow;
  }

  /**
   * Get the currently active edit column index (into the rendered columns), or -1 if not editing.
   * Resolved from the edited field on every read: with column virtualization the index moves with
   * the window, and is -1 while the column is scrolled out of view (#640).
   */
  get activeEditCol(): number {
    const field = this.#activeEditField;
    return field === null ? -1 : indexOfColumn(this.#internalGrid._visibleColumns, field);
  }

  /**
   * Check if a specific row is currently being edited.
   */
  isRowEditing(rowIndex: number): boolean {
    return this.#activeEditRow === rowIndex;
  }

  /**
   * Check if a specific cell is currently being edited.
   * @param colIndex - Index into the rendered columns (`data-col`).
   */
  isCellEditing(rowIndex: number, colIndex: number): boolean {
    const field = this.#internalGrid._visibleColumns[colIndex]?.field;
    return field !== undefined && this.#editingCells.has(`${rowIndex}:${field}`);
  }

  /**
   * Check if a specific row has been modified.
   * @param rowIndex - Row index to check (will be converted to ID internally)
   */
  isRowChanged(rowIndex: number): boolean {
    const rowId = this.#trackedId(this.#internalGrid._rows[rowIndex] as T);
    return rowId ? this.#dirty.isRowChanged(rowId) : false;
  }

  /**
   * Check if a row with the given ID has been modified.
   * @param rowId - Row ID to check
   */
  isRowChangedById(rowId: string): boolean {
    return this.#dirty.isRowChanged(this.#keyOf(rowId));
  }

  // #region Dirty Tracking API (delegated to DirtyTrackingManager)

  /** Check if a row differs from its baseline. Requires `dirtyTracking: true`. */
  isDirty(rowId: string): boolean {
    if (!this.#tracksDirty) return false;
    const row = this.#sourceRow(rowId);
    const trackedId = row ? (this.#trackedId(row) as string) : rowId;
    return this.#dirty.newRowIds.has(trackedId) || (!!row && this.#dirty.isRowDirty(trackedId, row));
  }

  /** Inverse of `isDirty`. */
  isPristine(rowId: string): boolean {
    return !this.isDirty(rowId);
  }

  /**
   * The row tracked under this ID, including rows outside the current view. Falls back to the row that
   * had the ID until an edit in the view changed it: row events still carry that ID. Use the row's
   * `trackedId`, not `rowId`, for its tracking.
   */
  #sourceRow(rowId: string): T | undefined {
    const isTracked = (row: T) => this.#trackedId(row) === rowId;
    const row = (this.#dirty.displaced.get(rowId) ??
      this.#internalGrid._getRowEntry(rowId)?.row ??
      (rowId === this.#activeEditRowId
        ? this.#activeEditRowRef
        : this.#internalGrid._getSourceRowEntry(rowId)?.row)) as T;
    // The row in edit, by its ID from before: a hidden copy of it can still have that one.
    if (row && (isTracked(row) || row === this.#activeEditRowRef)) return row;
    for (const rows of this.#liveRows()) {
      const tracked = rows.find(isTracked);
      if (tracked) return tracked;
    }
    return this.#safeGetRowId(row) === rowId ? undefined : row;
  }

  /**
   * The ID to look up the tracking of `rowId` with. Row events carry the ID from before the edit, and
   * the view still finds the row by it.
   */
  #keyOf(rowId: string): string {
    return this.#trackedId(this.#sourceRow(rowId) as T) || rowId;
  }

  #createSourceRowResolver(): (rowId: string) => T | undefined {
    const internalGrid = this.#internalGrid;
    let hierarchyById: Map<string, T> | undefined;
    let hierarchyResolved = false;
    let sourceById: Map<string, T> | undefined;
    return (rowId) => {
      // The view may list a row under an ID it is not tracked under: a duplicate, or its previous one.
      const row = this.#dirty.displaced.get(rowId) ?? (internalGrid._getRowEntry(rowId)?.row as T | undefined);
      if (row && this.#trackedId(row) === rowId) return row;
      if (!hierarchyResolved) {
        hierarchyResolved = true;
        hierarchyById = this.#queryHierarchy({
          ids: [...this.#dirty.trackedIds()],
        });
      }
      if (hierarchyById) {
        // Another row can have the ID now, and a retained edit row is only in the view.
        const hit = hierarchyById.get(rowId);
        if (hit && this.#trackedId(hit) === rowId) return hit;
      }
      if (!sourceById) {
        // Bulk dirty operations must not rescan the rows for every hidden ID.
        sourceById = new Map();
        for (const rows of [...this.#liveRows()].reverse()) {
          for (const row of rows) {
            const id = this.#trackedId(row);
            if (id != null) sourceById.set(id, row);
          }
        }
      }
      // As in `#sourceRow`: a write through the parent row changed the ID.
      return sourceById.get(rowId) ?? (row && !this.#dirty.isTracked(this.#trackedId(row) as string) ? row : undefined);
    };
  }

  /** Whether any row in the grid is dirty. */
  get dirty(): boolean {
    if (!this.#tracksDirty) return false;
    return this.#dirty.hasAnyDirty(this.#createSourceRowResolver());
  }

  /** Whether all rows are pristine. */
  get pristine(): boolean {
    return !this.dirty;
  }

  /** Re-snapshot baseline from current data (call after a successful save). */
  markAsPristine(rowId: string): void {
    if (!this.#tracksDirty) return;
    const row = this.#sourceRow(rowId);
    if (!row) return;
    const trackedId = this.#trackedId(row) as string;
    this.#dirty.markPristine(trackedId, row, this.#activeEditRowId, this.#activeEditRowRef);
    // After mark-pristine, original === current — emit row as the canonical value.
    this.#emitDirtyChange(trackedId, row, 'pristine', row);
  }

  /** Mark a row as new (auto-called by `insertRow()` when dirty tracking is on). */
  markAsNew(rowId: string): void {
    if (!this.#tracksDirty) return;
    rowId = this.#keyOf(rowId);
    this.#dirty.markNew(rowId);
    this.#emitDirtyChange(rowId, this.#sourceRow(rowId), 'new');
  }

  /** Mark a row as dirty after an external mutation that bypassed the editing pipeline. */
  markAsDirty(rowId: string): void {
    if (!this.#tracksDirty) return;
    const row = this.#sourceRow(rowId);
    if (!row) return;
    const trackedId = this.#trackedId(row) as string;
    this.#dirty.markDirty(trackedId);
    this.#emitDirtyChange(trackedId, row, 'modified');
  }

  /** Mark all tracked rows as pristine (call after a batch save). */
  markAllPristine(): void {
    if (!this.#tracksDirty) return;
    this.#dirty.markAllPristine(this.#createSourceRowResolver(), this.#activeEditRowId, this.#activeEditRowRef);
  }

  /** Get a deep clone of the original (baseline) row data. Returns `undefined` for new rows. */
  getOriginalRow(rowId: string): T | undefined {
    if (!this.#tracksDirty) return undefined;
    return this.#dirty.getOriginalRow(this.#keyOf(rowId));
  }

  /** Lightweight check for whether a baseline exists (no cloning). */
  hasBaseline(rowId: string): boolean {
    if (!this.#tracksDirty) return false;
    return this.#dirty.hasBaseline(this.#keyOf(rowId));
  }

  /** Get all dirty rows with their original and current data. */
  getDirtyRows(): DirtyRowEntry<T>[] {
    if (!this.#tracksDirty) return [];
    return this.#dirty.getDirtyRows(this.#createSourceRowResolver());
  }

  /**
   * Get IDs of all dirty rows.
   */
  get dirtyRowIds(): string[] {
    if (!this.#tracksDirty) return [];
    return this.#dirty.getDirtyRowIds(this.#createSourceRowResolver());
  }

  /**
   * Revert a row to its baseline values (mutates the current row in-place).
   * Triggers a re-render.
   *
   * @param rowId - Row ID (from `getRowId`)
   */
  revertRow(rowId: string): void {
    if (!this.#tracksDirty) return;
    const row = this.#sourceRow(rowId);
    if (!row) return;
    this.#internalGrid.__sortEpoch = undefined;
    const trackedId = this.#trackedId(row) as string;
    const changed = this.#dirty.isRowDirty(trackedId, row);
    const rowIndex = this.#internalGrid._getRowEntry(rowId)?.index;
    if (this.#dirty.revertRow(trackedId, row)) {
      this.#follow(row, trackedId, true);
      this.#emitDirtyChange(this.#trackedId(row) ?? trackedId, row, 'reverted');
      this.emitPluginEvent('cell-edit-reverted', { rowId, rowIndex, row, scope: 'row', changed });
      this.#syncEditors(new Set([row]));
      this.requestRender();
    }
  }

  /**
   * Revert all dirty rows to their baseline values and re-render.
   */
  revertAll(): void {
    if (!this.#tracksDirty) return;
    const internalGrid = this.#internalGrid;
    internalGrid.__sortEpoch = undefined;
    const resolveRow = this.#createSourceRowResolver();
    const resolvedBaselineRoots: { id: string; baseline: T; current: T }[] = [];
    for (const [rowId, baseline] of this.#dirty.baselines) {
      const current = resolveRow(rowId);
      if (current) resolvedBaselineRoots.push({ id: rowId, baseline, current });
    }
    const nestedRowIds = this.#queryRows<Set<string>>('rows:resolve-revert-covered-row-ids', {
      roots: resolvedBaselineRoots,
    });
    if (this.#activeEditRowId) nestedRowIds?.delete(this.#activeEditRowId);
    // UndoRedo reconciles against the exact restored objects: the view may still show
    // replaced nested rows, while a retained edit row may differ from its source row.
    // `rows` holds every row with a baseline; Filtering needs the ones whose values change (#1054).
    const changed: T[] = [];
    // Without the view: it still has nested rows that their restored parent replaced.
    const rows = this.#dirty.revertAll(resolveRow, nestedRowIds, changed, () => this.#liveRows([]));
    this.emitPluginEvent('cell-edit-reverted', { scope: 'all', rows, changed });
    this.#syncEditors(new Set(rows.values()));
    this.requestRender();
  }

  /** Push the values of reverted rows into their open editors, whose next blur would otherwise undo the revert. */
  #syncEditors(rows: Set<T>): void {
    for (const [key, push] of this.#editorValueCallbacks) {
      const row = this.#internalGrid._rows[parseInt(key)];
      if (rows.has(row)) push(readCellField(row, key.slice(key.indexOf(':') + 1)));
    }
  }

  // #endregion

  // #region Cell Validation (delegated to CellValidationManager)

  /**
   * Mark a cell as invalid with an optional validation message.
   * Invalid cells are marked with a `data-invalid` attribute for styling.
   *
   * @param rowId - The row ID (from getRowId)
   * @param field - The field name
   * @param message - Optional validation message (for tooltips or display)
   *
   * @example
   * ```typescript
   * // In cell-commit handler:
   * grid.on('cell-commit', (detail, e) => {
   *   if (detail.field === 'email' && !isValidEmail(detail.value)) {
   *     detail.setInvalid('Invalid email format');
   *   }
   * });
   *
   * // Or programmatically:
   * editingPlugin.setInvalid('row-123', 'email', 'Invalid email format');
   * ```
   */
  setInvalid(rowId: string, field: string, message = ''): void {
    this.#validation.setInvalid(rowId, field, message);
  }

  /** Clear the invalid state for a specific cell. */
  clearInvalid(rowId: string, field: string): void {
    if (this.isCellInvalid(rowId, field)) this.#validation.clearInvalid(rowId, field);
  }

  /** Clear all invalid cells for a specific row. */
  clearRowInvalid(rowId: string): void {
    this.#validation.clearRowInvalid(rowId);
  }

  /** Clear all invalid cell states across all rows. */
  clearAllInvalid(): void {
    this.#validation.clearAllInvalid();
  }

  /** Check if a specific cell is marked as invalid. */
  isCellInvalid(rowId: string, field: string): boolean {
    return this.#validation.isCellInvalid(rowId, field);
  }

  /** Get the validation message for an invalid cell. */
  getInvalidMessage(rowId: string, field: string): string | undefined {
    return this.#validation.getInvalidMessage(rowId, field);
  }

  /** Check if a row has any invalid cells. */
  hasInvalidCells(rowId: string): boolean {
    return this.#validation.hasInvalidCells(rowId);
  }

  /** Get all invalid fields for a row. */
  getInvalidFields(rowId: string): Map<string, string> {
    return this.#validation.getInvalidFields(rowId);
  }

  // #endregion

  /**
   * Reset all change tracking.
   * @param silent - If true, suppresses the `changed-rows-reset` event
   * @fires changed-rows-reset - Emitted when tracking is reset (unless silent)
   */
  resetChangedRows(silent?: boolean): void {
    const rows = this.changedRows;
    const ids = this.changedRowIds;
    this.#dirty.clearChanged();
    this.#syncGridEditState();

    if (!silent) {
      this.emit<ChangedRowsResetDetail<T>>('changed-rows-reset', { rows, ids });
    }

    // Clear visual indicators
    const internalGrid = this.#internalGrid;
    internalGrid._rowPool?.forEach((r) => r.classList.remove('changed'));
  }

  /**
   * Programmatically begin editing a cell.
   * @param rowIndex - Index of the row to edit
   * @param field - Field name of the column to edit
   * @fires cell-commit - Emitted when the cell value is committed (on blur or Enter)
   */
  beginCellEdit(rowIndex: number, field: string): void {
    const internalGrid = this.#internalGrid;
    let colIndex = indexOfColumn(internalGrid._visibleColumns, field);
    // Outside a column window (#640): scroll it in (and focus it — its editor takes focus anyway).
    if (colIndex === -1 && internalGrid._columns?.some((c) => c.field === field && !c.hidden)) {
      colIndex = this.#focusColumn(field);
    }
    if (colIndex === -1) return;

    const column = internalGrid._visibleColumns[colIndex];
    const rowData = internalGrid._rows[rowIndex];
    if (!column || !rowData || !this.#isCellEditable(column as ColumnConfig<T>, rowData as T)) return;

    const cellEl = this.#getCell(rowIndex, colIndex);
    if (!cellEl) return;

    this.#singleCellEdit = true;
    this.#beginCellEdit(rowIndex, colIndex, cellEl);
  }

  /**
   * Programmatically begin editing all editable cells in a row.
   * @param rowIndex - Index of the row to edit
   * @fires cell-commit - Emitted for each cell value that is committed
   * @fires row-commit - Emitted when focus leaves the row
   */
  beginBulkEdit(rowIndex: number): void {
    const internalGrid = this.#internalGrid;
    const editOn = this.config.editOn ?? internalGrid.effectiveConfig?.editOn;
    if (editOn === false) return;

    const hasEditableColumn = this.#hasEditableColumns();
    if (!hasEditableColumn) return;

    const rowEl = this.#rowElement(rowIndex);
    if (!rowEl) return;

    // Row-level gate
    const rowData = internalGrid._rows[rowIndex];
    if (!this.#isRowEditable(rowData as T | undefined)) return;

    // Bulk edit clears single-cell mode
    this.#singleCellEdit = false;

    // Start row edit
    this.#startRowEdit(rowIndex, rowData);

    // Enter edit mode on all editable cells
    [...rowEl.children].forEach((cell, i) => {
      const col = internalGrid._visibleColumns[i];
      if (col && this.#isCellEditable(col as ColumnConfig<T>, rowData as T)) {
        const cellEl = cell as HTMLElement;
        if (!cellEl.classList.contains('editing')) {
          this.#injectEditor(rowData, rowIndex, col, i, cellEl, true);
        }
      }
    });

    // Focus the first editable cell
    setTimeout(() => {
      let targetCell = rowEl.querySelector(`.cell[data-col="${internalGrid._focusCol}"]`);
      if (!targetCell?.classList.contains('editing')) {
        targetCell = rowEl.querySelector('.cell.editing');
      }
      if (targetCell?.classList.contains('editing')) {
        const editor = findEditorControl(targetCell);
        try {
          editor?.focus({ preventScroll: true });
        } catch {
          /* empty */
        }
      }
    }, 0);
  }

  /**
   * Commit the currently active row edit.
   * @fires row-commit - Emitted after the row edit is committed
   */
  commitActiveRowEdit(): void {
    if (this.#activeEditRow !== -1) {
      this.#exitRowEdit(this.#activeEditRow, false);
    }
  }

  /**
   * Cancel the currently active row edit.
   */
  cancelActiveRowEdit(): void {
    if (this.#activeEditRow !== -1) {
      this.#exitRowEdit(this.#activeEditRow, true);
    }
  }

  // #endregion

  // #region Internal Methods

  // --- Small private helpers (centralised to keep call sites uniform) ---

  /**
   * Safely resolve a row's ID via the configured `getRowId`. Returns
   * `undefined` when no ID can be derived (no `getRowId` callback, or it
   * threw — e.g. row has no key).
   */
  #safeGetRowId(row: T | undefined | null): string | undefined {
    if (!row) return undefined;
    try {
      return this.#internalGrid.getRowId?.(row);
    } catch {
      return undefined;
    }
  }

  /**
   * Resolve a rendered cell element by row + column index. Returns `null`
   * when the row is not currently rendered or the cell is missing.
   */
  #getCell(rowIndex: number, colIndex: number): HTMLElement | null {
    const rowEl = this.#rowElement(rowIndex);
    return (rowEl?.querySelector(`.cell[data-col="${colIndex}"]`) as HTMLElement | null) ?? null;
  }

  /**
   * Row-level editability gate. Returns `false` only when
   * `gridConfig.rowEditable` is configured AND vetoes the row. Rows without
   * data return `true` (defer to the column-level check).
   */
  #isRowEditable(rowData: T | undefined): boolean {
    return !rowData || this.#internalGrid.effectiveConfig?.rowEditable?.(rowData) !== false;
  }

  /**
   * Emit a `dirty-change` event with the canonical `{ rowId, row, original, type }`
   * shape. Centralises baseline lookup so every emit site uses the same
   * source of truth. A `'new'` row has no original.
   */
  #emitDirtyChange(rowId: string, row: T | undefined, type: DirtyChangeDetail<T>['type'], original?: T): void {
    this.emit<DirtyChangeDetail<T>>('dirty-change', {
      rowId,
      row: row as T,
      original: type === 'new' ? undefined : (original ?? this.#dirty.getOriginalRow(rowId)),
      type,
    });
  }

  /**
   * Grid-mode "Escape → navigation mode" transition: revert the cell from
   * the focus snapshot, blur the active editor, return focus to the grid,
   * and flip the navigation/lock flags. Used by the capture-phase Escape
   * handler (both deferred and sync branches) and the bubble-phase Escape
   * handler in `onKeyDown`.
   */
  #enterGridModeNavigation(): void {
    this.#revertGridModeCellEdit();
    const activeEl = document.activeElement as HTMLElement | null;
    if (activeEl && this.#host.contains(activeEl)) {
      activeEl.blur();
      this.#host.focus();
    }
    this.#gridModeInputFocused = false;
    this.#gridModeEditLocked = true;
  }

  /** The ID the row's invalid entries are keyed by: its own, or its last one while it has none. */
  #invalidKey(row: T): string | undefined {
    return this.#safeGetRowId(row) ?? this.#validation.rememberedId(row as object);
  }

  /**
   * Write a field in place; the row's invalid entries and change tracking follow a write that
   * changes its ID (`sync` with a baseline re-keys the tracking itself, after re-baselining).
   */
  #writeField(row: T, field: string, value: unknown, sync?: boolean): void {
    const { hasAny } = this.#validation;
    const previousId = hasAny ? this.#invalidKey(row) : undefined;
    const trackedId = sync ? undefined : this.#trackedId(row);
    writeCellField(row, field, value);
    invalidateAccessorCache(row as object);
    if (hasAny) this.#followRowId(row, previousId);
    this.#follow(row, trackedId);
  }

  /** Move the row's change tracking from `trackedId` to its current ID, once that is free. */
  #follow(row: T, trackedId: string | undefined, owned?: boolean): void {
    if (trackedId != null) {
      this.#dirty.follow(row, trackedId, this.#liveRows, owned);
    }
  }

  /**
   * The view, the edit row it may retain, and each source of rows, including rows the view hides.
   * With a hierarchy: also the rows nested in them. Leave the view out (`[]`) when it still has rows
   * that were just replaced.
   */
  readonly #liveRows = (view = this.rows as T[]): readonly (readonly T[])[] =>
    [
      view,
      this.#activeEditRowRef ? [this.#activeEditRowRef] : [],
      ...['grouping:get-loaded-rows', 'datasource:loaded-roots'].map((type) => this.#queryRows<T[]>(type, {}) ?? []),
      this.sourceRows as T[],
    ].map((roots, at) => {
      const rows = this.#queryHierarchy<T[]>({ all: true, roots }) ?? roots;
      if (at || !this.#activeEditRowRef || rows === roots) return rows;
      // The view shows the retained edit row in place of its copy, which its parent has.
      const shown = new Set(roots);
      const ids = new Set([this.#activeEditRowId, ...roots.map((row) => this.#trackedId(row))]);
      return rows.filter((row) => shown.has(row) || !ids.has(this.#trackedId(row)));
    });

  /**
   * Rows were added: they own their ID, even if a row that waits for another one is tracked under it.
   * @param view - The current view if rows were replaced
   */
  #yieldIds(view?: T[]): void {
    if (this.#dirty.yieldIds(() => this.#liveRows(view), !!view)) {
      this.#internalGrid.refreshVirtualWindow(true); // the added row was rendered as changed
    }
  }

  /** Move the row's invalid entries from `previousId` to its current ID, if it has one. */
  #followRowId(row: T, previousId: string | undefined): void {
    const id = this.#safeGetRowId(row);
    if (id != null && id !== previousId) {
      this.#validation.moveRow(previousId as string, id);
    }
    this.#validation.rememberId(row as object, (id ?? previousId) as string);
  }

  /**
   * Restore a row to its snapshot values and clear all per-row dirty
   * bookkeeping. Called both from the explicit-revert path and from the
   * `row-commit` cancellation path in `#exitRowEdit`.
   */
  #revertRowFromSnapshot(rowId: string | undefined, current: T, snapshot: T | undefined, rowIndex?: number): void {
    if (!snapshot) return;
    this.#internalGrid.__sortEpoch = undefined;
    // The session may have changed the ID, and the entries with it.
    this.clearRowInvalid(this.#invalidKey(current) as string);
    this.clearRowInvalid(rowId as string);
    const changed = hasRowChanged(snapshot, current);
    const trackedId = this.#trackedId(current);
    const isHolder = this.#sourceRow(trackedId as string) === current;
    restoreRowSnapshot(current, snapshot);
    invalidateAccessorCache(current as object);
    // Unless a copy of the row, with what was typed, replaced it: the tracking is the copy's now.
    if (isHolder) this.#follow(current, trackedId);
    this.#dirty.unmark(this.#trackedId(current) as string);
    this.emitPluginEvent('cell-edit-reverted', { rowId, rowIndex, row: current, scope: 'session', changed });
  }

  /** Project the invalid state onto the rendered rows: all of them, or those that `rowId` may concern. */
  #syncInvalidRows(rowId?: string): void {
    const { _rowPool, _virtualization } = this.#internalGrid;
    // Nothing invalid left: sweep every row, because `getRowId` or the row's ID may have changed
    // since the marker was written.
    const all = rowId == null || !this.#validation.hasAny;
    // Print parks the edit row outside the pool.
    _rowPool.concat(_virtualization.parkedRow ?? []).forEach((el) => {
      const key = this.#invalidKey(el.__rowDataRef as T);
      if (all || key == null || key === rowId) this.#syncInvalidCells(el, key);
    });
  }

  /**
   * Project the invalid state of row `rowId` onto the cells of the element rendering it.
   *
   * Runs per rendered row (not in `afterCellRender`, which core skips for external views and cells
   * holding an editor): pooled cells are re-bound to other rows, so the markers must follow the
   * row, not the element (#757).
   */
  #syncInvalidCells(rowEl: HTMLElement, rowId: string | undefined): void {
    const marks = this.#invalidMarks;
    // Descendants, not children: a custom row may wrap its cells.
    rowEl.querySelectorAll<HTMLElement>('.cell').forEach((cell) => {
      const shown = marks.get(cell);
      // A missing ID or field matches no entry.
      const message = this.#validation.getInvalidMessage(rowId as string, cell.dataset.field as string);
      // Already right (a renderer may have replaced the title). The ownership check, for a nested grid's
      // cells, is left for the few that get past this.
      if (shown === message && (!message || cell.title === message)) return;
      if (!this.isOwnTarget(cell)) return;
      // Only drop a title written here: a renderer may already have set its own for the new row.
      if (shown !== message && cell.title === shown) cell.removeAttribute('title');
      if (message == null) {
        marks.delete(cell);
        delete cell.dataset.invalid;
        cell.removeAttribute('aria-invalid');
        return;
      }
      marks.set(cell, message);
      cell.dataset.invalid = 'true';
      // `data-invalid` is styling only; `aria-invalid` is what actually reaches a
      // screen reader (SC 3.3.1 Error Identification).
      cell.setAttribute('aria-invalid', 'true');
      if (message) {
        cell.title = message;
        // Hand the title over: core would otherwise reclaim it as its own
        // truncation tooltip on the next hover and overwrite the message.
        cell.removeAttribute(GridDataAttrs.TRUNCATED);
      }
    });
  }

  /**
   * Row index an injected editor's callbacks act on. Grid mode: the index captured
   * at injection. Row mode: the active edit row — the only row with live editors,
   * whose index moves while its editors survive (#572).
   */
  #editorRow(capturedIndex: number): number {
    return this.#isGridMode ? capturedIndex : this.#activeEditRow;
  }

  /**
   * Migrate all index-keyed editing state when the active edit row moves to
   * a different position in `_rows` (e.g. after sort, filter, or new data push).
   *
   * Updates: `#activeEditRow`, `#editingCells`, `#rowEditSnapshots`,
   * `#editorValueCallbacks`, and syncs `_activeEditRows` on the grid. The focus
   * cursor follows the live editor in core `rows.ts#relocateEditRow` (#572).
   */
  #migrateEditRowIndex(oldIndex: number, newIndex: number): void {
    this.#activeEditRow = newIndex;

    // Migrate #editingCells keys ("rowIndex:field")
    const prefix = `${oldIndex}:`;
    for (const key of [...this.#editingCells]) {
      if (key.startsWith(prefix)) {
        this.#editingCells.delete(key);
        this.#editingCells.add(`${newIndex}:${key.substring(prefix.length)}`);
      }
    }

    // Migrate #rowEditSnapshots key
    const snapshot = this.#rowEditSnapshots.get(oldIndex);
    if (snapshot !== undefined) {
      this.#rowEditSnapshots.delete(oldIndex);
      this.#rowEditSnapshots.set(newIndex, snapshot);
    }

    // Migrate #editorValueCallbacks keys ("rowIndex:field")
    for (const [key, cb] of [...this.#editorValueCallbacks]) {
      if (key.startsWith(prefix)) {
        this.#editorValueCallbacks.delete(key);
        this.#editorValueCallbacks.set(`${newIndex}:${key.substring(prefix.length)}`, cb);
      }
    }

    // Sync the grid's rendering state so rows.ts checks the correct index
    this.#syncGridEditState();
  }

  /**
   * Begin editing a single cell.
   */
  #beginCellEdit(rowIndex: number, colIndex: number, cellEl: HTMLElement): void {
    const internalGrid = this.#internalGrid;
    const rowData = internalGrid._rows[rowIndex];
    const column = internalGrid._visibleColumns[colIndex];

    if (!rowData || !column || !this.#isCellEditable(column as ColumnConfig<T>, rowData as T)) return;
    if (cellEl.classList.contains('editing')) return;

    // Start row edit if not already
    if (this.#activeEditRow !== rowIndex) {
      this.#startRowEdit(rowIndex, rowData);
    }

    this.#activeEditField = column.field;
    this.#injectEditor(rowData, rowIndex, column, colIndex, cellEl, false);
  }

  /**
   * Revert the focused cell's value from the snapshot taken when the editor
   * first received focus, then emit a `cell-cancel` event so framework
   * adapters (e.g., GridFormArray) can revert their FormControls.
   *
   * Called by the grid-mode Escape handlers (both capture and bubble phase).
   */
  #revertGridModeCellEdit(): void {
    const snapshot = this.#gridModeCellSnapshot;
    if (!snapshot) return;

    const internalGrid = this.#internalGrid;
    const rowData = internalGrid._rows?.[snapshot.rowIndex];
    if (rowData) {
      internalGrid.__sortEpoch = undefined;
      const changed = !Object.is(readCellField(rowData, snapshot.field), snapshot.value);
      this.#writeField(rowData as T, snapshot.field, snapshot.value);
      this.emitPluginEvent('cell-edit-reverted', {
        rowId: this.#safeGetRowId(rowData as T),
        rowIndex: snapshot.rowIndex,
        row: rowData,
        field: snapshot.field,
        scope: 'grid-cell',
        changed,
      });
    }

    // Push the reverted value to the editor's input element so that the
    // subsequent blur-commit (triggered by activeEl.blur()) reads the
    // reverted value instead of the user's typed text. This makes the
    // blur-commit a no-op (oldValue === newValue) and prevents it from
    // overwriting the revert.
    this.#editorValueCallbacks.get(`${snapshot.rowIndex}:${snapshot.field}`)?.(snapshot.value);

    // Notify framework adapters to revert FormControls. colIndex is resolved now: a column window
    // move since the snapshot re-indexes the rendered columns (#640).
    this.emit<CellCancelDetail>('cell-cancel', {
      rowIndex: snapshot.rowIndex,
      colIndex: indexOfColumn(internalGrid._visibleColumns, snapshot.field),
      field: snapshot.field,
      previousValue: snapshot.value,
    });

    // After reverting, clean up changedRowIds so the built-in `.changed` class
    // toggle in rows.ts doesn't fight with consumer's rowClass callback.
    // changedRowIds.add() is unconditional during commit, so cleanup must also
    // be unconditional — otherwise the Set retains stale IDs when dirtyTracking
    // is disabled and the built-in toggle re-adds `.changed` on every render.
    if (rowData) {
      const rowId = this.#trackedId(rowData as T);
      if (rowId) {
        if (this.#tracksDirty) {
          // With dirty tracking, only remove if the row has no other dirty cells
          if (!this.#dirty.isRowDirty(rowId, rowData as T)) {
            this.#dirty.changedRowIds.delete(rowId);
            this.#emitDirtyChange(rowId, rowData as T, 'reverted');
          }
        } else {
          // Without dirty tracking there's no baseline to compare, so always
          // remove — the consumer manages their own change state via rowClass.
          this.#dirty.changedRowIds.delete(rowId);
        }
      }
    }

    // Always re-render after revert so rowClass callbacks re-evaluate
    // (e.g., consumer may toggle a 'changed' class based on local state
    // updated in response to the cell-cancel event above).
    this.requestRender();

    this.#gridModeCellSnapshot = null;
  }

  /**
   * Focus the editor input in the currently focused cell (grid mode only).
   * Used when pressing Enter to enter edit mode from navigation mode.
   */
  #focusCurrentCellEditor(): void {
    const internalGrid = this.#internalGrid;
    const focusRow = internalGrid._focusRow;
    const focusCol = internalGrid._focusCol;

    if (focusRow < 0 || focusCol < 0) return;

    const cellEl = this.#getCell(focusRow, focusCol);

    if (cellEl?.classList.contains('editing')) {
      const editor = findEditorControl(cellEl);
      if (editor) {
        this.#gridModeEditLocked = false; // Unlock edit mode - user pressed Enter
        editor.focus();
        this.#gridModeInputFocused = true;
        // Select all text in text inputs for quick replacement
        if (editor instanceof HTMLInputElement && (editor.type === 'text' || editor.type === 'number')) {
          editor.select();
        }
      }
    }
  }

  /** Focus the open editor of `cellEl`, if it has one. */
  #focusCellEditor(cellEl: HTMLElement | null): void {
    if (cellEl?.classList.contains('editing')) {
      findEditorControl(cellEl)?.focus({ preventScroll: true });
    }
  }

  /**
   * Handle Tab/Shift+Tab navigation while editing.
   * Moves to next/previous editable cell, staying in edit mode.
   * Wraps to the nearest row with an editable cell when reaching row boundaries.
   * Returns `false` at a boundary (nothing editable left in that direction); row mode then
   * commits and closes the row edit so the key can move focus on.
   */
  #handleTabNavigation(forward: boolean): boolean {
    const internalGrid = this.#internalGrid;
    const rows = internalGrid._rows;
    // In grid mode, use focusRow since there's no active edit row
    const currentRow = this.#isGridMode ? internalGrid._focusRow : this.#activeEditRow;
    const currentRowData = rows[currentRow] as T;

    // Editable columns of the CURRENT row, over every visible column: column virtualization renders
    // only a window, and Tab must continue past its edge (#640). Columns, not fields: a shared
    // field must not trap Tab on its first column.
    const editableCols = this.#editableColumns(currentRowData);
    if (editableCols.length === 0) {
      if (!this.#isGridMode && currentRow >= 0) this.#exitRowEdit(currentRow, false);
      return false;
    }

    const focused = internalGrid._visibleColumns[internalGrid._focusCol];
    const currentIdx = focused ? indexOfColumn(editableCols, focused) : -1;
    const nextIdx = currentIdx + (forward ? 1 : -1);

    // Can move within same row?
    if (nextIdx >= 0 && nextIdx < editableCols.length) {
      const colIndex = this.#focusColumn(editableCols[nextIdx]);
      const cellEl = colIndex >= 0 ? this.#getCell(currentRow, colIndex) : null;
      this.#focusCellEditor(cellEl);
      ensureCellVisible(internalGrid, { forceHorizontalScroll: true });
      return true;
    }

    // Nearest row in the Tab direction with an editable cell — rows without one are skipped.
    const step = forward ? 1 : -1;
    let nextRow = currentRow + step;
    let nextEditableCols: ColumnConfig<T>[] = [];
    for (; nextRow >= 0 && nextRow < rows.length; nextRow += step) {
      nextEditableCols = this.#editableColumns(rows[nextRow] as T);
      if (nextEditableCols.length > 0) break;
    }
    if (nextEditableCols.length > 0) {
      const target = forward ? nextEditableCols[0] : nextEditableCols[nextEditableCols.length - 1];

      // In grid mode, just move focus (all rows are always editable)
      if (this.#isGridMode) {
        internalGrid._focusRow = nextRow;
        this.#focusColumn(target);
        ensureCellVisible(internalGrid, { forceHorizontalScroll: true });
        // Focus the editor in the new cell after render
        this.requestAfterRender();
        setTimeout(() => {
          const cellEl = this.#getCell(nextRow, internalGrid._focusCol);
          this.#focusCellEditor(cellEl);
        }, 0);
      } else {
        // In row mode, commit current row and enter next row
        this.#exitRowEdit(currentRow, false);
        internalGrid._focusRow = nextRow;
        this.#focusColumn(target);
        this.beginBulkEdit(nextRow);
        ensureCellVisible(internalGrid, { forceHorizontalScroll: true });
      }
      return true;
    }
    // At a boundary, allow the browser to move focus out of the grid.
    if (!this.#isGridMode) this.#exitRowEdit(currentRow, false);
    return false;
  }

  /** Visible columns (all of them, not just a column window) editable for `rowData`. */
  #editableColumns(rowData: T | undefined): ColumnConfig<T>[] {
    if (!rowData) return [];
    const internalGrid = this.#internalGrid;
    const columns = (internalGrid._columns ?? internalGrid._visibleColumns) as ColumnConfig<T>[];
    return columns.filter((c) => !c.hidden && this.#isCellEditable(c, rowData));
  }

  /**
   * Focus `column` (object, or field), scrolling it into a column window first (#640). Returns its
   * rendered index, or -1 when it could not be rendered.
   */
  #focusColumn(column: string | ColumnConfig<T>): number {
    const internalGrid = this.#internalGrid;
    if (internalGrid._focusColumn) internalGrid._focusColumn(column);
    else {
      const index = indexOfColumn(internalGrid._visibleColumns, column);
      if (index >= 0) internalGrid._focusCol = index;
    }
    const focused = internalGrid._visibleColumns[internalGrid._focusCol];
    return focused && indexOfColumn([focused], column) === 0 ? internalGrid._focusCol : -1;
  }

  /**
   * Sync the internal grid state with the plugin's editing state.
   */
  #syncGridEditState(): void {
    const internalGrid = this.#internalGrid;
    internalGrid._activeEditRows = this.#activeEditRow;
    internalGrid._rowEditSnapshots = this.#rowEditSnapshots;
  }

  /**
   * Dotted (nested) column fields — writes to them mutate shared containers in
   * place, so row snapshots must clone those containers (#758).
   */
  #nestedFields(): string[] {
    const columns = (this.#internalGrid._columns as ColumnConfig<T>[] | undefined) ?? [];
    const fields: string[] = [];
    for (const column of columns) {
      if (column.field && column.field.indexOf('.') !== -1) fields.push(column.field);
    }
    return fields;
  }

  /**
   * Snapshot original row data and mark as editing.
   */
  #startRowEdit(rowIndex: number, rowData: T): void {
    if (this.#activeEditRow !== rowIndex) {
      // Commit the previous row before starting a new one
      if (this.#activeEditRow !== -1) {
        this.#exitRowEdit(this.#activeEditRow, false);
      }
      this.#rowEditSnapshots.set(rowIndex, createRowSnapshot(rowData, this.#nestedFields()));
      this.#activeEditRow = rowIndex;
      this.#activeEditRowRef = rowData;

      // Store stable row ID for resilience against _rows replacement during editing
      this.#activeEditRowId = this.#safeGetRowId(rowData);
      // Reopened before the rows were processed: a copy in the source still has the earlier ID.
      const { copyIds } = this.#dirty;
      if (!copyIds.has(rowData as object)) copyIds.set(rowData as object, this.#activeEditRowId);

      this.#syncGridEditState();

      // Broadcast edit-open so consumers (DOM listeners) AND other plugins
      // (notably SelectionPlugin via the plugin event bus) stay in sync with
      // the row currently being edited. Issue #284.
      // Row mode only — in grid mode every row is perpetually editable.
      if (!this.#isGridMode) {
        this.broadcast<EditOpenDetail<T>>('edit-open', {
          rowIndex,
          rowId: this.#activeEditRowId ?? '',
          row: rowData,
        });
        announce(this.#host, getA11yMessage(this.#host, 'editingStarted', rowIndex));
      }
    }
  }

  /**
   * Exit editing for a row.
   */
  #exitRowEdit(rowIndex: number, revert: boolean): void {
    if (this.#activeEditRow !== rowIndex) return;

    const internalGrid = this.#internalGrid;
    const snapshot = this.#rowEditSnapshots.get(rowIndex);
    const rowEl = this.#rowElement(rowIndex);
    const { rowId, current } = this.#resolveEditedRow(rowIndex);

    // Collect and commit values from active editors before re-rendering
    if (!revert && rowEl && current) {
      this.#commitActiveEditors(rowEl, rowIndex, current);
    }

    // Flush managed editors (framework adapters) before clearing state.
    // At this point the commit() callback is still active, so editors can
    // synchronously commit their pending values in response to this event.
    if (!revert && !this.#isGridMode && current) {
      this.emit<BeforeEditCloseDetail<T>>('before-edit-close', {
        rowIndex,
        rowId: rowId ?? '',
        row: current,
      });
    }

    // Revert if requested
    if (revert && current) {
      this.#revertRowFromSnapshot(rowId, current, snapshot, rowIndex);
    } else if (!revert && current) {
      this.#finalizeRowCommit(rowIndex, rowId, current, snapshot);
    }

    this.#clearRowEditState(rowIndex);

    // Mark that focus should be restored after the upcoming render completes.
    // This must be set BEFORE refreshVirtualWindow because it calls afterRender()
    // synchronously, which reads this flag.
    this.#pendingFocusRestore = true;

    // Re-render the row to remove editors
    if (rowEl) {
      this.#teardownRowEditors(rowEl, internalGrid);
    } else {
      // Row not visible - restore focus immediately (no render will happen)
      this.#restoreCellFocus(internalGrid);
      this.#pendingFocusRestore = false;
    }

    // Broadcast edit-close (row mode only, fires for both commit and revert)
    // so consumers AND other plugins receive it. Issue #284.
    if (!this.#isGridMode && current) {
      this.broadcast<EditCloseDetail<T>>('edit-close', {
        rowIndex,
        rowId: rowId ?? '',
        row: current,
        reverted: revert,
      });
      if (!revert) {
        announce(this.#host, getA11yMessage(this.#host, 'editingCommitted', rowIndex));
      }
    }
  }

  /**
   * Resolve the row being edited using the stored row ID.
   *
   * The `_rows` array may have been replaced (e.g. Angular pushing new rows via
   * directive effect) since editing started, so `_rows[rowIndex]` could point to
   * a completely different row — the ID map is always up to date. Without an ID
   * we fall back to the row reference stored at edit-open (`#activeEditRowRef`),
   * which is safer than the possibly-stale `_rows[rowIndex]`.
   */
  #resolveEditedRow(rowIndex: number): { rowId: string | undefined; current: T | undefined } {
    const internalGrid = this.#internalGrid;
    let rowId = this.#activeEditRowId;
    const entry = rowId ? internalGrid._getRowEntry(rowId) : undefined;
    const current = entry?.row ?? this.#activeEditRowRef ?? internalGrid._rows[rowIndex];

    if (!rowId && current) {
      rowId = this.#safeGetRowId(current);
    }
    return { rowId, current };
  }

  /**
   * Read pending values out of every native editor in the row and commit the
   * ones that actually changed.
   */
  #commitActiveEditors(rowEl: HTMLElement, rowIndex: number, current: T): void {
    const internalGrid = this.#internalGrid;
    rowEl.querySelectorAll('.cell.editing').forEach((cell) => {
      const colIndex = Number((cell as HTMLElement).getAttribute('data-col'));
      if (isNaN(colIndex)) return;
      const col = internalGrid._visibleColumns[colIndex];
      if (!col) return;

      // Skip cells with externally-managed editors (framework adapters like Angular/React/Vue).
      // These editors handle their own commits via the commit() callback - we should NOT
      // try to read values from their DOM inputs (which may contain formatted display values).
      if ((cell as HTMLElement).hasAttribute('data-editor-managed')) return;

      const input = cell.querySelector('input,textarea,select') as
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
      if (!input) return;

      const field = col.field;
      const originalValue = readCellField(current, field) as T[keyof T];
      const val = getInputValue(input, col, originalValue);
      if (!isSameEditorValue(originalValue, val)) {
        this.#commitCellValue(rowIndex, col, val, current);
      }
    });
  }

  /**
   * Emit the cancelable `row-commit` event and apply its outcome — revert on
   * `preventDefault()`, otherwise refresh committed-dirty tracking and queue the
   * change animation.
   */
  #finalizeRowCommit(rowIndex: number, rowId: string | undefined, current: T, snapshot: T | undefined): void {
    // Compare snapshot vs current to detect if changes were made during THIS edit session
    const changedThisSession = hasRowChanged(snapshot, current);

    // Check if this row has any cumulative changes (via ID tracking)
    // Fall back to session-based detection when no row ID is available
    let trackedId = this.#trackedId(current); // `rowId` is from before the session's edits
    const changed = trackedId ? this.#dirty.changedRowIds.has(trackedId) : changedThisSession;

    const cancelled = this.emitCancelable<RowCommitDetail<T>>('row-commit', {
      rowIndex,
      rowId: rowId ?? '',
      row: current,
      oldValue: snapshot && detachRowSnapshot(snapshot),
      newValue: current,
      changed,
      changedRows: this.changedRows,
      changedRowIds: this.changedRowIds,
    });

    // If consumer called preventDefault(), revert the row
    if (cancelled) {
      if (snapshot) this.#revertRowFromSnapshot(rowId, current, snapshot, rowIndex);
      return;
    }

    // Mark row as committed-dirty if it has actual changes vs baseline
    trackedId = this.#trackedId(current); // a handler may have assigned the ID
    if (trackedId && this.#tracksDirty) {
      this.#dirty.committedDirtyRowIds[this.#dirty.isRowDirty(trackedId, current) ? 'add' : 'delete'](trackedId);
    }

    if (changedThisSession && this.isAnimationEnabled) {
      // Animate the row only if changes were made during this edit session
      // (deferred to afterRender so the row element exists after re-render)
      this.#pendingRowAnimation = rowIndex;
    }
  }

  /**
   * Clear all per-row editing bookkeeping.
   *
   * The `#editingCells` / `#editorValueCallbacks` keys use the rowIndex captured
   * at edit-open time. Even if `_rows` was replaced and the row moved to a
   * different index, the keys still match what was inserted during this session.
   */
  #clearRowEditState(rowIndex: number): void {
    this.#rowEditSnapshots.delete(rowIndex);
    this.#resetActiveEdit();
    this.#dirty.settle(this.#liveRows); // the row may be gone: only the edit kept it
    this.#syncGridEditState();

    for (const byCell of [this.#editingCells, this.#editorValueCallbacks]) {
      for (const cellKey of byCell.keys()) {
        if (cellKey.startsWith(`${rowIndex}:`)) byCell.delete(cellKey);
      }
    }
  }

  #resetActiveEdit(): void {
    this.#activeEditRow = -1;
    this.#activeEditRowId = undefined;
    this.#activeEditRowRef = undefined;
    this.#activeEditField = null;
    this.#singleCellEdit = false;
  }

  /**
   * Release framework editor components, drop the editing state from the cells
   * and re-render the row so the display values come back.
   */
  #teardownRowEditors(rowEl: HTMLElement, internalGrid: InternalGrid<T>): void {
    // Release framework editor components (Angular/React/Vue) BEFORE clearing
    // editing state. This ensures releaseCell runs while the editor DOM is
    // still inside each cell, so the adapter can find and destroy ComponentRefs.
    // Without this, overlay editors (BaseOverlayEditor) leak panels on <body>
    // with active MutationObservers that react to cell-focus class changes.
    // An active cell loader is parked outside the cell meanwhile, as in
    // editor injection: React's releaseCell would otherwise unmount it, and the
    // loading replay never refills an overlay that is still present.
    const adapter = internalGrid.__frameworkAdapter;
    const editingCells = rowEl.querySelectorAll('.cell.editing');
    if (adapter?.releaseCell) {
      editingCells.forEach((cell) => {
        const loader = parkCellLoadingOverlay(cell as HTMLElement);
        adapter.releaseCell!(cell as HTMLElement);
        if (loader) cell.appendChild(loader);
      });
    }

    // Remove editing class and re-render cells
    editingCells.forEach((cell) => {
      cell.classList.remove('editing');
      clearEditingState(cell.parentElement as RowElementInternal);
    });

    // Refresh the virtual window to restore cell content WITHOUT rebuilding
    // the row model. requestRender() would trigger processRows (ROWS phase)
    // which re-sorts — causing the edited row to jump to a new position and
    // disappear from view. refreshVirtualWindow re-renders visible cells from
    // the current _rows order, keeping the row in place until the user
    // explicitly sorts again or new data arrives.
    internalGrid.refreshVirtualWindow(true);
  }

  /**
   * Commit a single cell value change.
   * Uses ID-based change tracking for stability when rows are reordered.
   */
  #commitCellValue(
    rowIndex: number,
    column: ColumnConfig<T>,
    newValue: unknown,
    rowData: T,
    source: UpdateSource = 'user',
  ): void {
    const field = column.field;
    if (!isSafePropertyKey(field)) return;
    const oldValue = readCellField(rowData, field);
    if (oldValue === newValue) return;

    const internalGrid = this.#internalGrid;

    // Get row ID for change tracking (may not exist if getRowId not configured)
    const rowId = this.#safeGetRowId(rowData);

    // Tree descendants are absent from sourceRows; snapshot them lazily on their
    // first edit so dirty tracking can still restore the pre-edit row.
    this.#captureRowBaseline(rowData);

    const firstTime = !this.#dirty.changedRowIds.has(this.#trackedId(rowData) as string);

    // Create updateRow helper for cascade updates (noop if row has no ID)
    const updateRow: (changes: Partial<T>) => void = rowId
      ? (changes) => this.grid.updateRow(rowId!, changes as Record<string, unknown>, 'cascade')
      : noopUpdateRow;

    // Track whether setInvalid was called during event handling
    let invalidWasSet = false;

    // Create setInvalid callback for validation (noop if row never had an ID)
    const startKey = this.#invalidKey(rowData);
    const setInvalid =
      startKey != null
        ? (message?: string) => {
            invalidWasSet = true;
            // Resolved again: the handler may have changed the row's ID by now.
            const key = this.#invalidKey(rowData) ?? startKey;
            this.setInvalid(key, field, message ?? '');
            this.#validation.rememberId(rowData as object, key);
          }
        : () => {}; // eslint-disable-line @typescript-eslint/no-empty-function

    // Emit cancelable event BEFORE applying the value.
    //
    // Re-entrancy guard: a `cell-commit` listener commonly cascades by calling
    // `detail.updateRow()` / `grid.updateRow()` (which route back through this
    // commit pipeline) or forces a row re-render the same way. If that nested
    // update targets the SAME cell that is still mid-commit, re-emitting
    // `cell-commit` would recurse until the call stack overflows
    // (`RangeError: Maximum call stack size exceeded`).
    //
    // When we detect a re-entrant commit of a cell already in flight we RETURN
    // EARLY rather than re-applying: the OUTER commit still owns this cell and
    // will apply the value + emit `cell-edit-committed` exactly once when its
    // own emit returns. Re-applying here would instead (a) fire a duplicate
    // `cell-edit-committed` → a phantom UndoRedo history entry, and (b) sneak
    // the value in even when the outer listener called `preventDefault()`,
    // bypassing the cancelable-commit contract. Cascades to OTHER cells still
    // emit normally, and the set is keyed per (row, field) so distinct fields
    // can never form an unbounded chain.
    const commitKey = `${rowId ?? rowIndex}\u0000${field}`;
    if (this.#committingCells.has(commitKey)) return;

    let cancelled: boolean;
    this.#committingCells.add(commitKey);
    try {
      cancelled = this.emitCancelable<CellCommitDetail<T>>('cell-commit', {
        row: rowData,
        rowId: rowId ?? '',
        field,
        oldValue,
        value: newValue,
        source,
        rowIndex,
        changedRows: this.changedRows,
        changedRowIds: this.changedRowIds,
        firstTimeForRow: firstTime,
        updateRow,
        setInvalid,
      });
    } finally {
      this.#committingCells.delete(commitKey);
    }

    // If consumer called preventDefault(), abort the commit
    if (cancelled) return;

    // Clear any previous invalid state for this cell ONLY if setInvalid wasn't called
    // (if setInvalid was called, the handler wants it to remain invalid)
    if (!invalidWasSet && this.#validation.hasAny) this.clearInvalid(this.#invalidKey(rowData) as string, field);

    // Apply the value and mark row as changed.
    // Whole-row invalidation (not per-`field`): `field` here is this column's
    // own key, but OTHER columns' `valueAccessor`s may derive from it while
    // being cached under their own `column.field`. Per-field invalidation would
    // refresh only this column and leave those dependent columns stale.
    this.#internalGrid.__sortEpoch = undefined;
    this.#writeField(rowData, field, newValue);
    const trackedId = this.#trackedId(rowData); // the write may have changed the ID
    if (trackedId) {
      this.#dirty.changedRowIds.add(trackedId);
    }
    this.#syncGridEditState();

    // Emit dirty-change event if dirty tracking is enabled
    if (this.#tracksDirty && trackedId) {
      const dirty = this.#dirty.isRowDirty(trackedId, rowData);
      this.#emitDirtyChange(trackedId, rowData, dirty ? 'modified' : 'pristine');
    }

    // Notify other plugins (e.g., UndoRedoPlugin) about the committed edit
    this.emitPluginEvent('cell-edit-committed', {
      row: rowData,
      rowIndex,
      rowId,
      field,
      oldValue,
      newValue,
    });

    // Mark the row visually as changed (animation happens when row edit closes)
    this.#rowElement(rowIndex)?.classList.add('changed');
  }

  /**
   * Inject an editor into a cell.
   * Delegates to the extracted `editor-injection` module.
   */
  #injectEditor(
    rowData: T,
    rowIndex: number,
    column: ColumnConfig<T>,
    colIndex: number,
    cell: HTMLElement,
    skipFocus: boolean,
    parentRowEl?: HTMLElement,
  ): void {
    injectEditorImpl(this.#editorDeps, rowData, rowIndex, column, colIndex, cell, skipFocus, parentRowEl);
  }

  /**
   * Restore focus to cell after exiting edit mode.
   */
  #restoreCellFocus(internalGrid: InternalGrid<T>): void {
    queueMicrotask(() => {
      try {
        const rowIdx = internalGrid._focusRow;
        const colIdx = internalGrid._focusCol;
        const rowEl = this.#rowElement(rowIdx);
        if (rowEl) {
          internalGrid._bodyEl.querySelectorAll('.cell-focus').forEach((el) => el.classList.remove('cell-focus'));
          const cell = rowEl.querySelector(`.cell[data-row="${rowIdx}"][data-col="${colIdx}"]`) as HTMLElement | null;
          if (cell) {
            cell.classList.add('cell-focus');
            cell.setAttribute('aria-selected', 'true');
            if (!cell.hasAttribute('tabindex')) cell.setAttribute('tabindex', '-1');
            cell.focus({ preventScroll: true });
          }
        }
      } catch {
        /* empty */
      }
    });
  }

  // #endregion
}
