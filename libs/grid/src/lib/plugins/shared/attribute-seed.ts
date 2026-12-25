import type { ColumnConfig, ColumnInternal } from '../../core/types';

/**
 * Claim a column for seeding from its light-DOM element. Returns the element the first time `owner`
 * claims the column, `undefined` afterwards or when the column has no element.
 *
 * An attribute supplies INITIAL state only (#272). The claim is recorded on the column rather than on
 * the element: copies and columns fed back through `grid.columns` keep it, so a cleared runtime value
 * is not re-seeded, while a column rebuilt from its sources has none and is seeded again (#825).
 *
 * @param column - Runtime column; the claim is written to it
 * @param key - Plugin-specific marker. Keep it an enumerable `__` string: `columnInference: 'merge'`
 *   drops symbols, and the row-model key ignores `__` properties
 * @param owner - Token identifying the attached plugin; replace it on detach to seed again
 */
export function claimSeedElement(column: ColumnConfig, key: `__${string}`, owner: object): HTMLElement | undefined {
  const col = column as ColumnInternal & Record<string, unknown>;
  if (!col.__element || col[key] === owner) return undefined;
  col[key] = owner;
  return col.__element;
}
