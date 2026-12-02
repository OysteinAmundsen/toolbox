/**
 * Undo/Redo Plugin (Class-based)
 *
 * Provides undo/redo functionality for cell edits in tbw-grid.
 * Supports Ctrl+Z/Cmd+Z for undo and Ctrl+Y/Cmd+Y (or Ctrl+Shift+Z) for redo.
 */

import { GridClasses } from '../../core/constants';
import { NO_TRANSACTION, throwDiagnostic } from '../../core/internal/diagnostics';
import { FOCUSABLE_EDITOR_SELECTOR } from '../../core/internal/rows';
import { invalidateAccessorCache, writeCellField } from '../../core/internal/value-accessor';
import { BaseGridPlugin, type GridElement, type PluginDependency } from '../../core/plugin/base-plugin';
import type { GridHost } from '../../core/types';
import {
  canRedo,
  canUndo,
  clearHistory,
  createCompoundAction,
  createEditAction,
  pushAction,
  redo,
  undo,
} from './history';
import type { EditAction, HistoryChangeDetail, UndoRedoAction, UndoRedoConfig, UndoRedoDetail } from './types';

/**
 * Undo/Redo Plugin for tbw-grid
 *
 * Tracks all cell edits and lets users revert or replay changes with familiar keyboard
 * shortcuts (Ctrl+Z / Ctrl+Y). Maintains an in-memory history stack with configurable
 * depth—perfect for data entry workflows where mistakes happen.
 *
 * > **Required Dependency:** This plugin requires EditingPlugin to be loaded first.
 * > UndoRedo tracks the edit history that EditingPlugin creates.
 *
 * ## Installation
 *
 * ```ts
 * import { EditingPlugin } from '@toolbox-web/grid/plugins/editing';
 * import { UndoRedoPlugin } from '@toolbox-web/grid/plugins/undo-redo';
 * ```
 *
 * ## Keyboard Shortcuts
 *
 * | Shortcut | Action |
 * |----------|--------|
 * | `Ctrl+Z` / `Cmd+Z` | Undo last edit |
 * | `Ctrl+Y` / `Cmd+Shift+Z` | Redo last undone edit |
 *
 * @example Basic Usage with EditingPlugin
 * ```ts
 * import { queryGrid } from '@toolbox-web/grid';
 * import { EditingPlugin } from '@toolbox-web/grid/plugins/editing';
 * import { UndoRedoPlugin } from '@toolbox-web/grid/plugins/undo-redo';
 *
 * const grid = queryGrid('tbw-grid');
 * grid.gridConfig = {
 *   columns: [
 *     { field: 'name', header: 'Name', editable: true },
 *     { field: 'price', header: 'Price', type: 'number', editable: true },
 *   ],
 *   plugins: [
 *     new EditingPlugin({ editOn: 'dblclick' }), // Required - must be first
 *     new UndoRedoPlugin({ maxHistorySize: 50 }),
 *   ],
 * };
 * ```
 *
 * @see {@link UndoRedoConfig} for configuration options
 * @see EditingPlugin for the required dependency
 *
 * @internal Extends BaseGridPlugin
 * @since 0.1.1
 */
export class UndoRedoPlugin extends BaseGridPlugin<UndoRedoConfig> {
  /**
   * Plugin dependencies - UndoRedoPlugin requires EditingPlugin to track edits.
   *
   * The EditingPlugin must be loaded BEFORE this plugin in the plugins array.
   * @internal
   */
  static override readonly dependencies: PluginDependency[] = [
    { name: 'editing', required: true, reason: 'UndoRedoPlugin tracks cell edit history' },
  ];

  /** @internal */
  readonly name = 'undoRedo';

  /** @internal */
  protected override get defaultConfig(): Partial<UndoRedoConfig> {
    return {
      maxHistorySize: 100,
    };
  }

  // State as class properties
  private undoStack: UndoRedoAction[] = [];
  private redoStack: UndoRedoAction[] = [];

  /** Suppresses recording during undo/redo to prevent feedback loops. */
  #suppressRecording = false;

  /** Accumulates edits during a transaction; `null` when no transaction is active. */
  #transactionBuffer: EditAction[] | null = null;
  #displayValues = new WeakMap<EditAction, { oldValue: unknown; newValue: unknown }>();

  /**
   * Open-transaction nesting depth. `beginTransaction` increments, `endTransaction`
   * decrements; the buffer is only finalized when it returns to 0. Nesting lets a
   * synchronous burst of commits (e.g. a multi-cell paste routed through
   * `updateRows`, where each cell fires `cell-commit` and consumers bracket it
   * with `beginTransaction()`/`queueMicrotask(endTransaction)`) coalesce into a
   * single compound undo entry instead of throwing "already in progress".
   */
  #transactionDepth = 0;

  /** Cell to focus after the render scheduled by the last undo/redo (see `afterRender`). */
  #pendingFocus: EditAction | null = null;

  /**
   * Resolve the stable ID of the row currently displayed at `rowIndex`.
   * Returns `undefined` when there is no such row or it has no resolvable ID.
   */
  #resolveRowId(rowIndex: number): string | undefined {
    const row = this.rows[rowIndex];
    if (!row) return undefined;
    try {
      return this.grid.getRowId(row) || undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * Apply a value to a row cell, using `updateRow()` when possible so that
   * active editors (during row-edit mode) are notified via the `cell-change`
   * → `onValueChange` pipeline. Falls back to direct mutation when the row
   * has no ID.
   *
   * The row is resolved by `action.rowId` (searching the full source data, so
   * filtered-out rows are reachable) — never by `action.rowIndex` when an ID
   * exists, because the display index goes stale once the view is sorted or
   * filtered (#526).
   */
  #applyValue(action: EditAction, value: unknown, displayValue: unknown = value): void {
    // Prefer updateRow() — it emits `cell-change` events which notify active
    // editors via their `onValueChange` callbacks. Without this, undo/redo
    // during row-edit mode is invisible because the render pipeline skips
    // cells that have active editors.
    //
    // The `'history'` source tells data plugins (editing) to apply the value
    // and recompute dirty state WITHOUT recording a fresh history entry or
    // re-marking the row changed — the undo stack owns this change. This is
    // what breaks the updateRow→commit→cell-edit-committed→record feedback loop.
    if (action.rowId !== undefined) {
      // updateRow resolves the id against the full source data (filtered-out rows
      // included); a row deleted since the edit is a silent no-op for 'history'.
      this.grid.updateRow(action.rowId, { [action.field]: value }, 'history');
      if (!Object.is(value, displayValue)) {
        const grid = this.grid as GridHost;
        const sourceRow = grid._getSourceRowEntry(action.rowId)?.row;
        const displayRow = grid._getRowEntry(action.rowId)?.row;
        if (displayRow && displayRow !== sourceRow) {
          writeCellField(displayRow, action.field, displayValue);
          invalidateAccessorCache(displayRow as object);
        }
      }
      return;
    }

    // No row identity: fall back to the display index captured at edit time.
    const rows = this.rows as Record<string, unknown>[];
    const row = rows[action.rowIndex];
    if (!row) return;
    this.grid.__sortEpoch = undefined;
    writeCellField(row, action.field, value);
  }

  /**
   * Move keyboard focus to the cell targeted by an undo/redo action.
   * If the grid is in row-edit mode and the cell has an active editor,
   * the editor input is focused so the user can continue editing.
   */
  #focusActionCell(action: EditAction): void {
    const internalGrid: GridHost = this.grid;

    // Map field name → visible column index
    const colIdx = internalGrid._visibleColumns?.findIndex((c) => c.field === action.field) ?? -1;
    if (colIdx < 0) return;

    // Resolve the row's CURRENT display index; skip focus when it is not in view.
    const rowIndex =
      action.rowId !== undefined ? (internalGrid._getRowEntry(action.rowId)?.index ?? -1) : action.rowIndex;
    if (rowIndex < 0) return;

    internalGrid._focusRow = rowIndex;
    internalGrid._focusCol = colIdx;

    // If we're in row-edit mode, focus the editor input in the target cell
    const rowEl = internalGrid.findRenderedRowElement?.(rowIndex);
    if (!rowEl) return;

    const cellEl = rowEl.querySelector(`.cell[data-col="${colIdx}"]`) as HTMLElement | null;
    if (cellEl?.classList.contains(GridClasses.EDITING)) {
      const editor = cellEl.querySelector(FOCUSABLE_EDITOR_SELECTOR) as HTMLElement | null;
      editor?.focus({ preventScroll: true });
    }
  }

  /**
   * Apply value changes for a single or compound action.
   * Wraps `#applyValue` calls with `#suppressRecording` to prevent feedback loops.
   */
  #applyUndoRedoAction(action: UndoRedoAction, direction: 'undo' | 'redo'): void {
    this.#suppressRecording = true;
    if (action.type === 'compound') {
      const subActions = direction === 'undo' ? [...action.actions].reverse() : action.actions;
      for (const sub of subActions) {
        this.#applyHistoryValue(sub, direction);
      }
    } else {
      this.#applyHistoryValue(action, direction);
    }
    this.#suppressRecording = false;
  }

  #applyHistoryValue(action: EditAction, direction: 'undo' | 'redo'): void {
    const sourceValue = direction === 'undo' ? action.oldValue : action.newValue;
    const displayValues = this.#displayValues.get(action);
    const displayValue = displayValues
      ? direction === 'undo'
        ? displayValues.oldValue
        : displayValues.newValue
      : sourceValue;
    this.#applyValue(action, sourceValue, displayValue);
  }

  /**
   * Focus the cell associated with an undo/redo action.
   * For compound actions, focuses the **last** action's cell. When consumers
   * use `beginTransaction()` + `recordEdit()` (cascaded fields) followed by
   * `queueMicrotask(() => endTransaction())`, the grid's auto-recorded
   * primary field edit is appended last. Focusing it ensures the cursor
   * lands on the field the user originally edited, not on a cascaded field
   * whose column may not even be visible.
   *
   * Focus is applied in `afterRender()`, not here: the change can re-sort or
   * re-filter the view, so the row's display index is only known after the
   * ROWS phase that `requestRenderWithFocus()` schedules.
   */
  #focusUndoRedoAction(action: UndoRedoAction): void {
    const target = action.type === 'compound' ? action.actions[action.actions.length - 1] : action;
    this.#pendingFocus = target ?? null;
  }

  /**
   * Apply the focus deferred by an undo/redo once the view reflects the change.
   * @internal
   */
  override afterRender(): void {
    const target = this.#pendingFocus;
    if (!target) return;
    this.#pendingFocus = null;
    this.#focusActionCell(target);
  }

  /**
   * Subscribe to cell-edit-committed events from EditingPlugin.
   * @internal
   */
  override attach(grid: GridElement): void {
    super.attach(grid);
    // Auto-record edits via Event Bus
    this.on(
      'cell-edit-committed',
      (detail: {
        rowIndex: number;
        rowId?: string;
        field: string;
        oldValue: unknown;
        oldValues?: [source: unknown, display: unknown];
        newValue: unknown;
      }) => {
        // Skip recording during undo/redo operations. When undo/redo applies a
        // value via updateRow, two things can cause re-entry:
        // 1. updateRow → cell-change → onValueChange → editor triggers commit
        // 2. Browser native undo (if not fully suppressed) fires input event → commit
        // The suppress flag prevents these from corrupting the history stacks.
        if (this.#suppressRecording) return;
        const [sourceOldValue, displayOldValue] = detail.oldValues ?? [detail.oldValue, detail.oldValue];
        this.#recordEdit(detail.rowIndex, detail.field, sourceOldValue, detail.newValue, detail.rowId, {
          oldValue: displayOldValue,
          newValue: detail.newValue,
        });
      },
    );
  }

  /**
   * Clean up state when plugin is detached.
   * @internal
   */
  override detach(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.#transactionBuffer = null;
    this.#transactionDepth = 0;
    this.#displayValues = new WeakMap();
    this.#pendingFocus = null;
  }

  /**
   * Handle keyboard shortcuts for undo/redo.
   * - Ctrl+Z / Cmd+Z: Undo
   * - Ctrl+Y / Cmd+Y / Ctrl+Shift+Z / Cmd+Shift+Z: Redo
   *
   * When the keystroke originates from a focusable form control (e.g. an
   * active cell editor input, a filter text box) we defer to the browser's
   * native undo/redo first. We watch for a `beforeinput` event with
   * `inputType === 'historyUndo'` / `'historyRedo'` on the target — if the
   * browser had something to undo, it consumes the keystroke and we do
   * nothing; if it didn't (history depleted), we fall back to the grid's
   * own undo/redo. This lets users undo their typing/paste inside an open
   * editor, then continue undoing committed cell edits with the same key.
   * @internal
   */
  override onKeyDown(event: KeyboardEvent): boolean {
    const isUndo = (event.ctrlKey || event.metaKey) && event.key === 'z' && !event.shiftKey;
    const isRedo = (event.ctrlKey || event.metaKey) && (event.key === 'y' || (event.key === 'z' && event.shiftKey));

    if (!isUndo && !isRedo) return false;

    const kind: 'undo' | 'redo' = isUndo ? 'undo' : 'redo';

    if (this.#isNativeHistoryTarget(event.target)) {
      // Let the browser try its native undo/redo first. Only run ours if
      // the browser had nothing left in its own history.
      this.#deferToNativeHistory(event.target as HTMLElement, kind);
      return true;
    }

    // Prevent browser native undo on text inputs — it would conflict with
    // the grid's undo by mutating the input text independently, triggering
    // re-commits that cancel the grid undo.
    event.preventDefault();
    this.#performHistory(kind);
    return true;
  }

  /**
   * Apply an undo or redo against the grid's own history stack.
   * Shared by the keyboard path and the public `undo()` / `redo()` so listeners
   * cannot tell them apart (#563).
   */
  #performHistory(kind: 'undo' | 'redo'): UndoRedoAction | null {
    const state = { undoStack: this.undoStack, redoStack: this.redoStack };
    const result = kind === 'undo' ? undo(state) : redo(state);
    if (!result.action) return null;

    this.#applyUndoRedoAction(result.action, kind);
    this.undoStack = result.newState.undoStack;
    this.redoStack = result.newState.redoStack;

    this.emit<UndoRedoDetail>(kind, { action: result.action, type: kind });
    this.#emitHistoryChange();
    this.#focusUndoRedoAction(result.action);
    this.requestRenderWithFocus();
    return result.action;
  }

  /** Notify listeners that the undo/redo stacks changed. */
  #emitHistoryChange(): void {
    this.emit<HistoryChangeDetail>('history-change', { canUndo: this.canUndo(), canRedo: this.canRedo() });
  }

  /**
   * True when the keystroke target is a form control with its own native
   * undo history (text inputs, textareas, contenteditable). `<select>` is
   * intentionally excluded — it has no undo history.
   */
  #isNativeHistoryTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    return !!target.closest('input, textarea, [contenteditable=""], [contenteditable="true"]');
  }

  /**
   * Watch for the browser's native undo/redo on `target`. The browser fires
   * `beforeinput` with `inputType: 'historyUndo' | 'historyRedo'` when it
   * actually has something to undo/redo. If we don't observe that within a
   * microtask of the keydown returning, the native history is depleted and
   * we run the grid's own undo/redo to extend the chain.
   */
  #deferToNativeHistory(target: HTMLElement, kind: 'undo' | 'redo'): void {
    const wantedInputType = kind === 'undo' ? 'historyUndo' : 'historyRedo';
    let nativeHandled = false;

    const onBeforeInput = (e: Event) => {
      if ((e as InputEvent).inputType === wantedInputType) nativeHandled = true;
    };
    target.addEventListener('beforeinput', onBeforeInput, { capture: true });

    queueMicrotask(() => {
      target.removeEventListener('beforeinput', onBeforeInput, { capture: true } as EventListenerOptions);
      if (!nativeHandled) this.#performHistory(kind);
    });
  }

  // #region Public API Methods

  /**
   * Record a cell edit for undo/redo tracking.
   * Call this when a cell value changes.
   *
   * The row's stable ID is captured from the row currently displayed at `rowIndex`,
   * so call this while `rowIndex` still points at the edited row (e.g. synchronously
   * inside a `cell-commit` handler). Undo/redo then target that row by ID even after
   * the view is sorted or filtered. Pass `rowId` explicitly when the row is not in
   * the view (e.g. `cell-commit` from an `updateRow()` on a filtered-out row reports
   * `rowIndex: -1`) — `detail.rowId` from `cell-commit` is the natural source.
   *
   * @param rowIndex - The display (processed-row) index where the edit occurred
   * @param field - The field (column key) that was edited
   * @param oldValue - The value before the edit
   * @param newValue - The value after the edit
   * @param rowId - Stable ID of the edited row; resolved from `rowIndex` when omitted (since 3.9.2)
   */
  recordEdit(rowIndex: number, field: string, oldValue: unknown, newValue: unknown, rowId?: string): void {
    this.#recordEdit(rowIndex, field, oldValue, newValue, rowId);
  }

  #recordEdit(
    rowIndex: number,
    field: string,
    oldValue: unknown,
    newValue: unknown,
    rowId?: string,
    displayValues?: { oldValue: unknown; newValue: unknown },
  ): void {
    const action = createEditAction(rowIndex, field, oldValue, newValue, rowId || this.#resolveRowId(rowIndex));
    if (displayValues) this.#displayValues.set(action, displayValues);

    // Buffer during transactions instead of pushing to undo stack
    if (this.#transactionBuffer) {
      this.#transactionBuffer.push(action);
      return;
    }

    const newState = pushAction(
      { undoStack: this.undoStack, redoStack: this.redoStack },
      action,
      this.config.maxHistorySize ?? 100,
    );
    this.undoStack = newState.undoStack;
    this.redoStack = newState.redoStack;
    this.#emitHistoryChange();
  }

  /**
   * Begin grouping subsequent edits into a single compound action.
   *
   * While a transaction is active, all `recordEdit()` calls (both manual
   * and auto-recorded from `cell-edit-committed`) are buffered instead of
   * pushed to the undo stack. Call `endTransaction()` to finalize the group.
   *
   * **Nesting:** transactions are re-entrant. Calling `beginTransaction()` while
   * one is already open increments a depth counter rather than throwing; the
   * buffer is finalized only when a matching `endTransaction()` returns the depth
   * to 0. This lets a synchronous burst of commits (e.g. a multi-cell paste, where
   * each `cell-commit` handler brackets itself with `beginTransaction()` +
   * `queueMicrotask(endTransaction)`) coalesce into a single compound undo entry.
   *
   * **Typical usage** — group a user edit with its cascaded side-effects:
   *
   * ```ts
   * grid.on('cell-commit', () => {
   *   const undoRedo = grid.getPluginByName('undoRedo');
   *   undoRedo.beginTransaction();
   *
   *   // Record cascaded updates (these won't auto-record)
   *   const oldB = row.fieldB;
   *   undoRedo.recordEdit(rowIndex, 'fieldB', oldB, computedB);
   *   grid.updateRow(rowId, { fieldB: computedB });
   *
   *   // End after the auto-recorded original edit is captured
   *   queueMicrotask(() => undoRedo.endTransaction());
   * });
   * ```
   */
  beginTransaction(): void {
    if (this.#transactionDepth === 0) {
      this.#transactionBuffer = [];
    }
    this.#transactionDepth++;
  }

  /**
   * Finalize the current transaction, wrapping all buffered edits into a
   * single compound action on the undo stack.
   *
   * - If the buffer contains multiple edits, they are wrapped in a `CompoundEditAction`.
   * - If the buffer contains a single edit, it is pushed as a regular `EditAction`.
   * - If the buffer is empty, this is a no-op.
   *
   * Undoing a compound action reverts all edits in reverse order; redoing
   * replays them in forward order.
   *
   * When transactions are nested, only the outermost `endTransaction()` (the one
   * that returns the depth to 0) finalizes the buffer; inner calls just decrement.
   *
   * @throws Error if no transaction is in progress
   */
  endTransaction(): void {
    if (this.#transactionDepth === 0) {
      throwDiagnostic(NO_TRANSACTION, 'No transaction in progress. Call beginTransaction() first.');
    }

    this.#transactionDepth--;
    if (this.#transactionDepth > 0) return; // still inside an outer transaction

    const buffer = this.#transactionBuffer;
    this.#transactionBuffer = null;
    if (!buffer || buffer.length === 0) return;

    const action: UndoRedoAction = buffer.length === 1 ? buffer[0] : createCompoundAction(buffer);
    const newState = pushAction(
      { undoStack: this.undoStack, redoStack: this.redoStack },
      action,
      this.config.maxHistorySize ?? 100,
    );
    this.undoStack = newState.undoStack;
    this.redoStack = newState.redoStack;
    this.#emitHistoryChange();
  }

  /**
   * Programmatically undo the last action.
   *
   * Behaves exactly like Ctrl+Z: emits `undo` (with the undone action) and
   * `history-change`, so app state that replays actions from the `undo` event
   * stays in sync.
   *
   * @returns The undone action, or null if nothing to undo
   */
  undo(): UndoRedoAction | null {
    return this.#performHistory('undo');
  }

  /**
   * Programmatically redo the last undone action.
   *
   * Behaves exactly like Ctrl+Y: emits `redo` (with the redone action) and
   * `history-change`.
   *
   * @returns The redone action, or null if nothing to redo
   */
  redo(): UndoRedoAction | null {
    return this.#performHistory('redo');
  }

  /**
   * Check if there are any actions that can be undone.
   */
  canUndo(): boolean {
    return canUndo({ undoStack: this.undoStack, redoStack: this.redoStack });
  }

  /**
   * Check if there are any actions that can be redone.
   */
  canRedo(): boolean {
    return canRedo({ undoStack: this.undoStack, redoStack: this.redoStack });
  }

  /**
   * Clear all undo/redo history.
   * Emits `history-change` when there was history to clear.
   */
  clearHistory(): void {
    const hadHistory = this.undoStack.length > 0 || this.redoStack.length > 0;
    const newState = clearHistory();
    this.undoStack = newState.undoStack;
    this.redoStack = newState.redoStack;
    this.#transactionBuffer = null;
    this.#transactionDepth = 0;
    this.#displayValues = new WeakMap();
    if (hadHistory) this.#emitHistoryChange();
  }

  /**
   * Get a copy of the current undo stack.
   */
  getUndoStack(): UndoRedoAction[] {
    return [...this.undoStack];
  }

  /**
   * Get a copy of the current redo stack.
   */
  getRedoStack(): UndoRedoAction[] {
    return [...this.redoStack];
  }
  // #endregion
}
