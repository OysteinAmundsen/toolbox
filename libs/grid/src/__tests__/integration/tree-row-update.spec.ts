/**
 * Integration tests: row-mutation APIs (`updateRow`, `updateRows`,
 * EditingPlugin commits) + TreePlugin.
 *
 * Regression guard for the bug where TreePlugin's `processRows` spread/cloned
 * every row to attach decoration fields (`__treeKey`, `__treeDepth`, ...). That
 * made `_rows[i] !== sourceRows[i]`, so `updateRow(s)` mutations were applied
 * to the clone and lost the next time `processRows` produced fresh clones
 * (e.g. after a filter / sort).
 *
 * INVARIANT being asserted: TreePlugin's output rows must be `===` the user's
 * source row references, so mutations made via `updateRow(s)` survive any
 * subsequent ROWS-phase rebuild.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import '../../index';
import type { GridConfig } from '../../lib/core/types';
import '../../lib/features/editing';
import '../../lib/features/filtering';
import '../../lib/features/server-side';
import '../../lib/features/selection';
import '../../lib/features/tree';
import '../../lib/features/undo-redo';
import { EditingPlugin } from '../../lib/plugins/editing/editing-plugin';
import { SelectionPlugin } from '../../lib/plugins/selection';
import { TreePlugin } from '../../lib/plugins/tree/tree-plugin';
import { nextFrame } from '../../../test/helpers';

interface TreeTestRow {
  id: string;
  name: string;
  status: string;
  details?: { note: string };
  children?: TreeTestRow[];
  subItems?: TreeTestRow[];
}

async function createGrid<T>(rows: T[], config?: Partial<GridConfig<T>>) {
  const grid = document.createElement('tbw-grid') as any;
  if (config) grid.gridConfig = config;
  grid.rows = rows;
  document.body.appendChild(grid);
  await grid.ready();
  return grid;
}

describe('updateRows + TreePlugin', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('preserves source row identity through processRows', async () => {
    const child = { id: 'c1', name: 'Child', status: 'active' };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const rows: TreeTestRow[] = [parent];

    const grid = await createGrid(rows, {
      features: { tree: { defaultExpanded: true } } as any,
      columns: [{ field: 'name' }, { field: 'status' }],
    });

    // _rows must hold the user's source object refs, not clones.
    expect(grid._rows[0]).toBe(parent);
    expect(grid._rows[1]).toBe(child);
  });

  it('updateRow mutation survives subsequent ROWS-phase rebuild (filter)', async () => {
    const child = { id: 'c1', name: 'Child', status: 'active' };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const rows: TreeTestRow[] = [parent];

    const grid = await createGrid(rows, {
      features: {
        tree: { defaultExpanded: true },
        filtering: true,
      } as any,
      columns: [{ field: 'name' }, { field: 'status' }],
    });

    grid.updateRow('p1', { status: 'shipped' });

    // Mutation lands on the source object, not a clone.
    expect(parent.status).toBe('shipped');
    expect(grid._rows[0]).toBe(parent);
    expect((grid._rows[0] as TreeTestRow).status).toBe('shipped');

    // Trigger a ROWS-phase rebuild via filter (anything that goes through
    // processRows again would have produced fresh clones in the old impl).
    const filteringPlugin = grid.getPluginByName?.('filtering') ?? grid.getPluginByName?.('FilteringPlugin');
    if (filteringPlugin && typeof filteringPlugin.setFilter === 'function') {
      filteringPlugin.setFilter('name', { value: 'P' });
    } else {
      // Fallback: reassign rows to force a rebuild
      grid.rows = [...rows];
    }
    // `grid.ready()` resolves once after the initial render, so it does NOT
    // await the post-filter rebuild. Wait for an animation frame so the
    // scheduler can flush the ROWS-phase pass triggered above.
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

    // Mutation survives the rebuild.
    expect((grid._rows[0] as TreeTestRow).status).toBe('shipped');
    expect(grid._rows[0]).toBe(parent);
  });

  it('cell-change event carries the source row reference', async () => {
    const child = { id: 'c1', name: 'Child', status: 'active' };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const rows: TreeTestRow[] = [parent];

    const grid = await createGrid(rows, {
      features: { tree: { defaultExpanded: true } } as any,
      columns: [{ field: 'name' }, { field: 'status' }],
    });

    const events: any[] = [];
    grid.on('cell-change', (detail: any) => events.push(detail));

    grid.updateRow('c1', { status: 'shipped' });

    expect(events).toHaveLength(1);
    // The row carried in cell-change must be the source row, not a clone.
    expect(events[0].row).toBe(child);
    expect(child.status).toBe('shipped');
  });

  it('updateRows on multiple tree rows mutates source objects', async () => {
    const c1 = { id: 'c1', name: 'A', status: 'active' };
    const c2 = { id: 'c2', name: 'B', status: 'active' };
    const p1: TreeTestRow = { id: 'p1', name: 'P1', status: 'active', children: [c1] };
    const p2: TreeTestRow = { id: 'p2', name: 'P2', status: 'active', children: [c2] };
    const rows: TreeTestRow[] = [p1, p2];

    const grid = await createGrid(rows, {
      features: { tree: { defaultExpanded: true } } as any,
      columns: [{ field: 'name' }, { field: 'status' }],
    });

    grid.updateRows([
      { id: 'p1', changes: { status: 'shipped' } },
      { id: 'c2', changes: { status: 'shipped' } },
    ]);

    expect(p1.status).toBe('shipped');
    expect(c2.status).toBe('shipped');
    expect(c1.status).toBe('active'); // untouched
    expect(p2.status).toBe('active'); // untouched

    // Identity invariant after the update.
    expect(grid._rows[0]).toBe(p1);
    expect(grid._rows[1]).toBe(c1);
    expect(grid._rows[2]).toBe(p2);
    expect(grid._rows[3]).toBe(c2);
  });

  it('getRow resolves a descendant while its parent is collapsed', async () => {
    const child = { id: 'c1', name: 'Child', status: 'active' };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const grid = await createGrid([parent], {
      getRowId: (row) => row.id,
      features: { tree: { defaultExpanded: false }, editing: true } as any,
      columns: [{ field: 'name' }, { field: 'status' }],
    });

    expect(grid._rows).toHaveLength(1);
    expect(grid.getRow('c1')).toBe(child);
  });

  it('getRow resolves descendants below collapsed parents without IDs', async () => {
    const child = { id: 'c1', name: 'Child', status: 'active' };
    const parent = { name: 'Parent', status: 'active', children: [child] };
    const grid = await createGrid([parent], {
      features: { tree: { defaultExpanded: false } } as any,
      columns: [{ field: 'name' }, { field: 'status' }],
    });

    expect(grid._rows).toHaveLength(1);
    expect(grid.getRow('c1')).toBe(child);
  });

  it('updateRow updates a descendant while its parent is collapsed', async () => {
    const child = { id: 'c1', name: 'Child', status: 'active' };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const grid = await createGrid([parent], {
      getRowId: (row) => row.id,
      features: { tree: { defaultExpanded: false }, editing: true } as any,
      columns: [{ field: 'name' }, { field: 'status' }],
    });

    expect(grid._rows).toHaveLength(1);
    grid.updateRow('c1', { name: 'Updated' });

    expect(child.name).toBe('Updated');
  });

  it('updates the retained child when its collapsed parent is replaced during an edit', async () => {
    const child = { id: 'c1', name: 'Original Child', status: 'active' };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const grid = await createGrid([parent], {
      getRowId: (row) => row.id,
      features: { tree: { defaultExpanded: false }, editing: { mode: 'row' } } as any,
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');

    editing.beginBulkEdit(0);
    await vi.waitFor(() => expect(grid._activeEditRows).toBe(0));

    const replacementChild = { id: 'c1', name: 'Replacement Child', status: 'active' };
    grid.rows = [{ id: 'p1', name: 'Parent', status: 'active', children: [replacementChild] }];
    await nextFrame(2);

    expect(grid.getRow('c1')).toBe(child);
    grid.updateRow('c1', { name: 'Updated' });

    expect(child.name).toBe('Updated');
    expect(replacementChild.name).toBe('Replacement Child');
  });

  it.each(['tree-first', 'editing-first'] as const)(
    'uses the retained child in bulk dirty operations after its parent is replaced (%s)',
    async (order) => {
      const child = { id: 'c1', name: 'Alpha', status: 'active' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
      const tree = new TreePlugin({ defaultExpanded: false });
      const editingPlugin = new EditingPlugin({ mode: 'row', dirtyTracking: true });
      const plugins = order === 'tree-first' ? [tree, editingPlugin] : [editingPlugin, tree];
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins,
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      editing.beginBulkEdit(0);
      await vi.waitFor(() => expect(grid._activeEditRows).toBe(0));

      const replacementChild = { id: 'c1', name: 'Replacement Child', status: 'active' };
      grid.rows = [{ id: 'p1', name: 'Parent', status: 'active', children: [replacementChild] }];
      await nextFrame(2);

      expect(grid.getRow('c1')).toBe(child);
      grid.updateRow('c1', { name: 'Beta' });

      const dirtyChild = editing.getDirtyRows().find((entry: { id: string }) => entry.id === 'c1');
      expect(dirtyChild?.current).toBe(child);
      expect(dirtyChild?.current.name).toBe('Beta');

      editing.markAllPristine();

      expect(editing.getOriginalRow('c1')?.name).toBe('Beta');
      expect(replacementChild.name).toBe('Replacement Child');
    },
  );

  function countBaselineRootTraversals(grid: any, minRoots: number): () => number {
    const originalQuery = grid.query.bind(grid);
    let traversals = 0;
    vi.spyOn(grid, 'query').mockImplementation((type, context) => {
      const roots = (context as { roots?: unknown[] } | undefined)?.roots;
      if (type === 'rows:resolve-source-rows' && (roots?.length ?? 0) >= minRoots) traversals++;
      return originalQuery(type, context);
    });
    return () => traversals;
  }

  it('keeps Map and Set self-references on a cyclic row across save, sync, and revert', async () => {
    const row = { id: 'r1', name: 'Alpha', status: 'active' } as TreeTestRow & {
      byKey?: Map<string, unknown>;
      members?: Set<unknown>;
    };
    row.byKey = new Map<string, unknown>([['self', row]]);
    row.members = new Set<unknown>([row]);
    const grid = await createGrid([row], {
      getRowId: (current) => current.id,
      plugins: [new EditingPlugin({ dirtyTracking: true })],
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');

    editing.markAsPristine('r1');
    grid.updateRow('r1', { name: 'Beta' }, 'sync');
    expect(editing.isDirty('r1')).toBe(false);

    row.name = 'Gamma';
    editing.revertRow('r1');
    expect(row.name).toBe('Beta');
    expect(row.byKey?.get('self')).toBe(row);
    expect(row.members?.has(row)).toBe(true);
  });

  it.each(['tree-first', 'editing-first'] as const)(
    'keeps a nested cyclic child reference on its reused baseline after accepting its parent (%s)',
    async (registrationOrder) => {
      const child = { id: 'c1', name: 'Alpha', status: 'active' } as TreeTestRow & { self?: unknown };
      child.self = child;
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
      const grid = await createGrid([parent], {
        getRowId: (current) => current.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      editing.markAsPristine('p1');
      grid.updateRow('c1', { name: 'Beta' }, 'sync');

      expect(editing.isDirty('c1')).toBe(false);
      expect(editing.isDirty('p1')).toBe(false);
    },
  );

  it.each([
    ['tree-first', null],
    ['editing-first', null],
    ['tree-first', undefined],
    ['editing-first', undefined],
  ] as const)(
    'syncs a %s child slot replacement with %s without throwing mid-batch',
    async (registrationOrder, removed) => {
      const child = { id: 'c1', name: 'Alpha', status: 'active' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      expect(() =>
        grid.updateRows(
          [
            { id: 'p1', changes: { 'children.0': removed } },
            { id: 'p1', changes: { status: 'inactive' } },
          ],
          'sync',
        ),
      ).not.toThrow();

      expect(parent.children?.[0]).toBe(removed);
      expect(parent.status).toBe('inactive');
      expect(editing.isDirty('p1')).toBe(false);
      expect(editing.getOriginalRow('p1')?.children?.[0]).toBe(removed);
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'skips pristine descendants once when only the root of a deep chain changes (%s)',
    async (registrationOrder) => {
      let reads = 0;
      const node = (id: string, children?: TreeTestRow[]): TreeTestRow => {
        const row = { id } as TreeTestRow;
        Object.defineProperty(row, 'name', {
          enumerable: true,
          get: () => {
            reads++;
            return 'Same';
          },
        });
        row.status = 'active';
        if (children) row.children = children;
        return row;
      };
      let row = node('r200');
      for (let index = 199; index >= 0; index--) row = node(`r${index}`, [row]);
      const grid = await createGrid([row], {
        getRowId: (treeRow) => treeRow.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      expect(editing.hasBaseline('r200')).toBe(true);

      row.status = 'inactive';
      reads = 0;

      expect(editing.dirtyRowIds).toEqual(['r0']);
      expect(editing.getDirtyRows().map((entry: { id: string }) => entry.id)).toEqual(['r0']);
      expect(reads).toBeLessThan(201 * 10);
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'reports a dirty grandchild whose baseline comes from a retained subtree (%s)',
    async (registrationOrder) => {
      const grandchild = { id: 'g1', name: 'Alpha', status: 'active' };
      const child: TreeTestRow = { id: 'c1', name: 'Child', status: 'active', children: [grandchild] };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
      const tree = new TreePlugin({ defaultExpanded: true });
      const editingPlugin = new EditingPlugin({ mode: 'row', dirtyTracking: true });
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: registrationOrder === 'tree-first' ? [tree, editingPlugin] : [editingPlugin, tree],
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      editing.beginBulkEdit(1);
      await vi.waitFor(() => expect(grid._activeEditRows).toBe(1));
      grid.rows = [{ ...parent, children: [{ ...child, children: [{ ...grandchild }] }] }];
      await nextFrame(2);
      grandchild.name = 'Beta';
      editing.markAsPristine('p1');
      editing.cancelActiveRowEdit();
      // A later rebuild shows the source copies; g1's baseline still comes from the retained subtree.
      grid.rows = [...grid.sourceRows];
      await nextFrame(2);

      expect(editing.isDirty('g1')).toBe(true);
      expect(editing.dirtyRowIds).toContain('g1');
      expect(editing.getDirtyRows().map((entry: { id: string }) => entry.id)).toContain('g1');
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'treats a non-canonical array index in a synced path as a plain key (%s)',
    async (registrationOrder) => {
      const child = { id: 'c1', name: 'Alpha', status: 'active' };
      const children = [child] as TreeTestRow[] & Record<string, unknown>;
      children['00'] = { name: 'meta' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      grid.updateRow('p1', { 'children.00.name': 'changed' }, 'sync');

      expect(child.name).toBe('Alpha');
      expect(editing.getOriginalRow('c1')?.name).toBe('Alpha');
      expect(editing.isDirty('c1')).toBe(false);
    },
  );

  it.each([
    ['tree-first', 'markAsPristine'],
    ['editing-first', 'markAsPristine'],
    ['tree-first', 'capture'],
    ['editing-first', 'capture'],
  ] as const)(
    'stays linear after leaf-first baselining under an ID-less root (%s, %s)',
    async (registrationOrder, baselining) => {
      let reads = 0;
      const node = (id: string, children?: TreeTestRow[]): TreeTestRow => {
        const row = { id } as TreeTestRow;
        Object.defineProperty(row, 'name', {
          enumerable: true,
          get: () => {
            reads++;
            return 'Same';
          },
        });
        row.status = 'active';
        if (children) row.children = children;
        return row;
      };
      let top = node('r200');
      for (let index = 199; index >= 1; index--) top = node(`r${index}`, [top]);
      const grid = await createGrid([{ name: 'Group', status: 'active', children: [top] }], {
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      if (baselining === 'markAsPristine') {
        for (let index = 200; index >= 1; index--) editing.markAsPristine(`r${index}`);
      } else {
        // Non-column writes capture each baseline lazily, leaf first; then accept once at the top.
        for (let index = 200; index >= 1; index--) grid.updateRow(`r${index}`, { tag: 'x' } as never);
        editing.markAsPristine('r1');
      }

      top.status = 'inactive';
      reads = 0;

      expect(editing.dirtyRowIds).toEqual(['r1']);
      expect(reads).toBeLessThan(200 * 10);
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'does not clone the owner subtree when syncing a small object field (%s)',
    async (registrationOrder) => {
      let reads = 0;
      const children = Array.from({ length: 200 }, (_, index) => {
        const child = { id: `c${index}`, status: 'active' } as TreeTestRow;
        Object.defineProperty(child, 'name', {
          enumerable: true,
          get: () => {
            reads++;
            return 'Same';
          },
        });
        return child;
      });
      const parent = { id: 'p1', name: 'Parent', status: 'active', details: { note: 'old' }, children };
      const grid = await createGrid([parent], {
        getRowId: (current: { id: string }) => current.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      reads = 0;
      for (let index = 0; index < 5; index++) grid.updateRow('p1', { details: { note: `n${index}` } }, 'sync');

      // Each sync still re-checks the row's dirty state once (200 reads); no clone of the subtree.
      expect(reads).toBeLessThanOrEqual(5 * 200);
      expect(editing.getOriginalRow('p1')?.details).toEqual({ note: 'n4' });
    },
  );

  it('does not walk binary views when rewriting or reverting a row', async () => {
    const row = { id: 'r1', name: 'Alpha', status: 'active', bytes: new Uint8Array(4096) } as TreeTestRow & {
      bytes: Uint8Array;
    };
    const grid = await createGrid([row], {
      getRowId: (current) => current.id,
      plugins: [new EditingPlugin({ dirtyTracking: true })],
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');
    const keys = vi.spyOn(Object, 'keys');

    try {
      editing.markAsPristine('r1');
      row.name = 'Beta';
      editing.revertRow('r1');
      expect(keys.mock.calls.some(([target]) => ArrayBuffer.isView(target))).toBe(false);
    } finally {
      keys.mockRestore();
    }
    expect(row.name).toBe('Alpha');
    expect(row.bytes).toHaveLength(4096);
  });

  it('keeps synced references to the owning row on its baseline', async () => {
    const row = { id: 'r1', name: 'Alpha', status: 'active' } as TreeTestRow & { self?: unknown; meta?: unknown };
    const grid = await createGrid([row], {
      getRowId: (current) => current.id,
      plugins: [new EditingPlugin({ dirtyTracking: true })],
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');

    grid.updateRow('r1', { self: row, meta: { owner: row } }, 'sync');
    grid.updateRow('r1', { name: 'Beta' }, 'sync');

    expect(editing.isDirty('r1')).toBe(false);

    // The owner check walks the LIVE value: it must not rebuild its Maps or Sets.
    const lookup = new Map([['k', 'v']]);
    const members = new Set(['m']);
    grid.updateRow('r1', { lookup, members } as never, 'sync');
    expect(lookup.get('k')).toBe('v');
    expect(members.has('m')).toBe(true);
    expect(editing.isDirty('r1')).toBe(false);
  });

  it('keeps a cyclic row self-reference on its baseline across save, sync, and revert', async () => {
    const row = { id: 'r1', name: 'Alpha', status: 'active' } as TreeTestRow & { self?: unknown };
    row.self = row;
    const grid = await createGrid([row], {
      getRowId: (current) => current.id,
      plugins: [new EditingPlugin({ dirtyTracking: true })],
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');

    editing.markAsPristine('r1');
    grid.updateRow('r1', { name: 'Beta' }, 'sync');
    expect(editing.isDirty('r1')).toBe(false);
    editing.markAllPristine();
    grid.updateRow('r1', { name: 'Gamma' }, 'sync');
    expect(editing.isDirty('r1')).toBe(false);

    row.name = 'Delta';
    editing.revertRow('r1');
    expect(row.name).toBe('Gamma');
    expect(row.self).toBe(row);
  });

  it('does not traverse baseline roots for flat-grid syncs', async () => {
    const count = 24;
    const rows = Array.from({ length: count }, (_, index) => ({
      id: `r${index}`,
      name: 'Alpha',
      status: 'active',
    }));
    const grid = await createGrid(rows, {
      getRowId: (row) => row.id,
      plugins: [new EditingPlugin({ dirtyTracking: true })],
      columns: [{ field: 'name' }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');
    const traversals = countBaselineRootTraversals(grid, count);

    grid.updateRows(
      rows.map((row) => ({ id: row.id, changes: { name: 'Beta' } })),
      'sync',
    );
    for (const row of rows) editing.markAsPristine(row.id);

    expect(traversals()).toBe(0);
    expect(editing.getOriginalRow('r0')?.name).toBe('Beta');
  });

  it.each(['tree-first', 'editing-first'] as const)(
    'does not rebuild the Tree baseline index for scalar, non-row dotted, or non-row array syncs (%s)',
    async (registrationOrder) => {
      const count = 24;
      const rows = Array.from({ length: count }, (_, index) => ({
        id: `r${index}`,
        name: 'Alpha',
        status: 'active',
        details: { note: 'old' },
        tags: ['old'],
      }));
      const tree = new TreePlugin();
      const editingPlugin = new EditingPlugin({ dirtyTracking: true });
      const grid = await createGrid(rows, {
        getRowId: (row) => row.id,
        plugins: registrationOrder === 'tree-first' ? [tree, editingPlugin] : [editingPlugin, tree],
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      expect(editing.getOriginalRow('r0')?.name).toBe('Alpha');
      const traversals = countBaselineRootTraversals(grid, count);

      grid.updateRows(
        rows.map((row) => ({ id: row.id, changes: { name: 'Beta' } })),
        'sync',
      );
      grid.updateRows(
        rows.map((row) => ({ id: row.id, changes: { 'details.note': 'new' } })),
        'sync',
      );
      grid.updateRows(
        rows.map((row) => ({ id: row.id, changes: { tags: ['new'] } })),
        'sync',
      );

      expect(traversals()).toBe(0);
      expect(editing.getOriginalRow('r0')).toMatchObject({ name: 'Beta', details: { note: 'new' }, tags: ['new'] });
    },
  );

  it('re-indexes nested baselines after a hierarchy-changing sync in the same batch', async () => {
    const firstChild = { id: 'c1', name: 'Alpha', status: 'active' };
    const secondChild = { id: 'c2', name: 'Alpha', status: 'active' };
    const parent: TreeTestRow = {
      id: 'p1',
      name: 'Parent',
      status: 'active',
      children: [firstChild, secondChild],
    };
    const grid = await createGrid([parent], {
      getRowId: (row) => row.id,
      plugins: [new TreePlugin(), new EditingPlugin({ dirtyTracking: true })],
      columns: [{ field: 'name' }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');

    grid.updateRows(
      [
        { id: 'c1', changes: { name: 'Beta' } },
        { id: 'p1', changes: { children: [{ ...firstChild, name: 'Beta' }, secondChild] } },
        { id: 'c2', changes: { name: 'Gamma' } },
      ],
      'sync',
    );

    expect(editing.getOriginalRow('c1')?.name).toBe('Beta');
    expect(editing.getOriginalRow('c2')?.name).toBe('Gamma');
    expect(editing.getOriginalRow('p1')?.children?.[1].name).toBe('Gamma');
  });
  it.each(['tree-first', 'editing-first'] as const)(
    'keeps later synced values after markAllPristine runs mid-sync (%s)',
    async (registrationOrder) => {
      const firstChild = { id: 'c1', name: 'Alpha', status: 'active' };
      const secondChild = { id: 'c2', name: 'Alpha', status: 'active' };
      const parent: TreeTestRow = {
        id: 'p1',
        name: 'Parent',
        status: 'active',
        children: [firstChild, secondChild],
      };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins:
          registrationOrder === 'tree-first'
            ? [new TreePlugin({ defaultExpanded: true }), new EditingPlugin({ dirtyTracking: true })]
            : [new EditingPlugin({ dirtyTracking: true }), new TreePlugin({ defaultExpanded: true })],
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      let markedPristine = false;
      grid.on('cell-change', (detail: { row: TreeTestRow }) => {
        if (markedPristine || detail.row !== firstChild) return;
        markedPristine = true;
        editing.markAllPristine();
      });

      grid.updateRows(
        [
          { id: 'c1', changes: { name: 'Synced first' } },
          { id: 'c2', changes: { name: 'Synced second' } },
        ],
        'sync',
      );

      expect(markedPristine).toBe(true);
      expect(editing.getOriginalRow('p1')?.children?.[1].name).toBe('Synced second');
      editing.revertAll();
      await nextFrame(2);
      expect(grid.getRow('c2')?.name).toBe('Synced second');
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'keeps later synced values after a nested markAsPristine runs mid-sync (%s)',
    async (registrationOrder) => {
      const firstGrandchild = { id: 'g1', name: 'Alpha', status: 'active' };
      const secondGrandchild = { id: 'g2', name: 'Alpha', status: 'active' };
      const child: TreeTestRow = {
        id: 'c1',
        name: 'Child',
        status: 'active',
        children: [firstGrandchild, secondGrandchild],
      };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins:
          registrationOrder === 'tree-first'
            ? [new TreePlugin({ defaultExpanded: true }), new EditingPlugin({ dirtyTracking: true })]
            : [new EditingPlugin({ dirtyTracking: true }), new TreePlugin({ defaultExpanded: true })],
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      let markedPristine = false;
      grid.on('cell-change', (detail: { row: TreeTestRow }) => {
        if (markedPristine || detail.row !== firstGrandchild) return;
        markedPristine = true;
        editing.markAsPristine('c1');
      });

      grid.updateRows(
        [
          { id: 'g1', changes: { name: 'Synced first' } },
          { id: 'g2', changes: { name: 'Synced second' } },
        ],
        'sync',
      );

      expect(markedPristine).toBe(true);
      expect(editing.getOriginalRow('p1')?.children?.[0].children?.[1].name).toBe('Synced second');
      editing.revertAll();
      await nextFrame(2);
      expect(grid.getRow('g2')?.name).toBe('Synced second');
    },
  );

  it('does not resolve tracked IDs when changed rows are all visible', async () => {
    const child = { id: 'c1', name: 'Child', status: 'active' };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const grid = await createGrid([parent], {
      getRowId: (row) => row.id,
      plugins: [new TreePlugin({ defaultExpanded: true }), new EditingPlugin({ dirtyTracking: true })],
      columns: [{ field: 'name' }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');
    const querySpy = vi.spyOn(grid, 'query');

    expect(editing.getDirtyRows()).toEqual([]);
    expect(editing.changedRows).toEqual([]);
    expect(
      querySpy.mock.calls.some(
        ([type, context]) => type === 'rows:resolve-source-rows' && !!(context as { ids?: unknown })?.ids,
      ),
    ).toBe(false);
  });

  it('does not re-resolve deleted Tree descendants after the batched lookup misses them', async () => {
    const children = Array.from({ length: 4 }, (_, index) => ({
      id: `c${index}`,
      name: 'Alpha',
      status: 'active',
    }));
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children };
    const grid = await createGrid([parent], {
      getRowId: (row) => row.id,
      plugins: [new TreePlugin({ defaultExpanded: false }), new EditingPlugin({ dirtyTracking: true })],
      columns: [{ field: 'name' }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');

    for (const child of children) grid.updateRow(child.id, { name: 'Beta' });
    grid.updateRow('p1', { children: [] }, 'sync');
    grid.rows = [parent];
    await nextFrame();
    const getRowSpy = vi.spyOn(grid, 'getRow');

    expect(editing.getDirtyRows().map((entry: { id: string }) => entry.id)).toEqual([]);
    expect(getRowSpy).not.toHaveBeenCalled();
  });

  it('does not replay a collapsed-child edit after revertAll restores the parent baseline', async () => {
    const child = { id: 'c1', name: 'Alpha', status: 'active' };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const grid = await createGrid([parent], {
      getRowId: (row) => row.id,
      features: {
        tree: { defaultExpanded: false },
        editing: { dirtyTracking: true },
        undoRedo: true,
      } as any,
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');
    const undoRedo = grid.getPluginByName('undoRedo');

    grid.updateRow('c1', { name: 'Beta' });
    expect(grid.getRow('c1')?.name).toBe('Beta');
    expect(undoRedo.getUndoStack()).toHaveLength(1);

    editing.revertAll();
    await nextFrame(2);
    expect(grid.getRow('c1')?.name).toBe('Alpha');

    undoRedo.undo();
    undoRedo.redo();
    await nextFrame(2);

    expect(grid.getRow('c1')?.name).toBe('Alpha');
  });

  it.each(['tree-first', 'editing-first'] as const)(
    'reverts an expanded child independently while its row edit remains active (%s)',
    async (registrationOrder) => {
      const child = { id: 'c1', name: 'Alpha', status: 'active' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins:
          registrationOrder === 'tree-first'
            ? [new TreePlugin({ defaultExpanded: true }), new EditingPlugin({ mode: 'row', dirtyTracking: true })]
            : [new EditingPlugin({ mode: 'row', dirtyTracking: true }), new TreePlugin({ defaultExpanded: true })],
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      editing.beginBulkEdit(1);
      await vi.waitFor(() => expect(grid._activeEditRows).toBe(1));
      grid.updateRow('c1', { name: 'Beta' });

      editing.revertAll();
      await nextFrame(2);

      expect(grid.getRow('c1')?.name).toBe('Alpha');
      expect(parent.children?.[0].name).toBe('Alpha');
    },
  );

  it('updateRow resolves loaded ServerSide descendants below collapsed parents', async () => {
    const child = { id: 'c1', name: 'Child', status: 'active' };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const getRows = vi.fn(async () => ({ rows: [parent], totalNodeCount: 1 }));
    const grid = document.createElement('tbw-grid') as any;
    grid.style.height = '600px';
    grid.gridConfig = {
      getRowId: (row: TreeTestRow) => row.id,
      columns: [{ field: 'name' }, { field: 'status' }],
      features: {
        tree: { defaultExpanded: false },
        serverSide: { pageSize: 5, dataSource: { getRows } },
      },
    };
    document.body.appendChild(grid);
    await grid.ready();
    await vi.waitFor(() => expect(grid.getRow('p1')).toBe(parent));

    expect(grid.sourceRows).toEqual([]);
    expect(grid.getRow('c1')).toBe(child);
    grid.updateRow('c1', { name: 'Updated' });

    expect(child.name).toBe('Updated');
  });

  it('does not update a discarded ServerSide child after a purge in the same task', async () => {
    const child = { id: 'c1', name: 'Child', status: 'active' };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const getRows = vi.fn(() => new Promise<never>(() => undefined));
    getRows.mockResolvedValueOnce({ rows: [parent], totalNodeCount: 1 } as never);
    const grid = document.createElement('tbw-grid') as any;
    grid.style.height = '600px';
    grid.gridConfig = {
      getRowId: (row: TreeTestRow) => row.id,
      columns: [{ field: 'name' }, { field: 'status' }],
      features: {
        tree: { defaultExpanded: false },
        serverSide: { pageSize: 5, dataSource: { getRows } },
      },
    };
    document.body.appendChild(grid);
    await grid.ready();
    await vi.waitFor(() => expect(grid.getRow('p1')).toBe(parent));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    try {
      // Warm the full-source lookup, then discard the cache before the next lookup.
      expect(grid.query('rows:resolve-source-row', { id: 'c1' })[0]).toBe(child);
      grid.getPluginByName('serverSide').purgeCache();
      grid.updateRow('c1', { name: 'Updated' });
    } finally {
      warn.mockRestore();
    }

    expect(child.name).toBe('Child');
  });

  it('resolves a batch of children under a filtered-out ServerSide root with one index build', async () => {
    const children = Array.from({ length: 300 }, (_, index) => ({ id: `c${index}`, name: 'Child', status: 'active' }));
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children };
    const getRows = vi.fn(async () => ({ rows: [parent], totalNodeCount: 1 }));
    let idReads = 0;
    let counting = false;
    const grid = document.createElement('tbw-grid') as any;
    grid.style.height = '600px';
    grid.gridConfig = {
      getRowId: (row: TreeTestRow) => {
        if (counting) idReads++;
        return row.id;
      },
      columns: [{ field: 'name', filterable: true }, { field: 'status' }],
      features: {
        tree: { defaultExpanded: false },
        filtering: true,
        serverSide: { pageSize: 5, filterMode: 'local', dataSource: { getRows } },
      },
    };
    document.body.appendChild(grid);
    await grid.ready();
    await vi.waitFor(() => expect(grid.getRow('p1')).toBe(parent));
    grid.getPluginByName('filtering').setFilter('name', { type: 'text', operator: 'equals', value: 'Missing' });
    await nextFrame(2);
    expect(grid._rows).toHaveLength(0);

    counting = true;
    grid.updateRows([
      { id: 'p1', changes: { status: 'inactive' } },
      ...children.map((row) => ({ id: row.id, changes: { status: 'inactive' } })),
    ]);
    counting = false;

    expect(parent.status).toBe('inactive');
    expect(children.every((row) => row.status === 'inactive')).toBe(true);
    expect(idReads).toBeLessThan(301 * 10);
  });

  it('updates a loaded ServerSide root hidden by local filtering', async () => {
    const parent: TreeTestRow = {
      id: 'p1',
      name: 'Parent',
      status: 'active',
      children: [{ id: 'c1', name: 'Child', status: 'active' }],
    };
    const getRows = vi.fn(async () => ({ rows: [parent], totalNodeCount: 1 }));
    const grid = document.createElement('tbw-grid') as any;
    grid.style.height = '600px';
    grid.gridConfig = {
      getRowId: (row: TreeTestRow) => row.id,
      columns: [{ field: 'name', filterable: true }, { field: 'status' }],
      features: {
        tree: { defaultExpanded: false },
        filtering: true,
        serverSide: { pageSize: 5, filterMode: 'local', dataSource: { getRows } },
      },
    };
    document.body.appendChild(grid);
    await grid.ready();
    await vi.waitFor(() => expect(grid.getRow('p1')).toBe(parent));
    grid.getPluginByName('filtering').setFilter('name', { type: 'text', operator: 'equals', value: 'Missing' });
    await nextFrame(2);
    expect(grid._rows).toHaveLength(0);

    grid.updateRow('p1', { status: 'inactive' });

    expect(parent.status).toBe('inactive');
  });

  it('updates, replays, and reverts a loaded child after filtering out its ServerSide parent', async () => {
    const child = { id: 'c1', name: 'Alpha', status: 'active' };
    const idlessParent = { name: 'Nested', status: 'active', children: [child] };
    const parent = { id: 'p1', name: 'Parent', status: 'active', children: [idlessParent] };
    const getRows = vi.fn(async () => ({ rows: [parent], totalNodeCount: 1 }));
    const grid = document.createElement('tbw-grid') as any;
    grid.style.height = '600px';
    grid.gridConfig = {
      getRowId: (row: TreeTestRow) => row.id,
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
      features: {
        tree: { defaultExpanded: false },
        filtering: true,
        editing: { dirtyTracking: true },
        undoRedo: true,
        serverSide: { pageSize: 5, filterMode: 'local', dataSource: { getRows } },
      },
    };
    document.body.appendChild(grid);
    await grid.ready();
    await vi.waitFor(() => expect(grid.getRow('p1')).toBe(parent));

    expect(grid.sourceRows).toEqual([]);
    expect(grid.getRow('c1')).toBe(child);

    const filtering = grid.getPluginByName('filtering');
    const undoRedo = grid.getPluginByName('undoRedo');
    filtering.setFilter('name', { type: 'text', operator: 'equals', value: 'Missing' });
    await nextFrame(2);

    expect(grid._rows).toHaveLength(0);
    expect(grid.getRow('c1')).toBeUndefined();
    grid.updateRow('c1', { name: 'Beta' });

    expect(child.name).toBe('Beta');
    expect(grid.getRow('c1')).toBeUndefined();
    undoRedo.undo();
    expect(child.name).toBe('Alpha');
    undoRedo.redo();
    expect(child.name).toBe('Beta');

    grid.getPluginByName('editing').revertAll();
    await nextFrame(2);
    expect(parent.children?.[0].children?.[0].name).toBe('Alpha');
  });

  it('tracks and reverts dirty state for a collapsed Tree child', async () => {
    const child = { id: 'c1', name: 'Alpha', status: 'active' };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const grid = await createGrid([parent], {
      features: { tree: { defaultExpanded: false }, editing: { dirtyTracking: true } } as any,
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');

    expect(grid.getRow('c1')).toBe(child);
    expect(editing.hasBaseline('c1')).toBe(true);
    expect(editing.getOriginalRow('c1')?.name).toBe('Alpha');
    grid.updateRow('c1', { name: 'Beta' });

    expect(editing.hasBaseline('c1')).toBe(true);
    expect(editing.isDirty('c1')).toBe(true);
    expect(editing.dirty).toBe(true);
    expect(editing.dirtyRowIds).toContain('c1');
    expect(editing.getDirtyRows().map((entry: { id: string }) => entry.id)).toContain('c1');
    editing.revertRow('c1');

    expect(child.name).toBe('Alpha');
    expect(editing.isDirty('c1')).toBe(false);

    grid.updateRow('c1', { name: 'Gamma' });
    editing.markAllPristine();

    expect(editing.isDirty('c1')).toBe(false);
    expect(editing.getOriginalRow('c1')?.name).toBe('Gamma');

    grid.updateRow('c1', { name: 'Delta' });
    editing.revertAll();
    await nextFrame(2);

    expect(grid.getRow('c1')?.name).toBe('Gamma');
    expect(editing.isDirty('c1')).toBe(false);
  });

  it('captures dirty baselines for a collapsed Tree child with an ID-less parent', async () => {
    const child = { id: 'c1', name: 'Alpha', status: 'active' };
    const parent = { name: 'Parent', status: 'active', children: [child] };
    const grid = await createGrid([parent], {
      features: { tree: { defaultExpanded: false }, editing: { dirtyTracking: true } } as any,
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');

    expect(grid.getRow('c1')).toBe(child);
    grid.updateRow('c1', { name: 'Beta' });

    expect(editing.isDirty('c1')).toBe(true);
    editing.revertRow('c1');
    expect(child.name).toBe('Alpha');
    expect(editing.isDirty('c1')).toBe(false);
  });

  it.each(['tree-first', 'editing-first'] as const)(
    'preserves a dirty grandchild baseline when a descendant baseline is captured later (%s)',
    async (registrationOrder) => {
      interface DirtyTreeRow {
        id?: string;
        name: string;
        status: string;
        children?: DirtyTreeRow[];
      }

      const grandchild: DirtyTreeRow = { id: 'g1', name: 'Alpha', status: 'active' };
      const child: DirtyTreeRow = { id: 'c1', name: 'Child', status: 'active', children: [grandchild] };
      const parent: DirtyTreeRow = { name: 'Parent', status: 'active', children: [child] };
      const tree = new TreePlugin({ defaultExpanded: false });
      const editingPlugin = new EditingPlugin({ dirtyTracking: true });
      const grid = await createGrid<DirtyTreeRow>([parent], {
        plugins: registrationOrder === 'tree-first' ? [tree, editingPlugin] : [editingPlugin, tree],
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      grid.updateRow('g1', { name: 'Beta' });
      grid.updateRow('c1', { name: 'Changed Child' });

      expect(editing.getOriginalRow('g1')?.name).toBe('Alpha');
      expect(editing.getOriginalRow('c1')?.children?.[0].name).toBe('Alpha');

      editing.revertAll();
      await nextFrame(2);

      expect(child.name).toBe('Child');
      expect(grid.getRow('g1')?.name).toBe('Alpha');
      expect(child.children?.[0].name).toBe('Alpha');
    },
  );

  it('preserves the original child baseline when its parent is replaced before the child is edited', async () => {
    const child = { id: 'c1', name: 'Alpha', status: 'active' };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const grid = await createGrid([parent], {
      features: { tree: { defaultExpanded: false }, editing: { dirtyTracking: true } } as any,
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');
    const replacementChild = { id: 'c1', name: 'Beta', status: 'active' };

    const rootBaseline = editing.getOriginalRow('p1');
    expect(rootBaseline).toBeDefined();
    expect(grid.query('rows:resolve-source-rows', { roots: [structuredClone(parent)] })[0]?.has('c1')).toBe(true);

    grid.updateRow('p1', { children: [replacementChild] });
    grid.updateRow('c1', { name: 'Gamma' });

    editing.revertAll();
    await nextFrame(2);

    expect(parent.children?.[0].name).toBe('Alpha');
    expect(editing.getOriginalRow('p1')?.children?.[0].name).toBe('Alpha');
    expect(editing.getOriginalRow('c1')?.name).toBe('Alpha');
    expect(editing.isDirty('p1')).toBe(false);
    expect(editing.isDirty('c1')).toBe(false);

    grid.updateRow('c1', { name: 'Delta' });
    expect(editing.getOriginalRow('p1')?.children?.[0].name).toBe('Alpha');
  });

  it('keeps an explicitly pristine child baseline when reverting its parent', async () => {
    const child = { id: 'c1', name: 'Alpha', status: 'active' };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const grid = await createGrid([parent], {
      features: { tree: { defaultExpanded: false }, editing: { dirtyTracking: true } } as any,
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');

    grid.updateRow('p1', { status: 'inactive' });
    grid.updateRow('c1', { name: 'Beta' });
    editing.markAsPristine('c1');
    expect(editing.isDirty('p1')).toBe(true);
    expect(editing.isDirty('c1')).toBe(false);
    expect(editing.getOriginalRow('p1')?.children?.[0].name).toBe('Beta');

    editing.revertAll();
    await nextFrame(2);

    expect(parent.children?.[0].name).toBe('Beta');
    expect(parent.status).toBe('active');
    expect(editing.getOriginalRow('p1')?.children?.[0].name).toBe('Beta');
    expect(editing.getOriginalRow('c1')?.name).toBe('Beta');
    expect(editing.isDirty('p1')).toBe(false);
    expect(editing.isDirty('c1')).toBe(false);
  });

  it('keeps a newly pristine parent subtree authoritative over older child baselines', async () => {
    const child = { id: 'c1', name: 'Alpha', status: 'active' };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const grid = await createGrid([parent], {
      features: { tree: { defaultExpanded: false }, editing: { dirtyTracking: true } } as any,
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');

    grid.updateRow('c1', { name: 'Beta' });
    editing.markAsPristine('p1');

    expect(editing.getOriginalRow('p1')?.children?.[0].name).toBe('Beta');
    expect(editing.getOriginalRow('c1')?.name).toBe('Beta');
    expect(editing.isDirty('p1')).toBe(false);
    expect(editing.isDirty('c1')).toBe(false);

    grid.updateRow('c1', { name: 'Gamma' });
    editing.revertAll();

    expect(grid.getRow('c1')?.name).toBe('Beta');
  });

  it('propagates synced child fields to ancestor snapshots without changing other baselines', async () => {
    const child = { id: 'c1', name: 'Alpha', status: 'active' };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const grid = await createGrid([parent], {
      features: { tree: { defaultExpanded: false }, editing: { dirtyTracking: true } } as any,
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');

    editing.markAllPristine();
    grid.updateRow('p1', { status: 'inactive' });
    grid.updateRow('c1', { name: 'Beta' }, 'sync');

    expect(editing.getOriginalRow('p1')?.children?.[0]).toMatchObject({ name: 'Beta', status: 'active' });
    expect(editing.getOriginalRow('c1')).toMatchObject({ name: 'Beta', status: 'active' });

    editing.revertAll();

    expect(grid.getRow('c1')?.name).toBe('Beta');
    expect(grid.getRow('p1')?.status).toBe('active');
  });

  it.each(['tree-first', 'editing-first'] as const)(
    'rebaselines descendants when syncing a parent subtree without changing unrelated baselines (%s)',
    async (order) => {
      const child = { id: 'c1', name: 'Alpha', status: 'active', details: { note: 'old' } };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
      const plugins =
        order === 'tree-first'
          ? [new TreePlugin({ defaultExpanded: false }), new EditingPlugin({ dirtyTracking: true })]
          : [new EditingPlugin({ dirtyTracking: true }), new TreePlugin({ defaultExpanded: false })];
      const grid = await createGrid([parent], {
        plugins,
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      editing.markAllPristine();
      grid.updateRow('p1', { status: 'inactive' });
      grid.updateRow(
        'p1',
        { children: [{ id: 'c1', name: 'Beta', status: 'active', details: { note: 'new' } }] },
        'sync',
      );

      expect(editing.getOriginalRow('p1')?.status).toBe('active');
      expect(editing.getOriginalRow('c1')).toMatchObject({
        name: 'Beta',
        status: 'active',
        details: { note: 'new' },
      });
      expect(editing.isDirty('p1')).toBe(true);
      expect(editing.isDirty('c1')).toBe(false);

      grid.getRow('c1').details.note = 'later';
      expect(editing.getOriginalRow('c1')?.details?.note).toBe('new');
      expect(editing.getOriginalRow('p1')?.children?.[0].details?.note).toBe('new');

      editing.revertRow('c1');
      expect(grid.getRow('c1')?.name).toBe('Beta');

      editing.revertAll();
      expect(grid.getRow('c1')?.name).toBe('Beta');
      expect(grid.getRow('p1')?.status).toBe('active');
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'captures a newly synced descendant baseline without clearing new-row state (%s)',
    async (registrationOrder) => {
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins:
          registrationOrder === 'tree-first'
            ? [new TreePlugin({ defaultExpanded: true }), new EditingPlugin({ dirtyTracking: true })]
            : [new EditingPlugin({ dirtyTracking: true }), new TreePlugin({ defaultExpanded: true })],
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      const newChild = { id: 'new1', name: 'New', status: 'active' };
      const child: TreeTestRow = { id: 'c1', name: 'Alpha', status: 'active', children: [newChild] };
      const replacementChild = { ...child, name: 'Beta' };
      editing.markAsNew('new1');

      grid.updateRow('p1', { children: [child] }, 'sync');
      grid.updateRow('p1', {
        children: [replacementChild],
      });
      grid.updateRow('c1', { name: 'Gamma' });

      expect(editing.getOriginalRow('c1')?.name).toBe('Alpha');
      expect(editing.getOriginalRow('new1')).toBeUndefined();
      expect(editing.isDirty('new1')).toBe(true);
      expect(editing.getDirtyRows().find((entry: { id: string }) => entry.id === 'new1')?.original).toBeUndefined();
      editing.revertRow('c1');
      expect(replacementChild.name).toBe('Alpha');
    },
  );

  const dirtyTreePlugins = (registrationOrder: 'tree-first' | 'editing-first') =>
    registrationOrder === 'tree-first'
      ? [new TreePlugin({ defaultExpanded: false }), new EditingPlugin({ dirtyTracking: true })]
      : [new EditingPlugin({ dirtyTracking: true }), new TreePlugin({ defaultExpanded: false })];

  it.each(['tree-first', 'editing-first'] as const)(
    'rebaselines a child after a dotted-path sync into detached Tree snapshots (%s)',
    async (registrationOrder) => {
      const child = { id: 'c1', name: 'Alpha', status: 'active' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      editing.markAsPristine('c1');
      grid.updateRow('p1', { 'children.0.name': 'Beta' }, 'sync');

      expect(editing.getOriginalRow('c1')?.name).toBe('Beta');
      expect(editing.isDirty('c1')).toBe(false);
      editing.revertRow('c1');
      expect(child.name).toBe('Beta');
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'rebaselines existing descendants before capturing a newly synced ancestor (%s)',
    async (registrationOrder) => {
      const grandchild = { id: 'g1', name: 'Alpha', status: 'active' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [grandchild] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      grid.updateRow(
        'p1',
        {
          children: [
            {
              id: 'c1',
              name: 'Child',
              status: 'active',
              children: [{ id: 'g1', name: 'Synced', status: 'active' }],
            },
          ],
        },
        'sync',
      );

      expect(editing.getOriginalRow('c1')?.children?.[0].name).toBe('Synced');
      expect(editing.isDirty('c1')).toBe(false);
      editing.revertRow('c1');
      expect(grid.getRow('g1')?.name).toBe('Synced');
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'rebaselines only the addressed dotted-path child field during sync (%s)',
    async (registrationOrder) => {
      const child = { id: 'c1', name: 'Alpha', status: 'active' };
      const sibling = { id: 'c2', name: 'Alpha', status: 'active' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child, sibling] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      grid.updateRow('c1', { name: 'Local' });
      grid.updateRow('c2', { name: 'Sibling' });
      grid.updateRow('p1', { 'children.0.status': 'inactive' }, 'sync');

      expect(editing.getOriginalRow('c1')).toMatchObject({ name: 'Alpha', status: 'inactive' });
      expect(editing.isDirty('c1')).toBe(true);
      expect(editing.isDirty('c2')).toBe(true);
      editing.revertRow('c1');
      expect(child).toMatchObject({ name: 'Alpha', status: 'inactive' });
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'keeps nested traversal when a dotted sync reaches a child with a literal dotted key (%s)',
    async (registrationOrder) => {
      const child = { id: 'c1', name: 'Alpha', status: 'active', details: { note: 'old' }, 'details.note': 'literal' };
      const parent = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
      const grid = await createGrid([parent], {
        getRowId: (row: { id: string }) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      grid.updateRow('p1', { 'children.0.details.note': 'new' }, 'sync');

      expect(child).toMatchObject({ details: { note: 'new' }, 'details.note': 'literal' });
      expect(editing.isDirty('c1')).toBe(false);
      editing.revertRow('c1');
      expect(child).toMatchObject({ details: { note: 'new' }, 'details.note': 'literal' });
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'coalesces a late-attached child snapshot into its refreshed parent (%s)',
    async (registrationOrder) => {
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      grid.updateRow('p1', { children: [{ id: 'c1', name: 'Alpha', status: 'active' }] });
      grid.updateRow('c1', { name: 'Beta' });
      editing.markAllPristine();
      grid.updateRow('c1', { name: 'Gamma' }, 'sync');
      editing.revertAll();
      await nextFrame(2);

      expect(parent.children?.[0].name).toBe('Gamma');
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'migrates dirty tracking membership when a sync changes a child ID (%s)',
    async (registrationOrder) => {
      const child = { id: 'c1', name: 'Alpha', status: 'active' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      grid.updateRow('c1', { name: 'Beta' });
      grid.updateRow('p1', { 'children.0.id': 'c2' }, 'sync');

      expect(editing.changedRowIds).toEqual(['c2']);
      expect(editing.changedRows).toEqual([child]);
      expect(editing.isDirty('c2')).toBe(true);
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'migrates a nested baseline when a dotted-path sync changes the child ID (%s)',
    async (registrationOrder) => {
      const child = { id: 'c1', name: 'Alpha', status: 'active' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      grid.updateRow('p1', { 'children.0.id': 'c2' }, 'sync');

      expect(editing.isDirty('p1')).toBe(false);
      expect(editing.getOriginalRow('c2')?.id).toBe('c2');
      editing.revertAll();
      expect(parent.children?.[0].id).toBe('c2');
    },
  );

  it('migrates a root baseline when a sync changes its row ID', async () => {
    const row = { id: 'r1', name: 'Alpha', status: 'active' };
    const grid = await createGrid([row], {
      getRowId: (gridRow) => gridRow.id,
      plugins: [new EditingPlugin({ dirtyTracking: true })],
      columns: [{ field: 'name' }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');

    grid.updateRow('r1', { id: 'r2' }, 'sync');

    expect(editing.getOriginalRow('r2')?.id).toBe('r2');
    expect(editing.isDirty('r2')).toBe(false);
  });

  it.each(['markAsPristine', 'sync'] as const)(
    'lets an accepted parent subtree replace an older child snapshot (%s)',
    async (acceptance) => {
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins('tree-first'),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      const child = { id: 'c1', name: 'Alpha', status: 'active' };

      grid.updateRow('p1', { children: [child] });
      grid.updateRow('c1', { name: 'Beta' });
      if (acceptance === 'markAsPristine') editing.markAsPristine('p1');
      else grid.updateRow('p1', { children: [{ ...child, name: 'Beta' }] }, 'sync');

      expect(editing.isDirty('c1')).toBe(false);
      expect(editing.getOriginalRow('c1')?.name).toBe('Beta');
      editing.revertRow('c1');
      await nextFrame(2);
      expect(grid.getRow('c1')?.name).toBe('Beta');
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'marks a tracked child pristine after its ancestor leaves the dataset (%s)',
    async (registrationOrder) => {
      const child = { id: 'c1', name: 'Alpha', status: 'active' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      expect(editing.getOriginalRow('c1')?.name).toBe('Alpha');

      grid.rows = [child];
      await nextFrame(2);
      grid.updateRow('c1', { name: 'Beta' });
      editing.markAllPristine();

      expect(editing.isDirty('c1')).toBe(false);
      editing.revertRow('c1');
      expect(child.name).toBe('Beta');
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'replaces a whole child by identity when syncing after a local reorder (%s)',
    async (registrationOrder) => {
      const first = { id: 'c1', name: 'First', status: 'active' };
      const second = { id: 'c2', name: 'Second', status: 'active' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [first, second] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      grid.updateRow('p1', { children: [second, first] });
      grid.updateRow('p1', { 'children.0': { ...second, name: 'Saved' } }, 'sync');

      expect(editing.getOriginalRow('p1')?.children?.map((row: TreeTestRow) => row.name)).toEqual(['First', 'Saved']);
      editing.revertAll();
      await nextFrame(2);
      expect(parent.children?.map((row) => `${row.id}:${row.name}`)).toEqual(['c1:First', 'c2:Saved']);
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    're-keys a whole-child sync replacement that changes the row ID (%s)',
    async (registrationOrder) => {
      const parent: TreeTestRow = {
        id: 'p1',
        name: 'Parent',
        status: 'active',
        children: [{ id: 'c1', name: 'Alpha', status: 'active' }],
      };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      const events: string[] = [];
      grid.on('dirty-change', (detail: { rowId: string; type: string }) =>
        events.push(`${detail.rowId}:${detail.type}`),
      );

      grid.updateRow('p1', { 'children.0': { id: 'c2', name: 'Synced', status: 'active' } }, 'sync');

      expect(events).toContain('c2:pristine');
      expect(editing.getOriginalRow('c2')?.name).toBe('Synced');
      expect(editing.getOriginalRow('c1')).toBeUndefined();
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    're-indexes nested rows of a whole-child sync replacement (%s)',
    async (registrationOrder) => {
      const parent: TreeTestRow = {
        id: 'p1',
        name: 'Parent',
        status: 'active',
        children: [
          {
            id: 'c1',
            name: 'Child',
            status: 'active',
            children: [{ id: 'g1', name: 'Alpha', status: 'active' }],
          },
        ],
      };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      expect(editing.getOriginalRow('g1')?.name).toBe('Alpha');

      grid.updateRow(
        'p1',
        {
          'children.0': {
            id: 'c1',
            name: 'Child',
            status: 'active',
            children: [{ id: 'g1', name: 'Synced', status: 'active' }],
          },
        },
        'sync',
      );

      expect(editing.getOriginalRow('g1')?.name).toBe('Synced');
      expect(editing.isDirty('g1')).toBe(false);
    },
  );

  it.each(['markAsPristine', 'markAllPristine'] as const)(
    'accepts a replaced expanded child before the view refreshes (%s)',
    async (acceptance) => {
      const parent: TreeTestRow = {
        id: 'p1',
        name: 'Parent',
        status: 'active',
        children: [{ id: 'c1', name: 'Alpha', status: 'active' }],
      };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: [new TreePlugin({ defaultExpanded: true }), new EditingPlugin({ dirtyTracking: true })],
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      grid.updateRow('p1', { children: [{ id: 'c1', name: 'Saved', status: 'active' }] });
      if (acceptance === 'markAsPristine') editing.markAsPristine('p1');
      else editing.markAllPristine();

      expect(editing.getOriginalRow('c1')?.name).toBe('Saved');
      expect(editing.isDirty('p1')).toBe(false);
    },
  );

  it('keeps a valid redo for a retained edit row replaced by same-ID rows before revertAll', async () => {
    const grandchild = { id: 'g1', name: 'Alpha', status: 'active' };
    const row: TreeTestRow = { id: 'c1', name: 'Alpha', status: 'active', children: [grandchild] };
    const grid = await createGrid([row], {
      getRowId: (treeRow) => treeRow.id,
      features: {
        tree: { defaultExpanded: true },
        editing: { mode: 'row', dirtyTracking: true },
        undoRedo: true,
      } as any,
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');
    const undoRedo = grid.getPluginByName('undoRedo');

    grid.updateRow('c1', { name: 'Beta' });
    grid.updateRow('g1', { name: 'Beta' });
    undoRedo.undo();
    undoRedo.undo();
    editing.beginBulkEdit(0);
    await vi.waitFor(() => expect(grid._activeEditRows).toBe(0));
    grid.rows = [
      {
        id: 'c1',
        name: 'Replacement',
        status: 'active',
        children: [{ id: 'g1', name: 'Replacement', status: 'active' }],
      },
    ];
    await nextFrame(2);
    expect(grid.getRow('c1')).toBe(row);
    editing.revertAll();

    expect(undoRedo.getRedoStack()).toHaveLength(2);
  });

  it.each(['tree-first', 'editing-first'] as const)(
    'clones a collapsed chain once on revertAll after leaf-first edits beneath an ID-less root (%s)',
    async (order) => {
      let leaf: TreeTestRow = { id: 'c5', name: 'Alpha', status: 'active' };
      for (let index = 4; index >= 1; index--) {
        leaf = { id: `c${index}`, name: 'Alpha', status: 'active', children: [leaf] };
      }
      const root = { name: 'Root', status: 'active', children: [leaf] };
      const grid = await createGrid([root], {
        plugins: dirtyTreePlugins(order),
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      for (let index = 5; index >= 1; index--) grid.updateRow(`c${index}`, { name: 'Beta' });

      const clone = vi.spyOn(globalThis, 'structuredClone');
      try {
        editing.revertAll();
        expect(clone).toHaveBeenCalledTimes(1);
      } finally {
        clone.mockRestore();
      }
      expect(grid.getRow('c5')?.name).toBe('Alpha');
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'tolerates a throwing getRowId on ID-less intermediate Tree nodes (%s)',
    async (order) => {
      const child = { id: 'c1', name: 'Alpha', status: 'active' };
      const parent = { id: 'p1', name: 'Parent', status: 'active', children: [{ name: 'Group', children: [child] }] };
      const grid = await createGrid([parent], {
        getRowId: (row: { id: string }) => row.id.toString(),
        plugins: dirtyTreePlugins(order),
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      expect(grid.getRow('c1')).toBe(child);
      grid.updateRow('c1', { name: 'Beta' });
      expect(editing.isDirty('c1')).toBe(true);
      editing.revertAll();
      expect(grid.getRow('c1')?.name).toBe('Alpha');
      expect(editing.isDirty('c1')).toBe(false);
    },
  );

  it('keeps a valid redo for a grandchild under a collapsed child after revertAll', async () => {
    const grandchild = { id: 'g1', name: 'Alpha', status: 'active' };
    const child: TreeTestRow = { id: 'c1', name: 'Child', status: 'active', children: [grandchild] };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const grid = await createGrid([parent], {
      getRowId: (row) => row.id,
      features: { tree: { defaultExpanded: false }, editing: { dirtyTracking: true }, undoRedo: true } as any,
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');
    const undoRedo = grid.getPluginByName('undoRedo');
    grid.getPluginByName('tree').expand('p1');
    await nextFrame(2);
    expect(grid._rows.map((row: TreeTestRow) => row.id)).toEqual(['p1', 'c1']);

    grid.updateRow('g1', { name: 'Beta' });
    undoRedo.undo();
    grandchild.name = 'Gamma';
    editing.markAsDirty('g1');
    editing.revertAll();
    await nextFrame(2);

    expect(grid.getRow('g1')?.name).toBe('Alpha');
    expect(undoRedo.canRedo()).toBe(true);
    undoRedo.redo();
    expect(grid.getRow('g1')?.name).toBe('Beta');
  });

  it.each(['tree-first', 'editing-first'] as const)(
    'keeps baselines when a former ancestor is reparented under the child marked pristine (%s)',
    async (registrationOrder) => {
      const child: TreeTestRow = { id: 'c1', name: 'Child', status: 'active' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      expect(editing.hasBaseline('c1')).toBe(true);

      parent.children = [];
      child.children = [parent];
      grid.rows = [child];
      await nextFrame(2);
      editing.markAsPristine('c1');
      // A synced ID change rebuilds the baseline index from the snapshots.
      grid.updateRow('p1', { id: 'p2' }, 'sync');

      expect(editing.hasBaseline('c1')).toBe(true);
      expect(editing.hasBaseline('p2')).toBe(true);
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'keeps a dirty child baseline when its ID-less group is truncated by a length sync (%s)',
    async (registrationOrder) => {
      const child: TreeTestRow = { id: 'c1', name: 'Alpha', status: 'active' };
      const group = { name: 'Group', status: 'active', children: [child] };
      const parent = { id: 'p1', name: 'Parent', status: 'active', children: [group] };
      const grid = await createGrid([parent], {
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      grid.updateRow('c1', { name: 'Beta' });

      grid.updateRow('p1', { 'children.0.children.length': 0 }, 'sync');
      grid.rows = [parent, child];
      await nextFrame(2);
      // A synced ID change rebuilds the baseline index from the snapshots.
      grid.updateRow('p1', { id: 'p2' }, 'sync');

      expect(editing.getOriginalRow('c1')?.name).toBe('Alpha');
      expect(editing.isDirty('c1')).toBe(true);
      editing.revertRow('c1');
      expect(child.name).toBe('Alpha');
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'keeps a dirty child baseline when a children.length sync truncates it out (%s)',
    async (registrationOrder) => {
      const first: TreeTestRow = { id: 'c1', name: 'Alpha', status: 'active' };
      const second: TreeTestRow = { id: 'c2', name: 'Alpha', status: 'active' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [first, second] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      grid.updateRow('c2', { name: 'Beta' });

      grid.updateRow('p1', { 'children.length': 1 }, 'sync');
      grid.rows = [parent, second];
      await nextFrame(2);
      // A synced ID change rebuilds the baseline index from the snapshots.
      grid.updateRow('p1', { id: 'p2' }, 'sync');

      expect(editing.getOriginalRow('c2')?.name).toBe('Alpha');
      expect(editing.isDirty('c2')).toBe(true);
      editing.revertRow('c2');
      expect(second.name).toBe('Alpha');
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'keeps a moved dirty child baseline when an already-empty children field is synced (%s)',
    async (registrationOrder) => {
      const child: TreeTestRow = { id: 'c1', name: 'Alpha', status: 'active' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      grid.updateRow('c1', { name: 'Beta' });

      parent.children = [];
      grid.rows = [parent, child];
      await nextFrame(2);
      grid.updateRow('p1', { children: [] }, 'sync');
      // A synced ID change rebuilds the baseline index from the snapshots.
      grid.updateRow('p1', { id: 'p2' }, 'sync');

      expect(editing.getOriginalRow('c1')?.name).toBe('Alpha');
      editing.revertRow('c1');
      expect(child.name).toBe('Alpha');
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'reports a dirty retained edit row whose pristine source replacement has the same ID (%s)',
    async (registrationOrder) => {
      const child = { id: 'c1', name: 'Alpha', status: 'active' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
      const tree = new TreePlugin({ defaultExpanded: true });
      const editingPlugin = new EditingPlugin({ mode: 'row', dirtyTracking: true });
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: registrationOrder === 'tree-first' ? [tree, editingPlugin] : [editingPlugin, tree],
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      editing.beginBulkEdit(1);
      await vi.waitFor(() => expect(grid._activeEditRows).toBe(1));
      grid.rows = [{ ...parent, children: [{ ...child }] }];
      await nextFrame(2);
      expect(grid.getRow('c1')).toBe(child);
      child.name = 'Beta';

      expect(editing.dirty).toBe(true);
      expect(editing.dirtyRowIds).toEqual(['c1']);
      expect(editing.getDirtyRows().map((entry: { current: unknown }) => entry.current)).toEqual([child]);
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'does not reuse a pinned lookup after the retained edit row is committed (%s)',
    async (registrationOrder) => {
      const child = { id: 'c1', name: 'Alpha', status: 'active' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
      const tree = new TreePlugin({ defaultExpanded: false });
      const editingPlugin = new EditingPlugin({ mode: 'row' });
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: registrationOrder === 'tree-first' ? [tree, editingPlugin] : [editingPlugin, tree],
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      editing.beginBulkEdit(0);
      await vi.waitFor(() => expect(grid._activeEditRows).toBe(0));
      const replacement = { id: 'c1', name: 'Alpha', status: 'active' };
      grid.rows = [{ id: 'p1', name: 'Parent', status: 'active', children: [replacement] }];
      await nextFrame(2);

      // Warm the lookup while the retained parent is pinned, then release the pin.
      expect(grid.query('rows:resolve-source-row', { id: 'c1' })[0]).toBe(child);
      editing.commitActiveRowEdit();
      grid.updateRow('c1', { name: 'Beta' });

      expect(replacement.name).toBe('Beta');
      expect(child.name).toBe('Alpha');
    },
  );

  it('lists a visible leaf in changedRows after its ID is synced through its parent', async () => {
    const child = { id: 'c1', name: 'Alpha', status: 'active' };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const grid = await createGrid([parent], {
      getRowId: (row) => row.id,
      plugins: [new TreePlugin({ defaultExpanded: true }), new EditingPlugin({ dirtyTracking: true })],
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');
    expect(grid._rows).toHaveLength(2);

    grid.updateRow('c1', { name: 'Beta' });
    grid.updateRow('p1', { 'children.0.id': 'c2' }, 'sync');

    expect(editing.changedRows).toEqual([child]);
    expect(editing.dirtyRowIds).toContain('c2');
  });

  it.each(['tree-first', 'editing-first'] as const)(
    'checks dirty state of a pristine deep chain with one rooted comparison (%s)',
    async (registrationOrder) => {
      let reads = 0;
      const node = (id: string, children?: TreeTestRow[]): TreeTestRow => {
        const row = { id, status: 'active', ...(children ? { children } : {}) } as TreeTestRow;
        Object.defineProperty(row, 'name', {
          enumerable: true,
          get: () => {
            reads++;
            return 'Same';
          },
        });
        return row;
      };
      let row = node('r200');
      for (let index = 199; index >= 0; index--) row = node(`r${index}`, [row]);
      const grid = await createGrid([row], {
        getRowId: (treeRow) => treeRow.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      expect(editing.hasBaseline('r200')).toBe(true);

      reads = 0;
      expect(editing.dirty).toBe(false);
      expect(reads).toBeLessThan(201 * 5);

      reads = 0;
      expect(editing.dirtyRowIds).toEqual([]);
      expect(editing.getDirtyRows()).toEqual([]);
      expect(reads).toBeLessThan(201 * 10);
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'compares a deep chain once when a dirty leaf makes every ancestor dirty (%s)',
    async (registrationOrder) => {
      let reads = 0;
      const node = (id: string, children?: TreeTestRow[]): TreeTestRow => {
        const row = { id } as TreeTestRow;
        // Read before `children`, so every subtree comparison pays for each row it visits.
        Object.defineProperty(row, 'name', {
          enumerable: true,
          get: () => {
            reads++;
            return 'Same';
          },
        });
        row.status = 'active';
        if (children) row.children = children;
        return row;
      };
      const leaf = node('r200');
      let row = leaf;
      for (let index = 199; index >= 0; index--) row = node(`r${index}`, [row]);
      const grid = await createGrid([row], {
        getRowId: (treeRow) => treeRow.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      expect(editing.hasBaseline('r200')).toBe(true);

      leaf.status = 'inactive';
      reads = 0;

      expect(editing.dirtyRowIds).toHaveLength(201);
      expect(reads).toBeLessThan(201 * 10);
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'keeps an own __proto__ field as data when accepting and reverting rows (%s)',
    async (registrationOrder) => {
      const child: TreeTestRow = { id: 'c1', name: 'Alpha', status: 'active' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      const own = (target: object, value: unknown) =>
        Object.defineProperty(target, '__proto__', { value, enumerable: true, writable: true, configurable: true });
      own(parent, { from: 'json' });
      own(child, { from: 'json' });

      editing.markAsPristine('p1');

      expect(editing.isDirty('p1')).toBe(false);
      expect(editing.isDirty('c1')).toBe(false);
      const original = editing.getOriginalRow('c1') as object;
      expect(Object.getPrototypeOf(original)).toBe(Object.prototype);
      expect(Object.getOwnPropertyDescriptor(original, '__proto__')?.value).toEqual({ from: 'json' });

      own(child, { from: 'edited' });
      editing.revertRow('c1');
      expect(Object.getPrototypeOf(child)).toBe(Object.prototype);
      expect(Object.getOwnPropertyDescriptor(child, '__proto__')?.value).toEqual({ from: 'json' });
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'keeps a dirty sibling baseline when its former parent is absorbed by the child marked pristine (%s)',
    async (registrationOrder) => {
      const child: TreeTestRow = { id: 'c1', name: 'Child', status: 'active' };
      const sibling: TreeTestRow = { id: 's1', name: 'Sibling', status: 'active' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child, sibling] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      grid.updateRow('s1', { name: 'Beta' });

      parent.children = [];
      child.children = [parent];
      grid.rows = [child, sibling];
      await nextFrame(2);
      editing.markAsPristine('c1');
      // A synced ID change rebuilds the baseline index from the snapshots.
      grid.updateRow('p1', { id: 'p2' }, 'sync');

      expect(editing.isDirty('s1')).toBe(true);
      editing.revertRow('s1');
      expect(sibling.name).toBe('Sibling');
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'shares a saved new child baseline with its parent snapshot (%s)',
    async (registrationOrder) => {
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      editing.markAsNew('n1');
      grid.updateRow('p1', { children: [{ id: 'n1', name: 'New', status: 'active' }] });
      editing.markAllPristine();
      grid.updateRow('n1', { name: 'Edited' });
      grid.updateRow('n1', { status: 'synced' }, 'sync');
      editing.revertAll();
      await nextFrame(2);

      expect(grid.getRow('n1')).toMatchObject({ name: 'New', status: 'synced' });
    },
  );

  it('keeps a valid redo after revertAll replaces an expanded child with a stale view object', async () => {
    const child = { id: 'c1', name: 'Alpha', status: 'active' };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const grid = await createGrid([parent], {
      getRowId: (row) => row.id,
      features: { tree: { defaultExpanded: true }, editing: { dirtyTracking: true }, undoRedo: true } as any,
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');
    const undoRedo = grid.getPluginByName('undoRedo');

    grid.updateRow('c1', { name: 'Beta' });
    undoRedo.undo();
    child.name = 'Gamma';
    editing.markAsDirty('c1');
    editing.revertAll();
    await nextFrame(2);

    expect(grid.getRow('c1')?.name).toBe('Alpha');
    expect(undoRedo.canRedo()).toBe(true);
    undoRedo.redo();
    expect(grid.getRow('c1')?.name).toBe('Beta');
  });

  it.each(['markAsPristine', 'markAllPristine'] as const)(
    'accepting a new parent updates a child baseline shared with a stale ancestor (%s)',
    async (acceptance) => {
      const child = { id: 'c1', name: 'Alpha', status: 'active' };
      const grid = await createGrid([{ id: 'p1', name: 'Parent', status: 'active', children: [child] }], {
        getRowId: (row: TreeTestRow) => row.id,
        plugins: dirtyTreePlugins('tree-first'),
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      expect(editing.getOriginalRow('c1')?.name).toBe('Alpha');

      grid.updateRow('c1', { name: 'Beta' });
      grid.rows = [{ id: 'p2', name: 'New parent', status: 'active', children: [child] }];
      await nextFrame(2);
      if (acceptance === 'markAsPristine') editing.markAsPristine('p2');
      else editing.markAllPristine();

      expect(editing.isDirty('c1')).toBe(false);
      editing.revertRow('c1');
      expect(child.name).toBe('Beta');
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'keeps the baseline of a child moved out before its old parent is marked pristine (%s)',
    async (registrationOrder) => {
      const child = { id: 'c1', name: 'Alpha', status: 'active' };
      const sibling = { id: 's1', name: 'Sibling', status: 'active' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child, sibling] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      expect(editing.getOriginalRow('c1')?.name).toBe('Alpha');

      parent.children = [sibling];
      grid.rows = [parent, child];
      await nextFrame(2);
      grid.updateRow('c1', { name: 'Beta' });
      editing.markAsPristine('p1');
      // A synced ID change rebuilds the baseline index from the snapshots.
      grid.updateRow('s1', { id: 's2' }, 'sync');

      expect(editing.isDirty('c1')).toBe(true);
      editing.revertRow('c1');
      expect(child.name).toBe('Alpha');
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'drops a removed child field from its shared baseline when the parent is marked pristine (%s)',
    async (registrationOrder) => {
      const child: TreeTestRow = { id: 'c1', name: 'Alpha', status: 'active', details: { note: 'old' } };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      expect(editing.getOriginalRow('c1')?.details?.note).toBe('old');

      delete child.details;
      editing.markAsPristine('p1');

      expect(editing.getOriginalRow('c1')).not.toHaveProperty('details');
      expect(editing.isDirty('c1')).toBe(false);
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'resolves a dotted-field sync owner along the path without indexing the subtree (%s)',
    async (order) => {
      const children = Array.from({ length: 200 }, (_, index) => ({
        id: `c${index}`,
        name: 'Alpha',
        status: 'active',
      }));
      const parent = { id: 'p1', name: 'Parent', status: 'active', details: { note: 'old' }, children };
      let idReads = 0;
      const grid = await createGrid([parent], {
        getRowId: (row: { id: string }) => {
          idReads++;
          return row.id;
        },
        plugins: dirtyTreePlugins(order),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      idReads = 0;
      for (let index = 0; index < 5; index++) grid.updateRow('p1', { 'details.note': `n${index}` }, 'sync');
      grid.updateRow('p1', { 'children.150.status': 'inactive' }, 'sync');

      expect(idReads).toBeLessThan(50);
      expect(editing.getOriginalRow('p1')?.details).toEqual({ note: 'n4' });
      expect(editing.getOriginalRow('c150')?.status).toBe('inactive');
      expect(editing.isDirty('c150')).toBe(false);
    },
  );

  it('resolves an updateRows batch of collapsed siblings without a per-row subtree scan', async () => {
    const children = Array.from({ length: 500 }, (_, index) => ({ id: `c${index}`, name: 'Alpha', status: 'active' }));
    let idReads = 0;
    // Editing is omitted: its eager per-commit `changedRows` detail is tracked by #755.
    const grid = await createGrid([{ id: 'p1', name: 'Parent', status: 'active', children }], {
      getRowId: (row: { id: string }) => {
        idReads++;
        return row.id;
      },
      plugins: [new TreePlugin({ defaultExpanded: false })],
      columns: [{ field: 'name' }, { field: 'status' }],
    });

    idReads = 0;
    grid.updateRows(children.map((row) => ({ id: row.id, changes: { status: 'inactive' } })));

    expect(idReads).toBeLessThan(500 * 20);
    expect(children.every((row) => row.status === 'inactive')).toBe(true);
  });

  it('re-resolves later batch updates after an earlier one replaces a collapsed subtree', async () => {
    const first = { id: 'c1', name: 'Alpha', status: 'active' };
    const second = { id: 'c2', name: 'Alpha', status: 'active' };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [first, second] };
    const grid = await createGrid([parent], {
      getRowId: (row) => row.id,
      plugins: [new TreePlugin({ defaultExpanded: false })],
      columns: [{ field: 'name' }, { field: 'status' }],
    });
    const replacement = { id: 'c1', name: 'Alpha', status: 'active' };

    grid.updateRows([
      { id: 'c2', changes: { name: 'Beta' } },
      { id: 'p1', changes: { children: [replacement, second] } },
      { id: 'c1', changes: { name: 'Gamma' } },
      { id: 'c2', changes: { id: 'c3' } },
      { id: 'c3', changes: { name: 'Delta' } },
      { id: 'c1', changes: { id: 'c2' } },
      { id: 'c2', changes: { status: 'moved' } },
    ]);

    expect(replacement).toMatchObject({ id: 'c2', name: 'Gamma', status: 'moved' });
    expect(first.name).toBe('Alpha');
    expect(second).toMatchObject({ id: 'c3', name: 'Delta', status: 'active' });
  });

  it('re-resolves a grandchild after a batch replaces its collapsed parent under an expanded root', async () => {
    const grandchild = { id: 'g1', name: 'Alpha', status: 'active' };
    const child: TreeTestRow = { id: 'c1', name: 'Child', status: 'active', children: [grandchild] };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const tree = new TreePlugin({ defaultExpanded: false });
    const grid = await createGrid([parent], {
      getRowId: (row) => row.id,
      plugins: [tree],
      columns: [{ field: 'name' }, { field: 'status' }],
    });
    tree.expand('p1');
    await nextFrame(2);
    expect(grid._rows).toHaveLength(2);
    const freshGrandchild = { ...grandchild };
    const freshChild = { ...child, children: [freshGrandchild] };

    // Warm the same-task index first so the stale path is a cached hit.
    expect(grid.query('rows:resolve-source-row', { id: 'g1' })[0]).toBe(grandchild);
    grid.updateRows([
      { id: 'p1', changes: { children: [freshChild] } },
      { id: 'g1', changes: { name: 'Beta' } },
    ]);

    expect(freshGrandchild.name).toBe('Beta');
    expect(grandchild.name).toBe('Alpha');
    expect(grid.query('rows:resolve-source-rows', { ids: ['g1'] })[0].get('g1')).toBe(freshGrandchild);
    // View-scoped getRow follows what is displayed (updateRows does not rebuild the row model).
    expect(grid.getRow('g1')).toBe(grandchild);
  });

  it('does not reuse a cached hit under a root spliced out of sourceRows in the same task', async () => {
    const child = { id: 'c1', name: 'Alpha', status: 'active' };
    const grid = await createGrid([{ id: 'p1', name: 'Parent', status: 'active', children: [child] }], {
      features: { filtering: true, tree: { defaultExpanded: false } } as any,
      columns: [{ field: 'name', filterable: true }, { field: 'status' }],
    });
    grid.getPluginByName('filtering').setFilter('name', { type: 'text', operator: 'equals', value: 'Missing' });
    await nextFrame(2);
    expect(grid._rows).toHaveLength(0);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    try {
      grid.updateRow('c1', { status: 'first' });
      grid.sourceRows.splice(0, 1, { id: 'p2', name: 'Other', status: 'active', children: [] });
      grid.updateRow('c1', { status: 'second' });
    } finally {
      warn.mockRestore();
    }

    expect(child.status).toBe('first');
  });

  it('does not reuse a batch lookup hit for an ID that moved to another collapsed row', async () => {
    const first = { id: 'c1', name: 'Alpha', status: 'active' };
    const second = { id: 'c2', name: 'Alpha', status: 'active' };
    const grid = await createGrid([{ id: 'p1', name: 'Parent', status: 'active', children: [first, second] }], {
      getRowId: (row) => row.id,
      plugins: [new TreePlugin({ defaultExpanded: false })],
      columns: [{ field: 'name' }, { field: 'status' }],
    });

    grid.updateRows([
      { id: 'c2', changes: { id: 'c9' } },
      { id: 'c1', changes: { id: 'c2' } },
      { id: 'c2', changes: { status: 'moved' } },
    ]);

    expect(first).toMatchObject({ id: 'c2', status: 'moved' });
    expect(second).toMatchObject({ id: 'c9', status: 'active' });
  });

  it('re-resolves a filtered-out descendant after rows are replaced in the same task', async () => {
    const child = { id: 'c1', name: 'Alpha', status: 'active' };
    const grid = await createGrid([{ id: 'p1', name: 'Parent', status: 'active', children: [child] }], {
      features: { filtering: true, tree: { defaultExpanded: false } } as any,
      columns: [{ field: 'name', filterable: true }, { field: 'status' }],
    });
    grid.getPluginByName('filtering').setFilter('name', { type: 'text', operator: 'equals', value: 'Missing' });
    await nextFrame(2);
    expect(grid._rows).toHaveLength(0);
    const replacement = { id: 'c1', name: 'Alpha', status: 'active' };

    grid.updateRow('c1', { status: 'first' });
    grid.rows = [{ id: 'p1', name: 'Parent', status: 'active', children: [replacement] }];
    grid.updateRow('c1', { status: 'second' });

    expect(child.status).toBe('first');
    expect(replacement.status).toBe('second');
  });

  it('does not call getRowId on non-row path segments during a dotted sync', async () => {
    const child = { id: 'c1', name: 'Alpha', status: 'active', details: { note: 'old' } };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const grid = await createGrid([parent], {
      getRowId: (row: TreeTestRow) => row.id.toString(),
      plugins: dirtyTreePlugins('tree-first'),
      columns: [{ field: 'name' }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');

    expect(() => grid.updateRow('p1', { 'children.0.status': 'inactive' }, 'sync')).not.toThrow();
    expect(() => grid.updateRow('p1', { 'children.0.details.note': 'new' }, 'sync')).not.toThrow();
    expect(child).toMatchObject({ status: 'inactive', details: { note: 'new' } });
    expect(editing.isDirty('c1')).toBe(false);
  });

  it.each(['tree-first', 'editing-first'] as const)(
    'keeps a moved dirty child original when a new parent is captured around it (%s)',
    async (registrationOrder) => {
      const child = { id: 'c1', name: 'Alpha', status: 'active' };
      const grid = await createGrid([{ id: 'p1', name: 'Parent', status: 'active', children: [child] }], {
        getRowId: (row: TreeTestRow) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      expect(editing.getOriginalRow('c1')?.name).toBe('Alpha');

      grid.updateRow('c1', { name: 'Beta' });
      grid.rows = [{ id: 'p2', name: 'New parent', status: 'active', children: [child] }];
      await nextFrame(2);

      expect(editing.getOriginalRow('p2')?.children?.[0].name).toBe('Alpha');
      editing.revertAll();
      await nextFrame(2);
      expect(grid.getRow('c1')?.name).toBe('Alpha');
      expect(editing.isDirty('c1')).toBe(false);
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'keeps a later-attached grandchild baseline when a new parent is captured (%s)',
    async (registrationOrder) => {
      const child: TreeTestRow = { id: 'c1', name: 'Child', status: 'active', children: [] };
      const grid = await createGrid([child], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      const grandchild = { id: 'g1', name: 'Alpha', status: 'active' };

      grid.updateRow('c1', { children: [grandchild] });
      grid.updateRow('g1', { name: 'Beta' });
      grid.rows = [{ id: 'p1', name: 'Parent', status: 'active', children: [child] }];
      await nextFrame(2);

      expect(editing.isDirty('g1')).toBe(true);
      editing.revertRow('g1');
      expect(grandchild.name).toBe('Alpha');
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'rebaselines a dotted-path sync by live child identity after a local reorder (%s)',
    async (registrationOrder) => {
      const first = { id: 'c1', name: 'First', status: 'active' };
      const second = { id: 'c2', name: 'Second', status: 'active' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [first, second] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      grid.updateRow('p1', { children: [second, first] });
      grid.updateRow('p1', { 'children.0.status': 'inactive' }, 'sync');

      expect(second.status).toBe('inactive');
      expect(editing.getOriginalRow('c1')?.status).toBe('active');
      expect(editing.getOriginalRow('c2')?.status).toBe('inactive');
      editing.revertRow('c1');
      expect(first.status).toBe('active');
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'treats a literal dotted key as a plain field during sync (%s)',
    async (registrationOrder) => {
      const child = { id: 'c1', name: 'Alpha', status: 'active' };
      const parent = { id: 'p1', name: 'Parent', status: 'active', children: [child], 'children.0.name': 'Flat' };
      const grid = await createGrid([parent], {
        getRowId: (row: { id: string }) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      grid.updateRow('p1', { 'children.0.name': 'Beta' }, 'sync');

      expect(child.name).toBe('Alpha');
      expect(editing.getOriginalRow('c1')?.name).toBe('Alpha');
      expect(editing.getOriginalRow('p1')?.['children.0.name']).toBe('Beta');
      editing.revertRow('c1');
      expect(child.name).toBe('Alpha');
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'does not treat a synced metadata object with an ID as a Tree row (%s)',
    async (registrationOrder) => {
      const child = { id: 'c1', name: 'Alpha', status: 'active', details: { note: 'old' } };
      const sibling = { id: 'c2', name: 'Sibling', status: 'active' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child, sibling] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      grid.updateRow('p1', { 'children.0.details': { id: 'c2', note: 'new' } }, 'sync');
      grid.updateRow('p1', { 'children.0.details.note': 'newer' }, 'sync');

      expect(editing.getOriginalRow('c1')?.details).toEqual({ id: 'c2', note: 'newer' });
      expect(editing.getOriginalRow('c2')).not.toHaveProperty('note');
      expect(editing.getOriginalRow('c2')).toMatchObject({ name: 'Sibling', status: 'active' });
      editing.revertRow('c2');
      expect(sibling).toEqual({ id: 'c2', name: 'Sibling', status: 'active' });
    },
  );

  it.each([
    ['tree-first', 'markAllPristine'],
    ['editing-first', 'markAllPristine'],
    ['tree-first', 'markAsPristine'],
    ['editing-first', 'markAsPristine'],
  ] as const)(
    'marks a retained expanded edit row pristine after rows are replaced (%s, %s)',
    async (registrationOrder, acceptance) => {
      const child = { id: 'c1', name: 'Alpha', status: 'active' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins:
          registrationOrder === 'tree-first'
            ? [new TreePlugin({ defaultExpanded: true }), new EditingPlugin({ mode: 'row', dirtyTracking: true })]
            : [new EditingPlugin({ mode: 'row', dirtyTracking: true }), new TreePlugin({ defaultExpanded: true })],
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      editing.beginBulkEdit(1);
      await vi.waitFor(() => expect(grid._activeEditRows).toBe(1));
      grid.rows = [{ ...parent, children: [{ ...child }] }];
      await nextFrame(2);
      expect(grid.getRow('c1')).toBe(child);
      child.name = 'Beta';

      if (acceptance === 'markAllPristine') editing.markAllPristine();
      else editing.markAsPristine('p1');

      expect(editing.isDirty('c1')).toBe(false);
      expect(editing.isDirty('p1')).toBe(false);
      expect(editing.dirty).toBe(false);
      editing.revertRow('c1');
      expect(child.name).toBe('Beta');
    },
  );

  it.each([
    ['tree-first', 'markAllPristine'],
    ['editing-first', 'markAllPristine'],
    ['tree-first', 'markAsPristine'],
    ['editing-first', 'markAsPristine'],
  ] as const)(
    'keeps retained descendants pristine when their retained edit row is accepted (%s, %s)',
    async (registrationOrder, acceptance) => {
      const grandchild = { id: 'g1', name: 'Alpha', status: 'active' };
      const child: TreeTestRow = { id: 'c1', name: 'Child', status: 'active', children: [grandchild] };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
      const tree = new TreePlugin({ defaultExpanded: false });
      const editingPlugin = new EditingPlugin({ mode: 'row', dirtyTracking: true });
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: registrationOrder === 'tree-first' ? [tree, editingPlugin] : [editingPlugin, tree],
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      tree.expand('p1');
      await nextFrame(2);

      editing.beginBulkEdit(1);
      await vi.waitFor(() => expect(grid._activeEditRows).toBe(1));
      grid.rows = [{ ...parent, children: [{ ...child, children: [{ ...grandchild }] }] }];
      await nextFrame(2);
      expect(grid.getRow('g1')).toBe(grandchild);
      grandchild.name = 'Beta';

      if (acceptance === 'markAllPristine') editing.markAllPristine();
      else editing.markAsPristine('p1');

      expect(editing.isDirty('g1')).toBe(false);
      expect(editing.isDirty('c1')).toBe(false);
      expect(editing.isDirty('p1')).toBe(false);
      expect(editing.dirty).toBe(false);
      editing.revertRow('g1');
      expect(grandchild.name).toBe('Beta');
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'captures a baseline for a saved new row under an ID-less parent (%s)',
    async (registrationOrder) => {
      const fresh = { id: 'n1', name: 'New', status: 'active' };
      const grid = await createGrid([{ name: 'Group', status: 'active', children: [fresh] }], {
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      editing.markAsNew('n1');
      // revertAll clears every other tracking set, so only `newRowIds` still names n1.
      editing.revertAll();

      editing.markAllPristine();

      expect(editing.getOriginalRow('n1')?.name).toBe('New');
      fresh.name = 'Changed';
      expect(editing.isDirty('n1')).toBe(true);
      editing.revertRow('n1');
      expect(fresh.name).toBe('New');
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'reaches a child added to a retained expanded edit row after rows are replaced (%s)',
    async (registrationOrder) => {
      const child = { id: 'c1', name: 'Child', status: 'active' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
      const tree = new TreePlugin({ defaultExpanded: true });
      const editingPlugin = new EditingPlugin({ mode: 'row' });
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: registrationOrder === 'tree-first' ? [tree, editingPlugin] : [editingPlugin, tree],
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      editing.beginBulkEdit(0);
      await vi.waitFor(() => expect(grid._activeEditRows).toBe(0));
      grid.rows = [{ ...parent, children: [{ ...child }] }];
      await nextFrame(2);
      expect(grid.getRow('p1')).toBe(parent);
      const added = { id: 'n1', name: 'Alpha', status: 'active' };

      grid.updateRow('p1', { children: [child, added] });
      grid.updateRow('n1', { name: 'Beta' });

      expect(added.name).toBe('Beta');
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'absorbs a moved-in row own snapshot into the retained edit row snapshot (%s)',
    async (registrationOrder) => {
      const child: TreeTestRow = { id: 'c1', name: 'Child', status: 'active' };
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
      const moved: TreeTestRow = { id: 'd1', name: 'Alpha', status: 'active' };
      const tree = new TreePlugin({ defaultExpanded: true });
      const editingPlugin = new EditingPlugin({ mode: 'row', dirtyTracking: true });
      const grid = await createGrid([parent, moved], {
        getRowId: (row) => row.id,
        plugins: registrationOrder === 'tree-first' ? [tree, editingPlugin] : [editingPlugin, tree],
        columns: [{ field: 'name', editable: true }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      grid.updateRow('d1', { name: 'Beta' });

      editing.beginBulkEdit(1);
      await vi.waitFor(() => expect(grid._activeEditRows).toBe(1));
      child.children = [moved];
      grid.rows = [{ ...parent, children: [{ ...child, children: [] }] }];
      await nextFrame(2);
      expect(grid.getRow('c1')).toBe(child);

      editing.markAsPristine('p1');

      expect(editing.getOriginalRow('d1')?.name).toBe('Beta');
      expect(editing.isDirty('d1')).toBe(false);
      moved.name = 'Gamma';
      editing.revertAll();
      // Covered nested rows are restored as clones under their restored ancestor.
      expect(child.children?.[0].name).toBe('Beta');
      expect(editing.isDirty('d1')).toBe(false);
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'does not give a nested new row a baseline when marking its parent pristine (%s)',
    async (registrationOrder) => {
      const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [] };
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      editing.markAsNew('new1');
      grid.updateRow('p1', { children: [{ id: 'new1', name: 'New', status: 'active' }] });
      editing.markAsPristine('p1');

      expect(editing.hasBaseline('new1')).toBe(false);
      expect(editing.getOriginalRow('new1')).toBeUndefined();
      expect(editing.isDirty('new1')).toBe(true);
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'keeps a pristine rewrite of a deep chain linear in row-ID reads (%s)',
    async (registrationOrder) => {
      let row: TreeTestRow = { id: 'r200', name: 'Leaf', status: 'active' };
      for (let index = 199; index >= 0; index--) {
        row = { id: `r${index}`, name: `Row ${index}`, status: 'active', children: [row] };
      }
      let idReads = 0;
      const grid = await createGrid([row], {
        getRowId: (treeRow: { id: string }) => {
          idReads++;
          return treeRow.id;
        },
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      idReads = 0;
      editing.markAllPristine();

      expect(idReads).toBeLessThan(200 * 20);
      expect(editing.getOriginalRow('r200')?.name).toBe('Leaf');
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'snapshots a collapsed descendant chain once when marking all rows pristine (%s)',
    async (registrationOrder) => {
      let row: TreeTestRow = { id: 'r5', name: 'Leaf', status: 'active' };
      for (let index = 4; index >= 0; index--) {
        row = { id: `r${index}`, name: `Row ${index}`, status: 'active', children: [row] };
      }
      const grid = await createGrid([row], {
        getRowId: (treeRow) => treeRow.id,
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');
      const clone = vi.spyOn(globalThis, 'structuredClone');

      try {
        editing.markAllPristine();
        expect(clone).toHaveBeenCalledTimes(1);
      } finally {
        clone.mockRestore();
      }
      expect(editing.getOriginalRow('r5')?.name).toBe('Leaf');
    },
  );

  it.each(['tree-first', 'editing-first'] as const)(
    'captures an ID-less Tree child baseline before a non-column update (%s)',
    async (registrationOrder) => {
      const child = { id: 'c1', name: 'Alpha', status: 'active', note: 'old' };
      const parent = { name: 'Parent', status: 'active', children: [child] };
      const grid = await createGrid([parent], {
        plugins: dirtyTreePlugins(registrationOrder),
        columns: [{ field: 'name' }, { field: 'status' }],
      });
      const editing = grid.getPluginByName('editing');

      grid.updateRow('c1', { note: 'changed' });

      expect(editing.isDirty('c1')).toBe(true);
      editing.revertRow('c1');
      expect(child.note).toBe('old');
    },
  );

  it('does not rebaseline Tree descendants when syncing an unrelated array field', async () => {
    const child = { id: 'c1', name: 'Alpha', status: 'active' };
    const parent: TreeTestRow & { tags: string[] } = {
      id: 'p1',
      name: 'Parent',
      status: 'active',
      children: [child],
      tags: ['old'],
    };
    const grid = await createGrid([parent], {
      plugins: [new EditingPlugin({ dirtyTracking: true }), new TreePlugin({ defaultExpanded: false })],
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');

    grid.updateRow('c1', { name: 'Beta' });
    grid.updateRow('p1', { tags: ['new'] }, 'sync');

    expect(editing.getOriginalRow('c1')?.name).toBe('Alpha');
    expect(editing.isDirty('c1')).toBe(true);
  });

  it('rebaselines synced rows with an empty-string ID', async () => {
    const row = { id: '', name: 'Alpha', status: 'active' };
    const grid = await createGrid([row], {
      features: { editing: { dirtyTracking: true } } as any,
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');

    grid.updateRow('', { name: 'Beta' }, 'sync');

    expect(editing.getOriginalRow('')?.name).toBe('Beta');
    expect(editing.isDirty('')).toBe(false);
    editing.revertAll();
    expect(row.name).toBe('Beta');
  });

  it('reverts a retained child when its snapshotted ancestor is no longer in the grid', async () => {
    const child = { id: 'c1', name: 'Alpha', status: 'active' };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const grid = await createGrid([parent], {
      features: { tree: { defaultExpanded: false }, editing: { dirtyTracking: true } } as any,
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');

    editing.markAllPristine();
    grid.rows = [child];
    await nextFrame(2);
    grid.updateRow('c1', { name: 'Beta' });

    editing.revertAll();
    await nextFrame(2);

    expect(grid.getRow('c1')?.name).toBe('Alpha');
  });

  it('reverts a retained child detached from its still-resolved parent', async () => {
    const child = { id: 'c1', name: 'Alpha', status: 'active' };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const grid = await createGrid([parent], {
      features: { tree: { defaultExpanded: false }, editing: { dirtyTracking: true } } as any,
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');

    editing.markAllPristine();
    parent.children = [];
    grid.rows = [parent, child];
    await nextFrame(2);
    expect(grid.getRow('c1')).toBe(child);
    grid.updateRow('c1', { name: 'Beta' });

    editing.revertAll();
    await nextFrame(2);

    expect(child.name).toBe('Alpha');
  });

  it('removes deleted child keys from ancestor snapshots when marking it pristine', async () => {
    const child: TreeTestRow & { note?: string } = { id: 'c1', name: 'Alpha', status: 'active', note: 'original' };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const grid = await createGrid([parent], {
      features: { tree: { defaultExpanded: false }, editing: { dirtyTracking: true } } as any,
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');

    delete child.note;
    editing.markAsPristine('c1');

    expect(editing.getOriginalRow('p1')?.children?.[0]).not.toHaveProperty('note');
    expect(editing.isDirty('p1')).toBe(false);
    editing.revertAll();
    expect(grid.getRow('c1')).not.toHaveProperty('note');
  });

  it('propagates a pristine grandchild through every detached ancestor snapshot', async () => {
    const grandchild = { id: 'g1', name: 'Alpha', status: 'active' };
    const child: TreeTestRow = { id: 'c1', name: 'Child', status: 'active', children: [grandchild] };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const grid = await createGrid([parent], {
      features: { tree: { defaultExpanded: false }, editing: { dirtyTracking: true } } as any,
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');

    editing.markAllPristine();
    grid.updateRow('g1', { name: 'Beta' });
    editing.markAsPristine('g1');

    expect(editing.getOriginalRow('p1')?.children?.[0].children?.[0].name).toBe('Beta');
    expect(editing.getOriginalRow('c1')?.children?.[0].name).toBe('Beta');

    grid.updateRow('g1', { name: 'Gamma' });
    editing.revertAll();

    expect(grid.getRow('g1')?.name).toBe('Beta');
  });

  it('avoids repeated Tree searches for collapsed descendants during revertAll', async () => {
    const count = 60;
    let childReads = 0;
    const children = Array.from({ length: count }, (_, index) => {
      const row = { id: `c${index}`, name: 'Alpha', status: 'active' };
      Object.defineProperty(row, 'children', {
        configurable: true,
        get: () => {
          childReads++;
          return undefined;
        },
      });
      return row;
    });
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children };
    const grid = await createGrid([parent], {
      features: { tree: { defaultExpanded: false }, editing: { dirtyTracking: true } } as any,
      columns: [{ field: 'name', editable: true }, { field: 'status' }],
    });
    const editing = grid.getPluginByName('editing');
    childReads = 0;

    editing.revertAll();

    expect(childReads).toBeLessThan(count * 5);
  });

  it('resolves many missing history IDs with one Tree source scan per reconciliation', async () => {
    const count = 40;
    let childReads = 0;
    const rows = Array.from({ length: count }, (_, index) => {
      const row = { id: `row-${index}`, name: 'Alpha' };
      Object.defineProperty(row, 'children', {
        configurable: true,
        get: () => {
          childReads++;
          return undefined;
        },
      });
      return row;
    });
    const grid = await createGrid(rows, {
      features: { tree: true, editing: { dirtyTracking: true }, undoRedo: { maxHistorySize: count + 1 } } as any,
      columns: [{ field: 'name', editable: true }],
    });
    const editing = grid.getPluginByName('editing');
    const undoRedo = grid.getPluginByName('undoRedo');
    childReads = 0;

    for (let index = 0; index < count; index++) {
      undoRedo.recordEdit(index, 'name', 'Alpha', 'Beta', `missing-${index}`);
    }

    editing.revertAll();
    await nextFrame(2);

    expect(childReads).toBeLessThan(count * 5);
  });

  it('reverts a dirty child after filtering out its ID-less Tree parent', async () => {
    const child = { id: 'c1', name: 'Alpha', status: 'active' };
    const parent = { name: 'Parent', status: 'active', children: [child] };
    const grid = await createGrid([parent], {
      features: { editing: { dirtyTracking: true }, filtering: true, tree: { defaultExpanded: false } } as any,
      columns: [{ field: 'name', editable: true, filterable: true }, { field: 'status' }],
    });
    const filtering = grid.getPluginByName('filtering');
    const editing = grid.getPluginByName('editing');

    grid.updateRow('c1', { name: 'Beta' });
    expect(editing.isDirty('c1')).toBe(true);

    filtering.setFilter('name', { type: 'text', operator: 'equals', value: 'Missing' });
    await nextFrame(2);
    expect(grid._rows).toHaveLength(0);

    editing.revertAll();
    await nextFrame(2);
    expect(child.name).toBe('Alpha');
  });

  it('getRow resolves descendants from a configured children field', async () => {
    const child = { id: 'c1', name: 'Child', status: 'active' };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', subItems: [child] };
    const grid = await createGrid([parent], {
      getRowId: (row) => row.id,
      features: { tree: { defaultExpanded: false, childrenField: 'subItems' }, editing: true } as any,
      columns: [{ field: 'name' }, { field: 'status' }],
    });

    expect(grid._rows).toHaveLength(1);
    expect(grid.getRow('c1')).toBe(child);
    grid.updateRow('c1', { name: 'Updated' });
    expect(child.name).toBe('Updated');
  });

  it('keeps getRow view-scoped when a collapsed Tree parent is filtered out', async () => {
    const child = { id: 'c1', name: 'Child', status: 'active' };
    const parent: TreeTestRow = { id: 'p1', name: 'Parent', status: 'active', children: [child] };
    const grid = await createGrid([parent], {
      getRowId: (row) => row.id,
      features: { tree: { defaultExpanded: false }, filtering: true } as any,
      columns: [{ field: 'name', filterable: true }, { field: 'status' }],
    });
    const filteringPlugin = grid.getPluginByName?.('filtering') ?? grid.getPluginByName?.('FilteringPlugin');

    expect(filteringPlugin).toBeDefined();
    filteringPlugin.setFilter('name', { type: 'text', operator: 'equals', value: 'Missing' });
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

    expect(grid._rows).toHaveLength(0);
    expect(grid.getRow('c1')).toBeUndefined();
    grid.updateRow('c1', { name: 'Updated' });
    expect(child.name).toBe('Updated');
  });
});

describe('structural updates re-flatten the tree (#1043)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  const node = (id: string, name: string, children?: TreeTestRow[]): TreeTestRow => ({
    id,
    name,
    status: 'active',
    ...(children && { children }),
  });
  const names = (grid: any) => [...grid.querySelectorAll('.data-grid-row')].map((row) => row.textContent.trim());
  const treeGrid = (rows: TreeTestRow[], features = {}) =>
    createGrid(rows, {
      getRowId: (row) => row.id,
      features: { tree: { defaultExpanded: true }, ...features } as any,
      columns: [{ field: 'name', ...('editing' in features && { editable: true }) }],
    });

  it.each([
    ['a replaced children array', (next: TreeTestRow) => ({ children: [next] })],
    ['a replaced children slot', (next: TreeTestRow) => ({ 'children.0': next })],
  ])('shows and resolves the new row after %s', async (_label, changes) => {
    const parent = node('p1', 'Parent', [node('c1', 'Old')]);
    const grid = await treeGrid([parent]);
    const next = node('c1', 'New');

    grid.updateRow('p1', changes(next));
    await nextFrame(2);

    expect(names(grid)).toEqual(['Parent', 'New']);
    expect(grid._rows[1]).toBe(next);
    expect(grid.getRow('c1')).toBe(next);
  });

  it('is pristine once the replaced children are accepted', async () => {
    const grid = await treeGrid([node('p1', 'Parent', [node('c1', 'Old')])], { editing: { dirtyTracking: true } });
    const editing = grid.getPluginByName('editing');

    grid.updateRow('p1', { children: [node('c1', 'New')] });
    await nextFrame(2);
    editing.markAllPristine();
    expect(editing.dirtyRowIds).toEqual([]);

    grid.updateRow('c1', { name: 'Edited' });
    expect(editing.dirtyRowIds).toContain('c1');
    expect(grid.sourceRows[0].children[0].name).toBe('Edited');
  });

  it.each(['cancelled', 'vetoed'])('shows the restored children after a %s row edit', async (outcome) => {
    const parent = node('p1', 'Parent', [node('c1', 'Old')]);
    const grid = await treeGrid([parent], { editing: true });
    const editing = grid.getPluginByName('editing');
    editing.beginBulkEdit(0);
    expect(grid.querySelector('.cell.editing')).not.toBeNull();
    grid.updateRow('p1', { children: [node('c1', 'New')] });
    await nextFrame(2);
    expect(grid._rows[1].name).toBe('New');

    if (outcome === 'vetoed') {
      grid.addEventListener('row-commit', (event: Event) => event.preventDefault());
      editing.commitActiveRowEdit();
    } else {
      editing.cancelActiveRowEdit();
    }
    await nextFrame(2);

    expect(names(grid)).toEqual(['Parent', 'Old']);
    expect(grid._rows[1]).toBe(parent.children?.[0]);
  });

  it('does not rebuild when a cancelled edit leaves the replaced children in place', async () => {
    const grid = await treeGrid([node('p1', 'Parent', [node('c1', 'Old')])], { editing: true });
    const editing = grid.getPluginByName('editing');
    grid.updateRow('p1', { 'children.0': node('c1', 'Interim') });
    grid.updateRow('p1', { children: [node('c1', 'New')] });
    await nextFrame(2);
    const processRows = vi.spyOn(grid.getPluginByName('tree'), 'processRows');

    editing.beginBulkEdit(0);
    expect(grid.querySelector('.cell.editing')).not.toBeNull();
    editing.cancelActiveRowEdit();
    await nextFrame(2);

    expect(processRows).not.toHaveBeenCalled();
    expect(names(grid)).toEqual(['Parent', 'New']);
  });

  it.each([null, undefined])('drops a child whose slot is set to %s', async (removed) => {
    const grid = await treeGrid([node('p1', 'Parent', [node('c1', 'First'), node('c2', 'Second')])]);

    grid.updateRow('p1', { 'children.0': removed });
    await nextFrame(2);

    expect(names(grid)).toEqual(['Parent', 'Second']);
  });

  it('drops a cleared child that has no row ID', async () => {
    const child = { name: 'Old', status: 'active' } as TreeTestRow;
    const grid = await treeGrid([node('p1', 'Parent', [child])]);

    grid.updateRow('p1', { 'children.0': null });
    await nextFrame(2);

    expect(names(grid)).toEqual(['Parent']);
    expect(grid.querySelector('.tree-toggle')).toBeNull();
  });

  it('expands and moves rows next to a cleared slot', async () => {
    const parent = node('p1', 'Parent', [
      node('c1', 'First'),
      node('c2', 'Second', [node('g1', 'Nested')]),
      node('c3', 'Third'),
    ]);
    const grid = await treeGrid([parent]);
    const tree = grid.getPluginByName('tree');
    grid.updateRow('p1', { 'children.0': null });

    tree.collapseAll();
    tree.expandToKey('g1');
    await nextFrame(2);
    expect(names(grid)).toEqual(['Parent', 'Second', 'Nested', 'Third']);

    tree.collapseAll();
    await nextFrame(2);
    tree.expandAll();
    await nextFrame(2);
    expect(names(grid)).toEqual(['Parent', 'Second', 'Nested', 'Third']);

    const [, second, , third] = grid._rows;
    const [moved] = grid.query('rows:resolve-move', { op: 'move', row: third, target: second, position: 'before' });
    expect(moved.rows[0].children.filter(Boolean)).toEqual([third, second]);
  });

  it('keeps fallback keys unique after a slot is cleared', async () => {
    const child = (_id: string) => ({ _id, name: _id, status: 'active' });
    const grid = await createGrid([{ ...node('p1', 'Parent'), children: [child('a'), child('b')] }], {
      features: { tree: { defaultExpanded: true } } as any,
      columns: [{ field: 'name' }],
    });

    grid.updateRow('p1', { 'children.0': null });
    grid.updateRow('p1', { 'children.2': child('c') });
    await nextFrame(2);

    expect(names(grid)).toEqual(['Parent', 'b', 'c']);
    const keys = grid
      .getPluginByName('tree')
      .getFlattenedRows()
      .map((row: { key: string }) => row.key);
    expect(new Set(keys).size).toBe(3);
  });

  it.each([
    ['replaced', node('c1', 'New'), ['Parent', 'New']],
    ['cleared', null, ['Parent']],
  ])('shows a %s child slot again after the edit that restores it is cancelled', async (_label, value, during) => {
    const parent = node('p1', 'Parent', [node('c1', 'Old')]);
    const grid = await createGrid([parent], {
      getRowId: (row: TreeTestRow) => row.id,
      features: { tree: { defaultExpanded: true }, editing: true } as any,
      columns: [
        { field: 'name', editable: true },
        { field: 'children.0.name', editable: true },
      ],
    } as any);
    const editing = grid.getPluginByName('editing');
    editing.beginBulkEdit(0);
    grid.updateRow('p1', { 'children.0': value });
    await nextFrame(2);
    expect(grid._rows.map((row: TreeTestRow) => row.name)).toEqual(during);

    editing.cancelActiveRowEdit();
    await nextFrame(2);

    expect(parent.children?.[0]?.name).toBe('Old');
    expect(grid._rows[1]).toBe(parent.children?.[0]);
  });

  it('shows the restored children of a nested row edited while its ancestor is updated', async () => {
    const child = node('c1', 'Child', [node('g1', 'Old')]);
    const grid = await treeGrid([node('p1', 'Parent', [child])], { editing: true });
    const editing = grid.getPluginByName('editing');
    editing.beginBulkEdit(1);
    grid.updateRow('p1', { 'children.0.children': [node('g1', 'New')] });
    await nextFrame(2);
    expect(grid._rows[2].name).toBe('New');

    editing.cancelActiveRowEdit();
    await nextFrame(2);

    expect(names(grid)).toEqual(['Parent', 'Child', 'Old']);
    expect(grid._rows[2]).toBe(child.children?.[0]);
  });

  it.each([
    ['a mid-level row', 'c1', 'children.0.children.0.children'],
    ['a row without an ID', undefined, 'children.0.children'],
  ])('shows the restored children after cancelling an edit of %s', async (_label, id, field) => {
    const leaf = node('l1', 'Old');
    const inner = id ? [node('g1', 'Nested', [leaf])] : [leaf];
    const edited = { ...(id && { id }), name: 'Edited', status: 'active', children: inner } as TreeTestRow;
    const grid = await createGrid([node('p1', 'Parent', [edited])], {
      features: { tree: { defaultExpanded: true }, editing: true } as any,
      columns: [
        { field: 'name', editable: true },
        { field: 'children.0.children.0.name', editable: true },
      ],
    });
    const editing = grid.getPluginByName('editing');
    editing.beginBulkEdit(1);
    grid.updateRow('p1', { [field]: [node('l1', 'New')] });
    await nextFrame(2);
    expect(grid._rows.at(-1).name).toBe('New');

    editing.cancelActiveRowEdit();
    await nextFrame(2);

    expect(grid._rows.at(-1)).toBe(leaf);
  });

  it.each(['nested write', 'nested cancel'])('does not rebuild on an unchanged edit after a %s', async (earlier) => {
    const grid = await treeGrid([node('p1', 'Parent', [node('c1', 'Child', [node('g1', 'Old')])])], { editing: true });
    const editing = grid.getPluginByName('editing');
    if (earlier === 'nested cancel') editing.beginBulkEdit(1);
    grid.updateRow('p1', { 'children.0.children': [node('g1', 'First')] });
    if (earlier === 'nested cancel') editing.cancelActiveRowEdit();
    else grid.updateRow('c1', { children: [node('g1', 'Second')] });
    await nextFrame(2);
    const processRows = vi.spyOn(grid.getPluginByName('tree'), 'processRows');

    editing.beginBulkEdit(0);
    editing.cancelActiveRowEdit();
    await nextFrame(2);

    expect(processRows).not.toHaveBeenCalled();
  });

  it.each(['selection-first', 'tree-first'])(
    'shows the restored children when a selection listener replaced them as the edit opened (%s)',
    async (order) => {
      const parent = node('p1', 'Parent', [node('c1', 'Old')]);
      const plugins = [new SelectionPlugin({ mode: 'row' }), new TreePlugin({ defaultExpanded: true })];
      const grid = await createGrid([parent], {
        getRowId: (row) => row.id,
        columns: [{ field: 'name', editable: true }],
        plugins: [new EditingPlugin(), ...(order === 'tree-first' ? plugins.reverse() : plugins)],
      });
      const editing = grid.getPluginByName('editing');
      grid.addEventListener('selection-change', () => grid.updateRow('p1', { children: [node('c1', 'New')] }), {
        once: true,
      });
      editing.beginBulkEdit(0);
      await nextFrame(2);
      expect(grid._rows[1].name).toBe('New');

      editing.cancelActiveRowEdit();
      await nextFrame(2);

      expect(grid._rows[1]).toBe(parent.children?.[0]);
    },
  );

  it('keeps inserted rows in place when a cancel restores the children already shown', async () => {
    const original = [node('c1', 'Child')];
    const grid = await treeGrid([node('p1', 'Parent', original)], { editing: true });
    const editing = grid.getPluginByName('editing');
    editing.beginBulkEdit(0);
    grid.updateRow('p1', { children: [node('c1', 'Interim')] });
    await nextFrame(2);
    grid.updateRow('p1', { children: original });
    await nextFrame(2);
    await grid.insertRow(0, node('n1', 'Inserted'), false);

    editing.cancelActiveRowEdit();
    await nextFrame(2);

    expect(grid._rows.map((row: TreeTestRow) => row.id)).toEqual(['n1', 'p1', 'c1']);
  });

  it.each([true, false])(
    'shows the restored children after a cancel when they were emptied (expanded: %s)',
    async (expanded) => {
      const grid = await treeGrid([node('p1', 'Parent', [node('c1', 'Old')])], {
        tree: { defaultExpanded: expanded },
        editing: true,
      });
      const editing = grid.getPluginByName('editing');
      editing.beginBulkEdit(0);
      grid.updateRow('p1', { children: [] });
      await nextFrame(2);
      expect(grid.getPluginByName('tree').getFlattenedRows()).toEqual([]);

      editing.cancelActiveRowEdit();
      await nextFrame(3);

      expect(names(grid)).toEqual(expanded ? ['Parent', 'Old'] : ['Parent']);
      expect(grid.querySelector('.tree-toggle')).not.toBeNull();
    },
  );

  it.each(['cancelled', 'vetoed'])('shows the replacement of an edited row after its edit is %s', async (outcome) => {
    const parent = node('p1', 'Parent', [node('c1', 'Old')]);
    const grid = await treeGrid([parent], { editing: true });
    const editing = grid.getPluginByName('editing');
    editing.beginBulkEdit(1);
    const next = node('c1', 'New');
    grid.updateRow('p1', { children: [next] });
    await nextFrame(2);
    expect(grid._rows[1].name).toBe('Old');

    if (outcome === 'vetoed') {
      grid.addEventListener('row-commit', (event: Event) => event.preventDefault());
      editing.commitActiveRowEdit();
    } else {
      editing.cancelActiveRowEdit();
    }
    await nextFrame(2);

    expect(grid._rows[1]).toBe(next);
    expect(names(grid)).toEqual(['Parent', 'New']);
  });

  it('shows an edited row again when the cancel restores the children its filter matches', async () => {
    const grid = await createGrid(
      [node('p1', 'Parent', [node('c1', 'Old')]), node('p2', 'Other', [node('c2', 'Old')])],
      {
        getRowId: (row) => row.id,
        features: { tree: { defaultExpanded: true }, editing: true, filtering: true } as any,
        columns: [
          { field: 'name', editable: true },
          { field: 'children.0.name', filterable: true },
        ],
      },
    );
    grid.getPluginByName('filtering').setFilter('children.0.name', { type: 'text', operator: 'equals', value: 'Old' });
    await nextFrame(2);
    grid.getPluginByName('editing').beginBulkEdit(0);

    grid.updateRow('p1', { children: [node('c1', 'New')] });
    await nextFrame(2);
    expect(grid._rows.map((row: TreeTestRow) => row.id)).toEqual(['p2', 'c2']);

    // Editing cancels the edit of a row that left the view in a timeout.
    await vi.waitFor(() => {
      expect(grid.sourceRows[0].children[0].name).toBe('Old');
      expect(grid._rows.map((row: TreeTestRow) => row.id)).toEqual(['p1', 'c1', 'p2', 'c2']);
    });
  });

  it('turns flat data into a tree when a row gains children', async () => {
    const grid = await treeGrid([node('p1', 'Parent')]);

    grid.updateRow('p1', { children: [node('c1', 'Child')] });
    await nextFrame(2);
    expect(grid.querySelector('.tree-toggle')).not.toBeNull();

    grid.getPluginByName('tree').expand('p1');
    await nextFrame(2);
    expect(names(grid)).toEqual(['Parent', 'Child']);
  });

  it('keeps value updates on the cheap path and inserted rows in place', async () => {
    const grid = await treeGrid([node('p1', 'Parent', [node('c1', 'Child')])]);
    const inserted = node('n1', 'Inserted');
    await grid.insertRow(0, inserted, false);
    const processRows = vi.spyOn(grid.getPluginByName('tree'), 'processRows');

    grid.updateRows([
      { id: 'p1', changes: { status: 'done', 'children.0.name': 'Renamed', 'children.01': { id: 'meta' } } },
      { id: 'n1', changes: { name: 'Inserted 2' } },
    ]);
    await nextFrame(2);

    expect(processRows).not.toHaveBeenCalled();
    expect(names(grid)).toEqual(['Inserted 2', 'Parent', 'Renamed']);
  });

  it('ignores structural changes bubbling up from a nested grid', async () => {
    const grid = await treeGrid([node('p1', 'Parent', [node('c1', 'Child')])]);
    const nested = await treeGrid([node('p1', 'Nested', [node('c1', 'Old')])]);
    grid.querySelector('.data-grid-row').appendChild(nested);
    await nextFrame(2);
    const processRows = vi.spyOn(grid.getPluginByName('tree'), 'processRows');

    nested.updateRow('p1', { children: [node('c1', 'New')] });
    await nextFrame(2);

    expect(processRows).not.toHaveBeenCalled();
    expect(nested._rows[1].name).toBe('New');
  });
});
