import { describe, expect, it } from 'vitest';
import { computeRowDiff, isUnmutated } from './row-diff';

interface Row {
  id: number;
  name: string;
}

const getId = (row: Row) => String(row.id);

describe('computeRowDiff', () => {
  it('returns null when prev is empty (initial load)', () => {
    expect(computeRowDiff([{ id: 1, name: 'Alice' }], [], getId)).toBeNull();
  });

  it('returns null when next has more rows than prev (row added)', () => {
    const prev = [{ id: 1, name: 'Alice' }];
    const next = [
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ];
    expect(computeRowDiff(next, prev, getId)).toBeNull();
  });

  it('returns null when next has fewer rows than prev (row removed)', () => {
    const prev = [
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ];
    const next = [{ id: 1, name: 'Alice' }];
    expect(computeRowDiff(next, prev, getId)).toBeNull();
  });

  it('returns null when a row ID changes (structural change / reorder)', () => {
    const prev = [
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ];
    const next = [
      { id: 1, name: 'Alice' },
      { id: 3, name: 'Charlie' },
    ];
    expect(computeRowDiff(next, prev, getId)).toBeNull();
  });

  it('returns null when first row ID changes', () => {
    const prev = [
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ];
    const next = [
      { id: 9, name: 'Zara' },
      { id: 2, name: 'Bob' },
    ];
    expect(computeRowDiff(next, prev, getId)).toBeNull();
  });

  it('returns empty array when all rows are identical references (no-op)', () => {
    const row1 = { id: 1, name: 'Alice' };
    const row2 = { id: 2, name: 'Bob' };
    expect(computeRowDiff([row1, row2], [row1, row2], getId)).toEqual([]);
  });

  it('returns an update entry for a single changed row', () => {
    const alice = { id: 1, name: 'Alice' };
    const prev = [alice, { id: 2, name: 'Bob' }];
    const next = [alice, { id: 2, name: 'Robert' }];
    expect(computeRowDiff(next, prev, getId)).toEqual([{ id: '2', row: { id: 2, name: 'Robert' } }]);
  });

  it('returns update entries for all changed rows', () => {
    const prev = [
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ];
    const next = [
      { id: 1, name: 'Alicia' },
      { id: 2, name: 'Robert' },
    ];
    expect(computeRowDiff(next, prev, getId)).toEqual([
      { id: '1', row: { id: 1, name: 'Alicia' } },
      { id: '2', row: { id: 2, name: 'Robert' } },
    ]);
  });

  it('skips a row that is a new object with equal values (#1080)', () => {
    const prev = [{ id: 1, name: 'Alice' }];
    expect(computeRowDiff([{ ...prev[0] }], prev, getId)).toEqual([]);
  });

  it('returns null when a row becomes or stops being nullish at the same ID (#1080)', () => {
    const row: Row = { id: 1, name: 'Alice' };
    const strict = (r: Row | null) => String((r as Row).id); // throws on null, as a typical resolver
    expect(computeRowDiff<Row | null>([null], [row], strict)).toBeNull();
    expect(computeRowDiff<Row | null>([row], [null], strict)).toBeNull();
    expect(computeRowDiff<Row | null>([null, row], [null, row], strict)).toEqual([]);
  });

  it('returns null when a primitive row changes at the same ID (#1080)', () => {
    const constantId = () => 'x';
    expect(computeRowDiff([2], [1], constantId)).toBeNull();
    expect(computeRowDiff([1], [1], constantId)).toEqual([]);
  });

  it('returns null when comparing a row throws (#1080)', () => {
    const prev = [{ id: 1, name: 'Alice' }];
    const byKey = (row: Row & { key?: { id: number } }) => String((row.key as { id: number }).id);
    // A resolver that changed with `rows` and misses the earlier row's field.
    expect(computeRowDiff([{ id: 1, name: 'Alice', key: { id: 1 } }], prev, byKey)).toBeNull();
    const next = [
      Object.defineProperty({ id: 1 }, 'name', {
        enumerable: true,
        get: () => {
          throw new Error('boom');
        },
      }) as Row,
    ];
    expect(computeRowDiff(next, prev, getId)).toBeNull();
  });

  it('compares only enumerable keys of the replacement (#1080)', () => {
    const prev = [{ id: 1, name: 'Alice' } as Row & { x?: number; y?: number }];
    Object.assign(prev[0], { x: 1 });
    const next = [Object.defineProperty({ id: 1, name: 'Alice', y: 2 }, 'x', { value: 1, enumerable: false })];
    expect(computeRowDiff(next, prev, getId)).toEqual([{ id: '1', row: next[0] }]);
  });

  it('returns empty array for a single-row list with unchanged value', () => {
    const row = { id: 42, name: 'Sam' };
    expect(computeRowDiff([row], [row], getId)).toEqual([]);
  });

  it('returns update for a single-row list with changed value', () => {
    const prev = [{ id: 42, name: 'Sam' }];
    const next = [{ id: 42, name: 'Samuel' }];
    expect(computeRowDiff(next, prev, getId)).toEqual([{ id: '42', row: { id: 42, name: 'Samuel' } }]);
  });

  it('returns null for a pure reorder (same IDs, same objects, swapped order)', () => {
    const alice = { id: 1, name: 'Alice' };
    const bob = { id: 2, name: 'Bob' };
    // _syncRows() replaces rows by id and never reorders, so a pure reorder
    // must fall back to a full replace (null) even though the ID *set* matches.
    expect(computeRowDiff([bob, alice], [alice, bob], getId)).toBeNull();
  });
});

describe('isUnmutated (#1071)', () => {
  it('detects a row replaced in place without a length change', () => {
    const rows = [{ id: 1, name: 'Alice' }];
    const copy = [...rows];
    expect(isUnmutated(rows, copy)).toBe(true);

    rows[0] = { id: 1, name: 'Alicia' };
    expect(isUnmutated(rows, copy)).toBe(false);
  });
});
