import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UndoRedoPlugin } from './undo-redo-plugin';

// #region Test Helpers

/**
 * Create a minimal mock grid that satisfies BaseGridPlugin.attach() requirements.
 * The mock supports getRowId / updateRow for testing #applyValue.
 */
function createMockGrid(
  rows: Record<string, unknown>[] = [],
  opts: {
    getRowId?: (row: unknown) => string;
    columns?: { field: string }[];
  } = {},
) {
  const grid = document.createElement('div');

  const pm = {
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
    emitPluginEvent: vi.fn(),
  };

  Object.assign(grid, {
    rows,
    sourceRows: rows,
    gridConfig: {},
    disconnectSignal: new AbortController().signal,
    requestRender: vi.fn(),
    requestRenderWithFocus: vi.fn(),
    requestAfterRender: vi.fn(),
    getPlugin: vi.fn(),
    getPluginByName: vi.fn(),
    query: vi.fn().mockReturnValue([]),
    queryPlugins: vi.fn().mockReturnValue([]),
    _pluginManager: pm,
    // Internal state used by #focusActionCell
    _visibleColumns: opts.columns ?? [{ field: 'id' }, { field: 'name' }, { field: 'price' }],
    _focusRow: -1,
    _focusCol: -1,
    findRenderedRowElement: vi.fn().mockReturnValue(null),
    // Internal id lookups used by #applyValue / #focusActionCell (mock: rows are both view and source)
    _getRowEntry: vi.fn((id: string) => {
      const index = rows.findIndex((r) => String(r['id']) === id);
      return index >= 0 ? { row: rows[index], index } : undefined;
    }),
    _getSourceRowEntry: vi.fn((id: string) => {
      const index = rows.findIndex((r) => String(r['id']) === id);
      return index >= 0 ? { row: rows[index], index } : undefined;
    }),
    // updateRow: mutates the row in-place (simulating the real grid behavior)
    updateRow: vi.fn((id: string, changes: Record<string, unknown>) => {
      const row = rows.find((r) => String(r['id']) === id);
      if (row) Object.assign(row, changes);
    }),
    getRowId:
      opts.getRowId ??
      vi.fn((row: unknown) => {
        const r = row as Record<string, unknown>;
        return r['id'] != null ? String(r['id']) : '';
      }),
  });

  return grid as any;
}

/** Create a Ctrl+Z keyboard event */
function ctrlZ(): KeyboardEvent {
  return new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true });
}

/** Create a Ctrl+Y keyboard event */
function ctrlY(): KeyboardEvent {
  return new KeyboardEvent('keydown', { key: 'y', ctrlKey: true, bubbles: true });
}

// #endregion

describe('UndoRedoPlugin', () => {
  let plugin: UndoRedoPlugin;
  let rows: Record<string, unknown>[];
  let grid: ReturnType<typeof createMockGrid>;

  beforeEach(() => {
    rows = [
      { id: 1, name: 'Alpha', price: 10 },
      { id: 2, name: 'Beta', price: 20 },
    ];
    grid = createMockGrid(rows);
    plugin = new UndoRedoPlugin({ maxHistorySize: 50 });
    plugin.attach(grid);
  });

  afterEach(() => {
    plugin.detach();
  });

  // #region attach / detach

  describe('attach', () => {
    it('should subscribe to cell-edit-committed event bus', () => {
      expect(grid._pluginManager.subscribe).toHaveBeenCalledWith(plugin, 'cell-edit-committed', expect.any(Function));
    });
  });

  describe('rollback pruning (#756)', () => {
    type BusDetail = { rowId?: string; rowIndex?: number; row?: unknown; field?: string; scope?: string };

    /** Dispatch a plugin-bus event to the handler UndoRedo subscribed for it. */
    const emitBus = (event: string, detail: BusDetail) => {
      const handler = grid._pluginManager.subscribe.mock.calls.find(
        ([, type]: [unknown, string]) => type === event,
      )?.[2] as ((d: BusDetail) => void) | undefined;
      if (!handler) throw new Error(`UndoRedo does not subscribe to ${event}`);
      handler(detail);
    };

    it('reconciles missing rows when the host has no query API', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed', 'missing');
      grid.sourceRows = [];
      grid._getRowEntry.mockReturnValue(undefined);
      grid.query = undefined;

      expect(() => emitBus('cell-edit-reverted', { scope: 'all' })).not.toThrow();
    });

    it('keeps edits to fields a baseline revert did not restore', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed', '1'); // restored: rows[0].name is back at 'Alpha'
      plugin.recordEdit(0, 'extra', undefined, 'x', '1');
      rows[0]['extra'] = 'x'; // not in the baseline, so revertRow leaves it
      emitBus('cell-edit-reverted', { rowId: '1', scope: 'row' });

      expect(plugin.getUndoStack()).toEqual([expect.objectContaining({ field: 'extra' })]);
    });

    it('keeps edits a baseline revert leaves applied (made before a re-baseline)', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Beta', '1'); // then markAsPristine at 'Beta'
      plugin.recordEdit(0, 'name', 'Beta', 'Gamma', '1');
      rows[0]['name'] = 'Beta'; // revertRow restores the 'Beta' baseline
      emitBus('cell-edit-reverted', { rowId: '1', scope: 'row' });

      expect(plugin.getUndoStack()).toEqual([expect.objectContaining({ oldValue: 'Alpha', newValue: 'Beta' })]);
    });

    it('judges a session cancel against the edit-open value even after a mid-session baseline revert', () => {
      grid.columns = [{ field: 'name' }];
      const row = rows[0];
      plugin.recordEdit(0, 'name', 'Alpha', 'Gamma', '1');
      row['name'] = 'Gamma';
      emitBus('edit-open', { rowId: '1', rowIndex: 0, row }); // boundary: 'Gamma'
      row['name'] = 'Alpha';
      emitBus('cell-edit-reverted', { rowId: '1', rowIndex: 0, row, scope: 'row' }); // revertRow mid-session
      plugin.recordEdit(0, 'name', 'Alpha', 'Cancelled', '1');
      row['name'] = 'Gamma'; // the cancel restores the edit-open snapshot
      emitBus('cell-edit-reverted', { rowId: '1', rowIndex: 0, row, scope: 'session' });

      const values = [...plugin.getUndoStack(), ...plugin.getRedoStack()].map(
        (a) => (a as { newValue?: unknown }).newValue,
      );
      expect(values).not.toContain('Cancelled');
    });

    it('drops a cancelled edit that lands on the edit-open value after a mid-session baseline revert', () => {
      grid.columns = [{ field: 'name' }];
      const row = rows[0];
      plugin.recordEdit(0, 'name', 'Alpha', 'Gamma', '1');
      row['name'] = 'Gamma';
      emitBus('edit-open', { rowId: '1', rowIndex: 0, row }); // boundary: 'Gamma'
      row['name'] = 'Alpha';
      emitBus('cell-edit-reverted', { rowId: '1', rowIndex: 0, row, scope: 'row' }); // revertRow mid-session
      plugin.recordEdit(0, 'name', 'Alpha', 'Gamma', '1'); // typed back to the edit-open value
      row['name'] = 'Gamma';
      emitBus('cell-edit-reverted', { rowId: '1', rowIndex: 0, row, scope: 'session' });

      expect(plugin.getUndoStack()).toEqual([]);
    });

    it('takes the boundary in apply order when an undone compound edits the field twice', () => {
      const row = rows[0];
      plugin.beginTransaction();
      plugin.recordEdit(0, 'name', 'Alpha', 'Beta', '1');
      plugin.recordEdit(0, 'name', 'Beta', 'Gamma', '1');
      plugin.endTransaction();
      row['name'] = 'Gamma';
      emitBus('edit-open', { rowId: '1', rowIndex: 0, row });
      plugin.undo(); // Gamma → Beta → Alpha
      plugin.recordEdit(0, 'name', 'Alpha', 'Delta', '1');
      row['name'] = 'Gamma'; // the cancel restores the edit-open snapshot
      emitBus('cell-edit-reverted', { rowId: '1', rowIndex: 0, row, scope: 'session' });

      const values = [...plugin.getUndoStack(), ...plugin.getRedoStack()].map(
        (a) => (a as { newValue?: unknown }).newValue,
      );
      expect(values).not.toContain('Delta');
    });

    it('compares values structurally, so a baseline clone of a Date still matches its edit', () => {
      plugin.recordEdit(0, 'due', new Date(0), new Date(1000), '1'); // then re-baselined (structuredClone)
      plugin.recordEdit(0, 'due', new Date(1000), new Date(2000), '1');
      rows[0]['due'] = new Date(1000); // revertRow restores a clone of the baseline Date
      emitBus('cell-edit-reverted', { rowId: '1', scope: 'row' });

      expect(plugin.getUndoStack()).toEqual([expect.objectContaining({ field: 'due', newValue: new Date(1000) })]);
    });

    it('reconciles ID-less history on revertAll against the row the edit addresses', () => {
      grid.getRowId.mockReturnValue('');
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed'); // no id: tracked by index
      emitBus('cell-edit-reverted', { scope: 'all' }); // rows[0].name is back at 'Alpha'

      expect(plugin.getUndoStack()).toEqual([]);
    });

    it('reconciles a row revertAll restored that only the processed view holds (ServerSide)', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed', '1');
      grid.sourceRows = []; // server-side: loaded rows live in the view, not the source array
      emitBus('cell-edit-reverted', { scope: 'all' }); // rows[0].name is back at 'Alpha'

      expect(plugin.getUndoStack()).toEqual([]);
    });

    it('does not rescan flat source rows for each deleted history ID during revertAll', () => {
      const count = 1000;
      rows.length = 0;
      for (let i = 0; i < count; i++) rows.push({ id: `live-${i}`, name: 'Alpha' });
      plugin.beginTransaction();
      for (let i = 0; i < count; i++) {
        plugin.recordEdit(i, 'name', 'Alpha', 'Beta', `deleted-${i}`);
      }
      plugin.endTransaction();

      grid._getRowEntry.mockReturnValue(undefined);
      grid._getSourceRowEntry.mockImplementation((id: string) => {
        for (let index = 0; index < rows.length; index++) {
          if (grid.getRowId(rows[index]) === id) return { row: rows[index], index };
        }
        return undefined;
      });
      grid.getRowId.mockClear();
      emitBus('cell-edit-reverted', { scope: 'all' });

      expect(grid.getRowId).toHaveBeenCalledTimes(count);
    });

    it('re-reconciles revertAll after the render rebuilds rows the revert replaced (Tree children)', () => {
      const staleChild = { id: 5, name: 'Beta' };
      plugin.recordEdit(-1, 'name', 'Alpha', 'Beta', '5');
      grid._getRowEntry.mockImplementation((id: string) => (id === '5' ? { row: staleChild, index: 2 } : undefined));
      emitBus('cell-edit-reverted', { scope: 'all' }); // the processed model still holds the detached child
      expect(plugin.getUndoStack()).toHaveLength(1);

      const freshChild = { id: 5, name: 'Alpha' }; // the parent's restored baseline, after processRows
      grid._getRowEntry.mockImplementation((id: string) => (id === '5' ? { row: freshChild, index: 2 } : undefined));
      plugin.afterRender();

      expect(plugin.getUndoStack()).toEqual([]);
    });

    it('checks the edit a compound redo applies first, not its last subaction', () => {
      plugin.beginTransaction();
      plugin.recordEdit(0, 'name', 'Alpha', 'Beta', '1');
      plugin.recordEdit(0, 'name', 'Beta', 'Gamma', '1');
      plugin.endTransaction();
      plugin.undo(); // rows[0].name → Alpha; redo replays Alpha → Beta → Gamma
      emitBus('cell-edit-reverted', { rowId: '1', scope: 'row' }); // row still at Alpha

      expect(plugin.getRedoStack()).toHaveLength(1);
    });

    it('reconciles a many-row transaction on revertAll in linear work', () => {
      const count = 1000;
      rows.length = 0;
      for (let i = 0; i < count; i++) rows.push({ id: i + 1, name: 'Alpha', price: 0 });
      plugin.beginTransaction();
      for (let i = 0; i < count; i++) plugin.recordEdit(i, 'name', 'Alpha', 'Beta', String(i + 1));
      plugin.endTransaction();
      let reads = 0;
      for (const edit of (plugin.getUndoStack()[0] as { actions: object[] }).actions) {
        const id = (edit as { rowId: string }).rowId;
        Object.defineProperty(edit, 'rowId', { get: () => (reads++, id), configurable: true });
      }

      emitBus('cell-edit-reverted', { scope: 'all' }); // every row is back at 'Alpha'

      expect(plugin.getUndoStack()).toEqual([]);
      expect(reads).toBeLessThan(count * 10); // per-row rescans are ~count²
    });

    it('does not restore saved redo when a session edit the rollback missed survives', () => {
      grid.columns = [{ field: 'name' }];
      plugin.recordEdit(1, 'price', 20, 30, '2');
      rows[1]['price'] = 30;
      plugin.undo(); // row 2's edit is redoable
      emitBus('edit-open', { rowId: '1', rowIndex: 0, row: rows[0] });
      plugin.recordEdit(0, 'extra', undefined, 'x', '1'); // clears that redo entry
      rows[0]['extra'] = 'x'; // not in the snapshot: the cancel leaves it
      emitBus('cell-edit-reverted', { rowId: '1', rowIndex: 0, row: rows[0], scope: 'session' });

      expect(plugin.getUndoStack()).toEqual([expect.objectContaining({ field: 'extra' })]);
      expect(plugin.getRedoStack()).toEqual([]);
    });

    it('removes history for a reverted row', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      emitBus('cell-edit-reverted', { rowId: '1', scope: 'row' });

      expect(plugin.getUndoStack()).toEqual([]);
      expect(plugin.getRedoStack()).toEqual([]);
    });

    it('clears history when revertAll is emitted', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      plugin.recordEdit(1, 'price', 20, 30);
      emitBus('cell-edit-reverted', { scope: 'all' });

      expect(plugin.canUndo()).toBe(false);
      expect(plugin.canRedo()).toBe(false);
    });

    it('removes only the reverted row edit from a compound action and emits history-change', () => {
      plugin.beginTransaction();
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      plugin.recordEdit(1, 'price', 20, 30);
      plugin.endTransaction();
      const changes: unknown[] = [];
      grid.addEventListener('history-change', (e: Event) => changes.push((e as CustomEvent).detail));

      emitBus('cell-edit-reverted', { rowId: '1', scope: 'row' });

      expect(plugin.getUndoStack()).toHaveLength(1);
      expect(plugin.getUndoStack()[0]).toMatchObject({ type: 'compound', actions: [{ rowId: '2', field: 'price' }] });
      expect(changes).toHaveLength(1);
    });

    it('matches an empty-string row id by row index, leaving other rows intact', () => {
      grid.getRowId.mockReturnValue('');
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      plugin.recordEdit(1, 'price', 20, 30, '2');
      emitBus('cell-edit-reverted', { rowId: '', rowIndex: 0, scope: 'row' });

      expect(plugin.getUndoStack()).toHaveLength(1);
      expect(plugin.getUndoStack()[0]).toMatchObject({ rowId: '2', field: 'price' });
    });

    it('keeps transaction depth consistent when revertAll is emitted', () => {
      plugin.beginTransaction();
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      emitBus('cell-edit-reverted', { scope: 'all' });
      plugin.recordEdit(1, 'price', 20, 30, '2');
      expect(plugin.canUndo()).toBe(false);
      plugin.endTransaction();

      expect(plugin.getUndoStack()).toHaveLength(1);
      expect(plugin.getUndoStack()[0]).toMatchObject({ rowId: '2', field: 'price' });
    });

    it('keeps prior history when a row session is cancelled without a new edit', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed', '1');
      rows[0]['name'] = 'Changed';
      emitBus('edit-open', { rowId: '1', rowIndex: 0 });
      emitBus('cell-edit-reverted', { rowId: '1', rowIndex: 0, scope: 'session' });

      expect(plugin.getUndoStack()).toHaveLength(1);
    });

    it('removes edits committed during a cancelled row session', () => {
      emitBus('edit-open', { rowId: '1', rowIndex: 0 });
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed', '1');
      emitBus('cell-edit-reverted', { rowId: '1', rowIndex: 0, scope: 'session' });

      expect(plugin.canUndo()).toBe(false);
      expect(plugin.canRedo()).toBe(false);
    });

    it('keeps other rows edited during a cancelled row session', () => {
      emitBus('edit-open', { rowId: '1', rowIndex: 0 });
      plugin.recordEdit(1, 'price', 20, 30, '2');
      rows[1]['price'] = 30;
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed', '1');
      emitBus('cell-edit-reverted', { rowId: '1', rowIndex: 0, scope: 'session' });

      expect(plugin.getUndoStack()).toHaveLength(1);
      expect(plugin.getUndoStack()[0]).toMatchObject({ rowId: '2', field: 'price' });
    });

    it('keeps unrelated edits buffered before the cancelled row session opened', () => {
      plugin.beginTransaction();
      plugin.recordEdit(1, 'price', 20, 30, '2');
      emitBus('edit-open', { rowId: '1', rowIndex: 0 });
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed', '1');
      emitBus('cell-edit-reverted', { rowId: '1', rowIndex: 0, scope: 'session' });
      plugin.endTransaction();

      expect(plugin.getUndoStack()).toHaveLength(1);
      expect(plugin.getUndoStack()[0]).toMatchObject({ rowId: '2', field: 'price' });
    });

    it('does not resurrect history discarded by revertAll when a later session is cancelled', () => {
      plugin.recordEdit(1, 'price', 20, 30, '2');
      emitBus('edit-open', { rowId: '1', rowIndex: 0 });
      emitBus('cell-edit-reverted', { scope: 'all' });
      emitBus('cell-edit-reverted', { rowId: '1', rowIndex: 0, scope: 'session' });

      expect(plugin.canUndo()).toBe(false);
      expect(plugin.canRedo()).toBe(false);
    });

    it('keeps the earlier edit of a grid-mode cell refocused and cancelled without editing', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Beta', '1');
      rows[0]['name'] = 'Beta';
      emitBus('cell-edit-session-start', { rowId: '1', rowIndex: 0, field: 'name' });
      emitBus('cell-edit-reverted', { rowId: '1', rowIndex: 0, field: 'name', scope: 'grid-cell' });

      expect(plugin.getUndoStack()).toHaveLength(1);
      expect(plugin.getUndoStack()[0]).toMatchObject({ oldValue: 'Alpha', newValue: 'Beta' });
    });

    it('removes only the grid-mode cell edits committed since focus', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Beta', '1');
      rows[0]['name'] = 'Beta'; // also the value Escape restores
      emitBus('cell-edit-session-start', { rowId: '1', rowIndex: 0, field: 'name' });
      plugin.recordEdit(0, 'name', 'Beta', 'Gamma', '1');
      emitBus('cell-edit-reverted', { rowId: '1', rowIndex: 0, field: 'name', scope: 'grid-cell' });

      expect(plugin.getUndoStack()).toHaveLength(1);
      expect(plugin.getUndoStack()[0]).toMatchObject({ oldValue: 'Alpha', newValue: 'Beta' });
    });

    it('keeps edits to other fields of the row during a grid-mode cell session', () => {
      emitBus('cell-edit-session-start', { rowId: '1', rowIndex: 0, field: 'name' });
      plugin.recordEdit(0, 'price', 10, 11, '1');
      emitBus('cell-edit-reverted', { rowId: '1', rowIndex: 0, field: 'name', scope: 'grid-cell' });

      expect(plugin.getUndoStack()).toEqual([expect.objectContaining({ field: 'price' })]);
    });

    it('follows an ID-less session row by reference after a row is inserted above it', () => {
      grid.getRowId.mockReturnValue('');
      const edited = rows[0];
      emitBus('edit-open', { rowIndex: 0, row: edited });
      rows.unshift({ id: 9, name: 'New', price: 0 }); // edited row is now at index 1
      plugin.recordEdit(1, 'name', 'Alpha', 'Changed');
      plugin.recordEdit(0, 'name', 'New', 'Other'); // the inserted row, outside the session
      emitBus('cell-edit-reverted', { rowIndex: 1, row: edited, scope: 'session' });

      expect(plugin.getUndoStack()).toEqual([expect.objectContaining({ rowIndex: 0, newValue: 'Other' })]);
    });

    it('restores the redo entries a cancelled session edit cleared', () => {
      plugin.recordEdit(1, 'price', 20, 30, '2');
      rows[1]['price'] = 30;
      plugin.undo(); // row 2's edit is now redoable
      emitBus('edit-open', { rowId: '1', rowIndex: 0 });
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed', '1'); // a new edit clears the redo stack
      expect(plugin.canRedo()).toBe(false);

      emitBus('cell-edit-reverted', { rowId: '1', rowIndex: 0, scope: 'session' });

      expect(plugin.getUndoStack()).toEqual([]);
      expect(plugin.getRedoStack()).toEqual([expect.objectContaining({ rowId: '2', newValue: 30 })]);
    });

    it('does not restore redo entries that a surviving edit invalidated', () => {
      plugin.recordEdit(1, 'price', 20, 30, '2');
      rows[1]['price'] = 30;
      plugin.undo();
      emitBus('edit-open', { rowId: '1', rowIndex: 0 });
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed', '1');
      plugin.recordEdit(1, 'price', 20, 40, '2'); // another row: survives the cancel
      rows[1]['price'] = 40;

      emitBus('cell-edit-reverted', { rowId: '1', rowIndex: 0, scope: 'session' });

      expect(plugin.getUndoStack()).toEqual([expect.objectContaining({ rowId: '2', newValue: 40 })]);
      expect(plugin.canRedo()).toBe(false);
    });

    it('does not restore saved redo entries a revertAll made stale during the session', () => {
      plugin.recordEdit(1, 'price', 20, 30, '2');
      rows[1]['price'] = 30;
      plugin.undo(); // row 2 → 20, its edit redoable
      emitBus('edit-open', { rowId: '1', rowIndex: 0 });
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed', '1');
      rows[1]['price'] = 25; // revertAll restores a different baseline: the 20 → 30 redo is stale
      emitBus('cell-edit-reverted', { scope: 'all' });

      emitBus('cell-edit-reverted', { rowId: '1', rowIndex: 0, scope: 'session' });

      expect(plugin.canUndo()).toBe(false);
      expect(plugin.canRedo()).toBe(false);
    });

    it('drops a pre-session edit replayed during the cancelled session, keeping other rows', () => {
      plugin.recordEdit(1, 'price', 20, 30, '2'); // unrelated row: survives
      rows[1]['price'] = 30;
      plugin.recordEdit(0, 'name', 'Alpha', 'Beta', '1');
      plugin.undo(); // row 1 → Alpha
      emitBus('edit-open', { rowId: '1', rowIndex: 0 }); // snapshot: Alpha
      plugin.redo(); // row 1 → Beta, inside the session
      rows[0]['name'] = 'Alpha'; // the cancel restores the snapshot
      emitBus('cell-edit-reverted', { rowId: '1', rowIndex: 0, scope: 'session' });

      expect(plugin.getUndoStack()).toEqual([expect.objectContaining({ rowId: '2' })]);
      expect(plugin.getRedoStack()).toEqual([]);
    });

    it.each([
      ['two undos', (p: UndoRedoPlugin) => (p.undo(), p.undo())],
      ['one undo of a same-field transaction', (p: UndoRedoPlugin) => p.undo()],
    ])('leaves no stale entry after %s replayed inside a cancelled session', (label, replay) => {
      const row = rows[0];
      if (label.includes('transaction')) plugin.beginTransaction();
      plugin.recordEdit(0, 'name', 'Alpha', 'Beta', '1');
      plugin.recordEdit(0, 'name', 'Beta', 'Gamma', '1');
      if (label.includes('transaction')) plugin.endTransaction();
      row['name'] = 'Gamma';
      emitBus('edit-open', { rowId: '1', rowIndex: 0, row }); // snapshot: Gamma
      replay(plugin); // row → Alpha
      row['name'] = 'Gamma'; // the cancel restores the snapshot
      emitBus('cell-edit-reverted', { rowId: '1', rowIndex: 0, row, scope: 'session' });

      // Every surviving entry must line up with Gamma: undo ends there, redo starts there.
      expect(plugin.getRedoStack()).toEqual([]);
      const undoTop = plugin.getUndoStack().at(-1);
      if (undoTop) expect(undoTop).toMatchObject({ newValue: 'Gamma' });
    });

    it('keeps the session row history when only a session edit was undone before the cancel', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Beta', '1');
      rows[0]['name'] = 'Beta';
      emitBus('edit-open', { rowId: '1', rowIndex: 0 });
      plugin.recordEdit(0, 'name', 'Beta', 'Gamma', '1');
      rows[0]['name'] = 'Gamma';
      plugin.undo(); // undoes the session's own edit
      emitBus('cell-edit-reverted', { rowId: '1', rowIndex: 0, scope: 'session' });

      expect(plugin.getUndoStack()).toEqual([expect.objectContaining({ oldValue: 'Alpha', newValue: 'Beta' })]);
      expect(plugin.getRedoStack()).toEqual([]);
    });

    it('keeps session edits whose field the rollback did not restore', () => {
      const row = rows[0];
      emitBus('edit-open', { rowId: '1', rowIndex: 0, row });
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed', '1');
      plugin.recordEdit(0, 'price', 10, 99, '1');
      row.name = 'Changed'; // applied, and the rollback failed to restore it (e.g. a nested field, #758)
      emitBus('cell-edit-reverted', { rowId: '1', rowIndex: 0, row, scope: 'session' });

      expect(plugin.getUndoStack()).toEqual([expect.objectContaining({ field: 'name', newValue: 'Changed' })]);
    });

    it('does not restore saved redo entries when the rollback left a session field changed', () => {
      const row = rows[0];
      plugin.recordEdit(0, 'name', 'Alpha', 'Beta', '1');
      plugin.undo(); // row.name → Alpha; the edit is redoable
      emitBus('edit-open', { rowId: '1', rowIndex: 0, row });
      plugin.recordEdit(0, 'name', 'Alpha', 'Trondheim', '1'); // clears that redo entry
      row.name = 'Trondheim'; // applied, and the rollback fails to restore it
      emitBus('cell-edit-reverted', { rowId: '1', rowIndex: 0, row, scope: 'session' });

      expect(plugin.getUndoStack()).toEqual([expect.objectContaining({ newValue: 'Trondheim' })]);
      expect(plugin.getRedoStack()).toEqual([]);
    });

    it.each([
      ['undo', 'Beta', 'Alpha', 'getUndoStack'],
      ['redo', 'Alpha', 'Beta', 'getRedoStack'],
    ] as const)(
      'judges the rollback against the boundary value when a %s replayed the field first',
      (kind, boundary, replayed, home) => {
        const row = rows[0];
        plugin.recordEdit(0, 'name', 'Alpha', 'Beta', '1');
        row.name = 'Beta';
        if (kind === 'redo') plugin.undo(); // row.name → Alpha
        emitBus('edit-open', { rowId: '1', rowIndex: 0, row }); // boundary value
        plugin[kind](); // replay moves the field off the boundary value
        expect(row.name).toBe(replayed);
        plugin.recordEdit(0, 'name', replayed, 'Gamma', '1');
        row.name = boundary; // Editing restores the boundary snapshot
        emitBus('cell-edit-reverted', { rowId: '1', rowIndex: 0, row, scope: 'session' });

        const values = [...plugin.getUndoStack(), ...plugin.getRedoStack()].map(
          (a) => (a as { newValue?: unknown }).newValue,
        );
        expect(values).not.toContain('Gamma');
        // The replayed pre-session edit no longer lines up with the restored value: dropped, not moved.
        expect(plugin[home]()).toEqual([]);
      },
    );
  });

  describe('detach', () => {
    it('should clear history stacks', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Gamma');
      expect(plugin.canUndo()).toBe(true);

      plugin.detach();
      expect(plugin.canUndo()).toBe(false);
      expect(plugin.canRedo()).toBe(false);
    });
  });

  // #endregion

  // #region #applyValue via updateRow

  describe('undo uses updateRow when row ID is available', () => {
    it('should call grid.updateRow on undo', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      rows[0]['name'] = 'Changed'; // simulate the edit having been applied

      plugin.undo();

      expect(grid.updateRow).toHaveBeenCalledWith('1', { name: 'Alpha' }, 'history');
      expect(rows[0]['name']).toBe('Alpha');
    });

    it('should call grid.updateRow on redo', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      rows[0]['name'] = 'Changed';

      plugin.undo();
      plugin.redo();

      expect(grid.updateRow).toHaveBeenCalledTimes(2);
      expect(grid.updateRow).toHaveBeenLastCalledWith('1', { name: 'Changed' }, 'history');
      expect(rows[0]['name']).toBe('Changed');
    });

    it('should call grid.updateRow on Ctrl+Z keyboard undo', () => {
      plugin.recordEdit(0, 'price', 10, 99);
      rows[0]['price'] = 99;

      plugin.onKeyDown(ctrlZ());

      expect(grid.updateRow).toHaveBeenCalledWith('1', { price: 10 }, 'history');
    });

    it('should call grid.updateRow on Ctrl+Y keyboard redo', () => {
      plugin.recordEdit(0, 'price', 10, 99);
      rows[0]['price'] = 99;

      plugin.onKeyDown(ctrlZ()); // undo first
      plugin.onKeyDown(ctrlY()); // redo

      expect(grid.updateRow).toHaveBeenCalledTimes(2);
      expect(grid.updateRow).toHaveBeenLastCalledWith('1', { price: 99 }, 'history');
    });
  });

  // #endregion

  // #region Fallback to direct mutation

  describe('falls back to direct mutation when no row ID', () => {
    it('should mutate directly when getRowId throws', () => {
      const noIdGrid = createMockGrid(rows, {
        getRowId: () => {
          throw new Error('No getRowId configured');
        },
      });
      const p = new UndoRedoPlugin();
      p.attach(noIdGrid);

      p.recordEdit(0, 'name', 'Alpha', 'Changed');
      rows[0]['name'] = 'Changed';

      p.undo();

      expect(noIdGrid.updateRow).not.toHaveBeenCalled();
      expect(rows[0]['name']).toBe('Alpha');

      p.detach();
    });

    it('should mutate directly when getRowId returns empty string', () => {
      const emptyIdGrid = createMockGrid(rows, {
        getRowId: () => '',
      });
      const p = new UndoRedoPlugin();
      p.attach(emptyIdGrid);

      p.recordEdit(1, 'price', 20, 50);
      rows[1]['price'] = 50;

      p.undo();

      expect(emptyIdGrid.updateRow).not.toHaveBeenCalled();
      expect(rows[1]['price']).toBe(20);

      p.detach();
    });
  });

  // #endregion

  // #region Event emission

  describe('events', () => {
    const collect = (name: 'undo' | 'redo') => {
      const details: unknown[] = [];
      grid.addEventListener(name, (e: Event) => details.push((e as CustomEvent).detail));
      return details;
    };

    // #563 — programmatic and keyboard undo/redo must be indistinguishable to listeners
    const trigger = {
      keyboard: { undo: () => plugin.onKeyDown(ctrlZ()), redo: () => plugin.onKeyDown(ctrlY()) },
      programmatic: { undo: () => plugin.undo(), redo: () => plugin.redo() },
    };

    it.each(['keyboard', 'programmatic'] as const)('should emit undo with the undone action (%s)', (via) => {
      const events = collect('undo');
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      const [action] = plugin.getUndoStack();

      trigger[via].undo();

      expect(events).toEqual([{ action, type: 'undo' }]);
    });

    it.each(['keyboard', 'programmatic'] as const)('should emit redo with the redone action (%s)', (via) => {
      const events = collect('redo');
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      const [action] = plugin.getUndoStack();

      trigger[via].undo();
      trigger[via].redo();

      expect(events).toEqual([{ action, type: 'redo' }]);
    });

    it('should not emit undo/redo when there is nothing to undo/redo', () => {
      const spy = vi.fn();
      grid.addEventListener('undo', spy);
      grid.addEventListener('redo', spy);

      expect(plugin.undo()).toBeNull();
      expect(plugin.redo()).toBeNull();
      expect(spy).not.toHaveBeenCalled();
    });

    it('should update the stacks before the undo event fires', () => {
      let seen: { canUndo: boolean; canRedo: boolean } | undefined;
      grid.addEventListener('undo', () => (seen = { canUndo: plugin.canUndo(), canRedo: plugin.canRedo() }));

      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      plugin.undo();

      expect(seen).toEqual({ canUndo: false, canRedo: true });
    });
  });

  // #endregion

  // #region history-change (#563)

  describe('history-change event', () => {
    let changes: { canUndo: boolean; canRedo: boolean }[];

    beforeEach(() => {
      changes = [];
      grid.addEventListener('history-change', (e: Event) => changes.push((e as CustomEvent).detail));
    });

    it('fires on recordEdit', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      expect(changes).toEqual([{ canUndo: true, canRedo: false }]);
    });

    it('fires on programmatic undo() and redo()', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      plugin.undo();
      plugin.redo();
      expect(changes).toEqual([
        { canUndo: true, canRedo: false },
        { canUndo: false, canRedo: true },
        { canUndo: true, canRedo: false },
      ]);
    });

    it('fires on keyboard undo / redo', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      plugin.onKeyDown(ctrlZ());
      plugin.onKeyDown(ctrlY());
      expect(changes.slice(1)).toEqual([
        { canUndo: false, canRedo: true },
        { canUndo: true, canRedo: false },
      ]);
    });

    it('fires after the undo event so listeners see consistent state', () => {
      const order: string[] = [];
      grid.addEventListener('undo', () => order.push('undo'));
      grid.addEventListener('history-change', () => order.push('history-change'));

      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      order.length = 0;
      plugin.undo();

      expect(order).toEqual(['undo', 'history-change']);
    });

    it('fires on clearHistory when there was history', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      plugin.clearHistory();
      expect(changes.at(-1)).toEqual({ canUndo: false, canRedo: false });
    });

    it('does not fire on clearHistory of an empty history', () => {
      plugin.clearHistory();
      expect(changes).toEqual([]);
    });

    it('does not fire for no-op undo / redo', () => {
      plugin.undo();
      plugin.redo();
      expect(changes).toEqual([]);
    });

    it('fires once on endTransaction, not for buffered edits', () => {
      plugin.beginTransaction();
      plugin.recordEdit(0, 'name', 'Alpha', 'A');
      plugin.recordEdit(0, 'price', 10, 11);
      expect(changes).toEqual([]);

      plugin.endTransaction();
      expect(changes).toEqual([{ canUndo: true, canRedo: false }]);
    });

    it('does not fire on an empty endTransaction', () => {
      plugin.beginTransaction();
      plugin.endTransaction();
      expect(changes).toEqual([]);
    });

    it('fires when a new edit clears the redo stack', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'A');
      plugin.undo();
      plugin.recordEdit(0, 'name', 'Alpha', 'B');
      expect(changes.at(-1)).toEqual({ canUndo: true, canRedo: false });
    });
  });

  // #endregion

  // #region Keyboard handling

  describe('onKeyDown', () => {
    it('should return true for Ctrl+Z (consumed)', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      expect(plugin.onKeyDown(ctrlZ())).toBe(true);
    });

    it('should return true for Ctrl+Y (consumed)', () => {
      expect(plugin.onKeyDown(ctrlY())).toBe(true);
    });

    it('should return false for unrelated keys', () => {
      const event = new KeyboardEvent('keydown', { key: 'a', bubbles: true });
      expect(plugin.onKeyDown(event)).toBe(false);
    });

    it('should handle Ctrl+Shift+Z as redo', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      rows[0]['name'] = 'Changed';
      plugin.onKeyDown(ctrlZ()); // undo

      // Browsers report the shifted letter upper-case (#759).
      const ctrlShiftZ = new KeyboardEvent('keydown', {
        key: 'Z',
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
      });
      plugin.onKeyDown(ctrlShiftZ);

      expect(grid.updateRow).toHaveBeenCalledTimes(2);
      expect(grid.updateRow).toHaveBeenLastCalledWith('1', { name: 'Changed' }, 'history');
    });

    it('should handle Ctrl+Z and Ctrl+Y with Caps Lock on (#759)', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      rows[0]['name'] = 'Changed';

      plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'Z', ctrlKey: true, bubbles: true }));
      expect(grid.updateRow).toHaveBeenLastCalledWith('1', { name: 'Alpha' }, 'history');

      plugin.onKeyDown(new KeyboardEvent('keydown', { key: 'Y', ctrlKey: true, bubbles: true }));
      expect(grid.updateRow).toHaveBeenCalledTimes(2);
      expect(grid.updateRow).toHaveBeenLastCalledWith('1', { name: 'Changed' }, 'history');
    });
  });

  // #endregion

  // #region Edge cases

  describe('edge cases', () => {
    it('should not crash when row at index no longer exists', () => {
      plugin.recordEdit(5, 'name', 'Alpha', 'Changed'); // index 5 doesn't exist
      expect(() => plugin.undo()).not.toThrow();
      expect(grid.updateRow).not.toHaveBeenCalled();
    });

    it('should return null from undo() when nothing to undo', () => {
      expect(plugin.undo()).toBeNull();
    });

    it('should return null from redo() when nothing to redo', () => {
      expect(plugin.redo()).toBeNull();
    });

    it('should request render after undo', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      rows[0]['name'] = 'Changed';
      plugin.undo();
      expect(grid.requestRenderWithFocus).toHaveBeenCalled();
    });

    it('should request render after redo', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      rows[0]['name'] = 'Changed';
      plugin.undo();
      grid.requestRenderWithFocus.mockClear();
      plugin.redo();
      expect(grid.requestRenderWithFocus).toHaveBeenCalled();
    });
  });

  // #endregion

  // #region Row identity (#526)

  describe('row identity (#526)', () => {
    it('captures the row id when recording', () => {
      plugin.recordEdit(1, 'name', 'Beta', 'Changed');
      expect(plugin.getUndoStack()[0]).toMatchObject({ rowIndex: 1, rowId: '2' });
    });

    it('omits rowId when the row has no resolvable id', () => {
      const emptyIdGrid = createMockGrid(rows, { getRowId: () => '' });
      const p = new UndoRedoPlugin();
      p.attach(emptyIdGrid);
      p.recordEdit(0, 'name', 'Alpha', 'Changed');
      expect(p.getUndoStack()[0]).not.toHaveProperty('rowId');
      p.detach();
    });

    it('undoes the recorded row after the view reorders', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      rows[0]['name'] = 'Changed';
      rows.reverse(); // row 1 now at index 1; index 0 is row 2

      plugin.undo();

      expect(grid.updateRow).toHaveBeenCalledWith('1', { name: 'Alpha' }, 'history');
      expect(rows.find((r) => r['id'] === 2)?.['name']).toBe('Beta');
    });

    it('delegates a removed row to updateRow (silent no-op for history) without a pre-scan', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      rows.splice(0, 1);

      expect(plugin.undo()).not.toBeNull();
      expect(grid.updateRow).toHaveBeenCalledTimes(1);
      expect(grid.updateRow).toHaveBeenCalledWith('1', { name: 'Alpha' }, 'history');
      expect(grid._getSourceRowEntry).not.toHaveBeenCalled();
      expect(rows[0]['name']).toBe('Beta');
    });

    it('defers focus to afterRender and targets the row at its post-render index', () => {
      plugin.recordEdit(0, 'price', 10, 99);

      plugin.undo();
      expect(grid._focusRow).toBe(-1); // nothing applied before the render

      rows.reverse(); // the render re-sorts the view
      plugin.afterRender();

      expect(grid._focusRow).toBe(1);
      expect(grid._focusCol).toBe(2);
    });

    it('applies the deferred focus only once', () => {
      plugin.recordEdit(0, 'price', 10, 99);
      plugin.undo();
      plugin.afterRender();
      grid._focusRow = 0;

      plugin.afterRender();

      expect(grid._focusRow).toBe(0);
    });

    it('does not move focus when the row is not in the view after render', () => {
      plugin.recordEdit(0, 'price', 10, 99);
      grid._getRowEntry.mockReturnValue(undefined); // e.g. filtered out

      plugin.undo();
      plugin.afterRender();

      expect(grid._focusRow).toBe(-1);
    });

    it('detach drops a pending focus', () => {
      plugin.recordEdit(0, 'price', 10, 99);
      plugin.undo();
      plugin.detach();

      plugin.afterRender();

      expect(grid._focusRow).toBe(-1);
    });

    it('recordEdit uses an explicit rowId for a row outside the view', () => {
      plugin.recordEdit(-1, 'name', 'Beta', 'Changed', '2');
      expect(plugin.getUndoStack()[0]).toMatchObject({ rowIndex: -1, rowId: '2' });

      plugin.undo();
      expect(grid.updateRow).toHaveBeenCalledWith('2', { name: 'Beta' }, 'history');
    });

    it('prefers the rowId carried by cell-edit-committed over the display index', () => {
      const commitHandler = grid._pluginManager.subscribe.mock.calls.find(
        (c: unknown[]) => c[1] === 'cell-edit-committed',
      )?.[2] as (d: Record<string, unknown>) => void;

      // rowIndex -1: Editing committed a row that is filtered out of view (updateRow path)
      commitHandler({ rowIndex: -1, rowId: '2', field: 'name', oldValue: 'Beta', newValue: 'X' });

      expect(plugin.getUndoStack()[0]).toMatchObject({ rowIndex: -1, rowId: '2' });
    });
  });

  // #endregion

  // #region preventDefault on Ctrl+Z / Ctrl+Y

  describe('preventDefault', () => {
    it('should call preventDefault on Ctrl+Z to block browser native undo', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      rows[0]['name'] = 'Changed';

      const event = ctrlZ();
      const spy = vi.spyOn(event, 'preventDefault');
      plugin.onKeyDown(event);

      expect(spy).toHaveBeenCalled();
    });

    it('should call preventDefault on Ctrl+Z even when nothing to undo', () => {
      const event = ctrlZ();
      const spy = vi.spyOn(event, 'preventDefault');
      plugin.onKeyDown(event);

      expect(spy).toHaveBeenCalled();
    });

    it('should call preventDefault on Ctrl+Y to block browser native redo', () => {
      const event = ctrlY();
      const spy = vi.spyOn(event, 'preventDefault');
      plugin.onKeyDown(event);

      expect(spy).toHaveBeenCalled();
    });

    it('should call preventDefault on Ctrl+Shift+Z (alternative redo)', () => {
      const event = new KeyboardEvent('keydown', {
        key: 'Z',
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
      });
      const spy = vi.spyOn(event, 'preventDefault');
      plugin.onKeyDown(event);

      expect(spy).toHaveBeenCalled();
    });
  });

  // #endregion

  // #region Defer to native browser undo/redo when target is editable

  describe('defer to native browser history (#287)', () => {
    function dispatchOn(target: EventTarget, key: 'z' | 'y', shiftKey = false): KeyboardEvent {
      const event = new KeyboardEvent('keydown', { key, ctrlKey: true, shiftKey, bubbles: true });
      Object.defineProperty(event, 'target', { value: target });
      return event;
    }

    it('should NOT preventDefault when Ctrl+Z fires on an input element', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      const input = document.createElement('input');
      const event = dispatchOn(input, 'z');
      const spy = vi.spyOn(event, 'preventDefault');

      const result = plugin.onKeyDown(event);

      expect(result).toBe(true); // consumed (other plugins shouldn't run)
      expect(spy).not.toHaveBeenCalled(); // browser default may proceed
    });

    it('never runs grid undo/redo from a text field, even when native history is depleted (#1016)', async () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      rows[0]['name'] = 'Changed';
      plugin.recordEdit(0, 'name', 'Changed', 'Again');
      plugin.undo();
      grid.updateRow.mockClear();

      // No beforeinput dispatched — the browser had nothing to undo/redo.
      plugin.onKeyDown(dispatchOn(document.createElement('input'), 'z'));
      plugin.onKeyDown(dispatchOn(document.createElement('textarea'), 'y'));
      await Promise.resolve();

      expect(grid.updateRow).not.toHaveBeenCalled();
    });

    it('should defer for textarea targets', () => {
      const textarea = document.createElement('textarea');
      const event = dispatchOn(textarea, 'z');
      const spy = vi.spyOn(event, 'preventDefault');
      plugin.onKeyDown(event);
      expect(spy).not.toHaveBeenCalled();
    });

    it('should defer for contenteditable targets', () => {
      const div = document.createElement('div');
      div.setAttribute('contenteditable', 'true');
      const event = dispatchOn(div, 'z');
      const spy = vi.spyOn(event, 'preventDefault');
      plugin.onKeyDown(event);
      expect(spy).not.toHaveBeenCalled();
    });

    it('should NOT defer for select targets (no native undo)', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      rows[0]['name'] = 'Changed';
      const select = document.createElement('select');
      const event = dispatchOn(select, 'z');
      const spy = vi.spyOn(event, 'preventDefault');
      plugin.onKeyDown(event);
      expect(spy).toHaveBeenCalled();
    });

    it('runs grid undo from a checkbox outside an edit (no native history)', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      grid.updateRow.mockClear();
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      plugin.onKeyDown(dispatchOn(checkbox, 'z'));
      expect(grid.updateRow).toHaveBeenCalledWith('1', { name: 'Alpha' }, 'history');
    });

    it('does not apply grid history when Editing claims the key target (#1016)', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      grid.updateRow.mockClear();
      const select = document.createElement('select');
      grid.query.mockImplementation((type: string) => (type === 'isEditing' ? [true] : []));

      expect(plugin.onKeyDown(dispatchOn(select, 'z'))).toBe(true);
      expect(grid.query).toHaveBeenCalledWith('isEditing', select);
      expect(grid.updateRow).not.toHaveBeenCalled();

      grid.query.mockReturnValue([false]);
      plugin.onKeyDown(dispatchOn(select, 'z'));
      expect(grid.updateRow).toHaveBeenCalledWith('1', { name: 'Alpha' }, 'history');
    });
  });

  // #endregion

  // #region suppressRecording (feedback loop prevention)

  describe('suppressRecording during undo/redo', () => {
    it('should not record edits triggered by undo via cell-edit-committed', () => {
      // Simulate: edit committed → undo → updateRow triggers cell-change →
      // editor re-commit → cell-edit-committed fires again.
      // Without suppressRecording, the re-commit would be recorded as a new edit,
      // wiping the redo stack.
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      rows[0]['name'] = 'Changed';

      // Grab the cell-edit-committed handler from the subscribe call
      const subscribeCalls = grid._pluginManager.subscribe.mock.calls;
      const commitHandler = subscribeCalls.find((c: unknown[]) => c[1] === 'cell-edit-committed')?.[2] as (
        detail: Record<string, unknown>,
      ) => void;

      // Make updateRow trigger a re-commit (simulating editor feedback loop)
      grid.updateRow.mockImplementation((id: string, changes: Record<string, unknown>) => {
        const row = rows.find((r) => String(r['id']) === id);
        if (row) Object.assign(row, changes);
        // Simulate the feedback: editor re-commits the value it received via onValueChange
        commitHandler?.({
          rowIndex: 0,
          field: 'name',
          oldValue: 'Changed',
          newValue: 'Alpha',
        });
      });

      plugin.undo();

      // The redo stack should have exactly 1 entry (the original edit), not 2
      expect(plugin.getRedoStack()).toHaveLength(1);
      // The undo stack should be empty (we undid the only action)
      expect(plugin.getUndoStack()).toHaveLength(0);
    });

    it('should not record edits triggered by redo via cell-edit-committed', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      rows[0]['name'] = 'Changed';
      plugin.undo(); // undo first

      const subscribeCalls = grid._pluginManager.subscribe.mock.calls;
      const commitHandler = subscribeCalls.find((c: unknown[]) => c[1] === 'cell-edit-committed')?.[2] as (
        detail: Record<string, unknown>,
      ) => void;

      grid.updateRow.mockImplementation((id: string, changes: Record<string, unknown>) => {
        const row = rows.find((r) => String(r['id']) === id);
        if (row) Object.assign(row, changes);
        commitHandler?.({
          rowIndex: 0,
          field: 'name',
          oldValue: 'Alpha',
          newValue: 'Changed',
        });
      });

      plugin.redo();

      // After redo: undo stack should have 1 (the original edit), redo stack should be empty
      expect(plugin.getUndoStack()).toHaveLength(1);
      expect(plugin.getRedoStack()).toHaveLength(0);
    });
  });

  // #endregion

  // #region Focus management after undo/redo

  describe('focus management', () => {
    // Focus is applied in afterRender (after the render requestRenderWithFocus schedules);
    // the mock grid never renders, so each test runs the hook explicitly.
    it('should set _focusRow and _focusCol after undo', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      rows[0]['name'] = 'Changed';

      plugin.undo();
      plugin.afterRender();

      // 'name' is at index 1 in _visibleColumns [id, name, price]
      expect(grid._focusRow).toBe(0);
      expect(grid._focusCol).toBe(1);
    });

    it('should set _focusRow and _focusCol after redo', () => {
      plugin.recordEdit(1, 'price', 20, 50);
      rows[1]['price'] = 50;

      plugin.undo();
      plugin.redo();
      plugin.afterRender();

      // 'price' is at index 2 in _visibleColumns [id, name, price]
      expect(grid._focusRow).toBe(1);
      expect(grid._focusCol).toBe(2);
    });

    it('should set _focusRow and _focusCol after keyboard undo', () => {
      plugin.recordEdit(0, 'price', 10, 99);
      rows[0]['price'] = 99;

      plugin.onKeyDown(ctrlZ());
      plugin.afterRender();

      expect(grid._focusRow).toBe(0);
      expect(grid._focusCol).toBe(2);
    });

    it('should set _focusRow and _focusCol after keyboard redo', () => {
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      rows[0]['name'] = 'Changed';

      plugin.onKeyDown(ctrlZ());
      plugin.onKeyDown(ctrlY());
      plugin.afterRender();

      expect(grid._focusRow).toBe(0);
      expect(grid._focusCol).toBe(1);
    });

    it('should not crash when field is not in visible columns', () => {
      plugin.recordEdit(0, 'nonexistent', 'a', 'b');

      // Should not throw, focus should not be set
      expect(() => plugin.undo()).not.toThrow();
      plugin.afterRender();
      expect(grid._focusRow).toBe(-1);
      expect(grid._focusCol).toBe(-1);
    });

    it('should focus editor input when cell is in editing mode', () => {
      // Create a mock row element with an editing cell containing an input
      const input = document.createElement('input');
      const focusSpy = vi.spyOn(input, 'focus');
      const cellEl = document.createElement('div');
      cellEl.classList.add('cell', 'editing');
      cellEl.setAttribute('data-col', '1');
      cellEl.appendChild(input);
      const rowEl = document.createElement('div');
      rowEl.appendChild(cellEl);

      grid.findRenderedRowElement.mockReturnValue(rowEl);

      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      rows[0]['name'] = 'Changed';

      plugin.undo();
      plugin.afterRender();

      expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
    });

    it('should not focus editor when cell is not in editing mode', () => {
      const input = document.createElement('input');
      const focusSpy = vi.spyOn(input, 'focus');
      const cellEl = document.createElement('div');
      cellEl.classList.add('cell'); // no 'editing' class
      cellEl.setAttribute('data-col', '1');
      cellEl.appendChild(input);
      const rowEl = document.createElement('div');
      rowEl.appendChild(cellEl);

      grid.findRenderedRowElement.mockReturnValue(rowEl);

      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      rows[0]['name'] = 'Changed';

      plugin.undo();
      plugin.afterRender();

      expect(grid.findRenderedRowElement).toHaveBeenCalledWith(0);
      expect(focusSpy).not.toHaveBeenCalled();
    });
  });

  // #endregion

  // #region Transaction API (beginTransaction / endTransaction)

  describe('beginTransaction / endTransaction', () => {
    it('should group multiple recordEdit calls into a single compound action', () => {
      plugin.beginTransaction();
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      plugin.recordEdit(0, 'price', 10, 99);
      plugin.endTransaction();

      expect(plugin.getUndoStack()).toHaveLength(1);
      const entry = plugin.getUndoStack()[0];
      expect(entry.type).toBe('compound');
      if (entry.type === 'compound') {
        expect(entry.actions).toHaveLength(2);
        expect(entry.actions[0].field).toBe('name');
        expect(entry.actions[1].field).toBe('price');
      }
    });

    it('should push single edit as regular EditAction (no wrapper)', () => {
      plugin.beginTransaction();
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      plugin.endTransaction();

      const entry = plugin.getUndoStack()[0];
      expect(entry.type).toBe('cell-edit');
    });

    it('should no-op when transaction buffer is empty', () => {
      plugin.beginTransaction();
      plugin.endTransaction();

      expect(plugin.getUndoStack()).toHaveLength(0);
    });

    it('should nest re-entrant transactions and finalize once at depth 0', () => {
      // A synchronous burst of commits (e.g. a multi-cell paste) brackets each
      // commit with begin/end; nested begins must NOT throw and all edits must
      // coalesce into a single compound action finalized at the outermost end.
      plugin.beginTransaction();
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      plugin.beginTransaction(); // nested — must not throw
      plugin.recordEdit(1, 'price', 10, 99);
      plugin.endTransaction(); // inner — does not finalize yet
      expect(plugin.getUndoStack()).toHaveLength(0);
      plugin.recordEdit(2, 'qty', 1, 5);
      plugin.endTransaction(); // outer — finalizes

      const stack = plugin.getUndoStack();
      expect(stack).toHaveLength(1);
      const entry = stack[0];
      expect(entry.type).toBe('compound');
      if (entry.type === 'compound') {
        expect(entry.actions).toHaveLength(3);
      }
    });

    it('should throw if endTransaction is called without beginTransaction', () => {
      expect(() => plugin.endTransaction()).toThrow(/No transaction in progress/);
    });

    it('should capture auto-recorded edits during transaction', () => {
      // Simulate: beginTransaction, then cell-edit-committed fires (which calls recordEdit internally)
      plugin.beginTransaction();

      // Manual cascaded edit
      plugin.recordEdit(0, 'price', 10, 99);

      // Simulate auto-recorded edit from cell-edit-committed event bus
      const subscribeCalls = grid._pluginManager.subscribe.mock.calls;
      const commitHandler = subscribeCalls.find((c: unknown[]) => c[1] === 'cell-edit-committed')?.[2] as (
        detail: Record<string, unknown>,
      ) => void;
      commitHandler?.({ rowIndex: 0, field: 'name', oldValue: 'Alpha', newValue: 'Changed' });

      plugin.endTransaction();

      expect(plugin.getUndoStack()).toHaveLength(1);
      const entry = plugin.getUndoStack()[0];
      expect(entry.type).toBe('compound');
      if (entry.type === 'compound') {
        expect(entry.actions).toHaveLength(2);
      }
    });

    it('should clear transaction buffer on detach', () => {
      plugin.beginTransaction();
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      plugin.detach();

      // Re-attach and verify clean state
      plugin.attach(grid);
      expect(plugin.getUndoStack()).toHaveLength(0);
      expect(() => plugin.endTransaction()).toThrow(/No transaction in progress/);
    });

    it('should clear transaction buffer on clearHistory', () => {
      plugin.beginTransaction();
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      plugin.clearHistory();

      // Transaction was aborted — endTransaction should throw
      expect(() => plugin.endTransaction()).toThrow(/No transaction in progress/);
      expect(plugin.getUndoStack()).toHaveLength(0);
    });
  });

  // #endregion

  // #region Compound undo / redo

  describe('compound undo / redo', () => {
    it('should revert all edits in a compound on undo', () => {
      rows[0]['name'] = 'Changed';
      rows[0]['price'] = 99;

      plugin.beginTransaction();
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      plugin.recordEdit(0, 'price', 10, 99);
      plugin.endTransaction();

      plugin.undo();

      // Both fields should be reverted via updateRow
      expect(grid.updateRow).toHaveBeenCalledWith('1', { price: 10 }, 'history');
      expect(grid.updateRow).toHaveBeenCalledWith('1', { name: 'Alpha' }, 'history');
    });

    it('should undo compound in reverse order', () => {
      rows[0]['name'] = 'Changed';
      rows[0]['price'] = 99;

      plugin.beginTransaction();
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      plugin.recordEdit(0, 'price', 10, 99);
      plugin.endTransaction();

      const calls: string[] = [];
      grid.updateRow.mockImplementation((_id: string, changes: Record<string, unknown>) => {
        calls.push(Object.keys(changes)[0]);
        const row = rows.find((r) => String(r['id']) === _id);
        if (row) Object.assign(row, changes);
      });

      plugin.undo();

      // price was recorded second → undone first (reverse order)
      expect(calls).toEqual(['price', 'name']);
    });

    it('should redo compound in forward order', () => {
      rows[0]['name'] = 'Changed';
      rows[0]['price'] = 99;

      plugin.beginTransaction();
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      plugin.recordEdit(0, 'price', 10, 99);
      plugin.endTransaction();

      plugin.undo();

      const calls: string[] = [];
      grid.updateRow.mockImplementation((_id: string, changes: Record<string, unknown>) => {
        calls.push(Object.keys(changes)[0]);
        const row = rows.find((r) => String(r['id']) === _id);
        if (row) Object.assign(row, changes);
      });

      plugin.redo();

      // Forward order on redo: name first, then price
      expect(calls).toEqual(['name', 'price']);
    });

    it('should focus last action cell after compound undo (primary field)', () => {
      rows[0]['name'] = 'Changed';
      rows[0]['price'] = 99;

      plugin.beginTransaction();
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      plugin.recordEdit(0, 'price', 10, 99);
      plugin.endTransaction();

      plugin.undo();
      plugin.afterRender();

      // Last action is 'price' at _visibleColumns index 2 (the primary field
      // when using beginTransaction + queueMicrotask endTransaction pattern)
      expect(grid._focusRow).toBe(0);
      expect(grid._focusCol).toBe(2);
    });

    it('should handle keyboard undo of compound action', () => {
      rows[0]['name'] = 'Changed';
      rows[0]['price'] = 99;

      plugin.beginTransaction();
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      plugin.recordEdit(0, 'price', 10, 99);
      plugin.endTransaction();

      const events: CustomEvent[] = [];
      grid.addEventListener('undo', (e: Event) => events.push(e as CustomEvent));

      plugin.onKeyDown(ctrlZ());

      expect(events).toHaveLength(1);
      expect(events[0].detail.action.type).toBe('compound');
      expect(grid.updateRow).toHaveBeenCalledTimes(2);
    });

    it('should handle keyboard redo of compound action', () => {
      rows[0]['name'] = 'Changed';
      rows[0]['price'] = 99;

      plugin.beginTransaction();
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      plugin.recordEdit(0, 'price', 10, 99);
      plugin.endTransaction();

      plugin.onKeyDown(ctrlZ()); // undo first
      grid.updateRow.mockClear();

      const events: CustomEvent[] = [];
      grid.addEventListener('redo', (e: Event) => events.push(e as CustomEvent));

      plugin.onKeyDown(ctrlY());

      expect(events).toHaveLength(1);
      expect(events[0].detail.action.type).toBe('compound');
      expect(grid.updateRow).toHaveBeenCalledTimes(2);
    });

    it('should not record during compound undo (suppressRecording)', () => {
      plugin.beginTransaction();
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      plugin.recordEdit(0, 'price', 10, 99);
      plugin.endTransaction();

      rows[0]['name'] = 'Changed';
      rows[0]['price'] = 99;

      // Simulate feedback: updateRow triggers cell-edit-committed
      const subscribeCalls = grid._pluginManager.subscribe.mock.calls;
      const commitHandler = subscribeCalls.find((c: unknown[]) => c[1] === 'cell-edit-committed')?.[2] as (
        detail: Record<string, unknown>,
      ) => void;

      grid.updateRow.mockImplementation((_id: string, changes: Record<string, unknown>) => {
        const row = rows.find((r) => String(r['id']) === _id);
        if (row) Object.assign(row, changes);
        const key = Object.keys(changes)[0];
        commitHandler?.({ rowIndex: 0, field: key, oldValue: changes[key], newValue: 'feedback' });
      });

      plugin.undo();

      // Should have 1 compound on the redo stack, nothing extra on undo
      expect(plugin.getUndoStack()).toHaveLength(0);
      expect(plugin.getRedoStack()).toHaveLength(1);
    });

    it('should request render after compound undo', () => {
      plugin.beginTransaction();
      plugin.recordEdit(0, 'name', 'Alpha', 'Changed');
      plugin.recordEdit(0, 'price', 10, 99);
      plugin.endTransaction();

      rows[0]['name'] = 'Changed';
      rows[0]['price'] = 99;

      plugin.undo();
      expect(grid.requestRenderWithFocus).toHaveBeenCalled();
    });
  });

  // #endregion
});
