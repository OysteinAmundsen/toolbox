import { describe, expect, it, vi } from 'vitest';
import { buildContext, createAggregationContainer, renderAggregationRows } from './pinned-rows';
import type { AggregationRowConfig } from './types';

describe('pinnedRows', () => {
  describe('buildContext', () => {
    it('should build context with basic row data', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
      const columns = [{ field: 'id' }];
      const grid = document.createElement('div');

      const context = buildContext(rows, columns, grid);

      expect(context.totalRows).toBe(3);
      expect(context.filteredRows).toBe(3);
      expect(context.selectedRows).toBe(0);
      expect(context.columns).toBe(columns);
      expect(context.grid).toBe(grid);
    });

    it('should pass the selected row count through', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
      const columns = [{ field: 'id' }];
      const grid = document.createElement('div');
      const context = buildContext(rows, columns, grid, 2);

      expect(context.selectedRows).toBe(2);
    });

    it('should default to no selection', () => {
      const rows = [{ id: 1 }];
      const columns = [{ field: 'id' }];
      const grid = document.createElement('div');

      const context = buildContext(rows, columns, grid);

      expect(context.totalRows).toBe(1);
      expect(context.filteredRows).toBe(1);
      expect(context.selectedRows).toBe(0);
    });

    it('should handle empty rows array', () => {
      const rows: unknown[] = [];
      const columns = [{ field: 'id' }];
      const grid = document.createElement('div');

      const context = buildContext(rows, columns, grid);

      expect(context.totalRows).toBe(0);
      expect(context.filteredRows).toBe(0);
    });

    it('should derive filteredRows from grid.rows when no filter plugin state is available', () => {
      // Simulates a host that does its own filtering (column filters, custom
      // pipeline, etc.) where `grid.rows` is post-filter and `grid.sourceRows`
      // is the untouched source. The filter plugin is not involved.
      const sourceRows = Array.from({ length: 10 }, (_, i) => ({ id: i }));
      const processedRows = sourceRows.slice(0, 3);
      const columns = [{ field: 'id' }];
      const grid = document.createElement('div');
      Object.defineProperty(grid, 'rows', { get: () => processedRows, configurable: true });
      Object.defineProperty(grid, 'sourceRows', { get: () => sourceRows, configurable: true });

      const context = buildContext(sourceRows, columns, grid);

      expect(context.totalRows).toBe(10);
      expect(context.filteredRows).toBe(3);
    });

    it('should report processedRows.length as totalRows when sourceRows is empty (server-side)', () => {
      // Simulates ServerSidePlugin: user never sets grid.rows directly so
      // sourceRows is []. The plugin populates grid.rows with placeholders
      // sized to totalNodeCount. Pinned-rows should report a meaningful total
      // (the server total) and NOT show a phantom "Filtered: N" panel.
      const sourceRows: unknown[] = [];
      const processedRows = Array.from({ length: 10000 }, (_, i) => ({ id: i }));
      const columns = [{ field: 'id' }];
      const grid = document.createElement('div');
      Object.defineProperty(grid, 'rows', { get: () => processedRows, configurable: true });
      Object.defineProperty(grid, 'sourceRows', { get: () => sourceRows, configurable: true });

      const context = buildContext(sourceRows, columns, grid);

      expect(context.totalRows).toBe(10000);
      // No filter active → filteredRows === totalRows so the panel hides
      expect(context.filteredRows).toBe(10000);
    });
  });

  describe('createAggregationContainer', () => {
    it('should create a container for top position', () => {
      const container = createAggregationContainer('top');

      expect(container.className).toBe('tbw-aggregation-rows tbw-aggregation-rows-top');
      expect(container.getAttribute('role')).toBe('presentation');
    });

    it('should create a container for bottom position', () => {
      const container = createAggregationContainer('bottom');

      expect(container.className).toBe('tbw-aggregation-rows tbw-aggregation-rows-bottom');
      expect(container.getAttribute('role')).toBe('presentation');
    });
  });

  describe('renderAggregationRows', () => {
    it('should clear container and render new rows', () => {
      const container = document.createElement('div');
      container.innerHTML = '<div>existing content</div>';
      const columns = [{ field: 'amount' }];
      const dataRows = [{ amount: 100 }, { amount: 200 }];
      const rows: AggregationRowConfig[] = [{ id: 'totals' }];

      renderAggregationRows(container, rows, columns, dataRows);

      expect(container.querySelector(':scope > div > div.existing')).toBeNull();
      expect(container.querySelector('.tbw-aggregation-row')).not.toBeNull();
    });

    it('should set data-aggregation-id attribute when id is provided', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'value' }];
      const dataRows: unknown[] = [];
      const rows: AggregationRowConfig[] = [{ id: 'summary' }];

      renderAggregationRows(container, rows, columns, dataRows);

      const row = container.querySelector('.tbw-aggregation-row');
      expect(row?.getAttribute('data-aggregation-id')).toBe('summary');
    });

    it('should not set data-aggregation-id when id is not provided', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'value' }];
      const dataRows: unknown[] = [];
      const rows: AggregationRowConfig[] = [{}];

      renderAggregationRows(container, rows, columns, dataRows);

      const row = container.querySelector('.tbw-aggregation-row');
      expect(row?.hasAttribute('data-aggregation-id')).toBe(false);
    });

    it('should render fullWidth row with label', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'a' }, { field: 'b' }];
      const dataRows: unknown[] = [];
      const rows: AggregationRowConfig[] = [{ fullWidth: true, label: 'Summary Row' }];

      renderAggregationRows(container, rows, columns, dataRows);

      const cell = container.querySelector('.tbw-aggregation-cell-full');
      expect(cell).not.toBeNull();
      const label = cell?.querySelector('.tbw-aggregation-label');
      expect(label?.textContent).toBe('Summary Row');
      expect(cell?.getAttribute('style')).toContain('grid-column');
    });

    it('should render fullWidth row with empty label when not provided', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'a' }];
      const dataRows: unknown[] = [];
      const rows: AggregationRowConfig[] = [{ fullWidth: true }];

      renderAggregationRows(container, rows, columns, dataRows);

      const cell = container.querySelector('.tbw-aggregation-cell-full');
      const label = cell?.querySelector('.tbw-aggregation-label');
      expect(label).toBeNull(); // No label element when label is empty
    });

    it('should render fullWidth row with dynamic label function', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'name' }, { field: 'price' }];
      const dataRows = [
        { name: 'A', price: 10 },
        { name: 'B', price: 20 },
        { name: 'C', price: 30 },
      ];
      const rows: AggregationRowConfig[] = [{ fullWidth: true, label: (r) => `Total: ${r.length} rows` }];

      renderAggregationRows(container, rows, columns, dataRows);

      const label = container.querySelector('.tbw-aggregation-label');
      expect(label?.textContent).toBe('Total: 3 rows');
    });

    it('should pass columns to dynamic label function', () => {
      const container = document.createElement('div');
      const columns = [
        { field: 'a', header: 'Alpha' },
        { field: 'b', header: 'Beta' },
      ];
      const dataRows = [{ a: 1, b: 2 }];
      const rows: AggregationRowConfig[] = [{ fullWidth: true, label: (_r, cols) => `${cols.length} columns` }];

      renderAggregationRows(container, rows, columns, dataRows);

      const label = container.querySelector('.tbw-aggregation-label');
      expect(label?.textContent).toBe('2 columns');
    });

    it('should render overlay label in per-column mode', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'name' }, { field: 'value' }];
      const dataRows = [{ name: 'A', value: 100 }];
      const rows: AggregationRowConfig[] = [
        {
          label: 'Summary:',
          cells: { value: 100 },
        },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      // Per-column cells should still render
      const cells = container.querySelectorAll('.tbw-aggregation-cell');
      expect(cells.length).toBe(2);

      // Overlay label should be a direct child of the row, not inside a cell
      const row = container.querySelector('.tbw-aggregation-row');
      const label = row?.querySelector(':scope > .tbw-aggregation-label');
      expect(label).not.toBeNull();
      expect(label?.textContent).toBe('Summary:');
    });

    it('should render overlay label with dynamic function in per-column mode', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'amount' }];
      const dataRows = [{ amount: 10 }, { amount: 20 }];
      const rows: AggregationRowConfig[] = [
        {
          label: (r) => `Total: ${r.length} items`,
          aggregators: { amount: 'sum' },
        },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      const row = container.querySelector('.tbw-aggregation-row');
      const label = row?.querySelector(':scope > .tbw-aggregation-label');
      expect(label?.textContent).toBe('Total: 2 items');
    });

    it('should not render overlay label when label is not provided in per-column mode', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'value' }];
      const dataRows: unknown[] = [];
      const rows: AggregationRowConfig[] = [{ cells: { value: 42 } }];

      renderAggregationRows(container, rows, columns, dataRows);

      const row = container.querySelector('.tbw-aggregation-row');
      const label = row?.querySelector(':scope > .tbw-aggregation-label');
      expect(label).toBeNull();
    });

    it('should render per-column cells with static values', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'name' }, { field: 'value' }];
      const dataRows: unknown[] = [];
      const rows: AggregationRowConfig[] = [
        {
          cells: { name: 'Total:', value: 500 },
        },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      const cells = container.querySelectorAll('.tbw-aggregation-cell');
      expect(cells.length).toBe(2);
      expect(cells[0]?.getAttribute('data-field')).toBe('name');
      expect(cells[0]?.textContent).toBe('Total:');
      expect(cells[1]?.getAttribute('data-field')).toBe('value');
      expect(cells[1]?.textContent).toBe('500');
    });

    it('should render per-column cells with function values', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'count' }];
      const dataRows = [{ count: 10 }, { count: 20 }];
      const computeFn = vi.fn((data: unknown[]) => data.length);
      const rows: AggregationRowConfig[] = [
        {
          cells: { count: computeFn },
        },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      expect(computeFn).toHaveBeenCalledWith(dataRows, 'count', columns[0]);
      const cell = container.querySelector('[data-field="count"]');
      expect(cell?.textContent).toBe('2');
    });

    it('should use aggregator when specified', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'amount' }];
      const dataRows = [{ amount: 100 }, { amount: 200 }, { amount: 300 }];
      const rows: AggregationRowConfig[] = [
        {
          aggregators: { amount: 'sum' },
        },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      const cell = container.querySelector('[data-field="amount"]');
      expect(cell?.textContent).toBe('600');
    });

    it('should prioritize aggregator over static cells', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'value' }];
      const dataRows = [{ value: 50 }];
      const rows: AggregationRowConfig[] = [
        {
          aggregators: { value: 'sum' },
          cells: { value: 'ignored' },
        },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      const cell = container.querySelector('[data-field="value"]');
      expect(cell?.textContent).toBe('50'); // sum result, not 'ignored'
    });

    it('should render empty cell when no value is found', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'missing' }];
      const dataRows: unknown[] = [];
      const rows: AggregationRowConfig[] = [{}];

      renderAggregationRows(container, rows, columns, dataRows);

      const cell = container.querySelector('[data-field="missing"]');
      expect(cell?.textContent).toBe('');
    });

    it('should handle null and undefined values gracefully', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'nullField' }, { field: 'undefinedField' }];
      const dataRows: unknown[] = [];
      const rows: AggregationRowConfig[] = [
        {
          cells: { nullField: null, undefinedField: undefined },
        },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      const nullCell = container.querySelector('[data-field="nullField"]');
      const undefinedCell = container.querySelector('[data-field="undefinedField"]');
      expect(nullCell?.textContent).toBe('');
      expect(undefinedCell?.textContent).toBe('');
    });

    it('should render multiple aggregation rows', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'value' }];
      const dataRows = [{ value: 10 }];
      const rows: AggregationRowConfig[] = [
        { id: 'row1', cells: { value: 'Row 1' } },
        { id: 'row2', cells: { value: 'Row 2' } },
        { id: 'row3', cells: { value: 'Row 3' } },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      const allRows = container.querySelectorAll('.tbw-aggregation-row');
      expect(allRows.length).toBe(3);
      expect(allRows[0]?.getAttribute('data-aggregation-id')).toBe('row1');
      expect(allRows[1]?.getAttribute('data-aggregation-id')).toBe('row2');
      expect(allRows[2]?.getAttribute('data-aggregation-id')).toBe('row3');
    });

    it('should set role="presentation" on aggregation rows', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'a' }];
      const dataRows: unknown[] = [];
      const rows: AggregationRowConfig[] = [{ id: 'test' }];

      renderAggregationRows(container, rows, columns, dataRows);

      const row = container.querySelector('.tbw-aggregation-row');
      expect(row?.getAttribute('role')).toBe('presentation');
    });

    it('should handle custom aggregator function', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'scores' }];
      const dataRows = [{ scores: 10 }, { scores: 20 }, { scores: 30 }];
      const customAggregator = vi.fn((_rows: unknown[], field: string) => `Custom: ${field}`);
      const rows: AggregationRowConfig[] = [
        {
          aggregators: { scores: customAggregator },
        },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      expect(customAggregator).toHaveBeenCalled();
      const cell = container.querySelector('[data-field="scores"]');
      expect(cell?.textContent).toBe('Custom: scores');
    });

    it('should handle aggregator that returns null', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'empty' }];
      const dataRows: unknown[] = [];
      const nullAggregator = () => null;
      const rows: AggregationRowConfig[] = [
        {
          aggregators: { empty: nullAggregator },
        },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      const cell = container.querySelector('[data-field="empty"]');
      expect(cell?.textContent).toBe('');
    });

    it('should apply formatter when using object syntax with aggFunc', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'price' }];
      const dataRows = [{ price: 100 }, { price: 50.5 }];
      const formatter = vi.fn((value: unknown) => `$${(value as number).toFixed(2)}`);
      const rows: AggregationRowConfig[] = [
        {
          aggregators: {
            price: { aggFunc: 'sum', formatter },
          },
        },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      expect(formatter).toHaveBeenCalledWith(150.5, 'price', columns[0]);
      const cell = container.querySelector('[data-field="price"]');
      expect(cell?.textContent).toBe('$150.50');
    });

    it('should work with simple string aggregator (backward compat)', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'amount' }];
      const dataRows = [{ amount: 10 }, { amount: 20 }];
      const rows: AggregationRowConfig[] = [
        {
          aggregators: { amount: 'sum' },
        },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      const cell = container.querySelector('[data-field="amount"]');
      expect(cell?.textContent).toBe('30');
    });

    it('should work with custom function aggregator (backward compat)', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'items' }];
      const dataRows = [{ items: ['a', 'b'] }, { items: ['c'] }];
      const rows: AggregationRowConfig[] = [
        {
          aggregators: {
            items: (rows) => (rows as { items: string[] }[]).flatMap((r) => r.items).length,
          },
        },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      const cell = container.querySelector('[data-field="items"]');
      expect(cell?.textContent).toBe('3');
    });

    it('should use object syntax with custom function as aggFunc', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'count' }];
      const dataRows = [{ count: 1 }, { count: 2 }, { count: 3 }];
      const customAgg = (rows: unknown[]) => rows.length * 100;
      const formatter = (value: unknown) => `${value} items`;
      const rows: AggregationRowConfig[] = [
        {
          aggregators: {
            count: { aggFunc: customAgg, formatter },
          },
        },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      const cell = container.querySelector('[data-field="count"]');
      expect(cell?.textContent).toBe('300 items');
    });

    it('should not apply formatter when value is null', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'empty' }];
      const dataRows: unknown[] = [];
      const formatter = vi.fn((value: unknown) => `formatted: ${value}`);
      const nullAggregator = () => null;
      const rows: AggregationRowConfig[] = [
        {
          aggregators: { empty: { aggFunc: nullAggregator, formatter } },
        },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      expect(formatter).not.toHaveBeenCalled();
      const cell = container.querySelector('[data-field="empty"]');
      expect(cell?.textContent).toBe('');
    });

    it('should pass column config to formatter', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'value', header: 'Value Column' }];
      const dataRows = [{ value: 42 }];
      const formatter = vi.fn((_value: unknown, field: string, column?: { header?: string }) => {
        return `${column?.header}: ${_value}`;
      });
      const rows: AggregationRowConfig[] = [
        {
          aggregators: {
            value: { aggFunc: 'sum', formatter },
          },
        },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      expect(formatter).toHaveBeenCalledWith(42, 'value', columns[0]);
      const cell = container.querySelector('[data-field="value"]');
      expect(cell?.textContent).toBe('Value Column: 42');
    });

    // #region fullWidth with inline aggregates
    it('should render fullWidth row with inline aggregated values', () => {
      const container = document.createElement('div');
      const columns = [
        { field: 'name', header: 'Name' },
        { field: 'amount', header: 'Amount' },
      ];
      const dataRows = [
        { name: 'A', amount: 100 },
        { name: 'B', amount: 200 },
      ];
      const rows: AggregationRowConfig[] = [
        {
          fullWidth: true,
          label: 'Totals',
          aggregators: { amount: 'sum' },
        },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      const cell = container.querySelector('.tbw-aggregation-cell-full');
      expect(cell).not.toBeNull();
      // Label
      const label = cell?.querySelector('.tbw-aggregation-label');
      expect(label?.textContent).toBe('Totals');
      // Aggregates container
      const aggregates = cell?.querySelector('.tbw-aggregation-aggregates');
      expect(aggregates).not.toBeNull();
      const aggSpan = aggregates?.querySelector('[data-field="amount"]');
      expect(aggSpan?.textContent).toBe('Amount: 300');
    });

    it('should render fullWidth row with static cell values inline', () => {
      const container = document.createElement('div');
      const columns = [
        { field: 'category', header: 'Category' },
        { field: 'count', header: 'Count' },
      ];
      const dataRows: unknown[] = [];
      const rows: AggregationRowConfig[] = [
        {
          fullWidth: true,
          label: 'Summary',
          cells: { count: 42 },
        },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      const cell = container.querySelector('.tbw-aggregation-cell-full');
      const aggregates = cell?.querySelector('.tbw-aggregation-aggregates');
      expect(aggregates).not.toBeNull();
      const aggSpan = aggregates?.querySelector('[data-field="count"]');
      expect(aggSpan?.textContent).toBe('Count: 42');
    });

    it('should render fullWidth row with formatter in inline aggregates', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'price', header: 'Price' }];
      const dataRows = [{ price: 100 }, { price: 50.5 }];
      const formatter = vi.fn((value: unknown) => `$${(value as number).toFixed(2)}`);
      const rows: AggregationRowConfig[] = [
        {
          fullWidth: true,
          label: 'Total',
          aggregators: { price: { aggFunc: 'sum', formatter } },
        },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      const aggSpan = container.querySelector('.tbw-aggregation-aggregate[data-field="price"]');
      expect(aggSpan?.textContent).toBe('Price: $150.50');
    });

    it('should not show aggregates container when no aggregators or cells are defined', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'a' }];
      const dataRows: unknown[] = [];
      const rows: AggregationRowConfig[] = [{ fullWidth: true, label: 'Empty' }];

      renderAggregationRows(container, rows, columns, dataRows);

      const cell = container.querySelector('.tbw-aggregation-cell-full');
      const aggregates = cell?.querySelector('.tbw-aggregation-aggregates');
      expect(aggregates).toBeNull();
    });

    it('should use field name as header fallback in inline aggregates', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'myField' }]; // no header property
      const dataRows = [{ myField: 10 }];
      const rows: AggregationRowConfig[] = [
        {
          fullWidth: true,
          aggregators: { myField: 'sum' },
        },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      const aggSpan = container.querySelector('.tbw-aggregation-aggregate[data-field="myField"]');
      expect(aggSpan?.textContent).toBe('myField: 10');
    });

    it('should use global fullWidth when per-row fullWidth is not set', () => {
      const container = document.createElement('div');
      const columns = [
        { field: 'name', header: 'Name' },
        { field: 'value', header: 'Value' },
      ];
      const dataRows = [{ name: 'A', value: 100 }];
      const rows: AggregationRowConfig[] = [{ id: 'totals', label: 'Totals', aggregators: { value: 'sum' } }];

      // Pass globalFullWidth = true
      renderAggregationRows(container, rows, columns, dataRows, true);

      // Should render as fullWidth (single spanning cell)
      const fullCell = container.querySelector('.tbw-aggregation-cell-full');
      expect(fullCell).not.toBeNull();
      expect(fullCell?.querySelector('.tbw-aggregation-label')?.textContent).toBe('Totals');
    });

    it('should allow per-row fullWidth to override global fullWidth', () => {
      const container = document.createElement('div');
      const columns = [
        { field: 'name', header: 'Name' },
        { field: 'value', header: 'Value' },
      ];
      const dataRows = [{ name: 'A', value: 100 }];
      const rows: AggregationRowConfig[] = [
        // Global is true, but this row explicitly sets false
        { id: 'per-col', fullWidth: false, cells: { name: 'Label', value: 100 } },
      ];

      renderAggregationRows(container, rows, columns, dataRows, true);

      // Should render per-column cells (NOT fullWidth)
      const fullCell = container.querySelector('.tbw-aggregation-cell-full');
      expect(fullCell).toBeNull();
      const cells = container.querySelectorAll('.tbw-aggregation-cell');
      expect(cells.length).toBe(2);
    });

    it('should render per-column by default when global fullWidth is false', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'a' }, { field: 'b' }];
      const dataRows: unknown[] = [];
      const rows: AggregationRowConfig[] = [{}];

      // Explicit globalFullWidth = false (default behavior)
      renderAggregationRows(container, rows, columns, dataRows, false);

      const fullCell = container.querySelector('.tbw-aggregation-cell-full');
      expect(fullCell).toBeNull();
      const cells = container.querySelectorAll('.tbw-aggregation-cell');
      expect(cells.length).toBe(2);
    });
    // #endregion

    // #region Object.prototype field names (#1091)
    it('should not inherit Object.prototype properties as aggregators in per-column rows', () => {
      const container = document.createElement('div');
      const columns = [
        { field: 'constructor' },
        { field: 'toString' },
        { field: 'valueOf' },
        { field: 'hasOwnProperty' },
        { field: 'total' },
      ];
      const dataRows = [
        { constructor: 'a', toString: 'b', valueOf: 'c', hasOwnProperty: 'd', total: 10 },
        { total: 20 },
      ];
      const rows: AggregationRowConfig[] = [
        {
          id: 'totals',
          aggregators: { total: 'sum' },
        },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      expect(container.querySelector('[data-field="constructor"]')?.textContent).toBe('');
      expect(container.querySelector('[data-field="toString"]')?.textContent).toBe('');
      expect(container.querySelector('[data-field="valueOf"]')?.textContent).toBe('');
      expect(container.querySelector('[data-field="hasOwnProperty"]')?.textContent).toBe('');
      expect(container.querySelector('[data-field="total"]')?.textContent).toBe('30');
    });

    it('should not inherit Object.prototype properties as aggregators in fullWidth rows', () => {
      const container = document.createElement('div');
      const columns = [
        { field: 'constructor', header: 'Constructor' },
        { field: 'toString', header: 'ToString' },
        { field: 'total', header: 'Total' },
      ];
      const dataRows = [{ total: 10 }, { total: 25 }];
      const rows: AggregationRowConfig[] = [
        {
          fullWidth: true,
          label: 'Totals',
          aggregators: { total: 'sum' },
        },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      expect(container.querySelector('.tbw-aggregation-aggregate[data-field="constructor"]')).toBeNull();
      expect(container.querySelector('.tbw-aggregation-aggregate[data-field="toString"]')).toBeNull();
      expect(container.querySelector('.tbw-aggregation-aggregate[data-field="total"]')?.textContent).toBe('Total: 35');
    });

    it('should fall back to own cells entry when field matches Object.prototype and aggregators does not define it', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'constructor' }, { field: 'total' }];
      const dataRows = [{ total: 5 }, { total: 15 }];
      const rows: AggregationRowConfig[] = [
        {
          aggregators: { total: 'sum' },
          cells: { constructor: 'Totals' },
        },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      expect(container.querySelector('[data-field="constructor"]')?.textContent).toBe('Totals');
      expect(container.querySelector('[data-field="total"]')?.textContent).toBe('20');
    });

    it('should still use an explicit own aggregator configured for an Object.prototype field name', () => {
      const container = document.createElement('div');
      const columns = [{ field: 'constructor' }, { field: 'total' }];
      const dataRows = [
        { constructor: 'a', total: 5 },
        { constructor: 'b', total: 15 },
      ];
      const rows: AggregationRowConfig[] = [
        {
          aggregators: { constructor: 'count', total: 'sum' },
        },
      ];

      renderAggregationRows(container, rows, columns, dataRows);

      expect(container.querySelector('[data-field="constructor"]')?.textContent).toBe('2');
      expect(container.querySelector('[data-field="total"]')?.textContent).toBe('20');
    });
    // #endregion
  });
});
