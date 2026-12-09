import { describe, expect, it, vi } from 'vitest';
import '../../lib/core/grid';
import { FitModeEnum } from '../../lib/core/types';
import { EditingPlugin } from '../../lib/plugins/editing';
import { FilteringPlugin } from '../../lib/plugins/filtering';
import { GroupingRowsPlugin } from '../../lib/plugins/grouping-rows';
import { nextFrame, waitUpgrade } from '../../../test/helpers';

describe('config precedence', () => {
  it('prop fitMode overrides gridConfig.fitMode', async () => {
    const grid: any = document.createElement('tbw-grid');
    document.body.innerHTML = '';
    document.body.appendChild(grid);
    grid.gridConfig = {
      fitMode: FitModeEnum.STRETCH,
      plugins: [new GroupingRowsPlugin({ groupOn: (r: any) => r.type })],
    };
    // Assign overriding props after base config
    grid.fitMode = 'fixed';
    grid.rows = [{ id: 1, type: 'a' }];
    await waitUpgrade(grid);
    const cfg = await grid.getConfig();
    expect(cfg.fitMode).toBe('fixed');
  }, 20000);

  it('columns prop wins over gridConfig.columns', async () => {
    const grid: any = document.createElement('tbw-grid');
    document.body.innerHTML = '';
    document.body.appendChild(grid);
    grid.gridConfig = { columns: [{ field: 'a' }], fitMode: FitModeEnum.STRETCH };
    grid.columns = [{ field: 'b' }];
    grid.rows = [{ a: 1, b: 2 }];
    await waitUpgrade(grid);
    const cfg = await grid.getConfig();
    expect(cfg.columns.map((c: any) => c.field)).toEqual(['b']);
  }, 20000);
});

describe('columnInference: merge', () => {
  it('infers the full column set even when a column is declared (auto would show only the declared one)', async () => {
    const grid: any = document.createElement('tbw-grid');
    document.body.innerHTML = '';
    document.body.appendChild(grid);
    grid.columnInference = 'merge';
    grid.columns = [{ field: 'salary', type: 'number', header: 'Salary (USD)' }];
    grid.rows = [{ id: 1, name: 'Alice', salary: 100 }];
    await waitUpgrade(grid);
    const cfg = await grid.getConfig();
    // All data fields appear in data-key order
    expect(cfg.columns.map((c: any) => c.field)).toEqual(['id', 'name', 'salary']);
    // Provided column overlays only its own field (config wins) and keeps position
    const salary = cfg.columns.find((c: any) => c.field === 'salary');
    expect(salary.header).toBe('Salary (USD)');
    expect(salary.type).toBe('number');
    // Inferred columns keep their derived header
    expect(cfg.columns.find((c: any) => c.field === 'name').header).toBe('Name');
  }, 20000);

  it('appends a provided column absent from the data as a computed column', async () => {
    const grid: any = document.createElement('tbw-grid');
    document.body.innerHTML = '';
    document.body.appendChild(grid);
    grid.columnInference = 'merge';
    grid.columns = [{ field: 'actions', header: 'Actions' }];
    grid.rows = [{ id: 1, name: 'Alice' }];
    await waitUpgrade(grid);
    const cfg = await grid.getConfig();
    expect(cfg.columns.map((c: any) => c.field)).toEqual(['id', 'name', 'actions']);
  }, 20000);

  it('reads the mode from gridConfig and via the column-inference attribute', async () => {
    const grid: any = document.createElement('tbw-grid');
    document.body.innerHTML = '';
    document.body.appendChild(grid);
    grid.setAttribute('column-inference', 'merge');
    grid.gridConfig = { columns: [{ field: 'salary', type: 'number' }] };
    grid.rows = [{ id: 1, name: 'Alice', salary: 100 }];
    await waitUpgrade(grid);
    const cfg = await grid.getConfig();
    expect(cfg.columns.map((c: any) => c.field)).toEqual(['id', 'name', 'salary']);
  }, 20000);

  it('auto mode (default) is unchanged — declaring a column shows only that column', async () => {
    const grid: any = document.createElement('tbw-grid');
    document.body.innerHTML = '';
    document.body.appendChild(grid);
    grid.columns = [{ field: 'salary', type: 'number' }];
    grid.rows = [{ id: 1, name: 'Alice', salary: 100 }];
    await waitUpgrade(grid);
    const cfg = await grid.getConfig();
    expect(cfg.columns.map((c: any) => c.field)).toEqual(['salary']);
  }, 20000);
});

// #735: rows that arrive after the first render (e.g. a fetch) used to schedule a ROWS-only
// flush, which never re-runs the config merge — so inference never saw the data.
describe('column inference with rows assigned after the first render (#735)', () => {
  const data = [
    { id: 1, name: 'Alice', salary: 100 },
    { id: 2, name: 'Bob', salary: 200 },
  ];

  async function mountEmpty(setup?: (grid: any) => void): Promise<any> {
    const grid: any = document.createElement('tbw-grid');
    document.body.innerHTML = '';
    setup?.(grid);
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    return grid;
  }

  async function assignRows(grid: any, rows: unknown[]): Promise<void> {
    grid.rows = rows;
    await waitUpgrade(grid);
  }

  it('auto mode infers and renders every column', async () => {
    const grid = await mountEmpty();
    expect(grid.columns).toEqual([]);

    await assignRows(grid, data);

    expect(grid.columns.map((c: any) => c.field)).toEqual(['id', 'name', 'salary']);
    expect(grid.querySelectorAll('[role="columnheader"]').length).toBe(3);
    const firstRow = grid.querySelector('.data-grid-row');
    expect(firstRow.querySelectorAll('.cell').length).toBe(3);
  }, 20000);

  it('auto mode infers after an explicit empty rows assignment', async () => {
    const grid = await mountEmpty((g) => (g.rows = []));
    await assignRows(grid, data);
    expect(grid.columns.map((c: any) => c.field)).toEqual(['id', 'name', 'salary']);
  }, 20000);

  it('merge mode overlays the declared column onto the inferred set', async () => {
    const grid = await mountEmpty((g) => {
      g.columnInference = 'merge';
      g.columns = [{ field: 'salary', type: 'number', header: 'Salary (USD)' }];
    });
    expect(grid.columns.map((c: any) => c.field)).toEqual(['salary']);

    await assignRows(grid, data);

    expect(grid.columns.map((c: any) => c.field)).toEqual(['id', 'name', 'salary']);
    expect(grid.columns.find((c: any) => c.field === 'salary').header).toBe('Salary (USD)');
  }, 20000);

  it('does not re-infer once columns were inferred from data (auto mode keeps runtime state)', async () => {
    const grid = await mountEmpty();
    await assignRows(grid, data);
    grid.setColumnVisible('name', false);

    await assignRows(grid, [{ id: 3, name: 'Carol', salary: 300, extra: 'x' }]);

    expect(grid.columns.map((c: any) => c.field)).toEqual(['id', 'name', 'salary']);
    expect(grid.columns.find((c: any) => c.field === 'name').hidden).toBe(true);
  }, 20000);

  it('merge mode does not re-merge on subsequent non-empty rows assignments', async () => {
    const grid = await mountEmpty((g) => {
      g.columnInference = 'merge';
      g.columns = [{ field: 'salary', type: 'number' }];
    });
    await assignRows(grid, data);
    grid.setColumnVisible('name', false);

    await assignRows(grid, [{ id: 3, name: 'Carol', salary: 300 }]);

    expect(grid.columns.find((c: any) => c.field === 'name').hidden).toBe(true);
  }, 20000);

  const saved = {
    columns: [
      { field: 'salary', order: 0, visible: true, width: 250 },
      { field: 'id', order: 1, visible: false },
      { field: 'name', order: 2, visible: true },
    ],
  };

  it('auto mode applies column state restored before the data arrives', async () => {
    const grid = await mountEmpty((g) => g.applyColumnState(saved));

    await assignRows(grid, data);

    expect(grid.columns.map((c: any) => c.field)).toEqual(['salary', 'id', 'name']);
    expect(grid.columns.find((c: any) => c.field === 'id').hidden).toBe(true);
    expect(grid.columns.find((c: any) => c.field === 'salary').width).toBe(250);
  }, 20000);

  it('keeps deferred column state when a framework adapter attaches before the data (#942)', async () => {
    const grid = await mountEmpty();
    grid.applyColumnState(saved);
    grid.__frameworkAdapter = { getTypeDefault: () => undefined };
    grid.refreshColumns();
    await waitUpgrade(grid);

    await assignRows(grid, data);

    expect(grid.columns.map((c: any) => c.field)).toEqual(['salary', 'id', 'name']);
    expect(grid.columns.find((c: any) => c.field === 'salary').width).toBe(250);
  }, 20000);

  it('merge mode keeps column state applied after mount but before the data arrives', async () => {
    const grid = await mountEmpty((g) => {
      g.columnInference = 'merge';
      g.columns = [{ field: 'salary', type: 'number' }];
    });
    grid.applyColumnState({ columns: [{ field: 'salary', order: 0, visible: false }] });

    await assignRows(grid, data);

    expect(grid.columns.map((c: any) => c.field)).toEqual(['salary', 'id', 'name']);
    expect(grid.columns.find((c: any) => c.field === 'salary').hidden).toBe(true);
  }, 20000);

  it('applies gridConfig.columnState once rows arrive', async () => {
    const grid = await mountEmpty((g) => (g.gridConfig = { columnState: saved }));

    await assignRows(grid, data);

    expect(grid.columns.find((c: any) => c.field === 'id').hidden).toBe(true);
  }, 20000);

  it('replays successive partial column states applied before the data arrives', async () => {
    const grid = await mountEmpty((g) => {
      g.columnInference = 'merge';
      g.columns = [{ field: 'salary', type: 'number' }];
    });
    grid.applyColumnState({ columns: [{ field: 'salary', visible: false }] });
    grid.applyColumnState({ columns: [{ field: 'salary', width: 250 }] });

    await assignRows(grid, data);

    const salary = grid.columns.find((c: any) => c.field === 'salary');
    expect(salary.hidden).toBe(true);
    expect(salary.width).toBe(250);
  }, 20000);

  it('drops pre-data column state once the column source is replaced', async () => {
    const grid = await mountEmpty((g) => {
      g.columnInference = 'merge';
      g.columns = [{ field: 'salary', type: 'number' }];
    });
    grid.applyColumnState({ columns: [{ field: 'salary', width: 250 }] });
    grid.columns = [{ field: 'salary', type: 'number', width: 60 }];
    await waitUpgrade(grid);

    await assignRows(grid, data);

    expect(grid.columns.find((c: any) => c.field === 'salary').width).toBe(60);
  }, 20000);

  it.each(['auto', 'merge'] as const)(
    'does not re-queue a consumed gridConfig.columnState preset when rows arrive (%s mode)',
    async (columnInference) => {
      const config = (hidden: string) => ({
        columnInference,
        ...(columnInference === 'merge' && { columns: [{ field: 'salary' }] }),
        columnState: { columns: [{ field: hidden, visible: false }] },
      });
      const grid = await mountEmpty((g) => (g.gridConfig = config('id')));
      await assignRows(grid, data);

      grid.gridConfig = config('name');
      await waitUpgrade(grid);

      expect(grid.columns.find((c: any) => c.field === 'name').hidden).toBe(true);
      expect(grid.columns.find((c: any) => c.field === 'id').hidden).toBeFalsy();
    },
    20000,
  );

  // The re-merge only re-clones column attributes; sort and plugin models survive it, so changes
  // made between the restore and the data must not be overwritten by the replay.
  it('keeps a sort changed after the pre-data restore', async () => {
    const grid = await mountEmpty((g) => {
      g.columnInference = 'merge';
      g.columns = [{ field: 'salary', type: 'number' }];
    });
    grid.applyColumnState({ columns: [{ field: 'salary', sort: { direction: 'asc', priority: 0 } }] });
    grid.sort('salary', 'desc');

    await assignRows(grid, data);

    expect(grid._sortState).toEqual({ field: 'salary', direction: -1 });
  }, 20000);


  it('keeps a filter cleared after the pre-data restore', async () => {
    const filtering = new FilteringPlugin({ trackColumnState: true });
    const grid = await mountEmpty((g) => {
      g.columnInference = 'merge';
      g.gridConfig = { columns: [{ field: 'name', filterable: true }], plugins: [filtering] };
    });
    grid.applyColumnState({
      columns: [{ field: 'name', filter: { type: 'text', operator: 'contains', value: 'Alice' } }],
    });
    expect(filtering.getFilters()).toHaveLength(1);
    filtering.clearAllFilters();

    await assignRows(grid, data);

    expect(filtering.getFilters()).toEqual([]);
    expect(grid.columns.map((c: any) => c.field)).toEqual(['id', 'name', 'salary']);
  }, 20000);
});

describe('HTML attribute configuration', () => {
  it('parses rows from JSON attribute', async () => {
    const grid: any = document.createElement('tbw-grid');
    document.body.innerHTML = '';
    document.body.appendChild(grid);

    // Set rows via HTML attribute
    grid.setAttribute(
      'rows',
      JSON.stringify([
        { id: 1, name: 'Alice' },
        { id: 2, name: 'Bob' },
      ]),
    );

    await waitUpgrade(grid);

    expect(grid.rows.length).toBe(2);
    expect(grid.rows[0].name).toBe('Alice');
    expect(grid.rows[1].name).toBe('Bob');
  }, 20000);

  it('parses columns from JSON attribute', async () => {
    const grid: any = document.createElement('tbw-grid');
    document.body.innerHTML = '';
    document.body.appendChild(grid);

    grid.setAttribute(
      'columns',
      JSON.stringify([
        { field: 'id', header: 'ID', type: 'number' },
        { field: 'name', header: 'Name' },
      ]),
    );
    grid.rows = [{ id: 1, name: 'Test' }];

    await waitUpgrade(grid);

    const cfg = await grid.getConfig();
    expect(cfg.columns.length).toBe(2);
    expect(cfg.columns[0].field).toBe('id');
    expect(cfg.columns[0].type).toBe('number');
    expect(cfg.columns[1].field).toBe('name');
  }, 20000);

  it('parses fit-mode from string attribute', async () => {
    const grid: any = document.createElement('tbw-grid');
    document.body.innerHTML = '';
    document.body.appendChild(grid);

    grid.setAttribute('fit-mode', 'fixed');
    grid.rows = [{ id: 1 }];

    await waitUpgrade(grid);

    expect(grid.fitMode).toBe('fixed');
  }, 20000);

  it('parses grid-config from JSON attribute', async () => {
    const grid: any = document.createElement('tbw-grid');
    document.body.innerHTML = '';
    document.body.appendChild(grid);

    grid.setAttribute(
      'grid-config',
      JSON.stringify({
        fitMode: 'stretch',
        columns: [{ field: 'name', header: 'Full Name' }],
      }),
    );
    grid.rows = [{ name: 'Test' }];

    await waitUpgrade(grid);

    const cfg = await grid.getConfig();
    expect(cfg.fitMode).toBe('stretch');
    expect(cfg.columns[0].header).toBe('Full Name');
  }, 20000);

  it('property assignment takes precedence over attribute', async () => {
    const grid: any = document.createElement('tbw-grid');
    document.body.innerHTML = '';
    document.body.appendChild(grid);

    // Set via attribute first
    grid.setAttribute('fit-mode', 'stretch');
    // Override via property
    grid.fitMode = 'fixed';
    grid.rows = [{ id: 1 }];

    await waitUpgrade(grid);

    expect(grid.fitMode).toBe('fixed');
  }, 20000);

  it('handles invalid JSON gracefully', async () => {
    const grid: any = document.createElement('tbw-grid');
    document.body.innerHTML = '';
    document.body.appendChild(grid);

    // Invalid JSON should not throw, just warn
    // eslint-disable-next-line @typescript-eslint/no-empty-function
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    grid.setAttribute('rows', 'not valid json');

    await waitUpgrade(grid);

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Invalid JSON'));
    expect(grid.rows).toEqual([]);
    warnSpy.mockRestore();
  }, 20000);

  it('re-parses light DOM columns when gridConfig is set after initial render', async () => {
    // This simulates Angular's async content projection:
    // 1. Grid connects to DOM
    // 2. Grid does initial render (light DOM empty or incomplete)
    // 3. Angular projects <tbw-grid-column> elements
    // 4. Angular sets gridConfig
    // 5. Grid should re-parse light DOM and pick up columns with width/editable
    const grid: any = document.createElement('tbw-grid');
    document.body.innerHTML = '';
    document.body.appendChild(grid);

    // Wait for grid to initialize (simulates initial render before content projection)
    await waitUpgrade(grid);

    // Now simulate Angular projecting content into light DOM
    grid.innerHTML = `
      <tbw-grid-column field="id" header="ID" width="80" sortable></tbw-grid-column>
      <tbw-grid-column field="name" header="Name" width="150" editable></tbw-grid-column>
    `;

    // Simulate Angular setting gridConfig (which should trigger re-parse)
    // Include EditingPlugin since the light DOM uses editable attribute
    grid.gridConfig = { plugins: [new EditingPlugin()] };
    grid.rows = [{ id: 1, name: 'Test' }];

    // Wait for update
    await nextFrame(2);

    const cfg = await grid.getConfig();

    // Columns should be parsed from light DOM with width and editable
    expect(cfg.columns.length).toBe(2);
    const idCol = cfg.columns.find((c: any) => c.field === 'id');
    const nameCol = cfg.columns.find((c: any) => c.field === 'name');

    expect(idCol).toBeDefined();
    expect(idCol.width).toBe(80);
    expect(idCol.sortable).toBe(true);

    expect(nameCol).toBeDefined();
    expect(nameCol.width).toBe(150);
    expect(nameCol.editable).toBe(true);
  }, 20000);
});

describe('column order attribute', () => {
  it('reorders columns based on order attribute in auto mode', async () => {
    const grid: any = document.createElement('tbw-grid');
    document.body.innerHTML = '';
    document.body.appendChild(grid);

    grid.innerHTML = `
      <tbw-grid-column field="c" header="C"></tbw-grid-column>
      <tbw-grid-column field="a" header="A" order="0"></tbw-grid-column>
      <tbw-grid-column field="b" header="B"></tbw-grid-column>
    `;

    // Clear light DOM cache so columns are re-parsed (triggers on gridConfig change)
    grid.gridConfig = {};
    grid.rows = [{ a: 1, b: 2, c: 3 }];
    await waitUpgrade(grid);

    const cfg = await grid.getConfig();
    expect(cfg.columns.map((c: any) => c.field)).toEqual(['a', 'c', 'b']);
  }, 20000);

  it('reorders columns based on order attribute in merge mode', async () => {
    const grid: any = document.createElement('tbw-grid');
    document.body.innerHTML = '';
    document.body.appendChild(grid);

    grid.columnInference = 'merge';
    grid.innerHTML = `
      <tbw-grid-column field="special" header="Special" order="1"></tbw-grid-column>
    `;

    // Clear light DOM cache so columns are re-parsed (triggers on gridConfig change)
    grid.gridConfig = {};
    grid.rows = [{ id: 1, name: 'Alice', special: 'value' }];
    await waitUpgrade(grid);

    const cfg = await grid.getConfig();
    // Data columns in order, then special repositioned to index 1
    // Expected: id (0), special (1), name (2)
    expect(cfg.columns.map((c: any) => c.field)).toEqual(['id', 'special', 'name']);
  }, 20000);

  it('order is overridden by columnState', async () => {
    const grid: any = document.createElement('tbw-grid');
    document.body.innerHTML = '';
    document.body.appendChild(grid);

    grid.innerHTML = `
      <tbw-grid-column field="a" header="A" order="2"></tbw-grid-column>
      <tbw-grid-column field="b" header="B"></tbw-grid-column>
      <tbw-grid-column field="c" header="C"></tbw-grid-column>
    `;

    // Clear light DOM cache so columns are re-parsed (triggers on gridConfig change)
    grid.gridConfig = {};
    grid.rows = [{ a: 1, b: 2, c: 3 }];
    await waitUpgrade(grid);

    const cfg = await grid.getConfig();
    // Initial order after order attribute: a at index 2, b and c before it = [b, c, a]
    expect(cfg.columns.map((c: any) => c.field)).toEqual(['b', 'c', 'a']);

    // Now apply column state that should override the order attribute
    const columnState = {
      columns: [
        { field: 'c', order: 0, visible: true },
        { field: 'a', order: 1, visible: true },
        { field: 'b', order: 2, visible: true },
      ],
    };
    grid.applyColumnState(columnState);
    await nextFrame(2);

    const cfgAfterState = await grid.getConfig();
    // State should win over order attribute
    expect(cfgAfterState.columns.map((c: any) => c.field)).toEqual(['c', 'a', 'b']);
  }, 20000);

  it('resetColumnOrder returns to order-influenced initial order', async () => {
    const grid: any = document.createElement('tbw-grid');
    document.body.innerHTML = '';
    document.body.appendChild(grid);

    grid.innerHTML = `
      <tbw-grid-column field="a" header="A" order="1"></tbw-grid-column>
      <tbw-grid-column field="b" header="B"></tbw-grid-column>
      <tbw-grid-column field="c" header="C"></tbw-grid-column>
    `;

    // Clear light DOM cache so columns are re-parsed (triggers on gridConfig change)
    grid.gridConfig = {};
    grid.rows = [{ a: 1, b: 2, c: 3 }];
    await waitUpgrade(grid);

    let cfg = await grid.getConfig();
    // Initial order after order attribute
    expect(cfg.columns.map((c: any) => c.field)).toEqual(['b', 'a', 'c']);

    // Move columns via reorder plugin
    const reorder = grid.getPluginByName('reorderColumns');
    if (reorder) {
      reorder.updateColumnOrder(['c', 'b', 'a']);
      await nextFrame(2);
      cfg = await grid.getConfig();
      expect(cfg.columns.map((c: any) => c.field)).toEqual(['c', 'b', 'a']);

      // Reset should return to order-influenced order
      reorder.resetColumnOrder();
      await nextFrame(2);
      cfg = await grid.getConfig();
      expect(cfg.columns.map((c: any) => c.field)).toEqual(['b', 'a', 'c']);
    }
  }, 20000);
});
