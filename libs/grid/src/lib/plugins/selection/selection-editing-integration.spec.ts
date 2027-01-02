/**
 * SelectionPlugin × EditingPlugin × external row replacement (issue #284)
 *
 * Covers the two coordinated fixes for the stale-selection / edit-vs-selection
 * desync class of bug:
 *
 *   1. SelectionPlugin clears selection when the source row collection is
 *      replaced from outside (host swapped `[rows]`) — detected via
 *      `data-change` with a changed `sourceRowCount`.
 *   2. EditingPlugin broadcasts `edit-open` / `edit-close` (instead of plain
 *      `emit`) so SelectionPlugin can auto-select the edited row in row mode
 *      via the plugin event bus, ensuring `getSelectedRows()` always reflects
 *      the row the user is visibly editing.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EditingPlugin } from '../editing/editing-plugin';
import { GroupingRowsPlugin } from '../grouping-rows/grouping-rows-plugin';
import { SelectionPlugin } from './selection-plugin';
import { nextFrame, waitUpgrade } from '../../../../test/helpers';

describe('Selection × Editing × external row replacement (#284)', () => {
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

  describe('source row replacement clears stale selection', () => {
    it('clears selection when host swaps rows array to a different size', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name' },
        ],
        plugins: [new SelectionPlugin({ mode: 'row' })],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Bravo' },
        { id: 3, name: 'Charlie' },
      ];
      await waitUpgrade(grid);

      const selection = grid.getPluginByName('selection') as SelectionPlugin;
      selection.selectRows([2]);
      await nextFrame();
      expect(selection.getSelectedRowIndices()).toEqual([2]);

      // Host filters upstream → fewer rows arrive.
      grid.rows = [{ id: 99, name: 'Zeta' }];
      await nextFrame();
      await nextFrame();

      // The stale Charlie row must NOT be returned, and every selected row
      // must exist in the new source array (no out-of-bounds index leakage).
      const selectedRows = selection.getSelectedRows();
      expect(selectedRows).not.toContainEqual({ id: 3, name: 'Charlie' });
      for (const r of selectedRows) {
        expect(grid.rows).toContain(r);
      }
      // And no selected index can point past the new length.
      for (const i of selection.getSelectedRowIndices()) {
        expect(i).toBeLessThan(grid.rows.length);
      }
    });

    it('does NOT clear selection on in-place cell edits (sourceRowCount unchanged)', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new SelectionPlugin({ mode: 'row' }), new EditingPlugin({ editOn: 'manual' })],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Bravo' },
        { id: 3, name: 'Charlie' },
      ];
      await waitUpgrade(grid);

      const selection = grid.getPluginByName('selection') as SelectionPlugin;
      selection.selectRows([2]);
      await nextFrame();
      expect(selection.getSelectedRowIndices()).toContain(2);

      // Reassign rows to a new array reference of the SAME length — mimics a
      // host that re-emits its row collection without changing source size.
      grid.rows = [...grid.rows];
      await nextFrame();

      // Selection must survive: data-change with unchanged sourceRowCount
      // is NOT a signal that indices have shifted.
      expect(selection.getSelectedRowIndices()).toContain(2);
    });

    it('follows the selected rows by ID when a host sync re-sorts them (#1080)', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name' },
        ],
        getRowId: (row: { id: number }) => String(row.id),
        plugins: [new SelectionPlugin({ mode: 'row' })],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Bravo' },
        { id: 3, name: 'Charlie' },
      ];
      await waitUpgrade(grid);
      grid.sort('name', 'asc');
      await nextFrame();
      const selection = grid.getPluginByName('selection') as SelectionPlugin;
      selection.selectRows([2]); // Charlie

      const next = [grid.sourceRows[0], grid.sourceRows[1], { id: 3, name: 'Aardvark' }];
      grid._syncRows(next, [{ id: '3', row: next[2] }]);
      await nextFrame(2);

      expect(selection.getSelectedRowIndices()).toEqual([0]);
      expect(selection.getSelectedRows()).toEqual([next[2]]);
    });

    it('clears a programmatic range whose rows a host sync moves (#1080)', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name' },
        ],
        getRowId: (row: { id: number }) => String(row.id),
        plugins: [new SelectionPlugin({ mode: 'range' })],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Bravo' },
        { id: 3, name: 'Charlie' },
      ];
      await waitUpgrade(grid);
      grid.sort('name', 'asc');
      await nextFrame();
      const selection = grid.getPluginByName('selection') as SelectionPlugin;
      selection.setRanges([{ from: { row: 1, col: 0 }, to: { row: 2, col: 1 } }]);

      const next = [grid.sourceRows[0], grid.sourceRows[1], { id: 3, name: 'Aardvark' }];
      grid._syncRows(next, [{ id: '3', row: next[2] }]);
      await nextFrame(2);

      expect(selection.getSelection().ranges).toEqual([]);
    });

    it('keeps a selected row without an ID when an unrelated row syncs (#1080)', async () => {
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name' }],
        plugins: [new SelectionPlugin({ mode: 'row' })],
      };
      grid.rows = [{ id: 1, name: 'Alpha' }, { name: 'no id' }];
      await waitUpgrade(grid);
      const selection = grid.getPluginByName('selection') as SelectionPlugin;
      selection.selectRows([1]);

      const next = [{ id: 1, name: 'Alpha2' }, grid.sourceRows[1]];
      grid._syncRows(next, [{ id: '1', row: next[0] }]);
      await nextFrame(2);

      expect(selection.getSelectedRowIndices()).toEqual([1]);
    });

    it('leaves the selection to a same-length rows replacement that overtakes a sync (#1080)', async () => {
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name' }],
        getRowId: (row: { id: number }) => String(row.id),
        plugins: [new SelectionPlugin({ mode: 'row' })],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Bravo' },
      ];
      await waitUpgrade(grid);
      const selection = grid.getPluginByName('selection') as SelectionPlugin;
      selection.selectRows([1]);

      const next = [{ id: 1, name: 'Alpha2' }, grid.sourceRows[1]];
      grid._syncRows(next, [{ id: '1', row: next[0] }]);
      grid.rows = [next[1], next[0]]; // same length, reordered: a plain replace keeps the index
      await nextFrame(2);

      expect(selection.getSelectedRowIndices()).toEqual([1]);
    });

    it('emits no selection the grid discards when a sync drops a row added through the API (#1080)', async () => {
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name' }],
        getRowId: (row: { id: number }) => String(row.id),
        plugins: [new SelectionPlugin({ mode: 'row' })],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Bravo' },
      ];
      await waitUpgrade(grid);
      await grid.insertRow(2, { id: 3, name: 'Draft' }, false);
      await nextFrame(2);
      const selection = grid.getPluginByName('selection') as SelectionPlugin;
      selection.selectRows([0]);
      const events: Array<{ ranges: unknown[] }> = [];
      grid.addEventListener('selection-change', (event: CustomEvent) => events.push(event.detail));

      const next = [{ id: 1, name: 'Alpha2' }, grid.sourceRows[1]];
      grid._syncRows(next, [{ id: '1', row: next[0] }]);
      await nextFrame(2);

      expect(events.filter((detail) => detail.ranges.length > 0)).toEqual([]);
    });

    it('keeps a range over an unchanged null entry when another row syncs (#1080)', async () => {
      type Row = { id: string; name: string } | null;
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name' }],
        getRowId: (row: Row) => String(row?.id),
        plugins: [new SelectionPlugin({ mode: 'range' })],
      };
      grid.rows = [{ id: 'a', name: 'A' }, null, { id: 'b', name: 'B' }];
      await waitUpgrade(grid);
      const selection = grid.getPluginByName('selection') as SelectionPlugin;
      const range = { from: { row: 0, col: 0 }, to: { row: 2, col: 0 } };
      selection.setRanges([range]);

      const next: Row[] = [grid.sourceRows[0], null, { id: 'b', name: 'B2' }];
      grid._syncRows(next, [{ id: 'b', row: next[2] }]);
      await nextFrame(2);

      expect(selection.getSelection().ranges).toEqual([range]);
    });

    it('keeps a programmatic range past the last row when a host sync moves nothing (#1080)', async () => {
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name' }],
        getRowId: (row: { id: number }) => String(row.id),
        plugins: [new SelectionPlugin({ mode: 'range' })],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Bravo' },
      ];
      await waitUpgrade(grid);
      const selection = grid.getPluginByName('selection') as SelectionPlugin;
      const range = { from: { row: 0, col: 0 }, to: { row: 10, col: 0 } };
      selection.setRanges([range]);

      const next = [{ id: 1, name: 'Alpha2' }, grid.sourceRows[1]];
      grid._syncRows(next, [{ id: '1', row: next[0] }]);
      await nextFrame(2);

      expect(selection.getSelection().ranges).toEqual([range]);
    });

    it('keeps a programmatic range before the first row, and stays quiet, when a host sync moves nothing (#1080)', async () => {
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name' }],
        getRowId: (row: { id: number }) => String(row.id),
        plugins: [new SelectionPlugin({ mode: 'range' })],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Bravo' },
      ];
      await waitUpgrade(grid);
      const selection = grid.getPluginByName('selection') as SelectionPlugin;
      const range = { from: { row: -1, col: 0 }, to: { row: 1, col: 0 } };
      selection.setRanges([range]);
      selection['announceTimer'] = null;
      const events: unknown[] = [];
      grid.addEventListener('selection-change', (event: CustomEvent) => events.push(event.detail));

      const next = [{ id: 1, name: 'Alpha2' }, grid.sourceRows[1]];
      grid._syncRows(next, [{ id: '1', row: next[0] }]);
      await nextFrame(2);

      expect(selection.getSelection().ranges).toEqual([range]);
      expect(events).toHaveLength(1); // consumers still get the new row objects
      expect(selection['announceTimer']).toBeNull(); // no new screen-reader announcement
    });

    it('keeps a range over group rows when a host sync moves nothing (#1080)', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'team', header: 'Team' },
          { field: 'name', header: 'Name' },
        ],
        getRowId: (row: { id: number }) => String(row.id),
        plugins: [
          new GroupingRowsPlugin({ groupOn: (row: { team: string }) => [row.team], defaultExpanded: true }),
          new SelectionPlugin({ mode: 'range' }),
        ],
      };
      grid.rows = [
        { id: 1, team: 'A', name: 'Alpha' },
        { id: 2, team: 'B', name: 'Bravo' },
      ];
      await waitUpgrade(grid);
      await nextFrame(2);
      const selection = grid.getPluginByName('selection') as SelectionPlugin;
      // View: [group A, Alpha, group B, Bravo]. Both headers resolve to the ID 'undefined'.
      selection.setRanges([{ from: { row: 0, col: 0 }, to: { row: 1, col: 1 } }]);

      const next = [grid.sourceRows[0], { id: 2, team: 'B', name: 'Bravo2' }];
      grid._syncRows(next, [{ id: '2', row: next[1] }]);
      await nextFrame(2);

      expect(selection.getSelection().ranges).toHaveLength(1);
    });

    it('follows the rows after the rebuild, not on a cascade that changes an ID first (#1080)', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name' },
        ],
        getRowId: (row: { id: number }) => String(row.id),
        plugins: [new SelectionPlugin({ mode: 'row' })],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Bravo' },
        { id: 3, name: 'Charlie' },
      ];
      await waitUpgrade(grid);
      grid.sort('name', 'asc');
      await nextFrame();
      const selection = grid.getPluginByName('selection') as SelectionPlugin;
      selection.selectRows([2]); // Charlie
      // Renaming the selected row emits `row-set-change` while the view still has its old order.
      grid.on('cell-change', ({ source }: { source: string }) => {
        if (source === 'sync') grid.updateRow('3', { id: 33 }, 'cascade');
      });

      const next = [grid.sourceRows[0], grid.sourceRows[1], { id: 3, name: 'Aardvark' }];
      grid._syncRows(next, [{ id: '3', row: next[2] }]);
      await nextFrame(2);

      expect(selection.getSelectedRows()).toEqual([next[2]]);
      expect(next[2].id).toBe(33);
    });

    it('reports the replaced row objects even when a host sync moves nothing (#1080)', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name' },
        ],
        getRowId: (row: { id: number }) => String(row.id),
        plugins: [new SelectionPlugin({ mode: 'row' })],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Bravo' },
      ];
      await waitUpgrade(grid);
      const selection = grid.getPluginByName('selection') as SelectionPlugin;
      selection.selectRows([0]);
      const events: unknown[] = [];
      grid.addEventListener('selection-change', (event: CustomEvent) => events.push(event.detail));

      const next = [{ id: 1, name: 'Alpha2' }, grid.sourceRows[1]];
      grid._syncRows(next, [{ id: '1', row: next[0] }]);
      await nextFrame(2);

      expect(events).toHaveLength(1);
      expect(selection.getSelectedRows()).toEqual([next[0]]);

      // Equal values in new objects (e.g. mapped on every render): nothing to report.
      const same = next.map((row: object) => ({ ...row }));
      grid._syncRows(same, [
        { id: '1', row: same[0] },
        { id: '2', row: same[1] },
      ]);
      await nextFrame(2);
      expect(events).toHaveLength(1);
    });

    it('reports a host sync started by a selection-change listener (#1080)', async () => {
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name' }],
        getRowId: (row: { id: number }) => String(row.id),
        plugins: [new SelectionPlugin({ mode: 'row' })],
      };
      grid.rows = [{ id: 1, name: 'Alpha' }];
      await waitUpgrade(grid);
      const selection = grid.getPluginByName('selection') as SelectionPlugin;
      selection.selectRows([0]);
      const events: unknown[] = [];
      const second = [{ id: 1, name: 'Alpha3' }];
      grid.addEventListener('selection-change', (event: CustomEvent) => {
        events.push(event.detail);
        if (events.length === 1) grid._syncRows(second, [{ id: '1', row: second[0] }]);
      });

      const first = [{ id: 1, name: 'Alpha2' }];
      grid._syncRows(first, [{ id: '1', row: first[0] }]);
      await nextFrame(4);

      expect(events).toHaveLength(2);
      expect(selection.getSelectedRows()).toEqual([second[0]]);
    });

    it('emits no selection the grid discards when rows replace a pending sync (#1080)', async () => {
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name' }],
        getRowId: (row: { id: number }) => String(row.id),
        plugins: [new SelectionPlugin({ mode: 'row' })],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Bravo' },
      ];
      await waitUpgrade(grid);
      const selection = grid.getPluginByName('selection') as SelectionPlugin;
      selection.selectRows([0]);
      const events: Array<{ ranges: unknown[] }> = [];
      grid.addEventListener('selection-change', (event: CustomEvent) => events.push(event.detail));

      const next = [{ id: 1, name: 'Alpha2' }, grid.sourceRows[1]];
      grid._syncRows(next, [{ id: '1', row: next[0] }]);
      grid.rows = [...next, { id: 3, name: 'Charlie' }];
      await nextFrame(2);

      expect(events.filter((detail) => detail.ranges.length > 0)).toEqual([]);
      expect(selection.getSelectedRowIndices()).toEqual([]);
    });

    it('moves the "Extend selection to here" anchor with its row on a host sync (#1080)', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name' },
        ],
        getRowId: (row: { id: number }) => String(row.id),
        plugins: [new SelectionPlugin({ mode: 'range' })],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Bravo' },
        { id: 3, name: 'Charlie' },
      ];
      await waitUpgrade(grid);
      grid.sort('name', 'asc');
      await nextFrame();
      const selection = grid.getPluginByName('selection') as SelectionPlugin;
      const column = grid.columns[0];
      selection.onCellClick({
        rowIndex: 2, // Charlie
        colIndex: 0,
        column,
        field: 'id',
        value: 3,
        row: grid.rows[2],
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click', { bubbles: true }),
      });

      const next = [grid.sourceRows[0], grid.sourceRows[1], { id: 3, name: 'Aardvark' }];
      grid._syncRows(next, [{ id: '3', row: next[2] }]);
      await nextFrame(2);
      const items = selection.handleQuery({
        type: 'getContextMenuItems',
        context: {
          row: grid.rows[2],
          rowIndex: 2,
          column: grid.columns[1],
          columnIndex: 1,
          field: 'name',
          isHeader: false,
        },
      }) as Array<{ action: () => void }>;
      items[0].action();

      expect(selection.getSelection().ranges).toEqual([{ from: { row: 0, col: 0 }, to: { row: 2, col: 1 } }]);
    });

    it('moves the Shift+click anchor with its row on a host sync (#1080)', async () => {
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name' }],
        getRowId: (row: { id: number }) => String(row.id),
        plugins: [new SelectionPlugin({ mode: 'range' })],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Bravo' },
        { id: 3, name: 'Charlie' },
      ];
      await waitUpgrade(grid);
      grid.sort('name', 'asc');
      await nextFrame();
      const selection = grid.getPluginByName('selection') as SelectionPlugin;
      selection.onCellClick({
        rowIndex: 1, // Bravo
        colIndex: 0,
        column: grid.columns[0],
        field: 'name',
        value: 'Bravo',
        row: grid.rows[1],
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click', { bubbles: true }),
      });
      selection.setRanges([{ from: { row: 0, col: 0 }, to: { row: 0, col: 0 } }]); // Alpha

      const next = [grid.sourceRows[0], { id: 2, name: 'Zulu' }, grid.sourceRows[2]];
      grid._syncRows(next, [{ id: '2', row: next[1] }]);
      await nextFrame(2);

      expect(selection.getSelection().anchor).toEqual({ row: 2, col: 0 }); // Zulu sorts last
    });

    it('keeps the followed Shift+click anchor when a host sync clears a moved range (#1080)', async () => {
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name' }],
        getRowId: (row: { id: number }) => String(row.id),
        plugins: [new SelectionPlugin({ mode: 'range' })],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Bravo' },
        { id: 3, name: 'Charlie' },
      ];
      await waitUpgrade(grid);
      grid.sort('name', 'asc');
      await nextFrame();
      const selection = grid.getPluginByName('selection') as SelectionPlugin;
      selection.onCellClick({
        rowIndex: 1, // Bravo: anchor and a one-cell range
        colIndex: 0,
        column: grid.columns[0],
        field: 'name',
        value: 'Bravo',
        row: grid.rows[1],
        cellEl: document.createElement('div'),
        originalEvent: new MouseEvent('click', { bubbles: true }),
      });

      const next = [grid.sourceRows[0], { id: 2, name: 'Zulu' }, grid.sourceRows[2]];
      grid._syncRows(next, [{ id: '2', row: next[1] }]);
      await nextFrame(2);

      expect(selection.getSelection().ranges).toEqual([]); // the range moved: cleared
      expect(selection.getSelection().anchor).toEqual({ row: 2, col: 0 }); // the anchor followed Bravo
    });
  });

  describe('edit-open drives selection (row mode)', () => {
    it('beginBulkEdit auto-selects the edited row and fires selection-change once', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new SelectionPlugin({ mode: 'row' }), new EditingPlugin({ editOn: 'manual' })],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Bravo' },
        { id: 3, name: 'Charlie' },
      ];
      await waitUpgrade(grid);

      const selection = grid.getPluginByName('selection') as SelectionPlugin;
      const editing = grid.getPluginByName('editing') as EditingPlugin;

      let selectionChangeCount = 0;
      grid.addEventListener('selection-change', () => {
        selectionChangeCount++;
      });

      editing.beginBulkEdit(2);
      await nextFrame();

      // Row 2 must be selected (the row the user is visibly editing). Other
      // indices may also be present from focus-driven sync — we only assert
      // the invariant from issue #284: the edited row is in the selection
      // and getSelectedRows() includes the actual row reference.
      expect(selection.getSelectedRowIndices()).toContain(2);
      expect(selection.getSelectedRows()).toContain(grid.rows[2]);
      // The auto-select handler must emit exactly one selection-change.
      expect(selectionChangeCount).toBe(1);
    });

    it('broadcasts edit-open and edit-close on the DOM (consumer-visible)', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new EditingPlugin({ editOn: 'manual' })],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Bravo' },
      ];
      await waitUpgrade(grid);

      const editing = grid.getPluginByName('editing') as EditingPlugin;
      const opens: any[] = [];
      const closes: any[] = [];
      grid.addEventListener('edit-open', (e: CustomEvent) => opens.push(e.detail));
      grid.addEventListener('edit-close', (e: CustomEvent) => closes.push(e.detail));

      editing.beginBulkEdit(1);
      await nextFrame();
      expect(opens.at(-1)).toMatchObject({ rowIndex: 1, row: grid.rows[1] });

      editing.commitActiveRowEdit();
      await nextFrame();
      expect(closes.at(-1)).toMatchObject({ rowIndex: 1, reverted: false });
    });

    it('preserves multi-selection when entering edit mode (adds, does not collapse)', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new SelectionPlugin({ mode: 'row' }), new EditingPlugin({ editOn: 'manual' })],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Bravo' },
        { id: 3, name: 'Charlie' },
        { id: 4, name: 'Delta' },
      ];
      await waitUpgrade(grid);

      const selection = grid.getPluginByName('selection') as SelectionPlugin;
      const editing = grid.getPluginByName('editing') as EditingPlugin;

      // Pre-select two rows.
      selection.selectRows([0, 1]);
      await nextFrame();
      expect(selection.getSelectedRowIndices()).toEqual([0, 1]);

      // Edit a third row — selection should grow, not collapse.
      editing.beginBulkEdit(3);
      await nextFrame();

      expect(selection.getSelectedRowIndices()).toEqual([0, 1, 3]);
    });

    it('does not auto-select when isSelectable returns false for the edited row', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [
          new SelectionPlugin({ mode: 'row', isSelectable: (row: any) => row.id !== 2 }),
          new EditingPlugin({ editOn: 'manual' }),
        ],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Bravo' },
        { id: 3, name: 'Charlie' },
      ];
      await waitUpgrade(grid);

      const selection = grid.getPluginByName('selection') as SelectionPlugin;
      const editing = grid.getPluginByName('editing') as EditingPlugin;

      editing.beginBulkEdit(1); // row.id === 2 → not selectable
      await nextFrame();

      // Edit-open auto-select must NOT include the unselectable row.
      expect(selection.getSelectedRowIndices()).not.toContain(1);
    });

    it('does not auto-select in cell mode (mode-gated)', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new SelectionPlugin({ mode: 'cell' }), new EditingPlugin({ editOn: 'manual' })],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Bravo' },
      ];
      await waitUpgrade(grid);

      const selection = grid.getPluginByName('selection') as SelectionPlugin;
      const editing = grid.getPluginByName('editing') as EditingPlugin;

      editing.beginBulkEdit(1);
      await nextFrame();

      // Cell mode tracks selectedCell, not row set; auto-select-on-edit is row-only.
      expect(selection.getSelectedRowIndices()).toEqual([]);
    });
  });
});
