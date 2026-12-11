/**
 * One-to-one structural match of two collections' members (Map entries are
 * `[key, value]` pairs): each member of `b` can match only one member of `a`.
 */
type SeenPairs = WeakMap<object, WeakSet<object>>;

function sameMembers(a: unknown[], b: unknown[], seenPairs: SeenPairs): boolean {
  if (a.length !== b.length) return false;
  const unused = [...b];
  for (const member of a) {
    const index = unused.findIndex((other) => deepEqualInner(member, other, seenPairs));
    if (index === -1) return false;
    unused.splice(index, 1);
  }
  return true;
}

function compareArrayBuffers(a: object, b: object): boolean | undefined {
  if (!(a instanceof ArrayBuffer) && !(b instanceof ArrayBuffer)) return undefined;
  if (!(a instanceof ArrayBuffer) || !(b instanceof ArrayBuffer)) return false;

  let bytesA: Uint8Array;
  let bytesB: Uint8Array;
  try {
    bytesA = new Uint8Array(a);
    bytesB = new Uint8Array(b);
  } catch (error) {
    if (error instanceof TypeError) return false;
    throw error;
  }
  return sameBytes(bytesA, bytesB);
}

function compareDataViews(a: object, b: object): boolean | undefined {
  if (!(a instanceof DataView) && !(b instanceof DataView)) return undefined;
  if (!(a instanceof DataView) || !(b instanceof DataView)) return false;

  let bytesA: Uint8Array;
  let bytesB: Uint8Array;
  try {
    bytesA = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    bytesB = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  } catch (error) {
    if (error instanceof TypeError) return false;
    throw error;
  }
  return sameBytes(bytesA, bytesB);
}

function compareDates(a: object, b: object): boolean | undefined {
  if (!(a instanceof Date) && !(b instanceof Date)) return undefined;
  return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
}

function compareRegexps(a: object, b: object): boolean | undefined {
  if (!(a instanceof RegExp) && !(b instanceof RegExp)) return undefined;
  return a instanceof RegExp && b instanceof RegExp && a.source === b.source && a.flags === b.flags;
}

function hasDifferentCollectionKind(a: object, b: object): boolean {
  return (
    Array.isArray(a) !== Array.isArray(b) ||
    a instanceof Map !== b instanceof Map ||
    a instanceof Set !== b instanceof Set
  );
}

function compareSpecialValues(a: object, b: object): boolean | undefined {
  const dateResult = compareDates(a, b);
  if (dateResult !== undefined) return dateResult;
  const regexpResult = compareRegexps(a, b);
  if (regexpResult !== undefined) return regexpResult;
  const arrayBufferResult = compareArrayBuffers(a, b);
  if (arrayBufferResult !== undefined) return arrayBufferResult;
  const dataViewResult = compareDataViews(a, b);
  if (dataViewResult !== undefined) return dataViewResult;
  if (hasDifferentCollectionKind(a, b)) return false;
  return undefined;
}

function sameArray(a: unknown[], b: unknown[], seenPairs: SeenPairs): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!deepEqualInner(a[i], b[i], seenPairs)) return false;
  }
  return true;
}

function sameCollection(a: object, b: object, seenPairs: SeenPairs): boolean | undefined {
  if (a instanceof Map && b instanceof Map) return sameMembers([...a], [...b], seenPairs);
  if (a instanceof Set && b instanceof Set) return sameMembers([...a], [...b], seenPairs);
  if (Array.isArray(a) && Array.isArray(b)) return sameArray(a, b, seenPairs);
  return undefined;
}

function sameObjectProperties(a: object, b: object, seenPairs: SeenPairs): boolean {
  const aObj = a as Record<string, unknown>;
  const bObj = b as Record<string, unknown>;
  const keysA = Object.keys(aObj);
  const keysB = Object.keys(bObj);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(bObj, key) || !deepEqualInner(aObj[key], bObj[key], seenPairs))
      return false;
  }
  return true;
}

function compareObjectContents(a: object, b: object, seenPairs: SeenPairs): boolean {
  let matches = seenPairs.get(a);
  if (matches?.has(b)) return true;
  if (!matches) {
    matches = new WeakSet<object>();
    seenPairs.set(a, matches);
  }
  matches.add(b);

  try {
    const collectionResult = sameCollection(a, b, seenPairs);
    if (collectionResult !== undefined) return collectionResult;
    return sameObjectProperties(a, b, seenPairs);
  } finally {
    matches.delete(b);
  }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Deep comparison of two values. Handles primitives (`NaN` equals `NaN`), plain
 * objects, arrays, Dates, RegExps, Maps and Sets — the value types `structuredClone`
 * produces on row data (so Map keys and Set members compare structurally), including
 * cyclic graphs, ArrayBuffers and DataViews.
 */
export function deepEqual(a: unknown, b: unknown): boolean {
  return deepEqualInner(a, b, new WeakMap<object, WeakSet<object>>());
}

function deepEqualInner(a: unknown, b: unknown, seenPairs: SeenPairs): boolean {
  if (a === b || (a !== a && b !== b)) return true; // second clause: NaN
  if (a == null || b == null || typeof a !== typeof b || typeof a !== 'object') return false;

  const specialResult = compareSpecialValues(a, b);
  if (specialResult !== undefined) return specialResult;
  return compareObjectContents(a, b, seenPairs);
}
