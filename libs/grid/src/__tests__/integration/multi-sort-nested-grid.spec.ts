/**
 * MultiSortPlugin's header decoration never touches a nested grid's header. A MasterDetail child
 * grid renders in the parent's light DOM, so an unscoped header query from the parent reset the
 * child's sort indicator (#769, grid-pitfalls #13).
 *
 * @vitest-environment happy-dom
 */
import { describe, expect, it } from 'vitest';
import { waitUpgrade } from '../../../test/helpers';
import { mountNestedGrid, own, useParentGrid } from '../../../test/nested-grid';
import '../../lib/core/grid';
import type { DataGridElement } from '../../lib/core/grid';
import { MultiSortPlugin } from '../../lib/plugins/multi-sort/multi-sort-plugin';

const ariaSort = (grid: HTMLElement, field: string) =>
  own(grid, '.header-row .cell[data-field]')
    .find((c) => c.getAttribute('data-field') === field)
    ?.getAttribute('aria-sort');

describe('MultiSort with a nested grid', () => {
  const ctx = useParentGrid();

  it('a parent sort render keeps the child header sort indicator (#769)', async () => {
    const parentSort = new MultiSortPlugin();
    await mountNestedGrid(ctx.parent, { parentPlugins: [parentSort] });
    parentSort.setSortModel([{ field: 'id', direction: 'desc' }]);
    await waitUpgrade(ctx.parent);
    // The detail renderer builds a new child grid whenever MasterDetail re-renders the panel.
    const liveChild = () => {
      const grid = ctx.parent.querySelector<DataGridElement>('[data-tbw-grid]');
      if (!grid) throw new Error('child grid is not mounted');
      return grid;
    };
    const child = liveChild();
    child.sort('sku', 'asc');
    await waitUpgrade(child);
    expect(ariaSort(child, 'sku')).toBe('ascending');

    // A parent render that leaves the child grid in place.
    ctx.parent.rows = [...ctx.parent.rows];
    await waitUpgrade(ctx.parent);

    expect(liveChild()).toBe(child);
    expect(ariaSort(ctx.parent, 'id')).toBe('descending');
    expect(ariaSort(child, 'sku')).toBe('ascending');
  });
});
