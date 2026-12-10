import { describe, expect, it, vi } from 'vitest';
import { applySort, builtInSort, clearSort, defaultComparator, reapplyCoreSort, toggleSort } from './sorting';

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

  it('restores the prior sort state and rows when an async sort rejects', async () => {
    const g = makeGrid();

    applySort(g, g._columns[0], 1);
    const priorSort = { ...g._sortState };
    const priorRows = g._rows;

    let rejectSort!: (reason?: unknown) => void;
    g.effectiveConfig = {
      sortHandler: vi.fn(
        () =>
          new Promise((_resolve, reject) => {
            rejectSort = reject;
          }),
      ),
    };

    applySort(g, g._columns[0], -1);
    rejectSort(new Error('sort failed'));
    await Promise.resolve();

    expect(g._sortState).toEqual(priorSort);
    expect(g._rows).toBe(priorRows);
  });

  it('restores the prior state when a delegated async sort rejects', async () => {
    const g = makeGrid({
      _pluginManager: { _hasRowStructurePlugins: true },
    });
    const priorSort = g._sortState;
    const priorRows = g._rows;
    let rejectSort!: (reason?: unknown) => void;
    g.effectiveConfig = {
      sortHandler: vi.fn(
        () =>
          new Promise((_resolve, reject) => {
            rejectSort = reject;
          }),
      ),
    };

    applySort(g, g._columns[0], 1);
    reapplyCoreSort(g, [...priorRows]);
    rejectSort(new Error('delegated sort failed'));
    await Promise.resolve();

    expect(g._sortState).toEqual(priorSort);
    expect(g._rows).toBe(priorRows);
  });

  it('invalidates a pending async sort when the sort is cleared', async () => {
    const g = makeGrid();
    let resolveSort!: (rows: any[]) => void;
    g.effectiveConfig = {
      sortHandler: vi.fn(
        () =>
          new Promise((resolve) => {
            resolveSort = resolve;
          }),
      ),
    };

    applySort(g, g._columns[0], 1);
    clearSort(g, g._columns[0]);
    resolveSort([{ id: 1 }, { id: 2 }, { id: 3 }]);
    await Promise.resolve();

    expect(g._sortState).toBeNull();
    expect(g._rows.map((r: any) => r.id)).toEqual([3, 1, 2]);
  });

  it('does not invoke a delegated async sortHandler again while the first request is pending', () => {
    const g = makeGrid({
      _pluginManager: { _hasRowStructurePlugins: true },
    });
    const sortHandler = vi.fn(
      () =>
        new Promise((_resolve, _reject) => {
          /* intentionally pending */
        }),
    );
    g.effectiveConfig = { sortHandler };

    applySort(g, g._columns[0], 1);
    reapplyCoreSort(g, [...g._rows]);
    reapplyCoreSort(g, [...g._rows]);

    expect(sortHandler).toHaveBeenCalledOnce();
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

  it('returns 1 when second is null/undefined', () => {
    expect(defaultComparator(5, null)).toBe(1);
    expect(defaultComparator('a', undefined)).toBe(1);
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
});
