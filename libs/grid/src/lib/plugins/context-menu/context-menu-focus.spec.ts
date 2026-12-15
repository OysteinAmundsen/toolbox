/**
 * ContextMenuPlugin focus restoration (#780).
 *
 * Closing a menu that holds focus returns it to the element that was focused when
 * the menu opened (normally the grid host), so arrow keys keep navigating the grid.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createGrid, waitUpgrade } from '../../../../test/helpers';
import '../../core/grid';
import type { DataGridElement } from '../../core/grid';
import type { GridPlugin } from '../../core/types';
import { FilteringPlugin } from '../filtering/filtering-plugin';
import { ContextMenuPlugin } from './context-menu-plugin';
import type { ContextMenuItem } from './types';

const DEFAULT_ITEMS: ContextMenuItem[] = [
  { id: 'act', name: 'Act', action: () => undefined },
  { id: 'more', name: 'More', subMenu: [{ id: 'sub', name: 'Sub', action: () => undefined }] },
];

describe('ContextMenu focus restoration (#780)', () => {
  let grid: DataGridElement;
  let plugin: ContextMenuPlugin;

  async function setup(items: ContextMenuItem[] = DEFAULT_ITEMS, plugins: GridPlugin[] = []): Promise<void> {
    document.body.innerHTML = '';
    grid = createGrid();
    grid.gridConfig = {
      columns: [{ field: 'id', header: 'ID' }],
      plugins: [...plugins, new ContextMenuPlugin({ items })],
    };
    grid.rows = Array.from({ length: 4 }, (_, i) => ({ id: i }));
    await waitUpgrade(grid);
    plugin = grid.getPluginByName('contextMenu') as ContextMenuPlugin;
  }

  function openWithKeyboard(): HTMLElement {
    grid.focus();
    grid._focusRow = 1;
    grid._focusCol = 0;
    grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }));
    const menu = document.querySelector<HTMLElement>('.tbw-context-menu');
    expect(menu).toBeTruthy();
    expect(menu!.contains(document.activeElement)).toBe(true);
    return menu!;
  }

  /** Focus a flyout parent item and open its flyout with ArrowRight, moving focus into it. */
  function openFlyout(menu: HTMLElement, id: string): void {
    const parent = menu.querySelector<HTMLElement>(`[data-id="${id}"]`)!;
    parent.focus();
    parent.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  }

  beforeEach(() => setup());

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('Escape returns focus to the grid', () => {
    const menu = openWithKeyboard();

    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

    expect(plugin.isMenuOpen()).toBe(false);
    expect(document.activeElement).toBe(grid);
  });

  it('activating an item returns focus to the grid', () => {
    const menu = openWithKeyboard();

    menu.querySelector<HTMLElement>('[data-id="act"]')!.click();

    expect(plugin.isMenuOpen()).toBe(false);
    expect(document.activeElement).toBe(grid);
  });

  it('activating a submenu item returns focus to the grid', () => {
    const menu = openWithKeyboard();
    openFlyout(menu, 'more');
    const sub = menu.querySelector<HTMLElement>('[data-id="sub"]')!;
    expect(document.activeElement).toBe(sub);

    sub.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

    expect(plugin.isMenuOpen()).toBe(false);
    expect(document.activeElement).toBe(grid);
  });

  it('does not steal focus that already left the menu', () => {
    openWithKeyboard();
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    outside.focus();

    plugin.hideMenu();

    expect(document.activeElement).toBe(outside);
  });

  it('falls back to the grid when the previously focused element is gone', () => {
    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    trigger.focus();
    plugin.showMenu(10, 10, { rowIndex: 0 });
    const menu = document.querySelector<HTMLElement>('.tbw-context-menu')!;
    menu.querySelector<HTMLElement>('[data-id="act"]')!.focus();
    trigger.remove();

    plugin.hideMenu();

    expect(document.activeElement).toBe(grid);
  });

  it('returns focus to a control inside a shadow root', () => {
    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'open' });
    const trigger = document.createElement('button');
    shadow.appendChild(trigger);
    document.body.appendChild(host);
    trigger.focus();
    plugin.showMenu(10, 10, { rowIndex: 0 });
    document.querySelector<HTMLElement>('.tbw-context-menu [data-id="act"]')!.focus();

    plugin.hideMenu();

    expect(shadow.activeElement).toBe(trigger);
  });

  it('returns focus when a subPanel removes its focused control before ctx.close()', async () => {
    await setup([
      {
        id: 'panel',
        name: 'Panel',
        subPanel: (container, ctx) => {
          const button = document.createElement('button');
          button.addEventListener('click', () => {
            button.remove();
            ctx.close();
          });
          container.appendChild(button);
        },
      },
    ]);
    const menu = openWithKeyboard();
    openFlyout(menu, 'panel');
    const button = menu.querySelector<HTMLButtonElement>('.tbw-context-menu-subpanel button')!;
    expect(document.activeElement).toBe(button);

    button.click();

    expect(plugin.isMenuOpen()).toBe(false);
    expect(document.activeElement).toBe(grid);
  });

  it('keeps focus a subPanel cleanup moved elsewhere', async () => {
    const outside = document.createElement('button');
    await setup([
      {
        id: 'panel',
        name: 'Panel',
        subPanel: (container) => {
          container.appendChild(document.createElement('input'));
          return () => outside.focus();
        },
      },
    ]);
    document.body.appendChild(outside);
    const menu = openWithKeyboard();
    openFlyout(menu, 'panel');
    expect(document.activeElement?.tagName).toBe('INPUT');

    plugin.hideMenu();

    expect(document.activeElement).toBe(outside);
  });

  it('Filters flyout Apply returns focus to the grid (FilteringPlugin)', async () => {
    await setup([], [new FilteringPlugin({ showInContextMenu: true })]);
    grid.focus();
    grid
      .querySelector('[part~="header-cell"][data-col="0"]')!
      .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
    const menu = document.querySelector<HTMLElement>('.tbw-context-menu')!;
    openFlyout(menu, 'filtering/open-filter-panel');
    const apply = menu.querySelector<HTMLButtonElement>('.tbw-filter-apply-btn')!;
    apply.focus();

    apply.click();

    expect(plugin.isMenuOpen()).toBe(false);
    expect(document.activeElement).toBe(grid);
  });
});
