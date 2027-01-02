/**
 * Latest-ref slots for callbacks inside feature props (#824).
 *
 * A template inline arrow is a new function on every parent render. Plugins receive a
 * stable forwarding wrapper instead, so a new identity updates the slot and requests a
 * row re-process rather than re-creating every feature plugin.
 */
export interface FeatureCallbackSlot {
  path: string[];
  current: (...args: never[]) => unknown;
  refresh?: () => void;
  /** The adapter's copy of the callback's owner object, and the consumer's latest original. */
  copy?: object;
  owner?: object;
}

const callbackRefresh = Symbol.for('@toolbox-web/grid-vue:callback-refresh/v1');
type RefreshableCallback = { [callbackRefresh]?: (refresh: () => void) => void };

/** Let a feature bridge re-render its own output in place when the slot's callback changes. */
export function registerCallbackRefresh(callback: object, refresh: () => void): void {
  (callback as RefreshableCallback)[callbackRefresh]?.(refresh);
}

/** Return a copy of `value` with the callback at `path` replaced by a forwarding wrapper. */
export function wrapFeatureCallback(value: unknown, path: string[], slots: FeatureCallbackSlot[], depth = 0): unknown {
  if (depth === path.length) {
    if (typeof value !== 'function') return value;
    const slot: FeatureCallbackSlot = { path, current: value as (...args: never[]) => unknown };
    slots.push(slot);
    // A regular function forwards `this`, so method-style callbacks (`dataSource.getRows()`) keep their
    // receiver. A call on the adapter's copy runs against the consumer's latest original object instead,
    // so `this.calls++` and WeakMap state keyed by the source keep working.
    const forward = function (this: unknown, ...args: never[]) {
      return slot.current.apply(slot.copy !== undefined && this === slot.copy ? slot.owner : this, args);
    };
    // Keep the original arity: bridges branch on `length` (imperative `(container, params)` filter panels).
    Object.defineProperty(forward, 'length', { value: slot.current.length });
    return Object.assign(forward, {
      [callbackRefresh]: (refresh: () => void) => {
        slot.refresh = refresh;
      },
    });
  }
  if (Array.isArray(value)) {
    const items = value.slice();
    const index = Number(path[depth]);
    items[index] = wrapFeatureCallback(items[index], path, slots, depth + 1);
    return items;
  }
  if (typeof value === 'object' && value !== null) {
    const property = path[depth];
    // Data values are read through the object (unwrapping Vue refs on reactive configs); accessors are
    // kept as descriptors so getters stay live on the copy.
    const descriptors = Object.getOwnPropertyDescriptors(value);
    // Accessors run against the original, so WeakMap/private state keyed by it still resolves.
    for (const [key, descriptor] of Object.entries(descriptors)) {
      if ('value' in descriptor) descriptor.value = Reflect.get(value, key);
      if (descriptor.get) descriptor.get = descriptor.get.bind(value);
      if (descriptor.set) descriptor.set = descriptor.set.bind(value);
    }
    const next = wrapFeatureCallback(Reflect.get(value, property), path, slots, depth + 1);
    descriptors[property] = { value: next, writable: true, enumerable: true, configurable: true };
    return Object.create(Object.getPrototypeOf(value), descriptors);
  }
  return value;
}

function resolveObject(root: unknown, path: string[]): object | undefined {
  const value = resolveFeatureCallback(root as Record<string, unknown>, path);
  return typeof value === 'object' && value !== null ? value : undefined;
}

/**
 * After every path is wrapped, record each slot's final copied owner and the consumer's original
 * owner. Binding once at the end matters: several callbacks on one object re-copy it per path.
 */
export function bindSlotOwners(slots: FeatureCallbackSlot[], wrapped: unknown, original: unknown): void {
  for (const slot of slots) {
    const parent = slot.path.slice(0, -1);
    const copy = resolveObject(wrapped, parent);
    const owner = resolveObject(original, parent);
    if (copy && owner && copy !== owner) {
      slot.copy = copy;
      slot.owner = owner;
    }
  }
}

/** Read the callback currently at `path` (reactive reads are tracked by the caller's effect). */
export function resolveFeatureCallback(features: Record<string, unknown>, path: string[]): unknown {
  let callback: unknown = features;
  for (const property of path) {
    if (typeof callback !== 'object' || callback === null) return undefined;
    callback = Reflect.get(callback, property);
  }
  return callback;
}

/** Point each slot at the latest callback; returns true when any identity changed. */
export function updateFeatureCallbackSlots(slots: FeatureCallbackSlot[], features: Record<string, unknown>): boolean {
  let changed = false;
  for (const slot of slots) {
    const owner = resolveFeatureCallback(features, slot.path.slice(0, -1));
    const callback = typeof owner === 'object' && owner !== null ? Reflect.get(owner, slot.path.at(-1)!) : undefined;
    if (typeof callback !== 'function') continue;
    // Keep the latest original owner current for receiver substitution, even when the callback is unchanged.
    slot.owner = owner as object;
    if (callback !== slot.current) {
      slot.current = callback as (...args: never[]) => unknown;
      slot.refresh?.();
      changed = true;
    }
  }
  return changed;
}
