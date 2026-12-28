export interface RowUpdate {
  id: string;
  changes: Record<string, unknown>;
}

/**
 * Computes the minimal set of row updates needed when only values have changed
 * (same row count, same row IDs in the same order).
 *
 * Returns an array of updates (possibly empty) when the diff is value-only, or
 * `null` when a structural change is detected (different count, different IDs
 * in sequence, or initial load from an empty snapshot).
 *
 * Called by the Angular `Grid` directive's rows effect to decide whether to
 * call `grid.updateRows()` (value-only, fast path) or `grid.rows =` (full
 * replace). Kept as a pure helper so it can be unit-tested without Angular.
 */
export function computeRowDiff<T>(next: T[], prev: T[], getId: (row: T) => string): RowUpdate[] | null {
  if (prev.length === 0 || next.length !== prev.length) return null;

  const updates: RowUpdate[] = [];
  for (let i = 0; i < next.length; i++) {
    const nextRow = next[i];
    const prevRow = prev[i];
    const nextId = getId(nextRow);
    const prevId = getId(prevRow);
    if (nextId !== prevId) return null;
    if (prevRow !== nextRow) {
      updates.push({ id: nextId, changes: nextRow as Record<string, unknown> });
    }
  }
  return updates;
}

/**
 * Whether `rows` still holds the same row objects as `copy`, the shallow copy
 * taken when it was handed to the grid.
 *
 * An array mutated in place since then (`rows.push(row)`) no longer describes
 * what the grid rendered, so {@link computeRowDiff} must not use it as `prev`.
 */
export function isUnmutated<T>(rows: readonly T[], copy: readonly T[]): boolean {
  return rows.length === copy.length && rows.every((row, i) => row === copy[i]);
}
