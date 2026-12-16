import { describe, expect, it } from 'vitest';
import { deepEqual } from './deep-equal';

describe('deepEqual', () => {
  it('treats objects with different keys holding undefined as different', () => {
    expect(deepEqual({ left: undefined }, { right: undefined })).toBe(false);
  });

  it('treats an array, a Date and a plain object as different kinds', () => {
    expect(deepEqual({}, [])).toBe(false);
    expect(deepEqual([], {})).toBe(false);
    expect(deepEqual(new Date(0), {})).toBe(false);
    expect(deepEqual({}, new Date(0))).toBe(false);
  });

  it('treats NaN as equal to NaN', () => {
    expect(deepEqual(NaN, NaN)).toBe(true);
    expect(deepEqual({ q: NaN }, { q: NaN })).toBe(true);
  });

  it('compares Map and Set contents, and their kind', () => {
    expect(deepEqual(new Map([['city', 'Oslo']]), new Map([['city', 'Bergen']]))).toBe(false);
    expect(deepEqual(new Map([['city', 'Oslo']]), new Map([['city', 'Oslo']]))).toBe(true);
    expect(deepEqual(new Set(['a']), new Set(['b']))).toBe(false);
    expect(deepEqual(new Set([{ a: 1 }]), new Set([{ a: 1 }]))).toBe(true);
    expect(deepEqual(new Map(), {})).toBe(false);
    expect(deepEqual(new Set(), new Map())).toBe(false);
  });

  it('matches structured-cloned Map keys and Set members one-to-one', () => {
    const map = new Map([[{ id: 1 }, 'Oslo']]);
    expect(deepEqual(map, structuredClone(map))).toBe(true);
    expect(deepEqual(new Map([[{ id: 1 }, 'Oslo']]), new Map([[{ id: 1 }, 'Bergen']]))).toBe(false);
    expect(deepEqual(new Set([{ id: 1 }, { id: 1 }]), new Set([{ id: 1 }, { id: 2 }]))).toBe(false);
  });

  it('compares cyclic objects and collections without recursing forever', () => {
    const object = { value: 1 } as { value: number; self?: unknown };
    object.self = object;
    expect(deepEqual(object, structuredClone(object))).toBe(true);

    const changedObject = structuredClone(object);
    changedObject.value = 2;
    expect(deepEqual(object, changedObject)).toBe(false);

    const map = new Map<string, unknown>();
    map.set('self', map);
    expect(deepEqual(map, structuredClone(map))).toBe(true);

    const set = new Set<unknown>();
    set.add(set);
    expect(deepEqual(set, structuredClone(set))).toBe(true);
  });

  it('compares ArrayBuffer bytes and rejects other value kinds', () => {
    const left = new Uint8Array([0, 1]).buffer;
    const same = new Uint8Array([0, 1]).buffer;
    const different = new Uint8Array([0, 2]).buffer;

    expect(deepEqual(left, same)).toBe(true);
    expect(deepEqual(left, different)).toBe(false);
    expect(deepEqual(left, new DataView(same))).toBe(false);
  });

  it('compares only a DataView’s visible bytes', () => {
    const leftBuffer = new Uint8Array([9, 1, 2, 9]).buffer;
    const sameBuffer = new Uint8Array([8, 1, 2, 7]).buffer;
    const differentBuffer = new Uint8Array([8, 1, 3, 7]).buffer;

    expect(deepEqual(new DataView(leftBuffer, 1, 2), new DataView(sameBuffer, 1, 2))).toBe(true);
    expect(deepEqual(new DataView(leftBuffer, 1, 2), new DataView(differentBuffer, 1, 2))).toBe(false);
    expect(deepEqual(new DataView(leftBuffer, 1, 2), new DataView(sameBuffer, 1, 1))).toBe(false);
  });

  it('returns false when an ArrayBuffer is detached', () => {
    const detached = new ArrayBuffer(2);
    structuredClone(detached, { transfer: [detached] });

    expect(deepEqual(detached, new ArrayBuffer(2))).toBe(false);
  });

  it('returns false when a DataView is backed by a detached buffer', () => {
    const detachedBuffer = new ArrayBuffer(2);
    const detachedView = new DataView(detachedBuffer);
    structuredClone(detachedBuffer, { transfer: [detachedBuffer] });

    expect(deepEqual(detachedView, new DataView(new ArrayBuffer(2)))).toBe(false);
  });

  it('compares RegExp source and flags', () => {
    expect(deepEqual(/Oslo/, /Bergen/)).toBe(false);
    expect(deepEqual(/Oslo/i, /Oslo/)).toBe(false);
    expect(deepEqual(/Oslo/g, /Oslo/g)).toBe(true);
    expect(deepEqual(/Oslo/, {})).toBe(false);
  });
});

describe('deepEqual with a shared unequal memo', () => {
  it('reuses unequal verdicts without turning later equal comparisons false', () => {
    const cyclic = (name: string) => {
      const node: Record<string, unknown> = { name, child: { name: `${name}-child` } };
      (node.child as Record<string, unknown>).parent = node;
      return node;
    };
    const left = cyclic('a');
    const same = cyclic('a');
    const other = cyclic('b');
    const memo = new WeakMap<object, WeakSet<object>>();

    expect(deepEqual(left, other, memo)).toBe(false);
    expect(deepEqual(left, same, memo)).toBe(true);
    expect(deepEqual(left.child, same.child, memo)).toBe(true);
    expect(deepEqual(left, other, memo)).toBe(false);
  });
});
