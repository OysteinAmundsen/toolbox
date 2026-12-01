/**
 * Nested-grid isolation for SelectionPlugin.
 *
 * The grid renders in light DOM, so a `<tbw-grid>` inside a master-detail
 * panel lives INSIDE the parent's `.rows` container. Every selection paint
 * pass in the parent must therefore stay scoped to the parent's own rows —
 * an unscoped `querySelectorAll('.cell')` would wipe the child's selection
 * markers on every parent render / scroll frame.
 */
import { describe, expect, it } from 'vitest';
import '../../lib/core/grid';
import { nextFrame } from '../../../test/helpers';
import { mountNestedGrid, ownCell as cell, useParentGrid } from '../../../test/nested-grid';
import { SelectionPlugin } from '../../lib/plugins/selection';
import { ClipboardPlugin } from '../../lib/plugins/clipboard';
import { EditingPlugin } from '../../lib/plugins/editing';

describe('SelectionPlugin — nested grid isolation', () => {
  const t = useParentGrid();

  function mountNested(parentMode: 'row' | 'range' | 'cell', childMode: 'row' | 'range') {
    return mountNestedGrid(t.parent, {
      parentPlugins: [new SelectionPlugin({ mode: parentMode })],
      childPlugins: [new SelectionPlugin({ mode: childMode })],
    });
  }

  it('a parent render does not wipe the child grid range selection', async () => {
    const nested = await mountNested('cell', 'range');
    const childCell = cell(nested, 1, 0);
    childCell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    childCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    childCell.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    await nextFrame(2);
    expect(childCell.classList.contains('selected')).toBe(true);
    expect(childCell.getAttribute('aria-selected')).toBe('true');

    // Any parent render re-runs the parent's selection paint pass.
    t.parent.requestRender();
    await nextFrame(2);

    expect(childCell.classList.contains('selected')).toBe(true);
    expect(childCell.getAttribute('aria-selected')).toBe('true');
  });

  it('parent row selection never marks a child row sharing the same index', async () => {
    const nested = await mountNested('row', 'row');
    const parentCell = cell(t.parent, 0, 0);
    parentCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await nextFrame();

    const parentRow = parentCell.closest('.data-grid-row')!;
    expect(parentRow.classList.contains('selected')).toBe(true);

    const childRow0 = cell(nested, 0, 0).closest('.data-grid-row')!;
    expect(childRow0.classList.contains('selected')).toBe(false);
    expect(childRow0.classList.contains('row-focus')).toBe(false);
    expect(childRow0.getAttribute('aria-selected')).not.toBe('true');
  });

  it('a parent render does not strip the child grid focus marker', async () => {
    const nested = await mountNested('row', 'range');
    const childCell = cell(nested, 0, 1);
    childCell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await nextFrame();
    expect(childCell.classList.contains('cell-focus')).toBe(true);

    // Parent row mode clears cell-focus on every pass — only for its own cells.
    t.parent.requestRender();
    await nextFrame(2);
    expect(childCell.classList.contains('cell-focus')).toBe(true);
  });

  it('a child data-change event does not clear parent selection', async () => {
    const nested = await mountNested('row', 'row');
    t.parent.dispatchEvent(
      new CustomEvent('data-change', {
        detail: { sourceRowCount: 3 },
        bubbles: true,
        composed: true,
      }),
    );
    const parentCell = cell(t.parent, 0, 0);
    parentCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await nextFrame();

    nested.dispatchEvent(
      new CustomEvent('data-change', {
        detail: { sourceRowCount: 1 },
        bubbles: true,
        composed: true,
      }),
    );
    await nextFrame();

    const selection = t.parent.getPluginByName('selection') as SelectionPlugin;
    expect(selection.getSelectedRowIndices()).toContain(0);
    expect(parentCell.closest('.data-grid-row')!.classList.contains('selected')).toBe(true);
  });

  it('a child contextmenu event does not open or prevent the parent fallback menu', async () => {
    const nested = await mountNested('range', 'range');
    const selection = t.parent.getPluginByName('selection') as SelectionPlugin | undefined;
    const parentOutsideCell = cell(t.parent, 2, 0);
    const parentAnchorCell = cell(t.parent, 0, 0);
    selection?.onCellClick({
      rowIndex: 0,
      colIndex: 0,
      column: { field: 'id' },
      field: 'id',
      value: 1,
      row: t.parent.rows[0],
      cellEl: parentAnchorCell,
      originalEvent: new MouseEvent('click', { bubbles: true }),
    });

    const parentEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    parentOutsideCell.dispatchEvent(parentEvent);
    expect(parentEvent.defaultPrevented).toBe(true);

    const childCell = cell(nested, 2, 0);
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    childCell.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
  });

  it('a child paste event is handled only by the child clipboard plugin', async () => {
    const nested = await mountNestedGrid(t.parent, {
      parentPlugins: [new SelectionPlugin({ mode: 'cell' }), new EditingPlugin(), new ClipboardPlugin()],
      childPlugins: [new SelectionPlugin({ mode: 'cell' }), new EditingPlugin(), new ClipboardPlugin()],
    });
    let parentPasteCount = 0;
    t.parent.addEventListener('paste', (event) => {
      if (event.target === t.parent) parentPasteCount++;
    });

    const childCell = cell(nested, 0, 0);
    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true }) as Event & {
      clipboardData: { getData: (type: string) => string };
    };
    pasteEvent.clipboardData = { getData: (type) => (type === 'text/plain' ? 'CHILD' : '') };
    childCell.dispatchEvent(pasteEvent);

    expect(pasteEvent.defaultPrevented).toBe(true);
    expect(parentPasteCount).toBe(0);
  });
});
