/**
 * A stuck row whose live row is outside the render window follows the current row and columns (#797).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createGrid, nextFrame, waitUpgrade } from '../../../test/helpers';
import '../../index';
import type { ColumnConfig, GridConfig } from '../../lib/core/types';
import { ColumnVirtualizationPlugin } from '../../lib/plugins/column-virtualization';
import { EditingPlugin } from '../../lib/plugins/editing';
import { GroupingRowsPlugin } from '../../lib/plugins/grouping-rows';
import { MasterDetailPlugin } from '../../lib/plugins/master-detail';
import { PinnedColumnsPlugin } from '../../lib/plugins/pinned-columns';
import { ResponsivePlugin } from '../../lib/plugins/responsive';
import { SelectionPlugin } from '../../lib/plugins/selection';
import { StickyRowsPlugin, type StickyRowsConfig } from '../../lib/plugins/sticky-rows';
import { TreePlugin } from '../../lib/plugins/tree';

interface Row {
  id: string;
  section: boolean;
  name: string;
  note: string;
}

const makeRows = (prefix: string): Row[] =>
  Array.from({ length: 500 }, (_, i) => ({
    id: `r${i}`,
    section: i % 100 === 0,
    name: `${prefix}-${i}`,
    note: `note-${i}`,
  }));

const COLUMNS: ColumnConfig[] = [{ field: 'id' }, { field: 'name' }, { field: 'note' }];

async function setup(
  config: Omit<GridConfig<Row>, 'columns'> & { columns: ColumnConfig[] },
  sticky?: Partial<StickyRowsConfig>,
) {
  const grid = createGrid();
  Object.defineProperty(grid, 'clientWidth', { configurable: true, value: 800 });
  grid.gridConfig = {
    getRowId: (row: Row) => row.id,
    ...config,
    plugins: [...(config.plugins ?? []), new StickyRowsPlugin({ isSticky: 'section', ...sticky })],
  } as GridConfig;
  grid.rows = makeRows('old');
  await waitUpgrade(grid);
  const viewport = grid._virtualization.viewportEl as HTMLElement;
  const scroller = grid._virtualization.container as HTMLElement;
  for (const el of [viewport, scroller]) Object.defineProperty(el, 'clientHeight', { configurable: true, value: 280 });
  grid.forceLayout();
  await nextFrame(2);

  const scrollToRow = async (index: number) => {
    scroller.scrollTop = index * grid._virtualization.rowHeight + 1;
    scroller.dispatchEvent(new Event('scroll'));
    await nextFrame(3);
  };
  const stuck = () => [...grid.querySelectorAll<HTMLElement>('.tbw-sticky-rows > .tbw-sticky-row')];
  const cells = (row: HTMLElement) =>
    [...row.querySelectorAll<HTMLElement>('.cell')].map((c) => `${c.dataset['field']}=${c.textContent}`);
  const live = (index: number) => grid.querySelector(`.rows > .data-grid-row > .cell[data-row="${index}"]`);
  return { grid, scrollToRow, stuck, cells, live };
}

describe('stuck rows outside the render window (#797)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('shows the new row after a data refresh', async () => {
    const { grid, scrollToRow, stuck, cells, live } = await setup({ columns: COLUMNS });
    await scrollToRow(50);
    expect(live(0)).toBeNull();
    expect(stuck().map(cells)).toEqual([['id=r0', 'name=old-0', 'note=note-0']]);

    grid.rows = makeRows('NEW');
    await nextFrame(3);

    expect(stuck().map(cells)).toEqual([['id=r0', 'name=NEW-0', 'note=note-0']]);
  });

  it('drops the cell of a hidden column', async () => {
    const { grid, scrollToRow, stuck, cells } = await setup({ columns: COLUMNS });
    await scrollToRow(50);

    grid.setColumnVisible('name', false);
    await nextFrame(3);

    expect(stuck().map(cells)).toEqual([['id=r0', 'note=note-0']]);
  });

  it('renders the columns of a moved column window', async () => {
    const virtualization = new ColumnVirtualizationPlugin();
    const { grid, scrollToRow, stuck } = await setup({
      fitMode: 'fixed',
      plugins: [virtualization],
      columns: Array.from({ length: 100 }, (_, i) => ({ field: `c${i}`, width: 100 })),
    });
    await scrollToRow(50);

    virtualization.onScroll({
      scrollTop: 50 * grid._virtualization.rowHeight + 1,
      scrollLeft: 3000,
      scrollWidth: 10_000,
      scrollHeight: 0,
      clientWidth: 800,
      clientHeight: 280,
    });
    await nextFrame(3);

    const rendered = grid._visibleColumns.map((c) => c.field);
    expect(rendered).toContain('c30');
    expect([...stuck()[0].children].map((c) => c.getAttribute('data-field'))).toEqual(rendered);
  });

  it('shows an in-place update of the row', async () => {
    const { grid, scrollToRow, stuck, cells } = await setup({ columns: COLUMNS });
    await scrollToRow(50);

    grid.updateRow('r0', { name: 'patched' });
    await nextFrame(3);

    expect(stuck().map(cells)).toEqual([['id=r0', 'name=patched', 'note=note-0']]);
  });

  it('shows the reverted values after a bulk revert', async () => {
    const editing = new EditingPlugin({ dirtyTracking: true });
    const { grid, scrollToRow, stuck, cells } = await setup({
      columns: [{ field: 'id' }, { field: 'name', editable: true }],
      plugins: [editing],
    });
    grid.updateRow('r0', { name: 'edited' });
    await scrollToRow(50);
    expect(stuck().map(cells)).toEqual([['id=r0', 'name=edited']]);
    expect(editing.isDirty('r0')).toBe(true);

    editing.revertAll();
    await nextFrame(4);

    expect(stuck().map(cells)).toEqual([['id=r0', 'name=old-0']]);
  });

  it('applies the row class, formats and renderers of the new row', async () => {
    const { grid, scrollToRow, stuck } = await setup({
      columns: [
        { field: 'id', format: (value) => `#${String(value)}` },
        {
          field: 'name',
          renderer: ({ value }) => {
            const el = document.createElement('b');
            el.textContent = String(value);
            return el;
          },
        },
      ],
      rowClass: (row) => (row.name.startsWith('NEW') ? 'fresh' : 'outdated'),
    });
    await scrollToRow(50);

    grid.rows = makeRows('NEW');
    await nextFrame(3);

    const [row] = stuck();
    expect(row.classList.contains('fresh')).toBe(true);
    expect(row.classList.contains('outdated')).toBe(false);
    expect([...row.children].map((c) => c.innerHTML)).toEqual(['#r0', '<b>NEW-0</b>']);
  });

  it('stacks rows that were never rendered, without the state of another row (#1074)', async () => {
    const editing = new EditingPlugin();
    const { grid, scrollToRow, stuck, cells } = await setup(
      { columns: [{ field: 'id' }, { field: 'name', editable: true }], plugins: [editing] },
      { mode: 'stack' },
    );
    editing.setInvalid('r0', 'name', 'bad');
    grid.forceLayout();
    await nextFrame(3);

    await scrollToRow(350);

    expect(stuck().map(cells)).toEqual([0, 100, 200, 300].map((i) => [`id=r${i}`, `name=old-${i}`]));
    const marked = stuck().filter((el) => el.querySelector('[data-invalid], [aria-invalid], [title]'));
    expect(marked.map((el) => el.dataset['stickyRow'])).toEqual(['0']);
  });

  it('keeps pinned offsets and the selection of a re-rendered row', async () => {
    const { grid, scrollToRow, stuck } = await setup({
      columns: [{ field: 'id', pinned: 'left' }, { field: 'name' }],
      plugins: [new PinnedColumnsPlugin(), new SelectionPlugin({ mode: 'row' })],
    });
    grid.getPluginByName('selection')?.selectRows([0]);
    await scrollToRow(50);
    const pin = () => stuck()[0].querySelector<HTMLElement>('[data-field="id"]')!;
    expect(pin().classList.contains('sticky-left')).toBe(true);
    const selected = stuck()[0].classList.contains('selected') || !!stuck()[0].querySelector('.selected');
    expect(selected).toBe(true);

    grid.updateRow('r0', { name: 'patched' });
    await nextFrame(3);

    expect(stuck()[0].textContent).toBe('r0patched');
    expect(pin().classList.contains('sticky-left')).toBe(true);
    expect(pin().style.left).toBe('0px');
    expect(stuck()[0].classList.contains('selected') || !!stuck()[0].querySelector('.selected')).toBe(true);
  });

  it('does not mount editors into a re-rendered row in grid edit mode', async () => {
    const { grid, scrollToRow, stuck } = await setup({
      columns: [{ field: 'id' }, { field: 'name', editable: true }],
      plugins: [new EditingPlugin({ mode: 'grid' })],
    });
    await scrollToRow(50);

    grid.updateRow('r0', { name: 'patched' });
    await nextFrame(3);

    expect(stuck()[0].querySelector('input')).toBeNull();
    expect(stuck()[0].textContent).toBe('r0patched');
  });

  describe('framework cells, flushed a microtask after the render', () => {
    async function setupAdapter() {
      const context = await setup({
        columns: [
          {
            field: 'name',
            renderer: ({ value, cellEl }) => {
              const host = (cellEl?.firstElementChild as HTMLElement | null) ?? document.createElement('i');
              queueMicrotask(() => (host.textContent = String(value)));
              return host;
            },
          },
        ],
      });
      const releaseCell = vi.fn((_cell: HTMLElement) => undefined);
      Object.assign(context.grid, { __frameworkAdapter: { releaseCell } });
      return { ...context, releaseCell };
    }

    it('shows the content of a re-rendered row as a copy and releases its views', async () => {
      const { grid, scrollToRow, stuck, releaseCell } = await setupAdapter();
      await scrollToRow(50);
      const rendered: Element[] = [];
      const renderDetached = grid._renderDetachedRow.bind(grid);
      vi.spyOn(grid, '_renderDetachedRow').mockImplementation((index) => {
        const row = renderDetached(index);
        rendered.push(row.children[0]);
        return row;
      });

      grid.rows = makeRows('NEW');
      await nextFrame(4);

      expect(stuck()[0].textContent).toBe('NEW-0');
      expect(rendered).toHaveLength(1);
      expect(stuck()[0].contains(rendered[0])).toBe(false);
      expect(releaseCell).toHaveBeenCalledWith(rendered[0]);
    });

    it('waits for the content of a row re-rendered by a scroll that also flushes the update', async () => {
      const { grid, scrollToRow, stuck } = await setupAdapter();
      await scrollToRow(50);

      // The scroll frame is queued first: it re-renders the changed row, then flushes the pending render.
      grid.querySelector('.tbw-scroll-area')?.dispatchEvent(new Event('scroll'));
      grid.updateRow('r0', { name: 'patched' });
      await nextFrame(4);

      expect(stuck()[0].textContent).toBe('patched');
    });

    it('does not keep the old content of a row that changed while it was rendered', async () => {
      const { grid, scrollToRow, stuck } = await setupAdapter();
      grid.rows = makeRows('NEW');
      await nextFrame(3);

      await scrollToRow(50);

      expect(stuck()[0].textContent).toBe('NEW-0');
    });
  });

  it('shows current group rows as sticky headers', async () => {
    const { grid, scrollToRow, stuck } = await setup(
      {
        columns: COLUMNS,
        plugins: [new GroupingRowsPlugin({ groupOn: () => 'all', defaultExpanded: true })],
      },
      { isSticky: (row) => (row as { __isGroupRow?: boolean }).__isGroupRow },
    );
    const toggle = () => stuck()[0].querySelector<HTMLElement>('button.group-toggle');
    await scrollToRow(50);
    expect(stuck()[0].textContent).toContain('(500)');
    expect(toggle()?.tabIndex).toBe(-1);

    grid.rows = makeRows('NEW').slice(0, 300);
    await nextFrame(4);

    expect(stuck()[0].textContent).toContain('(300)');
    expect(toggle()?.tabIndex).toBe(-1);
  });

  it('shares the element of a group renderer that reuses it without blanking either row', async () => {
    const header = document.createElement('div');
    header.innerHTML = '<div tabindex="0">GROUP</div>';
    const { grid, scrollToRow, stuck } = await setup(
      {
        columns: COLUMNS,
        plugins: [
          new GroupingRowsPlugin({ groupOn: () => 'all', defaultExpanded: true, groupRowRenderer: () => header }),
        ],
      },
      { isSticky: (row) => (row as { __isGroupRow?: boolean }).__isGroupRow },
    );
    const live = () => grid.querySelector('.rows > .group-row')?.textContent;

    await scrollToRow(0);
    expect([live(), stuck()[0].textContent]).toEqual(['GROUP', 'GROUP']);

    await scrollToRow(50);
    grid.rows = makeRows('NEW');
    await nextFrame(3);
    expect([live(), stuck()[0].textContent]).toEqual([undefined, 'GROUP']);

    // The live row takes the element back. Checked right after the scroll hook, before the settle pass.
    const sticky = grid.getPluginByName('stickyRows') as StickyRowsPlugin;
    const onScrollRender = sticky.onScrollRender.bind(sticky);
    const shown: (string | null)[] = [];
    vi.spyOn(sticky, 'onScrollRender').mockImplementation(() => {
      onScrollRender();
      shown.push(stuck()[0].textContent);
    });
    await scrollToRow(0);
    expect(shown).toEqual(['GROUP']);
    expect(live()).toBe('GROUP');
    // The copy is not focusable, the renderer's own element still is.
    expect(stuck()[0].querySelector('[tabindex]')).toBeNull();
    expect(header.querySelector('[tabindex="0"]')).not.toBeNull();
  });

  it('keeps the loading state and pinned offsets of a loading row', async () => {
    const { grid, scrollToRow, stuck } = await setup({
      columns: [{ field: 'id', pinned: 'left' }, { field: 'name' }, { field: 'note' }],
      plugins: [new PinnedColumnsPlugin()],
    });
    grid.setRowLoading('r0', true);
    grid.setCellLoading('r0', 'name', true);
    grid.setRowLoading('r1', true);
    await scrollToRow(50);
    // Checked per render: PinnedColumns' next measure would repair a missing offset.
    const pinned: (boolean | undefined)[] = [];
    const isPinned = () => stuck()[0].querySelector('[data-field="id"]')?.classList.contains('sticky-left');
    grid.addEventListener('render', () => pinned.push(isPinned()));

    grid.setColumnVisible('note', false);
    await nextFrame(4);

    const [row] = stuck();
    expect(row.classList.contains('tbw-row-loading')).toBe(true);
    expect(row.querySelectorAll(':scope > .tbw-row-loading-overlay')).toHaveLength(1);
    expect(row.querySelector('[data-field="name"]')?.classList.contains('tbw-cell-loading')).toBe(true);
    expect(new Set(pinned)).toEqual(new Set([true]));
  });

  it('keeps the expanded class of a responsive card', async () => {
    const responsive = new ResponsivePlugin<Row>({
      breakpoint: 0,
      cardRenderer: (row) => {
        const card = document.createElement('div');
        card.textContent = row.name;
        return card;
      },
    });
    const { grid, scrollToRow, stuck } = await setup({
      columns: COLUMNS,
      plugins: [new TreePlugin({ defaultExpanded: true }), responsive],
    });
    grid.rows = makeRows('old').map((row, i) => (i ? row : { ...row, children: [{ id: 'child', name: 'child' }] }));
    responsive.setResponsive(true);
    await nextFrame(4);
    await scrollToRow(60);

    grid.updateRow('r0', { name: 'patched' });
    await nextFrame(4);

    expect(stuck()[0].textContent).toBe('patched');
    expect(stuck()[0].classList.contains('tbw-row-expanded')).toBe(true);
  });

  it.each([
    ['Tree', () => new TreePlugin({ defaultExpanded: true })],
    ['MasterDetail', () => new MasterDetailPlugin({ detailRenderer: () => document.createElement('p') })],
  ])('keeps the expanded class of a %s row', async (_name, createPlugin) => {
    const plugin = createPlugin();
    const { grid, scrollToRow, stuck } = await setup({ columns: COLUMNS, plugins: [plugin] });
    grid.rows = makeRows('old').map((row, i) => (i ? row : { ...row, children: [{ id: 'child', name: 'child' }] }));
    await nextFrame(3);
    if (plugin instanceof MasterDetailPlugin) plugin.expand(0);
    await nextFrame(3);
    await scrollToRow(60);
    expect(stuck()[0].classList.contains('tbw-row-expanded')).toBe(true);

    grid.updateRow('r0', { name: 'patched' });
    await nextFrame(3);

    expect(stuck()[0].textContent).toContain('patched');
    expect(stuck()[0].classList.contains('tbw-row-expanded')).toBe(true);
  });
});
