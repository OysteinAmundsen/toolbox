/**
 * Change tracking follows a row whose ID field is edited (#1075).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../index';
import { BaseGridPlugin } from '../../lib/core/plugin/base-plugin';
import { EditingPlugin, type EditingConfig } from '../../lib/plugins/editing';
import { GroupingRowsPlugin } from '../../lib/plugins/grouping-rows';
import { ServerSidePlugin } from '../../lib/plugins/server-side';
import { TreePlugin } from '../../lib/plugins/tree';
import { UndoRedoPlugin } from '../../lib/plugins/undo-redo';
import { nextFrame, waitUpgrade } from '../../../test/helpers';

interface Row {
  id: string;
  name: string;
  children?: Row[];
}

describe('EditingPlugin: editing the row ID (#1075)', () => {
  let grid: any;
  let editing: EditingPlugin;

  afterEach(() => grid?.remove());

  const flat = (): Row[] => [
    { id: 'r0', name: 'A' },
    { id: 'r1', name: 'B' },
    { id: 'r2', name: 'C' },
  ];

  async function setup({
    rows = flat(),
    config = {},
    columns = [
      { field: 'id', editable: true },
      { field: 'name', editable: true },
    ],
    before = [],
    after = [],
  }: { rows?: Row[]; config?: EditingConfig; columns?: any[]; before?: any[]; after?: any[] } = {}) {
    grid = document.createElement('tbw-grid');
    editing = new EditingPlugin({ dirtyTracking: true, editOn: 'click', ...config });
    grid.gridConfig = { getRowId: (row: Row) => row.id, columns, plugins: [...before, editing, ...after] };
    document.body.append(grid);
    grid.rows = rows;
    await waitUpgrade(grid);
  }

  const names = (rows: Row[]) => rows.map((row) => `${row.id}:${row.name}`).sort();
  const input = (field: number, row = 1) =>
    grid.querySelector(`.cell.editing[data-row="${row}"][data-col="${field}"] input`) as HTMLInputElement;
  const type = (el: HTMLInputElement, value: string) => {
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };

  /** Update this row, also while its ID does not address it. */
  function updateObject(row: Row, changes: Partial<Row>) {
    vi.spyOn(grid, '_getSourceRowEntry').mockImplementationOnce(() => ({ row, index: grid.rows.indexOf(row) }));
    grid.updateRow(row.id, changes);
  }

  function expectPristine() {
    expect(editing.dirty).toBe(false);
    expect(editing.changedRowIds).toEqual([]);
    expect(grid.querySelectorAll('.data-grid-row.changed')).toHaveLength(0);
  }

  // #region Commit

  it('keeps the row changed and dirty under its new ID', async () => {
    await setup();
    const events: any[] = [];
    grid.on('dirty-change', ({ rowId, type }: any) => events.push([rowId, type]));

    grid.updateRow('r1', { name: 'edited' });
    grid.updateRow('r1', { id: 'zz' });
    await nextFrame(2);

    expect(editing.changedRowIds).toEqual(['zz']);
    expect(editing.changedRows).toEqual([{ id: 'zz', name: 'edited' }]);
    expect(editing.isDirty('zz')).toBe(true);
    expect(editing.getDirtyRows()).toEqual([
      { id: 'zz', original: { id: 'r1', name: 'B' }, current: { id: 'zz', name: 'edited' } },
    ]);
    expect(grid.querySelectorAll('.data-grid-row.changed')).toHaveLength(1);
    expect(events).toEqual([
      ['r1', 'modified'],
      ['zz', 'modified'],
    ]);
  });

  it('reports the change in row-commit and keeps it when the rows are processed again', async () => {
    await setup();
    const commits: any[] = [];
    grid.on('row-commit', ({ changed, changedRows, changedRowIds }: any) =>
      commits.push({ changed, changedRowIds, changedRows: names(changedRows) }),
    );

    editing.beginBulkEdit(1);
    type(input(0), 'zz');
    editing.commitActiveRowEdit();
    grid.sort('name', 'desc');
    await nextFrame(2);

    expect(commits).toEqual([{ changed: true, changedRowIds: ['zz'], changedRows: ['zz:B'] }]);
    expect(names(editing.changedRows as Row[])).toEqual(['zz:B']);
    expect(editing.dirtyRowIds).toEqual(['zz']);
  });

  it('accepts the ID from row-commit, which is the one from before the edit', async () => {
    await setup();
    grid.on('row-commit', ({ rowId }: any) => editing.markAsPristine(rowId));

    editing.beginBulkEdit(1);
    type(input(0), 'zz');
    editing.commitActiveRowEdit();
    grid.sort('name', 'desc');
    await nextFrame(2);

    expect(editing.dirty).toBe(false);
    expect(editing.getOriginalRow('zz')).toEqual({ id: 'zz', name: 'B' });
  });

  it.each([false, true])('answers for the ID from row-commit (rows replaced during the edit: %s)', async (replaced) => {
    await setup();
    const answers: unknown[] = [];
    grid.on('row-commit', ({ rowId }: any) => {
      answers.push(editing.isDirty(rowId), editing.isRowChangedById(rowId), editing.hasBaseline(rowId));
      answers.push(editing.getOriginalRow(rowId));
      editing.markAsPristine(rowId);
    });
    editing.beginBulkEdit(1);
    if (replaced) grid.rows = structuredClone(grid.sourceRows);
    await nextFrame(2);

    type(input(0), 'zz');
    editing.commitActiveRowEdit();

    expect(answers).toEqual([true, true, true, { id: 'r1', name: 'B' }]);
    expect(grid.rows[1].id).toBe('zz');
    expect(editing.isDirty('zz')).toBe(false);
    expect(editing.getOriginalRow('zz')).toEqual({ id: 'zz', name: 'B' });
  });

  it('answers for the ID from row-commit when the rows are replaced again after the ID changed', async () => {
    await setup();
    const answers: unknown[] = [];
    grid.on('row-commit', ({ rowId }: any) => {
      answers.push(rowId, editing.isDirty(rowId), editing.getOriginalRow(rowId));
      editing.markAsPristine(rowId);
    });
    grid.updateRow('r1', { name: 'edited' });
    editing.beginBulkEdit(1);
    grid.rows = structuredClone(grid.sourceRows);
    await nextFrame(2);
    grid.updateRow('r1', { id: 'r5' });
    grid.rows = structuredClone(grid.sourceRows);
    await nextFrame(2);

    editing.commitActiveRowEdit();

    expect(answers).toEqual(['r1', true, { id: 'r1', name: 'B' }]);
    expect(editing.isDirty('r5')).toBe(false);
  });

  it('forgets a row without an ID that is removed while it is edited again', async () => {
    await setup();
    for (const id of ['', null]) {
      editing.beginBulkEdit(1);
      if (id !== null) {
        type(input(0), id);
        editing.commitActiveRowEdit();
        await nextFrame(2);
      }
    }

    await grid.removeRow(1, false);

    expect(grid.sourceRows).toHaveLength(2);
    // The grid closes the edit of a removed row after the render.
    await vi.waitFor(() => expect(editing.dirty).toBe(false));
    expect(editing.changedRows).toEqual([]);
  });

  it.each<[string, () => unknown, () => unknown]>([
    ['was accepted between renames', () => editing.markAsPristine('zz'), () => undefined],
    ['is committed under its ID', () => undefined, () => editing.commitActiveRowEdit()],
    [
      'was committed and is edited again',
      () => {
        editing.commitActiveRowEdit();
        editing.beginBulkEdit(1);
      },
      () => undefined,
    ],
    [
      'was committed, accepted and is edited again',
      () => {
        editing.commitActiveRowEdit();
        editing.markAsPristine('zz');
        editing.beginBulkEdit(1);
      },
      () => undefined,
    ],
    ['was accepted and is committed', () => editing.markAsPristine('zz'), () => editing.commitActiveRowEdit()],
  ])('keeps a hidden row apart when its replaced neighbour %s', async (_name, between, finish) => {
    class HidePlugin extends BaseGridPlugin {
      readonly name = 'hide';
      override processRows(rows: readonly any[]): any[] {
        return rows.filter((row) => row.name !== 'hidden');
      }
    }
    await setup({ before: [new HidePlugin()] });
    grid.updateRow('r2', { name: 'hidden' });
    grid.requestRender();
    await nextFrame(2);
    editing.beginBulkEdit(1);
    grid.rows = structuredClone(grid.sourceRows);
    await nextFrame(2);
    const edited = grid.rows[1];
    updateObject(edited, { id: 'zz' });
    between();
    updateObject(edited, { id: 'r2' });
    finish();

    expect(names(editing.changedRows as Row[])).toContain('r2:hidden');
    updateObject(edited, { id: 'r9' });
    expect(names(editing.changedRows as Row[])).toContain('r2:hidden');
  });

  it('does not look at every row for each value update while a row waits for an ID', async () => {
    await setup({ rows: Array.from({ length: 1000 }, (_, at) => ({ id: `r${at}`, name: 'A' })) });
    grid.updateRow('r1', { id: '' });
    grid.updateRow('r2', { name: 'warm-up' }, 'sync');
    const getRowId = vi.spyOn(grid.effectiveConfig, 'getRowId');

    grid.updateRow('r3', { name: 'synced' }, 'sync');

    expect(getRowId.mock.calls.length).toBeGreaterThan(0);
    expect(getRowId.mock.calls.length).toBeLessThan(100);
  });

  it.each<[string, (changes: Partial<Row>) => unknown]>([
    ['a sync', (changes) => grid.updateRow('r2', changes, 'sync')],
    ['a transaction', (changes) => grid.applyTransaction({ update: [{ id: 'r2', changes }] }, false)],
  ])('gives the old ID of an accepted waiting row to the row that gets it by %s', async (_name, update) => {
    await setup({ columns: [{ field: 'name', editable: true }] });
    grid.updateRow('r1', { id: 'r0' });
    editing.markAllPristine();
    grid.updateRow('r2', { name: 'edited' });

    await update({ id: 'r1' });

    expect(editing.isDirty('r1')).toBe(true);
    expect(editing.getOriginalRow('r1')).toMatchObject({ name: 'C' });
  });

  it('keeps an open edit dirty when the host replaces the rows by copies that have it', async () => {
    await setup();
    editing.beginBulkEdit(1);
    for (const [field, value] of ['zz', 'typed'].entries()) {
      type(input(field), value);
      input(field).dispatchEvent(new Event('change', { bubbles: true }));
      input(field).dispatchEvent(new FocusEvent('blur'));
    }
    expect(names(grid.sourceRows)).toContain('zz:typed');
    grid.rows = structuredClone(grid.sourceRows);
    await nextFrame(3);

    expect(names(grid.rows)).toContain('zz:typed');
    expect(editing.getDirtyRows()).toEqual([
      { id: 'zz', original: { id: 'r1', name: 'B' }, current: { id: 'zz', name: 'typed' } },
    ]);
    editing.revertAll();
    expect(names(grid.sourceRows)).toEqual(names(flat()));
  });

  it('keeps an earlier change when the host replaces rows around an ID edit it does not take over', async () => {
    await setup();
    const copies = () => {
      grid.rows = structuredClone(grid.sourceRows);
      return nextFrame(2);
    };
    grid.updateRow('r1', { name: 'edited' });
    editing.beginBulkEdit(1);
    await copies();
    updateObject(grid.rows[1], { id: 'zz' });
    await copies();
    editing.commitActiveRowEdit();
    await copies();

    expect(editing.getDirtyRows()).toEqual([
      { id: 'r1', original: { id: 'r1', name: 'B' }, current: { id: 'r1', name: 'edited' } },
    ]);
    expect(names(editing.changedRows as Row[])).toEqual(['r1:edited']);
    editing.revertAll();
    expect(names(grid.sourceRows)).toEqual(names(flat()));
  });

  it('keeps a hidden row apart when its neighbour is replaced after an earlier rename', async () => {
    class HidePlugin extends BaseGridPlugin {
      readonly name = 'hide';
      override processRows(rows: readonly any[]): any[] {
        return rows.filter((row) => row.name !== 'hidden');
      }
    }
    await setup({ before: [new HidePlugin()] });
    grid.updateRow('r2', { name: 'hidden' });
    grid.requestRender();
    await nextFrame(2);
    editing.beginBulkEdit(1);
    const edited = grid.rows[1];
    updateObject(edited, { id: 'r5' });
    editing.commitActiveRowEdit();
    await nextFrame(2);
    editing.beginBulkEdit(1);
    grid.rows = structuredClone(grid.sourceRows);
    await nextFrame(2);
    expect(grid.rows[1]).toBe(edited);

    for (const id of ['zz', 'r2', 'r9']) updateObject(edited, { id });

    expect(names(editing.changedRows as Row[])).toContain('r2:hidden');
  });

  it('marks the edited row as new for the ID from row-commit', async () => {
    await setup();
    grid.on('row-commit', ({ rowId }: any) => editing.markAsNew(rowId));
    editing.beginBulkEdit(1);
    type(input(0), 'zz');
    editing.commitActiveRowEdit();

    editing.markAsPristine('zz');

    expect(editing.dirty).toBe(false);
  });

  it('reports an inserted row as dirty for the ID from row-commit', async () => {
    await setup();
    const answers: unknown[] = [];
    grid.on('row-commit', ({ rowId }: any) => answers.push(rowId, editing.isDirty(rowId)));
    await grid.insertRow(0, { id: 'tmp', name: 'N' }, false);

    editing.beginBulkEdit(0);
    type(input(0, 0), '42');
    editing.commitActiveRowEdit();

    expect(answers).toEqual(['tmp', true]);
  });

  it('follows a synced ID without dirty tracking', async () => {
    await setup({ config: { dirtyTracking: false } });
    grid.updateRow('r1', { name: 'edited' });

    grid.updateRows([{ id: 'r1', changes: { id: 'server' } }], 'sync');
    await nextFrame(2);

    expect(names(editing.changedRows as Row[])).toEqual(['server:edited']);
  });

  it.each<[string, (updates: any[]) => unknown]>([
    ['a transaction', (updates) => grid.applyTransaction({ update: updates }, false)],
    ['updateRows() without an ID column', (updates) => grid.updateRows(updates)],
  ])('follows IDs that rows hand over to each other in %s', async (_name, update) => {
    await setup({ columns: [{ field: 'name', editable: true }] });
    grid.updateRow('r2', { name: 'edited' });

    await update([
      { id: 'r1', changes: { id: 'r2' } },
      { id: 'r2', changes: { id: 'r1' } },
    ]);
    await nextFrame(2);

    expect(names(editing.changedRows as Row[])).toEqual(['r1:edited']);
    expect(editing.getOriginalRow('r1')).toEqual({ id: 'r2', name: 'C' });
    editing.revertAll();
    expect(grid.sourceRows).toEqual(flat());
  });

  it('reports no original for a new row, and the row itself once it is pristine', async () => {
    await setup();
    const events: any[] = [];
    grid.on('dirty-change', (detail: any) => events.push(detail));
    const row = { id: 'n1', name: 'N' };

    await grid.insertRow(0, row, false);
    editing.markAsPristine('n1');

    expect(events).toEqual([
      { rowId: 'n1', row, original: undefined, type: 'new' },
      { rowId: 'n1', row, original: row, type: 'pristine' },
    ]);
    expect(events[1].original).toBe(row);
  });

  it('follows an ID that changes and changes back within one update', async () => {
    await setup({ columns: [{ field: 'name', editable: true }] });
    const row = { a: 'a', b: 'b', name: 'X' };
    grid.gridConfig = { ...grid.gridConfig, getRowId: (r: any) => r.a + r.b };
    grid.rows = [row];
    await nextFrame(2);
    grid.updateRow('ab', { name: 'edited' });

    await grid.applyTransaction({ update: [{ id: 'ab', changes: { a: 'ab', b: '' } }] }, false);
    await nextFrame(2);

    expect(editing.changedRowIds).toEqual(['ab']);
    expect(editing.changedRows).toEqual([row]);
    expect(editing.getOriginalRow('ab')).toEqual({ a: 'a', b: 'b', name: 'X' });
  });

  it('tracks a row whose ID the application changed after an earlier ID edit', async () => {
    await setup();
    grid.updateRow('r1', { id: 'zz' });
    editing.markAllPristine();
    editing.resetChangedRows();
    grid.sourceRows[1].id = 'db1';
    grid.rows = [...grid.sourceRows];
    await nextFrame(2);

    grid.updateRow('db1', { name: 'edited' });

    expect(editing.changedRowIds).toEqual(['db1']);
    expect(editing.getOriginalRow('db1')).toEqual({ id: 'db1', name: 'B' });
  });

  it('starts over when the original data is loaded again after IDs moved along', async () => {
    await setup();
    grid.updateRow('r2', { id: 'r5' });
    grid.updateRow('r1', { id: 'r2' });
    await nextFrame(2);

    grid.rows = flat();
    await nextFrame(2);
    expect(editing.dirtyRowIds).toEqual([]);
    expect(editing.changedRowIds).toEqual([]);
    editing.revertAll();
    await nextFrame(2);

    expect(grid.sourceRows).toEqual(flat());
  });

  it.each<[string, (row: Row) => unknown]>([
    ['insertRow()', (row) => grid.insertRow(3, row, false)],
    ['a transaction', (row) => grid.applyTransaction({ add: [row] }, false)],
    ['new rows', (row) => (grid.rows = [...grid.sourceRows, row])],
  ])('keeps tracking a renamed row that was copied when its old ID is added by %s', async (_name, add) => {
    await setup();
    grid.updateRow('r1', { id: 'zz', name: 'edited' });
    grid.rows = grid.sourceRows.map((row: Row) => ({ ...row }));
    await nextFrame(2);

    await add({ id: 'r1', name: 'N' });
    grid.requestRender();
    await nextFrame(2);

    expect(names(editing.changedRows as Row[])).toEqual(['zz:edited']);
    expect(editing.isDirty('zz')).toBe(true);
    expect(editing.getOriginalRow('zz')).toEqual({ id: 'r1', name: 'B' });
  });

  it('does not make later updates read every row', async () => {
    const rows = Array.from({ length: 500 }, (_, at) => ({ id: `r${at}`, name: 'A' }));
    await setup({ rows });
    const getRowId = vi.fn((row: Row) => row.id);
    grid.gridConfig = { ...grid.gridConfig, getRowId };
    await nextFrame(2);
    grid.updateRow('r1', { id: 'zz' });
    await nextFrame(2);
    getRowId.mockClear();

    grid.updateRow('r2', { name: 'edited' });

    expect(getRowId.mock.calls.length).toBeLessThan(50);
  });

  it('starts over when a ServerSide refresh returns the original data after IDs moved along', async () => {
    const serverSide = new ServerSidePlugin({
      dataSource: { getRows: async () => ({ rows: flat(), totalNodeCount: 3 }) },
    });
    await setup({ rows: [], after: [serverSide] });
    grid.updateRow('r2', { id: 'r5' });
    grid.updateRow('r1', { id: 'r2' });
    await nextFrame(2);

    serverSide.refresh();
    await nextFrame(2);
    expect(editing.dirtyRowIds).toEqual([]);
    editing.revertAll();
    await nextFrame(2);

    expect(grid.rows).toEqual(flat());
  });

  it('follows both parts of an ID when a cell-change handler updates another row in between', async () => {
    await setup({ columns: [{ field: 'name', editable: true }] });
    const rows = [
      { a: 'a', b: 'b', name: 'X' },
      { a: 'c', b: 'd', name: 'Y' },
    ];
    grid.gridConfig = { ...grid.gridConfig, getRowId: (row: any) => row.a + row.b };
    grid.rows = rows;
    await nextFrame(2);
    grid.updateRow('ab', { name: 'edited' });
    grid.on('cell-change', ({ field }: any) => field === 'a' && grid.updateRow('cd', { name: 'cascaded' }));

    grid.updateRow('ab', { a: 'x', b: 'y' });
    await nextFrame(2);

    expect(editing.changedRowIds.sort()).toEqual(['cd', 'xy']);
    expect(editing.getOriginalRow('xy')).toEqual({ a: 'a', b: 'b', name: 'X' });
  });

  it.each([false, true])(
    'keeps an earlier edit when the application does not apply the new ID (Tree child: %s)',
    async (nested) => {
      const rows = (): Row[] => (nested ? [{ id: 'p', name: 'P', children: flat() }] : flat());
      const list = (): Row[] => (nested ? grid.sourceRows[0].children : grid.sourceRows);
      await setup({ rows: rows(), before: nested ? [new TreePlugin({ defaultExpanded: true })] : [] });
      grid.updateRow('r1', { name: 'edited' });
      const at = grid.rows.findIndex((row: Row) => row.id === 'r1');
      editing.beginBulkEdit(at);
      grid.rows = structuredClone(grid.sourceRows);
      await nextFrame(2);

      type(input(0, at), 'r5');
      editing.commitActiveRowEdit();
      grid.rows = [...grid.sourceRows];
      await nextFrame(2);

      expect(names(list())).toEqual(['r0:A', 'r1:edited', 'r2:C']);
      expect(names(editing.changedRows as Row[])).toEqual(['r1:edited']);
      expect(editing.isDirty('r1')).toBe(true);
      editing.revertAll();
      await nextFrame(2);
      expect(grid.sourceRows).toEqual(rows());
    },
  );

  it('follows an ID that returns to its first value halfway through an update', async () => {
    await setup({ columns: [{ field: 'name', editable: true }] });
    const row = { a: 'a', b: 'b', c: 'c', name: 'X' };
    grid.gridConfig = { ...grid.gridConfig, getRowId: (r: any) => r.a + r.b + r.c };
    grid.rows = [row];
    await nextFrame(2);
    grid.updateRow('abc', { name: 'edited' });

    grid.updateRow('abc', { a: 'ab', b: '', c: 'd' });
    await nextFrame(2);

    expect(editing.changedRowIds).toEqual(['abd']);
    expect(editing.changedRows).toEqual([row]);
  });

  it('does not mix up updates that use the same changes object', async () => {
    await setup({ columns: [{ field: 'name', editable: true }] });
    const patch = { id: 'zz' };
    grid.updateRow('r1', { name: 'edited' });

    grid.updateRow('r1', patch);
    grid.updateRow('zz', { id: 'r1' });
    grid.updateRow('r1', patch);
    await nextFrame(2);

    expect(names(editing.changedRows as Row[])).toEqual(['zz:edited']);
    expect(editing.isDirty('zz')).toBe(true);
    expect(editing.getOriginalRow('zz')).toEqual({ id: 'r1', name: 'B' });
  });

  it('keeps the tracking when a field without a column is updated after the ID was typed in', async () => {
    await setup();
    editing.beginBulkEdit(1);
    type(input(0), 'zz');
    editing.commitActiveRowEdit();

    grid.updateRow('r1', { note: 'addressed by the ID from before the edit' });
    await nextFrame(2);

    expect(names(editing.changedRows as Row[])).toEqual(['zz:B']);
    expect(editing.getOriginalRow('zz')).toEqual({ id: 'r1', name: 'B' });
  });

  it('keeps the tracking when a cell-change handler renames the row during its update', async () => {
    await setup({ columns: [{ field: 'name', editable: true }] });
    grid.updateRow('r1', { name: 'edited' });
    grid.on('cell-change', ({ field, row }: any) => field === 'note' && grid.updateRow(row.id, { id: 'zz' }));

    grid.updateRow('r1', { note: 'x', more: 'y' });
    await nextFrame(2);

    expect(names(editing.changedRows as Row[])).toEqual(['zz:edited']);
    expect(editing.getOriginalRow('zz')).toEqual({ id: 'r1', name: 'B' });
  });

  it('does not mix up updates that skip an unchanged field of the same changes object', async () => {
    await setup({ columns: [{ field: 'name', editable: true }] });
    const row = { a: 'a', b: 'b', name: 'X' };
    grid.gridConfig = { ...grid.gridConfig, getRowId: (r: any) => r.a + r.b };
    grid.rows = [row];
    await nextFrame(2);
    const patch = { a: 'ab', b: 'b' };
    grid.updateRow('ab', { name: 'edited' });

    grid.updateRow('ab', patch);
    grid.updateRow('abb', { b: '' });
    grid.updateRow('ab', patch);
    await nextFrame(2);

    expect(editing.changedRowIds).toEqual(['abb']);
    expect(editing.changedRows).toEqual([row]);
  });

  it.each(['', 'r2'])('keeps tracking a row whose new ID is "%s" when the rows are replaced by copies', async (id) => {
    await setup();
    editing.beginBulkEdit(1);
    type(input(0), id);
    editing.commitActiveRowEdit();
    grid.rows = structuredClone(grid.sourceRows);
    await nextFrame(2);

    expect(names(editing.changedRows as Row[])).toEqual([`${id}:B`]);
    expect(editing.dirtyRowIds).toEqual(['r1']);
    editing.revertRow('r1');
    await nextFrame(2);
    expect(grid.sourceRows).toEqual(flat());
    expectPristine();
  });

  it.each([[[]], [['zz']]])(
    'keeps the tracking of a hidden row whose ID is typed in a row that was replaced during its edit (after %j)',
    async (before) => {
      class HidePlugin extends BaseGridPlugin {
        readonly name = 'hide';
        override processRows(rows: readonly any[]): any[] {
          return rows.filter((row) => row.name !== 'hidden');
        }
      }
      await setup({ before: [new HidePlugin()] });
      grid.updateRow('r2', { name: 'hidden' });
      grid.requestRender();
      await nextFrame(2);
      editing.beginBulkEdit(1);
      grid.rows = grid.sourceRows.map((row: Row) => ({ ...row }));
      await nextFrame(2);
      const edited = grid.rows[1];
      expect(grid.sourceRows).not.toContain(edited);

      for (const id of before) updateObject(edited, { id });
      updateObject(edited, { id: 'r2' });
      expect(names(editing.changedRows as Row[])).toEqual(['r2:B', 'r2:hidden']);
      updateObject(edited, { id: 'r9' });

      expect(names(editing.changedRows as Row[])).toEqual(['r2:hidden', 'r9:B']);
      expect(editing.getOriginalRow('r2')).toEqual({ id: 'r2', name: 'C' });
    },
  );

  it('keeps tracking the row in edit when the original data is loaded again', async () => {
    await setup();
    editing.beginBulkEdit(1);
    grid.updateRow('r1', { id: 'zz' });

    grid.rows = flat();
    await nextFrame(2);

    expect(grid.rows[1].id).toBe('zz');
    expect(names(editing.changedRows as Row[])).toEqual(['zz:B']);
    expect(editing.getOriginalRow('zz')).toEqual({ id: 'r1', name: 'B' });
  });

  it('keeps the tracking when a cell-change handler updates another row midway', async () => {
    await setup();
    grid.on('cell-change', ({ field }: any) => field === 'id' && grid.updateRow('r0', { name: 'cascaded' }));

    grid.updateRow('r1', { id: 'zz', note: 'no column' });
    await nextFrame(2);

    expect(editing.changedRowIds.sort()).toEqual(['r0', 'zz']);
    expect(editing.getOriginalRow('zz')).toEqual({ id: 'r1', name: 'B' });
  });

  it('keeps an inserted row new when its first ID is typed in', async () => {
    await setup();
    const row = { id: '', name: 'N' };
    await grid.insertRow(0, row, false);

    editing.beginBulkEdit(0);
    type(input(0, 0), '42');
    editing.commitActiveRowEdit();

    expect(editing.getDirtyRows()).toEqual([{ id: '42', original: undefined, current: row }]);
  });

  it('marks the row dirty when a row-commit handler assigns its ID', async () => {
    await setup();
    grid.on('row-commit', ({ row }: any) => grid.updateRow(row.id, { id: 'zz' }));
    editing.beginBulkEdit(1);
    type(input(1), 'edited');
    editing.commitActiveRowEdit();
    grid.refreshVirtualWindow(true);

    expect(grid.querySelectorAll('.tbw-row-dirty')).toHaveLength(1);
  });

  it.each([true, false])(
    'reads no row ID while rendering unless it is needed (dirtyTracking: %s)',
    async (dirtyTracking) => {
      await setup({ config: { dirtyTracking } });
      const getRowId = vi.fn((row: Row) => row.id);
      grid.gridConfig = { ...grid.gridConfig, getRowId };
      await nextFrame(2);
      getRowId.mockClear();

      grid.refreshVirtualWindow(true);

      expect(getRowId.mock.calls.length > 0).toBe(dirtyTracking);
    },
  );

  it('of a ServerSide row that the source rows hold another copy of', async () => {
    const dataSource = { getRows: async () => ({ rows: flat(), totalNodeCount: 3 }) };
    await setup({ rows: flat(), after: [new ServerSidePlugin({ dataSource })] });

    grid.updateRow('r1', { id: 'zz' });
    await nextFrame(2);

    expect(editing.dirtyRowIds).toEqual(['zz']);
    expect(editing.getOriginalRow('zz')).toEqual({ id: 'r1', name: 'B' });
  });

  it('works without dirty tracking', async () => {
    await setup({ config: { dirtyTracking: false } });

    grid.updateRow('r1', { id: 'zz' });
    await nextFrame(2);

    expect(names(editing.changedRows as Row[])).toEqual(['zz:B']);
  });

  it('when a cell-commit handler replaces the row with a copy that has the new ID', async () => {
    await setup();
    grid.on('cell-commit', ({ rowId, field, value }: any) => {
      grid.rows = grid.sourceRows.map((row: Row) => (row.id === rowId ? { ...row, [field]: value } : row));
    });

    grid.updateRow('r1', { id: 'zz' });
    await nextFrame(2);

    expect(names(editing.changedRows as Row[])).toEqual(['zz:B']);
    expect(editing.isDirty('zz')).toBe(true);
  });

  it('of a ServerSide row, which is not in the source rows', async () => {
    const dataSource = { getRows: async () => ({ rows: flat(), totalNodeCount: 3 }) };
    await setup({ rows: [], after: [new ServerSidePlugin({ dataSource })] });

    editing.beginBulkEdit(1);
    type(input(0), 'zz');
    editing.commitActiveRowEdit();

    expect(names(editing.changedRows as Row[])).toEqual(['zz:B']);
    expect(editing.isDirty('zz')).toBe(true);
    expect(editing.dirtyRowIds).toEqual(['zz']);
  });

  it.each<[string, () => unknown]>([
    ['a field without a column', () => grid.updateRow('tmp', { id: '42' })],
    ['a transaction', () => grid.applyTransaction({ update: [{ id: 'tmp', changes: { id: '42' } }] }, false)],
  ])('keeps an inserted row new when it gets its ID from %s', async (_name, act) => {
    await setup({ columns: [{ field: 'name', editable: true }] });
    await grid.insertRow(0, { id: 'tmp', name: 'N' }, false);

    await act();
    await nextFrame(2);
    expect(editing.getDirtyRows()).toEqual([{ id: '42', original: undefined, current: { id: '42', name: 'N' } }]);

    editing.markAsPristine('42');
    expect(editing.dirty).toBe(false);
  });

  // #endregion

  // #region Undoing the edit

  describe('tracks the row under its old ID again', () => {
    it.each<[string, () => unknown]>([
      ['history', () => grid.updateRow('zz', { id: 'r1' }, 'history')],
      ['revertRow()', () => editing.revertRow('zz')],
      ['revertAll()', () => editing.revertAll()],
    ])('after %s', async (_name, act) => {
      await setup();
      grid.updateRow('r1', { id: 'zz' });
      await nextFrame(2);

      act();
      await nextFrame(2);

      expect(names(grid.sourceRows)).toEqual(names(flat()));
      expectPristine();
      grid.updateRow('r1', { name: 'edited' });
      expect(editing.getOriginalRow('r1')).toEqual({ id: 'r1', name: 'B' });
      expect(editing.dirtyRowIds).toEqual(['r1']);
    });

    it('after a cancelled row edit', async () => {
      await setup();
      editing.beginBulkEdit(1);
      grid.on('row-commit', (_detail: unknown, event: Event) => event.preventDefault());
      type(input(0), 'zz');

      editing.commitActiveRowEdit();
      await nextFrame(2);

      expect(names(grid.sourceRows)).toEqual(names(flat()));
      expectPristine();
    });
  });

  it.each<[string, () => unknown]>([
    ['revertAll()', () => editing.revertAll()],
    ['revertRow()', () => editing.revertRow('zz')],
  ])('keeps an inserted row new when %s gives its ID back to the renamed row', async (_name, revert) => {
    await setup();
    const renamed = grid.sourceRows[1];
    grid.updateRow('r1', { id: 'zz' });
    const inserted = { id: 'r1', name: 'N' };
    await grid.insertRow(3, inserted, false);

    revert();
    await nextFrame(2);

    expect(renamed).toEqual({ id: 'r1', name: 'B' });
    expect(editing.getDirtyRows()).toEqual([{ id: 'r1', original: undefined, current: inserted }]);

    await grid.removeRow(grid.rows.indexOf(inserted), false);
    editing.markAsPristine('r1');
    await nextFrame(2);
    expect(editing.dirty).toBe(false);
    expect(editing.getOriginalRow('r1')).toEqual({ id: 'r1', name: 'B' });
  });

  it('reports a redone ID edit as modified only', async () => {
    const history = new UndoRedoPlugin();
    await setup({ after: [history] });
    editing.beginBulkEdit(1);
    type(input(0), 'zz');
    editing.commitActiveRowEdit();
    history.undo();
    await nextFrame(2);
    expectPristine();
    const events: any[] = [];
    grid.on('dirty-change', ({ rowId, type }: any) => events.push(`${rowId} ${type}`));

    history.redo();

    expect(new Set(events)).toEqual(new Set(['zz modified']));
    expect(editing.dirtyRowIds).toEqual(['zz']);
  });

  // #endregion

  // #region Missing and duplicate IDs

  describe('while the new ID is not usable', () => {
    /** Commit through the cell's own editor: a duplicate ID does not address one row. */
    function edit(row: number, col: number, value: string) {
      const el = input(col, row);
      type(el, value);
      el.dispatchEvent(new Event('blur'));
    }
    const gridMode: EditingConfig = { mode: 'grid' };

    it('moves a waiting row once the row that waited for the same ID has its own ID back', async () => {
      await setup({ config: gridMode });
      edit(0, 0, 'r2');
      edit(1, 0, 'r2');
      edit(2, 0, 'r4');
      edit(1, 0, 'r1');

      expect(names(grid.sourceRows)).toEqual(['r1:B', 'r2:A', 'r4:C']);
      expect(editing.getOriginalRow('r2')).toEqual({ id: 'r0', name: 'A' });
      expect(editing.getOriginalRow('r4')).toEqual({ id: 'r2', name: 'C' });
    });

    it.each(['r2', ''])('keeps both rows changed when "%s" is corrected', async (unusable) => {
      await setup({ config: gridMode });
      edit(2, 1, 'edited');

      edit(1, 0, unusable);
      await nextFrame(2);
      expect(names(editing.changedRows as Row[])).toEqual([`${unusable}:B`, 'r2:edited'].sort());

      edit(1, 0, 'r9');
      await nextFrame(2);

      expect(names(editing.changedRows as Row[])).toEqual(['r2:edited', 'r9:B']);
      expect(editing.getOriginalRow('r9')).toEqual({ id: 'r1', name: 'B' });
      expect(editing.getOriginalRow('r2')).toEqual({ id: 'r2', name: 'C' });
    });

    it.each<[string, () => unknown]>([
      ['is edited', () => edit(2, 0, 'r5')],
      ['is synced', () => grid.updateRows([{ id: 'r2', changes: { id: 'r5' } }], 'sync')],
      ['is removed', () => grid.removeRow(2, false)],
    ])('moves the tracking once the other row %s', async (_name, release) => {
      await setup({ config: gridMode });
      edit(1, 0, 'r2');

      await release();
      await nextFrame(2);

      expect(editing.changedRowIds).toContain('r2');
      expect(names(editing.changedRows as Row[])).toContain('r2:B');
      expect(editing.getOriginalRow('r2')).toEqual({ id: 'r1', name: 'B' });
    });

    it.each(['r2', ''])('addresses the row by its old ID while its new one is "%s"', async (unusable) => {
      await setup({ config: gridMode });
      edit(1, 0, unusable);
      grid.sort('name', 'asc');
      await nextFrame(2);

      expect(editing.isDirty('r1')).toBe(true);
      expect(editing.isDirty('r2')).toBe(false);

      editing.revertRow('r1');
      await nextFrame(2);
      expect(names(grid.sourceRows)).toEqual(names(flat()));
      expectPristine();
    });

    it('keeps an inserted row without an ID new through revertAll()', async () => {
      await setup({ config: gridMode });
      await grid.insertRow(3, { id: 'tmp', name: 'N' }, false);
      await nextFrame(2);
      edit(3, 0, '');

      editing.revertAll();
      await nextFrame(2);
      edit(3, 0, '42');

      expect(editing.getDirtyRows()).toEqual([{ id: '42', original: undefined, current: { id: '42', name: 'N' } }]);
    });

    it('re-baselines only the synced row when a taken ID is corrected by a sync', async () => {
      await setup({ config: gridMode });
      edit(2, 1, 'edited');
      edit(1, 0, 'r2');
      const row = grid.sourceRows[1];
      vi.spyOn(grid, '_getSourceRowEntry').mockImplementationOnce(() => ({ row, index: 1 }));

      grid.updateRows([{ id: 'r2', changes: { id: 'r9' } }], 'sync');
      await nextFrame(2);

      expect(row).toEqual({ id: 'r9', name: 'B' });
      expect(names(editing.changedRows as Row[])).toEqual(['r2:edited']);
      expect(editing.dirtyRowIds).toEqual(['r2']);
      expect(editing.getOriginalRow('r2')).toEqual({ id: 'r2', name: 'C' });
      expect(editing.getOriginalRow('r9')).toEqual({ id: 'r9', name: 'B' });
    });

    it.each([true, false])('keeps the changed class on the row (dirtyTracking: %s)', async (dirtyTracking) => {
      await setup({ config: { ...gridMode, dirtyTracking } });
      const changed = () =>
        [...grid.querySelectorAll('.data-grid-row')].map((row: Element) => row.classList.contains('changed'));

      for (const unusable of ['r2', '']) {
        edit(1, 0, unusable);
        grid.refreshVirtualWindow(true);
        await nextFrame(2);
        expect(changed()).toEqual([false, true, false]);
      }

      edit(1, 0, 'r9');
      await nextFrame(2);
      expect(changed()).toEqual([false, true, false]);
    });

    describe.each([true, false])(
      'gives its old ID to a row that is added with it (dirtyTracking: %s)',
      (dirtyTracking) => {
        it.each<[string, (row: Row) => unknown]>([
          ['insertRow()', (row) => grid.insertRow(3, row, false)],
          ['a transaction', (row) => grid.applyTransaction({ add: [row] }, false)],
          ['new rows', (row) => (grid.rows = [...grid.sourceRows, row])],
        ])('by %s', async (name, add) => {
          await setup({ config: { dirtyTracking } });
          const changed = () =>
            [...grid.querySelectorAll('.data-grid-row')].map((row: Element) => row.classList.contains('changed'));
          const typeId = async (id: string) => {
            editing.beginBulkEdit(1);
            type(input(0), id);
            editing.commitActiveRowEdit();
            await nextFrame(2);
          };
          const isNew = dirtyTracking && name === 'insertRow()';
          await typeId('');

          await add({ id: 'r1', name: 'N' });
          await nextFrame(2);
          if (dirtyTracking && name === 'new rows') {
            expect(editing.getOriginalRow('r1')).toEqual({ id: 'r1', name: 'N' });
          }
          expect(names(editing.changedRows as Row[])).toEqual([':B']);
          expect(changed()).toEqual([false, true, false, false]);
          expect(names(editing.getDirtyRows().map(({ current }) => current as Row))).toEqual([
            ...(dirtyTracking ? [':B'] : []),
            ...(isNew ? ['r1:N'] : []),
          ]);

          grid.updateRow('r1', { name: 'edited' });
          await typeId('r9');
          expect(names(editing.changedRows as Row[])).toEqual(['r1:edited', 'r9:B']);
          expect(editing.changedRowIds.sort()).toEqual(['r1', 'r9']);
          expect(editing.getOriginalRow('r9')).toEqual(dirtyTracking ? { id: 'r1', name: 'B' } : undefined);
          expect(editing.getOriginalRow('r1')).toEqual(dirtyTracking && !isNew ? { id: 'r1', name: 'N' } : undefined);
        });
      },
    );

    it('gives its old ID to a ServerSide row that is loaded with it', async () => {
      const blocks: Array<() => void> = [];
      const getRows = ({ startNode, endNode }: { startNode: number; endNode: number }) =>
        new Promise<{ rows: Row[]; totalNodeCount: number }>((resolve) => {
          const rows = Array.from({ length: endNode - startNode }, (_, at) => ({
            id: `r${startNode + at}`,
            name: 'S',
          }));
          if (startNode) rows[0] = { id: 'r1', name: 'N' };
          blocks.push(() => resolve({ rows, totalNodeCount: 6 }));
        });
      await setup({ rows: [], after: [new ServerSidePlugin({ pageSize: 3, dataSource: { getRows } })] });
      blocks.shift()?.();
      await vi.waitFor(() => expect(blocks).toHaveLength(1));
      await nextFrame(2);
      editing.beginBulkEdit(1);
      type(input(0), '');
      editing.commitActiveRowEdit();

      blocks.shift()?.();
      await nextFrame(2);

      expect(grid.rows[3]).toEqual({ id: 'r1', name: 'N' });
      expect(editing.getOriginalRow('r1')).toEqual({ id: 'r1', name: 'N' });
      expect(names(editing.changedRows as Row[])).toEqual([':S']);
    });

    it('keeps the tracking of a filtered-out ServerSide row whose ID is typed elsewhere', async () => {
      class HidePlugin extends BaseGridPlugin {
        readonly name = 'hide';
        override processRows(rows: readonly any[]): any[] {
          return rows.filter((row) => row.name !== 'hidden');
        }
      }
      const dataSource = { getRows: async () => ({ rows: flat(), totalNodeCount: 3 }) };
      await setup({ rows: [], after: [new ServerSidePlugin({ dataSource }), new HidePlugin()] });
      grid.updateRow('r2', { name: 'hidden' });
      grid.requestRender();
      await nextFrame(2);
      expect(grid.rows).toHaveLength(2);

      for (const id of ['r2', 'r9']) {
        editing.beginBulkEdit(1);
        type(input(0), id);
        editing.commitActiveRowEdit();
        await nextFrame(2);
        expect(names(editing.changedRows as Row[])).toEqual(['r2:hidden', `${id}:B`].sort());
      }
      expect(editing.getOriginalRow('r2')).toEqual({ id: 'r2', name: 'C' });
      expect(editing.getOriginalRow('r9')).toEqual({ id: 'r1', name: 'B' });
    });

    it('keeps the tracking of a row in a collapsed, loaded group whose ID is typed elsewhere', async () => {
      const grouping = new GroupingRowsPlugin({});
      await setup({ rows: [], before: [grouping] });
      grouping.setGroups(['a', 'b'].map((key) => ({ key, value: key })) as any);
      grouping.setGroupRows('a', [{ id: 'r1', name: 'B' }]);
      grouping.setGroupRows('b', [{ id: 'r7', name: 'D' }]);
      ['a', 'b'].forEach((key) => grouping.expand(key));
      await nextFrame(2);
      grid.updateRow('r7', { name: 'edited' });
      grouping.collapse('b');
      await nextFrame(2);
      const at = grid.rows.findIndex((row: Row) => row.id === 'r1');
      expect(grid.rows.some((row: Row) => row.id === 'r7')).toBe(false);

      for (const id of ['r7', 'r9']) {
        editing.beginBulkEdit(at);
        type(input(0, at), id);
        editing.commitActiveRowEdit();
        await nextFrame(2);
      }
      grouping.expand('b');
      await nextFrame(2);

      expect(names(editing.changedRows as Row[])).toEqual(['r7:edited', 'r9:B']);
      expect(editing.getOriginalRow('r7')).toEqual({ id: 'r7', name: 'D' });
    });

    it('tracks a lazily loaded row that was synced to a taken ID', async () => {
      const grouping = new GroupingRowsPlugin({});
      await setup({ rows: [], before: [grouping] });
      grouping.setGroups([{ key: 'a', value: 'a' }] as any);
      const loaded = [
        { id: 'r1', name: 'B' },
        { id: 'r2', name: 'C' },
      ];
      grouping.setGroupRows('a', loaded);
      grouping.expand('a');
      await nextFrame(2);
      grid.updateRow('r1', { id: 'r2' }, 'sync');
      await nextFrame(2);

      updateObject(loaded[0], { name: 'edited', id: 'r8' });
      await nextFrame(2);

      expect(loaded[0]).toEqual({ id: 'r8', name: 'edited' });
      expect(editing.dirtyRowIds).toEqual(['r8']);
      expect(editing.getOriginalRow('r8')).toEqual({ id: 'r2', name: 'B' });
    });

    it('answers isRowChanged() and firstTimeForRow for the waiting row', async () => {
      await setup({ config: gridMode });
      edit(1, 0, 'r2');
      const first: boolean[] = [];
      grid.on('cell-commit', ({ firstTimeForRow }: any) => first.push(firstTimeForRow));

      edit(1, 1, 'edited');

      expect([1, 2].map((at) => editing.isRowChanged(at))).toEqual([true, false]);
      expect(first).toEqual([false]);
    });

    it('does not wait under a key that another row uses', async () => {
      await setup();
      await grid.insertRow(3, { id: 'r1*', name: 'N1' }, false);
      editing.beginBulkEdit(1);
      type(input(0), '');
      editing.commitActiveRowEdit();

      await grid.insertRow(4, { id: 'r1', name: 'N2' }, false);
      await nextFrame(2);

      expect(names(editing.getDirtyRows().map(({ current }) => current as Row))).toEqual([':B', 'r1*:N1', 'r1:N2']);
      expect(names(editing.changedRows as Row[])).toEqual([':B']);
    });

    it('does not mark a ServerSide row as changed that is loaded with its old ID, without dirty tracking', async () => {
      const blocks: Array<() => void> = [];
      const getRows = ({ startNode, endNode }: { startNode: number; endNode: number }) =>
        new Promise<{ rows: Row[]; totalNodeCount: number }>((resolve) => {
          const rows = Array.from({ length: endNode - startNode }, (_, at) => ({
            id: `r${startNode + at}`,
            name: 'S',
          }));
          if (startNode) rows[0] = { id: 'r1', name: 'N' };
          blocks.push(() => resolve({ rows, totalNodeCount: 6 }));
        });
      await setup({
        rows: [],
        config: { dirtyTracking: false },
        after: [new ServerSidePlugin({ pageSize: 3, dataSource: { getRows } })],
      });
      blocks.shift()?.();
      await vi.waitFor(() => expect(blocks).toHaveLength(1));
      await nextFrame(2);
      editing.beginBulkEdit(1);
      type(input(0), '');
      editing.commitActiveRowEdit();

      blocks.shift()?.();
      await nextFrame(2);

      expect(names(editing.changedRows as Row[])).toEqual([':S']);
    });

    it('does not hand its tracking to the other row while a ServerSide refresh arrives', async () => {
      const rows = ['r0', 'r1', 'r2', 'r3', 'r4'].map((id, at) => ({ id, name: `S${at}` }));
      const getRows = async ({ startNode, endNode }: { startNode: number; endNode: number }) => {
        if (startNode) await new Promise((resolve) => setTimeout(resolve, 20));
        return { rows: structuredClone(rows.slice(startNode, endNode)), totalNodeCount: rows.length };
      };
      const serverSide = new ServerSidePlugin({ pageSize: 3, dataSource: { getRows } });
      await setup({ rows: [], after: [serverSide] });
      const isLoaded = () => expect(grid.rows.map((row: Row) => row.id)).toEqual(['r0', 'r1', 'r2', 'r3', 'r4']);
      await vi.waitFor(isLoaded);
      grid.updateRow('r4', { id: 'r1' });
      await nextFrame(2);

      serverSide.refresh();
      await nextFrame(2);
      await vi.waitFor(isLoaded);

      expect(editing.dirtyRowIds).toEqual([]);
      editing.revertAll();
      expect(grid.rows).toEqual(rows);
    });

    describe('and a ServerSide block is reloaded', () => {
      async function setupBlocks() {
        const ids = ['r0', 'r1', 'r2', 'r3'];
        const getRows = async ({ startNode, endNode }: { startNode: number; endNode: number }) => ({
          rows: ids.slice(startNode, endNode).map((id, at) => ({ id, name: `S${startNode + at}` })),
          totalNodeCount: ids.length,
        });
        const serverSide = new ServerSidePlugin({ pageSize: 2, dataSource: { getRows } });
        await setup({ rows: [], config: gridMode, after: [serverSide] });
        await vi.waitFor(() => expect(grid.rows.map((row: Row) => row.id)).toEqual(ids));
        edit(1, 0, 'r2');
        ids[2] = 'r7';
        return serverSide;
      }

      it('moves the tracking when that frees its new ID', async () => {
        const serverSide = await setupBlocks();

        await serverSide.reloadBlocks([1]);

        expect(grid.rows.map((row: Row) => row.id)).toEqual(['r0', 'r2', 'r7', 'r3']);
        expect(editing.changedRowIds).toEqual(['r2']);
        expect(editing.dirtyRowIds).toEqual(['r2']);
      });

      it('forgets the row when it was in that block', async () => {
        const serverSide = await setupBlocks();

        await serverSide.reloadBlocks([0]);

        expect(grid.rows.map((row: Row) => row.id)).toEqual(['r0', 'r1', 'r2', 'r3']);
        expect(editing.dirtyRowIds).toEqual([]);
        expect(names(editing.changedRows as Row[])).not.toContain('r2:S1');
      });
    });

    it('keeps its old ID when the data is replaced', async () => {
      await setup({ config: gridMode });
      edit(1, 0, '');
      grid.rows = flat();
      await nextFrame(2);

      expect(editing.changedRowIds).toEqual(['r1']);
      expect(names(editing.changedRows as Row[])).toEqual(['r1:B']);
    });

    it('does not give away an ID that a waiting row is still tracked under', async () => {
      await setup({ config: gridMode });
      edit(1, 0, 'r2');

      edit(0, 0, 'r1');
      edit(1, 0, 'r9');
      await nextFrame(2);

      expect(names(editing.changedRows as Row[])).toEqual(['r1:A', 'r9:B']);
      expect(editing.getOriginalRow('r9')).toEqual({ id: 'r1', name: 'B' });
      expect(editing.getOriginalRow('r1')).toEqual({ id: 'r0', name: 'A' });
    });

    it('crosses the tracking of two rows that swap their IDs, and reverts it', async () => {
      await setup({ config: gridMode });
      edit(1, 0, 'r2');
      edit(2, 0, 'r1');
      await nextFrame(2);

      expect(names(editing.changedRows as Row[])).toEqual(['r1:C', 'r2:B']);
      expect(editing.getOriginalRow('r2')).toEqual({ id: 'r1', name: 'B' });
      expect(editing.getOriginalRow('r1')).toEqual({ id: 'r2', name: 'C' });

      editing.revertAll();
      await nextFrame(2);

      expect(grid.sourceRows).toEqual(flat());
      expectPristine();
      expect(editing.getOriginalRow('r1')).toEqual({ id: 'r1', name: 'B' });
    });

    it('keeps tracking an ID that another row still has', async () => {
      await setup({
        rows: [
          { id: 'dup', name: 'A' },
          { id: 'dup', name: 'B' },
        ],
      });
      grid.updateRow('dup', { name: 'edited' });

      grid.updateRow('dup', { id: 'r9' });
      await nextFrame(2);

      expect(editing.changedRowIds).toEqual(['dup', 'r9']);
    });

    it('forgets the row once new data replaced it', async () => {
      await setup({ config: gridMode });
      edit(1, 0, 'r2');
      grid.rows = flat();
      await nextFrame(2);

      grid.updateRow('r1', { name: 'edited' });

      expect(names(editing.changedRows as Row[])).toEqual(['r1:edited']);
    });
  });

  // #endregion

  // #region Tree

  describe('of a Tree child', () => {
    let tree: TreePlugin;
    const family = (): Row[] => [
      { id: 'p', name: 'P', children: [{ id: 'c1', name: 'C' }] },
      { id: 'q', name: 'Q', children: [{ id: 'c7', name: 'D' }] },
    ];

    async function setupTree() {
      tree = new TreePlugin({ defaultExpanded: true });
      await setup({ rows: family(), before: [tree] });
    }

    async function renameChild() {
      await setupTree();
      grid.updateRow('c1', { id: 'c9' });
      await nextFrame(2);
    }

    it('keeps the tracking of a collapsed row whose ID is typed elsewhere', async () => {
      await setupTree();
      grid.updateRow('c7', { name: 'edited' });
      tree.collapse('q');
      await nextFrame(2);
      const child = grid.sourceRows[0].children[0];

      editing.beginBulkEdit(1);
      type(input(0), 'c7');
      editing.commitActiveRowEdit();
      await nextFrame(2);
      expect(child.id).toBe('c7');

      editing.beginBulkEdit(1);
      type(input(0), 'c9');
      editing.commitActiveRowEdit();
      await nextFrame(2);

      expect(names(editing.changedRows as Row[])).toEqual(['c7:edited', 'c9:C']);
      expect(editing.getOriginalRow('c7')).toEqual({ id: 'c7', name: 'D' });
    });

    describe('that takes the ID of a changed, collapsed row', () => {
      async function takeCollapsedId() {
        await setupTree();
        grid.updateRow('c7', { name: 'edited' });
        tree.collapse('q');
        await nextFrame(2);
        editing.beginBulkEdit(1);
        type(input(0), 'c7');
        editing.commitActiveRowEdit();
        grid.sort('name', 'asc');
        await nextFrame(2);
      }

      it('reports both rows', async () => {
        await takeCollapsedId();

        expect(names(editing.changedRows as Row[])).toEqual(['c7:C', 'c7:edited']);
        expect(names(editing.getDirtyRows().map(({ current }) => current as Row))).toEqual(
          names([...grid.sourceRows, ...grid.sourceRows.flatMap((row: Row) => row.children)]),
        );
      });

      it('reverts both rows', async () => {
        await takeCollapsedId();

        editing.revertAll();
        await nextFrame(2);

        expect(grid.sourceRows).toEqual(family());
        expectPristine();
      });

      it.each<[string, () => unknown]>([
        ['markAllPristine()', () => editing.markAllPristine()],
        ['markAsPristine() per root', () => ['q', 'p'].forEach((id) => editing.markAsPristine(id))],
      ])('accepts both rows with %s, and tracks them apart afterwards', async (_name, accept) => {
        await takeCollapsedId();

        accept();
        expect(editing.dirtyRowIds).toEqual([]);

        editing.beginBulkEdit(1);
        type(input(0), 'c9');
        editing.commitActiveRowEdit();
        await nextFrame(2);
        expect(editing.dirtyRowIds.sort()).toEqual(['c9', 'p']);
        expect(editing.getOriginalRow('c9')).toEqual({ id: 'c7', name: 'C' });
        expect(editing.getOriginalRow('c7')).toEqual({ id: 'c7', name: 'edited' });

        grid.updateRow('c7', { name: 'again' });
        ['c7', 'c9'].forEach((id) => editing.markAsPristine(id));
        expect(editing.dirtyRowIds).toEqual([]);
      });
    });

    it.each<[string, Record<string, unknown>]>([
      ['an ID', { 'children.0.id': 'c9' }],
      ['a replacement', { 'children.0': { id: 'c9', name: 'C' } }],
    ])('accepts %s synced through the parent while its own ID is empty', async (_name, changes) => {
      await setupTree();
      grid.updateRow('c1', { id: '' });
      await nextFrame(2);
      expect(editing.dirty).toBe(true);

      grid.updateRow('p', changes, 'sync');
      await nextFrame(2);

      expect(editing.dirtyRowIds).toEqual([]);
      expect(editing.changedRowIds).toEqual([]);
      expect(editing.getOriginalRow('c9')).toEqual({ id: 'c9', name: 'C' });
    });

    describe('among its siblings', () => {
      const siblings = (): Row[] => [
        { id: 'p', name: 'P', children: ['1', '2'].map((n) => ({ id: `c${n}`, name: n })) },
        { id: 'r3', name: 'R' },
      ];
      const setupSiblings = (rows = siblings()) => setup({ rows, before: [new TreePlugin({ defaultExpanded: true })] });
      const typeId = async (at: number, id: string) => {
        editing.beginBulkEdit(at);
        type(input(0, at), id);
        editing.commitActiveRowEdit();
        await nextFrame(2);
      };

      it.each<[string, [string, string][], () => unknown]>([
        [
          'swapped IDs by revertAll()',
          [
            ['c1', 'c2'],
            ['c2', 'c1'],
          ],
          () => editing.revertAll(),
        ],
        [
          'swapped IDs by reverting the parent',
          [
            ['c1', 'c2'],
            ['c2', 'c1'],
          ],
          () => editing.revertRow('p'),
        ],
        [
          'shifted IDs by revertAll()',
          [
            ['c2', 'c5'],
            ['c1', 'c2'],
          ],
          () => editing.revertAll(),
        ],
        [
          'shifted IDs by reverting the parent',
          [
            ['c2', 'c5'],
            ['c1', 'c2'],
          ],
          () => editing.revertRow('p'),
        ],
      ])('restores %s', async (_name, renames, revert) => {
        await setupSiblings();
        // Resolved up front: an ID may be handed over within the batch.
        const rows = new Map(grid.sourceRows[0].children.map((row: Row) => [row.id, row]));
        const lookup = vi.spyOn(grid, '_getSourceRowEntry').mockImplementation(((id: string) => {
          return { row: rows.get(id), index: -1 };
        }) as any);
        grid.updateRows(renames.map(([id, to]) => ({ id, changes: { id: to } })));
        lookup.mockRestore();
        await nextFrame(2);

        revert();
        await nextFrame(2);
        expect(grid.sourceRows).toEqual(siblings());
        expect(editing.dirtyRowIds).toEqual([]);

        ['c1', 'c2'].forEach((id) => editing.revertRow(id));
        await nextFrame(2);
        expect(grid.sourceRows).toEqual(siblings());
        expect(editing.getOriginalRow('c1')).toEqual({ id: 'c1', name: '1' });
      });

      it.each([
        ['a child and then its parent', ['c1', 'c9'], ['p', 'c1']],
        ['siblings', ['c2', 'c5'], ['c1', 'c2']],
      ])('starts over when the original data is loaded again after IDs moved along %s', async (_name, ...renames) => {
        await setupSiblings();
        for (const [id, to] of renames) grid.updateRow(id, { id: to });
        await nextFrame(2);

        grid.rows = siblings();
        await nextFrame(2);
        expect(editing.dirtyRowIds).toEqual([]);
        editing.revertAll();
        await nextFrame(2);

        expect(grid.sourceRows).toEqual(siblings());
      });

      it.each([true, false])(
        'tracks a child in edit whose rows were replaced by copies (rendered: %s)',
        async (rendered) => {
          await setupSiblings();
          editing.beginBulkEdit(1);
          const child = grid.rows[1];
          grid.rows = grid.sourceRows.map((row: Row) => ({ ...row, children: row.children?.map((c) => ({ ...c })) }));
          await nextFrame(2);
          expect(grid.rows[1]).toBe(child);

          type(input(0), 'r5');
          editing.commitActiveRowEdit();
          if (rendered) {
            grid.refreshVirtualWindow(true);
            await nextFrame(2);
          }

          expect(child.id).toBe('r5');
          expect(editing.changedRows).toEqual([child]);
          expect(editing.dirtyRowIds).toContain('r5');
          expect(editing.getOriginalRow('r5')).toEqual({ id: 'c1', name: '1' });
        },
      );

      it('keeps the tracking of a child that only the row in edit still has', async () => {
        const tree = new TreePlugin({ defaultExpanded: false });
        await setup({ rows: siblings(), before: [tree] });
        grid.updateRow('c1', { name: 'edited' });
        editing.beginBulkEdit(0);
        const [parent, root] = grid.sourceRows;
        grid.rows = [{ ...parent, children: [] }, root];
        await nextFrame(2);
        expect(grid.rows[0]).toBe(parent);

        grid.updateRow('r3', { id: 'c1' });
        updateObject(root, { id: 'r8' });

        expect(editing.changedRowIds.sort()).toEqual(['c1', 'r8']);
        expect(editing.getOriginalRow('c1')).toEqual({ id: 'c1', name: '1' });
        expect(editing.getOriginalRow('r8')).toEqual({ id: 'r3', name: 'R' });
      });

      it('keeps tracking a renamed child that moved to another parent when the first one is reverted', async () => {
        await setupSiblings();
        grid.updateRow('c1', { id: 'c9' });
        const [p, r3] = grid.sourceRows;
        const child = p.children[0];
        grid.updateRow('p', { children: [p.children[1]] });
        grid.updateRow('r3', { children: [child] });
        await nextFrame(2);

        editing.revertRow('p');
        await nextFrame(2);

        expect(p).toEqual(siblings()[0]);
        expect(r3.children).toEqual([child]);
        expect(editing.changedRowIds).toContain('c9');
        expect(editing.isDirty('c9')).toBe(true);
        expect(editing.getOriginalRow('c9')).toEqual({ id: 'c1', name: '1' });
        editing.markAsPristine('c9');
        expect(editing.isDirty('p')).toBe(false);
        expect(editing.getOriginalRow('p')).toEqual(siblings()[0]);
      });

      it.each<[string, () => unknown]>([
        ['markAsPristine() on its parent', () => editing.markAsPristine('p')],
        ['markAllPristine()', () => editing.markAllPristine()],
      ])('accepts a renamed child in edit whose rows were replaced, by %s', async (_name, accept) => {
        await setupSiblings();
        editing.beginBulkEdit(1);
        const child = grid.rows[1];
        grid.rows = structuredClone(grid.sourceRows);
        await nextFrame(2);
        updateObject(child, { id: 'c9' });

        accept();

        expect(grid.rows[1]).toBe(child);
        expect(editing.isDirty('c9')).toBe(false);
        expect(editing.getOriginalRow('c9')).toEqual({ id: 'c9', name: '1' });
        expect(editing.isDirty('p')).toBe(false);
      });

      it.each(['', 'r3'])('accepts copies of children that are synced with their parent (ID "%s")', async (id) => {
        await setupSiblings();
        await typeId(1, id);

        grid.updateRow('p', { children: structuredClone(grid.sourceRows[0].children) }, 'sync');
        await nextFrame(2);

        expect(editing.dirtyRowIds).toEqual([]);
        editing.revertAll();
        await nextFrame(2);
        expect(names(grid.sourceRows[0].children)).toEqual([`${id}:1`, 'c2:2'].sort());
      });

      it.each(['', 'r3'])('accepts copies of a child that was renamed twice (ID "%s")', async (id) => {
        await setupSiblings();
        await typeId(1, 'c6');
        await typeId(1, id);

        grid.updateRow('p', { children: structuredClone(grid.sourceRows[0].children) }, 'sync');
        await nextFrame(2);

        expect(editing.dirtyRowIds).toEqual([]);
        expect(editing.dirty).toBe(false);
        editing.revertAll();
        await nextFrame(2);
        expect(names(grid.sourceRows[0].children)).toEqual([`${id}:1`, 'c2:2'].sort());
      });

      it('does not take the snapshot of another child after a partial sync', async () => {
        await setupSiblings();
        await typeId(1, 'c2');
        const [p] = grid.sourceRows;
        const [child] = p.children;
        grid.updateRow('p', { children: [...p.children].reverse() });

        grid.updateRow('p', { 'children.length': 3 }, 'sync');
        await nextFrame(2);

        expect(child).toEqual({ id: 'c2', name: '1' });
        expect(editing.getOriginalRow('c1')).toEqual({ id: 'c1', name: '1' });
      });

      it('keeps tracking a child whose ID is updated through its parent', async () => {
        await setupSiblings();
        grid.updateRow('c1', { name: 'edited' });

        grid.updateRow('p', { 'children.0.id': 'c9' });
        await nextFrame(2);

        expect(names(editing.changedRows as Row[])).toContain('c9:edited');
      });

      it('keeps tracking a renamed root when a parent is reverted whose child took its ID', async () => {
        await setupSiblings();
        grid.updateRow('r3', { id: 'c9' });
        grid.updateRow('p', { 'children.0.id': 'c9' });

        editing.revertRow('p');
        await nextFrame(2);

        expect(names(grid.sourceRows[0].children)).toEqual(['c1:1', 'c2:2']);
        expect(editing.getOriginalRow('c9')).toEqual({ id: 'r3', name: 'R' });
        expect(editing.changedRowIds).toEqual(['c9']);
      });

      it('moves the baseline of a child that is synced to a replacement with another ID', async () => {
        await setupSiblings();

        grid.updateRow('p', { 'children.0': { id: 'c9', name: 'new' } }, 'sync');
        await nextFrame(2);

        expect(editing.getOriginalRow('c9')).toEqual({ id: 'c9', name: 'new' });
        expect(editing.dirtyRowIds).toEqual([]);
      });

      it('accepts a child without an ID that is synced with its parent', async () => {
        await setupSiblings();
        await typeId(1, '');
        const [p] = grid.sourceRows;

        grid.updateRow('p', { children: [p.children[0]] }, 'sync');
        await nextFrame(2);

        expect([editing.dirty, editing.isDirty('c1')]).toEqual([false, false]);
        editing.revertRow('c1');
        editing.revertAll();
        await nextFrame(2);
        expect(p.children).toEqual([{ id: '', name: '1' }]);
      });

      it('keeps tracking a renamed root that is wrapped in a new parent', async () => {
        await setupSiblings([{ id: 'c1', name: '1' }]);
        const row = grid.sourceRows[0];
        grid.updateRow('c1', { id: 'c9' });
        await nextFrame(2);

        grid.rows = [{ id: 'p', name: 'P', children: [row] }];
        await nextFrame(2);

        expect(editing.isDirty('c9')).toBe(true);
        expect(editing.getOriginalRow('c9')).toEqual({ id: 'c1', name: '1' });
        editing.revertRow('c9');
        await nextFrame(2);
        expect(row).toEqual({ id: 'c1', name: '1' });
        expect(editing.dirtyRowIds).toEqual([]);
      });

      it('reverts a parent that a renamed child was moved into', async () => {
        const rows = (): Row[] => [siblings()[0], { id: 'q', name: 'Q', children: [{ id: 'c4', name: '4' }] }];
        await setupSiblings(rows());
        const [p, q] = grid.sourceRows;
        const moved = p.children[0];
        grid.updateRow('p', { children: [p.children[1]] });
        grid.updateRow('q', { children: [...q.children, moved] });
        grid.updateRow('c4', { id: 'c6' });
        grid.updateRow('c1', { id: 'c4' });
        await nextFrame(2);

        editing.revertRow('q');
        await nextFrame(2);

        expect(q).toEqual(rows()[1]);
        expect(editing.isDirty('c4')).toBe(false);
        expect(editing.getOriginalRow('c4')).toEqual({ id: 'c4', name: '4' });
        editing.revertAll();
        await nextFrame(2);
        expect(grid.sourceRows).toEqual(rows());
      });

      it('reverts a parent that took the old ID of its child', async () => {
        await setupSiblings();
        grid.updateRow('c1', { id: 'c9' });
        grid.updateRow('p', { id: 'c1' });
        await nextFrame(2);

        editing.revertRow('c1');
        await nextFrame(2);

        expect(grid.sourceRows).toEqual(siblings());
        expect(editing.dirtyRowIds).toEqual([]);
        expect(editing.getOriginalRow('p')).toEqual(siblings()[0]);
      });

      it('keeps the baseline of a child that was synced to a taken ID', async () => {
        await setupSiblings();
        const child = grid.sourceRows[0].children[0];
        grid.updateRow('c1', { id: 'c2' }, 'sync');
        updateObject(child, { name: 'edited' });
        grid.updateRow('r3', { id: 'r4' });
        await nextFrame(2);
        expect(editing.getOriginalRow('c2')).toEqual({ id: 'c2', name: '2' });

        updateObject(child, { id: 'c8' });
        await nextFrame(2);

        expect(editing.isDirty('c8')).toBe(true);
        expect(editing.getOriginalRow('c8')).toEqual({ id: 'c2', name: '1' });
      });

      it('accepts all rows while a child has the ID of its parent', async () => {
        await setupSiblings();
        await typeId(1, 'p');

        editing.markAllPristine();

        expect(editing.dirtyRowIds).toEqual([]);
      });

      it('leaves a changed root alone when the parent of a child with its ID is accepted', async () => {
        await setupSiblings();
        grid.updateRow('r3', { name: 'edited' });
        await typeId(1, 'r3');

        editing.markAsPristine('p');

        expect(names(editing.getDirtyRows().map(({ current }) => current as Row))).toContain('r3:edited');
        expect(editing.getOriginalRow('r3')).toEqual({ id: 'r3', name: 'R' });
        editing.revertAll();
        expect(grid.sourceRows[1]).toEqual({ id: 'r3', name: 'R' });
      });

      it('keeps the baseline of an accepted child without an ID', async () => {
        await setupSiblings();
        await typeId(1, '');
        editing.markAsPristine('c1');
        grid.updateRow('r3', { id: 'r8' });
        await nextFrame(2);

        editing.beginBulkEdit(1);
        type(input(1), 'edited');
        editing.commitActiveRowEdit();

        expect(editing.isDirty('c1')).toBe(true);
        expect(editing.getOriginalRow('c1')).toEqual({ id: '', name: '1' });
      });

      it('finds the baseline of a child without an ID next to duplicate IDs', async () => {
        const rows = siblings();
        rows[0].children = ['d', 'd', 'c1'].map((id, at) => ({ id, name: `${at}` }));
        await setupSiblings(rows);
        await typeId(3, '');

        editing.markAsPristine('p');

        expect(editing.getOriginalRow('c1')).toEqual({ id: '', name: '2' });
      });
    });

    it('keeps tracking a child without an ID while it is collapsed', async () => {
      await setupTree();
      editing.beginBulkEdit(1);
      type(input(0), '');
      editing.commitActiveRowEdit();
      tree.collapseAll();
      await nextFrame(2);
      expect(names(editing.changedRows as Row[])).toEqual([':C']);
      tree.expandAll();
      await nextFrame(2);

      editing.beginBulkEdit(1);
      type(input(0), 'c9');
      editing.commitActiveRowEdit();
      await nextFrame(2);

      expect(editing.changedRowIds).toEqual(['c9']);
      expect(editing.getOriginalRow('c9')).toEqual({ id: 'c1', name: 'C' });
    });

    it.each<[string, () => unknown]>([
      ['the parent is reverted', () => editing.revertRow('p')],
      ['the data is replaced', () => (grid.rows = family())],
    ])('shares the baseline with the parent again after %s', async (_name, act) => {
      await renameChild();

      act();
      await nextFrame(2);
      expect(editing.getOriginalRow('c1')).toEqual({ id: 'c1', name: 'C' });
      expect(editing.changedRowIds).toEqual([]);

      grid.updateRow('c1', { name: 'edited' });
      editing.markAsPristine('c1');
      expect(editing.dirty).toBe(false);
    });

    it('tracks the child under its new ID and reverts it', async () => {
      await renameChild();
      expect(editing.dirtyRowIds.sort()).toEqual(['c9', 'p']);
      expect(editing.getOriginalRow('c9')).toEqual({ id: 'c1', name: 'C' });

      editing.revertRow('c9');
      await nextFrame(2);

      expect(grid.sourceRows[0].children).toEqual([{ id: 'c1', name: 'C' }]);
      expectPristine();
    });

    it('does not give the old baseline to a new row that takes the old ID', async () => {
      await renameChild();

      await grid.insertRow(0, { id: 'c1', name: 'New' }, false);
      editing.markAsPristine('c1');

      expect(editing.getOriginalRow('c1')).toEqual({ id: 'c1', name: 'New' });
      expect(editing.getOriginalRow('c9')).toEqual({ id: 'c1', name: 'C' });
      editing.markAllPristine();
      expect(editing.getOriginalRow('c9')).toEqual({ id: 'c9', name: 'C' });
      expect(editing.dirty).toBe(false);
    });
  });

  // #endregion
});
