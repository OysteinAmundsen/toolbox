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

describe('async sortHandler (#743, #917)', () => {
  type Row = { id: number; name: string; dept?: string; keep?: boolean };
  type Call = {
    rows: Row[];
    state: { field: string; direction: number };
    resolve(r: Row[]): void;
    reject(e: unknown): void;
  };

  const data = (): Row[] => [
    { id: 1, name: 'c', dept: 'X', keep: true },
    { id: 2, name: 'a', dept: 'Y', keep: false },
    { id: 3, name: 'b', dept: 'X', keep: true },
  ];
  const byName = (list: Row[], dir: 1 | -1) => [...list].sort((a, b) => a.name.localeCompare(b.name) * dir);

  function deferred() {
    const calls: Call[] = [];
    const handler = vi.fn(
      (rows: Row[], state: Call['state']) =>
        new Promise<Row[]>((resolve, reject) => calls.push({ rows, state: { ...state }, resolve, reject })),
    );
    return { handler, calls };
  }

  async function mount(config: Record<string, unknown>, rows: Row[] = data()) {
    const grid: any = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [
        { field: 'id', sortable: true },
        { field: 'name', sortable: true },
        { field: 'dept' },
        { field: 'keep' },
      ],
      ...config,
    };
    grid.rows = rows;
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    return grid;
  }

  const ids = (grid: any) => grid.rows.filter((r: any) => !r.__isGroupRow).map((r: Row) => r.id);
  const cell = (grid: any, field: string) => grid.querySelector(`.header-row [data-field="${field}"]`) as HTMLElement;
  const settle = async (grid: any) => {
    await Promise.resolve();
    await waitUpgrade(grid);
  };

  it('commits sortModel, rows, indicator and sort-change only when the request resolves', async () => {
    const { handler, calls } = deferred();
    const grid = await mount({ sortHandler: handler });
    const events: unknown[] = [];
    grid.addEventListener('sort-change', (e: CustomEvent) => events.push(e.detail));

    grid.sort('name', 'asc');
    await waitUpgrade(grid);
    expect(grid.sortModel).toBeNull();
    expect(ids(grid)).toEqual([1, 2, 3]);
    expect(cell(grid, 'name').getAttribute('aria-busy')).toBe('true');
    expect(cell(grid, 'name').getAttribute('aria-sort')).toBe('none');
    expect(events).toEqual([]);

    calls[0].resolve(byName(calls[0].rows, 1));
    await settle(grid);
    expect(grid.sortModel).toEqual({ field: 'name', direction: 'asc' });
    expect(ids(grid)).toEqual([2, 3, 1]);
    expect(cell(grid, 'name').hasAttribute('aria-busy')).toBe(false);
    expect(cell(grid, 'name').getAttribute('aria-sort')).toBe('ascending');
    expect(events).toEqual([{ field: 'name', direction: 1 }]);
  });

  it('emits no stale sort-change when a data-change listener clears the sort during the commit', async () => {
    const { handler, calls } = deferred();
    const grid = await mount({ sortHandler: handler });
    const directions: number[] = [];
    grid.addEventListener('sort-change', (e: CustomEvent) => directions.push(e.detail.direction));

    grid.sort('name', 'asc');
    grid.addEventListener('data-change', () => grid.sort(null), { once: true });
    calls[0].resolve(byName(calls[0].rows, 1));
    await settle(grid);

    expect(grid.sortModel).toBeNull();
    expect(directions.at(-1)).toBe(0);
  });
  it('still announces the commit when a data-change listener re-applies the same sort', async () => {
    const { handler, calls } = deferred();
    const grid = await mount({ sortHandler: handler });
    const directions: number[] = [];
    grid.addEventListener('sort-change', (e: CustomEvent) => directions.push(e.detail.direction));

    grid.sort('name', 'asc');
    grid.addEventListener(
      'data-change',
      () => grid.applyColumnState({ columns: [{ field: 'name', sort: { direction: 'asc', priority: 0 } }] }),
      { once: true },
    );
    calls[0].resolve(byName(calls[0].rows, 1));
    await settle(grid);

    expect(grid.sortModel).toEqual({ field: 'name', direction: 'asc' });
    expect(directions).toEqual([1]);
  });

  it('logs TBW065 when the handler rejects with a Symbol', async () => {
    const { handler, calls } = deferred();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const grid = await mount({ sortHandler: handler });

    grid.sort('name', 'asc');
    calls[0].reject(Symbol('offline'));
    await settle(grid);

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('TBW065'));
    warn.mockRestore();
  });
  it('keeps the previous sort when the latest request rejects (#917)', async () => {
    const { handler, calls } = deferred();
    const grid = await mount({ sortHandler: handler });
    grid.sort('name', 'asc');
    calls[0].resolve(byName(calls[0].rows, 1));
    await settle(grid);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    grid.sort('name', 'desc');
    calls[1].reject(new Error('offline'));
    await settle(grid);

    expect(grid.sortModel).toEqual({ field: 'name', direction: 'asc' });
    expect(ids(grid)).toEqual([2, 3, 1]);
    expect(cell(grid, 'name').hasAttribute('aria-busy')).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('TBW065'));
    warn.mockRestore();
  });

  it('applies only the latest request; superseded results and rejections are ignored', async () => {
    const { handler, calls } = deferred();
    const grid = await mount({ sortHandler: handler });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    grid.sort('name', 'asc');
    grid.sort('name', 'desc');
    grid.sort('id', 'desc');
    calls[0].reject(new Error('stale'));
    calls[2].resolve([...calls[2].rows].sort((a, b) => b.id - a.id));
    await settle(grid);
    calls[1].resolve(byName(calls[1].rows, -1));
    await settle(grid);

    expect(grid.sortModel).toEqual({ field: 'id', direction: 'desc' });
    expect(ids(grid)).toEqual([3, 2, 1]);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('applies a result of row copies as an order of the grid rows, matched by row ID', async () => {
    const { handler, calls } = deferred();
    const source = data();
    const grid = await mount({ sortHandler: handler }, source);

    grid.sort('name', 'asc');
    calls[0].resolve(byName(calls[0].rows, 1).map((r) => ({ ...r, name: `server-${r.name}` })));
    await settle(grid);

    expect(ids(grid)).toEqual([2, 3, 1]);
    expect(grid.rows.every((r: Row) => source.includes(r))).toBe(true);
  });

  it('keeps the committed order on rebuilds without calling the handler again (#743)', async () => {
    const { handler, calls } = deferred();
    const grid = await mount({ sortHandler: handler });
    grid.sort('name', 'asc');
    calls[0].resolve(byName(calls[0].rows, 1));
    await settle(grid);

    grid.rows = [...data().map((r) => ({ ...r })), { id: 4, name: '0' }];
    await waitUpgrade(grid);
    grid.requestRender();
    await waitUpgrade(grid);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(grid.sortModel).toEqual({ field: 'name', direction: 'asc' });
    expect(ids(grid)).toEqual([2, 3, 1, 4]);
  });

  it('does not resurrect rows filtered out while the request was pending', async () => {
    const { handler, calls } = deferred();
    const grid = await mount({ sortHandler: handler, features: { filtering: true } });

    grid.sort('name', 'asc');
    grid.getPluginByName('filtering').setFilter('keep', { type: 'boolean', operator: 'equals', value: true });
    await waitUpgrade(grid);
    calls[0].resolve(byName(calls[0].rows, 1));
    await settle(grid);

    expect(ids(grid)).toEqual([3, 1]);
  });

  it('cycles header clicks from the pending request, and a clear drops it', async () => {
    const { handler, calls } = deferred();
    const grid = await mount({ sortHandler: handler });

    cell(grid, 'name').click();
    cell(grid, 'name').click();
    expect(calls.map((c) => c.state)).toEqual([
      { field: 'name', direction: 1 },
      { field: 'name', direction: -1 },
    ]);

    cell(grid, 'name').click();
    calls[1].resolve(byName(calls[1].rows, -1));
    await settle(grid);

    expect(grid.sortModel).toBeNull();
    expect(ids(grid)).toEqual([1, 2, 3]);
    expect(cell(grid, 'name').hasAttribute('aria-busy')).toBe(false);
  });

  it('keeps an async initialSort uncommitted until it resolves and requests it once', async () => {
    const { handler, calls } = deferred();
    const grid = await mount({ sortHandler: handler, initialSort: { field: 'name', direction: 'desc' } });
    grid.requestRender();
    await waitUpgrade(grid);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(grid.sortModel).toBeNull();
    expect(ids(grid)).toEqual([1, 2, 3]);

    calls[0].resolve(byName(calls[0].rows, -1));
    await settle(grid);
    expect(grid.sortModel).toEqual({ field: 'name', direction: 'desc' });
    expect(ids(grid)).toEqual([1, 3, 2]);
  });

  it('does not re-request a rejected async initialSort on later rebuilds', async () => {
    const { handler, calls } = deferred();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const grid = await mount({ sortHandler: handler, initialSort: { field: 'name', direction: 'desc' } });

    calls[0].reject(new Error('offline'));
    await settle(grid);
    grid.requestRender();
    await waitUpgrade(grid);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(grid.sortModel).toBeNull();
    expect(ids(grid)).toEqual([1, 2, 3]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('TBW065'));
    warn.mockRestore();
  });

  it('keeps a restored async sort uncommitted until it resolves', async () => {
    const { handler, calls } = deferred();
    const grid = await mount({ sortHandler: handler });

    grid.applyColumnState({ columns: [{ field: 'name', sort: { direction: 'asc', priority: 0 } }] });
    await waitUpgrade(grid);
    expect(grid.sortModel).toBeNull();

    calls[0].resolve(byName(calls[0].rows, 1));
    await settle(grid);
    expect(grid.sortModel).toEqual({ field: 'name', direction: 'asc' });
    expect(ids(grid)).toEqual([2, 3, 1]);
  });

  it('a clear drops the request in flight even when a sort is committed', async () => {
    const { handler, calls } = deferred();
    const grid = await mount({ sortHandler: handler });
    grid.sort('name', 'asc');
    calls[0].resolve(byName(calls[0].rows, 1));
    await settle(grid);

    grid.sort('name', 'desc');
    grid.sort(null);
    calls[1].resolve(byName(calls[1].rows, -1));
    await settle(grid);

    expect(grid.sortModel).toBeNull();
    expect(ids(grid)).toEqual([1, 2, 3]);
  });

  it('does not seed initialSort again once the user has sorted', async () => {
    const { handler, calls } = deferred();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const grid = await mount({ sortHandler: handler, initialSort: { field: 'name', direction: 'desc' } });

    grid.sort('id', 'desc');
    grid.rows = data();
    await waitUpgrade(grid);
    expect(calls.map((c) => c.state)).toEqual([
      { field: 'name', direction: -1 },
      { field: 'id', direction: -1 },
    ]);

    calls[1].reject(new Error('offline'));
    await settle(grid);
    grid.requestRender();
    await waitUpgrade(grid);
    expect(handler).toHaveBeenCalledTimes(2);
    expect(grid.sortModel).toBeNull();
    warn.mockRestore();
  });

  it('a restored sort supersedes the request in flight', async () => {
    const { handler, calls } = deferred();
    const grid = await mount({ sortHandler: handler });
    grid.sort('name', 'asc');
    calls[0].resolve(byName(calls[0].rows, 1));
    await settle(grid);

    grid.sort('id', 'desc');
    grid.applyColumnState({ columns: [{ field: 'name', sort: { direction: 'asc', priority: 0 } }] });
    await waitUpgrade(grid);
    calls[1].resolve([...calls[1].rows].sort((a, b) => b.id - a.id));
    await settle(grid);

    expect(grid.sortModel).toEqual({ field: 'name', direction: 'asc' });
    expect(ids(grid)).toEqual([2, 3, 1]);
    expect(cell(grid, 'id').hasAttribute('aria-busy')).toBe(false);
  });

  it('calls a sync handler once per sort under row-structure plugins', async () => {
    const handler = vi.fn((rows: Row[], state: { direction: number }) => byName(rows, state.direction as 1 | -1));
    const grid = await mount({
      sortHandler: handler,
      plugins: [new GroupingRowsPlugin({ groupOn: (r: any) => r.dept, defaultExpanded: true })],
    });

    grid.sort('name', 'asc');
    await waitUpgrade(grid);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(grid.sortModel).toEqual({ field: 'name', direction: 'asc' });
  });
  it('a sync handler under row-structure plugins sorts rows updated in place in the same tick', async () => {
    const handler = vi.fn((rows: Row[], state: { direction: number }) => byName(rows, state.direction as 1 | -1));
    const grid = await mount({
      sortHandler: handler,
      plugins: [new GroupingRowsPlugin({ groupOn: (r: any) => r.dept, defaultExpanded: true })],
    });

    grid.sort('name', 'asc');
    grid.updateRow('1', { name: '0' });
    grid.requestRender();
    await waitUpgrade(grid);

    // Group X holds ids 1 ('0') and 3 ('b'): the update puts 1 first.
    expect(ids(grid).indexOf(1)).toBeLessThan(ids(grid).indexOf(3));
  });
  it('a sync handler under row-structure plugins sorts rows replaced in the same tick', async () => {
    const handler = vi.fn((rows: Row[], state: { direction: number }) => byName(rows, state.direction as 1 | -1));
    const grid = await mount({
      sortHandler: handler,
      plugins: [new GroupingRowsPlugin({ groupOn: (r: any) => r.dept, defaultExpanded: true })],
    });

    grid.sort('name', 'asc');
    grid.rows = [
      { id: 7, name: 'z', dept: 'X' },
      { id: 8, name: 'y', dept: 'X' },
    ];
    await waitUpgrade(grid);

    expect(ids(grid)).toEqual([8, 7]);
  });
  it('keeps the committed sort while a restored async sort is pending and after it rejects', async () => {
    const { handler, calls } = deferred();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const grid = await mount({ sortHandler: handler });
    grid.sort('name', 'asc');
    calls[0].resolve(byName(calls[0].rows, 1));
    await settle(grid);

    grid.applyColumnState({ columns: [{ field: 'id', sort: { direction: 'desc', priority: 0 } }] });
    await waitUpgrade(grid);
    expect(grid.sortModel).toEqual({ field: 'name', direction: 'asc' });
    expect(ids(grid)).toEqual([2, 3, 1]);

    calls[1].reject(new Error('offline'));
    await settle(grid);
    expect(grid.sortModel).toEqual({ field: 'name', direction: 'asc' });
    expect(ids(grid)).toEqual([2, 3, 1]);
    warn.mockRestore();
  });

  it('replays repeated row references in result order', async () => {
    const { handler, calls } = deferred();
    const a: Row = { id: 1, name: 'a' };
    const b: Row = { id: 2, name: 'b' };
    const grid = await mount({ sortHandler: handler }, [b, a, a]);

    grid.sort('name', 'asc');
    calls[0].resolve([a, a, b]);
    await settle(grid);
    grid.requestRender();
    await waitUpgrade(grid);

    expect(grid.rows).toEqual([a, a, b]);
    expect(grid.rows[0]).toBe(a);
    expect(grid.rows[1]).toBe(a);
  });

  it('keeps the committed order under row-structure plugins while a new request is pending', async () => {
    const { handler, calls } = deferred();
    const grid = await mount({
      sortHandler: handler,
      plugins: [new GroupingRowsPlugin({ groupOn: (r: any) => r.dept, defaultExpanded: true })],
    });
    grid.sort('name', 'asc');
    calls[0].resolve(byName(calls[0].rows, 1));
    await settle(grid);
    const committed = ids(grid);

    grid.sort('name', 'desc');
    grid.requestRender();
    await waitUpgrade(grid);

    expect(handler).toHaveBeenCalledTimes(2);
    expect(grid.sortModel).toEqual({ field: 'name', direction: 'asc' });
    expect(ids(grid)).toEqual(committed);
  });

  it('keeps plugin header decorations when a request starts, is cancelled or rejects', async () => {
    const { handler, calls } = deferred();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const grid = await mount({ sortHandler: handler, features: { filtering: true } });
    const filterButtons = () => grid.querySelectorAll('.header-row .tbw-filter-btn').length;
    const before = filterButtons();
    expect(before).toBeGreaterThan(0);

    grid.sort('name', 'asc');
    await waitUpgrade(grid);
    expect(filterButtons()).toBe(before);

    calls[0].reject(new Error('offline'));
    await settle(grid);
    expect(filterButtons()).toBe(before);

    grid.sort('name', 'asc');
    grid.sort(null);
    await waitUpgrade(grid);
    expect(filterButtons()).toBe(before);
    warn.mockRestore();
  });
  it('clears the busy marker when a restore without sort cancels the request', async () => {
    const { handler } = deferred();
    const grid = await mount({ sortHandler: handler });
    grid.sort('name', 'asc');
    await waitUpgrade(grid);
    expect(cell(grid, 'name').getAttribute('aria-busy')).toBe('true');

    grid.applyColumnState({ columns: [{ field: 'name', width: 120 }] });
    await waitUpgrade(grid);

    expect(cell(grid, 'name').hasAttribute('aria-busy')).toBe(false);
  });

  it('does not bring back a sort cleared by a restore while a later restore is pending', async () => {
    const { handler, calls } = deferred();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const grid = await mount({ sortHandler: handler });
    grid.sort('name', 'asc');
    calls[0].resolve(byName(calls[0].rows, 1));
    await settle(grid);

    grid.applyColumnState({ columns: [{ field: 'name' }] });
    await waitUpgrade(grid);
    grid.applyColumnState({ columns: [{ field: 'id', sort: { direction: 'desc', priority: 0 } }] });
    await waitUpgrade(grid);
    expect(grid.sortModel).toBeNull();
    expect(ids(grid)).toEqual([1, 2, 3]);

    calls[1].reject(new Error('offline'));
    await settle(grid);
    expect(grid.sortModel).toBeNull();
    expect(ids(grid)).toEqual([1, 2, 3]);
    warn.mockRestore();
  });

  it('does not bring back a sort cleared by a restore in the same tick as a later async restore', async () => {
    const { handler, calls } = deferred();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const grid = await mount({ sortHandler: handler });
    grid.sort('name', 'asc');
    calls[0].resolve(byName(calls[0].rows, 1));
    await settle(grid);

    grid.applyColumnState({ columns: [{ field: 'name' }] });
    grid.applyColumnState({ columns: [{ field: 'id', sort: { direction: 'desc', priority: 0 } }] });
    await waitUpgrade(grid);
    expect(grid.sortModel).toBeNull();
    expect(ids(grid)).toEqual([1, 2, 3]);

    calls[1].reject(new Error('offline'));
    await settle(grid);
    expect(grid.sortModel).toBeNull();
    expect(ids(grid)).toEqual([1, 2, 3]);
    warn.mockRestore();
  });
  it('replays repeated references when the result holds row copies', async () => {
    const { handler, calls } = deferred();
    const a: Row = { id: 1, name: 'a' };
    const b: Row = { id: 2, name: 'b' };
    const grid = await mount({ sortHandler: handler }, [b, a, a]);

    grid.sort('name', 'asc');
    calls[0].resolve([{ ...a }, { ...a }, { ...b }]);
    await settle(grid);

    expect(grid.rows[0]).toBe(a);
    expect(grid.rows[1]).toBe(a);
    expect(grid.rows[2]).toBe(b);
  });

  it('retries a rejected restored sort when the state is applied again', async () => {
    const { handler, calls } = deferred();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const grid = await mount({ sortHandler: handler });
    const state = { columns: [{ field: 'name', sort: { direction: 'asc' as const, priority: 0 } }] };

    grid.applyColumnState(state);
    await waitUpgrade(grid);
    calls[0].reject(new Error('offline'));
    await settle(grid);
    grid.applyColumnState(state);
    await waitUpgrade(grid);

    expect(handler).toHaveBeenCalledTimes(2);
    calls[1].resolve(byName(calls[1].rows, 1));
    await settle(grid);
    expect(grid.sortModel).toEqual({ field: 'name', direction: 'asc' });
    warn.mockRestore();
  });

  it('keeps the uncommitted view intact when an async handler sorts its input in place', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let reject!: (e: unknown) => void;
    const handler = vi.fn((rows: Row[]) => {
      rows.sort((x, y) => y.name.localeCompare(x.name));
      return new Promise<Row[]>((_resolve, r) => (reject = r));
    });
    const grid = await mount({ sortHandler: handler, initialSort: { field: 'name', direction: 'desc' } });
    expect(ids(grid)).toEqual([1, 2, 3]);

    reject(new Error('offline'));
    await settle(grid);
    expect(ids(grid)).toEqual([1, 2, 3]);
    warn.mockRestore();
  });
  it('requests a rejected async initialSort again after resetColumnState()', async () => {
    const { handler, calls } = deferred();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const grid = await mount({ sortHandler: handler, initialSort: { field: 'name', direction: 'desc' } });
    calls[0].reject(new Error('offline'));
    await settle(grid);

    grid.resetColumnState();
    await waitUpgrade(grid);

    expect(handler).toHaveBeenCalledTimes(2);
    calls[1].resolve(byName(calls[1].rows, -1));
    await settle(grid);
    expect(grid.sortModel).toEqual({ field: 'name', direction: 'desc' });
    warn.mockRestore();
  });
  it('an explicit sort started in the same tick supersedes an unapplied restore', async () => {
    const { handler, calls } = deferred();
    const grid = await mount({
      sortHandler: handler,
      plugins: [new GroupingRowsPlugin({ groupOn: (r: any) => r.dept, defaultExpanded: true })],
    });

    grid.applyColumnState({ columns: [{ field: 'name', sort: { direction: 'asc', priority: 0 } }] });
    grid.sort('id', 'desc');
    await waitUpgrade(grid);
    expect(calls.map((c) => c.state)).toEqual([{ field: 'id', direction: -1 }]);

    calls[0].resolve([...calls[0].rows].sort((a, b) => b.id - a.id));
    await settle(grid);
    expect(grid.sortModel).toEqual({ field: 'id', direction: 'desc' });
  });

  it('falls back to row ID for a repeated row once its identity positions are used', async () => {
    const { handler, calls } = deferred();
    const a: Row = { id: 1, name: 'a' };
    const b: Row = { id: 2, name: 'b' };
    const grid = await mount({ sortHandler: handler }, [b, a, a]);

    grid.sort('name', 'asc');
    calls[0].resolve([a, { ...a }, b]);
    await settle(grid);

    expect(grid.rows).toEqual([a, a, b]);
    expect(grid.rows[2]).toBe(b);
  });

  it('rebuilds the ID ranks when getRowId changes', async () => {
    const { handler, calls } = deferred();
    const rows = data().map((r) => ({ ...r, uuid: `u${r.id}` }));
    const grid = await mount({ sortHandler: handler }, rows);
    grid.sort('name', 'asc');
    calls[0].resolve(byName(calls[0].rows, 1).map((r) => ({ ...r })));
    await settle(grid);
    expect(ids(grid)).toEqual([2, 3, 1]);

    grid.gridConfig = { ...grid.gridConfig, getRowId: (r: any) => r.uuid };
    await waitUpgrade(grid);
    grid.rows = rows.map((r) => ({ ...r }));
    await waitUpgrade(grid);

    expect(grid.sortModel).toEqual({ field: 'name', direction: 'asc' });
    expect(ids(grid)).toEqual([2, 3, 1]);
  });

  it('rebuilds the ID ranks after a row ID changes in place', async () => {
    const { handler, calls } = deferred();
    const source = data();
    const grid = await mount({ sortHandler: handler }, source);
    grid.sort('name', 'asc');
    calls[0].resolve(byName(calls[0].rows, 1));
    await settle(grid);

    // Row 4 is not in the result, so this rebuild builds the ID ranks.
    grid.rows = [...source, { id: 4, name: '0' }];
    await waitUpgrade(grid);
    grid.updateRow('2', { id: 20 });
    await waitUpgrade(grid);
    grid.rows = grid.sourceRows.map((r: Row) => ({ ...r }));
    await waitUpgrade(grid);

    expect(ids(grid)).toEqual([20, 3, 1, 4]);
  });
  it('keeps a sort restored from the remembered order when a later restore is pending', async () => {
    const { handler, calls } = deferred();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const grid = await mount({ sortHandler: handler });
    grid.sort('name', 'asc');
    calls[0].resolve(byName(calls[0].rows, 1));
    await settle(grid);

    grid.applyColumnState({ columns: [{ field: 'name' }] });
    await waitUpgrade(grid);
    grid.applyColumnState({ columns: [{ field: 'name', sort: { direction: 'asc', priority: 0 } }] });
    await waitUpgrade(grid);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(ids(grid)).toEqual([2, 3, 1]);

    grid.applyColumnState({ columns: [{ field: 'id', sort: { direction: 'desc', priority: 0 } }] });
    await waitUpgrade(grid);
    expect(grid.sortModel).toEqual({ field: 'name', direction: 'asc' });
    expect(ids(grid)).toEqual([2, 3, 1]);

    calls[1].reject(new Error('offline'));
    await settle(grid);
    expect(grid.sortModel).toEqual({ field: 'name', direction: 'asc' });
    expect(ids(grid)).toEqual([2, 3, 1]);
    warn.mockRestore();
  });
  it('keeps group rows and the previous sort when a delegated request rejects', async () => {
    const { handler, calls } = deferred();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const grid = await mount({
      sortHandler: handler,
      plugins: [new GroupingRowsPlugin({ groupOn: (r: any) => r.dept, defaultExpanded: true })],
    });
    const shape = () => grid._rows.map((r: any) => (r.__isGroupRow ? `group:${r.groupKey ?? r.key}` : r.id));

    grid.sort('name', 'asc');
    calls[0].resolve(byName(calls[0].rows, 1));
    await settle(grid);
    const committed = shape();
    // Within group X, name order puts b (id 3) before c (id 1).
    expect(committed.indexOf(3)).toBeLessThan(committed.indexOf(1));

    grid.sort('name', 'desc');
    calls[1].reject(new Error('offline'));
    await settle(grid);

    expect(grid.sortModel).toEqual({ field: 'name', direction: 'asc' });
    expect(shape()).toEqual(committed);
    warn.mockRestore();
  });
});
