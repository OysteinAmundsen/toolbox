/**
 * Core Tree Data Logic
 *
 * Pure functions for tree flattening, expansion, and traversal.
 */

import type { HierarchyNode } from '../hierarchy';
import { hasChildRows } from './tree-detect';
import type { FlattenedTreeRow, TreeConfig, TreeRow } from './types';

/**
 * Generates a unique key for a row.
 * Uses row.id if available, otherwise generates from path.
 */
export function generateRowKey(row: TreeRow, index: number, parentKey: string | null): string {
  if (row.id !== undefined) return String(row.id);
  return parentKey ? `${parentKey}-${index}` : String(index);
}

/** Rows of one sibling list to visit, with their keys. Called once per list, parents before their children. */
export type TreeWalk = (
  rows: readonly TreeRow[],
  parentKey: string | null,
  parent: TreeRow | null,
) => { rows: readonly TreeRow[]; keyOf: (row: TreeRow, index: number) => string };

/** Keys from `id` / position only, for trees whose rows were never keyed before. */
const plainWalk: TreeWalk = (rows, parentKey) => ({
  rows,
  keyOf: (row, index) => generateRowKey(row, index, parentKey),
});

/**
 * Flattens a hierarchical tree into a flat array of rows with metadata.
 * Only includes children of expanded nodes.
 */
export function flattenTree(
  rows: readonly TreeRow[],
  config: TreeConfig,
  expandedKeys: Set<string>,
  parentKey: string | null = null,
  depth = 0,
): FlattenedTreeRow[] {
  const childrenField = config.childrenField ?? 'children';
  const result: FlattenedTreeRow[] = [];
  appendFlattenedRows(rows, childrenField, expandedKeys, parentKey, depth, result);
  return result;
}

function appendFlattenedRows(
  rows: readonly TreeRow[],
  childrenField: string,
  expandedKeys: Set<string>,
  parentKey: string | null,
  depth: number,
  result: FlattenedTreeRow[],
): void {
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const key = generateRowKey(row, i, parentKey);
    const children = row[childrenField];
    const hasChildren = hasChildRows(children);
    const isExpanded = expandedKeys.has(key);

    result.push({
      key,
      data: row,
      depth,
      hasChildren,
      isExpanded,
      parentKey,
      posInSet: i + 1,
      setSize: rows.length,
    });

    // Recursively add children if expanded
    if (hasChildren && isExpanded) {
      appendFlattenedRows(children as TreeRow[], childrenField, expandedKeys, key, depth + 1, result);
    }
  }
}

/**
 * Toggles the expansion state of a row.
 * Returns a new Set with the toggled state.
 */
export function toggleExpand(expandedKeys: Set<string>, key: string): Set<string> {
  const newExpanded = new Set(expandedKeys);
  if (newExpanded.has(key)) {
    newExpanded.delete(key);
  } else {
    newExpanded.add(key);
  }
  return newExpanded;
}

/**
 * Expands all nodes in the tree.
 * Returns a Set of all parent row keys.
 */
export function expandAll(
  rows: readonly TreeRow[],
  config: TreeConfig,
  walk: TreeWalk = plainWalk,
  parentKey: string | null = null,
  parent: TreeRow | null = null,
): Set<string> {
  const childrenField = config.childrenField ?? 'children';
  const keys = new Set<string>();
  const { rows: siblings, keyOf } = walk(rows, parentKey, parent);

  for (let i = 0; i < siblings.length; i++) {
    const row = siblings[i];
    if (!row) continue;
    const key = keyOf(row, i);
    const children = row[childrenField];

    if (hasChildRows(children)) {
      keys.add(key);
      const childKeys = expandAll(children as TreeRow[], config, walk, key, row);
      for (const k of childKeys) keys.add(k);
    }
  }

  return keys;
}

/**
 * Collapses all nodes.
 * Returns an empty Set.
 */
export function collapseAll(): Set<string> {
  return new Set();
}

/**
 * Gets all descendants of a node from the flattened row list.
 * Useful for operations that need to affect an entire subtree.
 */
export function getDescendants(flattenedRows: FlattenedTreeRow[], parentKey: string): FlattenedTreeRow[] {
  const descendants: FlattenedTreeRow[] = [];
  let collecting = false;
  let parentDepth = -1;

  for (const row of flattenedRows) {
    if (row.key === parentKey) {
      collecting = true;
      parentDepth = row.depth;
      continue;
    }

    if (collecting) {
      if (row.depth > parentDepth) {
        descendants.push(row);
      } else {
        break; // No longer a descendant
      }
    }
  }

  return descendants;
}

/**
 * Finds the path from root to a specific row key.
 * Returns an array of keys from root to the target (inclusive).
 */
export function getPathToKey(
  rows: readonly TreeRow[],
  targetKey: string,
  config: TreeConfig,
  walk: TreeWalk = plainWalk,
  parentKey: string | null = null,
  parent: TreeRow | null = null,
): string[] | null {
  const childrenField = config.childrenField ?? 'children';
  const { rows: siblings, keyOf } = walk(rows, parentKey, parent);

  for (let i = 0; i < siblings.length; i++) {
    const row = siblings[i];
    if (!row) continue;
    const key = keyOf(row, i);

    if (key === targetKey) {
      return [key];
    }

    const children = row[childrenField];
    if (hasChildRows(children)) {
      const childPath = getPathToKey(children as TreeRow[], targetKey, config, walk, key, row);
      if (childPath) {
        return [key, ...childPath];
      }
    }
  }

  return null;
}

/**
 * Expands all ancestors of a specific row to make it visible.
 * Returns a new Set with the required keys added.
 */
export function expandToKey(
  rows: readonly TreeRow[],
  targetKey: string,
  config: TreeConfig,
  existingExpanded: Set<string>,
  walk?: TreeWalk,
): Set<string> {
  const path = getPathToKey(rows, targetKey, config, walk);
  if (!path) return existingExpanded;

  const newExpanded = new Set(existingExpanded);
  // Add all keys except the last one (the target itself)
  for (let i = 0; i < path.length - 1; i++) {
    newExpanded.add(path[i]);
  }
  return newExpanded;
}

/**
 * Root rows of the data `view` shows. `roots` are those of the last rebuild, but some grid
 * calls change the view without one.
 *
 * @param view - Rows as displayed, with expanded children and group headers in between.
 * @param source - Rows as assigned; the view equals them until the rebuild after `grid.rows = …`.
 * @param sourceBefore - `source` as of the last rebuild.
 * @param rebuilt - Rows the last rebuild displayed.
 * @param keys - Maps a copy made by a `sortHandler` to its row in `source`.
 */
export function rootsInView(
  roots: readonly TreeRow[],
  view: readonly TreeRow[],
  source: readonly TreeRow[],
  sourceBefore: readonly TreeRow[],
  rebuilt: Pick<WeakMap<object, unknown>, 'has'>,
  keys: { originalOf: (row: TreeRow) => TreeRow },
): readonly TreeRow[] {
  if (view.length === source.length && view.every((row, i) => row === source[i])) return view;
  const known = new Set(roots);
  const shown = new Set(view);
  const wasInSource = new Set(sourceBefore);
  const inSource = source === sourceBefore ? wasInSource : new Set(source);
  // A copy with an `id` stands for the row with that `id`.
  const identityOf = (row: TreeRow) => (row.id === undefined ? keys.originalOf(row) : String(row.id));
  const sourceIds = new Set(source.map(identityOf));
  const sourceIdsBefore = source === sourceBefore ? sourceIds : new Set(sourceBefore.map(identityOf));
  // New rows that are not displayed as roots: `grid.rows = …` was called in this same task.
  if (source.some((row) => !wasInSource.has(row) && (!shown.has(row) || rebuilt.has(row)))) return source;
  // A displayed root gone from the view was removed, and so was one that left `source` (it may be
  // inside a collapsed group). Roots a data source owns were never in there.
  const kept = roots.filter((row) => {
    if (rebuilt.has(row) && !shown.has(row)) return false;
    if (wasInSource.has(row)) return inSource.has(row);
    const identity = identityOf(row);
    return sourceIds.has(identity) === sourceIdsBefore.has(identity);
  });
  // `insertRow` and transactions add rows to the view without a rebuild.
  const added = view.filter((row) => !known.has(row) && !rebuilt.has(row) && !row.__isGroupRow);
  return [...kept, ...added];
}

/** `nodes` in the order of `rows`; a row without a node (a copy made by a `sortHandler`) gets a new one. */
export function nodesInOrder(nodes: readonly HierarchyNode[], rows: readonly TreeRow[]): HierarchyNode[] {
  const byRow = new Map<unknown, HierarchyNode>();
  for (const node of nodes) byRow.set(node.row, node);
  return rows.map((row) => byRow.get(row) ?? { row });
}

/**
 * Hierarchy nodes for a children array; a slot cleared by `updateRow(id, { 'children.0': null })`
 * holds no row, so node indexes can differ from source indexes.
 */
export function toNodes(children: readonly (TreeRow | null | undefined)[]): HierarchyNode[] {
  const nodes: HierarchyNode[] = [];
  for (const row of children) if (row) nodes.push({ row });
  return nodes;
}
