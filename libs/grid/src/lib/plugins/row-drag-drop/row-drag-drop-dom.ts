import { GridClasses } from '../../core/constants';
import { isOwnTarget } from '../../core/internal/utils';
import { createAutoScroller, type AutoScroller } from '../shared/drag-drop-protocol';
import type { RowDragDropConfig } from './types';

/** Resolve a row's data index, rejecting rows owned by nested grids. */
export function getRowIndex(host: Element | null | undefined, rowEl: HTMLElement): number {
  if (!isOwnTarget(host, rowEl)) return -1;
  const cell = rowEl.querySelector(':scope > .cell[data-row]');
  return cell ? parseInt(cell.getAttribute('data-row') ?? '-1', 10) : -1;
}

/** Return this grid's body rows and its StickyRows clones, excluding nested grids. */
export function ownRows(body: HTMLElement | null | undefined, selector = '.data-grid-row'): HTMLElement[] {
  if (!body) return [];
  const sticky = body.parentElement?.querySelector<HTMLElement>(':scope > .tbw-sticky-rows');
  const scopes = sticky ? [sticky, body] : [body];
  return scopes.flatMap((scope) => Array.from(scope.querySelectorAll<HTMLElement>(`:scope > ${selector}`)));
}

/** Auto-scroller for the grid's viewport; `null` before the grid has rendered one. */
export function createGridAutoScroller(
  gridEl: HTMLElement,
  container: HTMLElement | null | undefined,
  options: RowDragDropConfig['autoScroll'],
): AutoScroller | null {
  const viewport = gridEl.querySelector<HTMLElement>('.rows-viewport');
  if (!viewport) return null;
  return createAutoScroller(
    viewport,
    typeof options === 'object' ? options : undefined,
    (active) => gridEl.classList.toggle('tbw-grid--auto-scrolling', active),
    container ?? viewport,
  );
}

/** Mark `rowEl` as the drop target, with the indicator on its upper or lower edge. */
export function applyDropPositionClasses(
  body: HTMLElement | null | undefined,
  rowEl: HTMLElement | null,
  isBefore: boolean,
): void {
  clearDropTargetClasses(body);
  if (!rowEl) return;
  rowEl.classList.add('drop-target');
  rowEl.classList.toggle('drop-before', isBefore);
  rowEl.classList.toggle('drop-after', !isBefore);
}

export function clearDropTargetClasses(body: HTMLElement | null | undefined): void {
  for (const row of ownRows(body, '.data-grid-row.drop-target')) {
    row.classList.remove('drop-target', 'drop-before', 'drop-after');
  }
}

export function clearDragClasses(body: HTMLElement | null | undefined): void {
  for (const row of ownRows(body)) {
    row.classList.remove(GridClasses.DRAGGING, 'drop-target', 'drop-before', 'drop-after');
  }
}
