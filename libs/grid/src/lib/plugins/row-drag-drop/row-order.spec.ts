import { describe, expect, it, vi } from 'vitest';
import type { DropPosition } from '../shared/drag-drop-protocol';
import type { ResolveMove } from './row-order';
import {
  END_OF_ROWS,
  isNoopIntraDrop,
  planBlockMove,
  resolveIntraDropPosition,
  shiftedIndex,
  sourceWith,
  trackRows,
} from './row-order';

describe('shiftedIndex', () => {
  it('maps every slot through one splice, either direction', () => {
    expect([0, 1, 2, 3].map((i) => shiftedIndex(i, 2, 0))).toEqual([1, 2, 0, 3]);
    expect([0, 1, 2, 3].map((i) => shiftedIndex(i, 0, 2))).toEqual([2, 0, 1, 3]);
  });
});

describe('resolveIntraDropPosition', () => {
  it('adjusts a single-row downward insertion and preserves the hovered-row boundary', () => {
    expect(
      resolveIntraDropPosition([1], {
        overIndex: 3,
        insertIndex: 4,
        isBefore: true,
      }),
    ).toEqual({ fromIndex: 1, targetIndex: 3, overIndex: 3, position: 'before' });
  });

  it('adjusts insertion positions by every selected row before the drop', () => {
    expect(
      resolveIntraDropPosition([1, 2], {
        overIndex: null,
        insertIndex: 4,
        isBefore: false,
      }),
    ).toEqual({ fromIndex: 1, targetIndex: 2, overIndex: END_OF_ROWS, position: 'after' });
  });
});

describe('isNoopIntraDrop', () => {
  const dropAt = (indices: number[], overIndex: number, insertIndex: number) =>
    isNoopIntraDrop(
      indices,
      resolveIntraDropPosition(indices, { overIndex, insertIndex, isBefore: overIndex === insertIndex }),
    );

  it('recognizes a drop onto the block or against its own edge', () => {
    expect(dropAt([1, 2, 3], 2, 3)).toBe(true);
    expect(dropAt([1, 2, 3], 4, 4)).toBe(true);
    expect(dropAt([1, 2, 3], 0, 1)).toBe(true);
    expect(dropAt([1, 2, 3], 8, 9)).toBe(false);
  });

  it('gathering a scattered selection next to one of its rows is a move', () => {
    expect(dropAt([1, 3], 0, 1)).toBe(false);
  });

  it('leaves a single row dropped next to its own slot to the row model', () => {
    expect(dropAt([1], 1, 2)).toBe(true);
    expect(dropAt([1], 2, 2)).toBe(false);
  });
});

describe('planBlockMove', () => {
  type Row = { id: number };
  const list = (length: number): Row[] => Array.from({ length }, (_, id) => ({ id }));
  const plan = (rows: Row[], indices: number[], drop: DropPosition, resolve: ResolveMove = () => undefined) =>
    planBlockMove(rows, rows, indices, resolveIntraDropPosition(indices, drop), () => true, resolve, false);

  it('keeps display order and maps each new slot to its old one, whatever order the indices come in', () => {
    const rows = list(6);
    const result = plan(rows, [3, 1], { overIndex: 4, insertIndex: 5, isBefore: false });

    expect(result?.rows).toEqual([rows[0], rows[2], rows[4], rows[1], rows[3], rows[5]]);
    expect(result?.display).toEqual(result?.rows);
    expect(result?.fromIndices).toEqual([1, 3]);
    expect(result?.order).toEqual([0, 2, 4, 1, 3, 5]);
  });

  it('moves only the picked occurrence of a row that is shown twice', () => {
    const [a, b, c, d] = list(4);
    const result = plan([a, b, a, c, d], [1, 2], { overIndex: 4, insertIndex: 5, isBefore: false });

    expect(result?.rows).toEqual([a, c, d, b, a]);
    expect(result?.order).toEqual([0, 3, 4, 1, 2]);
  });

  it('appends after every row when dropped below the last one', () => {
    const rows = list(4);
    const result = plan(rows, [0, 1], { overIndex: null, insertIndex: 4, isBefore: false });

    expect(result?.rows).toEqual([rows[2], rows[3], rows[0], rows[1]]);
  });

  it('already refuses on hover when a dragged row is not a source row', () => {
    const rows = list(4);
    const drop = resolveIntraDropPosition([0, 1], { overIndex: 3, insertIndex: 4, isBefore: false });
    const hover = (source: Row[]) =>
      planBlockMove(
        source,
        rows,
        [0, 1],
        drop,
        () => true,
        () => undefined,
        true,
      );

    expect(hover(rows)).not.toBeNull();
    expect(hover(rows.slice(1))).toBeNull();
  });

  it('refuses the block when a row model resolves the move of one of its rows', () => {
    const resolve = vi.fn<ResolveMove>(() => ({ rows: [] }));

    expect(plan(list(3), [0, 1], { overIndex: 2, insertIndex: 3, isBefore: false }, resolve)).toBeNull();
    expect(resolve).toHaveBeenCalledWith(expect.objectContaining({ op: 'move', fromIndex: 0, toIndex: 2 }));
  });
});

describe('trackRows', () => {
  it('follows the same occurrence of a repeated row across a render, and empties when a row is gone', () => {
    const indices = [2]; // the second `a`
    const snapshot = trackRows(['a', 'b', 'a', 'c'], ['x', 'a', 'b', 'a', 'c'], ['a'], indices);
    expect(indices).toEqual([3]);
    trackRows(snapshot, ['x', 'b', 'c'], ['a'], indices);
    expect(indices).toEqual([]);
  });

  it('tracks several selected copies of one row at once', () => {
    const indices = [0, 2];
    trackRows(['a', 'b', 'a'], ['x', 'a', 'b', 'a'], ['a', 'a'], indices);
    expect(indices).toEqual([1, 3]);
  });
});

describe('sourceWith', () => {
  const [a, b, c, x] = ['a', 'b', 'c', 'x'];
  const header = { __isGroupRow: true };

  it('inserts rows dropped onto a non-source row (a group header) before the next source row', () => {
    expect(sourceWith([a, b, c], [header, a, header, b, c], [x], 2, () => undefined)).toEqual([a, x, b, c]);
  });

  it('appends when no source row follows the target', () => {
    expect(sourceWith([a], [header, a, header], [x], 2, () => undefined)).toEqual([a, x]);
  });
});
