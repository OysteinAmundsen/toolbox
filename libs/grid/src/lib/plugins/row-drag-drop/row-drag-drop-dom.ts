import { isOwnTarget } from '../../core/internal/utils';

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
