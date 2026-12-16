/**
 * Integration tests: UndoRedo targets the edited row by identity, not display index (#526).
 *
 * An `EditAction` used to be resolved as `this.rows[action.rowIndex]` — the CURRENTLY
 * displayed rows. Once a filter/sort changed the view between the edit and the undo/redo,
 * the stored index pointed at nothing (silent no-op) or at a different row (data corruption).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import '../../index';
import { resolveCellValue } from '../../lib/core/internal/value-accessor';
import '../../lib/features/editing';
import '../../lib/features/filtering';
import '../../lib/features/multi-sort';
import '../../lib/features/undo-redo';

interface Row {
  id: number;
  active: boolean;
}

async function createGrid(features: Record<string, unknown> = {}) {
  const grid = document.createElement('tbw-grid') as any;
  grid.gridConfig = {
    columns: [
      { field: 'id', header: 'Id', sortable: true },
      { field: 'active', header: 'Active', type: 'boolean', editable: true },
    ],
    getRowId: (row: Row) => String(row.id),
    features: { filtering: true, multiSort: true, editing: true, undoRedo: true, ...features },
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

/** Space-toggle the `active` cell of the row at display index `rowIndex` (Editing's real commit path). */
const toggleActive = (grid: any, rowIndex: number) => {
  grid._focusRow = rowIndex;
  grid._focusCol = 1;
  grid.getPluginByName('editing').onKeyDown(new KeyboardEvent('keydown', { key: ' ' }));
};

const filterActive = (grid: any) =>
  grid.getPluginByName('filtering').setFilter('active', { type: 'boolean', operator: 'equals', value: true });

describe('UndoRedo resolves actions by row id (#526)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('records the row id on auto-recorded edits', async () => {
    const grid = await createGrid();
    toggleActive(grid, 2);
    await vi.waitFor(() => expect(grid.getRow('3')?.active).toBe(true));

    expect(grid.getPluginByName('undoRedo').getUndoStack()[0]).toMatchObject({ rowId: '3', field: 'active' });
  });

  it('redo re-applies to a row that the undo filtered out of the view (issue repro)', async () => {
    const grid = await createGrid();
    const undoRedo = grid.getPluginByName('undoRedo');

    toggleActive(grid, 2); // row 3: false → true, no filter
    await vi.waitFor(() => expect(grid.getRow('3')?.active).toBe(true));
    filterActive(grid);
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2, 3]));

    undoRedo.undo(); // row 3 → false, filtered out
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2]));

    undoRedo.redo(); // row 3 → true, re-appears (was a no-op: rows[2] is undefined)
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2, 3]));
    expect(grid.sourceRows.find((r: Row) => r.id === 3).active).toBe(true);
  });

  it('undo reverts the edited row, not the row that took over its display index', async () => {
    const grid = await createGrid();
    const undoRedo = grid.getPluginByName('undoRedo');
    filterActive(grid);
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2]));

    toggleActive(grid, 0); // row 1: true → false, filtered out; view = [2]
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([2]));

    undoRedo.undo(); // must restore row 1, NOT write `true` into row 2 (now at index 0)
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2]));
    const source = grid.sourceRows as Row[];
    expect(source.find((r) => r.id === 1)?.active).toBe(true);
    expect(source.find((r) => r.id === 2)?.active).toBe(true);
  });

  it('undo after a sort reverts the edited row and focuses its new position', async () => {
    const grid = await createGrid({ filtering: false });
    const undoRedo = grid.getPluginByName('undoRedo');

    toggleActive(grid, 0); // row 1: true → false
    await vi.waitFor(() => expect(grid.getRow('1')?.active).toBe(false));

    grid.sort('id', 'desc'); // view = [4, 3, 2, 1]; index 0 is now row 4
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([4, 3, 2, 1]));

    undoRedo.undo();
    await vi.waitFor(() => expect(grid.getRow('1')?.active).toBe(true));
    expect(grid.getRow('4')?.active).toBe(false);
    await vi.waitFor(() => expect(grid._focusRow).toBe(3));
  });

  it('undo that re-admits a filtered-out row focuses its post-render position', async () => {
    const grid = await createGrid({ multiSort: false });
    const undoRedo = grid.getPluginByName('undoRedo');
    filterActive(grid);
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2]));

    toggleActive(grid, 0); // row 1: true → false, filtered out; view = [2]
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([2]));
    grid._focusRow = 0;
    grid._focusCol = 0; // the undo must move focus to the `active` column (1)

    undoRedo.undo(); // row 1 is NOT in the view until the re-filter runs
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([1, 2]));
    await vi.waitFor(() => expect([grid._focusRow, grid._focusCol]).toEqual([0, 1]));
  });

  it('undo of an edit on a since-deleted row is a silent no-op', async () => {
    const grid = await createGrid({ filtering: false, multiSort: false });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    toggleActive(grid, 0);
    await vi.waitFor(() => expect(grid.getRow('1')?.active).toBe(false));
    grid.rows = grid.sourceRows.filter((r: Row) => r.id !== 1);
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([2, 3, 4]));

    expect(grid.getPluginByName('undoRedo').undo()).not.toBeNull();
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('TBW041'));
    warn.mockRestore();
  });

  it('a cascaded recordEdit() resolves its row id from the display index at record time', async () => {
    const grid = await createGrid({ filtering: false });
    const undoRedo = grid.getPluginByName('undoRedo');

    undoRedo.recordEdit(1, 'active', true, false); // row 2 at display index 1
    grid.sourceRows.find((r: Row) => r.id === 2).active = false;
    expect(undoRedo.getUndoStack()[0]).toMatchObject({ rowId: '2', rowIndex: 1 });

    grid.sort('id', 'desc'); // row 2 moves to index 2; index 1 is row 3
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([4, 3, 2, 1]));

    undoRedo.undo();
    await vi.waitFor(() => expect(grid.getRow('2')?.active).toBe(true));
    expect(grid.getRow('3')?.active).toBe(false);
  });

  it('dirty tracking re-evaluates the edited row (by id) on keyboard undo after a sort', async () => {
    const grid = await createGrid({ filtering: false, editing: { dirtyTracking: true } });
    toggleActive(grid, 0); // row 1: true → false (dirty)
    await vi.waitFor(() => expect(grid.getRow('1')?.active).toBe(false));
    grid.sort('id', 'desc'); // index 0 is now row 4
    await vi.waitFor(() => expect(visibleIds(grid)).toEqual([4, 3, 2, 1]));

    const dirtyEvents: Array<{ rowId: string; type: string }> = [];
    grid.addEventListener('dirty-change', (e: CustomEvent) => dirtyEvents.push(e.detail));
    grid.getPluginByName('undoRedo').onKeyDown(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));

    await vi.waitFor(() => expect(grid.getRow('1')?.active).toBe(true));
    expect(dirtyEvents.map((d) => d.rowId)).not.toContain('4');
    expect(dirtyEvents.at(-1)).toMatchObject({ rowId: '1', type: 'pristine' });
  });
});

describe('programmatic undo()/redo() match the keyboard path (#563)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('a toolbar undo()/redo() emits undo/redo so app-owned state follows (issue repro)', async () => {
    const grid = await createGrid({ filtering: false, multiSort: false });
    const appState = new Map<string, boolean>([['1', true]]);
    const replay = (e: CustomEvent, kind: 'undo' | 'redo') => {
      const a = e.detail.action;
      appState.set(a.rowId, kind === 'undo' ? a.oldValue : a.newValue);
    };
    grid.addEventListener('undo', (e: CustomEvent) => replay(e, 'undo'));
    grid.addEventListener('redo', (e: CustomEvent) => replay(e, 'redo'));

    toggleActive(grid, 0); // row 1: true → false
    await vi.waitFor(() => expect(grid.getRow('1')?.active).toBe(false));
    appState.set('1', false); // app mirrors the commit

    grid.getPluginByName('undoRedo').undo();
    await vi.waitFor(() => expect(grid.getRow('1')?.active).toBe(true));
    expect(appState.get('1')).toBe(true);

    grid.getPluginByName('undoRedo').redo();
    await vi.waitFor(() => expect(grid.getRow('1')?.active).toBe(false));
    expect(appState.get('1')).toBe(false);
  });

  it('history-change drives toolbar enabled state across commit, undo, redo and clear', async () => {
    const grid = await createGrid({ filtering: false, multiSort: false });
    const undoRedo = grid.getPluginByName('undoRedo');
    const states: Array<{ canUndo: boolean; canRedo: boolean }> = [];
    grid.addEventListener('history-change', (e: CustomEvent) => states.push(e.detail));

    toggleActive(grid, 0); // auto-recorded from the real commit pipeline
    await vi.waitFor(() => expect(states).toEqual([{ canUndo: true, canRedo: false }]));

    undoRedo.undo();
    undoRedo.redo();
    undoRedo.clearHistory();
    expect(states.slice(1)).toEqual([
      { canUndo: false, canRedo: true },
      { canUndo: true, canRedo: false },
      { canUndo: false, canRedo: false },
    ]);
  });

  it('dirty tracking re-evaluates the row on programmatic undo', async () => {
    const grid = await createGrid({ filtering: false, multiSort: false, editing: { dirtyTracking: true } });
    toggleActive(grid, 0); // row 1 dirty
    await vi.waitFor(() => expect(grid.getRow('1')?.active).toBe(false));

    const dirtyEvents: Array<{ rowId: string; type: string }> = [];
    grid.addEventListener('dirty-change', (e: CustomEvent) => dirtyEvents.push(e.detail));
    grid.getPluginByName('undoRedo').undo();

    await vi.waitFor(() => expect(grid.getRow('1')?.active).toBe(true));
    expect(dirtyEvents.at(-1)).toMatchObject({ rowId: '1', type: 'pristine' });
  });
});

describe('row-ID map tracks direct _rows reassignment', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('_getRowEntry reports the current index after a core sort and after clearing it', async () => {
    const grid = await createGrid({ filtering: false, multiSort: false, undoRedo: false });
    expect(grid._getRowEntry('1')?.index).toBe(0); // primes the lazy map

    grid.sort('id', 'desc'); // fast path reassigns _rows directly
    expect(visibleIds(grid)).toEqual([4, 3, 2, 1]);
    expect(grid._getRowEntry('1')?.index).toBe(3);

    grid.sort(null);
    expect(visibleIds(grid)).toEqual([1, 2, 3, 4]);
    expect(grid._getRowEntry('1')?.index).toBe(0);
  });
});

describe('a cancelled row edit leaves no history behind (#756)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('drops the edits of the cancelled session and keeps other rows edited meanwhile', async () => {
    const grid = await createGrid({ filtering: false, multiSort: false });
    const editing = grid.getPluginByName('editing');
    const undoRedo = grid.getPluginByName('undoRedo');

    editing.beginBulkEdit(2); // row 3
    grid.updateRow('3', { active: true }); // committed inside the session
    grid.updateRow('1', { active: false }); // another row, edited while row 3 is open
    expect(undoRedo.getUndoStack()).toHaveLength(2);

    editing.cancelActiveRowEdit();
    await vi.waitFor(() => expect(grid.getRow('3')?.active).toBe(false));

    expect(undoRedo.getUndoStack()).toEqual([expect.objectContaining({ rowId: '1', field: 'active' })]);
    undoRedo.undo(); // row 1 → true
    undoRedo.redo(); // row 1 → false; the cancelled row-3 edit must not come back
    await vi.waitFor(() => expect(grid.getRow('1')?.active).toBe(false));
    expect(grid.getRow('3')?.active).toBe(false);
  });

  it('keeps an earlier committed edit when the row is reopened and cancelled unchanged', async () => {
    const grid = await createGrid({ filtering: false, multiSort: false });
    const editing = grid.getPluginByName('editing');
    const undoRedo = grid.getPluginByName('undoRedo');

    grid.updateRow('3', { active: true });
    editing.beginBulkEdit(2);
    editing.cancelActiveRowEdit();
    await vi.waitFor(() => expect(grid._activeEditRows).toBe(-1));

    expect(grid.getRow('3')?.active).toBe(true);
    expect(undoRedo.getUndoStack()).toHaveLength(1);
  });

  it('removes a cancelled nested-field edit from history once the rollback restores it (#758)', async () => {
    const grid = document.createElement('tbw-grid') as any;
    grid.gridConfig = {
      columns: [
        { field: 'id', header: 'Id' },
        { field: 'address.city', header: 'City', editable: true },
      ],
      getRowId: (row: { id: number }) => String(row.id),
      features: { editing: true, undoRedo: true },
    };
    grid.rows = [{ id: 1, address: { city: 'Oslo' } }];
    document.body.appendChild(grid);
    await grid.ready();
    const editing = grid.getPluginByName('editing');
    const undoRedo = grid.getPluginByName('undoRedo');

    editing.beginBulkEdit(0);
    grid.updateRow('1', { 'address.city': 'Bergen' });
    editing.cancelActiveRowEdit();
    await vi.waitFor(() => expect(grid._activeEditRows).toBe(-1));

    expect(grid.getRow('1').address.city).toBe('Oslo');
    expect(undoRedo.getUndoStack()).toHaveLength(0);
  });

  it('Ctrl+Z / Ctrl+Y inside an open row edit never rewind grid history (#1016)', async () => {
    const grid = document.createElement('tbw-grid') as any;
    grid.gridConfig = {
      columns: [
        { field: 'id', header: 'Id' },
        { field: 'name', header: 'Name', editable: true },
        { field: 'active', header: 'Active', type: 'boolean', editable: true },
      ],
      getRowId: (row: { id: number }) => String(row.id),
      features: { editing: true, undoRedo: true },
    };
    grid.rows = [{ id: 1, name: 'A', active: false }];
    document.body.appendChild(grid);
    await grid.ready();
    const editing = grid.getPluginByName('editing');
    const undoRedo = grid.getPluginByName('undoRedo');
    grid.updateRow('1', { name: 'B' });
    grid.updateRow('1', { name: 'C' });

    editing.beginBulkEdit(0);
    const editorIn = (col: number) =>
      grid.querySelector(`.cell.editing[data-col="${col}"]`)?.querySelector('input, select, button') as HTMLElement;
    await vi.waitFor(() => expect(editorIn(1)).toBeTruthy());
    const press = (target: Element, key: 'z' | 'y') =>
      target.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true }));
    // No native `beforeinput` fires: the freshly opened editor has no history of its own.
    press(editorIn(1), 'z'); // text editor
    press(editorIn(2) ?? grid.querySelector('.cell.editing[data-col="2"]'), 'z'); // non-text editor
    press(editorIn(1), 'y');
    await Promise.resolve();

    expect(grid.getRow('1').name).toBe('C');
    expect(undoRedo.getUndoStack()).toHaveLength(2);

    editing.cancelActiveRowEdit();
    await vi.waitFor(() => expect(grid._activeEditRows).toBe(-1));
    expect(undoRedo.getUndoStack()).toHaveLength(2); // nothing dropped

    press(grid, 'z'); // focus back on the grid → grid history applies
    expect(grid.getRow('1').name).toBe('B');
  });

  it('refreshes valueAccessor values when undoing a row without identity (#758)', async () => {
    const grid = document.createElement('tbw-grid') as any;
    grid.gridConfig = {
      columns: [
        { field: 'qty', header: 'Qty', editable: true },
        { field: 'total', header: 'Total', valueAccessor: ({ row }: any) => row.qty * 10 },
      ],
      features: { editing: true, undoRedo: true },
    };
    grid.rows = [{ qty: 5 }];
    document.body.appendChild(grid);
    await grid.ready();
    const row = grid._rows[0];
    const total = grid._columns.find((c: any) => c.field === 'total');
    expect(resolveCellValue(row, total)).toBe(50);

    const undoRedo = grid.getPluginByName('undoRedo');
    undoRedo.recordEdit(0, 'qty', 2, 5);
    undoRedo.undo();

    expect(row.qty).toBe(2);
    expect(resolveCellValue(row, total)).toBe(20);
  });
});

describe('keyboard undo/redo stays out of grid-mode editors (#1016)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  const press = (target: EventTarget, key: 'z' | 'y') =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true }));

  /** Grid-mode grid whose `name` editor is built by `editor`; history holds one committed edit A → B. */
  async function setup(editor: () => HTMLElement) {
    const grid = document.createElement('tbw-grid') as any;
    grid.gridConfig = {
      columns: [
        { field: 'id', header: 'Id' },
        { field: 'name', header: 'Name', editable: true, editor },
      ],
      getRowId: (row: { id: number }) => String(row.id),
      features: { editing: { mode: 'grid' }, undoRedo: true },
    };
    grid.rows = [{ id: 1, name: 'A' }];
    document.body.appendChild(grid);
    await grid.ready();
    grid.updateRow('1', { name: 'B' });
    return grid;
  }

  it('ignores keys from a custom editor (own `.cell` wrapper) and from its ARIA-owned popup', async () => {
    const grid = await setup(() => {
      const wrap = document.createElement('div');
      wrap.className = 'cell'; // a consumer class inside our editor cell
      const trigger = wrap.appendChild(document.createElement('button'));
      trigger.className = 'trigger-1016';
      trigger.setAttribute('aria-expanded', 'true');
      trigger.setAttribute('aria-controls', 'popup-1016');
      return wrap;
    });
    await vi.waitFor(() => expect(grid.querySelector('.trigger-1016')).toBeTruthy());
    const trigger = grid.querySelector('.trigger-1016') as HTMLElement;
    trigger.focus();
    press(trigger, 'z');
    expect(grid.getRow('1').name).toBe('B');

    const popup = grid.appendChild(document.createElement('div')); // inside the grid, outside the cell
    popup.id = 'popup-1016';
    const option = popup.appendChild(document.createElement('button'));
    option.focus();
    press(option, 'z');
    expect(grid.getRow('1').name).toBe('B');

    press(grid, 'z'); // focus back on the grid → grid history applies
    expect(grid.getRow('1').name).toBe('A');
  });

  it("a grid-mode child grid inside the editor keeps its own keyboard undo; the parent's history is untouched", async () => {
    let child: any;
    const parent = await setup(() => {
      child = document.createElement('tbw-grid');
      child.gridConfig = {
        columns: [{ field: 'v', header: 'V', editable: true }],
        getRowId: (row: { id: number }) => String(row.id),
        features: { editing: { mode: 'grid' }, undoRedo: true },
      };
      child.rows = [{ id: 1, v: 'x' }];
      return child;
    });
    await vi.waitFor(() => expect(child?.isConnected).toBe(true));
    await child.ready();
    child.updateRow('1', { v: 'y' });

    press(child, 'z');

    expect(child.getRow('1').v).toBe('x');
    expect(parent.getRow('1').name).toBe('B');
  });
});
