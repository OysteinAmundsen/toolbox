import { safeRowId } from './tree-row-lookup';
import type { TreeRow } from './types';

export interface TreeRevertCoverageContext {
  roots?: readonly TreeRevertCoverageRoot[];
}

export interface TreeRevertCoverageRoot {
  id: string;
  baseline: TreeRow;
  current: TreeRow;
}

export function resolveRevertCoveredRowIds(
  context: TreeRevertCoverageContext,
  childrenField: string,
  getRowId: ((row: TreeRow) => string) | undefined,
): Set<string> {
  const roots = outermostRoots(context.roots ?? [], childrenField);
  const baselineRows = collectRowsByRoot(
    roots.map(({ id, baseline }) => ({ id, row: baseline })),
    childrenField,
    getRowId,
  );
  const currentRows = collectRowsByRoot(
    roots.map(({ id, current }) => ({ id, row: current })),
    childrenField,
    getRowId,
  );
  const covered = new Set<string>();
  for (const [rootId, baselineIds] of baselineRows) {
    const currentIds = currentRows.get(rootId);
    if (!currentIds) continue;
    for (const rowId of baselineIds) {
      if (currentIds.has(rowId)) covered.add(rowId);
    }
  }
  return covered;
}

/**
 * Drop roots whose baseline object sits inside another root's baseline, by identity, so
 * coverage never depends on the order baselines were captured in (leaf-first capture
 * would otherwise leave every shared subtree "already visited" and covered by nobody).
 */
function outermostRoots(
  roots: readonly TreeRevertCoverageRoot[],
  childrenField: string,
): readonly TreeRevertCoverageRoot[] {
  const tops = new Set<object>(roots.map(({ baseline }) => baseline));
  const nested = new Set<object>();
  const visited = new WeakSet<object>();
  for (const { baseline } of roots) {
    if (!baseline || typeof baseline !== 'object' || visited.has(baseline)) continue;
    const pending: unknown[] = [baseline];
    while (pending.length > 0) {
      const row = pending.pop() as TreeRow | undefined;
      if (!row || typeof row !== 'object') continue;
      if (row !== baseline && tops.has(row)) nested.add(row);
      if (visited.has(row)) continue;
      visited.add(row);
      const children = row[childrenField];
      if (Array.isArray(children)) for (const child of children) pending.push(child);
    }
  }
  return nested.size ? roots.filter(({ baseline }) => !nested.has(baseline)) : roots;
}

function collectRowsByRoot(
  roots: readonly { id: string; row: TreeRow }[],
  childrenField: string,
  getRowId: ((row: TreeRow) => string) | undefined,
): Map<string, Set<string>> {
  const grouped = new Map<string, Set<string>>();
  const visited = new WeakSet<object>();
  for (const { id, row: root } of roots) {
    const descendantIds = new Set<string>();
    grouped.set(id, descendantIds);
    if (!root || typeof root !== 'object' || visited.has(root)) continue;
    visited.add(root);
    const pending: TreeRow[] = [];
    const rootChildren = root[childrenField];
    if (!Array.isArray(rootChildren)) continue;
    for (let index = rootChildren.length - 1; index >= 0; index--) {
      pending.push(rootChildren[index] as TreeRow);
    }

    while (pending.length > 0) {
      const row = pending.pop();
      if (!row || typeof row !== 'object' || visited.has(row)) continue;
      visited.add(row);
      const rowId = safeRowId(row, getRowId);
      if (rowId !== undefined) descendantIds.add(rowId);
      const children = row[childrenField];
      if (!Array.isArray(children)) continue;
      for (let index = children.length - 1; index >= 0; index--) {
        pending.push(children[index] as TreeRow);
      }
    }
  }
  return grouped;
}
