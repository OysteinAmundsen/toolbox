/**
 * What a rebuild put on screen while a row edit was open, compared with the source once the
 * edit is reverted: Editing restores the row without a `cell-change` (#1043).
 */
import { hasChildRows, isParentRow } from './tree-detect';
import type { TreeRow } from './types';

/** An expanded node's child rows, else whether the row is a parent. */
type Shown = readonly (TreeRow | null | undefined)[] | boolean;

/** Children per row as the view was built from. */
export type ShownChildren = Map<TreeRow, Shown>;

export function childrenToShow(
  row: TreeRow,
  childrenField: string,
  isExpanded: boolean,
  hasChildren?: (row: TreeRow) => boolean,
): Shown {
  const children = row[childrenField];
  return isExpanded && hasChildRows(children) ? children : isParentRow(row, childrenField, hasChildren);
}

function sameShown(a: Shown, b: Shown): boolean {
  if (typeof a === 'boolean' || typeof b === 'boolean') return a === b;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Whether the view is out of step with the source after the edit of `edited` was reverted:
 * the row was dropped (e.g. filtered out), it was kept on screen although its `parent` holds a
 * replacement, or the revert restored other children than those shown.
 */
export function isViewStale(
  shown: ShownChildren,
  edited: TreeRow,
  parent: TreeRow | undefined,
  rows: readonly unknown[],
  childrenField: string,
  current: (row: TreeRow) => Shown,
): boolean {
  if (!rows.includes(edited)) return true;
  const siblings = parent?.[childrenField];
  if (parent && !(Array.isArray(siblings) && siblings.includes(edited))) return true;
  for (const [row, was] of shown) if (!sameShown(was, current(row))) return true;
  return false;
}
