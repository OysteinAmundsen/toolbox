export interface RowUpdate<T = Record<string, unknown>> {
  id: string;
  /** The changed row's new object, from `next`. */
  row: T;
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
 * call `grid._syncRows()` (value-only) or `grid.rows =` (full
 * replace). Kept as a pure helper so it can be unit-tested without Angular.
 */
export function computeRowDiff<T>(next: T[], prev: T[], getId: (row: T) => string): RowUpdate<T>[] | null {
  if (prev.length === 0 || next.length !== prev.length) return null;

  const updates: RowUpdate<T>[] = [];
  // A throw (a resolver that changed with `rows` and misses a field of an earlier row, or a
  // throwing getter) replaces the rows instead.
  try {
    for (let i = 0; i < next.length; i++) {
      const nextRow = next[i];
      const prevRow = prev[i];
      // A nullish or primitive entry has no values to compare (nor, often, an ID): any change replaces the rows.
      if (typeof prevRow !== 'object' || typeof nextRow !== 'object' || prevRow === null || nextRow === null) {
        if (prevRow !== nextRow) return null;
        continue;
      }
      const nextId = getId(nextRow);
      if (nextId !== getId(prevRow)) return null;
      // Equal values in a new object change nothing: no sync, no rebuild, no `data-change` (#1080).
      if (prevRow !== nextRow && !sameValues(prevRow, nextRow)) updates.push({ id: nextId, row: nextRow });
    }
  } catch {
    return null;
  }
  return updates;
}

/** Whether two rows hold the same own enumerable values (a host may map equal values into new objects). */
function sameValues(a: unknown, b: unknown): boolean {
  const keys = Object.keys(a as object);
  return (
    keys.length === Object.keys(b as object).length &&
    keys.every(
      (key) =>
        Object.prototype.propertyIsEnumerable.call(b, key) &&
        Object.is((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    )
  );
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
