import { bench, describe } from 'vitest';
import '../grid';
import type { DataGridElement } from '../grid';

interface BenchRow {
  id: number;
  value: number;
}

const rowCount = 1_000_000;
const rows = Array.from({ length: rowCount }, (_, id) => ({
  id,
  value: (id * 7919) % rowCount,
}));

const nextRenderedFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

for (const sorted of [false, true]) {
  const grid = document.createElement('tbw-grid') as DataGridElement<BenchRow>;
  grid.gridConfig = { columns: [{ field: 'id' }, { field: 'value' }] };
  grid.rows = rows;
  document.body.appendChild(grid);
  await grid.ready();
  if (sorted) {
    grid.sort('value', 'desc');
    await nextRenderedFrame();
  }

  describe(`gridConfig reassignment: ${rowCount} rows, ${sorted ? 'sorted' : 'unsorted'}`, () => {
    bench('same-content effective config', async () => {
      grid.gridConfig = { ...grid.gridConfig };
      await nextRenderedFrame();
      if (grid.rows.length !== rowCount || grid.rows[0].value !== (sorted ? rowCount - 1 : 0)) {
        throw new Error('Config reassignment changed the row model');
      }
    });
  });
}
