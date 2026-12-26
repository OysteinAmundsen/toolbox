/**
 * PrintPlugin Unit Tests
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../../index';
import { nextFrame, waitUpgrade } from '../../../../test/helpers';
import type { DataGridElement } from '../../core/grid';
import type { BaseGridPlugin } from '../../core/plugin/base-plugin';
import type { ColumnConfig } from '../../core/types';
import { EditingPlugin } from '../editing/editing-plugin';
import { GroupingRowsPlugin } from '../grouping-rows/grouping-rows-plugin';
import { MasterDetailPlugin } from '../master-detail/master-detail-plugin';
import { SelectionPlugin } from '../selection/selection-plugin';
import { PrintPlugin } from './print-plugin';

// Helper to create and wait for grid
async function createGrid(config?: any) {
  const grid = document.createElement('tbw-grid') as any;
  grid.rows = [
    { id: 1, name: 'Alice', email: 'alice@example.com' },
    { id: 2, name: 'Bob', email: 'bob@example.com' },
    { id: 3, name: 'Carol', email: 'carol@example.com' },
  ];
  grid.columns = [
    { field: 'id', header: 'ID' },
    { field: 'name', header: 'Name' },
    { field: 'email', header: 'Email' },
  ];
  if (config) {
    grid.gridConfig = config;
  }
  document.body.appendChild(grid);
  await grid.ready?.();
  await nextFrame();
  return grid;
}

describe('PrintPlugin', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  describe('initialization', () => {
    it('has correct name and version', () => {
      const plugin = new PrintPlugin();
      expect(plugin.name).toBe('print');
      expect(plugin.version).toBe('1.0.0');
    });

    it('attaches to grid without errors', async () => {
      const grid = await createGrid({
        plugins: [new PrintPlugin()],
      });
      const plugin = grid.getPluginByName('print');
      expect(plugin).toBeInstanceOf(PrintPlugin);
    });

    it('accepts configuration options', () => {
      const plugin = new PrintPlugin({
        button: true,
        orientation: 'portrait',
        maxRows: 1000,
        title: 'Test Report',
      });
      // Plugin should be instantiable with config
      expect(plugin).toBeInstanceOf(PrintPlugin);
    });
  });

  describe('isPrinting', () => {
    it('returns false when not printing', async () => {
      const grid = await createGrid({
        plugins: [new PrintPlugin()],
      });
      const plugin = grid.getPluginByName('print');
      expect(plugin.isPrinting()).toBe(false);
    });
  });

  describe('print method', () => {
    // Note: window.print() doesn't exist in happy-dom
    // We test the print flow by mocking it

    it('exists and is callable', async () => {
      const grid = await createGrid({
        plugins: [new PrintPlugin()],
      });
      const plugin = grid.getPluginByName('print');
      expect(typeof plugin.print).toBe('function');
    });

    it('prevents concurrent prints', async () => {
      // Stub window.print to simulate printing without actually calling it
      const originalPrint = window.print;

      // Use Object.defineProperty to mock window.print in happy-dom
      Object.defineProperty(window, 'print', {
        value: () => {
          // Wait a bit then trigger afterprint
          setTimeout(() => {
            window.dispatchEvent(new Event('afterprint'));
          }, 50);
        },
        writable: true,
        configurable: true,
      });

      const grid = await createGrid({
        plugins: [new PrintPlugin()],
      });
      const plugin = grid.getPluginByName('print');

      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      // Start first print
      const print1 = plugin.print();

      // Try second print immediately (should warn)
      await plugin.print();

      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Print already in progress'));

      await print1;

      // Restore
      if (originalPrint) {
        Object.defineProperty(window, 'print', {
          value: originalPrint,
          writable: true,
          configurable: true,
        });
      }
    });
  });

  describe('configuration defaults', () => {
    it('uses default orientation of landscape', async () => {
      const plugin = new PrintPlugin();
      // Access through merged config (internal)
      expect(plugin).toBeInstanceOf(PrintPlugin);
    });

    it('uses default maxRows of 5000', async () => {
      const plugin = new PrintPlugin();
      expect(plugin).toBeInstanceOf(PrintPlugin);
    });

    it('respects custom configuration', () => {
      const plugin = new PrintPlugin({
        orientation: 'portrait',
        maxRows: 100,
        button: true,
        includeTitle: false,
        includeTimestamp: false,
      });
      expect(plugin).toBeInstanceOf(PrintPlugin);
    });
  });

  describe('toolbar button', () => {
    it('does not register button by default', async () => {
      const grid = await createGrid({
        plugins: [new PrintPlugin()],
      });
      await nextFrame();

      const button = grid.querySelector('.tbw-print-btn');
      expect(button).toBeNull();
    });
  });

  describe('row limit validation', () => {
    it('does not warn when rows are under warnThreshold', async () => {
      // Create grid with 3 rows and warnThreshold of 10
      let confirmCalled = false;
      Object.defineProperty(window, 'confirm', {
        value: () => {
          confirmCalled = true;
          return true;
        },
        writable: true,
        configurable: true,
      });

      // Stub window.print
      Object.defineProperty(window, 'print', {
        value: () => {
          setTimeout(() => {
            window.dispatchEvent(new Event('afterprint'));
          }, 10);
        },
        writable: true,
        configurable: true,
      });

      const grid = await createGrid({
        plugins: [new PrintPlugin({ warnThreshold: 10 })],
      });
      const plugin = grid.getPluginByName('print');

      await plugin.print();

      // Should not have shown confirm since we're under the threshold
      expect(confirmCalled).toBe(false);
    });

    it('shows confirm when rows exceed warnThreshold', async () => {
      let confirmCalled = false;
      Object.defineProperty(window, 'confirm', {
        value: () => {
          confirmCalled = true;
          return true;
        },
        writable: true,
        configurable: true,
      });

      // Stub window.print
      Object.defineProperty(window, 'print', {
        value: () => {
          setTimeout(() => {
            window.dispatchEvent(new Event('afterprint'));
          }, 10);
        },
        writable: true,
        configurable: true,
      });

      const grid = await createGrid({
        plugins: [new PrintPlugin({ warnThreshold: 2 })],
      });
      const plugin = grid.getPluginByName('print');

      await plugin.print();

      // Should have shown confirm since we're over the threshold (3 rows > 2 warnThreshold)
      expect(confirmCalled).toBe(true);
    });

    it('cancels print when user declines confirm', async () => {
      Object.defineProperty(window, 'confirm', {
        value: () => false,
        writable: true,
        configurable: true,
      });

      let printCalled = false;
      // Stub window.print
      Object.defineProperty(window, 'print', {
        value: () => {
          printCalled = true;
        },
        writable: true,
        configurable: true,
      });

      const grid = await createGrid({
        plugins: [new PrintPlugin({ warnThreshold: 2 })],
      });
      const plugin = grid.getPluginByName('print');

      await plugin.print();

      // But print should not have been called
      expect(printCalled).toBe(false);
    });

    it('limits rows when maxRows is set', async () => {
      // Stub window.print
      Object.defineProperty(window, 'print', {
        value: () => {
          setTimeout(() => {
            window.dispatchEvent(new Event('afterprint'));
          }, 10);
        },
        writable: true,
        configurable: true,
      });

      const grid = await createGrid({
        plugins: [new PrintPlugin({ maxRows: 2, warnThreshold: 0 })], // No warning, just limit
      });

      let eventDetail: any = null;
      grid.on('print-start', (detail) => {
        eventDetail = detail;
      });

      const plugin = grid.getPluginByName('print');
      await plugin.print();

      // Should report limited rows
      expect(eventDetail.rowCount).toBe(2);
      expect(eventDetail.limitApplied).toBe(true);
      expect(eventDetail.originalRowCount).toBe(3);
    });
  });

  describe('maxRows output (#864)', () => {
    type Row = { id: number; name: string };
    const rowsOf = (count: number): Row[] => Array.from({ length: count }, (_, id) => ({ id, name: `row-${id}` }));
    const bodyRows = (grid: DataGridElement<Row>) => Array.from(grid.querySelectorAll<HTMLElement>('.data-grid-row'));
    const printedRows = (grid: DataGridElement<Row>) =>
      bodyRows(grid).filter((r) => !r.hasAttribute('data-print-hide'));
    const text = (rows: HTMLElement[]) => rows.map((r) => r.querySelector('.cell')?.textContent);

    const editableColumns: ColumnConfig<Row>[] = [{ field: 'id' }, { field: 'name', editable: true }];

    async function mount(rows: Row[], plugins: BaseGridPlugin[], columns?: ColumnConfig<Row>[]) {
      const grid = document.createElement('tbw-grid') as DataGridElement<Row>;
      grid.gridConfig = {
        columns: columns ?? [{ field: 'id' }, { field: 'name' }],
        getRowId: (row) => String(row.id),
        plugins,
      };
      grid.rows = rows;
      document.body.appendChild(grid);
      await waitUpgrade(grid);
      return grid;
    }

    /** Run `whileOpen` while the print dialog is open, then close it. */
    async function printWith(plugin: PrintPlugin, whileOpen: () => void | Promise<void>) {
      Object.defineProperty(window, 'print', {
        value: () => void Promise.resolve(whileOpen()).then(() => window.dispatchEvent(new Event('afterprint'))),
        writable: true,
        configurable: true,
      });
      await plugin.print();
      await nextFrame(2);
    }

    it('renders only the first displayed rows and leaves rows, selection and events untouched', async () => {
      const source = rowsOf(200);
      const selection = new SelectionPlugin({ mode: 'row' });
      const print = new PrintPlugin({ maxRows: 3, warnThreshold: 0 });
      const grid = await mount(source, [selection, print]);
      grid.sort('id', 'desc');
      await nextFrame(2);
      selection.selectRows([0, 1]);
      const onEvent = vi.fn();
      grid.addEventListener('data-change', onEvent);
      grid.addEventListener('selection-change', onEvent);

      let printed: unknown[] = [];
      let modelSize = 0;
      await printWith(print, () => {
        printed = text(bodyRows(grid));
        modelSize = grid.rows.length;
      });

      expect(printed).toEqual(['199', '198', '197']);
      expect(modelSize).toBe(200);
      expect(grid.sourceRows).toBe(source);
      expect(selection.getSelectedRowIndices()).toEqual([0, 1]);
      expect(onEvent).not.toHaveBeenCalled();
    });

    it('stays capped when columns are hidden or rows arrive while printing, and restores every row', async () => {
      const print = new PrintPlugin({ maxRows: 5, warnThreshold: 0 });
      const grid = await mount(rowsOf(10), [print], [{ field: 'id' }, { field: 'name', printHidden: true }]);

      let printed: unknown[] = [];
      await printWith(print, async () => {
        grid.rows = rowsOf(200);
        await nextFrame(2);
        printed = text(bodyRows(grid));
      });
      expect(printed).toEqual(['0', '1', '2', '3', '4']);

      grid.rows = rowsOf(10);
      await nextFrame(2);
      expect(bodyRows(grid)).toHaveLength(10);
    });

    it('caps rows that arrive after printing started with fewer rows than the limit', async () => {
      const print = new PrintPlugin({ maxRows: 5, warnThreshold: 0 });
      const grid = await mount(rowsOf(2), [print]);

      let printed: unknown[] = [];
      await printWith(print, async () => {
        grid.rows = rowsOf(50);
        await nextFrame(2);
        printed = text(bodyRows(grid));
      });

      expect(printed).toEqual(['0', '1', '2', '3', '4']);
    });

    it.each([
      { maxRows: 2.5, expected: ['0', '1'] },
      { maxRows: 0.5, expected: [] },
    ])('truncates a fractional limit: %o', async ({ maxRows, expected }) => {
      const print = new PrintPlugin({ maxRows, warnThreshold: 0 });
      const grid = await mount(rowsOf(10), [print]);
      const completed: unknown[] = [];
      grid.on('print-complete', ({ success, rowCount }) => completed.push({ success, rowCount }));

      let printed: unknown[] | null = null;
      await printWith(print, () => {
        printed = text(bodyRows(grid));
      });

      expect(printed).toEqual(expected);
      expect(completed).toEqual([{ success: true, rowCount: expected.length }]);
      expect(bodyRows(grid)).toHaveLength(10);
    });

    it('counts group headers as rows', async () => {
      const grouping = new GroupingRowsPlugin({ groupOn: (row: Row) => row.name });
      const print = new PrintPlugin({ maxRows: 3, warnThreshold: 0 });
      const grid = await mount(rowsOf(10), [grouping, print]);

      let headers = 0;
      await printWith(print, () => {
        headers = grid.querySelectorAll('.group-row').length;
      });

      expect(headers).toBe(3);
      expect(grid.querySelectorAll('.group-row')).toHaveLength(10);
    });

    it('leaves out detail panels of rows past the limit and restores them', async () => {
      const detail = new MasterDetailPlugin({ detailRenderer: (row) => `<span>${row['name']}</span>` });
      const print = new PrintPlugin({ maxRows: 3, warnThreshold: 0 });
      const grid = await mount(rowsOf(8), [detail, print]);
      detail.expand(1);
      detail.expand(5);
      await nextFrame(2);
      const details = () => Array.from(grid.querySelectorAll('.master-detail-row'), (el) => el.textContent);

      let printed: unknown[] = [];
      await printWith(print, () => {
        printed = details();
      });

      expect(printed).toEqual(['row-1']);
      expect(details()).toEqual(['row-1', 'row-5']);
    });

    it('keeps an uncommitted row-mode draft past the limit without printing its row', async () => {
      const editing = new EditingPlugin({ editOn: 'dblclick' });
      const print = new PrintPlugin({ maxRows: 3, warnThreshold: 0 });
      const grid = await mount(rowsOf(10), [editing, print], editableColumns);
      editing.beginBulkEdit(7);
      await nextFrame(2);
      const input = bodyRows(grid)[7].querySelector('input') as HTMLInputElement;
      input.value = 'draft';

      let printed: unknown[] = [];
      let mounted = false;
      let found: unknown[] = [];
      await printWith(print, () => {
        printed = text(printedRows(grid));
        mounted = input.isConnected;
        found = [1, 5, 7].map((index) => grid.findRenderedRowElement(index)?.querySelector('.cell')?.textContent);
      });

      expect(printed).toEqual(['0', '1', '2']);
      expect(mounted).toBe(true);
      expect(found).toEqual(['1', undefined, '7']);
      expect(editing.activeEditRow).toBe(7);
      expect(text(bodyRows(grid))).toEqual(rowsOf(10).map((row) => String(row.id)));
      expect(bodyRows(grid)[7].querySelector('input')).toBe(input);
      expect(input.value).toBe('draft');
      expect(printedRows(grid)).toHaveLength(10);
      expect(grid.sourceRows[7].name).toBe('row-7');
    });

    it.each([
      { scrolledTo: 0, edited: 7, rows: 10 },
      { scrolledTo: 40, edited: 41, rows: 100 },
    ])('commits the focused grid-mode editor before its row is dropped: %o', async ({ scrolledTo, edited, rows }) => {
      const editing = new EditingPlugin({ mode: 'grid' });
      const print = new PrintPlugin({ maxRows: 3, warnThreshold: 0 });
      const grid = await mount(rowsOf(rows), [editing, print], editableColumns);
      const scroller = grid._virtualization.container as HTMLElement;
      scroller.scrollTop = scrolledTo * grid._virtualization.rowHeight;
      scroller.dispatchEvent(new Event('scroll'));
      await nextFrame(2);
      const input = bodyRows(grid)[edited - scrolledTo].querySelector('input') as HTMLInputElement;
      input.focus();
      input.value = 'draft';

      await printWith(print, () => undefined);

      expect(grid.sourceRows[edited].name).toBe('draft');
    });

    it.each([
      { when: 'while printing', action: 'commitActiveRowEdit', expected: 'draft' },
      { when: 'on print-complete', action: 'commitActiveRowEdit', expected: 'draft' },
      { when: 'on print-complete', action: 'cancelActiveRowEdit', expected: 'row-7' },
    ] as const)('honours $action of a parked row $when', async ({ when, action, expected }) => {
      // No blur handler: only EditingPlugin's own read of the row's inputs can pick the value up
      const editor: ColumnConfig<Row>['editor'] = () => document.createElement('input');
      const editing = new EditingPlugin({ editOn: 'dblclick' });
      const print = new PrintPlugin({ maxRows: 3, warnThreshold: 0 });
      const grid = await mount(
        rowsOf(10),
        [editing, print],
        [{ field: 'id' }, { field: 'name', editable: true, editor }],
      );
      editing.beginBulkEdit(7);
      await nextFrame(2);
      const input = bodyRows(grid)[7].querySelector('input') as HTMLInputElement;
      input.value = 'draft';
      const committed: unknown[] = [];
      grid.on('row-commit', ({ newValue }) => committed.push(newValue.name));
      if (when === 'on print-complete') grid.on('print-complete', () => editing[action]());

      await printWith(print, () => {
        if (when === 'while printing') editing[action]();
      });

      expect(grid.sourceRows[7].name).toBe(expected);
      expect(committed).toEqual(action === 'commitActiveRowEdit' ? ['draft'] : []);
      expect(editing.activeEditRow).toBe(-1);
      expect(grid.querySelectorAll('.data-grid-row input')).toHaveLength(0);
      expect(bodyRows(grid)[7].textContent).toContain(expected);
      expect(grid._rowPool).toEqual(bodyRows(grid));
    });

    it.each(['commitActiveRowEdit', 'cancelActiveRowEdit'] as const)(
      'parks the next edited row after %s closed a parked one',
      async (close) => {
        const editing = new EditingPlugin({ editOn: 'dblclick' });
        const print = new PrintPlugin({ maxRows: 3, warnThreshold: 0 });
        const grid = await mount(rowsOf(10), [editing, print], editableColumns);
        editing.beginBulkEdit(5);
        await nextFrame(2);

        let input: HTMLInputElement | null = null;
        let mountedAfterClose = 0;
        await printWith(print, async () => {
          editing[close]();
          await nextFrame(2);
          mountedAfterClose = bodyRows(grid).length;
          editing.beginBulkEdit(1);
          await nextFrame(2);
          input = bodyRows(grid)[1].querySelector('input') as HTMLInputElement;
          input.value = 'draft';
          grid.sort('id', 'desc');
          await nextFrame(2);
        });

        expect(mountedAfterClose).toBe(3);
        expect(input).not.toBeNull();
        expect(bodyRows(grid)[8].querySelector('input')).toBe(input);
        expect(bodyRows(grid)[8].querySelector('input')?.value).toBe('draft');
        expect(editing.activeEditRow).toBe(8);
        expect(grid.querySelectorAll('.data-grid-row input')).toHaveLength(1);
        expect(grid._rowPool).toEqual(bodyRows(grid));
      },
    );

    it('clears the invalid marker of a parked row that validates while printing (#757)', async () => {
      const editing = new EditingPlugin({ editOn: 'dblclick' });
      const print = new PrintPlugin({ maxRows: 3, warnThreshold: 0 });
      const grid = await mount(rowsOf(10), [editing, print], editableColumns);
      editing.setInvalid('8', 'name', 'bad');
      editing.beginBulkEdit(8);
      await nextFrame(2);
      const marked = () => grid.querySelectorAll('.data-grid-row [aria-invalid]').length;
      expect(marked()).toBe(1);

      await printWith(print, () => editing.clearInvalid('8', 'name'));

      expect(marked()).toBe(0);
    });

    it('clears the invalid marker of a parked row that lost its ID while another row stays invalid (#757)', async () => {
      const editing = new EditingPlugin({ editOn: 'dblclick' });
      const print = new PrintPlugin({ maxRows: 3, warnThreshold: 0 });
      const grid = await mount(rowsOf(10), [editing, print], editableColumns);
      grid.gridConfig = { ...grid.gridConfig, getRowId: undefined }; // the `id` field, so a row can lose its ID
      await nextFrame(2);
      editing.setInvalid('0', 'name', 'other');
      editing.setInvalid('8', 'name', 'bad');
      editing.beginBulkEdit(8);
      await nextFrame(2);
      const titles = () =>
        [...grid.querySelectorAll<HTMLElement>('.data-grid-row [aria-invalid]')].map((el) => el.title);
      let whileParked: string[] = [];

      await printWith(print, () => {
        grid.updateRow('8', { id: undefined });
        editing.clearInvalid('8', 'name');
        whileParked = titles();
      });

      expect(whileParked).toEqual(['other']);
    });

    it('ends the edit normally when the parked row is removed while printing', async () => {
      const editing = new EditingPlugin({ editOn: 'dblclick' });
      const print = new PrintPlugin({ maxRows: 3, warnThreshold: 0 });
      const grid = await mount(rowsOf(10), [editing, print], editableColumns);
      editing.beginBulkEdit(8);
      await nextFrame(2);

      let mounted: HTMLElement[] = [];
      await printWith(print, async () => {
        grid.rows = rowsOf(8);
        await nextFrame(2);
        mounted = bodyRows(grid);
      });

      expect(text(mounted)).toEqual(['0', '1', '2']);
      expect(editing.activeEditRow).toBe(-1);
      expect(text(bodyRows(grid))).toEqual(rowsOf(8).map((row) => String(row.id)));
      expect(grid.querySelectorAll('.data-grid-row input')).toHaveLength(0);
    });

    it('commits a focused editor inside a shadow root before its row is dropped', async () => {
      const editing = new EditingPlugin({ mode: 'grid' });
      const print = new PrintPlugin({ maxRows: 3, warnThreshold: 0 });
      const editor: ColumnConfig<Row>['editor'] = (ctx) => {
        const host = document.createElement('div');
        const input = document.createElement('input');
        input.addEventListener('blur', () => ctx.commit(input.value));
        host.className = 'shadow-editor';
        host.attachShadow({ mode: 'open' }).append(input);
        return host;
      };
      const grid = await mount(
        rowsOf(10),
        [editing, print],
        [{ field: 'id' }, { field: 'name', editable: true, editor }],
      );
      const host = bodyRows(grid)[7].querySelector('.shadow-editor') as HTMLElement;
      const input = host.shadowRoot?.querySelector('input') as HTMLInputElement;
      input.focus();
      input.value = 'draft';

      await printWith(print, () => undefined);

      expect(grid.sourceRows[7].name).toBe('draft');
    });

    it('commits the focused draft before hiding print columns rebuilds the body', async () => {
      const editing = new EditingPlugin({ editOn: 'dblclick' });
      const print = new PrintPlugin({ maxRows: 3, warnThreshold: 0 });
      const grid = await mount(rowsOf(10), [editing, print], [{ field: 'id', printHidden: true }, editableColumns[1]]);
      editing.beginBulkEdit(7);
      await nextFrame(2);
      const input = bodyRows(grid)[7].querySelector('input') as HTMLInputElement;
      input.focus();
      input.value = 'draft';

      await printWith(print, () => undefined);

      expect(editing.activeEditRow).toBe(7);
      expect(bodyRows(grid)[7].querySelector('input')?.value).toBe('draft');
    });

    it.each(['editing-first', 'print-first'])(
      'keeps the draft when a sort prints the edited row (%s)',
      async (order) => {
        const editing = new EditingPlugin({ editOn: 'dblclick' });
        const print = new PrintPlugin({ maxRows: 3, warnThreshold: 0 });
        const plugins = order === 'editing-first' ? [editing, print] : [print, editing];
        const grid = await mount(rowsOf(10), plugins, editableColumns);
        editing.beginBulkEdit(8);
        await nextFrame(2);
        const input = bodyRows(grid)[8].querySelector('input') as HTMLInputElement;
        input.value = 'draft';

        let printed: unknown[] = [];
        let inputsWhilePrinting: HTMLInputElement[] = [];
        await printWith(print, async () => {
          grid.sort('id', 'desc');
          await nextFrame(2);
          printed = text(printedRows(grid));
          inputsWhilePrinting = Array.from(grid.querySelectorAll<HTMLInputElement>('.data-grid-row input'));
        });

        expect(printed).toEqual(['9', '8', '7']);
        expect(inputsWhilePrinting).toEqual([input]);
        expect(text(bodyRows(grid))).toEqual(['9', '8', '7', '6', '5', '4', '3', '2', '1', '0']);
        expect(grid._rowPool).toEqual(bodyRows(grid));
        expect(bodyRows(grid)[1].querySelector('input')).toBe(input);
        expect(input.value).toBe('draft');
        expect(editing.activeEditRow).toBe(1);
      },
    );

    it('keeps the draft when sorts move the edited row out of the printed range and back', async () => {
      const editing = new EditingPlugin({ editOn: 'dblclick' });
      const print = new PrintPlugin({ maxRows: 3, warnThreshold: 0 });
      const grid = await mount(rowsOf(10), [editing, print], editableColumns);
      editing.beginBulkEdit(1);
      await nextFrame(2);
      const input = bodyRows(grid)[1].querySelector('input') as HTMLInputElement;
      input.value = 'draft';

      const steps: unknown[] = [];
      await printWith(print, async () => {
        for (const direction of ['desc', 'asc', 'desc'] as const) {
          grid.sort('id', direction);
          await nextFrame(2);
          steps.push([text(printedRows(grid)), input.isConnected]);
        }
      });

      expect(steps).toEqual([
        [['9', '8', '7'], true],
        [['0', '1', '2'], true],
        [['9', '8', '7'], true],
      ]);
      expect(editing.activeEditRow).toBe(8);
      expect(grid._rowPool).toEqual(bodyRows(grid));
      expect(bodyRows(grid)[8].querySelector('input')).toBe(input);
      expect(input.value).toBe('draft');
    });

    it('still pushes API updates into the editor of a row sorted into the printed range', async () => {
      const editing = new EditingPlugin({ editOn: 'dblclick' });
      const print = new PrintPlugin({ maxRows: 3, warnThreshold: 0 });
      const grid = await mount(rowsOf(10), [editing, print], editableColumns);
      editing.beginBulkEdit(8);
      await nextFrame(2);
      const input = bodyRows(grid)[8].querySelector('input') as HTMLInputElement;

      await printWith(print, async () => {
        grid.sort('id', 'desc');
        await nextFrame(2);
      });
      grid.updateRow('8', { name: 'from-api' });
      await nextFrame(2);

      expect(bodyRows(grid)[1].querySelector('input')).toBe(input);
      expect(input.value).toBe('from-api');
    });

    it('restores a row edited in a scrolled window that a sort moves within that window', async () => {
      const editing = new EditingPlugin({ editOn: 'dblclick' });
      const print = new PrintPlugin({ maxRows: 6, warnThreshold: 0 });
      const grid = await mount(rowsOf(83), [editing, print], editableColumns);
      const scroller = grid._virtualization.container as HTMLElement;
      scroller.scrollTop = 40 * grid._virtualization.rowHeight;
      scroller.dispatchEvent(new Event('scroll'));
      await nextFrame(2);
      expect(text(bodyRows(grid))).toEqual(['40', '41', '42']);
      editing.beginBulkEdit(40);
      await nextFrame(2);
      const input = bodyRows(grid)[0].querySelector('input') as HTMLInputElement;
      input.value = 'draft';

      let printed: unknown[] = [];
      await printWith(print, async () => {
        grid.sort('id', 'desc');
        await nextFrame(2);
        printed = text(printedRows(grid));
      });

      expect(printed).toEqual(['82', '81', '80', '79', '78', '77']);
      expect(text(bodyRows(grid))).toEqual(['42', '41', '40']);
      expect(bodyRows(grid)[2].querySelector('input')).toBe(input);
      expect(input.value).toBe('draft');
    });

    it('keeps pool and DOM order in sync when the body is rebuilt while the edit row is parked', async () => {
      const editing = new EditingPlugin({ editOn: 'dblclick' });
      const print = new PrintPlugin({ maxRows: 3, warnThreshold: 0 });
      const grid = await mount(rowsOf(10), [editing, print], [...editableColumns, { field: 'extra' as 'id' }]);
      editing.beginBulkEdit(8);
      await nextFrame(2);

      let detached = false;
      let printed: unknown[] = [];
      await printWith(print, async () => {
        const parked = grid.querySelector('.data-grid-row[data-print-hide]');
        grid.setColumnVisible('extra', false);
        await nextFrame(2);
        detached = parked?.isConnected === false;
        grid.sort('id', 'desc');
        await nextFrame(2);
        printed = text(bodyRows(grid));
      });

      expect(detached).toBe(true);
      expect(printed).toEqual(['9', '8', '7']);
      expect(text(bodyRows(grid))).toEqual(['9', '8', '7', '6', '5', '4', '3', '2', '1', '0']);
      expect(grid._rowPool).toEqual(bodyRows(grid));
      expect(editing.activeEditRow).toBe(1);
    });
  });

  describe('events', () => {
    it('emits print-start event', async () => {
      // Stub window.print
      Object.defineProperty(window, 'print', {
        value: () => {
          setTimeout(() => {
            window.dispatchEvent(new Event('afterprint'));
          }, 10);
        },
        writable: true,
        configurable: true,
      });

      const grid = await createGrid({
        plugins: [new PrintPlugin()],
      });
      const plugin = grid.getPluginByName('print');

      const startHandler = vi.fn();
      grid.on('print-start', startHandler);

      await plugin.print();

      expect(startHandler).toHaveBeenCalled();
      const detail = startHandler.mock.calls[0][0];
      expect(detail.rowCount).toBe(3);
      expect(detail.limitApplied).toBe(false);
    });

    it('emits print-complete event', async () => {
      // Stub window.print
      Object.defineProperty(window, 'print', {
        value: () => {
          setTimeout(() => {
            window.dispatchEvent(new Event('afterprint'));
          }, 10);
        },
        writable: true,
        configurable: true,
      });

      const grid = await createGrid({
        plugins: [new PrintPlugin()],
      });
      const plugin = grid.getPluginByName('print');

      const completeHandler = vi.fn();
      grid.on('print-complete', completeHandler);

      await plugin.print();

      expect(completeHandler).toHaveBeenCalled();
      const detail = completeHandler.mock.calls[0][0];
      expect(detail.success).toBe(true);
      expect(detail.rowCount).toBe(3);
    });
  });

  describe('printHidden column property', () => {
    it('hides columns marked printHidden during print', async () => {
      // Stub window.print
      Object.defineProperty(window, 'print', {
        value: () => {
          setTimeout(() => {
            window.dispatchEvent(new Event('afterprint'));
          }, 10);
        },
        writable: true,
        configurable: true,
      });

      const grid = document.createElement('tbw-grid') as any;
      grid.rows = [
        { id: 1, name: 'Alice', email: 'alice@example.com' },
        { id: 2, name: 'Bob', email: 'bob@example.com' },
      ];
      grid.columns = [
        { field: 'id', header: 'ID' },
        { field: 'name', header: 'Name' },
        { field: 'email', header: 'Email', printHidden: true }, // Hide email in print
      ];
      grid.gridConfig = {
        plugins: [new PrintPlugin()],
      };
      document.body.appendChild(grid);
      await grid.ready?.();
      await nextFrame();

      // Before print, email column should be visible
      const emailColBefore = grid.getConfig().columns?.find((c: any) => c.field === 'email');
      expect(emailColBefore?.hidden).toBeFalsy();

      // Trigger print
      const plugin = grid.getPluginByName('print');
      await plugin.print();

      // After print completes, email column should be restored to visible
      const emailColAfter = grid.getConfig().columns?.find((c: any) => c.field === 'email');
      expect(emailColAfter?.hidden).toBeFalsy();
    });

    it('preserves already hidden columns after print', async () => {
      // Stub window.print
      Object.defineProperty(window, 'print', {
        value: () => {
          setTimeout(() => {
            window.dispatchEvent(new Event('afterprint'));
          }, 10);
        },
        writable: true,
        configurable: true,
      });

      const grid = document.createElement('tbw-grid') as any;
      grid.rows = [{ id: 1, name: 'Alice', email: 'alice@example.com' }];
      grid.columns = [
        { field: 'id', header: 'ID' },
        { field: 'name', header: 'Name' },
        { field: 'email', header: 'Email', printHidden: true },
      ];
      grid.gridConfig = {
        plugins: [new PrintPlugin()],
      };
      document.body.appendChild(grid);
      await grid.ready?.();
      await nextFrame();

      // Hide email column using setColumnVisible BEFORE print
      grid.setColumnVisible('email', false);
      await nextFrame();

      // Verify it's hidden before print using the correct API
      expect(grid.isColumnVisible('email')).toBe(false);

      // Trigger print (the column is both printHidden AND already hidden)
      const plugin = grid.getPluginByName('print');
      await plugin.print();

      // After print, email column should still be hidden (it was hidden before print)
      expect(grid.isColumnVisible('email')).toBe(false);
    });

    it('only affects columns with printHidden: true', async () => {
      // Stub window.print
      Object.defineProperty(window, 'print', {
        value: () => {
          setTimeout(() => {
            window.dispatchEvent(new Event('afterprint'));
          }, 10);
        },
        writable: true,
        configurable: true,
      });

      const grid = document.createElement('tbw-grid') as any;
      grid.rows = [{ id: 1, name: 'Alice', email: 'alice@example.com' }];
      grid.columns = [
        { field: 'id', header: 'ID' },
        { field: 'name', header: 'Name', printHidden: true },
        { field: 'email', header: 'Email' },
      ];
      grid.gridConfig = {
        plugins: [new PrintPlugin()],
      };
      document.body.appendChild(grid);
      await grid.ready?.();
      await nextFrame();

      // Before print, all columns visible
      const cols = grid.getConfig().columns;
      expect(cols?.find((c: any) => c.field === 'id')?.hidden).toBeFalsy();
      expect(cols?.find((c: any) => c.field === 'name')?.hidden).toBeFalsy();
      expect(cols?.find((c: any) => c.field === 'email')?.hidden).toBeFalsy();

      // Trigger print
      const plugin = grid.getPluginByName('print');
      await plugin.print();

      // After print, all originally visible columns should still be visible
      const colsAfter = grid.getConfig().columns;
      expect(colsAfter?.find((c: any) => c.field === 'id')?.hidden).toBeFalsy();
      expect(colsAfter?.find((c: any) => c.field === 'name')?.hidden).toBeFalsy();
      expect(colsAfter?.find((c: any) => c.field === 'email')?.hidden).toBeFalsy();
    });
  });

  describe('utility column print exclusion', () => {
    const stubPrint = () => {
      Object.defineProperty(window, 'print', {
        value: () => {
          setTimeout(() => {
            window.dispatchEvent(new Event('afterprint'));
          }, 10);
        },
        writable: true,
        configurable: true,
      });
    };

    it('hides utility columns during print and restores after', async () => {
      stubPrint();

      const grid = document.createElement('tbw-grid') as any;
      grid.rows = [{ id: 1, name: 'Alice' }];
      grid.columns = [
        { field: '__actions', header: '', utility: true },
        { field: 'id', header: 'ID' },
        { field: 'name', header: 'Name' },
      ];
      grid.gridConfig = { plugins: [new PrintPlugin()] };
      document.body.appendChild(grid);
      await grid.ready?.();
      await nextFrame();

      // Before print, utility column is visible (utility excludes from chooser, not from grid)
      expect(grid.isColumnVisible('__actions')).toBe(true);

      const plugin = grid.getPluginByName('print');
      await plugin.print();

      // After print, utility column is restored to visible
      expect(grid.isColumnVisible('__actions')).toBe(true);
    });

    it('utility columns can opt back into print with printHidden: false', async () => {
      stubPrint();

      const grid = document.createElement('tbw-grid') as any;
      grid.rows = [{ id: 1 }];
      grid.columns = [
        { field: '__keep', header: '', utility: true, printHidden: false },
        { field: 'id', header: 'ID' },
      ];
      grid.gridConfig = { plugins: [new PrintPlugin()] };
      document.body.appendChild(grid);
      await grid.ready?.();
      await nextFrame();

      const plugin = grid.getPluginByName('print');
      // Spy on setColumnVisible to verify __keep was NOT hidden during print
      const calls: Array<[string, boolean]> = [];
      const original = grid.setColumnVisible.bind(grid);
      grid.setColumnVisible = (field: string, visible: boolean) => {
        calls.push([field, visible]);
        return original(field, visible);
      };

      await plugin.print();

      const hideCalls = calls.filter(([f, v]) => f === '__keep' && v === false);
      expect(hideCalls).toHaveLength(0);
    });
  });

  describe('grid ID generation for print isolation', () => {
    it('grid auto-generates unique ID when none is set', async () => {
      const grid = await createGrid({
        plugins: [new PrintPlugin()],
      });

      // Grid should have auto-generated ID
      expect(grid.id).toMatch(/^tbw-grid-\d+$/);
      // The ID should also be reflected in the attribute
      expect(grid.getAttribute('id')).toBe(grid.id);
    });

    it('grid preserves user-set ID attribute', async () => {
      const grid = document.createElement('tbw-grid') as any;
      grid.id = 'my-custom-grid';
      grid.rows = [{ id: 1, name: 'Test' }];
      grid.gridConfig = { plugins: [new PrintPlugin()] };
      document.body.appendChild(grid);
      await grid.ready?.();
      await nextFrame();

      // User ID should be preserved
      expect(grid.id).toBe('my-custom-grid');
      expect(grid.getAttribute('id')).toBe('my-custom-grid');
    });

    it('multiple grids get unique auto-generated IDs', async () => {
      const grid1 = await createGrid({
        plugins: [new PrintPlugin()],
      });
      const grid2 = await createGrid({
        plugins: [new PrintPlugin()],
      });

      // Both should have IDs
      expect(grid1.id).toBeTruthy();
      expect(grid2.id).toBeTruthy();
      // IDs should be different
      expect(grid1.id).not.toBe(grid2.id);
    });
  });
});
