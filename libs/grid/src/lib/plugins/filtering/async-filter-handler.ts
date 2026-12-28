import { tryResolveRowId } from '../../core/internal/row-manager';

export function settleAsyncFilterHandler<T>(
  invoke: () => T | Promise<T>,
  isCurrent: () => boolean,
  onResult: (rows: T[]) => void,
  onError: (error: unknown) => void,
): void {
  try {
    const result = invoke();
    if (result && typeof (result as Promise<T[]>).then === 'function') {
      (result as Promise<T[]>).then(
        (rows) => {
          if (isCurrent()) onResult(rows);
        },
        (error) => {
          if (isCurrent()) onError(error);
        },
      );
    } else {
      if (isCurrent()) onResult(result as T[]);
    }
  } catch (error) {
    if (isCurrent()) onError(error);
  }
}

/** What a pending request must remember to keep rows that change in place before its response arrives. */
export interface PendingFilterRequest {
  /** The grid's rows, in the order they had when the request started. */
  sourceRows: readonly unknown[];
  /** The ID each of `sourceRows` had then, by index. A row's ID can change while the request is pending. */
  ids: (string | undefined)[];
  /** Rows changed in place since then. */
  changed: Set<unknown>;
}

/**
 * `result` with its copies of changed rows replaced by the grid's own, newer rows. Rows the handler
 * returned by reference stay where they are, no changed row is used twice, and an ID that several
 * rows shared is not matched: it cannot tell which of them a copy stands for.
 *
 * @param getRowId - The resolver that produced `ids`, even if the grid's has changed since
 */
export function keepChangedRows(
  result: unknown[],
  { sourceRows, ids, changed }: PendingFilterRequest,
  getRowId: ((row: unknown) => string) | undefined,
): unknown[] {
  if (!changed.size) return result;
  const own = new Set(sourceRows);
  const returned = new Set(result);
  const byId = new Map<string | undefined, unknown>();
  const seen = new Set<string>();
  sourceRows.forEach((row, i) => {
    const id = ids[i];
    if (id === undefined) return;
    if (seen.has(id)) byId.delete(id);
    else if (changed.has(row) && !returned.has(row)) byId.set(id, row);
    seen.add(id);
  });
  return result.map((row) => {
    if (own.has(row)) return row;
    const id = tryResolveRowId(row, getRowId);
    const current = byId.get(id);
    byId.delete(id);
    return current ?? row;
  });
}
