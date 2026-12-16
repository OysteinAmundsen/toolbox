/**
 * Copy a source object's own enumerable fields onto a target as own data properties.
 *
 * Shared by Editing (baseline rewrites/reverts) and Tree (snapshot splicing); inlined per
 * plugin bundle like the rest of `plugins/shared/`.
 * @internal
 */

/**
 * `Object.assign`, except that an own `__proto__` field (e.g. from `JSON.parse`) is
 * defined as data instead of invoking the inherited prototype setter, so it is neither
 * lost nor turned into a prototype change on `target`.
 */
export function assignOwn(target: object, source: object): void {
  for (const key of Object.keys(source)) {
    const value = (source as Record<string, unknown>)[key];
    if (key === '__proto__') {
      Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
    } else {
      (target as Record<string, unknown>)[key] = value;
    }
  }
}
