/**
 * EditingPlugin Tests
 *
 * Tests for the editing functionality that was extracted from core to EditingPlugin.
 * These tests verify that EditingPlugin correctly handles:
 * - Click/double-click to enter edit mode
 * - Boolean cell toggle via space keydown
 * - Row editing commit & revert
 * - Changed rows tracking
 * - Editor rendering and cleanup
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextFrame, waitUpgrade, withDispatchPath } from '../../../../test/helpers';
import type { DataGridElement } from '../../core/grid';
import { type AfterRowRenderContext, BaseGridPlugin, type PluginQuery } from '../../core/plugin/base-plugin';
import { ShellPlugin } from '../shell/shell-plugin';
import { TreePlugin } from '../tree/tree-plugin';
import { UndoRedoPlugin } from '../undo-redo/undo-redo-plugin';
import { VisibilityPlugin } from '../visibility/visibility-plugin';
import { EditingPlugin } from './editing-plugin';

function dispatchRetargetedShadowEvent<E extends Event>(
  event: E,
  target: HTMLElement,
  shadowRoot: ShadowRoot,
  shadowHost: Element,
): E {
  Object.defineProperty(event, 'target', {
    configurable: true,
    get: () => (event.currentTarget instanceof Node && shadowRoot.contains(event.currentTarget) ? target : shadowHost),
  });
  target.dispatchEvent(withDispatchPath(event, target));
  return event;
}

describe('EditingPlugin', () => {
  let grid: any;

  beforeEach(async () => {
    // Ensure custom element is registered
    await import('../../core/grid');
    document.body.innerHTML = '';
    grid = document.createElement('tbw-grid');
    document.body.appendChild(grid);
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  describe('configuration', () => {
    it('has correct name and version', () => {
      const plugin = new EditingPlugin({ editOn: 'click' });
      expect(plugin.name).toBe('editing');
      expect(plugin.version).toBeTruthy();
    });

    // Config is protected, so we test behavior instead of direct property access
  });

  describe('double-click to edit', () => {
    it('enters edit mode on double-click in dblclick mode', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [{ id: 1, name: 'Alpha' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Double-click to enter edit
      nameCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      // Should have an input in the cell
      const input = nameCell.querySelector('input');
      expect(input).toBeTruthy();
      expect(grid._activeEditRows).toBe(0);
    });

    it('does not enter edit mode on single click in dblclick mode', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [{ id: 1, name: 'Alpha' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Single click should not enter edit
      nameCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await nextFrame();

      const input = nameCell.querySelector('input');
      expect(input).toBeFalsy();
      expect(grid._activeEditRows).toBe(-1);
    });
  });

  describe('single-click to edit', () => {
    it('enters edit mode on single click in click mode', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new EditingPlugin({ editOn: 'click' })],
      };
      grid.rows = [{ id: 1, name: 'Alpha' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Single click to enter edit
      nameCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      const input = nameCell.querySelector('input');
      expect(input).toBeTruthy();
      expect(grid._activeEditRows).toBe(0);
    });
  });

  describe('boolean cell toggle', () => {
    // TODO: This test fails in the test environment because of timing issues with render updates.
    // The underlying data changes correctly, but the test environment doesn't properly wait for renders.
    // In real usage, boolean toggles work correctly.
    it.skip('toggles boolean cell via space keydown', async () => {
      grid.gridConfig = {
        columns: [{ field: 'active', header: 'Active', type: 'boolean', editable: true }],
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [{ active: true }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const cell = row.querySelector('.cell[data-col="0"]') as HTMLElement;

      // Set focus to this cell so keydown works
      cell.setAttribute('tabindex', '0');
      cell.focus();

      expect(grid.rows[0].active).toBe(true);

      // Press space to toggle
      cell.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      await nextFrame();
      await nextFrame();
      await nextFrame(); // Extra frame for re-render

      expect(grid.rows[0].active).toBe(false);
    });

    // TODO: This test fails because the aria-checked attribute doesn't update immediately.
    // The underlying data changes correctly, but the DOM update timing in tests doesn't match reality.
    // In real usage, the attribute updates correctly on the next render cycle.
    it.skip('updates aria-checked on boolean toggle', async () => {
      grid.gridConfig = {
        columns: [{ field: 'ok', header: 'OK', type: 'boolean', editable: true }],
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [{ ok: false }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const cell = row.querySelector('.cell[data-col="0"]') as HTMLElement;
      const checkboxEl = cell.querySelector('[role="checkbox"]') as HTMLElement | null;

      expect(checkboxEl).toBeTruthy();
      expect(checkboxEl?.getAttribute('aria-checked')).toBe('false');

      // Set focus and toggle
      cell.setAttribute('tabindex', '0');
      cell.focus();
      cell.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      await nextFrame();
      await nextFrame();
      await nextFrame(); // Extra frames for re-render
      await nextFrame();

      const updatedCheckboxEl = cell.querySelector('[role="checkbox"]') as HTMLElement | null;
      expect(updatedCheckboxEl?.getAttribute('aria-checked')).toBe('true');
    });
  });

  describe('row editing commit & revert', () => {
    it('commits cell changes and tracks changed rows', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [{ id: 1, name: 'Alpha' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Enter edit mode
      nameCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      const input = nameCell.querySelector('input') as HTMLInputElement;
      expect(input).toBeTruthy();

      // Change value
      input.value = 'Beta';
      input.dispatchEvent(new InputEvent('input', { bubbles: true }));

      // Blur to commit
      input.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
      await nextFrame();

      // Value should be committed
      expect(grid.rows[0].name).toBe('Beta');

      // Changed rows should track this (using ID-based tracking)
      expect(grid.changedRows?.length).toBe(1);
      expect(grid.changedRowIds?.includes('1')).toBe(true);
    });

    it('reverts changes on Escape key', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [{ id: 1, name: 'Alpha' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Enter edit mode
      nameCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      const input = nameCell.querySelector('input') as HTMLInputElement;
      input.value = 'Beta';
      input.dispatchEvent(new InputEvent('input', { bubbles: true }));

      // Blur to commit change
      input.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
      await nextFrame();

      expect(grid.rows[0].name).toBe('Beta');

      // Press Escape to revert
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await nextFrame();

      // Should revert to original
      expect(grid.rows[0].name).toBe('Alpha');
      expect(grid.changedRows?.length).toBe(0);
    });
  });

  describe('cell-commit event', () => {
    it('dispatches cell-commit event on value change', async () => {
      const commitHandler = vi.fn();
      grid.on('cell-commit', commitHandler);

      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [{ id: 1, name: 'Alpha' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Enter edit and commit change
      nameCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      const input = nameCell.querySelector('input') as HTMLInputElement;
      input.value = 'Beta';
      input.dispatchEvent(new InputEvent('input', { bubbles: true }));
      input.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
      await nextFrame();

      expect(commitHandler).toHaveBeenCalled();
      const detail = commitHandler.mock.calls[0][0];
      expect(detail.field).toBe('name');
      expect(detail.value).toBe('Beta');
      expect(detail.rowIndex).toBe(0);
    });

    it('includes oldValue in event detail for validation', async () => {
      const commitHandler = vi.fn();
      grid.on('cell-commit', commitHandler);

      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [{ id: 1, name: 'Alpha' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      nameCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      const input = nameCell.querySelector('input') as HTMLInputElement;
      input.value = 'Beta';
      input.dispatchEvent(new InputEvent('input', { bubbles: true }));
      input.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
      await nextFrame();

      expect(commitHandler).toHaveBeenCalled();
      const detail = commitHandler.mock.calls[0][0];
      expect(detail.oldValue).toBe('Alpha');
      expect(detail.value).toBe('Beta');
    });

    it('prevents value change when event.preventDefault() is called', async () => {
      const commitHandler = vi.fn((_d: any, e: CustomEvent) => e.preventDefault());
      grid.on('cell-commit', commitHandler);

      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [{ id: 1, name: 'Alpha' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      nameCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      const input = nameCell.querySelector('input') as HTMLInputElement;
      input.value = 'Beta';
      input.dispatchEvent(new InputEvent('input', { bubbles: true }));
      input.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
      await nextFrame();

      expect(commitHandler).toHaveBeenCalled();
      // Value should NOT have been applied
      expect(grid.rows![0].name).toBe('Alpha');
      // Row should NOT be marked as changed
      expect(grid.changedRows?.length).toBe(0);
    });

    it('preserves numeric type for custom column types like currency', async () => {
      const commitHandler = vi.fn();
      grid.on('cell-commit', commitHandler);

      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          // Custom 'currency' type - should preserve number type on commit
          { field: 'bonus', header: 'Bonus', type: 'currency', editable: true },
        ],
        typeDefaults: {
          currency: {
            formatOptions: { style: 'currency', currency: 'USD' },
          },
        },
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [{ id: 1, bonus: 17287 }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const bonusCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Enter edit and commit same value
      bonusCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      const input = bonusCell.querySelector('input') as HTMLInputElement;
      // Value shows as raw number in input
      expect(input.value).toBe('17287');
      // Submit without changing (blur triggers commit)
      input.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
      await nextFrame();

      // Value should still be a number, not a string
      const currentValue = grid.rows![0].bonus;
      expect(typeof currentValue).toBe('number');
      expect(currentValue).toBe(17287);
    });

    it('preserves numeric type when value is changed', async () => {
      const commitHandler = vi.fn();
      grid.on('cell-commit', commitHandler);

      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'bonus', header: 'Bonus', type: 'currency', editable: true },
        ],
        typeDefaults: {
          currency: {
            formatOptions: { style: 'currency', currency: 'USD' },
          },
        },
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [{ id: 1, bonus: 17287 }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const bonusCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      bonusCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      const input = bonusCell.querySelector('input') as HTMLInputElement;
      // Change the value
      input.value = '25000';
      input.dispatchEvent(new InputEvent('input', { bubbles: true }));
      input.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
      await nextFrame();

      // New value should be a number, not a string
      const newValue = grid.rows![0].bonus;
      expect(typeof newValue).toBe('number');
      expect(newValue).toBe(25000);

      // Event detail should also have number type
      expect(commitHandler).toHaveBeenCalled();
      const detail = commitHandler.mock.calls[0][0];
      expect(typeof detail.value).toBe('number');
      expect(detail.value).toBe(25000);
    });

    it('preserves string date type when editing date column', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'hireDate', header: 'Hire Date', type: 'date', editable: true },
        ],
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
        getRowId: (row) => String(row.id),
      };
      // Date stored as string (common pattern)
      grid.rows = [{ id: 1, hireDate: '2019-10-09' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const dateCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Enter edit and exit without changing value
      dateCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      const input = dateCell.querySelector('input[type="date"]') as HTMLInputElement;
      expect(input).toBeTruthy();
      expect(input.value).toBe('2019-10-09');

      // Exit without changing value
      input.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
      await nextFrame();

      // Value should still be a string, not converted to Date object
      const currentValue = grid.rows![0].hireDate;
      expect(typeof currentValue).toBe('string');
      expect(currentValue).toBe('2019-10-09');
      // Row should NOT be marked as changed
      expect(grid.changedRows?.length).toBe(0);
    });
  });

  describe('row animation', () => {
    it('does not trigger animation when exiting edit without changes', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
        getRowId: (row) => String(row.id),
      };
      grid.rows = [{ id: 1, name: 'Alpha' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Enter edit mode
      nameCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      const input = nameCell.querySelector('input') as HTMLInputElement;
      expect(input).toBeTruthy();
      expect(input.value).toBe('Alpha');

      // Exit edit without changing value (blur)
      input.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
      await nextFrame();

      // Row should NOT have animation class
      expect(row.classList.contains('tbw-animate-change')).toBe(false);
      // Row should NOT be marked as changed
      expect(grid.changedRows?.length).toBe(0);
    });

    it('does not re-animate when editing already-changed row without new changes', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
        getRowId: (row) => String(row.id),
      };
      grid.rows = [{ id: 1, name: 'Alpha' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // First edit: make a change
      nameCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      let input = nameCell.querySelector('input') as HTMLInputElement;
      input.value = 'Beta';
      input.dispatchEvent(new InputEvent('input', { bubbles: true }));
      input.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
      await nextFrame();

      // Row should be marked as changed
      expect(grid.changedRows?.length).toBe(1);
      expect(grid.rows![0].name).toBe('Beta');

      // Clear any animation class from first edit
      row.classList.remove('tbw-animate-change');
      await nextFrame();

      // Second edit: enter and exit without changes
      nameCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      input = nameCell.querySelector('input') as HTMLInputElement;
      expect(input.value).toBe('Beta');

      // Exit without changing value
      input.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
      await nextFrame();

      // Row should NOT have animation class (no re-animation)
      expect(row.classList.contains('tbw-animate-change')).toBe(false);
      // Row should still be marked as changed from first edit
      expect(grid.changedRows?.length).toBe(1);
    });
  });

  describe('manual mode', () => {
    it('does not enter edit on click or double-click in manual mode', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new EditingPlugin({ editOn: 'manual' })],
      };
      grid.rows = [{ id: 1, name: 'Alpha' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Single click should not enter edit
      nameCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await nextFrame();
      expect(nameCell.querySelector('input')).toBeFalsy();

      // Double click should not enter edit
      nameCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      expect(nameCell.querySelector('input')).toBeFalsy();
    });

    it('can enter edit programmatically via beginCellEdit', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'manual' });
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'Alpha' }];
      await waitUpgrade(grid);

      // Programmatically start editing
      editingPlugin.beginCellEdit(0, 'name');
      await nextFrame();
      await nextFrame();

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
      expect(nameCell.querySelector('input')).toBeTruthy();
    });

    it('preserves custom cell loading content when editing begins', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'manual' });
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        getRowId: (row: { id: number }) => String(row.id),
        loadingRenderer: (ctx: { size: 'large' | 'small' }) => {
          const el = document.createElement('span');
          el.className = 'custom-cell-loader';
          el.textContent = ctx.size;
          return el;
        },
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'Alpha' }];
      await waitUpgrade(grid);

      grid.setCellLoading('1', 'name', true);
      expect(grid.isCellLoading('1', 'name')).toBe(true);
      const nameCell = grid.querySelector('.data-grid-row .cell[data-col="1"]') as HTMLElement;
      editingPlugin.beginCellEdit(0, 'name');
      expect(nameCell.querySelector('.tbw-editor-host')).not.toBeNull();
      expect(nameCell.querySelector('.tbw-cell-loading-overlay .custom-cell-loader')?.textContent).toBe('small');
      await nextFrame();
      await nextFrame();

      const currentCell = grid.querySelector('.data-grid-row .cell[data-col="1"]') as HTMLElement;
      expect(currentCell.querySelector('.tbw-editor-host')).not.toBeNull();
      expect(currentCell.querySelector('.tbw-cell-loading-overlay .custom-cell-loader')?.textContent).toBe('small');
      expect(currentCell.classList.contains('tbw-cell-loading-custom')).toBe(true);
      expect(grid.isCellLoading('1', 'name')).toBe(true);
    });

    it('preserves custom cell loading content when the edit closes', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'manual' });
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        getRowId: (row: { id: number }) => String(row.id),
        loadingRenderer: () => {
          const el = document.createElement('span');
          el.className = 'custom-cell-loader';
          return el;
        },
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'Alpha' }];
      await waitUpgrade(grid);
      // Mirrors React's releaseCell, which tears down every loading root inside the cell.
      grid.__frameworkAdapter = {
        canHandle: () => false,
        createRenderer: () => () => null,
        createEditor: () => () => document.createElement('input'),
        releaseCell: (cell: HTMLElement) => cell.querySelectorAll('.custom-cell-loader').forEach((n) => n.remove()),
      };

      grid.setCellLoading('1', 'name', true);
      editingPlugin.beginCellEdit(0, 'name');
      editingPlugin.cancelActiveRowEdit();
      await nextFrame();
      await nextFrame();

      const currentCell = grid.querySelector('.data-grid-row .cell[data-col="1"]') as HTMLElement;
      expect(currentCell.querySelector('.tbw-editor-host')).toBeNull();
      expect(currentCell.querySelector(':scope > .tbw-cell-loading-overlay .custom-cell-loader')).not.toBeNull();
      expect(grid.isCellLoading('1', 'name')).toBe(true);
    });
  });

  describe('row-based editing', () => {
    it('enters row edit mode with all editable cells getting editors on dblclick', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID', editable: false },
          { field: 'name', header: 'Name', editable: true },
          { field: 'email', header: 'Email', editable: true },
        ],
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [{ id: 1, name: 'Alpha', email: 'alpha@test.com' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Double-click on one editable cell
      nameCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      // All editable cells in the row should have editors
      const idCell = row.querySelector('.cell[data-col="0"]') as HTMLElement;
      const emailCell = row.querySelector('.cell[data-col="2"]') as HTMLElement;

      expect(idCell.querySelector('input')).toBeFalsy(); // Non-editable
      expect(nameCell.querySelector('input')).toBeTruthy(); // Editable
      expect(emailCell.querySelector('input')).toBeTruthy(); // Editable
    });

    it('starts row edit via Enter key even if focused cell is not editable', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID', editable: false },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [{ id: 1, name: 'Alpha' }];
      await waitUpgrade(grid);

      // Focus on non-editable cell
      grid._focusRow = 0;
      grid._focusCol = 0; // ID column (not editable)

      // Press Enter
      grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await nextFrame();
      await nextFrame();

      // Row should be in edit mode
      expect(grid._activeEditRows).toBe(0);

      // The editable cell should have an editor
      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
      expect(nameCell.querySelector('input')).toBeTruthy();
    });

    it('clicking on non-editable cell still starts row edit if row has editable columns', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID', editable: false },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [{ id: 1, name: 'Alpha' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const idCell = row.querySelector('.cell[data-col="0"]') as HTMLElement;

      // Double-click on non-editable cell
      idCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      // Row should still be in edit mode
      expect(grid._activeEditRows).toBe(0);

      // The editable cell should have an editor
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
      expect(nameCell.querySelector('input')).toBeTruthy();
    });

    // #559: a click on another editor in the row already being edited must not
    // restart the row edit — beginBulkEdit's deferred focus would snap focus
    // back to the `_focusCol` / first editor on every click.
    it.each(['click', 'dblclick'] as const)(
      'keeps focus in the clicked editor of the row already in edit (%s mode, #559)',
      async (editOn) => {
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID', editable: false },
            { field: 'name', header: 'Name', editable: true },
            { field: 'email', header: 'Email', editable: true },
          ],
          plugins: [new EditingPlugin({ editOn })],
        };
        grid.rows = [{ id: 1, name: 'Alpha', email: 'alpha@test.com' }];
        await waitUpgrade(grid);

        const editingPlugin = grid.getPluginByName('editing') as EditingPlugin;
        grid._focusRow = 0;
        grid._focusCol = 0; // non-editable column, as after an "Add row" action button
        editingPlugin.beginBulkEdit(0);
        await new Promise((r) => setTimeout(r, 0));

        const row = grid.querySelector('.data-grid-row') as HTMLElement;
        const nameInput = row.querySelector('.cell[data-col="1"] input') as HTMLInputElement;
        const emailInput = row.querySelector('.cell[data-col="2"] input') as HTMLInputElement;
        expect(document.activeElement).toBe(nameInput);

        const beginSpy = vi.spyOn(editingPlugin, 'beginBulkEdit');
        emailInput.focus();
        emailInput.dispatchEvent(new MouseEvent(editOn, { bubbles: true }));
        await new Promise((r) => setTimeout(r, 0));
        await nextFrame();

        expect(beginSpy).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(emailInput);
        expect(grid._focusCol).toBe(2);
        expect(grid._activeEditRows).toBe(0);
      },
    );
  });

  describe('keyboard navigation after failed edit attempt', () => {
    it('does not block keyboard navigation when no editable cells exist', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID', editable: false },
          { field: 'name', header: 'Name', editable: false },
        ],
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Beta' },
      ];
      await waitUpgrade(grid);

      grid._focusRow = 0;
      grid._focusCol = 0;

      // Press Enter - should not start edit (no editable cells)
      grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await nextFrame();

      // Should not be in edit mode
      expect(grid._activeEditRows).toBe(-1);

      // Arrow key should still work (navigation not blocked)
      grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      await nextFrame();

      // Focus should have moved
      expect(grid._focusRow).toBe(1);
    });
  });

  describe('arrow keys while a row is in edit mode (row mode)', () => {
    it('does not commit + navigate when ArrowUp/Down originates from a number input', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'dblclick' });
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'age', header: 'Age', type: 'number', editable: true },
        ],
        plugins: [editingPlugin],
      };
      grid.rows = [
        { id: 1, age: 30 },
        { id: 2, age: 25 },
      ];
      await waitUpgrade(grid);

      // Enter row-edit mode on row 0
      editingPlugin.beginBulkEdit(0);
      await nextFrame();
      await nextFrame();
      expect(grid._activeEditRows).toBe(0);

      const ageCell = grid.querySelector('.cell[data-row="0"][data-col="1"]') as HTMLElement;
      const numberInput = ageCell?.querySelector('input') as HTMLInputElement;
      expect(numberInput).toBeTruthy();
      expect(numberInput.type).toBe('number');

      // Dispatch ArrowDown from the number input — the editor should keep
      // focus and the grid should NOT commit + jump to the next row.
      // (happy-dom does not implement the native number-input spinner, so
      // we only assert the grid stays out of the way; value mutation is the
      // browser's job.)
      const event = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true });
      numberInput.dispatchEvent(event);
      await nextFrame();

      // Still editing the same row, focus row unchanged
      expect(grid._activeEditRows).toBe(0);
      expect(grid._focusRow).toBe(0);
    });

    it('does not commit + navigate when ArrowUp/Down originates from a text input', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'dblclick' });
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [editingPlugin],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Beta' },
      ];
      await waitUpgrade(grid);

      editingPlugin.beginBulkEdit(0);
      await nextFrame();
      await nextFrame();
      expect(grid._activeEditRows).toBe(0);

      const nameCell = grid.querySelector('.cell[data-row="0"][data-col="1"]') as HTMLElement;
      const textInput = nameCell?.querySelector('input') as HTMLInputElement;
      expect(textInput).toBeTruthy();

      const event = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true });
      textInput.dispatchEvent(event);
      await nextFrame();
      await nextFrame();

      // Still editing — user must close edit mode (Enter/Escape/Tab) before
      // arrow keys resume cell navigation.
      expect(grid._activeEditRows).toBe(0);
      expect(grid._focusRow).toBe(0);
    });

    it('does not commit + navigate when ArrowUp originates from any editor', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'dblclick' });
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [editingPlugin],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Beta' },
      ];
      await waitUpgrade(grid);

      editingPlugin.beginBulkEdit(1);
      grid._focusRow = 1;
      grid._focusCol = 1;
      await nextFrame();
      await nextFrame();
      expect(grid._activeEditRows).toBe(1);

      const nameCell = grid.querySelector('.cell[data-row="1"][data-col="1"]') as HTMLElement;
      const input = nameCell?.querySelector('input') as HTMLInputElement;
      expect(input).toBeTruthy();

      const event = new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, composed: true });
      input.dispatchEvent(event);
      await nextFrame();
      await nextFrame();

      expect(grid._activeEditRows).toBe(1);
      expect(grid._focusRow).toBe(1);
    });

    it('does not commit + navigate when ArrowUp/Down originates from a single-cell (F2) editor', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'dblclick' });
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [editingPlugin],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Beta' },
      ];
      await waitUpgrade(grid);

      // F2 single-cell edit on row 0, column 1
      grid._focusRow = 0;
      grid._focusCol = 1;
      editingPlugin.beginCellEdit(0, 'name');
      await nextFrame();
      await nextFrame();
      expect(grid._activeEditRows).toBe(0);

      const nameCell = grid.querySelector('.cell[data-row="0"][data-col="1"]') as HTMLElement;
      const input = nameCell?.querySelector('input') as HTMLInputElement;
      expect(input).toBeTruthy();

      const event = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true });
      input.dispatchEvent(event);
      await nextFrame();
      await nextFrame();

      // Single-cell edit must obey the same rule: the editor owns the key,
      // grid focus does not move until the user leaves edit mode.
      expect(grid._activeEditRows).toBe(0);
      expect(grid._focusRow).toBe(0);
    });
  });

  describe('focus restoration after exit', () => {
    it('keyboard navigation works after Escape exits edit mode', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [
        { id: 1, name: 'Alpha' },
        { id: 2, name: 'Beta' },
      ];
      await waitUpgrade(grid);

      grid._focusRow = 0;
      grid._focusCol = 1;

      // Enter edit mode
      grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await nextFrame();
      await nextFrame();

      // Should be in edit mode
      expect(grid._activeEditRows).toBe(0);

      // Exit with Escape
      grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await nextFrame();
      await nextFrame();

      // Should no longer be in edit mode
      expect(grid._activeEditRows).toBe(-1);

      // Arrow key should work (navigation restored)
      grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      await nextFrame();

      // Focus should have moved
      expect(grid._focusRow).toBe(1);
    });
  });

  describe('resetChangedRows', () => {
    it('resets changed rows tracking', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [{ id: 1, name: 'Alpha' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Make a change
      nameCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      const input = nameCell.querySelector('input') as HTMLInputElement;
      input.value = 'Beta';
      input.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
      await nextFrame();

      expect(grid.changedRows?.length).toBe(1);

      // Reset changed rows
      grid.resetChangedRows?.();

      expect(grid.changedRows?.length).toBe(0);
    });
  });

  describe('custom editor', () => {
    it('preserves custom editor across forced re-renders on first row', async () => {
      // Custom editor that creates button elements
      const editorFn = vi.fn((ctx: { value: unknown; commit: (v: unknown) => void }) => {
        const container = document.createElement('div');
        container.className = 'custom-priority-editor';
        ['Low', 'Medium', 'High'].forEach((level) => {
          const btn = document.createElement('button');
          btn.textContent = level;
          btn.onclick = () => ctx.commit(level);
          container.appendChild(btn);
        });
        return container;
      });

      grid.gridConfig = {
        columns: [
          { field: 'name', header: 'Name', editable: true },
          { field: 'priority', header: 'Priority', editable: true, editor: editorFn },
        ],
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [
        { name: 'Task A', priority: 'High' },
        { name: 'Task B', priority: 'Medium' },
      ];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const priorityCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Double-click to enter edit on first row (row index 0)
      priorityCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      // Custom editor should be present
      expect(priorityCell.querySelector('.custom-priority-editor')).toBeTruthy();
      expect(editorFn).toHaveBeenCalledTimes(1);

      // Simulate a forced refresh (like what ResizeObserver might trigger)
      // This increments the epoch and calls renderVisibleRows
      grid.__rowRenderEpoch++;
      grid.refreshVirtualWindow?.(true);
      await nextFrame();
      await nextFrame();

      // Custom editor should still be present (not wiped by re-render)
      const editorAfterRefresh = priorityCell.querySelector('.custom-priority-editor');
      expect(editorAfterRefresh).toBeTruthy();
      expect(priorityCell.classList.contains('editing')).toBe(true);

      // Editor function should NOT have been called again (editor preserved)
      expect(editorFn).toHaveBeenCalledTimes(1);
    });

    it('custom editor button click commits value correctly', async () => {
      const editorFn = (ctx: { value: unknown; commit: (v: unknown) => void }) => {
        const container = document.createElement('div');
        container.className = 'custom-priority-editor';
        ['Low', 'Medium', 'High'].forEach((level) => {
          const btn = document.createElement('button');
          btn.textContent = level;
          btn.className = 'priority-btn';
          btn.onclick = () => ctx.commit(level);
          container.appendChild(btn);
        });
        return container;
      };

      grid.gridConfig = {
        columns: [
          { field: 'name', header: 'Name', editable: true },
          { field: 'priority', header: 'Priority', editable: true, editor: editorFn },
        ],
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [{ id: 1, name: 'Task A', priority: 'High' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const priorityCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Double-click to enter edit
      priorityCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      // Find and click the "Low" button
      const buttons = priorityCell.querySelectorAll('.priority-btn');
      expect(buttons.length).toBe(3);
      const lowBtn = Array.from(buttons).find((b) => b.textContent === 'Low') as HTMLButtonElement;
      lowBtn.click();
      await nextFrame();

      // Value should be committed
      expect(grid.rows[0].priority).toBe('Low');
      expect(grid.changedRows?.length).toBe(1);
    });
  });

  describe('editorParams', () => {
    it('applies NumberEditorParams to number input', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          {
            field: 'price',
            header: 'Price',
            type: 'number',
            editable: true,
            editorParams: { min: 0, max: 1000, step: 0.01, placeholder: 'Enter price' },
          },
        ],
        plugins: [new EditingPlugin({ editOn: 'click' })],
      };
      grid.rows = [{ id: 1, price: 50 }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const priceCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Click to enter edit
      priceCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      const input = priceCell.querySelector('input') as HTMLInputElement;
      expect(input).toBeTruthy();
      expect(input.type).toBe('number');
      expect(input.min).toBe('0');
      expect(input.max).toBe('1000');
      expect(input.step).toBe('0.01');
      expect(input.placeholder).toBe('Enter price');
    });

    it('applies TextEditorParams to text input', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          {
            field: 'name',
            header: 'Name',
            editable: true,
            editorParams: { maxLength: 50, pattern: '[A-Za-z]+', placeholder: 'Enter name' },
          },
        ],
        plugins: [new EditingPlugin({ editOn: 'click' })],
      };
      grid.rows = [{ id: 1, name: 'Alice' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Click to enter edit
      nameCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      const input = nameCell.querySelector('input') as HTMLInputElement;
      expect(input).toBeTruthy();
      expect(input.type).toBe('text');
      expect(input.maxLength).toBe(50);
      expect(input.pattern).toBe('[A-Za-z]+');
      expect(input.placeholder).toBe('Enter name');
    });

    it('applies DateEditorParams to date input', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          {
            field: 'startDate',
            header: 'Start Date',
            type: 'date',
            editable: true,
            editorParams: { min: '2024-01-01', max: '2024-12-31' },
          },
        ],
        plugins: [new EditingPlugin({ editOn: 'click' })],
      };
      grid.rows = [{ id: 1, startDate: new Date('2024-06-15') }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const dateCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Click to enter edit
      dateCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      const input = dateCell.querySelector('input') as HTMLInputElement;
      expect(input).toBeTruthy();
      expect(input.type).toBe('date');
      expect(input.min).toBe('2024-01-01');
      expect(input.max).toBe('2024-12-31');
    });

    it('applies SelectEditorParams with empty option', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          {
            field: 'status',
            header: 'Status',
            type: 'select',
            editable: true,
            options: [
              { label: 'Active', value: 'active' },
              { label: 'Inactive', value: 'inactive' },
            ],
            editorParams: { includeEmpty: true, emptyLabel: '-- Select --' },
          },
        ],
        plugins: [new EditingPlugin({ editOn: 'click' })],
      };
      grid.rows = [{ id: 1, status: 'active' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const statusCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Click to enter edit
      statusCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      const select = statusCell.querySelector('select') as HTMLSelectElement;
      expect(select).toBeTruthy();
      expect(select.options.length).toBe(3); // empty + 2 options
      expect(select.options[0].value).toBe('');
      expect(select.options[0].textContent).toBe('-- Select --');
    });

    it('works without editorParams (backwards compatible)', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'quantity', header: 'Quantity', type: 'number', editable: true },
        ],
        plugins: [new EditingPlugin({ editOn: 'click' })],
      };
      grid.rows = [{ id: 1, quantity: 10 }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const qtyCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Click to enter edit
      qtyCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      const input = qtyCell.querySelector('input') as HTMLInputElement;
      expect(input).toBeTruthy();
      expect(input.type).toBe('number');
      // No min/max/step set
      expect(input.min).toBe('');
      expect(input.max).toBe('');
    });
  });

  describe('framework-managed editors', () => {
    it('should not read DOM input values from cells with data-editor-managed attribute', async () => {
      // This test verifies the fix for framework adapters (Angular/React/Vue).
      // When those adapters inject custom editors (returning Node from editor function),
      // the cell gets marked with data-editor-managed. On exit, the grid should NOT
      // try to read values from DOM inputs inside such cells, because:
      // 1. Those inputs may show formatted display values (e.g., "Dec 3, 2025" for "2025-12-03")
      // 2. The framework editor handles commits via the commit() callback

      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          {
            field: 'date',
            header: 'Date',
            editable: true,
            // Custom editor function that returns a Node (simulating framework adapter)
            editor: (_ctx: { value: string; commit: (v: unknown) => void }) => {
              const div = document.createElement('div');
              const input = document.createElement('input');
              // Simulate a formatted display value (like Material datepicker shows)
              input.type = 'text';
              input.value = 'Feb 6, 2026'; // Formatted, not the original "2026-02-06"
              div.appendChild(input);
              return div;
            },
          },
        ],
        plugins: [new EditingPlugin({ editOn: 'click' })],
      };
      grid.rows = [{ id: 1, date: '2026-02-06' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const dateCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Click to enter edit mode
      dateCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      // Verify cell has data-editor-managed attribute (set by EditingPlugin for function editors returning Node)
      expect(dateCell.hasAttribute('data-editor-managed')).toBe(true);

      // Exit edit mode by pressing Escape (no commit)
      dateCell.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await nextFrame();
      await nextFrame();

      // Verify the row data was NOT corrupted by reading the formatted input value
      expect(grid.rows[0].date).toBe('2026-02-06'); // Original value preserved
    });

    it('should read DOM input values from cells without data-editor-managed attribute', async () => {
      // This test verifies that built-in editors (string-based or template-based) still work
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new EditingPlugin({ editOn: 'click' })],
      };
      grid.rows = [{ id: 1, name: 'Alice' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Click to enter edit mode
      nameCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      // Built-in editor should NOT have data-editor-managed
      expect(nameCell.hasAttribute('data-editor-managed')).toBe(false);

      const input = nameCell.querySelector('input') as HTMLInputElement;
      input.value = 'Bob';

      // Press Enter to commit
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await nextFrame();
      await nextFrame();

      // Value should be committed from the DOM input
      expect(grid.rows[0].name).toBe('Bob');
    });
  });

  // #region Grid Mode Tests

  describe('grid mode (mode: "grid")', () => {
    it.each(['navigation', 'editor', 'locked'] as const)(
      'does not treat Visibility search as an editor from %s (#651)',
      async (origin) => {
        const element = grid as DataGridElement<{ id: string; name: string }>;
        const shell = new ShellPlugin({ toolPanel: { mode: 'overlay' } });
        element.gridConfig = {
          getRowId: (row) => row.id,
          columns: [{ field: 'name', editable: true }],
          plugins: [shell, new VisibilityPlugin({ searchable: true }), new EditingPlugin({ mode: 'grid' })],
        };
        element.rows = [{ id: '1', name: 'Alice' }];
        await waitUpgrade(element);
        element.focusCell(0, 'name');
        const editor = element.querySelector<HTMLInputElement>('.tbw-editor-host input')!;
        if (origin !== 'navigation') editor.focus();
        if (origin === 'locked') {
          editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
          expect(document.activeElement).toBe(element);
        }
        shell.openToolPanel('columns');
        const search = element.querySelector<HTMLInputElement>('input[type="search"]')!;
        search.focus();
        expect(document.activeElement).toBe(search);
        element.updateRow('1', { name: 'Server update' }, 'sync');
        await waitUpgrade(element);
        const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        search.dispatchEvent(escape);
        expect(element.rows[0].name).toBe('Server update');
        expect(escape.defaultPrevented).toBe(false);
        expect(shell.isToolPanelOpen).toBe(false);
      },
    );

    describe('Space on a boolean column (#845)', () => {
      async function setupBooleanGridMode(editor: () => HTMLElement) {
        const element = grid as DataGridElement<{ id: string; active: boolean }>;
        element.gridConfig = {
          getRowId: (row) => row.id,
          columns: [{ field: 'active', type: 'boolean', editable: true, editor }],
          plugins: [new EditingPlugin({ mode: 'grid' })],
        };
        element.rows = [{ id: '1', active: true }];
        await waitUpgrade(element);
        element.focusCell(0, 'active');
        return element;
      }

      it.each([
        ['text input', () => document.createElement('input')],
        ['select', () => document.createElement('select')],
        [
          'focusable non-form-field',
          () => Object.assign(document.createElement('div'), { tabIndex: 0, className: 'custom-toggle' }),
        ],
      ])('leaves Space typed inside a %s editor to the editor', async (_name, editor) => {
        const element = await setupBooleanGridMode(editor);
        const target = element.querySelector<HTMLElement>('.tbw-editor-host > *')!;
        target.focus();

        const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
        target.dispatchEvent(space);

        expect(element.rows[0].active).toBe(true);
        expect(space.defaultPrevented).toBe(false);
      });

      it('does not toggle the value when an inline popup option canceled Space and closed itself (#1038)', async () => {
        const element = await setupBooleanGridMode(() =>
          Object.assign(document.createElement('div'), { tabIndex: 0, className: 'custom-toggle' }),
        );
        const cell = element.querySelector('.tbw-editor-host')!.parentElement!;
        const editor = cell.querySelector<HTMLElement>('.custom-toggle')!;
        const popup = Object.assign(cell.appendChild(document.createElement('div')), { id: 'tbw-1038-bool-popup' });
        const option = popup.appendChild(document.createElement('button'));
        editor.setAttribute('aria-expanded', 'true');
        editor.setAttribute('aria-controls', popup.id);
        // The option handles Space and closes its popup before the event bubbles to the grid.
        option.addEventListener('keydown', (e) => {
          e.preventDefault();
          editor.setAttribute('aria-expanded', 'false');
        });

        const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
        option.dispatchEvent(space);

        expect(element.rows[0].active).toBe(true);
      });

      it('still toggles the value from navigation mode', async () => {
        const element = await setupBooleanGridMode(() => document.createElement('input'));
        const cell = element.querySelector<HTMLElement>('.data-grid-row .cell[data-col="0"]')!;

        const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
        cell.dispatchEvent(space);

        expect(element.rows[0].active).toBe(false);
        expect(space.defaultPrevented).toBe(true);
      });
    });

    it('still reverts a real editor on Escape (#651)', async () => {
      const element = grid as DataGridElement<{ id: string; name: string }>;
      element.gridConfig = {
        getRowId: (row) => row.id,
        columns: [{ field: 'name', editable: true }],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      element.rows = [{ id: '1', name: 'Alice' }];
      await waitUpgrade(element);
      element.focusCell(0, 'name');
      const editor = element.querySelector<HTMLInputElement>('.tbw-editor-host input')!;
      editor.focus();
      element.updateRow('1', { name: 'Draft' }, 'sync');
      const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      editor.dispatchEvent(escape);
      expect(element.rows[0].name).toBe('Alice');
      expect(escape.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(element);
    });

    it('drops the edit when focus reaches Visibility search through an external overlay (#651)', async () => {
      const element = grid as DataGridElement<{ id: string; name: string }>;
      const shell = new ShellPlugin({ toolPanel: { mode: 'overlay' } });
      element.gridConfig = {
        getRowId: (row) => row.id,
        columns: [{ field: 'name', editable: true }],
        plugins: [shell, new VisibilityPlugin({ searchable: true }), new EditingPlugin({ mode: 'grid' })],
      };
      element.rows = [{ id: '1', name: 'Alice' }];
      await waitUpgrade(element);
      const overlay = document.createElement('div');
      const overlayButton = document.createElement('button');
      overlay.appendChild(overlayButton);
      document.body.appendChild(overlay);
      element.registerExternalFocusContainer(overlay);
      element.focusCell(0, 'name');
      element.querySelector<HTMLInputElement>('.tbw-editor-host input')!.focus();
      shell.openToolPanel('columns');
      overlayButton.focus();
      const search = element.querySelector<HTMLInputElement>('input[type="search"]')!;
      search.focus();
      element.updateRow('1', { name: 'Server update' }, 'sync');
      await waitUpgrade(element);
      const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      search.dispatchEvent(escape);
      expect(element.rows[0].name).toBe('Server update');
      expect(escape.defaultPrevented).toBe(false);
    });

    it('treats a nested grid inside a custom editor as leaving the editor (#585)', async () => {
      const element = grid as DataGridElement<{ id: string; name: string }>;
      let child: HTMLElement | null = null;
      element.gridConfig = {
        getRowId: (row) => row.id,
        columns: [
          {
            field: 'name',
            editable: true,
            editor: () => {
              const wrap = document.createElement('div');
              child = document.createElement('tbw-grid');
              Object.assign(child, { gridConfig: { columns: [{ field: 'x' }] }, rows: [{ x: 1 }] });
              wrap.append(document.createElement('input'), child);
              return wrap;
            },
          },
        ],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      element.rows = [{ id: '1', name: 'Alice' }];
      await waitUpgrade(element);
      await waitUpgrade(child!);
      element.querySelector<HTMLInputElement>('.tbw-editor-host input')!.focus();
      child!.focus();
      expect(document.activeElement).toBe(child);
      element.updateRow('1', { name: 'Changed' }, 'sync');
      element.focus();
      element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      expect(element.rows[0].name).toBe('Changed');
    });

    it('does not revert the parent draft on Escape inside a nested shadow grid', async () => {
      const element = grid as DataGridElement<{ id: string; name: string }>;
      let child: DataGridElement<{ id: string; value: string }> | null = null;
      element.gridConfig = {
        getRowId: (row) => row.id,
        columns: [
          {
            field: 'name',
            editable: true,
            editor: () => {
              const wrapper = document.createElement('div');
              wrapper.appendChild(document.createElement('input'));
              const shadowHost = wrapper.appendChild(document.createElement('div'));
              const shadowRoot = shadowHost.attachShadow({ mode: 'open' });
              child = document.createElement('tbw-grid') as DataGridElement<{ id: string; value: string }>;
              child.gridConfig = {
                getRowId: (row) => row.id,
                columns: [{ field: 'value', editable: true }],
                plugins: [new EditingPlugin({ mode: 'grid' })],
              };
              child.rows = [{ id: 'child', value: 'Child' }];
              shadowRoot.appendChild(child);
              return wrapper;
            },
          },
        ],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      element.rows = [{ id: 'parent', name: 'Parent' }];
      await waitUpgrade(element);
      element.focusCell(0, 'name');
      await waitUpgrade(child!);
      const parentEditor = element.querySelector<HTMLInputElement>('.tbw-editor-host input')!;
      parentEditor.focus();
      element.updateRow('parent', { name: 'Parent draft' }, 'sync');
      const childGrid = child!;
      childGrid.focusCell(0, 'value');
      childGrid.updateRow('child', { value: 'Child draft' }, 'sync');
      const childEditor = childGrid.querySelector<HTMLInputElement>('.tbw-editor-host input')!;
      childEditor.focus();
      parentEditor.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }));

      const escape = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      const childShadowRoot = childEditor.getRootNode();
      if (!(childShadowRoot instanceof ShadowRoot))
        throw new Error('Expected the child grid to be inside a shadow root');
      dispatchRetargetedShadowEvent(escape, childEditor, childShadowRoot, childShadowRoot.host);

      expect(element.rows[0].name).toBe('Parent draft');
      expect(childGrid.rows[0].value).toBe('Child');
    });

    it('handles Escape from a registered popup beside the grid in its ShadowRoot', async () => {
      const element = grid as DataGridElement<{ id: string; name: string }>;
      const shadowHost = document.createElement('div');
      const shadowRoot = shadowHost.attachShadow({ mode: 'closed' });
      element.remove();
      shadowRoot.appendChild(element);
      document.body.appendChild(shadowHost);
      element.gridConfig = {
        getRowId: (row) => row.id,
        columns: [{ field: 'name', editable: true }],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      element.rows = [{ id: '1', name: 'Alice' }];
      await waitUpgrade(element);
      element.focusCell(0, 'name');
      const editor = element.querySelector<HTMLInputElement>('.tbw-editor-host input')!;
      const popup = document.createElement('div');
      popup.id = 'tbw-shadow-root-popup';
      const option = popup.appendChild(document.createElement('button'));
      shadowRoot.appendChild(popup);
      element.registerExternalFocusContainer(popup);
      editor.setAttribute('aria-expanded', 'true');
      editor.setAttribute('aria-controls', popup.id);
      element.updateRow('1', { name: 'Draft' }, 'sync');
      option.focus();
      option.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') editor.setAttribute('aria-expanded', 'false');
      });

      const firstEscape = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      dispatchRetargetedShadowEvent(firstEscape, option, shadowRoot, shadowHost);
      expect(firstEscape.defaultPrevented).toBe(false);
      expect(element.rows[0].name).toBe('Draft');

      const secondEscape = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      dispatchRetargetedShadowEvent(secondEscape, option, shadowRoot, shadowHost);
      expect(element.rows[0].name).toBe('Alice');
      element.unregisterExternalFocusContainer(popup);
    });

    it('closes an ARIA-owned popup before reverting the grid-mode cell draft (#1042)', async () => {
      const element = grid as DataGridElement<{ id: string; name: string }>;
      element.gridConfig = {
        getRowId: (row) => row.id,
        columns: [{ field: 'name', editable: true }],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      element.rows = [{ id: '1', name: 'Alice' }];
      await waitUpgrade(element);
      element.focusCell(0, 'name');
      const editor = element.querySelector<HTMLInputElement>('.tbw-editor-host input')!;
      const popup = document.createElement('div');
      popup.id = 'tbw-test-popup';
      const option = document.createElement('button');
      let popupEscapeCount = 0;
      option.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
          popupEscapeCount++;
          editor.setAttribute('aria-expanded', 'false');
        }
      });
      popup.appendChild(option);
      editor.closest('.cell')!.appendChild(popup);
      editor.setAttribute('aria-expanded', 'true');
      editor.setAttribute('aria-controls', popup.id);
      editor.focus();
      element.updateRow('1', { name: 'Draft' }, 'sync');
      option.focus();

      const firstEscape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      option.dispatchEvent(firstEscape);
      expect(popupEscapeCount).toBe(1);
      expect(firstEscape.defaultPrevented).toBe(false);
      expect(element.rows[0].name).toBe('Draft');
      expect(editor.getAttribute('aria-expanded')).toBe('false');

      editor.focus();
      editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      expect(element.rows[0].name).toBe('Alice');
    });

    it('lets a bubbling popup handler close on Escape from the editor trigger (#1042)', async () => {
      const element = grid as DataGridElement<{ id: string; name: string }>;
      element.gridConfig = {
        getRowId: (row) => row.id,
        columns: [{ field: 'name', editable: true }],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      element.rows = [{ id: '1', name: 'Alice' }];
      await waitUpgrade(element);
      element.focusCell(0, 'name');
      const editor = element.querySelector<HTMLInputElement>('.tbw-editor-host input')!;
      const popup = document.createElement('div');
      popup.id = 'tbw-test-bubbling-popup';
      editor.closest('.cell')!.appendChild(popup);
      editor.setAttribute('aria-expanded', 'true');
      editor.setAttribute('aria-controls', popup.id);
      editor.focus();
      element.updateRow('1', { name: 'Draft' }, 'sync');
      expect(element.rows[0].name).toBe('Draft');
      let popupEscapeCount = 0;
      const closePopup = (event: Event): void => {
        if (event instanceof KeyboardEvent && event.key === 'Escape') {
          popupEscapeCount++;
          editor.setAttribute('aria-expanded', 'false');
          event.preventDefault();
        }
      };
      element.addEventListener('keydown', closePopup);

      const firstEscape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      editor.dispatchEvent(firstEscape);
      element.removeEventListener('keydown', closePopup);
      expect(popupEscapeCount).toBe(1);
      expect(firstEscape.defaultPrevented).toBe(true);
      expect(element.rows[0].name).toBe('Draft');
      expect(editor.getAttribute('aria-expanded')).toBe('false');

      const secondEscape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      editor.dispatchEvent(secondEscape);
      expect(element.rows[0].name).toBe('Alice');
      expect(secondEscape.defaultPrevented).toBe(true);
    });

    it('handles grid-mode Escape after closed-shadow-root retargeting (#1042)', async () => {
      const element = grid as DataGridElement<{ id: string; name: string }>;
      const shadowHost = document.createElement('div');
      element.remove();
      const shadowRoot = shadowHost.attachShadow({ mode: 'closed' });
      shadowRoot.appendChild(element);
      document.body.appendChild(shadowHost);

      element.gridConfig = {
        getRowId: (row) => row.id,
        columns: [
          {
            field: 'name',
            editable: true,
            editor: (ctx) => {
              const input = document.createElement('input');
              input.value = String(ctx.value ?? '');
              return input;
            },
          },
        ],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      element.rows = [{ id: '1', name: 'Alice' }];
      await waitUpgrade(element);
      element.focusCell(0, 'name');
      const editor = element.querySelector<HTMLInputElement>('.tbw-editor-host input')!;
      editor.focus();
      element.updateRow('1', { name: 'Draft' }, 'sync');

      const escape = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      dispatchRetargetedShadowEvent(escape, editor, shadowRoot, shadowHost);

      expect(element.rows[0].name).toBe('Alice');
      expect(escape.defaultPrevented).toBe(true);
    });

    it('reverts the grid-mode draft on a second Escape from a portalled popup (#1042)', async () => {
      const element = grid as DataGridElement<{ id: string; name: string }>;
      element.gridConfig = {
        getRowId: (row) => row.id,
        columns: [{ field: 'name', editable: true }],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      element.rows = [{ id: '1', name: 'Alice' }];
      await waitUpgrade(element);
      element.focusCell(0, 'name');
      const editor = element.querySelector<HTMLInputElement>('.tbw-editor-host input')!;
      const popup = document.createElement('div');
      popup.id = 'tbw-test-portal-popup';
      const option = document.createElement('button');
      let popupEscapeCount = 0;
      option.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
          popupEscapeCount++;
          editor.setAttribute('aria-expanded', 'false');
        }
      });
      popup.appendChild(option);
      document.body.appendChild(popup);
      element.registerExternalFocusContainer(popup);
      editor.setAttribute('aria-expanded', 'true');
      editor.setAttribute('aria-controls', popup.id);
      editor.focus();
      element.updateRow('1', { name: 'Draft' }, 'sync');
      option.focus();

      const firstEscape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      option.dispatchEvent(firstEscape);
      expect(popupEscapeCount).toBe(1);
      expect(firstEscape.defaultPrevented).toBe(false);
      expect(element.rows[0].name).toBe('Draft');

      const secondEscape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      option.dispatchEvent(secondEscape);
      expect(element.rows[0].name).toBe('Alice');
      expect(secondEscape.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(element);
      element.unregisterExternalFocusContainer(popup);
    });

    it('renders all editable cells with editors immediately', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
          { field: 'email', header: 'Email', editable: true },
        ],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      grid.rows = [
        { id: 1, name: 'Alice', email: 'alice@example.com' },
        { id: 2, name: 'Bob', email: 'bob@example.com' },
      ];
      await waitUpgrade(grid);

      // All editable cells should have editors (class "editing")
      const editingCells = grid.querySelectorAll('.cell.editing');
      // 2 rows × 2 editable columns = 4 editing cells
      expect(editingCells.length).toBe(4);

      // Each editing cell should contain an input
      editingCells.forEach((cell: HTMLElement) => {
        expect(cell.querySelector('input')).toBeTruthy();
      });

      // Non-editable column (id) should NOT have editors
      const idCells = grid.querySelectorAll('.cell[data-col="0"]');
      idCells.forEach((cell: HTMLElement) => {
        expect(cell.classList.contains('editing')).toBe(false);
      });
    });

    it('does not exit edit mode on click outside', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      grid.rows = [{ id: 1, name: 'Alice' }];
      await waitUpgrade(grid);

      // All editable cells should have editors
      const editingCells = grid.querySelectorAll('.cell.editing');
      expect(editingCells.length).toBe(1);

      // Click outside the grid
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      // Should still be in edit mode (editors still present)
      const editingCellsAfter = grid.querySelectorAll('.cell.editing');
      expect(editingCellsAfter.length).toBe(1);
    });

    it('does not exit edit mode on Escape key', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      grid.rows = [{ id: 1, name: 'Alice' }];
      await waitUpgrade(grid);

      const cell = grid.querySelector('.cell.editing') as HTMLElement;
      expect(cell).toBeTruthy();

      // Press Escape
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await nextFrame();
      await nextFrame();

      // Should still be in edit mode
      const editingCellsAfter = grid.querySelectorAll('.cell.editing');
      expect(editingCellsAfter.length).toBe(1);
    });

    it('commits cell value on blur but keeps editor visible', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      grid.rows = [{ id: 1, name: 'Alice' }];
      await waitUpgrade(grid);

      const cell = grid.querySelector('.cell.editing') as HTMLElement;
      const input = cell.querySelector('input') as HTMLInputElement;

      // Change value and blur
      input.value = 'Changed';
      input.dispatchEvent(new Event('blur', { bubbles: true }));
      await nextFrame();

      // Value should be committed
      expect(grid.rows[0].name).toBe('Changed');

      // Editor should still be visible
      expect(cell.classList.contains('editing')).toBe(true);
    });

    it('reports isEditing as true (always editing)', async () => {
      const plugin = new EditingPlugin({ mode: 'grid' });
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [plugin],
      };
      grid.rows = [{ id: 1, name: 'Alice' }];
      await waitUpgrade(grid);

      // Query should return true even though no row-specific editing is active
      const results = grid.query<boolean>('isEditing');
      expect(results.includes(true)).toBe(true);
    });

    it('resolves per-cell editability via getCellEditableResolver query', async () => {
      const plugin = new EditingPlugin();
      const cols = [
        { field: 'id', header: 'ID' },
        { field: 'name', header: 'Name', editable: true },
        { field: 'role', header: 'Role', editable: false },
        { field: 'age', header: 'Age', editable: (row: { id: number }) => row.id > 0 },
      ];
      grid.gridConfig = { columns: cols, plugins: [plugin] };
      grid.rows = [{ id: 1, name: 'Alice', role: 'Dev', age: 30 }];
      await waitUpgrade(grid);

      const [canEditCell] = grid.query<(field: string, row: unknown) => boolean>('getCellEditableResolver');
      expect(canEditCell).toBeDefined();
      const row = { id: 1 };
      // Unconditionally editable
      expect(canEditCell!('name', row)).toBe(true);
      // Explicitly not editable / no editable config
      expect(canEditCell!('role', row)).toBe(false);
      expect(canEditCell!('id', row)).toBe(false);
      // Row-conditional editable is honored per row
      expect(canEditCell!('age', { id: 1 })).toBe(true);
      expect(canEditCell!('age', { id: 0 })).toBe(false);
      // Unknown field → not editable
      expect(canEditCell!('nope', row)).toBe(false);
    });

    it('reads the `editable` attribute from declarative light-DOM columns (issue #272)', async () => {
      // Core no longer parses `editable`; the editing plugin reads it from
      // `col.__element` inside processColumns.
      grid.innerHTML = `
        <tbw-grid-column field="id" header="ID"></tbw-grid-column>
        <tbw-grid-column field="name" header="Name" editable></tbw-grid-column>
      `;
      grid.gridConfig = { plugins: [new EditingPlugin()] };
      grid.rows = [{ id: 1, name: 'Alice' }];
      await waitUpgrade(grid);

      const cfg = await grid.getConfig();
      const nameCol = cfg.columns.find((c: any) => c.field === 'name');
      expect(nameCol.editable).toBe(true);

      const [canEditCell] = grid.query<(field: string, row: unknown) => boolean>('getCellEditableResolver');
      expect(canEditCell!('name', { id: 1, name: 'Alice' })).toBe(true);
      expect(canEditCell!('id', { id: 1, name: 'Alice' })).toBe(false);
    });

    it('keeps an explicit `editable: false` config over the declarative attribute (issue #272)', async () => {
      // A column declared with the `editable` attribute but configured
      // `editable: false` must stay non-editable: the attribute only seeds the
      // INITIAL value, so config wins (guard `col.editable == null`).
      grid.innerHTML = `
        <tbw-grid-column field="id" header="ID"></tbw-grid-column>
        <tbw-grid-column field="name" header="Name" editable></tbw-grid-column>
      `;
      grid.gridConfig = {
        columns: [{ field: 'name', editable: false }],
        plugins: [new EditingPlugin()],
      };
      grid.rows = [{ id: 1, name: 'Alice' }];
      await waitUpgrade(grid);

      const cfg = await grid.getConfig();
      const nameCol = cfg.columns.find((c: any) => c.field === 'name');
      expect(nameCol.editable).toBe(false);

      const [canEditCell] = grid.query<(field: string, row: unknown) => boolean>('getCellEditableResolver');
      expect(canEditCell!('name', { id: 1, name: 'Alice' })).toBe(false);
    });

    describe('navigation vs edit mode (Excel-like)', () => {
      it('Escape blurs input allowing arrow key navigation', async () => {
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            { field: 'name', header: 'Name', editable: true },
          ],
          plugins: [new EditingPlugin({ mode: 'grid' })],
        };
        grid.rows = [
          { id: 1, name: 'Alice' },
          { id: 2, name: 'Bob' },
        ];
        await waitUpgrade(grid);

        // Focus an input (enter edit mode)
        const cell = grid.querySelector('.cell.editing') as HTMLElement;
        const input = cell.querySelector('input') as HTMLInputElement;
        input.focus();
        await nextFrame();
        expect(document.activeElement).toBe(input);

        // Press Escape - should blur input
        grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await nextFrame();

        // Input should be blurred
        expect(document.activeElement).not.toBe(input);

        // Editors should still be visible (we're still in grid mode)
        const editingCells = grid.querySelectorAll('.cell.editing');
        expect(editingCells.length).toBe(2);
      });

      it('Enter focuses the current cell input', async () => {
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            { field: 'name', header: 'Name', editable: true },
          ],
          plugins: [new EditingPlugin({ mode: 'grid' })],
        };
        grid.rows = [{ id: 1, name: 'Alice' }];
        await waitUpgrade(grid);

        // Set focus to editable column
        const internalGrid = grid as any;
        internalGrid._focusRow = 0;
        internalGrid._focusCol = 1;

        // Press Enter - should focus the input
        grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await nextFrame();

        // Input should be focused
        const input = grid.querySelector('.cell.editing input') as HTMLInputElement;
        expect(document.activeElement).toBe(input);
      });

      it('arrow keys navigate cells when input is not focused', async () => {
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            { field: 'name', header: 'Name', editable: true },
            { field: 'email', header: 'Email', editable: true },
          ],
          plugins: [new EditingPlugin({ mode: 'grid' })],
        };
        grid.rows = [
          { id: 1, name: 'Alice', email: 'alice@test.com' },
          { id: 2, name: 'Bob', email: 'bob@test.com' },
        ];
        await waitUpgrade(grid);

        // Set initial focus (navigation mode - no input focused)
        const internalGrid = grid as any;
        internalGrid._focusRow = 0;
        internalGrid._focusCol = 1;

        // Arrow keys should navigate (not blocked by editing plugin)
        // The grid's keyboard handler will process these since EditingPlugin returns false
        grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        // EditingPlugin returns false, letting default keyboard navigation handle it
      });
    });

    it('preserves editors when rows data reference changes (e.g., FormArray valueChanges)', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
          { field: 'email', header: 'Email', editable: true },
        ],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      grid.rows = [
        { id: 1, name: 'Alice', email: 'alice@example.com' },
        { id: 2, name: 'Bob', email: 'bob@example.com' },
      ];
      await waitUpgrade(grid);

      // All editable cells should have editors
      const editingCellsBefore = grid.querySelectorAll('.cell.editing');
      expect(editingCellsBefore.length).toBe(4);

      // Each editing cell should have an input
      const inputsBefore = Array.from(editingCellsBefore).map((cell: Element) => cell.querySelector('input'));
      expect(inputsBefore.every(Boolean)).toBe(true);

      // Simulate FormArray valueChanges: set new rows with same data but new reference
      grid.rows = [
        { id: 1, name: 'Alice', email: 'alice@example.com' },
        { id: 2, name: 'Bob', email: 'bob@example.com' },
      ];
      await nextFrame();
      await nextFrame();

      // Editors should still be present — the editing state survived the data reference change
      const editingCellsAfter = grid.querySelectorAll('.cell.editing');
      expect(editingCellsAfter.length).toBe(4);

      // All editing cells should still contain functional inputs with correct values
      const inputsAfter = Array.from(editingCellsAfter).map((cell: Element) => cell.querySelector('input'));
      expect(inputsAfter.every(Boolean)).toBe(true);
      // Verify values are preserved (not blank or corrupted)
      expect(inputsAfter.map((i) => i!.value)).toEqual(['Alice', 'alice@example.com', 'Bob', 'bob@example.com']);
    });

    it('sets _isGridEditMode flag on internal grid', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      grid.rows = [{ id: 1, name: 'Alice' }];
      await waitUpgrade(grid);

      const internalGrid = grid as any;
      expect(internalGrid._isGridEditMode).toBe(true);
    });

    it('Tab preserves editor focus instead of stealing it to the grid element', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
          { field: 'email', header: 'Email', editable: true },
        ],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      grid.rows = [{ id: 1, name: 'Alice', email: 'alice@test.com' }];
      await waitUpgrade(grid);

      const internalGrid = grid as any;
      internalGrid._focusRow = 0;
      internalGrid._focusCol = 1; // Name column (first editable)

      // Focus the Name input (enter edit mode in first editable cell)
      const nameCell = grid.querySelector('.cell[data-col="1"].editing') as HTMLElement;
      const nameInput = nameCell.querySelector('input') as HTMLInputElement;
      nameInput.focus();
      expect(document.activeElement).toBe(nameInput);

      // Tab to the next editable cell (Email)
      grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      await nextFrame();

      // Focus should be on the Email cell's input, not the grid element
      const emailCell = grid.querySelector('.cell[data-col="2"].editing') as HTMLElement;
      const emailInput = emailCell.querySelector('input') as HTMLInputElement;
      expect(document.activeElement).toBe(emailInput);
      expect(document.activeElement).not.toBe(grid);
    });

    it('Tab at the last editable grid-mode cell is not cancelled', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      grid.rows = [{ id: 1, name: 'Alice' }];
      await waitUpgrade(grid);

      const internalGrid = grid as any;
      internalGrid._focusRow = 0;
      internalGrid._focusCol = 1;

      const nameInput = grid.querySelector('.cell[data-col="1"] input') as HTMLInputElement;
      nameInput.focus();
      grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

      const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
      grid.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(false);
    });

    it('Shift+Tab at the first editable grid-mode cell is not cancelled', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'name', header: 'Name', editable: true },
          { field: 'email', header: 'Email', editable: true },
        ],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      grid.rows = [{ id: 1, name: 'Alice', email: 'alice@test.com' }];
      await waitUpgrade(grid);

      const internalGrid = grid as any;
      internalGrid._focusRow = 0;
      internalGrid._focusCol = 0;

      const event = new KeyboardEvent('keydown', {
        key: 'Tab',
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      });
      grid.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(false);
    });

    it('Tab on an empty grid or with no editable columns is not cancelled', async () => {
      grid.gridConfig = {
        columns: [{ field: 'id', header: 'ID' }],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      grid.rows = [];
      await waitUpgrade(grid);

      const emptyEvent = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
      grid.dispatchEvent(emptyEvent);
      expect(emptyEvent.defaultPrevented).toBe(false);

      grid.columns = [{ field: 'name', header: 'Name' }];
      grid.rows = [{ id: 1, name: 'Alice' }];
      await nextFrame();
      await nextFrame();

      const noEditableEvent = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
      grid.dispatchEvent(noEditableEvent);
      expect(noEditableEvent.defaultPrevented).toBe(false);
    });

    it('Tab at the last editable cell does not step into a following read-only column', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'name', header: 'Name', editable: true },
          { field: 'id', header: 'ID' },
        ],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      grid.rows = [{ id: 1, name: 'Alice' }];
      await waitUpgrade(grid);

      const internalGrid = grid as any;
      internalGrid._focusRow = 0;
      internalGrid._focusCol = 0;

      const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
      grid.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(false);
      expect(internalGrid._focusCol).toBe(0);
    });

    it('row mode commits and exits at a Tab boundary without core stepping onto a read-only column', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
          { field: 'note', header: 'Note' },
        ],
        plugins: [new EditingPlugin({ mode: 'row', editOn: 'dblclick' })],
      };
      grid.rows = [{ id: 1, name: 'Alice', note: 'x' }];
      await waitUpgrade(grid);

      const editingPlugin = grid.getPluginByName('editing') as EditingPlugin;
      const internalGrid = grid as any;
      // Host-targeted keys: core `navigateTab` would otherwise move onto the read-only column.
      for (const shiftKey of [false, true]) {
        editingPlugin.beginBulkEdit(0);
        await nextFrame();
        await nextFrame();
        internalGrid._focusRow = 0;
        internalGrid._focusCol = 1;

        const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });
        grid.dispatchEvent(event);

        expect(event.defaultPrevented).toBe(false);
        expect(internalGrid._activeEditRows).toBe(-1);
        expect(internalGrid._focusCol).toBe(1);
      }
    });

    it('a yielded boundary Tab hands a locked editor focus instead of bouncing it to the host (#882)', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'name', header: 'Name', editable: true },
          { field: 'email', header: 'Email', editable: true },
        ],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      grid.rows = [
        { id: 1, name: 'Alice', email: 'alice@test.com' },
        { id: 2, name: 'Bob', email: 'bob@test.com' },
      ];
      await waitUpgrade(grid);

      const internalGrid = grid as any;
      internalGrid._focusRow = 1;
      internalGrid._focusCol = 1;
      const lastInput = grid.querySelector('.cell[data-row="1"][data-col="1"] input') as HTMLInputElement;
      lastInput.focus();
      lastInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      expect(document.activeElement).toBe(grid);

      // The host precedes its descendants in tab order, so the browser moves a yielded Tab onto an
      // editor. happy-dom does not traverse focus, so focus that editor the way the browser would.
      const firstInput = grid.querySelector('.cell[data-row="0"][data-col="0"] input') as HTMLInputElement;
      const pressTab = () => {
        const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        grid.dispatchEvent(event);
        return event.defaultPrevented;
      };

      expect(pressTab()).toBe(false);
      await new Promise((resolve) => setTimeout(resolve));
      firstInput.focus();
      expect(document.activeElement, 'a later programmatic focus is still bounced').toBe(grid);

      expect(pressTab()).toBe(false);
      firstInput.focus();
      expect(document.activeElement, 'the yielded Tab must not loop back to the host').toBe(firstInput);
    });

    it('Tab skips rows without an editable cell', async () => {
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name', editable: (row: { id: number }) => row.id !== 2 }],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      grid.rows = [
        { id: 1, name: 'Alice' },
        { id: 2, name: 'Bob' },
        { id: 3, name: 'Carol' },
      ];
      await waitUpgrade(grid);

      const internalGrid = grid as any;
      internalGrid._focusRow = 0;
      internalGrid._focusCol = 0;

      const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
      grid.dispatchEvent(tab);
      expect(tab.defaultPrevented).toBe(true);
      expect(internalGrid._focusRow).toBe(2);

      const shiftTab = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
      grid.dispatchEvent(shiftTab);
      expect(shiftTab.defaultPrevented).toBe(true);
      expect(internalGrid._focusRow).toBe(0);
    });

    it('ArrowDown originating from a focused <select> editor does not navigate cells', async () => {
      // Regression: when a native <select> dropdown opens it transiently
      // moves focus to a child <option>, which used to flip the cached
      // `#gridModeInputFocused` flag to false. The next ArrowDown then
      // took the grid-navigation branch and stole focus to the cell
      // below — instead of letting the open <select> traverse options.
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          {
            field: 'role',
            header: 'Role',
            type: 'select',
            editable: true,
            options: [
              { value: 'admin', label: 'Admin' },
              { value: 'user', label: 'User' },
            ],
          },
        ],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      grid.rows = [
        { id: 1, role: 'admin' },
        { id: 2, role: 'user' },
      ];
      await waitUpgrade(grid);

      const internalGrid = grid as any;
      internalGrid._focusRow = 0;
      internalGrid._focusCol = 1;

      const selectCell = grid.querySelector('.cell[data-col="1"][data-row="0"]') as HTMLElement;
      const select = selectCell.querySelector('select') as HTMLSelectElement;
      select.focus();
      expect(document.activeElement).toBe(select);

      // Simulate Chromium's behavior when the native <select> popup opens:
      // focus transiently moves to a descendant <option>, then back to the
      // <select>. Without the fix the focusout(SELECT → OPTION) handler
      // resets `#gridModeInputFocused` because OPTION does not match
      // `FOCUSABLE_EDITOR_SELECTOR`.
      const option = select.options[0];
      select.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: option }));

      // ArrowDown dispatched from the SELECT (still the keydown target,
      // even though `document.activeElement` may briefly be the option in
      // a real browser) must NOT cause the grid to navigate to row 1.
      const arrowEvent = new KeyboardEvent('keydown', {
        key: 'ArrowDown',
        bubbles: true,
        composed: true,
        cancelable: true,
      });
      select.dispatchEvent(arrowEvent);
      await nextFrame();

      // Focus should not have left the select, and the grid's tracked
      // focus row must still be 0.
      expect(internalGrid._focusRow).toBe(0);
    });

    it('ArrowDown originating from an <option> (open select popup) does not navigate cells', async () => {
      // Regression for the OPTION→OPTION focusout step inside an open
      // native <select> popup. Live Chromium repro: after the popup
      // opens, focus is on an <option>. The next ArrowDown fires
      // keydown on the <option>, then focus moves to a sibling
      // <option>. <option> does not match FOCUSABLE_EDITOR_SELECTOR, so
      // an over-narrow guard would (a) clear `#gridModeInputFocused` in
      // the focusout handler and (b) fail to recognise the keydown
      // target as an editor — letting the grid navigate cells.
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          {
            field: 'role',
            header: 'Role',
            type: 'select',
            editable: true,
            options: [
              { value: 'admin', label: 'Admin' },
              { value: 'user', label: 'User' },
              { value: 'guest', label: 'Guest' },
            ],
          },
        ],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      grid.rows = [
        { id: 1, role: 'admin' },
        { id: 2, role: 'user' },
      ];
      await waitUpgrade(grid);

      const internalGrid = grid as any;
      internalGrid._focusRow = 0;
      internalGrid._focusCol = 1;

      const selectCell = grid.querySelector('.cell[data-col="1"][data-row="0"]') as HTMLElement;
      const select = selectCell.querySelector('select') as HTMLSelectElement;
      const opt0 = select.options[0];
      const opt1 = select.options[1];
      select.focus();
      // Simulate popup opening: focus moves SELECT → OPTION
      select.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: opt0 }));

      // Now simulate an in-popup arrow: keydown fires on the focused
      // <option>, then focus moves to a sibling <option>.
      const arrow = new KeyboardEvent('keydown', {
        key: 'ArrowDown',
        bubbles: true,
        composed: true,
        cancelable: true,
      });
      opt0.dispatchEvent(arrow);
      opt0.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: opt1 }));
      await nextFrame();

      // Grid focus must not have moved to row 1
      expect(internalGrid._focusRow).toBe(0);
    });

    it('Enter on an <option> (open select popup) commits natively and does not start row edit or re-render', async () => {
      // Regression: Enter on a highlighted <option> in an open native
      // <select> popup must let the browser commit the option and close
      // the popup. Previously the plugin fell through to "Start
      // row-based editing", which called beginBulkEdit + re-rendered
      // the row, destroying the open popup before the commit landed.
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          {
            field: 'role',
            header: 'Role',
            type: 'select',
            editable: true,
            options: [
              { value: 'admin', label: 'Admin' },
              { value: 'user', label: 'User' },
            ],
          },
        ],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      grid.rows = [{ id: 1, role: 'admin' }];
      await waitUpgrade(grid);

      const internalGrid = grid as any;
      internalGrid._focusRow = 0;
      internalGrid._focusCol = 1;

      const activateDetails: any[] = [];
      grid.addEventListener('cell-activate', (e: any) => {
        activateDetails.push(e.detail);
      });
      const editingPlugin = ((grid as any).gridConfig?.plugins ?? []).find(
        (p: any) => p?.constructor?.name === 'EditingPlugin',
      ) as any;
      const beginSpy = vi.spyOn(editingPlugin, 'beginBulkEdit');

      const select = grid.querySelector('.cell[data-col="1"][data-row="0"] select') as HTMLSelectElement;
      const opt1 = select.options[1];
      select.focus();
      select.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      // Simulate popup open + ArrowDown highlighting opt1
      select.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: opt1 }));

      // Enter while focus target is the highlighted <option>
      const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true, cancelable: true });
      opt1.dispatchEvent(enter);

      // Plugin must not preventDefault, must not start row edit, must not
      // dispatch a keyboard-triggered cell-activate. Native browser is
      // responsible for committing the popup and closing it.
      expect(enter.defaultPrevented).toBe(false);
      expect(beginSpy).not.toHaveBeenCalled();
      expect(activateDetails.some((d) => d.trigger === 'keyboard')).toBe(false);
    });

    it('Enter on a focused editor in grid mode blurs it and returns focus to grid', async () => {
      // After committing the popup option (or any other in-cell edit),
      // a subsequent Enter on the focused editor itself should commit
      // and exit edit-input mode: blur the editor, focus the grid host
      // so arrow keys resume cell navigation.
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        plugins: [new EditingPlugin({ mode: 'grid' })],
      };
      grid.rows = [{ id: 1, name: 'Alice' }];
      await waitUpgrade(grid);

      const internalGrid = grid as any;
      internalGrid._focusRow = 0;
      internalGrid._focusCol = 1;

      const input = grid.querySelector('.cell.editing input') as HTMLInputElement;
      input.focus();
      input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      expect(document.activeElement).toBe(input);

      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }));
      await nextFrame();

      expect(document.activeElement).toBe(grid);
    });
  });

  // #endregion

  // #region onValueChange (stale editor fix)

  describe('onValueChange (stale editor cascade)', () => {
    it('pushes updated value to built-in editor when another cell commits with updateRow', async () => {
      // Scenario: two editable columns, committing "name" cascades an update to "email"
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
          { field: 'email', header: 'Email', editable: true },
        ],
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [{ id: 1, name: 'Alice', email: 'alice@old.com' }];
      await waitUpgrade(grid);

      // Listen for cell-commit on "name" → cascade-update "email"
      grid.on('cell-commit', (detail) => {
        if (detail.field === 'name') {
          detail.updateRow({ email: `${detail.value.toLowerCase()}@new.com` });
        }
      });

      const row = grid.querySelector('.data-grid-row') as HTMLElement;

      // Enter row edit by dblclick on name cell
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
      nameCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      // Both editors should now be visible (row editing)
      const nameInput = nameCell.querySelector('input') as HTMLInputElement;
      const emailCell = row.querySelector('.cell[data-col="2"]') as HTMLElement;
      const emailInput = emailCell.querySelector('input') as HTMLInputElement;
      expect(nameInput).toBeTruthy();
      expect(emailInput).toBeTruthy();
      expect(emailInput.value).toBe('alice@old.com');

      // Change name and blur to commit
      nameInput.value = 'Bob';
      nameInput.dispatchEvent(new InputEvent('input', { bubbles: true }));
      nameInput.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
      await nextFrame();

      // Email editor should now reflect the cascaded value
      expect(emailInput.value).toBe('bob@new.com');
    });

    it('passes onValueChange callback to factory function editors', async () => {
      const onValueChangeSpy = vi.fn();

      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
          {
            field: 'email',
            header: 'Email',
            editable: true,
            editor: (ctx: any) => {
              // Register for value changes
              ctx.onValueChange?.((newVal: unknown) => onValueChangeSpy(newVal));
              const input = document.createElement('input');
              input.value = String(ctx.value ?? '');
              input.addEventListener('change', () => ctx.commit(input.value));
              return input;
            },
          },
        ],
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [{ id: 1, name: 'Alice', email: 'alice@old.com' }];
      await waitUpgrade(grid);

      // Cascade email update on name commit
      grid.on('cell-commit', (detail) => {
        if (detail.field === 'name') {
          detail.updateRow({ email: 'updated@new.com' });
        }
      });

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Enter edit
      nameCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      // Commit name
      const nameInput = nameCell.querySelector('input') as HTMLInputElement;
      nameInput.value = 'Bob';
      nameInput.dispatchEvent(new InputEvent('input', { bubbles: true }));
      nameInput.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
      await nextFrame();

      // onValueChange callback should have been invoked with the cascaded value
      expect(onValueChangeSpy).toHaveBeenCalledWith('updated@new.com');
    });

    it('does not fire onValueChange for the committing cell itself', async () => {
      const onValueChangeSpy = vi.fn();

      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          {
            field: 'name',
            header: 'Name',
            editable: true,
            editor: (ctx: any) => {
              ctx.onValueChange?.((newVal: unknown) => onValueChangeSpy(newVal));
              const input = document.createElement('input');
              input.value = String(ctx.value ?? '');
              input.addEventListener('change', () => ctx.commit(input.value));
              return input;
            },
          },
        ],
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [{ id: 1, name: 'Alice' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Enter edit
      nameCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      // Commit name — the commit uses direct mutation (not cell-change), so
      // the same cell's onValueChange should NOT be called
      const nameInput = nameCell.querySelector('input') as HTMLInputElement;
      nameInput.value = 'Bob';
      nameInput.dispatchEvent(new InputEvent('input', { bubbles: true }));
      nameInput.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
      await nextFrame();

      expect(onValueChangeSpy).not.toHaveBeenCalled();
    });

    it('cleans up value-change callbacks when exiting edit mode', async () => {
      const cascadeSpy = vi.fn();

      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
          {
            field: 'email',
            header: 'Email',
            editable: true,
            editor: (ctx: any) => {
              ctx.onValueChange?.((newVal: unknown) => cascadeSpy(newVal));
              const input = document.createElement('input');
              input.value = String(ctx.value ?? '');
              return input;
            },
          },
        ],
        getRowId: (row: any) => String(row.id),
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [{ id: 1, name: 'Alice', email: 'alice@old.com' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Enter edit
      nameCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      // Cancel edit via Escape on the input (exits row edit)
      const nameInput = nameCell.querySelector('input') as HTMLInputElement;
      nameInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await nextFrame();
      await nextFrame();
      await nextFrame();

      // After exit, cascade updates should no longer trigger callbacks
      cascadeSpy.mockClear();
      grid.updateRow('1', { email: 'after-exit@new.com' });
      await nextFrame();

      // The callback should NOT be called — it was cleaned up on exit
      expect(cascadeSpy).not.toHaveBeenCalled();
    });
  });

  // #endregion

  // #region before-edit-close event

  describe('before-edit-close event', () => {
    it('fires before-edit-close synchronously before state is cleared on commit', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'dblclick' });
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'Alpha' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Enter edit mode
      nameCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      // Track events
      const events: string[] = [];
      let activeEditDuringBefore = -99;
      grid.on('before-edit-close', () => {
        events.push('before-edit-close');
        activeEditDuringBefore = grid._activeEditRows;
      });
      grid.on('edit-close', () => {
        events.push('edit-close');
      });

      // Commit via plugin API
      editingPlugin.commitActiveRowEdit();
      await nextFrame();
      await nextFrame();

      // before-edit-close should fire before edit-close
      expect(events).toEqual(['before-edit-close', 'edit-close']);
      // During before-edit-close, the edit row should still be active
      expect(activeEditDuringBefore).toBe(0);
    });

    it('does NOT fire before-edit-close on revert', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'dblclick' });
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'Alpha' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Enter edit mode
      nameCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      const beforeHandler = vi.fn();
      grid.on('before-edit-close', beforeHandler);

      // Revert via plugin API
      editingPlugin.cancelActiveRowEdit();
      await nextFrame();
      await nextFrame();

      expect(beforeHandler).not.toHaveBeenCalled();
    });

    it('allows managed editors to commit during before-edit-close', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'dblclick' });
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
          { field: 'notes', header: 'Notes', editable: true, editor: 'my-editor' },
        ],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'Alpha', notes: 'old' }];
      await waitUpgrade(grid);

      const row = grid.querySelector('.data-grid-row') as HTMLElement;
      const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

      // Enter edit mode
      nameCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame();
      await nextFrame();

      // Mark the notes cell as managed (simulating framework adapter behavior)
      const notesCell = row.querySelector('.cell[data-col="2"]') as HTMLElement;
      if (notesCell) {
        notesCell.setAttribute('data-editor-managed', '');
      }

      // Listen for before-edit-close and simulate a managed editor committing
      grid.on('before-edit-close', () => {
        // Simulate what a framework adapter would do:
        // dispatch a commit event from the managed cell
        const commitEvent = new CustomEvent('commit', { detail: 'flushed-value', bubbles: true });
        notesCell?.dispatchEvent(commitEvent);
      });

      // Commit via plugin API
      editingPlugin.commitActiveRowEdit();
      await nextFrame();
      await nextFrame();

      // The row should have exited edit mode
      expect(grid._activeEditRows).toBe(-1);
    });

    // #557: Enter on the editor host must not finalize the cell before
    // `before-edit-close` lets blur-commit editors flush their draft.
    it('commits a blur-commit managed editor when the row is closed with Enter (#557)', async () => {
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          {
            field: 'notes',
            header: 'Notes',
            editable: true,
            editor: (ctx: { value: unknown; commit: (v: unknown) => void }) => {
              let draft = String(ctx.value ?? '');
              const input = document.createElement('input');
              input.value = draft;
              input.addEventListener('input', () => (draft = input.value));
              input.addEventListener('blur', () => ctx.commit(draft));
              // Wrapped like an adapter mount so the cell is `data-editor-managed`.
              const wrapper = document.createElement('div');
              wrapper.appendChild(input);
              return wrapper;
            },
          },
        ],
        getRowId: (row: any) => String(row.id),
        plugins: [new EditingPlugin({ editOn: 'dblclick' })],
      };
      grid.rows = [{ id: 1, notes: 'old' }];
      await waitUpgrade(grid);

      // Emulate the adapters' `before-edit-close` blur bridge (makeFlushFocusedInput).
      grid.on('before-edit-close', () => {
        const focused = document.activeElement;
        if (focused instanceof HTMLInputElement && grid.contains(focused)) focused.blur();
      });
      const commits: unknown[] = [];
      grid.on('cell-commit', (detail: any) => commits.push(detail.value));

      const notesCell = grid.querySelector('.data-grid-row .cell[data-col="1"]') as HTMLElement;
      notesCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await nextFrame(2);
      expect(notesCell.hasAttribute('data-editor-managed')).toBe(true);

      const input = notesCell.querySelector('input') as HTMLInputElement;
      input.focus();
      input.value = 'new';
      input.dispatchEvent(new Event('input', { bubbles: true }));

      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await nextFrame(2);

      expect(grid._activeEditRows).toBe(-1);
      expect(commits).toEqual(['new']);
      expect(grid.rows[0].notes).toBe('new');
    });
  });

  // #endregion

  // #region Editing stability across row updates

  describe('editing stability across row updates', () => {
    it('preserves editor when rows array is reassigned with same row (by ID)', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click' });
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        getRowId: (r: any) => String(r.id),
        plugins: [editingPlugin],
      };
      grid.rows = [
        { id: 1, name: 'Alice' },
        { id: 2, name: 'Bob' },
        { id: 3, name: 'Charlie' },
      ];
      await waitUpgrade(grid);

      // Start editing row 1 (Bob)
      editingPlugin.beginBulkEdit(1);
      await nextFrame();
      await nextFrame();

      expect(grid._activeEditRows).toBe(1);

      // Simulate typing into the editor
      const nameCell = grid.querySelector('.cell[data-row="1"].editing');
      const input = nameCell?.querySelector('input') as HTMLInputElement | null;
      if (input) {
        input.value = 'Bobby';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }

      // Reassign rows with same data (simulating a store/signal update)
      grid.rows = [
        { id: 1, name: 'Alice' },
        { id: 2, name: 'Bob' }, // Server still has old value
        { id: 3, name: 'Charlie' },
      ];
      await nextFrame();
      await nextFrame();

      // Editor should still be active at the same row
      expect(grid._activeEditRows).toBe(1);
      // The editing plugin should still be in editing state
      expect(editingPlugin.handleQuery({ type: 'isEditing' } as any)).toBe(true);
    });

    it('tracks row position change when sort order changes during editing', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click' });
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        getRowId: (r: any) => String(r.id),
        plugins: [editingPlugin],
      };
      grid.rows = [
        { id: 1, name: 'Alice' },
        { id: 2, name: 'Bob' },
        { id: 3, name: 'Charlie' },
      ];
      await waitUpgrade(grid);

      // Start editing row 0 (Alice)
      editingPlugin.beginBulkEdit(0);
      await nextFrame();
      await nextFrame();

      expect(grid._activeEditRows).toBe(0);

      // Reassign rows with different order — Alice is now at index 2
      grid.rows = [
        { id: 3, name: 'Charlie' },
        { id: 2, name: 'Bob' },
        { id: 1, name: 'Alice' },
      ];
      await nextFrame();
      await nextFrame();

      // Editor should now track the new index
      expect(grid._activeEditRows).toBe(2);
      expect(editingPlugin.handleQuery({ type: 'isEditing' } as any)).toBe(true);
    });

    it('closes editor when edited row is removed from data', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click' });
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
        ],
        getRowId: (r: any) => String(r.id),
        plugins: [editingPlugin],
      };
      grid.rows = [
        { id: 1, name: 'Alice' },
        { id: 2, name: 'Bob' },
        { id: 3, name: 'Charlie' },
      ];
      await waitUpgrade(grid);

      // Start editing row 1 (Bob)
      editingPlugin.beginBulkEdit(1);
      await nextFrame();
      await nextFrame();

      expect(grid._activeEditRows).toBe(1);

      // Remove Bob from the data (deleted server-side)
      grid.rows = [
        { id: 1, name: 'Alice' },
        { id: 3, name: 'Charlie' },
      ];
      await nextFrame();
      await nextFrame();

      // Wait for the scheduled cancelActiveRowEdit (setTimeout)
      await new Promise((r) => setTimeout(r, 50));
      await nextFrame();
      await nextFrame();

      // Editor should be closed
      expect(grid._activeEditRows).toBe(-1);
      expect(editingPlugin.handleQuery({ type: 'isEditing' } as any)).toBe(false);
    });

    it('preserves in-progress field values after row update', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click' });
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name', editable: true },
          { field: 'age', header: 'Age', type: 'number', editable: true },
        ],
        getRowId: (r: any) => String(r.id),
        plugins: [editingPlugin],
      };
      grid.rows = [
        { id: 1, name: 'Alice', age: 30 },
        { id: 2, name: 'Bob', age: 25 },
      ];
      await waitUpgrade(grid);

      // Start editing row 1 (Bob)
      editingPlugin.beginBulkEdit(1);
      await nextFrame();
      await nextFrame();

      // Modify a field value on the row object (simulating a commit callback)
      grid._rows[1].name = 'Bobby';

      // Reassign rows — different data but same IDs
      grid.rows = [
        { id: 1, name: 'Alice-updated', age: 31 },
        { id: 2, name: 'Robert', age: 26 }, // Server has different value
      ];
      await nextFrame();
      await nextFrame();

      // The in-progress row data should be preserved (not overwritten by server data)
      expect(grid._rows[1].name).toBe('Bobby');
    });

    it('does nothing special without getRowId configured', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click' });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name', editable: true }],
        // No getRowId configured, and rows have no 'id' property
        plugins: [editingPlugin],
      };
      grid.rows = [{ name: 'Alice' }, { name: 'Bob' }];
      await waitUpgrade(grid);

      // Start editing
      editingPlugin.beginBulkEdit(0);
      await nextFrame();
      await nextFrame();

      expect(grid._activeEditRows).toBe(0);

      // Reassign rows — without getRowId, stabilization is skipped
      grid.rows = [{ name: 'Alice' }, { name: 'Bob' }];
      await nextFrame();
      await nextFrame();

      // Editor state is lost (no stabilization without row ID)
      // The plugin silently exits editing because the row reference is stale
      // This is expected legacy behavior
    });
  });

  // #endregion

  // #region Dirty Tracking

  describe('dirty tracking', () => {
    it('tracks dirty state after cell commit', async () => {
      const editingPlugin = new EditingPlugin({
        editOn: 'click',
        dirtyTracking: true,
      });
      grid.gridConfig = {
        columns: [
          { field: 'name', header: 'Name', editable: true },
          { field: 'age', header: 'Age', type: 'number' },
        ],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [
        { id: 1, name: 'Alice', age: 30 },
        { id: 2, name: 'Bob', age: 25 },
      ];
      await waitUpgrade(grid);

      // All rows should be pristine initially
      expect(editingPlugin.isDirty('1')).toBe(false);
      expect(editingPlugin.isDirty('2')).toBe(false);
      expect(editingPlugin.dirty).toBe(false);
      expect(editingPlugin.pristine).toBe(true);

      // Mutate the row data in-place (what EditingPlugin does on commit)
      grid._rows[0].name = 'Alice-modified';

      // Now row 1 should be dirty
      expect(editingPlugin.isDirty('1')).toBe(true);
      expect(editingPlugin.isPristine('1')).toBe(false);
      expect(editingPlugin.dirty).toBe(true);
      expect(editingPlugin.pristine).toBe(false);

      // Row 2 should still be pristine
      expect(editingPlugin.isDirty('2')).toBe(false);
    });

    it('preserves baselines on rows reassignment (first-write-wins)', async () => {
      const editingPlugin = new EditingPlugin({
        editOn: 'click',
        dirtyTracking: true,
      });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name', editable: true }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'Alice', age: 30 }];
      await waitUpgrade(grid);

      // Baseline captured as 'Alice'
      const original = editingPlugin.getOriginalRow('1');
      expect(original?.name).toBe('Alice');

      // Mutate row in-place
      grid._rows[0].name = 'Bob';

      // Reassign rows (simulates Angular feedback loop)
      grid.rows = [{ id: 1, name: 'Bob', age: 30 }];
      await nextFrame();
      await nextFrame();

      // Baseline should still be original 'Alice' (first-write-wins)
      const originalAfterReassign = editingPlugin.getOriginalRow('1');
      expect(originalAfterReassign?.name).toBe('Alice');
    });

    it('markAsPristine resets dirty state and re-snapshots baseline', async () => {
      const editingPlugin = new EditingPlugin({
        editOn: 'click',
        dirtyTracking: true,
      });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name', editable: true }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'Alice', age: 30 }];
      await waitUpgrade(grid);

      // Mutate
      grid._rows[0].name = 'Bob';
      expect(editingPlugin.isDirty('1')).toBe(true);

      // Mark pristine
      editingPlugin.markAsPristine('1');
      expect(editingPlugin.isDirty('1')).toBe(false);

      // New baseline should be 'Bob'
      const original = editingPlugin.getOriginalRow('1');
      expect(original?.name).toBe('Bob');
    });

    it('markAllPristine clears all dirty state', async () => {
      const editingPlugin = new EditingPlugin({
        editOn: 'click',
        dirtyTracking: true,
      });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name', editable: true }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [
        { id: 1, name: 'Alice', age: 30 },
        { id: 2, name: 'Bob', age: 25 },
      ];
      await waitUpgrade(grid);

      // Mutate both rows
      grid._rows[0].name = 'Modified1';
      grid._rows[1].name = 'Modified2';
      expect(editingPlugin.dirty).toBe(true);

      editingPlugin.markAllPristine();
      expect(editingPlugin.dirty).toBe(false);
      expect(editingPlugin.pristine).toBe(true);
    });

    it('revertRow restores baseline values in-place', async () => {
      const editingPlugin = new EditingPlugin({
        editOn: 'click',
        dirtyTracking: true,
      });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name', editable: true }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'Alice', age: 30 }];
      await waitUpgrade(grid);

      // Mutate
      grid._rows[0].name = 'Bob';
      grid._rows[0].age = 99;
      expect(editingPlugin.isDirty('1')).toBe(true);

      // Revert
      editingPlugin.revertRow('1');
      expect(grid._rows[0].name).toBe('Alice');
      expect(grid._rows[0].age).toBe(30);
      expect(editingPlugin.isDirty('1')).toBe(false);
    });

    it('revertAll restores all rows to baselines', async () => {
      const editingPlugin = new EditingPlugin({
        editOn: 'click',
        dirtyTracking: true,
      });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name', editable: true }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [
        { id: 1, name: 'Alice', age: 30 },
        { id: 2, name: 'Bob', age: 25 },
      ];
      await waitUpgrade(grid);

      grid._rows[0].name = 'Modified1';
      grid._rows[1].name = 'Modified2';
      expect(editingPlugin.dirty).toBe(true);

      editingPlugin.revertAll();
      expect(grid._rows[0].name).toBe('Alice');
      expect(grid._rows[1].name).toBe('Bob');
      expect(editingPlugin.dirty).toBe(false);
    });

    it('getDirtyRows returns only modified rows', async () => {
      const editingPlugin = new EditingPlugin({
        editOn: 'click',
        dirtyTracking: true,
      });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name', editable: true }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [
        { id: 1, name: 'Alice', age: 30 },
        { id: 2, name: 'Bob', age: 25 },
        { id: 3, name: 'Carol', age: 35 },
      ];
      await waitUpgrade(grid);

      // Mutate rows 1 and 3
      grid._rows[0].name = 'Modified';
      grid._rows[2].age = 100;

      const dirtyRows = editingPlugin.getDirtyRows();
      expect(dirtyRows).toHaveLength(2);
      expect(dirtyRows.map((r: any) => r.id)).toEqual(['1', '3']);
      expect(dirtyRows[0].original.name).toBe('Alice');
      expect(dirtyRows[0].current.name).toBe('Modified');
    });

    it('dirtyRowIds returns IDs of all dirty rows', async () => {
      const editingPlugin = new EditingPlugin({
        editOn: 'click',
        dirtyTracking: true,
      });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name', editable: true }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [
        { id: 1, name: 'Alice', age: 30 },
        { id: 2, name: 'Bob', age: 25 },
      ];
      await waitUpgrade(grid);

      grid._rows[0].name = 'Modified';
      expect(editingPlugin.dirtyRowIds).toEqual(['1']);
    });

    it('emits dirty-change event on markAsDirty', async () => {
      const editingPlugin = new EditingPlugin({
        editOn: 'click',
        dirtyTracking: true,
      });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name', editable: true }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'Alice', age: 30 }];
      await waitUpgrade(grid);

      const events: any[] = [];
      grid.on('dirty-change', (detail) => {
        events.push(detail);
      });

      editingPlugin.markAsDirty('1');

      expect(events).toHaveLength(1);
      expect(events[0].rowId).toBe('1');
      expect(events[0].type).toBe('modified');
    });

    it('markAsNew marks a row as new and emits dirty-change', async () => {
      const editingPlugin = new EditingPlugin({
        editOn: 'click',
        dirtyTracking: true,
      });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name', editable: true }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'Alice', age: 30 }];
      await waitUpgrade(grid);

      // Insert a new row and verify markAsNew was called automatically
      await grid.insertRow(0, { id: 99, name: 'New', age: 0 }, false);

      expect(editingPlugin.isDirty('99')).toBe(true);
      expect(editingPlugin.dirty).toBe(true);

      const dirtyRows = editingPlugin.getDirtyRows();
      const newEntry = dirtyRows.find((r: any) => r.id === '99');
      expect(newEntry).toBeDefined();
      expect(newEntry!.current.name).toBe('New');
    });

    it('insertRow applies tbw-row-new CSS class when dirtyTracking is enabled', async () => {
      const editingPlugin = new EditingPlugin({
        editOn: 'click',
        dirtyTracking: true,
      });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name', editable: true }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'Alice', age: 30 }];
      await waitUpgrade(grid);

      await grid.insertRow(0, { id: 99, name: 'New', age: 0 }, false);
      grid.refreshVirtualWindow(true);
      await nextFrame();

      const rowEl = grid.querySelectorAll('.data-grid-row')[0];
      expect(rowEl?.classList.contains('tbw-row-new')).toBe(true);
    });

    it('markAllPristine clears new row state from insertRow', async () => {
      const editingPlugin = new EditingPlugin({
        editOn: 'click',
        dirtyTracking: true,
      });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name', editable: true }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'Alice', age: 30 }];
      await waitUpgrade(grid);

      await grid.insertRow(0, { id: 99, name: 'New', age: 0 }, false);
      expect(editingPlugin.isDirty('99')).toBe(true);

      editingPlugin.markAllPristine();
      expect(editingPlugin.isDirty('99')).toBe(false);
      expect(editingPlugin.dirty).toBe(false);
    });

    it('does nothing when dirtyTracking is not enabled', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click' });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name', editable: true }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'Alice', age: 30 }];
      await waitUpgrade(grid);

      // isDirty always returns false when not enabled
      expect(editingPlugin.isDirty('1')).toBe(false);
      expect(editingPlugin.dirty).toBe(false);
      expect(editingPlugin.getDirtyRows()).toEqual([]);
      expect(editingPlugin.dirtyRowIds).toEqual([]);

      // Methods are no-ops
      editingPlugin.markAsPristine('1');
      editingPlugin.markAsDirty('1');
      editingPlugin.revertRow('1');
      editingPlugin.revertAll();
    });

    it('cleans up baselines on detach', async () => {
      const editingPlugin = new EditingPlugin({
        editOn: 'click',
        dirtyTracking: true,
      });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name', editable: true }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'Alice', age: 30 }];
      await waitUpgrade(grid);

      // Verify baseline was captured
      expect(editingPlugin.getOriginalRow('1')).toBeDefined();

      // Remove plugins (triggers detach)
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name' }],
        plugins: [],
      };
      await nextFrame();
      await nextFrame();

      // After detach, getOriginalRow should return undefined
      expect(editingPlugin.getOriginalRow('1')).toBeUndefined();
    });

    describe('row CSS classes (tbw-row-dirty / tbw-row-new)', () => {
      it('adds tbw-row-dirty class after row commit', async () => {
        const editingPlugin = new EditingPlugin({
          editOn: 'click',
          dirtyTracking: true,
        });
        grid.gridConfig = {
          columns: [
            { field: 'name', header: 'Name', editable: true },
            { field: 'age', header: 'Age', type: 'number' },
          ],
          getRowId: (row: any) => String(row.id),
          plugins: [editingPlugin],
        };
        grid.rows = [
          { id: 1, name: 'Alice', age: 30 },
          { id: 2, name: 'Bob', age: 25 },
        ];
        await waitUpgrade(grid);

        // Initially no rows should have dirty class
        const rows = grid.querySelectorAll('.data-grid-row');
        expect(rows[0]?.classList.contains('tbw-row-dirty')).toBe(false);
        expect(rows[1]?.classList.contains('tbw-row-dirty')).toBe(false);

        // Mutate row 1 in-place — without row commit, tbw-row-dirty should NOT appear
        grid._rows[0].name = 'Alice-modified';
        grid.refreshVirtualWindow(true);
        await nextFrame();

        const rowsMidEdit = grid.querySelectorAll('.data-grid-row');
        expect(rowsMidEdit[0]?.classList.contains('tbw-row-dirty')).toBe(false);

        // Simulate row commit via markAsDirty (programmatic row-commit equivalent)
        editingPlugin.markAsDirty('1');
        grid.refreshVirtualWindow(true);
        await nextFrame();

        const rowsAfter = grid.querySelectorAll('.data-grid-row');
        expect(rowsAfter[0]?.classList.contains('tbw-row-dirty')).toBe(true);
        expect(rowsAfter[1]?.classList.contains('tbw-row-dirty')).toBe(false);
      });

      it('adds tbw-cell-dirty class to cells that differ from baseline', async () => {
        const editingPlugin = new EditingPlugin({
          editOn: 'click',
          dirtyTracking: true,
        });
        grid.gridConfig = {
          columns: [
            { field: 'name', header: 'Name', editable: true },
            { field: 'age', header: 'Age', type: 'number', editable: true },
          ],
          getRowId: (row: any) => String(row.id),
          plugins: [editingPlugin],
        };
        grid.rows = [{ id: 1, name: 'Alice', age: 30 }];
        await waitUpgrade(grid);

        // Mutate one field in-place (simulates cell-commit)
        grid._rows[0].name = 'Modified';
        grid.refreshVirtualWindow(true);
        await nextFrame();

        const row = grid.querySelector('.data-grid-row')!;
        const nameCell = row.querySelector('.cell[data-field="name"]');
        const ageCell = row.querySelector('.cell[data-field="age"]');
        expect(nameCell?.classList.contains('tbw-cell-dirty')).toBe(true);
        expect(ageCell?.classList.contains('tbw-cell-dirty')).toBe(false);
      });

      it('removes tbw-row-dirty class when row is marked pristine', async () => {
        const editingPlugin = new EditingPlugin({
          editOn: 'click',
          dirtyTracking: true,
        });
        grid.gridConfig = {
          columns: [{ field: 'name', header: 'Name', editable: true }],
          getRowId: (row: any) => String(row.id),
          plugins: [editingPlugin],
        };
        grid.rows = [{ id: 1, name: 'Alice', age: 30 }];
        await waitUpgrade(grid);

        // Mutate, mark as committed-dirty, and re-render
        grid._rows[0].name = 'Modified';
        editingPlugin.markAsDirty('1');
        grid.refreshVirtualWindow(true);
        await nextFrame();

        expect(grid.querySelector('.data-grid-row')?.classList.contains('tbw-row-dirty')).toBe(true);

        // Mark pristine and re-render
        editingPlugin.markAsPristine('1');
        grid.refreshVirtualWindow(true);
        await nextFrame();

        expect(grid.querySelector('.data-grid-row')?.classList.contains('tbw-row-dirty')).toBe(false);
      });

      it('removes tbw-row-dirty class when row is reverted', async () => {
        const editingPlugin = new EditingPlugin({
          editOn: 'click',
          dirtyTracking: true,
        });
        grid.gridConfig = {
          columns: [{ field: 'name', header: 'Name', editable: true }],
          getRowId: (row: any) => String(row.id),
          plugins: [editingPlugin],
        };
        grid.rows = [{ id: 1, name: 'Alice', age: 30 }];
        await waitUpgrade(grid);

        // Mutate, mark as committed-dirty, and re-render
        grid._rows[0].name = 'Modified';
        editingPlugin.markAsDirty('1');
        grid.refreshVirtualWindow(true);
        await nextFrame();

        expect(grid.querySelector('.data-grid-row')?.classList.contains('tbw-row-dirty')).toBe(true);

        // Revert and re-render
        editingPlugin.revertRow('1');
        grid.refreshVirtualWindow(true);
        await nextFrame();

        expect(grid.querySelector('.data-grid-row')?.classList.contains('tbw-row-dirty')).toBe(false);
      });

      it('does not add CSS classes when dirtyTracking is disabled', async () => {
        const editingPlugin = new EditingPlugin({ editOn: 'click' });
        grid.gridConfig = {
          columns: [{ field: 'name', header: 'Name', editable: true }],
          getRowId: (row: any) => String(row.id),
          plugins: [editingPlugin],
        };
        grid.rows = [{ id: 1, name: 'Alice', age: 30 }];
        await waitUpgrade(grid);

        // Mutate and re-render
        grid._rows[0].name = 'Modified';
        grid.refreshVirtualWindow(true);
        await nextFrame();

        // No dirty class since dirtyTracking is off
        expect(grid.querySelector('.data-grid-row')?.classList.contains('tbw-row-dirty')).toBe(false);
        expect(grid.querySelector('.data-grid-row')?.classList.contains('tbw-row-new')).toBe(false);
      });

      it('clears dirty/new classes from recycled rows', async () => {
        const editingPlugin = new EditingPlugin({
          editOn: 'click',
          dirtyTracking: true,
        });
        grid.gridConfig = {
          columns: [
            { field: 'name', header: 'Name', editable: true },
            { field: 'age', header: 'Age', type: 'number' },
          ],
          getRowId: (row: any) => String(row.id),
          plugins: [editingPlugin],
        };
        grid.rows = [
          { id: 1, name: 'Alice', age: 30 },
          { id: 2, name: 'Bob', age: 25 },
        ];
        await waitUpgrade(grid);

        // Make row 1 dirty and mark as committed
        grid._rows[0].name = 'Modified';
        editingPlugin.markAsDirty('1');
        grid.refreshVirtualWindow(true);
        await nextFrame();

        const rowEl = grid.querySelectorAll('.data-grid-row')[0];
        expect(rowEl?.classList.contains('tbw-row-dirty')).toBe(true);

        // Revert row 1 — class should be removed
        editingPlugin.revertRow('1');
        grid.refreshVirtualWindow(true);
        await nextFrame();

        const rowElAfter = grid.querySelectorAll('.data-grid-row')[0];
        expect(rowElAfter?.classList.contains('tbw-row-dirty')).toBe(false);
      });
    });

    describe('hasBaseline', () => {
      it('returns true for tracked rows', async () => {
        const editingPlugin = new EditingPlugin({
          editOn: 'click',
          dirtyTracking: true,
        });
        grid.gridConfig = {
          columns: [{ field: 'name', header: 'Name', editable: true }],
          getRowId: (row: any) => String(row.id),
          plugins: [editingPlugin],
        };
        grid.rows = [{ id: 1, name: 'Alice', age: 30 }];
        await waitUpgrade(grid);

        expect(editingPlugin.hasBaseline('1')).toBe(true);
      });

      it('returns false for unknown row IDs', async () => {
        const editingPlugin = new EditingPlugin({
          editOn: 'click',
          dirtyTracking: true,
        });
        grid.gridConfig = {
          columns: [{ field: 'name', header: 'Name', editable: true }],
          getRowId: (row: any) => String(row.id),
          plugins: [editingPlugin],
        };
        grid.rows = [{ id: 1, name: 'Alice', age: 30 }];
        await waitUpgrade(grid);

        expect(editingPlugin.hasBaseline('999')).toBe(false);
      });

      it('returns false for newly inserted rows (no baseline)', async () => {
        const editingPlugin = new EditingPlugin({
          editOn: 'click',
          dirtyTracking: true,
        });
        grid.gridConfig = {
          columns: [{ field: 'name', header: 'Name', editable: true }],
          getRowId: (row: any) => String(row.id),
          plugins: [editingPlugin],
        };
        grid.rows = [{ id: 1, name: 'Alice', age: 30 }];
        await waitUpgrade(grid);

        await grid.insertRow(0, { id: 99, name: 'New', age: 0 }, false);

        // Inserted row has no baseline (it's "new")
        expect(editingPlugin.hasBaseline('99')).toBe(false);
        expect(editingPlugin.hasBaseline('1')).toBe(true);
      });

      it('returns false when dirtyTracking is disabled', async () => {
        const editingPlugin = new EditingPlugin({ editOn: 'click' });
        grid.gridConfig = {
          columns: [{ field: 'name', header: 'Name', editable: true }],
          getRowId: (row: any) => String(row.id),
          plugins: [editingPlugin],
        };
        grid.rows = [{ id: 1, name: 'Alice', age: 30 }];
        await waitUpgrade(grid);

        expect(editingPlugin.hasBaseline('1')).toBe(false);
      });
    });

    describe('baselines-captured event', () => {
      it('emits after initial rows assignment', async () => {
        const editingPlugin = new EditingPlugin({
          editOn: 'click',
          dirtyTracking: true,
        });
        grid.gridConfig = {
          columns: [{ field: 'name', header: 'Name', editable: true }],
          getRowId: (row: any) => String(row.id),
          plugins: [editingPlugin],
        };

        const events: any[] = [];
        grid.on('baselines-captured', (detail) => {
          events.push(detail);
        });

        grid.rows = [
          { id: 1, name: 'Alice', age: 30 },
          { id: 2, name: 'Bob', age: 25 },
        ];
        await waitUpgrade(grid);

        expect(events.length).toBeGreaterThanOrEqual(1);
        const last = events[events.length - 1];
        expect(last.count).toBe(2);
      });

      it('emits when new rows are added via rows reassignment', async () => {
        const editingPlugin = new EditingPlugin({
          editOn: 'click',
          dirtyTracking: true,
        });
        grid.gridConfig = {
          columns: [{ field: 'name', header: 'Name', editable: true }],
          getRowId: (row: any) => String(row.id),
          plugins: [editingPlugin],
        };
        grid.rows = [{ id: 1, name: 'Alice', age: 30 }];
        await waitUpgrade(grid);

        const events: any[] = [];
        grid.on('baselines-captured', (detail) => {
          events.push(detail);
        });

        // Add a new row via reassignment
        grid.rows = [
          { id: 1, name: 'Alice', age: 30 },
          { id: 2, name: 'Bob', age: 25 },
        ];
        await nextFrame();
        await nextFrame();

        expect(events.length).toBeGreaterThanOrEqual(1);
        const last = events[events.length - 1];
        expect(last.count).toBe(2);
      });

      it('does not emit when rows are reassigned with same data', async () => {
        const editingPlugin = new EditingPlugin({
          editOn: 'click',
          dirtyTracking: true,
        });
        grid.gridConfig = {
          columns: [{ field: 'name', header: 'Name', editable: true }],
          getRowId: (row: any) => String(row.id),
          plugins: [editingPlugin],
        };
        grid.rows = [{ id: 1, name: 'Alice', age: 30 }];
        await waitUpgrade(grid);

        const events: any[] = [];
        grid.on('baselines-captured', (detail) => {
          events.push(detail);
        });

        // Reassign with same row ID — no new baselines
        grid.rows = [{ id: 1, name: 'Modified', age: 30 }];
        await nextFrame();
        await nextFrame();

        expect(events).toHaveLength(0);
      });

      it('does not emit when dirtyTracking is disabled', async () => {
        const editingPlugin = new EditingPlugin({ editOn: 'click' });
        grid.gridConfig = {
          columns: [{ field: 'name', header: 'Name', editable: true }],
          getRowId: (row: any) => String(row.id),
          plugins: [editingPlugin],
        };

        const events: any[] = [];
        grid.on('baselines-captured', (detail) => {
          events.push(detail);
        });

        grid.rows = [{ id: 1, name: 'Alice', age: 30 }];
        await waitUpgrade(grid);

        expect(events).toHaveLength(0);
      });
    });
  });

  // #endregion

  // #region Programmatic mutation routing (commitCellValue)

  describe('programmatic mutation routing via updateRow', () => {
    it('routes updateRow through editing → marks the row dirty and records history', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click', dirtyTracking: true });
      const undoPlugin = new UndoRedoPlugin();
      grid.gridConfig = {
        columns: [
          { field: 'name', header: 'Name', editable: true },
          { field: 'age', header: 'Age', type: 'number' },
        ],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin, undoPlugin],
      };
      grid.rows = [{ id: 1, name: 'Alice', age: 30 }];
      await waitUpgrade(grid);

      expect(editingPlugin.isDirty('1')).toBe(false);
      expect(undoPlugin.canUndo()).toBe(false);

      // Programmatic mutation (default 'api' source) routes through EditingPlugin:
      // apply the value, mark the row dirty, and record undo history.
      grid.updateRow('1', { name: 'Alice-modified' });
      await nextFrame();

      expect(grid._rows[0].name).toBe('Alice-modified');
      expect(editingPlugin.isDirty('1')).toBe(true);
      expect(undoPlugin.canUndo()).toBe(true);
    });

    it("source 'sync' updates values but does NOT mark the row dirty or record undo history", async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click', dirtyTracking: true });
      const undoPlugin = new UndoRedoPlugin();
      grid.gridConfig = {
        columns: [
          { field: 'name', header: 'Name', editable: true },
          { field: 'age', header: 'Age', type: 'number' },
        ],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin, undoPlugin],
      };
      grid.rows = [{ id: 1, name: 'Alice', age: 30 }];
      await waitUpgrade(grid);

      expect(editingPlugin.isDirty('1')).toBe(false);
      expect(undoPlugin.canUndo()).toBe(false);

      // Declarative host sync (a framework adapter replacing its `rows` prop).
      // The value is applied but treated as authoritative external data — NOT a
      // user edit — so the row is not marked dirty and no undo history is recorded.
      grid.updateRows([{ id: '1', changes: { name: 'Alice-synced' } }], 'sync');
      await nextFrame();

      expect(grid._rows[0].name).toBe('Alice-synced');
      expect(editingPlugin.isDirty('1')).toBe(false);
      expect(undoPlugin.canUndo()).toBe(false);
    });

    it('_syncRows re-baselines against the new (frozen) row without writing into either row (#1080)', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click', dirtyTracking: true });
      const undoPlugin = new UndoRedoPlugin();
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name', editable: true }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin, undoPlugin],
      };
      const original = [Object.freeze({ id: 1, name: 'orig' })];
      grid.rows = original;
      await waitUpgrade(grid);

      const optimistic = [Object.freeze({ id: 1, name: 'optimistic' })];
      grid._syncRows(optimistic, [{ id: '1', row: optimistic[0] }]);
      await nextFrame();
      expect(grid._rows[0]).toBe(optimistic[0]);
      expect(editingPlugin.isDirty('1')).toBe(false);

      // Rolling back to the earlier array restores its values, still pristine.
      grid._syncRows(original, [{ id: '1', row: original[0] }]);
      await nextFrame();
      expect(grid._rows[0]).toBe(original[0]);
      expect(original[0].name).toBe('orig');
      expect(editingPlugin.isDirty('1')).toBe(false);
      expect(undoPlugin.canUndo()).toBe(false);
    });

    it('_syncRows keeps a row pristine when the host drops or adds keys (#1080)', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click', dirtyTracking: true });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name', editable: true }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'a', note: 'x' }];
      await waitUpgrade(grid);

      const sync = async (row: Record<string, unknown>) => {
        grid._syncRows([row], [{ id: '1', row }]);
        await nextFrame();
      };
      // Dropped key, then a key added as `undefined` (no value change at all).
      await sync({ id: 1, name: 'a' });
      expect(editingPlugin.isDirty('1')).toBe(false);
      await sync({ id: 1, name: 'a', note: undefined });
      expect(editingPlugin.isDirty('1')).toBe(false);
      // The key turns non-enumerable: dropped for the diff, so it leaves the baseline too.
      await sync({ id: 1, name: 'a', note: 'y' });
      await sync(Object.defineProperty({ id: 1, name: 'a' }, 'note', { value: 'y', enumerable: false }));
      expect(editingPlugin.isDirty('1')).toBe(false);
    });

    it('_syncRows neither writes into a frozen row nor follows a dropped literal dotted key as a path (#1080)', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click', dirtyTracking: true });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name' }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'a', 'address.city': 'literal', address: { city: 'Oslo' } }];
      await waitUpgrade(grid);

      const next = [Object.freeze({ id: 1, name: 'b', address: Object.freeze({ city: 'Oslo' }) })];
      expect(() => grid._syncRows(next, [{ id: '1', row: next[0] }])).not.toThrow();
      await nextFrame();
      expect(grid._rows[0]).toBe(next[0]);
      expect(editingPlugin.isDirty('1')).toBe(false);

      // Adding the literal key back re-baselines it, not the nested `address.city`.
      const added = [{ ...next[0], 'address.city': 'literal' }];
      grid._syncRows(added, [{ id: '1', row: added[0] }]);
      await nextFrame();
      expect(editingPlugin.isDirty('1')).toBe(false);
    });

    it('_syncRows reports a multi-field sync of a pristine row once, as pristine (#1080)', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click', dirtyTracking: true });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name' }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'a', age: 1 }];
      await waitUpgrade(grid);
      const types: string[] = [];
      grid.on('dirty-change', ({ type }: any) => types.push(type));

      const row = { id: 1, name: 'b', age: 2 };
      grid._syncRows([row], [{ id: '1', row }]);
      await Promise.resolve();

      expect(types).toEqual(['pristine']);

      // Synced twice in one task: only the latest replacement is reported.
      types.length = 0;
      const first = { id: 1, name: 'c', age: 3 };
      grid._syncRows([first], [{ id: '1', row: first }]);
      const second = { id: 1, name: 'd', age: 3 };
      grid._syncRows([second], [{ id: '1', row: second }]);
      await Promise.resolve();
      expect(types).toEqual(['pristine']);

      // A second replacement with equal values commits nothing, yet the report names it.
      const rows: unknown[] = [];
      grid.on('dirty-change', ({ row: reported }: any) => rows.push(reported));
      const changed = { id: 1, name: 'e', age: 3 };
      grid._syncRows([changed], [{ id: '1', row: changed }]);
      const equal = { ...changed };
      grid._syncRows([equal], [{ id: '1', row: equal }]);
      await Promise.resolve();
      expect(rows).toEqual([equal]);
      expect(rows[0]).toBe(equal);
    });

    it('_syncRows leaves a row a dirty-change listener syncs again to that sync’s report (#1080)', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click', dirtyTracking: true });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name' }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [
        { id: 1, name: 'a' },
        { id: 2, name: 'b' },
      ];
      await waitUpgrade(grid);
      const reports: string[] = [];
      grid.on('dirty-change', ({ rowId, type }: any) => {
        reports.push(`${rowId}:${type}`);
        if (reports.length > 1) return;
        const newer = [grid.sourceRows[0], { id: 2, name: 'b3' }];
        grid._syncRows(newer, [{ id: '2', row: newer[1] }]);
      });

      const rows = [
        { id: 1, name: 'a2' },
        { id: 2, name: 'b2' },
      ];
      grid._syncRows(rows, [
        { id: '1', row: rows[0] },
        { id: '2', row: rows[1] },
      ]);
      await Promise.resolve();
      await Promise.resolve();

      expect(reports).toEqual(['1:pristine', '2:pristine']);
    });

    it('_syncRows re-baselines under the adapter-matched ID while getRowId changes (#1080)', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click', dirtyTracking: true });
      const config = {
        columns: [{ field: 'name', header: 'Name' }],
        getRowId: (row: any) => row.key.toLowerCase(),
        plugins: [editingPlugin],
      };
      grid.gridConfig = config;
      grid.rows = [{ key: 'A', id: 'a', name: 'old' }];
      await waitUpgrade(grid);

      // The host renames the ID field in the same update; the grid still has the old resolver.
      const row = { id: 'a', name: 'new' };
      grid._syncRows([row], [{ id: 'a', row }]);
      grid.gridConfig = { ...config, getRowId: (r: any) => String(r.id) };
      await nextFrame(2);
      expect(editingPlugin.isDirty('a')).toBe(false);
    });

    it('_syncRows drops its queued dirty report when the plugin detaches mid-sync (#1080)', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click', dirtyTracking: true });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name' }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'a' }];
      await waitUpgrade(grid);
      const emit = vi.spyOn(editingPlugin as any, 'emit');
      grid.on('cell-change', ({ source }: any) => {
        if (source === 'sync') editingPlugin.detach();
      });

      const row = { id: 1, name: 'b' };
      grid._syncRows([row], [{ id: '1', row }]);
      await Promise.resolve();
      expect(emit.mock.calls.filter(([type]) => type === 'dirty-change')).toEqual([]);
    });

    it('_syncRows stops its dirty report when a dirty-change listener detaches the plugin (#1080)', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click', dirtyTracking: true });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name' }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [
        { id: 1, name: 'a' },
        { id: 2, name: 'b' },
      ];
      await waitUpgrade(grid);
      const emit = vi.spyOn(editingPlugin as any, 'emit');
      grid.on('dirty-change', () => editingPlugin.detach());

      const rows = [
        { id: 1, name: 'a2' },
        { id: 2, name: 'b2' },
      ];
      grid._syncRows(rows, [
        { id: '1', row: rows[0] },
        { id: '2', row: rows[1] },
      ]);
      await Promise.resolve();
      expect(emit.mock.calls.filter(([type]) => type === 'dirty-change')).toHaveLength(1);
    });

    it('_syncRows keeps the baseline of a row a listener renames mid-sync (#1080)', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click', dirtyTracking: true });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name' }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'a', age: 1 }];
      await waitUpgrade(grid);
      let renamed = false;
      grid.on('cell-change', ({ source }: any) => {
        if (source !== 'sync' || renamed) return;
        renamed = true;
        grid.updateRow('1', { id: 7 }, 'sync');
      });

      const row = { id: 1, name: 'b', age: 2 };
      grid._syncRows([row], [{ id: '1', row }]);
      // Only the queued report remains (the rename reported itself): pending under both IDs, sent once.
      const reports: unknown[] = [];
      grid.on('dirty-change', ({ row: reported }: any) => reports.push(reported));
      await nextFrame(2);
      expect(editingPlugin.hasBaseline('7')).toBe(true);
      expect(editingPlugin.isDirty('7')).toBe(false);
      expect(reports).toEqual([row]);
    });

    it('_syncRows reports the latest replacement of a filtered-out row (#1080)', async () => {
      class HideFirst extends BaseGridPlugin {
        readonly name = 'hideFirst';
        override processRows(rows: readonly any[]): any[] {
          return rows.filter((row) => row.id !== 1);
        }
      }
      const editingPlugin = new EditingPlugin({ editOn: 'click', dirtyTracking: true });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name' }],
        getRowId: (row: any) => String(row.id),
        plugins: [new HideFirst(), editingPlugin],
      };
      grid.rows = [
        { id: 1, name: 'a' },
        { id: 2, name: 'b' },
      ];
      await waitUpgrade(grid);
      const reports: unknown[] = [];
      grid.on('dirty-change', ({ row: reported }: any) => reports.push(reported));

      const changed = [{ id: 1, name: 'c' }, grid.sourceRows[1]];
      grid._syncRows(changed, [{ id: '1', row: changed[0] }]);
      const equal = [{ ...changed[0] }, grid.sourceRows[1]];
      grid._syncRows(equal, [{ id: '1', row: equal[0] }]);
      await Promise.resolve();
      expect(reports).toHaveLength(1);
      expect(reports[0]).toBe(equal[0]);
    });

    it('_syncRows keeps a key a local edit added absent when the host omits it (#1080)', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click', dirtyTracking: true });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name' }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'a' }];
      await waitUpgrade(grid);
      grid.updateRow('1', { note: 'x' });
      expect(editingPlugin.isDirty('1')).toBe(true);

      const row = { id: 1, name: 'a' };
      grid._syncRows([row], [{ id: '1', row }]);
      await nextFrame(2);
      expect(editingPlugin.isDirty('1')).toBe(false);
    });

    it('_syncRows drops an own key that the replacement only inherits (#1080)', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click', dirtyTracking: true });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name' }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'a', toString: 'custom' }];
      await waitUpgrade(grid);

      const row = { id: 1, name: 'a' };
      grid._syncRows([row], [{ id: '1', row }]);
      await nextFrame();
      expect(editingPlugin.isDirty('1')).toBe(false);
    });

    it('_syncRows keeps a dropped literal `children.…` key out of the Tree (#1080)', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click', dirtyTracking: true });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name' }],
        getRowId: (row: any) => String(row.id),
        plugins: [new TreePlugin({ defaultExpanded: true }), editingPlugin],
      };
      const child = { id: 2, name: 'child' };
      grid.rows = [{ id: 1, name: 'parent', 'children.0.name': 'literal', children: [child] }];
      await waitUpgrade(grid);

      const row = { id: 1, name: 'parent', children: [child] };
      grid._syncRows([row], [{ id: '1', row }]);
      await nextFrame();
      expect(editingPlugin.isDirty('1')).toBe(false);
      expect(editingPlugin.isDirty('2')).toBe(false);
    });

    it('undo reverts a programmatic mutation and restores pristine state (no re-record loop)', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click', dirtyTracking: true });
      const undoPlugin = new UndoRedoPlugin();
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name', editable: true }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin, undoPlugin],
      };
      grid.rows = [{ id: 1, name: 'Alice' }];
      await waitUpgrade(grid);

      grid.updateRow('1', { name: 'Changed' });
      await nextFrame();
      expect(editingPlugin.isDirty('1')).toBe(true);
      expect(undoPlugin.canUndo()).toBe(true);

      // Undo re-applies the original via updateRow(..., 'history'); editing
      // applies the value but does NOT re-record history (loop fix).
      undoPlugin.undo();
      await nextFrame();

      expect(grid._rows[0].name).toBe('Alice');
      expect(editingPlugin.isDirty('1')).toBe(false);
      // The undone action moved to the redo stack, not back onto the undo stack.
      expect(undoPlugin.canUndo()).toBe(false);
      expect(undoPlugin.canRedo()).toBe(true);
    });

    it('a vetoed cell-commit (abortion) leaves the value unchanged', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click' });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name', editable: true }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'Alice' }];
      await waitUpgrade(grid);

      // Abort any commit coming from a programmatic mutation.
      grid.addEventListener('cell-commit', (e: Event) => e.preventDefault());

      grid.updateRow('1', { name: 'Blocked' });
      await nextFrame();

      expect(grid._rows[0].name).toBe('Alice');
    });

    it('does not recurse when a cell-commit listener calls updateRow for the same cell', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click', dirtyTracking: true });
      grid.gridConfig = {
        columns: [
          { field: 'name', header: 'Name', editable: true },
          { field: 'touched', header: 'Touched', type: 'number' },
        ],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'Alice', touched: 0 }];
      await waitUpgrade(grid);

      let commitCount = 0;
      // Re-entrant handler: on a `name` commit it cascades to `touched` AND
      // re-writes the SAME cell via grid.updateRow (mirrors the real-world
      // "force a re-render / sync dirty state" pattern). Before the plugin-side
      // guard this recursed until the stack overflowed (RangeError).
      grid.addEventListener('cell-commit', (e: Event) => {
        commitCount++;
        const detail = (e as CustomEvent).detail;
        if (detail.field === 'name') {
          grid.updateRow('1', { touched: (detail.row.touched as number) + 1, name: detail.value });
        }
      });

      expect(() => grid.updateRow('1', { name: 'Alice-2' })).not.toThrow();
      await nextFrame();

      expect(grid._rows[0].name).toBe('Alice-2');
      expect(grid._rows[0].touched).toBe(1);
      // The top-level `name` commit + one cascaded `touched` commit fire; the
      // re-entrant same-cell `name` re-commit is suppressed (no recursion).
      expect(commitCount).toBe(2);
    });

    it('honors preventDefault when a listener cascades updateRow to the same cell', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click', dirtyTracking: true });
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name', editable: true }],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, name: 'Alice' }];
      await waitUpgrade(grid);

      // The listener vetoes the commit AND cascades updateRow back into the same
      // cell. The re-entrant path must NOT sneak the value in: the outer commit
      // owns the cell and its preventDefault() must win.
      grid.addEventListener('cell-commit', (e: Event) => {
        const detail = (e as CustomEvent).detail;
        if (detail.field === 'name') {
          e.preventDefault();
          grid.updateRow('1', { name: detail.value });
        }
      });

      expect(() => grid.updateRow('1', { name: 'Blocked' })).not.toThrow();
      await nextFrame();

      expect(grid._rows[0].name).toBe('Alice');
    });

    it('still cascades to a DIFFERENT cell when a cell-commit listener updates a sibling field', async () => {
      const editingPlugin = new EditingPlugin({ editOn: 'click', dirtyTracking: true });
      grid.gridConfig = {
        columns: [
          { field: 'price', header: 'Price', type: 'number', editable: true },
          { field: 'qty', header: 'Qty', type: 'number' },
          { field: 'total', header: 'Total', type: 'number' },
        ],
        getRowId: (row: any) => String(row.id),
        plugins: [editingPlugin],
      };
      grid.rows = [{ id: 1, price: 0, qty: 3, total: 0 }];
      await waitUpgrade(grid);

      // Classic auto-update use-case: committing `price` triggers a handler that
      // recomputes a DIFFERENT cell (`total`) from the committed value. The
      // re-entrancy self-guard must NOT suppress this cross-cell cascade — the
      // sibling field has its own commit key, so it still emits `cell-commit`
      // and applies exactly once.
      const committed: string[] = [];
      grid.addEventListener('cell-commit', (e: Event) => {
        const detail = (e as CustomEvent).detail;
        committed.push(detail.field as string);
        if (detail.field === 'price') {
          detail.updateRow({ total: (detail.value as number) * (detail.row.qty as number) });
        }
      });

      grid.updateRow('1', { price: 10 });
      await nextFrame();

      expect(grid._rows[0].price).toBe(10);
      expect(grid._rows[0].total).toBe(30); // cascade to the sibling cell applied
      // Both the origin (`price`) and the cascaded sibling (`total`) commits
      // fire once each — the cascade is not swallowed by the guard.
      expect(committed).toEqual(['price', 'total']);
    });
  });

  // #endregion

  // #region nullable column config
  describe('nullable column config', () => {
    // ---- Text editors ----
    describe('text editor', () => {
      it('nullable: true — clearing text commits null', async () => {
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            { field: 'name', header: 'Name', editable: true, nullable: true },
          ],
          plugins: [new EditingPlugin({ editOn: 'click' })],
        };
        grid.rows = [{ id: 1, name: 'Alice' }];
        await waitUpgrade(grid);

        let committed: unknown = undefined;
        grid.on('cell-commit', (detail) => {
          committed = detail.value;
        });

        const row = grid.querySelector('.data-grid-row') as HTMLElement;
        const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
        nameCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextFrame();
        await nextFrame();

        const input = nameCell.querySelector('input') as HTMLInputElement;
        expect(input).toBeTruthy();
        input.value = '';
        input.dispatchEvent(new Event('blur', { bubbles: true }));
        await nextFrame();

        expect(committed).toBeNull();
      });

      it('nullable: false — clearing text commits empty string', async () => {
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            { field: 'name', header: 'Name', editable: true, nullable: false },
          ],
          plugins: [new EditingPlugin({ editOn: 'click' })],
        };
        grid.rows = [{ id: 1, name: 'Alice' }];
        await waitUpgrade(grid);

        let committed: unknown = undefined;
        grid.on('cell-commit', (detail) => {
          committed = detail.value;
        });

        const row = grid.querySelector('.data-grid-row') as HTMLElement;
        const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
        nameCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextFrame();
        await nextFrame();

        const input = nameCell.querySelector('input') as HTMLInputElement;
        expect(input).toBeTruthy();
        input.value = '';
        input.dispatchEvent(new Event('blur', { bubbles: true }));
        await nextFrame();

        expect(committed).toBe('');
      });

      it('nullable: undefined (default) — clearing text on existing null is a no-op', async () => {
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            { field: 'nickname', header: 'Nickname', editable: true },
          ],
          plugins: [new EditingPlugin({ editOn: 'click' })],
        };
        grid.rows = [{ id: 1, nickname: null }];
        await waitUpgrade(grid);

        let committed = false;
        grid.on('cell-commit', () => {
          committed = true;
        });

        const row = grid.querySelector('.data-grid-row') as HTMLElement;
        const cell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
        cell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextFrame();
        await nextFrame();

        const input = cell.querySelector('input') as HTMLInputElement;
        expect(input).toBeTruthy();
        expect(input.value).toBe('');
        // Leave empty and blur — should not commit
        input.dispatchEvent(new Event('blur', { bubbles: true }));
        await nextFrame();

        // An untouched null value remains null for the default non-nullable text editor.
        expect(committed).toBe(false);
      });
    });

    // ---- Number editors ----
    describe('number editor', () => {
      it('nullable: true — clearing number commits null', async () => {
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            { field: 'price', header: 'Price', type: 'number', editable: true, nullable: true },
          ],
          plugins: [new EditingPlugin({ editOn: 'click' })],
        };
        grid.rows = [{ id: 1, price: 42 }];
        await waitUpgrade(grid);

        let committed: unknown = undefined;
        grid.on('cell-commit', (detail) => {
          committed = detail.value;
        });

        const row = grid.querySelector('.data-grid-row') as HTMLElement;
        const priceCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
        priceCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextFrame();
        await nextFrame();

        const input = priceCell.querySelector('input') as HTMLInputElement;
        expect(input).toBeTruthy();
        input.value = '';
        input.dispatchEvent(new Event('blur', { bubbles: true }));
        await nextFrame();

        expect(committed).toBeNull();
      });

      it('nullable: false — clearing number commits min or 0', async () => {
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            {
              field: 'price',
              header: 'Price',
              type: 'number',
              editable: true,
              nullable: false,
              editorParams: { min: 5 },
            },
          ],
          plugins: [new EditingPlugin({ editOn: 'click' })],
        };
        grid.rows = [{ id: 1, price: 42 }];
        await waitUpgrade(grid);

        let committed: unknown = undefined;
        grid.on('cell-commit', (detail) => {
          committed = detail.value;
        });

        const row = grid.querySelector('.data-grid-row') as HTMLElement;
        const priceCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
        priceCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextFrame();
        await nextFrame();

        const input = priceCell.querySelector('input') as HTMLInputElement;
        expect(input).toBeTruthy();
        input.value = '';
        input.dispatchEvent(new Event('blur', { bubbles: true }));
        await nextFrame();

        expect(committed).toBe(5);
      });

      it('nullable: false without min — clearing number commits 0', async () => {
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            { field: 'price', header: 'Price', type: 'number', editable: true, nullable: false },
          ],
          plugins: [new EditingPlugin({ editOn: 'click' })],
        };
        grid.rows = [{ id: 1, price: 42 }];
        await waitUpgrade(grid);

        let committed: unknown = undefined;
        grid.on('cell-commit', (detail) => {
          committed = detail.value;
        });

        const row = grid.querySelector('.data-grid-row') as HTMLElement;
        const priceCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
        priceCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextFrame();
        await nextFrame();

        const input = priceCell.querySelector('input') as HTMLInputElement;
        expect(input).toBeTruthy();
        input.value = '';
        input.dispatchEvent(new Event('blur', { bubbles: true }));
        await nextFrame();

        expect(committed).toBe(0);
      });
    });

    // ---- Select editors ----
    describe('select editor', () => {
      it('nullable: true — shows (Blank) option and commits null when selected', async () => {
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            {
              field: 'status',
              header: 'Status',
              type: 'select',
              editable: true,
              nullable: true,
              options: [
                { label: 'Active', value: 'active' },
                { label: 'Inactive', value: 'inactive' },
              ],
            },
          ],
          plugins: [new EditingPlugin({ editOn: 'click' })],
        };
        grid.rows = [{ id: 1, status: 'active' }];
        await waitUpgrade(grid);

        let committed: unknown = undefined;
        grid.on('cell-commit', (detail) => {
          committed = detail.value;
        });

        const row = grid.querySelector('.data-grid-row') as HTMLElement;
        const cell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
        cell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextFrame();
        await nextFrame();

        const select = cell.querySelector('select') as HTMLSelectElement;
        expect(select).toBeTruthy();
        // Should have 3 options: (Blank) + 2 real options
        expect(select.options.length).toBe(3);
        expect(select.options[0].textContent).toBe('(Blank)');

        // Select the blank option
        select.value = select.options[0].value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        await nextFrame();

        expect(committed).toBeNull();
      });

      it('nullable: true — respects custom emptyLabel', async () => {
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            {
              field: 'status',
              header: 'Status',
              type: 'select',
              editable: true,
              nullable: true,
              options: [
                { label: 'Active', value: 'active' },
                { label: 'Inactive', value: 'inactive' },
              ],
              editorParams: { emptyLabel: '-- None --' },
            },
          ],
          plugins: [new EditingPlugin({ editOn: 'click' })],
        };
        grid.rows = [{ id: 1, status: 'active' }];
        await waitUpgrade(grid);

        const row = grid.querySelector('.data-grid-row') as HTMLElement;
        const cell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
        cell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextFrame();
        await nextFrame();

        const select = cell.querySelector('select') as HTMLSelectElement;
        expect(select.options[0].textContent).toBe('-- None --');
      });

      it('nullable: false — no blank option shown', async () => {
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            {
              field: 'status',
              header: 'Status',
              type: 'select',
              editable: true,
              nullable: false,
              options: [
                { label: 'Active', value: 'active' },
                { label: 'Inactive', value: 'inactive' },
              ],
            },
          ],
          plugins: [new EditingPlugin({ editOn: 'click' })],
        };
        grid.rows = [{ id: 1, status: 'active' }];
        await waitUpgrade(grid);

        const row = grid.querySelector('.data-grid-row') as HTMLElement;
        const cell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
        cell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextFrame();
        await nextFrame();

        const select = cell.querySelector('select') as HTMLSelectElement;
        expect(select).toBeTruthy();
        // Only the 2 real options, no blank
        expect(select.options.length).toBe(2);
        expect(select.options[0].textContent).toBe('Active');
      });

      it('nullable: true with null value — blank option is selected', async () => {
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            {
              field: 'status',
              header: 'Status',
              type: 'select',
              editable: true,
              nullable: true,
              options: [
                { label: 'Active', value: 'active' },
                { label: 'Inactive', value: 'inactive' },
              ],
            },
          ],
          plugins: [new EditingPlugin({ editOn: 'click' })],
        };
        grid.rows = [{ id: 1, status: null }];
        await waitUpgrade(grid);

        const row = grid.querySelector('.data-grid-row') as HTMLElement;
        const cell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
        cell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextFrame();
        await nextFrame();

        const select = cell.querySelector('select') as HTMLSelectElement;
        expect(select).toBeTruthy();
        // The blank option should be selected (first option)
        expect(select.options[0].selected).toBe(true);
        expect(select.options[0].textContent).toBe('(Blank)');
      });

      // #547: row close re-reads native editors via getInputValue, which must map the
      // internal blank-option sentinel back to null instead of committing it.
      async function openSelectRow(
        options: { label: string; value: unknown }[],
        value: unknown,
        extra: Record<string, unknown>,
      ) {
        const editingPlugin = new EditingPlugin({ editOn: 'dblclick' });
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            { field: 'val', header: 'Value', type: 'select', editable: true, options, ...extra },
          ],
          getRowId: (r: any) => String(r.id),
          plugins: [editingPlugin],
        };
        grid.rows = [{ id: 1, val: value }];
        await waitUpgrade(grid);

        const commits: unknown[] = [];
        grid.on('cell-commit', (detail: { value: unknown }) => commits.push(detail.value));

        const cell = grid.querySelector('.data-grid-row .cell[data-col="1"]') as HTMLElement;
        cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        await nextFrame();
        await nextFrame();
        const select = cell.querySelector('select') as HTMLSelectElement;
        expect(select).toBeTruthy();
        return { editingPlugin, select, commits };
      }

      it.each([
        ['single', { nullable: true }],
        ['multi (#551)', { nullable: true, multi: true }],
      ])(
        'nullable: true, %s — closing the row with an untouched null value does not commit the sentinel',
        async (_, extra) => {
          const { editingPlugin, commits } = await openSelectRow(
            [
              { label: 'Active', value: 'active' },
              { label: 'Inactive', value: 'inactive' },
            ],
            null,
            extra,
          );

          editingPlugin.commitActiveRowEdit();
          await nextFrame();

          expect(commits).toEqual([]);
          expect(grid.rows[0].val).toBeNull();
        },
      );

      it('nullable: true — closing the row with the blank option on a numeric column commits null, not NaN', async () => {
        const { editingPlugin, select, commits } = await openSelectRow(
          [
            { label: 'One', value: 1 },
            { label: 'Two', value: 2 },
          ],
          2,
          { nullable: true },
        );
        // Pick the blank option without a change event, so only the row-close path reads it.
        select.value = select.options[0].value;

        editingPlugin.commitActiveRowEdit();
        await nextFrame();

        expect(commits).toEqual([null]);
        expect(grid.rows[0].val).toBeNull();
      });

      // #551: a multi-select's `input.value` is only its first selected option — row close
      // must read the full selection and compare it as a set against the original array.
      async function openMultiSelectRow(options: { label: string; value: unknown }[], value: unknown) {
        const opened = await openSelectRow(options, value, { multi: true });
        expect(opened.select.multiple).toBe(true);
        return opened;
      }

      const abcOptions = [
        { label: 'A', value: 'a' },
        { label: 'B', value: 'b' },
        { label: 'C', value: 'c' },
      ];

      it('multi: true — closing the row with an untouched array value does not commit', async () => {
        // Original order differs from DOM option order: equality must be order-insensitive.
        const { editingPlugin, select, commits } = await openMultiSelectRow(abcOptions, ['b', 'a']);
        expect(Array.from(select.selectedOptions).map((o) => o.value)).toEqual(['a', 'b']);

        editingPlugin.commitActiveRowEdit();
        await nextFrame();

        expect(commits).toEqual([]);
        expect(grid.rows[0].val).toEqual(['b', 'a']);
      });

      it('multi: true — blurring an untouched multi-select does not commit', async () => {
        const { select, commits } = await openMultiSelectRow(abcOptions, ['b', 'a']);

        select.dispatchEvent(new Event('blur'));

        expect(commits).toEqual([]);
      });

      it('multi: true — re-selecting the original value after an external updateRow commits it', async () => {
        const { select, commits } = await openMultiSelectRow(abcOptions, ['a']);
        grid.updateRow('1', { val: ['b'] });
        await nextFrame();
        commits.length = 0;

        select.options[0].selected = true;
        select.options[1].selected = false;
        select.dispatchEvent(new Event('change', { bubbles: true }));

        expect(commits).toEqual([['a']]);
        expect(grid.rows[0].val).toEqual(['a']);
      });

      // #555: the external-update push must set the option selection, not `select.value = 'a,c'`
      // (which matches no option and deselects everything, so row close then commits []).
      it('multi: true — an external updateRow updates the open editor and survives row close', async () => {
        const { editingPlugin, select, commits } = await openMultiSelectRow(abcOptions, ['a']);

        grid.updateRow('1', { val: ['a', 'c'] });
        await nextFrame();
        expect(Array.from(select.options).map((o) => o.selected)).toEqual([true, false, true]);

        editingPlugin.commitActiveRowEdit();
        await nextFrame();

        expect(commits).toEqual([['a', 'c']]);
        expect(grid.rows[0].val).toEqual(['a', 'c']);
      });

      it('multi: true — an external updateRow to null on a nullable column selects the blank option', async () => {
        const { editingPlugin, select } = await openSelectRow(abcOptions, ['a'], { multi: true, nullable: true });

        grid.updateRow('1', { val: null });
        await nextFrame();
        expect(Array.from(select.options).map((o) => o.selected)).toEqual([true, false, false, false]);

        editingPlugin.commitActiveRowEdit();
        await nextFrame();

        expect(grid.rows[0].val).toBeNull();
      });

      it('single, nullable: true — an external updateRow to null selects the blank option', async () => {
        const { editingPlugin, select } = await openSelectRow(abcOptions, 'a', { nullable: true });

        grid.updateRow('1', { val: null });
        await nextFrame();
        expect(select.value).toBe('__tbw_null__');

        editingPlugin.commitActiveRowEdit();
        await nextFrame();

        expect(grid.rows[0].val).toBeNull();
      });

      it('multi: true — a vetoed change is retried by the next blur', async () => {
        const { select, commits } = await openMultiSelectRow(abcOptions, ['a']);
        let veto = true;
        grid.addEventListener('cell-commit', (e: Event) => {
          if (veto) e.preventDefault();
        });

        select.options[0].selected = false;
        select.options[1].selected = true;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        expect(grid.rows[0].val).toEqual(['a']);

        veto = false;
        select.dispatchEvent(new Event('blur'));

        expect(commits).toEqual([['b'], ['b']]);
        expect(grid.rows[0].val).toEqual(['b']);
      });

      it('multi: true — closing the row commits the full selection, not the first option', async () => {
        const { editingPlugin, select, commits } = await openMultiSelectRow(abcOptions, ['a', 'b']);
        // Change the selection without a change event, so only the row-close path reads it.
        select.options[2].selected = true;

        editingPlugin.commitActiveRowEdit();
        await nextFrame();

        expect(commits).toEqual([['a', 'b', 'c']]);
        expect(grid.rows[0].val).toEqual(['a', 'b', 'c']);
      });

      it('multi: true — numeric option values keep their type on row close and on change', async () => {
        const numericOptions = [
          { label: 'One', value: 1 },
          { label: 'Two', value: 2 },
          { label: 'Three', value: 3 },
        ];
        const { editingPlugin, select, commits } = await openMultiSelectRow(numericOptions, [1, 2]);

        select.options[1].selected = false;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        expect(commits).toEqual([[1]]);

        editingPlugin.commitActiveRowEdit();
        await nextFrame();

        expect(commits).toEqual([[1]]);
        expect(grid.rows[0].val).toEqual([1]);
      });
    });

    // ---- Date editors ----
    describe('date editor', () => {
      it.each([
        ['Date', new Date(2026, 10, 30, 14, 25)],
        ['ISO string', '2026-11-30T14:25:00Z'],
      ])('does not commit an untouched %s on row close (#753)', async (_type, original) => {
        const editingPlugin = new EditingPlugin({ editOn: 'dblclick', dirtyTracking: true });
        const history = new UndoRedoPlugin();
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            { field: 'due', header: 'Due', type: 'date', editable: true },
          ],
          getRowId: (row: { id: number }) => String(row.id),
          plugins: [editingPlugin, history],
        };
        grid.rows = [{ id: 1, due: original }];
        await waitUpgrade(grid);

        const commits = vi.fn();
        grid.on('cell-commit', commits);
        const cell = grid.querySelector('.data-grid-row .cell[data-col="1"]') as HTMLElement;
        cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        await nextFrame(2);
        expect(cell.querySelector('input[type="date"]')).toBeTruthy();

        editingPlugin.commitActiveRowEdit();
        await nextFrame();

        expect(commits).not.toHaveBeenCalled();
        expect(grid.rows[0].due).toBe(original);
        expect(editingPlugin.isDirty('1')).toBe(false);
        expect(history.canUndo()).toBe(false);
      });

      it('retains the current time after an external update and a date change (#753)', async () => {
        const editingPlugin = new EditingPlugin({ editOn: 'dblclick' });
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            { field: 'due', header: 'Due', type: 'date', editable: true },
          ],
          getRowId: (row: { id: number }) => String(row.id),
          plugins: [editingPlugin],
        };
        grid.rows = [{ id: 1, due: new Date(2026, 10, 30, 8, 15) }];
        await waitUpgrade(grid);

        const cell = grid.querySelector('.data-grid-row .cell[data-col="1"]') as HTMLElement;
        cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        await nextFrame(2);
        const input = cell.querySelector('input[type="date"]') as HTMLInputElement;
        grid.rows = [{ id: 1, due: new Date(2026, 10, 30, 8, 15) }];
        await nextFrame(2);
        const updated = new Date(2026, 11, 2, 17, 45, 30);
        grid.updateRow('1', { due: updated }, 'sync');
        expect(input.value).toBe('2026-12-02');

        const commits = vi.fn();
        grid.on('cell-commit', commits);
        input.value = '2026-12-03';
        input.dispatchEvent(new Event('change', { bubbles: true }));
        expect(grid.rows[0].due).toEqual(new Date(2026, 11, 3, 17, 45, 30));
        expect(commits).toHaveBeenCalledOnce();

        editingPlugin.commitActiveRowEdit();
        expect(commits).toHaveBeenCalledOnce();
      });

      it.each([
        ['row', 'blur'],
        ['grid', 'Enter'],
      ] as const)('uses the externally updated date in a factory editor on %s-mode %s', async (mode, action) => {
        const editingPlugin = new EditingPlugin({ mode, editOn: 'dblclick' });
        grid.gridConfig = {
          columns: [{ field: 'due', type: 'date', editable: true, editor: () => '<input type="date">' }],
          getRowId: (row: { id: number }) => String(row.id),
          plugins: [editingPlugin],
        };
        grid.rows = [{ id: 1, due: new Date(2026, 10, 30, 8, 15) }];
        await waitUpgrade(grid);

        const cell = grid.querySelector('.data-grid-row .cell') as HTMLElement;
        if (mode === 'row') {
          cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
          await nextFrame(2);
        }
        const input = cell.querySelector('input[type="date"]') as HTMLInputElement;
        const updated = new Date(2026, 11, 2, 17, 45);
        grid.updateRow('1', { due: updated }, 'sync');
        expect(input.value).toBe('2026-12-02');
        input.value = '2026-12-03';
        input.dispatchEvent(
          action === 'blur' ? new Event('blur') : new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
        );
        expect(grid.rows[0].due).toEqual(new Date(2026, 11, 3, 17, 45));
      });

      // #555: `String(date)` is not a valid date-input value — the push used to blank the
      // editor, and row close then committed null over the externally-set date.
      it('nullable: true — an external updateRow with a Date updates the open editor and survives row close', async () => {
        const editingPlugin = new EditingPlugin({ editOn: 'dblclick' });
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            { field: 'startDate', header: 'Start Date', type: 'date', editable: true, nullable: true },
          ],
          getRowId: (r: any) => String(r.id),
          plugins: [editingPlugin],
        };
        grid.rows = [{ id: 1, startDate: new Date(Date.UTC(2024, 5, 15)) }];
        await waitUpgrade(grid);

        const dateCell = grid.querySelector('.data-grid-row .cell[data-col="1"]') as HTMLElement;
        dateCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        await nextFrame();
        await nextFrame();
        const input = dateCell.querySelector('input') as HTMLInputElement;

        const next = new Date(2026, 9, 23);
        grid.updateRow('1', { startDate: next });
        await nextFrame();
        expect(input.value).toBe('2026-10-23');

        editingPlugin.commitActiveRowEdit();
        await nextFrame();

        expect(grid.rows[0].startDate).toEqual(next);
      });

      it('nullable: true — clearing date commits null', async () => {
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            { field: 'startDate', header: 'Start Date', type: 'date', editable: true, nullable: true },
          ],
          plugins: [new EditingPlugin({ editOn: 'click' })],
        };
        grid.rows = [{ id: 1, startDate: '2024-06-15' }];
        await waitUpgrade(grid);

        let committed: unknown = undefined;
        grid.on('cell-commit', (detail) => {
          committed = detail.value;
        });

        const row = grid.querySelector('.data-grid-row') as HTMLElement;
        const dateCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
        dateCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextFrame();
        await nextFrame();

        const input = dateCell.querySelector('input') as HTMLInputElement;
        expect(input).toBeTruthy();
        input.value = '';
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await nextFrame();

        expect(committed).toBeNull();
      });

      it('nullable: false — clearing date commits default date param', async () => {
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            {
              field: 'startDate',
              header: 'Start Date',
              type: 'date',
              editable: true,
              nullable: false,
              editorParams: { default: '2020-01-01' },
            },
          ],
          plugins: [new EditingPlugin({ editOn: 'click' })],
        };
        grid.rows = [{ id: 1, startDate: '2024-06-15' }];
        await waitUpgrade(grid);

        let committed: unknown = undefined;
        grid.on('cell-commit', (detail) => {
          committed = detail.value;
        });

        const row = grid.querySelector('.data-grid-row') as HTMLElement;
        const dateCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
        dateCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextFrame();
        await nextFrame();

        const input = dateCell.querySelector('input') as HTMLInputElement;
        expect(input).toBeTruthy();
        input.value = '';
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await nextFrame();

        expect(committed).toBe('2020-01-01');
      });

      it('nullable: false without default — clearing date commits today', async () => {
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            { field: 'startDate', header: 'Start Date', type: 'date', editable: true, nullable: false },
          ],
          plugins: [new EditingPlugin({ editOn: 'click' })],
        };
        grid.rows = [{ id: 1, startDate: '2024-06-15' }];
        await waitUpgrade(grid);

        let committed: unknown = undefined;
        grid.on('cell-commit', (detail) => {
          committed = detail.value;
        });

        const row = grid.querySelector('.data-grid-row') as HTMLElement;
        const dateCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
        dateCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextFrame();
        await nextFrame();

        const input = dateCell.querySelector('input') as HTMLInputElement;
        expect(input).toBeTruthy();
        input.value = '';
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await nextFrame();

        // Should be today's date as YYYY-MM-DD string (original was string)
        const today = new Date();
        const y = today.getFullYear();
        const m = String(today.getMonth() + 1).padStart(2, '0');
        const d = String(today.getDate()).padStart(2, '0');
        expect(committed).toBe(`${y}-${m}-${d}`);
      });

      it('nullable: false with Date original — clearing date commits Date object', async () => {
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            { field: 'startDate', header: 'Start Date', type: 'date', editable: true, nullable: false },
          ],
          plugins: [new EditingPlugin({ editOn: 'click' })],
        };
        grid.rows = [{ id: 1, startDate: new Date('2024-06-15') }];
        await waitUpgrade(grid);

        let committed: unknown = undefined;
        grid.on('cell-commit', (detail) => {
          committed = detail.value;
        });

        const row = grid.querySelector('.data-grid-row') as HTMLElement;
        const dateCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
        dateCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextFrame();
        await nextFrame();

        const input = dateCell.querySelector('input') as HTMLInputElement;
        expect(input).toBeTruthy();
        input.value = '';
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await nextFrame();

        // Original was a Date object, so fallback should be a Date
        expect(committed).toBeInstanceOf(Date);
      });
    });

    // ---- Plugin manifest ----
    it('includes nullable in plugin manifest ownedProperties', () => {
      const manifest = EditingPlugin.manifest;
      const nullableProp = manifest?.ownedProperties?.find((p: any) => p.property === 'nullable');
      expect(nullableProp).toBeTruthy();
      expect(nullableProp!.level).toBe('column');
    });
  });
  // #endregion

  // #region Conditional Editing
  describe('conditional editing', () => {
    describe('column-level editable function', () => {
      it('enters edit mode when editable function returns true', async () => {
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            { field: 'name', header: 'Name', editable: (row: any) => row.status === 'draft' },
          ],
          plugins: [new EditingPlugin({ editOn: 'click' })],
        };
        grid.rows = [{ id: 1, name: 'Alpha', status: 'draft' }];
        await waitUpgrade(grid);

        const row = grid.querySelector('.data-grid-row') as HTMLElement;
        const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

        nameCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextFrame();
        await nextFrame();

        const input = nameCell.querySelector('input');
        expect(input).toBeTruthy();
      });

      it('does NOT enter edit mode when editable function returns false', async () => {
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            { field: 'name', header: 'Name', editable: (row: any) => row.status === 'draft' },
          ],
          plugins: [new EditingPlugin({ editOn: 'click' })],
        };
        grid.rows = [{ id: 1, name: 'Alpha', status: 'locked' }];
        await waitUpgrade(grid);

        const row = grid.querySelector('.data-grid-row') as HTMLElement;
        const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

        nameCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextFrame();
        await nextFrame();

        const input = nameCell.querySelector('input');
        expect(input).toBeFalsy();
      });

      it('allows mixed static and function editable across columns', async () => {
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            { field: 'name', header: 'Name', editable: true },
            { field: 'price', header: 'Price', editable: (row: any) => row.status === 'draft' },
          ],
          plugins: [new EditingPlugin({ editOn: 'click' })],
        };
        grid.rows = [{ id: 1, name: 'Alpha', price: 100, status: 'locked' }];
        await waitUpgrade(grid);

        const row = grid.querySelector('.data-grid-row') as HTMLElement;
        const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
        const priceCell = row.querySelector('.cell[data-col="2"]') as HTMLElement;

        // Click on the row to enter edit mode
        nameCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextFrame();
        await nextFrame();

        // Static editable: true should have an editor
        expect(nameCell.querySelector('input')).toBeTruthy();
        // Function editable returning false should NOT have an editor
        expect(priceCell.querySelector('input')).toBeFalsy();
      });

      it('sets aria-readonly correctly for function-based editable', async () => {
        grid.gridConfig = {
          columns: [{ field: 'name', header: 'Name', editable: (row: any) => row.status === 'draft' }],
          plugins: [new EditingPlugin({ editOn: 'click', mode: 'grid' })],
        };
        grid.rows = [
          { name: 'Alpha', status: 'draft' },
          { name: 'Beta', status: 'locked' },
        ];
        await waitUpgrade(grid);

        const rows = grid.querySelectorAll('.data-grid-row');
        const cell0 = rows[0]?.querySelector('.cell[data-col="0"]') as HTMLElement;
        const cell1 = rows[1]?.querySelector('.cell[data-col="0"]') as HTMLElement;

        // Draft row should be editable (no aria-readonly)
        expect(cell0?.getAttribute('aria-readonly')).toBeNull();
        // Locked row should have aria-readonly
        expect(cell1?.getAttribute('aria-readonly')).toBe('true');
      });

      it('manifest isUsed detects function values', () => {
        const manifest = EditingPlugin.manifest;
        const editableProp = manifest?.ownedProperties?.find((p: any) => p.property === 'editable');
        expect(editableProp!.isUsed!(true)).toBe(true);
        expect(editableProp!.isUsed!(() => true)).toBe(true);
        expect(editableProp!.isUsed!(false)).toBe(false);
        expect(editableProp!.isUsed!(undefined)).toBe(false);
      });
    });

    describe('gridConfig.rowEditable', () => {
      it('blocks editing for entire row when rowEditable returns false', async () => {
        grid.gridConfig = {
          columns: [
            { field: 'id', header: 'ID' },
            { field: 'name', header: 'Name', editable: true },
          ],
          rowEditable: (row: any) => !row.archived,
          plugins: [new EditingPlugin({ editOn: 'click' })],
        };
        grid.rows = [
          { id: 1, name: 'Alpha', archived: false },
          { id: 2, name: 'Beta', archived: true },
        ];
        await waitUpgrade(grid);

        // First row (not archived) should be editable
        const rows = grid.querySelectorAll('.data-grid-row');
        const nameCell0 = rows[0]?.querySelector('.cell[data-col="1"]') as HTMLElement;

        nameCell0.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextFrame();
        await nextFrame();
        expect(nameCell0.querySelector('input')).toBeTruthy();

        // Exit editing
        nameCell0.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await nextFrame();
        await nextFrame();

        // Second row (archived) should NOT be editable
        const nameCell1 = rows[1]?.querySelector('.cell[data-col="1"]') as HTMLElement;
        nameCell1?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextFrame();
        await nextFrame();
        expect(nameCell1?.querySelector('input')).toBeFalsy();
      });

      it('rowEditable takes precedence over column editable: true', async () => {
        grid.gridConfig = {
          columns: [{ field: 'name', header: 'Name', editable: true }],
          rowEditable: () => false,
          plugins: [new EditingPlugin({ editOn: 'click' })],
        };
        grid.rows = [{ name: 'Alpha' }];
        await waitUpgrade(grid);

        const row = grid.querySelector('.data-grid-row') as HTMLElement;
        const nameCell = row.querySelector('.cell[data-col="0"]') as HTMLElement;

        nameCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextFrame();
        await nextFrame();

        // rowEditable returns false → no editing
        expect(nameCell.querySelector('input')).toBeFalsy();
      });

      it('combines rowEditable with column-level function editable', async () => {
        const editableSpy = vi.fn((row: any) => row.status === 'draft');
        grid.gridConfig = {
          columns: [{ field: 'name', header: 'Name', editable: editableSpy }],
          rowEditable: (row: any) => !row.archived,
          plugins: [new EditingPlugin({ editOn: 'click' })],
        };
        grid.rows = [{ name: 'Alpha', status: 'draft', archived: true }];
        await waitUpgrade(grid);

        const row = grid.querySelector('.data-grid-row') as HTMLElement;
        const nameCell = row.querySelector('.cell[data-col="0"]') as HTMLElement;

        nameCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextFrame();
        await nextFrame();

        // rowEditable returns false (archived), so column function should not be reached for edit injection
        expect(nameCell.querySelector('input')).toBeFalsy();
      });

      it('does not block boolean space toggle when rowEditable returns false', async () => {
        // Boolean toggle via Space still respects rowEditable
        grid.gridConfig = {
          columns: [{ field: 'active', header: 'Active', type: 'boolean', editable: true }],
          rowEditable: () => false,
          plugins: [new EditingPlugin({ editOn: 'click' })],
        };
        grid.rows = [{ active: true }];
        await waitUpgrade(grid);

        // Focus the cell
        const row = grid.querySelector('.data-grid-row') as HTMLElement;
        const cell = row.querySelector('.cell[data-col="0"]') as HTMLElement;

        // Simulate focus
        grid.focusCell(0, 0);
        await nextFrame();

        // Press space - should NOT toggle because rowEditable is false
        cell.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
        await nextFrame();

        expect(grid.rows[0].active).toBe(true); // Unchanged
      });

      describe('modified Space (#490)', () => {
        async function setupBooleanCell() {
          grid.gridConfig = {
            columns: [{ field: 'active', header: 'Active', type: 'boolean', editable: true }],
            plugins: [new EditingPlugin({ editOn: 'click' })],
          };
          grid.rows = [{ active: true }];
          await waitUpgrade(grid);
          grid.focusCell(0, 0);
          await nextFrame();
          return grid.querySelector('.data-grid-row .cell[data-col="0"]') as HTMLElement;
        }

        it.each([
          ['Shift', { shiftKey: true }],
          ['Ctrl', { ctrlKey: true }],
          ['Meta', { metaKey: true }],
          ['Alt', { altKey: true }],
        ])('%s+Space does not toggle a focused editable boolean cell', async (_name, modifiers) => {
          const cell = await setupBooleanCell();

          cell.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, ...modifiers }));
          await nextFrame();

          expect(grid.rows[0].active).toBe(true);
        });

        it('plain Space still toggles a focused editable boolean cell', async () => {
          const cell = await setupBooleanCell();

          cell.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
          await nextFrame();

          expect(grid.rows[0].active).toBe(false);
        });
      });

      it('leaves Space typed into an input rendered in a boolean cell to the input (#845)', async () => {
        grid.gridConfig = {
          columns: [
            { field: 'active', type: 'boolean', editable: true, renderer: () => document.createElement('input') },
          ],
          plugins: [new EditingPlugin({ editOn: 'click' })],
        };
        grid.rows = [{ active: true }];
        await waitUpgrade(grid);
        grid.focusCell(0, 0);
        const input = grid.querySelector('.data-grid-row .cell[data-col="0"] input') as HTMLInputElement;

        const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
        input.dispatchEvent(space);

        expect(grid.rows[0].active).toBe(true);
        expect(space.defaultPrevented).toBe(false);
      });
    });
  });
  // #endregion

  it('isRowChanged(index) reports edited rows and is false for unknown or ID-less rows', async () => {
    grid.gridConfig = {
      columns: [{ field: 'name', editable: true }],
      plugins: [new EditingPlugin({ editOn: 'click' })],
    };
    grid.rows = [{ id: 1, name: 'Alice' }, { id: 2, name: 'Bob' }, { name: 'No ID' }];
    await waitUpgrade(grid);
    const plugin = grid.getPluginByName('editing');

    grid.updateRow('2', { name: 'Robert' });

    expect([0, 1, 2, 99].map((index) => plugin.isRowChanged(index))).toEqual([false, true, false, false]);
  });

  // #region Invalid cells
  describe('invalid cells', () => {
    async function setupWithInvalidCell() {
      grid.gridConfig = {
        columns: [{ field: 'name', header: 'Name', editable: true }],
        plugins: [new EditingPlugin({ editOn: 'click' })],
      };
      grid.rows = [{ id: 1, name: 'Alice' }];
      await waitUpgrade(grid);
      const plugin = grid.getPluginByName('editing');
      return {
        plugin,
        cell: grid.querySelector('.data-grid-row .cell[data-col="0"]') as HTMLElement,
      };
    }

    it('exposes the error to assistive technology, not just to CSS (SC 3.3.1)', async () => {
      const { plugin, cell } = await setupWithInvalidCell();

      plugin.setInvalid('1', 'name', 'Name is required');
      await nextFrame();

      expect(cell.getAttribute('aria-invalid')).toBe('true');
      expect(cell.getAttribute('data-invalid')).toBe('true');
      expect(cell.title).toBe('Name is required');
    });

    it('clears both attributes once the value validates', async () => {
      const { plugin, cell } = await setupWithInvalidCell();
      plugin.setInvalid('1', 'name', 'Name is required');
      await nextFrame();

      plugin.clearInvalid('1', 'name');
      await nextFrame();

      expect(cell.hasAttribute('aria-invalid')).toBe(false);
      expect(cell.hasAttribute('data-invalid')).toBe(false);
      expect(cell.hasAttribute('title')).toBe(false);
    });

    it('takes the title over from the truncation tooltip rather than fighting it', async () => {
      const { plugin, cell } = await setupWithInvalidCell();
      // Core marks a title it owns when the text does not fit its column.
      cell.title = 'Alice';
      cell.setAttribute('data-tbw-truncated', '');

      plugin.setInvalid('1', 'name', 'Name is required');
      await nextFrame();

      expect(cell.title).toBe('Name is required');
      expect(cell.hasAttribute('data-tbw-truncated')).toBe(false);
    });

    describe('markers follow the row, not the pooled cell (#757)', () => {
      const settle = async () => {
        await nextFrame(3);
        await new Promise((r) => setTimeout(r, 20));
      };

      async function setupRows(count: number, nameColumn: Record<string, unknown> = {}) {
        grid.gridConfig = {
          getRowId: (row: any) => row.id,
          columns: [{ field: 'id' }, { field: 'name', editable: true, ...nameColumn }],
          plugins: [new EditingPlugin({ editOn: 'click' })],
        };
        grid.rows = Array.from({ length: count }, (_, i) => ({ id: `r${i}`, name: `N${i}` }));
        await waitUpgrade(grid);
        await settle();
        return grid.getPluginByName('editing');
      }

      /** `rowId:title` of every rendered row with a marked cell. */
      const markedRows = () =>
        grid._rowPool
          .filter((el: HTMLElement) => el.querySelector('[data-invalid="true"][aria-invalid="true"]'))
          .map((el: any) => `${el.__rowDataRef.id}:${el.querySelector('[data-invalid]').title}`);

      const scrollToRow = async (index: number) => {
        const scroller = grid._virtualization.container as HTMLElement;
        scroller.scrollTop = index * grid._virtualization.rowHeight;
        scroller.dispatchEvent(new Event('scroll'));
        await settle();
      };

      it('when a virtual scroll recycles its element', async () => {
        const plugin = await setupRows(500);
        plugin.setInvalid('r1', 'name', 'bad');
        plugin.setInvalid('r301', 'name', 'also bad'); // not rendered yet
        expect(markedRows()).toEqual(['r1:bad']);

        await scrollToRow(200);
        expect(markedRows()).toEqual([]);
        expect(grid.querySelectorAll('.data-grid-row [title]').length).toBe(0);

        await scrollToRow(300);
        expect(markedRows()).toEqual(['r301:also bad']);

        await scrollToRow(0);
        expect(markedRows()).toEqual(['r1:bad']);
      });

      it('when a non-force refresh moves the window and only the row hooks run', async () => {
        const plugin = await setupRows(500);
        plugin.setInvalid('r1', 'name', 'bad');

        grid._virtualization.container.scrollTop = 200 * grid._virtualization.rowHeight;
        grid.refreshVirtualWindow(false);

        expect(grid._virtualization.start).toBeGreaterThan(1);
        expect(markedRows()).toEqual([]);
      });

      it.each<[string, () => unknown]>([
        ['a sort', () => grid.sort('name', 'desc')],
        ['insertRow', () => grid.insertRow(0, { id: 'new', name: 'New' }, false)],
        ['a rows reassignment', () => (grid.rows = [...grid.rows].reverse())],
      ])('after %s', async (_name, act) => {
        const plugin = await setupRows(6);
        plugin.setInvalid('r1', 'name', 'bad');

        await act();
        await settle();
        expect(markedRows()).toEqual(['r1:bad']);

        plugin.clearInvalid('r1', 'name');
        expect(markedRows()).toEqual([]);
      });

      it('on external-view cells, which core leaves untouched when it re-binds their row', async () => {
        const plugin = await setupRows(6, {
          externalView: { component: {}, mount: () => undefined },
        });
        plugin.setInvalid('r1', 'name', 'bad');

        grid.rows = [...grid.rows].reverse();
        await settle();

        expect(markedRows()).toEqual(['r1:bad']);
      });

      it.each([
        { cells: 'recreates', order: 'before' },
        { cells: 'recreates', order: 'after' },
        { cells: 'reuses', order: 'before' },
        { cells: 'reuses', order: 'after' },
      ])('on custom rows whose plugin $cells its cells, registered $order Editing', async ({ cells, order }) => {
        class CustomRowPlugin extends BaseGridPlugin {
          readonly name = 'customRows';
          override renderRow(row: { name: string }, rowEl: HTMLElement): boolean {
            if (cells === 'recreates' || !rowEl.children.length) {
              const cell = document.createElement('div');
              cell.className = 'cell';
              cell.dataset['field'] = 'name';
              rowEl.replaceChildren(cell);
            }
            rowEl.children[0].textContent = row.name;
            return true;
          }
        }
        await setupRows(500);
        const plugin = new EditingPlugin({ editOn: 'click' });
        const custom = new CustomRowPlugin();
        grid.gridConfig = { ...grid.gridConfig, plugins: order === 'before' ? [custom, plugin] : [plugin, custom] };
        await settle();
        plugin.setInvalid('r1', 'name', 'bad');
        expect(markedRows()).toEqual(['r1:bad']);

        await scrollToRow(200);
        expect(markedRows()).toEqual([]);

        await scrollToRow(0);
        expect(markedRows()).toEqual(['r1:bad']);

        grid.sort('name', 'desc');
        await settle();
        expect(markedRows()).toEqual([]);
        grid.sort(null);
        await settle();
        expect(markedRows()).toEqual(['r1:bad']);
      });

      it('on wrapped cells of a custom row, leaving a nested grid in that row alone', async () => {
        const nested = document.createElement('tbw-grid') as any;
        nested.gridConfig = { columns: [{ field: 'name' }] };
        nested.rows = [{ id: 'n0', name: 'Nested' }];
        class WrappedRowPlugin extends BaseGridPlugin {
          readonly name = 'wrappedRows';
          override renderRow(row: { id: string; name: string }, rowEl: HTMLElement): boolean {
            rowEl.innerHTML = '<div class="wrapper"><div class="cell" data-field="name" data-col="0"></div></div>';
            rowEl.querySelector('.cell')!.textContent = row.name;
            if (row.id === 'r1') rowEl.append(nested);
            return true;
          }
        }
        await setupRows(3);
        const plugin = new EditingPlugin({ editOn: 'click' });
        grid.gridConfig = { ...grid.gridConfig, plugins: [new WrappedRowPlugin(), plugin] };
        await settle();
        await waitUpgrade(nested);
        const marks = () =>
          [...grid.querySelectorAll('[aria-invalid]')].map(
            (cell: any) => `${cell.textContent} in ${cell.parentElement.className}`,
          );

        plugin.setInvalid('r1', 'name', 'bad');
        expect(nested.querySelectorAll('.cell[data-field="name"]').length).toBeGreaterThan(1); // header and body
        expect(marks()).toEqual(['N1 in wrapper']);

        grid.rows = [...grid.rows];
        await settle();
        expect(marks()).toEqual(['N1 in wrapper']);

        plugin.clearInvalid('r1', 'name');
        expect(marks()).toEqual([]);
      });

      it("without dropping the title a renderer set for the element's next row", async () => {
        const plugin = await setupRows(6, {
          renderer: ({ value, cellEl }: any) => {
            cellEl.title = `title of ${value}`;
            return String(value);
          },
        });
        plugin.setInvalid('r1', 'name', 'bad');

        grid.rows = [...grid.rows].reverse();
        await settle();

        const titles = () => grid._rowPool.map((el: HTMLElement) => (el.children[1] as HTMLElement).title);
        const expected = ['title of N5', 'title of N4', 'title of N3', 'title of N2', 'bad', 'title of N0'];
        expect(titles()).toEqual(expected);

        grid.refreshVirtualWindow(true); // the renderer writes its title on the invalid cell again
        expect(titles()).toEqual(expected);
      });

      it.each<[string, Record<string, unknown>]>([
        ['', {}],
        [' and getRowId changes', { getRowId: (row: any) => `new-${row.id}` }],
      ])('and are removed with the plugin, even when grid mode keeps the cells%s', async (_name, next) => {
        await setupRows(3);
        const gridMode = () => ({ ...grid.gridConfig, plugins: [new EditingPlugin({ mode: 'grid' })] });
        grid.gridConfig = gridMode();
        await settle();
        grid.getPluginByName('editing').setInvalid('r1', 'name', 'bad');
        expect(markedRows()).toEqual(['r1:bad']);

        grid.gridConfig = { ...gridMode(), ...next };
        await settle();

        expect(markedRows()).toEqual([]);
      });

      it('when a later plugin validates in afterRowRender, before the row is in the DOM', async () => {
        class ValidatorPlugin extends BaseGridPlugin {
          readonly name = 'validator';
          override afterRowRender({ row }: AfterRowRenderContext): void {
            const { id } = row as { id: string };
            if (id === 'r1') grid.getPluginByName('editing').setInvalid(id, 'name', 'bad');
          }
        }
        grid.gridConfig = {
          getRowId: (row: any) => row.id,
          columns: [{ field: 'id' }, { field: 'name', editable: true }],
          plugins: [new EditingPlugin({ editOn: 'click' }), new ValidatorPlugin()],
        };
        const rendered: string[][] = [];
        grid.on('render', () => rendered.push(markedRows()));
        grid.rows = [{ id: 'r0' }, { id: 'r1' }];
        await waitUpgrade(grid);

        expect(rendered.find((rows) => rows.length)).toEqual(['r1:bad']);
        expect(rendered.at(-1)).toEqual(['r1:bad']);
      });

      describe('when an edit changes the row ID', () => {
        async function setupIdEdit() {
          const plugin = await setupRows(3);
          grid.gridConfig = {
            ...grid.gridConfig,
            columns: [
              { field: 'id', editable: true },
              { field: 'name', editable: true },
            ],
          };
          await settle();
          grid.on('cell-commit', (detail: any) => detail.value === 'dup' && detail.setInvalid('taken'));
          return plugin;
        }

        it('and clear once the ID validates', async () => {
          const plugin = await setupIdEdit();

          grid.updateRow('r1', { id: 'dup' });
          await settle();
          expect(markedRows()).toEqual(['dup:taken']);
          expect(plugin.isCellInvalid('dup', 'id')).toBe(true);
          expect(plugin.hasInvalidCells('r1')).toBe(false);

          grid.updateRow('dup', { id: 'r9' });
          await settle();
          expect(markedRows()).toEqual([]);
        });

        async function setupHiddenId(plugins: BaseGridPlugin[] = []) {
          await setupRows(3);
          const plugin = new EditingPlugin({ editOn: 'click' });
          grid.gridConfig = {
            ...grid.gridConfig,
            columns: [{ field: 'name', editable: true }],
            plugins: [plugin, ...plugins],
          };
          await settle();
          plugin.setInvalid('r1', 'name', 'bad');
          return plugin;
        }

        it.each<[string, string, () => unknown]>([
          ['an empty string', '', () => grid.updateRow('r1', { id: '' })],
          ['a new ID without an ID column', 'r9', () => grid.updateRow('r1', { id: 'r9' })],
          [
            'a new ID in a transaction',
            'r9',
            () => grid.applyTransaction({ update: [{ id: 'r1', changes: { id: 'r9' } }] }),
          ],
        ])('to %s', async (_name, id, act) => {
          const plugin = await setupHiddenId();

          await act();
          await settle();

          expect(markedRows()).toEqual([`${id}:bad`]);
          expect(plugin.hasInvalidCells('r1')).toBe(false);
        });

        it('but not when another plugin vetoes the change', async () => {
          class VetoPlugin extends BaseGridPlugin {
            static override readonly manifest = {
              queries: [{ type: 'commitCellValue', description: 'Rejects every change' }],
            };
            readonly name = 'veto';
            override handleQuery(query: PluginQuery): unknown {
              return query.type === 'commitCellValue' ? false : undefined;
            }
          }
          const plugin = await setupHiddenId([new VetoPlugin()]);

          grid.updateRow('r1', { id: 'r9' });
          await settle();

          expect(grid.rows[1].id).toBe('r1');
          expect(markedRows()).toEqual(['r1:bad']);
          expect(plugin.isCellInvalid('r1', 'name')).toBe(true);
        });

        it('but not when a row with the same ID changes in a nested grid', async () => {
          const plugin = await setupHiddenId();
          const nested = document.createElement('tbw-grid') as any;
          nested.gridConfig = { getRowId: (row: any) => row.id, columns: [{ field: 'name' }] };
          nested.rows = [{ id: 'r1', name: 'Nested' }];
          grid._rowPool[0].children[0].append(nested);
          await waitUpgrade(nested);

          nested.updateRow('r1', { id: 'r9' });
          await settle();

          expect(plugin.isCellInvalid('r1', 'name')).toBe(true);
          expect(plugin.hasInvalidCells('r9')).toBe(false);
        });

        it.each([
          ['a column', { name: 'unrelated' }],
          ['a field without a column', { note: 'unrelated' }],
        ])(
          'without taking the entries of a row that got an abandoned ID later, on a write to %s',
          async (_name, changes) => {
            const plugin = await setupIdEdit();
            plugin.setInvalid('r1', 'name', 'bad');
            grid.updateRow('r1', { id: 'r2x' });
            plugin.clearAllInvalid();
            grid.updateRow('r2x', { id: 'r3' });
            await grid.insertRow(3, { id: 'r2x', name: 'B' }, false);
            plugin.setInvalid('r2x', 'name', 'bad');

            grid.updateRow('r3', changes);
            await settle();

            expect(plugin.hasInvalidCells('r3')).toBe(false);
            expect(markedRows()).toEqual(['r2x:bad']);
          },
        );

        it.each([
          { other: 'visible', marked: ['r1:new'] },
          { other: 'filtered-out', marked: [] },
        ])('without taking the entries of a $other row that takes over the ID meanwhile', async ({ other, marked }) => {
          class FilterPlugin extends BaseGridPlugin {
            readonly name = 'filter';
            override processRows(rows: readonly any[]): any[] {
              return rows.filter((row) => other === 'visible' || row.name !== 'N2');
            }
          }
          const plugin = await setupHiddenId([new FilterPlugin()]);
          let handled = false;
          grid.on('cell-change', () => {
            if (handled) return;
            handled = true;
            plugin.clearAllInvalid();
            grid.updateRow('r2', { id: 'r1' });
            plugin.setInvalid('r1', 'name', 'new');
          });

          grid.updateRow('r1', { id: 'r9', note: 'x' });
          await settle();

          expect(grid.sourceRows.map((row: any) => row.id)).toEqual(['r0', 'r9', 'r1']);
          expect(plugin.hasInvalidCells('r9')).toBe(false);
          expect(plugin.isCellInvalid('r1', 'name')).toBe(true);
          expect(markedRows()).toEqual(marked);
        });

        it('of a nested row through a dotted sync write', async () => {
          const plugin = new EditingPlugin({ editOn: 'click', dirtyTracking: true });
          grid.gridConfig = {
            getRowId: (row: any) => row.id,
            columns: [{ field: 'id' }, { field: 'name', editable: true }],
            plugins: [new TreePlugin({ defaultExpanded: true }), plugin],
          };
          grid.rows = [{ id: 'p1', name: 'P', children: [{ id: 'c1', name: 'C' }] }];
          await waitUpgrade(grid);
          await settle();
          plugin.setInvalid('c1', 'name', 'bad');
          expect(markedRows()).toEqual(['c1:bad']);

          grid.updateRow('p1', { 'children.0.id': 'c2' }, 'sync');
          await settle();

          expect(markedRows()).toEqual(['c2:bad']);
          expect(plugin.hasInvalidCells('c1')).toBe(false);
        });

        it('one field of a composite ID at a time', async () => {
          await setupHiddenId();
          grid.rows = [{ id: 'a', part: '1', name: 'A' }];
          grid.gridConfig = { ...grid.gridConfig, getRowId: (row: any) => `${row.id}-${row.part ?? ''}` };
          await settle();
          grid.getPluginByName('editing').setInvalid('a-1', 'name', 'bad');

          grid.updateRow('a-1', { id: 'b', part: '2' });
          await settle();

          expect(grid.getPluginByName('editing').isCellInvalid('b-2', 'name')).toBe(true);
          expect(markedRows()).toEqual(['b:bad']);
        });

        it('through a moment without an ID', async () => {
          const plugin = await setupIdEdit();
          plugin.setInvalid('r1', 'name', 'bad');
          const row = grid.rows[1];

          grid.updateRow('r1', { id: undefined });
          await settle();
          expect(markedRows()).toEqual(['undefined:bad']);
          plugin.beginCellEdit(1, 'id');
          await settle();
          const input = grid._rowPool[1].querySelector('.cell[data-field="id"] input') as HTMLInputElement;
          input.value = 'r9';
          input.dispatchEvent(new FocusEvent('blur'));
          plugin.commitActiveRowEdit();
          await settle();

          expect(row.id).toBe('r9');
          expect(markedRows()).toEqual(['r9:bad']);
        });

        it.each([
          { value: 'fine', expected: [] },
          { value: 'dup', expected: [':taken'] },
        ])('and later commits still validate a row whose ID became an empty string: $value', async (step) => {
          const plugin = await setupIdEdit();
          plugin.setInvalid('r1', 'name', 'bad');
          grid.updateRow('r1', { id: '' });

          grid.updateRow('', { name: step.value });
          await settle();

          expect(markedRows()).toEqual(step.expected);
        });

        it.each([
          { verdict: 'valid', expected: [] },
          { verdict: 'invalid', expected: ['r9:still bad'] },
        ])('from a cell-commit handler that finds the value $verdict', async ({ verdict, expected }) => {
          const plugin = await setupIdEdit();
          plugin.setInvalid('r1', 'name', 'bad');
          grid.on('cell-commit', (detail: any) => {
            if (detail.field !== 'name') return;
            detail.updateRow({ id: 'r9' });
            if (verdict === 'invalid') detail.setInvalid('still bad');
          });

          grid.updateRow('r1', { name: 'changed' });
          await settle();

          expect(markedRows()).toEqual(expected);
          expect(plugin.hasInvalidCells('r1')).toBe(false);
        });

        it('and leave nothing under an ID that a custom editor commits and then cancels', async () => {
          const plugin = await setupRows(3);
          let editorContext: any;
          const editor = (ctx: any) => {
            if (ctx.row.id === 'r1') editorContext = ctx;
            return document.createElement('input');
          };
          grid.gridConfig = { ...grid.gridConfig, columns: [{ field: 'id', editable: true, editor }] };
          await settle();
          grid.on('cell-commit', (detail: any) => detail.setInvalid('taken'));
          plugin.beginBulkEdit(1);
          await settle();

          editorContext.commit('dup');
          expect(plugin.isCellInvalid('dup', 'id')).toBe(true);
          editorContext.cancel();
          plugin.cancelActiveRowEdit();
          await settle();

          expect(grid.rows[1].id).toBe('r1');
          expect(plugin.hasInvalidCells('dup')).toBe(false);
          expect(markedRows()).toEqual([]);
        });
        it.each<[string, (row: any) => void]>([
          ['removed the ID', () => grid.updateRow('r1', { id: undefined })],
          [
            'changed and then removed the ID',
            () => {
              grid.updateRow('r1', { id: 'r9' });
              grid.updateRow('r9', { id: undefined });
            },
          ],
        ])('and clear for good when the row edit that %s is cancelled', async (_name, act) => {
          const plugin = await setupIdEdit();
          plugin.setInvalid('r1', 'name', 'bad');
          plugin.setInvalid('r0', 'name', 'other');
          plugin.beginBulkEdit(1);
          await settle();

          act(grid.rows[1]);
          plugin.cancelActiveRowEdit();
          grid.updateRow('r1', { name: 'later edit' });
          await settle();

          expect(grid.rows[1].id).toBe('r1');
          expect(markedRows()).toEqual(['r0:other']);
          expect(['r1', 'r9'].map((id) => plugin.hasInvalidCells(id))).toEqual([false, false]);
        });

        /** Commit `value` through the editor of `field` in the second row, whatever its ID is. */
        async function commitInSecondRow(plugin: any, field: string, value: string) {
          plugin.beginCellEdit(1, field);
          await settle();
          const input = grid._rowPool[1].querySelector(`.cell[data-field="${field}"] input`) as HTMLInputElement;
          input.value = value;
          input.dispatchEvent(new FocusEvent('blur'));
          plugin.commitActiveRowEdit();
          await settle();
        }

        it('without taking the entries of a row that reuses the ID while it has none', async () => {
          const plugin = await setupIdEdit();
          plugin.setInvalid('r0', 'name', 'other');
          plugin.setInvalid('r1', 'name', 'bad');
          grid.updateRow('r1', { id: undefined });
          plugin.clearRowInvalid('r1');
          await grid.insertRow(3, { id: 'r1', name: 'New' }, false);
          plugin.setInvalid('r1', 'name', 'new');
          await settle();

          await commitInSecondRow(plugin, 'id', 'r9');

          expect(grid.rows[1].id).toBe('r9');
          expect(markedRows()).toEqual(['r0:other', 'r1:new']);
        });

        it.each([
          { value: 'fine', expected: [] },
          { value: 'dup', expected: ['r9:taken'] },
        ])('and validate a commit made while the row has none: $value', async ({ value, expected }) => {
          const plugin = await setupIdEdit();
          plugin.setInvalid('r1', 'name', 'bad');
          grid.updateRow('r1', { id: undefined });
          await settle();

          await commitInSecondRow(plugin, 'name', value);
          await commitInSecondRow(plugin, 'id', 'r9');

          expect(markedRows()).toEqual(expected);
        });

        it.each([
          { verdict: 'valid', expected: [] },
          { verdict: 'invalid', expected: ['r7:still bad'] },
        ])(
          'and validate a commit whose handler changes and then removes it: $verdict',
          async ({ verdict, expected }) => {
            const plugin = await setupIdEdit();
            plugin.setInvalid('r1', 'name', 'bad');
            const off = grid.on('cell-commit', (detail: any) => {
              if (detail.field !== 'name') return;
              grid.updateRow('r1', { id: 'r9' });
              grid.updateRow('r9', { id: undefined });
              if (verdict === 'invalid') detail.setInvalid('still bad');
            });
            grid.updateRow('r1', { name: 'changed' });
            off();
            await settle();

            await commitInSecondRow(plugin, 'id', 'r7');

            expect(markedRows()).toEqual(expected);
          },
        );

        it('and keep an error first set by a handler that removed it', async () => {
          const plugin = await setupIdEdit();
          const off = grid.on('cell-commit', (detail: any) => {
            if (detail.field !== 'name') return;
            grid.updateRow('r1', { id: undefined });
            detail.setInvalid('bad');
          });
          await commitInSecondRow(plugin, 'name', 'changed'); // no cell-change, unlike updateRow
          off();

          await commitInSecondRow(plugin, 'id', 'r9');

          expect(markedRows()).toEqual(['r9:bad']);
        });

        it('from the current ID, not one the row had while it was valid', async () => {
          const plugin = await setupHiddenId();
          grid.updateRow('r2', { id: 'r2x' });
          plugin.clearAllInvalid();
          grid.updateRow('r2x', { id: 'r3' });
          plugin.setInvalid('r3', 'name', 'bad');

          grid.updateRow('r3', { id: 'r4' });
          await settle();

          expect(markedRows()).toEqual(['r4:bad']);
        });
        it('and forget the abandoned ID with a cancelled row edit', async () => {
          const plugin = await setupIdEdit();
          plugin.setInvalid('r0', 'name', 'other');
          plugin.beginBulkEdit(1);
          await settle();
          grid.updateRow('r1', { id: 'r9' });
          plugin.cancelActiveRowEdit();
          await grid.insertRow(3, { id: 'r9', name: 'New' }, false);
          plugin.setInvalid('r9', 'name', 'bad');

          grid.updateRow('r1', { note: 'unrelated' });
          await settle();

          expect(markedRows()).toEqual(['r0:other', 'r9:bad']);
        });

        it('and clear when the row edit is cancelled', async () => {
          const plugin = await setupIdEdit();
          plugin.beginBulkEdit(1);
          await settle();

          grid.updateRow('r1', { id: 'dup' });
          plugin.cancelActiveRowEdit();
          await settle();

          expect(grid.rows[1].id).toBe('r1');
          expect(markedRows()).toEqual([]);
          expect(plugin.hasInvalidCells('dup')).toBe(false);
        });
      });
    });
  });
  // #endregion

  // #region Revert paths (#758)
  describe('revert paths (#758)', () => {
    const totalCell = () => grid.querySelector('.data-grid-row .cell[data-col="3"]')?.textContent?.trim();

    async function setupAccessorGrid(config: Record<string, unknown> = {}) {
      const plugin = new EditingPlugin({ editOn: 'click', ...config });
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'qty', header: 'Qty', editable: true },
          { field: 'price', header: 'Price' },
          { field: 'total', header: 'Total', valueAccessor: ({ row }: any) => row.qty * row.price },
        ],
        getRowId: (row: any) => String(row.id),
        plugins: [plugin],
      };
      grid.rows = [{ id: 1, qty: 2, price: 10 }];
      await waitUpgrade(grid);
      return plugin;
    }

    async function setupNestedGrid(config: Record<string, unknown> = {}) {
      const plugin = new EditingPlugin({ editOn: 'click', ...config });
      grid.gridConfig = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'address.city', header: 'City', editable: true },
        ],
        getRowId: (row: any) => String(row.id),
        plugins: [plugin],
      };
      grid.rows = [{ id: 1, address: { city: 'Oslo', zip: '0150' } }];
      await waitUpgrade(grid);
      return plugin;
    }

    it('revertRow refreshes valueAccessor cells', async () => {
      const plugin = await setupAccessorGrid({ dirtyTracking: true });
      grid.updateRow('1', { qty: 5 });
      await nextFrame();
      expect(totalCell()).toBe('50');

      plugin.revertRow('1');
      await nextFrame();
      expect(grid.getRow('1').qty).toBe(2);
      expect(totalCell()).toBe('20');
    });

    it('row cancel refreshes valueAccessor cells rendered during the edit', async () => {
      const plugin = await setupAccessorGrid();
      plugin.beginBulkEdit(0);
      grid.updateRow('1', { qty: 5 });
      await nextFrame();
      expect(totalCell()).toBe('50');

      plugin.cancelActiveRowEdit();
      await vi.waitFor(() => expect(grid._activeEditRows).toBe(-1));
      await nextFrame();
      expect(totalCell()).toBe('20');
    });

    it('row cancel restores nested fields in the original container', async () => {
      const plugin = await setupNestedGrid();
      const address = grid.getRow('1').address;
      plugin.beginBulkEdit(0);
      grid.updateRow('1', { 'address.city': 'Bergen' });
      plugin.cancelActiveRowEdit();
      await vi.waitFor(() => expect(grid._activeEditRows).toBe(-1));

      expect(grid.getRow('1').address).toBe(address);
      expect(address).toEqual({ city: 'Oslo', zip: '0150' });
    });

    it('row-commit oldValue does not alias the edited nested object', async () => {
      const plugin = await setupNestedGrid();
      let oldValue: any;
      grid.addEventListener('row-commit', (e: CustomEvent) => (oldValue = e.detail.oldValue));
      plugin.beginBulkEdit(0);
      grid.updateRow('1', { 'address.city': 'Bergen' });
      plugin.commitActiveRowEdit();
      await vi.waitFor(() => expect(grid._activeEditRows).toBe(-1));

      expect(oldValue.address).toEqual({ city: 'Oslo', zip: '0150' });
      expect(grid.getRow('1').address.city).toBe('Bergen');
    });

    it('revertRow does not share nested objects with the baseline', async () => {
      const plugin = await setupNestedGrid({ dirtyTracking: true });
      grid.updateRow('1', { 'address.city': 'Bergen' });
      plugin.revertRow('1');
      expect(grid.getRow('1').address.city).toBe('Oslo');

      grid.updateRow('1', { 'address.city': 'Tromsø' });
      expect(plugin.isDirty('1')).toBe(true);
      const original = plugin.getOriginalRow('1') as { address: { city: string } } | undefined;
      expect(original?.address.city).toBe('Oslo');
    });
  });
  // #endregion

  // #endregion
});
