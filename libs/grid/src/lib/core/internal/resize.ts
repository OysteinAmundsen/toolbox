import type { ColumnInternal, GridHost, ResizeController } from '../types';
import { startPointerDrag } from './pointer-drag';
import { createSizePopover, type SizePopover } from './size-popover';
import { indexOfColumn } from './utils';

/** Floor applied to every width commit when the column declares no `minWidth`. */
const FALLBACK_MIN_WIDTH = 40;

/**
 * How long a tap on the resize handle waits before offering the width control.
 * Matches the ~300 ms most platforms allow between the two clicks of a
 * double-click, which the handle answers with a reset.
 */
const DOUBLE_CLICK_WINDOW_MS = 300;

/** Resolve a positive minimum for resizing or a fixed-mode reset. */
function minWidthFor(col: ColumnInternal | undefined, fallback = FALLBACK_MIN_WIDTH): number {
  return typeof col?.minWidth === 'number' && Number.isFinite(col.minWidth) && col.minWidth > 0 ? col.minWidth : fallback;
}

/**
 * Accessible name shared by a column's resize handle and its width popover, so
 * assistive tech hears the same label for the drag and the click affordance.
 */
export function columnWidthLabel(col: ColumnInternal): string {
  return `Width of column ${String(col.header ?? col.field)}`;
}

/**
 * Normalise the event that started a resize.
 *
 * `ResizeController.start` still accepts a plain `MouseEvent` for callers
 * written before v3.5.0. Every `mousedown` in a modern browser is preceded by a
 * `pointerdown` for the same physical pointer, and the primary mouse is always
 * `pointerId: 1` — so re-describing the event that way keeps pointer capture
 * working for legacy callers instead of silently dropping the drag.
 */
function toPointerEvent(e: MouseEvent | PointerEvent): PointerEvent {
  if ('pointerId' in e) return e;
  return new PointerEvent('pointerdown', {
    pointerId: 1,
    pointerType: 'mouse',
    isPrimary: true,
    clientX: e.clientX,
    clientY: e.clientY,
    button: e.button,
    buttons: e.buttons,
  });
}

type ResizeState = {
  startX: number;
  colIndex: number;
  field: string | undefined;
  column: ColumnInternal | undefined;
  startWidth: number;
  startConfiguredWidth: number | string | undefined;
  startRenderedWidth: number | undefined;
  startUserResized: boolean;
};

export function createResizeController(grid: GridHost): ResizeController {
  /**
   * In-flight gesture state. The `start*` fields capture enough of the column to
   * put it back exactly as it was if the drag is aborted (Escape / pointercancel).
   */
  let resizeState: ResizeState | null = null;
  /** Teardown for the active `startPointerDrag`, so `dispose()` can abort mid-gesture. */
  let cancelDrag: (() => void) | null = null;
  /**
   * Whether the current gesture ever moved the pointer. `startPointerDrag`
   * promotes immediately when it has neither a threshold nor a long-press, so
   * promotion cannot distinguish a tap from a drag — actual movement can.
   */
  let moved = false;
  let pendingRaf: number | null = null;
  let prevCursor: string | null = null;
  let prevUserSelect: string | null = null;
  /** Lazily created on the first handle tap — most sessions never build it. */
  let widthPopover: SizePopover<ColumnInternal> | null = null;
  /**
   * Pending {@link openWidthPopover} from a tap. The handle also answers
   * `dblclick` with a reset, and the first half of that double-click is
   * indistinguishable from a tap — so the popover waits out the double-click
   * window and any second press cancels it.
   */
  let pendingTapTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingTapReplayFrame: number | null = null;

  const cancelPendingTap = (): void => {
    if (pendingTapTimer !== null) {
      clearTimeout(pendingTapTimer);
      pendingTapTimer = null;
    }
    if (pendingTapReplayFrame !== null) {
      cancelAnimationFrame(pendingTapReplayFrame);
      pendingTapReplayFrame = null;
    }
  };

  /** Header cell for a visible column index, used to read a rendered width. */
  const headerCellAt = (colIndex: number): HTMLElement | undefined => {
    const headerRow = grid._headerRowEl ?? grid.findHeaderRow?.();
    return headerRow?.querySelectorAll<HTMLElement>('.cell')[colIndex];
  };

  const resizeHandleFor = (col: ColumnInternal | undefined): HTMLElement | null => {
    if (!col) return null;
    const visibleColumns = grid._visibleColumns;
    let index = visibleColumns.indexOf(col);
    if (index < 0 && !grid._columns.includes(col)) {
      index = visibleColumns.findIndex((candidate) => candidate.field === col.field);
    }
    return index < 0 ? null : (headerCellAt(index)?.querySelector<HTMLElement>('.resize-handle') ?? null);
  };

  /** A column's width: rendered, else configured, else measured from its header cell (parsed when off-window). */
  const widthOf = (col: ColumnInternal | undefined): number => {
    if (!col) return 0;
    if (col.__renderedWidth != null) return col.__renderedWidth;
    if (typeof col.width === 'number') return col.width;
    return (
      headerCellAt(grid._visibleColumns.indexOf(col))?.getBoundingClientRect().width ??
      (parseFloat(col.width as string) || 0)
    );
  };

  const liveResizeColumnIndex = (state: ResizeState): number => {
    const columnIndex = state.column ? grid._visibleColumns.indexOf(state.column) : -1;
    if (columnIndex >= 0) return columnIndex;
    if (state.field == null) return state.colIndex;
    return grid._visibleColumns.findIndex((candidate) => candidate.field === state.field);
  };

  const liveResizeColumn = (state: ResizeState): ColumnInternal | undefined => {
    const visibleColumns = grid._visibleColumns;
    const columnIndex = state.column ? visibleColumns.indexOf(state.column) : -1;
    if (columnIndex >= 0) return state.column;
    if (state.column && grid._columns.includes(state.column)) return undefined;
    if (state.field == null) return visibleColumns[state.colIndex];
    return visibleColumns.find((candidate) => candidate.field === state.field);
  };

  /**
   * Single commit path shared by the drag, the step buttons and the numeric
   * input, so all three clamp identically and emit the same `column-resize`.
   */
  const commitWidth = (col: ColumnInternal | undefined, requested: number): number | null => {
    if (!col) return null;
    const width = Math.max(minWidthFor(col), requested);
    col.width = width;
    col.__userResized = true;
    col.__renderedWidth = width;
    if (pendingRaf == null) {
      pendingRaf = requestAnimationFrame(() => {
        pendingRaf = null;
        grid.updateTemplate?.();
      });
    }
    grid.dispatchEvent(new CustomEvent('column-resize', { detail: { field: col.field, width } }));
    return width;
  };

  const onMove = (e: PointerEvent) => {
    const state = resizeState;
    if (!state) return;
    const delta = e.clientX - state.startX;
    const col = liveResizeColumn(state);
    if (delta !== 0) {
      moved = true;
      if (frozenFlexibleColumns === null) {
        const headerRow = grid._headerRowEl ?? grid.findHeaderRow?.();
        const liveIndex = liveResizeColumnIndex(state);
        if (headerRow && liveIndex >= 0) freezeFlexibleColumns(liveIndex, headerRow);
      }
    }
    commitWidth(col, state.startWidth + delta);
  };
  let justFinishedResize = false;
  let frozenFlexibleColumns: Array<{
    column: ColumnInternal;
    field: string | undefined;
    width: number | string | undefined;
    renderedWidth: number | undefined;
    userResized: boolean;
  }> | null = null;
  /**
   * Swallow the `click` that follows a pointer gesture on the handle, so
   * resizing (or opening the width popover) never also sorts the column.
   */
  const suppressNextClick = (): void => {
    justFinishedResize = true;
    requestAnimationFrame(() => {
      justFinishedResize = false;
    });
  };
  const onUp = (hadResize: boolean) => {
    // Set flag to suppress click events that fire immediately after pointerup
    if (hadResize) suppressNextClick();
    if (prevCursor !== null) {
      document.documentElement.style.cursor = prevCursor;
      prevCursor = null;
    }
    if (prevUserSelect !== null) {
      document.body.style.userSelect = prevUserSelect;
      prevUserSelect = null;
    }
    resizeState = null;
    if (hadResize) frozenFlexibleColumns = null;
    // Trigger state change after resize completes
    if (hadResize && grid.requestStateChange) {
      grid.requestStateChange();
    }
    if (hadResize) {
      requestAnimationFrame(() => grid._schedulerRequestHeader());
    }
  };

  /**
   * Abort an in-flight resize: put the column back exactly as it was at
   * pointerdown and commit nothing.
   *
   * `onUp(true)` would persist the half-dragged width and fire
   * `requestStateChange()`, which is the opposite of what Escape and
   * `pointercancel` mean.
   */
  const onAbort = (): void => {
    restoreFrozenFlexibleColumns();
    const state = resizeState;
    if (state) {
      const col =
        (state.column
          ? grid._visibleColumns.indexOf(state.column) >= 0
            ? state.column
            : grid._columns.indexOf(state.column) >= 0
              ? state.column
              : undefined
          : undefined) ??
        (state.field == null
          ? grid._visibleColumns[state.colIndex] ?? grid._columns[state.colIndex]
          : grid._visibleColumns.find((candidate) => candidate.field === state.field) ??
            grid._columns.find((candidate) => candidate.field === state.field));
      if (col) {
        col.width = state.startConfiguredWidth;
        col.__renderedWidth = state.startRenderedWidth;
        col.__userResized = state.startUserResized;
        grid.updateTemplate?.();
        grid.dispatchEvent(new CustomEvent('column-resize', { detail: { field: col.field, width: state.startWidth } }));
      }
      // The user was dragging, not clicking — still swallow the trailing click
      // so aborting on a header does not also trigger a sort.
      suppressNextClick();
    }
    // `false` — restore cursor/user-select and clear state without committing.
    onUp(false);
    requestAnimationFrame(() => grid._schedulerRequestHeader());
  };

  /**
   * Freeze all flexible (non-explicitly-sized) columns to their current rendered
   * pixel widths. This prevents CSS Grid `fr` redistribution from shifting
   * neighboring columns while the user drags a resize handle.
   */
  function freezeFlexibleColumns(colIndex: number, headerRow: HTMLElement): void {
    frozenFlexibleColumns = [];
    const cells = headerRow.querySelectorAll<HTMLElement>('.cell');
    for (let i = 0; i < grid._visibleColumns.length; i++) {
      if (i === colIndex) continue;
      const col = grid._visibleColumns[i];
      // Only freeze columns that are currently flexible (no explicit width)
      if (col.width == null && !col.__userResized) {
        const cellEl = cells[i];
        const rendered = cellEl?.getBoundingClientRect().width;
        if (rendered) {
          frozenFlexibleColumns.push({
            column: col,
            field: col.field,
            width: col.width,
            renderedWidth: col.__renderedWidth,
            userResized: col.__userResized ?? false,
          });
          col.width = Math.round(rendered);
          col.__userResized = true;
          col.__renderedWidth = col.width;
        }
      }
    }
  }

  function restoreFrozenFlexibleColumns(): void {
    if (frozenFlexibleColumns === null) return;
    let restored = false;
    for (const snapshot of frozenFlexibleColumns) {
      const live =
        grid._columns.includes(snapshot.column)
          ? snapshot.column
          : snapshot.field == null
            ? undefined
            : grid._columns.find((candidate) => candidate.field === snapshot.field);
      if (!live) continue;
      live.width = snapshot.width;
      live.__renderedWidth = snapshot.renderedWidth;
      live.__userResized = snapshot.userResized;
      restored = true;
    }
    frozenFlexibleColumns = null;
    if (restored) grid.updateTemplate?.();
  }

  function resetColumn(col: ColumnInternal | undefined): void {
    if (!col) return;

    // A `dblclick` reset lands while the second tap's popover is still pending.
    const replayHeader = pendingTapTimer !== null || pendingTapReplayFrame !== null;
    cancelPendingTap();

    // A reset updates the template in place, without a config merge to restore fixed widths.
    col.__userResized = false;
    col.__renderedWidth = undefined;
    col.width =
      col.__originalWidth ??
      (grid.effectiveConfig?.fitMode === 'fixed' ? (col.__defaultWidth = minWidthFor(col, 80)) : undefined);

    grid.updateTemplate?.();
    grid.requestStateChange?.();
    grid.dispatchEvent(new CustomEvent('column-resize-reset', { detail: { field: col.field, width: col.width } }));
    if (replayHeader) requestAnimationFrame(() => grid._schedulerRequestHeader());
  }

  /**
   * Open the non-drag width control (WCAG 2.2 SC 2.5.7). Reached by *tapping*
   * the resize handle instead of dragging it, so a single-pointer user gets the
   * same capability without a press-hold-move-release gesture.
   */
  function openWidthPopover(col: ColumnInternal | undefined, anchor: HTMLElement): void {
    // A re-render during the tap delay (e.g. a column window move) replaced the header and its handle.
    if (!col || !anchor.isConnected) return;
    // Resolved per use against all columns: a column window move (ColumnVirtualization) re-indexes or
    // drops the rendered ones, and a config re-merge clones them (#641).
    const live = (c: ColumnInternal) => grid._columns[indexOfColumn(grid._columns, c)];
    widthPopover ??= createSizePopover<ColumnInternal>({
      id: 'tbw-column-size-popover',
      getSize: (c) => widthOf(live(c)),
      setSize: (c, width) => {
        commitWidth(live(c), width);
        grid.requestStateChange?.();
      },
      reset: (c) => resetColumn(live(c)),
      getLabel: columnWidthLabel,
      getHost: () => grid,
    });
    widthPopover.open(col, anchor);
  }

  return {
    get isResizing() {
      return resizeState !== null || justFinishedResize;
    },
    start(rawEvent, colIndex, cell, captureTarget) {
      const e = toPointerEvent(rawEvent);
      rawEvent.preventDefault();

      // A second start() while a drag is in flight would orphan the first
      // gesture's listeners and pointer capture.
      cancelDrag?.();
      cancelDrag = null;
      cancelPendingTap();
      moved = false;
      restoreFrozenFlexibleColumns();

      // Use the column's configured/rendered width, not the cell's bounding rect.
      // The bounding rect can be incorrect if CSS grid-column spanning is in effect
      // (e.g., when previous columns are display:none and this cell spans multiple tracks).
      const col = grid._visibleColumns[colIndex];
      // Only use numeric widths; string widths (e.g., "100px", "20%") fall back to bounding rect
      const colWidth = typeof col?.width === 'number' ? col.width : undefined;
      const startWidth = col?.__renderedWidth ?? colWidth ?? cell.getBoundingClientRect().width;
      resizeState = {
        startX: e.clientX,
        colIndex,
        field: col?.field,
        column: col,
        startWidth,
        startConfiguredWidth: col?.width,
        startRenderedWidth: col?.__renderedWidth,
        startUserResized: col?.__userResized ?? false,
      };
      if (prevCursor === null) prevCursor = document.documentElement.style.cursor;
      document.documentElement.style.cursor = 'e-resize';
      if (prevUserSelect === null) prevUserSelect = document.body.style.userSelect;
      document.body.style.userSelect = 'none';

      const target = captureTarget ?? cell;
      cancelDrag = startPointerDrag(e, target, {
        onMove,
        onEnd: () => {
          cancelDrag = null;
          if (moved) {
            onUp(true);
            return;
          }
          // Pressed and released without moving — a tap, not a drag. Nothing
          // changed, so commit nothing and offer the click-only width control
          // instead (WCAG 2.2 SC 2.5.7).
          suppressNextClick();
          onUp(false);
          pendingTapTimer = setTimeout(() => {
            pendingTapTimer = null;
            const headerRow = grid._headerRowEl ?? grid.findHeaderRow?.();
            const anchor = headerRow
              ? resizeHandleFor(col)
              : target instanceof HTMLElement && target.isConnected
                ? target
                : null;
            if (anchor) openWidthPopover(col, anchor);
            grid._schedulerRequestHeader();
            pendingTapReplayFrame = requestAnimationFrame(() => {
              pendingTapReplayFrame = null;
              if (!widthPopover?.element || widthPopover.element.hidden) return;
              const currentHeaderRow = grid._headerRowEl ?? grid.findHeaderRow?.();
              if (!currentHeaderRow) return;
              const currentAnchor = resizeHandleFor(col);
              if (currentAnchor) {
                openWidthPopover(col, currentAnchor);
              } else {
                widthPopover?.close();
              }
            });
          }, DOUBLE_CLICK_WINDOW_MS);
        },
        onCancel: () => {
          cancelDrag = null;
          onAbort();
        },
      });
    },
    resetColumn: (colIndex) => resetColumn(grid._visibleColumns[colIndex]),
    setColumnWidth(colIndex, width) {
      if (commitWidth(grid._visibleColumns[colIndex], width) == null) return;
      grid.requestStateChange?.();
    },
    getColumnWidth: (colIndex) => widthOf(grid._visibleColumns[colIndex]),
    dispose() {
      // Tear down an in-flight drag first, or its pointer capture and listeners
      // outlive the grid. The returned canceller is idempotent.
      cancelDrag?.();
      cancelDrag = null;
      onUp(resizeState !== null);
      cancelPendingTap();
      widthPopover?.dispose();
      widthPopover = null;
      // Drop any in-flight template update — the grid (or its DOM) is going
      // away, so the queued `updateTemplate()` would run against stale refs.
      if (pendingRaf != null) {
        cancelAnimationFrame(pendingRaf);
        pendingRaf = null;
      }
    },
  };
}
