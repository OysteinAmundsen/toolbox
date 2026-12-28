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
  baselines?: ReadonlyMap<string, T>,
  accept?: Map<string, T>,
) => ReadonlyMap<string, T> | undefined;

// #endregion

// #region DirtyTrackingManager

export class DirtyTrackingManager<T> {
  constructor(private readonly resolveDescendants?: DescendantResolver<T>) {}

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

  /** Baseline per tracked row: each own snapshot, then rows nested inside snapshots. */
  get baselines(): Map<string, T> {
    if (!this.#index) {
      const index = new Map(this.roots);
      const nestedRows = this.resolveDescendants?.([...this.roots.values()]);
      this.#nested = !!nestedRows;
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
    this.baselinesWereCaptured = false;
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
      if (this.roots.delete(rowId)) this.#index = undefined;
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
    this.changedRowIds.delete(rowId);
    this.committedDirtyRowIds.delete(rowId);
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
   * (or apply `write`). The hierarchy responder moves the accepted values into existing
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
    const after = this.resolveDescendants?.([target], index, dropped);
    for (const [nestedId, row] of after ?? []) {
      // Absorbing a root keeps its descendants at their old (possibly leaf-first) index
      // slots: drop the index so it rebuilds ancestor-first (`#eachDirty` skips subtrees).
      if (this.roots.delete(nestedId)) this.#index = undefined;
      if (!index.has(nestedId) && !this.newRowIds.has(nestedId)) index.set(nestedId, row);
    }
    // The index was materialised above, so a dropped one means a root was absorbed.
    if (!this.#index && !this.roots.has(rowId)) this.roots.set(rowId, target);
    for (const [nestedId, row] of dropped) {
      if (!after?.has(nestedId) && index.get(nestedId) === row) this.roots.set(nestedId, row);
    }
  }

  /** Re-key an own snapshot and tracking membership after a synced ID change (nested rows re-index). */
  rekey(from: string, to: string): void {
    const root = this.roots.get(from);
    if (root) {
      this.roots.delete(from);
      this.roots.set(to, root);
    }
    for (const rowIds of [this.newRowIds, this.changedRowIds, this.committedDirtyRowIds]) {
      if (rowIds.delete(from)) rowIds.add(to);
    }
    this.#index = undefined;
  }

  /**
   * When the `live` subtree holds a different (replacement) object for the retained edit
   * row, give that row its own snapshot of the retained object: the ancestor's snapshot
   * keeps the copy matching its live replacement, so both stay pristine. Only that row:
   * other view/source mismatches are merely stale view objects. The next accept-mode
   * rewrite of the ancestor splices the own snapshot back in (sharing restored).
   */
  #patchRetained(live: ReadonlyMap<string, T> | undefined, retainedId = '', retained?: T): void {
    if (retained && this.baselines.has(retainedId) && live?.has(retainedId) && live.get(retainedId) !== retained) {
      // First root + index rebuild: its descendants win (first occurrence) now and later.
      // Rows inside it are accepted with it: their own (e.g. moved-in) snapshots are absorbed.
      const own = structuredClone(retained);
      this.roots.delete(retainedId);
      for (const [nestedId] of this.resolveDescendants?.([own]) ?? []) this.roots.delete(nestedId);
      this.roots = new Map([[retainedId, own], ...this.roots]);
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
      if (typeof field === 'string') writeCellField(baseline, field, copy());
      else if (field.length) setByPath(baseline, field, copy());
      else assignClone(baseline, value as T);
    };
    if (structural) this.#rewrite(rowId, baseline, undefined, write);
    else write();
  }

  /** Mark a row as newly inserted (no baseline). */
  markNew(rowId: string): void {
    this.newRowIds.add(rowId);
    this.committedDirtyRowIds.add(rowId);
    if (!this.roots.has(rowId)) this.#index?.delete(rowId);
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
    const reverted = revertToBaseline(this.baselines, rowId, row);
    if (reverted) {
      this.changedRowIds.delete(rowId);
      this.committedDirtyRowIds.delete(rowId);
    }
    return reverted;
  }

  /**
   * Revert all rows to baseline values. Requires a row resolver.
   * @param changed - Receives the rows that differed from their baseline
   * @returns the row objects now holding baseline values: each restored row plus the
   *   covered nested rows (restoring their ancestor replaced them with clones).
   */
  revertAll(resolveRow: RowResolver<T>, nestedRowIds: ReadonlySet<string> | undefined, changed: T[]): Map<string, T> {
    const restored = new Map<string, T>();
    for (const [rowId, baseline] of this.baselines) {
      if (nestedRowIds?.has(rowId)) continue;
      const row = resolveRow(rowId);
      if (!row) continue;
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
