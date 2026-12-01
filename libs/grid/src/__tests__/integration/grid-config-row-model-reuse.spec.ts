/**
 * @vitest-environment happy-dom
 *
 * Integration tests: a gridConfig reassignment that leaves every row-model input unchanged
 * keeps the previous row model instead of re-running sort + plugin `processRows` (#710).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../lib/core/grid';
import type { DataGridElement } from '../../lib/core/grid';
import { invalidateAccessorCache } from '../../lib/core/internal/value-accessor';
import { BaseGridPlugin } from '../../lib/core/plugin/base-plugin';
import type { ColumnConfig, GridConfig } from '../../lib/core/types';
import '../../lib/features/filtering';
import { FilteringPlugin } from '../../lib/plugins/filtering/filtering-plugin';
import { ShellPlugin } from '../../lib/plugins/shell';
import { nextFrame, waitUpgrade } from '../../../test/helpers';

interface Row {
  id: number;
  value: number;
  keep?: boolean;
}

class PassThroughPlugin extends BaseGridPlugin {
  override readonly name = 'pass-through';
  override processRows(rows: readonly Row[]) {
    return [...rows];
  }
}

async function mount(rows: Row[], config: Partial<GridConfig<Row>> = {}) {
  const grid = document.createElement('tbw-grid') as DataGridElement<Row>;
  grid.gridConfig = { columns: [{ field: 'id' }, { field: 'value' }], getRowId: (r) => String(r.id), ...config };
  grid.rows = rows;
  document.body.appendChild(grid);
  await waitUpgrade(grid);
  return grid;
}

const values = (grid: DataGridElement<Row>) => grid._rows.map((row) => row.value);
const rowsOf = (...vals: number[]) => vals.map((value, id) => ({ id, value }));

async function reassign(grid: DataGridElement<Row>, patch: Partial<GridConfig<Row>> = {}) {
  grid.gridConfig = { ...grid.gridConfig, ...patch };
  await nextFrame(2);
}

describe('gridConfig reassignment reuses an unchanged row model (#710)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it.each([
    ['unsorted', false, false],
    ['sorted', true, false],
    ['sorted with a plugin', true, true],
  ])('skips processRows for a same-content config (%s)', async (_, sorted, withPlugin) => {
    const grid = await mount(rowsOf(3, 1, 2), withPlugin ? { plugins: [new PassThroughPlugin()] } : {});
    if (sorted) grid.sort('value', 'asc');
    await nextFrame(2);
    const processRows = vi.spyOn(grid, '_schedulerProcessRows');
    const before = grid._rows;

    await reassign(grid);

    expect(processRows).not.toHaveBeenCalled();
    expect(grid._rows).toBe(before);
    expect(values(grid)).toEqual(sorted ? [1, 2, 3] : [3, 1, 2]);
  });

  it('reuses rows across a renderer change, re-rendering cells without emitting data-change', async () => {
    const grid = await mount(rowsOf(1));
    const listener = vi.fn();
    grid.addEventListener('data-change', listener);
    const processRows = vi.spyOn(grid, '_schedulerProcessRows');
    await reassign(grid, { columns: [{ field: 'id' }, { field: 'value', renderer: ({ value }) => `#${value}` }] });
    expect(processRows).not.toHaveBeenCalled();
    expect(listener).not.toHaveBeenCalled();
    expect(grid._bodyEl.querySelectorAll('.cell')[1]?.textContent).toBe('#1');
  });

  it('rebuilds rows when a column format changes', async () => {
    const grid = await mount(rowsOf(1));
    const processRows = vi.spyOn(grid, '_schedulerProcessRows');
    await reassign(grid, { columns: [{ field: 'id' }, { field: 'value', format: (v) => `#${v}` }] });
    expect(processRows).toHaveBeenCalledOnce();
    expect(grid._bodyEl.querySelectorAll('.cell')[1]?.textContent).toBe('#1');
  });

  it.each<[string, (grid: DataGridElement<Row>, rows: Row[]) => Partial<GridConfig<Row>> | void]>([
    ['a row-affecting config key changes', () => ({ sortHandler: (rows) => [...rows].reverse() })],
    [
      'a column sortComparator changes in place',
      (grid) => {
        const column = grid.gridConfig.columns!.find((c) => c.field === 'value') as ColumnConfig<Row>;
        column.sortComparator = (a, b) => Number(b) - Number(a);
      },
    ],
    ['a row mutates via updateRow', (grid) => grid.updateRow('0', { value: 9 })],
    [
      'invalidateAccessorCache() signals an external mutation',
      (_, rows) => {
        rows[0].value = 9;
        invalidateAccessorCache();
      },
    ],
  ])('rebuilds the sorted row model when %s', async (_, change) => {
    const rows = rowsOf(3, 1, 2);
    const grid = await mount(rows);
    grid.sort('value', 'asc');
    const processRows = vi.spyOn(grid, '_schedulerProcessRows');

    await reassign(grid, change(grid, rows) ?? {});

    expect(processRows).toHaveBeenCalledOnce();
  });

  it('rebuilds when the plugin set changes', async () => {
    const grid = await mount(rowsOf(1, 2), { plugins: [new PassThroughPlugin()] });
    const processRows = vi.spyOn(grid, '_schedulerProcessRows');
    await reassign(grid, { plugins: [new PassThroughPlugin()] });
    expect(processRows).toHaveBeenCalled();
  });

  it('restores source order on sort(null) after a rebuilding reassignment', async () => {
    const rows = rowsOf(3, 1, 2);
    const grid = await mount(rows);
    grid.sort('value', 'asc');
    await reassign(grid, { rowHeight: 40 });
    grid.sort(null);
    expect(grid._rows).toEqual(rows);
  });

  it('applies a newly introduced initialSort', async () => {
    const grid = await mount(rowsOf(2, 1));
    await reassign(grid, { initialSort: { field: 'value', direction: 'asc' } });
    expect(values(grid)).toEqual([1, 2]);
  });

  it('re-sorts when a nested column value an accessor reads changes in place', async () => {
    const meta = { multiplier: 1 };
    const grid = await mount(rowsOf(3, 1, 2), {
      columns: [
        { field: 'id' },
        { field: 'value', meta, valueAccessor: ({ row, column }) => row.value * Number(column.meta?.multiplier) },
      ],
    });
    grid.sort('value', 'asc');
    meta.multiplier = -1;
    await reassign(grid);
    expect(values(grid)).toEqual([3, 2, 1]);
  });

  it('re-sorts when a nested meta value changes container type in place', async () => {
    const meta: { rule: object } = { rule: {} };
    const grid = await mount(rowsOf(3, 1, 2), {
      columns: [
        { field: 'id' },
        {
          field: 'value',
          meta,
          valueAccessor: ({ row, column }) => row.value * (Array.isArray(column.meta?.rule) ? -1 : 1),
        },
      ],
    });
    grid.sort('value', 'asc');
    meta.rule = [];
    await reassign(grid);
    expect(values(grid)).toEqual([3, 2, 1]);
  });

  it.each([4, 12])('re-sorts when a meta value nested %i levels deep changes in place', async (levels) => {
    type Nested = { next?: Nested; multiplier?: number };
    const root: Nested = {};
    let leaf = root;
    for (let i = 0; i < levels; i++) leaf = leaf.next = {};
    leaf.multiplier = 1;
    const multiplier = (node: Nested): number => node.multiplier ?? multiplier(node.next!);
    const grid = await mount(rowsOf(3, 1, 2), {
      columns: [
        { field: 'id' },
        { field: 'value', meta: { root }, valueAccessor: ({ row }) => row.value * multiplier(root) },
      ],
    });
    grid.sort('value', 'asc');
    leaf.multiplier = -1;
    await reassign(grid);
    expect(values(grid)).toEqual([3, 2, 1]);
  });

  it('expands a cyclic, fanned-out meta object once per capture', async () => {
    let reads = 0;
    const node: Record<string, unknown> = {};
    const meta = new Proxy(node, { get: (target, key) => (reads++, Reflect.get(target, key)) });
    for (const name of ['a', 'b', 'c', 'd', 'e']) node[name] = meta;
    const grid = await mount(rowsOf(1), { columns: [{ field: 'id' }, { field: 'value', meta }] });
    reads = 0;
    await reassign(grid);
    // Five self-references at depth ≤8 would be 5^8 reads if each path were expanded again.
    expect(reads).toBeLessThan(100);
  });

  it('reuses rows when columns share one meta object', async () => {
    const meta = { unit: 'kg' };
    const grid = await mount(rowsOf(1), {
      columns: [
        { field: 'id', meta },
        { field: 'value', meta },
      ],
    });
    const processRows = vi.spyOn(grid, '_schedulerProcessRows');
    await reassign(grid);
    expect(processRows).not.toHaveBeenCalled();
  });

  it('re-sorts when a valueAccessor moves from one column to the start of the next', async () => {
    const negate = ({ row }: { row: Row }) => -row.value;
    // Explicit `sortable`/`resizable` keep core from appending them, so `valueAccessor` stays last.
    const flags = { sortable: true, resizable: true };
    const grid = await mount(rowsOf(3, 1, 2), {
      columns: [
        { field: 'id', ...flags, valueAccessor: negate },
        { field: 'value', ...flags },
      ],
    });
    grid.sort('value', 'asc');
    await reassign(grid, {
      columns: [
        { field: 'id', ...flags },
        { valueAccessor: negate, field: 'value', ...flags },
      ],
    });
    expect(values(grid)).toEqual([3, 2, 1]);
  });

  it('reuses rows for same-content assignments coalesced into one flush', async () => {
    const grid = await mount(rowsOf(1));
    const processRows = vi.spyOn(grid, '_schedulerProcessRows');
    grid.gridConfig = { ...grid.gridConfig };
    await Promise.resolve();
    grid.gridConfig = { ...grid.gridConfig };
    await nextFrame(2);
    expect(processRows).not.toHaveBeenCalled();
  });

  it('skips processRows for an unchanged shell config', async () => {
    const grid = await mount(rowsOf(1), { plugins: [new ShellPlugin()], shell: { header: { title: 'Rows' } } });
    await nextFrame(2);
    const processRows = vi.spyOn(grid, '_schedulerProcessRows');
    await reassign(grid);
    expect(processRows).not.toHaveBeenCalled();
  });

  it('skips processRows for an unchanged sorted columnState', async () => {
    const sort = { direction: 'asc' as const, priority: 0 };
    const grid = await mount(rowsOf(3, 1, 2), {
      columnState: { columns: [{ field: 'value', order: 1, visible: true, sort }] },
    });
    await nextFrame(2);
    expect(values(grid)).toEqual([1, 2, 3]);
    const processRows = vi.spyOn(grid, '_schedulerProcessRows');
    await reassign(grid);
    expect(processRows).not.toHaveBeenCalled();
    expect(values(grid)).toEqual([1, 2, 3]);
  });

  it('processes rows when an equal but fresh features object re-attaches plugins', async () => {
    const grid = await mount(rowsOf(1, 2), { features: { filtering: true } });
    await nextFrame(2);
    const processRows = vi.spyOn(grid, '_schedulerProcessRows');
    await reassign(grid, { features: { filtering: true } });
    expect(processRows).toHaveBeenCalled();
  });

  it('restores the source objects on sort(null) after a sortHandler returned fresh rows', async () => {
    const rows = rowsOf(3, 1, 2);
    const grid = await mount(rows, {
      sortHandler: (input, { direction }) =>
        input.map((row) => ({ ...row })).sort((a, b) => (a.value - b.value) * direction),
    });
    grid.sort('value', 'asc');
    expect(values(grid)).toEqual([1, 2, 3]);
    grid.sort(null);
    expect(grid._rows).toEqual(rows);
    expect(grid._rows[0]).toBe(rows[0]);
  });

  it('restores source order on sort(null) after a sortHandler sorted its input in place', async () => {
    const rows = rowsOf(3, 1, 2);
    const grid = await mount(rows, {
      sortHandler: (input, { direction }) => input.sort((a, b) => (a.value - b.value) * direction),
    });
    grid.sort('value', 'asc');
    expect(values(grid)).toEqual([1, 2, 3]);
    grid.sort(null);
    expect(values(grid)).toEqual([3, 1, 2]);
    expect(rows.map((row) => row.value)).toEqual([3, 1, 2]);
  });

  describe('with FilteringPlugin excluding rows', () => {
    async function mountFiltered(
      filtering = new FilteringPlugin(),
      beforeFilter?: (grid: DataGridElement<Row>) => Promise<void>,
    ) {
      const rows = [
        { id: 0, value: 3, keep: true },
        { id: 1, value: 1, keep: false },
        { id: 2, value: 2, keep: true },
      ];
      const grid = await mount(rows, {
        columns: [{ field: 'id' }, { field: 'value' }, { field: 'keep', type: 'boolean', filterable: true }],
        plugins: [filtering],
      });
      await beforeFilter?.(grid);
      filtering.setFilter('keep', { type: 'boolean', operator: 'equals', value: true } as never);
      await nextFrame(2);
      return grid;
    }
    const ids = (grid: DataGridElement<Row>) => grid._rows.map((row) => row.id);

    it('re-filters when a config columnState restore clears a tracked filter', async () => {
      const filtering = new FilteringPlugin({ trackColumnState: true });
      // Save the unfiltered state into the config, then filter, then reassign: the restore clears it.
      const grid = await mountFiltered(filtering, (g) => reassign(g, { columnState: g.getColumnState() }));
      expect(ids(grid)).toEqual([0, 2]);
      await reassign(grid);
      expect(filtering.getFilters()).toEqual([]);
      expect(ids(grid)).toEqual([0, 1, 2]);
    });

    it('keeps excluded rows out on sort(null) after a rebuilding reassignment', async () => {
      const grid = await mountFiltered();
      grid.sort('value', 'asc');
      await reassign(grid, { rowHeight: 40 });
      grid.sort(null);
      expect(ids(grid)).toEqual([0, 2]);
    });

    it('re-filters a row mutated before a direct sort on the next reassignment', async () => {
      const grid = await mountFiltered();
      grid.updateRow('0', { keep: false });
      grid.sort('value', 'asc');
      await reassign(grid);
      expect(ids(grid)).toEqual([2]);
    });
  });

  describe('pending async sorts track row-data mutations', () => {
    afterEach(() => {
      document.body.innerHTML = '';
    });

    it('ignores a stale result and sorts the updated rows after updateRow', async () => {
      const pending: Array<{ rows: Row[]; resolve: (rows: Row[]) => void }> = [];
      const sortHandler = (rows: Row[]) =>
        new Promise<Row[]>((resolve) => {
          pending.push({ rows: rows.map((row) => ({ ...row })), resolve });
        });
      const grid = await mount(rowsOf(3, 1, 2), { sortHandler });
      const sortChange = vi.fn();
      grid.addEventListener('sort-change', sortChange);

      grid.sort('value', 'asc');
      expect(pending).toHaveLength(1);

      grid.updateRow('0', { value: 0 });
      await nextFrame(2);
      expect(pending).toHaveLength(2);

      pending[0].resolve(pending[0].rows.sort((a, b) => a.value - b.value));
      await nextFrame(2);
      expect(grid._rows.find((row) => row.id === 0)?.value).toBe(0);

      pending[1].resolve(pending[1].rows.sort((a, b) => a.value - b.value));
      await nextFrame(2);
      expect(values(grid)).toEqual([0, 1, 2]);
      expect(sortChange).toHaveBeenCalledOnce();
    });
  });

  it.each([false, true])(
    'processes rows for an explicit request coalesced with the config (first: %s)',
    async (first) => {
      const grid = await mount(rowsOf(1));
      const processRows = vi.spyOn(grid, '_schedulerProcessRows');
      if (first) grid.requestRender();
      grid.gridConfig = { ...grid.gridConfig };
      if (!first) grid.requestRender();
      await nextFrame(2);
      expect(processRows).toHaveBeenCalledOnce();
    },
  );

  it('processes replacement rows coalesced with an equivalent config', async () => {
    const grid = await mount(rowsOf(1));
    grid.gridConfig = { ...grid.gridConfig };
    grid.rows = rowsOf(2);
    await nextFrame(2);
    expect(values(grid)).toEqual([2]);
  });

  it('rebuilds row IDs lazily after getRowId changes', async () => {
    const rows = rowsOf(1);
    const alternateId = vi.fn((row: Row) => `x${row.id}`);
    const grid = await mount(rows);
    expect(grid.getRow('0')).toBe(rows[0]);

    await reassign(grid, { getRowId: alternateId });

    expect(alternateId).not.toHaveBeenCalled();
    expect(grid.getRow('x0')).toBe(rows[0]);
    expect(grid.getRow('0')).toBeUndefined();
  });
});
