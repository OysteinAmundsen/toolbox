/**
 * Pure functions for dirty tracking baseline management.
 *
 * Extracted from EditingPlugin to keep the plugin under the 2,000 line target.
 * All functions are stateless — the caller owns the baseline `Map`.
 *
 * @internal
 */

import { invalidateAccessorCache, readCellField } from '../../../core/internal/value-accessor';
import { assignOwn } from '../../shared/assign-own';
import { deepEqual, type PairMemo } from '../../shared/deep-equal';
import { relinkReferences } from '../../shared/relink-references';

// #region Types

/**
 * Detail for `dirty-change` custom events.
 * @since 1.23.0
 */
export interface DirtyChangeDetail<T = unknown> {
  /** Row ID (from getRowId) */
  rowId: string;
  /** Current row data */
  row: T;
  /** Baseline (original) row data, or undefined for newly inserted rows */
  original: T | undefined;
  /**
   * Transition type:
   * - `'modified'` — row differs from baseline
   * - `'new'` — row was inserted via `insertRow()` and has no baseline
   * - `'reverted'` — row was reverted to baseline via `revertRow()`
   * - `'pristine'` — row was explicitly marked pristine via `markAsPristine()`
   */
  type: 'modified' | 'new' | 'reverted' | 'pristine';
}

/**
 * Result of getDirtyRows(): each entry has the row ID, original (baseline),
 * and current data.
 * @since 1.23.0
 */
export interface DirtyRowEntry<T = unknown> {
  id: string;
  /** The original (baseline) row data, or `undefined` for newly inserted rows. */
  original: T | undefined;
  current: T;
}

/**
 * Detail for `baselines-captured` custom events.
 *
 * Emitted after the render pipeline completes when new baseline snapshots
 * were captured during `processRows`.
 * @since 1.23.0
 */
export interface BaselinesCapturedDetail {
  /** Total number of tracked baselines (not just newly captured). */
  count: number;
}

// #endregion

// #region Baseline Capture

/**
 * Capture baselines for rows not already tracked (first-write-wins).
 *
 * Uses `structuredClone` for deep copy so nested objects cannot be mutated
 * through shared references.
 *
 * @param baselines - Map of rowId → deep-cloned baseline row data
 * @param rows - Rows to snapshot
 * @param getRowId - Function to resolve row ID (may throw; exceptions are swallowed)
 */
export function captureBaselines<T>(
  baselines: Map<string, T>,
  rows: readonly T[],
  getRowId: (row: T) => string | undefined,
  onCaptured?: (rowId: string, baseline: T) => void,
): void {
  for (const row of rows) {
    // Loading placeholders (ServerSide blocks in flight) have a stable internal id but
    // hold no data — snapshotting them would retain one clone per unloaded slot.
    if ((row as { __loading?: unknown } | null)?.__loading === true) continue;
    try {
      const id = getRowId(row);
      if (id != null && !baselines.has(id)) {
        const baseline = structuredClone(row);
        baselines.set(id, baseline);
        onCaptured?.(id, baseline);
      }
    } catch {
      // Row has no resolvable ID — skip
    }
  }
}

// #endregion

// #region Dirty Detection

/**
 * Check whether a row's current data differs from its baseline.
 *
 * Uses deep property comparison so that `structuredClone`'d baselines
 * with nested objects/arrays/Dates compare correctly.
 */
export function isRowDirty<T>(baselines: Map<string, T>, rowId: string, currentRow: T, unequal?: PairMemo): boolean {
  const baseline = baselines.get(rowId);
  if (!baseline) return false; // No baseline → row is "new" or untracked
  return !deepEqual(baseline, currentRow, unequal);
}

/**
 * Check whether a single cell (field) differs from its baseline value.
 *
 * Returns `false` when no baseline exists for the row.
 */
export function isCellDirty<T>(baselines: Map<string, T>, rowId: string, currentRow: T, field: string): boolean {
  const baseline = baselines.get(rowId);
  if (!baseline) return false;
  const baselineValue = readCellField(baseline, field);
  const currentValue = readCellField(currentRow, field);
  return !deepEqual(baselineValue, currentValue);
}

// #endregion

// #region State Transitions

/**
 * Mark a row as pristine: re-snapshot baseline from current data.
 *
 * After calling this, `isRowDirty` returns `false` for the row (until it
 * is edited again).
 */
export function markPristine<T>(baselines: Map<string, T>, rowId: string, currentRow: T): void {
  baselines.set(rowId, structuredClone(currentRow));
}

/**
 * Get the original (baseline) row data as a deep clone.
 *
 * Returns `undefined` if no baseline exists (e.g. newly inserted row).
 */
export function getOriginalRow<T>(baselines: Map<string, T>, rowId: string): T | undefined {
  const baseline = baselines.get(rowId);
  return baseline ? structuredClone(baseline) : undefined;
}

/**
 * Replace `target`'s own fields with a deep clone of `source` (deletes keys
 * absent from `source`). Mutates `target` in place so references stay valid;
 * references back to the source root (cyclic rows, `row.self = row`) point at `target`.
 */
export function assignClone<T>(target: T, source: T): void {
  const sourceObj = structuredClone(source) as Record<string, unknown>;
  const targetObj = target as Record<string, unknown>;
  relinkReferences(sourceObj, new Map([[sourceObj, targetObj]]));
  for (const key of Object.keys(targetObj)) {
    if (!Object.prototype.hasOwnProperty.call(sourceObj, key)) delete targetObj[key];
  }
  assignOwn(targetObj, sourceObj);
}

/**
 * Revert a row to its baseline values by mutating the current row in-place.
 *
 * Restores a deep clone of the baseline so the live row never shares nested
 * objects with it — a later in-place nested edit would otherwise rewrite the
 * baseline too (#758). Keys absent from the baseline are deleted. Invalidates the
 * row's accessor cache.
 *
 * Returns `true` if a baseline existed and the row was reverted, `false` otherwise.
 */
export function revertToBaseline<T>(baselines: Map<string, T>, rowId: string, currentRow: T): boolean {
  const baseline = baselines.get(rowId);
  if (!baseline) return false;
  assignClone(currentRow, baseline);
  invalidateAccessorCache(currentRow as object);
  return true;
}

// #endregion
