/**
 * @vitest-environment happy-dom
 *
 * Integration tests for GroupingRowsPlugin against a real `<tbw-grid>` element.
 * Covers WAI-ARIA Treegrid role + aria-level/setsize/posinset emission (#264).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BaseGridPlugin } from '../../core/plugin/base-plugin';
import { ServerSidePlugin } from '../server-side';
import { GroupingRowsPlugin } from './grouping-rows-plugin';
import type { GroupDefinition, GroupingRowsConfig } from './types';

import '../../../index';
import type { GridElement } from '../../../public';
import { nextFrame, waitUpgrade } from '../../../../test/helpers';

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

  describe('server values of pre-defined groups (#847)', () => {
    const groups: GroupDefinition[] = [
      { key: 'eng', value: 'Engineering', rowCount: 150, aggregates: { amount: 12345, name: 7, internalId: 9 } },
      { key: 'ops', value: 'Ops', aggregates: { amount: null } },
      { key: 'hr', value: 'HR' },
    ];

    async function setup(config: GroupingRowsConfig, extraPlugins: BaseGridPlugin[] = []) {
      const grid = document.createElement('tbw-grid') as GridElement;
      document.body.appendChild(grid);
      const plugin = new GroupingRowsPlugin(config);
      grid.gridConfig = {
        columns: [
          { field: 'name', header: 'Name' },
          { field: 'amount', header: 'Amount' },
        ],
        plugins: [...extraPlugins, plugin],
      };
      grid.rows = [];
      await waitUpgrade(grid);
      const headers = () =>
        Array.from(grid.querySelectorAll('.group-row'), (row) =>
          Array.from(row.querySelectorAll('.cell'), (cell) => cell.textContent),
        );
      return { grid, plugin, headers };
    }

    it('shows server aggregates and row counts per column, also once some rows are loaded', async () => {
      const { plugin, headers } = await setup({ groups, fullWidth: false, aggregators: { amount: 'sum' } });
      expect(headers()).toEqual([
        ['Engineering (150)', '12345'],
        ['Ops (0)', ''],
        ['HR (0)', '0'],
      ]);

      plugin.setGroupRows('eng', [{ name: 'a', amount: 1 }]);
      plugin.setGroupRows('hr', [{ name: 'b', amount: 5 }]);
      await nextFrame(2);
      expect(headers()).toEqual([
        ['Engineering (150)', '12345'],
        ['Ops (0)', ''],
        ['HR (1)', '5'],
      ]);
    });

    it('needs no aggregator per column, and keeps the group label when the first column has a server value', async () => {
      const { headers } = await setup({ groups, fullWidth: false });
      expect(headers()).toEqual([
        ['Engineering (150)', '12345'],
        ['Ops (0)', ''],
        ['HR (0)', ''],
      ]);
    });

    it('lists server aggregates of grid columns in full-width headers', async () => {
      const { headers } = await setup({ groups, aggregators: { amount: 'sum' } });
      expect(headers()).toEqual([['Engineering(150)Amount: 12345Name: 7'], ['Ops(0)'], ['HR(0)Amount: 0']]);
    });

    it('uses the server value of an aggregator configured for a field without a column', async () => {
      const { headers } = await setup({ groups: [groups[0]], aggregators: { internalId: 'sum' } });
      expect(headers()).toEqual([['Engineering(150)internalId: 9Amount: 12345Name: 7']]);
    });

    it('uses the values of definitions delivered by ServerSide', async () => {
      const serverSide = new ServerSidePlugin({
        dataSource: {
          getRows: async () => ({ rows: groups, totalNodeCount: groups.length }),
          getChildRows: async () => ({ rows: [] }),
        },
      });
      const { headers } = await setup({ fullWidth: false }, [serverSide]);
      await vi.waitFor(() => expect(headers()[0]).toEqual(['Engineering (150)', '12345']));
    });

    it('announces the server row count when a group expands before its rows are loaded', async () => {
      const { grid, plugin } = await setup({ groups });
      plugin.toggle('eng');
      await vi.waitFor(() =>
        expect(grid.querySelector('.tbw-sr-only[aria-live]')?.textContent).toBe('Group Engineering expanded, 150 rows'),
      );
    });
  });
});
