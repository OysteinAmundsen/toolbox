/**
 * In-place reference relinking for deep clones spliced into existing objects.
 *
 * Shared by Editing (in-place baseline rewrites/reverts) and Tree (snapshot splicing);
 * inlined per plugin bundle like the rest of `plugins/shared/`.
 * @internal
 */

/**
 * Replace every reference to a key of `links` reachable from `root` — object fields,
 * array slots, Map keys and values, Set members — with its mapped object, in place.
 * Mapped objects themselves are not traversed. Keeps cyclic and back references (e.g.
 * `row.self = row`, `child.parent = row`) pointing at the object that replaced a clone.
 * Only for snapshot objects the caller owns: Maps and Sets are rebuilt (order kept).
 * With `dry`, nothing is written: it only reports whether any key of `links` is reachable.
 * @returns whether a key of `links` was reached
 */
export function relinkReferences(root: unknown, links: ReadonlyMap<object, object>, dry?: boolean): boolean {
  const pending: unknown[] = [root];
  const seen = new WeakSet<object>();
  let found = false;
  const swap = (value: unknown) => {
    const mapped = value && typeof value === 'object' ? links.get(value) : undefined;
    if (mapped) found = true;
    else pending.push(value);
    return mapped ?? value;
  };
  while (pending.length > 0 && !(dry && found)) {
    const node = pending.pop();
    // Binary views (typed arrays, DataView) hold no object references: never walk their bytes.
    if (!node || typeof node !== 'object' || seen.has(node) || ArrayBuffer.isView(node)) continue;
    seen.add(node);
    if (node instanceof Map || node instanceof Set) {
      const entries = [...node];
      // Dry runs only map the owner to itself and never clear: re-adding is a no-op.
      if (!dry) node.clear();
      for (const entry of entries) {
        if (node instanceof Map) node.set(swap(entry[0]), swap(entry[1]));
        else node.add(swap(entry));
      }
    } else {
      const fields = node as Record<string, unknown>;
      for (const key of Object.keys(fields)) {
        const value = swap(fields[key]);
        if (!dry) fields[key] = value;
      }
    }
  }
  return found;
}
