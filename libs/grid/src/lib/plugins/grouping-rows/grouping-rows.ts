/**
 * Row Grouping Core Logic
 *
 * Pure functions for building grouped row models and aggregations.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

import { aggregatorRegistry, type AggregatorRef } from '../../core/internal/aggregators';
import type { ColumnConfig } from '../../core/types';
import type { HierarchyNode } from '../hierarchy';
import type { RowMoveQuery, RowMoveStep } from '../shared/row-move';
import type {
  DefaultExpandedValue,
  GroupDefinition,
  GroupingRowsConfig,
  GroupOnContext,
  GroupRowModelItem,
  RenderRow,
} from './types';

/** Context for the root row list (no parent). */
const ROOT_CONTEXT: GroupOnContext = { parent: null, depth: 0 };

interface GroupNode {
  key: string; // composite key
  value: any;
  depth: number;
  rows: any[];
  /** Rows whose group path ends at this node (rendered ahead of its child groups). */
  ownRows: any[];
  children: Map<string, GroupNode>;
  parent?: GroupNode;
}

/** `true` when a `groupOn` result places the row in no group (`null`, `false`, `[]`). */
function isUngroupedPath(path: unknown): boolean {
  return path == null || path === false || (Array.isArray(path) && path.length === 0);
}

interface BuildGroupingArgs {
  rows: any[];
  config: GroupingRowsConfig;
  expanded: Set<string>;
  /** Initial expanded state to apply (processed by the plugin) */
  initialExpanded?: Set<string>;
  /** Sort direction per group depth level. 1 = ascending, -1 = descending.
   *  When omitted, groups at all levels sort ascending. */
  groupSortDirections?: Map<number, 1 | -1>;
  /** Passed to `groupOn` as its second argument (default: the root list). */
  context?: GroupOnContext;
  /** Prepended to every top-level group key so nested lists get unique keys. */
  keyPrefix?: string;
}

/**
 * Build a flattened grouping projection (collapsed by default).
 * Returns empty array when groupOn not configured or all rows ungrouped.
 *
 * @param args - The grouping arguments
 * @returns Flattened array of render rows (groups + data rows)
 */
export function buildGroupedRowModel({
  rows,
  config,
  expanded,
  initialExpanded,
  groupSortDirections,
  context = ROOT_CONTEXT,
  keyPrefix = '',
}: BuildGroupingArgs): RenderRow[] {
  const groupOn = config.groupOn;
  if (typeof groupOn !== 'function') {
    return [];
  }

  const root: GroupNode = { key: '__root__', value: null, depth: -1, rows: [], ownRows: [], children: new Map() };

  // Build tree structure — push each row into every ancestor along the path
  // so that each group's `rows` array contains ALL data rows in its subtree.
  // This is required for correct counts and aggregations on multi-level groups.
  // The node where the path ends also records the row in `ownRows`; ungrouped
  // rows end at the root and render without a group header.
  rows.forEach((r) => {
    const raw: any = groupOn(r, context);
    const path: any[] = isUngroupedPath(raw) ? [] : Array.isArray(raw) ? raw : [raw];

    let parent = root;
    path.forEach((rawVal: any, depthIdx: number) => {
      const seg = rawVal == null ? '∅' : String(rawVal);
      const composite = parent.key === '__root__' ? keyPrefix + seg : parent.key + '||' + seg;
      let node = parent.children.get(seg);
      if (!node) {
        node = { key: composite, value: rawVal, depth: depthIdx, rows: [], ownRows: [], children: new Map(), parent };
        parent.children.set(seg, node);
      }
      node.rows.push(r);
      parent = node;
    });
    parent.ownRows.push(r);
  });

  // All ungrouped? treat as no grouping
  if (root.children.size === 0) return [];

  // Pre-build row→index map for O(1) lookups (avoids O(n²) from rows.indexOf)
  const rowIndexMap = new Map<any, number>();
  for (let i = 0; i < rows.length; i++) {
    rowIndexMap.set(rows[i], i);
  }

  // Merge expanded sets - use initialExpanded on first render, then expanded takes over
  const effectiveExpanded = new Set([...expanded, ...(initialExpanded ?? [])]);

  // Sort sibling groups by their group value so that group header order is
  // deterministic and respects the active sort direction for each depth level.
  // Default: ascending. When a user sorts a grouped column, the corresponding
  // depth level's direction flips, keeping groups in predictable order.
  const sortedChildren = (node: GroupNode): GroupNode[] => {
    const children = [...node.children.values()];
    // Determine direction for this depth level (children are one level deeper than the node)
    const childDepth = node === root ? 0 : node.depth + 1;
    const dir = groupSortDirections?.get(childDepth) ?? 1;
    children.sort((a, b) => {
      const av = a.value;
      const bv = b.value;
      if (av == null && bv == null) return 0;
      if (av == null) return dir;
      if (bv == null) return -dir;
      return av > bv ? dir : av < bv ? -dir : 0;
    });
    return children;
  };

  // Flatten tree to array
  const flat: RenderRow[] = [];
  // A node's own rows come BEFORE its child groups: consumers (`#nest`) attach a
  // data row to the most recently opened group, so rows emitted after a child
  // group would land inside it.
  const emitChildren = (node: GroupNode) => {
    for (const r of node.ownRows) flat.push({ kind: 'data', row: r, rowIndex: rowIndexMap.get(r) ?? -1 });
    if (node.children.size) for (const c of sortedChildren(node)) visit(c);
  };
  const visit = (node: GroupNode) => {
    const isExpanded = effectiveExpanded.has(node.key);
    flat.push({
      kind: 'group',
      key: node.key,
      value: node.value,
      depth: node.depth,
      rows: node.rows,
      expanded: isExpanded,
    });
    if (isExpanded) emitChildren(node);
  };
  emitChildren(root);

  return flat;
}

const MAX_GROUP_FIELD_DISAMBIGUATION_ROWS = 8;

/**
 * Find the first row that produces a group path.
 */
function findGroupSample(
  rows: any[],
  groupOn: NonNullable<GroupingRowsConfig['groupOn']>,
  context: GroupOnContext,
): { row: any; path: unknown[]; index: number } | undefined {
  for (let index = 0; index < rows.length; index++) {
    const path = groupOn(rows[index], context);
    if (!isUngroupedPath(path)) {
      return {
        row: rows[index],
        path: Array.isArray(path) ? path : [path],
        index,
      };
    }
  }
  return undefined;
}

/**
 * Narrow ambiguous grouped fields across up to eight following sibling rows.
 */
// fallow-ignore-next-line complexity -- sparse grouped paths require incremental candidate narrowing by depth
function resolveAmbiguousFields(
  rows: any[],
  startIndex: number,
  groupOn: NonNullable<GroupingRowsConfig['groupOn']>,
  context: GroupOnContext,
  ambiguousFieldsByDepth: Map<number, string[]>,
): Map<number, string> {
  const resolvedFields = new Map<number, string>();
  const endIndex = Math.min(rows.length, startIndex + MAX_GROUP_FIELD_DISAMBIGUATION_ROWS + 1);
  for (let index = startIndex + 1; index < endIndex; index++) {
    const path = groupOn(rows[index], context);
    if (isUngroupedPath(path)) continue;

    const groupPath = Array.isArray(path) ? path : [path];
    for (const [depth, fields] of ambiguousFieldsByDepth) {
      if (depth >= groupPath.length) continue;
      const matchingFields = fields.filter((field) => rows[index][field] === groupPath[depth]);
      if (matchingFields.length === 0) ambiguousFieldsByDepth.delete(depth);
      else ambiguousFieldsByDepth.set(depth, matchingFields);
    }

    if (ambiguousFieldsByDepth.size === 0) break;
  }

  for (const [depth, fields] of ambiguousFieldsByDepth) {
    if (fields.length === 1) resolvedFields.set(depth, fields[0]);
  }

  return resolvedFields;
}

/**
 * Discover which column field produces the group value at each depth level.
 *
 * Maps each depth to a unique matching column field. When the first grouped row has
 * a value collision, later grouped rows with that depth disambiguate the fields.
 *
 * @param context - Passed to `groupOn` (default: the root list).
 * @returns Map from depth index to column field name, or empty map if unmappable
 */
export function resolveGroupFields(
  rows: any[],
  groupOn: NonNullable<GroupingRowsConfig['groupOn']>,
  columnFields: string[],
  context: GroupOnContext = ROOT_CONTEXT,
): Map<number, string> {
  return resolveGroupFieldsForSort(rows, groupOn, columnFields, context).groupedFields;
}

/**
 * Resolve strict group fields and sort-only fields disambiguated by active sort columns.
 */
export function resolveGroupFieldsForSort(
  rows: any[],
  groupOn: NonNullable<GroupingRowsConfig['groupOn']>,
  columnFields: string[],
  context: GroupOnContext = ROOT_CONTEXT,
  preferredSortFields: readonly string[] = [],
): { groupedFields: Map<number, string>; sortFields: Map<number, string> } {
  const depthToField = new Map<number, string>();
  const sample = findGroupSample(rows, groupOn, context);
  if (!sample) return { groupedFields: depthToField, sortFields: new Map() };

  const matchingFieldsByDepth = sample.path.map((groupValue) =>
    columnFields.filter((field) => sample.row[field] === groupValue),
  );
  const ambiguousFieldsByDepth = new Map<number, string[]>();
  for (let depth = 0; depth < matchingFieldsByDepth.length; depth++) {
    const fields = matchingFieldsByDepth[depth];
    if (fields.length === 1) depthToField.set(depth, fields[0]);
    else if (fields.length > 1) ambiguousFieldsByDepth.set(depth, fields);
  }

  if (ambiguousFieldsByDepth.size > 0) {
    for (const [depth, field] of resolveAmbiguousFields(rows, sample.index, groupOn, context, ambiguousFieldsByDepth)) {
      depthToField.set(depth, field);
    }
  }

  const sortDepthToField = new Map(depthToField);
  const preferred = new Set(preferredSortFields);
  for (const [depth, fields] of ambiguousFieldsByDepth) {
    if (fields.length > 1) {
      const matches = fields.filter((field) => preferred.has(field));
      if (matches.length === 1) sortDepthToField.set(depth, matches[0]);
    }
  }

  const sortByDepth = (fields: Map<number, string>) =>
    new Map([...fields].sort(([leftDepth], [rightDepth]) => leftDepth - rightDepth));
  return { groupedFields: sortByDepth(depthToField), sortFields: sortByDepth(sortDepthToField) };
}

/**
 * Toggle expansion state for a group key.
 *
 * @param expandedKeys - Current set of expanded keys
 * @param key - The group key to toggle
 * @returns New set with toggled state
 */
export function toggleGroupExpansion(expandedKeys: Set<string>, key: string): Set<string> {
  const newSet = new Set(expandedKeys);
  if (newSet.has(key)) {
    newSet.delete(key);
  } else {
    newSet.add(key);
  }
  return newSet;
}

/**
 * Expand all groups.
 *
 * @param rows - The flattened render rows
 * @returns Set of all group keys
 */
export function expandAllGroups(rows: RenderRow[]): Set<string> {
  const keys = new Set<string>();
  for (const row of rows) {
    if (row.kind === 'group') {
      keys.add(row.key);
    }
  }
  return keys;
}

/**
 * Collapse all groups.
 *
 * @returns Empty set
 */
export function collapseAllGroups(): Set<string> {
  return new Set();
}

/**
 * Resolve a defaultExpanded value to a set of keys to expand.
 * This needs to be called AFTER building the group model to get all keys.
 *
 * Note: `plugins/pivot/pivot-engine.ts` has a same-named function with the
 * opposite `undefined` default (expand-all). See the comment there.
 *
 * @param value - The defaultExpanded config value
 * @param allGroupKeys - All group keys from the model
 * @returns Set of keys to expand initially
 */
export function resolveDefaultExpanded(value: DefaultExpandedValue, allGroupKeys: string[]): Set<string> {
  if (value === true) {
    // Expand all groups
    return new Set(allGroupKeys);
  }
  if (value === false || value == null) {
    // Collapse all groups
    return new Set();
  }
  if (typeof value === 'number') {
    // Expand group at this index
    const key = allGroupKeys[value];
    return key ? new Set([key]) : new Set();
  }
  if (typeof value === 'string') {
    // Expand group with this key
    return new Set([value]);
  }
  if (Array.isArray(value)) {
    // Expand groups with these keys
    return new Set(value);
  }
  return new Set();
}

/**
 * Get all group keys from a flattened model.
 *
 * @param rows - The flattened render rows
 * @returns Array of group keys
 */
export function getGroupKeys(rows: RenderRow[]): string[] {
  return rows.filter((r): r is GroupRowModelItem => r.kind === 'group').map((r) => r.key);
}

/**
 * Count total rows in a group (including nested groups).
 *
 * @param groupRow - The group row
 * @returns Total row count
 */
export function getGroupRowCount(groupRow: RenderRow): number {
  if (groupRow.kind !== 'group') return 0;
  return groupRow.rows.length;
}

// #region Pre-Defined Group Model

interface PreDefinedGroupModelArgs {
  groups: GroupDefinition[];
  expanded: Set<string>;
  groupRows: Map<string, unknown[]>;
  loadingGroups: Set<string>;
  parentPath?: string[];
}

/**
 * Build a flattened render model from pre-defined group definitions.
 *
 * Unlike `buildGroupedRowModel`, this does not analyze row data — groups
 * are provided externally (e.g. from a server). Row data for each group
 * is populated lazily via the `groupRows` map.
 *
 * @param args - Pre-defined grouping arguments
 * @returns Flattened array of render rows (groups + data rows)
 */
export function buildPreDefinedGroupModel({
  groups,
  expanded,
  groupRows,
  loadingGroups,
  parentPath = [],
}: PreDefinedGroupModelArgs): RenderRow[] {
  const flat: RenderRow[] = [];
  const depth = parentPath.length;

  for (const group of groups) {
    const currentPath = [...parentPath, group.key];
    const isExpanded = expanded.has(group.key);
    const rows = groupRows.get(group.key) ?? [];
    const isLoading = loadingGroups.has(group.key);

    flat.push({
      kind: 'group',
      key: group.key,
      value: group.value,
      depth,
      rows,
      expanded: isExpanded,
    });

    if (isExpanded) {
      // Nested child groups take priority over leaf rows
      if (group.children?.length) {
        const childRows = buildPreDefinedGroupModel({
          groups: group.children,
          expanded,
          groupRows,
          loadingGroups,
          parentPath: currentPath,
        });
        flat.push(...childRows);
      } else if (isLoading) {
        // Loading placeholder — rendered by the plugin as a loading indicator
        flat.push({
          kind: 'data',
          row: { __loading: true, __groupKey: group.key, __rowCacheKey: `__loading:group:${group.key}` },
          rowIndex: -1,
        });
      } else {
        // Leaf rows from the groupRows map
        rows.forEach((row, idx) => {
          flat.push({ kind: 'data', row, rowIndex: idx });
        });
      }
    }
  }

  return flat;
}

/**
 * Compute the group path (array of ancestor keys) for a given group key
 * within a pre-defined group structure.
 *
 * @param groups - The group definitions to search
 * @param targetKey - The key to find
 * @param parentPath - Accumulated path (used for recursion)
 * @returns Array of group keys from root to target, or empty array if not found
 */
export function getGroupPath(groups: GroupDefinition[], targetKey: string, parentPath: string[] = []): string[] {
  for (const group of groups) {
    const currentPath = [...parentPath, group.key];
    if (group.key === targetKey) {
      return currentPath;
    }
    if (group.children?.length) {
      const found = getGroupPath(group.children, targetKey, currentPath);
      if (found.length > 0) return found;
    }
  }
  return [];
}

/** Every group key of a pre-defined group tree, depth-first. */
export function collectGroupKeys(groups: GroupDefinition[]): string[] {
  const keys: string[] = [];
  for (const g of groups) {
    keys.push(g.key);
    if (g.children?.length) keys.push(...collectGroupKeys(g.children));
  }
  return keys;
}

/** Clear cached child state for a replaced ServerSide root-block range. */
export function clearReplacedServerGroupBlock(
  nodeGroups: (GroupDefinition | undefined)[],
  groups: GroupDefinition[],
  replacement: { startNode: number; endNode: number },
  caches: readonly [Map<string, unknown[]>, Map<string, AbortController>, Set<string>, Set<string>],
): void {
  const [groupRowsMap, groupLoads, loadingGroups, requestedKeys] = caches;
  const previous = nodeGroups.slice(replacement.startNode, replacement.endNode).filter((group) => group != null);
  const affectedKeys = new Set([...collectGroupKeys(previous), ...collectGroupKeys(groups)]);
  for (let index = replacement.startNode; index < replacement.endNode; index++) delete nodeGroups[index];
  for (const key of affectedKeys) {
    groupRowsMap.delete(key);
    groupLoads.get(key)?.abort();
    groupLoads.delete(key);
    loadingGroups.delete(key);
    requestedKeys.delete(key);
  }
}

/** Find a group definition by key anywhere in a pre-defined group tree. */
export function findGroupDefinition(groups: GroupDefinition[], key: string): GroupDefinition | undefined {
  for (const g of groups) {
    if (g.key === key) return g;
    const found = g.children?.length ? findGroupDefinition(g.children, key) : undefined;
    if (found) return found;
  }
  return undefined;
}

/** The parts of a synthetic group-header row its aggregates are read from. */
interface GroupAggregateSource {
  __groupRows?: any[];
  /** `GroupDefinition.aggregates` of a pre-defined group. */
  __groupAggregates?: Record<string, unknown>;
}

/**
 * A group header's aggregate for `field`. A server-computed value wins over running `ref`: the
 * loaded rows are only part of the group (none until it is first expanded). A server `null` means
 * "no value" and is not recomputed.
 */
export function getGroupAggregate(
  row: GroupAggregateSource,
  field: string,
  ref: AggregatorRef | undefined,
  column: ColumnConfig | undefined,
): unknown {
  const server = row.__groupAggregates;
  if (server && Object.prototype.hasOwnProperty.call(server, field)) return server[field];
  return aggregatorRegistry.run(ref, row.__groupRows ?? [], field, column);
}

/**
 * Fields a full-width group header lists: the configured aggregators, then server-computed
 * aggregates of other grid columns (server fields without a column have no label to show).
 */
export function getGroupAggregateFields(
  row: GroupAggregateSource,
  aggregators: Record<string, AggregatorRef>,
  columns: readonly ColumnConfig[],
): Set<string> {
  const server = Object.keys(row.__groupAggregates ?? {});
  return new Set([...Object.keys(aggregators), ...server.filter((field) => columns.some((c) => c.field === field))]);
}
// #endregion

// #region ServerSide Root Nodes (#538)

/** A ServerSide loading placeholder standing in for an unloaded root node (mirrors `isLoadingPlaceholder`). */
export function isRootPlaceholder(row: unknown): row is { __loading: true; __index: number } {
  const r = row as { __loading?: unknown; __index?: unknown } | null;
  return r != null && typeof r === 'object' && r.__loading === true && typeof r.__index === 'number';
}

/**
 * The definitions before the first gap or placeholder — the contiguous run from node 0.
 * A numeric `defaultExpanded` (a depth-first key index) resolves against the leading LOADED
 * definitions (`#nodeGroups`, never the filtered render slots), so blocks landing out of order
 * cannot shift it onto a later group.
 */
export function leadingGroups(slots: readonly unknown[]): GroupDefinition[] {
  const leading: GroupDefinition[] = [];
  for (const slot of slots) {
    if (slot == null || isRootPlaceholder(slot)) break;
    leading.push(slot as GroupDefinition);
  }
  return leading;
}

/**
 * Node-indexed root slots. ServerSide's root list (`input`) is authoritative: a placeholder sits
 * at its `__index`, and a definition renders only while ServerSide still lists that object — at
 * its node index in `nodeGroups` (sparse, by node index). So definitions whose block ServerSide
 * dropped (`purgeCache()`, an infinite-scroll estimate that shrank) or that a local filter
 * removed do not render. An empty `input` means no node count yet (a refetch in flight, or no
 * ServerSide input) → the loaded definitions. `groups` = the rendered definitions, in node order.
 */
export function buildRootSlots(nodeGroups: readonly (GroupDefinition | undefined)[], input: readonly HierarchyNode[]) {
  let slots: unknown[] = nodeGroups.slice();
  if (input.length > 0) {
    const nodeIndexOf = new Map<unknown, number>();
    nodeGroups.forEach((group, i) => nodeIndexOf.set(group, i));
    slots = [];
    for (const { row } of input) {
      const index = isRootPlaceholder(row) ? row.__index : nodeIndexOf.get(row);
      if (index !== undefined) slots[index] = row;
    }
  }
  const groups = slots.filter((slot): slot is GroupDefinition => slot != null && !isRootPlaceholder(slot));
  return { slots, groups };
}

/**
 * Root list in node order: `groupNodes[k]` (the node of the k-th definition in `slots`) or a
 * placeholder node. Records each root's node index (slot index) in `rootIndexOf`.
 */
export function interleaveRootNodes(
  slots: readonly unknown[],
  groupNodes: readonly HierarchyNode[],
  rootIndexOf: WeakMap<object, number>,
): HierarchyNode[] {
  const roots: HierarchyNode[] = [];
  let next = 0;
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    if (slot == null) continue;
    const node = isRootPlaceholder(slot) ? { row: slot } : groupNodes[next++];
    rootIndexOf.set(node.row as object, i);
    roots.push(node);
  }
  return roots;
}

const isGroupHeader = (row: unknown) => (row as { __isGroupRow?: boolean } | null)?.__isGroupRow === true;

/** Header positions per rendered rows array — the grid replaces that array, never edits it in place. */
const headerIndices = new WeakMap<readonly unknown[], number[]>();

/** Whether `rows[from..to]` holds a group header at or above `level`. */
function crossesHeader(
  rows: readonly unknown[],
  from: number,
  to: number,
  level: number,
  levelOf: (row: unknown) => number | undefined,
): boolean {
  // A multi-row drag asks once per selected row, so each answer must not scan the rows.
  let headers = headerIndices.get(rows);
  if (!headers) {
    headers = [];
    for (let i = 0; i < rows.length; i++) if (isGroupHeader(rows[i])) headers.push(i);
    headerIndices.set(rows, headers);
  }
  let low = 0;
  for (let high = headers.length; low < high;) {
    const mid = (low + high) >> 1;
    if (headers[mid] < from) low = mid + 1;
    else high = mid;
  }
  for (; headers[low] <= to; low++) if ((levelOf(rows[headers[low]]) ?? 0) <= level) return true;
  return false;
}

/**
 * GroupingRows' answer to the row-move queries: group header rows never move
 * (`canMoveRow`), and since grouping re-buckets rows by value, a move can't
 * carry a row into another group (`rows:resolve-move`, #663). `false` = veto.
 * Only a header ABOVE the moved row's level (`levelOf`, the hierarchy level)
 * separates its group: headers grouping a sibling's tree children are deeper.
 */
export function vetoRowMove(
  query: { type: string; context: unknown },
  rows: readonly unknown[],
  levelOf: (row: unknown) => number | undefined,
): false | undefined {
  if (query.type === 'canMoveRow') return isGroupHeader(query.context) ? false : undefined;
  const move = query.context as RowMoveQuery;
  if (move.op !== 'move') return undefined;
  const own = levelOf(rows[move.fromIndex]);
  if (move.step !== undefined && own !== undefined) return vetoStep(rows, move.fromIndex, move.step, own, levelOf);
  // `<=`: a header at the row's own level is a sub-group of the row's parent (its own rows render
  // ahead of its sub-groups, #783), so crossing it would re-bucket the row too.
  const [from, to] = move.fromIndex < move.toIndex ? [move.fromIndex, move.toIndex] : [move.toIndex, move.fromIndex];
  return crossesHeader(rows, from, to, own ?? Infinity, levelOf) ? false : undefined;
}

/**
 * A keyboard/menu `step` lands next to a SIBLING (Tree), past the row's own
 * descendants. Group headers can split a sibling list (roots, or one parent's
 * children), and group depths can differ, so levels alone don't identify
 * siblings. Find the parent — the nearest data row above that is shallower
 * than every header passed (none for a root: level 0) — then walk: leaving the
 * parent's subtree ends the list (no veto); another group's header or member
 * inside it vetoes the move.
 */
function vetoStep(
  rows: readonly unknown[],
  from: number,
  step: RowMoveStep,
  own: number,
  levelOf: (row: unknown) => number | undefined,
): false | undefined {
  let parent = 0;
  for (let i = from - 1, top = own; i >= 0; i--) {
    const level = levelOf(rows[i]) ?? Infinity;
    if (isGroupHeader(rows[i])) top = Math.min(top, level);
    else if (level < top) {
      parent = level;
      break;
    }
  }
  const dir = step === -1 || step === 'first' ? -1 : 1;
  let crossed = Infinity; // walking up: shallowest header of the row's own group chain
  for (let i = from + dir; i >= 0 && i < rows.length; i += dir) {
    const level = levelOf(rows[i]) ?? Infinity;
    if (level <= parent) return undefined;
    if (!isGroupHeader(rows[i])) {
      if (crossed < Infinity) return false;
      if (level <= own && typeof step === 'number') return undefined;
    } else if (level <= own) {
      if (dir > 0 || level >= crossed) return false;
      crossed = level;
    }
  }
  return undefined;
}

/** Index-aligned with `rows`: node index of the root each rendered row belongs to, plus the root count. */
export function computeRootOwners(rows: readonly unknown[], rootIndexOf: WeakMap<object, number>) {
  const owners: number[] = new Array(rows.length);
  let owner = 0;
  let count = 0;
  for (let i = 0; i < rows.length; i++) {
    const rootIndex = rootIndexOf.get(rows[i] as object);
    if (rootIndex !== undefined) {
      owner = rootIndex;
      count++;
    }
    owners[i] = owner;
  }
  return { owners, count };
}

/** Translate a rendered row range to the root nodes that own it (see {@link computeRootOwners}). */
export function mapViewportToNodes(
  { owners, count }: { owners: readonly number[]; count: number },
  viewportStart: number,
  viewportEnd: number,
): { startNode: number; endNode: number; totalLoadedNodes: number } {
  const last = owners.length - 1;
  const ownerAt = (index: number) => owners[Math.max(0, Math.min(index, last))] ?? 0;
  return { startNode: ownerAt(viewportStart), endNode: ownerAt(viewportEnd) + 1, totalLoadedNodes: count };
}
// #endregion
