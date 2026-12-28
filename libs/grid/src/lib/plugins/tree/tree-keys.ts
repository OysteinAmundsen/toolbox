/**
 * Node keys for tree rows (#785).
 *
 * A row's own `id` is its key. A row without one gets a path key (`<parent key>-<index>`)
 * when first seen and keeps it by object identity, so the key does not follow the row's
 * index. A path key has one owner: once a removed row's key is given to another row, the
 * removed row gets a new key if it returns. A copy made by a `sortHandler` shares the key
 * of the row it was made from.
 *
 * This runs for every row of every rebuild. State per traversal is a number on the row's
 * entry (`heldIn`, `claimedIn`) instead of a set of rows, and copies are only looked for
 * when a handler sorted the rows.
 */
import type { HierarchyNode } from '../hierarchy';
import { generateRowKey, type TreeWalk } from './tree-data';
import type { TreeConfig, TreeRow } from './types';

/** Sibling rows in source order; an empty slot holds no row but counts as an index. */
type Siblings = readonly (TreeRow | null | undefined)[];

/** What is known about a row object: its key and, for a copy, the row in the data it was made from. */
interface RowRecord {
  entry: KeyEntry;
  original?: TreeRow;
}

/**
 * A key, shared by a row and its copies. It is also the record of the row it was created for.
 * One is created per row, so what only shared entries need is optional.
 */
interface KeyEntry extends RowRecord {
  key: string;
  /** The key now belongs to another row, or is an `id` and has no owner. */
  lost: boolean;
  /** The key is the `id` of its row. */
  isId: boolean;
  /** Last traversal that found a row with this entry in the data. */
  heldIn: number;
  /** A row in another sibling list has this key as its `id`; both keep it. */
  shared?: boolean;
  /** Last traversal that keyed a row with this entry, and that row's record (a copy counts as its original). */
  claimedIn?: number;
  claimedBy?: RowRecord;
  /** Last list of copies in which a displayed row already had this entry. */
  usedIn?: number;
}

/** One traversal of the tree that hands out keys. */
export interface KeyScope {
  /** Top-level rows of the traversal. */
  roots: readonly TreeRow[];
  /** All top-level rows, assigned or loaded by a data source, filtered-out ones included. */
  source: readonly TreeRow[];
  config: Pick<TreeConfig, 'childrenField' | 'hasChildren'>;
  /** A custom `sortHandler` ordered the rows, so they may be copies. */
  handlerSorted: boolean;
  /** Expanded keys. A row that can't get its own index gets one without an expansion or load. */
  expanded: Set<string>;
  /** Child loads in progress, by the key of their row. */
  loads: Map<string, { row: TreeRow }>;
  /** Maps a row to the one shown in its place (a row being edited), as Hierarchy does. */
  substitute: () => ((row: unknown) => unknown) | undefined;
}

/** {@link KeyScope} with what {@link TreeKeys} finds out on the way. */
interface Traversal extends KeyScope {
  id: number;
  childrenField: string;
  /** Result of `substitute`, asked once; `null` when no row is replaced. */
  replaceRow?: ((row: unknown) => unknown) | null;
  /** The entries of all rows in the data have `heldIn` set. */
  isScanned?: boolean;
  /** Rows in the data by `id`, to find what a copy with an `id` was made from. Filled by the scan. */
  byId?: Map<string, TreeRow>;
}

const hasNoId = (row: TreeRow | null | undefined): row is TreeRow => !!row && row.id === undefined;

function createEntry(key: string, heldIn: number, isId: boolean): KeyEntry {
  const entry = { key, lost: isId, isId, heldIn } as KeyEntry;
  entry.entry = entry;
  return entry;
}

function substituted<T extends TreeRow | null | undefined>(rows: readonly T[], scope: Traversal): readonly T[] {
  if (scope.replaceRow === undefined) scope.replaceRow = scope.substitute() ?? null;
  const { replaceRow } = scope;
  return replaceRow ? rows.map((row) => replaceRow(row) as T) : rows;
}

// #region Recognising copies

/** What a copy has in common with its original. `undefined` matches nothing. */
type Trait = (row: TreeRow) => unknown;

/**
 * Compares rows by the first few plain fields of `sample`: cheap, and enough to tell most rows
 * apart. By name, because a handler may build its copies with the fields in another order.
 */
function glimpseBy(sample: TreeRow): Trait {
  const isPlain = (field: string) => typeof sample[field] !== 'object' && typeof sample[field] !== 'function';
  const fields = Object.keys(sample).filter(isPlain).slice(0, 3);
  return (row) =>
    fields
      .map((field) => {
        const text = String(row[field]);
        return `${typeof row[field]}${text.length}:${text}`;
      })
      .join();
}

/** How many values {@link contentBy} looks at: matching stays linear, whatever hangs off a row. */
const CONTENT_LIMIT = 500;

/**
 * Compares rows by their values and those below them, nearest first and whatever the order of
 * the fields. Links from a row to other tree nodes (`parent`) are not followed.
 */
function contentBy(childrenField: string): Trait {
  const isNode = (value: object) => Array.isArray((value as TreeRow)[childrenField]);
  return (row) => {
    const seen = new Set<object>([row]);
    const parts: string[] = [];
    const add = (label: string, value: unknown): void => {
      if (typeof value !== 'object' || value === null || value instanceof Date) {
        const text = String(value instanceof Date ? value.getTime() : value);
        parts.push(`${label}=${typeof value}${text.length}:${text}`);
      } else if (!seen.has(value)) {
        seen.add(value);
        parts.push(label);
      }
    };
    let inspected = 0;
    // `seen` grows while it is iterated: breadth first.
    for (const value of seen) {
      const isMap = value instanceof Map;
      const isSet = value instanceof Set;
      const isList = isMap || isSet || Array.isArray(value);
      parts.push(isMap ? ';map' : isSet ? ';set' : isList ? ';list' : ';');
      const names = isList ? [] : Object.keys(value).sort();
      const fields: Iterable<unknown> = isList ? (value as Iterable<unknown>) : names;
      // A RegExp or URL has no fields, but does have a text form.
      if (!isList && names.length === 0 && typeof value.toString === 'function') add('text', String(value));
      for (const item of fields) {
        if (inspected++ >= CONTENT_LIMIT) return parts.join();
        if (isMap) (item as [unknown, unknown]).forEach((part) => add('map', part));
        else if (isList) add('item', item);
        else {
          const nested = (value as TreeRow)[item as string];
          const isLink = item !== childrenField && typeof nested === 'object' && nested !== null && isNode(nested);
          if (!isLink) add(item as string, nested);
        }
      }
    }
    return parts.join();
  };
}

// #endregion

/** Key a child load is stored under now: `key`, unless its row got another one since the load started. */
export function currentLoadKey(
  loads: ReadonlyMap<string, { controller: AbortController }>,
  key: string,
  controller: AbortController,
): string {
  if (loads.get(key)?.controller === controller) return key;
  for (const [current, load] of loads) if (load.controller === controller) return current;
  return key;
}

export class TreeKeys {
  /** By row identity: sorting and row moves keep the key, and row objects stay untouched. */
  #records = new WeakMap<object, RowRecord>();
  /** Current owner of each path key given out; the owner's row may be gone from the data. */
  #owners = new Map<string, KeyEntry>();
  /** Size of {@link #owners} that triggers dropping keys of rows gone from the data. */
  #pruneAt = 1000;
  /** Copies that children were loaded into; the row in the data does not have those children. */
  #loadedCopies = new Set<WeakRef<TreeRow>>();
  /** Loaded rows with an `id` that are not linked to the row in the data yet. */
  #unlinked = new WeakSet<TreeRow>();
  #rebuild: Traversal | undefined;
  #lastId = 0;
  #lastList = 0;
  /** Some entry may be shared by two row objects. */
  #hasShared = false;
  /** Some row had an `id`, and may have lost it since. */
  #hasIds = false;

  // #region Lookup

  /** Key of a row that was keyed before. */
  of(row: TreeRow): string {
    return this.#records.get(row)?.entry.key ?? (row.id === undefined ? '?' : String(row.id));
  }

  /** The key {@link resolve} would return for a root row, without keeping it. */
  peek(row: TreeRow, index: number): string {
    return row.id === undefined ? (this.#records.get(row)?.entry.key ?? String(index)) : String(row.id);
  }

  /** The row's `id`, else its kept key, else the path key for `index`. */
  resolve(row: TreeRow, index: number, parentKey: string | null): string {
    const kept = this.#records.get(row)?.entry.key;
    if (kept !== undefined && (row.id === undefined || kept === String(row.id))) return kept;
    const key = generateRowKey(row, index, parentKey);
    const isId = row.id !== undefined;
    if (isId) this.#hasIds = true;
    this.#records.set(row, createEntry(key, 0, isId));
    return key;
  }

  /** The row in the data an id-less `row` was copied from, else `row` itself. */
  originalOf(row: TreeRow): TreeRow {
    return this.#records.get(row)?.original ?? row;
  }

  // #endregion

  // #region Traversals

  #start(scope: KeyScope): Traversal {
    return { ...scope, id: ++this.#lastId, childrenField: scope.config.childrenField ?? 'children' };
  }

  /** Start a rebuild; {@link end} releases its rows. */
  begin(scope: KeyScope): void {
    this.#rebuild = this.#start(scope);
  }

  end(): void {
    // Not earlier: a sort may still link copies, whose children hold keys too.
    if (this.#rebuild && this.#owners.size > this.#pruneAt) this.#prune(this.#rebuild);
    this.#rebuild = undefined;
  }

  /** Key one sibling list of the current rebuild. Free while every row has an `id`. */
  assignNodes(nodes: readonly HierarchyNode[], parentKey: string | null, parent: TreeRow | null): void {
    if (!this.#rebuild) return;
    // Whatever its own children look like, there may be id-less rows further down.
    if (parent && this.#rebuild.handlerSorted && this.#unlinked.has(parent)) this.#linkById(parent, this.#rebuild);
    if (this.#owners.size === 0 && !nodes.some((node) => hasNoId(node.row as TreeRow))) return;
    const rows = nodes.map((node) => node.row as TreeRow);
    this.#assign(rows, parentKey, parent, this.#rebuild);
  }

  /** Key the copies a `sortHandler` returned for `rows` of the current rebuild. */
  assignSorted(rows: readonly TreeRow[], sorted: readonly TreeRow[], parentKey: string | null): void {
    if (this.#rebuild?.handlerSorted) this.#adopt(rows, sorted, parentKey, this.#rebuild, false);
  }

  /** Key a list with empty slots by source index, before its nodes lose the slots. */
  assignSlots(rows: Siblings, parentKey: string, parent: TreeRow): void {
    if (this.#rebuild) this.#assign(substituted(rows, this.#rebuild), parentKey, parent, this.#rebuild);
  }

  /** Walks the tree outside a rebuild, with the keys the next rebuild will use. */
  walker(keyScope: KeyScope): TreeWalk {
    const scope = this.#start(keyScope);
    return (siblings, parentKey, parent) => {
      const rows = substituted(siblings, scope);
      if (this.#owners.size > 0 || rows.some(hasNoId)) this.#assign(rows, parentKey, parent, scope);
      return { rows, keyOf: (row, index) => this.resolve(row, index, parentKey) };
    };
  }

  // #endregion

  // #region Row changes

  /** Give `copy`, which takes the place of `original` in the data, the same key. */
  copy(original: TreeRow, copy: TreeRow): void {
    const record = this.#records.get(original);
    if (record) this.#records.set(copy, { entry: record.entry });
    this.#hasShared = true;
    for (const ref of this.#loadedCopies) {
      const loaded = this.#records.get(ref.deref() ?? ref);
      if (loaded?.original === original) loaded.original = copy;
    }
  }

  /** Children were loaded into `row`. If a `sortHandler` made it, only this copy has them. */
  loaded(row: TreeRow): void {
    if (row.id === undefined && !this.#records.get(row)?.original) return;
    this.#loadedCopies.add(new WeakRef(row));
    if (row.id !== undefined) this.#unlinked.add(row);
  }

  // #endregion

  // #region Assigning

  /** Key the id-less rows of one sibling list; copies take the keys of the rows they were made from. */
  #assign(rows: Siblings, parentKey: string | null, parent: TreeRow | null, scope: Traversal): void {
    let isData = true;
    if (scope.handlerSorted) {
      const originals = this.#originalsOf(rows, parent, scope);
      if (originals && !(originals.length === rows.length && originals.every((row, i) => row === rows[i]))) {
        isData = false;
        this.#adopt(substituted(originals, scope), rows, parentKey, scope, true);
      }
    }
    // A filtered-out root gives way to an `id` now, while its expansion is still its own.
    if (!parent && rows.some((row) => row?.id !== undefined && this.#owners.has(String(row.id)))) {
      this.#assignList(substituted(scope.source, scope), null, scope, true);
    }
    this.#assignList(rows, parentKey, scope, isData);
  }

  /**
   * Give every id-less row of one sibling list a key that no sibling and no other id-less
   * row in the data has.
   *
   * After rows are inserted or moved, a new row's index may name an older row's key. The
   * older row keeps it (its expansion hangs on it) and the new one takes the next free
   * index. Rows replaced by new objects free their keys, so those nodes stay expanded.
   *
   * @param isData - The rows are in the data, so none is a copy (any more).
   */
  #assignList(rows: Siblings, parentKey: string | null, scope: Traversal, isData: boolean): void {
    let taken: Set<string> | undefined;
    let clashes: string[] | undefined;
    for (const row of rows) {
      if (!row || row.id === undefined) continue;
      const key = String(row.id);
      (taken ??= new Set()).add(key);
      const owner = this.#owners.get(key);
      if (owner && !owner.shared) (clashes ??= []).push(key);
    }

    let isFirst = true;
    let next = rows.length;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!hasNoId(row)) continue;
      let record = this.#records.get(row);
      if (record && this.#hasShared) {
        if (isData && record.original) record.original = undefined;
        if (!this.#claim(record, scope)) {
          this.#records.delete(row);
          record = undefined;
        }
      }
      const before = record?.entry;
      if (before && !before.lost && !taken?.has(before.key)) continue;
      if (isFirst) {
        isFirst = false;
        // Also those of filtered-out roots.
        if (parentKey === null) {
          for (const root of scope.source) if (root?.id !== undefined) (taken ??= new Set()).add(String(root.id));
        }
        // Rows anywhere in the data may have lost their `id`; their keys are not free.
        if (this.#hasIds && !scope.isScanned) this.#scan(scope);
        if (before && !before.lost && !taken?.has(before.key)) continue;
      }
      next = this.#keyRow(row, before, i, next, parentKey, scope, taken);
    }

    for (const key of clashes ?? []) {
      // Still there: its row is not in this list. In the data, the two share the key; else it is lost.
      const owner = this.#owners.get(key);
      if (!owner) continue;
      if (this.#isHeld(owner, scope)) owner.shared = true;
      else this.#lose(owner);
    }
  }

  /** `false` if another row in the data already uses this row's entry; it then needs its own. */
  #claim(record: RowRecord, scope: Traversal): boolean {
    const { entry, original } = record;
    const claimant = (original && this.#records.get(original)) ?? record;
    if (entry.claimedIn === scope.id) return entry.claimedBy === claimant;
    entry.claimedIn = scope.id;
    entry.claimedBy = claimant;
    return true;
  }

  /**
   * Give a row the key of its index, or of the first free index from `next` on.
   * Returns where to look for the next free one.
   */
  #keyRow(
    row: TreeRow,
    before: KeyEntry | undefined,
    index: number,
    next: number,
    parentKey: string | null,
    scope: Traversal,
    taken: Set<string> | undefined,
  ): number {
    let key = generateRowKey(row, index, parentKey);
    let owner = this.#owners.get(key);
    const hasLeftover = (): boolean => scope.expanded.has(key) || scope.loads.has(key);
    // Only a new object takes over what a row before it left at its index.
    const isMoved = !!before && before.key !== key;
    while (taken?.has(key) || (owner && this.#isHeld(owner, scope)) || (isMoved && hasLeftover())) {
      do key = generateRowKey(row, next++, parentKey);
      while (hasLeftover());
      owner = this.#owners.get(key);
    }

    if (owner) owner.lost = true;
    if (before && this.#owners.get(before.key) === before) {
      this.#owners.delete(before.key);
      if (row.__loading !== true) this.#moveState(before, key, scope);
    }
    const entry = before ?? createEntry(key, scope.id, false);
    if (before) {
      // Changed in place: copies of the row share the entry.
      before.key = key;
      before.lost = before.isId = before.shared = false;
    } else this.#records.set(row, entry);
    this.#owners.set(key, entry);
    entry.heldIn = scope.id;
    return next;
  }

  #lose(entry: KeyEntry): void {
    entry.lost = true;
    this.#owners.delete(entry.key);
  }

  /** A sibling's `id` took the key of `entry`: what its row had under it moves to `key`. */
  #moveState(entry: KeyEntry, key: string, { expanded, loads }: Traversal): void {
    if (expanded.delete(entry.key)) expanded.add(key);
    const load = loads.get(entry.key);
    if (!load) return;
    loads.delete(entry.key);
    loads.set(key, load);
  }

  // #endregion

  // #region Copies

  /** The list in the data that `rows` was made from, if any of them can be a copy. */
  #originalsOf(rows: Siblings, parent: TreeRow | null, scope: Traversal): readonly TreeRow[] | undefined {
    if (!parent) return scope.source;
    if (parent.id !== undefined && rows.some((row) => hasNoId(row) && !this.#records.has(row))) {
      this.#linkById(parent, scope);
    }
    const original = this.#records.get(parent)?.original;
    const children = original?.[scope.childrenField];
    return Array.isArray(children) ? (children as TreeRow[]) : undefined;
  }

  /** Link a row with an `id` to the row in the data with that `id`; that may be the row itself. */
  #linkById(copy: TreeRow, scope: Traversal): void {
    this.#unlinked.delete(copy);
    if (!scope.isScanned) this.#scan(scope);
    const key = String(copy.id);
    const original = scope.byId?.get(key);
    if (original && !this.#records.has(original)) this.#records.set(original, createEntry(key, scope.id, true));
    this.#records.set(copy, { entry: this.#records.get(copy)?.entry ?? createEntry(key, 0, true), original });
  }

  /**
   * Link id-less rows that are not among `originals` to the ones they were made from, and
   * share their keys. Only parents are matched one by one: a childless row has no
   * expansion to keep, so those pair up in order. So does a parent that nothing matches;
   * its expansion may then stay at a position instead of following the row.
   *
   * @param isData - `originals` are in the data, not copies themselves.
   */
  #adopt(originals: Siblings, rows: Siblings, parentKey: string | null, scope: Traversal, isData: boolean): void {
    const list = ++this.#lastList;
    const copies = this.#copiesIn(rows, originals, list);
    if (copies.length === 0) return;
    if (parentKey === null && originals.some((row) => hasNoId(row) && !this.#records.has(row))) {
      originals = this.#withoutNested(originals, rows, scope);
    }
    this.#assignList(originals, parentKey, scope, isData);

    const isParent = (row: TreeRow): boolean => {
      const children = row[scope.childrenField];
      return (Array.isArray(children) ? children.length > 0 : !!children) || !!scope.config.hasChildren?.(row);
    };
    // Originals whose key no displayed row has yet. Rows the handler did not copy may just have got theirs.
    for (const row of rows) {
      const entry = hasNoId(row) ? this.#records.get(row)?.entry : undefined;
      if (entry) entry.usedIn = list;
    }
    const spare: [TreeRow[], TreeRow[]] = [[], []];
    for (const row of originals) {
      const entry = hasNoId(row) ? this.#records.get(row)?.entry : undefined;
      if (row && entry && entry.usedIn !== list) spare[+isParent(row)].push(row);
    }
    const left: [TreeRow[], TreeRow[]] = [[], []];
    for (const row of copies) left[+isParent(row)].push(row);

    // A shallow copy has the same children array as its original, and nothing else has.
    const { childrenField } = scope;
    this.#linkParentsBy(
      (row) => (Array.isArray(row[childrenField]) ? row[childrenField] : undefined),
      true,
      left,
      spare,
    );
    if (left[1].length > 0) {
      // A parent another plugin made can look like the row it nests; that one is not copied.
      if (parentKey === null) {
        const free = new Set(this.#withoutNested([...spare[0], ...spare[1]], rows, scope));
        spare[0] = spare[0].filter((row) => free.has(row));
        spare[1] = spare[1].filter((row) => free.has(row));
      }
      // A deep copy has the same content.
      if (spare[1].length > 0) this.#linkParentsBy(glimpseBy(spare[1][0]), true, left, spare);
      this.#linkParentsBy(contentBy(childrenField), false, left, spare);
    }
    this.#linkInOrder(left, spare);
  }

  /** Id-less rows to link: not in `originals`, and new or no longer matching their original. */
  #copiesIn(rows: Siblings, originals: Siblings, list: number): TreeRow[] {
    let known: Set<unknown> | undefined;
    const copies: TreeRow[] = [];
    for (const row of rows) {
      if (!hasNoId(row) || row.__loading === true) continue;
      const record = this.#records.get(row);
      const isKept = !!record && !record.original && !record.entry.lost;
      if (!isKept && (known ??= new Set(originals)).has(row)) {
        // A copy that was assigned as data is no copy any more.
        if (record) record.original = undefined;
      } else if (!isKept && !this.#isLinked(record, list)) {
        this.#records.delete(row);
        copies.push(row);
        continue;
      }
      if (record) record.entry.usedIn = list;
    }
    return copies;
  }

  /** Whether a known copy can keep its original: both still own a key that no other row of the list has. */
  #isLinked(record: RowRecord | undefined, list: number): boolean {
    if (!record?.original || record.entry.lost || record.entry.usedIn === list) return false;
    return this.#records.get(record.original)?.entry === record.entry;
  }

  /** `originals` without rows another plugin nested under a parent of its own: those are still there, not copied. */
  #withoutNested(originals: Siblings, rows: Siblings, scope: Traversal): Siblings {
    const nested = new Set<unknown>();
    this.#visit(rows, scope, (row) => nested.add(row));
    for (const row of rows) nested.delete(row);
    return originals.map((row) => (nested.has(row) ? null : row));
  }

  /** Link the parents in `left` to those in `spare` with the same trait, and take both off their lists. */
  #linkParentsBy(
    traitOf: Trait,
    onlyUnique: boolean,
    left: [TreeRow[], TreeRow[]],
    spare: [TreeRow[], TreeRow[]],
  ): void {
    if (left[1].length === 0 || spare[1].length === 0) return;
    const byTrait = new Map<unknown, TreeRow[]>();
    // Last row first, so that `pop()` takes them in order (`shift()` is slow on long lists).
    for (let i = spare[1].length - 1; i >= 0; i--) {
      const trait = traitOf(spare[1][i]);
      if (trait === undefined) continue;
      const same = byTrait.get(trait);
      if (same) same.push(spare[1][i]);
      else byTrait.set(trait, [spare[1][i]]);
    }
    const linked = new Set<TreeRow>();
    left[1] = left[1].filter((copy) => {
      const alike = byTrait.get(traitOf(copy));
      const original = onlyUnique && (alike?.length ?? 0) > 1 ? undefined : alike?.pop();
      if (!original) return true;
      this.#link(copy, original);
      linked.add(original);
      return false;
    });
    if (linked.size > 0) spare[1] = spare[1].filter((row) => !linked.has(row));
  }

  #linkInOrder([leaves, parents]: [TreeRow[], TreeRow[]], [spareLeaves, spareParents]: [TreeRow[], TreeRow[]]): void {
    let leaf = 0;
    let parent = 0;
    const next = (parentFirst: boolean): TreeRow | undefined =>
      parentFirst ? (spareParents[parent++] ?? spareLeaves[leaf++]) : (spareLeaves[leaf++] ?? spareParents[parent++]);
    for (const [copies, parentFirst] of [
      [leaves, false],
      [parents, true],
    ] as const) {
      for (const copy of copies) {
        const original = next(parentFirst);
        if (!original) return;
        this.#link(copy, original);
      }
    }
  }

  #link(copy: TreeRow, original: TreeRow): void {
    const record = this.#records.get(original);
    if (!record) return;
    this.#records.set(copy, { entry: record.entry, original: record.original ?? original });
    this.#hasShared = true;
  }

  // #endregion

  // #region Rows in the data

  /** Whether the row of `entry` is in the data. Scans the data at most once per traversal. */
  #isHeld(entry: KeyEntry, scope: Traversal): boolean {
    if (!scope.isScanned) this.#scan(scope);
    return entry.heldIn === scope.id;
  }

  /** Mark the entries of all rows in the data, wherever they are: a row keeps its key when it moves. */
  #scan(scope: Traversal): void {
    scope.isScanned = true;
    if (scope.handlerSorted) scope.byId = new Map();
    // Copies are only displayed while a handler sorts.
    const loadedCopies = scope.handlerSorted ? this.#loadedCopies : [];
    // Rows that copies with loaded children stand for, until found in the data. Their key does
    // not tell: another copy with that key may be the data now.
    const missing = new Set<TreeRow>();
    for (const ref of loadedCopies) {
      const original = this.#records.get(ref.deref() ?? ref)?.original;
      if (original) missing.add(original);
    }
    // Data first: `roots` may be copies.
    const seen = new Set<TreeRow>();
    const formerIds: KeyEntry[] = [];
    const holdData = (row: TreeRow): void => {
      this.#hold(row, scope, formerIds);
      if (missing.size > 0) missing.delete(row);
      if (!scope.byId || row.id === undefined) return;
      const id = String(row.id);
      if (!scope.byId.has(id)) scope.byId.set(id, row);
    };
    this.#visit(scope.source, scope, holdData, seen);
    for (const ref of loadedCopies) {
      const copy = ref.deref();
      if (!copy) this.#loadedCopies.delete(ref);
      // Children loaded into a copy are in the data as long as the row it stands for is.
      const original = copy && this.#records.get(copy)?.original;
      if (!original || missing.has(original) || this.#records.get(original)?.entry.heldIn !== scope.id) continue;
      const children = copy[scope.childrenField];
      if (Array.isArray(children)) this.#visit(children as TreeRow[], scope, holdData, seen);
    }
    this.#visit(scope.roots, scope, (row) => this.#hold(row, scope, formerIds), seen);

    // A row whose `id` was removed keeps that key, unless a path key in the data is the same.
    for (const entry of formerIds) {
      const owner = this.#owners.get(entry.key);
      if (owner?.heldIn === scope.id) continue;
      if (owner) owner.lost = true;
      this.#owners.set(entry.key, entry);
      entry.lost = entry.isId = false;
    }
  }

  #hold(row: TreeRow, scope: Traversal, formerIds: KeyEntry[]): void {
    const entry = this.#records.get(row)?.entry;
    if (!entry || (row.id !== undefined && entry.key !== String(row.id))) return;
    entry.heldIn = scope.id;
    if (row.id === undefined && entry.isId) formerIds.push(entry);
  }

  /**
   * Calls `see` for each row in `siblings` and below, parents first. `seen` guards against
   * cycles. Not recursive: collapsed rows may be nested deeper than the call stack allows.
   */
  #visit(siblings: Siblings, scope: Traversal, see: (row: TreeRow) => void, seen = new Set<TreeRow>()): void {
    const parents: [rows: Siblings, next: number][] = [];
    let rows: Siblings = substituted(siblings, scope);
    let i = 0;
    for (;;) {
      if (i >= rows.length) {
        const parent = parents.pop();
        if (!parent) return;
        [rows, i] = parent;
        continue;
      }
      const row = rows[i++];
      if (!row) continue;
      const children = row[scope.childrenField];
      if (!Array.isArray(children) || children.length === 0) {
        see(row);
        continue;
      }
      if (seen.has(row)) continue;
      seen.add(row);
      see(row);
      parents.push([rows, i]);
      rows = substituted(children as TreeRow[], scope);
      i = 0;
    }
  }

  /** Forget keys of rows gone from the data, else rows with ever new parent ids pile them up. */
  #prune(scope: Traversal): void {
    for (const entry of [...this.#owners.values()]) if (!this.#isHeld(entry, scope)) this.#lose(entry);
    this.#pruneAt = Math.max(1000, this.#owners.size * 2);
  }

  // #endregion
}
