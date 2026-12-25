/**
 * Row Drag-Drop Plugin Types
 *
 * Public types for {@link RowDragDropPlugin} — drag rows within a single grid
 * **and** between grids that share a `dropZone` identifier.
 */

import type { RowDragPayload } from '../shared/drag-drop-protocol';
import type {
  RowMovePosition,
  RowMoveQuery,
  RowMoveQueryType,
  RowMoveResolution,
  RowMoveStep,
} from '../shared/row-move';

// Re-exported so consumers can import it from the plugin's public entry point
// without reaching into `plugins/shared`. The wire format is owned by the
// protocol module because the encode/decode/validate pair lives there.
export type { RowDragPayload };
// The `rows:resolve-move` query contract, for plugins that reshape the row model.
export type { RowMovePosition, RowMoveQuery, RowMoveQueryType, RowMoveResolution, RowMoveStep };

/**
 * Configuration for {@link RowDragDropPlugin}.
 *
 * @since 2.4.0
 */
export interface RowDragDropConfig<T = unknown> {
  // === Intra-grid ===

  /**
   * Enable keyboard shortcuts (`Alt + ↑` / `Alt + ↓`) for moving rows.
   * Keyboard moves are intra-grid only. `Ctrl + ↑/↓` is also accepted but
   * deprecated (unavailable on macOS) and will be removed in the next major.
   * @default true
   */
  enableKeyboard?: boolean;

  /**
   * Show a drag handle column.
   *
   * Defaults to `true` when {@link RowDragDropConfig.dragFrom dragFrom} is
   * `'handle'` (the default) or `'both'`, and to `false` when `dragFrom` is
   * `'row'` — when the entire row is the drag handle, the dedicated grip
   * column adds no value. Set explicitly to override.
   * @default true (or false when `dragFrom: 'row'`)
   */
  showDragHandle?: boolean;

  /**
   * Where on a row a drag can be initiated.
   *
   * - `'handle'` (default): only the grip column starts a drag.
   * - `'row'`: any cell starts a drag, and the grip column is hidden by
   *   default. Recommended for transfer-list / kanban-style UIs where a
   *   dedicated handle adds visual noise.
   * - `'both'`: either the grip OR any cell starts a drag.
   *
   * Drags initiated on interactive descendants (inputs, buttons, anchors,
   * contenteditable, open cell editors, selection checkboxes) are always
   * suppressed regardless of this setting so native interactions keep working.
   * @default 'handle'
   */
  dragFrom?: 'handle' | 'row' | 'both';

  /**
   * Position of the drag handle column.
   * @default 'left'
   */
  dragHandlePosition?: 'left' | 'right';

  /**
   * Width of the drag handle column in pixels.
   * @default 40
   */
  dragHandleWidth?: number;

  /**
   * Debounce time in milliseconds for rapid keyboard moves.
   * Events are batched and emitted after this delay.
   * @default 150
   */
  debounceMs?: number;

  /**
   * Animation type for row movement.
   * - `false`: instant reorder
   * - `'flip'`: FLIP animation (slides rows smoothly)
   * @default 'flip'
   */
  animation?: false | 'flip';

  /**
   * Validation callback invoked once at `dragstart` (and on intra-grid
   * keyboard moves) to decide whether a row can be picked up.
   *
   * @param row   The row about to be dragged.
   * @param index The row's current index in the source grid's `_rows`.
   * @returns `false` to block the drag.
   */
  canDrag?: (row: T, index: number) => boolean;

  // === Cross-grid ===

  /**
   * Shared zone identifier. Two grids that opt into the same zone may
   * exchange rows. Omit for intra-grid reordering only, with no cross-grid
   * affordances.
   */
  dropZone?: string;

  /**
   * Cross-grid drop semantics.
   * - `'move'` (default): the row is removed from the source grid's `_rows`
   *   and inserted into the target.
   * - `'copy'`: the source `_rows` is unchanged; the target inserts a copy.
   *
   * The user's input `sourceRows` array is never mutated on either side —
   * persistence is consumer-driven via the `row-transfer` event.
   *
   * @default 'move'
   */
  operation?: 'copy' | 'move';

  /**
   * Validation callback invoked during `dragover` (same-window) and at drop
   * time to decide whether a drop should be accepted at `targetIndex`.
   *
   * For intra-grid drops, `targetIndex` is the insertion index in the displayed
   * rows, counted without the dragged row(s) (`payload.rowIndices`). It is the
   * same during `dragover` and at drop time. In a flat grid that is where the
   * first dragged row lands; Tree places a row with its subtree, so the final
   * display index can differ. For cross-grid drops, it is the insertion index in
   * the target grid.
   * `payload.sourceGridId` equals this grid's id for intra-grid drops.
   *
   * @returns `false` to reject the drop.
   */
  canDrop?: (payload: RowDragPayload<T>, targetIndex: number) => boolean;

  /**
   * Optional row transformer applied when a row leaves this grid in a
   * cross-window / cross-iframe drag (i.e. when the WeakRef live-reference
   * path cannot be used). Use to strip internal IDs or rename fields before
   * the row crosses a security boundary.
   *
   * Same-window drops use live references and bypass this hook entirely.
   */
  serializeRow?: (row: T) => unknown;

  /**
   * Optional row transformer applied when a row lands in this grid via a
   * cross-window / cross-iframe drag. Use to assign new IDs or remap fields.
   *
   * Same-window drops use live references and bypass this hook entirely.
   */
  deserializeRow?: (raw: unknown) => T;

  /**
   * Auto-scroll the target grid when the cursor approaches its viewport top
   * or bottom edge during drag.
   *
   * - `true` (default): enable with the default tuning
   *   (`edgeSize: 60`, `speed: 8`, `maxSpeed: 24`).
   * - `false`: disabled.
   * - object: overrides any of the tuning fields.
   *
   * @default true
   */
  autoScroll?: boolean | { edgeSize?: number; speed?: number; maxSpeed?: number };
}

/**
 * Event detail emitted when rows are moved within a single grid.
 *
 * The `row-move` event fires only for intra-grid moves. Cross-grid moves emit
 * `row-transfer` instead. For a multi-row drag, `fromIndices` contains every
 * moved row's original display index, while `row`, `fromIndex`, and `toIndex`
 * describe the first row in the moved block.
 * @since 2.4.0
 */
export interface RowMoveDetail<T = unknown> {
  /** The first row moved; for a multi-row drag, the first row in the selected block. */
  row: T;
  /**
   * The original index of the row in the displayed rows. For a multi-row drag,
   * this is the first row's index; when a structural plugin such as Tree
   * resolved the move ({@link RowMoveDetail.fromParent} is set), it is the
   * index within the old parent's children instead.
   */
  fromIndex: number;
  /**
   * The new index of the row in the displayed rows. For a multi-row drag, this
   * is the first row's new index; when a structural plugin such as Tree
   * resolved the move, it is the index within the new parent's children.
   */
  toIndex: number;
  /**
   * The full source rows array in new order — assign it back to persist the
   * move. With Tree, the top-level rows; the moved row keeps its identity, and
   * every ancestor whose children changed is a shallow copy.
   */
  rows: T[];
  /** How the move was initiated. */
  source: 'keyboard' | 'drag';
  /**
   * Original display indices of every row in a multi-row drag, in their
   * original order. Not set for single-row moves.
   * @since 3.14.2
   */
  fromIndices?: number[];
  /**
   * Parent of the row before the move (`null` = top level), as it was before
   * the move. Only set when a structural plugin such as Tree resolved the move.
   * @since 3.12.3
   */
  fromParent?: T | null;
  /**
   * Parent of the row after the move (`null` = top level), as it was before
   * the move. Differs from {@link RowMoveDetail.fromParent} only when the row
   * changed parent (see `TreeConfig.canReparent`).
   * @since 3.12.3
   */
  toParent?: T | null;
}

/**
 * Detail for the `row-drag-start` event (source grid).
 *
 * @since 2.4.0
 */
export interface RowDragStartDetail<T = unknown> {
  /** Rows being dragged (single row, or whole selection if dragged row is selected). */
  rows: T[];
  /** Indices of those rows in the source grid's `_rows`. */
  indices: number[];
  /** Operation requested by the source grid's config. */
  operation: 'move' | 'copy';
  /** Drop zone (empty string when the source grid is intra-grid only). */
  dropZone: string;
}

/**
 * Detail for the `row-drag-end` event (source grid).
 *
 * @since 2.4.0
 */
export interface RowDragEndDetail<T = unknown> {
  /** Rows that were being dragged. */
  rows: T[];
  /** Their indices at dragstart. */
  indices: number[];
  /** True when a target grid accepted the drop (cross-grid drops only). */
  accepted: boolean;
}

/**
 * Detail for the `row-drop` event (target grid, cancelable).
 *
 * @since 2.4.0
 */
export interface RowDropDetail<T = unknown> {
  /** Decoded payload from the source grid. */
  payload: RowDragPayload<T>;
  /** Convenience accessor — same as `payload.sourceGridId`. */
  sourceGridId: string;
  /** Final insertion index in the target grid's `_rows`. */
  targetIndex: number;
  /** Operation requested by the source grid (`'move'` | `'copy'`). */
  operation: 'move' | 'copy';
}

/**
 * Detail for the `row-transfer` event (fired on BOTH grids after success).
 *
 * @since 2.4.0
 */
export interface RowTransferDetail<T = unknown> {
  /** Rows that were transferred. */
  rows: T[];
  /** Source grid id. */
  fromGridId: string;
  /** Target grid id. */
  toGridId: string;
  /** Indices the rows occupied in the source grid's `_rows`. */
  fromIndices: number[];
  /** Insertion index in the target grid's `_rows`. */
  toIndex: number;
  /** Operation that was applied. */
  operation: 'move' | 'copy';
}

/**
 * Internal state for pending keyboard moves (debouncing).
 * @internal
 */
export interface PendingMove {
  /** Original index when debounce started. */
  originalIndex: number;
  /** Current pending index. */
  currentIndex: number;
  /** The row being moved. */
  row: unknown;
  /** Source index of the moved occurrence when the move started (a row object can repeat). */
  sourceIndex: number;
}

// Module Augmentation — register events and plugin name for type-safe lookups.
declare module '../../core/types' {
  interface DataGridEventMap<TRow = unknown> {
    /**
     * Fired when rows are reordered within a single grid (drag or keyboard).
     * For multi-row drags, `detail.fromIndices` lists every moved row's
     * original display index; `fromIndex` and `toIndex` describe the first row.
     * Cancelable — call `preventDefault()` to revert the move.
     * Cross-grid drops emit `row-transfer` / `row-drop` instead.
     * @group Row Drag-Drop Events
     */
    'row-move': RowMoveDetail<TRow>;

    /**
     * Fired on the **source** grid when a row drag begins.
     * Cancelable — call `preventDefault()` to abort the drag.
     * @group Row Drag-Drop Events
     */
    'row-drag-start': RowDragStartDetail<TRow>;

    /**
     * Fired on the **source** grid when a row drag ends, regardless of outcome.
     * `detail.accepted` is `true` only for cross-grid drops that landed.
     * @group Row Drag-Drop Events
     */
    'row-drag-end': RowDragEndDetail<TRow>;

    /**
     * Fired on the **target** grid when a cross-grid drop is about to be
     * applied. Cancelable — call `preventDefault()` to reject the drop.
     * Not fired for intra-grid moves (those still emit `row-move`).
     * @group Row Drag-Drop Events
     */
    'row-drop': RowDropDetail<TRow>;

    /**
     * Fired on **both** the source and target grid after a successful
     * cross-grid drop. Use this to persist changes in your data store.
     * @group Row Drag-Drop Events
     */
    'row-transfer': RowTransferDetail<TRow>;
  }

  interface PluginNameMap {
    /** Primary name for the row drag-drop plugin. */
    rowDragDrop: import('./row-drag-drop-plugin').RowDragDropPlugin;
  }
}
