/**
 * RowManager — encapsulates row CRUD operations that were previously
 * inline in the DataGridElement class.
 *
 * Owns:
 * - Row ID resolution (tryResolveRowId, resolveRowIdOrThrow)
 * - Row lookup (getRow)
 * - Row mutation (updateRows, syncRows, insertRow, removeRow; grid.updateRow forwards to updateRows)
 *
 * Takes the grid reference directly (tightly coupled — this manager
 * can never live outside the grid).
 */
import type { CellChangeDetail, GridHost, RowTransaction, TransactionResult, UpdateSource } from '../types';
import { MISSING_ROW_ID, ROW_NOT_FOUND, throwDiagnostic, warnDiagnostic } from './diagnostics';
import { RenderPhase } from './render-scheduler';
import { animateRow } from './row-animation';
import { invalidateCellCache } from './rows';
import { invalidateAccessorCache, isUnsafeKey, readCellField, writeCellField } from './value-accessor';

// #region Standalone Row ID Helpers

/**
 * Try to resolve the ID for a row using a configured getRowId or fallback.
 * Returns undefined if no ID can be determined (non-throwing).
 *
 * Exported so grid.ts can use it in `#rebuildRowIdMap` without going
 * through the RowManager instance.
 */
export function tryResolveRowId<T>(row: T, getRowId?: (row: T) => string): string | undefined {
  const r = row as Record<string, unknown>;
  // Plugin loading placeholders (ServerSide blocks / GroupingRows groups in flight) are
  // not consumer rows — give them a stable internal id instead of calling `getRowId`.
  if (r?.__loading === true) {
    if (r.__index != null) return `__loading:${r.__index}`;
    if (r.__groupKey != null) return `__loading:group:${r.__groupKey}`;
    return undefined;
  }

  if (getRowId) {
    return getRowId(row);
  }

  // Fallback: common ID fields
  if (r.id != null) return String(r.id);
  if (r._id != null) return String(r._id);

  return undefined;
}

/**
 * Resolve the ID for a row, throwing if not found.
 * Exported so grid.ts `getRowId()` can call it without the RowManager.
 */
export function resolveRowIdOrThrow<T>(row: T, gridId: string, getRowId?: (row: T) => string): string {
  const id = tryResolveRowId(row, getRowId);
  if (id === undefined) {
    throwDiagnostic(
      MISSING_ROW_ID,
      'Cannot determine row ID. ' + 'Configure getRowId in gridConfig or ensure rows have an "id" property.',
      gridId,
    );
  }
  return id;
}

function removeRowsByIdentity<T>(rows: T[], removals: readonly T[]): T[] {
  const pendingRemovals = new Set(removals);
  const initialSize = pendingRemovals.size;
  const remainingRows: T[] = [];
  for (const row of rows) {
    if (!pendingRemovals.delete(row)) remainingRows.push(row);
  }

  return pendingRemovals.size === initialSize ? rows : remainingRows;
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

type TransactionRowEntry<T> = { row: T; index: number };

type TransactionRowResolver<T> = (id: string) => TransactionRowEntry<T> | undefined;

// #endregion

// #region RowManager

export class RowManager<T = any> {
  readonly #grid: GridHost<T>;
  #rowIdVersion = 0;

  constructor(grid: GridHost<T>) {
    this.#grid = grid;
  }

  // --- Row lookup ---

  getRow(id: string): T | undefined {
    const visible = this.#grid._getRowEntry(id);
    if (visible) return visible.row;
    return this.#grid.query?.<T>('rows:resolve-source-row', { id, viewOnly: true })[0];
  }

  // --- Row updates ---

  /**
   * Apply a set of field changes to a single already-resolved row, routing each
   * change through data plugins (e.g. editing) so validation, dirty tracking,
   * history, and abortion all participate.
   *
   * Per-field plugin response contract (`commitCellValue` query):
   * - `false` → a plugin vetoed the change (validation/abortion); skip the field.
   * - `true` → a plugin applied AND tracked the value itself; core must not re-apply.
   * - _(no response)_ → not handled; core applies the value in place (legacy path).
   *
   * Emits `cell-change` for each field that actually changed and returns their count
   * so callers can decide whether to schedule a render. `commit: false` skips the
   * plugin query and always applies in place (transaction updates). A `prev` row
   * that `row` replaces supplies the old values: `changes` is then a snapshot of `row` taken
   * before any hook ran, and the keys of both are compared (a key only `prev` has was dropped);
   * a veto cannot undo the replacement, and core writes into neither row.
   */
  #applyRowChanges(
    id: string,
    row: T,
    index: number,
    changes: Partial<T>,
    source: UpdateSource,
    commit = true,
    prev = row,
  ): number {
    const grid = this.#grid;
    let changed = 0;
    let rowId: string | undefined = id;
    const replaced = prev !== row;

    // Entries are read up front: a listener may change `changes` (e.g. it is another row) mid-loop.
    for (const [field, value] of Object.entries(replaced ? { ...prev, ...changes } : changes)) {
      // Guard against prototype-pollution keys before any read/query/write.
      if (isUnsafeKey(field)) continue;
      // A key only `prev` has was dropped by the host: its value is `undefined`, not `prev`'s.
      const present = !replaced || Object.hasOwn(changes, field);
      const newValue = present ? value : undefined;

      // A replaced row compares own keys (a literal dotted key is not a path, an inherited one is
      // absent), and a key present on one side only is a change even when `undefined`.
      const owned = replaced && Object.hasOwn(prev as object, field);
      const oldValue = replaced ? (owned ? (prev as Record<string, unknown>)[field] : undefined) : readCellField(prev, field);
      if (replaced ? Object.is(oldValue, newValue) && owned === present : oldValue === newValue)
        continue;

      grid.__sortEpoch = undefined;
      const responses = commit
        ? grid.query?.<boolean>('commitCellValue', {
            rowIndex: index,
            rowId: id,
            row,
            field,
            oldValue,
            newValue,
            source,
            replaced,
          })
        : undefined;
      // A veto (`false`) from ANY plugin wins regardless of response order; a
      // `true` means a plugin applied AND tracked the value itself; otherwise
      // (no boolean response) core applies the value directly.
      if (!replaced && responses?.includes(false)) continue; // vetoed (validation/abortion)

      const isCoreWrite = !replaced && !responses?.includes(true);
      const getRowId = grid.effectiveConfig?.getRowId;
      // Not `rowId`: an edit or a `cell-change` handler may have changed the ID since.
      const from = isCoreWrite ? tryResolveRowId(row, getRowId) : undefined;
      if (isCoreWrite) {
        // No data plugin handled it — apply in place (legacy behavior).
        writeCellField(row, field, newValue);
        // Invalidate the WHOLE row's accessor cache, not just (row, field): a
        // `valueAccessor` can read ANY property (e.g. field `deal.comments`
        // reading `row.dealComment`), so the cache entry — keyed by
        // `column.field` — need not match the mutated property name.
        invalidateAccessorCache(row as object);
      }
      // else: a data plugin already applied (and tracked) the value.

      // A replaced row keeps its ID (the adapter diff matched it), and `getRowId` may change in
      // the same host update, so the grid's resolver is not called on it.
      if (!replaced) {
        const nextRowId = tryResolveRowId(row, getRowId);
        if (nextRowId !== rowId) {
          rowId = nextRowId;
          this.#rowIdVersion++;
          grid._rebuildRowIdMap();
        }
        // Plugins that key state by row ID follow the row. One that applied the value has done so itself.
        if (isCoreWrite && nextRowId !== from) {
          grid._pluginManager?.emitPluginEvent('row-id-change', { row, from });
        }
      }

      changed++;

      // Not `grid._emit`: that skips a disconnected grid, whose rows `updateRow` still changes.
      grid.dispatchEvent(
        new CustomEvent('cell-change', {
          detail: {
            row,
            rowId: id,
            rowIndex: index,
            field,
            oldValue,
            newValue,
            changes,
            source,
          } as CellChangeDetail<T>,
          bubbles: true,
          composed: true,
        }),
      );
    }

    return changed;
  }

  updateRows(updates: Array<{ id: string; changes: Partial<T> }>, source: UpdateSource = 'api'): void {
    const grid = this.#grid;
    let anyChanged = false;
    const idVersion = this.#rowIdVersion;

    for (const { id, changes } of updates) {
      // Resolve from the full source dataset — not just the visible `_rows` — so a
      // row that is filtered/paged out of view can still be updated.
      const entry = grid._getSourceRowEntry(id);
      if (!entry) {
        // Warn and skip this row instead of throwing — the rest of the batch
        // (and the grid) must survive an unresolvable ID. Undo/redo replays
        // ('history') legitimately outlive deleted rows, so they skip silently.
        if (source !== 'history') {
          warnDiagnostic(
            ROW_NOT_FOUND,
            `Row with ID "${id}" not found. ` + `Ensure the row exists and getRowId is correctly configured.`,
            grid.id,
          );
        }
        continue;
      }

      const { row, index } = entry;
      if (this.#applyRowChanges(id, row, index, changes, source)) anyChanged = true;
    }

    // Schedule a single re-render for all changes.
    // Use VIRTUALIZATION (not ROWS) so the visible cells are re-rendered
    // without rebuilding the row model. A ROWS-phase rebuild re-applies
    // sort/filter from #rows, which moves rows inserted via insertRow()
    // to their sorted position — appearing as "ghost" duplicates.
    // Since data was already mutated in-place, fastPatchRow will pick up
    // the new values from the row object directly.
    if (anyChanged) {
      invalidateCellCache(grid);
      grid._requestSchedulerPhase(RenderPhase.VIRTUALIZATION);
      grid._emitDataChange(idVersion === this.#rowIdVersion);
    }
  }

  /**
   * Replace the source rows with a host's new array whose rows differ from the ones the
   * grid holds only in values: same IDs, same order. `updates` names the replaced rows and
   * their new objects from `rows`.
   *
   * Unlike `updateRows`, nothing is written into the rows the grid held: they belong to an
   * earlier array of the host, which may pass that array back (#1080). Each changed field is
   * still reported to data plugins as a `'sync'` commit against the NEW row (Editing
   * re-baselines it) and emits `cell-change`. The source replacement rebuilds the row model.
   */
  syncRows(rows: T[], updates: ReadonlyArray<{ id: string; row: T }>): void {
    const grid = this.#grid;
    // Snapshot every change before any hook or listener runs (a cascade must not pass as host
    // data). A row the grid didn't hold (e.g. removed through the API) simply arrives with `rows`.
    // Each item is the `#applyRowChanges` arguments for one row.
    const batch = updates.map(({ id, row }) => {
      const entry = grid._getSourceRowEntry(id);
      return entry && ([id, row, entry.index, { ...row }, 'sync', true, entry.row] as const);
    });
    const view = grid._rows;
    const pairs = new Map(batch.map((args) => [args?.[6], args?.[1]]));
    const getRowId = grid.effectiveConfig?.getRowId;
    const idOf = (row: T): string | undefined => {
      try {
        return tryResolveRowId(row, getRowId);
      } catch {
        return undefined; // e.g. a group row
      }
    };
    // The new rows by ID, with the descendants a hierarchy plugin lists (a replaced Tree parent
    // brings new child objects too). The adapter's pairs come first: `getRowId` may change with
    // `rows`, so the grid's resolver can disagree with the adapter's.
    const next = new Map<string | undefined, T>();
    for (const row of grid.query?.<T[]>('rows:resolve-source-rows', { all: true, roots: rows })?.[0] ?? rows) {
      next.set(idOf(row), row);
    }
    next.delete(undefined);
    // Not the `rows` setter: its queued update would put the view into source order before the
    // ROWS rebuild. The swapped view keeps its order until then, so `cell-change` listeners (e.g. a
    // cascading `updateRow`) resolve the new rows at consistent indices.
    grid.sourceRows = rows;
    grid._rows = view.map((row) => pairs.get(row) ?? next.get(idOf(row)) ?? row);
    grid._requestSchedulerPhase(RenderPhase.ROWS);
    // Plugins keyed by view index (Selection) note the swapped view (detail: the host's rows): the
    // rebuild may re-sort or re-filter it (`row-set-change` follows).
    grid._pluginManager?.emitPluginEvent('row-sync', rows);
    for (const args of batch) if (args) this.#applyRowChanges(...args);
  }

  // --- Row mutation ---

  async insertRow(index: number, row: T, animate = true): Promise<void> {
    const grid = this.#grid;

    // Clamp index to valid range
    const idx = Math.max(0, Math.min(index, grid._rows.length));

    // Add to source data (position irrelevant — pipeline will re-sort later)
    grid.sourceRows = [...grid.sourceRows, row];

    // Insert into processed view at the exact visible position
    const newRows = [...grid._rows];
    newRows.splice(idx, 0, row);
    grid._rows = newRows;

    // Refresh caches and trigger immediate re-render
    this.#invalidateAndRerender();

    // Notify plugins about the inserted row (e.g., editing dirty tracking)
    grid._pluginManager?.emitPluginEvent('row-inserted', { row, index: idx });

    grid._emitDataChange();

    if (animate) {
      await nextFrame();
      await animateRow(grid, idx, 'insert');
    }
  }

  async removeRow(index: number, animate = true): Promise<T | undefined> {
    const grid = this.#grid;
    const row = grid._rows[index];
    if (!row) return undefined;

    if (animate) {
      await animateRow(grid, index, 'remove');
    }

    // Find current position by reference (may have shifted during animation)
    const currentIdx = grid._rows.indexOf(row);
    if (currentIdx < 0) return row; // Already removed by something else

    // Remove from processed view
    const newRows = [...grid._rows];
    newRows.splice(currentIdx, 1);
    grid._rows = newRows;

    // Remove from source data
    const srcIdx = grid.sourceRows.indexOf(row);
    if (srcIdx >= 0) {
      const newSource = [...grid.sourceRows];
      newSource.splice(srcIdx, 1);
      grid.sourceRows = newSource;
    }

    // Refresh caches and trigger immediate re-render
    this.#invalidateAndRerender();

    grid._emitDataChange();

    // Clean up stale remove animation attributes after re-render
    if (animate) this.#clearRemoveAnimations();

    return row;
  }

  // --- Transaction API ---

  async applyTransaction(transaction: RowTransaction<T>, animate = true): Promise<TransactionResult<T>> {
    const result: TransactionResult<T> = { added: [], updated: [], removed: [] };
    const rowResolver = this.#createTransactionRowResolver();

    // 1. Process removes first (before indices shift from inserts)
    const hasAnimatedRemoval = await this.#txRemove(transaction, result, animate, rowResolver);
    // 2. Process updates (in-place mutation, no structural change).
    //    Removed IDs are skipped so updates don't target removed rows.
    const idVersion = this.#rowIdVersion;
    this.#txUpdate(transaction, result, rowResolver);
    const isIdChanged = idVersion !== this.#rowIdVersion;
    // 3. Process adds (append to end)
    this.#txAdd(transaction, result);
    // 4. Single render pass for all mutations
    this.#txRender(result, isIdChanged);
    // 5-7. Animations + stale-attribute cleanup
    if (animate) await this.#txAnimate(result, hasAnimatedRemoval);

    return result;
  }

  /** Transaction phase 1 — remove rows from `_rows` and `sourceRows`. */
  async #txRemove(
    transaction: RowTransaction<T>,
    result: TransactionResult<T>,
    animate: boolean,
    rowResolver: TransactionRowResolver<T>,
  ): Promise<boolean> {
    if (!transaction.remove?.length) return false;
    const grid = this.#grid;
    const removedEntries: Array<{ id: string; row: T }> = [];
    const removedSet = new Set<T>();

    for (const { id } of transaction.remove) {
      const entry = rowResolver(id);
      if (!entry || removedSet.has(entry.row)) continue;

      removedEntries.push({ id, row: entry.row });
      removedSet.add(entry.row);
    }

    if (removedEntries.length === 0) return false;

    let hasAnimatedRemoval = false;
    if (animate) {
      for (const { id, row } of removedEntries) {
        const current = rowResolver(id);
        if (!current || current.row !== row || current.index < 0) continue;
        hasAnimatedRemoval = (await animateRow(grid, current.index, 'remove')) || hasAnimatedRemoval;
      }
    }

    const sourceRows = grid.sourceRows;
    const presentRows = new Set(grid._rows);
    for (const row of sourceRows) presentRows.add(row);
    const removedRows = removedEntries.filter(({ row }) => presentRows.has(row)).map(({ row }) => row);
    if (removedRows.length === 0) return hasAnimatedRemoval;

    const nextRows = removeRowsByIdentity(grid._rows, removedRows);
    if (nextRows !== grid._rows) grid._rows = nextRows;

    const nextSourceRows = removeRowsByIdentity(sourceRows, removedRows);
    if (nextSourceRows !== sourceRows) grid.sourceRows = nextSourceRows;

    for (const row of removedRows) {
      result.removed.push(row);
    }

    return hasAnimatedRemoval;
  }

  /** Transaction phase 2 — in-place field writes, one `cell-change` per changed field. */
  #txUpdate(
    transaction: RowTransaction<T>,
    result: TransactionResult<T>,
    rowResolver: TransactionRowResolver<T>,
  ): void {
    if (!transaction.update?.length) return;
    const removedIds = new Set(transaction.remove?.map((r) => r.id));

    for (const { id, changes } of transaction.update) {
      if (removedIds.has(id)) continue;
      const entry = rowResolver(id);
      // Transactions bypass the commitCellValue query: bulk data sync, not a user/API edit.
      if (entry && this.#applyRowChanges(id, entry.row, entry.index, changes, 'api', false)) {
        result.updated.push(entry.row);
      }
    }
  }
  /** Transaction phase 3 — append new rows to `sourceRows` and `_rows`. */
  #txAdd(transaction: RowTransaction<T>, result: TransactionResult<T>): void {
    if (!transaction.add?.length) return;
    const grid = this.#grid;

    grid.sourceRows = grid.sourceRows.concat(transaction.add);
    grid._rows = grid._rows.concat(transaction.add);
    for (const row of transaction.add) {
      result.added.push(row);
    }
  }

  #createTransactionRowResolver(): TransactionRowResolver<T> {
    const grid = this.#grid;
    let sourceLookup: Map<string, TransactionRowEntry<T>> | undefined;
    let sourceLookupRows: T[] | undefined;
    let sourceLookupGetRowId = grid.effectiveConfig?.getRowId;
    let lookupVersion = this.#rowIdVersion;

    const getSourceLookup = (): Map<string, TransactionRowEntry<T>> => {
      const sourceRows = grid.sourceRows;
      const getRowId = grid.effectiveConfig?.getRowId;
      if (!sourceLookup || sourceLookupRows !== sourceRows || sourceLookupGetRowId !== getRowId) {
        sourceLookup = new Map();
        sourceLookupRows = sourceRows;
        sourceLookupGetRowId = getRowId;

        for (let index = 0; index < sourceRows.length; index++) {
          const row = sourceRows[index];
          const sourceId = tryResolveRowId(row, getRowId);
          if (sourceId !== undefined && !sourceLookup.has(sourceId)) {
            sourceLookup.set(sourceId, { row, index: -1 });
          }
        }
      }

      return sourceLookup;
    };

    return (id) => {
      if (lookupVersion !== this.#rowIdVersion) {
        sourceLookupRows = undefined;
        lookupVersion = this.#rowIdVersion;
      }

      const visible = grid._getRowEntry(id);
      if (visible) return visible;

      return getSourceLookup().get(id);
    };
  }

  /** Transaction phase 4 — one render pass covering every mutation in the batch. */
  #txRender(result: TransactionResult<T>, isIdChanged: boolean): void {
    const grid = this.#grid;
    const hasStructuralChange = result.added.length > 0 || result.removed.length > 0;
    const hasUpdates = result.updated.length > 0;

    if (hasStructuralChange) {
      this.#invalidateAndRerender();
    } else if (hasUpdates) {
      invalidateCellCache(grid);
      grid._requestSchedulerPhase(RenderPhase.VIRTUALIZATION);
    }

    if (hasStructuralChange || hasUpdates) grid._emitDataChange(!hasStructuralChange && !isIdChanged);
  }

  /** Transaction phases 5-7 — insert/change animations and stale remove-attribute cleanup. */
  async #txAnimate(result: TransactionResult<T>, hasAnimatedRemoval: boolean): Promise<void> {
    const grid = this.#grid;

    if (result.added.length > 0) {
      await nextFrame();
      for (const row of result.added) {
        const idx = grid._rows.indexOf(row);
        if (idx >= 0) await animateRow(grid, idx, 'insert');
      }
    }

    for (const row of result.updated) {
      const idx = grid._rows.indexOf(row);
      if (idx >= 0) await animateRow(grid, idx, 'change');
    }

    if (result.removed.length > 0 || hasAnimatedRemoval) this.#clearRemoveAnimations();
  }

  /**
   * Structural mutation aftermath: drop caches, rebuild the id map, bump the
   * render epoch so every pooled row is rebuilt, and re-render immediately.
   */
  #invalidateAndRerender(): void {
    const grid = this.#grid;
    invalidateCellCache(grid);
    grid._rebuildRowIdMap();
    grid.__rowRenderEpoch++;
    for (let i = 0; i < grid._rowPool.length; i++) grid._rowPool[i].__epoch = -1;
    grid.refreshVirtualWindow(true);
  }

  /** Drop `data-animating="remove"` markers left behind after the re-render. */
  #clearRemoveAnimations(): void {
    const grid = this.#grid;
    requestAnimationFrame(() => {
      const els = grid.querySelectorAll('[data-animating="remove"]');
      for (let i = 0; i < els.length; i++) els[i].removeAttribute('data-animating');
    });
  }

  #pendingTransaction: RowTransaction<T> | null = null;
  #pendingTransactionResolvers: Array<(result: TransactionResult<T>) => void> = [];
  #transactionRafId: number | null = null;

  applyTransactionAsync(transaction: RowTransaction<T>): Promise<TransactionResult<T>> {
    // Merge into pending batch
    if (!this.#pendingTransaction) {
      this.#pendingTransaction = { add: [], update: [], remove: [] };
    }
    if (transaction.add) this.#pendingTransaction.add!.push(...transaction.add);
    if (transaction.update) this.#pendingTransaction.update!.push(...transaction.update);
    if (transaction.remove) this.#pendingTransaction.remove!.push(...transaction.remove);

    return new Promise<TransactionResult<T>>((resolve) => {
      this.#pendingTransactionResolvers.push(resolve);

      if (this.#transactionRafId === null) {
        this.#transactionRafId = requestAnimationFrame(() => {
          this.#transactionRafId = null;
          const batch = this.#pendingTransaction!;
          const resolvers = this.#pendingTransactionResolvers;
          this.#pendingTransaction = null;
          this.#pendingTransactionResolvers = [];

          // Apply batched transaction without per-row animation (too many)
          this.applyTransaction(batch, false).then((result) => {
            for (const resolver of resolvers) resolver(result);
          });
        });
      }
    });
  }
}

// #endregion
