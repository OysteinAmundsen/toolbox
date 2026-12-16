/**
 * Undo/Redo Plugin (Class-based)
 *
 * Provides undo/redo functionality for cell edits in tbw-grid.
 * Supports Ctrl+Z/Cmd+Z for undo and Ctrl+Y/Cmd+Y (or Ctrl+Shift+Z) for redo.
 */

import { GridClasses } from '../../core/constants';
import { NO_TRANSACTION, throwDiagnostic } from '../../core/internal/diagnostics';
import { FOCUSABLE_EDITOR_SELECTOR } from '../../core/internal/rows';
import { invalidateAccessorCache, readCellField, writeCellField } from '../../core/internal/value-accessor';
import { deepEqual } from '../shared/deep-equal';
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

/** Row/cell identity on Editing's `edit-open`, `cell-edit-session-start` and `cell-edit-reverted` bus events. */
interface RevertDetail {
  rowId?: string;
  rowIndex?: number;
  /** The row object — the stable identity of an ID-less row, whose index drifts (e.g. `insertRow` above it). */
  row?: unknown;
  field?: string;
  /** `session`/`grid-cell`: cancel of the open boundary; `row`: baseline `revertRow()`; `all`: `revertAll()`. */
  scope?: 'session' | 'grid-cell' | 'row' | 'all';
}

interface RollbackSession {
  rowId?: string;
  rowIndex?: number;
  row?: unknown;
  field?: string;
  /** Edits recorded for the session's row/cell — membership only, so evicted edits are not retained. */
  actions: WeakSet<EditAction>;
  /** Redo entries cleared by the session's own pushes; restored when the session is cancelled. */
  clearedRedo: UndoRedoAction[];
  /**
   * Field values at the boundary — the values a successful cancel restores. Read from the
   * live row when the session opens; a field outside the columns gets its value on first
   * touch (an edit's `oldValue`, or the value just before an undo/redo replays it).
   */
  boundary: Map<string, unknown>;
}

/** A row whose history a rollback reconciles. Shared per row, so edits group by identity. */
interface ReconcileTarget {
  row: unknown;
}

/** Maps an edit to the row it belongs to for this rollback, or `undefined` when unaffected. */
type ReconcileResolver = (edit: EditAction) => ReconcileTarget | undefined;

/** Does a session-cancel revert name the open session's row (and cell)? Empty ids count as absent. */
function sessionMatches(session: RollbackSession, detail: RevertDetail): boolean {
  if (session.field !== undefined && detail.field !== session.field) return false;
  const rowId = detail.rowId || undefined;
  if (session.rowId !== undefined) return session.rowId === rowId;
  if (rowId !== undefined) return false;
  return session.row !== undefined ? detail.row === session.row : session.rowIndex === detail.rowIndex;
}

function sameActions(a: readonly UndoRedoAction[], b: readonly UndoRedoAction[]): boolean {
  return a.length === b.length && a.every((action, i) => action === b[i]);
}

/** A stack's edits in apply order (compound edits in recorded order). */
function flatten(stack: readonly UndoRedoAction[]): EditAction[] {
  return stack.flatMap((action) => (action.type === 'compound' ? action.actions : [action]));
}

/**
 * A redo stack's edits, bottom → top, with each compound reversed — so the last edit
 * of a field is the first one the next redo applies (redo replays a compound forwards).
 */
function flattenRedo(stack: readonly UndoRedoAction[]): EditAction[] {
  return stack.flatMap((action) => (action.type === 'compound' ? [...action.actions].reverse() : [action]));
}

/** Drop rolled-back edits from a stack; compound actions keep their surviving edits. */
function pruneStack(stack: readonly UndoRedoAction[], isRolledBack: (edit: EditAction) => boolean): UndoRedoAction[] {
  const result: UndoRedoAction[] = [];
  for (const action of stack) {
    if (action.type !== 'compound') {
      if (!isRolledBack(action)) result.push(action);
      continue;
    }
    const kept = action.actions.filter((edit) => !isRolledBack(edit));
    if (kept.length === action.actions.length) result.push(action);
    else if (kept.length > 0) result.push({ ...action, actions: kept });
  }
  return result;
}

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

  /**
   * Open-transaction nesting depth. `beginTransaction` increments, `endTransaction`
   * decrements; the buffer is only finalized when it returns to 0. Nesting lets a
   * synchronous burst of commits (e.g. a multi-cell paste routed through
   * `updateRows`, where each cell fires `cell-commit` and consumers bracket it
   * with `beginTransaction()`/`queueMicrotask(endTransaction)`) coalesce into a
   * single compound undo entry instead of throwing "already in progress".
   */
  #transactionDepth = 0;

  /**
   * The open rollback boundary: a row-edit session (`edit-open`) or a grid-mode
   * cell focus (`cell-edit-session-start`, with `field`). `actions` holds, by
   * identity, every edit recorded for that row/cell since the boundary — a session
   * cancel removes exactly those and nothing recorded before or for other rows (#756).
   */
  #session: RollbackSession | null = null;

  /** Cell to focus after the render scheduled by the last undo/redo (see `afterRender`). */
  #pendingFocus: EditAction | null = null;

  /** A `revertAll()` happened; re-reconcile once the render rebuilt the processed rows. */
  #reconcileAllAfterRender = false;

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
  #applyValue(action: EditAction, value: unknown): void {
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
      return;
    }

    // No row identity: fall back to the display index captured at edit time.
    const rows = this.rows as Record<string, unknown>[];
    const row = rows[action.rowIndex];
    if (!row) return;
    this.grid.__sortEpoch = undefined;
    writeCellField(row, action.field, value);
    invalidateAccessorCache(row);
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
        this.#applyValue(sub, direction === 'undo' ? sub.oldValue : sub.newValue);
      }
    } else {
      this.#applyValue(action, direction === 'undo' ? action.oldValue : action.newValue);
    }
    this.#suppressRecording = false;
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
    if (this.#reconcileAllAfterRender) {
      this.#reconcileAllAfterRender = false;
      this.#reconcileAll();
    }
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
      (detail: { rowIndex: number; rowId?: string; field: string; oldValue: unknown; newValue: unknown }) => {
        // Skip recording during undo/redo operations. When undo/redo applies a
        // value via updateRow, two things can cause re-entry:
        // 1. updateRow → cell-change → onValueChange → editor triggers commit
        // 2. Browser native undo (if not fully suppressed) fires input event → commit
        // The suppress flag prevents these from corrupting the history stacks.
        if (this.#suppressRecording) return;
        this.recordEdit(detail.rowIndex, detail.field, detail.oldValue, detail.newValue, detail.rowId);
      },
    );
    this.on('edit-open', (detail: RevertDetail) => this.#openSession(detail));
    this.on('cell-edit-session-start', (detail: RevertDetail) => this.#openSession(detail));
    this.on('edit-close', () => {
      this.#session = null;
    });
    this.on('cell-edit-reverted', (detail: RevertDetail) => this.#onEditReverted(detail));
  }

  #openSession(detail: RevertDetail): void {
    const row = detail.row;
    const boundary = new Map<string, unknown>();
    if (row != null) {
      const fields = detail.field !== undefined ? [detail.field] : this.columns.map((column) => column.field);
      for (const field of fields) if (field != null) boundary.set(String(field), readCellField(row, String(field)));
    }
    this.#session = {
      rowId: detail.rowId || undefined,
      rowIndex: detail.rowIndex,
      row,
      field: detail.field,
      actions: new WeakSet(),
      clearedRedo: [],
      boundary,
    };
  }

  /**
   * Was `edit` made to the open session's row/cell? Called at record time, while
   * `edit.rowIndex` still addresses the current view — so an ID-less session row is
   * matched by reference, surviving index moves (#572 migrates Editing's index too).
   */
  #inSession(edit: EditAction, session: RollbackSession): boolean {
    if (session.rowId !== undefined || session.row === undefined) return this.#editMatches(edit, session);
    if (session.field !== undefined && edit.field !== session.field) return false;
    return edit.rowId === undefined && this.rows[edit.rowIndex] === session.row;
  }

  /** True when `edit` targets the row (and, when given, the field) a revert/session names. */
  #editMatches(edit: EditAction, target: RevertDetail): boolean {
    if (target.field !== undefined && edit.field !== target.field) return false;
    const rowId = target.rowId || undefined;
    if (rowId !== undefined) return edit.rowId === rowId;
    return target.rowIndex !== undefined && edit.rowId === undefined && edit.rowIndex === target.rowIndex;
  }

  /**
   * Bring history back in line with the row values a rollback produced (#756).
   * `session`/`grid-cell`: cancel of the open boundary; `row`: baseline `revertRow()`;
   * `all`: `revertAll()` — every row with history (id'd by id, ID-less by the index
   * undo/redo would apply them to).
   */
  #onEditReverted(detail: RevertDetail): void {
    const scope = detail.scope ?? (detail.rowId || detail.rowIndex !== undefined ? 'row' : 'all');
    const session = this.#session;
    if (scope === 'session' || scope === 'grid-cell') {
      if (!session || !sessionMatches(session, detail)) return;
      this.#session = null;
      const target = { row: detail.row ?? session.row ?? this.#findRow(session.rowId) };
      const field = session.field;
      this.#reconcile(
        (edit) =>
          (field === undefined || edit.field === field) && (session.actions.has(edit) || this.#inSession(edit, session))
            ? target
            : undefined,
        session,
      );
    } else if (scope === 'row') {
      const rowId = detail.rowId || undefined;
      const target = {
        row: detail.row ?? (rowId !== undefined ? this.#findRow(rowId) : this.rows[detail.rowIndex ?? -1]),
      };
      this.#reconcile((edit) => (this.#editMatches(edit, detail) ? target : undefined));
    } else {
      this.#reconcileAll();
      // revertAll can replace nested rows (a Tree parent's restored `children`) that the
      // processed view only picks up on the next render — re-check against it then.
      this.#reconcileAllAfterRender = true;
    }
  }

  /** `revertAll()` reconciliation: every row with history. */
  #reconcileAll(): void {
    let sourceById: Map<string, unknown> | undefined;
    const byId = new Map<string, ReconcileTarget>();
    const byIndex = new Map<number, ReconcileTarget>();
    this.#reconcile((edit) => {
      if (edit.rowId === undefined) {
        let target = byIndex.get(edit.rowIndex);
        if (!target) byIndex.set(edit.rowIndex, (target = { row: this.rows[edit.rowIndex] }));
        return target;
      }
      let target = byId.get(edit.rowId);
      if (!target) {
        // Processed view first (ServerSide's loaded rows live only there), then the source.
        const host: GridHost = this.grid;
        let row = host._getRowEntry(edit.rowId)?.row;
        if (row === undefined) {
          sourceById ??= this.#indexSourceRows();
          row = sourceById.get(edit.rowId);
        }
        byId.set(edit.rowId, (target = { row }));
      }
      return target;
    });
  }

  #indexSourceRows(): Map<string, unknown> {
    const byId = new Map<string, unknown>();
    for (const row of this.sourceRows) {
      try {
        const id = this.grid.getRowId(row);
        if (id) byId.set(id, row); // '' is "no id" here, as in recordEdit
      } catch {
        // no resolvable id: such rows only carry ID-less (index) history
      }
    }
    return byId;
  }

  #findRow(rowId: string | undefined): unknown {
    const host: GridHost = this.grid;
    return rowId === undefined ? undefined : host._getSourceRowEntry(rowId)?.row;
  }

  /**
   * INVARIANT after any rollback, per (row, field) with live value `v`: the newest undo
   * edit ends at `v` (`newValue === v`) and the next redo edit starts at `v`
   * (`oldValue === v`). Undo edits above the first one ending at `v` were rolled back
   * and go (stopping once one starts at `v`); a redo side not starting at `v` is stale.
   * A field the rollback did not restore already satisfies this, so its edits stay —
   * history is the way back (#758 shallow restores).
   *
   * A session cancel also drops its own edits of every field it restored to the
   * boundary value and restores the redo entries its pushes cleared. Edits are only
   * ever dropped, never moved between stacks: a pre-session edit an undo/redo
   * replayed inside the session loses its entry rather than risk a mis-ordered
   * history (multi-step replays, transactions) — consistent, never resurrecting.
   */
  #reconcile(resolve: ReconcileResolver, session?: RollbackSession): void {
    const saved = session?.clearedRedo ?? this.#session?.clearedRedo ?? [];
    // One pass: group every affected edit by (row target, field), keeping stack order.
    const groups = new Map<ReconcileTarget, Map<string, { undo: EditAction[]; redo: EditAction[] }>>();
    const collect = (edits: EditAction[], side: 'undo' | 'redo') => {
      for (const edit of edits) {
        const target = resolve(edit);
        if (!target || target.row == null) continue; // unaffected, or unresolvable (e.g. deleted) row
        let fields = groups.get(target);
        if (!fields) groups.set(target, (fields = new Map()));
        let group = fields.get(edit.field);
        if (!group) fields.set(edit.field, (group = { undo: [], redo: [] }));
        group[side].push(edit);
      }
    };
    collect([...flatten(this.undoStack), ...(this.#transactionBuffer ?? [])], 'undo');
    collect(flattenRedo([...saved, ...this.redoStack]), 'redo'); // bottom → top, next-applied last

    const remove = new Set<EditAction>();
    for (const [target, fields] of groups) {
      for (const [field, group] of fields) {
        const v = readCellField(target.row, field);
        if (session && (!session.boundary.has(field) || deepEqual(v, session.boundary.get(field)))) {
          for (const edit of [...group.undo, ...group.redo]) if (session.actions.has(edit)) remove.add(edit);
        }

        const undoSide = group.undo.filter((edit) => !remove.has(edit));
        for (let i = undoSide.length - 1; i >= 0; i--) {
          const edit = undoSide[i];
          if (deepEqual(edit.newValue, v)) break;
          remove.add(edit);
          if (deepEqual(edit.oldValue, v)) break;
        }

        const redoSide = group.redo.filter((edit) => !remove.has(edit));
        const next = redoSide.at(-1);
        if (next && !deepEqual(next.oldValue, v)) for (const edit of redoSide) remove.add(edit);
      }
    }

    const isRemoved = (edit: EditAction) => remove.has(edit);
    // A surviving session edit (one the rollback did not undo) still invalidates the
    // redo entries its push cleared.
    const sessionEditSurvives =
      session !== undefined &&
      [...flatten(this.undoStack), ...flatten(this.redoStack), ...(this.#transactionBuffer ?? [])].some(
        (edit) => session.actions.has(edit) && !remove.has(edit),
      );
    const undoStack = pruneStack(this.undoStack, isRemoved);
    const redoStack = [
      ...(session && !sessionEditSurvives ? pruneStack(session.clearedRedo, isRemoved) : []),
      ...pruneStack(this.redoStack, isRemoved),
    ];
    const buffer = this.#transactionBuffer?.filter((edit) => !remove.has(edit)) ?? null;
    if (!session && this.#session) this.#session.clearedRedo = pruneStack(this.#session.clearedRedo, isRemoved);
    const changed =
      !sameActions(undoStack, this.undoStack) ||
      !sameActions(redoStack, this.redoStack) ||
      buffer?.length !== this.#transactionBuffer?.length;

    this.undoStack = undoStack;
    this.redoStack = redoStack;
    this.#transactionBuffer = buffer;
    if (changed) this.#emitHistoryChange();
  }

  /**
   * Push a finished action. A push clears the redo stack; when every edit in it belongs
   * to the open rollback session, remember what it cleared so a cancel can restore it.
   * A push with any surviving edit invalidates those entries for good.
   */
  #push(action: UndoRedoAction): void {
    const session = this.#session;
    if (session) {
      const edits = action.type === 'compound' ? action.actions : [action];
      // The session's own edits are excluded: a cancel discards them anyway, and saving
      // them across commit/undo cycles would retain actions past `maxHistorySize`.
      if (edits.every((edit) => session.actions.has(edit)))
        session.clearedRedo.push(...pruneStack(this.redoStack, (edit) => session.actions.has(edit)));
      else session.clearedRedo = [];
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
   * Clean up state when plugin is detached.
   * @internal
   */
  override detach(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.#transactionBuffer = null;
    this.#transactionDepth = 0;
    this.#pendingFocus = null;
    this.#reconcileAllAfterRender = false;
    this.#session = null;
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
    // Shift and Caps Lock upper-case `key` ('Z' for Ctrl+Shift+Z), so compare case-insensitively.
    const key = event.key?.toLowerCase();
    const isUndo = (event.ctrlKey || event.metaKey) && key === 'z' && !event.shiftKey;
    const isRedo = (event.ctrlKey || event.metaKey) && (key === 'y' || (key === 'z' && event.shiftKey));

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

    const session = this.#session;
    if (session) {
      const edits = result.action.type === 'compound' ? result.action.actions : [result.action];
      // Apply order (undo walks a compound backwards): a field's first touch holds its boundary value.
      for (const edit of kind === 'undo' ? [...edits].reverse() : edits) {
        if (session.boundary.has(edit.field) || !this.#inSession(edit, session)) continue;
        const value =
          session.row != null
            ? readCellField(session.row, edit.field)
            : kind === 'undo'
              ? edit.newValue
              : edit.oldValue;
        session.boundary.set(edit.field, value);
      }
    }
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
    const action = createEditAction(rowIndex, field, oldValue, newValue, rowId || this.#resolveRowId(rowIndex));
    const session = this.#session;
    if (session && this.#inSession(action, session)) {
      session.actions.add(action);
      if (!session.boundary.has(field)) session.boundary.set(field, oldValue);
    }

    // Buffer during transactions instead of pushing to undo stack
    if (this.#transactionBuffer) {
      this.#transactionBuffer.push(action);
      return;
    }

    this.#push(action);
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
    this.#push(action);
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
    if (this.#session) this.#session.clearedRedo = [];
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
