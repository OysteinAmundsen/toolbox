import { describe, expect, it, vi } from 'vitest';
import type { InternalGrid } from '../../core/types';
import { VirtualizationManager } from '../../core/internal/virtualization-manager';
import { validatePluginDependencies } from '../../core/internal/validate-config';
import {
  aggregateValues,
  buildPivot,
  calculateTotals,
  filterPivotRows,
  flattenPivotRows,
  getColumnTotals,
  getUniqueColumnKeys,
  groupByFields,
  pivotRowFields,
  resolveDefaultExpanded,
  sortPivotMulti,
  sortPivotRows,
} from './pivot-engine';
import { createValueKey, getPivotAggregator, validatePivotConfig } from './pivot-model';
import { PivotPlugin } from './pivot-plugin';
import type {
  PivotConfig,
  PivotConfigChangeDetail,
  PivotRow,
  PivotStateChangeDetail,
  PivotToggleDetail,
  PivotValueField,
} from './types';

describe('pivot-model', () => {
  describe('getPivotAggregator', () => {
    it('should calculate sum correctly', () => {
      const agg = getPivotAggregator('sum');
      expect(agg([1, 2, 3, 4, 5])).toBe(15);
    });

    it('should calculate avg correctly', () => {
      const agg = getPivotAggregator('avg');
      expect(agg([2, 4, 6, 8])).toBe(5);
    });

    it('should return 0 for avg of empty array', () => {
      const agg = getPivotAggregator('avg');
      expect(agg([])).toBe(0);
    });

    it('should calculate count correctly', () => {
      const agg = getPivotAggregator('count');
      expect(agg([1, 2, 3])).toBe(3);
    });

    it('should calculate min correctly', () => {
      const agg = getPivotAggregator('min');
      expect(agg([5, 2, 8, 1, 9])).toBe(1);
    });

    it('should return 0 for min of empty array', () => {
      const agg = getPivotAggregator('min');
      expect(agg([])).toBe(0);
    });

    it('should calculate max correctly', () => {
      const agg = getPivotAggregator('max');
      expect(agg([5, 2, 8, 1, 9])).toBe(9);
    });

    it('should return 0 for max of empty array', () => {
      const agg = getPivotAggregator('max');
      expect(agg([])).toBe(0);
    });

    it('should return first value', () => {
      const agg = getPivotAggregator('first');
      expect(agg([10, 20, 30])).toBe(10);
    });

    it('should return 0 for first of empty array', () => {
      const agg = getPivotAggregator('first');
      expect(agg([])).toBe(0);
    });

    it('should return last value', () => {
      const agg = getPivotAggregator('last');
      expect(agg([10, 20, 30])).toBe(30);
    });

    it('should return 0 for last of empty array', () => {
      const agg = getPivotAggregator('last');
      expect(agg([])).toBe(0);
    });

    it('should default to sum for unknown aggFunc', () => {
      const agg = getPivotAggregator('unknown');
      expect(agg([1, 2, 3])).toBe(6);
    });
  });

  describe('validatePivotConfig', () => {
    it('should return error when no row or column group fields', () => {
      const config: PivotConfig = {
        valueFields: [{ field: 'amount', aggFunc: 'sum' }],
      };
      const errors = validatePivotConfig(config);
      expect(errors).toContain('At least one row or column group field is required');
    });

    it('should return error when no value fields', () => {
      const config: PivotConfig = {
        rowGroupFields: ['category'],
      };
      const errors = validatePivotConfig(config);
      expect(errors).toContain('At least one value field is required');
    });

    it('should return multiple errors when both missing', () => {
      const config: PivotConfig = {};
      const errors = validatePivotConfig(config);
      expect(errors).toHaveLength(2);
    });

    it('should return no errors for valid config with row groups', () => {
      const config: PivotConfig = {
        rowGroupFields: ['category'],
        valueFields: [{ field: 'amount', aggFunc: 'sum' }],
      };
      const errors = validatePivotConfig(config);
      expect(errors).toHaveLength(0);
    });

    it('should return no errors for valid config with column groups', () => {
      const config: PivotConfig = {
        columnGroupFields: ['region'],
        valueFields: [{ field: 'amount', aggFunc: 'sum' }],
      };
      const errors = validatePivotConfig(config);
      expect(errors).toHaveLength(0);
    });

    it('should return no errors for valid config with both groups', () => {
      const config: PivotConfig = {
        rowGroupFields: ['category'],
        columnGroupFields: ['region'],
        valueFields: [{ field: 'amount', aggFunc: 'sum' }],
      };
      const errors = validatePivotConfig(config);
      expect(errors).toHaveLength(0);
    });
  });

  describe('createValueKey', () => {
    it('should create key from column values and field', () => {
      const key = createValueKey(['North', '2024'], 'sales');
      expect(key).toBe('North|2024|sales');
    });

    it('should handle single column value', () => {
      const key = createValueKey(['East'], 'revenue');
      expect(key).toBe('East|revenue');
    });

    it('should handle empty column values', () => {
      const key = createValueKey([], 'amount');
      expect(key).toBe('amount');
    });
  });
});

describe('pivot-engine', () => {
  describe('aggregateValues', () => {
    it('preserves built-in aggregation semantics while skipping blanks', () => {
      const rows = [
        { value: null },
        { value: 4 },
        { value: '' },
        { value: '   ' },
        { value: 2 },
        { value: Number.NaN },
        { value: 8 },
      ];
      const valueFields: PivotValueField[] = [
        { field: 'value', aggFunc: 'sum' },
        { field: 'value', aggFunc: 'avg' },
        { field: 'value', aggFunc: 'count' },
        { field: 'value', aggFunc: 'min' },
        { field: 'value', aggFunc: 'max' },
        { field: 'value', aggFunc: 'first' },
        { field: 'value', aggFunc: 'last' },
      ];

      expect(aggregateValues(rows, [], ['value'], valueFields)).toEqual({
        'value|value|sum': 14,
        'value|value|avg': 14 / 3,
        'value|value|count': 7,
        'value|value|min': 2,
        'value|value|max': 8,
        'value|value|first': 4,
        'value|value|last': 8,
      });
    });

    it('skips whitespace-only strings on the single-aggregator path (#875)', () => {
      const rows = [{ value: 5 }, { value: '   ' }, { value: 7 }];
      expect(aggregateValues(rows, [], ['value'], [{ field: 'value', aggFunc: 'min' }])).toEqual({
        'value|value': 5,
      });
    });

    it('reads a shared source field once per row for built-in aggregators', () => {
      let valueReads = 0;
      const rows = [2, 4, 8].map((value) => ({
        get value() {
          valueReads++;
          return value;
        },
      }));

      expect(
        aggregateValues(
          rows,
          [],
          ['value'],
          [
            { field: 'value', aggFunc: 'sum' },
            { field: 'value', aggFunc: 'avg' },
            { field: 'value', aggFunc: 'max' },
          ],
        ),
      ).toEqual({
        'value|value|sum': 14,
        'value|value|avg': 14 / 3,
        'value|value|max': 8,
      });
      expect(valueReads).toBe(rows.length);
    });

    it('passes the filtered numeric values to custom aggregators', () => {
      const aggregator = vi.fn((values: number[]) => values.join('').length);

      expect(
        aggregateValues(
          [{ value: 4 }, { value: null }, { value: '2' }, { value: Number.NaN }],
          [],
          ['value'],
          [{ field: 'value', aggFunc: aggregator }],
        ),
      ).toEqual({ 'value|value': 2 });
      expect(aggregator).toHaveBeenCalledWith([4, 2]);
    });
  });

  describe('getUniqueColumnKeys', () => {
    it('should return ["value"] when no column fields', () => {
      const rows = [{ a: 1 }, { a: 2 }];
      const keys = getUniqueColumnKeys(rows, []);
      expect(keys).toEqual(['value']);
    });

    it('should extract unique single-field keys', () => {
      const rows = [
        { region: 'North', value: 10 },
        { region: 'South', value: 20 },
        { region: 'North', value: 30 },
      ];
      const keys = getUniqueColumnKeys(rows, ['region']);
      expect(keys).toEqual(['North', 'South']);
    });

    it('should extract unique multi-field keys', () => {
      const rows = [
        { region: 'North', year: 2023, value: 10 },
        { region: 'North', year: 2024, value: 20 },
        { region: 'South', year: 2023, value: 30 },
      ];
      const keys = getUniqueColumnKeys(rows, ['region', 'year']);
      expect(keys).toEqual(['North|2023', 'North|2024', 'South|2023']);
    });

    it('should handle missing field values', () => {
      const rows = [
        { region: 'North', value: 10 },
        { value: 20 }, // missing region
        { region: null, value: 30 },
      ];
      const keys = getUniqueColumnKeys(rows, ['region']);
      expect(keys).toContain('North');
      expect(keys).toContain('');
    });

    it('should handle empty rows array', () => {
      const keys = getUniqueColumnKeys([], ['region']);
      expect(keys).toEqual([]);
    });
  });

  describe('groupByFields', () => {
    it('should group rows by single field', () => {
      const rows = [
        { category: 'A', value: 1 },
        { category: 'B', value: 2 },
        { category: 'A', value: 3 },
      ];
      const groups = groupByFields(rows, ['category']);
      expect(groups.size).toBe(2);
      expect(groups.get('A')).toHaveLength(2);
      expect(groups.get('B')).toHaveLength(1);
    });

    it('should group rows by multiple fields', () => {
      const rows = [
        { category: 'A', region: 'North', value: 1 },
        { category: 'A', region: 'South', value: 2 },
        { category: 'A', region: 'North', value: 3 },
      ];
      const groups = groupByFields(rows, ['category', 'region']);
      expect(groups.size).toBe(2);
      expect(groups.get('A|North')).toHaveLength(2);
      expect(groups.get('A|South')).toHaveLength(1);
    });

    it('should handle empty fields (all rows in one group)', () => {
      const rows = [{ value: 1 }, { value: 2 }, { value: 3 }];
      const groups = groupByFields(rows, []);
      expect(groups.size).toBe(1);
      expect(groups.get('')).toHaveLength(3);
    });

    it('should handle empty rows', () => {
      const groups = groupByFields([], ['category']);
      expect(groups.size).toBe(0);
    });

    it('should handle missing field values', () => {
      const rows = [
        { category: 'A', value: 1 },
        { value: 2 }, // missing category
      ];
      const groups = groupByFields(rows, ['category']);
      expect(groups.get('A')).toHaveLength(1);
      expect(groups.get('')).toHaveLength(1);
    });
  });

  describe('calculateTotals', () => {
    it('should calculate column totals', () => {
      const pivotRows: PivotRow[] = [
        {
          rowKey: 'A',
          rowLabel: 'A',
          depth: 0,
          values: { 'North|sales': 100, 'South|sales': 50 },
          isGroup: false,
        },
        {
          rowKey: 'B',
          rowLabel: 'B',
          depth: 0,
          values: { 'North|sales': 200, 'South|sales': 75 },
          isGroup: false,
        },
      ];
      const valueFields: PivotValueField[] = [{ field: 'sales', aggFunc: 'sum' }];

      const totals = calculateTotals(pivotRows, ['North', 'South'], valueFields);

      expect(totals['North|sales']).toBe(300);
      expect(totals['South|sales']).toBe(125);
    });

    it('should handle null values', () => {
      const pivotRows: PivotRow[] = [
        {
          rowKey: 'A',
          rowLabel: 'A',
          depth: 0,
          values: { 'col|amount': 100 },
          isGroup: false,
        },
        {
          rowKey: 'B',
          rowLabel: 'B',
          depth: 0,
          values: { 'col|amount': null },
          isGroup: false,
        },
      ];
      const valueFields: PivotValueField[] = [{ field: 'amount', aggFunc: 'sum' }];

      const totals = calculateTotals(pivotRows, ['col'], valueFields);

      expect(totals['col|amount']).toBe(100);
    });
  });

  describe('filterPivotRows', () => {
    const leaf = (key: string, value: number): PivotRow => ({
      rowKey: key,
      rowLabel: key,
      depth: 1,
      values: { 'k|v': value },
      isGroup: false,
    });
    const tree = (): PivotRow[] => [
      {
        rowKey: 'A',
        rowLabel: 'A',
        depth: 0,
        values: { 'k|v': 3 },
        isGroup: true,
        children: [leaf('A1', 1), leaf('A2', 2)],
      },
      { rowKey: 'B', rowLabel: 'B', depth: 0, values: { 'k|v': 9 }, isGroup: false },
    ];

    it('keeps the ancestors of a matching row and does not mutate the input', () => {
      const rows = tree();
      const result = filterPivotRows(rows, (r) => r.rowKey === 'A2');

      expect(flattenPivotRows(result).map((r) => r.rowKey)).toEqual(['A', 'A2']);
      expect(rows[0].children).toHaveLength(2);
    });

    it('keeps a matching group whose children all fail, without children', () => {
      const result = filterPivotRows(tree(), (r) => r.rowKey === 'A');
      expect(result.map((r) => r.rowKey)).toEqual(['A']);
      expect(result[0].children).toEqual([]);
    });

    it('returns the same array when every row matches', () => {
      const rows = tree();
      expect(filterPivotRows(rows, () => true)).toBe(rows);
    });

    it('exposes the label, total and value fields to the predicate', () => {
      const row: PivotRow = { ...leaf('A1', 1), total: 1 };
      expect(pivotRowFields(row)).toEqual({ __pivotLabel: 'A1', __pivotTotal: 1, 'k|v': 1 });
    });
  });

  describe('flattenPivotRows', () => {
    it('should flatten nested rows', () => {
      const rows: PivotRow[] = [
        {
          rowKey: 'A',
          rowLabel: 'A',
          depth: 0,
          values: {},
          isGroup: true,
          children: [
            {
              rowKey: 'A1',
              rowLabel: 'A1',
              depth: 1,
              values: {},
              isGroup: false,
            },
            {
              rowKey: 'A2',
              rowLabel: 'A2',
              depth: 1,
              values: {},
              isGroup: false,
            },
          ],
        },
        {
          rowKey: 'B',
          rowLabel: 'B',
          depth: 0,
          values: {},
          isGroup: false,
        },
      ];

      const flat = flattenPivotRows(rows);

      expect(flat).toHaveLength(4);
      expect(flat.map((r) => r.rowKey)).toEqual(['A', 'A1', 'A2', 'B']);
    });

    it('should handle rows without children', () => {
      const rows: PivotRow[] = [
        {
          rowKey: 'X',
          rowLabel: 'X',
          depth: 0,
          values: {},
          isGroup: false,
        },
      ];

      const flat = flattenPivotRows(rows);

      expect(flat).toHaveLength(1);
    });

    it('should handle deeply nested children', () => {
      const rows: PivotRow[] = [
        {
          rowKey: 'L1',
          rowLabel: 'L1',
          depth: 0,
          values: {},
          isGroup: true,
          children: [
            {
              rowKey: 'L2',
              rowLabel: 'L2',
              depth: 1,
              values: {},
              isGroup: true,
              children: [
                {
                  rowKey: 'L3',
                  rowLabel: 'L3',
                  depth: 2,
                  values: {},
                  isGroup: false,
                },
              ],
            },
          ],
        },
      ];

      const flat = flattenPivotRows(rows);

      expect(flat).toHaveLength(3);
      expect(flat.map((r) => r.depth)).toEqual([0, 1, 2]);
    });

    it('should handle empty array', () => {
      const flat = flattenPivotRows([]);
      expect(flat).toEqual([]);
    });
  });

  describe('buildPivot', () => {
    it('should build complete pivot result', () => {
      const rows = [
        { category: 'Electronics', region: 'North', sales: 100 },
        { category: 'Electronics', region: 'South', sales: 150 },
        { category: 'Clothing', region: 'North', sales: 80 },
        { category: 'Clothing', region: 'South', sales: 120 },
      ];

      const config: PivotConfig = {
        rowGroupFields: ['category'],
        columnGroupFields: ['region'],
        valueFields: [{ field: 'sales', aggFunc: 'sum' }],
      };

      const result = buildPivot(rows, config);

      expect(result.rows).toHaveLength(2);
      expect(result.columnKeys).toEqual(['North', 'South']);
      expect(result.rows.find((r) => r.rowKey === 'Electronics')).toBeDefined();
      expect(result.rows.find((r) => r.rowKey === 'Clothing')).toBeDefined();
    });

    it('should calculate grand total', () => {
      const rows = [
        { category: 'A', amount: 100 },
        { category: 'B', amount: 200 },
      ];

      const config: PivotConfig = {
        rowGroupFields: ['category'],
        valueFields: [{ field: 'amount', aggFunc: 'sum' }],
      };

      const result = buildPivot(rows, config);

      expect(result.grandTotal).toBe(300);
    });

    it('should handle empty data', () => {
      const config: PivotConfig = {
        rowGroupFields: ['category'],
        valueFields: [{ field: 'amount', aggFunc: 'sum' }],
      };

      const result = buildPivot([], config);

      expect(result.rows).toHaveLength(0);
      expect(result.grandTotal).toBe(0);
    });

    it('should handle multiple value fields', () => {
      const rows = [
        { category: 'A', sales: 100, profit: 20 },
        { category: 'A', sales: 150, profit: 30 },
      ];

      const config: PivotConfig = {
        rowGroupFields: ['category'],
        valueFields: [
          { field: 'sales', aggFunc: 'sum' },
          { field: 'profit', aggFunc: 'avg' },
        ],
      };

      const result = buildPivot(rows, config);

      const categoryA = result.rows.find((r) => r.rowKey === 'A');
      expect(categoryA?.values['value|sales']).toBe(250);
      expect(categoryA?.values['value|profit']).toBe(25);
    });

    it('should reaggregate source rows for grand totals with non-additive aggregators (#782)', () => {
      const rows = [
        { region: 'EU', quarter: 'Q1', price: 10 },
        { region: 'EU', quarter: 'Q1', price: 20 },
        { region: 'EU', quarter: 'Q2', price: 30 },
        { region: 'US', quarter: 'Q1', price: 100 },
        { region: 'US', quarter: 'Q2', price: 5 },
        { region: 'US', quarter: 'Q2', price: 15 },
      ];

      const result = buildPivot(rows, {
        rowGroupFields: ['region'],
        columnGroupFields: ['quarter'],
        valueFields: [{ field: 'price', aggFunc: 'avg' }],
      });

      expect(result.totals['Q1|price']).toBeCloseTo(130 / 3);
      expect(result.totals['Q2|price']).toBeCloseTo(50 / 3);
      expect(result.rows.find((row) => row.rowKey === 'EU')?.values['Q1|price']).toBe(15);
      expect(result.rows.find((row) => row.rowKey === 'EU')?.total).toBe(20);
    });

    it('should count text and blank rows rather than numeric values (#782)', () => {
      const rows = [
        { category: 'A', name: 'Alice' },
        { category: 'A', name: null },
        { category: 'B', name: 'Bob' },
        { category: 'B', name: 'Carol' },
      ];

      const result = buildPivot(rows, {
        rowGroupFields: ['category'],
        valueFields: [{ field: 'name', aggFunc: 'count' }],
      });

      expect(result.rows.find((row) => row.rowKey === 'A')?.values['value|name']).toBe(2);
      expect(result.rows.find((row) => row.rowKey === 'B')?.values['value|name']).toBe(2);
      expect(result.totals['value|name']).toBe(4);
      expect(result.grandTotal).toBe(4);
    });

    it('should keep different aggregations of the same value field distinct', () => {
      const rows = [
        { category: 'A', sales: 100 },
        { category: 'A', sales: 300 },
      ];

      const result = buildPivot(rows, {
        rowGroupFields: ['category'],
        valueFields: [
          { field: 'sales', aggFunc: 'sum' },
          { field: 'sales', aggFunc: 'avg' },
        ],
      });

      expect(result.rows[0].values).toEqual({
        'value|sales|sum': 400,
        'value|sales|avg': 200,
      });
      expect(result.totals).toEqual({
        'value|sales|sum': 400,
        'value|sales|avg': 200,
      });
    });

    it('should handle missing field values gracefully', () => {
      const rows = [
        { category: 'A', amount: 100 },
        { category: 'A' }, // missing amount
        { category: 'B', amount: 50 },
      ];

      const config: PivotConfig = {
        rowGroupFields: ['category'],
        valueFields: [{ field: 'amount', aggFunc: 'sum' }],
      };

      const result = buildPivot(rows, config);

      const categoryA = result.rows.find((r) => r.rowKey === 'A');
      expect(categoryA?.values['value|amount']).toBe(100); // NaN becomes 0
    });

    it('should work with only column group fields', () => {
      const rows = [
        { region: 'North', sales: 100 },
        { region: 'South', sales: 200 },
        { region: 'North', sales: 50 },
      ];

      const config: PivotConfig = {
        columnGroupFields: ['region'],
        valueFields: [{ field: 'sales', aggFunc: 'sum' }],
      };

      const result = buildPivot(rows, config);

      // All rows grouped into one (empty key)
      expect(result.rows).toHaveLength(1);
      expect(result.columnKeys).toEqual(['North', 'South']);
    });
  });
});

describe('PivotPlugin.getToolPanel', () => {
  it('returns tool panel definition by default', () => {
    const plugin = new PivotPlugin({});
    expect(plugin.getToolPanel()).toBeDefined();
    expect(plugin.getToolPanel()?.id).toBe('pivot');
  });

  it('returns tool panel definition when showToolPanel is true', () => {
    const plugin = new PivotPlugin({ showToolPanel: true });
    expect(plugin.getToolPanel()).toBeDefined();
    expect(plugin.getToolPanel()?.id).toBe('pivot');
  });

  it('returns undefined when showToolPanel is false', () => {
    const plugin = new PivotPlugin({ showToolPanel: false });
    expect(plugin.getToolPanel()).toBeUndefined();
  });

  it('returns correct tool panel properties', () => {
    const plugin = new PivotPlugin({});
    const panel = plugin.getToolPanel();
    expect(panel?.title).toBe('Pivot');
    expect(panel?.icon).toBe('<span data-icon="pivot"></span>');
    expect(panel?.tooltip).toBe('Configure pivot table');
    expect(panel?.order).toBe(90);
  });
});

describe('PivotPlugin shell dependency predicate', () => {
  // The `when` predicate evaluates `resolvedConfig` (defaults merged with
  // user config), not raw user config — see `BaseGridPlugin.resolvedConfig`.
  // So the default `showToolPanel: true` (from `defaultConfig`) satisfies
  // `showToolPanel === true` and the recommend-shell warning fires even when
  // the consumer never sets `showToolPanel` explicitly.
  it('warns about missing shell with default config (showToolPanel implied true)', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const plugin = new PivotPlugin();
      validatePluginDependencies(plugin, [plugin], 'grid-default');
      const warnedAboutShell = warnSpy.mock.calls.some((call) =>
        String(call.join(' ')).toLowerCase().includes('shell'),
      );
      expect(warnedAboutShell).toBe(true);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('does not warn about missing shell when showToolPanel is false', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const plugin = new PivotPlugin({ showToolPanel: false });
      validatePluginDependencies(plugin, [plugin], 'grid-no-panel');
      const warnedAboutShell = warnSpy.mock.calls.some((call) =>
        String(call.join(' ')).toLowerCase().includes('shell'),
      );
      expect(warnedAboutShell).toBe(false);
    } finally {
      warnSpy.mockRestore();
    }
  });
});

describe('PivotPlugin lifecycle and API', () => {
  function createMockGrid() {
    let renderCount = 0;
    const columns = [
      { field: 'category', header: 'Category', visible: true },
      { field: 'region', header: 'Region', visible: true },
      { field: 'sales', header: 'Sales', visible: true },
    ];
    let toolPanelOpen = false;
    const expandedSections: string[] = [];

    // Create a real DOM element that plugins can query
    const grid = document.createElement('div');
    grid.className = 'tbw-grid';

    // Add container element
    const container = document.createElement('div');
    container.className = 'tbw-grid-root';
    grid.appendChild(container);

    // Add mock properties to the real DOM element
    Object.assign(grid, {
      columns,
      rows: [],
      effectiveConfig: {},
      requestRender: () => renderCount++,
      requestColumnsRender: () => renderCount++,
      getAllColumns: () => columns,
      getRenderCount: () => renderCount,
      _hostElement: grid,
      // Shell is opt-in (#370): the pivot panel delegates to the resolved shell
      // plugin. The mock grid itself carries the tool-panel methods/getters, so
      // resolve 'shell' to the grid for these unit tests.
      getPluginByName: (name: string) => (name === 'shell' ? grid : undefined),
    });

    // Define getters for tool panel state
    Object.defineProperties(grid, {
      isToolPanelOpen: {
        get: () => toolPanelOpen,
      },
      activeToolPanel: {
        get: () => (toolPanelOpen ? 'tool-panel' : undefined),
      },
      expandedToolPanelSections: {
        get: () => expandedSections,
      },
    });

    // Add methods
    Object.assign(grid, {
      openToolPanel: () => {
        toolPanelOpen = true;
      },
      closeToolPanel: () => {
        toolPanelOpen = false;
        expandedSections.length = 0;
      },
      toggleToolPanel: () => {
        toolPanelOpen = !toolPanelOpen;
        if (!toolPanelOpen) expandedSections.length = 0;
      },
      toggleToolPanelSection: (sectionId: string) => {
        const idx = expandedSections.indexOf(sectionId);
        if (idx >= 0) {
          expandedSections.splice(idx, 1);
        } else {
          expandedSections.push(sectionId);
        }
      },
    });

    return grid as any;
  }

  describe('detach', () => {
    it('resets all internal state', () => {
      const plugin = new PivotPlugin({
        rowGroupFields: ['region', 'team'],
        valueFields: [{ field: 'sales', aggFunc: 'sum' }],
      });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as any);

      // Enable pivot and process some data
      plugin.enablePivot();
      expect(plugin.isPivotActive()).toBe(true);

      // Detach should reset state
      plugin.detach();

      expect(plugin.isPivotActive()).toBe(false);
      expect(plugin.getPivotResult()).toBeNull();
    });
  });

  describe('Expand/Collapse API', () => {
    function setupPluginWithData() {
      const plugin = new PivotPlugin({
        rowGroupFields: ['category', 'subcategory'], // Two levels for hierarchical groups
        valueFields: [{ field: 'sales', aggFunc: 'sum' }],
        defaultExpanded: false,
      });
      const mockGrid = createMockGrid();
      mockGrid.rows = [
        { category: 'Electronics', subcategory: 'Phones', sales: 100 },
        { category: 'Electronics', subcategory: 'Tablets', sales: 200 },
        { category: 'Clothing', subcategory: 'Shirts', sales: 50 },
      ];
      plugin.attach(mockGrid as any);
      plugin.enablePivot();

      // Process rows to build pivot
      plugin.processRows(mockGrid.rows);
      return { plugin, mockGrid };
    }

    it('expand should add key to expanded set', () => {
      const { plugin } = setupPluginWithData();

      expect(plugin.isExpanded('Electronics')).toBe(false);
      plugin.expand('Electronics');
      expect(plugin.isExpanded('Electronics')).toBe(true);
    });

    it('collapse should remove key from expanded set', () => {
      const { plugin } = setupPluginWithData();

      plugin.expand('Electronics');
      expect(plugin.isExpanded('Electronics')).toBe(true);

      plugin.collapse('Electronics');
      expect(plugin.isExpanded('Electronics')).toBe(false);
    });

    it('toggle should toggle expanded state', () => {
      const { plugin } = setupPluginWithData();

      expect(plugin.isExpanded('Electronics')).toBe(false);
      plugin.toggle('Electronics');
      expect(plugin.isExpanded('Electronics')).toBe(true);
      plugin.toggle('Electronics');
      expect(plugin.isExpanded('Electronics')).toBe(false);
    });

    it('expandAll should expand all groups', () => {
      const { plugin } = setupPluginWithData();

      plugin.expandAll();
      // With hierarchical groups, Electronics is a group
      expect(plugin.isExpanded('Electronics')).toBe(true);
      expect(plugin.isExpanded('Clothing')).toBe(true);
    });

    it('collapseAll should collapse all groups', () => {
      const { plugin } = setupPluginWithData();

      plugin.expandAll();
      plugin.collapseAll();
      expect(plugin.isExpanded('Electronics')).toBe(false);
      expect(plugin.isExpanded('Clothing')).toBe(false);
    });

    it('Space from a form field does not toggle the focused group row (#546)', () => {
      const { plugin, mockGrid } = setupPluginWithData();
      mockGrid.rows = plugin.processRows(mockGrid.rows);
      mockGrid._focusRow = mockGrid.rows.findIndex((r: any) => r.__pivotRowKey === 'Electronics');
      expect(mockGrid._focusRow).toBeGreaterThanOrEqual(0);

      const pressSpaceFrom = (el: Element) => {
        let handled: boolean | void = undefined;
        el.addEventListener('keydown', (e) => (handled = plugin.onKeyDown(e as KeyboardEvent)), { once: true });
        el.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
        return handled;
      };

      expect(pressSpaceFrom(document.createElement('input'))).toBeFalsy();
      expect(plugin.isExpanded('Electronics')).toBe(false);

      // Control: the same key from a non-editable target still toggles.
      expect(pressSpaceFrom(document.createElement('div'))).toBe(true);
      expect(plugin.isExpanded('Electronics')).toBe(true);

      // A non-form-field control inside an editor host owns Space too (#1038).
      const editorHost = Object.assign(document.createElement('div'), { className: 'tbw-editor-host' });
      const control = editorHost.appendChild(Object.assign(document.createElement('div'), { tabIndex: 0 }));
      expect(pressSpaceFrom(control)).toBeFalsy();
      expect(plugin.isExpanded('Electronics')).toBe(true);
    });
  });

  describe('Public API', () => {
    it('enablePivot should activate pivot mode', () => {
      const plugin = new PivotPlugin({
        rowGroupFields: ['category'],
        valueFields: [{ field: 'sales', aggFunc: 'sum' }],
      });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as any);

      expect(plugin.isPivotActive()).toBe(false);
      plugin.enablePivot();
      expect(plugin.isPivotActive()).toBe(true);
    });

    it('disablePivot should deactivate pivot mode', () => {
      const plugin = new PivotPlugin({
        rowGroupFields: ['category'],
        valueFields: [{ field: 'sales', aggFunc: 'sum' }],
      });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as any);

      plugin.enablePivot();
      expect(plugin.isPivotActive()).toBe(true);

      plugin.disablePivot();
      expect(plugin.isPivotActive()).toBe(false);
    });

    it('getPivotResult returns null when not active', () => {
      const plugin = new PivotPlugin({});
      expect(plugin.getPivotResult()).toBeNull();
    });

    it('setRowGroupFields updates config', () => {
      const plugin = new PivotPlugin({});
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as any);

      plugin.setRowGroupFields(['category', 'region']);
      // Config is private, but processColumns should use it
      expect(mockGrid.getRenderCount()).toBeGreaterThan(0);
    });

    it('setColumnGroupFields updates config', () => {
      const plugin = new PivotPlugin({});
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as any);

      plugin.setColumnGroupFields(['region']);
      expect(mockGrid.getRenderCount()).toBeGreaterThan(0);
    });

    it('setValueFields updates config', () => {
      const plugin = new PivotPlugin({});
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as any);

      plugin.setValueFields([{ field: 'sales', aggFunc: 'sum' }]);
      expect(mockGrid.getRenderCount()).toBeGreaterThan(0);
    });

    it('refresh clears pivot result and re-renders', () => {
      const plugin = new PivotPlugin({
        rowGroupFields: ['category'],
        valueFields: [{ field: 'sales', aggFunc: 'sum' }],
      });
      const mockGrid = createMockGrid();
      mockGrid.rows = [{ category: 'A', sales: 100 }];
      plugin.attach(mockGrid as any);
      plugin.enablePivot();
      plugin.processRows(mockGrid.rows);

      expect(plugin.getPivotResult()).not.toBeNull();

      const countBefore = mockGrid.getRenderCount();
      const columnsRender = vi.spyOn(mockGrid, 'requestColumnsRender');
      plugin.refresh();
      expect(mockGrid.getRenderCount()).toBeGreaterThan(countBefore);
      // Pivot columns derive from the rebuilt result (#605)
      expect(columnsRender).toHaveBeenCalledOnce();
    });
  });

  describe('Tool Panel API', () => {
    it('showPanel opens the pivot panel', () => {
      const plugin = new PivotPlugin({});
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as any);

      plugin.showPanel();
      expect(mockGrid.isToolPanelOpen).toBe(true);
      expect(mockGrid.expandedToolPanelSections).toContain('pivot');
    });

    it('hidePanel closes the tool panel', () => {
      const plugin = new PivotPlugin({});
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as any);

      plugin.showPanel();
      expect(mockGrid.isToolPanelOpen).toBe(true);

      plugin.hidePanel();
      expect(mockGrid.isToolPanelOpen).toBe(false);
    });

    it('togglePanel toggles the pivot panel section', () => {
      const plugin = new PivotPlugin({});
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as any);

      expect(mockGrid.isToolPanelOpen).toBe(false);
      plugin.togglePanel();
      expect(mockGrid.isToolPanelOpen).toBe(true);
      expect(mockGrid.expandedToolPanelSections).toContain('pivot');
      plugin.togglePanel();
      expect(mockGrid.expandedToolPanelSections).not.toContain('pivot');
    });

    it('isPanelVisible returns correct state', () => {
      const plugin = new PivotPlugin({});
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as any);

      expect(plugin.isPanelVisible()).toBe(false);
      plugin.showPanel();
      expect(plugin.isPanelVisible()).toBe(true);
      plugin.hidePanel();
      expect(plugin.isPanelVisible()).toBe(false);
    });
  });

  describe('processRows', () => {
    it('returns original rows when pivot is not active', () => {
      const plugin = new PivotPlugin({});
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as any);

      const rows = [{ a: 1 }, { a: 2 }];
      const result = plugin.processRows(rows);

      expect(result).toEqual(rows);
    });

    it('transforms rows when pivot is active', () => {
      const plugin = new PivotPlugin({
        rowGroupFields: ['category'],
        valueFields: [{ field: 'sales', aggFunc: 'sum' }],
      });
      const mockGrid = createMockGrid();
      mockGrid.rows = [
        { category: 'A', sales: 100 },
        { category: 'B', sales: 200 },
      ];
      plugin.attach(mockGrid as any);
      plugin.enablePivot();

      const result = plugin.processRows(mockGrid.rows);

      expect(result.length).toBeGreaterThan(0);
      expect(result[0]).toHaveProperty('__pivotRowKey');
      expect(result[0]).toHaveProperty('__pivotLabel');
    });

    it('uses stable cache keys for variable-height pivot rows with custom row IDs', () => {
      const plugin = new PivotPlugin({
        rowGroupFields: ['region', 'team'],
        valueFields: [{ field: 'sales', aggFunc: 'sum' }],
        showGrandTotal: true,
        grandTotalInRowModel: true,
      });
      const mockGrid = createMockGrid();
      const sourceRows: Record<string, unknown>[] = [
        { id: 1, region: 'A|B', team: 'C', sales: 10 },
        { id: 2, region: 'A', team: 'B|C', sales: 20 },
        { id: 3, region: '__grandTotal', team: 'D', sales: 30 },
      ];
      mockGrid.rows = sourceRows;
      plugin.attach(mockGrid);
      plugin.enablePivot();
      const rows = plugin.processRows(sourceRows);

      const getRowId = vi.fn((row: Record<string, unknown>) => {
        if (typeof row.id !== 'number') throw new Error('row.id is required');
        return row.id.toString();
      });
      const rowHeight = vi.fn(() => 40);
      const grid: Partial<InternalGrid<Record<string, unknown>>> = {
        _rows: rows,
        effectiveConfig: { getRowId, rowHeight },
      };
      const manager = new VirtualizationManager(grid as InternalGrid<Record<string, unknown>>, {
        variableHeights: true,
      });

      manager.initializePositionCache();

      const cacheKeys = rows.map((row) => row.__rowCacheKey);
      expect(rows.filter((row) => row.__pivotRowKey === 'A|B|C')).toHaveLength(2);
      expect(rows.filter((row) => row.__pivotRowKey === '__grandTotal')).toHaveLength(2);
      expect(new Set(cacheKeys).size).toBe(rows.length);
      expect(getRowId).not.toHaveBeenCalled();
      expect(rowHeight).not.toHaveBeenCalled();
      expect(manager.state.positionCache).toHaveLength(rows.length);
      expect(plugin.processRows(sourceRows).map((row) => row.__rowCacheKey)).toEqual(cacheKeys);
    });

    it('adds pivot metadata to rows', () => {
      const plugin = new PivotPlugin({
        rowGroupFields: ['category'],
        valueFields: [{ field: 'sales', aggFunc: 'sum' }],
        indentWidth: 24,
      });
      const mockGrid = createMockGrid();
      mockGrid.rows = [{ category: 'A', sales: 100 }];
      plugin.attach(mockGrid as any);
      plugin.enablePivot();

      const result = plugin.processRows(mockGrid.rows);

      expect(result[0]).toHaveProperty('__pivotDepth');
      expect(result[0]).toHaveProperty('__pivotIsGroup');
      expect(result[0]).toHaveProperty('__pivotHasChildren');
      expect(result[0]).toHaveProperty('__pivotIndent');
    });
  });

  describe('processColumns', () => {
    it('returns original columns when pivot is not active', () => {
      const plugin = new PivotPlugin({});
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as any);

      const columns = [{ field: 'a' }, { field: 'b' }];
      const result = plugin.processColumns(columns);

      expect(result).toEqual(columns);
    });

    it('generates pivot columns when active', () => {
      const plugin = new PivotPlugin({
        rowGroupFields: ['category'],
        columnGroupFields: ['region'],
        valueFields: [{ field: 'sales', aggFunc: 'sum' }],
        showTotals: true,
      });
      const mockGrid = createMockGrid();
      mockGrid.rows = [
        { category: 'A', region: 'North', sales: 100 },
        { category: 'A', region: 'South', sales: 200 },
      ];
      plugin.attach(mockGrid as any);
      plugin.enablePivot();
      plugin.processRows(mockGrid.rows);

      const result = plugin.processColumns([]);

      // Should have label column + value columns + total column
      expect(result.length).toBeGreaterThan(0);
      expect(result[0].field).toBe('__pivotLabel');
      expect(result[result.length - 1].field).toBe('__pivotTotal');
    });

    it('omits total column when showTotals is false', () => {
      const plugin = new PivotPlugin({
        rowGroupFields: ['category'],
        valueFields: [{ field: 'sales', aggFunc: 'sum' }],
        showTotals: false,
      });
      const mockGrid = createMockGrid();
      mockGrid.rows = [{ category: 'A', sales: 100 }];
      plugin.attach(mockGrid as any);
      plugin.enablePivot();
      plugin.processRows(mockGrid.rows);

      const result = plugin.processColumns([]);

      expect(result.find((c) => c.field === '__pivotTotal')).toBeUndefined();
    });
  });

  describe('renderRow', () => {
    it('returns false for non-pivot rows when pivot is not active', () => {
      const plugin = new PivotPlugin({});
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as any);

      const rowEl = document.createElement('div');
      const result = plugin.renderRow({ someField: 'value' }, rowEl);

      expect(result).toBe(false);
    });

    it('returns true for pivot group rows', () => {
      const plugin = new PivotPlugin({
        rowGroupFields: ['category', 'subcategory'],
        valueFields: [{ field: 'sales', aggFunc: 'sum' }],
      });
      const mockGrid = createMockGrid();
      mockGrid.rows = [{ category: 'Electronics', subcategory: 'Phones', sales: 100 }];
      plugin.attach(mockGrid as any);
      plugin.enablePivot();
      plugin.processRows(mockGrid.rows);

      const rowEl = document.createElement('div');
      const pivotRow = {
        __pivotRowKey: 'Electronics',
        __pivotHasChildren: true,
        __pivotLabel: 'Electronics',
        __pivotDepth: 0,
        __pivotIsGroup: true,
      };

      const result = plugin.renderRow(pivotRow, rowEl);

      expect(result).toBe(true);
      expect(rowEl.classList.contains('pivot-group-row')).toBe(true);
    });

    it('returns true for pivot leaf rows when pivot is active', () => {
      const plugin = new PivotPlugin({
        rowGroupFields: ['category'],
        valueFields: [{ field: 'sales', aggFunc: 'sum' }],
      });
      const mockGrid = createMockGrid();
      mockGrid.rows = [{ category: 'Electronics', sales: 100 }];
      plugin.attach(mockGrid as any);
      plugin.enablePivot();
      plugin.processRows(mockGrid.rows);

      const rowEl = document.createElement('div');
      const leafRow = {
        __pivotRowKey: 'Electronics',
        __pivotHasChildren: false,
        __pivotLabel: 'Electronics',
        __pivotDepth: 0,
      };

      const result = plugin.renderRow(leafRow, rowEl);

      expect(result).toBe(true);
      expect(rowEl.classList.contains('pivot-leaf-row')).toBe(true);
    });

    it('cleans up pivot styling from reused row elements', () => {
      const plugin = new PivotPlugin({});
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as any);

      // Simulate a row element that was previously a pivot row
      const rowEl = document.createElement('div');
      rowEl.classList.add('pivot-group-row');
      rowEl.setAttribute('data-pivot-depth', '1');
      rowEl.innerHTML = '<div>old content</div>';

      // renderRow should clean up when pivot is not active
      plugin.renderRow({ normalField: 'value' }, rowEl);

      expect(rowEl.classList.contains('pivot-group-row')).toBe(false);
      expect(rowEl.classList.contains('data-grid-row')).toBe(true);
      expect(rowEl.hasAttribute('data-pivot-depth')).toBe(false);
      expect(rowEl.innerHTML).toBe('');
    });
  });

  // afterRender is always called with a valid grid attached, so no edge case test needed

  describe('Config validation in processRows', () => {
    it('returns original rows when config has errors', () => {
      const plugin = new PivotPlugin({
        // Missing valueFields - this will cause validation error
        rowGroupFields: ['category'],
      });
      const mockGrid = createMockGrid();
      mockGrid.rows = [{ category: 'A', sales: 100 }];
      plugin.attach(mockGrid as any);
      plugin.enablePivot();

      const result = plugin.processRows(mockGrid.rows);

      // Should return original rows due to validation error
      expect(result).toEqual(mockGrid.rows);
    });
  });

  describe('Custom aggregator', () => {
    it('uses a custom aggregation function in processRows', () => {
      const weightedSum = (values: number[]) => values.reduce((a, b) => a + b * 2, 0);
      const plugin = new PivotPlugin({
        rowGroupFields: ['category'],
        valueFields: [{ field: 'sales', aggFunc: weightedSum }],
      });
      const mockGrid = createMockGrid();
      mockGrid.rows = [
        { category: 'A', sales: 10 },
        { category: 'A', sales: 20 },
      ];
      plugin.attach(mockGrid as any);
      plugin.enablePivot();

      const result = plugin.processRows(mockGrid.rows);
      const groupRow = result.find((r) => r.__pivotRowKey === 'A');
      expect(groupRow).toBeDefined();
      expect(groupRow?.__pivotTotal).toBe(60); // (10 + 20) * 2
    });
  });

  describe('Events', () => {
    it('emits pivot-state-change when enabling pivot', () => {
      const plugin = new PivotPlugin({});
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as any);

      const handler = vi.fn();
      mockGrid.addEventListener('pivot-state-change', handler);

      plugin.enablePivot();

      expect(handler).toHaveBeenCalledTimes(1);
      const detail = handler.mock.calls[0][0].detail as PivotStateChangeDetail;
      expect(detail.active).toBe(true);
    });

    it('emits pivot-state-change when disabling pivot', () => {
      const plugin = new PivotPlugin({});
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as any);
      plugin.enablePivot();

      const handler = vi.fn();
      mockGrid.addEventListener('pivot-state-change', handler);
      plugin.disablePivot();

      expect(handler).toHaveBeenCalledTimes(1);
      const detail = handler.mock.calls[0][0].detail as PivotStateChangeDetail;
      expect(detail.active).toBe(false);
    });

    it('emits pivot-toggle when toggling a group', () => {
      const plugin = new PivotPlugin({
        rowGroupFields: ['category'],
        valueFields: [{ field: 'sales', aggFunc: 'sum' }],
      });
      const mockGrid = createMockGrid();
      mockGrid.rows = [
        { category: 'A', sales: 10 },
        { category: 'B', sales: 20 },
      ];
      plugin.attach(mockGrid as any);
      plugin.enablePivot();
      plugin.processRows(mockGrid.rows);

      const handler = vi.fn();
      mockGrid.addEventListener('pivot-toggle', handler);

      plugin.toggle('A');

      expect(handler).toHaveBeenCalledTimes(1);
      const detail = handler.mock.calls[0][0].detail as PivotToggleDetail;
      expect(detail.key).toBe('A');
      expect(typeof detail.expanded).toBe('boolean');
    });

    it('emits pivot-config-change when setting row group fields', () => {
      const plugin = new PivotPlugin({});
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as any);

      const handler = vi.fn();
      mockGrid.addEventListener('pivot-config-change', handler);

      plugin.setRowGroupFields(['category']);

      expect(handler).toHaveBeenCalledTimes(1);
      const detail = handler.mock.calls[0][0].detail as PivotConfigChangeDetail;
      expect(detail.property).toBe('rowGroupFields');
    });
  });

  describe('getExpandedGroups', () => {
    it('returns empty array when no groups expanded', () => {
      const plugin = new PivotPlugin({});
      expect(plugin.getExpandedGroups()).toEqual([]);
    });

    it('returns expanded keys after processRows with multi-level groups', () => {
      const plugin = new PivotPlugin({
        rowGroupFields: ['category', 'subcategory'],
        valueFields: [{ field: 'sales', aggFunc: 'sum' }],
        defaultExpanded: true,
      });
      const mockGrid = createMockGrid();
      mockGrid.rows = [
        { category: 'A', subcategory: 'X', sales: 10 },
        { category: 'B', subcategory: 'Y', sales: 20 },
      ];
      plugin.attach(mockGrid as any);
      plugin.enablePivot();
      plugin.processRows(mockGrid.rows);

      const groups = plugin.getExpandedGroups();
      expect(groups).toContain('A');
      expect(groups).toContain('B');
    });

    it('reflects collapse state', () => {
      const plugin = new PivotPlugin({
        rowGroupFields: ['category', 'subcategory'],
        valueFields: [{ field: 'sales', aggFunc: 'sum' }],
        defaultExpanded: true,
      });
      const mockGrid = createMockGrid();
      mockGrid.rows = [
        { category: 'A', subcategory: 'X', sales: 10 },
        { category: 'B', subcategory: 'Y', sales: 20 },
      ];
      plugin.attach(mockGrid as any);
      plugin.enablePivot();
      plugin.processRows(mockGrid.rows);

      plugin.collapse('A');
      const groups = plugin.getExpandedGroups();
      expect(groups).not.toContain('A');
      expect(groups).toContain('B');
    });
  });

  describe('grandTotalInRowModel', () => {
    it('appends grand total row when grandTotalInRowModel is true', () => {
      const plugin = new PivotPlugin({
        rowGroupFields: ['category'],
        valueFields: [{ field: 'sales', aggFunc: 'sum' }],
        showGrandTotal: true,
        grandTotalInRowModel: true,
      });
      const mockGrid = createMockGrid();
      mockGrid.rows = [
        { category: 'A', sales: 10 },
        { category: 'B', sales: 20 },
      ];
      plugin.attach(mockGrid as any);
      plugin.enablePivot();

      const rows = plugin.processRows(mockGrid.rows);
      const grandTotalRow = rows.find((r) => r.__pivotIsGrandTotal);
      expect(grandTotalRow).toBeDefined();
      expect(grandTotalRow?.__pivotLabel).toBe('Grand Total');
      expect(grandTotalRow?.__pivotRowKey).toBe('__grandTotal');
    });

    it('does not append grand total row when grandTotalInRowModel is false', () => {
      const plugin = new PivotPlugin({
        rowGroupFields: ['category'],
        valueFields: [{ field: 'sales', aggFunc: 'sum' }],
        showGrandTotal: true,
      });
      const mockGrid = createMockGrid();
      mockGrid.rows = [
        { category: 'A', sales: 10 },
        { category: 'B', sales: 20 },
      ];
      plugin.attach(mockGrid as any);
      plugin.enablePivot();

      const rows = plugin.processRows(mockGrid.rows);
      const grandTotalRow = rows.find((r) => r.__pivotIsGrandTotal);
      expect(grandTotalRow).toBeUndefined();
    });
  });

  describe('Value formatting', () => {
    it('applies custom format from PivotValueField', () => {
      const plugin = new PivotPlugin({
        rowGroupFields: ['category'],
        valueFields: [
          {
            field: 'sales',
            aggFunc: 'sum',
            format: (v: number) => `$${v.toFixed(2)}`,
          },
        ],
      });
      const mockGrid = createMockGrid();
      mockGrid.rows = [{ category: 'A', sales: 100 }];
      plugin.attach(mockGrid as any);
      plugin.enablePivot();
      plugin.processRows(mockGrid.rows);

      const columns = plugin.processColumns([]);
      const valueCol = columns.find((c) => c.field !== '__pivotLabel' && c.field !== '__pivotTotal');
      expect(valueCol).toBeDefined();
      expect(typeof valueCol?.format).toBe('function');
      // The format wraps the custom formatter
      expect((valueCol?.format as (v: unknown) => string)(100)).toBe('$100.00');
    });

    it('keeps a distinct formatter per value field when the field repeats', () => {
      const plugin = new PivotPlugin({
        rowGroupFields: ['category'],
        valueFields: [
          { field: 'sales', aggFunc: 'sum', format: (v: number) => `sum:${v}` },
          { field: 'sales', aggFunc: 'avg', format: (v: number) => `avg:${v}` },
        ],
      });
      const mockGrid = createMockGrid();
      mockGrid.rows = [{ category: 'A', sales: 100 }];
      plugin.attach(mockGrid as any);
      plugin.enablePivot();
      plugin.processRows(mockGrid.rows);

      const columns = plugin.processColumns([]);
      const sumCol = columns.find((c) => c.field === 'value|sales|sum');
      const avgCol = columns.find((c) => c.field === 'value|sales|avg');
      expect((sumCol?.format as (v: unknown) => string)(1)).toBe('sum:1');
      expect((avgCol?.format as (v: unknown) => string)(1)).toBe('avg:1');
    });

    // #548: aggregates have no source row — the column's own format gets `row` undefined.
    function pivotValueColumnWithColumnFormat(format: (value: unknown, row: any) => string) {
      const plugin = new PivotPlugin({
        rowGroupFields: ['category'],
        valueFields: [{ field: 'sales', aggFunc: 'sum' }],
      });
      const mockGrid = createMockGrid();
      (mockGrid.columns as Array<{ field: string; format?: unknown }>)[2].format = format;
      mockGrid.rows = [{ category: 'A', sales: 100 }];
      plugin.attach(mockGrid as any);
      (plugin as any).captureOriginalColumns();
      plugin.enablePivot();
      const rebuild = () => {
        plugin.processRows(mockGrid.rows);
        const valueCol = plugin
          .processColumns([])
          .find((c) => c.field !== '__pivotLabel' && c.field !== '__pivotTotal');
        return valueCol?.format as (v: unknown) => string;
      };
      return rebuild;
    }

    it('falls back to the original column format, called without a row', () => {
      const format = vi.fn((v: unknown) => `$${v}`);
      const fmt = pivotValueColumnWithColumnFormat(format)();
      expect(fmt(100)).toBe('$100');
      expect(format).toHaveBeenCalledWith(100, undefined);
    });

    it('shows the raw number and warns once per value field, across pivot rebuilds', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const rebuild = pivotValueColumnWithColumnFormat((v, row) => `${row.currency}${v}`);
      const fmt = rebuild();
      expect(fmt(100)).toBe('100');
      expect(fmt(250)).toBe('250');
      expect(rebuild()(300)).toBe('300');
      const formatWarnings = warnSpy.mock.calls.filter((args) => String(args[0]).includes('TBW062'));
      expect(formatWarnings).toHaveLength(1);
      warnSpy.mockRestore();
    });
  });
});

// #region Engine function tests

describe('sortPivotRows', () => {
  it('sorts by label ascending', () => {
    const rows: PivotRow[] = [
      { rowKey: 'C', rowLabel: 'C', depth: 0, isGroup: false, values: {}, total: 3 },
      { rowKey: 'A', rowLabel: 'A', depth: 0, isGroup: false, values: {}, total: 1 },
      { rowKey: 'B', rowLabel: 'B', depth: 0, isGroup: false, values: {}, total: 2 },
    ];
    sortPivotRows(rows, { by: 'label', direction: 'asc' }, []);
    expect(rows.map((r) => r.rowLabel)).toEqual(['A', 'B', 'C']);
  });

  it('sorts by label descending', () => {
    const rows: PivotRow[] = [
      { rowKey: 'A', rowLabel: 'A', depth: 0, isGroup: false, values: {}, total: 1 },
      { rowKey: 'C', rowLabel: 'C', depth: 0, isGroup: false, values: {}, total: 3 },
      { rowKey: 'B', rowLabel: 'B', depth: 0, isGroup: false, values: {}, total: 2 },
    ];
    sortPivotRows(rows, { by: 'label', direction: 'desc' }, []);
    expect(rows.map((r) => r.rowLabel)).toEqual(['C', 'B', 'A']);
  });

  it('sorts by value ascending', () => {
    const rows: PivotRow[] = [
      { rowKey: 'C', rowLabel: 'C', depth: 0, isGroup: false, values: {}, total: 30 },
      { rowKey: 'A', rowLabel: 'A', depth: 0, isGroup: false, values: {}, total: 10 },
      { rowKey: 'B', rowLabel: 'B', depth: 0, isGroup: false, values: {}, total: 20 },
    ];
    sortPivotRows(rows, { by: 'value', direction: 'asc' }, [{ field: 'sales', aggFunc: 'sum' }]);
    expect(rows.map((r) => r.rowLabel)).toEqual(['A', 'B', 'C']);
  });

  it('sorts children recursively', () => {
    const rows: PivotRow[] = [
      {
        rowKey: 'A',
        rowLabel: 'A',
        depth: 0,
        isGroup: true,
        values: {},
        total: 0,
        children: [
          { rowKey: 'A|Z', rowLabel: 'Z', depth: 1, isGroup: false, values: {}, total: 2 },
          { rowKey: 'A|X', rowLabel: 'X', depth: 1, isGroup: false, values: {}, total: 1 },
        ],
      },
    ];
    sortPivotRows(rows, { by: 'label', direction: 'asc' }, []);
    expect(rows[0].children!.map((r) => r.rowLabel)).toEqual(['X', 'Z']);
  });
});

describe('sortPivotMulti', () => {
  it('sorts by single criterion (same as sortPivotRows)', () => {
    const rows: PivotRow[] = [
      { rowKey: 'C', rowLabel: 'C', depth: 0, isGroup: false, values: {}, total: 3 },
      { rowKey: 'A', rowLabel: 'A', depth: 0, isGroup: false, values: {}, total: 1 },
      { rowKey: 'B', rowLabel: 'B', depth: 0, isGroup: false, values: {}, total: 2 },
    ];
    sortPivotMulti(rows, [{ by: 'label', direction: 'asc' }], []);
    expect(rows.map((r) => r.rowLabel)).toEqual(['A', 'B', 'C']);
  });

  it('breaks ties with secondary criterion', () => {
    const rows: PivotRow[] = [
      { rowKey: 'A1', rowLabel: 'A', depth: 0, isGroup: false, values: {}, total: 30 },
      { rowKey: 'A2', rowLabel: 'A', depth: 0, isGroup: false, values: {}, total: 10 },
      { rowKey: 'B1', rowLabel: 'B', depth: 0, isGroup: false, values: {}, total: 20 },
    ];
    sortPivotMulti(
      rows,
      [
        { by: 'label', direction: 'asc' },
        { by: 'value', direction: 'desc' },
      ],
      [{ field: 'sales', aggFunc: 'sum' as const }],
    );
    // A before B (primary: label asc), then A1(30) before A2(10) (secondary: value desc)
    expect(rows.map((r) => r.rowKey)).toEqual(['A1', 'A2', 'B1']);
  });

  it('sorts by specific value column key', () => {
    const rows: PivotRow[] = [
      { rowKey: 'C', rowLabel: 'C', depth: 0, isGroup: false, values: { 'Q1|sales': 5, 'Q2|sales': 30 }, total: 35 },
      { rowKey: 'A', rowLabel: 'A', depth: 0, isGroup: false, values: { 'Q1|sales': 20, 'Q2|sales': 10 }, total: 30 },
      { rowKey: 'B', rowLabel: 'B', depth: 0, isGroup: false, values: { 'Q1|sales': 15, 'Q2|sales': 20 }, total: 35 },
    ];
    sortPivotMulti(
      rows,
      [{ by: 'value', direction: 'asc', valueField: 'sales' }],
      [{ field: 'sales', aggFunc: 'sum' as const }],
    );
    // Sums all columns matching |sales: A(20+10=30), C(5+30=35), B(15+20=35)
    expect(rows.map((r) => r.rowLabel)).toEqual(['A', 'C', 'B']);
  });

  it('sorts children recursively', () => {
    const rows: PivotRow[] = [
      {
        rowKey: 'A',
        rowLabel: 'A',
        depth: 0,
        isGroup: true,
        values: {},
        total: 0,
        children: [
          { rowKey: 'A|Z', rowLabel: 'Z', depth: 1, isGroup: false, values: {}, total: 2 },
          { rowKey: 'A|X', rowLabel: 'X', depth: 1, isGroup: false, values: {}, total: 1 },
        ],
      },
    ];
    sortPivotMulti(rows, [{ by: 'label', direction: 'asc' }], []);
    expect(rows[0].children!.map((r) => r.rowLabel)).toEqual(['X', 'Z']);
  });

  it('does nothing with empty configs', () => {
    const rows: PivotRow[] = [
      { rowKey: 'C', rowLabel: 'C', depth: 0, isGroup: false, values: {}, total: 3 },
      { rowKey: 'A', rowLabel: 'A', depth: 0, isGroup: false, values: {}, total: 1 },
    ];
    sortPivotMulti(rows, [], []);
    expect(rows.map((r) => r.rowLabel)).toEqual(['C', 'A']);
  });
});

describe('resolveDefaultExpanded', () => {
  const allKeys = ['A', 'B', 'C'];

  it('returns all keys for true', () => {
    const result = resolveDefaultExpanded(true, allKeys);
    expect(result).toEqual(new Set(['A', 'B', 'C']));
  });

  it('returns all keys for undefined', () => {
    const result = resolveDefaultExpanded(undefined, allKeys);
    expect(result).toEqual(new Set(['A', 'B', 'C']));
  });

  it('returns empty set for false', () => {
    const result = resolveDefaultExpanded(false, allKeys);
    expect(result).toEqual(new Set());
  });

  it('returns single key for number index', () => {
    const result = resolveDefaultExpanded(1, allKeys);
    expect(result).toEqual(new Set(['B']));
  });

  it('returns empty set for out-of-range index', () => {
    const result = resolveDefaultExpanded(99, allKeys);
    expect(result).toEqual(new Set());
  });

  it('returns single key for string', () => {
    const result = resolveDefaultExpanded('B', allKeys);
    expect(result).toEqual(new Set(['B']));
  });

  it('returns set from array', () => {
    const result = resolveDefaultExpanded(['A', 'C'], allKeys);
    expect(result).toEqual(new Set(['A', 'C']));
  });
});

describe('getColumnTotals', () => {
  it('sums leaf row values per column key', () => {
    const rows: PivotRow[] = [
      { rowKey: 'A', rowLabel: 'A', depth: 0, isGroup: false, values: { 'Q1|sales': 10, 'Q2|sales': 20 }, total: 30 },
      { rowKey: 'B', rowLabel: 'B', depth: 0, isGroup: false, values: { 'Q1|sales': 5, 'Q2|sales': 15 }, total: 20 },
    ];
    const totals = getColumnTotals(rows, ['Q1', 'Q2'], [{ field: 'sales', aggFunc: 'sum' }]);
    expect(totals['Q1|sales']).toBe(15);
    expect(totals['Q2|sales']).toBe(35);
  });

  it('skips group rows to avoid double-counting', () => {
    const rows: PivotRow[] = [
      {
        rowKey: 'A',
        rowLabel: 'A',
        depth: 0,
        isGroup: true,
        values: { 'Q1|sales': 100 },
        total: 100,
        children: [{ rowKey: 'A|x', rowLabel: 'x', depth: 1, isGroup: false, values: { 'Q1|sales': 100 }, total: 100 }],
      },
    ];
    const totals = getColumnTotals(rows, ['Q1'], [{ field: 'sales', aggFunc: 'sum' }]);
    expect(totals['Q1|sales']).toBe(100); // not 200
  });
});

describe('getUniqueColumnKeys sorting', () => {
  const rows = [{ region: 'West' }, { region: 'East' }, { region: 'North' }];

  it('sorts ascending by default', () => {
    const keys = getUniqueColumnKeys(rows, ['region']);
    expect(keys).toEqual(['East', 'North', 'West']);
  });

  it('sorts descending when requested', () => {
    const keys = getUniqueColumnKeys(rows, ['region'], 'desc');
    expect(keys).toEqual(['West', 'North', 'East']);
  });
});

describe('buildPivot with sorting', () => {
  it('applies sortRows config', () => {
    const rows = [
      { category: 'B', sales: 20 },
      { category: 'A', sales: 10 },
    ];
    const config: PivotConfig = {
      rowGroupFields: ['category'],
      valueFields: [{ field: 'sales', aggFunc: 'sum' }],
      sortRows: { by: 'label', direction: 'desc' },
    };
    const result = buildPivot(rows, config);
    expect(result.rows[0].rowLabel).toBe('B');
    expect(result.rows[1].rowLabel).toBe('A');
  });
});

describe('Custom aggregator in model', () => {
  it('getPivotAggregator returns the function for custom aggFunc', () => {
    const custom = (values: number[]) => values.reduce((a, b) => a * b, 1);
    const agg = getPivotAggregator(custom as any);
    expect(agg([2, 3, 4])).toBe(24);
  });
});

// #region Interactive header-click sorting

describe('PivotPlugin interactive header-click sorting', () => {
  const sampleRows = [
    { category: 'B', region: 'East', sales: 30 },
    { category: 'A', region: 'West', sales: 10 },
    { category: 'C', region: 'East', sales: 20 },
    { category: 'A', region: 'East', sales: 40 },
    { category: 'B', region: 'West', sales: 50 },
  ];

  it('declares negative onHeaderClick hookPriority to run before MultiSort', () => {
    expect(PivotPlugin.manifest.hookPriority?.onHeaderClick).toBeLessThan(0);
  });

  function createPluginWithGrid(
    config?: Partial<PivotConfig>,
    options?: { multiSortModel?: Array<{ field: string; direction: 'asc' | 'desc' }> },
  ) {
    const plugin = new PivotPlugin({
      rowGroupFields: ['category'],
      columnGroupFields: ['region'],
      valueFields: [{ field: 'sales', aggFunc: 'sum' }],
      ...config,
    });

    const gridEl = document.createElement('div');
    gridEl.className = 'tbw-grid';
    const container = document.createElement('div');
    container.className = 'tbw-grid-root';
    gridEl.appendChild(container);

    // Add header row with cells for sort indicator testing
    const headerRow = document.createElement('div');
    headerRow.className = 'header-row';
    for (const field of ['__pivotLabel', 'East|sales', 'West|sales', '__pivotTotal']) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.setAttribute('data-field', field);
      cell.setAttribute('role', 'columnheader');
      headerRow.appendChild(cell);
    }
    container.appendChild(headerRow);
    document.body.appendChild(gridEl);

    let renderCount = 0;
    const multiSortModel = options?.multiSortModel;
    Object.assign(gridEl, {
      columns: [
        { field: 'category', header: 'Category', visible: true },
        { field: 'region', header: 'Region', visible: true },
        { field: 'sales', header: 'Sales', visible: true },
      ],
      rows: sampleRows,
      effectiveConfig: {},
      requestRender: () => renderCount++,
      requestColumnsRender: () => renderCount++,
      getAllColumns: () => (gridEl as any).columns,
      getRenderCount: () => renderCount,
      _hostElement: gridEl,
      query: (type: string) => {
        if (type === 'sort:get-model' && multiSortModel !== undefined) {
          return [multiSortModel];
        }
        return [];
      },
      isToolPanelOpen: false,
      expandedToolPanelSections: [],
      openToolPanel: vi.fn(),
      closeToolPanel: vi.fn(),
      toggleToolPanel: vi.fn(),
      toggleToolPanelSection: vi.fn(),
    });

    plugin.attach(gridEl as any);
    return { plugin, gridEl, getRenderCount: () => renderCount };
  }

  function makeHeaderClickEvent(field: string, column?: any): any {
    return {
      colIndex: 0,
      field,
      column: column ?? { field, header: field, sortable: true },
      headerEl: document.createElement('div'),
      originalEvent: new MouseEvent('click'),
    };
  }

  it('ignores clicks when pivot is not active', () => {
    const { plugin } = createPluginWithGrid({ active: false });
    // processRows not called yet, so plugin is not active
    const result = plugin.onHeaderClick(makeHeaderClickEvent('__pivotLabel'));
    expect(result).toBe(false);
  });

  it('ignores clicks on non-pivot columns', () => {
    const { plugin } = createPluginWithGrid();
    plugin.processRows(sampleRows);
    const result = plugin.onHeaderClick(makeHeaderClickEvent('someRegularField'));
    expect(result).toBe(false);
  });

  it('handles click on __pivotLabel — ascending on first click', () => {
    const { plugin, gridEl, getRenderCount } = createPluginWithGrid();
    plugin.processRows(sampleRows);
    const startCount = getRenderCount();
    const columnsRender = vi.spyOn(gridEl as any, 'requestColumnsRender');

    const result = plugin.onHeaderClick(makeHeaderClickEvent('__pivotLabel'));
    expect(result).toBe(true);
    expect(getRenderCount()).toBeGreaterThan(startCount);
    // A row sort leaves the column layout alone
    expect(columnsRender).not.toHaveBeenCalled();

    // processRows again to see the sort applied
    const rows = plugin.processRows(sampleRows);
    const labels = rows.filter((r: any) => r.__pivotRowKey && !r.__pivotIsGrandTotal).map((r: any) => r.__pivotLabel);
    expect(labels).toEqual(['A', 'B', 'C']);
  });

  it('toggles to descending on second click', () => {
    const { plugin } = createPluginWithGrid();
    plugin.processRows(sampleRows);

    plugin.onHeaderClick(makeHeaderClickEvent('__pivotLabel'));
    plugin.onHeaderClick(makeHeaderClickEvent('__pivotLabel'));

    const rows = plugin.processRows(sampleRows);
    const labels = rows.filter((r: any) => r.__pivotRowKey && !r.__pivotIsGrandTotal).map((r: any) => r.__pivotLabel);
    expect(labels).toEqual(['C', 'B', 'A']);
  });

  it('clears sort on third click', () => {
    const { plugin } = createPluginWithGrid();
    plugin.processRows(sampleRows);

    plugin.onHeaderClick(makeHeaderClickEvent('__pivotLabel'));
    plugin.onHeaderClick(makeHeaderClickEvent('__pivotLabel'));
    plugin.onHeaderClick(makeHeaderClickEvent('__pivotLabel'));

    const sortConfig = plugin.handleQuery({ type: 'sort:get-sort-config', context: null });
    expect(sortConfig).toBeNull();
  });

  it('handles click on value column — sorts by value', () => {
    const { plugin } = createPluginWithGrid();
    plugin.processRows(sampleRows);

    const result = plugin.onHeaderClick(makeHeaderClickEvent('East|sales'));
    expect(result).toBe(true);

    const sortConfig = plugin.handleQuery({ type: 'sort:get-sort-config', context: null });
    expect(sortConfig).toEqual({ by: 'value', valueField: 'East|sales', direction: 'asc' });
  });

  it('handles click on __pivotTotal — sorts by total value', () => {
    const { plugin } = createPluginWithGrid();
    plugin.processRows(sampleRows);

    plugin.onHeaderClick(makeHeaderClickEvent('__pivotTotal'));

    const sortConfig = plugin.handleQuery({ type: 'sort:get-sort-config', context: null });
    expect(sortConfig).toEqual({ by: 'value', direction: 'asc' });
  });

  it('switching to a different column resets direction to ascending', () => {
    const { plugin } = createPluginWithGrid();
    plugin.processRows(sampleRows);

    plugin.onHeaderClick(makeHeaderClickEvent('__pivotLabel'));
    plugin.onHeaderClick(makeHeaderClickEvent('__pivotLabel'));

    plugin.onHeaderClick(makeHeaderClickEvent('__pivotTotal'));

    const sortConfig = plugin.handleQuery({ type: 'sort:get-sort-config', context: null });
    expect(sortConfig).toEqual({ by: 'value', direction: 'asc' });
  });

  it('emits pivot-config-change event on sort', () => {
    const { plugin } = createPluginWithGrid();
    plugin.processRows(sampleRows);

    const emitSpy = vi.spyOn(plugin, 'emit');
    plugin.onHeaderClick(makeHeaderClickEvent('__pivotLabel'));

    expect(emitSpy).toHaveBeenCalledWith('pivot-config-change', {
      property: 'sortRows',
    });
  });

  it('sets sortable: true on all generated pivot columns', () => {
    const { plugin } = createPluginWithGrid();
    plugin.processRows(sampleRows);

    const pivotColumns = plugin.processColumns([
      { field: 'category', header: 'Category' },
      { field: 'sales', header: 'Sales' },
    ]);

    for (const col of pivotColumns) {
      expect(col.sortable).toBe(true);
    }
  });

  it('shows unsorted icon on all pivot columns initially', () => {
    const { plugin, gridEl } = createPluginWithGrid();
    plugin.processRows(sampleRows);
    plugin.afterRender();

    const pivotFields = ['__pivotLabel', 'East|sales', 'West|sales', '__pivotTotal'];
    for (const field of pivotFields) {
      const cell = gridEl.querySelector(`.cell[data-field="${field}"]`);
      expect(cell?.getAttribute('aria-sort')).toBe('none');
      expect(cell?.querySelector('.sort-indicator')).toBeTruthy();
    }
  });

  it('updates sort indicators in afterRender', () => {
    const { plugin, gridEl } = createPluginWithGrid();
    plugin.processRows(sampleRows);

    plugin.onHeaderClick(makeHeaderClickEvent('__pivotLabel'));
    plugin.afterRender();

    const labelCell = gridEl.querySelector('.cell[data-field="__pivotLabel"]');
    expect(labelCell?.getAttribute('aria-sort')).toBe('ascending');
    expect(labelCell?.getAttribute('data-sort')).toBe('asc');
    expect(labelCell?.querySelector('.sort-indicator')).toBeTruthy();

    // Unsorted columns should still have an idle sort indicator
    const totalCell = gridEl.querySelector('.cell[data-field="__pivotTotal"]');
    expect(totalCell?.getAttribute('aria-sort')).toBe('none');
    expect(totalCell?.querySelector('.sort-indicator')).toBeTruthy();
  });

  it('clears sort indicators when sort is cleared', () => {
    const { plugin, gridEl } = createPluginWithGrid();
    plugin.processRows(sampleRows);

    plugin.onHeaderClick(makeHeaderClickEvent('__pivotLabel'));
    plugin.afterRender();
    plugin.onHeaderClick(makeHeaderClickEvent('__pivotLabel'));
    plugin.onHeaderClick(makeHeaderClickEvent('__pivotLabel'));
    plugin.afterRender();

    const labelCell = gridEl.querySelector('.cell[data-field="__pivotLabel"]');
    expect(labelCell?.getAttribute('aria-sort')).toBe('none');
    // Unsorted indicator should still be present (sortNone icon)
    expect(labelCell?.querySelector('.sort-indicator')).toBeTruthy();
    expect(labelCell?.getAttribute('data-sort')).toBeNull();
  });

  it('resets sort state on detach', () => {
    const { plugin } = createPluginWithGrid();
    plugin.processRows(sampleRows);
    plugin.onHeaderClick(makeHeaderClickEvent('__pivotLabel'));

    plugin.detach();

    const sortConfig = plugin.handleQuery({ type: 'sort:get-sort-config', context: null });
    expect(sortConfig).toBeNull();
  });

  it('declares processRows hookPriority > 0 to run after MultiSort', () => {
    expect(PivotPlugin.manifest.hookPriority?.processRows).toBeGreaterThan(0);
  });

  // --- MultiSort integration tests ---

  it('defers to MultiSort on header click when MultiSort is active', () => {
    const { plugin } = createPluginWithGrid(undefined, {
      multiSortModel: [],
    });
    plugin.processRows(sampleRows);

    // With MultiSort present, PivotPlugin returns false (lets MultiSort handle it)
    const result = plugin.onHeaderClick(makeHeaderClickEvent('__pivotLabel'));
    expect(result).toBe(false);
  });

  it('handles header click itself when MultiSort is NOT active', () => {
    const { plugin } = createPluginWithGrid();
    plugin.processRows(sampleRows);

    // Without MultiSort, PivotPlugin handles the click
    const result = plugin.onHeaderClick(makeHeaderClickEvent('__pivotLabel'));
    expect(result).toBe(true);
  });

  it('applies MultiSort model to pivot rows in processRows', () => {
    const { plugin } = createPluginWithGrid(undefined, {
      multiSortModel: [{ field: '__pivotLabel', direction: 'desc' }],
    });

    const rows = plugin.processRows(sampleRows);
    // With descending label sort, the order should be C, B, A
    const labels = rows.filter((r: any) => r.__pivotRowKey && !r.__pivotIsGrandTotal).map((r: any) => r.__pivotLabel);
    expect(labels).toEqual(['C', 'B', 'A']);
  });

  it('applies multi-criteria sort from MultiSort model', () => {
    // Sort by label ascending first, then by total (would only distinguish ties)
    const { plugin } = createPluginWithGrid(undefined, {
      multiSortModel: [{ field: '__pivotLabel', direction: 'asc' }],
    });

    const rows = plugin.processRows(sampleRows);
    const labels = rows.filter((r: any) => r.__pivotRowKey && !r.__pivotIsGrandTotal).map((r: any) => r.__pivotLabel);
    expect(labels).toEqual(['A', 'B', 'C']);
  });

  it('handleQuery returns MultiSort configs as array when active', () => {
    const { plugin } = createPluginWithGrid(undefined, {
      multiSortModel: [
        { field: '__pivotLabel', direction: 'asc' },
        { field: '__pivotTotal', direction: 'desc' },
      ],
    });
    plugin.processRows(sampleRows);

    const result = plugin.handleQuery({ type: 'sort:get-sort-config', context: null });
    expect(Array.isArray(result)).toBe(true);
    expect(result).toEqual([
      { by: 'label', direction: 'asc' },
      { by: 'value', direction: 'desc' },
    ]);
  });

  it('skips updateSortIndicators when MultiSort is active', () => {
    const { plugin, gridEl } = createPluginWithGrid(undefined, {
      multiSortModel: [{ field: '__pivotLabel', direction: 'asc' }],
    });
    plugin.processRows(sampleRows);
    plugin.afterRender();

    // When MultiSort is active, PivotPlugin should NOT touch sort indicators.
    // The header cells should not have aria-sort set by PivotPlugin.
    const labelCell = gridEl.querySelector('.cell[data-field="__pivotLabel"]');
    // PivotPlugin did NOT set these — MultiSort would in a real integration
    expect(labelCell?.getAttribute('aria-sort')).toBeNull();
  });
});

// #endregion
