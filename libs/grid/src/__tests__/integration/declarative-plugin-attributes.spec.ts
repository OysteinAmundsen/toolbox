/**
 * Declarative plugin attribute integration tests (issue #272)
 *
 * Core no longer parses plugin-owned attributes on `<tbw-grid-column>`. Each
 * plugin reads its own attribute from `col.__element` inside `processColumns`.
 * These end-to-end tests mount a real `<tbw-grid>` and verify the declarative
 * attributes actually affect the rendered grid (not just the merged config).
 *
 * @vitest-environment happy-dom
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '../../lib/core/grid';
import { EditingPlugin } from '../../lib/plugins/editing';
import { PinnedColumnsPlugin } from '../../lib/plugins/pinned-columns';
import { PivotPlugin } from '../../lib/plugins/pivot';
import { ShellPlugin } from '../../lib/plugins/shell';
import { VisibilityPlugin } from '../../lib/plugins/visibility';
import { nextFrame, waitUpgrade } from '../../../test/helpers';

describe('declarative plugin attributes (issue #272)', () => {
  let grid: any;

  beforeEach(() => {
    document.body.innerHTML = '';
    grid = document.createElement('tbw-grid');
    document.body.appendChild(grid);
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  describe('PinnedColumnsPlugin reads declarative `pinned`', () => {
    it('pins a column declared with `pinned="left"` through the full pipeline', async () => {
      grid.innerHTML = `
        <tbw-grid-column field="id" header="ID"></tbw-grid-column>
        <tbw-grid-column field="name" header="Name" pinned="left"></tbw-grid-column>
        <tbw-grid-column field="age" header="Age"></tbw-grid-column>
      `;
      grid.gridConfig = { plugins: [new PinnedColumnsPlugin()] };
      grid.rows = [{ id: 1, name: 'Alice', age: 30 }];
      await waitUpgrade(grid);

      // Core no longer parses `pinned`; the plugin read it from `__element`
      // and the merged config reflects the declarative pin.
      const cfg = await grid.getConfig();
      const nameCol = cfg.columns.find((c: any) => c.field === 'name');
      expect(nameCol.pinned).toBe('left');
    });

    it('keeps a declaratively-pinned column unpinned after a runtime unpin', async () => {
      grid.innerHTML = `
        <tbw-grid-column field="id" header="ID"></tbw-grid-column>
        <tbw-grid-column field="name" header="Name" pinned="left"></tbw-grid-column>
      `;
      grid.gridConfig = { plugins: [new PinnedColumnsPlugin()] };
      grid.rows = [{ id: 1, name: 'Alice' }];
      await waitUpgrade(grid);
      expect((await grid.getConfig()).columns.find((c: any) => c.field === 'name').pinned).toBe('left');

      // Runtime unpin must stick — the attribute supplies the INITIAL pin
      // only and must not be re-applied (re-read from `__element`) on the
      // next render (issue #272 seed-once guarantee).
      const plugin = grid.getPluginByName('pinnedColumns');
      plugin.setPinPosition('name', undefined);
      await nextFrame();
      await nextFrame();

      const cfg = await grid.getConfig();
      const nameCol = cfg.columns.find((c: any) => c.field === 'name');
      expect(nameCol.pinned == null).toBe(true);
    });
  });

  describe('VisibilityPlugin reads declarative `hidden`', () => {
    it('excludes a column declared with `hidden` from the rendered grid', async () => {
      grid.innerHTML = `
        <tbw-grid-column field="id" header="ID"></tbw-grid-column>
        <tbw-grid-column field="secret" header="Secret" hidden></tbw-grid-column>
        <tbw-grid-column field="name" header="Name"></tbw-grid-column>
      `;
      // VisibilityPlugin renders its column list in a shell tool panel, so the
      // shell must be registered first (#370 — opt-in shell, TBW020 otherwise).
      grid.gridConfig = { plugins: [new ShellPlugin(), new VisibilityPlugin()] };
      grid.rows = [{ id: 1, secret: 'x', name: 'Alice' }];
      await waitUpgrade(grid);

      // Only the two visible columns render header cells.
      const headerCells = grid.querySelectorAll('.header-row .cell');
      expect(headerCells.length).toBe(2);
      const headerText = Array.from(headerCells)
        .map((c: any) => c.textContent)
        .join(' ');
      expect(headerText).toContain('ID');
      expect(headerText).toContain('Name');
      expect(headerText).not.toContain('Secret');

      // The hidden column survives in config with `hidden: true`.
      const cfg = await grid.getConfig();
      const secretCol = cfg.columns.find((c: any) => c.field === 'secret');
      expect(secretCol.hidden).toBe(true);
    });

    it('keeps a column visible when declared with `hidden="false"`', async () => {
      grid.innerHTML = `
        <tbw-grid-column field="id" header="ID"></tbw-grid-column>
        <tbw-grid-column field="name" header="Name" hidden="false"></tbw-grid-column>
      `;
      grid.gridConfig = { plugins: [new ShellPlugin(), new VisibilityPlugin()] };
      grid.rows = [{ id: 1, name: 'Alice' }];
      await waitUpgrade(grid);

      const headerCells = grid.querySelectorAll('.header-row .cell');
      expect(headerCells.length).toBe(2);
    });

    it('does not duplicate a declaratively hidden column when another column is already hidden (#512)', async () => {
      grid.innerHTML = `
        <tbw-grid-column field="a" header="A"></tbw-grid-column>
        <tbw-grid-column field="b" header="B" hidden></tbw-grid-column>
        <tbw-grid-column field="c" header="C"></tbw-grid-column>
      `;
      grid.gridConfig = {
        columns: [{ field: 'c', hidden: true }],
        plugins: [new ShellPlugin(), new VisibilityPlugin()],
      };
      grid.rows = [{ a: 1, b: 2, c: 3 }];
      await waitUpgrade(grid);

      // Light-DOM + config merge decides the order; what matters is each field appears once.
      const order: string[] = grid.getColumnOrder();
      expect([...order].sort()).toEqual(['a', 'b', 'c']);

      grid.setColumnVisible('b', true);
      await nextFrame();
      await nextFrame();
      const fields = Array.from(grid.querySelectorAll('.header-row .cell')).map((c: any) =>
        c.getAttribute('data-field'),
      );
      expect(fields).toEqual(['a', 'b']);
    });
  });

  describe('attributes survive a rebuild of the columns from their sources (#825)', () => {
    const column = (field: string) => grid.effectiveConfig.columns.find((c: any) => c.field === field);
    let editing: EditingPlugin;
    let pinned: PinnedColumnsPlugin;

    beforeEach(async () => {
      // Declare the columns before connecting: innerHTML on a connected grid wipes its rendered DOM.
      grid.remove();
      grid = document.createElement('tbw-grid');
      grid.innerHTML = `
        <tbw-grid-column field="id"></tbw-grid-column>
        <tbw-grid-column field="name" editable pinned="left">
          <tbw-grid-column-editor><input class="custom-editor" /></tbw-grid-column-editor>
        </tbw-grid-column>
      `;
      editing = new EditingPlugin();
      pinned = new PinnedColumnsPlugin();
      grid.gridConfig = { plugins: [editing, pinned] };
      grid.rows = [{ id: 1, name: 'Alice' }];
      document.body.appendChild(grid);
      await waitUpgrade(grid);
      expect(column('name')).toMatchObject({ editable: true, pinned: 'left' });
    });

    const rebuilds: [string, () => void][] = [
      [
        'a late framework adapter',
        () => ((grid.__frameworkAdapter = { canHandle: () => false }), grid.refreshColumns()),
      ],
      ['gridConfig re-assignment', () => (grid.gridConfig = { plugins: [editing, pinned] })],
      ['columns assignment', () => (grid.columns = [{ field: 'name' }, { field: 'id' }])],
      ['resetColumnState()', () => grid.resetColumnState()],
    ];

    it.each(rebuilds)('keeps `editable`, the editor template and `pinned` after %s', async (_name, rebuild) => {
      rebuild();
      await nextFrame(2);

      expect(column('name')).toMatchObject({ editable: true, pinned: 'left' });
      expect(column('id').editable).toBeUndefined();
      editing.beginBulkEdit(0);
      expect(grid.querySelectorAll('.cell.editing')).toHaveLength(1);
      expect(grid.querySelector('.cell.editing .custom-editor')).not.toBeNull();
    });

    it('lets a config value supplied by the rebuild win over the attributes', async () => {
      grid.columns = [{ field: 'name', editable: false, pinned: 'right' }];
      await nextFrame(2);
      expect(column('name')).toMatchObject({ editable: false, pinned: 'right' });
    });

    it.each(['auto', 'merge'])(
      'keeps runtime overrides when columns are fed back (columnInference: %s)',
      async (mode) => {
        grid.columnInference = mode;
        await nextFrame(2);
        delete column('name').editable;
        pinned.setPinPosition('name', undefined);
        await nextFrame(2);
        expect(column('name').pinned).toBeUndefined();
        expect(column('name').editable).toBeUndefined();

        grid.gridConfig = { plugins: [editing, pinned] };
        await nextFrame(2);
        expect(column('name').pinned).toBeUndefined();
        expect(column('name').editable).toBeUndefined();
      },
    );

    it('keeps an unpin when a pin change during a pivot drops the column from `grid.columns`', async () => {
      const pivot = new PivotPlugin({
        active: false,
        rowGroupFields: ['id'],
        valueFields: [{ field: 'name', aggFunc: 'count' }],
      });
      grid.gridConfig = { plugins: [editing, pinned, pivot] };
      await nextFrame(2);
      pinned.setPinPosition('name', undefined);
      await nextFrame(2);
      pivot.enablePivot();
      await nextFrame(2);
      pinned.setPinPosition('__pivotLabel', 'left');
      await nextFrame(2);
      pivot.disablePivot();
      await nextFrame(2);

      expect(column('name').pinned).toBeUndefined();
      expect(column('name').editable).toBe(true);
    });

    it('honors an unpin made after the rebuild but before its render', async () => {
      grid.gridConfig = { plugins: [editing, pinned] };
      await Promise.resolve();
      pinned.setPinPosition('name', undefined);
      await nextFrame(2);
      expect(column('name').pinned).toBeUndefined();
    });
  });
});
