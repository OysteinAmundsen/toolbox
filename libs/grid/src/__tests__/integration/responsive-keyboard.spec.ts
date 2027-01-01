import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, nextFrame, waitUpgrade, withDispatchPath } from '../../../test/helpers';
import '../../lib/core/grid';
import type { DataGridElement } from '../../lib/core/grid';
import type { BaseGridPlugin } from '../../lib/core/plugin/base-plugin';
import type { ColumnConfig } from '../../lib/core/types';
import { ColumnVirtualizationPlugin } from '../../lib/plugins/column-virtualization';
import { EditingPlugin } from '../../lib/plugins/editing';
import { ReorderPlugin } from '../../lib/plugins/reorder-columns';
import { type HiddenColumnConfig, ResponsivePlugin } from '../../lib/plugins/responsive';
import { RowDragDropPlugin } from '../../lib/plugins/row-drag-drop';
import { SelectionPlugin } from '../../lib/plugins/selection';
import { ShellPlugin } from '../../lib/plugins/shell';

/**
 * Keyboard navigation in card mode and breakpoint tables on a real grid. Core dispatches `onKeyDown` to plugins before its
 * own target guards, so Responsive has to tell navigation keys from keys typed into a control.
 */
describe('ResponsivePlugin keyboard navigation (integration)', () => {
  type Row = { a: string; b: string; c: string };

  const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

  async function mountCards(
    options: {
      hiddenColumns?: HiddenColumnConfig[];
      plugins?: (responsive: ResponsivePlugin<Row>) => BaseGridPlugin[];
      columns?: ColumnConfig<Row>[];
    } = {},
  ): Promise<DataGridElement<Row>> {
    const responsive = new ResponsivePlugin<Row>({
      breakpoint: 500,
      animation: false,
      hiddenColumns: options.hiddenColumns,
    });
    const grid = document.createElement('tbw-grid') as DataGridElement<Row>;
    grid.gridConfig = {
      columns: options.columns ?? [{ field: 'a' }, { field: 'b' }, { field: 'c' }],
      plugins: options.plugins?.(responsive) ?? [responsive],
    };
    grid.rows = [0, 1, 2].map((i) => ({ a: `a${i}`, b: `b${i}`, c: `c${i}` }));
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    responsive.setResponsive(true);
    await nextFrame(2);
    expect(grid.hasAttribute('data-responsive')).toBe(true);
    return grid;
  }

  function press(target: Element, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  }

  function focusCell(grid: DataGridElement<Row>, row: number, col: number): void {
    grid._focusRow = row;
    grid._focusCol = col;
  }

  const focus = (grid: DataGridElement<Row>) => [grid._focusRow, grid._focusCol];

  function cellAt(grid: HTMLElement, row: number, col: number): HTMLElement {
    const cell = grid.querySelector<HTMLElement>(`.cell[data-row="${row}"][data-col="${col}"]`);
    if (!cell) throw new Error(`no cell at ${row},${col}`);
    return cell;
  }

  /** Every arrow key from `target` keeps its native action and leaves the grid focus alone. */
  function expectKeysLeftAlone(grid: DataGridElement<Row>, target: Element): void {
    const before = focus(grid);
    const seen = ARROWS.map((key) => ({ key, prevented: press(target, key).defaultPrevented, focus: focus(grid) }));
    expect(seen).toEqual(ARROWS.map((key) => ({ key, prevented: false, focus: before })));
  }

  afterEach(() => {
    document.body.innerHTML = '';
  });

  describe.each([
    ['before Editing', (r: ResponsivePlugin<Row>) => [r, new EditingPlugin()]],
    ['after Editing', (r: ResponsivePlugin<Row>) => [new EditingPlugin(), r]],
  ])('during a row edit, registered %s', (_name, plugins) => {
    it('leaves arrow keys to the cell editor', async () => {
      const columns: ColumnConfig<Row>[] = [{ field: 'a' }, { field: 'b', editable: true }, { field: 'c' }];
      const grid = await mountCards({ plugins, columns });
      focusCell(grid, 1, 1);
      grid.getPluginByName('editing')?.beginBulkEdit(1);
      await nextFrame(2);
      const input = cellAt(grid, 1, 1).querySelector('input');
      expect(input).not.toBeNull();
      input?.focus();

      expectKeysLeftAlone(grid, input as HTMLInputElement);
      expect(document.activeElement).toBe(input);
      expect(grid.getPluginByName('editing')?.isRowEditing(1)).toBe(true);
    });

    it('does not move the focus out of the edited card from a read-only cell', async () => {
      const columns: ColumnConfig<Row>[] = [{ field: 'a', editable: true }, { field: 'b' }, { field: 'c' }];
      const grid = await mountCards({ plugins, columns });
      focusCell(grid, 1, 1);
      grid.getPluginByName('editing')?.beginBulkEdit(1);
      await nextFrame(2);
      focusCell(grid, 1, 1);

      expectKeysLeftAlone(grid, cellAt(grid, 1, 1));
      expect(grid.getPluginByName('editing')?.isRowEditing(1)).toBe(true);
    });
  });

  it.each([
    ['input', () => document.createElement('input')],
    ['select', () => document.createElement('select')],
    ['textarea', () => document.createElement('textarea')],
  ])('leaves arrow keys to an <%s> that a cell renderer draws', async (_name, create) => {
    const grid = await mountCards({ columns: [{ field: 'a', renderer: create }, { field: 'b' }, { field: 'c' }] });
    focusCell(grid, 1, 0);

    expectKeysLeftAlone(grid, cellAt(grid, 1, 0).firstElementChild as Element);
  });

  it('leaves arrow keys to an open native select popup, which dispatches them from an <option>', async () => {
    const renderer = () => {
      const select = document.createElement('select');
      select.append(document.createElement('option'));
      return select;
    };
    const grid = await mountCards({ columns: [{ field: 'a', renderer }, { field: 'b' }, { field: 'c' }] });
    focusCell(grid, 1, 0);

    expectKeysLeftAlone(grid, cellAt(grid, 1, 0).querySelector('option') as Element);
  });

  it('leaves arrow keys to controls outside the rows, such as shell inputs and buttons', async () => {
    const grid = await mountCards({
      plugins: (r) => [new ShellPlugin({ header: { title: 'Cards' } }), r],
    });
    const shellHeader = grid.querySelector('.tbw-shell-header');
    expect(shellHeader).not.toBeNull();
    const input = document.createElement('input');
    const button = document.createElement('button');
    shellHeader?.append(input, button);
    focusCell(grid, 1, 1);

    expectKeysLeftAlone(grid, input);
    expectKeysLeftAlone(grid, button);
  });

  async function mountBreakpointTable(fields: string[], hiddenColumns: string[], plugins: BaseGridPlugin[] = []) {
    const grid = createGrid();
    Object.defineProperty(grid, 'clientWidth', { configurable: true, value: 800 });
    const responsive = new ResponsivePlugin({ breakpoints: [{ maxWidth: 800, hiddenColumns }], animation: false });
    grid.gridConfig = {
      columns: fields.map((field) => ({ field, width: 100 })),
      fitMode: 'fixed',
      plugins: [...plugins, responsive],
    };
    grid.rows = [Object.fromEntries(fields.map((field) => [field, field]))];
    await waitUpgrade(grid);
    // Re-evaluate the configured breakpoints since happy-dom does not deliver a resize.
    responsive.setBreakpoint(800);
    await waitUpgrade(grid);
    expect(responsive.isResponsive()).toBe(false);
    return grid;
  }

  it('skips hidden fields with horizontal arrows, Home and End in a breakpoint table', async () => {
    const grid = await mountBreakpointTable(['a', 'b', 'c', 'd', 'e'], ['a', 'c', 'e']);
    grid._focusRow = 0;
    grid._focusCol = 1;
    for (const [key, field] of [
      ['ArrowRight', 'd'],
      ['ArrowLeft', 'b'],
      ['End', 'd'],
      ['Home', 'b'],
    ]) {
      press(grid, key);
      expect(grid._visibleColumns[grid._focusCol]?.field).toBe(field);
    }
  });

  it('keeps Home and End on the displayed fields when both virtualized edges are hidden', async () => {
    const fields = Array.from({ length: 60 }, (_, i) => `c${i}`);
    const hidden = [...fields.slice(0, 25), ...fields.slice(-25)];
    const virtualization = new ColumnVirtualizationPlugin();
    const grid = await mountBreakpointTable(fields, hidden, [virtualization]);
    const area = grid.querySelector<HTMLElement>('.tbw-scroll-area')!;
    Object.defineProperties(area, {
      clientWidth: { configurable: true, value: 800 },
      scrollWidth: { configurable: true, value: fields.length * 100 },
    });
    expect(grid._visibleColumns.some((column) => column.field === 'c25')).toBe(false);
    grid._focusRow = 0;
    grid._focusCol = 0;

    for (const [key, field] of [
      ['Home', 'c25'],
      ['End', 'c34'],
    ]) {
      press(grid, key);
      // Deliver the scroll in happy-dom so the plugin recomputes the rendered window.
      virtualization.onScroll({
        scrollLeft: area.scrollLeft,
        scrollTop: 0,
        scrollWidth: area.scrollWidth,
        clientWidth: area.clientWidth,
        scrollHeight: 0,
        clientHeight: 0,
      });
      await waitUpgrade(grid);
      expect(grid._focusCol).not.toBe(-1);
      expect(grid._visibleColumns[grid._focusCol]?.field).toBe(field);
    }
  });

  it('uses displayed fields for Home, End and Tab across cards', async () => {
    const grid = await mountCards({ hiddenColumns: ['a', { field: 'b', showValue: true }, 'c'] });
    focusCell(grid, 1, 0);
    press(grid, 'Home');
    expect(focus(grid)).toEqual([1, 1]);
    press(grid, 'End', { ctrlKey: true });
    expect(focus(grid)).toEqual([2, 1]);
    expect(press(grid, 'Tab').defaultPrevented).toBe(false);
    expect(press(grid, 'Tab', { shiftKey: true }).defaultPrevented).toBe(true);
    expect(focus(grid)).toEqual([1, 1]);
    expect(press(grid, 'Tab').defaultPrevented).toBe(true);
    expect(focus(grid)).toEqual([2, 1]);
  });

  it('tabs across a hidden field in either direction, including when starting on it', async () => {
    const grid = await mountCards({ hiddenColumns: ['b'] });
    focusCell(grid, 0, 0);
    press(grid, 'Tab');
    expect(focus(grid)).toEqual([0, 2]);
    press(grid, 'Tab', { shiftKey: true });
    expect(focus(grid)).toEqual([0, 0]);
    focusCell(grid, 0, 1);
    press(grid, 'Tab');
    expect(focus(grid)).toEqual([0, 2]);

    // The same configured field is displayed again in a wide table.
    grid.getPluginByName('responsive')?.setResponsive(false);
    await nextFrame(2);
    press(grid, 'Tab', { shiftKey: true });
    expect(focus(grid)).toEqual([0, 1]);
  });

  it('lets Tab leave and keeps the row when all fields are hidden', async () => {
    const grid = await mountCards({ hiddenColumns: ['a', 'b', 'c'] });
    focusCell(grid, 1, 1);
    expect(press(grid, 'Tab').defaultPrevented).toBe(false);
    expect(press(grid, 'Tab', { shiftKey: true }).defaultPrevented).toBe(false);
    expect(focus(grid)).toEqual([1, 1]);
    press(grid, 'Home', { ctrlKey: true });
    expect(focus(grid)).toEqual([1, 1]);
    press(grid, 'End', { metaKey: true });
    expect(focus(grid)).toEqual([1, 1]);
  });

  it('skips hidden columns within a card and when wrapping to another card', async () => {
    const grid = await mountCards({ hiddenColumns: ['b'] });
    focusCell(grid, 0, 0);
    press(grid, 'ArrowDown');
    expect(focus(grid)).toEqual([0, 2]);
    press(grid, 'ArrowUp');
    expect(focus(grid)).toEqual([0, 0]);

    const edges = await mountCards({ hiddenColumns: ['a', 'c'] });
    focusCell(edges, 0, 1);
    press(edges, 'ArrowDown');
    expect(focus(edges)).toEqual([1, 1]);
    press(edges, 'ArrowUp');
    expect(focus(edges)).toEqual([0, 1]);
  });

  it('stays on the field at the first and last card instead of moving along the table axis', async () => {
    const grid = await mountCards({ hiddenColumns: ['b'] });
    focusCell(grid, 0, 2);
    expect(press(grid, 'ArrowLeft').defaultPrevented).toBe(true);
    expect(focus(grid)).toEqual([0, 2]);
    focusCell(grid, 2, 0);
    press(grid, 'ArrowRight');
    expect(focus(grid)).toEqual([2, 0]);
  });

  it.each([
    ['a', 0, 1],
    ['c', 2, 1],
  ])('moves to a displayed field when the focus starts on hidden column "%s"', async (field, from, to) => {
    const grid = await mountCards({ hiddenColumns: [field] });
    focusCell(grid, 0, from);
    press(grid, 'ArrowRight');
    expect(focus(grid)).toEqual([1, to]);

    // Also when there is no further card to move to.
    focusCell(grid, 0, from);
    press(grid, 'ArrowLeft');
    expect(focus(grid)).toEqual([0, to]);
  });

  it.each([
    ['before', (r: ResponsivePlugin<Row>) => [r, new ReorderPlugin()]],
    ['after', (r: ResponsivePlugin<Row>) => [new ReorderPlugin(), r]],
  ])('leaves Alt+Arrow to column reordering when registered %s ReorderPlugin', async (_name, plugins) => {
    const grid = await mountCards({ plugins });
    focusCell(grid, 1, 0);
    press(grid, 'ArrowRight', { altKey: true });
    expect(grid._visibleColumns.map((c) => c.field)).toEqual(['b', 'a', 'c']);
    expect(focus(grid)).toEqual([1, 1]);
  });

  describe.each([
    ['before', (r: ResponsivePlugin<Row>) => [r, new ReorderPlugin(), new EditingPlugin(), new ShellPlugin()]],
    ['after', (r: ResponsivePlugin<Row>) => [new ReorderPlugin(), new EditingPlugin(), new ShellPlugin(), r]],
  ])('Alt+Arrow with Responsive registered %s ReorderPlugin', (_name, plugins) => {
    const columns: ColumnConfig<Row>[] = [
      { field: 'a', renderer: () => document.createElement('input') },
      { field: 'b', editable: true },
      { field: 'c' },
    ];

    /** Alt+Left/Right from `target` neither reorders the columns nor cancels the native action. */
    function expectChordLeftAlone(grid: DataGridElement<Row>, target: Element): void {
      const prevented = ['ArrowLeft', 'ArrowRight'].map((key) => press(target, key, { altKey: true }).defaultPrevented);
      expect(prevented).toEqual([false, false]);
      expect(grid._visibleColumns.map((c) => c.field)).toEqual(['a', 'b', 'c']);
    }

    it.each([
      ['text input', () => document.createElement('input')],
      ['range input', () => Object.assign(document.createElement('input'), { type: 'range' })],
      ['select', () => document.createElement('select')],
    ])('stays with a %s that a cell renderer draws', async (_control, renderer) => {
      const grid = await mountCards({ plugins, columns: [{ ...columns[0], renderer }, columns[1], columns[2]] });
      focusCell(grid, 1, 1);
      expectChordLeftAlone(grid, cellAt(grid, 1, 0).firstElementChild as Element);
    });

    it('stays with an open row edit', async () => {
      const grid = await mountCards({ plugins, columns });
      focusCell(grid, 1, 1);
      grid.getPluginByName('editing')?.beginBulkEdit(1);
      await nextFrame(2);
      expectChordLeftAlone(grid, cellAt(grid, 1, 1).querySelector('input') as Element);
      // A read-only cell of the edited row: reordering would re-render the open editor.
      expectChordLeftAlone(grid, cellAt(grid, 1, 2));
      expect(grid.getPluginByName('editing')?.isRowEditing(1)).toBe(true);
    });

    it('stays with a control outside the rows', async () => {
      const grid = await mountCards({ plugins, columns });
      const button = document.createElement('button');
      grid.querySelector('.tbw-grid-root')?.prepend(button);
      focusCell(grid, 1, 1);
      expectChordLeftAlone(grid, button);
    });
  });

  it('extends a range selection within the card when registered before SelectionPlugin', async () => {
    const selection = new SelectionPlugin({ mode: 'range' });
    const grid = await mountCards({ plugins: (r) => [r, selection] });
    focusCell(grid, 0, 0);
    press(grid, 'ArrowDown', { shiftKey: true });
    await nextFrame(2);
    expect(focus(grid)).toEqual([0, 1]);
    expect(selection.getSelection().ranges).toEqual([{ from: { row: 0, col: 0 }, to: { row: 0, col: 1 } }]);
  });

  describe.each([
    ['before', (s: SelectionPlugin) => (r: ResponsivePlugin<Row>) => [r, s]],
    ['after', (s: SelectionPlugin) => (r: ResponsivePlugin<Row>) => [s, r]],
  ])('selection with Responsive registered %s SelectionPlugin', (_name, order) => {
    const columns: ColumnConfig<Row>[] = [
      { field: 'a', renderer: () => document.createElement('input') },
      { field: 'b' },
      { field: 'c' },
    ];

    it('keeps the range when the arrow keys stay in a rendered input', async () => {
      const selection = new SelectionPlugin({ mode: 'range' });
      const grid = await mountCards({ plugins: order(selection), columns });
      const range = { from: { row: 0, col: 1 }, to: { row: 1, col: 2 } };
      selection.setRanges([range]);
      focusCell(grid, 1, 2);
      const input = cellAt(grid, 1, 0).firstElementChild as Element;
      for (const key of ARROWS) {
        press(input, key);
        await Promise.resolve(); // Real key events run microtasks before the next one.
      }
      await nextFrame(2);
      expect(selection.getSelection().ranges).toEqual([range]);

      // Core leaves horizontal arrows to the input in table mode as well.
      grid.getPluginByName('responsive')?.setResponsive(false);
      await nextFrame(2);
      press(cellAt(grid, 1, 0).firstElementChild as Element, 'ArrowLeft');
      await nextFrame(2);
      expect(selection.getSelection().ranges).toEqual([range]);

      // From a cell the key still navigates and resets the range.
      press(cellAt(grid, 1, 2), 'ArrowLeft');
      await nextFrame(2);
      expect(selection.getSelection().ranges).toEqual([]);
    });

    it('keeps the range for a control outside the rows and during a row edit', async () => {
      const selection = new SelectionPlugin({ mode: 'range' });
      const grid = await mountCards({
        plugins: (r) => [...order(selection)(r), new EditingPlugin()],
        columns: [{ field: 'a' }, { field: 'b', editable: true }, { field: 'c' }],
      });
      const range = { from: { row: 0, col: 1 }, to: { row: 1, col: 2 } };
      const button = document.createElement('button');
      grid.querySelector('.tbw-grid-root')?.prepend(button);
      selection.setRanges([range]);
      press(button, 'ArrowDown');
      await nextFrame(2);
      expect(selection.getSelection().ranges).toEqual([range]);

      focusCell(grid, 1, 1);
      grid.getPluginByName('editing')?.beginBulkEdit(1);
      await nextFrame(2);
      selection.setRanges([range]);
      press(cellAt(grid, 1, 2), 'ArrowLeft');
      await nextFrame(2);
      expect(selection.getSelection().ranges).toEqual([range]);
    });

    it.each(['range', 'cell'] as const)(
      'keeps the %s selection when the control cancels the key itself',
      async (mode) => {
        const selection = new SelectionPlugin({ mode });
        const renderer = () => {
          const input = document.createElement('input');
          input.addEventListener('keydown', (e) => e.preventDefault());
          return input;
        };
        const grid = await mountCards({
          plugins: order(selection),
          columns: [{ field: 'a', renderer }, { field: 'b' }, { field: 'c' }],
        });
        focusCell(grid, 1, 2);
        await nextFrame(2);
        if (mode === 'range') selection.setRanges([{ from: { row: 0, col: 1 }, to: { row: 1, col: 2 } }]);
        else selection.clearSelection();
        const before = selection.getSelection().ranges;
        press(cellAt(grid, 1, 0).firstElementChild as Element, 'ArrowLeft');
        await nextFrame(2);
        expect(selection.getSelection().ranges).toEqual(before);
      },
    );

    it('does not select the focused cell when the arrow keys stay in a rendered input', async () => {
      const selection = new SelectionPlugin({ mode: 'cell' });
      const grid = await mountCards({ plugins: order(selection), columns });
      focusCell(grid, 1, 2);
      await nextFrame(2);
      selection.clearSelection();
      const changes: unknown[] = [];
      grid.addEventListener('selection-change', (e) => changes.push(e));
      press(cellAt(grid, 1, 0).firstElementChild as Element, 'ArrowLeft');
      await Promise.resolve();
      expect(changes).toEqual([]);
    });

    it('keeps the selected rows when the arrow keys stay in a rendered input', async () => {
      const selection = new SelectionPlugin({ mode: 'row' });
      const grid = await mountCards({ plugins: order(selection), columns });
      selection.selectRows([0, 2]);
      focusCell(grid, 1, 2);
      await nextFrame(2);
      const before = selection.getSelectedRowIndices();
      press(cellAt(grid, 1, 0).firstElementChild as Element, 'ArrowDown');
      await nextFrame(2);
      expect(selection.getSelectedRowIndices()).toEqual(before);
    });
  });

  it('leaves arrow keys to a popup that a grid-mode editor owns outside its editor host', async () => {
    const editor = () => {
      const el = document.createElement('div');
      el.tabIndex = 0;
      el.setAttribute('aria-expanded', 'true');
      el.setAttribute('aria-controls', 'card-popup');
      return el;
    };
    const grid = await mountCards({
      plugins: (r) => [r, new EditingPlugin({ mode: 'grid' })],
      columns: [{ field: 'a' }, { field: 'b', editable: true, editor }, { field: 'c' }],
    });
    focusCell(grid, 1, 1);
    const cell = cellAt(grid, 1, 1);
    cell.querySelector<HTMLElement>('.tbw-editor-host [tabindex="0"]')?.focus();
    const popup = document.createElement('div');
    popup.id = 'card-popup';
    const option = document.createElement('div');
    option.tabIndex = -1;
    popup.append(option);
    cell.append(popup);

    expectKeysLeftAlone(grid, option);

    // A popup that closes itself on the key is detached before any plugin sees the event.
    option.addEventListener('keydown', (e) => {
      e.preventDefault();
      popup.remove();
    });
    const init = { key: 'ArrowRight', bubbles: true, composed: true, cancelable: true };
    option.dispatchEvent(withDispatchPath(new KeyboardEvent('keydown', init), option));
    expect(popup.isConnected).toBe(false);
    expect(focus(grid)).toEqual([1, 1]);
  });

  it('leaves the column-selection chord to a control outside the rows', async () => {
    const selection = new SelectionPlugin({ mode: 'column' });
    const grid = await mountCards({ plugins: (r) => [r, selection] });
    const button = document.createElement('button');
    grid.querySelector('.tbw-grid-root')?.prepend(button);
    selection.selectColumn('a');
    const chord = { ctrlKey: true, shiftKey: true };

    expect(press(button, 'ArrowRight', chord).defaultPrevented).toBe(false);
    expect(selection.getSelectedColumns()).toEqual(['a']);
    press(grid, 'ArrowRight', chord);
    expect(selection.getSelectedColumns()).toEqual(['a', 'b']);
  });

  it.each([
    ['before', (r: ResponsivePlugin<Row>) => [r, new RowDragDropPlugin()]],
    ['after', (r: ResponsivePlugin<Row>) => [new RowDragDropPlugin(), r]],
  ])('leaves Alt+Arrow to a rendered select when registered %s RowDragDropPlugin', async (_name, plugins) => {
    const renderer = () => {
      const select = document.createElement('select');
      select.append(document.createElement('option'));
      return select;
    };
    const grid = await mountCards({ plugins, columns: [{ field: 'a', renderer }, { field: 'b' }, { field: 'c' }] });
    focusCell(grid, 1, 0);
    const option = grid.querySelector('.rows option') as Element;
    expect(press(option, 'ArrowDown', { altKey: true }).defaultPrevented).toBe(false);
    await nextFrame(2);
    expect(grid.rows.map((r) => r.b)).toEqual(['b0', 'b1', 'b2']);

    // From the grid itself the chord moves the row.
    press(grid, 'ArrowDown', { altKey: true });
    await vi.waitFor(() => expect(grid.rows.map((r) => r.b)).toEqual(['b0', 'b2', 'b1']));
  });

  it('navigates and reorders when the grid sits in a contenteditable region', async () => {
    const grid = await mountCards({ plugins: (r) => [r, new ReorderPlugin()] });
    const region = document.createElement('div');
    region.setAttribute('contenteditable', 'true');
    document.body.appendChild(region);
    region.appendChild(grid);
    await nextFrame(2);
    focusCell(grid, 0, 0);
    press(grid, 'ArrowDown');
    expect(focus(grid)).toEqual([0, 1]);
    press(grid, 'ArrowRight', { altKey: true });
    expect(grid._visibleColumns.map((c) => c.field)).toEqual(['a', 'c', 'b']);
  });

  it('does not move when every column is hidden', async () => {
    const grid = await mountCards({ hiddenColumns: ['a', 'b', 'c'] });
    for (const key of ARROWS) {
      focusCell(grid, 1, 1);
      press(grid, key);
      expect(focus(grid)).toEqual([1, 1]);
    }
  });

  it('navigates from the row checkbox and reaches its utility cell', async () => {
    const grid = await mountCards({ plugins: (r) => [r, new SelectionPlugin({ mode: 'row', checkbox: true })] });
    expect(grid._visibleColumns[0].utility).toBe(true);
    focusCell(grid, 0, 0);
    const checkbox = cellAt(grid, 0, 0).querySelector('input') as HTMLInputElement;

    expect(press(checkbox, 'ArrowDown').defaultPrevented).toBe(true);
    expect(focus(grid)).toEqual([0, 1]);
    press(grid, 'ArrowUp');
    expect(focus(grid)).toEqual([0, 0]);
  });

  it('leaves arrow keys to a custom editor without a form field in grid edit mode', async () => {
    const editor = () => {
      const el = document.createElement('div');
      el.tabIndex = 0;
      return el;
    };
    const grid = await mountCards({
      plugins: (r) => [r, new EditingPlugin({ mode: 'grid' })],
      columns: [{ field: 'a' }, { field: 'b', editable: true, editor }, { field: 'c' }],
    });
    focusCell(grid, 1, 1);
    const target = cellAt(grid, 1, 1).querySelector<HTMLElement>('.tbw-editor-host [tabindex="0"]');
    expect(target).not.toBeNull();

    expectKeysLeftAlone(grid, target as HTMLElement);
    // Outside an editor, grid mode still navigates.
    press(grid, 'ArrowRight');
    expect(focus(grid)).toEqual([2, 1]);
  });
});
