/**
 * @vitest-environment happy-dom
 *
 * Integration tests for GroupingRowsPlugin against a real `<tbw-grid>` element.
 * Covers WAI-ARIA Treegrid role + aria-level/setsize/posinset emission (#264).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupingRowsPlugin } from './grouping-rows-plugin';

import '../../../index';
import type { GridElement } from '../../../public';
import { waitUpgrade } from '../../../../test/helpers';

describe('grouping-rows plugin integration', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  describe('WAI-ARIA Treegrid roles (#264)', () => {
    it('switches rows-body role to treegrid and emits aria-level/setsize/posinset on group + data rows', async () => {
      const grid = document.createElement('tbw-grid') as GridElement;
      document.body.appendChild(grid);

      const plugin = new GroupingRowsPlugin({
        groupOn: (row: any) => row.category,
        defaultExpanded: true,
      });

      grid.gridConfig = {
        columns: [
          { field: 'category', header: 'Category' },
          { field: 'name', header: 'Name' },
        ],
        plugins: [plugin],
      };

      grid.rows = [
        { id: 1, category: 'A', name: 'a1' },
        { id: 2, category: 'A', name: 'a2' },
        { id: 3, category: 'B', name: 'b1' },
      ];

      await waitUpgrade(grid);

      expect(grid.querySelector('.rows-body')?.getAttribute('role')).toBe('treegrid');

      const rows = Array.from(grid.querySelectorAll('.data-grid-row'));
      // Order: group A (1/2 lvl 1), data a1 (1/2 lvl 2), data a2 (2/2 lvl 2), group B (2/2 lvl 1), data b1 (1/1 lvl 2)
      expect(rows[0].getAttribute('aria-level')).toBe('1');
      expect(rows[0].getAttribute('aria-posinset')).toBe('1');
      expect(rows[0].getAttribute('aria-setsize')).toBe('2');

      expect(rows[1].getAttribute('aria-level')).toBe('2');
      expect(rows[1].getAttribute('aria-posinset')).toBe('1');
      expect(rows[1].getAttribute('aria-setsize')).toBe('2');

      expect(rows[2].getAttribute('aria-level')).toBe('2');
      expect(rows[2].getAttribute('aria-posinset')).toBe('2');

      expect(rows[3].getAttribute('aria-level')).toBe('1');
      expect(rows[3].getAttribute('aria-posinset')).toBe('2');
      expect(rows[3].getAttribute('aria-setsize')).toBe('2');

      expect(rows[4].getAttribute('aria-level')).toBe('2');
      expect(rows[4].getAttribute('aria-posinset')).toBe('1');
      expect(rows[4].getAttribute('aria-setsize')).toBe('1');
    });

    it('does not re-write unchanged aria position attributes on subsequent renders', async () => {
      const grid = document.createElement('tbw-grid') as GridElement;
      document.body.appendChild(grid);

      const plugin = new GroupingRowsPlugin({
        groupOn: (row: any) => row.category,
        defaultExpanded: true,
      });

      grid.gridConfig = {
        columns: [{ field: 'category', header: 'Category' }],
        plugins: [plugin],
      };
      grid.rows = [
        { id: 1, category: 'A' },
        { id: 2, category: 'A' },
      ];

      await waitUpgrade(grid);

      const dataRow = grid.querySelector('.data-grid-row:not(.group-row)') as HTMLElement;
      expect(dataRow.getAttribute('aria-level')).toBe('2');

      const setAttribute = vi.spyOn(dataRow, 'setAttribute');
      grid.getPluginByName('hierarchy')?.afterRender();

      const ariaWrites = setAttribute.mock.calls.filter(([name]) => String(name).startsWith('aria-'));
      expect(ariaWrites).toEqual([]);
      setAttribute.mockRestore();
    });

    it('restores rows-body role to grid when the hierarchy detaches', async () => {
      const grid = document.createElement('tbw-grid') as GridElement;
      document.body.appendChild(grid);

      const plugin = new GroupingRowsPlugin({
        groupOn: (row: any) => row.category,
      });

      grid.gridConfig = {
        columns: [{ field: 'category', header: 'Category' }],
        plugins: [plugin],
      };
      grid.rows = [{ id: 1, category: 'A' }];

      await waitUpgrade(grid);

      expect(grid.querySelector('.rows-body')?.getAttribute('role')).toBe('treegrid');

      grid.getPluginByName('hierarchy')?.detach();

      expect(grid.querySelector('.rows-body')?.getAttribute('role')).toBe('grid');
    });
  });

  describe('rows whose group path ends early (#783)', () => {
    it('renders shorter-path rows under their group and ungrouped rows without a header', async () => {
      const grid = document.createElement('tbw-grid') as GridElement;
      document.body.appendChild(grid);

      const plugin = new GroupingRowsPlugin({
        groupOn: (r: any) => (r.region == null ? null : r.dept ? [r.region, r.dept] : [r.region]),
        defaultExpanded: ['EU', 'EU||Eng'],
      });
      grid.gridConfig = { columns: [{ field: 'name', header: 'Name' }], plugins: [plugin] };
      grid.rows = [
        { id: 1, name: 'eu-eng', region: 'EU', dept: 'Eng' },
        { id: 2, name: 'eu-no-dept', region: 'EU', dept: null },
        { id: 3, name: 'us-eng', region: 'US', dept: 'Eng' },
        { id: 4, name: 'loose', region: null, dept: null },
      ];
      await waitUpgrade(grid);

      const rendered = plugin.getFlattenedRows().map((r) => (r.kind === 'group' ? `G:${r.key}` : `D:${r.row.name}`));
      expect(rendered).toEqual(['D:loose', 'G:EU', 'D:eu-no-dept', 'G:EU||Eng', 'D:eu-eng', 'G:US']);
      expect(grid.textContent).not.toContain('__ungrouped__');
    });
  });
});
