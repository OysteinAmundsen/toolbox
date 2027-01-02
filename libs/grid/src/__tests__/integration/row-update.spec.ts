/**
 * Tests for the Row Update API (updateRow, updateRows, getRow, getRowId)
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import '../../index';
import type { GridConfig } from '../../lib/core/types';
import { BaseGridPlugin, type PluginQuery } from '../../lib/core/plugin/base-plugin';
import { EditingPlugin } from '../../lib/plugins/editing/editing-plugin';
import { MasterDetailPlugin } from '../../lib/plugins/master-detail/master-detail-plugin';
import { TreePlugin } from '../../lib/plugins/tree/tree-plugin';
import { nextFrame } from '../../../test/helpers';

// Test data type
interface TestRow {
  id: string;
  name: string;
  status: string;
  count: number;
}

// Helper to create and wait for grid
async function createGrid<T>(rows: T[], config?: Partial<GridConfig<T>>) {
  const grid = document.createElement('tbw-grid') as any;
  // Set config BEFORE rows so getRowId is available when row ID map is built
  if (config) {
    grid.gridConfig = config;
  }
  grid.rows = rows;
  document.body.appendChild(grid);
  await grid.ready();
  return grid;
}

describe('Row Update API', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  describe('getRowId', () => {
    it('uses configured getRowId function', async () => {
      const rows: TestRow[] = [{ id: 'r1', name: 'Alice', status: 'active', count: 10 }];
      const grid = await createGrid(rows, {
        getRowId: (row) => `custom-${row.id}`,
      });

      expect(grid.getRowId(rows[0])).toBe('custom-r1');
    });

    it('falls back to row.id when getRowId not configured', async () => {
      const rows: TestRow[] = [{ id: 'r1', name: 'Alice', status: 'active', count: 10 }];
      const grid = await createGrid(rows);

      expect(grid.getRowId(rows[0])).toBe('r1');
    });

    it('falls back to row._id when no id field', async () => {
      const rows = [{ _id: 'mongo-123', name: 'Bob' }];
      const grid = await createGrid(rows);

      expect(grid.getRowId(rows[0])).toBe('mongo-123');
    });

    it('throws when no ID can be determined', async () => {
      const rows = [{ name: 'NoId' }];
      const grid = await createGrid(rows);

      expect(() => grid.getRowId(rows[0])).toThrow('Cannot determine row ID');
    });
  });

  describe('getRow', () => {
    it('returns row by ID', async () => {
      const rows: TestRow[] = [
        { id: 'r1', name: 'Alice', status: 'active', count: 10 },
        { id: 'r2', name: 'Bob', status: 'pending', count: 20 },
      ];
      const grid = await createGrid(rows);

      const row = grid.getRow('r2');
      expect(row).toBeDefined();
      expect(row.name).toBe('Bob');
    });

    it('returns undefined for unknown ID', async () => {
      const rows: TestRow[] = [{ id: 'r1', name: 'Alice', status: 'active', count: 10 }];
      const grid = await createGrid(rows);

      expect(grid.getRow('unknown')).toBeUndefined();
    });

    it('uses custom getRowId for lookup', async () => {
      const rows: TestRow[] = [{ id: 'r1', name: 'Alice', status: 'active', count: 10 }];
      const grid = await createGrid(rows, {
        getRowId: (row) => `prefix-${row.id}`,
      });

      expect(grid.getRow('r1')).toBeUndefined();
      expect(grid.getRow('prefix-r1')?.name).toBe('Alice');
    });
  });

  describe('updateRow', () => {
    it('updates row in-place', async () => {
      const rows: TestRow[] = [{ id: 'r1', name: 'Alice', status: 'active', count: 10 }];
      const grid = await createGrid(rows);

      grid.updateRow('r1', { status: 'inactive', count: 15 });

      expect(rows[0].status).toBe('inactive');
      expect(rows[0].count).toBe(15);
      expect(rows[0].name).toBe('Alice'); // Unchanged
    });

    it('emits cell-change for each changed field', async () => {
      const rows: TestRow[] = [{ id: 'r1', name: 'Alice', status: 'active', count: 10 }];
      const grid = await createGrid(rows);

      const changes: any[] = [];
      grid.on('cell-change', (detail: any) => changes.push(detail));

      grid.updateRow('r1', { status: 'inactive', count: 15 });

      expect(changes).toHaveLength(2);
      expect(changes[0].field).toBe('status');
      expect(changes[0].oldValue).toBe('active');
      expect(changes[0].newValue).toBe('inactive');
      expect(changes[0].source).toBe('api');
      expect(changes[0].rowId).toBe('r1');

      expect(changes[1].field).toBe('count');
      expect(changes[1].oldValue).toBe(10);
      expect(changes[1].newValue).toBe(15);
    });

    it('does not emit for unchanged fields', async () => {
      const rows: TestRow[] = [{ id: 'r1', name: 'Alice', status: 'active', count: 10 }];
      const grid = await createGrid(rows);

      const changes: any[] = [];
      grid.on('cell-change', (detail: any) => changes.push(detail));

      grid.updateRow('r1', { status: 'active' }); // Same value

      expect(changes).toHaveLength(0);
    });

    it('warns (does not throw) for unknown row ID', async () => {
      const rows: TestRow[] = [{ id: 'r1', name: 'Alice', status: 'active', count: 10 }];
      const grid = await createGrid(rows);

      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      expect(() => grid.updateRow('unknown', { status: 'x' })).not.toThrow();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('Row with ID "unknown" not found'));
      warn.mockRestore();
    });

    it('respects source parameter', async () => {
      const rows: TestRow[] = [{ id: 'r1', name: 'Alice', status: 'active', count: 10 }];
      const grid = await createGrid(rows);

      const changes: any[] = [];
      grid.on('cell-change', (detail: any) => changes.push(detail));

      grid.updateRow('r1', { status: 'cascade-updated' }, 'cascade');

      expect(changes[0].source).toBe('cascade');
    });

    it('uses custom getRowId for lookup', async () => {
      const rows: TestRow[] = [{ id: 'r1', name: 'Alice', status: 'active', count: 10 }];
      const grid = await createGrid(rows, {
        getRowId: (row) => `custom-${row.id}`,
      });

      grid.updateRow('custom-r1', { status: 'updated' });
      expect(rows[0].status).toBe('updated');
    });
  });

  describe('updateRows', () => {
    it('updates multiple rows in single call', async () => {
      const rows: TestRow[] = [
        { id: 'r1', name: 'Alice', status: 'active', count: 10 },
        { id: 'r2', name: 'Bob', status: 'active', count: 20 },
        { id: 'r3', name: 'Carol', status: 'active', count: 30 },
      ];
      const grid = await createGrid(rows);

      grid.updateRows([
        { id: 'r1', changes: { status: 'shipped' } },
        { id: 'r3', changes: { status: 'shipped', count: 35 } },
      ]);

      expect(rows[0].status).toBe('shipped');
      expect(rows[1].status).toBe('active'); // Unchanged
      expect(rows[2].status).toBe('shipped');
      expect(rows[2].count).toBe(35);
    });

    it('applies the changes as passed, even when a cell-change listener edits that object', async () => {
      const rows: TestRow[] = [{ id: 'r1', name: 'Alice', status: 'active', count: 10 }];
      const grid = await createGrid(rows);
      const patch = { status: 'shipped', count: 11 };
      grid.on('cell-change', () => {
        patch.count = 99;
      });

      grid.updateRows([{ id: 'r1', changes: patch }]);

      expect(rows[0].count).toBe(11);
    });

    it('emits cell-change for all changed fields', async () => {
      const rows: TestRow[] = [
        { id: 'r1', name: 'Alice', status: 'active', count: 10 },
        { id: 'r2', name: 'Bob', status: 'active', count: 20 },
      ];
      const grid = await createGrid(rows);

      const changes: any[] = [];
      grid.on('cell-change', (detail: any) => changes.push(detail));

      grid.updateRows([
        { id: 'r1', changes: { status: 'shipped' } },
        { id: 'r2', changes: { status: 'shipped', count: 25 } },
      ]);

      expect(changes).toHaveLength(3); // 1 for r1, 2 for r2
      expect(changes.map((c) => c.rowId)).toEqual(['r1', 'r2', 'r2']);
    });

    it('warns (does not throw) for unknown row ID and still updates the valid rows', async () => {
      const rows: TestRow[] = [{ id: 'r1', name: 'Alice', status: 'active', count: 10 }];
      const grid = await createGrid(rows);

      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      expect(() =>
        grid.updateRows([
          { id: 'r1', changes: { status: 'ok' } },
          { id: 'unknown', changes: { status: 'bad' } },
        ]),
      ).not.toThrow();
      expect(rows[0].status).toBe('ok');
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('Row with ID "unknown" not found'));
      warn.mockRestore();
    });

    it("skips an unknown row ID silently for source 'history' (undo/redo of a deleted row)", async () => {
      const rows: TestRow[] = [{ id: 'r1', name: 'Alice', status: 'active', count: 10 }];
      const grid = await createGrid(rows);

      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      grid.updateRow('gone', { status: 'x' }, 'history');
      grid.updateRows(
        [
          { id: 'r1', changes: { status: 'ok' } },
          { id: 'gone', changes: { status: 'x' } },
        ],
        'history',
      );
      expect(rows[0].status).toBe('ok');
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    });
  });

  describe('_syncRows (framework adapter value-only sync, #1080)', () => {
    const cellText = (grid: HTMLElement, field: string) =>
      [...grid.querySelectorAll(`.data-grid-row .cell[data-field="${field}"]`)].map((cell) => cell.textContent);

    it('takes the new row objects and never writes into the previous ones', async () => {
      const original: TestRow[] = [
        { id: 'r1', name: 'Alice', status: 'active', count: 10 },
        { id: 'r2', name: 'Bob', status: 'active', count: 20 },
      ];
      const grid = await createGrid(original, { getRowId: (row: TestRow) => row.id });
      const optimistic = [{ ...original[0], status: 'shipped' }, original[1]];

      grid._syncRows(optimistic, [{ id: 'r1', row: optimistic[0] }]);
      await nextFrame(2);

      expect(original[0].status).toBe('active');
      expect(grid.sourceRows).toBe(optimistic);
      expect(cellText(grid, 'status')).toEqual(['shipped', 'active']);

      // Passing the earlier array back (rollback) shows its values again.
      grid._syncRows(original, [{ id: 'r1', row: original[0] }]);
      await nextFrame(2);

      expect(optimistic[0].status).toBe('shipped');
      expect(cellText(grid, 'status')).toEqual(['active', 'active']);
    });

    it("emits 'sync' cell-change with the new row for each changed field", async () => {
      const rows: TestRow[] = [{ id: 'r1', name: 'Alice', status: 'active', count: 10 }];
      const grid = await createGrid(rows, { getRowId: (row: TestRow) => row.id });
      const changes: any[] = [];
      grid.on('cell-change', (detail: any) => changes.push(detail));
      const next = { ...rows[0], status: 'shipped', count: 11 };

      grid._syncRows([next], [{ id: 'r1', row: next }]);

      expect(changes.map(({ field, oldValue, newValue, source }) => [field, oldValue, newValue, source])).toEqual([
        ['status', 'active', 'shipped', 'sync'],
        ['count', 10, 11, 'sync'],
      ]);
      expect(changes.every((change) => change.row === next && change.rowId === 'r1')).toBe(true);
    });

    it('lets a cascading updateRow in a cell-change listener write into the new row', async () => {
      const rows: TestRow[] = [{ id: 'r1', name: 'Alice', status: 'active', count: 10 }];
      const grid = await createGrid(rows, { getRowId: (row: TestRow) => row.id });
      grid.on('cell-change', ({ rowId, field, source }: any) => {
        if (field === 'count' && source === 'sync') grid.updateRow(rowId, { status: 'recount' }, 'cascade');
      });
      const next = { ...rows[0], count: 11 };

      grid._syncRows([next], [{ id: 'r1', row: next }]);
      await nextFrame(2);

      expect(rows[0].status).toBe('active');
      expect(next.status).toBe('recount');
      expect(cellText(grid, 'status')).toEqual(['recount']);
    });

    it('keeps the view order until the rebuild, so rowIndex points at the synced row', async () => {
      const rows: TestRow[] = [
        { id: 'r1', name: 'A', status: 'x', count: 1 },
        { id: 'r2', name: 'B', status: 'x', count: 2 },
      ];
      const grid = await createGrid(rows, { getRowId: (row: TestRow) => row.id, sortable: true });
      grid.sort('name', 'desc');
      await nextFrame(2);
      const seen: unknown[] = [];
      grid.on('cell-change', ({ row, rowIndex }: any) => seen.push(grid.rows[rowIndex] === row));
      const next = [rows[0], { ...rows[1], count: 3 }];

      grid._syncRows(next, [{ id: 'r2', row: next[1] }]);

      expect(seen).toEqual([true]);
    });

    it('snapshots the host values, so a cascade from a listener is not reported as sync', async () => {
      const rows: TestRow[] = [
        { id: 'r1', name: 'A', status: 'x', count: 1 },
        { id: 'r2', name: 'B', status: 'x', count: 1 },
      ];
      const grid = await createGrid(rows, { getRowId: (row: TestRow) => row.id });
      const changes: string[] = [];
      const synced: unknown[] = [];
      grid.on('cell-change', ({ rowId, field, source, changes: detail }: any) => {
        changes.push(`${rowId}.${field}:${source}`);
        if (rowId === 'r2' && source === 'sync') synced.push(detail);
        if (field === 'count' && source === 'sync') grid.updateRow('r2', { status: 'cascaded' }, 'cascade');
      });
      const next = [
        { ...rows[0], count: 2 },
        { ...rows[1], name: 'C' },
      ];

      grid._syncRows(next, [
        { id: 'r1', row: next[0] },
        { id: 'r2', row: next[1] },
      ]);

      expect(changes).toEqual(['r1.count:sync', 'r2.status:cascade', 'r2.name:sync']);
      expect(synced).toEqual([{ ...rows[1], name: 'C' }]);
    });

    it('treats an inherited key as absent and never calls getRowId on a replacement', async () => {
      const prev = Object.assign(Object.create({ note: undefined }), { key: 'A', id: 'a' });
      // The resolver the grid still has cannot read the replacement (getRowId changes with it).
      const grid = await createGrid([prev], { getRowId: (row: any) => row.key.toLowerCase() });
      const fields: string[] = [];
      grid.on('cell-change', ({ field }: any) => fields.push(field));
      const next = { id: 'a', note: undefined };

      expect(() => grid._syncRows([next], [{ id: 'a', row: next }])).not.toThrow();
      expect(fields).toEqual(['key', 'note']);
      // Swapped into the view by the adapter's match, not the grid's (stale) resolver.
      expect(grid._rows[0]).toBe(next);
    });

    it('snapshots which keys the host dropped before a cascade can add them back', async () => {
      const rows = [
        { id: 'a', n: 1 },
        { id: 'b', note: undefined as string | undefined },
      ];
      const grid = await createGrid(rows, { getRowId: (row: any) => row.id });
      const changes: string[] = [];
      grid.on('cell-change', ({ rowId, field, source }: any) => {
        changes.push(`${rowId}.${field}:${source}`);
        if (rowId === 'a' && source === 'sync') grid.updateRow('b', { note: 'derived' }, 'cascade');
      });
      const next = [{ id: 'a', n: 2 }, { id: 'b' }];

      grid._syncRows(next, [
        { id: 'a', row: next[0] },
        { id: 'b', row: next[1] },
      ]);

      expect(changes).toEqual(['a.n:sync', 'b.note:cascade', 'b.note:sync']);
    });

    it('keeps the view order until the ROWS rebuild, not just until the next microtask', async () => {
      const rows: TestRow[] = [
        { id: 'r1', name: 'A', status: 'x', count: 1 },
        { id: 'r2', name: 'B', status: 'x', count: 2 },
      ];
      const grid = await createGrid(rows, { getRowId: (row: TestRow) => row.id, sortable: true });
      grid.sort('name', 'desc');
      await nextFrame(2);
      const next = [rows[0], { ...rows[1], count: 3 }];

      grid._syncRows(next, [{ id: 'r2', row: next[1] }]);
      await Promise.resolve();

      expect(grid.rows).toEqual([next[1], next[0]]);
      expect(grid.rows[0]).toBe(next[1]);
    });

    it('keeps a master-detail panel open when its row is replaced, rendered from the new row', async () => {
      const plugin = new MasterDetailPlugin({ detailRenderer: (row: any) => `detail ${row.name}` });
      const rows = [{ id: 'a', name: 'A' }];
      const grid = await createGrid(rows, { getRowId: (row: any) => row.id, plugins: [plugin] });
      plugin.expand(0);
      await nextFrame(2);
      const next = [{ id: 'a', name: 'A2' }];

      grid._syncRows(next, [{ id: 'a', row: next[0] }]);
      await nextFrame(2);

      expect(plugin.isExpanded(0)).toBe(true);
      expect(grid.textContent).toContain('detail A2');
      expect(grid.textContent).not.toContain('detail A ');
    });

    it('keeps the master-detail panel of a row in active row edit that a host sync replaces', async () => {
      const md = new MasterDetailPlugin({ detailRenderer: (row: any) => `detail ${row.name}` });
      const editing = new EditingPlugin({ editOn: 'click' });
      const grid = await createGrid([{ id: 'a', name: 'A' }], {
        columns: [{ field: 'name', editable: true }],
        getRowId: (row: any) => row.id,
        plugins: [editing, md],
      });
      md.expand(0);
      await nextFrame(2);
      editing.beginBulkEdit(0);
      await nextFrame(2);

      const next = [{ id: 'a', name: 'A2' }];
      grid._syncRows(next, [{ id: 'a', row: next[0] }]);
      await nextFrame(2);
      expect(md.isExpanded(0)).toBe(true);
      editing.commitActiveRowEdit();
      await nextFrame(2);
      expect(md.isExpanded(0)).toBe(true);
    });

    it('keeps the master-detail expansion of a row that is filtered out during the sync', async () => {
      let hidden = false;
      class HideA extends BaseGridPlugin {
        readonly name = 'hideA';
        override processRows(input: readonly any[]): any[] {
          return hidden ? input.filter((row) => row.id !== 'a') : [...input];
        }
      }
      const plugin = new MasterDetailPlugin({ detailRenderer: (row: any) => `detail ${row.name}` });
      const rows = [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ];
      const grid = await createGrid(rows, { getRowId: (row: any) => row.id, plugins: [new HideA(), plugin] });
      plugin.expand(0);
      hidden = true;
      grid.requestRender();
      await nextFrame(2);

      const next = [{ id: 'a', name: 'A2' }, rows[1]];
      const scan = vi.spyOn(grid, '_getSourceRowEntry');
      grid._syncRows(next, [{ id: 'a', row: next[0] }]);
      await nextFrame(2);
      expect(scan).toHaveBeenCalledTimes(1); // core's own lookup; MasterDetail uses one shared index
      hidden = false;
      grid.requestRender();
      await nextFrame(2);

      expect(plugin.getExpandedRows()).toEqual([0]);
    });

    it('animates a master-detail panel expanded just before its row is replaced', async () => {
      const plugin = new MasterDetailPlugin({ detailRenderer: (row: any) => `detail ${row.name}` });
      const animate = vi.spyOn(plugin as any, 'animateExpand');
      const grid = await createGrid([{ id: 'a', name: 'A' }], { getRowId: (row: any) => row.id, plugins: [plugin] });
      plugin.expand(0);
      const next = [{ id: 'a', name: 'A2' }];

      grid._syncRows(next, [{ id: 'a', row: next[0] }]);
      await nextFrame(2);

      expect(animate).toHaveBeenCalledWith(expect.anything(), next[0], 0);
    });

    it('keeps the master-detail expansion of a row under a collapsed Tree parent', async () => {
      const md = new MasterDetailPlugin({ detailRenderer: (row: any) => `detail ${row.name}` });
      const tree = new TreePlugin({ defaultExpanded: true });
      const parent = { id: 'p', name: 'P', children: [{ id: 'c', name: 'C' }] };
      const grid = await createGrid([parent], { getRowId: (row: any) => row.id, plugins: [tree, md] });
      await nextFrame(2);
      md.expand(1);
      tree.collapseAll();
      await nextFrame(2);

      const next = { ...parent, children: [{ id: 'c', name: 'C2' }] };
      grid._syncRows([next], [{ id: 'p', row: next }]);
      await nextFrame(2);
      tree.expandAll();
      await nextFrame(2);

      expect(md.getExpandedRows()).toEqual([1]);
    });

    it('swaps replaced Tree descendants into the view before a cascade reaches them', async () => {
      const child = { id: 'c', name: 'old' };
      const parent = { id: 'p', name: 'P', children: [child] };
      const grid = await createGrid([parent], {
        getRowId: (row: any) => row.id,
        plugins: [new TreePlugin({ defaultExpanded: true })],
      });
      await nextFrame(2);
      grid.on('cell-change', ({ source }: any) => {
        if (source === 'sync') grid.updateRow('c', { name: 'cascaded' }, 'cascade');
      });
      const next = { ...parent, name: 'P2', children: [{ ...child }] };

      grid._syncRows([next], [{ id: 'p', row: next }]);

      expect(child.name).toBe('old');
      expect(next.children[0].name).toBe('cascaded');
    });

    it('reports neither an unchanged NaN nor lets a veto hide a replaced value', async () => {
      class VetoPlugin extends BaseGridPlugin {
        static override readonly manifest = { queries: [{ type: 'commitCellValue', description: 'Rejects all' }] };
        readonly name = 'veto';
        override handleQuery(query: PluginQuery): unknown {
          return query.type === 'commitCellValue' ? false : undefined;
        }
      }
      const rows = [{ id: 'r1', score: NaN, name: 'A' }];
      const grid = await createGrid(rows, { getRowId: (row: any) => row.id, plugins: [new VetoPlugin()] });
      const fields: string[] = [];
      grid.on('cell-change', ({ field }: any) => fields.push(field));
      const next = { ...rows[0], name: 'B' };

      grid._syncRows([next], [{ id: 'r1', row: next }]);

      expect(fields).toEqual(['name']);
    });

    it('still emits cell-change when updateRow changes a detached grid', async () => {
      const rows: TestRow[] = [{ id: 'r1', name: 'A', status: 'x', count: 1 }];
      const grid = await createGrid(rows, { getRowId: (row: TestRow) => row.id });
      const fields: string[] = [];
      grid.addEventListener('cell-change', (event: CustomEvent) => fields.push(event.detail.field));
      grid.remove();

      grid.updateRow('r1', { status: 'y' });

      expect(fields).toEqual(['status']);
    });

    it('still emits cell-change with the replacement row when _syncRows changes a detached grid', async () => {
      const rows: TestRow[] = [{ id: 'r1', name: 'A', status: 'x', count: 1 }];
      const grid = await createGrid(rows, { getRowId: (row: TestRow) => row.id });
      const events: Array<{ field: string; row: unknown }> = [];
      grid.addEventListener('cell-change', (event: CustomEvent) =>
        events.push({ field: event.detail.field, row: event.detail.row }),
      );
      grid.remove();
      const next = [{ ...rows[0], status: 'y' }];

      grid._syncRows(next, [{ id: 'r1', row: next[0] }]);

      expect(events).toEqual([{ field: 'status', row: next[0] }]);
    });
  });

  describe('cascade safety', () => {
    it('source tracking enables cascade prevention', async () => {
      const rows: TestRow[] = [{ id: 'r1', name: 'Alice', status: 'active', count: 10 }];
      const grid = await createGrid(rows);

      const userChanges: any[] = [];
      const cascadeChanges: any[] = [];

      grid.on('cell-change', (detail: any) => {
        if (detail.source === 'user') {
          userChanges.push(detail);
        } else if (detail.source === 'cascade') {
          cascadeChanges.push(detail);
        }

        // Simulate cascade: when status changes from user, clear count
        if (detail.field === 'status' && detail.source === 'user') {
          grid.updateRow('r1', { count: 0 }, 'cascade');
        }
        // This cascade handler should NOT trigger on cascade source
        // (prevents infinite loop)
      });

      // Trigger with source: 'user'
      grid.updateRow('r1', { status: 'changed' }, 'user');

      expect(userChanges).toHaveLength(1);
      expect(userChanges[0].field).toBe('status');

      expect(cascadeChanges).toHaveLength(1);
      expect(cascadeChanges[0].field).toBe('count');
      expect(cascadeChanges[0].newValue).toBe(0);
    });
  });

  describe('insertRow + updateRow interaction', () => {
    it('updateRow does not move an insertRow-d row to its sorted position (ghost row bug)', async () => {
      // Scenario: grid has sorted data, user inserts a new row at index 0,
      // then updates it (e.g. cascaded field change). The row should stay at
      // index 0 — NOT jump to the end of the list as a "ghost" duplicate.
      const rows: TestRow[] = [
        { id: 'r1', name: 'Alice', status: 'active', count: 10 },
        { id: 'r2', name: 'Bob', status: 'active', count: 20 },
        { id: 'r3', name: 'Carol', status: 'active', count: 30 },
      ];
      const grid = await createGrid(rows, {
        columns: [
          { field: 'id', header: 'ID', sortable: true },
          { field: 'name', header: 'Name' },
          { field: 'status', header: 'Status' },
          { field: 'count', header: 'Count' },
        ],
      });

      // Insert a new row at index 0 (top of the visible list)
      const newRow: TestRow = { id: 'new-1', name: '', status: 'draft', count: 0 };
      grid.insertRow(0, newRow, false);

      // Verify the inserted row is at position 0
      expect(grid.rows[0]).toBe(newRow);
      expect(grid.rows.length).toBe(4);

      // Simulate a cascaded update (e.g. user picks a terminal → status changes)
      grid.updateRow('new-1', { status: 'confirmed', name: 'NewCargo' });

      // The row must remain at index 0 — NOT appear at the end
      expect(grid.rows[0]).toBe(newRow);
      expect(grid.rows[0].status).toBe('confirmed');
      expect(grid.rows[0].name).toBe('NewCargo');
      expect(grid.rows.length).toBe(4);

      // Verify no duplicate/ghost row at the end
      const ids = grid.rows.map((r: TestRow) => r.id);
      expect(ids).toEqual(['new-1', 'r1', 'r2', 'r3']);
    });

    it('updateRow on an insertRow-d row with active sort keeps row position', async () => {
      // Same scenario but with an active core sort applied before insert
      const rows: TestRow[] = [
        { id: 'r3', name: 'Carol', status: 'active', count: 30 },
        { id: 'r1', name: 'Alice', status: 'active', count: 10 },
        { id: 'r2', name: 'Bob', status: 'active', count: 20 },
      ];
      const grid = await createGrid(rows, {
        columns: [
          { field: 'name', header: 'Name', sortable: true },
          { field: 'id', header: 'ID' },
          { field: 'status', header: 'Status' },
          { field: 'count', header: 'Count' },
        ],
      });

      // Click the Name header to sort ascending
      const header = grid.querySelector('[role="columnheader"]');
      header?.click();
      // Wait for sort to apply
      await new Promise((r) => requestAnimationFrame(r));

      // After sort: Alice(r1), Bob(r2), Carol(r3)
      expect(grid.rows.map((r: TestRow) => r.id)).toEqual(['r1', 'r2', 'r3']);

      // Insert new row at top
      const newRow: TestRow = { id: 'new-1', name: '', status: 'draft', count: 0 };
      grid.insertRow(0, newRow, false);

      expect(grid.rows[0]).toBe(newRow);

      // Update the inserted row — should NOT trigger re-sort
      grid.updateRow('new-1', { name: 'Zara', status: 'confirmed' });

      // Row stays at index 0 despite 'Zara' sorting after 'Carol'
      expect(grid.rows[0]).toBe(newRow);
      expect(grid.rows[0].name).toBe('Zara');
      expect(grid.rows.length).toBe(4);
      expect(grid.rows.map((r: TestRow) => r.id)).toEqual(['new-1', 'r1', 'r2', 'r3']);
    });
  });

  describe('insertRow + updateRow with MultiSortPlugin', () => {
    it('updateRow does not re-sort an insertRow-d row via MultiSortPlugin', async () => {
      const { MultiSortPlugin } = await import('../../lib/plugins/multi-sort');

      const rows: TestRow[] = [
        { id: 'r3', name: 'Carol', status: 'active', count: 30 },
        { id: 'r1', name: 'Alice', status: 'active', count: 10 },
        { id: 'r2', name: 'Bob', status: 'active', count: 20 },
      ];
      const plugin = new MultiSortPlugin();
      const grid = await createGrid(rows, {
        columns: [
          { field: 'name', header: 'Name', sortable: true },
          { field: 'id', header: 'ID' },
          { field: 'status', header: 'Status' },
          { field: 'count', header: 'Count' },
        ],
        plugins: [plugin],
      });

      // Apply multi-sort ascending on name
      plugin.setSortModel([{ field: 'name', direction: 'asc' }]);
      // Wait for the ROWS-phase render to apply the sort
      await new Promise((r) => requestAnimationFrame(r));

      // After sort: Alice(r1), Bob(r2), Carol(r3)
      expect(grid.rows.map((r: TestRow) => r.id)).toEqual(['r1', 'r2', 'r3']);

      // Insert new row at top
      const newRow: TestRow = { id: 'new-1', name: '', status: 'draft', count: 0 };
      grid.insertRow(0, newRow, false);
      expect(grid.rows[0]).toBe(newRow);

      // Update the inserted row — should NOT trigger MultiSort re-sort
      grid.updateRow('new-1', { name: 'Zara', status: 'confirmed' });

      // Row stays at index 0 despite 'Zara' sorting after 'Carol'
      expect(grid.rows[0]).toBe(newRow);
      expect(grid.rows[0].name).toBe('Zara');
      expect(grid.rows.length).toBe(4);
      expect(grid.rows.map((r: TestRow) => r.id)).toEqual(['new-1', 'r1', 'r2', 'r3']);
    });
  });

  describe('insertRow + updateRow with FilteringPlugin', () => {
    it('updateRow does not filter out an insertRow-d row', async () => {
      const { FilteringPlugin } = await import('../../lib/plugins/filtering');

      const rows: TestRow[] = [
        { id: 'r1', name: 'Alice', status: 'active', count: 10 },
        { id: 'r2', name: 'Bob', status: 'active', count: 20 },
        { id: 'r3', name: 'Carol', status: 'inactive', count: 30 },
      ];
      const plugin = new FilteringPlugin({});
      const grid = await createGrid(rows, {
        columns: [
          { field: 'name', header: 'Name' },
          { field: 'id', header: 'ID' },
          { field: 'status', header: 'Status', filterable: true },
          { field: 'count', header: 'Count' },
        ],
        plugins: [plugin],
      });

      // Filter to only 'active' rows
      plugin.setFilter('status', { type: 'text', operator: 'equals', value: 'active' });
      // Wait for the ROWS-phase render to apply the filter
      await new Promise((r) => requestAnimationFrame(r));

      // Only Alice and Bob visible
      expect(grid.rows.length).toBe(2);
      expect(grid.rows.map((r: TestRow) => r.id)).toEqual(['r1', 'r2']);

      // Insert a new row at top — it starts with status 'draft' which does NOT
      // match the filter, but it should stay visible until the next full pipeline run.
      const newRow: TestRow = { id: 'new-1', name: 'NewEntry', status: 'draft', count: 0 };
      grid.insertRow(0, newRow, false);
      expect(grid.rows[0]).toBe(newRow);
      expect(grid.rows.length).toBe(3);

      // Update the inserted row — should NOT trigger re-filter and remove it
      grid.updateRow('new-1', { name: 'Updated', count: 5 });

      // Row must still be visible at index 0
      expect(grid.rows[0]).toBe(newRow);
      expect(grid.rows[0].name).toBe('Updated');
      expect(grid.rows.length).toBe(3);
      expect(grid.rows.map((r: TestRow) => r.id)).toEqual(['new-1', 'r1', 'r2']);
    });

    it('updateRow on an existing row does not re-filter it out of view', async () => {
      const { FilteringPlugin } = await import('../../lib/plugins/filtering');

      const rows: TestRow[] = [
        { id: 'r1', name: 'Alice', status: 'active', count: 10 },
        { id: 'r2', name: 'Bob', status: 'active', count: 20 },
      ];
      const plugin = new FilteringPlugin({});
      const grid = await createGrid(rows, {
        columns: [
          { field: 'name', header: 'Name' },
          { field: 'status', header: 'Status', filterable: true },
          { field: 'count', header: 'Count' },
        ],
        plugins: [plugin],
      });

      // Filter status = 'active'
      plugin.setFilter('status', { type: 'text', operator: 'equals', value: 'active' });
      // Wait for the ROWS-phase render to apply the filter
      await new Promise((r) => requestAnimationFrame(r));
      expect(grid.rows.length).toBe(2);

      // Change Bob's status to 'inactive' via updateRow — the row should NOT
      // vanish immediately (that would be disorienting mid-edit)
      grid.updateRow('r2', { status: 'inactive' });

      expect(grid.rows.length).toBe(2);
      expect(grid.rows[1].status).toBe('inactive');
      expect(grid.rows.map((r: TestRow) => r.id)).toEqual(['r1', 'r2']);
    });

    it('updateRows updates a row that is filtered out of view (does not throw TBW041)', async () => {
      const { FilteringPlugin } = await import('../../lib/plugins/filtering');

      const rows: TestRow[] = [
        { id: 'r1', name: 'Alice', status: 'active', count: 10 },
        { id: 'r2', name: 'Bob', status: 'active', count: 20 },
        { id: 'r3', name: 'Carol', status: 'inactive', count: 30 },
      ];
      const plugin = new FilteringPlugin({});
      const grid = await createGrid(rows, {
        columns: [
          { field: 'name', header: 'Name' },
          { field: 'status', header: 'Status', filterable: true },
          { field: 'count', header: 'Count' },
        ],
        plugins: [plugin],
      });

      // Filter to only 'active' rows — r3 (Carol) is filtered out of the view.
      plugin.setFilter('status', { type: 'text', operator: 'equals', value: 'active' });
      await new Promise((r) => requestAnimationFrame(r));
      expect(grid.rows.map((r: TestRow) => r.id)).toEqual(['r1', 'r2']);

      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      // Updating the filtered-out row must NOT throw and must mutate the source data.
      expect(() => grid.updateRows([{ id: 'r3', changes: { count: 99 } }])).not.toThrow();
      expect(warn).not.toHaveBeenCalled();
      expect(rows[2].count).toBe(99);
      expect(grid.getRow('r3')).toBeUndefined(); // still filtered out of view

      warn.mockRestore();
    });

    it('updateRow updates a row that is filtered out of view', async () => {
      const { FilteringPlugin } = await import('../../lib/plugins/filtering');

      const rows: TestRow[] = [
        { id: 'r1', name: 'Alice', status: 'active', count: 10 },
        { id: 'r2', name: 'Bob', status: 'inactive', count: 20 },
      ];
      const plugin = new FilteringPlugin({});
      const grid = await createGrid(rows, {
        columns: [
          { field: 'name', header: 'Name' },
          { field: 'status', header: 'Status', filterable: true },
          { field: 'count', header: 'Count' },
        ],
        plugins: [plugin],
      });

      plugin.setFilter('status', { type: 'text', operator: 'equals', value: 'active' });
      await new Promise((r) => requestAnimationFrame(r));
      expect(grid.rows.map((r: TestRow) => r.id)).toEqual(['r1']);

      expect(() => grid.updateRow('r2', { count: 42 })).not.toThrow();
      expect(rows[1].count).toBe(42);
    });
  });

  describe('row map rebuilding', () => {
    it('rebuilds map when rows array is replaced', async () => {
      const rows1: TestRow[] = [{ id: 'r1', name: 'Alice', status: 'active', count: 10 }];
      const grid = await createGrid(rows1);

      expect(grid.getRow('r1')).toBeDefined();
      expect(grid.getRow('r2')).toBeUndefined();

      // Replace rows array
      const rows2: TestRow[] = [{ id: 'r2', name: 'Bob', status: 'pending', count: 20 }];
      grid.rows = rows2;
      await grid.ready();

      expect(grid.getRow('r1')).toBeUndefined();
      expect(grid.getRow('r2')).toBeDefined();
    });
  });

  describe('nested dotted-path fields (issue #438)', () => {
    interface NestedRow {
      id: string;
      deal: { capture: { field: string }; otherStuff: { other: string } };
    }

    const makeRows = (): NestedRow[] => [
      { id: 'n1', deal: { capture: { field: 'Test' }, otherStuff: { other: 'x' } } },
    ];

    it('renders nested values without a valueAccessor', async () => {
      const grid = await createGrid(makeRows(), {
        columns: [{ field: 'deal.capture.field' }, { field: 'deal.otherStuff.other' }],
      } as Partial<GridConfig<NestedRow>>);

      const cells = [...grid.querySelectorAll('.cell[data-field="deal.capture.field"]')];
      const texts = cells.map((c: Element) => c.textContent);
      expect(texts).toContain('Test');
    });

    it('updateRow writes a nested field in place', async () => {
      const rows = makeRows();
      const grid = await createGrid(rows, {
        columns: [{ field: 'deal.capture.field' }],
      } as Partial<GridConfig<NestedRow>>);

      grid.updateRow('n1', { 'deal.capture.field': 'Updated' });

      expect(rows[0].deal.capture.field).toBe('Updated');
      expect(rows[0].deal.otherStuff.other).toBe('x'); // sibling untouched
    });
  });
});
