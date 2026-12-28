/**
 * Integration tests: an uncommitted row-edit draft survives the edit row moving to another index (#572).
 *
 * The row pool is positional (`_rowPool[i]` renders `_rows[start + i]`), so before the fix a moved
 * edit row landed on a different element and Editing re-injected editors from the committed row
 * data. `renderVisibleRows` now moves the element holding the live editors to the row's new slot.
 */
import { afterEach, describe, expect, it } from 'vitest';

import '../../index';
import '../../lib/features/editing';
import '../../lib/features/grouping-rows';
import '../../lib/features/responsive';
import { nextFrame, waitUpgrade } from '../../../test/helpers';

interface Row {
  id: string;
  name: string;
}

const settle = async () => {
  await nextFrame(2);
  // Let any scheduled `cancelActiveRowEdit` (setTimeout) run.
  await new Promise((r) => setTimeout(r, 20));
  await nextFrame();
};

async function createGrid(rows: Row[], getRowId: (r: Row) => string | undefined = (r) => r.id) {
  const grid = document.createElement('tbw-grid') as any;
  grid.gridConfig = {
    features: { editing: { mode: 'row' } },
    getRowId,
    columns: [
      { field: 'id', header: 'ID' },
      { field: 'name', header: 'Name', editable: true },
    ],
  };
  grid.rows = rows;
  document.body.appendChild(grid);
  await waitUpgrade(grid);
  return grid;
}

/** The rendered row element currently bound to `row`. */
const rowElOf = (grid: HTMLElement, row: Row) =>
  [...grid.querySelectorAll('.data-grid-row')].find((el) => (el as any).__rowDataRef === row) as
    HTMLElement | undefined;

const nameInputOf = (grid: HTMLElement, row: Row) =>
  rowElOf(grid, row)?.querySelector('.cell.editing[data-col="1"] input') as HTMLInputElement | null;

/** Start a row edit on `index` and type an uncommitted draft (input event only — no change/blur). */
async function editWithDraft(grid: any, index: number, draft: string): Promise<HTMLInputElement> {
  // The click that starts an edit puts the focus cursor on that row (beginBulkEdit alone doesn't).
  grid._focusRow = index;
  grid.getPluginByName('editing').beginBulkEdit(index);
  await settle();
  const input = nameInputOf(grid, grid._rows[index])!;
  expect(input).toBeTruthy();
  input.focus();
  input.value = draft;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return input;
}

/** The draft editor is the same live element, on `row`, at `index`, and no other row has an editor. */
function expectDraftOn(grid: any, row: Row, index: number, input: HTMLInputElement, draft: string): void {
  expect(grid._activeEditRows).toBe(index);
  expect(grid._rows[index]).toBe(row);
  expect(nameInputOf(grid, row)).toBe(input);
  expect(input.value).toBe(draft);
  expect(grid.querySelectorAll('.cell.editing').length).toBe(1);
  // Every cell — editing ones included — reports the new index to click handling.
  const cellRows = [...rowElOf(grid, row)!.querySelectorAll('.cell')].map((c) => c.getAttribute('data-row'));
  expect(new Set(cellRows)).toEqual(new Set([String(index)]));
  // Pool slot ↔ row index alignment holds for the edit row (findRenderedRowElement relies on it).
  expect(grid.findRenderedRowElement(index)).toBe(rowElOf(grid, row));
  // DOM order still matches row order.
  const ids = [...grid.querySelectorAll('.data-grid-row')].map(
    (el) => el.querySelector('.cell[data-col="0"]')?.textContent,
  );
  expect(ids).toEqual(grid._rows.map((r: Row) => r.id));
}

/** A grid over rows `a`, `b` (in that order). */
async function abGrid() {
  const a: Row = { id: 'a', name: 'A' };
  const b: Row = { id: 'b', name: 'B' };
  return { a, b, grid: await createGrid([a, b]) };
}

/** Edit `a` (index 0) with an uncommitted draft, then reassign `rows` as `[b, a]`. */
async function editAThenSwap() {
  const { a, b, grid } = await abGrid();
  const input = await editWithDraft(grid, 0, 'draft');
  grid.rows = [b, a];
  await settle();
  return { a, b, grid, input };
}

/** Press `key` in the (moved) editor and expect the row edit to close. */
async function closeWith(grid: any, input: HTMLInputElement, key: 'Enter' | 'Escape'): Promise<void> {
  input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  await settle();
  expect(grid._activeEditRows).toBe(-1);
  expect(grid.querySelectorAll('.cell.editing').length).toBe(0);
}

/** The grid's focus cursor and its single `cell-focus` ring are on `row` at `index`. */
function expectFocusCursorOn(grid: any, row: Row, index: number): void {
  expect(grid._focusRow).toBe(index);
  const ring = [...grid.querySelectorAll('.cell-focus')];
  expect(ring.length).toBe(1);
  expect(ring[0].closest('.data-grid-row')).toBe(rowElOf(grid, row));
}

const rowsOf = (count: number): Row[] => Array.from({ length: count }, (_, i) => ({ id: `r${i}`, name: `N${i}` }));

async function mount(mode: 'row' | 'grid', rows: Row[], features: object = {}, nameColumn: object = {}) {
  const grid = document.createElement('tbw-grid') as any;
  grid.gridConfig = {
    features: { editing: { mode, dirtyTracking: true }, ...features },
    getRowId: (r: Row) => r.id,
    columns: [
      { field: 'id', header: 'ID' },
      { field: 'name', header: 'Name', editable: true, ...nameColumn },
    ],
  };
  grid.rows = rows;
  document.body.appendChild(grid);
  await waitUpgrade(grid);
  return grid;
}

const inputOf = (grid: HTMLElement, row: Row) =>
  rowElOf(grid, row)?.querySelector<HTMLInputElement>('.cell.editing input') ?? null;

/** Open (row mode) and focus the editor of `row`, then type an uncommitted draft. */
async function typeDraft(grid: any, mode: 'row' | 'grid', row: Row): Promise<HTMLInputElement> {
  if (mode === 'row') grid.getPluginByName('editing').beginBulkEdit(grid._rows.indexOf(row));
  await settle();
  const input = inputOf(grid, row)!;
  input.focus();
  input.value = 'draft';
  return input;
}

describe('row-edit draft survives an index move (#572)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('keeps the draft when grid.rows is reassigned in a different order', async () => {
    const { a, b, grid, input } = await editAThenSwap();

    expectDraftOn(grid, a, 1, input, 'draft');
    expect(document.activeElement).toBe(input);
    expectFocusCursorOn(grid, a, 1);
    expect(a.name).toBe('A');
    expect(rowElOf(grid, b)?.textContent).toContain('B');
  });

  it('keeps the draft when the edit row moves up', async () => {
    const rows: Row[] = [
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
      { id: 'c', name: 'C' },
    ];
    const grid = await createGrid(rows);
    const c = rows[2];
    const input = await editWithDraft(grid, 2, 'draft');

    grid.rows = [c, rows[0], rows[1]];
    await settle();

    expectDraftOn(grid, c, 0, input, 'draft');
  });

  it('keeps the draft when a row is inserted above via insertRow()', async () => {
    const { a, grid } = await abGrid();
    const input = await editWithDraft(grid, 0, 'draft');

    const c: Row = { id: 'c', name: 'C' };
    await grid.insertRow(0, c, false);
    await settle();

    expectDraftOn(grid, a, 1, input, 'draft');
    expectFocusCursorOn(grid, a, 1);
    expect(rowElOf(grid, c)?.querySelector('input')).toBeNull();
  });

  it('keeps the draft when a row above is removed via removeRow()', async () => {
    const { b, grid } = await abGrid();
    const input = await editWithDraft(grid, 1, 'draft');

    await grid.removeRow(0, false);
    await settle();

    expectDraftOn(grid, b, 0, input, 'draft');
    expectFocusCursorOn(grid, b, 0);
  });

  it('keeps the edit on the moved row when its editor is clicked', async () => {
    const { a, b, grid, input } = await editAThenSwap();

    input.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();

    expectDraftOn(grid, a, 1, input, 'draft');
    expect(b.name).toBe('B');
  });

  it('commits with the moved index when the row has no id', async () => {
    const a: Row = { id: 'a', name: 'A' };
    const b: Row = { id: 'b', name: 'B' };
    const grid = await createGrid([a, b], () => undefined);
    const input = await editWithDraft(grid, 0, 'draft');
    grid.rows = [b, a];
    await settle();
    const commits: number[] = [];
    grid.on('cell-commit', (detail: { rowIndex: number }) => commits.push(detail.rowIndex));

    input.dispatchEvent(new FocusEvent('blur'));

    expect(commits).toEqual([1]);
    expect(a.name).toBe('draft');
    expect(rowElOf(grid, a)?.classList.contains('changed')).toBe(true);
    expect(rowElOf(grid, b)?.classList.contains('changed')).toBe(false);
  });

  it('commits the draft to the moved row on Enter and restores focus to it', async () => {
    const { a, b, grid, input } = await editAThenSwap();

    await closeWith(grid, input, 'Enter');

    expect(a.name).toBe('draft');
    expect(b.name).toBe('B');
    expectFocusCursorOn(grid, a, 1);
    expect(rowElOf(grid, a)?.contains(document.activeElement)).toBe(true);
  });

  it('reverts the moved row on Escape', async () => {
    const { a, b, grid, input } = await editAThenSwap();

    await closeWith(grid, input, 'Escape');

    expect(a.name).toBe('A');
    expect(b.name).toBe('B');
  });
});

/**
 * Editors commit on blur, and Firefox/WebKit (like happy-dom) fire no `blur` when a focused element is
 * removed, so the grid blurs an editor itself before its row leaves the DOM.
 */
describe('a focused draft is committed before its row leaves the DOM (#1058)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  const scrollToRow = async (grid: any, index: number) => {
    const scroller = grid._virtualization.container as HTMLElement;
    scroller.scrollTop = index * grid._virtualization.rowHeight;
    scroller.dispatchEvent(new Event('scroll'));
    await settle();
  };

  it.each(['row', 'grid'] as const)('when it is scrolled out of the window (%s mode)', async (mode) => {
    const rows = rowsOf(100);
    const grid = await mount(mode, rows);
    const input = await typeDraft(grid, mode, rows[0]);

    await scrollToRow(grid, 60);
    expect(input.isConnected).toBe(false);
    expect(rows.filter((r) => r.name === 'draft')).toEqual([rows[0]]);

    await scrollToRow(grid, 0);
    expect(inputOf(grid, rows[0])?.value).toBe('draft');
  });

  it('but not when the row is replaced in place, which keeps the editor until the edit is cancelled', async () => {
    const grid = await createGrid(rowsOf(2), () => undefined);
    await typeDraft(grid, 'row', grid._rows[0]);
    const commits: unknown[] = [];
    grid.on('cell-commit', (detail: unknown) => commits.push(detail));

    grid.rows = rowsOf(2);
    await settle();

    expect(commits).toEqual([]);
    expect(grid._activeEditRows).toBe(-1);
  });

  it('and keeps aria-rowcount current when the commit handler inserts a row while scrolling', async () => {
    const rows = rowsOf(100);
    const grid = await mount('grid', rows);
    grid.on('cell-commit', () => grid.insertRow(100, { id: 'new', name: 'New' }, false));
    await typeDraft(grid, 'grid', rows[0]);

    await scrollToRow(grid, 60);

    expect(grid._rows).toHaveLength(101);
    expect(grid.querySelector('[aria-rowcount]')?.getAttribute('aria-rowcount')).toBe('102');
  });

  it('still reverts the row when the edit is cancelled after scrolling back', async () => {
    const rows = rowsOf(100);
    const grid = await mount('row', rows);
    await typeDraft(grid, 'row', rows[0]);
    await scrollToRow(grid, 60);
    await scrollToRow(grid, 0);

    grid.getPluginByName('editing').cancelActiveRowEdit();

    expect(rows[0].name).toBe('N0');
  });

  it.each(['row', 'grid'] as const)('when a column visibility change rebuilds the body (%s mode)', async (mode) => {
    const rows = rowsOf(3);
    const grid = await mount(mode, rows);
    const input = await typeDraft(grid, mode, rows[1]);

    grid.setColumnVisible('id', false);
    await settle();

    expect(input.isConnected).toBe(false);
    expect(rows[1].name).toBe('draft');
    expect(inputOf(grid, rows[1])?.value).toBe('draft');
  });

  it('when the row pool shrinks', async () => {
    const rows = rowsOf(3);
    const grid = await mount('grid', rows);
    await typeDraft(grid, 'grid', rows[2]);

    grid.rows = [rows[0], rows[2]];
    await settle();

    expect(rows[2].name).toBe('draft');
    expect(inputOf(grid, rows[2])?.value).toBe('draft');
  });

  it('when a plugin renders another row into its element', async () => {
    const rows = rowsOf(4);
    const grid = await mount('grid', rows, {
      groupingRows: { groupOn: (r: Row) => (r === rows[0] ? 'first' : 'rest'), defaultExpanded: true },
    });
    await typeDraft(grid, 'grid', rows[0]);
    const rowEl = rowElOf(grid, rows[0])!;

    grid.getPluginByName('groupingRows').collapse('first');
    await settle();

    expect(rowEl.classList.contains('group-row')).toBe(true);
    expect(rows[0].name).toBe('draft');
  });

  it.each(['setResponsive', 'setCardRenderer'])('when a card replaces its cells (%s)', async (method) => {
    const rows = rowsOf(3);
    const cardRenderer = (r: Row) => Object.assign(document.createElement('div'), { textContent: r.name });
    const cardsLater = method === 'setCardRenderer';
    const grid = await mount('grid', rows, {
      responsive: { breakpoint: 0, cardRenderer: cardsLater ? undefined : cardRenderer },
    });
    const responsive = grid.getPluginByName('responsive');
    if (cardsLater) responsive.setResponsive(true);
    const input = await typeDraft(grid, 'grid', rows[1]);

    if (cardsLater) responsive.setCardRenderer(cardRenderer);
    else responsive.setResponsive(true);
    await settle();

    expect(input.isConnected).toBe(false);
    expect(rowElOf(grid, rows[1])?.textContent).toBe('draft');
  });

  it.each([
    { from: 3, to: 0 },
    { from: 0, to: 3 },
  ])('and shows it in the new editor when a grid-mode row moves from $from to $to', async ({ from, to }) => {
    const rows = rowsOf(4);
    const grid = await mount('grid', rows);
    await typeDraft(grid, 'grid', rows[from]);

    const moved = rows.filter((_, i) => i !== from);
    moved.splice(to, 0, rows[from]);
    grid.rows = moved;
    await settle();

    expect(rows[from].name).toBe('draft');
    expect(inputOf(grid, rows[from])?.value).toBe('draft');
  });

  const newRow: Row = { id: 'new', name: 'New' };
  it.each<{ change: string; rowCount: number; onCommit: (grid: any) => void }>([
    { change: 'removes a row', rowCount: 3, onCommit: (grid) => grid.removeRow(0, false) },
    { change: 'inserts a row', rowCount: 5, onCommit: (grid) => grid.insertRow(4, newRow, false) },
    { change: 'hides a column', rowCount: 4, onCommit: (grid) => grid.setColumnVisible('name', false) },
    {
      change: 'swaps a row',
      rowCount: 4,
      onCommit: (grid) => {
        grid.removeRow(1, false);
        grid.insertRow(3, newRow, false);
      },
    },
  ])('and renders every row when the commit handler $change', async ({ rowCount, onCommit }) => {
    const rows = rowsOf(4);
    const grid = await mount('grid', rows);
    const errors: unknown[] = [];
    const onError = (e: ErrorEvent) => errors.push(e.error);
    window.addEventListener('error', onError);
    grid.on('cell-commit', () => onCommit(grid));

    await typeDraft(grid, 'grid', rows[3]);

    grid.rows = [rows[3], rows[0], rows[1], rows[2]];
    await settle();
    window.removeEventListener('error', onError);

    expect(errors).toEqual([]);
    expect(rows[3].name).toBe('draft');
    const rendered = [...grid.querySelectorAll('.data-grid-row')];
    expect(rendered).toEqual(grid._rowPool);
    expect(rendered.map((el) => el.querySelector('.cell')?.textContent)).toEqual(grid._rows.map((r: Row) => r.id));
    expect(grid._rows).toHaveLength(rowCount);
  });
});

describe('an open editor of an externalView column survives a re-render of its row (#1066)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  const externalView = {
    component: {},
    mount: ({ placeholder, context }: { placeholder: HTMLElement; context: { value: unknown } }) => {
      placeholder.textContent = `view:${context.value}`;
    },
  };

  it.each(['row', 'grid'] as const)('when another row is updated (%s mode)', async (mode) => {
    const rows = rowsOf(4);
    const grid = await mount(mode, rows, {}, { externalView });
    const input = await typeDraft(grid, mode, rows[2]);

    grid.updateRow('r3', { name: 'updated' });
    await settle();

    expect(rows[3].name).toBe('updated');
    expect(inputOf(grid, rows[2])).toBe(input);
    expect(input.value).toBe('draft');
    expect(document.activeElement).toBe(input);
  });

  it('and gives way to the view when the edit closes', async () => {
    const rows = rowsOf(4);
    const grid = await mount('row', rows, {}, { externalView });
    const input = await typeDraft(grid, 'row', rows[2]);
    grid.updateRow('r3', { name: 'updated' });
    await settle();

    await closeWith(grid, input, 'Enter');

    expect(rowElOf(grid, rows[2])?.querySelector('[data-external-view]')?.textContent).toBe('view:draft');
  });

  it.each(['column', 'row'])('unless the %s stops being editable in grid mode', async (gate) => {
    const rows = rowsOf(4);
    let locked = false;
    const editable = (r: Row) => !(locked && r === rows[2]);
    const grid = await mount('grid', rows, {}, { externalView, editable: gate === 'column' ? editable : true });
    if (gate === 'row') {
      grid.gridConfig = { ...grid.gridConfig, rowEditable: editable };
      await settle();
    }
    expect(inputOf(grid, rows[2])).toBeTruthy();

    locked = true;
    grid.requestRender();
    await settle();

    expect(inputOf(grid, rows[2])).toBeNull();
    expect(rowElOf(grid, rows[2])?.querySelector('[data-external-view]')?.textContent).toBe('view:N2');
    expect(inputOf(grid, rows[1])).toBeTruthy();
  });

  it.each([
    { mode: 'row', column: 'plain' },
    { mode: 'row', column: 'externalView' },
    { mode: 'grid', column: 'plain' },
    { mode: 'grid', column: 'externalView' },
  ] as const)(
    'and commits its original value when typed back ($mode mode, $column column)',
    async ({ mode, column }) => {
      const rows = rowsOf(4);
      const grid = await mount(mode, rows, {}, column === 'plain' ? {} : { externalView });
      const input = await typeDraft(grid, mode, rows[2]);
      input.blur();
      grid.updateRow('r3', { name: 'updated' });
      await settle();
      expect(rows[2].name).toBe('draft');

      input.focus();
      input.value = 'N2';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.blur();
      expect(rows[2].name).toBe('N2');
    },
  );

  const blurWith = (input: HTMLInputElement, value = input.value) => {
    input.focus();
    if (value !== input.value) {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    input.blur();
  };

  it.each<{ state: string; name: string; prepare: (input: HTMLInputElement, grid: any) => void }>([
    { state: 'after opening', name: 'N2', prepare: () => undefined },
    { state: 'after opening empty', name: '', prepare: () => undefined },
    { state: 'after an accepted commit', name: 'N2', prepare: (input) => blurWith(input, 'draft') },
    { state: 'after a pushed value', name: 'N2', prepare: (_, grid) => grid.updateRow('r2', { name: 'pushed' }) },
    {
      state: 'after typing the value the row already had',
      name: 'N2',
      prepare: (input, grid) => {
        grid._rows[2].name = 'same';
        blurWith(input, 'same');
      },
    },
    {
      state: 'after typing back without a change',
      name: 'N2',
      prepare: (input) => {
        input.focus();
        for (input.value of ['draft', 'N2']) input.dispatchEvent(new Event('input', { bubbles: true }));
        input.blur();
      },
    },
  ])('and does not overwrite a newer row value when blurred untouched $state', async ({ name, prepare }) => {
    const rows = rowsOf(4);
    rows[2].name = name;
    const grid = await mount('grid', rows, {}, { externalView });
    prepare(inputOf(grid, rows[2])!, grid);
    rows[2].name = 'mutated in place';
    grid.requestRender();
    await settle();

    blurWith(inputOf(grid, rows[2])!);
    expect(rows[2].name).toBe('mutated in place');
  });

  it('and retries a vetoed commit on the next blur', async () => {
    const rows = rowsOf(4);
    const grid = await mount('grid', rows, {}, { externalView });
    let vetoes = 1;
    grid.addEventListener('cell-commit', (e: Event) => vetoes-- > 0 && e.preventDefault());
    const input = inputOf(grid, rows[2])!;

    blurWith(input, 'draft');
    expect(rows[2].name).toBe('N2');
    blurWith(input);
    expect(rows[2].name).toBe('draft');
  });

  it.each([
    { method: 'revertRow', column: 'plain' },
    { method: 'revertRow', column: 'externalView' },
    { method: 'revertAll', column: 'plain' },
    { method: 'revertAll', column: 'externalView' },
  ])('and shows the reverted value after $method ($column column)', async ({ method, column }) => {
    const rows = rowsOf(4);
    const grid = await mount('grid', rows, {}, column === 'plain' ? {} : { externalView });
    const input = await typeDraft(grid, 'grid', rows[2]);
    input.blur();
    expect(rows[2].name).toBe('draft');

    grid.getPluginByName('editing')[method]('r2');
    await settle();
    expect(inputOf(grid, rows[2])?.value).toBe('N2');

    // The blur commits whatever the editor holds.
    inputOf(grid, rows[2])!.focus();
    inputOf(grid, rows[2])!.blur();
    expect(rows[2].name).toBe('N2');
  });
});
