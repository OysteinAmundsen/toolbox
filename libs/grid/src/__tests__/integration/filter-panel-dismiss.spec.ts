/**
 * Integration tests: dismissing the header filter panel (#952).
 *
 * A right-click outside the panel fires `contextmenu`, never `click`, so it must close the panel
 * in state too. A header re-render while the panel is open must keep it anchored to its button.
 */
import { afterEach, describe, expect, it } from 'vitest';

import '../../index';
import '../../lib/features/context-menu';
import '../../lib/features/filtering';
import { nextFrame, waitUpgrade } from '../../../test/helpers';

async function createGrid() {
  const grid = document.createElement('tbw-grid') as any;
  grid.gridConfig = {
    columns: [
      { field: 'id', header: 'Id', filterable: false },
      { field: 'name', header: 'Name' },
    ],
    features: { filtering: true, contextMenu: true },
  };
  grid.rows = [
    { id: 1, name: 'Oslo' },
    { id: 2, name: 'Bergen' },
  ];
  document.body.appendChild(grid);
  await waitUpgrade(grid);
  return grid;
}

const filterButton = (grid: HTMLElement) =>
  grid.querySelector('[part~="header-cell"][data-col="1"] .tbw-filter-btn') as HTMLButtonElement;
const openPanel = () => document.body.querySelector(':scope > .tbw-filter-panel');

async function openNamePanel(grid: HTMLElement) {
  filterButton(grid).click();
  expect(openPanel()).not.toBeNull();
  // The outside-press listeners are installed on the next tick.
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function rightClick(target: Element) {
  target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
}

describe('Header filter panel dismissal (#952)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('closes on a right-click outside the panel', async () => {
    const grid = await createGrid();
    expect(filterButton(grid).getAttribute('aria-expanded')).toBe('false');
    await openNamePanel(grid);

    rightClick(grid.querySelector('[part~="cell"]') as Element);

    expect(openPanel()).toBeNull();
    expect(filterButton(grid).classList.contains('active')).toBe(false);

    // Hovering/re-rendering the header must not bring it back.
    grid.requestColumnsRender();
    await nextFrame(2);
    expect(openPanel()).toBeNull();
  });

  it('stays open on a right-click inside the panel or on its button', async () => {
    const grid = await createGrid();
    await openNamePanel(grid);

    rightClick(openPanel()!.firstElementChild ?? openPanel()!);
    rightClick(filterButton(grid));

    expect(openPanel()).not.toBeNull();
  });

  it('restores Escape focus across a queued header re-render', async () => {
    const grid = await createGrid();
    await openNamePanel(grid);

    openPanel()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    const closed = filterButton(grid);
    expect(openPanel()).toBeNull();
    expect(document.activeElement).toBe(closed);
    expect(closed.getAttribute('aria-expanded')).toBe('false');

    grid.requestColumnsRender();
    await nextFrame(2);

    const replacement = filterButton(grid);
    expect(openPanel()).toBeNull();
    expect(document.activeElement).toBe(replacement);
    expect(replacement.getAttribute('aria-expanded')).toBe('false');
    expect(replacement.classList.contains('active')).toBe(true);
  });

  it('keeps Escape focus through a style-only render and successive header rebuilds', async () => {
    const grid = await createGrid();
    await openNamePanel(grid);
    openPanel()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    const closed = filterButton(grid);

    grid.requestAfterRender();
    await nextFrame(2);
    expect(filterButton(grid)).toBe(closed);
    expect(document.activeElement).toBe(closed);
    expect(closed.classList.contains('active')).toBe(true);

    for (let i = 0; i < 2; i++) {
      const before = filterButton(grid);
      grid.requestColumnsRender();
      await nextFrame(2);
      expect(filterButton(grid)).not.toBe(before);
      expect(document.activeElement).toBe(filterButton(grid));
    }
  });

  it('does not steal focus back after it intentionally leaves the restored trigger', async () => {
    const grid = await createGrid();
    const outside = document.body.appendChild(document.createElement('input'));
    await openNamePanel(grid);
    openPanel()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

    outside.focus();
    await Promise.resolve();
    // With focus dropped to <body>, a still-armed restoration would pull it back to the trigger.
    outside.blur();
    grid.requestColumnsRender();
    await nextFrame(2);

    expect(document.activeElement).not.toBe(filterButton(grid));
  });

  it('cancels restoration when focus moved to another control while the trigger was detached', async () => {
    const grid = await createGrid();
    const outside = document.body.appendChild(document.createElement('input'));
    await openNamePanel(grid);
    openPanel()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

    filterButton(grid).remove();
    outside.focus();
    grid.requestColumnsRender();
    await nextFrame(2);
    expect(document.activeElement).toBe(outside);

    outside.blur();
    grid.requestColumnsRender();
    await nextFrame(2);
    expect(document.activeElement).not.toBe(filterButton(grid));
  });

  it('keeps the open panel anchored to its button across a header re-render', async () => {
    const grid = await createGrid();
    await openNamePanel(grid);

    grid.requestColumnsRender();
    await nextFrame(2);

    const button = filterButton(grid);
    expect(openPanel()).not.toBeNull();
    expect(button.classList.contains('active')).toBe(true);
    expect(button.isConnected).toBe(true);

    // A left click on the (possibly rebuilt) button still toggles the panel closed.
    button.click();
    expect(openPanel()).toBeNull();
    const closed = filterButton(grid);
    expect(closed.getAttribute('aria-expanded')).toBe('false');
    // Focus returns to the button, which stays visible (active) until it loses focus.
    expect(document.activeElement).toBe(closed);
    closed.blur();
    expect(closed.classList.contains('active')).toBe(false);
    closed.click();
    const reopened = filterButton(grid);
    expect(openPanel()).not.toBeNull();
    expect(reopened.getAttribute('aria-expanded')).toBe('true');
    reopened.blur();
    expect(reopened.classList.contains('active')).toBe(true);
  });

  it("ignores a nested grid's header cells when re-anchoring (grid-pitfalls #13)", async () => {
    const grid = await createGrid();
    const nested = await createGrid();
    grid.appendChild(nested);
    await waitUpgrade(nested);
    await openNamePanel(grid);

    grid.requestColumnsRender();
    await nextFrame(2);

    expect(filterButton(grid).classList.contains('active')).toBe(true);
    expect(nested.querySelector('.tbw-filter-btn.active')).toBeNull();
  });
});
