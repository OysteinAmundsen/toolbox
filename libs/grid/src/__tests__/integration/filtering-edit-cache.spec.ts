/**
 * Integration tests: FilteringPlugin re-filters after an in-place edit (PR #525).
 *
 * The core hands the consumer's `rows` array to the first plugin unchanged while no
 * core sort is active, and MultiSort passes its input through when it has no model —
 * so an edit (which mutates a row in place) leaves Filtering's input reference
 * unchanged. Its input-identity cache must still be dropped, or a row that no longer
 * matches the filter stays visible. Covers commits, undo/redo (`updateRow(…, 'history')`,
 * which skips `cell-edit-committed`) and dirty-tracking rollback (`revertRow`/`revertAll`).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import '../../index';
import '../../lib/features/editing';
import '../../lib/features/filtering';
import '../../lib/features/multi-sort';
import '../../lib/features/undo-redo';

interface Row {
  id: number;
  active: boolean;
}

async function createGrid(features: Record<string, unknown>, getRowId = (row: Row) => String(row.id)) {
  const grid = document.createElement('tbw-grid') as any;
  grid.gridConfig = {
    columns: [
      { field: 'id', header: 'Id' },
      { field: 'active', header: 'Active', type: 'boolean', editable: true },
    ],
    getRowId,
    features,
  };
  grid.rows = [
    { id: 1, active: true },
    { id: 2, active: true },
    { id: 3, active: false },
    { id: 4, active: false }, // always filtered out, so a filtered view is distinguishable from an unfiltered one
  ];
  document.body.appendChild(grid);
  await grid.ready();
  return grid;
}

const visibleIds = (grid: any) => (grid._rows as Row[]).map((r) => r.id);

describe('Filtering re-filters after an in-place edit', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it.each([
    ['Filtering only', { filtering: true, editing: true }],
    ['MultiSort before Filtering', { multiSort: true, filtering: true, editing: true }],
    ['Filtering before MultiSort', { filtering: true, multiSort: true, editing: true }],
  ])('drops a row that no longer matches after a Space toggle (%s)', async (_label, features) => {
    const grid = await createGrid(features);
    grid.getPluginByName('filtering').setFilter('active', { type: 'boolean', operator: 'equals', value: true });
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2]));

    // Space on a boolean cell: Editing commits in place, then requests a ROWS render.
    grid._focusRow = 0;
    grid._focusCol = 1;
    grid.getPluginByName('editing').onKeyDown(new KeyboardEvent('keydown', { key: ' ' }));

    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([2]));
  });

  /** Space-toggle the `active` cell of the row at display index `rowIndex` (Editing's real commit path). */
  const toggleActive = (grid: any, rowIndex: number) => {
    grid._focusRow = rowIndex;
    grid._focusCol = 1;
    grid.getPluginByName('editing').onKeyDown(new KeyboardEvent('keydown', { key: ' ' }));
  };

  /** Toggle row 3 false → true, then filter `active = true` (row 4 stays out) so the edited row is visible and cached. */
  async function editThenFilter(features: Record<string, unknown>) {
    const grid = await createGrid({ multiSort: true, filtering: true, ...features });
    toggleActive(grid, 2);
    await vi.waitFor(() => expect(grid.getRow('3')?.active).toBe(true));
    grid.getPluginByName('filtering').setFilter('active', { type: 'boolean', operator: 'equals', value: true });
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2, 3]));
    return grid;
  }

  it('re-filters after undo (history path skips cell-edit-committed)', async () => {
    const grid = await editThenFilter({ editing: true, undoRedo: true });

    grid.getPluginByName('undoRedo').undo();
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2]));
  });

  it('re-filters after redo (history path skips cell-edit-committed)', async () => {
    const grid = await createGrid({ multiSort: true, filtering: true, editing: true, undoRedo: true });
    const undoRedo = grid.getPluginByName('undoRedo');
    toggleActive(grid, 0); // row 1: true → false
    await vi.waitFor(() => expect(grid.getRow('1')?.active).toBe(false));
    undoRedo.undo(); // row 1 back to true, before any filter
    await vi.waitFor(() => expect(grid.getRow('1')?.active).toBe(true));
    grid.getPluginByName('filtering').setFilter('active', { type: 'boolean', operator: 'equals', value: true });
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2]));

    undoRedo.redo(); // row 1 → false via updateRow(…, 'history')
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([2]));
  });

  it.each([
    ['revertRow', (editing: any) => editing.revertRow('3')],
    ['revertAll', (editing: any) => editing.revertAll()],
  ])('re-filters after %s rolls the row back', async (_label, revert) => {
    const grid = await editThenFilter({ editing: { dirtyTracking: true } });

    revert(grid.getPluginByName('editing'));
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2]));
  });

  it('a rollback removes the reverted edit from undo history', async () => {
    const grid = await editThenFilter({ editing: { dirtyTracking: true }, undoRedo: true });
    const undoRedo = grid.getPluginByName('undoRedo');
    expect(undoRedo.getUndoStack()).toHaveLength(1);

    grid.getPluginByName('editing').revertRow('3');
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2]));
    expect(undoRedo.getUndoStack()).toHaveLength(0);
  });

  it('revertAll reverts a dirty row the filter now hides, not just its history (#756)', async () => {
    const grid = await createGrid({ filtering: true, editing: { dirtyTracking: true }, undoRedo: true });
    grid.getPluginByName('filtering').setFilter('active', { type: 'boolean', operator: 'equals', value: true });
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2]));
    toggleActive(grid, 0); // row 1 → inactive: dirty AND filtered out
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([2]));

    grid.getPluginByName('editing').revertAll();

    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2]));
    expect(grid.getPluginByName('undoRedo').getUndoStack()).toEqual([]);
  });

  it('dirty status APIs and revertRow resolve a dirty row hidden by filtering (#1014)', async () => {
    const grid = await createGrid({ filtering: true, editing: { dirtyTracking: true } });
    const editing = grid.getPluginByName('editing');
    grid.getPluginByName('filtering').setFilter('active', { type: 'boolean', operator: 'equals', value: true });
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2]));

    toggleActive(grid, 0);
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([2]));

    const dirtyBeforeRevert = editing.isDirty('1');
    expect(dirtyBeforeRevert).toBe(true);
    expect(editing.isPristine('1')).toBe(false);
    expect(editing.dirty).toBe(true);
    expect(editing.pristine).toBe(false);
    expect(editing.dirtyRowIds).toEqual(['1']);
    expect(editing.getDirtyRows()).toEqual([
      {
        id: '1',
        original: { id: 1, active: true },
        current: { id: 1, active: false },
      },
    ]);

    editing.revertRow('1');
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2]));

    expect(grid.sourceRows[0].active).toBe(true);
    expect(editing.isDirty('1')).toBe(false);
    expect(editing.dirty).toBe(false);
    expect(editing.dirtyRowIds).toEqual([]);
    expect(editing.getDirtyRows()).toEqual([]);
  });

  it('changedRows and reset payload include a modified row hidden by filtering', async () => {
    const grid = await createGrid({ filtering: true, editing: true });
    const editing = grid.getPluginByName('editing');
    grid.getPluginByName('filtering').setFilter('active', { type: 'boolean', operator: 'equals', value: true });
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2]));

    const resetEvents: CustomEvent[] = [];
    grid.addEventListener('changed-rows-reset', (event: Event) => resetEvents.push(event as CustomEvent));
    toggleActive(grid, 0);
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([2]));

    expect(editing.changedRows).toEqual([grid.sourceRows[0]]);
    expect(editing.changedRowIds).toEqual(['1']);

    grid.resetChangedRows();

    expect(resetEvents[0].detail.rows).toEqual([grid.sourceRows[0]]);
    expect(resetEvents[0].detail.ids).toEqual(['1']);
    expect(editing.changedRows).toEqual([]);
  });

  it.each([
    ['markAsPristine', (editing: any) => editing.markAsPristine('1')],
    ['markAllPristine', (editing: any) => editing.markAllPristine()],
  ])('%s updates a dirty row hidden by filtering', async (_label, markPristine) => {
    const grid = await createGrid({ filtering: true, editing: { dirtyTracking: true } });
    const editing = grid.getPluginByName('editing');
    grid.getPluginByName('filtering').setFilter('active', { type: 'boolean', operator: 'equals', value: true });
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2]));

    toggleActive(grid, 0);
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([2]));

    markPristine(editing);

    expect(editing.isDirty('1')).toBe(false);
    expect(editing.dirty).toBe(false);
    expect(editing.dirtyRowIds).toEqual([]);
    expect(editing.getDirtyRows()).toEqual([]);
  });

  it('markAsDirty resolves the source row when it is hidden by filtering', async () => {
    const grid = await createGrid({ filtering: true, editing: { dirtyTracking: true } });
    const editing = grid.getPluginByName('editing');
    grid.getPluginByName('filtering').setFilter('active', { type: 'boolean', operator: 'equals', value: true });
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2]));

    const dirtyChanges: CustomEvent[] = [];
    grid.addEventListener('dirty-change', (event: Event) => dirtyChanges.push(event as CustomEvent));
    editing.markAsDirty('3');

    expect(editing.isRowChangedById('3')).toBe(true);
    expect(dirtyChanges).toHaveLength(1);
    expect(dirtyChanges[0].detail.row).toBe(grid.sourceRows[2]);
  });

  it('includes a newly inserted row hidden by filtering in getDirtyRows', async () => {
    const grid = await createGrid({ filtering: true, editing: { dirtyTracking: true } });
    const editing = grid.getPluginByName('editing');
    grid.getPluginByName('filtering').setFilter('active', { type: 'boolean', operator: 'equals', value: true });
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2]));
    let newRow: Row | undefined;
    grid.addEventListener('dirty-change', (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail.type === 'new') newRow = detail.row;
    });

    await grid.insertRow(0, { id: 5, active: false }, false);
    grid.getPluginByName('filtering').setFilter('active', { type: 'boolean', operator: 'equals', value: true });
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2]));
    editing.markAsNew('5');

    expect(editing.dirtyRowIds).toContain('5');
    expect(newRow).toBe(grid.sourceRows.find((row: Row) => row.id === 5));
    expect(editing.getDirtyRows()).toContainEqual({
      id: '5',
      original: undefined,
      current: { id: 5, active: false },
    });
  });

  it('revertAll stays linear when the filter hides every dirty-tracked row', async () => {
    const count = 2000;
    let idCalls = 0;
    const grid = document.createElement('tbw-grid') as any;
    grid.gridConfig = {
      columns: [
        { field: 'id', header: 'Id' },
        { field: 'active', header: 'Active', type: 'boolean', editable: true },
      ],
      getRowId: (row: Row) => {
        idCalls++;
        return String(row.id);
      },
      features: { filtering: true, editing: { dirtyTracking: true } },
    };
    grid.rows = Array.from({ length: count }, (_, i) => ({ id: i + 1, active: false }));
    document.body.appendChild(grid);
    await grid.ready();
    grid.getPluginByName('filtering').setFilter('active', { type: 'boolean', operator: 'equals', value: true });
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([]));

    idCalls = 0;
    grid.getPluginByName('editing').revertAll();

    expect(idCalls).toBeLessThan(count * 4); // a per-row source scan is ~count² / 2
  });

  it('revertAll reverts a hidden dirty row whose id is the empty string', async () => {
    const grid = await createGrid({ filtering: true, editing: { dirtyTracking: true } }, (row: Row) =>
      row.id === 1 ? '' : String(row.id),
    );
    grid.getPluginByName('filtering').setFilter('active', { type: 'boolean', operator: 'equals', value: true });
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2]));
    toggleActive(grid, 0); // row 1 (id '') → inactive: dirty AND filtered out
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([2]));

    grid.getPluginByName('editing').revertAll();

    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2]));
  });
});

describe('A pending filterHandler response keeps rows changed in place since the request (#1054)', () => {
  interface Person {
    id: number;
    name: string;
    active: boolean;
  }

  const people = (): Person[] => [
    { id: 1, name: 'Alice', active: true },
    { id: 2, name: 'Alan', active: true },
    { id: 3, name: 'Bo', active: true },
  ];

  const nameEditor = (grid: any) => grid.querySelector('.cell[data-field="name"] input') as HTMLInputElement;
  const escapeNameEditor = (grid: any) => {
    nameEditor(grid).focus();
    nameEditor(grid).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
  };

  /** A grid with one filter request in flight; `respond` settles request `n` (default: the first). */
  async function createPending(beforeFilter?: (grid: any) => void, editing: object = { dirtyTracking: true }) {
    const pending: ((rows: Person[]) => void)[] = [];
    const filterHandler = vi.fn(() => new Promise<Person[]>((resolve) => pending.push(resolve)));
    const grid = document.createElement('tbw-grid') as any;
    grid.gridConfig = {
      columns: [
        { field: 'id', editable: true },
        { field: 'active', type: 'boolean', editable: true },
        { field: 'name', editable: true },
      ],
      getRowId: (row: Person) => String(row.id),
      features: { filtering: { filterHandler }, editing },
    };
    grid.rows = people();
    document.body.appendChild(grid);
    await grid.ready();
    beforeFilter?.(grid);
    const filter = () =>
      grid.getPluginByName('filtering').setFilter('name', { type: 'text', operator: 'contains', value: 'Al' });
    filter();
    const respond = async (rows: Person[], n = 0) => {
      pending[n](rows);
      await vi.waitFor(() => expect(grid.hasAttribute('aria-busy')).toBe(false));
      await grid.forceLayout();
    };
    return { grid, filterHandler, filter, respond, editing: grid.getPluginByName('editing') };
  }

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it.each([
    ['updateRow', (grid: any) => grid.updateRow('1', { active: false })],
    ['applyTransaction', (grid: any) => grid.applyTransaction({ update: [{ id: '1', changes: { active: false } }] })],
    [
      'an interactive commit',
      (grid: any) => {
        grid._focusRow = 0;
        grid._focusCol = 1;
        grid.getPluginByName('editing').onKeyDown(new KeyboardEvent('keydown', { key: ' ' }));
      },
    ],
  ])('keeps a change made by %s without asking the handler again', async (_label, change) => {
    const { grid, filterHandler, respond } = await createPending();
    const edited = grid.sourceRows[0];

    change(grid);
    const response = people().slice(0, 2);
    await respond(response);

    expect(grid.rows).toEqual([{ id: 1, name: 'Alice', active: false }, response[1]]);
    expect(grid.rows[0]).toBe(edited);
    expect(grid.rows[1]).toBe(response[1]);
    expect(filterHandler).toHaveBeenCalledTimes(1);
  });

  it('keeps the edited row dirty', async () => {
    const { grid, editing, respond } = await createPending();

    grid.updateRow('1', { name: 'Alicia' });
    await respond(people().slice(0, 2));

    expect(editing.isDirty('1')).toBe(true);
    expect(editing.changedRows).toEqual([{ id: 1, name: 'Alicia', active: true }]);
  });

  it.each([
    ['revertRow', (editing: any) => editing.revertRow('1')],
    ['revertAll', (editing: any) => editing.revertAll()],
  ])('keeps the values restored by %s', async (_label, revert) => {
    const { grid, editing, respond } = await createPending((g) => g.updateRow('1', { name: 'Alicia' }));

    revert(editing);
    await respond([{ id: 1, name: 'Alicia', active: true }]);

    expect(grid.rows).toEqual([{ id: 1, name: 'Alice', active: true }]);
    expect(editing.isDirty('1')).toBe(false);
  });

  it('takes the response for rows that revertAll had nothing to restore in', async () => {
    const { grid, editing, respond } = await createPending((g) => g.updateRow('1', { name: 'Alicia' }));

    editing.revertAll();
    await respond([
      { id: 1, name: 'Alicia', active: true },
      { id: 2, name: 'Alan from server', active: true },
    ]);

    expect(grid.rows.map((row: Person) => row.name)).toEqual(['Alice', 'Alan from server']);
  });

  it.each([
    ['a new ID', [['1', 10]], ['10 Alice', '2 Alan']],
    ['the ID of another row', [['1', 2]], ['2 Alice', '2 Alan']],
    ['a swapped ID', [['1', 9], ['2', 1], ['9', 2]], ['2 Alice', '1 Alan']], // prettier-ignore
  ])('matches a row given %s by the ID it had when the request started', async (_label, changes, expected) => {
    const { grid, respond } = await createPending();

    for (const [from, id] of changes) grid.updateRow(from, { id });
    await respond(people().slice(0, 2));

    expect(grid.rows.map((row: Person) => `${row.id} ${row.name}`)).toEqual(expected);
  });

  it.each([
    ["the grid's own rows", (row: Person) => row],
    ['copies', (row: Person) => ({ ...row })],
    ['the changed row and a copy', (row: Person) => (row.active ? { ...row } : row)],
    ['the unchanged row and a copy', (row: Person) => (row.active ? row : { ...row })],
  ])('keeps rows sharing an ID apart when the handler returns %s', async (_label, toResult) => {
    const { grid, respond } = await createPending((g) => (g.sourceRows[1].id = 1));

    grid.updateRow('1', { active: false });
    // The unchanged row comes first, so matching by ID alone would put the changed row in its place.
    const unchangedFirst = grid.sourceRows.slice(0, 2).sort((row: Person) => (row.active ? -1 : 1));
    const names = unchangedFirst.map((row: Person) => row.name);
    await respond(unchangedFirst.map(toResult));

    expect(grid.rows.map((row: Person) => row.name)).toEqual(names);
  });

  it('matches rows after the handler reordered its rows argument in place', async () => {
    const { grid, filterHandler, respond } = await createPending();

    (filterHandler.mock.calls[0] as unknown[][])[1].reverse();
    grid.updateRow('1', { active: false });
    await respond(people());

    expect(grid.rows.map((row: Person) => `${row.name} ${row.active}`)).toEqual([
      'Alice false',
      'Alan true',
      'Bo true',
    ]);
  });

  it('matches rows by the getRowId the request started with', async () => {
    const { grid, respond } = await createPending();

    grid.updateRow('1', { active: false });
    // IDs under the new resolver: Alice is '2', Alan is '1'.
    grid.gridConfig = { ...grid.gridConfig, getRowId: (row: Person) => String(3 - row.id) };
    await grid.forceLayout();
    await respond(people().slice(0, 2));

    expect(grid.rows.map((row: Person) => `${row.name} ${row.active}`)).toEqual(['Alice false', 'Alan true']);
  });

  it('leaves a row returned by reference alone when it took over the ID of a changed row', async () => {
    const { grid, respond } = await createPending();

    grid.updateRow('1', { id: 9 });
    grid.updateRow('2', { id: 1 });
    await respond([grid.sourceRows[1]]);

    expect(grid.rows.map((row: Person) => row.name)).toEqual(['Alan']);
  });

  it('uses a changed row once when the response holds its ID twice', async () => {
    const { grid, respond } = await createPending();
    const edited = grid.sourceRows[0];

    grid.updateRow('1', { active: false });
    await respond([
      { id: 1, name: 'Alice', active: true },
      { id: 1, name: 'Alma', active: true },
    ]);
    expect(grid.rows.map((row: Person) => row.name)).toEqual(['Alice', 'Alma']);
    expect(grid.rows[0]).toBe(edited);
  });

  it('does not add a changed row again when the handler returned it by reference', async () => {
    const { grid, respond } = await createPending();

    grid.updateRow('1', { active: false });
    await respond([{ id: 1, name: 'Alma', active: true }, grid.sourceRows[0]]);

    expect(grid.rows.map((row: Person) => row.name)).toEqual(['Alma', 'Alice']);
  });

  it('keeps a cancelled edit that had changed the ID before the request started', async () => {
    const { grid, editing, respond } = await createPending((g) => {
      g.getPluginByName('editing').beginBulkEdit(0);
      g.updateRow('1', { id: 10 });
    });

    editing.cancelActiveRowEdit();
    await respond([{ ...people()[0], id: 10 }, people()[1]]);

    expect(grid.rows.map((row: Person) => row.id)).toEqual([1, 2]);
  });

  it.each([
    ['revertRow', undefined, (grid: any) => grid.getPluginByName('editing').revertRow('1')],
    [
      'cancelling a row edit',
      undefined,
      (grid: any) => {
        grid.getPluginByName('editing').beginBulkEdit(0);
        grid.getPluginByName('editing').cancelActiveRowEdit();
      },
    ],
    ['Escape in grid mode', { mode: 'grid' }, (grid: any) => escapeNameEditor(grid)],
    [
      'cancelling an edit of a row holding NaN',
      undefined,
      (grid: any) => {
        grid.sourceRows[0].score = NaN;
        grid.getPluginByName('editing').beginBulkEdit(0);
        grid.getPluginByName('editing').cancelActiveRowEdit();
      },
    ],
    [
      'Escape in a grid-mode cell holding NaN',
      { mode: 'grid' },
      (grid: any) => {
        grid.sourceRows[0].name = NaN;
        escapeNameEditor(grid);
      },
    ],
    [
      'updateRow writing NaN over NaN',
      undefined,
      (grid: any) => {
        grid.sourceRows[0].active = NaN;
        grid.updateRow('1', { active: NaN });
      },
    ],
    [
      'a transaction writing NaN over NaN',
      undefined,
      (grid: any) => {
        grid.sourceRows[0].active = NaN;
        grid.applyTransaction({ update: [{ id: '1', changes: { active: NaN } }] }, false);
      },
    ],
  ])('takes the response when %s changed nothing', async (_label, editing, revert) => {
    const { grid, respond } = await createPending(undefined, editing);

    revert(grid);
    await respond([{ id: 1, name: 'Alice from server', active: true }]);

    expect(grid.rows.map((row: Person) => row.name)).toEqual(['Alice from server']);
  });

  it('keeps the value restored by Escape in grid mode', async () => {
    const { grid, respond } = await createPending(
      (g) => {
        nameEditor(g).focus();
        g.sourceRows[0].name = 'Alicia';
      },
      { mode: 'grid' },
    );

    escapeNameEditor(grid);
    await respond([{ id: 1, name: 'Alicia', active: true }]);

    expect(grid.rows.map((row: Person) => row.name)).toEqual(['Alice']);
  });

  it('does not bring back a changed row that the response leaves out', async () => {
    const { grid, respond } = await createPending();

    grid.updateRow('3', { active: false });
    await respond(people().slice(0, 2));

    expect(grid.rows.map((row: Person) => row.id)).toEqual([1, 2]);
  });

  it('takes the response for rows last changed before the current request', async () => {
    const { grid, filter, respond } = await createPending();

    grid.updateRow('1', { name: 'Alicia' });
    filter(); // supersedes the first request
    await respond([{ id: 1, name: 'Alina', active: true }], 1);

    expect(grid.rows).toEqual([{ id: 1, name: 'Alina', active: true }]);
  });
});
