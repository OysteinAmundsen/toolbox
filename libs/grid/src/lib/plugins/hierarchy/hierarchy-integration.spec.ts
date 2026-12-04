/**
 * @vitest-environment happy-dom
 *
 * Composition of TreePlugin + GroupingRowsPlugin through the HierarchyPlugin (#504).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HeaderClickEvent } from '../../core/plugin/types';
import { FilteringPlugin } from '../filtering/filtering-plugin';
import { GroupingRowsPlugin } from '../grouping-rows/grouping-rows-plugin';
import type { GroupingRowsConfig } from '../grouping-rows/types';
import { MultiSortPlugin } from '../multi-sort/multi-sort-plugin';
import { TreePlugin } from '../tree/tree-plugin';
import { HierarchyPlugin } from './hierarchy-plugin';

import '../../../index';
import type { ColumnConfig, GridElement } from '../../../public';
import { nextFrame, waitUpgrade } from '../../../../test/helpers';

/** Delivery plans (tree) whose children are grouped by kind. */
function plans() {
  return [
    {
      id: 'p1',
      name: 'Plan 1',
      children: [
        { id: 'p1-a', name: 'Cargo A', kind: 'Cargo' },
        { id: 'p1-b', name: 'Deal B', kind: 'Deal' },
        { id: 'p1-c', name: 'Cargo C', kind: 'Cargo' },
      ],
    },
    { id: 'p2', name: 'Plan 2', children: [{ id: 'p2-a', name: 'Deal A', kind: 'Deal' }] },
  ];
}

async function setup(
  grouping: GroupingRowsConfig,
  rows: unknown[] = plans(),
  columns: ColumnConfig[] = [{ field: 'name', header: 'Name' }],
  groupingFirst = false,
  extraPlugins: Array<FilteringPlugin | MultiSortPlugin> = [],
) {
  const grid = document.createElement('tbw-grid') as GridElement;
  const tree = new TreePlugin({ defaultExpanded: true });
  const groupingRows = new GroupingRowsPlugin(grouping);
  document.body.appendChild(grid);
  grid.gridConfig = {
    columns,
    plugins: [...(groupingFirst ? [groupingRows, tree] : [tree, groupingRows]), ...extraPlugins],
  };
  grid.rows = rows;
  await waitUpgrade(grid);
  return grid;
}

/** `name` of data rows, `[group value]` of group rows, in render order. */
function labels(grid: GridElement): string[] {
  return (grid.rows as Array<Record<string, unknown>>).map((r) =>
    r.__isGroupRow ? `[${String(r.__groupValue)}]` : String(r.name),
  );
}

describe('hierarchy: Tree + GroupingRows', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('auto-attaches one HierarchyPlugin and warns about no incompatibility', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const grid = await setup({ groupOn: (row, { depth }) => (depth > 0 ? row.kind : null) });

    const names = (grid._pluginManager?.getPlugins() ?? []).map((p) => p.name);
    expect(names.filter((n) => n === 'hierarchy')).toHaveLength(1);
    expect(names.indexOf('hierarchy')).toBeLessThan(names.indexOf('tree'));
    expect(grid.getPluginByName('hierarchy')).toBeInstanceOf(HierarchyPlugin);
    expect(warn.mock.calls.flat().join(' ')).not.toMatch(/incompatible/i);
  });

  it('groups the children of each tree node, leaving the root level ungrouped', async () => {
    const grid = await setup({
      groupOn: (row, { depth }) => (depth > 0 ? row.kind : null),
      defaultExpanded: true,
    });

    expect(labels(grid)).toEqual([
      'Plan 1',
      '[Cargo]',
      'Cargo A',
      'Cargo C',
      '[Deal]',
      'Deal B',
      'Plan 2',
      '[Deal]',
      'Deal A',
    ]);
  });

  it('passes the tree parent and depth to groupOn and keys nested groups per parent', async () => {
    const calls: Array<[string | null, number]> = [];
    const grid = await setup({
      groupOn: (row, { parent, depth }) => {
        calls.push([parent?.id ?? null, depth]);
        return depth > 0 ? row.kind : null;
      },
      defaultExpanded: true,
    });

    expect(calls).toContainEqual([null, 0]);
    expect(calls).toContainEqual(['p1', 1]);
    expect(calls).toContainEqual(['p2', 1]);
    const groupKeys = (grid.rows as Array<Record<string, unknown>>)
      .filter((r) => r.__isGroupRow)
      .map((r) => r.__groupKey);
    expect(groupKeys).toEqual(['p1::Cargo', 'p1::Deal', 'p2::Deal']);
  });

  it('announces structural depth through aria-level on tree, group and grouped rows', async () => {
    const grid = await setup({
      groupOn: (row, { depth }) => (depth > 0 ? row.kind : null),
      defaultExpanded: true,
    });

    const levels = Array.from(grid.querySelectorAll('.rows .data-grid-row')).map((el) => el.getAttribute('aria-level'));
    // Plan 1, [Cargo], Cargo A, Cargo C, [Deal], Deal B, Plan 2, [Deal], Deal A
    expect(levels).toEqual(['1', '2', '3', '3', '2', '3', '1', '2', '3']);
    expect(grid.querySelector('.rows-body')?.getAttribute('role')).toBe('treegrid');

    const tree = grid.getPluginByName('tree');
    // Tree indents grouped children by their structural depth.
    expect(tree?.getRowMeta(grid.rows[2] as Record<string, unknown>)?.depth).toBe(2);
  });

  it('collapses a nested group without touching the tree expansion', async () => {
    const grid = await setup({
      groupOn: (row, { depth }) => (depth > 0 ? row.kind : null),
      defaultExpanded: true,
    });

    grid.getPluginByName('groupingRows')?.toggle('p1::Cargo');
    await nextFrame();

    expect(labels(grid)).toEqual(['Plan 1', '[Cargo]', '[Deal]', 'Deal B', 'Plan 2', '[Deal]', 'Deal A']);
    expect(grid.getPluginByName('tree')?.isExpanded('p1')).toBe(true);
  });

  it('applies setGroupOn(fn, true) to nested groups seen in an earlier grouping', async () => {
    const byKind = (row: Record<string, unknown>, { depth }: { depth: number }) => (depth > 0 ? row.kind : null);
    const grid = await setup({ groupOn: byKind, defaultExpanded: true });
    const grouping = grid.getPluginByName('groupingRows');
    const expanded = labels(grid);

    grouping?.setGroupOn(() => null, true);
    await nextFrame();
    grouping?.setGroupOn(byKind, true);
    await nextFrame();

    expect(labels(grid)).toEqual(expanded);
  });

  it('applies accordion only at the depths the predicate selects', async () => {
    const grid = await setup({
      groupOn: (row, { depth }) => (depth > 0 ? row.kind : null),
      accordion: (depth) => depth === 1,
    });
    const grouping = grid.getPluginByName('groupingRows');

    grouping?.toggle('p1::Cargo');
    await nextFrame();
    grouping?.toggle('p1::Deal');
    await nextFrame();

    expect(grouping?.getExpandedGroups()).toEqual(['p1::Deal']);
  });

  it('keeps standalone Tree output unchanged when grouping is inactive', async () => {
    const grid = await setup({ groupOn: () => null });

    expect(labels(grid)).toEqual(['Plan 1', 'Cargo A', 'Deal B', 'Cargo C', 'Plan 2', 'Deal A']);
    expect(grid.getPluginByName('groupingRows')?.isGroupingActive()).toBe(false);
  });

  it('maps viewport rows to tree roots across interleaved group headers', async () => {
    const grid = await setup({ groupOn: (row, { depth }) => (depth > 0 ? row.kind : null), defaultExpanded: true });
    // Plan 1, [Cargo], Cargo A, Cargo C, [Deal], Deal B, Plan 2, [Deal], Deal A
    const map = (viewportStart: number, viewportEnd: number) =>
      grid
        .getPluginByName('tree')
        ?.handleQuery({ type: 'datasource:viewport-mapping', context: { viewportStart, viewportEnd } });

    expect(map(4, 5)).toEqual({ startNode: 0, endNode: 1, totalLoadedNodes: 2 });
    expect(map(4, 7)).toEqual({ startNode: 0, endNode: 2, totalLoadedNodes: 2 });
  });

  it('sorts nested groups from a header click when only child levels are grouped', async () => {
    const grid = await setup(
      { groupOn: (row, { depth }) => (depth > 0 ? row.kind : null), defaultExpanded: true },
      plans(),
      [
        { field: 'name', header: 'Name' },
        { field: 'kind', header: 'Kind', sortable: true },
      ],
    );
    const grouping = grid.getPluginByName('groupingRows');
    expect(grouping?.handleQuery({ type: 'grouping:get-grouped-fields', context: null })).toEqual(['kind']);

    const column = { field: 'kind', sortable: true };
    expect(grouping?.onHeaderClick({ field: 'kind', column } as HeaderClickEvent)).toBe(true);
    await nextFrame();

    expect(labels(grid).slice(0, 6)).toEqual(['Plan 1', '[Deal]', 'Deal B', '[Cargo]', 'Cargo A', 'Cargo C']);
  });

  it.each([
    { order: 'Tree first', groupingFirst: false },
    { order: 'GroupingRows first', groupingFirst: true },
  ])(
    'applies descending grouped sort to earlier child lists with ambiguous fields ($order)',
    async ({ groupingFirst }) => {
      const rows = [
        {
          id: 'p1',
          name: 'Plan 1',
          children: [
            { id: 'Alpha', name: 'Plan 1 Alpha', kind: 'Alpha' },
            { id: 'Beta', name: 'Plan 1 Beta', kind: 'Beta' },
          ],
        },
        {
          id: 'p2',
          name: 'Plan 2',
          children: [
            { id: 'id-charlie', name: 'Plan 2 Charlie', kind: 'Charlie' },
            { id: 'id-delta', name: 'Plan 2 Delta', kind: 'Delta' },
          ],
        },
      ];
      const grid = await setup(
        { groupOn: (row, { depth }) => (depth > 0 ? row.kind : null), defaultExpanded: true },
        rows,
        [
          { field: 'name', header: 'Name' },
          { field: 'id', header: 'ID', sortable: true },
          { field: 'kind', header: 'Kind', sortable: true },
        ],
        groupingFirst,
      );
      const grouping = grid.getPluginByName('groupingRows');

      expect(grouping?.handleQuery({ type: 'grouping:get-grouped-fields', context: null })).toEqual(['kind']);
      expect(
        grouping?.onHeaderClick({ field: 'kind', column: { field: 'kind', sortable: true } } as HeaderClickEvent),
      ).toBe(true);
      await nextFrame();

      expect(labels(grid)).toEqual([
        'Plan 1',
        '[Beta]',
        'Plan 1 Beta',
        '[Alpha]',
        'Plan 1 Alpha',
        'Plan 2',
        '[Delta]',
        'Plan 2 Delta',
        '[Charlie]',
        'Plan 2 Charlie',
      ]);
    },
  );

  it.each([
    { order: 'Tree first', groupingFirst: false },
    { order: 'GroupingRows first', groupingFirst: true },
  ])('applies restored MultiSort direction to earlier ambiguous child lists ($order)', async ({ groupingFirst }) => {
    const multiSort = new MultiSortPlugin();
    const rows = [
      {
        id: 'p1',
        name: 'Plan 1',
        children: [
          { id: 'Alpha', name: 'Plan 1 Alpha', kind: 'Alpha' },
          { id: 'Beta', name: 'Plan 1 Beta', kind: 'Beta' },
        ],
      },
      {
        id: 'p2',
        name: 'Plan 2',
        children: [
          { id: 'id-charlie', name: 'Plan 2 Charlie', kind: 'Charlie' },
          { id: 'id-delta', name: 'Plan 2 Delta', kind: 'Delta' },
        ],
      },
    ];
    const grid = await setup(
      { groupOn: (row, { depth }) => (depth > 0 ? row.kind : null), defaultExpanded: true },
      rows,
      [
        { field: 'name', header: 'Name' },
        { field: 'id', header: 'ID', sortable: true },
        { field: 'kind', header: 'Kind', sortable: true },
      ],
      groupingFirst,
      [multiSort],
    );

    multiSort.setSortModel([{ field: 'kind', direction: 'desc' }]);
    await nextFrame();

    expect(labels(grid)).toEqual([
      'Plan 1',
      '[Beta]',
      'Plan 1 Beta',
      '[Alpha]',
      'Plan 1 Alpha',
      'Plan 2',
      '[Delta]',
      'Plan 2 Delta',
      '[Charlie]',
      'Plan 2 Charlie',
    ]);
  });

  it('fills a missing grouped depth sort after filtering leaves only one inferred field', async () => {
    const filtering = new FilteringPlugin();
    const multiSort = new MultiSortPlugin();
    const rows = [
      { id: 'id-1', region: 'North', dept: 'Alpha', cohort: 'all', name: 'North Alpha', children: [{ id: 'child-1' }] },
      { id: 'id-2', region: 'North', dept: 'Zulu', cohort: 'all', name: 'North Zulu', children: [{ id: 'child-2' }] },
      { id: 'id-3', region: 'South', dept: 'Beta', cohort: 'all', name: 'South Beta', children: [{ id: 'child-3' }] },
      {
        id: 'North',
        region: 'North',
        dept: 'Alpha',
        cohort: 'filtered',
        name: 'North Alpha filtered',
        children: [{ id: 'child-4' }],
      },
      {
        id: 'North',
        region: 'North',
        dept: 'Zulu',
        cohort: 'filtered',
        name: 'North Zulu filtered',
        children: [{ id: 'child-5' }],
      },
    ];
    const grid = await setup(
      { groupOn: (row, { depth }) => (depth === 0 ? [row.region, row.dept] : null), defaultExpanded: true },
      rows,
      [
        { field: 'name', header: 'Name' },
        { field: 'id', header: 'ID', sortable: true },
        { field: 'region', header: 'Region', sortable: true },
        { field: 'dept', header: 'Department', sortable: true },
        { field: 'cohort', header: 'Cohort' },
      ],
      false,
      [multiSort, filtering],
    );
    const grouping = grid.getPluginByName('groupingRows');

    expect(
      grouping?.onHeaderClick({ field: 'region', column: { field: 'region', sortable: true } } as HeaderClickEvent),
    ).toBe(true);
    multiSort.setSortModel([{ field: 'dept', direction: 'desc' }]);
    await nextFrame();

    filtering.setFilter('cohort', { type: 'text', operator: 'equals', value: 'filtered' });
    await nextFrame();

    expect(labels(grid).filter((label) => label.startsWith('['))).toEqual(['[North]', '[Zulu]', '[Alpha]']);
  });

  it('does not infer sort fields from tree children hidden by collapsed groups', async () => {
    const multiSort = new MultiSortPlugin();
    const groupOn = vi.fn((row, { depth }) => (depth === 0 ? row.region : row.kind));
    const rows = [
      { id: 'North', region: 'North', name: 'North 1', children: [{ id: 'a', kind: 'Alpha', name: 'Alpha' }] },
      { id: 'North', region: 'North', name: 'North 2', children: [{ id: 'b', kind: 'Beta', name: 'Beta' }] },
    ];
    await setup(
      { groupOn, defaultExpanded: false },
      rows,
      [
        { field: 'name', header: 'Name' },
        { field: 'id', header: 'ID', sortable: true },
        { field: 'region', header: 'Region', sortable: true },
        { field: 'kind', header: 'Kind', sortable: true },
      ],
      false,
      [multiSort],
    );

    multiSort.setSortModel([{ field: 'kind', direction: 'desc' }]);
    await nextFrame();

    expect(groupOn.mock.calls.some(([, context]) => context.depth > 0)).toBe(false);
  });

  it('does not apply one parent’s grouped field sort to another parent’s groups', async () => {
    const multiSort = new MultiSortPlugin();
    const rows = [
      {
        id: 'p1',
        name: 'Plan 1',
        children: [
          { id: 'Alpha', name: 'Plan 1 Alpha', kind: 'Alpha', status: 'Open' },
          { id: 'Beta', name: 'Plan 1 Beta', kind: 'Beta', status: 'Closed' },
        ],
      },
      {
        id: 'p2',
        name: 'Plan 2',
        children: [
          { id: 'id-alpha', name: 'Plan 2 Alpha', kind: 'Alpha', status: 'Alpha' },
          { id: 'id-zulu', name: 'Plan 2 Zulu', kind: 'Zulu', status: 'Zulu' },
        ],
      },
    ];
    const grid = await setup(
      {
        groupOn: (row, { depth, parent }) => (depth > 0 ? (parent?.id === 'p1' ? row.kind : row.status) : null),
        defaultExpanded: true,
      },
      rows,
      [
        { field: 'name', header: 'Name' },
        { field: 'id', header: 'ID', sortable: true },
        { field: 'kind', header: 'Kind', sortable: true },
        { field: 'status', header: 'Status', sortable: true },
      ],
      false,
      [multiSort],
    );

    multiSort.setSortModel([{ field: 'status', direction: 'desc' }]);
    await nextFrame();

    expect(labels(grid).filter((label) => label.startsWith('['))).toEqual(['[Alpha]', '[Beta]', '[Zulu]', '[Alpha]']);
  });

  it('applies restored MultiSort direction to ambiguous grandchild lists', async () => {
    const multiSort = new MultiSortPlugin();
    const rows = [
      {
        id: 'p1',
        name: 'Plan 1',
        children: [
          {
            id: 's1',
            name: 'Section 1',
            children: [
              { id: 'Alpha', name: 'Plan 1 Alpha', kind: 'Alpha' },
              { id: 'Beta', name: 'Plan 1 Beta', kind: 'Beta' },
            ],
          },
        ],
      },
      {
        id: 'p2',
        name: 'Plan 2',
        children: [
          {
            id: 's2',
            name: 'Section 2',
            children: [
              { id: 'id-charlie', name: 'Plan 2 Charlie', kind: 'Charlie' },
              { id: 'id-delta', name: 'Plan 2 Delta', kind: 'Delta' },
            ],
          },
        ],
      },
    ];
    const grid = await setup(
      { groupOn: (row, { depth }) => (depth > 1 ? row.kind : null), defaultExpanded: true },
      rows,
      [
        { field: 'name', header: 'Name' },
        { field: 'id', header: 'ID', sortable: true },
        { field: 'kind', header: 'Kind', sortable: true },
      ],
      false,
      [multiSort],
    );

    multiSort.setSortModel([{ field: 'kind', direction: 'desc' }]);
    await nextFrame();

    expect(labels(grid)).toEqual([
      'Plan 1',
      'Section 1',
      '[Beta]',
      'Plan 1 Beta',
      '[Alpha]',
      'Plan 1 Alpha',
      'Plan 2',
      'Section 2',
      '[Delta]',
      'Plan 2 Delta',
      '[Charlie]',
      'Plan 2 Charlie',
    ]);
  });
});

describe('hierarchy: ARIA when nothing is hierarchical', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  const items = () => [
    { id: 1, name: 'A', kind: 'Cargo' },
    { id: 2, name: 'B', kind: 'Deal' },
  ];

  async function groupingGrid(groupOn: GroupingRowsConfig['groupOn']) {
    const grid = document.createElement('tbw-grid') as GridElement;
    document.body.appendChild(grid);
    grid.gridConfig = {
      columns: [{ field: 'name', header: 'Name' }],
      plugins: [new GroupingRowsPlugin({ groupOn, defaultExpanded: true })],
    };
    grid.rows = items();
    await waitUpgrade(grid);
    return grid;
  }

  const rowEls = (grid: GridElement) => Array.from(grid.querySelectorAll('.rows .data-grid-row'));
  const hasPosition = (el: Element) =>
    el.hasAttribute('aria-level') || el.hasAttribute('aria-setsize') || el.hasAttribute('aria-posinset');

  it('announces a flat grid when groupOn groups no row', async () => {
    const grid = await groupingGrid(() => null);

    expect(grid.querySelector('.rows-body')?.getAttribute('role')).toBe('grid');
    expect(rowEls(grid).some(hasPosition)).toBe(false);
    expect(grid.getPluginByName('hierarchy')?.getRowMeta(grid.rows[0])).toBeUndefined();
  });

  it('clears pooled row positions when grouping turns off', async () => {
    const grid = await groupingGrid((row) => row.kind);
    expect(rowEls(grid).every(hasPosition)).toBe(true);

    grid.getPluginByName('groupingRows')?.setGroupOn(() => null);
    await nextFrame();
    await nextFrame();

    expect(rowEls(grid).length).toBeGreaterThan(0);
    expect(rowEls(grid).some(hasPosition)).toBe(false);
    expect(grid.querySelector('.rows-body')?.getAttribute('role')).toBe('grid');
  });
});
