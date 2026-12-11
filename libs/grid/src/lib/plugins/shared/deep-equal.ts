/**
 * One-to-one structural match of two collections' members (Map entries are
 * `[key, value]` pairs): each member of `b` can match only one member of `a`.
 */
function sameMembers(a: unknown[], b: unknown[]): boolean {
  if (a.length !== b.length) return false;
  const unused = [...b];
  for (const member of a) {
    const index = unused.findIndex((other) => deepEqual(member, other));
    if (index === -1) return false;
    unused.splice(index, 1);
  }
  return true;
}

/**
 * Deep comparison of two values. Handles primitives (`NaN` equals `NaN`), plain
 * objects, arrays, Dates, RegExps, Maps and Sets — the value types `structuredClone`
 * produces on row data (so Map keys and Set members compare structurally).
 */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b || (a !== a && b !== b)) return true; // second clause: NaN
  if (a == null || b == null) return false;
  if (typeof a !== typeof b) return false;

  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (a instanceof RegExp && b instanceof RegExp) return a.source === b.source && a.flags === b.flags;
  // Mismatched kinds would otherwise pass the key comparison ({} vs [] vs Date vs Map/Set).
  if (
    a instanceof Date ||
    b instanceof Date ||
    a instanceof RegExp ||
    b instanceof RegExp ||
    Array.isArray(a) !== Array.isArray(b) ||
    a instanceof Map !== b instanceof Map ||
    a instanceof Set !== b instanceof Set
  )
    return false;

  // Map / Set comparison (they hold no enumerable keys)
  if (a instanceof Map && b instanceof Map) return sameMembers([...a], [...b]);
  if (a instanceof Set && b instanceof Set) return sameMembers([...a], [...b]);

  // Array comparison
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }

  // Object comparison
  if (typeof a === 'object') {
    const aObj = a as Record<string, unknown>;
    const bObj = b as Record<string, unknown>;
    const keysA = Object.keys(aObj);
    const keysB = Object.keys(bObj);
    if (keysA.length !== keysB.length) return false;
    for (const key of keysA) {
      if (!Object.prototype.hasOwnProperty.call(bObj, key) || !deepEqual(aObj[key], bObj[key])) return false;
    }
    return true;
  }

  return false;
}
