/**
 * Selection consumers read SelectionPlugin through the query bus (#747)
 *
 * ExportPlugin (`onlySelected`) and PinnedRowsPlugin (`selectedRows`) used to call a
 * `grid.getPluginState()` that no grid implemented, so on a real grid export always
 * wrote every row and the selected-count panel never appeared. Mocked specs hid it;
 * these run the real plugins together.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { nextFrame, waitUpgrade } from '../../../test/helpers';
import type { DataGridElement } from '../../lib/core/grid';
import { ExportPlugin } from '../../lib/plugins/export';
import { PinnedRowsPlugin } from '../../lib/plugins/pinned-rows';
import { SelectionPlugin } from '../../lib/plugins/selection';

const rows = [
  { id: 1, name: 'Alice' },
  { id: 2, name: 'Bob' },
  { id: 3, name: 'Charlie' },
  { id: 4, name: 'Dana' },
];

async function createGrid(plugins: unknown[]): Promise<DataGridElement> {
  await import('../../lib/core/grid');
  const grid = document.createElement('tbw-grid') as DataGridElement;
  grid.style.display = 'block';
  grid.style.height = '300px';
  grid.gridConfig = {
    columns: [
      { field: 'id', header: 'ID' },
      { field: 'name', header: 'Name' },
    ],
    plugins: plugins as never,
  };
  grid.rows = rows;
  document.body.appendChild(grid);
  await waitUpgrade(grid);
  await nextFrame();
  return grid;
}

describe('selection consumers via the query bus (#747)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('ExportPlugin onlySelected exports only the selected rows (row mode)', async () => {
    const selection = new SelectionPlugin({ mode: 'row' });
    const exporter = new ExportPlugin({ onlySelected: true });
    await createGrid([selection, exporter]);

    selection.selectRows([1, 3]);

    expect(exporter.export().map((r) => r.id)).toEqual([2, 4]);
  });

  it('ExportPlugin onlySelected follows range selections', async () => {
    const selection = new SelectionPlugin({ mode: 'range' });
    const exporter = new ExportPlugin({ onlySelected: true });
    await createGrid([selection, exporter]);

    selection.setRanges([{ from: { row: 1, col: 0 }, to: { row: 2, col: 1 } }]);

    expect(exporter.export().map((r) => r.id)).toEqual([2, 3]);
  });

  it('ExportPlugin onlySelected exports every row when nothing is selected', async () => {
    const exporter = new ExportPlugin({ onlySelected: true });
    await createGrid([new SelectionPlugin({ mode: 'row' }), exporter]);

    expect(exporter.export()).toHaveLength(rows.length);
  });

  it('PinnedRowsPlugin reports and renders the selected row count', async () => {
    const selection = new SelectionPlugin({ mode: 'row' });
    const pinned = new PinnedRowsPlugin();
    const grid = await createGrid([selection, pinned]);

    expect(pinned.getContext().selectedRows).toBe(0);
    expect(grid.querySelector('.tbw-status-panel-selected-count')).toBeNull();

    selection.selectRows([0, 2]);
    await nextFrame();
    await nextFrame();

    expect(pinned.getContext().selectedRows).toBe(2);
    expect(grid.querySelector('.tbw-status-panel-selected-count')?.textContent).toBe('Selected: 2');
  });
});
