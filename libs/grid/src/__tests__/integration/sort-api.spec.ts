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

  it.each(['grouping-first', 'filtering-first'] as const)(
    'replays an async sort through filtering and grouping exactly once (%s)',
    async (pluginOrder) => {
      let resolveSort!: (rows: Array<{ id: number; dept: string; value: number; keep: boolean }>) => void;
      let handlerCalls = 0;
      const grouping = new GroupingRowsPlugin({ groupOn: (row: { dept: string }) => row.dept, defaultExpanded: true });
      const filteringPlugin = new FilteringPlugin();
      const grid = document.createElement('tbw-grid');
      grid.gridConfig = {
        columns: [{ field: 'dept' }, { field: 'value' }, { field: 'keep' }],
        plugins: pluginOrder === 'grouping-first' ? [grouping, filteringPlugin] : [filteringPlugin, grouping],
        sortHandler: (_rows: Array<{ id: number; dept: string; value: number; keep: boolean }>) => {
          handlerCalls++;
          return new Promise((resolve) => {
            resolveSort = resolve;
          });
        },
      };
      grid.rows = [
        { id: 1, dept: 'A', value: 3, keep: true },
        { id: 2, dept: 'A', value: 1, keep: false },
        { id: 3, dept: 'B', value: 4, keep: true },
        { id: 4, dept: 'A', value: 2, keep: true },
      ];
      document.body.appendChild(grid);
      await waitUpgrade(grid);

      const filtering = grid.getPluginByName('filtering');
      if (!filtering) throw new Error('Filtering plugin was not registered');
      filtering.setFilter('keep', { type: 'boolean', operator: 'equals', value: true });
      await nextFrame(2);

      let sortChanges = 0;
      grid.addEventListener('sort-change', () => sortChanges++);
      grid.sort('value', 'asc');
      await nextFrame(2);
      expect(handlerCalls).toBe(1);

      resolveSort([
        { id: 2, dept: 'A', value: 1, keep: false },
        { id: 4, dept: 'A', value: 2, keep: true },
        { id: 1, dept: 'A', value: 3, keep: true },
        { id: 3, dept: 'B', value: 4, keep: true },
      ]);
      await nextFrame(2);

      const rows = grid._rows as Array<{ id?: number; __isGroupRow?: boolean }>;
      expect(rows.some((row) => row.__isGroupRow)).toBe(true);
      expect(rows.filter((row) => !row.__isGroupRow).map((row) => row.id)).toEqual([4, 1, 3]);
      expect(handlerCalls).toBe(1);
      expect(sortChanges).toBe(1);
    },
  );

  it('updates source rows when an async sort handler returns copies', async () => {
    let resolveSort!: (rows: Array<{ id: number; value: number }>) => void;
    const source = [
      { id: 1, value: 1 },
      { id: 2, value: 2 },
    ];
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'value', sortable: true }],
      getRowId: (row) => String(row.id),
      sortHandler: (_rows) =>
        new Promise((resolve) => {
          resolveSort = (sortedRows) => resolve(sortedRows.map((row) => ({ ...row })));
        }),
    };
    grid.rows = source;
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    grid.sort('value', 'asc');
    resolveSort(source);
    await nextFrame(2);
    expect(grid.rows[0]).not.toBe(source[0]);

    grid.updateRow('1', { value: 10 });
    expect(source[0].value).toBe(10);
    expect(grid.rows.find((row) => row.id === 1)?.value).toBe(10);

    grid.updateRow('1', { id: 4 });
    expect(grid.getRow('4')?.id).toBe(4);
    expect(grid.getRow('1')).toBeUndefined();

    await grid.applyTransaction({ update: [{ id: '2', changes: { value: 20 } }] }, false);
    expect(source[1].value).toBe(20);
    expect(grid.rows.find((row) => row.id === 2)?.value).toBe(20);
  });

  it('writes grid-mode edits from copied sort results to source rows', async () => {
    let resolveSort!: (rows: Array<{ id: number; value: number }>) => void;
    const editing = new EditingPlugin({ mode: 'grid' });
    const source = [
      { id: 1, value: 1 },
      { id: 2, value: 2 },
    ];
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'value', type: 'number', sortable: true, editable: true }],
      getRowId: (row) => String(row.id),
      plugins: [editing],
      sortHandler: (_rows) =>
        new Promise((resolve) => {
          resolveSort = (sortedRows) => resolve(sortedRows.map((row) => ({ ...row })));
        }),
    };
    grid.rows = source;
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    grid.sort('value', 'asc');
    resolveSort([...source].reverse());
    await nextFrame(2);
    const input = grid.querySelector<HTMLInputElement>('.cell[data-row="1"] input');
    if (!input) throw new Error('Grid-mode editor was not rendered');
    input.focus();
    input.value = '10';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

    expect(source[0].value).toBe(10);
  });

  it('does not write an unchanged copied grid-mode value back to the source on Escape', async () => {
    const editing = new EditingPlugin({ mode: 'grid' });
    const source = [{ id: 1, value: 10 }];
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'value', type: 'number', sortable: true, editable: true }],
      getRowId: (row) => String(row.id),
      plugins: [editing],
      sortHandler: (rows) => rows.map((row) => ({ ...row, value: 20 })),
    };
    grid.rows = source;
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    grid.sort('value', 'asc');
    await nextFrame(2);

    const input = grid.querySelector<HTMLInputElement>('.cell[data-row="0"] input');
    if (!input) throw new Error('Grid-mode editor was not rendered');
    input.focus();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

    expect(grid.rows[0].value).toBe(20);
    expect(source[0].value).toBe(10);
  });

  it.each(['sync', 'history'] as const)(
    'synchronizes copied-row %s updates and invalidates a pending sort',
    async (updateSource) => {
      type Row = { id: number; dept: string; value: number };
      const requests: Array<{ rows: Row[]; resolve: (rows: Row[]) => void }> = [];
      const source: Row[] = [
        { id: 1, dept: 'A', value: 1 },
        { id: 2, dept: 'B', value: 2 },
      ];
      const grid = document.createElement('tbw-grid');
      grid.gridConfig = {
        columns: [
          { field: 'dept', sortable: true },
          { field: 'value', sortable: true },
        ],
        getRowId: (row) => String(row.id),
        plugins: [new EditingPlugin()],
        sortHandler: (rows) =>
          new Promise((resolve) => {
            requests.push({ rows: rows.map((row) => ({ ...row })), resolve });
          }),
      };
      grid.rows = source;
      document.body.appendChild(grid);
      await waitUpgrade(grid);

      grid.sort('dept', 'asc');
      const first = requests.at(-1);
      if (!first) throw new Error('Initial async sort request was not started');
      first.resolve(first.rows);
      await nextFrame(2);
      expect(grid._getRowEntry('1')?.row).not.toBe(source[0]);

      grid.sort('value', 'asc');
      const pending = requests.at(-1);
      if (!pending || requests.length !== 2) throw new Error('Pending async sort request was not started');
      const scheduledPhases: number[] = [];
      grid._requestSchedulerPhase = (phase) => scheduledPhases.push(phase);

      grid.updateRow('1', { value: 99 }, updateSource);
      expect(source[0].value).toBe(99);
      pending.resolve(pending.rows);
      await Promise.resolve();

      expect(scheduledPhases.length).toBeGreaterThan(1);
      expect(grid._rows.find((row) => row.id === 1)?.value).toBe(99);
    },
  );

  it.each(['removeRow', 'transaction'] as const)(
    'removes the source row matching a copied async sort result via %s',
    async (method) => {
      let resolveSort!: (rows: Array<{ id: number; value: number }>) => void;
      const grid = document.createElement('tbw-grid');
      grid.gridConfig = {
        columns: [{ field: 'value', sortable: true }],
        getRowId: (row) => String(row.id),
        sortHandler: (_rows) =>
          new Promise((resolve) => {
            resolveSort = (sortedRows) => resolve(sortedRows.map((row) => ({ ...row })));
          }),
      };
      grid.rows = [
        { id: 1, value: 1 },
        { id: 2, value: 2 },
        { id: 3, value: 3 },
      ];
      document.body.appendChild(grid);
      await waitUpgrade(grid);

      grid.sort('value', 'asc');
      resolveSort([...grid.rows].reverse());
      await nextFrame(2);
      if (method === 'removeRow') await grid.removeRow(1, false);
      else await grid.applyTransaction({ remove: [{ id: '2' }] }, false);

      expect(grid.sourceRows.map((row) => row.id)).toEqual([1, 3]);
    },
  );

  it('restarts pending async sorting when a transaction starts before the sort', async () => {
    let handlerCalls = 0;
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'value', sortable: true }],
      getRowId: (row) => String(row.id),
      sortHandler: () => {
        handlerCalls++;
        return new Promise<unknown[]>(() => undefined);
      },
    };
    grid.rows = [{ id: 1, value: 1 }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    const transaction = grid.applyTransaction({ update: [{ id: '1', changes: { value: 2 } }] }, false);
    grid.sort('value', 'asc');
    await transaction;
    await nextFrame(2);

    expect(handlerCalls).toBeGreaterThan(1);
  });

  it('restarts pending async sorting when a row is removed during its animation', async () => {
    let handlerCalls = 0;
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'value', sortable: true }],
      sortHandler: () => {
        handlerCalls++;
        return new Promise<unknown[]>(() => undefined);
      },
    };
    grid.rows = [
      { id: 1, value: 1 },
      { id: 2, value: 2 },
    ];
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    grid.findRenderedRowElement(0)?.style.setProperty('--tbw-row-remove-duration', '1ms');

    const removal = grid.removeRow(0, true);
    grid.sort('value', 'asc');
    await removal;
    await nextFrame(2);

    expect(handlerCalls).toBeGreaterThan(1);
  });

  it('does not repeatedly seed an initial sort after its async handler rejects', async () => {
    let handlerCalls = 0;
    let replacementHandlerCalls = 0;
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [
        { field: 'value', sortable: true },
        { field: 'other', sortable: true },
      ],
      initialSort: { field: 'value', direction: 'asc' },
      sortHandler: () => {
        handlerCalls++;
        return Promise.reject(new Error('sort failed'));
      },
    };
    grid.rows = [{ id: 1, value: 1, other: 2 }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    await nextFrame(4);

    expect(handlerCalls).toBe(1);

    grid._schedulerProcessRows();
    await nextFrame(2);
    expect(handlerCalls).toBe(1);

    grid.gridConfig.initialSort!.direction = 'desc';
    grid._schedulerProcessRows();
    await nextFrame(2);
    expect(handlerCalls).toBe(2);

    grid.gridConfig.initialSort!.field = 'other';
    grid._schedulerProcessRows();
    await nextFrame(2);
    expect(handlerCalls).toBe(3);

    grid.rows = [...grid.sourceRows];
    await nextFrame(2);
    expect(handlerCalls).toBe(4);

    grid.gridConfig = {
      ...grid.gridConfig,
      sortHandler: () => {
        replacementHandlerCalls++;
        return Promise.reject(new Error('sort still fails'));
      },
    };
    await nextFrame(2);
    expect(replacementHandlerCalls).toBe(1);
  });

  it('emits deferred sort-change after the rebuilt row model is committed', async () => {
    const requests: Array<{
      rows: Array<{ id: number; dept: string; value: number }>;
      resolve: (rows: Array<{ id: number; dept: string; value: number }>) => void;
    }> = [];
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'value', sortable: true }, { field: 'dept' }],
      sortHandler: (rows) =>
        new Promise((resolve) => {
          requests.push({ rows, resolve });
        }),
    };
    grid.rows = [
      { id: 3, dept: 'all', value: 3 },
      { id: 1, dept: 'all', value: 1 },
      { id: 2, dept: 'all', value: 2 },
    ];
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    let orderAtSortChange: number[] | undefined;
    grid.addEventListener('sort-change', () => {
      if (orderAtSortChange !== undefined) return;
      orderAtSortChange = (grid._rows as Array<{ id?: number }>).filter((row) => row.id != null).map((row) => row.id!);
      grid.sort(null);
    });

    grid.sort('value', 'asc');
    grid.gridConfig = {
      ...grid.gridConfig,
      plugins: [new GroupingRowsPlugin({ groupOn: () => 'all', defaultExpanded: true })],
    };
    await waitUpgrade(grid);
    expect(requests.length).toBeGreaterThan(1);
    const latestRequest = requests.at(-1);
    if (!latestRequest) throw new Error('Async sort request was not started');
    latestRequest.resolve([...latestRequest.rows].sort((a, b) => a.value - b.value));
    await nextFrame(4);

    expect(orderAtSortChange).toEqual([1, 2, 3]);
    expect(grid.sortModel).toBeNull();
    expect(grid.rows.map((row) => row.id).filter((id) => id != null)).toEqual([3, 1, 2]);
  });

  it('restarts a pending sort when a row edit is cancelled', async () => {
    const requests: Array<{
      rows: Array<{ id: number; value: number }>;
      resolve: (rows: Array<{ id: number; value: number }>) => void;
    }> = [];
    const editing = new EditingPlugin();
    const source = [
      { id: 1, value: 1 },
      { id: 2, value: 2 },
    ];
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'value', sortable: true, editable: true }],
      getRowId: (row) => String(row.id),
      plugins: [editing],
      sortHandler: (rows) =>
        new Promise((resolve) => {
          requests.push({
            rows: rows.map((row) => ({ ...row })),
            resolve,
          });
        }),
    };
    grid.rows = source;
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    editing.beginBulkEdit(0);

    grid.sort('value', 'asc');
    expect(requests).toHaveLength(1);
    editing.cancelActiveRowEdit();
    await nextFrame(2);

    expect(requests.length).toBeGreaterThan(1);
    const latest = requests.at(-1);
    if (!latest) throw new Error('Async sort request was not started');
    latest.resolve(latest.rows);
    await nextFrame(2);

    expect(source[0].value).toBe(1);
    expect(grid.rows.find((row) => row.id === 1)?.value).toBe(1);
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

describe('async sorting data and state regressions', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('does not restart a pending sort when another grid invalidates its row cache', async () => {
    type Row = { id: number; value: number };
    const requests: Array<{ rows: Row[]; resolve: (rows: Row[]) => void }> = [];
    const sortingGrid = document.createElement('tbw-grid');
    sortingGrid.gridConfig = {
      columns: [{ field: 'value', sortable: true }],
      getRowId: (row) => String(row.id),
      sortHandler: (rows) =>
        new Promise((resolve) => {
          requests.push({ rows: rows.map((row) => ({ ...row })), resolve });
        }),
    };
    sortingGrid.rows = [{ id: 1, value: 2 }, { id: 2, value: 1 }];
    document.body.appendChild(sortingGrid);
    await waitUpgrade(sortingGrid);

    const otherGrid = document.createElement('tbw-grid');
    otherGrid.gridConfig = {
      columns: [{ field: 'value' }],
      getRowId: (row) => String(row.id),
    };
    otherGrid.rows = [{ id: 3, value: 0 }];
    document.body.appendChild(otherGrid);
    await waitUpgrade(otherGrid);

    sortingGrid.sort('value', 'asc');
    otherGrid.updateRow('3', { value: 1 });
    const request = requests[0];
    if (!request) throw new Error('Sort request was not started');
    request.resolve([{ id: 2, value: 1 }, { id: 1, value: 2 }]);
    await nextFrame(2);

    expect(requests).toHaveLength(1);
    expect(sortingGrid.rows.map((row) => row.id)).toEqual([2, 1]);
  });

  it('updates a copied visible row when its source already matches the requested value', async () => {
    const editing = new EditingPlugin({ dirtyTracking: true });
    const source = [
      { id: 1, value: 10 },
      { id: 2, value: 30 },
    ];
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'value', sortable: true, editable: true }],
      getRowId: (row) => String(row.id),
      plugins: [editing],
      sortHandler: (rows) => rows.map((row) => ({ ...row, value: row.id === 1 ? 20 : row.value })),
    };
    grid.rows = source;
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    grid.sort('value', 'asc');
    await nextFrame(2);
    const commits: Array<{ oldValue: unknown; value: unknown }> = [];
    grid.addEventListener('cell-commit', (event) => {
      const { oldValue, value } = (event as CustomEvent).detail;
      commits.push({ oldValue, value });
    });

    grid.updateRow('1', { value: 10 });

    expect(grid.rows.find((row) => row.id === 1)?.value).toBe(10);
    expect(commits).toContainEqual({ oldValue: 20, value: 10 });
  });

  it('updates the source when a copied visible row already has the requested value', async () => {
    const editing = new EditingPlugin({ dirtyTracking: true });
    const source = [{ id: 1, value: 10 }];
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'value', sortable: true, editable: true }],
      getRowId: (row) => String(row.id),
      plugins: [editing],
      sortHandler: (rows) => rows.map((row) => ({ ...row, value: 20 })),
    };
    grid.rows = source;
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    grid.sort('value', 'asc');
    await nextFrame(2);
    grid.updateRow('1', { value: 20 });

    expect(source[0].value).toBe(20);
    expect(grid.rows[0].value).toBe(20);
  });

  it.each(['sync', 'history'] as const)(
    'uses the updated row ID for later %s fields on copied rows',
    async (sourceType) => {
      const source = [{ id: 1, value: 1 }];
      const grid = document.createElement('tbw-grid');
      grid.gridConfig = {
        columns: [{ field: 'id' }, { field: 'value' }],
        getRowId: (row) => String(row.id),
        plugins: [new EditingPlugin()],
        sortHandler: (rows) => rows.map((row) => ({ ...row })),
      };
      grid.rows = source;
      document.body.appendChild(grid);
      await waitUpgrade(grid);
      grid.sort('value', 'asc');
      await nextFrame(2);

      grid.updateRow('1', { id: 4, value: 99 }, sourceType);

      expect(source[0]).toEqual({ id: 4, value: 99 });
      expect(grid.rows.find((row) => row.id === 4)?.value).toBe(99);
    },
  );

  it('removes a copied row when an async sort replaces the view during its animation', async () => {
    type Row = { id: number; value: number; dept: string };
    const requests: Array<{ resolve: (rows: Row[]) => void }> = [];
    const source: Row[] = [
      { id: 1, value: 1, dept: 'A' },
      { id: 2, value: 2, dept: 'B' },
    ];
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'value', sortable: true }, { field: 'dept', sortable: true }],
      getRowId: (row) => String(row.id),
      sortHandler: (_rows) =>
        new Promise((resolve) => {
          requests.push({ resolve: (sortedRows) => resolve(sortedRows.map((row) => ({ ...row }))) });
        }),
    };
    grid.rows = source;
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    grid.sort('value', 'asc');
    requests[0].resolve(source);
    await nextFrame(2);
    grid.findRenderedRowElement(0)?.style.setProperty('--tbw-row-remove-duration', '120ms');
    const removal = grid.removeRow(grid.rows.findIndex((row) => row.id === 1), true);
    await nextFrame();

    grid.sort('dept', 'asc');
    const pending = requests.at(-1);
    if (!pending) throw new Error('Second async sort request was not started');
    pending.resolve([...source].reverse());
    await nextFrame(2);
    await removal;

    expect(grid.sourceRows.map((row) => row.id)).toEqual([2]);
    expect(grid.rows.map((row) => row.id)).toEqual([2]);
  });

  it('does not remove a replacement source row during an animated removal', async () => {
    type Row = { id: number; value: number };
    const requests: Array<{ resolve: (rows: Row[]) => void }> = [];
    const source: Row[] = [{ id: 1, value: 1 }, { id: 2, value: 2 }];
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'value', sortable: true }],
      getRowId: (row) => String(row.id),
      sortHandler: (_rows) =>
        new Promise((resolve) => {
          requests.push({ resolve: (sortedRows) => resolve(sortedRows.map((row) => ({ ...row }))) });
        }),
    };
    grid.rows = source;
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    grid.sort('value', 'asc');
    requests[0].resolve(source);
    await nextFrame(2);
    grid.findRenderedRowElement(0)?.style.setProperty('--tbw-row-remove-duration', '120ms');

    const removal = grid.removeRow(0, true);
    await nextFrame();
    const replacement = [{ id: 1, value: 10 }, { id: 2, value: 20 }];
    grid.rows = replacement;
    await nextFrame(2);
    await removal;

    expect(grid.sourceRows).toEqual(replacement);
    expect(grid.rows.map((row) => row.id)).toEqual([1, 2]);
  });

  it('continues animated removal when the source row ID changes during the animation', async () => {
    const source = [{ id: 1, value: 1 }, { id: 2, value: 2 }];
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'value', sortable: true }],
      getRowId: (row) => String(row.id),
      sortHandler: (rows) => rows.map((row) => ({ ...row })),
    };
    grid.rows = source;
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    grid.sort('value', 'asc');
    await nextFrame(2);
    grid.findRenderedRowElement(0)?.style.setProperty('--tbw-row-remove-duration', '120ms');

    const removal = grid.removeRow(0, true);
    await nextFrame();
    grid.updateRow('1', { id: 3 });
    await nextFrame(2);
    await removal;

    expect(grid.sourceRows.map((row) => row.id)).toEqual([2]);
    expect(grid.rows.map((row) => row.id)).toEqual([2]);
  });

  it('does not remove a replacement row by ID after the original source row is replaced', async () => {
    const source = [{ id: 1, value: 1 }, { id: 2, value: 2 }];
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'value', sortable: true }],
      getRowId: (row) => String(row.id),
      sortHandler: (rows) => rows.map((row) => ({ ...row })),
    };
    grid.rows = source;
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    grid.sort('value', 'asc');
    await nextFrame(2);
    grid.findRenderedRowElement(0)?.style.setProperty('--tbw-row-remove-duration', '120ms');

    const removal = grid.removeRow(0, true);
    await nextFrame();
    grid.updateRow('1', { id: 3 });
    const replacement = [{ id: 3, value: 30 }, { id: 2, value: 20 }];
    grid.rows = replacement;
    await nextFrame(2);
    await removal;

    expect(grid.sourceRows).toEqual(replacement);
    expect(grid.rows.map((row) => row.id)).toEqual([3, 2]);
  });

  it('restarts an async sort when a handler input copy is invalidated', async () => {
    type Row = { id: number; value: number };
    const requests: Array<{ rows: Row[]; resolve: (rows: Row[]) => void }> = [];
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'value', sortable: true }],
      getRowId: (row) => String(row.id),
      sortHandler: (rows) =>
        new Promise((resolve) => {
          requests.push({ rows, resolve });
        }),
    };
    grid.rows = [{ id: 1, value: 1 }, { id: 2, value: 2 }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    grid.sort('value', 'asc');
    const first = requests[0];
    if (!first) throw new Error('Initial sort request was not started');
    first.resolve(first.rows.map((row) => ({ ...row })));
    await nextFrame(2);

    grid.sort('value', 'desc');
    const pending = requests.at(-1);
    if (!pending) throw new Error('Second sort request was not started');
    const copiedRow = grid.rows[0];
    copiedRow.value = 99;
    invalidateAccessorCache(copiedRow);
    pending.resolve(pending.rows);
    await Promise.resolve();
    await nextFrame(2);

    expect(requests.length).toBeGreaterThan(2);
  });

  it('removes the same source and visible row when its ID changes during transaction animation', async () => {
    const source = [
      { id: 1, value: 1 },
      { id: 2, value: 2 },
    ];
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'value', sortable: true }],
      getRowId: (row) => String(row.id),
      sortHandler: (rows) => rows.map((row) => ({ ...row })),
    };
    grid.rows = source;
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    grid.sort('value', 'asc');
    await nextFrame(2);
    grid.findRenderedRowElement(0)?.style.setProperty('--tbw-row-remove-duration', '120ms');

    const removal = grid.applyTransaction({ remove: [{ id: '1' }] }, true);
    await nextFrame();
    grid.updateRow('1', { id: 3 });
    await removal;

    expect(grid.sourceRows.map((row) => row.id)).toEqual([2]);
    expect(grid.rows.map((row) => row.id)).toEqual([2]);
  });

  it('restarts pending initialSort after requestRender signals an in-place data refresh', async () => {
    type Row = { id: number; value: number };
    const requests: Array<{ rows: Row[]; resolve: (rows: Row[]) => void }> = [];
    const source: Row[] = [
      { id: 1, value: 2 },
      { id: 2, value: 1 },
    ];
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'value', sortable: true }],
      initialSort: { field: 'value', direction: 'asc' },
      sortHandler: (rows) =>
        new Promise((resolve) => {
          requests.push({ rows: rows.map((row) => ({ ...row })), resolve });
        }),
    };
    grid.rows = source;
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    const first = requests[0];
    if (!first) throw new Error('Initial sort request was not started');

    source[0].value = 0;
    grid.requestRender();
    await nextFrame(2);

    expect(requests.length).toBeGreaterThan(1);
    first.resolve([{ id: 2, value: 1 }, { id: 1, value: 2 }]);
    await Promise.resolve();
    const latest = requests.at(-1);
    if (!latest || latest === first) throw new Error('Refreshed sort request was not started');
    latest.resolve([...latest.rows].sort((a, b) => a.value - b.value));
    await nextFrame(2);

    expect(grid.rows.map((row) => row.id)).toEqual([1, 2]);
    expect(grid.rows[0].value).toBe(0);
  });

  it('applies a reentrant sort from an initialSort handler without restoring outer rows', async () => {
    type Row = { id: number; name: string };
    const calls: string[] = [];
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'id', sortable: true }, { field: 'name', sortable: true }],
      initialSort: { field: 'id', direction: 'asc' },
      sortHandler: (rows, state) => {
        calls.push(state.field);
        if (state.field === 'id') grid.sort('name', 'asc');
        return [...rows].sort((a, b) => String(a[state.field as keyof Row]).localeCompare(String(b[state.field as keyof Row])));
      },
    };
    grid.rows = [
      { id: 3, name: 'Bravo' },
      { id: 1, name: 'Charlie' },
      { id: 2, name: 'Alpha' },
    ];
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    await nextFrame(2);

    expect(calls).toContain('name');
    expect(grid.rows.map((row) => row.name)).toEqual(['Alpha', 'Bravo', 'Charlie']);
    expect(grid._sortState).toEqual({ field: 'name', direction: 1 });
  });

  it('defers a direct sort until a newly assigned source is processed', async () => {
    const seen: number[][] = [];
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'value', sortable: true }],
      sortHandler: (rows) => {
        seen.push(rows.map((row) => row.id));
        return [...rows].sort((a, b) => a.value - b.value);
      },
    };
    grid.rows = [{ id: 1, value: 2 }, { id: 2, value: 1 }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    const replacement = [{ id: 3, value: 4 }, { id: 4, value: 3 }];
    grid.rows = replacement;
    grid.sort('value', 'asc');
    await waitUpgrade(grid);

    expect(seen.at(-1)).toEqual([3, 4]);
    expect(grid.rows.map((row) => row.id)).toEqual([4, 3]);
  });

  it('reuses a successful direct full-source sort on an unchanged rebuild', async () => {
    let handlerCalls = 0;
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'value', sortable: true }],
      sortHandler: (rows) => {
        handlerCalls++;
        if (handlerCalls === 1) return Promise.resolve([...rows].reverse());
        return Promise.reject(new Error('sort failed'));
      },
    };
    grid.rows = [
      { id: 1, value: 1 },
      { id: 2, value: 2 },
    ];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    grid.sort('value', 'asc');
    await nextFrame(2);
    grid._requestSchedulerPhase(4);
    await nextFrame(6);

    expect(handlerCalls).toBe(1);
    expect(grid._sortState).toEqual({ field: 'value', direction: 1 });
    expect(grid.rows.map((row) => row.id)).toEqual([2, 1]);
  });

  it('passes the sorted input through when an async filter caches the source array', async () => {
    const source = [
      { id: 1, value: 2, keep: true },
      { id: 2, value: 1, keep: true },
    ];
    const filtering = new FilteringPlugin({ filterHandler: async () => source });
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'value', type: 'number', sortable: true }, { field: 'keep' }],
      plugins: [filtering],
    };
    grid.rows = source;
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    filtering.setFilter('keep', { type: 'boolean', operator: 'equals', value: true });
    Reflect.apply(Reflect.get(filtering, 'applyFiltersInternal'), filtering, []);
    await vi.waitFor(() => expect(grid.hasAttribute('aria-busy')).toBe(false));
    await waitUpgrade(grid);
    expect(Reflect.get(filtering, 'cachedResult')).toBe(grid.sourceRows);
    expect(grid.rows).toBe(grid.sourceRows);

    grid.sort('value', 'asc');
    await waitUpgrade(grid);

    expect(grid.rows.map((row) => row.id)).toEqual([2, 1]);
    expect(filtering.processRows([source[1], source[0]]).map((row: any) => row.id)).toEqual([2, 1]);
    grid.requestRender();
    await waitUpgrade(grid);
    expect(grid.rows.map((row) => row.id)).toEqual([2, 1]);
  });

  it('restores the previous sort state after row data changes and a new sort rejects', async () => {
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [
        { field: 'value', sortable: true },
        { field: 'name', sortable: true },
        { field: 'note' },
      ],
      sortHandler: (rows, state) => {
        if (state.field === 'name') return Promise.reject(new Error('sort failed'));
        return Promise.resolve([...rows].sort((a, b) => a.value - b.value));
      },
    };
    grid.rows = [
      { id: 1, value: 2, name: 'A', note: 'before' },
      { id: 2, value: 1, name: 'B', note: 'before' },
    ];
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    grid.sort('value', 'asc');
    await nextFrame(2);

    grid.updateRow('1', { note: 'edited' });
    grid.sort('name', 'asc');
    await nextFrame(3);

    expect(grid._sortState).toEqual({ field: 'value', direction: 1 });
    expect(grid.rows.map((row) => row.id)).toEqual([2, 1]);
    expect(grid.rows.find((row) => row.id === 1)?.note).toBe('edited');
  });

  it('restores a rejected sort through the current filter instead of an old filtered snapshot', async () => {
    let salaryCalls = 0;
    let resolveFilterRefresh!: (rows: Array<{ id: number; salary: number; dept: string; keep: boolean }>) => void;
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [
        { field: 'salary', sortable: true },
        { field: 'dept', sortable: true },
        { field: 'keep' },
      ],
      plugins: [new FilteringPlugin()],
      sortHandler: (rows, state) => {
        if (state.field === 'salary') {
          salaryCalls++;
          if (salaryCalls === 2) {
            return new Promise((resolve) => {
              resolveFilterRefresh = resolve;
            });
          }
          return Promise.resolve([...rows].sort((a, b) => a.salary - b.salary));
        }
        return Promise.reject(new Error('new sort failed'));
      },
    };
    grid.rows = [
      { id: 1, salary: 3, dept: 'A', keep: true },
      { id: 2, salary: 1, dept: 'B', keep: true },
      { id: 3, salary: 2, dept: 'C', keep: false },
    ];
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    const filtering = grid.getPluginByName('filtering');
    if (!filtering) throw new Error('Filtering plugin was not registered');
    filtering.setFilter('keep', { type: 'boolean', operator: 'equals', value: true });
    await nextFrame(2);

    grid.sort('salary', 'asc');
    await nextFrame(2);
    filtering.setFilter('keep', { type: 'boolean', operator: 'equals', value: false });
    expect(grid.__rowModelInputRevision).toBeGreaterThan(0);
    await nextFrame(2);
    grid.sort('dept', 'asc');
    resolveFilterRefresh(grid.sourceRows);
    await nextFrame(6);

    expect(salaryCalls).toBeGreaterThan(2);
    expect(grid.rows.map((row) => row.id)).toEqual([3]);
    expect(salaryCalls).toBeGreaterThan(1);
  });

  it('reuses source-row ID lookups across a batch of visible updates', async () => {
    const getRowId = vi.fn((row: { id: number }) => String(row.id));
    const source = Array.from({ length: 40 }, (_, id) => ({ id, value: 0 }));
    const grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'value' }],
      getRowId,
    };
    grid.rows = source;
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    grid.updateRows(source.slice(20).map(({ id }) => ({ id: String(id), changes: { value: id + 1 } })));

    expect(getRowId.mock.calls.length).toBeLessThan(source.length * 5);
  });
});
