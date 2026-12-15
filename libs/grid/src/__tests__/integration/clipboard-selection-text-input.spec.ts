/**
 * Ctrl/⌘+C and Ctrl/⌘+A typed into a text-entry control inside the grid belong to
 * that control (#774): Clipboard must not overwrite the clipboard with the selected
 * range, and Selection must not select every row. Non-text controls (the selection
 * checkbox) keep the grid shortcuts.
 *
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, waitUpgrade } from '../../../test/helpers';
import '../../lib/core/grid';
import type { DataGridElement } from '../../lib/core/grid';
import { ClipboardPlugin } from '../../lib/plugins/clipboard';
import { SelectionPlugin } from '../../lib/plugins/selection';

type InputKind = 'text' | 'textarea' | 'contenteditable';

function createControl(kind: InputKind): HTMLElement {
  if (kind === 'textarea') return document.createElement('textarea');
  if (kind === 'contenteditable') {
    const el = document.createElement('div');
    el.contentEditable = 'true';
    return el;
  }
  const input = document.createElement('input');
  input.type = kind;
  return input;
}

async function setup(mode: 'row' | 'range', kind: InputKind, checkbox = false) {
  const grid = createGrid();
  grid.gridConfig = {
    columns: [
      { field: 'id', header: 'ID' },
      { field: 'name', header: 'Name', renderer: () => createControl(kind) },
    ],
    plugins: [new SelectionPlugin({ mode, checkbox }), new ClipboardPlugin()],
  };
  grid.rows = [
    { id: 0, name: 'a' },
    { id: 1, name: 'b' },
    { id: 2, name: 'c' },
  ];
  await waitUpgrade(grid);
  return grid;
}

function controlIn(grid: DataGridElement): HTMLElement {
  const cell = grid.querySelector('.data-grid-row .cell[data-col="1"]');
  const control = cell?.querySelector<HTMLElement>('input, textarea, [contenteditable]');
  if (!control) throw new Error('control not rendered');
  return control;
}

function press(target: HTMLElement, key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true, composed: true });
  target.dispatchEvent(event);
  return event;
}

describe('Ctrl+C / Ctrl+A inside a control in the grid (#774)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it.each(['text', 'textarea', 'contenteditable'] as const)('Ctrl+A in a %s control does not select all rows', async (kind) => {
    const grid = await setup('row', kind);
    const selection = grid.getPluginByName('selection')!;

    const event = press(controlIn(grid), 'a');

    expect(event.defaultPrevented).toBe(false);
    expect(selection.getSelectedRowIndices()).toEqual([]);
  });

  it.each(['text', 'textarea', 'contenteditable'] as const)('Ctrl+C in a %s control leaves the native copy alone', async (kind) => {
    const grid = await setup('range', kind);
    const clipboard = grid.getPluginByName('clipboard')!;
    const copySpy = vi.spyOn(clipboard, 'copy').mockResolvedValue('');
    grid.getPluginByName('selection')!.selectAll();

    const event = press(controlIn(grid), 'c');

    expect(event.defaultPrevented).toBe(false);
    expect(copySpy).not.toHaveBeenCalled();
  });

  it('Ctrl+A and Ctrl+C on the selection row checkbox still run the grid shortcuts', async () => {
    const grid = await setup('row', 'text', true);
    const selection = grid.getPluginByName('selection')!;
    const copySpy = vi.spyOn(grid.getPluginByName('clipboard')!, 'copy').mockResolvedValue('');
    const checkbox = grid.querySelector<HTMLElement>('.tbw-select-row-checkbox')!;

    expect(press(checkbox, 'a').defaultPrevented).toBe(true);
    expect(selection.getSelectedRowIndices()).toEqual([0, 1, 2]);

    expect(press(checkbox, 'c').defaultPrevented).toBe(true);
    expect(copySpy).toHaveBeenCalled();
  });
});
