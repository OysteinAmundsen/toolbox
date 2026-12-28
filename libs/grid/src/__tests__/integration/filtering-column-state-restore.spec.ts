/**
 * Filters restored through `applyColumnState()` (`trackColumnState: true`) reach the rows, and only
 * once the column they belong to exists (#766).
 *
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, waitUpgrade } from '../../../test/helpers';
import '../../lib/core/grid';
import type { ColumnConfig, GridColumnState, GridConfig } from '../../lib/core/types';
import { FilteringPlugin } from '../../lib/plugins/filtering/filtering-plugin';
import type { FilterChangeDetail, FilterModel } from '../../lib/plugins/filtering/types';
import { PivotPlugin } from '../../lib/plugins/pivot/pivot-plugin';
import { SelectionPlugin } from '../../lib/plugins/selection';
import { ServerSidePlugin } from '../../lib/plugins/server-side/server-side-plugin';
import type { GetRowsParams } from '../../lib/plugins/server-side';

const data = [
  { id: 1, name: 'Alice', dept: 'HR' },
  { id: 2, name: 'Bob', dept: 'IT' },
  { id: 3, name: 'Carol', dept: 'IT' },
];

const equals = (value: string) => ({ type: 'text' as const, operator: 'equals' as const, value });

/** A saved view of `id` and `name`, plus any `extra` entries. */
const view = (nameFilter?: string, extra: GridColumnState['columns'] = []): GridColumnState => ({
  columns: [
    { field: 'id', order: 0, visible: true },
    { field: 'name', order: 1, visible: true, ...(nameFilter && { filter: equals(nameFilter) }) },
    ...extra,
  ],
});
/** A saved filter for a column the grid no longer has. */
const legacy: GridColumnState['columns'] = [{ field: 'legacyStatus', order: 2, visible: true, filter: equals('open') }];

const columns: ColumnConfig[] = [{ field: 'id' }, { field: 'name' }];

async function mount(
  config: Partial<GridConfig> = {},
  rows: object[] = data,
  options: ConstructorParameters<typeof FilteringPlugin>[0] = {},
) {
  const filtering = new FilteringPlugin({ trackColumnState: true, ...options });
  const grid = createGrid();
  grid.gridConfig = { columns, ...config, plugins: [filtering, ...(config.plugins ?? [])] };
  grid.rows = rows;
  await waitUpgrade(grid);
  return { grid, filtering };
}

type Grid = Awaited<ReturnType<typeof mount>>['grid'];

const names = (grid: Grid) => grid.rows.map((r) => (r as { name: string }).name);
const filteredHeaders = (grid: Grid) => grid.querySelectorAll('.header-row .cell.filtered').length;

describe('filters restored by applyColumnState (#766)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('re-filters the rows when two views differ only in their filter', async () => {
    const { grid } = await mount();

    grid.applyColumnState(view('Bob'));
    await waitUpgrade(grid);
    expect(names(grid)).toEqual(['Bob']);
    expect(filteredHeaders(grid)).toBe(1);

    grid.applyColumnState(view());
    await waitUpgrade(grid);
    expect(names(grid)).toEqual(['Alice', 'Bob', 'Carol']);
    expect(filteredHeaders(grid)).toBe(0);
  });

  it('ignores a filter for a column the grid does not have', async () => {
    const { grid, filtering } = await mount();

    grid.applyColumnState(view('Bob', legacy));
    await waitUpgrade(grid);

    expect(names(grid)).toEqual(['Bob']);
    expect(filtering.getFilters().map((f) => f.field)).toEqual(['name']);
  });

  it('ignores such a filter in the initial gridConfig.columnState', async () => {
    const { grid, filtering } = await mount({ columnState: view(undefined, legacy) });

    expect(names(grid)).toEqual(['Alice', 'Bob', 'Carol']);
    expect(filtering.getFilters()).toEqual([]);
  });

  it('does not send such a filter to an async filterHandler', async () => {
    const filterHandler = vi.fn(async (_filters: FilterModel[]) => data.slice(1, 2));
    const { grid } = await mount({}, data, { filterHandler });

    grid.applyColumnState(view('Bob', legacy));
    await waitUpgrade(grid);

    expect(filterHandler.mock.calls.map(([filters]) => filters.map((f) => f.field))).toEqual([['name']]);
  });

  it('does not send such a filter to a server-side data source', async () => {
    const getRows = vi.fn(async (_params: GetRowsParams) => ({ rows: data, totalNodeCount: data.length }));
    const { grid } = await mount(
      { columnState: view('Bob', legacy), plugins: [new ServerSidePlugin({ dataSource: { getRows } })] },
      [],
    );
    await vi.waitFor(() => expect(grid.rows).toHaveLength(data.length));

    for (const [params] of getRows.mock.calls) expect(Object.keys(params.filterModel ?? {})).toEqual(['name']);
  });

  describe('columns that arrive after the restore', () => {
    const deptFilter: GridColumnState['columns'] = [{ field: 'dept', order: 2, visible: true, filter: equals('IT') }];

    it.each([
      ['auto', undefined],
      ['merge', columns],
    ] as const)(
      'applies the filter of an inferred column with the first rows (%s)',
      async (columnInference, declared) => {
        const { grid, filtering } = await mount({ columnInference, columns: declared && [...declared] }, []);

        grid.applyColumnState(view(undefined, [...deptFilter, { ...legacy[0], order: 3 }]));
        await waitUpgrade(grid);
        grid.rows = data;
        await waitUpgrade(grid);

        expect(names(grid)).toEqual(['Bob', 'Carol']);
        expect(filtering.getFilters().map((f) => f.field)).toEqual(['dept']);
      },
    );

    it('waits for the inferred columns when a utility column renders before them', async () => {
      const { grid } = await mount(
        { columns: undefined, plugins: [new SelectionPlugin({ mode: 'row', checkbox: true })] },
        [],
      );

      grid.applyColumnState({ columns: deptFilter });
      await waitUpgrade(grid);
      grid.rows = data;
      await waitUpgrade(grid);

      expect(names(grid)).toEqual(['Bob', 'Carol']);
    });

    it('applies the filter of a column assigned in the same tick', async () => {
      const { grid } = await mount();

      grid.columns = [...columns, { field: 'dept' }];
      grid.applyColumnState(view(undefined, deptFilter));
      await waitUpgrade(grid);

      expect(names(grid)).toEqual(['Bob', 'Carol']);
    });

    it('sends the filter of a column assigned in the same tick to an async filterHandler', async () => {
      const filterHandler = vi.fn(async (_filters: FilterModel[]) => data.slice(1));
      const { grid } = await mount({}, data, { filterHandler });

      grid.columns = [...columns, { field: 'dept' }];
      grid.applyColumnState(view(undefined, deptFilter));
      await vi.waitFor(() => expect(names(grid)).toEqual(['Bob', 'Carol']));

      expect(filterHandler.mock.calls.map(([filters]) => filters.map((f) => f.field))).toEqual([['dept']]);
    });

    it('applies the filter of a light-DOM column that is parsed after a render', async () => {
      const { grid } = await mount();

      grid.applyColumnState(view(undefined, deptFilter));
      await waitUpgrade(grid);
      expect(names(grid)).toEqual(['Alice', 'Bob', 'Carol']);
      const column = document.createElement('tbw-grid-column');
      column.setAttribute('field', 'dept');
      grid.appendChild(column);
      grid.refreshColumns();
      await waitUpgrade(grid);

      expect(names(grid)).toEqual(['Bob', 'Carol']);
    });

    it('replaces the active filter of a column that was removed', async () => {
      const { grid, filtering } = await mount({ columns: [...columns, { field: 'dept' }] });
      grid.applyColumnState(view(undefined, deptFilter));
      await waitUpgrade(grid);
      grid.columns = [...columns];
      await waitUpgrade(grid);

      grid.applyColumnState(view(undefined, [{ ...deptFilter[0], filter: equals('HR') }]));
      await waitUpgrade(grid);

      expect(filtering.getFilters()).toEqual([]);
      expect(names(grid)).toEqual(['Alice', 'Bob', 'Carol']);
    });

    it('reports the row count of the filters in filter-change while another one waits', async () => {
      const { grid, filtering } = await mount();
      const onFilterChange = vi.fn((event: Event) => (event as CustomEvent<FilterChangeDetail>).detail);
      grid.addEventListener('filter-change', onFilterChange);

      grid.columns = [...columns, { field: 'dept' }];
      grid.applyColumnState(view(undefined, deptFilter));
      await Promise.resolve();
      filtering.setFilter('id', { type: 'number', operator: 'greaterThan', value: 0 });

      expect(onFilterChange.mock.results[0].value).toMatchObject({ filters: [{ field: 'id' }], filteredRowCount: 3 });
      await waitUpgrade(grid);
      expect(names(grid)).toEqual(['Bob', 'Carol']);
    });

    it.each([
      ['clearAllFilters', (f: FilteringPlugin) => f.clearAllFilters()],
      ['clearFieldFilter', (f: FilteringPlugin) => f.clearFieldFilter('dept')],
      ['setFilter', (f: FilteringPlugin) => f.setFilter('dept', null)],
      ['setFilterModel', (f: FilteringPlugin) => f.setFilterModel([])],
      ['resetColumnState', (_f: FilteringPlugin, grid: Grid) => grid.resetColumnState()],
    ])('does not bring back a filter dropped by %s before its column arrived', async (_name, drop) => {
      const { grid, filtering } = await mount({ columnInference: 'merge' }, []);

      grid.applyColumnState(view(undefined, deptFilter));
      drop(filtering, grid);
      grid.rows = data;
      await waitUpgrade(grid);

      expect(filtering.getFilters()).toEqual([]);
      expect(names(grid)).toEqual(['Alice', 'Bob', 'Carol']);
    });
  });

  describe('while Pivot replaces the columns', () => {
    const pivotConfig = {
      rowGroupFields: ['dept'],
      columnGroupFields: ['name'],
      valueFields: [{ field: 'id', aggFunc: 'sum' as const }],
      showToolPanel: false,
    };
    const labels = (grid: Grid) => grid.rows.map((r) => (r as { __pivotLabel: string }).__pivotLabel);

    it('applies a restored source-column filter', async () => {
      const { grid } = await mount({
        columns: [...columns, { field: 'dept' }],
        plugins: [new PivotPlugin(pivotConfig)],
      });
      expect(labels(grid)).toEqual(['HR', 'IT']);

      grid.applyColumnState({ columns: [{ field: 'dept', order: 0, visible: true, filter: equals('IT') }, ...legacy] });
      await waitUpgrade(grid);

      expect(labels(grid)).toEqual(['IT']);
    });

    it.each([
      ['a pivot config change', (pivot: PivotPlugin) => pivot.refresh(), 1],
      ['disablePivot()', (pivot: PivotPlugin) => pivot.disablePivot(), 2],
    ])('applies a source-column filter restored in the same tick as %s', async (_name, change, rowCount) => {
      const pivot = new PivotPlugin(pivotConfig);
      const { grid, filtering } = await mount({ columns: [...columns, { field: 'dept' }], plugins: [pivot] });

      change(pivot);
      grid.applyColumnState({ columns: [{ field: 'dept', order: 0, visible: true, filter: equals('IT') }] });
      await waitUpgrade(grid);

      expect(filtering.getFilters().map((f) => f.field)).toEqual(['dept']);
      expect(grid.rows).toHaveLength(rowCount);
    });

    it.each([true, false])(
      'keeps a source-column filter when the live gridConfig is spread (active before: %s)',
      async (before) => {
        const { grid, filtering } = await mount({
          columns: [...columns, { field: 'dept' }],
          plugins: [new PivotPlugin(pivotConfig)],
        });
        const columnState = { columns: [{ field: 'dept', order: 0, visible: true, filter: equals('IT') }] };
        if (before) grid.applyColumnState(columnState);
        await waitUpgrade(grid);

        grid.gridConfig = { ...grid.gridConfig, columnState };
        await waitUpgrade(grid);

        expect(filtering.getFilters().map((f) => f.field)).toEqual(['dept']);
        expect(labels(grid)).toEqual(['IT']);
      },
    );

    it.each([
      ['a column of the current output', true, 'Bob|id', [['Bob|id']]],
      ['a column key that left the data', true, 'Zoe|id', []],
      ['a pivot column while pivot is off', false, 'Bob|id', []],
    ])(
      'sends a filterHandler the restored filter of %s only if that column exists',
      async (_name, active, field, sent) => {
        const filterHandler = vi.fn(async (_filters: FilterModel[]) => data);
        const { grid } = await mount(
          {
            columns: [...columns, { field: 'dept' }],
            columnState: { columns: [{ field, order: 0, visible: true, filter: equals('2') }] },
            plugins: [new PivotPlugin({ ...pivotConfig, active })],
          },
          data,
          { filterHandler },
        );
        await waitUpgrade(grid);

        expect(filterHandler.mock.calls.map(([filters]) => filters.map((f) => f.field))).toEqual(sent);
      },
    );

    it('applies a source-column filter restored before the columns are inferred', async () => {
      const { grid } = await mount({ columns: undefined, plugins: [new PivotPlugin(pivotConfig)] }, []);

      grid.applyColumnState({ columns: [{ field: 'dept', order: 0, visible: true, filter: equals('IT') }] });
      await waitUpgrade(grid);
      grid.rows = data;
      await waitUpgrade(grid);

      expect(labels(grid)).toEqual(['IT']);
    });

    it('applies a restored pivot-column filter from the initial state', async () => {
      const { grid } = await mount({
        columns: [...columns, { field: 'dept' }],
        columnState: {
          columns: [
            {
              field: 'Bob|id',
              order: 0,
              visible: true,
              filter: { type: 'number', operator: 'greaterThan', value: 1 },
            },
          ],
        },
        plugins: [new PivotPlugin(pivotConfig)],
      });

      expect(labels(grid)).toEqual(['IT']);
    });
  });
});
