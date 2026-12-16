/**
 * Integration tests: Space-to-toggle plugin handlers must defer to form fields (#546).
 *
 * Tree, GroupingRows and MasterDetail toggle the focused row on Space. The grid
 * dispatches keydown to plugins before its own form-field guard, so a Space typed
 * into an editor (or any input inside the grid) used to toggle the row and have
 * its character swallowed by `preventDefault()`.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { nextFrame, waitUpgrade } from '../../../test/helpers';
import '../../index';
import { isExpanderColumn } from '../../lib/core/plugin/expander-column';
import { EditingPlugin } from '../../lib/plugins/editing';
import { GroupingRowsPlugin } from '../../lib/plugins/grouping-rows';
import { MasterDetailPlugin } from '../../lib/plugins/master-detail';
import { TreePlugin } from '../../lib/plugins/tree';
import type { GridElement } from '../../public';

/**
 * Space owners: a native field, and a non-form-field control that handles Space itself (#1038).
 * The last entry is whether the owner cancels the key; the plugin itself must never cancel it.
 */
const SPACE_OWNERS = [
  ['an input', () => document.createElement('input'), false],
  [
    'a control that cancels Space',
    () => {
      const el = Object.assign(document.createElement('div'), { tabIndex: 0 });
      el.addEventListener('keydown', (e) => e.preventDefault());
      return el;
    },
    true,
  ],
] as const;

function pressSpace(target: EventTarget): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true, composed: true });
  target.dispatchEvent(event);
  return event;
}

describe('Space toggle defers to form fields (#546)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  describe('TreePlugin', () => {
    async function createTreeGrid() {
      const grid = document.createElement('tbw-grid') as GridElement & Record<string, any>;
      document.body.appendChild(grid);
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name', editable: true }],
        plugins: [
          new TreePlugin({ childrenField: 'children', defaultExpanded: true }),
          new EditingPlugin({ mode: 'row', editOn: 'dblclick' }),
        ],
      };
      grid.rows = [{ id: 'p1', name: 'Parent', children: [{ id: 'c1', name: 'Child' }] }];
      await waitUpgrade(grid);
      grid._focusRow = 0;
      grid._focusCol = 0;
      return grid;
    }

    it('does not toggle the row or swallow the key when Space comes from an open editor', async () => {
      const grid = await createTreeGrid();
      expect(grid._rows.length).toBe(2);

      grid.getPluginByName('editing').beginBulkEdit(0);
      await nextFrame();
      const input = grid.querySelector('.data-grid-row .cell.editing input') as HTMLInputElement;
      expect(input).not.toBeNull();
      input.focus();

      const event = pressSpace(input);
      await nextFrame();

      expect(event.defaultPrevented).toBe(false);
      expect(grid._rows.length).toBe(2);
    });

    it('still toggles the row when Space comes from the grid host', async () => {
      const grid = await createTreeGrid();

      const event = pressSpace(grid);
      await nextFrame();

      expect(event.defaultPrevented).toBe(true);
      expect(grid._rows.length).toBe(1);
    });

    it('still toggles the row when an unrelated listener canceled Space on a body cell (#1038)', async () => {
      const grid = await createTreeGrid();
      const cell = grid.querySelector('.data-grid-row > .cell[data-col]') as HTMLElement;
      cell.addEventListener('keydown', (e) => e.preventDefault());

      pressSpace(cell);
      await nextFrame();

      expect(grid._rows.length).toBe(1);
    });

    it('does not toggle the row under a grid-mode custom editor registered before Tree (#845)', async () => {
      const grid = document.createElement('tbw-grid') as GridElement & Record<string, any>;
      document.body.appendChild(grid);
      grid.gridConfig = {
        columns: [
          {
            field: 'active',
            type: 'boolean',
            editable: true,
            editor: () => Object.assign(document.createElement('div'), { tabIndex: 0, className: 'custom-toggle' }),
          },
        ],
        plugins: [
          new EditingPlugin({ mode: 'grid' }),
          new TreePlugin({ childrenField: 'children', defaultExpanded: true }),
        ],
      };
      grid.rows = [{ id: 'p1', active: true, children: [{ id: 'c1', active: false }] }];
      await waitUpgrade(grid);
      grid.focusCell(0, 'active');
      const editor = grid.querySelector('.data-grid-row .custom-toggle') as HTMLElement;
      editor.focus();

      const event = pressSpace(editor);
      await nextFrame();

      expect(event.defaultPrevented).toBe(false);
      expect(grid._rows.length).toBe(2);
      expect(grid.rows[0].active).toBe(true);
    });

    describe('non-form-field custom editor with Tree registered before Editing (#1038)', () => {
      /** Tree before Editing, one parent + child, the custom `div[tabindex]` editor open on the parent. */
      async function openCustomEditor(mode: 'grid' | 'row') {
        const grid = document.createElement('tbw-grid') as GridElement & Record<string, any>;
        document.body.appendChild(grid);
        grid.gridConfig = {
          columns: [
            {
              field: 'name',
              editable: true,
              editor: () => Object.assign(document.createElement('div'), { tabIndex: 0, className: 'custom-combo' }),
            },
          ],
          plugins: [new TreePlugin({ childrenField: 'children', defaultExpanded: true }), new EditingPlugin({ mode })],
        };
        grid.rows = [{ id: 'p1', name: 'Parent', children: [{ id: 'c1', name: 'Child' }] }];
        await waitUpgrade(grid);
        grid._focusRow = 0;
        grid._focusCol = 0;
        if (mode === 'row') {
          grid.getPluginByName('editing')?.beginBulkEdit(0);
          await nextFrame();
        } else {
          grid.focusCell(0, 'name');
        }
        const editor = grid.querySelector('.data-grid-row .custom-combo') as HTMLElement;
        expect(editor).not.toBeNull();
        return { grid, editor };
      }

      /** Presses Space on `target` and asserts the key was left alone and the parent stayed expanded. */
      async function expectSpaceLeftToEditor(grid: Record<string, any>, target: HTMLElement) {
        target.focus();
        const event = pressSpace(target);
        await nextFrame();
        expect(event.defaultPrevented).toBe(false);
        expect(grid._rows.length).toBe(2);
      }

      it.each(['grid', 'row'] as const)('%s mode: Space in the editor does not toggle the row', async (mode) => {
        const { grid, editor } = await openCustomEditor(mode);
        await expectSpaceLeftToEditor(grid, editor);
      });

      it('Space inside an editor shadow root does not toggle the row', async () => {
        const { grid, editor } = await openCustomEditor('row');
        const inner = Object.assign(document.createElement('div'), { tabIndex: 0 });
        editor.attachShadow({ mode: 'open' }).appendChild(inner);
        await expectSpaceLeftToEditor(grid, inner);
      });

      it.each(['grid', 'row'] as const)(
        '%s mode: Space on an option in the editor ARIA popup inside the cell does not toggle the row',
        async (mode) => {
          const { grid, editor } = await openCustomEditor(mode);
          const popup = Object.assign(document.createElement('div'), { id: `tbw-1038-popup-${mode}` });
          // Cell-shaped on purpose: only the grid's own row cells are navigation targets.
          const option = Object.assign(popup.appendChild(document.createElement('button')), { className: 'cell' });
          option.dataset.col = '0';
          editor.closest('.cell')!.appendChild(popup);
          editor.setAttribute('aria-expanded', 'true');
          editor.setAttribute('aria-controls', popup.id);
          await expectSpaceLeftToEditor(grid, option);
        },
      );
    });
  });

  describe('GroupingRowsPlugin', () => {
    it.each(SPACE_OWNERS)(
      'does not toggle a group row when Space comes from %s inside it',
      async (_name, make, canceled) => {
        const grid = document.createElement('tbw-grid') as GridElement & Record<string, any>;
        document.body.appendChild(grid);
        grid.gridConfig = {
          columns: [{ field: 'name', header: 'Name' }],
          plugins: [new GroupingRowsPlugin({ groupOn: (row: any) => row.category, defaultExpanded: true })],
        };
        grid.rows = [
          { id: 1, category: 'A', name: 'a1' },
          { id: 2, category: 'A', name: 'a2' },
        ];
        await waitUpgrade(grid);
        grid._focusRow = 0;
        grid._focusCol = 0;
        expect(grid._rows.length).toBe(3);

        const control = grid.querySelector('.data-grid-row')!.appendChild(make());

        const event = pressSpace(control);
        await nextFrame();

        expect(event.defaultPrevented).toBe(canceled);
        expect(grid._rows.length).toBe(3);

        // Control: the same key from the host still collapses the group.
        expect(pressSpace(grid).defaultPrevented).toBe(true);
      },
    );
  });

  describe('MasterDetailPlugin', () => {
    it.each(SPACE_OWNERS)(
      'does not collapse the detail when Space comes from %s in the detail panel',
      async (_name, make, canceled) => {
        const grid = document.createElement('tbw-grid') as GridElement & Record<string, any>;
        document.body.appendChild(grid);
        const plugin = new MasterDetailPlugin({
          detailRenderer: () => Object.assign(make(), { className: 'detail-control' }),
        });
        grid.gridConfig = {
          columns: [{ field: 'name', header: 'Name' }],
          plugins: [plugin],
        };
        grid.rows = [{ id: 1, name: 'Alice' }];
        await waitUpgrade(grid);

        plugin.expand(0);
        await nextFrame();
        await nextFrame();
        grid._focusRow = 0;
        grid._focusCol = grid._visibleColumns.findIndex((c: any) => isExpanderColumn(c));
        expect(grid._focusCol).toBeGreaterThanOrEqual(0);

        const control = grid.querySelector('.detail-control') as HTMLElement;
        expect(control).not.toBeNull();

        const event = pressSpace(control);
        expect(event.defaultPrevented).toBe(canceled);

        expect(plugin.isExpanded(0)).toBe(true);

        // Control: the same key from the host still toggles the expander.
        expect(pressSpace(grid).defaultPrevented).toBe(true);
        expect(plugin.isExpanded(0)).toBe(false);
      },
    );
  });
});
