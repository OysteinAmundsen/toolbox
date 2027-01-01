/**
 * Central keyboard handler attached to the host element. Manages navigation, paging,
 * and edit lifecycle triggers while respecting active form field interactions.
 */
import { FOCUSABLE_EDITOR_SELECTOR, GridClasses } from '../constants';
import type { CellClickEvent } from '../plugin/types';
import type { CellActivateTrigger, ColumnConfig, GridHost, ScrollToRowOptions } from '../types';
import { getScrollAnimator, isMotionEnabled } from './scroll-animator';
import { clearCellFocus, indexOfColumn, isHeaderControlEvent, isOwnTarget, isRTL } from './utils';
import { readCellField } from './value-accessor';
import { fromVirtualScrollTop, getRowIndexAtOffset, toVirtualScrollTop } from './virtualization';

/** Commit active row edit if the editing plugin provides this method. */
function tryCommitEdit(grid: GridHost): void {
  if (typeof grid.commitActiveRowEdit === 'function') grid.commitActiveRowEdit();
}

function isFormField(el: HTMLElement | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return true;
  if (el.isContentEditable) return true;
  return false;
}

/** True while a row-scoped edit session is active. */
function isRowEditing(grid: GridHost): boolean {
  return (grid._activeEditRows ?? -1) !== -1;
}

// #region Keyboard Handler
/**
 * Guard chain deciding whether this keydown belongs to something other than
 * cell navigation and must be left alone.
 */
function shouldIgnoreKeyDown(grid: GridHost, e: KeyboardEvent, target: HTMLElement | null): boolean {
  // Keyboard events whose target lives inside the grid host but OUTSIDE the
  // rows body (toolpanel inputs/buttons, shell-header controls, light-DOM
  // children of <tbw-grid>) own their own keyboard interactions. Treating
  // ArrowUp/ArrowDown/Enter on such a target as cell navigation steals the
  // user's actual interaction target on the very next render cycle.
  // Cells and the grid host itself remain valid navigation targets.
  if (target && target !== grid && !target.closest?.('.rows-body')) return true;
  // Same for a control rendered in a header cell (filter input, button): column navigation may
  // re-render the header (a column window reveal, #640) and detach it mid-key.
  if (isHeaderControlEvent(e)) return true;

  if (isFormField(target)) {
    switch (e.key) {
      // Home/End and horizontal arrows navigate within the text input; Enter
      // and Escape are handled by the input's own handlers first.
      case 'Home':
      case 'End':
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'Enter':
      case 'Escape':
        return true;
      case 'ArrowUp':
      case 'ArrowDown':
        // Number spinners own the vertical arrows; other fields fall through.
        if ((target as HTMLInputElement).tagName === 'INPUT' && (target as HTMLInputElement).type === 'number') {
          return true;
        }
        break;
    }
  }

  const colType = grid._visibleColumns[grid._focusCol]?.type;
  return isRowEditing(grid) && colType === 'select' && (e.key === 'ArrowDown' || e.key === 'ArrowUp');
}

/**
 * Tab / Shift+Tab: advance one cell, wrapping to the next/previous row. Returns `false` (default
 * NOT prevented) past the last/first cell or with no rows, so Tab leaves the grid (#746, SC 2.1.2).
 */
function navigateTab(grid: GridHost, e: KeyboardEvent, maxRow: number): boolean {
  if (maxRow < 0) return false;
  const step = e.shiftKey ? -1 : 1;
  if (!stepColumn(grid, step)) {
    if (!e.shiftKey) {
      tryCommitEdit(grid);
      if (grid._focusRow >= maxRow) return false;
    } else {
      if (grid._focusRow <= 0) return false;
      if (grid._activeEditRows === grid._focusRow) tryCommitEdit(grid);
    }
    if (!focusEdgeColumn(grid, e.shiftKey, grid._focusRow + step)) return false;
  }
  e.preventDefault();
  return true;
}

/**
 * ArrowLeft/ArrowRight. `towardEnd` is the LOGICAL direction (ArrowRight); in
 * RTL the physical arrow maps to the opposite column index.
 */
function navigateHorizontal(grid: GridHost, e: KeyboardEvent, towardEnd: boolean): void {
  const forward = isRTL(grid) ? !towardEnd : towardEnd;
  stepColumn(grid, forward ? 1 : -1);
  e.preventDefault();
}

// #region Column stepping
// Column windowing (ColumnVirtualization) renders a window plus always-rendered pinned columns, so
// `_focusCol ± 1` skips every column outside the window or jumps into a pinned one (#633, #640).
// Horizontal moves step the full visible list by column identity (columns may share a field);
// `_focusColumn` reveals and resolves the target. Hosts without it (unit-test mocks) step the
// rendered index.

/** Visible columns in display order, never narrowed by column windowing. */
function fullColumns(grid: GridHost): readonly ColumnConfig[] {
  return grid._focusColumn ? (grid._columns ?? []).filter((c) => !c.hidden) : grid._visibleColumns;
}

/** Walk from the original position, even if the layout now hides the focused field. */
function displayedColumn(grid: GridHost, columns: readonly ColumnConfig[], index: number, step: number): number {
  const filters = grid.query?.<(field: string) => boolean>('navigation:skip-field');
  while (columns[index] && filters?.some((skip) => skip(columns[index].field))) index += step;
  return columns[index] ? index : -1;
}

/** Focus `columns[index]` (a {@link fullColumns} list). */
function focusFullColumn(grid: GridHost, columns: readonly ColumnConfig[], index: number): void {
  if (grid._focusColumn) grid._focusColumn(columns[index]);
  else grid._focusCol = index;
}

/** Move focus `delta` columns; `false` (focus unchanged) past either end. */
function stepColumn(grid: GridHost, delta: number): boolean {
  const columns = fullColumns(grid);
  const focused = grid._visibleColumns[grid._focusCol];
  const from = grid._focusColumn ? (focused ? indexOfColumn(columns, focused) : -1) : grid._focusCol;
  if (from < 0) return false;
  const to = displayedColumn(grid, columns, from + delta, delta);
  if (to < 0) return false;
  focusFullColumn(grid, columns, to);
  return true;
}

/** Focus the first or last displayed column. Only wrap to another row if it has a target. */
function focusEdgeColumn(grid: GridHost, toEnd: boolean, row: number): 'edge' | 'inset' | undefined {
  const columns = fullColumns(grid);
  const edge = toEnd ? columns.length - 1 : 0;
  const index = displayedColumn(grid, columns, edge, toEnd ? -1 : 1);
  if (index < 0) return;
  grid._focusRow = row;
  focusFullColumn(grid, columns, index);
  return index === edge ? 'edge' : 'inset';
}
// #endregion

/** Commit any active row edit before resolving the first/last row. */
function rowEdgeAfterCommit(grid: GridHost, maxRow: number, toEnd: boolean): number {
  if (isRowEditing(grid)) tryCommitEdit(grid);
  return toEnd ? maxRow : 0;
}

/** ArrowUp/ArrowDown: one row, or the first/last row with Ctrl/Cmd. */
function navigateVertical(grid: GridHost, e: KeyboardEvent, maxRow: number, down: boolean): void {
  if (e.ctrlKey || e.metaKey) grid._focusRow = rowEdgeAfterCommit(grid, maxRow, down);
  else {
    if (isRowEditing(grid)) tryCommitEdit(grid);
    grid._focusRow = down ? Math.min(maxRow, grid._focusRow + 1) : Math.max(0, grid._focusRow - 1);
  }
  e.preventDefault();
}

/**
 * PageUp/PageDown target: one viewport of rows (less any overlay band), so an
 * unconstrained grid pages straight to its edge. 20 rows until layout exists.
 */
function pageTargetRow(grid: GridHost, maxRow: number, down: boolean): number {
  const from = grid._focusRow;
  const virt = grid._virtualization;
  const viewportH = virt?.viewportEl?.clientHeight ?? virt?.container?.clientHeight ?? 0;
  const offsets = grid._pluginManager?.getVerticalScrollOffsets(from);
  const usable = viewportH - Math.max(0, offsets?.top ?? 0) - Math.max(0, offsets?.bottom ?? 0);
  const pc = virt?.variableHeights ? virt.positionCache : null;
  let target: number;
  if (usable > 0 && pc?.[from]) {
    target = getRowIndexAtOffset(pc, pc[from].offset + (down ? usable : -usable));
    // A row taller than the viewport would otherwise pin focus in place.
    if (target === from) target = from + (down ? 1 : -1);
  } else {
    const rowH = virt?.rowHeight ?? 0;
    const step = usable > 0 && rowH > 0 ? Math.max(1, Math.floor(usable / rowH)) : 20;
    target = from + (down ? step : -step);
  }
  return Math.max(0, Math.min(maxRow, target));
}

/** Home/End (plus Ctrl/Cmd variants which also jump to the first/last row). */
function navigateRowEdge(grid: GridHost, e: KeyboardEvent, maxRow: number, toEnd: boolean, smooth: boolean): void {
  const row = e.ctrlKey || e.metaKey ? rowEdgeAfterCommit(grid, maxRow, toEnd) : grid._focusRow;
  const target = focusEdgeColumn(grid, toEnd, row);
  if (!target) return;
  e.preventDefault();
  // Scrolling to a collapsed edge can move the target outside the rendered column window.
  if (target === 'edge')
    ensureCellVisible(grid, toEnd ? { forceScrollRight: true, smooth } : { forceScrollLeft: true, smooth });
  else ensureCellVisible(grid, { smooth });
}

/**
 * Dispatch the unified, cancelable `cell-activate` event — ONE payload shape for
 * pointer (`grid.ts#_dispatchCellClick`) and keyboard (Enter) activation, both
 * bubbling + composed. Returns the activation detail (without `trigger`, reused as
 * the plugin `CellClickEvent`), or `undefined` when a listener cancelled it.
 */
export function dispatchCellActivate(
  grid: GridHost,
  rowIndex: number,
  colIndex: number,
  cellEl: HTMLElement | null,
  trigger: CellActivateTrigger,
  originalEvent: MouseEvent | KeyboardEvent,
): CellClickEvent | undefined {
  const column = grid._visibleColumns[colIndex];
  const row = grid._rows[rowIndex];
  const field = column?.field ?? '';
  const detail = {
    row,
    rowIndex,
    colIndex,
    column,
    field,
    value: field && row ? readCellField(row, field) : undefined,
    cellEl,
    originalEvent,
  } as CellClickEvent;
  const activateEvent = new CustomEvent('cell-activate', {
    cancelable: true,
    bubbles: true,
    composed: true,
    detail: { ...detail, trigger },
  });
  grid.dispatchEvent(activateEvent);
  return activateEvent.defaultPrevented ? undefined : detail;
}

export function handleGridKeyDown(grid: GridHost, e: KeyboardEvent): void {
  const path = e.composedPath?.() ?? [];
  const target = (path.length ? path[0] : e.target) as HTMLElement | null;

  // A key pressed inside a nested grid (its host, or any cell/editor within it)
  // bubbles up here through the light DOM; it belongs to that grid and its
  // plugins, so neither our plugins nor our navigation may act on it (#585).
  // Resolved from the EVENT (dispatch-time path): the child's own handler ran
  // first and may already have torn the target out of the DOM.
  if (!isOwnTarget(grid._hostElement, e)) return;

  // Dispatch to plugin system first - if any plugin handles it, stop here
  if (grid._pluginManager?.onKeyDown(e)) return;

  // A plugin can re-render the body cell the key came from (ColumnVirtualization revealing an
  // off-window focused column, #633): it was a navigation target, so navigate from the host instead.
  const navTarget = target?.isConnected === false && target.hasAttribute?.('data-row') ? grid : target;
  if (shouldIgnoreKeyDown(grid, e, navTarget)) return;

  // Still parked: the focused column is scrolled out of a column window and the key came from a
  // control or the header, so there is no rendered focused cell to navigate from (#633).
  if (grid._focusCol < 0) return;

  const maxRow = grid._rows.length - 1;
  // Single presses follow the browser's smooth-scrolling setting. A held key, or any key while editing
  // (decided before the key commits the edit), stays instant so the focused row never trails out of
  // view (SC 2.4.11).
  const smooth = !e.repeat && !isRowEditing(grid) && !grid._isGridEditMode;

  switch (e.key) {
    case 'Tab':
      if (!navigateTab(grid, e, maxRow)) return;
      break;
    case 'ArrowDown':
      navigateVertical(grid, e, maxRow, true);
      break;
    case 'ArrowUp':
      navigateVertical(grid, e, maxRow, false);
      break;
    case 'ArrowRight':
      navigateHorizontal(grid, e, true);
      break;
    case 'ArrowLeft':
      navigateHorizontal(grid, e, false);
      break;
    case 'Home':
      navigateRowEdge(grid, e, maxRow, false, smooth);
      return;
    case 'End':
      navigateRowEdge(grid, e, maxRow, true, smooth);
      return;
    case 'PageDown':
      grid._focusRow = pageTargetRow(grid, maxRow, true);
      e.preventDefault();
      break;
    case 'PageUp':
      grid._focusRow = pageTargetRow(grid, maxRow, false);
      e.preventDefault();
      break;
    // NOTE: Enter is normally handled by EditingPlugin. If no plugin handled
    // it, dispatch the unified cell-activate event for custom handling.
    case 'Enter': {
      const rowIndex = grid._focusRow;
      const colIndex = grid._focusCol;
      const cellEl = grid.querySelector<HTMLElement>(`[data-row="${rowIndex}"][data-col="${colIndex}"]`);
      if (!dispatchCellActivate(grid, rowIndex, colIndex, cellEl, 'keyboard', e)) {
        e.preventDefault();
        return;
      }
      break;
    }
    default:
      return;
  }
  ensureCellVisible(grid, { smooth });
}
// #endregion

// #region Cell Visibility
/**
 * Options for ensureCellVisible to control scroll behavior.
 */
interface EnsureCellVisibleOptions {
  /** Force scroll to the leftmost position (for Home key) */
  forceScrollLeft?: boolean;
  /** Force scroll to the rightmost position (for End key) */
  forceScrollRight?: boolean;
  /** Force horizontal scroll even in edit mode (for Tab navigation) */
  forceHorizontalScroll?: boolean;
  /** Animate the vertical scroll per the user's settings (single key presses; never while editing) */
  smooth?: boolean;
}

/**
 * Scroll the virtualized container so row `rowIndex` lands inside the visible
 * band — shared by keyboard navigation (`'nearest'`) and `grid.scrollToRow()`.
 *
 * Row geometry comes from the position cache when variable heights are on.
 * Above the browser height cap (#326) native `scrollTop` is in clamped spacer
 * space, so it is translated into virtual row-content space for the
 * comparison and back into native space when writing (identity below the cap).
 *
 * Plugins that paint over the viewport (sticky rows) report the space they
 * obscure via `getVerticalScrollOffsets`, so the row lands clear of the
 * overlay instead of underneath it — WCAG 2.2 SC 2.4.11 Focus Not Obscured.
 */
export function scrollRowIntoView(grid: GridHost, rowIndex: number, options?: ScrollToRowOptions): void {
  const virt = grid._virtualization;
  if (!virt?.enabled) return;
  // container is the faux scrollbar element that handles actual scrolling;
  // viewportEl is the visible area element that has the correct height.
  const scrollEl = virt.container as HTMLElement | undefined;
  const totalRows = grid._rows.length;
  if (!scrollEl || !totalRows) return;

  const idx = Math.max(0, Math.min(rowIndex, totalRows - 1));
  const pc = virt.variableHeights ? virt.positionCache : null;
  const rowTop = pc?.[idx] ? pc[idx].offset : idx * virt.rowHeight;
  const rowH = pc?.[idx] ? pc[idx].height : virt.rowHeight;

  const viewportH = virt.viewportEl?.clientHeight ?? scrollEl.clientHeight ?? 0;
  if (viewportH <= 0) return;

  const offsets = grid._pluginManager?.getVerticalScrollOffsets(idx) ?? { top: 0, bottom: 0 };
  if (offsets.skipScroll) return;
  // While an animation runs, a smooth request measures from where it is heading; anything else
  // stops it and measures from where it is (a held key must not wait for an old glide).
  const animator = getScrollAnimator(scrollEl);
  // An explicit `behavior: 'smooth'` still yields to the user's motion preference and browser setting.
  const smooth = options?.behavior === 'smooth' && isMotionEnabled(grid);
  if (!smooth) animator.stop();
  // A malformed or oversized report must never invert the visible band.
  const obscuredTop = Math.max(0, offsets.top);
  const usableH = viewportH - obscuredTop - Math.max(0, offsets.bottom);
  if (usableH <= 0) return;

  const viewTop = toVirtualScrollTop(animator.target ?? scrollEl.scrollTop, virt.scrollMapping) + obscuredTop;
  const rowBottom = rowTop + rowH;

  let target: number;
  switch (options?.align) {
    case 'start':
      target = rowTop - obscuredTop;
      break;
    case 'center':
      target = rowTop - obscuredTop - usableH / 2 + rowH / 2;
      break;
    case 'end':
      target = rowBottom - usableH - obscuredTop;
      break;
    default:
      // 'nearest': already fully visible → no scroll; else minimum movement.
      if (rowTop >= viewTop && rowBottom <= viewTop + usableH) return;
      target = rowTop < viewTop ? rowTop - obscuredTop : rowBottom - usableH - obscuredTop;
  }

  // Translate from virtual row-content space into native scrollTop (clamped spacer space).
  const nativeTarget = fromVirtualScrollTop(Math.max(0, target), virt.scrollMapping);

  animator.to(nativeTarget, smooth);
}

/**
 * Resolve the rendered cell for the focused row/col, or `undefined` when the
 * focused row is outside the current virtual window.
 */
function findFocusedCell(grid: GridHost): { rowEl: HTMLElement | null; cell: HTMLElement } | undefined {
  const rowIndex = grid._focusRow;
  // -1: the focused column is scrolled out of a column window, so no rendered cell holds focus.
  if (grid._focusCol < 0) return undefined;
  const vStart = grid._virtualization.start ?? 0;
  const vEnd = grid._virtualization.end ?? grid._rows.length;
  if (rowIndex < vStart || rowIndex >= vEnd) return undefined;

  // Own rows only (`:scope >`): a nested grid's rows would shift the index (#581).
  const rowEl = grid._bodyEl.querySelectorAll(':scope > .data-grid-row')[rowIndex - vStart] as HTMLElement | null;
  // Try exact column match first, then query by data-col, then fall back to the
  // first cell (full-width group rows).
  let cell = rowEl?.children[grid._focusCol] as HTMLElement | undefined;
  if (!cell || !cell.classList?.contains('cell')) {
    cell = (rowEl?.querySelector(`:scope > .cell[data-col="${grid._focusCol}"]`) ??
      rowEl?.querySelector(':scope > .cell[data-col]')) as HTMLElement | undefined;
  }
  return cell ? { rowEl: rowEl ?? null, cell } : undefined;
}

/** Horizontal: bring the focused cell into the `.tbw-scroll-area` viewport. */
function scrollCellIntoViewHorizontally(
  grid: GridHost,
  rowEl: HTMLElement | null,
  cell: HTMLElement,
  options?: EnsureCellVisibleOptions,
): void {
  const scrollArea = grid.querySelector('.tbw-scroll-area') as HTMLElement | null;
  if (!scrollArea) return;
  // Focus moves win over a running wheel glide, which could carry the focused cell out of view.
  getScrollAnimator(scrollArea, true).stop();

  // Home/End can force a scroll to the physical edge.
  if (options?.forceScrollLeft) {
    scrollArea.scrollLeft = 0;
    return;
  }
  if (options?.forceScrollRight) {
    const maxScroll = scrollArea.scrollWidth - scrollArea.clientWidth;
    scrollArea.scrollLeft = isRTL(scrollArea) ? -maxScroll : maxScroll;
    return;
  }

  // Plugins (e.g. pinned columns) report how much of the scroll area they
  // obscure, and whether the focused cell should skip scrolling entirely
  // (pinned cells are always visible).
  const offsets = grid._pluginManager?.getHorizontalScrollOffsets(rowEl ?? undefined, cell) ?? { left: 0, right: 0 };
  if (offsets.skipScroll) return;

  const cellRect = cell.getBoundingClientRect();
  const scrollAreaRect = scrollArea.getBoundingClientRect();
  const cellLeft = cellRect.left - scrollAreaRect.left + scrollArea.scrollLeft;
  const cellRight = cellLeft + cellRect.width;
  const visibleLeft = scrollArea.scrollLeft + offsets.left;
  const visibleRight = scrollArea.scrollLeft + scrollArea.clientWidth - offsets.right;
  if (cellLeft < visibleLeft) {
    scrollArea.scrollLeft = cellLeft - offsets.left;
  } else if (cellRight > visibleRight) {
    scrollArea.scrollLeft = cellRight - scrollArea.clientWidth + offsets.right;
  }
}

/** Move real DOM focus to the editor, the cell, or the grid host. */
function applyFocusTarget(grid: GridHost, cell: HTMLElement, isEditing: boolean): void {
  if (isEditing && cell.classList.contains(GridClasses.EDITING)) {
    // Editing cell: focus the editor input inside it
    const focusTarget = cell.querySelector(FOCUSABLE_EDITOR_SELECTOR) as HTMLElement | null;
    if (focusTarget && document.activeElement !== focusTarget) {
      try {
        focusTarget.focus({ preventScroll: true });
      } catch {
        /* empty */
      }
    }
    return;
  }

  if (isEditing) {
    // Active edit row but this cell isn't the editing cell — focus it so Tab
    // navigation within the row can attach editors.
    if (cell.contains(document.activeElement)) return;
    if (!cell.hasAttribute('tabindex')) cell.setAttribute('tabindex', '-1');
    try {
      cell.focus({ preventScroll: true });
    } catch {
      /* empty */
    }
    return;
  }

  // NOT editing: keep focus on the grid element (tabindex=0) rather than
  // individual cells. In a virtualized grid, cells can be detached by
  // subsequent render cycles (e.g., SelectionPlugin's requestAfterRender
  // → RAF → row recycling). A detached focused cell causes activeElement
  // to revert to <body>, breaking keyboard navigation.
  // Visual focus is managed by the .cell-focus CSS class + data-has-focus.
  //
  // BUT: don't steal focus from a real focused descendant (toolpanel
  // input, shell-header button, registered overlay control). Cell focus
  // is virtual; if the user is actively typing in a non-cell input, we
  // must leave that input alone. We only reclaim focus when nothing
  // meaningful inside the grid currently holds it (active element is
  // outside grid, on the grid host itself, or on a bare cell).
  const active = document.activeElement;
  const meaningful =
    active instanceof HTMLElement &&
    active !== grid &&
    typeof grid.contains === 'function' &&
    grid.contains(active) &&
    !active.classList.contains('cell') &&
    !active.closest('.cell');
  if (!meaningful && active !== grid) {
    grid.focus({ preventScroll: true });
  }
}

/**
 * Scroll the viewport (virtualized or static) so the focused cell's row is visible
 * and apply visual focus styling / tabindex management.
 */
export function ensureCellVisible(grid: GridHost, options?: EnsureCellVisibleOptions): void {
  const isEditing = isRowEditing(grid) || !!grid._isGridEditMode;
  scrollRowIntoView(grid, grid._focusRow, options?.smooth && !isEditing ? { behavior: 'smooth' } : undefined);

  // Skip refreshVirtualWindow when in edit mode to avoid wiping editors
  const windowChanged = !isEditing && grid.refreshVirtualWindow(false);

  clearCellFocus(grid._bodyEl);
  // Clear previous aria-selected markers on own rows/cells only — a nested grid
  // (detail panel, cell renderer) owns its own markers (#581).
  grid._bodyEl
    .querySelectorAll(
      ':scope > .data-grid-row[aria-selected="true"], :scope > .data-grid-row > .cell[aria-selected="true"]',
    )
    .forEach((el) => {
      el.setAttribute('aria-selected', 'false');
    });

  // The scroll event that follows finds the window up to date, so plugins must repaint recycled
  // rows here: after the wipe above (it would undo Selection's marks), before the focus marker (#1077).
  if (windowChanged) grid._pluginManager?.onScrollRender();

  const focused = findFocusedCell(grid);
  // A long animated jump renders the row later: finish (horizontal scroll, DOM focus) once it lands,
  // unless focus has since left the grid — for a registered external control too, which
  // `applyFocusTarget` would steal back (a recycled cell only drops it to <body>). A newer request
  // that finds its cell replaces any older pending completion (e.g. Home during Ctrl+End).
  const scrollEl = grid._virtualization?.container as HTMLElement | undefined;
  const animator = scrollEl && getScrollAnimator(scrollEl);
  if (animator) {
    animator.settle =
      focused || animator.target === undefined
        ? undefined
        : () => {
            const active = document.activeElement;
            if (active && active !== document.body && !grid.contains(active)) return;
            ensureCellVisible(grid, { ...options, smooth: false });
          };
  }
  if (!focused) return;
  const { rowEl, cell } = focused;

  cell.classList.add('cell-focus');
  cell.setAttribute('aria-selected', 'true');

  // Skip horizontal scrolling in edit mode to prevent scroll jumps when editors
  // are created — unless forceHorizontalScroll is set (Tab while editing).
  if (!isEditing || options?.forceHorizontalScroll) {
    scrollCellIntoViewHorizontally(grid, rowEl, cell, options);
  }

  applyFocusTarget(grid, cell, isEditing);
}
// #endregion
