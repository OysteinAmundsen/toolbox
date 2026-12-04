import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../lib/core/grid';
import '../../lib/features/filtering';
import { EditingPlugin } from '../../lib/plugins/editing';
import { FilteringPlugin } from '../../lib/plugins/filtering';
import { GroupingRowsPlugin } from '../../lib/plugins/grouping-rows';
import { RowDragDropPlugin } from '../../lib/plugins/row-drag-drop';
import { nextFrame, waitUpgrade } from '../../../test/helpers';
import { builtInSort } from '../../lib/core/internal/sorting';
import { invalidateAccessorCache } from '../../lib/core/internal/value-accessor';

describe('grid.sort() API', () => {
  const tieRows = () => [
    { id: 1, dept: 'B', salary: 300 },
    { id: 2, dept: 'A', salary: 100 },
    { id: 3, dept: 'B', salary: 100 },
    { id: 4, dept: 'A', salary: 300 },
    { id: 5, dept: 'B', salary: 200 },
  ];

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('orders ties by source order after switching fields and refreshing rows or config', async () => {
    const grid = document.createElement('tbw-grid');
    const source = tieRows();
    grid.gridConfig = {
      columns: [
        { field: 'dept', sortable: true },
        { field: 'salary', sortable: true },
      ],
    };
    grid.rows = source;
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    grid.sort('salary', 'desc');
    const header = grid.querySelector<HTMLElement>('.header-row [data-field="dept"]');
    expect(header).not.toBeNull();
    header?.click();
    expect(grid.rows.map((row) => row.id)).toEqual([2, 4, 1, 3, 5]);

    grid.rows = source.map((row) => ({ ...row }));
    await waitUpgrade(grid);
    expect(grid.rows.map((row) => row.id)).toEqual([2, 4, 1, 3, 5]);

    grid.gridConfig = { ...grid.gridConfig };
    await waitUpgrade(grid);
    expect(grid.rows.map((row) => row.id)).toEqual([2, 4, 1, 3, 5]);
  });

  it('does not restore filtered rows when switching sort fields after a rebuild', async () => {
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'dept', sortable: true }, { field: 'salary', sortable: true }, { field: 'keep' }],
      features: { filtering: true },
    };
    grid.rows = [
      { id: 1, dept: 'B', salary: 300, keep: true },
      { id: 2, dept: 'A', salary: 100, keep: true },
      { id: 3, dept: 'A', salary: 300, keep: false },
      { id: 4, dept: 'A', salary: 200, keep: true },
    ];
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    const filtering = grid.getPluginByName('filtering');
    if (!filtering) throw new Error('Filtering plugin was not registered');
    filtering.setFilter('keep', { type: 'boolean', operator: 'equals', value: true });
    await waitUpgrade(grid);
    grid.sort('salary', 'desc');
    grid.requestRender();
    await waitUpgrade(grid);

    grid.sort('dept', 'asc');
    expect(grid.rows.map((row) => row.id)).toEqual([2, 4, 1]);
  });

  it('uses source order for ties after an insertion and a same-field direction flip', async () => {
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = { columns: [{ field: 'dept', sortable: true }] };
    grid.rows = [
      { id: 1, dept: 'A' },
      { id: 2, dept: 'A' },
    ];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    grid.sort('dept', 'asc');
    await grid.insertRow(0, { id: 3, dept: 'A' }, false);
    grid.sort('dept', 'desc');
    expect(grid.rows.map((row) => row.id)).toEqual([1, 2, 3]);
  });

  it('uses source order on the first sort after an unsorted insertion', async () => {
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = { columns: [{ field: 'value', sortable: true }] };
    grid.rows = [
      { id: 1, value: 1 },
      { id: 2, value: 1 },
    ];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    await grid.insertRow(0, { id: 3, value: 1 }, false);
    grid.sort('value', 'asc');
    expect(grid.rows.map((row) => row.id)).toEqual([1, 2, 3]);
  });

  it.each(['row', 'field', 'all'] as const)(
    'restores source tie order after public %s accessor cache invalidation',
    async (scope) => {
      const grid = document.createElement('tbw-grid');
      const source = [
        { id: 1, value: 2 },
        { id: 2, value: 1 },
      ];
      grid.gridConfig = {
        columns: [{ field: 'value', sortable: true, valueAccessor: ({ row }) => row.value }],
      };
      grid.rows = source;
      document.body.appendChild(grid);
      await waitUpgrade(grid);
      grid.sort('value', 'asc');

      source[0].value = 1;
      if (scope === 'row') invalidateAccessorCache(source[0]);
      else if (scope === 'field') invalidateAccessorCache(source[0], 'value');
      else invalidateAccessorCache();
      grid.sort('value', 'desc');
      expect(grid.rows.map((row) => row.id)).toEqual([1, 2]);
    },
  );

  it('does not reuse sort order when an accessor cache is invalidated during sorting', async () => {
    const grid = document.createElement('tbw-grid');
    const source = [
      { id: 1, value: 2 },
      { id: 2, value: 1 },
    ];
    let mutated = false;
    grid.gridConfig = {
      columns: [
        {
          field: 'value',
          sortable: true,
          sortComparator: (a, b) => {
            if (!mutated) {
              mutated = true;
              source[0].value = 1;
              invalidateAccessorCache(source[0]);
            }
            return Number(a) - Number(b);
          },
        },
      ],
    };
    grid.rows = source;
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    grid.sort('value', 'asc');
    grid.sort('value', 'desc');
    expect(grid.rows.map((row) => row.id)).toEqual([1, 2]);
  });

  it('keeps the active editor row at its source position after immutable refresh', async () => {
    const editing = new EditingPlugin();
    const grid = document.createElement('tbw-grid');
    const source = [
      { id: 1, value: 1 },
      { id: 2, value: 1 },
      { id: 3, value: 1 },
    ];
    grid.gridConfig = {
      columns: [{ field: 'value', sortable: true, editable: true }],
      getRowId: (row) => String(row.id),
      plugins: [editing],
    };
    grid.rows = source;
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    grid.sort('value', 'asc');
    editing.beginCellEdit(0, 'value');
    grid.rows = source.map((row) => ({ ...row }));
    await waitUpgrade(grid);

    grid.sort('value', 'desc');
    expect(grid.rows.map((row) => row.id)).toEqual([1, 2, 3]);
    expect(grid.rows[0]).toBe(source[0]);
  });

  it('keeps the active editor row at its source position on sort(null) after immutable refresh', async () => {
    const editing = new EditingPlugin();
    const grid = document.createElement('tbw-grid');
    const source = [
      { id: 1, value: 3 },
      { id: 2, value: 1 },
      { id: 3, value: 2 },
    ];
    grid.gridConfig = {
      columns: [{ field: 'value', sortable: true, editable: true }],
      getRowId: (row) => String(row.id),
      plugins: [editing],
    };
    grid.rows = source;
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    grid.sort('value', 'asc');
    editing.beginCellEdit(2, 'value');
    grid.rows = source.map((row) => ({ ...row }));
    await waitUpgrade(grid);

    grid.sort(null);
    expect(grid.rows.map((row) => row.id)).toEqual([1, 2, 3]);
    expect(grid.rows[0]).toBe(source[0]);
  });

  it.each([true, false])('keeps filtered membership with editing first: %s', async (editingFirst) => {
    const editing = new EditingPlugin();
    const filtering = new FilteringPlugin();
    const grid = document.createElement('tbw-grid');
    const source = [
      { id: 1, value: 1, keep: true },
      { id: 2, value: 1, keep: false },
      { id: 3, value: 1, keep: true },
    ];
    grid.gridConfig = {
      columns: [{ field: 'value', sortable: true, editable: true }, { field: 'keep' }],
      getRowId: (row) => String(row.id),
      plugins: editingFirst ? [editing, filtering] : [filtering, editing],
    };
    grid.rows = source;
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    filtering.setFilter('keep', { type: 'boolean', operator: 'equals', value: true });
    await waitUpgrade(grid);
    grid.sort('value', 'asc');
    editing.beginCellEdit(0, 'value');
    grid.rows = source.map((row) => ({ ...row }));
    await waitUpgrade(grid);

    grid.sort('value', 'desc');
    expect(grid.rows.map((row) => row.id)).toEqual([1, 3]);
    expect(grid.rows[0]).toBe(source[0]);
  });

  it('does not restore removed rows when switching fields', async () => {
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [
        { field: 'dept', sortable: true },
        { field: 'salary', sortable: true },
      ],
    };
    grid.rows = [
      { id: 1, dept: 'B', salary: 300 },
      { id: 2, dept: 'A', salary: 100 },
      { id: 3, dept: 'B', salary: 100 },
      { id: 4, dept: 'A', salary: 300 },
    ];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    grid.sort('salary', 'desc');
    await grid.removeRow(1, false);
    grid.sort('dept', 'asc');
    expect(grid.rows.map((row) => row.id)).toEqual([2, 1, 3]);
  });

  it('supplies a custom sort handler with the current view in source order on a field switch', async () => {
    const inputs: number[][] = [];
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [
        { field: 'dept', sortable: true },
        { field: 'salary', sortable: true },
      ],
      sortHandler: (rows, state, columns) => {
        inputs.push(rows.map((row) => row.id));
        return builtInSort(rows, state, columns);
      },
    };
    grid.rows = [
      { id: 1, dept: 'B', salary: 300 },
      { id: 2, dept: 'A', salary: 100 },
      { id: 3, dept: 'B', salary: 100 },
    ];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    grid.sort('salary', 'asc');
    grid.sort('dept', 'asc');
    expect(inputs.at(-1)).toEqual([1, 2, 3]);
    expect(grid.rows.map((row) => row.id)).toEqual([2, 1, 3]);
  });

  it('uses source order for ties after an interactive edit and direction flip', async () => {
    let commit: ((value: unknown) => void) | undefined;
    const editing = new EditingPlugin();
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [
        {
          field: 'value',
          sortable: true,
          editable: true,
          editor: (ctx) => {
            commit = ctx.commit;
            return document.createElement('span');
          },
        },
      ],
      getRowId: (row) => String(row.id),
      plugins: [editing],
    };
    grid.rows = [
      { id: 1, value: 2 },
      { id: 2, value: 1 },
    ];
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    grid.sort('value', 'asc');
    editing.beginCellEdit(1, 'value');
    expect(commit).toBeDefined();
    commit?.(1);
    grid.sort('value', 'desc');
    expect(grid.rows.map((row) => row.id)).toEqual([1, 2]);
  });

  it.each(['updateRow', 'transaction'] as const)(
    'uses source order for ties after %s changes a sort value',
    async (method) => {
      const grid = document.createElement('tbw-grid');
      grid.gridConfig = {
        columns: [{ field: 'value', sortable: true }],
        getRowId: (row) => String(row.id),
      };
      grid.rows = [
        { id: 1, value: 2 },
        { id: 2, value: 1 },
      ];
      document.body.appendChild(grid);
      await waitUpgrade(grid);
      grid.sort('value', 'asc');

      if (method === 'updateRow') grid.updateRow('1', { value: 1 });
      else await grid.applyTransaction({ update: [{ id: '1', changes: { value: 1 } }] }, false);
      grid.sort('value', 'desc');
      expect(grid.rows.map((row) => row.id)).toEqual([1, 2]);
    },
  );

  it('uses source tie order through row-structure plugins', async () => {
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [
        { field: 'dept', sortable: true },
        { field: 'salary', sortable: true },
      ],
      plugins: [new GroupingRowsPlugin({ groupOn: () => 'all', defaultExpanded: true })],
    };
    grid.rows = tieRows();
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    grid.sort('salary', 'desc');
    await waitUpgrade(grid);
    grid.sort('dept', 'asc');
    await waitUpgrade(grid);
    expect(grid.rows.filter((row) => row.id != null).map((row) => row.id)).toEqual([2, 4, 1, 3, 5]);
  });

  it('uses the moved source order for ties after a row drag-drop move', async () => {
    const dragDrop = new RowDragDropPlugin();
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [
        { field: 'dept', sortable: true },
        { field: 'salary', sortable: true },
      ],
      plugins: [dragDrop],
    };
    grid.rows = tieRows();
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    dragDrop.moveRow(0, 2);
    await waitUpgrade(grid);
    grid.sort('salary', 'desc');
    grid.sort('dept', 'asc');
    expect(grid.rows.map((row) => row.id)).toEqual([2, 4, 3, 1, 5]);
  });

  it('sort(field, direction) applies sort and updates sortModel getter', async () => {
    const grid: any = document.createElement('tbw-grid');
    document.body.appendChild(grid);
    grid.gridConfig = {
      columns: [
        { field: 'id', header: 'ID', width: 80, type: 'number', sortable: true },
        { field: 'name', header: 'Name', width: 120, sortable: true },
      ],
      fitMode: 'fixed',
    };
    grid.rows = [
      { id: 3, name: 'Charlie' },
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ];
    await waitUpgrade(grid);

    grid.sort('id', 'asc');
    await nextFrame(2);

    expect(grid.sortModel).toEqual({ field: 'id', direction: 'asc' });
    expect(grid._rows.map((r: any) => r.id)).toEqual([1, 2, 3]);
  });

  it('sort(field, "desc") sorts descending', async () => {
    const grid: any = document.createElement('tbw-grid');
    document.body.appendChild(grid);
    grid.gridConfig = {
      columns: [{ field: 'id', header: 'ID', width: 80, type: 'number', sortable: true }],
      fitMode: 'fixed',
    };
    grid.rows = [{ id: 1 }, { id: 3 }, { id: 2 }];
    await waitUpgrade(grid);

    grid.sort('id', 'desc');
    await nextFrame(2);

    expect(grid.sortModel).toEqual({ field: 'id', direction: 'desc' });
    expect(grid._rows.map((r: any) => r.id)).toEqual([3, 2, 1]);
  });

  it('sort(null) clears sort and restores original order', async () => {
    const grid: any = document.createElement('tbw-grid');
    document.body.appendChild(grid);
    grid.gridConfig = {
      columns: [{ field: 'id', header: 'ID', width: 80, type: 'number', sortable: true }],
      fitMode: 'fixed',
    };
    grid.rows = [{ id: 3 }, { id: 1 }, { id: 2 }];
    await waitUpgrade(grid);

    grid.sort('id', 'asc');
    await nextFrame(2);
    expect(grid._rows.map((r: any) => r.id)).toEqual([1, 2, 3]);

    grid.sort(null);
    await nextFrame(2);

    expect(grid.sortModel).toBeNull();
    expect(grid._rows.map((r: any) => r.id)).toEqual([3, 1, 2]);
  });

  it('sort(field) without direction toggles through asc → desc → none', async () => {
    const grid: any = document.createElement('tbw-grid');
    document.body.appendChild(grid);
    grid.gridConfig = {
      columns: [{ field: 'id', header: 'ID', width: 80, type: 'number', sortable: true }],
      fitMode: 'fixed',
    };
    grid.rows = [{ id: 2 }, { id: 1 }, { id: 3 }];
    await waitUpgrade(grid);

    // First toggle: asc
    grid.sort('id');
    await nextFrame(2);
    expect(grid.sortModel?.direction).toBe('asc');

    // Second toggle: desc
    grid.sort('id');
    await nextFrame(2);
    expect(grid.sortModel?.direction).toBe('desc');

    // Third toggle: clear
    grid.sort('id');
    await nextFrame(2);
    expect(grid.sortModel).toBeNull();
  });

  it('sort() fires sort-change event', async () => {
    const grid: any = document.createElement('tbw-grid');
    document.body.appendChild(grid);
    grid.gridConfig = {
      columns: [{ field: 'id', header: 'ID', width: 80, type: 'number', sortable: true }],
      fitMode: 'fixed',
    };
    grid.rows = [{ id: 1 }, { id: 2 }];
    await waitUpgrade(grid);

    const events: any[] = [];
    grid.addEventListener('sort-change', (e: any) => events.push(e.detail));

    grid.sort('id', 'desc');
    expect(events.length).toBe(1);
    expect(events[0]).toEqual({ field: 'id', direction: -1 });

    grid.sort(null);
    expect(events.length).toBe(2);
    expect(events[1]).toEqual({ field: 'id', direction: 0 });
  });

  it('sort(null) announces the cleared sort like the header cycle', async () => {
    const grid: any = document.createElement('tbw-grid');
    document.body.appendChild(grid);
    grid.gridConfig = {
      columns: [{ field: 'id', header: 'ID', width: 80, type: 'number', sortable: true }],
      fitMode: 'fixed',
    };
    grid.rows = [{ id: 2 }, { id: 1 }];
    await waitUpgrade(grid);

    grid.sort('id', 'asc');
    await nextFrame(2);
    grid.sort(null);
    await nextFrame(2);

    expect(grid.querySelector('.tbw-sr-only[aria-live]')?.textContent).toBe('Sort cleared');
  });

  it('sort(null) rebuilds the row model through row-structure plugins', async () => {
    const grid: any = document.createElement('tbw-grid');
    document.body.appendChild(grid);
    const phases: number[] = [];
    grid.gridConfig = {
      columns: [
        { field: 'id', header: 'ID', width: 80, type: 'number', sortable: true },
        { field: 'dept', header: 'Dept', width: 80 },
      ],
      fitMode: 'fixed',
      initialSort: { field: 'id', direction: 'desc' },
      plugins: [new GroupingRowsPlugin({ groupOn: (r: any) => r.dept, defaultExpanded: true })],
    };
    grid.rows = [
      { id: 3, dept: 'B' },
      { id: 1, dept: 'A' },
      { id: 2, dept: 'B' },
    ];
    await waitUpgrade(grid);
    expect(grid.sortModel).toEqual({ field: 'id', direction: 'desc' });
    const shape = () => grid._rows.map((r: any) => (r.__isGroupRow ? `group:${r.groupKey ?? r.key}` : r.id));
    const unsorted = shape();

    grid.sort('id', 'asc');
    await nextFrame(2);
    const request = grid._requestSchedulerPhase.bind(grid);
    grid._requestSchedulerPhase = (phase: number) => {
      phases.push(phase);
      request(phase);
    };
    grid.sort(null);
    await nextFrame(2);

    expect(phases).toContain(4); // RenderPhase.ROWS — delegated clear
    expect(grid.sortModel).toBeNull();
    expect(shape()).toEqual(unsorted);
  });
});

describe('async sortHandler (#743)', () => {
  type Row = { id: number; v: number; w: number; keep?: boolean };
  const source = (): Row[] => [
    { id: 3, v: 3, w: 1, keep: true },
    { id: 1, v: 1, w: 3, keep: true },
    { id: 2, v: 2, w: 5, keep: false },
    { id: 5, v: 5, w: 2, keep: true },
    { id: 4, v: 4, w: 4, keep: true },
  ];
  const byField = (rows: Row[], field: string, dir: number) =>
    [...rows].sort((a, b) => ((a as any)[field] - (b as any)[field]) * dir);

  /** Async handler whose responses the test settles explicitly, in any order. */
  function deferredHandler() {
    const calls: { resolve: () => void; reject: (e: unknown) => void }[] = [];
    const handler = vi.fn((rows: Row[], state: { field: string; direction: 1 | -1 }) => {
      const sorted = byField(rows, state.field, state.direction);
      return new Promise<Row[]>((resolve, reject) => calls.push({ resolve: () => resolve(sorted), reject }));
    });
    return { handler, calls };
  }

  async function mount(config: Record<string, unknown> = {}) {
    const grid = document.createElement('tbw-grid') as any;
    grid.gridConfig = { columns: [{ field: 'id' }, { field: 'v' }, { field: 'w' }, { field: 'keep' }], ...config };
    grid.rows = source();
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    return grid;
  }

  const ids = (grid: any) => grid._rows.map((r: Row) => r.id);

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('applies only the latest request when responses arrive out of order', async () => {
    const { handler, calls } = deferredHandler();
    const grid = await mount({ sortHandler: handler });

    grid.sort('v', 'asc');
    grid.sort('w', 'desc');
    calls[1].resolve();
    await nextFrame(2);
    calls[0].resolve(); // stale `v asc` response arrives last
    await nextFrame(2);

    expect(grid.sortModel).toEqual({ field: 'w', direction: 'desc' });
    expect(ids(grid)).toEqual([2, 4, 1, 5, 3]);
  });

  it('keeps the sorted view across rebuilds without calling the handler again', async () => {
    const { handler, calls } = deferredHandler();
    const grid = await mount({ sortHandler: handler });

    grid.sort('v', 'asc');
    calls[0].resolve();
    await nextFrame(2);
    grid.requestRender();
    await nextFrame(2);
    grid.requestRender();
    await nextFrame(2);

    expect(ids(grid)).toEqual([1, 2, 3, 4, 5]);
    expect(grid.sortModel).toEqual({ field: 'v', direction: 'asc' });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('orders the current rows when the view changed while the request was pending', async () => {
    const { handler, calls } = deferredHandler();
    const grid = await mount({ sortHandler: handler, features: { filtering: true } });

    grid.sort('v', 'desc');
    grid.getPluginByName('filtering').setFilter('keep', { type: 'boolean', operator: 'equals', value: true });
    await nextFrame(2);
    await grid.insertRow(0, { id: 6, v: 0, w: 0, keep: true }, false);
    calls[0].resolve(); // computed over the unfiltered view without row 6
    await nextFrame(2);

    expect(ids(grid)).toEqual([5, 4, 3, 1, 6]);
  });

  it('keeps sorting synchronous columns of a mixed handler on rebuilds', async () => {
    const handler = vi.fn((rows: Row[], state: { field: string; direction: 1 | -1 }) =>
      state.field === 'w'
        ? Promise.resolve(byField(rows, 'w', state.direction))
        : byField(rows, state.field, state.direction),
    );
    const grid = await mount({ sortHandler: handler });

    grid.sort('w', 'asc');
    await nextFrame(2);
    grid.sort('v', 'desc');
    grid.rows = source();
    await nextFrame(2);

    expect(ids(grid)).toEqual([5, 4, 3, 2, 1]);
  });

  it('clears the sort and warns when the latest request rejects', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { handler, calls } = deferredHandler();
    const grid = await mount({ sortHandler: handler });
    const events: unknown[] = [];
    grid.addEventListener('sort-change', (e: CustomEvent) => events.push(e.detail));

    grid.sort('v', 'asc');
    calls[0].reject(Object.create(null));
    await nextFrame(2);

    expect(grid.sortModel).toBeNull();
    expect(ids(grid)).toEqual([3, 1, 2, 5, 4]);
    expect(events).toEqual([{ field: 'v', direction: 0 }]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('TBW065'));
  });

  it('calls the handler on rebuilds again once the same sort returns synchronously', async () => {
    let async = true;
    const handler = vi.fn((rows: Row[], state: { field: string; direction: 1 | -1 }) => {
      const sorted = byField(rows, state.field, state.direction);
      return async ? Promise.resolve(sorted) : sorted;
    });
    const grid = await mount({ sortHandler: handler });

    grid.sort('v', 'desc');
    await nextFrame(2);
    async = false; // e.g. a cache hit
    grid.sort('v', 'desc');
    grid.requestRender();
    await nextFrame(2);

    expect(handler).toHaveBeenCalledTimes(3);
  });

  it('clears the sort even when the rejection reason cannot be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { handler, calls } = deferredHandler();
    const grid = await mount({ sortHandler: handler });
    const reason = new Error();
    Object.defineProperty(reason, 'message', {
      get() {
        throw new Error('getter');
      },
    });

    grid.sort('v', 'asc');
    calls[0].reject(reason);
    await nextFrame(2);

    expect(grid.sortModel).toBeNull();
  });

  it('ignores rejections of superseded and rebuild-issued requests', async () => {
    const { handler, calls } = deferredHandler();
    const grid = await mount({ sortHandler: handler, initialSort: { field: 'v', direction: 'asc' } });

    calls[0].reject(new Error('initialSort request')); // rebuild-issued: swallowed
    grid.sort('v', 'desc');
    grid.sort('w', 'asc');
    calls[1].reject(new Error('aborted'));
    calls[2].resolve();
    await nextFrame(2);

    expect(grid.sortModel).toEqual({ field: 'w', direction: 'asc' });
    expect(ids(grid)).toEqual([3, 5, 1, 4, 2]);
  });
});
