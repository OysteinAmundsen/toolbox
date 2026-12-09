import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { validatePluginConfigRules } from '../../core/internal/validate-config';
import { SelectionPlugin } from './selection-plugin';

// Tests use `any` for flexibility with mock grid objects.

describe('SelectionPlugin', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  const createMockGrid = (rows: any[] = [], columns: any[] = []) => {
    // Create a real DOM element that plugins can query
    const grid = document.createElement('div');
    grid.className = 'tbw-grid';

    // Add a container element
    const container = document.createElement('div');
    container.className = 'tbw-grid-root';
    grid.appendChild(container);

    // Add mock properties and methods
    Object.assign(grid, {
      rows,
      columns,
      _visibleColumns: columns.filter((c: any) => !c.hidden),
      gridConfig: {},
      focusRow: 0,
      focusCol: 0,
      disconnectSignal: new AbortController().signal,
      requestRender: vi.fn(),
      requestAfterRender: vi.fn(),
      forceLayout: vi.fn().mockResolvedValue(undefined),
      getPlugin: vi.fn(),
      getPluginByName: vi.fn(),
      setAttribute: vi.fn(),
      query: vi.fn().mockReturnValue([]),
      queryPlugins: vi.fn().mockReturnValue([]),
      _hostElement: grid,
    });

    // Override dispatchEvent to track calls
    grid.dispatchEvent = vi.fn();

    return grid as any;
  };

  describe('lifecycle', () => {
    it('should initialize with default cell mode', () => {
      const plugin = new SelectionPlugin({});
      plugin.attach(createMockGrid());

      expect(plugin['config'].mode).toBe('cell');
    });

    it('should initialize with configured mode', () => {
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(createMockGrid());

      expect(plugin['config'].mode).toBe('row');
    });

    it('should clear state on detach', () => {
      const plugin = new SelectionPlugin({ mode: 'range' });
      plugin.attach(createMockGrid());

      plugin['selected'].add(0);
      plugin['selected'].add(1);
      plugin['ranges'].push({ startRow: 0, startCol: 0, endRow: 1, endCol: 1 });
      plugin['selectedCell'] = { row: 0, col: 0 };

      plugin.detach();

      expect(plugin['selected'].size).toBe(0);
      expect(plugin['ranges'].length).toBe(0);
      expect(plugin['selectedCell']).toBeNull();
    });
  });

  describe('cell mode', () => {
    it('should select cell on click', () => {
      const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'cell' });
      plugin.attach(mockGrid);

      plugin.onCellClick({
        rowIndex: 0,
        colIndex: 0,
        field: 'name',
        value: 'Test',
        row: { id: 1 },
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click'),
      });

      expect(plugin.getSelection().ranges[0]?.from).toEqual({ row: 0, col: 0 });
      expect(mockGrid.dispatchEvent).toHaveBeenCalled();
    });

    it('should emit selection-change event on click', () => {
      const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'cell' });
      plugin.attach(mockGrid);

      plugin.onCellClick({
        rowIndex: 2,
        colIndex: 3,
        field: 'name',
        value: 'Test',
        row: { id: 1 },
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click'),
      });

      const dispatchedEvent = mockGrid.dispatchEvent.mock.calls[0][0];
      expect(dispatchedEvent.type).toBe('selection-change');
      expect(dispatchedEvent.detail.mode).toBe('cell');
      expect(dispatchedEvent.detail.ranges[0]).toEqual({
        from: { row: 2, col: 3 },
        to: { row: 2, col: 3 },
      });
    });
  });

  describe('row mode', () => {
    it('should select row on click', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      plugin.onCellClick({
        rowIndex: 1,
        colIndex: 0,
        field: 'name',
        value: 'Test',
        row: rows[1],
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click'),
      });

      expect(plugin.getSelection().ranges.map((r) => r.from.row)).toEqual([1]);
    });

    it('should emit selection-change with row range', () => {
      const rows = [{ id: 1 }];
      const columns = [{ field: 'a' }, { field: 'b' }, { field: 'c' }];
      const mockGrid = createMockGrid(rows, columns);
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      plugin.onCellClick({
        rowIndex: 0,
        colIndex: 1,
        field: 'b',
        value: 'Test',
        row: rows[0],
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click'),
      });

      const dispatchedEvent = mockGrid.dispatchEvent.mock.calls[0][0];
      expect(dispatchedEvent.detail.mode).toBe('row');
      expect(dispatchedEvent.detail.ranges[0]).toEqual({
        from: { row: 0, col: 0 },
        to: { row: 0, col: 2 },
      });
    });

    it('should replace selection on plain click', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      // First click
      plugin.onCellClick({
        rowIndex: 0,
        colIndex: 0,
        field: 'name',
        value: 'Test',
        row: rows[0],
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click'),
      });

      // Second click
      plugin.onCellClick({
        rowIndex: 2,
        colIndex: 0,
        field: 'name',
        value: 'Test',
        row: rows[2],
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click'),
      });

      expect(plugin.getSelection().ranges.map((r) => r.from.row)).toEqual([2]);
    });

    it('should toggle row with Ctrl+Click', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      // Click row 0
      plugin.onCellClick({
        rowIndex: 0,
        colIndex: 0,
        field: 'name',
        value: 'Test',
        row: rows[0],
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click'),
      });

      // Ctrl+Click row 2, should toggle on
      plugin.onCellClick({
        rowIndex: 2,
        colIndex: 0,
        field: 'name',
        value: 'Test',
        row: rows[2],
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click', { ctrlKey: true }),
      });

      expect(plugin.getSelectedRowIndices()).toEqual([0, 2]);

      // Ctrl+Click row 0, should toggle off
      plugin.onCellClick({
        rowIndex: 0,
        colIndex: 0,
        field: 'name',
        value: 'Test',
        row: rows[0],
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click', { ctrlKey: true }),
      });

      expect(plugin.getSelectedRowIndices()).toEqual([2]);
    });

    it('should range-select with Shift+Click', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }];
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      // Click row 1 to set anchor
      plugin.onCellClick({
        rowIndex: 1,
        colIndex: 0,
        field: 'name',
        value: 'Test',
        row: rows[1],
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click'),
      });

      // Shift+Click row 3, should select 1,2,3
      plugin.onCellClick({
        rowIndex: 3,
        colIndex: 0,
        field: 'name',
        value: 'Test',
        row: rows[3],
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click', { shiftKey: true }),
      });

      expect(plugin.getSelectedRowIndices()).toEqual([1, 2, 3]);
    });

    it('should select all rows with selectAll()', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      plugin.selectAll();

      expect(plugin.getSelectedRowIndices()).toEqual([0, 1, 2]);
    });

    it('selectAll() resolves the row axis for array modes and honours isSelectable (#489)', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: ['row', 'column'], isSelectable: (row: any) => row.id !== 2 });
      plugin.attach(mockGrid);

      plugin.selectAll();

      expect(plugin.getSelectedRowIndices()).toEqual([0, 2]);
      expect(mockGrid.dispatchEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'selection-change' }));
    });

    it('selectAll() spans only visible columns for [range, column] mode (#489)', () => {
      const rows = [{ id: 1 }, { id: 2 }];
      const mockGrid = createMockGrid(rows, [{ field: 'a' }, { field: 'b', hidden: true }, { field: 'c' }]);
      const plugin = new SelectionPlugin({ mode: ['range', 'column'] });
      plugin.attach(mockGrid);

      plugin.selectAll();

      expect(plugin.getSelection().ranges).toEqual([{ from: { row: 0, col: 0 }, to: { row: 1, col: 1 } }]);
    });

    it('should select specific rows with selectRows()', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      plugin.selectRows([0, 2, 3]);

      expect(plugin.getSelectedRowIndices()).toEqual([0, 2, 3]);
    });

    it('should inject checkbox column when checkbox: true', () => {
      const columns = [{ field: 'name' }, { field: 'age' }];
      const mockGrid = createMockGrid([], columns);
      const plugin = new SelectionPlugin({ mode: 'row', checkbox: true });
      plugin.attach(mockGrid);

      const result = plugin.processColumns(columns);

      expect(result.length).toBe(3);
      expect(result[0].field).toBe('__tbw_checkbox');
      expect(result[0].utility).toBe(true);
      expect(result[0].checkboxColumn).toBe(true);
    });

    it('pins the checkbox after existing left-pinned utility columns', () => {
      const columns = [
        { field: 'expand', header: ' ', width: 40, pinned: 'left', utility: true },
        { field: 'settlementId', header: 'Settlement ID' },
      ];
      const mockGrid = createMockGrid([], columns);
      const plugin = new SelectionPlugin({ mode: 'row', checkbox: true });
      plugin.attach(mockGrid);

      const result = plugin.processColumns(columns);

      expect(result.map((column) => column.field)).toEqual(['expand', '__tbw_checkbox', 'settlementId']);
      expect(result[1].pinned).toBe('left');
    });

    it('should render the select-all checkbox inside a label so the whole cell is a target', () => {
      const columns = [{ field: 'name' }];
      const mockGrid = createMockGrid([], columns);
      const plugin = new SelectionPlugin({ mode: 'row', checkbox: true });
      plugin.attach(mockGrid);

      const [checkboxColumn] = plugin.processColumns(columns);
      const header = checkboxColumn.headerRenderer?.({} as never) as HTMLElement;

      // A label forwards the pointer to the checkbox natively, which is what
      // gives the control a 24px target without inflating the box (SC 2.5.8).
      expect(header.tagName).toBe('LABEL');
      expect(header.querySelector('.tbw-select-all-checkbox')).not.toBeNull();
    });

    it('should give the select-all checkbox an accessible name via the wrapping label', () => {
      const columns = [{ field: 'name' }];
      const mockGrid = createMockGrid([], columns);
      const plugin = new SelectionPlugin({ mode: 'row', checkbox: true });
      plugin.attach(mockGrid);

      const [checkboxColumn] = plugin.processColumns(columns);
      const header = checkboxColumn.headerRenderer?.({} as never) as HTMLElement;

      // Doubles as the columnheader's screen-reader text (axe `empty-table-header`).
      const srText = header.querySelector('.tbw-sr-only');
      expect(srText?.textContent).toBe('Select all rows');
    });

    it('should give each row checkbox an accessible name', () => {
      const columns = [{ field: 'name' }];
      const mockGrid = createMockGrid([{ id: 1 }], columns);
      const plugin = new SelectionPlugin({ mode: 'row', checkbox: true });
      plugin.attach(mockGrid);

      const [checkboxColumn] = plugin.processColumns(columns);
      const cellEl = document.createElement('div');
      cellEl.setAttribute('data-row', '4');
      const checkbox = checkboxColumn.renderer?.({ cellEl } as never) as HTMLElement;

      expect(checkbox.getAttribute('aria-label')).toBe('Select row 5');
    });

    it('should toggle row on checkbox column click', () => {
      const rows = [{ id: 1 }, { id: 2 }];
      const columns = [{ field: 'name', checkboxColumn: true }];
      const mockGrid = createMockGrid(rows, columns);
      const plugin = new SelectionPlugin({ mode: 'row', checkbox: true });
      plugin.attach(mockGrid);

      // Click on checkbox column cell (toggle on)
      plugin.onCellClick({
        rowIndex: 0,
        colIndex: 0,
        field: '__tbw_checkbox',
        value: undefined,
        row: rows[0],
        column: columns[0],
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click'),
      });

      expect(plugin.getSelectedRowIndices()).toEqual([0]);

      // Click on checkbox column cell again (toggle off)
      plugin.onCellClick({
        rowIndex: 0,
        colIndex: 0,
        field: '__tbw_checkbox',
        value: undefined,
        row: rows[0],
        column: columns[0],
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click'),
      });

      expect(plugin.getSelectedRowIndices()).toEqual([]);
    });
  });

  describe('triggerOn option', () => {
    it('should default to click trigger', () => {
      const plugin = new SelectionPlugin({ mode: 'cell' });
      plugin.attach(createMockGrid([{ id: 1 }], [{ field: 'name' }]));

      expect(plugin['config'].triggerOn).toBe('click');
    });

    it('should select on single-click when triggerOn is click (default)', () => {
      const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'cell' });
      plugin.attach(mockGrid);

      plugin.onCellClick({
        rowIndex: 0,
        colIndex: 0,
        field: 'name',
        value: 'Test',
        row: { id: 1 },
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click'),
      });

      expect(plugin.getSelection().ranges.length).toBe(1);
    });

    it('should NOT select on single-click when triggerOn is dblclick', () => {
      const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'cell', triggerOn: 'dblclick' });
      plugin.attach(mockGrid);

      plugin.onCellClick({
        rowIndex: 0,
        colIndex: 0,
        field: 'name',
        value: 'Test',
        row: { id: 1 },
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click'),
      });

      expect(plugin.getSelection().ranges.length).toBe(0);
    });

    it('should select on double-click when triggerOn is dblclick', () => {
      const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'cell', triggerOn: 'dblclick' });
      plugin.attach(mockGrid);

      plugin.onCellClick({
        rowIndex: 0,
        colIndex: 0,
        field: 'name',
        value: 'Test',
        row: { id: 1 },
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('dblclick'),
      });

      expect(plugin.getSelection().ranges.length).toBe(1);
      expect(plugin.getSelection().ranges[0]?.from).toEqual({ row: 0, col: 0 });
    });

    it('should work with row mode and dblclick trigger', () => {
      const rows = [{ id: 1 }, { id: 2 }];
      const columns = [{ field: 'a' }, { field: 'b' }];
      const mockGrid = createMockGrid(rows, columns);
      const plugin = new SelectionPlugin({ mode: 'row', triggerOn: 'dblclick' });
      plugin.attach(mockGrid);

      // Single-click should NOT select
      plugin.onCellClick({
        rowIndex: 0,
        colIndex: 0,
        field: 'a',
        value: 'Test',
        row: rows[0],
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click'),
      });

      expect(plugin.getSelection().ranges.length).toBe(0);

      // Double-click SHOULD select
      plugin.onCellClick({
        rowIndex: 1,
        colIndex: 0,
        field: 'a',
        value: 'Test',
        row: rows[1],
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('dblclick'),
      });

      expect(plugin.getSelection().ranges.length).toBe(1);
      expect(plugin.getSelection().ranges[0]?.from.row).toBe(1);
    });

    it('should warn when triggerOn: dblclick is used with range mode', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {
        /* noop */
      });
      const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'range', triggerOn: 'dblclick' });
      plugin.attach(mockGrid);

      // Validation is now done via manifest configRules, not in attach()
      validatePluginConfigRules([plugin]);

      expect(warnSpy).toHaveBeenCalledOnce();
      expect(warnSpy.mock.calls[0]?.[0]).toContain('[SelectionPlugin]');
      expect(warnSpy.mock.calls[0]?.[0]).toContain('triggerOn');
      expect(warnSpy.mock.calls[0]?.[0]).toContain('range');

      warnSpy.mockRestore();
    });

    it('should NOT warn when triggerOn: dblclick is used with cell mode', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {
        /* noop */
      });
      const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'cell', triggerOn: 'dblclick' });
      plugin.attach(mockGrid);

      // Validation is now done via manifest configRules, not in attach()
      validatePluginConfigRules([plugin]);

      expect(warnSpy).not.toHaveBeenCalled();

      warnSpy.mockRestore();
    });

    it('should NOT warn when triggerOn: dblclick is used with row mode', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {
        /* noop */
      });
      const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'row', triggerOn: 'dblclick' });
      plugin.attach(mockGrid);

      // Validation is now done via manifest configRules, not in attach()
      validatePluginConfigRules([plugin]);

      expect(warnSpy).not.toHaveBeenCalled();

      warnSpy.mockRestore();
    });
  });

  describe('range mode', () => {
    it('should select single cell as range on click', () => {
      const rows = [{ id: 1 }];
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'range' });
      plugin.attach(mockGrid);

      plugin.onCellClick({
        rowIndex: 0,
        colIndex: 0,
        field: 'name',
        value: 'Test',
        row: rows[0],
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click'),
      });

      expect(plugin.getSelection().ranges).toEqual([{ from: { row: 0, col: 0 }, to: { row: 0, col: 0 } }]);
    });

    it('should extend range with shift+click', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
      const columns = [{ field: 'a' }, { field: 'b' }, { field: 'c' }];
      const mockGrid = createMockGrid(rows, columns);
      const plugin = new SelectionPlugin({ mode: 'range' });
      plugin.attach(mockGrid);

      // First click to set anchor
      plugin.onCellClick({
        rowIndex: 0,
        colIndex: 0,
        field: 'a',
        value: 'Test',
        row: rows[0],
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click'),
      });

      // Shift+click to extend
      plugin.onCellClick({
        rowIndex: 2,
        colIndex: 2,
        field: 'c',
        value: 'Test',
        row: rows[2],
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click', { shiftKey: true }),
      });

      const ranges = plugin.getSelection().ranges;
      expect(ranges.length).toBe(1);
      expect(ranges[0]).toEqual({
        from: { row: 0, col: 0 },
        to: { row: 2, col: 2 },
      });
    });

    it('should add new range with ctrl+click', () => {
      const rows = [{ id: 1 }, { id: 2 }];
      const columns = [{ field: 'a' }, { field: 'b' }];
      const mockGrid = createMockGrid(rows, columns);
      const plugin = new SelectionPlugin({ mode: 'range' });
      plugin.attach(mockGrid);

      // First click
      plugin.onCellClick({
        rowIndex: 0,
        colIndex: 0,
        field: 'a',
        value: 'Test',
        row: rows[0],
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click'),
      });

      // Ctrl+click to add
      plugin.onCellClick({
        rowIndex: 1,
        colIndex: 1,
        field: 'b',
        value: 'Test',
        row: rows[1],
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click', { ctrlKey: true }),
      });

      const ranges = plugin.getSelection().ranges;
      expect(ranges.length).toBe(2);
    });
  });

  describe('keyboard navigation', () => {
    it('should clear selection on Escape in cell mode', () => {
      const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'cell' });
      plugin.attach(mockGrid);

      plugin['selectedCell'] = { row: 0, col: 0 };

      const handled = plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'Escape' }));

      expect(handled).toBe(true);
      expect(plugin.getSelection().ranges.length).toBe(0);
    });

    it('should clear selection on Escape in row mode', () => {
      const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      plugin['selected'].add(0);

      const handled = plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'Escape' }));

      expect(handled).toBe(true);
      expect(plugin.getSelection().ranges.map((r) => r.from.row)).toEqual([]);
    });

    it('should clear selection on Escape in range mode', () => {
      const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'range' });
      plugin.attach(mockGrid);

      plugin['ranges'].push({ startRow: 0, startCol: 0, endRow: 1, endCol: 1 });

      const handled = plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'Escape' }));

      expect(handled).toBe(true);
      expect(plugin.getSelection().ranges).toEqual([]);
    });

    it('should defer Escape to EditingPlugin when editing is active', () => {
      const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }]);
      // Mock query to report editing is active
      mockGrid.query = vi.fn().mockReturnValue([true]);

      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);
      plugin['selected'].add(0);

      const handled = plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'Escape' }));

      expect(handled).toBe(false);
      // Selection should NOT be cleared — EditingPlugin should handle Escape first
      expect(plugin['selected'].size).toBe(1);
    });

    it('should select all with Ctrl+A in range mode', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
      const columns = [{ field: 'a' }, { field: 'b' }];
      const mockGrid = createMockGrid(rows, columns);
      const plugin = new SelectionPlugin({ mode: 'range' });
      plugin.attach(mockGrid);

      const handled = plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true }));

      expect(handled).toBe(true);
      const ranges = plugin.getSelection().ranges;
      expect(ranges.length).toBe(1);
      expect(ranges[0]).toEqual({
        from: { row: 0, col: 0 },
        to: { row: 2, col: 1 },
      });
    });

    it('should select all with Ctrl+A when event.key is uppercase', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      const handled = plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'A', ctrlKey: true }));

      expect(handled).toBe(true);
      expect(plugin.getSelectedRowIndices()).toEqual([0, 1, 2]);
    });

    it('should not select all with Ctrl+Shift+A', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      const handled = plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'A', ctrlKey: true, shiftKey: true }));

      expect(handled).toBe(false);
      expect(plugin.getSelectedRowIndices()).toEqual([]);
    });

    it('should select all rows with Ctrl+A in row mode', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      const handled = plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true }));

      expect(handled).toBe(true);
      expect(plugin.getSelectedRowIndices()).toEqual([0, 1, 2]);
    });

    it('should not extend selection with Shift+Tab in range mode', () => {
      const rows = [{ id: 1 }, { id: 2 }];
      const columns = [{ field: 'a' }, { field: 'b' }];
      const mockGrid = createMockGrid(rows, columns);
      const plugin = new SelectionPlugin({ mode: 'range' });
      plugin.attach(mockGrid);

      // Set an anchor (simulating previous selection)
      plugin['cellAnchor'] = { row: 0, col: 0 };

      // Press Shift+Tab
      plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true }));

      // The pendingKeyboardUpdate should have shiftKey: false (Tab doesn't extend)
      expect(plugin['pendingKeyboardUpdate']).toEqual({ shiftKey: false });
    });

    it('should extend selection with Shift+Arrow in range mode', () => {
      const rows = [{ id: 1 }, { id: 2 }];
      const columns = [{ field: 'a' }, { field: 'b' }];
      const mockGrid = createMockGrid(rows, columns);
      const plugin = new SelectionPlugin({ mode: 'range' });
      plugin.attach(mockGrid);

      // Press Shift+ArrowRight
      plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true }));

      // The pendingKeyboardUpdate should have shiftKey: true (Arrow extends)
      expect(plugin['pendingKeyboardUpdate']).toEqual({ shiftKey: true });
    });

    it('should set pendingRowKeyUpdate with Shift+ArrowDown in row mode', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      mockGrid._focusRow = 0;
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true }));

      expect(plugin['pendingRowKeyUpdate']).toEqual({ shiftKey: true });
      expect(plugin['anchor']).toBe(0); // Anchor captured synchronously
      expect(plugin['explicitSelection']).toBe(true);
    });

    it('should extend row selection from anchor to focusRow in afterRender', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      mockGrid._focusRow = 1;
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      // Simulate: anchor at row 1, then Shift+ArrowDown twice → focus moves to row 3
      plugin['anchor'] = 1;
      plugin['selected'].add(1);
      plugin['lastSyncedFocusRow'] = 1;
      mockGrid._focusRow = 3; // Grid moved focus
      plugin['pendingRowKeyUpdate'] = { shiftKey: true };
      plugin['explicitSelection'] = true;

      plugin.afterRender();

      expect(plugin['selected'].has(1)).toBe(true);
      expect(plugin['selected'].has(2)).toBe(true);
      expect(plugin['selected'].has(3)).toBe(true);
      expect(plugin['selected'].size).toBe(3);
      // Anchor should remain at 1, not be overwritten
      expect(plugin['anchor']).toBe(1);
    });

    it('should single-select in afterRender for plain ArrowDown (no Shift)', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      mockGrid._focusRow = 0;
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      plugin['anchor'] = 0;
      plugin['selected'].add(0);
      plugin['lastSyncedFocusRow'] = 0;
      mockGrid._focusRow = 1; // Grid moved focus
      plugin['pendingRowKeyUpdate'] = { shiftKey: false };
      plugin['explicitSelection'] = true;

      plugin.afterRender();

      expect(plugin['selected'].size).toBe(1);
      expect(plugin['selected'].has(1)).toBe(true);
      expect(plugin['anchor']).toBe(1); // Anchor resets on plain nav
    });

    it('should handle Shift+PageDown in row mode', () => {
      const rows = Array.from({ length: 30 }, (_, i) => ({ id: i }));
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      mockGrid._focusRow = 5;
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'PageDown', shiftKey: true }));

      expect(plugin['pendingRowKeyUpdate']).toEqual({ shiftKey: true });
      expect(plugin['anchor']).toBe(5);
      expect(plugin['explicitSelection']).toBe(true);
    });

    it('should handle Shift+Ctrl+Home in row mode', () => {
      const rows = Array.from({ length: 10 }, (_, i) => ({ id: i }));
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      mockGrid._focusRow = 5;
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'Home', shiftKey: true, ctrlKey: true }));

      expect(plugin['pendingRowKeyUpdate']).toEqual({ shiftKey: true });
      expect(plugin['anchor']).toBe(5);
    });

    it('should extend row selection to the last row with Shift+Ctrl+ArrowDown (#493)', () => {
      const rows = Array.from({ length: 10 }, (_, i) => ({ id: i }));
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      mockGrid._focusRow = 5;
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, ctrlKey: true }));
      expect(plugin['pendingRowKeyUpdate']).toEqual({ shiftKey: true });
      expect(plugin['anchor']).toBe(5);

      // Core keyboard handler jumps focus to the last row
      mockGrid._focusRow = 9;
      plugin.afterRender();
      expect([...plugin['selected']].sort((a, b) => a - b)).toEqual([5, 6, 7, 8, 9]);
      expect(plugin['anchor']).toBe(5);
    });

    it('should extend range selection with Shift+Meta+ArrowUp (#493)', () => {
      const rows = [{ id: 1 }, { id: 2 }];
      const mockGrid = createMockGrid(rows, [{ field: 'a' }]);
      mockGrid._focusRow = 1;
      mockGrid._focusCol = 0;
      const plugin = new SelectionPlugin({ mode: 'range' });
      plugin.attach(mockGrid);

      plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'ArrowUp', shiftKey: true, metaKey: true }));

      expect(plugin['pendingKeyboardUpdate']).toEqual({ shiftKey: true });
      expect(plugin['cellAnchor']).toEqual({ row: 1, col: 0 });
    });

    it('should not set pendingRowKeyUpdate for non-nav keys in row mode', () => {
      const rows = [{ id: 1 }, { id: 2 }];
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      mockGrid._focusRow = 0;
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      // ArrowLeft/Right don't change row, shouldn't trigger row selection
      plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true }));

      expect(plugin['pendingRowKeyUpdate']).toBeNull();
    });

    it('should not extend selection with Shift when multiSelect is false', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      mockGrid._focusRow = 0;
      const plugin = new SelectionPlugin({ mode: 'row', multiSelect: false });
      plugin.attach(mockGrid);

      plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true }));

      // Should still navigate but shiftKey should be false (multiSelect disabled)
      expect(plugin['pendingRowKeyUpdate']).toEqual({ shiftKey: false });
    });

    it('should preserve anchor across multiple Shift+Arrow presses', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }];
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      mockGrid._focusRow = 1;
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      // First Shift+ArrowDown: sets anchor to 1
      plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true }));
      expect(plugin['anchor']).toBe(1);

      // Process in afterRender (grid moved focus to 2)
      mockGrid._focusRow = 2;
      plugin.afterRender();
      expect(plugin['selected'].size).toBe(2); // rows 1, 2

      // Second Shift+ArrowDown: anchor should still be 1
      plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true }));
      expect(plugin['anchor']).toBe(1); // Not overwritten

      // Process in afterRender (grid moved focus to 3)
      mockGrid._focusRow = 3;
      plugin.afterRender();
      expect(plugin['selected'].size).toBe(3); // rows 1, 2, 3
      expect(plugin['anchor']).toBe(1);
    });
  });

  describe('APG Shift+Space / Ctrl+Space in range mode (#492)', () => {
    const rows = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
    const columns = [{ field: 'a' }, { field: 'b' }, { field: 'c' }];
    const space = (init: KeyboardEventInit = {}) =>
      new KeyboardEvent('keydown', { key: ' ', cancelable: true, ...init });

    const setup = (mode: any = 'range', focus = { row: 1, col: 1 }) => {
      const mockGrid = createMockGrid(rows, columns);
      mockGrid._focusRow = focus.row;
      mockGrid._focusCol = focus.col;
      const plugin = new SelectionPlugin({ mode });
      plugin.attach(mockGrid);
      return { mockGrid, plugin };
    };

    it('Shift+Space selects the focused row across all visible columns', () => {
      const { plugin } = setup();
      const event = space({ shiftKey: true });

      expect(plugin.onKeyDown(event)).toBe(true);
      expect(event.defaultPrevented).toBe(true);
      expect(plugin.getSelection().ranges).toEqual([{ from: { row: 1, col: 0 }, to: { row: 1, col: 2 } }]);
    });

    it('Shift+Space widens every row spanned by the active range', () => {
      const { plugin } = setup();
      plugin['activeRange'] = { startRow: 2, startCol: 1, endRow: 0, endCol: 1 };

      plugin.onKeyDown(space({ shiftKey: true }));

      expect(plugin.getSelection().ranges).toEqual([{ from: { row: 0, col: 0 }, to: { row: 2, col: 2 } }]);
    });

    it('Shift+Arrow after Shift+Space extends from the far corner', () => {
      const { mockGrid, plugin } = setup('range', { row: 1, col: 2 });
      plugin.onKeyDown(space({ shiftKey: true }));

      plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true }));
      mockGrid._focusRow = 2;
      plugin.afterRender();

      expect(plugin.getSelection().ranges).toEqual([{ from: { row: 1, col: 0 }, to: { row: 2, col: 2 } }]);
    });

    it('Shift+Arrow after Shift+Space from an interior column keeps every column', () => {
      const { mockGrid, plugin } = setup('range', { row: 1, col: 1 });
      plugin.onKeyDown(space({ shiftKey: true }));

      plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true }));
      mockGrid._focusRow = 2;
      plugin.afterRender();
      plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true }));
      mockGrid._focusRow = 3;
      plugin.afterRender();

      expect(plugin.getSelection().ranges).toEqual([{ from: { row: 1, col: 0 }, to: { row: 3, col: 2 } }]);
    });

    it('Shift+Arrow after Ctrl+Space from an interior row keeps every row', () => {
      const { mockGrid, plugin } = setup('range', { row: 1, col: 1 });
      plugin.onKeyDown(space({ ctrlKey: true }));

      plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true }));
      mockGrid._focusCol = 2;
      plugin.afterRender();

      expect(plugin.getSelection().ranges).toEqual([{ from: { row: 0, col: 1 }, to: { row: 3, col: 2 } }]);
    });

    it('Ctrl+Space selects the focused column across all rows', () => {
      const { plugin } = setup();

      expect(plugin.onKeyDown(space({ ctrlKey: true }))).toBe(true);
      expect(plugin.getSelection().ranges).toEqual([{ from: { row: 0, col: 1 }, to: { row: 3, col: 1 } }]);
    });

    it('Cmd+Space widens every column spanned by the active range', () => {
      const { plugin } = setup();
      plugin['activeRange'] = { startRow: 1, startCol: 0, endRow: 1, endCol: 1 };

      plugin.onKeyDown(space({ metaKey: true }));

      expect(plugin.getSelection().ranges).toEqual([{ from: { row: 0, col: 0 }, to: { row: 3, col: 1 } }]);
    });

    it('Ctrl+Space defers to the column axis in [range, column] mode', () => {
      const { plugin } = setup(['range', 'column']);

      expect(plugin.onKeyDown(space({ ctrlKey: true }))).toBe(true);
      expect(plugin.getSelection().ranges).toEqual([]);
      expect(plugin.getSelectedColumns()).toEqual(['b']);
    });

    it('Shift+Space still selects rows in [range, column] mode', () => {
      const { plugin } = setup(['range', 'column']);

      expect(plugin.onKeyDown(space({ shiftKey: true }))).toBe(true);
      expect(plugin.getSelection().ranges).toEqual([{ from: { row: 1, col: 0 }, to: { row: 1, col: 2 } }]);
    });

    it('ignores the chords when the key comes from a form field', () => {
      const { plugin } = setup();
      const input = document.createElement('input');
      document.body.appendChild(input);
      const event = space({ shiftKey: true, bubbles: true });
      input.addEventListener('keydown', (e) => plugin.onKeyDown(e as KeyboardEvent));
      input.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(false);
      expect(plugin.getSelection().ranges).toEqual([]);
    });

    it('ignores the chords while an edit is open', () => {
      const { mockGrid, plugin } = setup();
      mockGrid.query = vi.fn().mockReturnValue([true]);

      expect(plugin.onKeyDown(space({ shiftKey: true }))).toBe(false);
      expect(plugin.onKeyDown(space({ ctrlKey: true }))).toBe(false);
      expect(plugin.getSelection().ranges).toEqual([]);
    });

    it('[range, column] mode: column chords defer to form fields and open edits', () => {
      const { mockGrid, plugin } = setup(['range', 'column']);
      const input = document.createElement('input');
      document.body.appendChild(input);
      const event = space({ ctrlKey: true, bubbles: true });
      input.addEventListener('keydown', (e) => plugin.onKeyDown(e as KeyboardEvent));
      input.dispatchEvent(event);
      input.remove();

      expect(event.defaultPrevented).toBe(false);
      expect(plugin.getSelectedColumns()).toEqual([]);

      mockGrid.query = vi.fn().mockReturnValue([true]);
      expect(plugin.onKeyDown(space({ ctrlKey: true }))).toBe(false);
      expect(plugin.getSelectedColumns()).toEqual([]);
    });

    it('does not handle Space in other modes or Ctrl+Shift+Space', () => {
      const { plugin } = setup();
      expect(plugin.onKeyDown(space({ ctrlKey: true, shiftKey: true }))).toBe(false);
      expect(plugin.onKeyDown(space())).toBe(false);

      const cell = setup('cell').plugin;
      expect(cell.onKeyDown(space({ shiftKey: true }))).toBe(false);
    });

    it('announces through the rangeSpanSelected message', () => {
      vi.useFakeTimers();
      try {
        const { mockGrid, plugin } = setup();
        const rangeSpanSelected = vi.fn().mockReturnValue('msg');
        mockGrid.effectiveConfig = { a11y: { messages: { rangeSpanSelected } } };
        plugin['activeRange'] = { startRow: 0, startCol: 0, endRow: 2, endCol: 0 };

        plugin.onKeyDown(space({ shiftKey: true }));
        vi.advanceTimersByTime(200);

        expect(rangeSpanSelected).toHaveBeenCalledWith('row', 3);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('mouse drag selection (range mode)', () => {
    it('should start drag on mousedown', () => {
      const rows = [{ id: 1 }];
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'range' });
      plugin.attach(mockGrid);

      plugin.onCellMouseDown({
        rowIndex: 0,
        colIndex: 0,
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('mousedown'),
      });

      expect(plugin['isDragging']).toBe(true);
      expect(plugin['cellAnchor']).toEqual({ row: 0, col: 0 });
    });

    it('should not start drag in non-range mode', () => {
      const rows = [{ id: 1 }];
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'cell' });
      plugin.attach(mockGrid);

      plugin.onCellMouseDown({
        rowIndex: 0,
        colIndex: 0,
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('mousedown'),
      });

      expect(plugin['isDragging']).toBe(false);
    });

    it('should extend range on mousemove during drag', () => {
      const rows = [{ id: 1 }, { id: 2 }];
      const columns = [{ field: 'a' }, { field: 'b' }];
      const mockGrid = createMockGrid(rows, columns);
      const plugin = new SelectionPlugin({ mode: 'range' });
      plugin.attach(mockGrid);

      // Start drag
      plugin.onCellMouseDown({
        rowIndex: 0,
        colIndex: 0,
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('mousedown'),
      });

      // Move to another cell
      plugin.onCellMouseMove({
        rowIndex: 1,
        colIndex: 1,
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('mousemove'),
      });

      const ranges = plugin.getSelection().ranges;
      expect(ranges[0]).toEqual({
        from: { row: 0, col: 0 },
        to: { row: 1, col: 1 },
      });
    });

    it('should stop drag on mouseup', () => {
      const rows = [{ id: 1 }];
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'range' });
      plugin.attach(mockGrid);

      plugin['isDragging'] = true;

      plugin.onCellMouseUp({
        rowIndex: 0,
        colIndex: 0,
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('mouseup'),
      });

      expect(plugin['isDragging']).toBe(false);
    });

    it('should not extend range on mousemove without drag', () => {
      const rows = [{ id: 1 }, { id: 2 }];
      const mockGrid = createMockGrid(rows, [{ field: 'a' }, { field: 'b' }]);
      const plugin = new SelectionPlugin({ mode: 'range' });
      plugin.attach(mockGrid);

      // Move without starting drag
      plugin.onCellMouseMove({
        rowIndex: 1,
        colIndex: 1,
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('mousemove'),
      });

      expect(plugin.getSelection().ranges).toEqual([]);
    });

    it('should ignore mousedown on header rows', () => {
      const rows = [{ id: 1 }];
      const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'range' });
      plugin.attach(mockGrid);

      plugin.onCellMouseDown({
        rowIndex: -1, // Header row
        colIndex: 0,
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('mousedown'),
      });

      expect(plugin['isDragging']).toBe(false);
    });
  });

  describe('public API', () => {
    describe('getSelection (unified API)', () => {
      it('should return selection with ranges in cell mode', () => {
        const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }, { field: 'email' }]);
        const plugin = new SelectionPlugin({ mode: 'cell' });
        plugin.attach(mockGrid);

        plugin['selectedCell'] = { row: 2, col: 3 };

        const selection = plugin.getSelection();
        expect(selection.mode).toBe('cell');
        expect(selection.ranges).toEqual([{ from: { row: 2, col: 3 }, to: { row: 2, col: 3 } }]);
      });

      it('should return selection with full-row ranges in row mode', () => {
        const mockGrid = createMockGrid([{ id: 1 }, { id: 2 }], [{ field: 'name' }, { field: 'email' }]);
        const plugin = new SelectionPlugin({ mode: 'row' });
        plugin.attach(mockGrid);

        plugin['selected'].add(1);

        const selection = plugin.getSelection();
        expect(selection.mode).toBe('row');
        expect(selection.ranges).toEqual([{ from: { row: 1, col: 0 }, to: { row: 1, col: 1 } }]);
      });

      it('should return selection with rectangular ranges in range mode', () => {
        const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }]);
        const plugin = new SelectionPlugin({ mode: 'range' });
        plugin.attach(mockGrid);

        plugin['ranges'].push({ startRow: 0, startCol: 0, endRow: 2, endCol: 3 });
        plugin['cellAnchor'] = { row: 0, col: 0 };

        const selection = plugin.getSelection();
        expect(selection.mode).toBe('range');
        expect(selection.ranges).toEqual([{ from: { row: 0, col: 0 }, to: { row: 2, col: 3 } }]);
        expect(selection.anchor).toEqual({ row: 0, col: 0 });
      });

      it('should return empty ranges when nothing selected', () => {
        const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }]);
        const plugin = new SelectionPlugin({ mode: 'range' });
        plugin.attach(mockGrid);

        const selection = plugin.getSelection();
        expect(selection.mode).toBe('range');
        expect(selection.ranges).toEqual([]);
        expect(selection.anchor).toBeNull();
      });
    });

    describe('getSelectedCells', () => {
      it('should return all cells in ranges', () => {
        const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }]);
        const plugin = new SelectionPlugin({ mode: 'range' });
        plugin.attach(mockGrid);

        plugin['ranges'].push({ startRow: 0, startCol: 0, endRow: 1, endCol: 1 });

        const cells = plugin.getSelectedCells();
        expect(cells).toContainEqual({ row: 0, col: 0 });
        expect(cells).toContainEqual({ row: 0, col: 1 });
        expect(cells).toContainEqual({ row: 1, col: 0 });
        expect(cells).toContainEqual({ row: 1, col: 1 });
        expect(cells.length).toBe(4);
      });
    });

    describe('isCellSelected', () => {
      it('should return true for cell in range', () => {
        const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }]);
        const plugin = new SelectionPlugin({ mode: 'range' });
        plugin.attach(mockGrid);

        plugin['ranges'].push({ startRow: 0, startCol: 0, endRow: 2, endCol: 2 });

        expect(plugin.isCellSelected(1, 1)).toBe(true);
      });

      it('should return false for cell outside range', () => {
        const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }]);
        const plugin = new SelectionPlugin({ mode: 'range' });
        plugin.attach(mockGrid);

        plugin['ranges'].push({ startRow: 0, startCol: 0, endRow: 1, endCol: 1 });

        expect(plugin.isCellSelected(5, 5)).toBe(false);
      });
    });

    describe('clearSelection', () => {
      it('should clear all selection state', () => {
        const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }]);
        const plugin = new SelectionPlugin({ mode: 'range' });
        plugin.attach(mockGrid);

        plugin['selectedCell'] = { row: 0, col: 0 };
        plugin['selected'].add(0);
        plugin['ranges'].push({ startRow: 0, startCol: 0, endRow: 1, endCol: 1 });
        plugin['cellAnchor'] = { row: 0, col: 0 };

        plugin.clearSelection();

        expect(plugin.getSelection().ranges.length).toBe(0);
        expect(plugin['cellAnchor']).toBeNull();
        expect(mockGrid.dispatchEvent).toHaveBeenCalled();
      });
    });

    describe('setRanges', () => {
      it('should set ranges programmatically', () => {
        const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }]);
        const plugin = new SelectionPlugin({ mode: 'range' });
        plugin.attach(mockGrid);

        plugin.setRanges([
          { from: { row: 0, col: 0 }, to: { row: 1, col: 1 } },
          { from: { row: 3, col: 2 }, to: { row: 4, col: 3 } },
        ]);

        expect(plugin.getSelection().ranges.length).toBe(2);
        expect(mockGrid.dispatchEvent).toHaveBeenCalled();
      });

      it('should set active range to last range', () => {
        const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }]);
        const plugin = new SelectionPlugin({ mode: 'range' });
        plugin.attach(mockGrid);

        plugin.setRanges([
          { from: { row: 0, col: 0 }, to: { row: 1, col: 1 } },
          { from: { row: 3, col: 2 }, to: { row: 4, col: 3 } },
        ]);

        expect(plugin['activeRange']).toEqual({
          startRow: 3,
          startCol: 2,
          endRow: 4,
          endCol: 3,
        });
      });

      it('should handle empty ranges array', () => {
        const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }]);
        const plugin = new SelectionPlugin({ mode: 'range' });
        plugin.attach(mockGrid);

        plugin['ranges'].push({ startRow: 0, startCol: 0, endRow: 1, endCol: 1 });

        plugin.setRanges([]);

        expect(plugin.getSelection().ranges).toEqual([]);
        expect(plugin['activeRange']).toBeNull();
      });
    });
  });

  describe('afterRender', () => {
    it('should set data-selection-mode attribute on grid', () => {
      const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      plugin.afterRender();

      expect(mockGrid.setAttribute).toHaveBeenCalledWith('data-selection-mode', 'row');
    });

    describe('paint scope (PR #582 review)', () => {
      /** Real render-tree shape: `.rows-viewport > .tbw-sticky-rows + .rows`, rows holding `.cell[data-row][data-col]`. */
      function buildRenderTree(mockGrid: any, rowIndices: number[], stickyIndices: number[] = []) {
        const root = mockGrid.querySelector('.tbw-grid-root') as HTMLElement;
        const viewport = document.createElement('div');
        viewport.className = 'rows-viewport';
        const sticky = document.createElement('div');
        sticky.className = 'tbw-sticky-rows';
        const rows = document.createElement('div');
        rows.className = 'rows';
        viewport.append(sticky, rows);
        root.appendChild(viewport);
        const makeRow = (index: number, extraClass = '') => {
          const row = document.createElement('div');
          row.className = `data-grid-row ${extraClass}`.trim();
          const cell = document.createElement('div');
          cell.className = 'cell';
          cell.setAttribute('data-row', String(index));
          cell.setAttribute('data-col', '0');
          row.appendChild(cell);
          return row;
        };
        for (const i of rowIndices) rows.appendChild(makeRow(i));
        for (const i of stickyIndices) sticky.appendChild(makeRow(i, 'tbw-sticky-row'));
        mockGrid._bodyEl = rows;
        return { rows, sticky };
      }

      it('keeps a retained sticky clone in sync when its source row is out of the window', () => {
        const mockGrid = createMockGrid(
          Array.from({ length: 10 }, (_, id) => ({ id })),
          [{ field: 'id' }],
        );
        // Row 0 is stuck (clone displayed) while the pool shows rows 5–7.
        const { sticky } = buildRenderTree(mockGrid, [5, 6, 7], [0]);
        const clone = sticky.firstElementChild as HTMLElement;
        const plugin = new SelectionPlugin({ mode: 'row' });
        plugin.attach(mockGrid);

        plugin['selected'].add(0);
        plugin.afterRender();
        expect(clone.classList.contains('selected')).toBe(true);

        plugin['selected'].clear();
        plugin.afterRender();
        expect(clone.classList.contains('selected')).toBe(false);
        expect(clone.classList.contains('row-focus')).toBe(false);
      });

      it('does not drive a nested grid checkbox rendered inside a parent cell', () => {
        const mockGrid = createMockGrid([{ id: 0 }, { id: 1 }], [{ field: 'id' }]);
        const { rows } = buildRenderTree(mockGrid, [0, 1]);
        const parentCell = rows.querySelector('.cell[data-row="1"]') as HTMLElement;
        const ownCheckbox = document.createElement('input');
        ownCheckbox.type = 'checkbox';
        ownCheckbox.className = 'tbw-select-row-checkbox';
        parentCell.appendChild(ownCheckbox);
        // A nested grid inside the SAME parent cell, with its own row 1 checked.
        const nested = document.createElement('div');
        nested.className = 'rows';
        nested.innerHTML =
          '<div class="data-grid-row"><div class="cell" data-row="1" data-col="0">' +
          '<input type="checkbox" class="tbw-select-row-checkbox" checked></div></div>';
        parentCell.appendChild(nested);
        const nestedCheckbox = nested.querySelector('input') as HTMLInputElement;

        const plugin = new SelectionPlugin({ mode: 'row', checkbox: true });
        plugin.attach(mockGrid);
        plugin['selected'].add(0); // parent selects row 0 only
        plugin.afterRender();

        expect(ownCheckbox.checked).toBe(false);
        expect(nestedCheckbox.checked).toBe(true);
      });

      it('never hands a group-header row to isSelectable nor paints it in a range', () => {
        const rows = [{ __isGroupRow: true }, { id: 1, status: 'ok' }, { id: 2, status: 'ok' }];
        const mockGrid = createMockGrid(rows, [{ field: 'id' }]);
        const { rows: body } = buildRenderTree(mockGrid, [1, 2]);
        // Group header the way GroupingRows renders it: aria-rowindex, data-col, NO data-row.
        const groupRow = document.createElement('div');
        groupRow.className = 'data-grid-row group-row';
        groupRow.setAttribute('aria-rowindex', '2'); // data index 0
        const groupCell = document.createElement('div');
        groupCell.className = 'cell group-full';
        groupCell.setAttribute('data-col', '0');
        groupRow.appendChild(groupCell);
        body.prepend(groupRow);

        const isSelectable = vi.fn((row: any) => row.status.toLowerCase() === 'ok');
        const plugin = new SelectionPlugin({ mode: 'range', isSelectable });
        plugin.attach(mockGrid);
        plugin['ranges'].push({ startRow: 0, startCol: 0, endRow: 2, endCol: 0 });

        expect(() => plugin.afterRender()).not.toThrow();
        expect(isSelectable.mock.calls.every(([row]) => row !== rows[0])).toBe(true);
        expect(groupCell.classList.contains('selected')).toBe(false);
        expect(body.querySelector('.cell[data-row="1"]')!.classList.contains('selected')).toBe(true);
      });

      it('wipes markers inherited from a previous plugin instance on its first pass', () => {
        const mockGrid = createMockGrid([{ id: 0 }, { id: 1 }], [{ field: 'id' }]);
        const { rows: body } = buildRenderTree(mockGrid, [0, 1]);
        const stale = body.firstElementChild as HTMLElement;
        stale.classList.add('selected', 'row-focus');
        stale.firstElementChild!.classList.add('selected', 'top', 'bottom');

        const plugin = new SelectionPlugin({ mode: 'cell' });
        plugin.attach(mockGrid);
        plugin.afterRender();

        expect(stale.classList.contains('selected')).toBe(false);
        expect(stale.classList.contains('row-focus')).toBe(false);
        expect(stale.firstElementChild!.classList.contains('selected')).toBe(false);
      });

      it('wipes a re-attached sticky clone even after a pass that painted nothing', () => {
        const mockGrid = createMockGrid(
          Array.from({ length: 10 }, (_, id) => ({ id })),
          [{ field: 'id' }],
        );
        const { sticky } = buildRenderTree(mockGrid, [5, 6, 7]);
        const plugin = new SelectionPlugin({ mode: 'row' });
        plugin.attach(mockGrid);
        plugin.afterRender(); // nothing selected → #paintedMarks false

        // StickyRows re-attaches a cached clone of row 0 that was captured while selected.
        const clone = document.createElement('div');
        clone.className = 'data-grid-row tbw-sticky-row selected row-focus';
        const cell = document.createElement('div');
        cell.className = 'cell selected';
        cell.setAttribute('data-row', '0');
        cell.setAttribute('data-col', '0');
        clone.appendChild(cell);
        sticky.appendChild(clone);

        plugin.afterRender();
        expect(clone.classList.contains('selected')).toBe(false);
        expect(cell.classList.contains('selected')).toBe(false);
      });

      it('wipes markers painted by another instance while this one was detached (re-attach)', () => {
        const mockGrid = createMockGrid([{ id: 0 }, { id: 1 }], [{ field: 'id' }]);
        const { rows: body } = buildRenderTree(mockGrid, [0, 1]);
        const cellPlugin = new SelectionPlugin({ mode: 'cell' });
        cellPlugin.attach(mockGrid);
        cellPlugin.afterRender(); // empty paint → flag false
        cellPlugin.detach();

        const rowPlugin = new SelectionPlugin({ mode: 'row' });
        rowPlugin.attach(mockGrid);
        rowPlugin['selected'].add(0);
        rowPlugin.afterRender();
        rowPlugin.detach();
        const row0 = body.firstElementChild as HTMLElement;
        expect(row0.classList.contains('selected')).toBe(true);

        cellPlugin.attach(mockGrid);
        cellPlugin.afterRender();
        expect(row0.classList.contains('selected')).toBe(false);
        expect(row0.classList.contains('row-focus')).toBe(false);
      });

      it('does not flag cells as unselectable in column-only mode', () => {
        const rows = [
          { id: 0, locked: true },
          { id: 1, locked: false },
        ];
        const mockGrid = createMockGrid(rows, [{ field: 'id' }]);
        const { rows: body } = buildRenderTree(mockGrid, [0, 1]);
        const plugin = new SelectionPlugin({ mode: 'column', isSelectable: (row: any) => !row.locked });
        plugin.attach(mockGrid);
        plugin.afterRender();

        expect(body.querySelector('[data-selectable]')).toBeNull();

        // Cell mode with the same callback does flag the rejected row's cells.
        const cellPlugin = new SelectionPlugin({ mode: 'cell', isSelectable: (row: any) => !row.locked });
        cellPlugin.attach(mockGrid);
        cellPlugin.afterRender();
        expect(body.querySelector('.cell[data-row="0"]')!.getAttribute('data-selectable')).toBe('false');
        expect(body.querySelector('.cell[data-row="1"]')!.hasAttribute('data-selectable')).toBe(false);
      });
    });

    it('should toggle selecting class during drag', () => {
      const mockGrid = createMockGrid([{ id: 1 }], [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'range' });
      plugin.attach(mockGrid);

      plugin['isDragging'] = true;
      plugin.afterRender();

      // With light DOM, query the grid directly
      const container = mockGrid.children[0];
      expect(container.classList.contains('selecting')).toBe(true);
    });

    // Issue #392: first row auto-selected on initial load regression tests
    describe('Issue #392: selection follows focus only when grid has focus', () => {
      it('should not auto-select row 0 in row mode when grid has no focus', () => {
        const mockGrid = createMockGrid([{ id: 1 }, { id: 2 }], [{ field: 'name' }]);
        Object.assign(mockGrid, { _focusRow: 0, _focusCol: 0 });
        // Do NOT set data-has-focus attribute on the mock grid

        const plugin = new SelectionPlugin({ mode: 'row' });
        plugin.attach(mockGrid);

        // Call afterRender (which calls #syncSelectionToFocus)
        plugin.afterRender();

        // Grid has no focus, so row 0 should NOT be selected
        expect(plugin.getSelectedRowIndices()).toEqual([]);
        expect(mockGrid.dispatchEvent).not.toHaveBeenCalled();
      });

      it('should not auto-select cell 0,0 in cell mode when grid has no focus', () => {
        const mockGrid = createMockGrid([{ id: 1 }, { id: 2 }], [{ field: 'id' }, { field: 'name' }]);
        Object.assign(mockGrid, { _focusRow: 0, _focusCol: 0 });
        // Do NOT set data-has-focus attribute on the mock grid

        const plugin = new SelectionPlugin({ mode: 'cell' });
        plugin.attach(mockGrid);

        // Call afterRender (which calls #syncSelectionToFocus)
        plugin.afterRender();

        // Grid has no focus, so cell should NOT be selected
        // Check that getSelection().ranges is empty (no cells selected)
        expect(plugin.getSelection().ranges).toEqual([]);
        expect(mockGrid.dispatchEvent).not.toHaveBeenCalled();
      });

      it('should follow focus in row mode when grid has focus (not a regression)', () => {
        const mockGrid = createMockGrid([{ id: 1 }, { id: 2 }, { id: 3 }], [{ field: 'name' }]);
        Object.assign(mockGrid, { _focusRow: 0, _focusCol: 0 });
        // Set data-has-focus to indicate grid has focus
        mockGrid.setAttribute('data-has-focus', '');
        mockGrid.hasAttribute = (attr: string) => attr === 'data-has-focus';

        const plugin = new SelectionPlugin({ mode: 'row' });
        plugin.attach(mockGrid);

        // First call to afterRender: focus is on row 0 and grid HAS focus (no-focus gate runs only when !hasAttribute)
        // So lastSyncedFocusRow stays at -1, and the row 0 != -1 comparison triggers the selection
        // (This is the regression test: once grid has focus, selection should follow focus changes)
        plugin.afterRender();

        // Now move focus to row 1 while grid still has focus
        Object.assign(mockGrid, { _focusRow: 1 });
        plugin.afterRender();

        // Row 1 should now be selected (focus moved and grid has focus)
        expect(plugin.getSelectedRowIndices()).toEqual([1]);
      });

      it('should keep synced markers in step when grid has no focus (resting position)', () => {
        const mockGrid = createMockGrid([{ id: 1 }, { id: 2 }], [{ field: 'name' }]);
        Object.assign(mockGrid, { _focusRow: 0, _focusCol: 0 });
        // Do NOT set data-has-focus

        const plugin = new SelectionPlugin({ mode: 'row' });
        plugin.attach(mockGrid);

        // First afterRender: grid has no focus, lastSyncedFocusRow is gated to 0
        plugin.afterRender();
        expect(plugin.getSelectedRowIndices()).toEqual([]);

        // Simulate the grid getting focus later and focus being on row 0 (no movement)
        mockGrid.setAttribute('data-has-focus', '');
        mockGrid.hasAttribute = (attr: string) => attr === 'data-has-focus';

        plugin.afterRender();

        // Grid has focus now, but lastSyncedFocusRow is already 0 (so no change detected)
        // Therefore row 0 should NOT be selected just because focus entered the grid
        expect(plugin.getSelectedRowIndices()).toEqual([]);
      });
    });
  });

  describe('onScrollRender', () => {
    it('should reapply selection classes after scroll', () => {
      const mockGrid = createMockGrid([{ id: 1 }, { id: 2 }], [{ field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      plugin['selected'].add(0);

      // Should not throw
      plugin.onScrollRender();
    });
  });

  describe('isSelectable callback', () => {
    describe('row mode', () => {
      it('should not select non-selectable rows on click', () => {
        const rows = [
          { id: 1, status: 'active' },
          { id: 2, status: 'locked' },
          { id: 3, status: 'active' },
        ];
        const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
        const plugin = new SelectionPlugin({
          mode: 'row',
          isSelectable: (row: { status: string }) => row.status !== 'locked',
        });
        plugin.attach(mockGrid);

        // Try to click on locked row
        plugin.onCellClick({
          rowIndex: 1,
          colIndex: 0,
          field: 'name',
          value: 'Test',
          row: rows[1],
          cellEl: document.createElement('div'),
          originalEvent: new MouseEvent('click'),
        });

        // Should not be selected
        expect(plugin.getSelection().ranges).toEqual([]);
        expect(mockGrid.dispatchEvent).not.toHaveBeenCalled();
      });

      it('should select selectable rows on click', () => {
        const rows = [
          { id: 1, status: 'active' },
          { id: 2, status: 'locked' },
          { id: 3, status: 'active' },
        ];
        const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
        const plugin = new SelectionPlugin({
          mode: 'row',
          isSelectable: (row: { status: string }) => row.status !== 'locked',
        });
        plugin.attach(mockGrid);

        // Click on active row
        plugin.onCellClick({
          rowIndex: 0,
          colIndex: 0,
          field: 'name',
          value: 'Test',
          row: rows[0],
          cellEl: document.createElement('div'),
          originalEvent: new MouseEvent('click'),
        });

        expect(plugin.getSelection().ranges[0]?.from.row).toBe(0);
      });

      it('should clear selection when navigating to non-selectable row via keyboard', () => {
        const rows = [
          { id: 1, status: 'active' },
          { id: 2, status: 'locked' },
        ];
        const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
        Object.assign(mockGrid, { _focusRow: 0, _focusCol: 0 });

        const plugin = new SelectionPlugin({
          mode: 'row',
          isSelectable: (row: { status: string }) => row.status !== 'locked',
        });
        plugin.attach(mockGrid);

        // First select row 0
        plugin['selected'].add(0);

        // Simulate keyboard navigation to locked row 1
        plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'ArrowDown' }));

        // Grid moves focus to row 1 (locked)
        mockGrid._focusRow = 1;

        // Process in afterRender (where pendingRowKeyUpdate is handled)
        plugin.afterRender();

        expect(plugin.getSelection().ranges).toEqual([]);
      });
    });

    describe('cell mode', () => {
      it('should not select non-selectable cells on click', () => {
        const rows = [{ id: 1 }];
        const columns = [{ field: 'id' }, { field: 'name' }];
        const mockGrid = createMockGrid(rows, columns);
        const plugin = new SelectionPlugin({
          mode: 'cell',
          isSelectable: (_row, _rowIndex, col) => col?.field !== 'id',
        });
        plugin.attach(mockGrid);

        // Try to click on id column (non-selectable)
        plugin.onCellClick({
          rowIndex: 0,
          colIndex: 0,
          field: 'id',
          value: 1,
          row: rows[0],
          cellEl: document.createElement('div'),
          originalEvent: new MouseEvent('click'),
        });

        expect(plugin.getSelection().ranges).toEqual([]);
      });

      it('should select selectable cells on click', () => {
        const rows = [{ id: 1 }];
        const columns = [{ field: 'id' }, { field: 'name' }];
        const mockGrid = createMockGrid(rows, columns);
        const plugin = new SelectionPlugin({
          mode: 'cell',
          isSelectable: (_row, _rowIndex, col) => col?.field !== 'id',
        });
        plugin.attach(mockGrid);

        // Click on name column (selectable)
        plugin.onCellClick({
          rowIndex: 0,
          colIndex: 1,
          field: 'name',
          value: 'Test',
          row: rows[0],
          cellEl: document.createElement('div'),
          originalEvent: new MouseEvent('click'),
        });

        expect(plugin.getSelection().ranges[0]).toEqual({
          from: { row: 0, col: 1 },
          to: { row: 0, col: 1 },
        });
      });
    });

    describe('range mode', () => {
      it('should not start drag from non-selectable cell', () => {
        const rows = [{ id: 1 }];
        const columns = [{ field: 'id' }, { field: 'name' }];
        const mockGrid = createMockGrid(rows, columns);
        const plugin = new SelectionPlugin({
          mode: 'range',
          isSelectable: (_row, _rowIndex, col) => col?.field !== 'id',
        });
        plugin.attach(mockGrid);

        // Try to start drag on id column (non-selectable)
        plugin.onCellMouseDown({
          rowIndex: 0,
          colIndex: 0,
          originalEvent: new MouseEvent('mousedown'),
          cellEl: document.createElement('div'),
          row: rows[0],
          field: 'id',
          value: 1,
        });

        expect(plugin['isDragging']).toBe(false);
        expect(plugin['cellAnchor']).toBeNull();
      });

      it('should not select non-selectable cell on click in range mode', () => {
        const rows = [{ id: 1 }];
        const columns = [{ field: 'id' }, { field: 'name' }];
        const mockGrid = createMockGrid(rows, columns);
        const plugin = new SelectionPlugin({
          mode: 'range',
          isSelectable: (_row, _rowIndex, col) => col?.field !== 'id',
        });
        plugin.attach(mockGrid);

        // Click on non-selectable cell
        plugin.onCellClick({
          rowIndex: 0,
          colIndex: 0,
          field: 'id',
          value: 1,
          row: rows[0],
          cellEl: document.createElement('div'),
          originalEvent: new MouseEvent('click'),
        });

        expect(plugin.getSelection().ranges).toEqual([]);
      });
    });

    describe('checkSelectable internals', () => {
      it('should return true when no isSelectable callback is provided', () => {
        const rows = [{ id: 1 }];
        const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
        const plugin = new SelectionPlugin({ mode: 'row' });
        plugin.attach(mockGrid);

        expect(plugin['checkSelectable'](0)).toBe(true);
      });

      it('should pass column and colIndex in cell/range modes', () => {
        const rows = [{ id: 1 }];
        const columns = [{ field: 'id' }, { field: 'name' }];
        const mockGrid = createMockGrid(rows, columns);
        const selectableSpy = vi.fn().mockReturnValue(true);
        const plugin = new SelectionPlugin({
          mode: 'cell',
          isSelectable: selectableSpy,
        });
        plugin.attach(mockGrid);

        plugin['isCellSelectable'](0, 1);

        expect(selectableSpy).toHaveBeenCalledWith(rows[0], 0, columns[1], 1);
      });
    });
  });

  describe('handleQuery', () => {
    it('should return selection state for getSelection query', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
      const mockGrid = createMockGrid(rows, [{ field: 'id' }]);
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      // Select some rows manually
      plugin['selected'].add(0);
      plugin['selected'].add(2);

      const result = plugin.handleQuery({ type: 'getSelection', context: undefined });

      expect(result).toBeDefined();
    });

    it('should return selected row indices for getSelectedRowIndices query', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
      const mockGrid = createMockGrid(rows, [{ field: 'id' }]);
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      plugin['selected'].add(2);
      plugin['selected'].add(0);

      const result = plugin.handleQuery({ type: 'getSelectedRowIndices', context: undefined });

      // Should return sorted array
      expect(result).toEqual([0, 2]);
    });

    it('should select rows via selectRows query', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
      const mockGrid = createMockGrid(rows, [{ field: 'id' }]);
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      const result = plugin.handleQuery({ type: 'selectRows', context: [1, 2] });

      expect(result).toBe(true);
      expect(plugin['selected'].has(1)).toBe(true);
      expect(plugin['selected'].has(2)).toBe(true);
      expect(plugin['selected'].has(0)).toBe(false);
    });

    it('should return selected rows for getSelectedRows query', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
      const mockGrid = createMockGrid(rows, [{ field: 'id' }]);
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      plugin['selected'].add(0);
      plugin['selected'].add(2);

      const result = plugin.handleQuery({ type: 'getSelectedRows', context: undefined });

      expect(result).toEqual([{ id: 1 }, { id: 3 }]);
    });

    it('should return undefined for unknown query types', () => {
      const mockGrid = createMockGrid([], []);
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      const result = plugin.handleQuery({ type: 'unknownQuery', context: undefined });

      expect(result).toBeUndefined();
    });
  });

  describe('non-dragging range extension (WCAG 2.2 SC 2.5.7)', () => {
    const rows = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
    const columns = [{ field: 'a' }, { field: 'b' }, { field: 'c' }];

    /** Build the `ContextMenuParams` shape the ContextMenuPlugin passes along. */
    const params = (rowIndex: number, columnIndex: number, extra: Record<string, unknown> = {}): any => ({
      row: rows[rowIndex],
      rowIndex,
      column: columns[columnIndex],
      columnIndex,
      field: columns[columnIndex]?.field,
      value: null,
      isHeader: false,
      event: new MouseEvent('contextmenu'),
      selectedRows: [],
      ...extra,
    });

    const clickCell = (plugin: any, rowIndex: number, colIndex: number) =>
      plugin.onCellClick({
        type: 'click',
        rowIndex,
        colIndex,
        isHeader: false,
        column: columns[colIndex],
        originalEvent: new MouseEvent('click', { bubbles: true }),
      });

    const items = (plugin: any, rowIndex: number, columnIndex: number) =>
      plugin.handleQuery({ type: 'getContextMenuItems', context: params(rowIndex, columnIndex) }) as
        { id: string; label: string; order?: number; action: () => void }[] | undefined;

    const rangePlugin = () => {
      const plugin = new SelectionPlugin({ mode: 'range' });
      plugin.attach(createMockGrid(rows, columns));
      return plugin;
    };

    /** A range plugin whose primary anchor is cell (0, 0). */
    const anchoredRange = () => {
      const plugin = rangePlugin();
      clickCell(plugin, 0, 0);
      return plugin;
    };

    /** Run "Extend selection to here" on (2, 1) and assert it extended from the (0, 0) anchor. */
    const expectExtendsFromAnchor = (plugin: SelectionPlugin) => {
      items(plugin, 2, 1)![0].action();
      expect(plugin['ranges']).toEqual([{ startRow: 0, startCol: 0, endRow: 2, endCol: 1 }]);
    };

    it('contributes nothing until a cell has been anchored', () => {
      expect(items(rangePlugin(), 2, 1)).toBeUndefined();
    });

    it('offers a single-pointer extension once an anchor exists', () => {
      const menu = items(anchoredRange(), 2, 1);
      expect(menu?.map((i) => i.label)).toEqual(['Extend selection to here']);
      // Own order band, below column move (50-59).
      expect(menu?.[0].order).toBe(60);
    });

    it('extends the range from the anchor to the targeted cell', () => {
      expectExtendsFromAnchor(anchoredRange());
    });

    it('keeps the anchor when the menu re-targets the selection outside the range', () => {
      const plugin = anchoredRange();

      // Opening the menu outside the range collapses it to the invoked cell so
      // the menu targets it — but that cell must not become the extension anchor.
      plugin.handleQuery({ type: 'selectContextMenuTarget', context: { rowIndex: 2, colIndex: 1 } });
      expect(plugin['ranges']).toEqual([{ startRow: 2, startCol: 1, endRow: 2, endCol: 1 }]);

      expectExtendsFromAnchor(plugin);
    });

    it('offers nothing on the anchor itself, on headers, or outside range mode', () => {
      const rangePlugin = new SelectionPlugin({ mode: 'range' });
      rangePlugin.attach(createMockGrid(rows, columns));
      clickCell(rangePlugin, 1, 1);
      expect(items(rangePlugin, 1, 1)).toBeUndefined();
      expect(
        rangePlugin.handleQuery({ type: 'getContextMenuItems', context: params(-1, 1, { isHeader: true }) }),
      ).toBeUndefined();

      const cellPlugin = new SelectionPlugin({ mode: 'cell' });
      cellPlugin.attach(createMockGrid(rows, columns));
      clickCell(cellPlugin, 0, 0);
      expect(items(cellPlugin, 2, 1)).toBeUndefined();
    });

    it('hosts its own menu when no context menu plugin is registered', () => {
      const mockGrid = createMockGrid(rows, columns);
      // happy-dom bubbles by re-dispatching on ancestors, so the mocked
      // `dispatchEvent` would swallow the event before the delegated listener.
      delete mockGrid.dispatchEvent;
      const plugin = new SelectionPlugin({ mode: 'range' });
      plugin.attach(mockGrid);
      clickCell(plugin, 0, 0);

      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.setAttribute('data-row', '2');
      cell.setAttribute('data-col', '1');
      mockGrid.querySelector('.tbw-grid-root').appendChild(cell);
      cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

      const menu = document.querySelector('.tbw-range-extend-menu');
      expect(menu).not.toBeNull();
      expect(menu?.getAttribute('role')).toBe('group');
      expect([...menu!.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Extend selection to here']);
    });

    it('yields to the context menu plugin rather than stacking a second menu', () => {
      const mockGrid = createMockGrid(rows, columns);
      delete mockGrid.dispatchEvent;
      mockGrid.getPluginByName = vi.fn((name: string) => (name === 'contextMenu' ? { showMenu: vi.fn() } : undefined));
      const plugin = new SelectionPlugin({ mode: 'range' });
      plugin.attach(mockGrid);
      clickCell(plugin, 0, 0);

      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.setAttribute('data-row', '2');
      cell.setAttribute('data-col', '1');
      mockGrid.querySelector('.tbw-grid-root').appendChild(cell);
      cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

      expect(document.querySelector('.tbw-range-extend-menu')).toBeNull();
    });
  });

  describe('getSelectedRows', () => {
    it('should return selected row objects in row mode', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
      const mockGrid = createMockGrid(rows, [{ field: 'id' }]);
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      plugin['selected'].add(2);
      plugin['selected'].add(0);

      const result = plugin.getSelectedRows();

      // Should return rows sorted by index
      expect(result).toEqual([{ id: 1 }, { id: 3 }]);
    });

    it('should return empty array when no rows selected in row mode', () => {
      const rows = [{ id: 1 }, { id: 2 }];
      const mockGrid = createMockGrid(rows, [{ field: 'id' }]);
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      expect(plugin.getSelectedRows()).toEqual([]);
    });

    it('should return single row in cell mode', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
      const mockGrid = createMockGrid(rows, [{ field: 'id' }]);
      const plugin = new SelectionPlugin({ mode: 'cell' });
      plugin.attach(mockGrid);

      plugin['selectedCell'] = { row: 1, col: 0 };

      expect(plugin.getSelectedRows()).toEqual([{ id: 2 }]);
    });

    it('should return empty array when no cell selected in cell mode', () => {
      const rows = [{ id: 1 }];
      const mockGrid = createMockGrid(rows, [{ field: 'id' }]);
      const plugin = new SelectionPlugin({ mode: 'cell' });
      plugin.attach(mockGrid);

      expect(plugin.getSelectedRows()).toEqual([]);
    });

    it('should return unique row objects in range mode', () => {
      const rows = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
      const mockGrid = createMockGrid(rows, [{ field: 'id' }, { field: 'name' }]);
      const plugin = new SelectionPlugin({ mode: 'range' });
      plugin.attach(mockGrid);

      // Two overlapping ranges: rows 0-1 and rows 1-2
      plugin['ranges'] = [
        { startRow: 0, startCol: 0, endRow: 1, endCol: 1 },
        { startRow: 1, startCol: 0, endRow: 2, endCol: 1 },
      ];

      const result = plugin.getSelectedRows();

      // Should deduplicate row 1
      expect(result).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
    });

    it('should filter out out-of-bounds indices in row mode', () => {
      const rows = [{ id: 1 }, { id: 2 }];
      const mockGrid = createMockGrid(rows, [{ field: 'id' }]);
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(mockGrid);

      plugin['selected'].add(0);
      plugin['selected'].add(5); // out of bounds

      expect(plugin.getSelectedRows()).toEqual([{ id: 1 }]);
    });

    it('should clamp range to valid row bounds', () => {
      const rows = [{ id: 1 }, { id: 2 }];
      const mockGrid = createMockGrid(rows, [{ field: 'id' }]);
      const plugin = new SelectionPlugin({ mode: 'range' });
      plugin.attach(mockGrid);

      plugin['ranges'] = [{ startRow: 0, startCol: 0, endRow: 10, endCol: 0 }];

      const result = plugin.getSelectedRows();

      // Should clamp to actual row count
      expect(result).toEqual([{ id: 1 }, { id: 2 }]);
    });
  });

  // #541: guards of the shared context-menu target sync; the per-invocation,
  // per-mode behaviour is covered end-to-end in context-menu-selection-integration.spec.ts.
  describe('selectContextMenuTarget query', () => {
    const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
    const target = (plugin: SelectionPlugin, rowIndex: number, colIndex: number) =>
      plugin.handleQuery({ type: 'selectContextMenuTarget', context: { rowIndex, colIndex } });

    /** Mixed `['range', 'column']` plugin with column `id` selected (column axis active). */
    const columnSelected = () => {
      const plugin = new SelectionPlugin({ mode: ['range', 'column'] });
      plugin.attach(createMockGrid(rows, [{ field: 'id' }, { field: 'name' }]));
      plugin.handleQuery({ type: 'selectColumns', context: ['id'] });
      return plugin;
    };

    it('leaves the selection alone on a utility column', () => {
      const plugin = new SelectionPlugin({ mode: 'range' });
      plugin.attach(createMockGrid(rows, [{ field: '__expander', utility: true }, { field: 'id' }]));
      plugin['ranges'] = [{ startRow: 0, startCol: 1, endRow: 0, endCol: 1 }];

      expect(target(plugin, 2, 0)).toEqual([0]);
    });

    it('leaves the selection alone on a cell rejected by isSelectable', () => {
      const plugin = new SelectionPlugin({ mode: 'cell', isSelectable: (_row, rowIndex) => rowIndex !== 2 });
      plugin.attach(createMockGrid(rows, [{ field: 'id' }]));
      plugin['selectedCell'] = { row: 0, col: 0 };

      expect(target(plugin, 2, 0)).toEqual([0]);
    });

    it('leaves the selection alone when selection is disabled', () => {
      const plugin = new SelectionPlugin({ mode: 'row', enabled: false });
      plugin.attach(createMockGrid(rows, [{ field: 'id' }]));
      plugin['selected'].add(0);

      expect(target(plugin, 2, 0)).toEqual([0]);
    });

    it('does nothing outside row/cell/range modes', () => {
      const plugin = new SelectionPlugin({ mode: 'column' });
      plugin.attach(createMockGrid(rows, [{ field: 'id' }]));

      expect(target(plugin, 1, 0)).toEqual([]);
      expect(plugin.getSelection().ranges).toEqual([]);
    });

    it('keeps a column selection when the target is inside a selected column (mixed modes)', () => {
      const plugin = columnSelected();

      target(plugin, 1, 0);

      expect(plugin.getSelectedColumns()).toEqual(['id']);
      expect(plugin.getSelection().ranges).toEqual([]);
    });

    it('moves off a column selection when the target is in another column (mixed modes)', () => {
      const plugin = columnSelected();

      expect(target(plugin, 1, 1)).toEqual([1]);
      expect(plugin.getSelectedColumns()).toEqual([]);
      expect(plugin.getSelection().ranges).toEqual([{ from: { row: 1, col: 1 }, to: { row: 1, col: 1 } }]);
    });
  });

  // #541: getSelectedRowIndices must agree with getSelectedRows in every mode,
  // because ContextMenuPlugin builds `params.selectedRows` from it.
  describe('getSelectedRowIndices (mode-aware)', () => {
    /** Plugin in `mode` attached to `rowCount` rows `{ id: i }`. */
    const attached = (mode: 'cell' | 'range', rowCount: number) => {
      const rows = Array.from({ length: rowCount }, (_, i) => ({ id: i }));
      const plugin = new SelectionPlugin({ mode });
      plugin.attach(createMockGrid(rows, [{ field: 'id' }, { field: 'name' }]));
      return { plugin, rows };
    };

    it('returns the selected cell row in cell mode', () => {
      const { plugin } = attached('cell', 3);

      expect(plugin.getSelectedRowIndices()).toEqual([]);
      plugin['selectedCell'] = { row: 2, col: 0 };
      expect(plugin.getSelectedRowIndices()).toEqual([2]);
    });

    it('returns [] in cell mode when the selected cell row is out of bounds', () => {
      const { plugin } = attached('cell', 1);

      plugin['selectedCell'] = { row: 4, col: 0 };
      expect(plugin.getSelectedRowIndices()).toEqual([]);
    });

    it('returns unique sorted rows intersecting any range in range mode', () => {
      const { plugin } = attached('range', 8);

      expect(plugin.getSelectedRowIndices()).toEqual([]);
      plugin['ranges'] = [
        { startRow: 5, startCol: 0, endRow: 3, endCol: 1 }, // reversed drag
        { startRow: 1, startCol: 0, endRow: 1, endCol: 0 },
        { startRow: 4, startCol: 1, endRow: 20, endCol: 1 }, // overlaps + out of bounds
      ];

      expect(plugin.getSelectedRowIndices()).toEqual([1, 3, 4, 5, 6, 7]);
    });

    it('skips nested and fully out-of-bounds ranges in range mode', () => {
      const { plugin } = attached('range', 8);

      plugin['ranges'] = [
        { startRow: 0, startCol: 0, endRow: 5, endCol: 0 },
        { startRow: 2, startCol: 0, endRow: 3, endCol: 0 }, // nested
        { startRow: 20, startCol: 0, endRow: 30, endCol: 0 }, // entirely past the last row
      ];

      expect(plugin.getSelectedRowIndices()).toEqual([0, 1, 2, 3, 4, 5]);
    });

    it('agrees with getSelectedRows in range mode', () => {
      const { plugin, rows } = attached('range', 6);

      plugin['ranges'] = [{ startRow: 0, startCol: 0, endRow: 4, endCol: 0 }];

      const indices = plugin.getSelectedRowIndices();
      expect(indices).toEqual([0, 1, 2, 3, 4]);
      expect(plugin.getSelectedRows()).toEqual(indices.map((i) => rows[i]));
    });

    it('is exposed through the getSelectedRowIndices query in range mode', () => {
      const { plugin } = attached('range', 6);

      plugin['ranges'] = [{ startRow: 1, startCol: 0, endRow: 3, endCol: 0 }];

      expect(plugin.handleQuery({ type: 'getSelectedRowIndices', context: undefined })).toEqual([1, 2, 3]);
    });
  });

  describe('multiSelect: false', () => {
    describe('row mode', () => {
      it('should select only one row at a time on plain click', () => {
        const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
        const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
        const plugin = new SelectionPlugin({ mode: 'row', multiSelect: false });
        plugin.attach(mockGrid);

        plugin.onCellClick({
          rowIndex: 0,
          colIndex: 0,
          field: 'name',
          value: 'Test',
          row: rows[0],
          cellEl: document.createElement('div'),
          originalEvent: new MouseEvent('click'),
        });

        expect(plugin.getSelectedRowIndices()).toEqual([0]);

        plugin.onCellClick({
          rowIndex: 2,
          colIndex: 0,
          field: 'name',
          value: 'Test',
          row: rows[2],
          cellEl: document.createElement('div'),
          originalEvent: new MouseEvent('click'),
        });

        expect(plugin.getSelectedRowIndices()).toEqual([2]);
      });

      it('should ignore Ctrl+Click and select only clicked row', () => {
        const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
        const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
        const plugin = new SelectionPlugin({ mode: 'row', multiSelect: false });
        plugin.attach(mockGrid);

        plugin.onCellClick({
          rowIndex: 0,
          colIndex: 0,
          field: 'name',
          value: 'Test',
          row: rows[0],
          cellEl: document.createElement('div'),
          originalEvent: new MouseEvent('click'),
        });

        // Ctrl+Click should NOT add row 2, should replace with row 2
        plugin.onCellClick({
          rowIndex: 2,
          colIndex: 0,
          field: 'name',
          value: 'Test',
          row: rows[2],
          cellEl: document.createElement('div'),
          originalEvent: new MouseEvent('click', { ctrlKey: true }),
        });

        expect(plugin.getSelectedRowIndices()).toEqual([2]);
      });

      it('should ignore Shift+Click and select only clicked row', () => {
        const rows = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }];
        const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
        const plugin = new SelectionPlugin({ mode: 'row', multiSelect: false });
        plugin.attach(mockGrid);

        plugin.onCellClick({
          rowIndex: 1,
          colIndex: 0,
          field: 'name',
          value: 'Test',
          row: rows[1],
          cellEl: document.createElement('div'),
          originalEvent: new MouseEvent('click'),
        });

        // Shift+Click should NOT range-select 1-3, should just select row 3
        plugin.onCellClick({
          rowIndex: 3,
          colIndex: 0,
          field: 'name',
          value: 'Test',
          row: rows[3],
          cellEl: document.createElement('div'),
          originalEvent: new MouseEvent('click', { shiftKey: true }),
        });

        expect(plugin.getSelectedRowIndices()).toEqual([3]);
      });

      it('should make selectAll() a no-op', () => {
        const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
        const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
        const plugin = new SelectionPlugin({ mode: 'row', multiSelect: false });
        plugin.attach(mockGrid);

        plugin.selectAll();

        expect(plugin.getSelectedRowIndices()).toEqual([]);
      });

      it('should limit selectRows() to last index only', () => {
        const rows = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
        const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
        const plugin = new SelectionPlugin({ mode: 'row', multiSelect: false });
        plugin.attach(mockGrid);

        plugin.selectRows([0, 2, 3]);

        // Only last index should be selected
        expect(plugin.getSelectedRowIndices()).toEqual([3]);
      });

      it('should allow selectRows() with a single index', () => {
        const rows = [{ id: 1 }, { id: 2 }];
        const mockGrid = createMockGrid(rows, [{ field: 'name' }]);
        const plugin = new SelectionPlugin({ mode: 'row', multiSelect: false });
        plugin.attach(mockGrid);

        plugin.selectRows([1]);

        expect(plugin.getSelectedRowIndices()).toEqual([1]);
      });

      it('should replace selection on checkbox click instead of toggle-adding', () => {
        const rows = [{ id: 1 }, { id: 2 }];
        const columns = [{ field: 'name', checkboxColumn: true }];
        const mockGrid = createMockGrid(rows, columns);
        const plugin = new SelectionPlugin({ mode: 'row', multiSelect: false, checkbox: true });
        plugin.attach(mockGrid);

        plugin.onCellClick({
          rowIndex: 0,
          colIndex: 0,
          field: '__tbw_checkbox',
          value: undefined,
          row: rows[0],
          column: columns[0],
          cellEl: document.createElement('div'),
          originalEvent: new MouseEvent('click'),
        });

        expect(plugin.getSelectedRowIndices()).toEqual([0]);

        // Checkbox click on row 1 should replace, not add
        plugin.onCellClick({
          rowIndex: 1,
          colIndex: 0,
          field: '__tbw_checkbox',
          value: undefined,
          row: rows[1],
          column: columns[0],
          cellEl: document.createElement('div'),
          originalEvent: new MouseEvent('click'),
        });

        expect(plugin.getSelectedRowIndices()).toEqual([1]);
      });

      it('should hide select-all header checkbox', () => {
        const columns = [{ field: 'name' }];
        const mockGrid = createMockGrid([], columns);
        const plugin = new SelectionPlugin({ mode: 'row', multiSelect: false, checkbox: true });
        plugin.attach(mockGrid);

        const result = plugin.processColumns(columns);
        const checkboxCol = result.find((c: any) => c.field === '__tbw_checkbox');

        // Header renderer should return a container with no checkbox inside
        const headerEl = checkboxCol!.headerRenderer!({} as any);
        expect(headerEl.querySelector('input')).toBeNull();
      });
    });

    describe('range mode', () => {
      it('should not add multiple ranges with Ctrl+Click', () => {
        const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
        const columns = [{ field: 'a' }, { field: 'b' }];
        const mockGrid = createMockGrid(rows, columns);
        const plugin = new SelectionPlugin({ mode: 'range', multiSelect: false });
        plugin.attach(mockGrid);

        // Click cell (0,0)
        plugin.onCellClick({
          rowIndex: 0,
          colIndex: 0,
          field: 'a',
          value: 'v',
          row: rows[0],
          cellEl: document.createElement('div'),
          originalEvent: new MouseEvent('click'),
        });

        expect(plugin.getSelection().ranges).toHaveLength(1);

        // Ctrl+Click cell (2,1) - should replace, not add
        plugin.onCellClick({
          rowIndex: 2,
          colIndex: 1,
          field: 'b',
          value: 'v',
          row: rows[2],
          cellEl: document.createElement('div'),
          originalEvent: new MouseEvent('click', { ctrlKey: true }),
        });

        // Should still have only 1 range, not 2
        expect(plugin.getSelection().ranges).toHaveLength(1);
        expect(plugin.getSelection().ranges[0].from).toEqual({ row: 2, col: 1 });
      });

      it('should not add multiple ranges via Ctrl+mousedown drag', () => {
        const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
        const columns = [{ field: 'a' }, { field: 'b' }];
        const mockGrid = createMockGrid(rows, columns);
        const plugin = new SelectionPlugin({ mode: 'range', multiSelect: false });
        plugin.attach(mockGrid);

        // First range via click
        plugin.onCellClick({
          rowIndex: 0,
          colIndex: 0,
          field: 'a',
          value: 'v',
          row: rows[0],
          cellEl: document.createElement('div'),
          originalEvent: new MouseEvent('click'),
        });

        // Ctrl+mousedown should not add a second range
        plugin.onCellMouseDown({
          rowIndex: 2,
          colIndex: 1,
          originalEvent: new MouseEvent('mousedown', { ctrlKey: true }),
        } as any);

        // Should have replaced, not appended
        expect(plugin.getSelection().ranges).toHaveLength(1);
        expect(plugin.getSelection().ranges[0].from).toEqual({ row: 2, col: 1 });
      });

      it('should make selectAll() a no-op in range mode', () => {
        const rows = [{ id: 1 }, { id: 2 }];
        const columns = [{ field: 'a' }];
        const mockGrid = createMockGrid(rows, columns);
        const plugin = new SelectionPlugin({ mode: 'range', multiSelect: false });
        plugin.attach(mockGrid);

        plugin.selectAll();

        expect(plugin.getSelection().ranges).toHaveLength(0);
      });
    });

    it('should default multiSelect to true', () => {
      const plugin = new SelectionPlugin({ mode: 'row' });
      plugin.attach(createMockGrid());
      expect(plugin['config'].multiSelect).toBe(true);
    });
  });

  describe('column mode', () => {
    const cols = [
      { field: 'a', headerName: 'A' },
      { field: 'b', headerName: 'B' },
      { field: 'c', headerName: 'C' },
      { field: 'd', headerName: 'D' },
    ];

    it('throws on invalid mode array combinations during attach', () => {
      // cell+row, row+range etc. don't compose
      const plugin = new SelectionPlugin({ mode: ['cell', 'row'] as any });
      expect(() => plugin.attach(createMockGrid([], cols))).toThrow();
    });

    it('selectColumn adds, deselectColumn removes', () => {
      const plugin = new SelectionPlugin({ mode: 'column' });
      plugin.attach(createMockGrid([], cols));

      plugin.selectColumn('b');
      expect(plugin.getSelectedColumns()).toEqual(['b']);
      expect(plugin.getSelection().activeAxis).toBe('column');

      plugin.selectColumn('d', { toggle: true });
      expect(plugin.getSelectedColumns()).toEqual(['b', 'd']);

      plugin.deselectColumn('b');
      expect(plugin.getSelectedColumns()).toEqual(['d']);

      plugin.clearColumnSelection();
      expect(plugin.getSelectedColumns()).toEqual([]);
      expect(plugin.getSelection().activeAxis).toBe('none');
    });

    it('toggle option removes already-selected fields', () => {
      const plugin = new SelectionPlugin({ mode: 'column' });
      plugin.attach(createMockGrid([], cols));
      plugin.selectColumn('a', { toggle: true });
      plugin.selectColumn('a', { toggle: true });
      expect(plugin.getSelectedColumns()).toEqual([]);
    });

    it('range option fills between anchor and target', () => {
      const plugin = new SelectionPlugin({ mode: 'column' });
      plugin.attach(createMockGrid([], cols));
      plugin.selectColumn('a'); // sets anchor
      plugin.selectColumn('d', { range: true });
      expect(plugin.getSelectedColumns()).toEqual(['a', 'b', 'c', 'd']);
    });

    it('selectAllColumns selects every selectable column', () => {
      const plugin = new SelectionPlugin({ mode: 'column' });
      plugin.attach(createMockGrid([], cols));
      plugin.selectAllColumns();
      expect(plugin.getSelectedColumns()).toEqual(['a', 'b', 'c', 'd']);
    });

    it('selectAllColumns is a no-op with multiSelect: false', () => {
      const plugin = new SelectionPlugin({ mode: 'column', multiSelect: false });
      plugin.attach(createMockGrid([], cols));
      plugin.selectAllColumns();
      expect(plugin.getSelectedColumns()).toEqual([]);
    });

    it('selectColumn replaces selection when multiSelect: false', () => {
      const plugin = new SelectionPlugin({ mode: 'column', multiSelect: false });
      plugin.attach(createMockGrid([], cols));
      plugin.selectColumn('a', { toggle: true });
      plugin.selectColumn('b', { toggle: true });
      expect(plugin.getSelectedColumns()).toEqual(['b']);
    });

    it('selectColumn ignores unknown fields', () => {
      const plugin = new SelectionPlugin({ mode: 'column' });
      plugin.attach(createMockGrid([], cols));
      plugin.selectColumn('zzz');
      expect(plugin.getSelectedColumns()).toEqual([]);
    });

    it('utility columns are not selectable', () => {
      const plugin = new SelectionPlugin({ mode: 'column' });
      plugin.attach(createMockGrid([], [{ field: 'util', utility: true }, ...cols]));
      plugin.selectColumn('util');
      expect(plugin.getSelectedColumns()).toEqual([]);
      plugin.selectAllColumns();
      expect(plugin.getSelectedColumns()).toEqual(['a', 'b', 'c', 'd']);
    });

    it('column-only mode disables in-row selection paths', () => {
      const rows = [{ a: 1 }, { a: 2 }];
      const mockGrid = createMockGrid(rows, cols);
      const plugin = new SelectionPlugin({ mode: 'column' });
      plugin.attach(mockGrid);
      // selectRows is a row-mode API; should be a no-op when primary !== 'row'
      plugin.selectRows([0]);
      expect(plugin['selected'].size).toBe(0);
    });

    it('clearSelection wipes column axis too', () => {
      const plugin = new SelectionPlugin({ mode: 'column' });
      plugin.attach(createMockGrid([], cols));
      plugin.selectColumn('a');
      plugin.clearSelection();
      expect(plugin.getSelectedColumns()).toEqual([]);
      expect(plugin.getSelection().activeAxis).toBe('none');
    });

    describe('mutual exclusion (row + column)', () => {
      const rows = [{ a: 1 }, { a: 2 }, { a: 3 }];

      it('selecting a column clears any row selection', () => {
        const mockGrid = createMockGrid(rows, cols);
        const plugin = new SelectionPlugin({ mode: ['row', 'column'] });
        plugin.attach(mockGrid);

        plugin.selectRows([0, 1]);
        expect(plugin['selected'].size).toBe(2);
        expect(plugin.getSelection().activeAxis).toBe('row');

        plugin.selectColumn('a');
        expect(plugin['selected'].size).toBe(0);
        expect(plugin.getSelectedColumns()).toEqual(['a']);
        expect(plugin.getSelection().activeAxis).toBe('column');
      });

      it('selecting rows after columns clears the column axis', () => {
        const mockGrid = createMockGrid(rows, cols);
        const plugin = new SelectionPlugin({ mode: ['row', 'column'] });
        plugin.attach(mockGrid);

        plugin.selectColumn('a');
        expect(plugin.getSelectedColumns()).toEqual(['a']);

        plugin.selectRows([0, 1]);
        expect(plugin.getSelectedColumns()).toEqual([]);
        expect(plugin.getSelection().activeAxis).toBe('row');
      });
    });

    it('handleQuery exposes selectColumns / getSelectedColumns', () => {
      const plugin = new SelectionPlugin({ mode: 'column' });
      plugin.attach(createMockGrid([], cols));

      plugin.handleQuery({ type: 'selectColumns', context: ['a', 'c'] } as any);
      expect(plugin.handleQuery({ type: 'getSelectedColumns' } as any)).toEqual(['a', 'c']);
    });

    it('handleQuery selectColumns batches into a single emit + render', () => {
      const plugin = new SelectionPlugin({ mode: 'column' });
      const mockGrid = createMockGrid([], cols);
      plugin.attach(mockGrid);

      const emitSpy = vi.spyOn(plugin as any, 'emit');
      const renderSpy = vi.spyOn(plugin as any, 'requestAfterRender');

      plugin.handleQuery({ type: 'selectColumns', context: ['a', 'b', 'c', 'd'] } as any);

      const selectionEmits = emitSpy.mock.calls.filter((c) => c[0] === 'selection-change');
      expect(selectionEmits).toHaveLength(1);
      expect(renderSpy).toHaveBeenCalledTimes(1);
      expect(plugin.getSelectedColumns()).toEqual(['a', 'b', 'c', 'd']);
    });

    it('selection-change.detail.selectedColumns is in visible-column order, not toggle order', () => {
      const mockGrid = createMockGrid([], cols);
      const plugin = new SelectionPlugin({ mode: 'column' });
      plugin.attach(mockGrid);

      // Toggle in non-visible order: d, a, c
      plugin.selectColumn('d', { toggle: true });
      plugin.selectColumn('a', { toggle: true });
      plugin.selectColumn('c', { toggle: true });

      const calls = mockGrid.dispatchEvent.mock.calls.filter((c: any[]) => c[0]?.type === 'selection-change');
      const lastDetail = calls[calls.length - 1][0].detail;
      expect(lastDetail.selectedColumns).toEqual(['a', 'c', 'd']);
    });
  });
});
