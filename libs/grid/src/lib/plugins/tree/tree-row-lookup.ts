import { tryResolveRowId } from '../../core/internal/row-manager';
import { assignOwn } from '../shared/assign-own';
import { relinkReferences } from '../shared/relink-references';
import type { FlattenedTreeRow, TreeRow } from './types';

/** Row ID of a Tree node, or `undefined` when `getRowId` throws on an ID-less (grouping) node. */
export function safeRowId(row: TreeRow, getRowId: ((row: TreeRow) => string) | undefined): string | undefined {
  try {
    return tryResolveRowId(row, getRowId);
  } catch {
    return undefined;
  }
}

/**
 * Index rows nested under `roots` by ID (first occurrence wins).
 *
 * With `baselines`, each nested row whose ID already has a baseline object is
 * replaced IN PLACE by that object, so a snapshot shares existing baselines instead of
 * copying them (`rows:resolve-source-rows {roots, baselines, accept}`, used by Editing's
 * dirty tracking). Without `accept` the existing baseline wins (first-write) and is not
 * traversed; with `accept` the copy's values are moved into it first (authoritative
 * rewrite) and it is traversed in the copy's place. Each overwritten baseline's previous
 * descendants are first collected into `accept`, so the caller can keep rows the rewrite
 * drops (one shared visited set keeps a deep chain linear).
 */
export function collectTreeRows(
  roots: readonly TreeRow[],
  childrenField: string,
  getRowId: ((row: TreeRow) => string) | undefined,
  remaining: Set<string> | undefined,
  includeRoots: boolean,
  found = new Map<string, TreeRow>(),
  visited = new WeakSet<object>(),
  baselines?: Pick<ReadonlyMap<string, TreeRow>, 'get'>,
  accept?: Map<string, TreeRow>,
): Map<string, TreeRow> {
  const pending: TreeRow[] = [];
  const dropped = new WeakSet<object>();
  // Spliced copy → its baseline, so references to the copy (self/back references) follow it.
  const replaced = baselines && new Map<object, object>();
  const pushChildren = (children: unknown) => {
    if (!Array.isArray(children)) return;
    for (let childIndex = children.length - 1; childIndex >= 0; childIndex--) {
      const child = children[childIndex] as TreeRow;
      const childId = baselines && child && typeof child === 'object' ? safeRowId(child, getRowId) : undefined;
      const baseline = childId === undefined ? undefined : baselines?.get(childId);
      if (childId !== undefined && baseline && baseline !== child) {
        if (accept) {
          collectTreeRows([baseline], childrenField, getRowId, undefined, false, accept, dropped);
          for (const key of Object.keys(baseline)) {
            if (!Object.prototype.hasOwnProperty.call(child, key)) delete baseline[key];
          }
          assignOwn(baseline, child);
          pending.push(baseline);
        }
        children[childIndex] = baseline;
        replaced?.set(child, baseline);
        if (!found.has(childId)) found.set(childId, baseline);
      } else {
        pending.push(child);
      }
    }
  };
  for (let rootIndex = roots.length - 1; rootIndex >= 0; rootIndex--) {
    const root = roots[rootIndex];
    if (!root || typeof root !== 'object' || visited.has(root)) continue;
    if (includeRoots) {
      pending.push(root);
    } else {
      visited.add(root);
      pushChildren(root[childrenField]);
    }
  }

  while (pending.length > 0) {
    const row = pending.pop();
    if (!row || typeof row !== 'object' || visited.has(row)) continue;
    visited.add(row);
    const rowId = safeRowId(row, getRowId);
    if (rowId !== undefined && (!remaining || remaining.has(rowId))) {
      if (!found.has(rowId)) found.set(rowId, row);
      remaining?.delete(rowId);
    }
    if (remaining?.size === 0) return found;
    pushChildren(row[childrenField]);
  }
  if (replaced?.size) relinkReferences(roots, replaced);
  return found;
}

/**
 * `roots` and every row nested in them. Unlike an ID index, it lists each of the rows that share an
 * ID. The order depends only on the structure, so a clone's list matches position by position.
 */
export function listTreeRows(roots: readonly TreeRow[], childrenField: string): TreeRow[] {
  let count = 0;
  return [...collectTreeRows(roots, childrenField, () => String(count++), undefined, true).values()];
}

/**
 * Reusable ID index of rows nested under root groups (roots excluded, earlier groups and
 * DFS order win; a group listed in `rooted` also indexes its roots), built once for a batch of single-row lookups. A hit is re-verified in
 * O(depth) after the batch mutated the tree: `links` records each row's parent and
 * position; the topmost node must be `pinned` or still at its `rootOf` array slot.
 * Callers may pre-fill `links`/`rootOf`/`pinned` for roots of a group whose array is not
 * live (e.g. a freshly collected list of view rows); other roots anchor to their group
 * array. `keys` are the arrays the index was built from.
 */
export interface TreeRowIndex {
  rows: Map<string, TreeRow>;
  links: WeakMap<object, [TreeRow, number]>;
  rootOf: WeakMap<object, [readonly unknown[], number]>;
  pinned: WeakSet<object>;
  keys: readonly unknown[];
}

/** Empty anchor maps for {@link indexTreeRows}. */
export function treeRowAnchors(keys: readonly unknown[]): TreeRowIndex {
  return { rows: new Map(), links: new WeakMap(), rootOf: new WeakMap(), pinned: new WeakSet(), keys };
}

export function indexTreeRows(
  groups: readonly (readonly TreeRow[])[],
  childrenField: string,
  getRowId: ((row: TreeRow) => string) | undefined,
  index: TreeRowIndex,
  rooted?: readonly unknown[],
): TreeRowIndex {
  const { rows, links, rootOf, pinned } = index;
  const visited = new WeakSet<object>();
  const pushChildren = (pending: TreeRow[], parent: TreeRow) => {
    const children = parent[childrenField];
    if (!Array.isArray(children)) return;
    for (let at = children.length - 1; at >= 0; at--) {
      const child = children[at] as TreeRow;
      if (!child || typeof child !== 'object' || visited.has(child)) continue;
      if (!links.has(child)) links.set(child, [parent, at]);
      pending.push(child);
    }
  };
  for (const roots of groups) {
    const pending: TreeRow[] = [];
    for (let at = roots.length - 1; at >= 0; at--) {
      const root = roots[at];
      if (!root || typeof root !== 'object') continue;
      if (!links.has(root) && !rootOf.has(root) && !pinned.has(root)) rootOf.set(root, [roots, at]);
      pending.push(root);
    }
    const rootSet = new Set<object>(rooted?.includes(roots) ? [] : pending);
    while (pending.length > 0) {
      const row = pending.pop() as TreeRow;
      if (rootSet.delete(row)) {
        pushChildren(pending, row);
        continue;
      }
      if (visited.has(row)) continue;
      visited.add(row);
      const rowId = safeRowId(row, getRowId);
      if (rowId !== undefined && !rows.has(rowId)) rows.set(rowId, row);
      pushChildren(pending, row);
    }
  }
  return index;
}

/** Whether `row` is still where `index` found it (parent links and root slot intact). */
export function isIndexedRowLinked(index: TreeRowIndex, row: TreeRow, childrenField: string): boolean {
  let node = row;
  for (let link = index.links.get(node); link; node = link[0], link = index.links.get(node)) {
    if ((link[0][childrenField] as unknown[] | undefined)?.[link[1]] !== node) return false;
  }
  if (index.pinned.has(node)) return true;
  const slot = index.rootOf.get(node);
  return !!slot && slot[0][slot[1]] === node;
}

/** Tree view state read by {@link collapsedViewRoots}. */
export interface CollapsedView {
  flattenedRows: readonly FlattenedTreeRow[];
  rows: readonly unknown[];
  rowKeyMap: ReadonlyMap<string, FlattenedTreeRow>;
  sourceRows: readonly TreeRow[];
  childrenField: string;
  /** Asked lazily: loaded ServerSide roots (absent from `sourceRows`). */
  loadedRoots: () => readonly TreeRow[] | undefined;
  /** Asked lazily: rows other plugins pin (`getRowSubstitutes` values). */
  pinnedRows: () => readonly unknown[];
}

/**
 * Visible rows whose subtree is collapsed: their descendants win same-ID lookups, and
 * each root is anchored in `anchors` for cached-hit re-verification. A view-scoped
 * lookup (`viewOnly`) takes every one as shown (pinned). A full-source lookup keeps
 * only rows still attached to the source tree (view ancestry → `sourceRows` or loaded
 * roots) or pinned by another plugin's `getRowSubstitutes` (Editing's retained edit
 * row): an earlier update in the same task may have replaced the subtree the view
 * still shows.
 */
export function collapsedViewRoots(view: CollapsedView, anchors: TreeRowIndex, viewOnly: boolean): TreeRow[] {
  const roots: TreeRow[] = [];
  if (view.flattenedRows.length === 0) return roots;
  const visibleRows = new Set(view.rows);
  let topSlots: Map<unknown, [readonly unknown[], number]> | undefined;
  let pinned: Set<unknown> | undefined;
  const childSlots = new Map<object, Map<unknown, number>>();
  const attached = new Map<object, boolean>();
  const isAttached = (meta: FlattenedTreeRow): boolean => {
    const row = meta.data;
    let ok = attached.get(row);
    if (ok !== undefined) return ok;
    pinned ??= new Set(view.pinnedRows());
    if (pinned.has(row)) {
      anchors.pinned.add(row);
      ok = true;
    } else if (meta.parentKey === null) {
      if (!topSlots) {
        const slots = (topSlots = new Map());
        for (const list of [view.loadedRoots() ?? [], view.sourceRows]) {
          list.forEach((top, at) => slots.set(top, [list, at]));
        }
      }
      const slot = topSlots.get(row);
      if (slot) anchors.rootOf.set(row, slot);
      ok = !!slot;
    } else {
      const parent = view.rowKeyMap.get(meta.parentKey);
      let slots = parent && childSlots.get(parent.data);
      if (parent && !slots) {
        const children = parent.data[view.childrenField];
        slots = new Map(Array.isArray(children) ? children.map((child, at) => [child, at] as const) : []);
        childSlots.set(parent.data, slots);
      }
      const at = slots?.get(row);
      ok = !!parent && at !== undefined && isAttached(parent);
      if (ok) anchors.links.set(row, [(parent as FlattenedTreeRow).data, at as number]);
    }
    attached.set(row, ok);
    return ok;
  };
  for (const meta of view.flattenedRows) {
    if (!visibleRows.has(meta.data)) continue;
    if (viewOnly) {
      if (meta.isExpanded) continue;
      anchors.pinned.add(meta.data);
    } else {
      // A retained (pinned) row is a root even when expanded: rows added to it after its
      // source was replaced exist in neither the stale view nor the source tree.
      pinned ??= new Set(view.pinnedRows());
      if ((meta.isExpanded && !pinned.has(meta.data)) || !isAttached(meta)) continue;
    }
    roots.push(meta.data);
  }
  return roots;
}

/** Canonical array index segment (`00`/`01` are plain keys, like `writeCellField`). */
const ARRAY_INDEX = /^(0|[1-9]\d*)$/;

/** Context of the `rows:resolve-sync-owner` query. */
export interface TreeSyncOwnerContext {
  /** Row whose `field` is being written. */
  row: TreeRow;
  /** Field written on `row` (may be a dotted path). */
  field: string;
  /** Old and new values of the write. */
  values: readonly unknown[];
}

/** Answer of the `rows:resolve-sync-owner` query. */
export interface TreeSyncOwner {
  /** Deepest Tree row on the field path (or `row` itself) that owns the write. */
  row: TreeRow;
  /** Path segments below `row`; empty when the write replaces that row object. */
  path: string[];
  /** Whether the write replaces Tree rows (a whole row, a children value, its `length` or one of its slots). */
  structural: boolean;
}

/**
 * Resolve which Tree row owns a write of `field` on `row`, walking only the addressed
 * path (live children arrays by identity) so reordered or metadata objects are never
 * mistaken for rows and the cost is independent of subtree size. A literal own dotted
 * key is a plain field (`writeCellField` precedence).
 * For `row`/`path`, must run BEFORE the write so a changed row ID still names the pre-write row;
 * `structural` may also be read right after it.
 */
export function resolveSyncOwner(
  { row, field, values }: TreeSyncOwnerContext,
  childrenField: string,
  getRowId: ((row: TreeRow) => string) | undefined,
): TreeSyncOwner {
  const path = Object.prototype.hasOwnProperty.call(row, field) ? [field] : field.split('.');
  let owner = row;
  let depth = 0;
  let node = row;
  let nodeDepth = 0;
  // Tree rows sit only at `<childrenField>.<index>` steps of the path (array element by
  // identity), so ownership is resolved along the path; other segments are metadata
  // and never reach `getRowId`. ID-less nodes are traversed but cannot own the write.
  for (let index = 0; index + 1 < path.length && path[index] === childrenField; index += 2) {
    const children = node[childrenField];
    const child = Array.isArray(children) && ARRAY_INDEX.test(path[index + 1]) ? children[+path[index + 1]] : undefined;
    if (!child || typeof child !== 'object') break;
    // A terminal slot write of a non-row (null/undefined removal) replaces nothing in place:
    // it is a structural write on the containing node.
    const next = values[values.length - 1];
    if (index + 2 === path.length && (!next || typeof next !== 'object')) break;
    node = child as TreeRow;
    nodeDepth = index + 2;
    if (safeRowId(node, getRowId) !== undefined) {
      owner = node;
      depth = index + 2;
    }
  }
  const rest = path.slice(depth);
  // Classified against the deepest traversed node (ID-less groups included). A direct
  // children-field write (or a `length` / slot write into it) is structural even when the
  // values hold no rows: the baseline may still hold rows the write drops.
  const tail = path.slice(nodeDepth);
  const structural =
    !tail.length ||
    (tail[0] === childrenField &&
      (tail.length === 1 || tail[1] === 'length' || (tail.length === 2 && ARRAY_INDEX.test(tail[1]))));
  return { row: owner, path: rest, structural };
}
