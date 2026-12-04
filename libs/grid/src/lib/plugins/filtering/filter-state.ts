/**
 * Column-state helpers for the Filtering plugin: type-aware filter equality (change detection on
 * restore) and defensive copies of filter values crossing the column-state boundary.
 */

import type { FilterModel } from './types';

const sameFilterValue = (a: unknown, b: unknown, seen = new WeakMap<object, object>()): boolean => {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return false;

  const paired = seen.get(a);
  if (paired !== undefined) return paired === b;
  seen.set(a, b);

  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && Object.is(a.getTime(), b.getTime());
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((value, index) => sameFilterValue(value, b[index], seen))
    );
  }

  const prototype = Object.getPrototypeOf(a);
  if (prototype !== Object.getPrototypeOf(b) || (prototype !== Object.prototype && prototype !== null)) return false;

  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  return (
    keysA.length === keysB.length &&
    keysA.every(
      (key) =>
        Object.prototype.hasOwnProperty.call(b, key) && sameFilterValue(Reflect.get(a, key), Reflect.get(b, key), seen),
    )
  );
};

const sameSetFilterValues = (a: unknown, b: unknown): boolean => {
  if (!Array.isArray(a) || !Array.isArray(b)) return sameFilterValue(a, b);
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every((value) => right.has(value));
};

/** Whether two filter models are equivalent, with type-aware values and Set membership for set operators. */
export const sameFilterState = (a: FilterModel, b: FilterModel): boolean =>
  a.type === b.type &&
  a.operator === b.operator &&
  (a.operator === 'in' || a.operator === 'notIn'
    ? sameSetFilterValues(a.value, b.value) && sameFilterValue(a.valueTo, b.valueTo)
    : sameFilterValue(a.value, b.value) && sameFilterValue(a.valueTo, b.valueTo));

export const copyColumnStateFilterValue = (value: unknown): unknown => {
  if (value instanceof Date) return new Date(value.getTime());
  return Array.isArray(value) ? [...value] : value;
};
