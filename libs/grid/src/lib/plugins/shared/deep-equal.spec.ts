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

  it('compares RegExp source and flags', () => {
    expect(deepEqual(/Oslo/, /Bergen/)).toBe(false);
    expect(deepEqual(/Oslo/i, /Oslo/)).toBe(false);
    expect(deepEqual(/Oslo/g, /Oslo/g)).toBe(true);
    expect(deepEqual(/Oslo/, {})).toBe(false);
  });
});
