/**
 * Changing `fitMode` or shell content after the first render (#1069) leaves the declared columns
 * alone, so what plugins and the user did to them has to survive.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { nextFrame, waitUpgrade } from '../../../test/helpers';
import '../../lib/core/grid';
import { BaseGridPlugin } from '../../lib/core/plugin/base-plugin';
import type { ColumnConfig } from '../../lib/core/types';
import { EditingPlugin } from '../../lib/plugins/editing';
import { PinnedColumnsPlugin } from '../../lib/plugins/pinned-columns';
import { PivotPlugin } from '../../lib/plugins/pivot';
import { ShellPlugin } from '../../lib/plugins/shell';

const LIGHT_DOM = `
  <tbw-grid-column field="id"></tbw-grid-column>
  <tbw-grid-column field="name"></tbw-grid-column>
  <tbw-grid-column field="amt" editable pinned="left"></tbw-grid-column>
`;

const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 20));
  await nextFrame(2);
};

const ROWS = [
  { id: 1, name: 'Ann', amt: 10 },
  { id: 2, name: 'Bo', amt: 20 },
];

async function mount(gridConfig: unknown, html = '', rows: unknown[] = ROWS): Promise<any> {
  const grid: any = document.createElement('tbw-grid');
  grid.innerHTML = html;
  grid.gridConfig = gridConfig;
  grid.rows = rows;
  document.body.appendChild(grid);
  await waitUpgrade(grid);
  await settle();
  return grid;
}

const setFitMode = async (grid: any, mode: string) => {
  grid.fitMode = mode;
  await settle();
};
const column = (grid: any, field: string) => grid.effectiveConfig.columns.find((c: any) => c.field === field);
const headerFields = (grid: any) =>
  [...grid.querySelectorAll('.header-row > .cell')].map((c: any) => c.getAttribute('data-field'));
const template = (grid: any) => grid.style.getPropertyValue('--tbw-column-template');

describe('changing fitMode at runtime (#1069)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('keeps plugin state declared in the light DOM', async () => {
    const editing = new EditingPlugin();
    const grid = await mount({ plugins: [editing, new PinnedColumnsPlugin()] }, LIGHT_DOM);
    expect(column(grid, 'amt')).toMatchObject({ editable: true, pinned: 'left' });

    await setFitMode(grid, 'fixed');
    expect(column(grid, 'amt')).toMatchObject({ editable: true, pinned: 'left' });
    expect(headerFields(grid)[0]).toBe('amt');

    editing.beginBulkEdit(0);
    await settle();
    expect(grid.querySelectorAll('.cell.editing')).toHaveLength(1);
  });

  it('lays the columns out by the widths of the column model', async () => {
    const grid = await mount({ columns: [{ field: 'id' }, { field: 'name', minWidth: 120 }, { field: 'amt' }] });
    for (const cell of grid.querySelectorAll('.cell')) {
      Object.defineProperty(cell, 'scrollWidth', { value: 460, configurable: true });
    }

    await setFitMode(grid, 'fixed');
    expect(template(grid)).toBe('80px 120px 80px');

    await setFitMode(grid, 'stretch');
    expect(template(grid)).toBe('1fr minmax(120px, 1fr) 1fr');
  });

  it('keeps visibility, order and widths set at runtime', async () => {
    const grid = await mount({ columns: [{ field: 'id' }, { field: 'name' }, { field: 'amt' }] });
    grid.setColumnVisible('name', false);
    grid.setColumnOrder(['amt', 'id', 'name']);
    grid.applyColumnState({
      columns: [
        { field: 'amt', order: 0, visible: true, width: 222 },
        { field: 'id', order: 1, visible: true },
        { field: 'name', order: 2, visible: false },
      ],
    });
    await settle();
    expect([headerFields(grid), template(grid)]).toEqual([['amt', 'id'], '222px 1fr']);

    await setFitMode(grid, 'fixed');
    expect([headerFields(grid), template(grid)]).toEqual([['amt', 'id'], '222px 80px']);
  });

  it('does not bring a consumed columnState preset back', async () => {
    const columns = [{ field: 'id' }, { field: 'name' }];
    const hide = (field: string) => ({
      columns: columns.map((c, order) => ({ field: c.field, order, visible: c.field !== field })),
    });
    const grid = await mount({ columns, columnState: hide('id') });
    expect(headerFields(grid)).toEqual(['name']);

    await setFitMode(grid, 'fixed');
    grid.gridConfig = { columns, columnState: hide('name') };
    await settle();
    expect(headerFields(grid)).toEqual(['id']);
  });

  it('keeps column state applied before the data arrives', async () => {
    const grid = await mount({ columnInference: 'merge', columns: [{ field: 'id' }] }, '', []);
    grid.applyColumnState({
      columns: [
        { field: 'id', order: 0, visible: true },
        { field: 'name', order: 1, visible: false },
      ],
    });
    await setFitMode(grid, 'fixed');
    grid.rows = [{ id: 1, name: 'Ann', amt: 10 }];
    await settle();
    expect(headerFields(grid)).toEqual(['id', 'amt']);
  });

  it('keeps the draft of an open editor', async () => {
    const editing = new EditingPlugin();
    const grid = await mount({
      columns: [{ field: 'id' }, { field: 'name', editable: true }],
      plugins: [editing],
    });
    editing.beginBulkEdit(0);
    await settle();
    const input = () => grid.querySelector('.cell.editing input') as HTMLInputElement;
    input().value = 'draft';

    await setFitMode(grid, 'fixed');
    expect(input()?.value).toBe('draft');
  });

  it('keeps inferred columns while there are no rows', async () => {
    const grid = await mount({ columnInference: 'merge', columns: [{ field: 'id' }] });
    grid.setColumnVisible('name', false);
    await settle();
    grid.rows = [];
    await setFitMode(grid, 'fixed');
    grid.rows = ROWS;
    await settle();
    expect(headerFields(grid)).toEqual(['id', 'amt']);

    grid.resetColumnState();
    await settle();
    expect(headerFields(grid)).toEqual(['id', 'name', 'amt']);
  });

  describe('while a pivot replaces the columns', () => {
    const mountPivot = async () => {
      const pivot = new PivotPlugin({
        active: false,
        showToolPanel: false,
        rowGroupFields: ['name'],
        valueFields: [{ field: 'amt', aggFunc: 'sum' }],
      });
      const grid = await mount({ columns: [{ field: 'id' }, { field: 'name' }, { field: 'amt' }], plugins: [pivot] });
      return { grid, pivot };
    };

    it('keeps the state of the pivot columns', async () => {
      const { grid, pivot } = await mountPivot();
      pivot.enablePivot();
      await settle();
      grid.setColumnVisible('__pivotTotal', false);
      await settle();
      const before = headerFields(grid);
      expect(before).not.toContain('id');

      await setFitMode(grid, 'fixed');
      expect(grid.fitMode).toBe('fixed');
      expect(headerFields(grid)).toEqual(before);
    });

    it('keeps the state of the declared columns, and sizes them once they return', async () => {
      const { grid, pivot } = await mountPivot();
      grid.applyColumnState({
        columns: [
          { field: 'amt', order: 0, visible: true },
          { field: 'id', order: 1, visible: true, width: 222 },
          { field: 'name', order: 2, visible: false },
        ],
      });
      await settle();

      for (const [mode, expected] of [
        ['fixed', '80px 222px'],
        ['stretch', '1fr 222px'],
      ]) {
        pivot.enablePivot();
        await settle();
        await setFitMode(grid, mode);
        pivot.disablePivot();
        await settle();
        expect([headerFields(grid), template(grid)]).toEqual([['amt', 'id'], expected]);
      }
    });
  });

  describe('tells a fixed-mode default width from a chosen one', () => {
    const columns = [{ field: 'id' }, { field: 'name' }, { field: 'amt' }];
    /** Feed the runtime columns back as `columns`, like apps and plugins do, with a change to one. */
    const feedBack = async (grid: any, field: string, change: object) => {
      grid.columns = grid.columns.map((c: any) => (c.field === field ? { ...c, ...change } : c));
      await settle();
    };

    it('stretches again after a state saved in fixed mode was restored', async () => {
      const saved = (await mount({ columns, fitMode: 'fixed' })).getColumnState();
      const grid = await mount({ columns, fitMode: 'fixed', columnState: saved });
      grid._resizeController.setColumnWidth(0, 222);
      grid.applyColumnState(saved);
      await settle();
      expect(template(grid)).toBe('80px 80px 80px');

      await setFitMode(grid, 'stretch');
      expect(template(grid)).toBe('1fr 1fr 1fr');
    });

    it('stretches again after a column was pinned in fixed mode (#1104)', async () => {
      const pins = new PinnedColumnsPlugin();
      const grid = await mount({ columns, fitMode: 'fixed', plugins: [pins] });
      pins.setPinPosition('amt', 'left');
      await settle();
      expect(template(grid)).toBe('80px 80px 80px');

      await setFitMode(grid, 'stretch');
      expect([headerFields(grid)[0], template(grid)]).toEqual(['amt', '1fr 1fr 1fr']);

      grid._resizeController.setColumnWidth(1, 222);
      grid._resizeController.resetColumn(1);
      expect(template(grid)).toBe('1fr 1fr 1fr');
    });

    it.each([
      ['pinning a column', (grid: any) => grid.getPluginByName('pinnedColumns').setPinPosition('id', 'left')],
      [
        'a light-DOM change',
        (grid: any) => {
          grid.querySelector('tbw-grid-column[field="amt"]').setAttribute('header', 'New');
          grid.refreshColumns();
        },
      ],
      [
        'a switch to stretch and back',
        async (grid: any) => {
          await setFitMode(grid, 'stretch');
          await setFitMode(grid, 'fixed');
        },
      ],
    ])('still knows a restored default after a resize and %s', async (_name, rebuild) => {
      const html = '<tbw-grid-column field="id"></tbw-grid-column><tbw-grid-column field="amt"></tbw-grid-column>';
      const grid = await mount({ fitMode: 'fixed', plugins: [new PinnedColumnsPlugin()] }, html);
      const saved = grid.getColumnState();
      grid._resizeController.setColumnWidth(0, 222);
      await rebuild(grid);
      await settle();
      expect(template(grid)).toBe('222px 80px');

      grid.applyColumnState(saved);
      await setFitMode(grid, 'stretch');
      expect(template(grid)).toBe('1fr 1fr');
    });

    it('resets a resized column to its undeclared width after a pin', async () => {
      const pins = new PinnedColumnsPlugin();
      const grid = await mount({ columns, plugins: [pins] });
      grid._resizeController.setColumnWidth(0, 222);
      pins.setPinPosition('id', 'left');
      await settle();
      expect(template(grid)).toBe('222px 1fr 1fr');
      grid._resizeController.resetColumn(0);
      expect(template(grid)).toBe('1fr 1fr 1fr');
    });

    it('stretches again after a resize in stretch mode and a reset in fixed mode', async () => {
      const grid = await mount({ columns, fitMode: 'stretch' });
      grid._resizeController.setColumnWidth(0, 222);
      await setFitMode(grid, 'fixed');
      expect(template(grid)).toBe('222px 80px 80px');

      grid._resizeController.resetColumn(0);
      expect(template(grid)).toBe('80px 80px 80px');

      await setFitMode(grid, 'stretch');
      expect(template(grid)).toBe('1fr 1fr 1fr');
    });

    it('keeps a width the user chose, even one equal to the default', async () => {
      const grid = await mount({ columns, fitMode: 'fixed' });
      grid._resizeController.setColumnWidth(0, 80);
      grid._resizeController.setColumnWidth(1, 222);
      grid.applyColumnState(grid.getColumnState());
      await setFitMode(grid, 'stretch');
      expect(template(grid)).toBe('80px 222px 1fr');
    });

    it('keeps a width declared later, in either mode', async () => {
      const grid = await mount({ columns, fitMode: 'fixed' });
      await feedBack(grid, 'amt', { width: 150 });
      grid._resizeController.setColumnWidth(2, 222);
      grid._resizeController.resetColumn(2);
      await setFitMode(grid, 'stretch');
      expect(template(grid)).toBe('1fr 1fr 150px');

      await feedBack(grid, 'id', { width: 80 });
      expect(template(grid)).toBe('80px 1fr 150px');
    });

    it('keeps a restored width that equals the default of a column with a declared width', async () => {
      const grid = await mount({ columns, fitMode: 'fixed' });
      await feedBack(grid, 'amt', { width: 150 });
      grid._resizeController.setColumnWidth(2, 80);
      const saved = grid.getColumnState();
      grid._resizeController.setColumnWidth(2, 222);
      grid.applyColumnState(saved);
      await setFitMode(grid, 'stretch');
      expect(template(grid)).toBe('1fr 1fr 80px');
    });
    it('gives a column whose declared width was cleared the default', async () => {
      const grid = await mount({ columns: [{ field: 'id', width: 150 }, { field: 'name' }], fitMode: 'fixed' });
      await feedBack(grid, 'id', { width: undefined });
      expect(template(grid)).toBe('80px 80px');
    });

    it.each(['fixed', 'stretch'])('stretches a column resized in %s mode whose width was cleared', async (fitMode) => {
      const grid = await mount({ columns, fitMode });
      grid._resizeController.setColumnWidth(0, 222);
      await feedBack(grid, 'id', { width: undefined });
      await setFitMode(grid, 'fixed');
      expect(template(grid)).toBe('80px 80px 80px');

      await setFitMode(grid, 'stretch');
      expect(template(grid)).toBe('1fr 1fr 1fr');
    });

    it('restores a default the same way with and without a column render', async () => {
      const grid = await mount({ columns, fitMode: 'fixed' });
      const saved = grid.getColumnState();
      grid._resizeController.setColumnWidth(0, 222);
      await setFitMode(grid, 'stretch');
      const widthsOnly = {
        columns: saved.columns.map((c: any) => (c.field === 'id' ? c : { ...c, width: undefined })),
      };
      grid.applyColumnState(widthsOnly);
      expect(template(grid)).toBe('1fr 1fr 1fr');

      grid.refreshColumns();
      await settle();
      expect(template(grid)).toBe('1fr 1fr 1fr');
    });

    it('keeps the width of a column a plugin adds', async () => {
      class AddColumnPlugin extends BaseGridPlugin {
        readonly name = 'addColumn';
        override processColumns(cols: readonly ColumnConfig[]): ColumnConfig[] {
          return cols.some((c) => c.field === 'extra') ? [...cols] : [...cols, { field: 'extra', width: 80 }];
        }
      }
      const grid = await mount({ columns, fitMode: 'fixed', plugins: [new AddColumnPlugin()] });
      await setFitMode(grid, 'stretch');
      expect(template(grid)).toBe('1fr 1fr 1fr 80px');
    });

    it('keeps a restored width of a column with a CSS width', async () => {
      const grid = await mount({ columns: [{ field: 'id', width: '150px' }, { field: 'name' }], fitMode: 'fixed' });
      grid.applyColumnState({
        columns: [
          { field: 'id', order: 0, visible: true, width: 80 },
          { field: 'name', order: 1, visible: true },
        ],
      });
      await setFitMode(grid, 'stretch');
      expect(template(grid)).toBe('80px 1fr');
    });

    it('follows a changed minWidth', async () => {
      const grid = await mount({ columns, fitMode: 'fixed' });
      await feedBack(grid, 'id', { minWidth: 120 });
      expect(template(grid)).toBe('120px 80px 80px');

      await setFitMode(grid, 'stretch');
      expect(template(grid)).toBe('minmax(120px, 1fr) 1fr 1fr');
    });
  });
});
describe('shell content added after the first render (#1069)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  const mountShell = async () => {
    const shell = new ShellPlugin();
    const grid = await mount({ plugins: [new EditingPlugin(), new PinnedColumnsPlugin(), shell] }, LIGHT_DOM);
    grid.setColumnVisible('name', false);
    await settle();
    return { grid, shell };
  };
  const expectColumnsKept = (grid: any) => {
    expect(column(grid, 'amt')).toMatchObject({ editable: true, pinned: 'left' });
    expect(headerFields(grid)).toEqual(['amt', 'id']);
  };

  it('keeps the columns when a header element appears', async () => {
    const { grid } = await mountShell();
    const header = document.createElement('tbw-grid-header');
    header.setAttribute('title', 'Late title');
    grid.appendChild(header);
    await settle();
    expect(grid.effectiveConfig.shell.header.title).toBe('Late title');
    expectColumnsKept(grid);
  });

  it('keeps the columns when a tool panel is registered', async () => {
    const { grid, shell } = await mountShell();
    shell.registerToolPanel({ id: 'late', title: 'Late', icon: 'x', render: () => undefined });
    await settle();
    expect(grid.effectiveConfig.shell.toolPanels.map((p: any) => p.id)).toContain('late');
    expectColumnsKept(grid);
  });
});
