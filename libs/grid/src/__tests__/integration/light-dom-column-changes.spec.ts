/**
 * Light-DOM `<tbw-grid-column>` / `<tbw-grid-type>` elements that change after the first render
 * (#1050): the change must reach the columns without discarding runtime column state.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { nextFrame, waitUpgrade } from '../../../test/helpers';
import '../../lib/core/grid';
import { MasterDetailPlugin } from '../../lib/plugins/master-detail';
import { PinnedColumnsPlugin } from '../../lib/plugins/pinned-columns';
import { PivotPlugin } from '../../lib/plugins/pivot';
import { RowDragDropPlugin } from '../../lib/plugins/row-drag-drop';
import { SelectionPlugin } from '../../lib/plugins/selection';
import { ShellPlugin } from '../../lib/plugins/shell';
import { VisibilityPlugin } from '../../lib/plugins/visibility';

const col = (field: string, attrs: Record<string, string> = {}, view = '') => {
  const el = document.createElement('tbw-grid-column');
  el.setAttribute('field', field);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  if (view) el.innerHTML = `<tbw-grid-column-view>${view}</tbw-grid-column-view>`;
  return el;
};

/** Let the debounced light-DOM observer and the render it schedules run. */
const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 20));
  await nextFrame(2);
};

async function mount(children: HTMLElement[], gridConfig?: unknown): Promise<any> {
  const grid: any = document.createElement('tbw-grid');
  grid.append(...children);
  if (gridConfig) grid.gridConfig = gridConfig;
  grid.rows = [{ a: 'a1', b: 'b1', c: 'c1', d: 'd1' }];
  document.body.appendChild(grid);
  await waitUpgrade(grid);
  await settle();
  return grid;
}

const ownText = (grid: any, selector: string) =>
  [...grid.querySelectorAll(selector)]
    .filter((el: any) => el.closest('tbw-grid') === grid)
    .map((el: any) => el.textContent.trim());
const headers = (grid: any) => ownText(grid, '.header-row > .cell');
const cells = (grid: any) => ownText(grid, '.data-grid-row > .cell');
const column = (grid: any, field: string) => grid.effectiveConfig.columns.find((c: any) => c.field === field);

describe('light-DOM column changes after the first render (#1050)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('applies a replaced column, with and without a view template', async () => {
    const templated = col('a', { header: 'Old' }, '<b>custom {{ value }}</b>');
    const grid = await mount([templated]);
    expect([headers(grid), cells(grid)]).toEqual([['Old'], ['custom a1']]);

    const plain = col('a', { header: 'New' });
    templated.replaceWith(plain);
    await settle();
    expect([headers(grid), cells(grid)]).toEqual([['New'], ['a1']]);

    plain.replaceWith(col('a', { header: 'Newer' }, '<i>again {{ value }}</i>'));
    await settle();
    expect([headers(grid), cells(grid)]).toEqual([['Newer'], ['again a1']]);
  });

  it('applies added, removed, moved and re-labelled columns', async () => {
    const [a, b] = [col('a'), col('b')];
    const grid = await mount([a, b]);

    b.before(col('c'));
    await settle();
    expect(cells(grid)).toEqual(['a1', 'c1', 'b1']);

    b.remove();
    a.setAttribute('header', 'Renamed');
    await settle();
    expect(cells(grid)).toEqual(['a1', 'c1']);
    expect(headers(grid)[0]).toBe('Renamed');

    a.parentElement?.append(a);
    await settle();
    expect(cells(grid)).toEqual(['c1', 'a1']);
  });

  it('applies a view template edited in place on refreshColumns()', async () => {
    const a = col('a', {}, 'one {{ value }}');
    const grid = await mount([a]);
    (a.firstElementChild as HTMLElement).innerHTML = 'two {{ value }}';
    grid.refreshColumns();
    await settle();
    expect(cells(grid)).toEqual(['two a1']);
  });

  it('applies a replaced <tbw-grid-type> default', async () => {
    const type = (view: string) => {
      const el = document.createElement('tbw-grid-type');
      el.setAttribute('name', 'tag');
      el.innerHTML = `<tbw-grid-column-view>${view}</tbw-grid-column-view>`;
      return el;
    };
    const first = type('one {{ value }}');
    const grid = await mount([col('a', { type: 'tag' }), first]);
    expect(cells(grid)).toEqual(['one a1']);

    first.replaceWith(type('two {{ value }}'));
    await settle();
    expect(cells(grid)).toEqual(['two a1']);
  });

  describe('with a framework adapter that keys templates on their wrapper', () => {
    const templates = new Map<Element, string>();
    const adapter = {
      canHandle: (el: Element) => templates.has(el),
      createRenderer: (el: Element) => {
        const text = templates.get(el);
        return () => text ?? '';
      },
      createEditor: () => undefined,
    };
    const mountWithAdapter = async (...children: HTMLElement[]) => {
      const grid = await mount(children);
      grid.__frameworkAdapter = adapter;
      grid.refreshColumns();
      await settle();
      return grid;
    };

    it('applies a template registered late for an existing <tbw-grid-type>', async () => {
      const type = document.createElement('tbw-grid-type');
      type.setAttribute('name', 'tag');
      type.innerHTML = '<tbw-grid-column-view>fallback</tbw-grid-column-view>';
      const grid = await mountWithAdapter(col('a', { type: 'tag' }), type);
      expect(cells(grid)).toEqual(['fallback']);

      templates.set(type.children[0], 'late');
      grid.refreshColumns();
      await settle();
      expect(cells(grid)).toEqual(['late']);
    });

    it('applies a replaced template wrapper with the same markup', async () => {
      const a = col('a', {}, 'x');
      templates.set(a.children[0], 'first');
      const grid = await mountWithAdapter(a);
      expect(cells(grid)).toEqual(['first']);

      const wrapper = a.children[0].cloneNode(true) as HTMLElement;
      templates.set(wrapper, 'second');
      a.children[0].replaceWith(wrapper);
      grid.refreshColumns();
      await settle();
      expect(cells(grid)).toEqual(['second']);
    });
  });

  it.each([false, true])('keeps the width of utility columns and their place (reordered: %s)', async (reordered) => {
    const [a, b] = [col('a'), col('b', { pinned: 'left' })];
    const grid = await mount([a, b, col('c')], {
      plugins: [
        new SelectionPlugin({ mode: 'row', checkbox: true }),
        new MasterDetailPlugin({ detailRenderer: () => 'detail' }),
        new PinnedColumnsPlugin(),
        new RowDragDropPlugin({ dragHandlePosition: 'right' }),
      ],
    });
    const [expander, checkbox, handle] = ['__tbw_expander', '__tbw_checkbox', '__tbw_row_drag'];
    expect(grid.getColumnOrder()).toEqual([expander, 'b', checkbox, 'a', 'c', handle]);
    if (reordered) grid.setColumnOrder([expander, 'b', checkbox, 'c', 'a', handle]);
    grid.applyColumnState({ columns: [{ field: checkbox, width: 64 }] });
    await settle();

    a.before(col('d'));
    await settle();
    const data = reordered ? ['d', 'c', 'a'] : ['d', 'a', 'c'];
    expect(grid.getColumnOrder()).toEqual([expander, 'b', checkbox, ...data, handle]);
    expect(column(grid, checkbox).width).toBe(64);
  });

  it('does not rebuild the columns when refreshColumns() finds nothing new', async () => {
    const grid = await mount([col('a'), col('b')]);
    column(grid, 'a').hidden = false;
    const config = grid.effectiveConfig;
    grid.refreshColumns();
    await settle();
    expect(grid.effectiveConfig).toBe(config);
  });

  it('keeps runtime width, visibility and order', async () => {
    const [a, b, c] = [col('a'), col('b'), col('c')];
    const grid = await mount([a, b, c]);
    grid.applyColumnState({ columns: [{ field: 'a', width: 222 }] });
    grid.setColumnVisible('b', false);
    grid.setColumnOrder(['c', 'a', 'b']);
    await settle();

    // `d` is declared after `a`, so it follows `a` in the runtime order too.
    a.after(col('d'));
    c.setAttribute('header', 'Renamed');
    await settle();

    expect(grid.getColumnOrder()).toEqual(['c', 'a', 'd', 'b']);
    expect(column(grid, 'a').width).toBe(222);
    expect(column(grid, 'b').hidden).toBe(true);
    expect(headers(grid)).toHaveLength(3);
    expect(headers(grid)[0]).toBe('Renamed');
  });

  it('lets a changed `width` attribute or element order replace the runtime one', async () => {
    const [a, b] = [col('a', { width: '100' }), col('b')];
    const grid = await mount([a, b, col('c')]);
    grid.applyColumnState({ columns: [{ field: 'a', width: 222 }] });
    grid.setColumnOrder(['c', 'b', 'a']);
    a.setAttribute('width', '150');
    b.after(a);
    await settle();
    expect(column(grid, 'a').width).toBe(150);
    expect(grid.getColumnOrder()).toEqual(['b', 'a', 'c']);
  });

  it('does not re-apply a consumed gridConfig.columnState', async () => {
    const grid = await mount([col('a'), col('b')], { columnState: { columns: [{ field: 'b', visible: false }] } });
    expect(column(grid, 'b').hidden).toBe(true);
    grid.setColumnVisible('b', true);
    grid.append(col('c'));
    await settle();
    expect(cells(grid)).toEqual(['a1', 'b1', 'c1']);
  });

  it('follows the `hidden` attribute until the user overrides it', async () => {
    const b = col('b', { hidden: '' });
    const grid = await mount([col('a'), b], { plugins: [new ShellPlugin(), new VisibilityPlugin()] });
    expect(cells(grid)).toEqual(['a1']);

    b.removeAttribute('hidden');
    await settle();
    expect(cells(grid)).toEqual(['a1', 'b1']);

    b.setAttribute('hidden', '');
    await settle();
    expect(cells(grid)).toEqual(['a1']);

    grid.setColumnVisible('b', true);
    await settle();
    for (const field of ['c', 'd']) {
      grid.append(col(field));
      await settle();
    }
    expect(cells(grid)).toEqual(['a1', 'b1', 'c1', 'd1']);
  });

  it.each(['setColumnVisible', 'showAllColumns'])(
    'keeps %s() while the `hidden` attribute goes and returns',
    async (api) => {
      const b = col('b', { hidden: '' });
      const grid = await mount([col('a'), b], { plugins: [new ShellPlugin(), new VisibilityPlugin()] });
      grid[api]('b', true);
      await settle();
      b.removeAttribute('hidden');
      await settle();
      b.setAttribute('hidden', '');
      await settle();
      expect(cells(grid)).toEqual(['a1', 'b1']);
    },
  );

  it('follows a `hidden` attribute added to a column a saved state lists as visible', async () => {
    const b = col('b');
    const grid = await mount([col('a'), b], {
      plugins: [new ShellPlugin(), new VisibilityPlugin()],
      columnState: { columns: ['a', 'b'].map((field) => ({ field, visible: true })) },
    });
    b.setAttribute('hidden', '');
    await settle();
    expect(cells(grid)).toEqual(['a1']);
  });

  it('keeps a column shown by a saved state that was applied before the first render', async () => {
    const grid = await mount([col('a'), col('b', { hidden: '' })], {
      plugins: [new ShellPlugin(), new VisibilityPlugin()],
      columnState: { columns: [{ field: 'b', visible: true }] },
    });
    grid.append(col('c'));
    await settle();
    expect(cells(grid)).toEqual(['a1', 'b1', 'c1']);
  });

  it('keeps a user hide after the column was declared hidden and shown', async () => {
    const b = col('b', { hidden: '' });
    const grid = await mount([col('a'), b], { plugins: [new ShellPlugin(), new VisibilityPlugin()] });
    grid.setColumnVisible('b', true);
    b.removeAttribute('hidden');
    await settle();
    grid.setColumnVisible('b', false);
    grid.append(col('c'));
    await settle();
    expect(cells(grid)).toEqual(['a1', 'c1']);
  });

  it('keeps a column shown whose source hides it', async () => {
    const pinned = new PinnedColumnsPlugin();
    const grid = await mount([col('b')], {
      columns: [{ field: 'a' }, { field: 'b', hidden: true }],
      plugins: [new ShellPlugin(), new VisibilityPlugin(), pinned],
    });
    grid.setColumnVisible('b', true);
    await settle();
    grid.append(col('c'));
    await settle();
    expect(cells(grid)).toEqual(['a1', 'b1', 'c1']);

    // Pinning feeds the runtime `hidden` back as the source.
    grid.setColumnVisible('b', false);
    pinned.setPinPosition('a', 'left');
    await settle();
    grid.setColumnVisible('b', true);
    await settle();
    grid.append(col('d'));
    await settle();
    expect(cells(grid)).toEqual(['a1', 'b1', 'c1', 'd1']);
  });

  it('keeps a column shown in the same tick as the change', async () => {
    const grid = await mount([col('a'), col('b', { hidden: '' })], {
      plugins: [new ShellPlugin(), new VisibilityPlugin()],
      columnState: { columns: [{ field: 'b', visible: false }] },
    });
    grid.setColumnVisible('b', true);
    grid.append(col('c'));
    await settle();
    expect(cells(grid)).toEqual(['a1', 'b1', 'c1']);
  });

  it('applies a change while every declared column is hidden', async () => {
    const b = col('b', { hidden: '' });
    const grid = await mount([col('a', { hidden: '' }), b], { plugins: [new ShellPlugin(), new VisibilityPlugin()] });
    b.removeAttribute('hidden');
    grid.append(col('c'));
    await settle();
    expect(cells(grid)).toEqual(['b1', 'c1']);
  });

  it('keeps a runtime order when an added or removed column shifts an `order` index', async () => {
    const a = col('a');
    const grid = await mount([a, col('b'), col('c'), col('d', { order: '1' })]);
    grid.setColumnOrder(['c', 'b', 'd', 'a']);
    const added = col('added');
    a.before(added);
    await settle();
    expect(grid.getColumnOrder()).toEqual(['added', 'c', 'b', 'd', 'a']);

    added.remove();
    a.remove();
    await settle();
    expect(grid.getColumnOrder()).toEqual(['c', 'b', 'd']);
  });

  it('keeps the unpin slot of a column with `order` in a reordered grid', async () => {
    const unpinnedOrder = async (change: boolean) => {
      const pinned = new PinnedColumnsPlugin();
      const a = col('a');
      const grid = await mount([a, col('b'), col('c', { order: '2', pinned: 'left' }), col('d')], {
        plugins: [pinned],
      });
      grid.setColumnOrder(['c', 'b', 'a', 'd']);
      await settle();
      if (change) a.setAttribute('header', 'Renamed');
      await settle();
      pinned.setPinPosition('c', undefined);
      await settle();
      return grid.getColumnOrder();
    };
    expect(await unpinnedOrder(true)).toEqual(await unpinnedOrder(false));
  });

  it.each([{}, { order: '2' }])('restores the declared slot on unpin after a change (%o)', async (attrs) => {
    const pinned = new PinnedColumnsPlugin();
    const a = col('a');
    const grid = await mount([a, col('b'), col('c', { ...attrs, pinned: 'left' }), col('d')], { plugins: [pinned] });
    expect(grid.getColumnOrder()).toEqual(['c', 'a', 'b', 'd']);
    a.setAttribute('header', 'Renamed');
    await settle();
    pinned.setPinPosition('c', undefined);
    await settle();
    expect(grid.getColumnOrder()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('unpins to the new slot after the elements were moved', async () => {
    const pinned = new PinnedColumnsPlugin();
    const [a, d] = [col('a'), col('d')];
    const grid = await mount([a, col('b', { order: '1', pinned: 'left' }), col('c'), d], { plugins: [pinned] });
    a.before(d);
    await settle();
    pinned.setPinPosition('b', undefined);
    await settle();
    expect(grid.getColumnOrder()).toEqual(['d', 'b', 'a', 'c']);
  });

  it('returns a column to its declared slot when its `pinned` attribute is removed', async () => {
    const b = col('b', { pinned: 'left' });
    const grid = await mount([col('a'), b, col('c')], { plugins: [new PinnedColumnsPlugin()] });
    b.replaceWith(col('b'));
    await settle();
    expect(grid.getColumnOrder()).toEqual(['a', 'b', 'c']);
  });

  it('applies a change made during a pivot once the source columns return', async () => {
    const pivot = new PivotPlugin({
      active: false,
      rowGroupFields: ['a'],
      valueFields: [{ field: 'c', aggFunc: 'count' }],
      showToolPanel: false,
    });
    const grid = await mount([col('a'), col('b'), col('c')], { plugins: [pivot] });
    grid.applyColumnState({ columns: [{ field: 'a', width: 222 }] });
    grid.setColumnOrder(['c', 'a', 'b']);
    grid.setColumnVisible('b', false);
    await settle();
    pivot.enablePivot();
    await settle();
    grid.setColumnVisible('__pivotTotal', false);
    grid.append(col('d'));
    await settle();
    expect(column(grid, '__pivotTotal').hidden).toBe(true);
    // One visible source column must not make the pivot output pass for the source columns.
    grid.setColumnVisible('b', true);
    await settle();

    pivot.disablePivot();
    await settle();
    expect(grid.getColumnOrder()).toEqual(['c', 'a', 'b', 'd']);
    expect(column(grid, 'a').width).toBe(222);
  });

  it('keeps an attribute pin and pins an added column', async () => {
    const grid = await mount([col('a'), col('b', { pinned: 'left' })], { plugins: [new PinnedColumnsPlugin()] });
    expect(cells(grid)).toEqual(['b1', 'a1']);
    grid.append(col('c'), col('d', { pinned: 'right' }));
    await settle();
    expect(cells(grid)).toEqual(['b1', 'a1', 'c1', 'd1']);
    expect(['a', 'b', 'c', 'd'].map((f) => column(grid, f).pinned)).toEqual([undefined, 'left', undefined, 'right']);
  });

  it('ignores the columns of a nested grid', async () => {
    const grid = await mount([col('a')]);
    const child: any = document.createElement('tbw-grid');
    child.append(col('inner'));
    child.rows = [{ inner: 'x' }];
    grid.querySelector('.data-grid-row > .cell').append(child);
    await settle();

    grid.refreshColumns();
    await settle();
    expect(grid.getColumnOrder()).toEqual(['a']);

    grid.append(col('b'));
    await settle();
    expect(grid.getColumnOrder()).toEqual(['a', 'b']);
  });
});
