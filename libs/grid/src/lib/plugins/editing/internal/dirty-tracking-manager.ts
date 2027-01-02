/**
 * Stateful manager for dirty tracking in the EditingPlugin.
 *
 * Owns all dirty-tracking-related state (baselines, changed/new/committed sets)
 * and exposes high-level methods that coordinate pure functions from
 * `dirty-tracking.ts`.
 *
 * The EditingPlugin delegates all dirty tracking operations to this manager,
 * keeping the plugin class focused on orchestration (row resolution, event
 * emission, render scheduling).
 *
 * @internal
 */

import { setByPath, writeCellField } from '../../../core/internal/value-accessor';
import { deepEqual, type PairMemo } from '../../shared/deep-equal';
import { relinkReferences } from '../../shared/relink-references';
import {
  assignClone,
  captureBaselines,
  getOriginalRow,
  isCellDirty,
  isRowDirty,
  revertToBaseline,
  type DirtyRowEntry,
} from './dirty-tracking';

// #region Types

/**
 * Callback that resolves a row object by its ID.
 * Returns `undefined` when the row is not found.
 */
export type RowResolver<T> = (rowId: string) => T | undefined;

/**
 * Indexes tracked rows nested inside snapshots via a hierarchy query; `undefined`
 * without a responder. With `baselines`, the responder splices existing baseline
 * objects into `roots` in place and returns them for their IDs; `accept` first moves
 * the roots' (authoritative) values into those baselines, collecting each overwritten
 * baseline's previous descendants into the `accept` map.
 */
export type DescendantResolver<T> = (
  roots: readonly T[],
  baselines?: Pick<ReadonlyMap<string, T>, 'get'>,
  accept?: Map<string, T>,
) => ReadonlyMap<string, T> | undefined;

// #endregion

// #region DirtyTrackingManager

export class DirtyTrackingManager<T> {
  constructor(
    private readonly resolveDescendants?: DescendantResolver<T>,
    /** A row's current ID (`undefined` when it has none). */
    private readonly ownId: (row: T) => string | undefined = () => undefined,
    /** Lists `root` and every row nested in it, also those that share an ID; `undefined` without a hierarchy. */
    private readonly listRows?: (root: T) => readonly T[] | undefined,
  ) {}

  // --- Owned state ---

  /**
   * Own snapshots (first-write-wins deep clones). A Tree descendant never gets its
   * own entry while an ancestor snapshot contains it: the nested copy IS its baseline.
   * Order matters: earlier roots win when indexing shared descendant IDs.
   */
  roots = new Map<string, T>();

  /** Derived `rowId → baseline` index over {@link roots} and their nested rows. */
  #index: Map<string, T> | undefined;

  /** Whether the last index build found a hierarchy responder (Tree). */
  #nested = false;

  /** Whether new baselines were captured during the current processRows cycle */
  private baselinesWereCaptured = false;

  /** Row IDs inserted via `insertRow()` (no baseline available) */
  readonly newRowIds = new Set<string>();

  /** Row IDs that have been modified (edit committed) */
  readonly changedRowIds = new Set<string>();

  /** Row IDs whose edit session was committed (gates `tbw-row-dirty` CSS class) */
  readonly committedDirtyRowIds = new Set<string>();

  /** The ID sets that follow a row to its new ID. */
  readonly #flags = [this.newRowIds, this.changedRowIds, this.committedDirtyRowIds];

  /**
   * Rows still tracked under an earlier ID (`tracked ID → row`), because their current one is
   * missing or taken by another row. Normally empty; see {@link follow}.
   */
  readonly displaced = new Map<string, T>();

  /**
   * Tracked ID → the row whose baseline holds another ID, because the row was renamed. `nested`: the
   * baseline object is also part of an ancestor's snapshot.
   */
  readonly #renamed = new Map<string, { row: T; nested: boolean }>();

  /**
   * Row that was edited → the ID of the copy that replaced it in the source during the edit, if any.
   * Kept apart from the edit, which can end first, and from the baseline, which an accept overwrites.
   */
  readonly copyIds = new WeakMap<object, string | undefined>();

  /** Baseline per tracked row: each own snapshot, then rows nested inside snapshots. */
  get baselines(): Map<string, T> {
    if (!this.#index) {
      const index = new Map(this.roots);
      const nestedRows = this.resolveDescendants?.([...this.roots.values()]);
      this.#nested = !!nestedRows;
      // Roots are not listed: a renamed nested baseline (see #move) is indexed under its new ID only.
      for (const [rowId, row] of nestedRows ?? []) {
        if (!index.has(rowId) && !this.newRowIds.has(rowId)) index.set(rowId, row);
      }
      this.#index = index;
    }
    return this.#index;
  }

  // --- Lifecycle ---

  /** Reset all dirty tracking state (called from detach / resetChangedRows). */
  clear(): void {
    this.clearChanged();
    this.roots.clear();
    this.#index = undefined;
    this.newRowIds.clear();
    this.displaced.clear();
    this.#renamed.clear();
    this.baselinesWereCaptured = false;
  }

  // --- Row identity ---

  /** The earlier ID `row` is tracked under while it is {@link displaced}. */
  displacedId(row: T): string | undefined {
    if (!this.displaced.size) return undefined; // asked per row
    for (const [rowId, displacedRow] of this.displaced) if (displacedRow === row) return rowId;
    return undefined;
  }

  /** The ID `row` is tracked under: its own, unless it is {@link displaced}. */
  trackedId(row: T): string | undefined {
    return this.displacedId(row) ?? this.ownId(row);
  }

  /** All IDs that something is tracked under. */
  trackedIds(): Set<string> {
    return new Set([this.baselines, ...this.#flags].flatMap((keys) => [...keys.keys()]));
  }

  /** Whether anything is tracked under `rowId`. */
  isTracked(rowId: string): boolean {
    return [this.displaced, ...this.#flags, this.baselines].some((keys) => keys.has(rowId));
  }

  /**
   * Keep tracking `row`, tracked under `from`, after a write that may have changed its ID.
   *
   * While the new ID is missing or taken by another row, the row stays under `from`: moving it
   * would merge the two, and correcting the ID would then take the other row's tracking along.
   *
   * @param live - The current rows, read only when the ID changed; see {@link settle}
   * @param owned - `from` is certainly `row`'s, even if another row has that ID (again)
   */
  follow(row: T, from: string, live: () => readonly (readonly T[])[], owned?: boolean): void {
    const waited = this.displaced.get(from) === row;
    if (waited) this.displaced.delete(from);
    if (this.ownId(row) === from || this.displaced.has(from)) {
      if (waited) this.settle(live); // another row may have waited for the ID that this one gave up
      return;
    }
    this.displaced.set(from, row); // before reading the lists: they go by tracked IDs
    const lists = live();
    // `from` was a duplicate: its tracking stays with the row that still has it.
    const isShared = (rows: readonly T[]) =>
      rows.some((other) => this.ownId(other) === from && this.displacedId(other) === undefined) && rows.includes(row);
    if (!owned && lists.some(isShared)) {
      this.displaced.delete(from);
      return;
    }
    this.#moveFreed(lists);
    const baseline = this.baselines.get(from);
    if (baseline && this.displaced.get(from) === row && !this.roots.has(from)) {
      // A nested baseline may get the unusable ID too (sync, pristine): no longer indexed under this one.
      this.roots.set(from, baseline);
      this.#renamed.set(from, { row, nested: true });
    }
  }

  /**
   * An update is complete: forget displaced rows that are gone, and move those whose ID is free now.
   *
   * @param live - The view and each source of rows. Two rows with one ID are duplicates only within
   *   a list: across them, one may be the other's replacement.
   */
  settle(live: () => readonly (readonly T[])[]): void {
    if (!this.displaced.size) return;
    const lists = live();
    const present = new Set(lists.flat());
    for (const [rowId, row] of this.displaced) if (!present.has(row)) this.displaced.delete(rowId);
    this.#moveFreed(lists);
  }

  /** Forget the tracking of renamed rows that were replaced by rows with their original IDs. */
  #dropReplaced(lists: readonly (readonly T[])[]): void {
    const present = new Set(lists.flat());
    let ids: Set<string | undefined> | undefined;
    // Original ID → the key of the row that gave it up. Built once: dropped entries still count.
    const givenUp = new Map([...this.#renamed.keys()].map((key) => [this.ownId(this.roots.get(key) as T), key]));
    // Repeated: a dropped entry can free the original ID of another one.
    for (let size = -1; size !== this.#renamed.size;) {
      size = this.#renamed.size;
      for (const [rowId, { row, nested }] of this.#renamed) {
        if (present.has(row)) continue;
        ids ??= new Set([...present].map((other) => this.trackedId(other)));
        const original = this.ownId(this.roots.get(rowId) as T) as string;
        if (
          (nested && !ids.has(rowId)) ||
          (ids.has(original) && !this.isTracked(original) && this.#isGone(rowId, ids, givenUp))
        ) {
          const back = this.isTracked(original)
            ? undefined
            : [...present].find((other) => this.trackedId(other) === original);
          const baseline = this.roots.get(rowId) as T;
          const wasSet = this.#flags.map((rowIds) => rowIds.has(rowId));
          this.#drop(rowId);
          if (!back) continue;
          // The row with the original ID gets its tracking back: it may have older changes.
          if (!nested) this.roots.set(original, baseline);
          if (!deepEqual(baseline, back)) {
            this.#flags.forEach((rowIds, at) => wasSet[at] && rowIds.add(original));
          }
        }
      }
    }
  }

  /** Whether no row has the ID `rowId`, or only the one that gave it up and is back under it. */
  #isGone(
    rowId: string,
    ids: ReadonlySet<string | undefined>,
    givenUp: ReadonlyMap<string | undefined, string>,
  ): boolean {
    if (!ids.has(rowId)) return true;
    const key = givenUp.get(rowId);
    return key !== undefined && this.#isGone(key, ids, givenUp);
  }

  /** Forget a renamed row. A nested baseline is indexed under the ID it holds again. */
  #drop(rowId: string): void {
    this.#renamed.delete(rowId);
    this.displaced.delete(rowId);
    this.roots.delete(rowId);
    for (const rowIds of this.#flags) rowIds.delete(rowId);
    this.#index = undefined;
  }

  /**
   * Rows were added or replaced: they own their IDs. A displaced row that is tracked under the ID of
   * another one waits under a derived key instead, and renamed rows that were replaced are forgotten.
   *
   * @param live - The current rows, read only while needed; see {@link settle}
   * @param replaced - Whether rows may have been replaced, not only added
   * @returns whether any ID was given away
   */
  yieldIds(live: () => readonly (readonly T[])[], replaced?: boolean): boolean {
    let yielded = false;
    const lists = this.displaced.size || (replaced && this.#renamed.size) ? live() : [];
    if (replaced) {
      this.#handOver(new Set(lists.flat()));
      this.#dropReplaced(lists);
    }
    const isUsed = (key: string) =>
      this.isTracked(key) || lists.some((rows) => rows.some((row) => this.ownId(row) === key));
    for (const rows of this.displaced.size ? lists : []) {
      for (const row of rows) {
        const id = this.ownId(row) as string;
        const waiting = this.displaced.get(id);
        if (!waiting || !rows.includes(waiting)) continue; // not in one list: `row` may replace it
        let key = id;
        do key += '*';
        while (isUsed(key));
        this.#move(new Map([[id, waiting]]), () => key);
        this.displaced.set(key, waiting);
        yielded = true;
      }
    }
    return yielded;
  }

  /** Let an equal copy among `present` wait in place of each displaced row (of `rowIds`) that is not there. */
  #handOver(present: ReadonlySet<T>, rowIds: { has(rowId: string): boolean } = this.displaced): void {
    for (const [rowId, row] of this.displaced) {
      if (present.has(row) || !rowIds.has(rowId)) continue;
      const isCopy = (other: T) =>
        this.ownId(other) === this.ownId(row) && this.displacedId(other) === undefined && deepEqual(other, row);
      const copy = [...present].find(isCopy);
      if (copy) this.displaced.set(rowId, copy);
    }
  }

  /** Move the displaced rows whose ID is free, all at once, so swapped IDs cross over. */
  #moveFreed(lists: readonly (readonly T[])[]): void {
    const { displaced } = this;
    const taken = new Set<string | undefined>([undefined, '']);
    for (const rows of [[...displaced.values()], ...lists]) {
      const owners = new Map<string | undefined, T>();
      for (const row of rows) {
        const id = this.ownId(row);
        if ((owners.get(id) ?? row) !== row) taken.add(id);
        owners.set(id, row);
      }
      // A list that has a copy of the waiting row, too: the other row is not that copy. The copy has the
      // tracked ID or, if the row was renamed since, the one in `copyIds`.
      for (const [rowId, row] of displaced) {
        const id = this.ownId(row);
        if (
          (owners.get(id) ?? row) !== row &&
          (owners.has(rowId) || owners.has(this.copyIds.get(row as object) ?? rowId)) &&
          lists.some((live) => live.includes(row))
        ) {
          taken.add(id);
        }
      }
    }
    const moves = new Map([...displaced].filter(([, row]) => !taken.has(this.ownId(row))));
    // An ID under which a row that stays is still tracked is not free either.
    for (let size = -1; size !== moves.size;) {
      size = moves.size;
      for (const [rowId, row] of moves) {
        const to = this.ownId(row) as string;
        if (displaced.has(to) && !moves.has(to)) moves.delete(rowId);
      }
    }
    this.#move(moves);
  }

  /** Move the tracking of each row (`tracked ID → row`) to its current ID (or `idOf`), all at once. */
  #move(moves: ReadonlyMap<string, T>, idOf = this.ownId): void {
    if (!moves.size) return;
    const { baselines, roots, displaced } = this;
    const states = [...moves].map(([from, row]) => ({
      row,
      baseline: baselines.get(from),
      nested: !roots.has(from) || !!this.#renamed.get(from)?.nested,
      wasSet: this.#flags.map((rowIds) => rowIds.delete(from)),
    }));
    for (const from of moves.keys()) {
      roots.delete(from);
      displaced.delete(from);
      this.#renamed.delete(from);
    }
    for (const { row, baseline, nested, wasSet } of states) {
      const to = idOf(row) as string;
      // No other current row has the ID `to`, so what it still has is left over.
      if (baseline) {
        roots.set(to, baseline);
        if (nested || this.ownId(baseline) !== to) this.#renamed.set(to, { row, nested });
      } else roots.delete(to);
      this.#flags.forEach((rowIds, at) => (wasSet[at] ? rowIds.add(to) : rowIds.delete(to)));
    }
    this.#index = undefined;
  }

  // --- Baseline capture (called from processRows) ---

  /**
   * Capture baselines for rows not already tracked (first-write-wins).
   * Sets the `baselinesWereCaptured` flag when new rows are snapshotted.
   * @returns whether any new baseline was captured
   */
  capture(rows: readonly T[], getRowId: (r: T) => string | undefined): boolean {
    const index = this.baselines;
    const captured: T[] = [];
    captureBaselines(index, rows, getRowId, (rowId, baseline) => {
      this.roots.set(rowId, baseline);
      captured.push(baseline);
    });
    if (!captured.length) return false;
    // New snapshots share existing baselines (spliced in by the hierarchy responder), so an
    // own root nested this way stops being separate; anything not represented keeps its own.
    for (const [rowId, row] of this.resolveDescendants?.(captured, index) ?? []) {
      // An absorbed root's descendants keep leaf-first slots: rebuild the index lazily.
      // A renamed one stays a root: its baseline still holds the original ID.
      const renamed = this.#renamed.get(rowId);
      if (renamed) renamed.nested = true;
      else if (this.roots.delete(rowId)) this.#index = undefined;
      if (!index.has(rowId) && !this.newRowIds.has(rowId)) index.set(rowId, row);
    }
    this.baselinesWereCaptured = true;
    return true;
  }

  /**
   * Drain the baselines-captured flag (called from afterRender).
   * Returns `null` when no new captures occurred, or the baseline count.
   */
  drainCapturedFlag(): number | null {
    if (!this.baselinesWereCaptured) return null;
    this.baselinesWereCaptured = false;
    return this.baselines.size;
  }

  // --- Row dirty queries ---

  /** Check if a specific row differs from its baseline. */
  isRowDirty(rowId: string, row: T): boolean {
    return isRowDirty(this.baselines, rowId, row);
  }

  /**
   * Check if ANY row is dirty (requires row resolver for baseline iteration). Rooted:
   * see `#eachDirty`.
   */
  hasAnyDirty(resolveRow: RowResolver<T>): boolean {
    let dirty = this.newRowIds.size > 0;
    if (!dirty) this.#eachDirty(resolveRow, () => (dirty = true));
    return dirty;
  }

  /**
   * Visit each tracked row that differs from its baseline (`visit` → `true` stops). A row
   * is skipped only when it is the same object inside an already-pristine subtree AND its
   * canonical baseline is the one nested in that subtree's snapshot (a retained own
   * snapshot is not); every other row is compared once. The index lists own snapshots and
   * then their descendants ancestor-first, so a pristine subtree is compared only once.
   */
  #eachDirty(resolveRow: RowResolver<T>, visit: (rowId: string, row: T) => boolean | void): void {
    // Shared across the walk: a dirty nested row's pair is compared once, not per ancestor.
    const unequal: PairMemo = new WeakMap();
    // Pristine subtrees: their live rows and the baselines nested in their snapshots, by ID.
    const live = new Map<string, T>();
    const base = new Map<string, T>();
    for (const [rowId, baseline] of this.baselines) {
      const row = resolveRow(rowId);
      if (!row || (row === live.get(rowId) && baseline === base.get(rowId))) continue;
      if (isRowDirty(this.baselines, rowId, row, unequal)) {
        if (visit(rowId, row)) return;
      } else {
        for (const [into, top] of [
          [live, row],
          [base, baseline],
        ] as const) {
          for (const [nestedId, nested] of this.resolveDescendants?.([top]) ?? []) into.set(nestedId, nested);
        }
      }
    }
  }

  // --- Cell dirty queries ---

  /** Check if a single cell differs from its baseline value. */
  isCellDirty(rowId: string, row: T, field: string): boolean {
    return isCellDirty(this.baselines, rowId, row, field);
  }

  // --- Render-time helpers ---

  /**
   * Get the dirty-state tuple needed by afterRowRender to toggle CSS classes.
   *
   * `isCommittedDirty` requires BOTH committed status AND actual data divergence
   * from baseline (handles undo: after CTRL+Z, row is no longer visually dirty).
   */
  getRowDirtyState(rowId: string, row: T): { isNew: boolean; isCommittedDirty: boolean; hasBaseline: boolean } {
    const isNew = this.newRowIds.has(rowId);
    const isCommittedDirty = !isNew && this.committedDirtyRowIds.has(rowId) && isRowDirty(this.baselines, rowId, row);
    return { isNew, isCommittedDirty, hasBaseline: this.baselines.has(rowId) };
  }

  // --- Mark operations ---

  /**
   * Re-snapshot a row from current data and remove it from all sets. A nested
   * baseline is rewritten in place, so every ancestor snapshot shares the result.
   * `retainedId`/`retained`: the active edit row the view still shows after its
   * source row was replaced — its baseline follows that object.
   */
  markPristine(rowId: string, row: T, retainedId?: string, retained?: T): void {
    // A nested new row gains a derived baseline once it is no longer new.
    if (this.newRowIds.delete(rowId) && this.#nested) this.#index = undefined;
    this.unmark(rowId);
    let baseline = this.baselines.get(rowId);
    if (!baseline) {
      this.roots.set(rowId, (baseline = {} as T));
      this.baselines.set(rowId, baseline);
    }
    this.#rewrite(rowId, baseline, row);
    this.#patchRetained(this.resolveDescendants?.([row]), retainedId, retained);
  }

  /**
   * Overwrite baseline object `target` (row `rowId`) in place from authoritative `source`
   * (or apply `write`, which `source` has already). The hierarchy responder moves the accepted values into existing
   * nested baselines and shares them back into `target`; rows that dropped out of `target`
   * keep their old baseline as an own snapshot. When `target` absorbs an own snapshot (it
   * may have contained `target`, e.g. a reparented former ancestor), `target` stays a root.
   */
  #rewrite(rowId: string, target: T, source?: T, write?: () => void): void {
    // Materialise the index BEFORE writing: rebuilt afterwards, it would no longer list the
    // rows the write drops, so they could not keep their baselines.
    const index = this.baselines;
    const before = this.resolveDescendants?.([target]);
    if (write) write();
    else assignClone(target, source as T);
    // Previous descendants of nested baselines the accept overwrites (e.g. an absorbed root).
    const dropped = new Map<string, T>(before);
    // An ID that a displaced row shares does not tell whose baseline is meant: keep the copies apart.
    // Other duplicates too, or the copies would not match `source` by position (`#adoptDisplaced`).
    const shared = new Set([...this.displaced.values()].map((row) => this.ownId(row)));
    const owned = new Set<string | undefined>();
    const rows = (shared.size && source && this.listRows?.(source)) || [];
    if (write && before) {
      // By object: `before` has a renamed row under the ID its baseline holds.
      const nested = new Set(before.values());
      this.#handOver(new Set(rows), { has: (id) => nested.has(index.get(id) as T) });
    }
    for (const row of rows) {
      const id = this.trackedId(row);
      if (owned.has(id)) shared.add(id);
      owned.add(id);
    }
    const known = { get: (id: string) => (shared.has(id) ? undefined : index.get(id)) };
    const after = this.resolveDescendants?.([target], known, dropped);
    for (const [nestedId, row] of after ?? []) {
      // Absorbing a root keeps its descendants at their old (possibly leaf-first) index
      // slots: drop the index so it rebuilds ancestor-first (`#eachDirty` skips subtrees).
      // Not the snapshot of a row elsewhere that only shares the ID.
      // Nor `target` itself, when a row nested in it has its ID.
      if (nestedId !== rowId && (!shared.has(nestedId) || owned.has(nestedId)) && this.roots.delete(nestedId)) {
        this.#index = undefined;
      }
      if (!index.has(nestedId) && !this.newRowIds.has(nestedId)) index.set(nestedId, row);
    }
    // The index was materialised above, so a dropped one means a root was absorbed.
    if (!this.#index && !this.roots.has(rowId)) this.roots.set(rowId, target);
    for (const [nestedId, row] of dropped) {
      if (!after?.has(nestedId) && index.get(nestedId) === row) this.roots.set(nestedId, row);
    }
    if (source && after && shared.size) this.#adoptDisplaced(target, source);
    // A copy that was kept apart is not the indexed one.
    for (const id of shared) if (after?.has(id as string)) this.#index = undefined;
  }

  /** Track each displaced row nested in `source` by its copy in the snapshot `target`, found by position. */
  #adoptDisplaced(target: T, source: T): void {
    const copies = this.listRows?.(target) ?? [];
    this.listRows?.(source)?.forEach((row, at) => {
      const rowId = this.displacedId(row);
      if (rowId === undefined || row === source || this.newRowIds.has(rowId)) return;
      // A partial write can leave the snapshot with other rows than `source`.
      if (!deepEqual(copies[at], row)) return;
      this.roots.set(rowId, copies[at]);
      this.#renamed.set(rowId, { row, nested: true });
      this.#index = undefined;
    });
  }

  /**
   * When the `live` subtree holds a different (replacement) object for the retained edit
   * row, give that row its own snapshot of the retained object: the ancestor's snapshot
   * keeps the copy matching its live replacement, so both stay pristine. Only that row:
   * other view/source mismatches are merely stale view objects. The next accept-mode
   * rewrite of the ancestor splices the own snapshot back in (sharing restored).
   */
  #patchRetained(live: ReadonlyMap<string, T> | undefined, retainedId = '', retained?: T): void {
    // The edit may have changed its ID: the replacement still has the one from before.
    const key = retained && this.trackedId(retained);
    if (
      retained &&
      key != null &&
      this.baselines.has(key) &&
      live?.has(retainedId) &&
      live.get(retainedId) !== retained
    ) {
      // First root + index rebuild: its descendants win (first occurrence) now and later.
      // Rows inside it are accepted with it: their own (e.g. moved-in) snapshots are absorbed.
      const own = structuredClone(retained);
      this.roots.delete(key);
      this.#renamed.delete(key);
      for (const [nestedId] of this.resolveDescendants?.([own]) ?? []) this.roots.delete(nestedId);
      this.roots = new Map([[key, own], ...this.roots]);
      this.#index = undefined;
    }
  }

  /**
   * Sync an external value into a row's single baseline object. Ancestor
   * snapshots contain that same object, so no other copy needs updating.
   * Path segments (from a hierarchy owner) are traversed without literal-key precedence;
   * an empty path replaces the whole row. A `structural` write (it replaces hierarchy
   * rows) is accepted like a pristine rewrite of the row's subtree. `owner` is the live row
   * the value is written into: references to it inside the value follow the baseline.
   */
  rebaselineCell(
    rowId: string,
    field: string | readonly string[],
    value: unknown,
    structural?: boolean,
    owner?: unknown,
  ): void {
    const baseline = this.baselines.get(rowId);
    if (!baseline) return;
    const copy = () => {
      // Clone with the owner only when the value can reach it (rare): otherwise an object
      // sync would clone the owner's whole subtree just to relink nothing.
      // Wrapped in an array so a value that IS the owner counts as reaching it.
      if (!relinkReferences([value], new Map([[owner as object, owner as object]]), true)) {
        return structuredClone(value);
      }
      const [ownerCopy, valueCopy] = structuredClone([owner, value]);
      if (valueCopy === ownerCopy) return baseline;
      relinkReferences(valueCopy, new Map([[ownerCopy as object, baseline as object]]));
      return valueCopy;
    };
    const write = () => {
      // A plain key (no path) the host's replacement row dropped leaves the baseline too, or stays
      // absent when the baseline never had it (`deepEqual` counts keys).
      const key =
        typeof field === 'string'
          ? field.includes('.')
            ? undefined
            : field
          : field.length === 1
            ? field[0]
            : undefined;
      if (key !== undefined && value === undefined && !Object.prototype.propertyIsEnumerable.call(owner, key)) {
        delete (baseline as Record<string, unknown>)[key];
      } else if (typeof field === 'string') writeCellField(baseline, field, copy());
      else if (field.length) setByPath(baseline, field, copy());
      else assignClone(baseline, value as T);
    };
    // The live rows were written already; an empty path put `value` in the owner's place.
    if (structural) this.#rewrite(rowId, baseline, (field.length ? owner : value) as T, write);
    else write();
  }

  /** Mark a row as newly inserted (no baseline). */
  markNew(rowId: string): void {
    this.newRowIds.add(rowId);
    this.committedDirtyRowIds.add(rowId);
    if (!this.roots.has(rowId)) this.#index?.delete(rowId);
  }

  /** Forget that a row was changed. */
  unmark(rowId: string): void {
    this.changedRowIds.delete(rowId);
    this.committedDirtyRowIds.delete(rowId);
  }

  /** Mark a row as dirty (external mutation). */
  markDirty(rowId: string): void {
    this.changedRowIds.add(rowId);
    this.committedDirtyRowIds.add(rowId);
  }

  /**
   * Re-snapshot each own snapshot in place (nested rows follow it), give tracked rows
   * outside every live snapshot (ancestor left the dataset) their own, and clear all sets.
   */
  markAllPristine(resolveRow: RowResolver<T>, retainedId?: string, retained?: T): void {
    // Saved new rows nested in a rewritten snapshot are indexed by that rewrite; the rest
    // (e.g. under an ID-less parent) get their own snapshot below. Resolve them first: the
    // lazy resolver batches only IDs that are still tracked.
    const saved = [...this.newRowIds].map((rowId) => [rowId, resolveRow(rowId)] as const);
    this.newRowIds.clear();
    const liveRoots: T[] = [];
    // Roots promoted by a rewrite are appended to the map and visited by this same loop.
    for (const [rowId, baseline] of this.roots) {
      const row = resolveRow(rowId);
      if (!row) continue;
      liveRoots.push(row);
      this.#rewrite(rowId, baseline, row);
    }
    const live = this.resolveDescendants?.(liveRoots);
    for (const [rowId, baseline] of [...this.baselines]) {
      const row = this.roots.has(rowId) || live?.has(rowId) ? undefined : resolveRow(rowId);
      if (!row) continue;
      this.roots.set(rowId, baseline);
      this.#rewrite(rowId, baseline, row);
    }
    for (const [rowId, row] of saved) if (row && !this.baselines.has(rowId)) this.markPristine(rowId, row);
    this.clearChanged();
    this.#patchRetained(live, retainedId, retained);
  }

  // --- Original row access ---

  /** Get deep-cloned baseline (undefined for new/untracked rows). */
  getOriginalRow(rowId: string): T | undefined {
    return getOriginalRow<T>(this.baselines, rowId);
  }

  /** Lightweight check whether a baseline exists (no cloning). */
  hasBaseline(rowId: string): boolean {
    return this.baselines.has(rowId);
  }

  // --- Aggregate queries ---

  /** Get all dirty rows with original + current data. Requires a row resolver. */
  getDirtyRows(resolveRow: RowResolver<T>): DirtyRowEntry<T>[] {
    const result: DirtyRowEntry<T>[] = [];
    this.#eachDirty(resolveRow, (id, current) => {
      result.push({ id, original: structuredClone(this.baselines.get(id) as T), current });
    });
    for (const newId of this.newRowIds) {
      const row = resolveRow(newId);
      if (row) {
        result.push({ id: newId, original: undefined, current: row });
      }
    }
    return result;
  }

  /** Get IDs of all dirty rows. Requires a row resolver. */
  getDirtyRowIds(resolveRow: RowResolver<T>): string[] {
    const ids: string[] = [];
    this.#eachDirty(resolveRow, (rowId) => {
      ids.push(rowId);
    });
    for (const newId of this.newRowIds) ids.push(newId);
    return ids;
  }

  // --- Revert operations ---

  /**
   * Revert a row to its baseline values (mutates row in-place).
   * Returns `true` when baseline existed and row was reverted.
   */
  revertRow(rowId: string, row: T): boolean {
    const rows = (this.#renamed.size && this.listRows?.(row)) || [];
    const inside = new Set(rows.map((nested) => this.trackedId(nested)));
    const reverted = revertToBaseline(this.baselines, rowId, row);
    if (reverted) {
      this.unmark(rowId);
      // Rows nested in it were replaced by copies with their original IDs.
      const nested = new Set(this.#renamed.size ? this.listRows?.(this.baselines.get(rowId) as T) : []);
      for (const [id, renamed] of this.#renamed) {
        const baseline = this.roots.get(id) as T;
        const isNested = nested.has(baseline);
        if (id === rowId) continue;
        // The ID is not enough: an unrelated row can have it, too.
        if (inside.has(id) && (isNested || rows.includes(renamed.row))) this.#drop(id);
        else if (isNested) {
          // Moved elsewhere before: it no longer shares the snapshot.
          this.roots.set(id, structuredClone(baseline));
          this.#index = undefined;
        }
      }
    }
    return reverted;
  }

  /**
   * Revert all rows to baseline values. Requires a row resolver.
   * @param changed - Receives the rows that differed from their baseline
   * @param live - The current rows; see {@link settle}
   * @returns the row objects now holding baseline values: each restored row plus the
   *   covered nested rows (restoring their ancestor replaced them with clones).
   */
  revertAll(
    resolveRow: RowResolver<T>,
    nestedRowIds: ReadonlySet<string> | undefined,
    changed: T[],
    live: () => readonly (readonly T[])[],
  ): Map<string, T> {
    const restored = new Map<string, T>();
    // Resolve every row before restoring any: a restored ID can be the one another row is found by.
    const rows = [...this.baselines].map(([rowId, baseline]) => [rowId, baseline, resolveRow(rowId)] as const);
    for (const [rowId, baseline, row] of rows) {
      // `nestedRowIds` may name another row that shares the ID: one with an own snapshot is not covered.
      if (!row || (nestedRowIds?.has(rowId) && !this.roots.has(rowId))) continue;
      if (!deepEqual(baseline, row)) changed.push(row);
      revertToBaseline(this.baselines, rowId, row);
      restored.set(rowId, row);
    }
    if (nestedRowIds?.size) {
      for (const [rowId, row] of this.resolveDescendants?.([...restored.values()]) ?? []) {
        if (nestedRowIds.has(rowId) && !restored.has(rowId)) restored.set(rowId, row);
      }
    }
    this.clearChanged();
    // The restored rows have the IDs of their baselines again, unless an inserted row has one of them now.
    for (const [rowId, row] of restored) {
      if ((this.ownId(row) ?? rowId) !== rowId) this.displaced.set(rowId, row);
      else if (this.displaced.get(rowId) === row) this.displaced.delete(rowId);
    }
    if (this.displaced.size) this.#moveFreed(live());
    return restored;
  }

  // --- Changed row queries ---

  /** Resolve changed row IDs to row objects. */
  getChangedRows(resolveRow: RowResolver<T>): T[] {
    const rows: T[] = [];
    for (const id of this.changedRowIds) {
      const row = resolveRow(id);
      if (row) rows.push(row);
    }
    return rows;
  }

  /** Forget which rows changed. Baselines stay. */
  clearChanged(): void {
    this.changedRowIds.clear();
    this.committedDirtyRowIds.clear();
  }

  /** Get a copy of changed row IDs. */
  getChangedRowIds(): string[] {
    return Array.from(this.changedRowIds);
  }

  /** Check if a row has been marked as changed. */
  isRowChanged(rowId: string): boolean {
    return this.changedRowIds.has(rowId);
  }
}

// #endregion
