import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BaseGridPlugin } from '../plugin';
import type { ColumnInternal, GridColumnState, GridConfig, InternalGrid } from '../types';
import { ConfigManager } from './config-manager';

describe('ConfigManager', () => {
  let configManager: ConfigManager<{ id: number; name: string }>;
  let mockGrid: Partial<InternalGrid<{ id: number; name: string }>>;

  beforeEach(() => {
    mockGrid = {
      sourceRows: [],
      _sortState: null,
      _virtualization: { rowHeight: 28 } as InternalGrid['_virtualization'],
      _emit: vi.fn(),
      _clearRowPool: vi.fn(),
      _setup: vi.fn(),
      _applyAnimationConfig: vi.fn(),
      _requestSchedulerPhase: vi.fn(),
      _invalidateVisibleColumnsCache: vi.fn(),
      // Needed by renderHeader() and updateTemplate() called from setColumnOrder
      findHeaderRow: vi.fn(() => document.createElement('div')),
      _headerRowEl: document.createElement('div'),
      _visibleColumns: [],
      _gridTemplate: '',
      _resizeController: { onColumnResizeStart: vi.fn() } as any,
      effectiveConfig: {},
      style: { setProperty: vi.fn(), removeProperty: vi.fn() } as any,
    };
    configManager = new ConfigManager(mockGrid as InternalGrid<{ id: number; name: string }>);
  });

  describe('Source Management', () => {
    it('should set and get gridConfig', () => {
      const config: GridConfig<{ id: number; name: string }> = {
        columns: [{ field: 'id', header: 'ID' }],
        fitMode: 'fit',
      };
      configManager.setGridConfig(config);
      expect(configManager.getGridConfig()).toBe(config);
    });

    it('should set and get columns', () => {
      const columns = [{ field: 'id' as const, header: 'ID' }];
      configManager.setColumns(columns);
      expect(configManager.getColumns()).toBe(columns);
    });

    it('should set and get fitMode', () => {
      configManager.setFitMode('fit');
      expect(configManager.getFitMode()).toBe('fit');
    });

    it('should preserve runtime column.hidden mutations when the same gridConfig reference is set again', () => {
      // Regression: framework adapters (e.g. React's <DataGrid> ref callback) can re-assign
      // the same memoized gridConfig reference on every render. setGridConfig must short-circuit
      // on identity so the next merge() does not rebuild effectiveConfig.columns and wipe
      // runtime state like col.hidden written by setColumnVisible() / applyColumnState().
      const config: GridConfig<{ id: number; name: string }> = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name' },
        ],
      };
      configManager.setGridConfig(config);
      configManager.merge();
      configManager.setColumnVisible('id', false);
      expect(configManager.isColumnVisible('id')).toBe(false);

      // Re-set the SAME reference (simulating React ref callback re-running).
      configManager.setGridConfig(config);
      configManager.merge();

      // Hidden state must survive — sourcesChanged must NOT have been flipped.
      expect(configManager.isColumnVisible('id')).toBe(false);
    });
  });

  describe('Config Merge', () => {
    it('should merge gridConfig into effective config', () => {
      configManager.setGridConfig({
        columns: [{ field: 'id', header: 'ID' }],
        fitMode: 'fit',
      });
      configManager.merge();

      expect(configManager.effective.columns).toHaveLength(1);
      expect(configManager.effective.columns![0].field).toBe('id');
      expect(configManager.effective.fitMode).toBe('fit');
    });

    it('should apply individual prop overrides over gridConfig', () => {
      configManager.setGridConfig({
        fitMode: 'fit',
      });
      configManager.setFitMode('stretch');
      configManager.merge();

      expect(configManager.effective.fitMode).toBe('stretch');
    });

    it('should use columns prop over gridConfig columns', () => {
      configManager.setGridConfig({
        columns: [{ field: 'id', header: 'ID' }],
      });
      configManager.setColumns([{ field: 'name', header: 'Name' }]);
      configManager.merge();

      expect(configManager.effective.columns).toHaveLength(1);
      expect(configManager.effective.columns![0].field).toBe('name');
    });

    it('should infer columns from rows if none provided', () => {
      mockGrid.sourceRows = [{ id: 1, name: 'Test' }];
      configManager.merge();

      expect(configManager.effective.columns).toBeDefined();
      expect(configManager.effective.columns!.length).toBeGreaterThan(0);
    });

    it('should use minWidth as implicit width in fixed mode when width is omitted', () => {
      configManager.setGridConfig({
        fitMode: 'fixed',
        columns: [
          { field: 'firstName', header: 'First Name', minWidth: 100 },
          { field: 'lastName', header: 'Last Name', minWidth: 120 },
          { field: 'email', header: 'Email' },
        ],
      });
      configManager.merge();

      const firstName = configManager.columns.find((c) => c.field === 'firstName');
      const lastName = configManager.columns.find((c) => c.field === 'lastName');
      const email = configManager.columns.find((c) => c.field === 'email');

      expect(firstName?.width).toBe(100);
      expect(lastName?.width).toBe(120);
      expect(email?.width).toBe(80);
    });

    it('should ignore non-positive minWidth when assigning implicit fixed-mode widths', () => {
      configManager.setGridConfig({
        fitMode: 'fixed',
        columns: [
          { field: 'invalidZero', header: 'Invalid Zero', minWidth: 0 },
          { field: 'invalidNegative', header: 'Invalid Negative', minWidth: -10 },
          { field: 'valid', header: 'Valid', minWidth: 110 },
        ],
      });
      configManager.merge();

      const invalidZero = configManager.columns.find((c) => c.field === 'invalidZero');
      const invalidNegative = configManager.columns.find((c) => c.field === 'invalidNegative');
      const valid = configManager.columns.find((c) => c.field === 'valid');

      expect(invalidZero?.width).toBe(80);
      expect(invalidNegative?.width).toBe(80);
      expect(valid?.width).toBe(110);
    });
  });

  describe('Type Defaults', () => {
    const merge = (config: GridConfig<any>) => {
      configManager.setGridConfig(config as GridConfig<{ id: number; name: string }>);
      configManager.merge();
      return (field: string) => configManager.columns.find((c) => c.field === field) as any;
    };

    it('inherits arbitrary column properties from the matching type default', () => {
      const cellClass = () => 'money';
      const sortComparator = (a: number, b: number) => a - b;
      const col = merge({
        columns: [{ field: 'price', type: 'currency' }],
        typeDefaults: {
          currency: { width: 120, minWidth: 90, sortable: true, resizable: false, cellClass, sortComparator },
        } as any,
      })('price');

      expect(col.width).toBe(120);
      expect(col.minWidth).toBe(90);
      expect(col.sortable).toBe(true);
      expect(col.resizable).toBe(false);
      expect(col.cellClass).toBe(cellClass);
      expect(col.sortComparator).toBe(sortComparator);
    });

    it('inherits plugin-augmented properties without core knowing about them', () => {
      const editor = () => document.createElement('input');
      const col = merge({
        columns: [{ field: 'price', type: 'currency' }],
        typeDefaults: {
          currency: { editor, editorParams: { min: 0 }, editable: true, filterable: false, filterType: 'set' },
        } as any,
      })('price');

      expect(col.editor).toBe(editor);
      expect(col.editorParams).toEqual({ min: 0 });
      expect(col.editable).toBe(true);
      expect(col.filterable).toBe(false);
      expect(col.filterType).toBe('set');
    });

    it('lets an explicit column value win, including falsy ones', () => {
      const get = merge({
        columns: [
          { field: 'price', type: 'currency', width: 200, sortable: false },
          { field: 'cost', type: 'currency' },
        ],
        typeDefaults: { currency: { width: 120, sortable: true } } as any,
      });

      expect(get('price').width).toBe(200);
      expect(get('price').sortable).toBe(false);
      expect(get('cost').width).toBe(120);
      expect(get('cost').sortable).toBe(true);
    });

    it('never inherits identity or positioning properties', () => {
      const col = merge({
        columns: [{ field: 'price', type: 'currency' }],
        typeDefaults: {
          currency: { field: 'nope', header: 'Nope', order: 5, group: 'g', hidden: true, utility: true },
        } as any,
      })('price');

      expect(col.field).toBe('price');
      expect(col.header).toBeUndefined();
      expect(col.order).toBeUndefined();
      expect(col.group).toBeUndefined();
      expect(col.hidden).toBeUndefined();
      expect(col.utility).toBeUndefined();
    });

    it('treats column renderer and viewRenderer as aliases that both suppress the type renderer', () => {
      const typeRenderer = () => document.createElement('span');
      const viewRenderer = () => document.createElement('div');
      const get = merge({
        columns: [
          { field: 'price', type: 'currency', viewRenderer },
          { field: 'cost', type: 'currency' },
        ],
        typeDefaults: { currency: { renderer: typeRenderer } } as any,
      });

      expect(get('price').renderer).toBeUndefined();
      expect(get('price').viewRenderer).toBe(viewRenderer);
      expect(get('cost').renderer).toBe(typeRenderer);
    });

    it('ignores columns without a type and types without a default', () => {
      const get = merge({
        columns: [{ field: 'price', type: 'currency' }, { field: 'name' }],
        typeDefaults: { other: { width: 120 } } as any,
      });

      expect(get('price').width).toBeUndefined();
      expect(get('name').width).toBeUndefined();
    });

    describe('framework adapter defaults (#942)', () => {
      const cellClass = () => 'td-neg';
      const adapterDefault = {
        width: 222,
        cellClass,
        sortable: false,
        renderer: () => document.createElement('b'),
        format: (v: unknown) => `USD ${v}`,
        editor: () => document.createElement('input'),
        editorParams: { min: 0 },
      };
      const withAdapter = (defaults: Record<string, object> = { money: adapterDefault }) => {
        const getTypeDefault = vi.fn((type: string) => defaults[type]);
        (mockGrid as { __frameworkAdapter?: unknown }).__frameworkAdapter = { getTypeDefault };
        return getTypeDefault;
      };

      it('inherits non-lazy keys and leaves lazily resolved ones to the per-lookup resolvers', () => {
        withAdapter();
        const col = merge({ columns: [{ field: 'price', type: 'money' }] })('price');

        expect(col.width).toBe(222);
        expect(col.cellClass).toBe(cellClass);
        expect(col.sortable).toBe(false);
        expect(col.renderer).toBeUndefined();
        expect(col.format).toBeUndefined();
        expect(col.editor).toBeUndefined();
        expect(col.editorParams).toBeUndefined();
      });

      it('ranks column > gridConfig.typeDefaults > adapter default', () => {
        withAdapter();
        const get = merge({
          columns: [
            { field: 'price', type: 'money', width: 50 },
            { field: 'cost', type: 'money' },
          ],
          typeDefaults: { money: { width: 120 } } as any,
        });

        expect(get('price').width).toBe(50);
        expect(get('cost').width).toBe(120);
        expect(get('cost').cellClass).toBe(cellClass);
      });

      it('looks each type up once per merge', () => {
        const getTypeDefault = withAdapter();
        merge({
          columns: [
            { field: 'price', type: 'money' },
            { field: 'cost', type: 'money' },
          ],
        });

        expect(getTypeDefault).toHaveBeenCalledTimes(1);
      });

      it('re-merges when the adapter is attached after the first merge', () => {
        const get = merge({ columns: [{ field: 'price', type: 'money' }] });
        expect(get('price').width).toBeUndefined();

        withAdapter();
        configManager.merge();

        expect(get('price').width).toBe(222);
      });
    });
  });

  describe('Source immutability (#736)', () => {
    it('re-merges a `columns` prop with `order` without crashing or reordering the caller array', () => {
      const cols = [{ field: 'id' as const }, { field: 'name' as const, order: 0 }];
      configManager.setColumns(cols);
      configManager.merge();
      configManager.markSourcesChanged();
      expect(() => configManager.merge()).not.toThrow();

      expect(configManager.columns.map((c) => c.field)).toEqual(['name', 'id']);
      expect(cols.map((c) => c.field)).toEqual(['id', 'name']);
      expect(Object.isFrozen(cols)).toBe(false);
    });

    it('merges a deeply frozen gridConfig without throwing', () => {
      const config: GridConfig<{ id: number; name: string }> = {
        columns: [Object.freeze({ field: 'id' as const, type: 'number' as const })],
        typeDefaults: { number: Object.freeze({ width: 90 }) },
      };
      Object.freeze(config.columns);
      Object.freeze(config.typeDefaults);
      configManager.setGridConfig(Object.freeze(config));
      expect(() => configManager.merge()).not.toThrow();
      expect(configManager.columns[0]).toMatchObject({ field: 'id', width: 90, sortable: true });
    });

    it('never writes defaults onto source columns, so a changed typeDefaults applies on re-merge', () => {
      const format = (v: unknown) => `USD ${v}`;
      const cols = [{ field: 'id' as const, type: 'number' as const, width: 50 }];
      configManager.setGridConfig({ columns: cols, typeDefaults: { number: { format } } } as GridConfig<any>);
      configManager.merge();
      expect(configManager.columns[0].format).toBe(format);
      expect(cols[0]).toEqual({ field: 'id', type: 'number', width: 50 });

      configManager.setGridConfig({ columns: cols });
      configManager.merge();
      expect(configManager.columns[0].format).toBeUndefined();
    });
  });

  describe('Column Visibility', () => {
    beforeEach(() => {
      configManager.setGridConfig({
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name' },
        ],
      });
      configManager.merge();
    });

    it('should hide a column', () => {
      const result = configManager.setColumnVisible('id', false);
      expect(result).toBe(true);
      expect(configManager.isColumnVisible('id')).toBe(false);
    });

    it('should show a hidden column', () => {
      configManager.setColumnVisible('id', false);
      const result = configManager.setColumnVisible('id', true);
      expect(result).toBe(true);
      expect(configManager.isColumnVisible('id')).toBe(true);
    });

    it('should toggle column visibility', () => {
      const initialVisible = configManager.isColumnVisible('id');
      configManager.toggleColumnVisibility('id');
      expect(configManager.isColumnVisible('id')).toBe(!initialVisible);
    });

    it('should not hide the last visible column', () => {
      configManager.setColumnVisible('id', false);
      const result = configManager.setColumnVisible('name', false);
      expect(result).toBe(false);
      expect(configManager.isColumnVisible('name')).toBe(true);
    });

    it('should not hide lockVisible column', () => {
      configManager.setGridConfig({
        columns: [
          { field: 'id', header: 'ID', lockVisible: true },
          { field: 'name', header: 'Name' },
        ],
      });
      configManager.merge();

      const result = configManager.setColumnVisible('id', false);
      expect(result).toBe(false);
      expect(configManager.isColumnVisible('id')).toBe(true);
    });

    it('should show all columns', () => {
      configManager.setColumnVisible('id', false);
      configManager.showAllColumns();
      expect(configManager.isColumnVisible('id')).toBe(true);
      expect(configManager.isColumnVisible('name')).toBe(true);
    });

    it('should emit visibility event', () => {
      configManager.setColumnVisible('id', false);
      expect(mockGrid._emit).toHaveBeenCalledWith(
        'column-visibility',
        expect.objectContaining({
          field: 'id',
          visible: false,
        }),
      );
    });

    it('should return all columns with visibility info', () => {
      configManager.setColumnVisible('id', false);
      const allCols = configManager.getAllColumns();

      expect(allCols).toHaveLength(2);
      expect(allCols.find((c) => c.field === 'id')?.visible).toBe(false);
      expect(allCols.find((c) => c.field === 'name')?.visible).toBe(true);
    });
  });

  describe('Column Order', () => {
    beforeEach(() => {
      configManager.setGridConfig({
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name' },
          { field: 'email', header: 'Email' },
        ],
      });
      configManager.merge();
    });

    it('should get column order', () => {
      const order = configManager.getColumnOrder();
      expect(order).toEqual(['id', 'name', 'email']);
    });

    it('should set column order', () => {
      configManager.setColumnOrder(['email', 'id', 'name']);
      const order = configManager.getColumnOrder();
      expect(order).toEqual(['email', 'id', 'name']);
    });

    it('should call render functions after reorder', () => {
      configManager.setColumnOrder(['email', 'id', 'name']);
      expect(mockGrid._requestSchedulerPhase).toHaveBeenCalled();
    });
  });

  describe('State Management', () => {
    beforeEach(() => {
      configManager.setGridConfig({
        columns: [
          { field: 'id', header: 'ID', width: 100 },
          { field: 'name', header: 'Name', width: 200 },
        ],
      });
      configManager.merge();
    });

    it('should collect column state', () => {
      const plugins: BaseGridPlugin[] = [];
      const state = configManager.collectState(plugins);

      expect(state.columns).toHaveLength(2);
      expect(state.columns[0].field).toBe('id');
      expect(state.columns[0].visible).toBe(true);
      expect(state.columns[0].order).toBe(0);
    });

    it('should apply column state', () => {
      const plugins: BaseGridPlugin[] = [];
      const state: GridColumnState = {
        columns: [
          { field: 'name', order: 0, visible: true, width: 300 },
          { field: 'id', order: 1, visible: false, width: 150 },
        ],
      };

      configManager.applyState(state, plugins);

      // Check order was applied
      expect(configManager.getColumnOrder()).toEqual(['name', 'id']);
      // Check visibility was applied
      expect(configManager.isColumnVisible('id')).toBe(false);
      // Check width was applied
      const idCol = configManager.columns.find((c) => c.field === 'id') as ColumnInternal<unknown>;
      expect(idCol.__renderedWidth).toBe(150);
    });

    it('should not serialize CSS track widths as pixels', () => {
      configManager.setGridConfig({
        columns: [
          { field: 'percent', header: 'Percent', width: '30%' },
          { field: 'fraction', header: 'Fraction', width: '2fr' },
          { field: 'minmax', header: 'Minmax', width: 'minmax(120px, 1fr)' },
          { field: 'pixels', header: 'Pixels', width: 150 },
        ],
      });
      configManager.merge();

      const state = configManager.collectState([]);

      expect(state.columns.find((column) => column.field === 'percent')?.width).toBeUndefined();
      expect(state.columns.find((column) => column.field === 'fraction')?.width).toBeUndefined();
      expect(state.columns.find((column) => column.field === 'minmax')?.width).toBeUndefined();
      expect(state.columns.find((column) => column.field === 'pixels')?.width).toBe(150);
    });

    it('should ignore non-finite widths when applying column state', () => {
      const invalidWidths = [Number.NaN, Number.POSITIVE_INFINITY, null];

      for (const width of invalidWidths) {
        configManager.applyState(
          {
            columns: [{ field: 'id', order: 0, visible: true, width: width as number }],
          },
          [],
        );

        const idCol = configManager.columns.find((column) => column.field === 'id');
        expect(idCol?.width).toBe(100);
        expect((idCol as ColumnInternal<unknown> | undefined)?.__renderedWidth).toBeUndefined();
      }
    });

    it('should not serialize non-finite rendered widths', () => {
      configManager.setGridConfig({
        columns: [
          { field: 'nan', header: 'NaN', width: 100 },
          { field: 'infinity', header: 'Infinity', width: 100 },
        ],
      });
      configManager.merge();

      const nanColumn = configManager.columns.find((column) => column.field === 'nan') as ColumnInternal<unknown>;
      const infinityColumn = configManager.columns.find(
        (column) => column.field === 'infinity',
      ) as ColumnInternal<unknown>;
      nanColumn.__renderedWidth = Number.NaN;
      infinityColumn.__renderedWidth = Number.POSITIVE_INFINITY;

      const state = configManager.collectState([]);

      expect(state.columns.find((column) => column.field === 'nan')?.width).toBeUndefined();
      expect(state.columns.find((column) => column.field === 'infinity')?.width).toBeUndefined();
    });

    it('should reset state to original', () => {
      const plugins: BaseGridPlugin[] = [];

      // Make changes
      configManager.setColumnVisible('id', false);
      configManager.setColumnOrder(['name', 'id']);

      // Reset
      configManager.resetState(plugins);

      // Columns should be visible again
      expect(configManager.isColumnVisible('id')).toBe(true);
    });

    it('should request state change with debounce', async () => {
      const plugins: BaseGridPlugin[] = [];

      configManager.requestStateChange(plugins);
      configManager.requestStateChange(plugins);
      configManager.requestStateChange(plugins);

      // Wait for debounce
      await new Promise((resolve) => setTimeout(resolve, 150));

      // Should only emit once due to debounce
      expect(mockGrid._emit).toHaveBeenCalledTimes(1);
      expect(mockGrid._emit).toHaveBeenCalledWith('column-state-change', expect.any(Object));
    });
  });

  describe('Cleanup', () => {
    it('should dispose resources', () => {
      configManager.dispose();
      // Should not throw
      expect(true).toBe(true);
    });
  });

  describe('Two-Layer Config Architecture', () => {
    it('should create frozen original config from sources', () => {
      configManager.setGridConfig({
        columns: [{ field: 'id', header: 'ID' }],
      });
      configManager.merge();

      // Original config should be frozen
      const original = configManager.original;
      expect(Object.isFrozen(original)).toBe(true);
      expect(original.columns?.length).toBe(1);
    });

    it('should clone original to mutable effective config', () => {
      configManager.setGridConfig({
        columns: [{ field: 'id', header: 'ID' }],
      });
      configManager.merge();

      // Effective should be a different object
      expect(configManager.effective).not.toBe(configManager.original);

      // But have same structure
      expect(configManager.effective.columns?.length).toBe(1);
    });

    it('should allow runtime mutations on effective config', () => {
      configManager.setGridConfig({
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name' },
        ],
      });
      configManager.merge();

      // Hide a column via API (mutates effective config)
      configManager.setColumnVisible('id', false);

      // Effective config should be mutated
      expect(configManager.isColumnVisible('id')).toBe(false);

      // Original config should NOT be mutated
      const originalIdCol = configManager.original.columns?.find((c) => c.field === 'id');
      expect(originalIdCol?.hidden).toBeFalsy();
    });

    it('should reset effective to original on resetState', () => {
      configManager.setGridConfig({
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name' },
        ],
      });
      configManager.merge();

      // Make runtime changes
      configManager.setColumnVisible('id', false);
      expect(configManager.isColumnVisible('id')).toBe(false);

      // Reset state
      configManager.resetState([]);

      // Should be back to original
      expect(configManager.isColumnVisible('id')).toBe(true);
    });

    it('should rebuild both layers when sources change', () => {
      // Initial config
      configManager.setGridConfig({
        columns: [{ field: 'id', header: 'ID' }],
      });
      configManager.merge();
      expect(configManager.columns.length).toBe(1);

      // Change sources
      configManager.setGridConfig({
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name' },
        ],
      });
      configManager.merge();

      // Both layers should have new structure
      expect(configManager.original.columns?.length).toBe(2);
      expect(configManager.effective.columns?.length).toBe(2);
    });

    it('should discard runtime state when sources change', () => {
      // Initial config with two columns
      configManager.setGridConfig({
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name' },
        ],
      });
      configManager.merge();

      // Make runtime change (hide a column)
      configManager.setColumnVisible('id', false);
      expect(configManager.isColumnVisible('id')).toBe(false);

      // Change sources (triggers rebuild of both layers)
      configManager.setGridConfig({
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name' },
        ],
      });
      configManager.merge();

      // Runtime state should be discarded (column visible again)
      expect(configManager.isColumnVisible('id')).toBe(true);
    });

    it('should preserve width changes in effective until sources change', () => {
      configManager.setGridConfig({
        columns: [{ field: 'id', header: 'ID', width: 100 }],
      });
      configManager.merge();

      // Simulate user-resized width (runtime mutation)
      const col = configManager.columns.find((c) => c.field === 'id') as ColumnInternal<unknown>;
      col.width = 200;

      // Width is preserved in effective
      expect(configManager.columns.find((c) => c.field === 'id')?.width).toBe(200);

      // Original still has source width
      expect(configManager.original.columns?.find((c) => c.field === 'id')?.width).toBe(100);

      // Source change rebuilds both layers
      configManager.setGridConfig({
        columns: [{ field: 'id', header: 'ID', width: 100 }],
      });
      configManager.merge();

      // Width reset to source value
      expect(configManager.columns.find((c) => c.field === 'id')?.width).toBe(100);
    });
  });
});
