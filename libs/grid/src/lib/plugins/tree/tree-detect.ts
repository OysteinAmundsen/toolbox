/**
 * Tree Structure Auto-Detection
 *
 * Utilities for detecting hierarchical tree data structures.
 */

import type { TreeRow } from './types';

/** Whether a children value embeds at least one row (a slot cleared by `updateRow` holds none). */
export function hasChildRows(children: unknown): children is (TreeRow | null | undefined)[] {
  return Array.isArray(children) && children.some(Boolean);
}

/**
 * Whether a row is shown as a parent: embedded children, or lazy ones — reported by the custom
 * `hasChildren` predicate, else (default heuristic) by a truthy non-array value such as
 * `children: true`. A loading placeholder (ServerSide) is a leaf and never reaches `hasChildren`.
 */
export function isParentRow(row: TreeRow, childrenField: string, hasChildren?: (row: TreeRow) => boolean): boolean {
  const children = row[childrenField];
  if (hasChildRows(children)) return true;
  if (row.__loading === true) return false;
  return hasChildren ? hasChildren(row) : !Array.isArray(children) && !!children;
}

/**
 * Detects if the data has a tree structure by checking for children arrays.
 *
 * @param rows - The candidate root rows
 * @param childrenField - Field holding the children array / lazy indicator
 * @param hasChildren - Optional {@link TreeConfig.hasChildren} predicate. When
 *   supplied, a row it reports as a parent marks the data as a tree even if it
 *   carries no `childrenField` at all — the purely lazy case where children are
 *   only ever fetched through `loadChildren`.
 */
export function detectTreeStructure(
  rows: readonly TreeRow[],
  childrenField = 'children',
  hasChildren?: (row: TreeRow) => boolean,
): boolean {
  if (!Array.isArray(rows) || rows.length === 0) return false;

  // Check if any row has children (embedded array or lazy indicator)
  for (const row of rows) {
    // Loading placeholders (ServerSide) hold no data; never pass them to `hasChildren`.
    if (!row || row.__loading === true) continue;
    const children = row[childrenField];
    // Embedded children: non-empty array
    if (hasChildRows(children)) return true;
    // Lazy children: truthy non-array value (e.g. `true`, number > 0)
    if (children != null && !Array.isArray(children) && !!children) return true;
    // Predicate-only lazy children: no `childrenField` on the row at all.
    if (hasChildren?.(row)) return true;
  }

  return false;
}

/**
 * Attempts to infer the children field name from common patterns.
 * Returns the first field that contains an array with items.
 */
export function inferChildrenField(rows: readonly TreeRow[]): string | null {
  if (!Array.isArray(rows) || rows.length === 0) return null;

  const commonArrayFields = ['children', 'items', 'nodes', 'subRows', 'nested'];

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;

    for (const field of commonArrayFields) {
      const value = row[field];
      if (Array.isArray(value) && value.length > 0) {
        return field;
      }
    }
  }

  return null;
}

/**
 * Calculates the maximum depth of the tree.
 * Useful for layout calculations and virtualization.
 */
export function getMaxDepth(rows: readonly TreeRow[], childrenField = 'children', currentDepth = 0): number {
  if (!Array.isArray(rows) || rows.length === 0) return currentDepth;

  let maxDepth = currentDepth;

  for (const row of rows) {
    if (!row) continue;
    const children = row[childrenField];
    if (Array.isArray(children) && children.length > 0) {
      const childDepth = getMaxDepth(children as TreeRow[], childrenField, currentDepth + 1);
      if (childDepth > maxDepth) {
        maxDepth = childDepth;
      }
    }
  }

  return maxDepth;
}

/**
 * Counts total nodes in the tree (including all descendants).
 */
export function countNodes(rows: readonly TreeRow[], childrenField = 'children'): number {
  if (!Array.isArray(rows)) return 0;

  let count = 0;
  for (const row of rows) {
    if (!row) continue;
    count++;
    const children = row[childrenField];
    if (Array.isArray(children)) {
      count += countNodes(children as TreeRow[], childrenField);
    }
  }

  return count;
}
