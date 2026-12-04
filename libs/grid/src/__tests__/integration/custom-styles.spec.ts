/**
 * Integration tests for #725 — `registerStyles` / `unregisterStyles` must keep
 * `document.adoptedStyleSheets` in sync with the grid's registry across
 * unregister, disconnect and reconnect.
 *
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it } from 'vitest';
import '../../lib/core/grid';
import type { DataGridElement } from '../../lib/core/grid';
import { waitUpgrade } from '../../../test/helpers';

async function mountGrid(): Promise<DataGridElement> {
  const grid = document.createElement('tbw-grid') as DataGridElement;
  document.body.appendChild(grid);
  grid.gridConfig = { columns: [{ field: 'id' }] };
  grid.rows = [{ id: 1 }];
  await waitUpgrade(grid);
  return grid;
}

describe('custom styles (#725)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    document.adoptedStyleSheets = [];
  });

  it('unregisterStyles removes the sheet from document.adoptedStyleSheets', async () => {
    const grid = await mountGrid();
    const foreign = new CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, foreign];

    grid.registerStyles('x', '.x { color: red; }');
    expect(document.adoptedStyleSheets).toHaveLength(2);

    grid.unregisterStyles('x');

    expect(document.adoptedStyleSheets).toEqual([foreign]);
    expect(grid.getRegisteredStyles()).toEqual([]);
  });

  it('disconnect un-adopts the sheets and reconnect re-adopts them without duplicates', async () => {
    const grid = await mountGrid();
    grid.registerStyles('x', '.x { color: red; }');
    const [sheet] = document.adoptedStyleSheets;

    grid.remove();
    expect(document.adoptedStyleSheets).toEqual([]);
    expect(grid.getRegisteredStyles()).toEqual(['x']);

    document.body.appendChild(grid);
    expect(document.adoptedStyleSheets).toEqual([sheet]);

    grid.registerStyles('x', '.x { color: blue; }');
    expect(document.adoptedStyleSheets).toEqual([sheet]);

    grid.remove();
    grid.unregisterStyles('x');
    document.body.appendChild(grid);
    expect(document.adoptedStyleSheets).toEqual([]);
  });

  it('styles registered before connect are adopted on connect', () => {
    const grid = document.createElement('tbw-grid') as DataGridElement;
    grid.registerStyles('x', '.x { color: red; }');
    expect(document.adoptedStyleSheets).toEqual([]);

    document.body.appendChild(grid);

    expect(document.adoptedStyleSheets).toHaveLength(1);
  });
});
