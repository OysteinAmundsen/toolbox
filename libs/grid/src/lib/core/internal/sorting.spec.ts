import { describe, expect, it, vi } from 'vitest';
import {
  applySort,
  builtInSort,
  clearSort,
  defaultComparator,
  emitPendingSortChange,
  reapplyCoreSort,
  toggleSort,
} from './sorting';
import { invalidateAccessorCache } from './value-accessor';

// Mock renderHeader to avoid import resolution issues in tests
vi.mock('./header', () => ({
  renderHeader: vi.fn(),
}));

/**
 * Creates a minimal InternalGrid mock for sorting tests.
 */
function makeGrid(opts: Partial<any> = {}) {
  const host = document.createElement('div');
  host.innerHTML = '<div class="header-row"></div><div class="rows"></div>';
  const events: any[] = [];
  const grid: any = {
    _rows: opts.rows || [
      { id: 3, name: 'Charlie', value: 30 },
      { id: 1, name: 'Alice', value: 10 },
      { id: 2, name: 'Bob', value: 20 },
    ],
    _columns: opts.columns || [
      { field: 'id', sortable: true },
      { field: 'name', sortable: true },
      { field: 'value', sortable: true },
    ],
    get _visibleColumns() {
      return this._columns.filter((c: any) => !c.hidden);
    },
    _sortContextKey() {
      return [this.sourceRows, this.__rowModelInputRevision ?? 0, this._pluginManager, this.effectiveConfig];
    },
    _sortColumnKey() {
      return this._columns.flatMap((column: any) => Object.entries(column).flat());
    },
    _headerRowEl: host.querySelector('.header-row') as HTMLElement,
    _bodyEl: host.querySelector('.rows') as HTMLElement,
    _rowPool: [],
    _sortState: opts._sortState || null,
    __rowRenderEpoch: 0,
    _pluginManager: opts._pluginManager || undefined,
    query: () => [],
    findHeaderRow: function () {
      return this._headerRowEl;
    },
    _resizeController: {
      start: () => {
        /* empty */
      },
    },
    dispatchEvent: (ev: any) => events.push(ev),
    sort(field: string | null) {
      if (field === null && this._sortState) {
        const col = this._columns.find((c: any) => c.field === this._sortState.field);
        if (col) clearSort(this, col);
      }
    },
    _dispatchHeaderClick: () => false as boolean,
    refreshVirtualWindow: () => {
      /* empty */
    },
    _schedulerRenderHeader: () => {
      /* header render is mocked via vi.mock('./header') above */
    },
    requestStateChange: () => {
      /* empty */
    },
    _requestSchedulerPhase:
      opts._requestSchedulerPhase ||
      (() => {
        /* noop */
      }),
    // Stand-in for #rebuildRowModel with no sort and no plugins: the source passes through.
    _schedulerProcessRows: vi.fn(function (this: any) {
      this._rows = this.sourceRows;
    }),
    __events: events,
  };
  grid.sourceRows = grid._rows;
  return grid;
}

describe('clearSort', () => {
  it('rebuilds the unsorted row model and emits direction 0 for the given column', () => {
    const g = makeGrid();
    applySort(g, g._columns[1], 1);
    clearSort(g, { field: 'name' });

    expect(g._sortState).toBeNull();
    expect(g._schedulerProcessRows).toHaveBeenCalledOnce();
    expect(g._rows.map((r: any) => r.id)).toEqual([3, 1, 2]);
    expect(g.__events.at(-1).detail).toEqual({ field: 'name', direction: 0 });
  });
});

describe('toggleSort', () => {
  it('sets ascending sort on first toggle', () => {
    const g = makeGrid();
    const col = g._columns[0];
    toggleSort(g, col);
    expect(g._sortState).toEqual({ field: 'id', direction: 1 });
  });

  it('cycles to descending on second toggle', () => {
    const g = makeGrid();
    const col = g._columns[0];
    toggleSort(g, col);
    toggleSort(g, col);
    expect(g._sortState).toEqual({ field: 'id', direction: -1 });
  });

  it('clears sort on third toggle', () => {
    const g = makeGrid();
    const col = g._columns[0];
    toggleSort(g, col);
    toggleSort(g, col);
    toggleSort(g, col);
    expect(g._sortState).toBeNull();
  });

  it('restores original order when sort cleared', () => {
    const g = makeGrid();
    const originalIds = g._rows.map((r: any) => r.id);
    const col = g._columns[0];
    toggleSort(g, col);
    toggleSort(g, col);
    toggleSort(g, col);
    expect(g._rows.map((r: any) => r.id)).toEqual(originalIds);
  });

  it('emits sort-change event with direction 0 when cleared', () => {
    const g = makeGrid();
    const col = g._columns[0];
    toggleSort(g, col);
    toggleSort(g, col);
    toggleSort(g, col);
    const lastEvent = g.__events[g.__events.length - 1];
    expect(lastEvent.type).toBe('sort-change');
    expect(lastEvent.detail).toEqual({ field: 'id', direction: 0 });
  });

  it('switching column resets to ascending', () => {
    const g = makeGrid();
    toggleSort(g, g._columns[0]); // id asc
    toggleSort(g, g._columns[1]); // name asc (new column)
    expect(g._sortState).toEqual({ field: 'name', direction: 1 });
  });

  it('increments __rowRenderEpoch on clear', () => {
    const g = makeGrid();
    const col = g._columns[0];
    toggleSort(g, col);
    toggleSort(g, col);
    const epochBefore = g.__rowRenderEpoch;
    toggleSort(g, col);
    expect(g.__rowRenderEpoch).toBeGreaterThan(epochBefore);
  });
});

describe('applySort', () => {
  it('does not capture async rollback snapshots for the synchronous built-in sort', () => {
    const g = makeGrid();
    const contextKey = vi.spyOn(g, '_sortContextKey');
    const columnKey = vi.spyOn(g, '_sortColumnKey');

    applySort(g, g._columns[0], 1);

    expect(contextKey).not.toHaveBeenCalled();
    expect(columnKey).not.toHaveBeenCalled();
  });

  it('preserves sparse view entries when reconstructing source order', () => {
    const first = { value: 1 };
    const second = { value: 1 };
    const source = new Array<typeof first | undefined>(3);
    source[0] = first;
    source[2] = second;
    const g = makeGrid({
      rows: source.slice(),
      columns: [{ field: 'value' }],
      _sortState: { field: 'other', direction: 1 },
    });
    g.sourceRows = source;

    applySort(g, g._columns[0], 1);
    expect(g._rows).toEqual([first, second, undefined]);
  });

  it('preserves repeated and non-source rows without restoring excluded rows on a field switch', () => {
    const repeated = { id: 'repeated', value: 1 };
    const included = { id: 'included', value: 1 };
    const excluded = { id: 'excluded', value: 1 };
    const extra = { id: 'extra', value: 1 };
    const g = makeGrid({
      rows: [included, extra, repeated, repeated],
      columns: [{ field: 'value' }],
      _sortState: { field: 'id', direction: 1 },
    });
    g.sourceRows = [repeated, excluded, included, repeated];

    applySort(g, g._columns[0], 1);
    expect(g._rows).toEqual([repeated, included, repeated, extra]);
  });

  it('sorts rows ascending by field', () => {
    const g = makeGrid();
    applySort(g, g._columns[0], 1);
    const ids = g._rows.map((r: any) => r.id);
    expect(ids).toEqual([1, 2, 3]);
  });

  it('sorts rows descending by field', () => {
    const g = makeGrid();
    applySort(g, g._columns[0], -1);
    const ids = g._rows.map((r: any) => r.id);
    expect(ids).toEqual([3, 2, 1]);
  });

  it('sorts string fields correctly', () => {
    const g = makeGrid();
    applySort(g, g._columns[1], 1);
    const names = g._rows.map((r: any) => r.name);
    expect(names).toEqual(['Alice', 'Bob', 'Charlie']);
  });

  it('uses custom sortComparator when provided', () => {
    const g = makeGrid({
      columns: [
        {
          field: 'name',
          sortable: true,
          sortComparator: (a: string, b: string) => b.localeCompare(a), // reverse alphabetical
        },
      ],
    });
    applySort(g, g._columns[0], 1);
    const names = g._rows.map((r: any) => r.name);
    expect(names).toEqual(['Charlie', 'Bob', 'Alice']);
  });

  it('handles null values in sort', () => {
    const g = makeGrid({
      rows: [
        { id: 1, value: 10 },
        { id: 2, value: null },
        { id: 3, value: 5 },
      ],
      columns: [{ field: 'value', sortable: true }],
    });
    applySort(g, g._columns[0], 1);
    // nulls should sort to top
    const values = g._rows.map((r: any) => r.value);
    expect(values[0]).toBeNull();
  });

  it('sorts NaN and Invalid Date values as blank values', () => {
    const numeric = makeGrid({
      rows: [
        { id: 1, value: 5 },
        { id: 2, value: Number.NaN },
        { id: 3, value: 0 },
        { id: 4, value: 2 },
      ],
      columns: [{ field: 'value', sortable: true }],
    });
    applySort(numeric, numeric._columns[0], 1);
    expect(Number.isNaN(numeric._rows[0].value)).toBe(true);
    expect(numeric._rows.map((r: any) => r.value).slice(1)).toEqual([0, 2, 5]);

    const dates = makeGrid({
      rows: [
        { id: 1, value: new Date('2024-03-01') },
        { id: 2, value: new Date('invalid') },
        { id: 3, value: new Date('2023-12-01') },
      ],
      columns: [{ field: 'value', sortable: true }],
    });
    applySort(dates, dates._columns[0], 1);
    expect(dates._rows.map((r: any) => r.value.getTime())).toEqual([
      Number.NaN,
      1701388800000,
      1709251200000,
    ]);
  });

  it('fully sorts mixed number and string values', () => {
    const g = makeGrid({
      rows: [
        { id: 1, value: 10 },
        { id: 2, value: 'n/a' },
        { id: 3, value: 2 },
        { id: 4, value: 7 },
        { id: 5, value: 'n/a' },
        { id: 6, value: 1 },
        { id: 7, value: 5 },
      ],
      columns: [{ field: 'value', sortable: true }],
    });
    applySort(g, g._columns[0], 1);
    expect(g._rows.map((r: any) => r.value)).toEqual([1, 2, 5, 7, 10, 'n/a', 'n/a']);

    applySort(g, g._columns[0], -1);
    expect(g._rows.map((r: any) => r.value)).toEqual(['n/a', 'n/a', 10, 7, 5, 2, 1]);
  });

  it('orders booleans and bigints consistently in plain and accessor paths', () => {
    const plain = makeGrid({
      rows: [
        { id: 1, value: false },
        { id: 2, value: 2n },
        { id: 3, value: 10 },
        { id: 4, value: true },
        { id: 5, value: 1 },
      ],
      columns: [{ field: 'value', sortable: true }],
    });
    applySort(plain, plain._columns[0], 1);
    expect(plain._rows.map((r: any) => r.value)).toEqual([false, true, 1, 2n, 10]);
    applySort(plain, plain._columns[0], -1);
    expect(plain._rows.map((r: any) => r.value)).toEqual([10, 2n, true, 1, false]);

    const accessorCols = [
      {
        field: 'computed',
        valueAccessor: ({ row }: { row: { value: unknown } }) => row.value,
      },
    ];
    const accessor = builtInSort(
      [{ value: false }, { value: 2n }, { value: 10 }, { value: true }, { value: 1 }],
      { field: 'computed', direction: 1 },
      accessorCols as any,
    );
    expect(accessor.map((r) => r.value)).toEqual([false, true, 1, 2n, 10]);
  });

  it('sorts blank and mixed values consistently through dotted fields', () => {
    const rows = [
      { id: 1, nested: { value: Number.NaN } },
      { id: 2, nested: { value: null } },
      { id: 3, nested: { value: 5 } },
      { id: 4, nested: { value: 'n/a' } },
      { id: 5, nested: { value: 0 } },
    ];
    const cols = [{ field: 'nested.value' }] as any;

    const ascending = builtInSort(rows, { field: 'nested.value', direction: 1 }, cols);
    expect(ascending.map((r) => r.id)).toEqual([1, 2, 5, 3, 4]);

    const descending = builtInSort(rows, { field: 'nested.value', direction: -1 }, cols);
    expect(descending.map((r) => r.id)).toEqual([4, 3, 5, 1, 2]);
  });

  it('sorts invalid and valid dates consistently through accessors', () => {
    const rows = [
      { id: 1, value: new Date('2024-03-01') },
      { id: 2, value: new Date('invalid') },
      { id: 3, value: new Date('2023-12-01') },
      { id: 4, value: null },
    ];
    const cols = [
      {
        field: 'computed',
        valueAccessor: ({ row }: { row: { value: unknown } }) => row.value,
      },
    ] as any;

    const ascending = builtInSort(rows, { field: 'computed', direction: 1 }, cols);
    expect(ascending.map((r) => r.id)).toEqual([2, 4, 3, 1]);

    const descending = builtInSort(rows, { field: 'computed', direction: -1 }, cols);
    expect(descending.map((r) => r.id)).toEqual([1, 3, 2, 4]);
  });

  it('emits sort-change event', () => {
    const g = makeGrid();
    applySort(g, g._columns[0], 1);
    const event = g.__events.find((e: any) => e.type === 'sort-change');
    expect(event).toBeTruthy();
    expect(event.detail).toEqual({ field: 'id', direction: 1 });
  });

  it('increments __rowRenderEpoch', () => {
    const g = makeGrid();
    const epochBefore = g.__rowRenderEpoch;
    applySort(g, g._columns[0], 1);
    expect(g.__rowRenderEpoch).toBeGreaterThan(epochBefore);
  });

  it('invalidates row pool epochs', () => {
    const g = makeGrid();
    const row1 = document.createElement('div') as any;
    row1.__epoch = 5;
    g._rowPool = [row1];
    applySort(g, g._columns[0], 1);
    expect(row1.__epoch).toBe(-1);
  });

  it('sets sortState correctly', () => {
    const g = makeGrid();
    applySort(g, g._columns[1], -1);
    expect(g._sortState).toEqual({ field: 'name', direction: -1 });
  });

  it('uses custom sortHandler from effectiveConfig', () => {
    const customHandler = vi.fn((rows, _sortState) => {
      // Custom: sort by name length instead of value
      return [...rows].sort((a, b) => a.name.length - b.name.length);
    });

    const g = makeGrid();
    g.effectiveConfig = { sortHandler: customHandler };

    applySort(g, g._columns[0], 1);

    expect(customHandler).toHaveBeenCalledWith(expect.any(Array), { field: 'id', direction: 1 }, expect.any(Array));
    // Custom handler sorted by name length: Bob (3), Alice (5), Charlie (7)
    expect(g._rows.map((r: any) => r.name)).toEqual(['Bob', 'Alice', 'Charlie']);
  });

  it('supports async sortHandler', async () => {
    const asyncHandler = vi.fn(async (rows, _sortState) => {
      // Simulate server delay
      await new Promise((r) => setTimeout(r, 10));
      return [...rows].sort((a, b) => a.id - b.id);
    });

    const g = makeGrid();
    g.effectiveConfig = { sortHandler: asyncHandler };

    applySort(g, g._columns[0], 1);

    // Wait for async handler to complete
    await new Promise((r) => setTimeout(r, 20));

    expect(asyncHandler).toHaveBeenCalled();
    expect(g._rows.map((r: any) => r.id)).toEqual([1, 2, 3]);
  });

  it.each(['during handler invocation', 'while the request is pending'])(
    'restarts an async sort after accessor invalidation %s',
    async (timing) => {
      let resolveSort!: (rows: any[]) => void;
      const requestPhase = vi.fn();
      const g = makeGrid({ _requestSchedulerPhase: requestPhase });
      const source = g.sourceRows as Array<{ id: number; value: number }>;
      const invalidate = () => {
        source[0].value = 0;
        invalidateAccessorCache(source[0]);
      };
      g.effectiveConfig = {
        sortHandler: (_rows: any[]) => {
          if (timing === 'during handler invocation') invalidate();
          return new Promise((resolve) => {
            resolveSort = resolve;
          });
        },
      };

      applySort(g, g._columns[2], 1);
      if (timing === 'while the request is pending') invalidate();
      resolveSort([{ id: 1, value: 10 }]);
      await Promise.resolve();

      expect(requestPhase).toHaveBeenCalledWith(4);
      expect(g.__asyncSortPending).toBe(false);
    },
  );

  it('does not restart a pending sort when another grid invalidates its row cache', async () => {
    let resolveSort!: (rows: Array<{ id: number; name: string; value: number }>) => void;
    const requestPhase = vi.fn();
    const sortingGrid = makeGrid({ _requestSchedulerPhase: requestPhase });
    const unrelatedGrid = makeGrid();
    sortingGrid.effectiveConfig = {
      sortHandler: (_rows: Array<{ id: number; name: string; value: number }>) =>
        new Promise((resolve) => {
          resolveSort = resolve;
        }),
    };

    applySort(sortingGrid, sortingGrid._columns[0], 1);
    invalidateAccessorCache(unrelatedGrid.sourceRows[0]);
    resolveSort([...sortingGrid.sourceRows].reverse());
    await Promise.resolve();

    expect(sortingGrid._rows.map((row: { id: number }) => row.id)).toEqual([2, 1, 3]);
    expect(requestPhase).not.toHaveBeenCalled();
  });

  it.each(['sortComparator', 'valueAccessor'] as const)(
    'restarts a pending sort when its %s changes',
    async (input) => {
      let resolveSort!: (rows: Array<{ id: number; name: string; value: number }>) => void;
      const requestPhase = vi.fn();
      const g = makeGrid({ _requestSchedulerPhase: requestPhase });
      const originalRows = g._rows.slice();
      const column = g._columns[1];
      g.effectiveConfig = {
        sortHandler: () =>
          new Promise((resolve) => {
            resolveSort = resolve;
          }),
      };

      applySort(g, column, 1);
      if (input === 'sortComparator') column.sortComparator = () => 0;
      else column.valueAccessor = (row: { name: string }) => row.name;
      resolveSort([...originalRows].reverse());
      await Promise.resolve();

      expect(requestPhase).toHaveBeenCalledWith(4);
      expect(g.__asyncSortPending).toBe(false);
      expect(g._rows).toEqual(originalRows);
    },
  );

  it('ignores out-of-order async sortHandler results', async () => {
    let resolveFirst!: (rows: any[]) => void;
    let resolveLatest!: (rows: any[]) => void;
    const g = makeGrid();
    g.effectiveConfig = {
      sortHandler: (_rows: any[], state: { field: string }) =>
        new Promise((resolve) => {
          if (state.field === 'id') resolveFirst = resolve;
          else resolveLatest = resolve;
        }),
    };

    applySort(g, g._columns[0], 1);
    applySort(g, g._columns[1], -1);
    resolveLatest([{ id: 2, name: 'Bob' }, { id: 1, name: 'Alice' }]);
    await Promise.resolve();
    resolveFirst([{ id: 3, name: 'Charlie' }]);
    await Promise.resolve();

    expect(g._sortState).toEqual({ field: 'name', direction: -1 });
    expect(g._rows.map((row: any) => row.id)).toEqual([2, 1]);
  });

  it('ignores a pending async result after the core sort state changes', async () => {
    let resolveSort!: (rows: any[]) => void;
    const g = makeGrid();
    g.effectiveConfig = {
      sortHandler: () =>
        new Promise((resolve) => {
          resolveSort = resolve;
        }),
    };
    const originalRows = g._rows.slice();

    applySort(g, g._columns[0], 1);
    g._sortState = { field: 'name', direction: 1 };
    resolveSort([{ id: 1 }, { id: 2 }, { id: 3 }]);
    await Promise.resolve();

    expect(g._sortState).toEqual({ field: 'name', direction: 1 });
    expect(g._rows).toEqual(originalRows);
    expect(g.__events).toHaveLength(0);
  });

  it('restores the previous state and rows when an async sortHandler rejects', async () => {
    const g = makeGrid();
    g.effectiveConfig = { sortHandler: () => Promise.reject(new Error('sort failed')) };

    applySort(g, g._columns[0], 1);
    await Promise.resolve();

    expect(g._sortState).toBeNull();
    expect(g._rows.map((row: any) => row.id)).toEqual([3, 1, 2]);
  });

  it('emits sort-change to BOTH the DOM and the plugin event bus', () => {
    // Regression: ServerSidePlugin (and other plugins) subscribe to sort-change via
    // `this.on(...)`, which listens on the plugin event bus — not DOM events.
    // If core sort only dispatches a DOM CustomEvent, plugins never see the change
    // (e.g. ServerSide does not purge its block cache → grid appears not to sort).
    const emitPluginEvent = vi.fn();
    const g = makeGrid({ _pluginManager: { emitPluginEvent } });

    applySort(g, g._columns[1], -1);

    // DOM event still fires for external consumers
    expect(g.__events).toHaveLength(1);
    expect(g.__events[0].type).toBe('sort-change');
    expect(g.__events[0].detail).toEqual({ field: 'name', direction: -1 });

    // Plugin bus event also fires so plugins like ServerSide react
    expect(emitPluginEvent).toHaveBeenCalledWith('sort-change', { field: 'name', direction: -1 });
  });

  it('replays async rebuild results without re-running the handler or emitting sort-change', async () => {
    const handler = vi.fn((rows: any[]) => Promise.resolve([...rows].reverse()));
    const g = makeGrid({ _requestSchedulerPhase: vi.fn() });
    g._sortState = { field: 'id', direction: 1 };
    g.effectiveConfig = { sortHandler: handler };

    reapplyCoreSort(g, g.sourceRows.slice());
    await Promise.resolve();

    expect(g._requestSchedulerPhase).toHaveBeenCalledWith(4);
    expect(g._rows.map((row: any) => row.id)).toEqual([3, 1, 2]);
    expect(g.__events).toHaveLength(0);

    const replayed = reapplyCoreSort(g, g.sourceRows.slice());

    expect(replayed.map((row: any) => row.id)).toEqual([2, 1, 3]);
    expect(handler).toHaveBeenCalledOnce();
    expect(g.__events).toHaveLength(0);
  });

  it('keeps in-place async mutations out of the interim row model', async () => {
    let resolveSort!: (rows: any[]) => void;
    const handler = vi.fn((rows: any[]) => {
      rows.reverse();
      return new Promise<any[]>((resolve) => {
        resolveSort = resolve;
      });
    });
    const g = makeGrid();
    g._sortState = { field: 'id', direction: 1 };
    g.effectiveConfig = { sortHandler: handler };
    const input = g.sourceRows.slice();
    const originalOrder = input.map((row: any) => row.id);

    const interim = reapplyCoreSort(g, input);

    expect(interim.map((row: any) => row.id)).toEqual(originalOrder);
    expect(input.map((row: any) => row.id)).toEqual(originalOrder);
    resolveSort(handler.mock.calls[0][0]);
  });

  it('keeps an unchanged async pipeline request across row rebuilds', async () => {
    let resolveSort!: (rows: any[]) => void;
    const handler = vi.fn(
      (rows: any[]) =>
        new Promise<any[]>((resolve) => {
          resolveSort = () => resolve([...rows].reverse());
        }),
    );
    const g = makeGrid({ _requestSchedulerPhase: vi.fn() });
    g._sortState = { field: 'id', direction: 1 };
    g.effectiveConfig = { sortHandler: handler };

    reapplyCoreSort(g, g.sourceRows.slice());
    reapplyCoreSort(g, g.sourceRows.slice());

    expect(handler).toHaveBeenCalledOnce();
    resolveSort([]);
    await Promise.resolve();
    expect(reapplyCoreSort(g, g.sourceRows.slice()).map((row: any) => row.id)).toEqual([2, 1, 3]);
  });

  it.each(['sortComparator', 'valueAccessor'] as const)(
    'restarts an async replay when the active sort %s changes',
    async (input) => {
      let resolveSort!: (rows: any[]) => void;
      const handler = vi
        .fn()
        .mockImplementationOnce(
          (rows: any[]) =>
            new Promise<any[]>((resolve) => {
              resolveSort = () => resolve([...rows].reverse());
            }),
        )
        .mockImplementationOnce((rows: any[]) => Promise.resolve(rows));
      const g = makeGrid({ _requestSchedulerPhase: vi.fn() });
      g._sortState = { field: 'id', direction: 1 };
      g.effectiveConfig = { sortHandler: handler };

      reapplyCoreSort(g, g.sourceRows.slice());
      resolveSort([]);
      await Promise.resolve();
      g._columns = [{ ...g._columns[0], [input]: () => 0 }, ...g._columns.slice(1)];

      reapplyCoreSort(g, g.sourceRows.slice());

      expect(handler).toHaveBeenCalledTimes(2);
    },
  );

  it('clears async sort state when rebuilding without an active sort', async () => {
    let resolveSort!: (rows: any[]) => void;
    const requestPhase = vi.fn();
    const handler = vi.fn(
      () =>
        new Promise<any[]>((resolve) => {
          resolveSort = resolve;
        }),
    );
    const g = makeGrid({ _requestSchedulerPhase: requestPhase });
    g._sortState = { field: 'id', direction: 1 };
    g.effectiveConfig = { sortHandler: handler };

    reapplyCoreSort(g, g.sourceRows.slice());
    g._sortState = null;
    reapplyCoreSort(g, g.sourceRows.slice());
    resolveSort([]);
    await Promise.resolve();

    expect(g.__asyncSortPending).toBe(false);
    expect(requestPhase).not.toHaveBeenCalled();
  });

  it('does not restore an applied sort after sort is cleared', async () => {
    const handler = vi
      .fn()
      .mockResolvedValueOnce([{ id: 2 }, { id: 1 }, { id: 3 }])
      .mockRejectedValueOnce(new Error('sort failed'));
    const g = makeGrid();
    g._pluginManager = { _hasRowStructurePlugins: true };
    g.effectiveConfig = { sortHandler: handler };
    g._sortState = { field: 'id', direction: 1 };

    reapplyCoreSort(g, g.sourceRows.slice());
    await Promise.resolve();
    reapplyCoreSort(g, g.sourceRows.slice());

    g._sortState = null;
    reapplyCoreSort(g, g.sourceRows.slice());
    g._pluginManager._hasRowStructurePlugins = false;
    applySort(g, g._columns[1], 1);
    await Promise.resolve();

    expect(g._sortState).toBeNull();
  });

  it('restores a prior sort across direct and pipeline paths without replaying a filtered view', async () => {
    const sourceRows = [
      { id: 1, value: 3 },
      { id: 2, value: 1 },
      { id: 3, value: 2 },
    ];
    const inputs: Array<{ field: string; ids: number[] }> = [];
    const handler = vi.fn((rows: typeof sourceRows, state: { field: string }) => {
      inputs.push({ field: state.field, ids: rows.map((row) => row.id) });
      if (state.field === 'value') return Promise.reject(new Error('new sort failed'));
      if (state.field === 'id') {
        return Promise.resolve([...rows].sort((a, b) => a.id - b.id));
      }
      return Promise.reject(new Error('unexpected sort'));
    });
    const g = makeGrid({
      rows: sourceRows,
      columns: [{ field: 'id' }, { field: 'value' }],
      _requestSchedulerPhase: vi.fn(),
    });
    g.effectiveConfig = { sortHandler: handler };
    g._rows = [sourceRows[0], sourceRows[2]];

    applySort(g, g._columns[0], 1);
    await Promise.resolve();
    g._pluginManager = { _hasRowStructurePlugins: true };
    g._sortState = { field: 'value', direction: 1 };
    reapplyCoreSort(g, sourceRows.slice());
    await Promise.resolve();

    expect(g._sortState).toEqual({ field: 'id', direction: 1 });
    reapplyCoreSort(g, sourceRows.slice());
    expect(inputs.at(-1)).toEqual({ field: 'id', ids: [1, 2, 3] });
  });

  it('rebuilds a prior pipeline sort from source after a direct-path sort rejects', async () => {
    const requestPhase = vi.fn();
    const rows = [
      { id: 1, value: 3 },
      { id: 2, value: 1 },
      { id: 3, value: 2 },
    ];
    const handler = vi.fn((_rows: typeof rows, state: { field: string }) =>
      state.field === 'id'
        ? Promise.resolve([..._rows].sort((a, b) => a.id - b.id))
        : Promise.reject(new Error('sort failed')),
    );
    const g = makeGrid({
      rows,
      columns: [{ field: 'id' }, { field: 'value' }],
      _pluginManager: { _hasRowStructurePlugins: true },
      _requestSchedulerPhase: requestPhase,
    });
    g.effectiveConfig = { sortHandler: handler };
    g._sortState = { field: 'id', direction: 1 };
    reapplyCoreSort(g, rows.slice());
    await Promise.resolve();
    reapplyCoreSort(g, rows.slice());
    g._pluginManager._hasRowStructurePlugins = false;

    applySort(g, g._columns[1], 1);
    await Promise.resolve();

    expect(g._sortState).toEqual({ field: 'id', direction: 1 });
    expect(requestPhase).toHaveBeenCalledWith(4);
  });

  it('lets a synchronous rebuild supersede an earlier async result', async () => {
    let resolveFirst!: (rows: any[]) => void;
    const handler = vi
      .fn()
      .mockImplementationOnce((_rows: any[]) => new Promise((resolve) => (resolveFirst = resolve)))
      .mockImplementationOnce((rows: any[]) => [...rows].reverse());
    const g = makeGrid({ _requestSchedulerPhase: vi.fn() });
    g._sortState = { field: 'id', direction: 1 };
    g.effectiveConfig = { sortHandler: handler };

    reapplyCoreSort(g, g.sourceRows.slice());
    g.__rowDataRevision = 1;
    g._rows = reapplyCoreSort(g, g.sourceRows.slice());
    resolveFirst([{ id: 99 }]);
    await Promise.resolve();

    expect(g._rows.map((row: any) => row.id)).toEqual([2, 1, 3]);
    expect(g._requestSchedulerPhase).not.toHaveBeenCalled();
  });

  it('restores the last applied sort when a new sort rejects while another is pending', async () => {
    let resolveFirst!: (rows: any[]) => void;
    let rejectLatest!: (reason: Error) => void;
    const g = makeGrid();
    g.effectiveConfig = {
      sortHandler: (_rows: any[], state: { field: string }) =>
        new Promise((resolve, reject) => {
          if (state.field === 'id') resolveFirst = resolve;
          else rejectLatest = reject;
        }),
    };

    applySort(g, g._columns[0], 1);
    applySort(g, g._columns[1], -1);
    rejectLatest(new Error('sort failed'));
    await Promise.resolve();

    expect(g._sortState).toBeNull();
    expect(g._rows.map((row: any) => row.id)).toEqual([3, 1, 2]);

    resolveFirst([{ id: 99 }]);
    await Promise.resolve();
    expect(g._rows.map((row: any) => row.id)).toEqual([3, 1, 2]);
  });

  it('does not restore rows from a replaced source when the new rebuild rejects', async () => {
    let resolveFirst!: (rows: any[]) => void;
    let rejectLatest!: (reason: Error) => void;
    const g = makeGrid({ _requestSchedulerPhase: vi.fn() });
    g._requestSchedulerPhase = vi.fn(() => g._schedulerProcessRows());
    const rowsB = [{ id: 8 }, { id: 7 }];
    g._sortState = { field: 'id', direction: 1 };
    g.effectiveConfig = {
      sortHandler: (rows: any[]) =>
        new Promise((resolve, reject) => {
          if (rows[0]?.id === 8) rejectLatest = reject;
          else resolveFirst = resolve;
        }),
    };

    reapplyCoreSort(g, g.sourceRows.slice());
    resolveFirst([{ id: 1 }, { id: 2 }, { id: 3 }]);
    await Promise.resolve();
    g._rows = reapplyCoreSort(g, g.sourceRows.slice());
    expect(g._rows.map((row: any) => row.id)).toEqual([1, 2, 3]);

    g.sourceRows = rowsB;
    reapplyCoreSort(g, rowsB.slice());
    rejectLatest(new Error('sort failed'));
    await Promise.resolve();

    expect(g._sortState).toBeNull();
    expect(g._requestSchedulerPhase).toHaveBeenCalledWith(4);
    expect(g._rows.map((row: any) => row.id)).toEqual([8, 7]);
  });
});

describe('defaultComparator', () => {
  it('returns 0 for equal values', () => {
    expect(defaultComparator(5, 5)).toBe(0);
    expect(defaultComparator('a', 'a')).toBe(0);
  });

  it('returns 0 for both null/undefined', () => {
    expect(defaultComparator(null, null)).toBe(0);
    expect(defaultComparator(undefined, undefined)).toBe(0);
    expect(defaultComparator(null, undefined)).toBe(0);
  });

  it('pushes null/undefined to top (returns -1)', () => {
    expect(defaultComparator(null, 5)).toBe(-1);
    expect(defaultComparator(undefined, 'a')).toBe(-1);
  });

  it('treats NaN and invalid dates as blank values', () => {
    expect(defaultComparator(Number.NaN, 5)).toBe(-1);
    expect(defaultComparator(new Date('invalid'), 'value')).toBe(-1);
    expect(defaultComparator(Number.NaN, Number.NaN)).toBe(0);
    expect(defaultComparator(Number.NaN, null)).toBe(0);
    expect(defaultComparator(undefined, new Date('invalid'))).toBe(0);
  });

  it('orders numbers before strings', () => {
    expect(defaultComparator(10, 'n/a')).toBe(-1);
    expect(defaultComparator('n/a', 10)).toBe(1);
    expect(defaultComparator(false, 1)).toBe(-1);
    expect(defaultComparator(2n, 10)).toBe(-1);
    expect(defaultComparator(false, 'n/a')).toBe(-1);
  });

  it('returns 1 when second is null/undefined', () => {
    expect(defaultComparator(5, null)).toBe(1);
    expect(defaultComparator('a', undefined)).toBe(1);
  });

  it('compares numbers correctly', () => {
    expect(defaultComparator(1, 2)).toBe(-1);
    expect(defaultComparator(3, 2)).toBe(1);
  });

  it('compares strings correctly', () => {
    expect(defaultComparator('a', 'b')).toBe(-1);
    expect(defaultComparator('z', 'a')).toBe(1);
  });
});

describe('builtInSort', () => {
  const rows = [
    { id: 3, name: 'Charlie' },
    { id: 1, name: 'Alice' },
    { id: 2, name: 'Bob' },
  ];

  const columns = [
    { field: 'id', sortable: true },
    { field: 'name', sortable: true },
  ];

  it('sorts ascending by field', () => {
    const result = builtInSort(rows, { field: 'id', direction: 1 }, columns as any);
    expect(result.map((r) => r.id)).toEqual([1, 2, 3]);
  });

  it('sorts descending by field', () => {
    const result = builtInSort(rows, { field: 'id', direction: -1 }, columns as any);
    expect(result.map((r) => r.id)).toEqual([3, 2, 1]);
  });

  it('uses column sortComparator when provided', () => {
    const columnsWithComparator = [
      {
        field: 'name',
        sortable: true,
        sortComparator: (a: string, b: string) => b.localeCompare(a), // reverse
      },
    ];
    const result = builtInSort(rows, { field: 'name', direction: 1 }, columnsWithComparator as any);
    expect(result.map((r) => r.name)).toEqual(['Charlie', 'Bob', 'Alice']);
  });

  it('does not mutate original array', () => {
    const original = [...rows];
    builtInSort(rows, { field: 'id', direction: 1 }, columns as any);
    expect(rows.map((r) => r.id)).toEqual(original.map((r) => r.id));
  });

  it('uses valueAccessor when no field-level value exists', () => {
    const data = [
      { first: 'Ada', last: 'Lovelace' },
      { first: 'Grace', last: 'Hopper' },
      { first: 'Margaret', last: 'Hamilton' },
    ];
    const cols = [
      {
        field: 'fullName',
        sortable: true,
        valueAccessor: ({ row }: { row: { first: string; last: string } }) => `${row.last}, ${row.first}`,
      },
    ];
    const result = builtInSort(data, { field: 'fullName', direction: 1 }, cols as any);
    expect(result.map((r) => r.last)).toEqual(['Hamilton', 'Hopper', 'Lovelace']);
  });

  it('sortComparator overrides valueAccessor', () => {
    const data = [
      { first: 'Ada', last: 'Lovelace' },
      { first: 'Grace', last: 'Hopper' },
    ];
    const cols = [
      {
        field: 'fullName',
        sortable: true,
        valueAccessor: ({ row }: { row: { first: string; last: string } }) => row.last,
        // Comparator receives raw values from field; we feed it row.first via custom signature.
        sortComparator: (a: unknown, b: unknown, rowA: { first: string }, rowB: { first: string }) =>
          rowA.first.localeCompare(rowB.first),
      },
    ];
    const result = builtInSort(data, { field: 'fullName', direction: 1 }, cols as any);
    expect(result.map((r) => r.first)).toEqual(['Ada', 'Grace']);
  });

  // Issue #231 — placeholder rows from ServerSidePlugin (sortMode: 'local') must
  // remain at the end of the sorted array regardless of direction.
  describe('placeholder pin (issue #231)', () => {
    const cols = [{ field: 'name' }] as any;

    it('pins __loading rows to the end on ascending sort', () => {
      const rows = [{ name: 'Alice' }, { __loading: true, __index: 1 }, { name: 'Charlie' }, { name: 'Bob' }];
      const result = builtInSort(rows, { field: 'name', direction: 1 }, cols);
      expect(result.map((r: any) => r.name ?? '__loading')).toEqual(['Alice', 'Bob', 'Charlie', '__loading']);
    });

    it('pins __loading rows to the end on descending sort', () => {
      const rows = [{ name: 'Alice' }, { __loading: true, __index: 1 }, { name: 'Charlie' }, { name: 'Bob' }];
      const result = builtInSort(rows, { field: 'name', direction: -1 }, cols);
      expect(result.map((r: any) => r.name ?? '__loading')).toEqual(['Charlie', 'Bob', 'Alice', '__loading']);
    });

    it('pins __loading rows to the end with valueAccessor path', () => {
      const accessorCols = [{ field: 'computed', valueAccessor: ({ row }: any) => row.value * 10 }] as any;
      const rows = [{ value: 3 }, { __loading: true, __index: 1 }, { value: 1 }, { value: 2 }];
      const result = builtInSort(rows, { field: 'computed', direction: 1 }, accessorCols);
      expect(result.map((r: any) => (r.__loading ? '__loading' : r.value))).toEqual([1, 2, 3, '__loading']);
    });

    it('does NOT auto-pin when a custom column sortComparator is configured', () => {
      // Custom comparator owns placeholder handling — verify the placeholder row
      // is reachable from the comparator (framework does not pre-filter it).
      const seenRows: any[] = [];
      const customCols = [
        {
          field: 'value',
          sortComparator: (_a: unknown, _b: unknown, rA: any, rB: any) => {
            seenRows.push(rA, rB);
            const av = (rA as any)?.__loading ? Infinity : (rA as any).value;
            const bv = (rB as any)?.__loading ? Infinity : (rB as any).value;
            return av - bv;
          },
        },
      ] as any;
      const rows = [{ value: 2 }, { __loading: true, __index: 99 }, { value: 1 }];
      const result = builtInSort(rows, { field: 'value', direction: 1 }, customCols);
      expect(result.map((r: any) => (r.__loading ? '__loading' : r.value))).toEqual([1, 2, '__loading']);
      expect(seenRows.some((r) => r?.__loading === true)).toBe(true);
    });

    // #508: a consumer valueAccessor must never receive a placeholder — on every sort path.
    it('never calls valueAccessor for placeholders on the extracted-keys path', () => {
      const accessor = vi.fn(({ row }: any) => row.customer.name);
      const accessorCols = [{ field: 'customer', valueAccessor: accessor }] as any;
      const rows = [{ customer: { name: 'B' } }, { __loading: true, __index: 1 }, { customer: { name: 'A' } }];
      const result = builtInSort(rows, { field: 'customer', direction: -1 }, accessorCols);
      expect(result.map((r: any) => r.customer?.name ?? '__loading')).toEqual(['B', 'A', '__loading']);
      expect(accessor.mock.calls.some(([ctx]) => ctx.row.__loading)).toBe(false);
    });

    it('custom comparator still receives placeholder rows, with an undefined value instead of an accessor call', () => {
      const accessor = vi.fn(({ row }: any) => row.customer.name);
      const seen: Array<[unknown, any]> = [];
      const customCols = [
        {
          field: 'customer',
          valueAccessor: accessor,
          sortComparator: (a: unknown, b: unknown, rA: any, rB: any) => {
            seen.push([a, rA], [b, rB]);
            if (rA.__loading !== rB.__loading) return rA.__loading ? 1 : -1;
            return String(a).localeCompare(String(b));
          },
        },
      ] as any;
      const rows = [{ customer: { name: 'B' } }, { __loading: true, __index: 1 }, { customer: { name: 'A' } }];
      const result = builtInSort(rows, { field: 'customer', direction: 1 }, customCols);
      expect(result.map((r: any) => r.customer?.name ?? '__loading')).toEqual(['A', 'B', '__loading']);
      expect(accessor.mock.calls.some(([ctx]) => ctx.row.__loading)).toBe(false);
      const placeholderPairs = seen.filter(([, row]) => row.__loading);
      expect(placeholderPairs.length).toBeGreaterThan(0);
      expect(placeholderPairs.every(([value]) => value === undefined)).toBe(true);
    });
  });
});

describe('reapplyCoreSort', () => {
  it('returns rows unchanged when no sort state is active', () => {
    const g = makeGrid({ _sortState: null });
    const input = [{ id: 3 }, { id: 1 }, { id: 2 }];
    const result = reapplyCoreSort(g, input);
    expect(result).toBe(input); // same reference — no work done
  });

  it('re-sorts rows when a core sort state is active', () => {
    const g = makeGrid({
      _sortState: { field: 'id', direction: 1 },
    });
    const input = [
      { id: 3, name: 'C', value: 30 },
      { id: 1, name: 'A', value: 10 },
      { id: 2, name: 'B', value: 20 },
    ];
    const result = reapplyCoreSort(g, input);
    expect(result.map((r: any) => r.id)).toEqual([1, 2, 3]);
  });
});

describe('sorting with row-structure plugins (grouping/tree/pivot)', () => {
  function makeGridWithRowStructurePlugins() {
    const schedulerSpy = vi.fn();
    return makeGrid({
      _pluginManager: { _hasRowStructurePlugins: true },
      _requestSchedulerPhase: schedulerSpy,
    });
  }

  describe('applySort', () => {
    it('delegates to render scheduler when row-structure plugins are active', () => {
      const g = makeGridWithRowStructurePlugins();
      applySort(g, g._columns[0], 1);

      expect(g._requestSchedulerPhase).toHaveBeenCalledWith(4);
    });

    it('sets _sortState before delegating to scheduler', () => {
      const g = makeGridWithRowStructurePlugins();
      applySort(g, g._columns[1], -1);

      expect(g._sortState).toEqual({ field: 'name', direction: -1 });
    });

    it('emits sort-change event when delegating to scheduler', () => {
      const g = makeGridWithRowStructurePlugins();
      applySort(g, g._columns[0], 1);

      const event = g.__events.find((e: any) => e.type === 'sort-change');
      expect(event).toBeTruthy();
      expect(event.detail).toEqual({ field: 'id', direction: 1 });
    });

    it('does NOT mutate _rows directly when row-structure plugins are active', () => {
      const g = makeGridWithRowStructurePlugins();
      const rowsBefore = [...g._rows];
      applySort(g, g._columns[0], 1);

      // _rows should be untouched — the scheduler will handle rebuilding via #rebuildRowModel
      expect(g._rows.map((r: any) => r.id)).toEqual(rowsBefore.map((r: any) => r.id));
    });

    it('sorts _rows directly when no row-structure plugins are active', () => {
      const g = makeGrid(); // no _pluginManager
      applySort(g, g._columns[0], 1);

      expect(g._rows.map((r: any) => r.id)).toEqual([1, 2, 3]);
    });

    it('sorts _rows directly when only filtering plugins are active (no row-structure)', () => {
      const g = makeGrid({
        _pluginManager: { _hasRowStructurePlugins: false },
      });
      applySort(g, g._columns[0], 1);

      // Filtering doesn't inject synthetic rows — fast path is safe
      expect(g._rows.map((r: any) => r.id)).toEqual([1, 2, 3]);
    });
  });

  describe('toggleSort', () => {
    it('delegates sort-clear to scheduler when row-structure plugins are active', () => {
      const g = makeGridWithRowStructurePlugins();
      const col = g._columns[0];
      toggleSort(g, col); // asc
      toggleSort(g, col); // desc
      toggleSort(g, col); // clear

      expect(g._sortState).toBeNull();
      expect(g._requestSchedulerPhase).toHaveBeenCalledWith(4);
    });

    it('emits sort-change with direction 0 on scheduler-delegated clear', () => {
      const g = makeGridWithRowStructurePlugins();
      const col = g._columns[0];
      toggleSort(g, col);
      toggleSort(g, col);
      toggleSort(g, col);

      const lastEvent = g.__events[g.__events.length - 1];
      expect(lastEvent.type).toBe('sort-change');
      expect(lastEvent.detail).toEqual({ field: 'id', direction: 0 });
    });

    it('delegates the clear to the scheduler with row-structure plugins', () => {
      const g = makeGridWithRowStructurePlugins();
      const col = g._columns[0];
      toggleSort(g, col); // asc
      toggleSort(g, col); // desc
      toggleSort(g, col); // clear — should NOT rebuild synchronously

      // The scheduler handles it via #rebuildRowModel.
      expect(g._schedulerProcessRows).not.toHaveBeenCalled();
      expect(g._requestSchedulerPhase).toHaveBeenCalledWith(4);
    });
  });

  describe('_pluginManager._hasRowStructurePlugins detection', () => {
    it('treats undefined _pluginManager as no row-structure plugins', () => {
      const g = makeGrid(); // _pluginManager is undefined
      applySort(g, g._columns[0], 1);

      // Should take fast path (direct sort)
      expect(g._rows.map((r: any) => r.id)).toEqual([1, 2, 3]);
    });

    it('treats _hasRowStructurePlugins=false as no row-structure plugins', () => {
      const g = makeGrid({
        _pluginManager: { _hasRowStructurePlugins: false },
      });
      applySort(g, g._columns[0], 1);

      // Should take fast path
      expect(g._rows.map((r: any) => r.id)).toEqual([1, 2, 3]);
    });
  });

  describe('async sort request generations', () => {
    it('restarts a pending sort when sort-relevant column metadata changes', async () => {
      let resolveSort!: (rows: any[]) => void;
      const requestPhase = vi.fn();
      const g = makeGrid({ _requestSchedulerPhase: requestPhase });
      const column = g._columns[0];
      column.meta = { serverField: 'old-id' };
      g._sortColumnKey = () => g._columns.map((item: any) => JSON.stringify(item.meta ?? {}));
      const originalRows = g._rows.slice();
      g.effectiveConfig = {
        sortHandler: () =>
          new Promise((resolve) => {
            resolveSort = resolve;
          }),
      };

      applySort(g, column, 1);
      column.meta.serverField = 'new-id';
      resolveSort([...originalRows].reverse());
      await Promise.resolve();

      expect(requestPhase).toHaveBeenCalledWith(4);
      expect(g._rows).toEqual(originalRows);
    });

    it('rebuilds the prior sort when the row-model context changes during a rejected request', async () => {
      type Row = { id: number; name: string; value: number };
      const requests: Array<{ resolve: (rows: Row[]) => void; reject: (reason: Error) => void }> = [];
      const requestPhase = vi.fn();
      const g = makeGrid({ _requestSchedulerPhase: requestPhase });
      let contextRevision = 0;
      g._sortContextKey = () => [contextRevision];
      g.effectiveConfig = {
        sortHandler: (_rows: Row[]) =>
          new Promise<Row[]>((resolve, reject) => requests.push({ resolve, reject })),
      };

      applySort(g, g._columns[0], 1);
      requests[0].resolve(g.sourceRows.slice().reverse());
      await Promise.resolve();

      applySort(g, g._columns[1], 1);
      const pending = requests.at(-1);
      if (!pending) throw new Error('Second sort request was not started');
      contextRevision++;
      pending.reject(new Error('sort failed'));
      await Promise.resolve();

      expect(g._sortState).toEqual({ field: 'id', direction: 1 });
      expect(g.__asyncSortPending).toBe(true);
      expect(requestPhase).toHaveBeenCalledWith(4);
    });

    it('preserves the latest sort when sortHandler re-enters grid.sort', async () => {
      const requests: Array<{ field: string; resolve: (rows: any[]) => void }> = [];
      const g = makeGrid();
      g.effectiveConfig = {
        sortHandler: (_rows: any[], state: { field: string }) =>
          new Promise((resolve) => {
            requests.push({ field: state.field, resolve });
            if (state.field === 'id') applySort(g, g._columns[1], 1);
          }),
      };

      applySort(g, g._columns[0], 1);
      expect(requests.map(({ field }) => field)).toEqual(['id', 'name']);
      requests.find(({ field }) => field === 'name')?.resolve([
        { id: 1, name: 'Alice' },
        { id: 2, name: 'Bob' },
        { id: 3, name: 'Charlie' },
      ]);
      await Promise.resolve();
      requests.find(({ field }) => field === 'id')?.resolve([
        { id: 1, name: 'Charlie' },
        { id: 2, name: 'Bob' },
        { id: 3, name: 'Alice' },
      ]);
      await Promise.resolve();

      expect(g._sortState).toEqual({ field: 'name', direction: 1 });
      expect(g._rows.map((row: any) => row.name)).toEqual(['Alice', 'Bob', 'Charlie']);
    });

    it('does not overwrite a nested synchronous sort result', () => {
      type Row = { id: number; name: string; value: number };
      const g = makeGrid();
      g.effectiveConfig = {
        sortHandler: (rows: Row[], state: { field: string }) => {
          if (state.field === 'id') {
            applySort(g, g._columns[1], 1);
            return rows.slice().reverse();
          }
          return rows.slice().sort((a, b) => a.name.localeCompare(b.name));
        },
      };

      applySort(g, g._columns[0], 1);

      expect(g._sortState).toEqual({ field: 'name', direction: 1 });
      expect(g._rows.map((row: Row) => row.name)).toEqual(['Alice', 'Bob', 'Charlie']);
    });

    it('reuses the last applied full-source order on unchanged pipeline rebuilds', async () => {
      const handler = vi.fn((rows: any[]) => Promise.resolve([...rows].reverse()));
      const g = makeGrid({ _requestSchedulerPhase: vi.fn() });
      g._sortState = { field: 'id', direction: 1 };
      g.effectiveConfig = { sortHandler: handler };

      reapplyCoreSort(g, g.sourceRows.slice());
      await Promise.resolve();
      const appliedRows = reapplyCoreSort(g, g.sourceRows.slice());
      const unchangedRefresh = reapplyCoreSort(g, g.sourceRows.slice());

      expect(appliedRows.map((row: any) => row.id)).toEqual([2, 1, 3]);
      expect(unchangedRefresh.map((row: any) => row.id)).toEqual([2, 1, 3]);
      expect(handler).toHaveBeenCalledOnce();
    });

    it('drops a deferred notification when the committed sort state differs', async () => {
      type Row = { id: number; name: string; value: number };
      const requests: Array<{ resolve: (rows: Row[]) => void }> = [];
      const g = makeGrid();
      g.effectiveConfig = {
        sortHandler: (_rows: Row[]) => new Promise<Row[]>((resolve) => requests.push({ resolve })),
      };

      applySort(g, g._columns[0], 1);
      g._pluginManager = { _hasRowStructurePlugins: true };
      reapplyCoreSort(g, g.sourceRows.slice());
      const request = requests.at(-1);
      if (!request) throw new Error('Pipeline sort request was not started');
      request.resolve(g.sourceRows.slice().reverse());
      await Promise.resolve();
      reapplyCoreSort(g, g.sourceRows.slice());
      g._sortState = { field: 'name', direction: -1 };
      emitPendingSortChange(g);

      expect(g.__events).toHaveLength(0);
    });
  });
});
