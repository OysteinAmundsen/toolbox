import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextFrame, waitUpgrade } from '../../../../test/helpers';
import type { FilterModel } from './types';
import { FilteringPlugin } from './filtering-plugin';
import { SelectionPlugin } from '../selection/selection-plugin';

describe('Filtering × Selection integration', () => {
  let grid: any;

  beforeEach(async () => {
    await import('../../core/grid');
    document.body.innerHTML = '';
    grid = document.createElement('tbw-grid');
    document.body.appendChild(grid);
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it.each(['filtering', 'selection'] as const)(
    'clears row selection when restored async results replace same-size rows (%s attached first)',
    async (firstPlugin) => {
      const resolveHandlers: Array<(rows: unknown[]) => void> = [];
      const filterHandler = vi.fn<(_: FilterModel[], __: unknown[]) => Promise<unknown[]>>(
        () =>
          new Promise<unknown[]>((resolve) => {
            resolveHandlers.push(resolve);
          }),
      );
      const filtering = new FilteringPlugin({ trackColumnState: true, filterHandler });
      const selection = new SelectionPlugin({ mode: 'row' });
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name' },
        ],
        plugins: firstPlugin === 'filtering' ? [filtering, selection] : [selection, filtering],
      };
      grid.rows = [
        { id: 1, name: 'Alice' },
        { id: 2, name: 'Bob' },
      ];
      await waitUpgrade(grid);

      const emitPluginEvent = vi.spyOn(grid._pluginManager, 'emitPluginEvent');
      filtering.applyColumnState('name', {
        field: 'name',
        order: 0,
        visible: true,
        filter: { type: 'text', operator: 'contains', value: 'B' },
      });
      filtering.onColumnStateOrderApplied();

      expect(filterHandler).toHaveBeenCalledOnce();
      expect(selection.getSelectedRowIndices()).toEqual([]);
      selection.selectRows([0]);
      expect(selection.getSelectedRowIndices()).toEqual([0]);
      expect(emitPluginEvent.mock.calls.filter(([type]) => type === 'filter-change')).toHaveLength(1);

      const resolveHandler = resolveHandlers[0];
      if (!resolveHandler) throw new Error('Expected the restored filter handler to be pending');
      resolveHandler([
        { id: 3, name: 'Bea' },
        { id: 4, name: 'Ben' },
      ]);
      await Promise.resolve();
      await nextFrame();
      await nextFrame();

      expect(grid.rows).toEqual([
        { id: 3, name: 'Bea' },
        { id: 4, name: 'Ben' },
      ]);
      expect(selection.getSelectedRows()).toEqual([]);
      expect(emitPluginEvent.mock.calls.filter(([type]) => type === 'filter-change')).toHaveLength(1);
    },
  );
});
