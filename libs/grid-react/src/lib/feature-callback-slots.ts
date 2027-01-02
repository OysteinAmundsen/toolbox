import { getStableFeatureCallbacks } from './portal-bridge';

export interface FeatureCallbackSlot {
  feature: string;
  path: string[];
  current: (...args: never[]) => unknown;
  /** Registered renderer path: refreshed in place instead of re-processing rows. */
  stable: boolean;
  refresh?: () => boolean;
  /** The adapter's copy of the callback's owner object, and the consumer's latest original. */
  copy?: object;
  owner?: object;
}

/** Render work needed after feature callbacks change identity. */
export type CallbackRefreshPhase = 'none' | 'style' | 'rows';

const callbackRefresh = Symbol.for('@toolbox-web/grid-react:callback-refresh/v1');
type RefreshableCallback = { [callbackRefresh]?: (refresh: NonNullable<FeatureCallbackSlot['refresh']>) => void };

export function registerCallbackRefresh(callback: object, refresh: NonNullable<FeatureCallbackSlot['refresh']>): void {
  (callback as RefreshableCallback)[callbackRefresh]?.(refresh);
}

const refTokens = new WeakMap<object, number>();
let nextRefToken = 0;

export function getRefToken(value: object): number {
  let id = refTokens.get(value);
  if (id === undefined) {
    id = ++nextRefToken;
    refTokens.set(value, id);
  }
  return id;
}

export function matchesCallbackPath(path: string[], patterns: ReadonlyArray<readonly string[]>): boolean {
  return patterns.some(
    (pattern) =>
      pattern.length === path.length &&
      pattern.every((part, index) => part === path[index] || (part === '*' && /^\d+$/.test(path[index]))),
  );
}

function addCallback(
  path: string[],
  callback: (...args: never[]) => unknown,
  wrappable: boolean,
  featurePaths: string[][],
  callbacks: Array<[string[], number | string]>,
): void {
  if (wrappable) featurePaths.push(path);
  // Bridges pick a code path from a callback's arity (imperative `(container, params)` filter panels),
  // so an arity change must still reconfigure.
  callbacks.push([path, wrappable ? `arity:${callback.length}` : getRefToken(callback)]);
}

function isUnvisitedObject(value: unknown, ancestors: WeakSet<object>): value is object {
  return typeof value === 'object' && value !== null && !ancestors.has(value);
}

/**
 * Only plain objects and arrays can be copied to hold a slot wrapper without losing a prototype.
 * React elements and `memo`/`forwardRef`/`lazy` objects (`$$typeof`) are plain too, but copying them
 * or wrapping their `type`/`render` would change component identity.
 */
function isPlainContainer(value: object): boolean {
  if (Array.isArray(value)) return true;
  const prototype = Object.getPrototypeOf(value);
  return (prototype === Object.prototype || prototype === null) && !('$$typeof' in value);
}

/**
 * Record each callback in a feature configuration. Callbacks reached through plain
 * objects and arrays go into `featurePaths` and are served from a latest-ref slot, so
 * their identity stays out of the memo key (#824). Callbacks inside other objects
 * (class instances) keep an identity token and reconfigure the feature when replaced.
 */
export function collectFeatureCallbacks(
  value: unknown,
  featurePaths: string[][],
  callbacks: Array<[string[], number | string]>,
  path: string[] = [],
  ancestors = new WeakSet<object>(),
  wrappable = true,
): void {
  if (typeof value === 'function') {
    addCallback(path, value as (...args: never[]) => unknown, wrappable && path.length > 0, featurePaths, callbacks);
    return;
  }
  if (!isUnvisitedObject(value, ancestors)) return;
  const plain = wrappable && isPlainContainer(value);
  ancestors.add(value);
  for (const property of Object.keys(value)) {
    if (property === 'toJSON') continue;
    collectFeatureCallbacks(
      Reflect.get(value, property),
      featurePaths,
      callbacks,
      [...path, property],
      ancestors,
      plain,
    );
  }
  ancestors.delete(value);
}

export function wrapFeatureCallback(
  value: unknown,
  feature: string,
  path: string[],
  slots: FeatureCallbackSlot[],
  depth = 0,
): unknown {
  if (depth === path.length) {
    if (typeof value !== 'function') return value;
    const slot: FeatureCallbackSlot = {
      feature,
      path,
      current: value as (...args: never[]) => unknown,
      stable: matchesCallbackPath(path, getStableFeatureCallbacks(feature)),
    };
    slots.push(slot);
    // A regular function forwards `this`, so method-style callbacks (`dataSource.getRows()`) keep their
    // receiver. A call on the adapter's copy runs against the consumer's latest original object instead,
    // so `this.calls++` and WeakMap state keyed by the source keep working.
    const forward = function (this: unknown, ...args: never[]) {
      return slot.current.apply(slot.copy !== undefined && this === slot.copy ? slot.owner : this, args);
    };
    // Keep the original arity: bridges branch on `length` (see `addCallback`).
    Object.defineProperty(forward, 'length', { value: slot.current.length });
    return Object.assign(forward, {
      [callbackRefresh]: (refresh: NonNullable<FeatureCallbackSlot['refresh']>) => {
        slot.refresh = refresh;
      },
    });
  }
  if (Array.isArray(value)) {
    const copy = value.slice();
    const index = Number(path[depth]);
    copy[index] = wrapFeatureCallback(copy[index], feature, path, slots, depth + 1);
    return copy;
  }
  if (typeof value === 'object' && value !== null) {
    const property = path[depth];
    return copyWithProperty(
      value,
      property,
      wrapFeatureCallback(Reflect.get(value, property), feature, path, slots, depth + 1),
    );
  }
  return value;
}

function resolveObject(root: unknown, path: string[]): object | undefined {
  let value = root;
  for (const property of path) {
    if (typeof value !== 'object' || value === null) return undefined;
    value = Reflect.get(value, property);
  }
  return typeof value === 'object' && value !== null ? value : undefined;
}

/**
 * After every path of a feature is wrapped, record each slot's final copied owner and the consumer's
 * original owner. Binding once at the end matters: several callbacks on one object re-copy it per path.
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

/**
 * Copy a plain receiver with one property replaced. Descriptor copying keeps getters live, so a
 * method such as `dataSource.getRows()` still reads refreshed values through `this`.
 */
function copyWithProperty(value: object, property: string, next: unknown): Record<string, unknown> {
  const descriptors = Object.getOwnPropertyDescriptors(value);
  // Accessors stay live but run against the original, so WeakMap/private state keyed by it still resolves.
  for (const descriptor of Object.values(descriptors)) {
    if (descriptor.get) descriptor.get = descriptor.get.bind(value);
    if (descriptor.set) descriptor.set = descriptor.set.bind(value);
  }
  descriptors[property] = { value: next, writable: true, enumerable: true, configurable: true };
  return Object.create(Object.getPrototypeOf(value), descriptors);
}

function resolveCallback(slot: FeatureCallbackSlot, props: Record<string, unknown>): unknown {
  let owner: unknown;
  let callback = props[slot.feature];
  for (const property of slot.path) {
    if (typeof callback !== 'object' || callback === null) return undefined;
    owner = callback;
    callback = Reflect.get(callback, property);
  }
  // Keep the latest original owner current for receiver substitution, even when the callback is unchanged.
  if (typeof callback === 'function') slot.owner = owner as object;
  return callback;
}

/**
 * Point each slot at the latest callback. Registered renderers refresh in place
 * (`'style'`); any other changed callback needs the row model rebuilt (`'rows'`)
 * so logic such as `groupOn` takes effect without reattaching plugins.
 */
export function updateFeatureCallbackSlots(
  slots: FeatureCallbackSlot[],
  props: Record<string, unknown>,
): CallbackRefreshPhase {
  let phase: CallbackRefreshPhase = 'none';
  for (const slot of slots) {
    const callback = resolveCallback(slot, props);
    if (typeof callback !== 'function' || callback === slot.current) continue;
    slot.current = callback as (...args: never[]) => unknown;
    if (!slot.stable) phase = 'rows';
    else if ((slot.refresh ? slot.refresh() : true) && phase === 'none') phase = 'style';
  }
  return phase;
}
