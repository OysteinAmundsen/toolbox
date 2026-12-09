import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { ContextMenuPlugin } from './context-menu-plugin';
import {
  buildMenuItems,
  collapseSeparators,
  createMenuElement,
  disposeMenu,
  focusFirstMenuItem,
  isItemDisabled,
  positionMenu,
  setupMenuKeyboard,
} from './menu';
import type { ContextMenuConfig, ContextMenuItem, ContextMenuParams, ContextMenuSubPanelContext } from './types';

/**
 * Creates mock context menu params for testing.
 */
function createMockParams(overrides: Partial<ContextMenuParams> = {}): ContextMenuParams {
  return {
    row: { id: 1, name: 'Test Row' },
    rowIndex: 0,
    column: { field: 'name', header: 'Name' },
    columnIndex: 0,
    field: 'name',
    value: 'Test Row',
    isHeader: false,
    event: new MouseEvent('contextmenu'),
    selectedRows: [],
    ...overrides,
  };
}

describe('contextMenu', () => {
  describe('buildMenuItems', () => {
    it('should return items from array directly', () => {
      const items: ContextMenuItem[] = [
        { id: 'item1', name: 'Item 1' },
        { id: 'item2', name: 'Item 2' },
      ];
      const params = createMockParams();

      const result = buildMenuItems(items, params);

      expect(result).toHaveLength(2);
      expect(result[0].id).toBe('item1');
      expect(result[1].id).toBe('item2');
    });

    it('should call function and return items', () => {
      const itemsFactory = vi.fn().mockReturnValue([{ id: 'dynamic1', name: 'Dynamic 1' }]);
      const params = createMockParams();

      const result = buildMenuItems(itemsFactory, params);

      expect(itemsFactory).toHaveBeenCalledWith(params);
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('dynamic1');
    });

    it('should filter items with hidden: true', () => {
      const items: ContextMenuItem[] = [
        { id: 'visible', name: 'Visible' },
        { id: 'hidden', name: 'Hidden', hidden: true },
        { id: 'also-visible', name: 'Also Visible' },
      ];
      const params = createMockParams();

      const result = buildMenuItems(items, params);

      expect(result).toHaveLength(2);
      expect(result.find((i) => i.id === 'hidden')).toBeUndefined();
    });

    it('should filter items with hidden function returning true', () => {
      const items: ContextMenuItem[] = [
        { id: 'visible', name: 'Visible' },
        {
          id: 'conditionally-hidden',
          name: 'Conditionally Hidden',
          hidden: (p) => p.isHeader,
        },
      ];

      // Test when isHeader is false
      const bodyParams = createMockParams({ isHeader: false });
      const resultBody = buildMenuItems(items, bodyParams);
      expect(resultBody).toHaveLength(2);

      // Test when isHeader is true
      const headerParams = createMockParams({ isHeader: true });
      const resultHeader = buildMenuItems(items, headerParams);
      expect(resultHeader).toHaveLength(1);
      expect(resultHeader[0].id).toBe('visible');
    });

    it('should keep items with hidden: false', () => {
      const items: ContextMenuItem[] = [{ id: 'item1', name: 'Item 1', hidden: false }];
      const params = createMockParams();

      const result = buildMenuItems(items, params);

      expect(result).toHaveLength(1);
    });

    it('should keep items with hidden function returning false', () => {
      const items: ContextMenuItem[] = [
        {
          id: 'item1',
          name: 'Item 1',
          hidden: () => false,
        },
      ];
      const params = createMockParams();

      const result = buildMenuItems(items, params);

      expect(result).toHaveLength(1);
    });
  });

  describe('collapseSeparators', () => {
    it('should remove consecutive separators', () => {
      const items: ContextMenuItem[] = [
        { id: 'item1', name: 'Item 1' },
        { id: 'sep1', name: '', separator: true },
        { id: 'sep2', name: '', separator: true },
        { id: 'sep3', name: '', separator: true },
        { id: 'item2', name: 'Item 2' },
      ];

      const result = collapseSeparators(items);

      expect(result).toHaveLength(3);
      expect(result[0].id).toBe('item1');
      expect(result[1].separator).toBe(true);
      expect(result[2].id).toBe('item2');
    });

    it('should remove leading separators', () => {
      const items: ContextMenuItem[] = [
        { id: 'sep1', name: '', separator: true },
        { id: 'item1', name: 'Item 1' },
      ];

      const result = collapseSeparators(items);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('item1');
    });

    it('should remove trailing separators', () => {
      const items: ContextMenuItem[] = [
        { id: 'item1', name: 'Item 1' },
        { id: 'sep1', name: '', separator: true },
      ];

      const result = collapseSeparators(items);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('item1');
    });

    it('should handle empty array', () => {
      const result = collapseSeparators([]);
      expect(result).toHaveLength(0);
    });

    it('should handle separator-only array', () => {
      const items: ContextMenuItem[] = [
        { id: 'sep1', name: '', separator: true },
        { id: 'sep2', name: '', separator: true },
      ];

      const result = collapseSeparators(items);

      expect(result).toHaveLength(0);
    });

    it('should keep valid single separators between items', () => {
      const items: ContextMenuItem[] = [
        { id: 'item1', name: 'Item 1' },
        { id: 'sep1', name: '', separator: true },
        { id: 'item2', name: 'Item 2' },
      ];

      const result = collapseSeparators(items);

      expect(result).toHaveLength(3);
      expect(result[1].separator).toBe(true);
    });

    describe('group headers', () => {
      const ids = (items: ContextMenuItem[]) => items.map((i) => i.id);

      it('keeps a leading group header', () => {
        const items: ContextMenuItem[] = [
          { id: 'h1', name: '', separator: true, label: 'Cell' },
          { id: 'item1', name: 'Item 1' },
        ];

        expect(ids(collapseSeparators(items))).toEqual(['h1', 'item1']);
      });

      it('treats an empty-string label as a plain separator', () => {
        const items: ContextMenuItem[] = [
          { id: 'h1', name: '', separator: true, label: '' },
          { id: 'item1', name: 'Item 1' },
        ];

        expect(ids(collapseSeparators(items))).toEqual(['item1']);
      });

      it('drops a trailing group header', () => {
        const items: ContextMenuItem[] = [
          { id: 'item1', name: 'Item 1' },
          { id: 'h1', name: '', separator: true, label: 'Row' },
        ];

        expect(ids(collapseSeparators(items))).toEqual(['item1']);
      });

      it('lets a group header absorb a preceding plain separator', () => {
        const items: ContextMenuItem[] = [
          { id: 'item1', name: 'Item 1' },
          { id: 'sep', name: '', separator: true },
          { id: 'h1', name: '', separator: true, label: 'Row' },
          { id: 'item2', name: 'Item 2' },
        ];

        expect(ids(collapseSeparators(items))).toEqual(['item1', 'h1', 'item2']);
      });

      it('drops a header whose group is empty (followed by another header)', () => {
        const items: ContextMenuItem[] = [
          { id: 'h1', name: '', separator: true, label: 'Cell' },
          { id: 'h2', name: '', separator: true, label: 'Row' },
          { id: 'item1', name: 'Item 1' },
        ];

        expect(ids(collapseSeparators(items))).toEqual(['h2', 'item1']);
      });

      it('drops a header whose group is empty (followed by a plain separator)', () => {
        const items: ContextMenuItem[] = [
          { id: 'item1', name: 'Item 1' },
          { id: 'h1', name: '', separator: true, label: 'Row' },
          { id: 'sep', name: '', separator: true },
          { id: 'item2', name: 'Item 2' },
        ];

        expect(ids(collapseSeparators(items))).toEqual(['item1', 'sep', 'item2']);
      });

      it('drops a leading header with an empty group without leaving a leading plain separator', () => {
        const items: ContextMenuItem[] = [
          { id: 'h1', name: '', separator: true, label: 'Cell' },
          { id: 'sep', name: '', separator: true },
          { id: 'item1', name: 'Item 1' },
        ];

        expect(ids(collapseSeparators(items))).toEqual(['item1']);
      });

      it('collapses groups whose items were all hidden by buildMenuItems', () => {
        const params = createMockParams();
        const items: ContextMenuItem[] = [
          { id: 'h-cell', name: '', separator: true, label: 'Cell' },
          { id: 'reset', name: 'Reset', hidden: () => true },
          { id: 'h-row', name: '', separator: true, label: 'Row' },
          { id: 'edit', name: 'Edit' },
          { id: 'h-rows', name: '', separator: true, label: '3 selected rows' },
          { id: 'delete', name: 'Delete', hidden: true },
        ];

        expect(ids(collapseSeparators(buildMenuItems(items, params)))).toEqual(['h-row', 'edit']);
      });
    });
  });

  describe('isItemDisabled', () => {
    let params: ContextMenuParams;

    beforeEach(() => {
      params = createMockParams();
    });

    it('should return false when disabled is undefined', () => {
      const item: ContextMenuItem = { id: 'test', name: 'Test' };

      expect(isItemDisabled(item, params)).toBe(false);
    });

    it('should return true when disabled is true', () => {
      const item: ContextMenuItem = { id: 'test', name: 'Test', disabled: true };

      expect(isItemDisabled(item, params)).toBe(true);
    });

    it('should return false when disabled is false', () => {
      const item: ContextMenuItem = { id: 'test', name: 'Test', disabled: false };

      expect(isItemDisabled(item, params)).toBe(false);
    });

    it('should call function and return result when disabled is a function', () => {
      const disabledFn = vi.fn().mockReturnValue(true);
      const item: ContextMenuItem = {
        id: 'test',
        name: 'Test',
        disabled: disabledFn,
      };

      const result = isItemDisabled(item, params);

      expect(disabledFn).toHaveBeenCalledWith(params);
      expect(result).toBe(true);
    });

    it('should evaluate disabled function based on params', () => {
      const item: ContextMenuItem = {
        id: 'test',
        name: 'Test',
        disabled: (p) => p.rowIndex < 0,
      };

      // Row context - should be enabled
      expect(isItemDisabled(item, createMockParams({ rowIndex: 0 }))).toBe(false);

      // Header context - should be disabled
      expect(isItemDisabled(item, createMockParams({ rowIndex: -1 }))).toBe(true);
    });
  });

  describe('createMenuElement', () => {
    let params: ContextMenuParams;
    let onAction: Mock<(item: ContextMenuItem) => void>;

    beforeEach(() => {
      params = createMockParams();
      onAction = vi.fn<(item: ContextMenuItem) => void>();
    });

    it('should create a menu element with correct role', () => {
      const items: ContextMenuItem[] = [{ id: 'test', name: 'Test' }];

      const menu = createMenuElement(items, params, onAction);

      expect(menu.tagName).toBe('DIV');
      expect(menu.className).toBe('tbw-context-menu');
      expect(menu.getAttribute('role')).toBe('menu');
    });

    it('should render menu items with correct structure', () => {
      const items: ContextMenuItem[] = [
        { id: 'item1', name: 'Item 1' },
        { id: 'item2', name: 'Item 2' },
      ];

      const menu = createMenuElement(items, params, onAction);
      const menuItems = menu.querySelectorAll('.tbw-context-menu-item');

      expect(menuItems).toHaveLength(2);
      expect(menuItems[0].getAttribute('role')).toBe('menuitem');
      expect(menuItems[0].getAttribute('data-id')).toBe('item1');
    });

    it('should render separator items correctly', () => {
      const items: ContextMenuItem[] = [
        { id: 'item1', name: 'Item 1' },
        { id: 'sep1', name: '', separator: true },
        { id: 'item2', name: 'Item 2' },
      ];

      const menu = createMenuElement(items, params, onAction);
      const separators = menu.querySelectorAll('.tbw-context-menu-separator');
      const menuItems = menu.querySelectorAll('.tbw-context-menu-item');

      expect(separators).toHaveLength(1);
      expect(separators[0].getAttribute('role')).toBe('separator');
      expect(menuItems).toHaveLength(2);
    });

    it('should render group headers as labelled, non-focusable separators', () => {
      const items: ContextMenuItem[] = [
        { id: 'item1', name: 'Item 1' },
        { id: 'group1', name: 'ignored', separator: true, label: 'Group 1' },
        { id: 'item2', name: 'Item 2' },
        { id: 'sep', name: '', separator: true },
        { id: 'item3', name: 'Item 3' },
      ];

      const menu = createMenuElement(items, params, onAction);
      const separators = menu.querySelectorAll('.tbw-context-menu-separator');
      const header = menu.querySelector('.tbw-context-menu-group-header');

      expect(separators).toHaveLength(2);
      expect(header).toBe(separators[0]);
      expect(header?.getAttribute('role')).toBe('separator');
      expect(header?.getAttribute('aria-label')).toBe('Group 1');
      expect(header?.hasAttribute('tabindex')).toBe(false);
      expect(header?.querySelector('.tbw-context-menu-group-label')?.textContent).toBe('Group 1');
      expect(separators[1].classList.contains('tbw-context-menu-group-header')).toBe(false);
      expect(separators[1].hasAttribute('aria-label')).toBe(false);
      expect(menu.querySelectorAll('[role="menuitem"]')).toHaveLength(3);
    });

    it('should not count a group header label toward the icon column', () => {
      const items: ContextMenuItem[] = [
        { id: 'group1', name: '', separator: true, label: 'Group 1', icon: '📋' },
        { id: 'item1', name: 'Item 1' },
      ];

      const menu = createMenuElement(items, params, onAction);

      expect(menu.querySelectorAll('.tbw-context-menu-icon')).toHaveLength(0);
    });

    it('should render icon when provided', () => {
      const items: ContextMenuItem[] = [{ id: 'test', name: 'Test', icon: '📋' }];

      const menu = createMenuElement(items, params, onAction);
      const icon = menu.querySelector('.tbw-context-menu-icon');

      expect(icon).not.toBeNull();
      expect(icon?.innerHTML).toBe('📋');
    });

    it('keeps an empty data-icon element so a CSS icon binding renders it (#934)', () => {
      const items: ContextMenuItem[] = [{ id: 'f', name: 'Filters', icon: '<span data-icon="filter"></span>' }];

      const menu = createMenuElement(items, params, onAction);

      expect(menu.querySelector('.tbw-context-menu-icon > [data-icon="filter"]:empty')).not.toBeNull();
    });

    it('should add icon placeholder when at least one item has an icon', () => {
      const items: ContextMenuItem[] = [
        { id: 'with-icon', name: 'With Icon', icon: '📋' },
        { id: 'without-icon', name: 'Without Icon' },
      ];

      const menu = createMenuElement(items, params, onAction);
      const icons = menu.querySelectorAll('.tbw-context-menu-icon');

      // Both items should have icon elements
      expect(icons).toHaveLength(2);
      // First has the real icon
      expect(icons[0].innerHTML).toBe('📋');
      // Second has a placeholder
      expect(icons[1].innerHTML).toBe('&nbsp;');
    });

    it('should not add icon placeholder when no items have icons', () => {
      const items: ContextMenuItem[] = [
        { id: 'item1', name: 'Item 1' },
        { id: 'item2', name: 'Item 2' },
      ];

      const menu = createMenuElement(items, params, onAction);
      const icons = menu.querySelectorAll('.tbw-context-menu-icon');

      expect(icons).toHaveLength(0);
    });

    it('should sanitize icon HTML to prevent XSS', () => {
      const items: ContextMenuItem[] = [{ id: 'xss', name: 'XSS', icon: '<img src=x onerror="alert(1)">' }];

      const menu = createMenuElement(items, params, onAction);
      const icon = menu.querySelector('.tbw-context-menu-icon');

      expect(icon).not.toBeNull();
      // onerror attribute should be stripped by sanitizeHTML
      expect(icon?.innerHTML).not.toContain('onerror');
    });

    it('should sanitize script tags in icon', () => {
      const items: ContextMenuItem[] = [{ id: 'xss', name: 'XSS', icon: '<script>alert(1)</script>📋' }];

      const menu = createMenuElement(items, params, onAction);
      const icon = menu.querySelector('.tbw-context-menu-icon');

      expect(icon).not.toBeNull();
      expect(icon?.innerHTML).not.toContain('<script');
      expect(icon?.innerHTML).toContain('📋');
    });

    it('should render shortcut string as a single kbd element', () => {
      const items: ContextMenuItem[] = [{ id: 'test', name: 'Test', shortcut: 'Enter' }];

      const menu = createMenuElement(items, params, onAction);
      const shortcut = menu.querySelector('.tbw-context-menu-shortcut');

      expect(shortcut).not.toBeNull();
      expect(shortcut?.textContent).toBe('Enter');
      const kbds = shortcut?.querySelectorAll('kbd');
      expect(kbds).toHaveLength(1);
      expect(kbds?.[0].textContent).toBe('Enter');
    });

    it('should render shortcut array as key combo with + separators', () => {
      const items: ContextMenuItem[] = [{ id: 'test', name: 'Test', shortcut: ['Ctrl', 'C'] }];

      const menu = createMenuElement(items, params, onAction);
      const shortcut = menu.querySelector('.tbw-context-menu-shortcut');

      expect(shortcut).not.toBeNull();
      expect(shortcut?.textContent).toBe('Ctrl+C');
      const kbds = shortcut?.querySelectorAll('kbd');
      expect(kbds).toHaveLength(2);
      expect(kbds?.[0].textContent).toBe('Ctrl');
      expect(kbds?.[1].textContent).toBe('C');
    });

    it('should render label correctly', () => {
      const items: ContextMenuItem[] = [{ id: 'test', name: 'My Action' }];

      const menu = createMenuElement(items, params, onAction);
      const label = menu.querySelector('.tbw-context-menu-label');

      expect(label?.textContent).toBe('My Action');
    });

    it('should mark disabled items correctly', () => {
      const items: ContextMenuItem[] = [
        { id: 'enabled', name: 'Enabled' },
        { id: 'disabled', name: 'Disabled', disabled: true },
      ];

      const menu = createMenuElement(items, params, onAction);
      const menuItems = menu.querySelectorAll('.tbw-context-menu-item');

      expect(menuItems[0].classList.contains('disabled')).toBe(false);
      expect(menuItems[1].classList.contains('disabled')).toBe(true);
      expect(menuItems[1].getAttribute('aria-disabled')).toBe('true');
    });

    it('should add custom CSS class when provided', () => {
      const items: ContextMenuItem[] = [{ id: 'test', name: 'Test', cssClass: 'custom-class' }];

      const menu = createMenuElement(items, params, onAction);
      const menuItem = menu.querySelector('.tbw-context-menu-item');

      expect(menuItem?.classList.contains('custom-class')).toBe(true);
    });

    it('should set the title attribute from item.title', () => {
      const menu = createMenuElement([{ id: 'test', name: 'Show only "Ac…"', title: 'Acme Corporation' }], params, onAction);
      expect(menu.querySelector<HTMLElement>('.tbw-context-menu-item')?.title).toBe('Acme Corporation');
    });

    it('should render submenu arrow when subMenu is provided', () => {
      const items: ContextMenuItem[] = [
        {
          id: 'parent',
          name: 'Parent',
          subMenu: [{ id: 'child', name: 'Child' }],
        },
      ];

      const menu = createMenuElement(items, params, onAction);
      const arrow = menu.querySelector('.tbw-context-menu-arrow');

      expect(arrow).not.toBeNull();
      expect(arrow?.getAttribute('data-icon')).toBe('submenu-arrow');
    });

    it('should call onAction when item with action is clicked', () => {
      const action = vi.fn();
      const items: ContextMenuItem[] = [{ id: 'test', name: 'Test', action }];

      const menu = createMenuElement(items, params, onAction);
      const menuItem = menu.querySelector('.tbw-context-menu-item');

      menuItem?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(onAction).toHaveBeenCalledWith(items[0]);
    });

    it('should not call onAction for disabled items', () => {
      const action = vi.fn();
      const items: ContextMenuItem[] = [{ id: 'test', name: 'Test', action, disabled: true }];

      const menu = createMenuElement(items, params, onAction);
      const menuItem = menu.querySelector('.tbw-context-menu-item');

      menuItem?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(onAction).not.toHaveBeenCalled();
    });

    it('should not call onAction for items with subMenu', () => {
      const action = vi.fn();
      const items: ContextMenuItem[] = [
        {
          id: 'parent',
          name: 'Parent',
          action,
          subMenu: [{ id: 'child', name: 'Child' }],
        },
      ];

      const menu = createMenuElement(items, params, onAction);
      const menuItem = menu.querySelector('.tbw-context-menu-item');

      menuItem?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(onAction).not.toHaveBeenCalled();
    });

    it('should handle empty items array', () => {
      const items: ContextMenuItem[] = [];

      const menu = createMenuElement(items, params, onAction);

      expect(menu.children).toHaveLength(0);
    });

    it('should render custom submenu arrow when provided as string', () => {
      const items: ContextMenuItem[] = [
        {
          id: 'parent',
          name: 'Parent',
          subMenu: [{ id: 'child', name: 'Child' }],
        },
      ];

      const menu = createMenuElement(items, params, onAction, '→');
      const arrow = menu.querySelector('.tbw-context-menu-arrow');

      expect(arrow).not.toBeNull();
      expect(arrow?.innerHTML).toBe('→');
    });

    it('should render custom submenu arrow when provided as HTMLElement', () => {
      const customArrow = document.createElement('span');
      customArrow.className = 'custom-arrow-icon';
      customArrow.textContent = '>';

      const items: ContextMenuItem[] = [
        {
          id: 'parent',
          name: 'Parent',
          subMenu: [{ id: 'child', name: 'Child' }],
        },
      ];

      const menu = createMenuElement(items, params, onAction, customArrow);
      const arrow = menu.querySelector('.tbw-context-menu-arrow');
      const clonedArrow = arrow?.querySelector('.custom-arrow-icon');

      expect(arrow).not.toBeNull();
      expect(clonedArrow).not.toBeNull();
      expect(clonedArrow?.textContent).toBe('>');
    });

    describe('submenu hover interactions', () => {
      /** Render a menu with one parent item holding `subMenu`, hover it, and return the parent + rendered submenu. */
      function openSubmenu(subMenu: ContextMenuItem[]) {
        const menu = createMenuElement([{ id: 'parent', name: 'Parent', subMenu }], params, onAction);
        const parentItem = menu.querySelector('.tbw-context-menu-item') as HTMLElement;
        parentItem.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
        return { parentItem, subMenu: parentItem.querySelector<HTMLElement>('.tbw-context-submenu') };
      }

      it('should show submenu on mouseenter', () => {
        const { subMenu } = openSubmenu([{ id: 'child', name: 'Child Item' }]);

        expect(subMenu).not.toBeNull();
        expect(subMenu?.classList.contains('tbw-context-menu')).toBe(true);
      });

      it('should remove submenu on mouseleave', () => {
        const { parentItem, subMenu } = openSubmenu([{ id: 'child', name: 'Child' }]);
        expect(subMenu).not.toBeNull();

        parentItem.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true }));
        expect(parentItem.querySelector('.tbw-context-submenu')).toBeNull();
      });

      it('should not create duplicate submenu on repeated mouseenter', () => {
        const { parentItem } = openSubmenu([{ id: 'child', name: 'Child' }]);

        parentItem.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
        parentItem.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));

        expect(parentItem.querySelectorAll('.tbw-context-submenu')).toHaveLength(1);
      });

      it('should position submenu correctly', () => {
        const { parentItem, subMenu } = openSubmenu([{ id: 'child', name: 'Child' }]);

        expect(subMenu?.style.position).toBe('absolute');
        expect(subMenu?.style.left).toBe('100%');
        expect(subMenu?.style.top).toBe('0px');
        expect(parentItem.style.position).toBe('relative');
      });

      it('should filter hidden items in submenu', () => {
        const { subMenu } = openSubmenu([
          { id: 'visible', name: 'Visible' },
          { id: 'hidden', name: 'Hidden', hidden: true },
        ]);

        const subMenuItems = subMenu?.querySelectorAll('.tbw-context-menu-item');
        expect(subMenuItems).toHaveLength(1);
        expect(subMenuItems?.[0].getAttribute('data-id')).toBe('visible');
      });

      it('should render group headers and collapse empty groups in submenu', () => {
        const { subMenu } = openSubmenu([
          { id: 'h-empty', name: '', separator: true, label: 'Empty' },
          { id: 'hidden', name: 'Hidden', hidden: true },
          { id: 'h-full', name: '', separator: true, label: 'Full' },
          { id: 'visible', name: 'Visible' },
          { id: 'trailing', name: '', separator: true },
        ]);

        const separators = subMenu?.querySelectorAll('.tbw-context-menu-separator');
        expect(separators).toHaveLength(1);
        expect(separators?.[0].getAttribute('aria-label')).toBe('Full');
        expect(subMenu?.lastElementChild?.getAttribute('data-id')).toBe('visible');
      });
    });

    describe('flyouts (#922)', () => {
      let menu: HTMLElement;
      const key = (target: HTMLElement, k: string) =>
        target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      const flyoutOf = (item: HTMLElement) =>
        item.querySelector<HTMLElement>(':scope > .tbw-context-submenu, :scope > .tbw-context-menu-subpanel');

      function render(items: ContextMenuItem[], onClose = vi.fn()) {
        menu = createMenuElement(items, params, onAction, undefined, onClose);
        document.body.appendChild(menu);
        setupMenuKeyboard(menu, onClose);
        const item = (id: string) => menu.querySelector<HTMLElement>(`[data-id="${id}"]`) as HTMLElement;
        return { item, onClose };
      }

      afterEach(() => {
        menu?.remove();
      });

      it('marks flyout parents with aria-haspopup and toggles aria-expanded', () => {
        const { item } = render([
          { id: 'list', name: 'List', subMenu: [{ id: 'c', name: 'C' }] },
          { id: 'panel', name: 'Panel', subPanel: vi.fn() },
        ]);
        expect(item('list').getAttribute('aria-haspopup')).toBe('menu');
        expect(item('panel').getAttribute('aria-haspopup')).toBe('dialog');
        expect(item('list').getAttribute('aria-expanded')).toBe('false');

        item('list').dispatchEvent(new MouseEvent('mouseenter'));
        expect(item('list').getAttribute('aria-expanded')).toBe('true');
      });

      it('opens a list flyout with ArrowRight, focuses its first item, and ArrowLeft returns focus', () => {
        const { item } = render([{ id: 'p', name: 'P', subMenu: [{ id: 'c1', name: 'C1' }, { id: 'c2', name: 'C2' }] }]);
        item('p').focus();

        key(item('p'), 'ArrowRight');
        const child = menu.querySelector<HTMLElement>('[data-id="c1"]');
        expect(document.activeElement).toBe(child);

        key(child as HTMLElement, 'ArrowDown');
        expect(document.activeElement).toBe(menu.querySelector('[data-id="c2"]'));

        key(document.activeElement as HTMLElement, 'ArrowLeft');
        expect(flyoutOf(item('p'))).toBeNull();
        expect(document.activeElement).toBe(item('p'));
      });

      it('opens a nested flyout two levels deep by keyboard and by click', () => {
        const { item } = render([
          { id: 'p', name: 'P', subMenu: [{ id: 'q', name: 'Q', subMenu: [{ id: 'c', name: 'C', action: vi.fn() }] }] },
        ]);
        item('p').focus();
        key(item('p'), 'ArrowRight');
        expect(document.activeElement).toBe(item('q'));

        key(item('q'), 'ArrowRight');
        expect(flyoutOf(item('q'))).not.toBeNull();
        expect(document.activeElement).toBe(item('c'));

        key(item('c'), 'ArrowLeft');
        expect(flyoutOf(item('q'))).toBeNull();
        item('q').dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(flyoutOf(item('q'))).not.toBeNull();
      });

      it('navigates only the items of the menu that owns focus', () => {
        const { item } = render([
          { id: 'p', name: 'P', subMenu: [{ id: 'c1', name: 'C1' }] },
          { id: 'q', name: 'Q', action: vi.fn() },
        ]);
        item('p').focus();
        key(item('p'), 'ArrowRight');

        // One child only → ArrowDown wraps onto itself instead of leaking into the root menu.
        key(document.activeElement as HTMLElement, 'ArrowDown');
        expect(document.activeElement).toBe(menu.querySelector('[data-id="c1"]'));
      });

      it('Escape closes the innermost flyout first, then the menu', () => {
        const { item, onClose } = render([{ id: 'p', name: 'P', subMenu: [{ id: 'c', name: 'C' }] }]);
        item('p').focus();
        key(item('p'), 'Enter');
        expect(flyoutOf(item('p'))).not.toBeNull();

        key(document.activeElement as HTMLElement, 'Escape');
        expect(flyoutOf(item('p'))).toBeNull();
        expect(onClose).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(item('p'));

        key(item('p'), 'Escape');
        expect(onClose).toHaveBeenCalledTimes(1);
      });

      it('clicking a flyout parent opens it without triggering an action or bubbling to the document', () => {
        const { item } = render([{ id: 'p', name: 'P', action: vi.fn(), subMenu: [{ id: 'c', name: 'C' }] }]);
        const docClick = vi.fn();
        document.addEventListener('click', docClick);

        item('p').dispatchEvent(new MouseEvent('click', { bubbles: true }));

        expect(flyoutOf(item('p'))).not.toBeNull();
        expect(onAction).not.toHaveBeenCalled();
        expect(docClick).not.toHaveBeenCalled();
        document.removeEventListener('click', docClick);
      });

      it('does not open the flyout of a disabled parent', () => {
        const { item } = render([{ id: 'p', name: 'P', disabled: true, subMenu: [{ id: 'c', name: 'C' }] }]);
        item('p').dispatchEvent(new MouseEvent('mouseenter'));
        expect(flyoutOf(item('p'))).toBeNull();
      });

      it('keeps a flyout open on mouseleave while focus is inside it, and closes it when a sibling is hovered', () => {
        const { item } = render([
          {
            id: 'p',
            name: 'P',
            subPanel: (container) => {
              container.appendChild(document.createElement('input'));
            },
          },
          { id: 'q', name: 'Q', action: vi.fn() },
        ]);
        item('p').dispatchEvent(new MouseEvent('mouseenter'));
        flyoutOf(item('p'))?.querySelector('input')?.focus();

        item('p').dispatchEvent(new MouseEvent('mouseleave'));
        expect(flyoutOf(item('p'))).not.toBeNull();

        item('q').dispatchEvent(new MouseEvent('mouseenter'));
        expect(flyoutOf(item('p'))).toBeNull();
      });

      it('opening a flyout by keyboard closes the flyout a sibling left open', () => {
        const { item } = render([
          { id: 'a', name: 'A', subMenu: [{ id: 'a1', name: 'A1', disabled: true }] },
          { id: 'b', name: 'B', subMenu: [{ id: 'b1', name: 'B1' }] },
        ]);
        item('a').focus();
        key(item('a'), 'Enter'); // nothing enabled inside → focus stays on A
        key(item('a'), 'ArrowDown');
        key(item('b'), 'ArrowRight');

        expect(flyoutOf(item('a'))).toBeNull();
        expect(flyoutOf(item('b'))).not.toBeNull();
      });

      it('ArrowLeft closes the focused item’s own open flyout when it has no enabled items', () => {
        const { item } = render([{ id: 'p', name: 'P', subMenu: [{ id: 'c', name: 'C', disabled: true }] }]);
        item('p').focus();
        key(item('p'), 'Enter');
        expect(flyoutOf(item('p'))).not.toBeNull();

        key(item('p'), 'ArrowLeft');

        expect(flyoutOf(item('p'))).toBeNull();
        expect(document.activeElement).toBe(item('p'));
      });

      it('skips unfocusable controls when moving focus into a subPanel', () => {
        const { item } = render([
          {
            id: 'p',
            name: 'P',
            subPanel: (container) => {
              const unfocusable = document.createElement('input');
              unfocusable.focus = () => undefined; // e.g. inside a hidden section
              container.append(unfocusable, document.createElement('input'));
            },
          },
        ]);
        item('p').focus();

        key(item('p'), 'ArrowRight');

        expect(document.activeElement).toBe(flyoutOf(item('p'))?.querySelectorAll('input')[1]);
      });

      it('a panel control that handles Enter with ctx.back() does not reopen the flyout', () => {
        const { item } = render([
          {
            id: 'p',
            name: 'P',
            subPanel: (container, ctx) => {
              const back = document.createElement('button');
              back.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') ctx.back();
              });
              container.appendChild(back);
            },
          },
        ]);
        item('p').focus();
        key(item('p'), 'Enter');
        const back = flyoutOf(item('p'))?.querySelector('button') as HTMLElement;
        expect(document.activeElement).toBe(back);

        key(back, 'Enter');

        expect(flyoutOf(item('p'))).toBeNull();
        expect(document.activeElement).toBe(item('p'));
      });

      it('Escape closes a hover-opened flyout while focus stays on its parent, before the menu', () => {
        const { item, onClose } = render([{ id: 'p', name: 'P', subMenu: [{ id: 'c', name: 'C' }] }]);
        item('p').focus();
        item('p').dispatchEvent(new MouseEvent('mouseenter'));

        key(item('p'), 'Escape');
        expect(flyoutOf(item('p'))).toBeNull();
        expect(onClose).not.toHaveBeenCalled();

        key(item('p'), 'Escape');
        expect(onClose).toHaveBeenCalledTimes(1);
      });

      it('Escape closes a submenu without enabled items first', () => {
        const { item, onClose } = render([
          { id: 'p', name: 'P', subMenu: [{ id: 'c', name: 'C', disabled: true }] },
        ]);
        item('p').focus();
        key(item('p'), 'Enter');
        expect(flyoutOf(item('p'))).not.toBeNull();
        expect(document.activeElement).toBe(item('p'));

        key(item('p'), 'Escape');

        expect(flyoutOf(item('p'))).toBeNull();
        expect(onClose).not.toHaveBeenCalled();
      });

      it('renders a subPanel into a labelled dialog and focuses its first control when opened by keyboard', () => {
        const subPanel = vi.fn((container: HTMLElement) => {
          container.appendChild(document.createElement('input'));
        });
        const { item } = render([{ id: 'p', name: 'Filter', subPanel }]);
        item('p').focus();

        key(item('p'), 'ArrowRight');

        const panel = flyoutOf(item('p')) as HTMLElement;
        expect(panel.classList.contains('tbw-context-menu-subpanel')).toBe(true);
        expect(panel.getAttribute('role')).toBe('dialog');
        expect(panel.getAttribute('aria-label')).toBe('Filter');
        expect(subPanel).toHaveBeenCalledTimes(1);
        expect(document.activeElement).toBe(panel.querySelector('input'));
      });

      it('subPanel keys stay with the content; Escape steps back to the parent item', () => {
        const { item, onClose } = render([
          {
            id: 'p',
            name: 'P',
            subPanel: (container) => {
              container.appendChild(document.createElement('input'));
            },
          },
        ]);
        item('p').focus();
        key(item('p'), 'Enter');
        const input = flyoutOf(item('p'))?.querySelector('input') as HTMLInputElement;

        const arrow = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
        input.dispatchEvent(arrow);
        expect(arrow.defaultPrevented).toBe(false);

        key(input, 'Escape');
        expect(flyoutOf(item('p'))).toBeNull();
        expect(onClose).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(item('p'));
      });

      it('runs the subPanel cleanup once when the flyout closes, and on disposeMenu', () => {
        const cleanupA = vi.fn();
        const cleanupB = vi.fn();
        const { item } = render([
          { id: 'a', name: 'A', subPanel: () => cleanupA },
          { id: 'b', name: 'B', subPanel: () => cleanupB },
        ]);

        item('a').dispatchEvent(new MouseEvent('mouseenter'));
        item('a').dispatchEvent(new MouseEvent('mouseleave'));
        expect(cleanupA).toHaveBeenCalledTimes(1);

        item('b').dispatchEvent(new MouseEvent('mouseenter'));
        disposeMenu(menu);
        expect(cleanupB).toHaveBeenCalledTimes(1);
        expect(menu.isConnected).toBe(false);
        disposeMenu(menu);
        expect(cleanupB).toHaveBeenCalledTimes(1);
      });

      it('hands subPanel renderers close() for the whole menu and back() for the flyout', () => {
        let ctx: ContextMenuSubPanelContext | undefined;
        const { item, onClose } = render([{ id: 'p', name: 'P', subPanel: (_c, c) => void (ctx = c) }]);
        item('p').dispatchEvent(new MouseEvent('mouseenter'));

        ctx?.back();
        expect(flyoutOf(item('p'))).toBeNull();
        expect(document.activeElement).toBe(item('p'));

        item('p').dispatchEvent(new MouseEvent('mouseenter'));
        ctx?.close();
        expect(onClose).toHaveBeenCalledTimes(1);
      });

      it('makes a closed panel’s ctx a no-op, so a late async call cannot close what opened since', () => {
        const contexts: ContextMenuSubPanelContext[] = [];
        const { item, onClose } = render([{ id: 'p', name: 'P', subPanel: (_c, c) => void contexts.push(c) }]);
        item('p').dispatchEvent(new MouseEvent('mouseenter'));
        item('p').dispatchEvent(new MouseEvent('mouseleave'));
        item('p').dispatchEvent(new MouseEvent('mouseenter'));
        const [stale] = contexts;

        stale.back();
        stale.close();

        expect(flyoutOf(item('p'))).not.toBeNull();
        expect(onClose).not.toHaveBeenCalled();
      });

      it('re-positions a subPanel when its content resizes after rendering', () => {
        let notify: () => void = () => undefined;
        const disconnect = vi.fn();
        const observe = vi.fn();
        vi.stubGlobal(
          'ResizeObserver',
          class {
            constructor(cb: () => void) {
              notify = cb;
            }
            observe = observe;
            disconnect = disconnect;
          },
        );
        const { item } = render([{ id: 'p', name: 'P', subPanel: vi.fn() }]);
        item('p').dispatchEvent(new MouseEvent('mouseenter'));
        const panel = flyoutOf(item('p')) as HTMLElement;
        expect(observe).toHaveBeenCalledWith(panel);
        expect(panel.style.left).toBe('100%');

        // Content arrives later and now overflows the right edge → flips.
        const vw = window.innerWidth;
        vi.spyOn(item('p'), 'getBoundingClientRect').mockReturnValue({ top: 0, left: vw - 300, right: vw - 100 } as DOMRect);
        const rect = vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue({ width: 200, height: 100 } as DOMRect);
        notify();
        expect(panel.style.left).toBe('auto');
        expect(panel.style.right).toBe('100%');

        // Shrinks back → the flip is undone, not stacked onto `right`.
        rect.mockReturnValue({ width: 50, height: 100 } as DOMRect);
        notify();
        expect(panel.style.left).toBe('100%');
        expect(panel.style.right).toBe('');

        item('p').dispatchEvent(new MouseEvent('mouseleave'));
        expect(disconnect).toHaveBeenCalledTimes(1);
        vi.unstubAllGlobals();
      });

      it('still runs the cleanup of a subPanel that closes the menu while rendering', () => {
        const cleanup = vi.fn();
        const { item } = render(
          [
            {
              id: 'p',
              name: 'P',
              subPanel: (_c, ctx) => {
                ctx.close();
                return cleanup;
              },
            },
          ],
          vi.fn(() => disposeMenu(menu)),
        );

        item('p').dispatchEvent(new MouseEvent('mouseenter'));

        expect(cleanup).toHaveBeenCalledTimes(1);
      });

      it('flips a flyout to the left and shifts it up when it would overflow the viewport', () => {
        const { item } = render([{ id: 'p', name: 'P', subMenu: [{ id: 'c', name: 'C' }] }]);
        const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
          top: window.innerHeight - 50,
          bottom: window.innerHeight + 150,
          left: window.innerWidth - 20,
          right: window.innerWidth + 180,
          width: 200,
          height: 200,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        } as DOMRect);

        item('p').dispatchEvent(new MouseEvent('mouseenter'));
        rect.mockRestore();

        const flyout = flyoutOf(item('p')) as HTMLElement;
        expect(flyout.style.left).toBe('auto');
        expect(flyout.style.right).toBe('100%');
        expect(flyout.style.top).toBe('-150px');
      });

      it('caps a flyout taller than the viewport at its height and scrolls inside', () => {
        let notify: () => void = () => undefined;
        vi.stubGlobal(
          'ResizeObserver',
          class {
            constructor(cb: () => void) {
              notify = cb;
            }
            observe = vi.fn();
            disconnect = vi.fn();
          },
        );
        const { item } = render([{ id: 'p', name: 'P', subPanel: vi.fn() }]);
        const vh = window.innerHeight;
        vi.spyOn(item('p'), 'getBoundingClientRect').mockReturnValue({ top: 120, left: 0, right: 100 } as DOMRect);
        item('p').dispatchEvent(new MouseEvent('mouseenter'));
        const panel = flyoutOf(item('p')) as HTMLElement;
        const rect = vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue({ width: 100, height: vh + 200 } as DOMRect);

        notify();
        expect(panel.style.maxHeight).toBe(`${vh}px`);
        expect(panel.style.overflowY).toBe('auto');
        expect(panel.style.top).toBe('-120px');

        // Content shrinks to fit → the cap is lifted again.
        rect.mockReturnValue({ width: 100, height: 50 } as DOMRect);
        notify();
        expect(panel.style.maxHeight).toBe('');
        expect(panel.style.overflowY).toBe('');
        vi.unstubAllGlobals();
      });

      it('clamps a flyout inside the viewport, overlapping its parent, when neither side has room', () => {
        const { item } = render([{ id: 'p', name: 'P', subMenu: [{ id: 'c', name: 'C' }] }]);
        const vw = window.innerWidth;
        const width = vw - 100; // fits the viewport, but neither beside x=100–260
        vi.spyOn(item('p'), 'getBoundingClientRect').mockReturnValue({ top: 0, left: 100, right: 260 } as DOMRect);
        const proto = vi
          .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
          .mockReturnValue({ width, height: 50 } as DOMRect);

        item('p').dispatchEvent(new MouseEvent('mouseenter'));
        proto.mockRestore();

        const flyout = flyoutOf(item('p')) as HTMLElement;
        // Viewport x = max(0, vw - width) = 100 → relative to the parent's left (100) = 0px.
        expect(flyout.style.left).toBe(`${Math.max(0, vw - width) - 100}px`);
        expect(flyout.style.right).toBe('');
      });

      it('a panel control calling ctx.back() closes the flyout without it reopening', () => {
        const { item } = render([
          {
            id: 'p',
            name: 'P',
            subPanel: (container, ctx) => {
              const back = document.createElement('button');
              back.textContent = 'Back';
              back.addEventListener('click', () => ctx.back());
              container.appendChild(back);
            },
          },
        ]);
        item('p').dispatchEvent(new MouseEvent('mouseenter'));

        flyoutOf(item('p'))?.querySelector('button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

        expect(flyoutOf(item('p'))).toBeNull();
        expect(item('p').getAttribute('aria-expanded')).toBe('false');
        expect(document.activeElement).toBe(item('p'));
      });
    });
  });

  describe('positionMenu', () => {
    let menu: HTMLElement;

    beforeEach(() => {
      menu = document.createElement('div');
      menu.style.width = '200px';
      menu.style.height = '150px';
      document.body.appendChild(menu);
    });

    afterEach(() => {
      menu.remove();
    });

    it('should set fixed positioning', () => {
      positionMenu(menu, 100, 100);

      expect(menu.style.position).toBe('fixed');
    });

    it('should set high z-index for top-layer behavior', () => {
      positionMenu(menu, 100, 100);

      expect(menu.style.zIndex).toBe('10000');
    });

    it('should set visibility to visible', () => {
      positionMenu(menu, 100, 100);

      expect(menu.style.visibility).toBe('visible');
    });

    it('should position menu at specified coordinates', () => {
      // Mock viewport large enough
      Object.defineProperty(window, 'innerWidth', { value: 1920, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: 1080, configurable: true });

      positionMenu(menu, 200, 300);

      expect(menu.style.left).toBe('200px');
      expect(menu.style.top).toBe('300px');
    });

    it('should flip menu left when overflowing right edge', () => {
      Object.defineProperty(window, 'innerWidth', { value: 500, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: 500, configurable: true });

      // Mock getBoundingClientRect
      vi.spyOn(menu, 'getBoundingClientRect').mockReturnValue({
        width: 200,
        height: 150,
        left: 450,
        top: 100,
        right: 650,
        bottom: 250,
        x: 450,
        y: 100,
        toJSON: () => ({}),
      });

      positionMenu(menu, 450, 100);

      // Should flip to left (450 - 200 = 250)
      expect(menu.style.left).toBe('250px');
    });

    it('should flip menu up when overflowing bottom edge', () => {
      Object.defineProperty(window, 'innerWidth', { value: 500, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: 500, configurable: true });

      vi.spyOn(menu, 'getBoundingClientRect').mockReturnValue({
        width: 200,
        height: 150,
        left: 100,
        top: 400,
        right: 300,
        bottom: 550,
        x: 100,
        y: 400,
        toJSON: () => ({}),
      });

      positionMenu(menu, 100, 400);

      // Should flip up (400 - 150 = 250)
      expect(menu.style.top).toBe('250px');
    });

    it('should not go negative on left edge', () => {
      Object.defineProperty(window, 'innerWidth', { value: 500, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: 500, configurable: true });

      vi.spyOn(menu, 'getBoundingClientRect').mockReturnValue({
        width: 200,
        height: 150,
        left: 50,
        top: 100,
        right: 250,
        bottom: 250,
        x: 50,
        y: 100,
        toJSON: () => ({}),
      });

      // x would flip to -150, but should clamp to 0
      positionMenu(menu, 50, 100);

      const left = parseInt(menu.style.left, 10);
      expect(left).toBeGreaterThanOrEqual(0);
    });

    it('should not go negative on top edge', () => {
      Object.defineProperty(window, 'innerWidth', { value: 500, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: 500, configurable: true });

      vi.spyOn(menu, 'getBoundingClientRect').mockReturnValue({
        width: 200,
        height: 150,
        left: 100,
        top: 50,
        right: 300,
        bottom: 200,
        x: 100,
        y: 50,
        toJSON: () => ({}),
      });

      // y would flip to -100, but should clamp to 0
      positionMenu(menu, 100, 50);

      const top = parseInt(menu.style.top, 10);
      expect(top).toBeGreaterThanOrEqual(0);
    });
  });

  describe('syncSelectionOnContextMenu', () => {
    /**
     * Creates a mock grid with a configurable query function for testing
     * the selection sync behavior.
     */
    function createMockGridForPlugin(queryFn: (...args: unknown[]) => unknown[] = () => []) {
      const grid = document.createElement('div');
      grid.className = 'tbw-grid';

      const container = document.createElement('div');
      container.className = 'tbw-grid-root';
      grid.appendChild(container);

      Object.assign(grid, {
        rows: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }],
        columns: [{ field: 'id' }],
        gridConfig: {},
        effectiveConfig: {},
        focusRow: 0,
        focusCol: 0,
        disconnectSignal: new AbortController().signal,
        requestRender: vi.fn(),
        requestAfterRender: vi.fn(),
        forceLayout: vi.fn().mockResolvedValue(undefined),
        getPlugin: vi.fn(),
        getPluginByName: vi.fn(),
        query: vi.fn(queryFn),
        queryPlugins: vi.fn().mockReturnValue([]),
        _hostElement: grid,
      });

      grid.dispatchEvent = vi.fn();
      return grid;
    }

    afterEach(() => {
      document.body.innerHTML = '';
    });

    it('should return empty array when rowIndex is negative', () => {
      const plugin = new ContextMenuPlugin();
      const grid = createMockGridForPlugin();
      plugin.attach(grid as never);

      expect(plugin['syncSelectionOnContextMenu'](-1, 0)).toEqual([]);
    });

    it('should return [rowIndex] when no selection plugin is loaded', () => {
      // query returns empty array (no plugin responded)
      const plugin = new ContextMenuPlugin();
      const grid = createMockGridForPlugin(() => []);
      plugin.attach(grid as never);

      expect(plugin['syncSelectionOnContextMenu'](2, 1)).toEqual([2]);
    });

    it('should target the invoked cell and return the synced selection when it covers the row', () => {
      const plugin = new ContextMenuPlugin();
      const query = vi.fn((type: unknown, _context?: unknown) =>
        type === 'selectContextMenuTarget' ? [[0, 2, 3]] : [],
      );
      const grid = createMockGridForPlugin(query);
      plugin.attach(grid as never);

      expect(plugin['syncSelectionOnContextMenu'](2, 1)).toEqual([0, 2, 3]);
      expect(query).toHaveBeenCalledWith('selectContextMenuTarget', { rowIndex: 2, colIndex: 1 });
    });

    it('should fall back to [rowIndex] when the target row could not be selected', () => {
      const plugin = new ContextMenuPlugin();
      // e.g. `isSelectable` rejected the row — the selection plugin reports nothing for it
      const grid = createMockGridForPlugin((type: unknown) => (type === 'selectContextMenuTarget' ? [[]] : []));
      plugin.attach(grid as never);

      expect(plugin['syncSelectionOnContextMenu'](3, 0)).toEqual([3]);
    });
  });

  describe('collectPluginItems', () => {
    function createMockGrid(queryFn: (...args: unknown[]) => unknown[] = () => []) {
      const grid = document.createElement('div');
      Object.assign(grid, {
        rows: [],
        columns: [],
        gridConfig: {},
        effectiveConfig: {},
        focusRow: 0,
        focusCol: 0,
        disconnectSignal: new AbortController().signal,
        requestRender: vi.fn(),
        requestAfterRender: vi.fn(),
        forceLayout: vi.fn().mockResolvedValue(undefined),
        getPlugin: vi.fn(),
        getPluginByName: vi.fn(),
        query: vi.fn(queryFn),
        queryPlugins: vi.fn().mockReturnValue([]),
        _hostElement: grid,
      });
      grid.dispatchEvent = vi.fn();
      return grid;
    }

    afterEach(() => {
      document.body.innerHTML = '';
    });

    it('should collect items from plugin query responses', () => {
      const plugin = new ContextMenuPlugin();
      const grid = createMockGrid((type: unknown) => {
        if (type === 'getContextMenuItems') {
          return [
            [
              {
                id: 'hide',
                label: 'Hide Column',
                icon: '👁',
                order: 30,
                action: () => {
                  /* noop */
                },
              },
            ],
            [
              {
                id: 'clear-filter',
                label: 'Clear Filter',
                icon: '✕',
                order: 20,
                action: () => {
                  /* noop */
                },
              },
            ],
          ];
        }
        return [];
      });
      plugin.attach(grid as never);

      const params = createMockParams({ isHeader: true });
      const result = plugin['collectPluginItems'](params);

      // Should be sorted by order (20 before 30), with separator between groups
      expect(result.length).toBeGreaterThanOrEqual(2);
      const nonSeparators = result.filter((i) => !i.separator);
      expect(nonSeparators[0].id).toBe('clear-filter');
      expect(nonSeparators[1].id).toBe('hide');
    });

    it('should return empty array when no plugins respond', () => {
      const plugin = new ContextMenuPlugin();
      const grid = createMockGrid(() => []);
      plugin.attach(grid as never);

      const params = createMockParams({ isHeader: true });
      const result = plugin['collectPluginItems'](params);

      expect(result).toEqual([]);
    });

    it('should filter out non-array responses', () => {
      const plugin = new ContextMenuPlugin();
      const grid = createMockGrid((type: unknown) => {
        if (type === 'getContextMenuItems') return [undefined, null, 'invalid'];
        return [];
      });
      plugin.attach(grid as never);

      const params = createMockParams({ isHeader: true });
      const result = plugin['collectPluginItems'](params);

      expect(result).toEqual([]);
    });
  });

  describe('plugin item composition (#922)', () => {
    const noop = () => undefined;

    function attachWith(responses: unknown[], config: ContextMenuConfig = {}) {
      const plugin = new ContextMenuPlugin(config);
      const grid = document.createElement('div');
      Object.assign(grid, {
        rows: [],
        columns: [],
        gridConfig: {},
        effectiveConfig: {},
        disconnectSignal: new AbortController().signal,
        requestRender: vi.fn(),
        requestAfterRender: vi.fn(),
        getPluginByName: vi.fn(),
        query: vi.fn((type: unknown) => (type === 'getContextMenuItems' ? responses : [])),
        _hostElement: grid,
      });
      plugin.attach(grid as never);
      return plugin;
    }

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('renders plugin items as one ordered block with no per-band separators', () => {
      const plugin = attachWith([
        [{ id: 'move', label: 'Move', order: 50, action: noop }],
        [{ id: 'hide', label: 'Hide', order: 30, action: noop }],
        [{ id: 'pin', label: 'Pin', order: 40, action: noop }],
      ]);
      vi.spyOn(console, 'warn').mockImplementation(noop);

      const result = plugin['collectPluginItems'](createMockParams({ isHeader: true }));

      expect(result.map((i) => i.id)).toEqual(['hide', 'pin', 'move']);
      plugin.detach();
    });

    it('warns once (TBW026) when one plugin contributes several top-level items, without dropping any', () => {
      const plugin = attachWith([
        [
          { id: 'x/a', label: 'A', action: noop },
          { id: 'x/sep', label: '', separator: true, action: noop },
          { id: 'x/b', label: 'B', action: noop },
        ],
        [{ id: 'y/only', label: 'Only', action: noop }],
      ]);
      const warn = vi.spyOn(console, 'warn').mockImplementation(noop);
      const params = createMockParams({ isHeader: true });

      const result = plugin['collectPluginItems'](params);
      plugin['collectPluginItems'](params);

      expect(result.filter((i) => !i.separator)).toHaveLength(3);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain('TBW026');
      expect(warn.mock.calls[0][0]).toContain('x/a, x/b');
      plugin.detach();
    });

    it('does not warn for a single item that nests its actions', () => {
      const plugin = attachWith([
        [{ id: 'p', label: 'P', action: noop, subMenu: [{ id: 'c1', label: 'C1', action: noop }, { id: 'c2', label: 'C2', action: noop }] }],
      ]);
      const warn = vi.spyOn(console, 'warn').mockImplementation(noop);

      plugin['collectPluginItems'](createMockParams({ isHeader: true }));

      expect(warn).not.toHaveBeenCalled();
      plugin.detach();
    });

    it("pluginItemLayout: 'flat' expands subMenus inline in their band, with dividers between bands", () => {
      const subPanel = vi.fn();
      const plugin = attachWith(
        [
          [
            {
              id: 'pin',
              label: 'Pin',
              order: 40,
              action: noop,
              subMenu: [
                { id: 'pin-left', label: 'Left', action: noop },
                { id: 'pin-right', label: 'Right', action: noop },
              ],
            },
          ],
          [{ id: 'hide', label: 'Hide', order: 30, action: noop }],
          [{ id: 'panel', label: 'Panel', order: 31, action: noop, subPanel }],
        ],
        { pluginItemLayout: 'flat' },
      );

      const result = plugin['collectPluginItems'](createMockParams({ isHeader: true }));

      expect(result.map((i) => (i.separator ? '|' : i.id))).toEqual(['hide', 'panel', '|', 'pin-left', 'pin-right']);
      // A subPanel cannot be listed, so it stays a flyout item.
      expect(result[1].subPanel).toBe(subPanel);
      plugin.detach();
    });

    it("pluginItemLayout: 'flat' keeps the children of a disabled parent disabled", () => {
      const plugin = attachWith(
        [
          [
            {
              id: 'move',
              label: 'Move',
              order: 50,
              disabled: true,
              action: noop,
              subMenu: [{ id: 'left', label: 'Left', action: noop }],
            },
          ],
        ],
        { pluginItemLayout: 'flat' },
      );

      const [left] = plugin['collectPluginItems'](createMockParams({ isHeader: true }));

      expect(left).toMatchObject({ id: 'left', disabled: true });
      plugin.detach();
    });

    it("pluginItemLayout: 'nested' (default) keeps subMenu items as one slot", () => {
      const plugin = attachWith([
        [{ id: 'pin', label: 'Pin', order: 40, action: noop, subMenu: [{ id: 'l', label: 'L', action: noop }] }],
        [{ id: 'hide', label: 'Hide', order: 30, action: noop }],
      ]);

      const result = plugin['collectPluginItems'](createMockParams({ isHeader: true }));

      expect(result.map((i) => i.id)).toEqual(['hide', 'pin']);
      plugin.detach();
    });

    it('converts nested subMenu items recursively and passes subPanel through', () => {
      const plugin = new ContextMenuPlugin();
      const childAction = vi.fn();
      const subPanel = vi.fn();
      const [list, panel] = plugin['convertPluginItems']([
        { id: 'p', label: 'P', action: noop, subMenu: [{ id: 'c', label: 'Child', disabled: true, action: childAction }] },
        { id: 'q', label: 'Q', action: noop, subPanel },
      ]);

      expect(list.subMenu?.[0]).toMatchObject({ id: 'c', name: 'Child', disabled: true });
      list.subMenu?.[0].action?.(createMockParams());
      expect(childAction).toHaveBeenCalled();
      expect(panel.subPanel).toBe(subPanel);
      expect(panel.subMenu).toBeUndefined();
    });
  });

  describe('convertPluginItems', () => {
    it('should convert HeaderContextMenuItems to ContextMenuItems', () => {
      const plugin = new ContextMenuPlugin();
      const action = vi.fn();
      const items = [{ id: 'test', label: 'Test Item', icon: '📋', shortcut: 'Ctrl+H', action }];

      const result = plugin['convertPluginItems'](items);

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('test');
      expect(result[0].name).toBe('Test Item');
      expect(result[0].icon).toBe('📋');
      expect(result[0].shortcut).toBe('Ctrl+H');
      // Should wrap action
      result[0].action?.({} as ContextMenuParams);
      expect(action).toHaveBeenCalled();
    });

    it('should convert disabled items correctly', () => {
      const plugin = new ContextMenuPlugin();
      const items = [
        {
          id: 'disabled',
          label: 'Disabled',
          disabled: true,
          action: () => {
            /* noop */
          },
        },
      ];

      const result = plugin['convertPluginItems'](items);

      expect(result[0].disabled).toBe(true);
    });

    it('should convert separator items correctly', () => {
      const plugin = new ContextMenuPlugin();
      const items = [
        {
          id: 'sep',
          label: '',
          separator: true as const,
          action: () => {
            /* noop */
          },
        },
      ];

      const result = plugin['convertPluginItems'](items);

      expect(result[0].separator).toBe(true);
    });
  });

  describe('cross-grid menu exclusivity', () => {
    afterEach(() => {
      document.body.innerHTML = '';
    });

    it('should close menu from other grids when opening a new one', () => {
      // Simulate an existing menu in the DOM (from another grid instance)
      const existingMenu = document.createElement('div');
      existingMenu.className = 'tbw-context-menu';
      document.body.appendChild(existingMenu);

      const plugin = new ContextMenuPlugin({
        items: [
          {
            id: 'test',
            name: 'Test',
            action: () => {
              /* noop */
            },
          },
        ],
      });
      const grid = document.createElement('div');
      grid.className = 'tbw-grid';
      const container = document.createElement('div');
      container.className = 'tbw-grid-root';
      grid.appendChild(container);
      Object.assign(grid, {
        rows: [{ id: 1 }],
        columns: [{ field: 'id' }],
        gridConfig: {},
        effectiveConfig: {},
        focusRow: 0,
        focusCol: 0,
        disconnectSignal: new AbortController().signal,
        requestRender: vi.fn(),
        requestAfterRender: vi.fn(),
        forceLayout: vi.fn().mockResolvedValue(undefined),
        getPlugin: vi.fn(),
        getPluginByName: vi.fn(),
        query: vi.fn(() => []),
        queryPlugins: vi.fn().mockReturnValue([]),
        _hostElement: grid,
      });
      grid.dispatchEvent = vi.fn();
      document.body.appendChild(grid);

      plugin.attach(grid as never);
      plugin.showMenu(100, 100, { rowIndex: 0, field: 'id', value: '1' });

      // The old menu from another grid should be removed
      expect(document.body.contains(existingMenu)).toBe(false);
      // Only the new menu should exist
      const menus = document.querySelectorAll('.tbw-context-menu');
      expect(menus).toHaveLength(1);

      plugin.detach();
    });
  });

  describe('scroll closes menu', () => {
    afterEach(() => {
      document.body.innerHTML = '';
    });

    it('should close menu when a scroll event fires', () => {
      const plugin = new ContextMenuPlugin({
        items: [
          {
            id: 'test',
            name: 'Test',
            action: () => {
              /* noop */
            },
          },
        ],
      });
      const grid = document.createElement('div');
      grid.className = 'tbw-grid';
      const container = document.createElement('div');
      container.className = 'tbw-grid-root';
      grid.appendChild(container);
      Object.assign(grid, {
        rows: [{ id: 1 }],
        columns: [{ field: 'id' }],
        gridConfig: {},
        effectiveConfig: {},
        focusRow: 0,
        focusCol: 0,
        disconnectSignal: new AbortController().signal,
        requestRender: vi.fn(),
        requestAfterRender: vi.fn(),
        forceLayout: vi.fn().mockResolvedValue(undefined),
        getPlugin: vi.fn(),
        getPluginByName: vi.fn(),
        query: vi.fn(() => []),
        queryPlugins: vi.fn().mockReturnValue([]),
        _hostElement: grid,
      });
      grid.dispatchEvent = vi.fn();
      document.body.appendChild(grid);

      plugin.attach(grid as never);
      plugin.showMenu(100, 100, { rowIndex: 0, field: 'id', value: '1' });
      expect(document.querySelectorAll('.tbw-context-menu')).toHaveLength(1);

      // Simulate a scroll event (uses capture, so dispatch on document)
      document.dispatchEvent(new Event('scroll'));

      expect(document.querySelectorAll('.tbw-context-menu')).toHaveLength(0);

      plugin.detach();
    });
  });

  describe('dismissal with flyouts (#922)', () => {
    let plugin: ContextMenuPlugin;
    const cleanup = vi.fn();

    beforeEach(() => {
      cleanup.mockClear();
      plugin = new ContextMenuPlugin({
        items: [
          { id: 'off', name: 'Off', disabled: true, action: vi.fn() },
          {
            id: 'panel',
            name: 'Panel',
            subPanel: (container) => {
              const list = document.createElement('div');
              list.className = 'scroller';
              container.appendChild(list);
              return cleanup;
            },
          },
        ],
      });
      const grid = document.createElement('div');
      Object.assign(grid, {
        rows: [{ id: 1 }],
        columns: [{ field: 'id' }],
        gridConfig: {},
        effectiveConfig: {},
        disconnectSignal: new AbortController().signal,
        requestRender: vi.fn(),
        requestAfterRender: vi.fn(),
        getPluginByName: vi.fn(),
        query: vi.fn(() => []),
        _hostElement: grid,
      });
      grid.dispatchEvent = vi.fn();
      document.body.appendChild(grid);
      plugin.attach(grid as never);
      plugin.showMenu(10, 10, { rowIndex: 0, field: 'id' });
      document.querySelector<HTMLElement>('[data-id="panel"]')?.dispatchEvent(new MouseEvent('mouseenter'));
    });

    afterEach(() => {
      plugin.detach();
      document.body.innerHTML = '';
    });

    it('stays open when clicking or scrolling inside the menu', () => {
      const scroller = document.querySelector('.tbw-context-menu-subpanel .scroller') as HTMLElement;
      scroller.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      scroller.dispatchEvent(new Event('scroll'));
      document.querySelector('[data-id="off"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(plugin.isMenuOpen()).toBe(true);
      expect(document.querySelector('.tbw-context-menu-subpanel')).not.toBeNull();
    });

    it('still closes on an outside click, running the open subPanel cleanup', () => {
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(plugin.isMenuOpen()).toBe(false);
      expect(document.querySelector('.tbw-context-menu')).toBeNull();
      expect(cleanup).toHaveBeenCalledTimes(1);
    });

    it('closes on an outside click whose handler stops propagation (#972)', () => {
      const filterButton = document.createElement('button');
      filterButton.addEventListener('click', (e) => e.stopPropagation());
      document.body.appendChild(filterButton);

      filterButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(plugin.isMenuOpen()).toBe(false);
      expect(document.querySelector('.tbw-context-menu')).toBeNull();
    });

    it('keeps a menu opened by the outside click handler itself', () => {
      const moreButton = document.createElement('button');
      moreButton.addEventListener('click', () => plugin.showMenu(10, 10, { rowIndex: 0, field: 'id' }));
      document.body.appendChild(moreButton);

      moreButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(plugin.isMenuOpen()).toBe(true);
      expect(document.querySelectorAll('.tbw-context-menu')).toHaveLength(1);
    });

    it('runs the subPanel cleanup on hideMenu', () => {
      plugin.hideMenu();
      expect(cleanup).toHaveBeenCalledTimes(1);
    });

    it('document Escape closes a hover-opened flyout first, then the menu', () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(document.querySelector('.tbw-context-menu-subpanel')).toBeNull();
      expect(cleanup).toHaveBeenCalledTimes(1);
      expect(plugin.isMenuOpen()).toBe(true);

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(plugin.isMenuOpen()).toBe(false);
    });

    it('keeps the menu open when a panel control removes its own flyout mid-click', () => {
      const parent = document.querySelector<HTMLElement>('[data-id="panel"]') as HTMLElement;
      const scroller = parent.querySelector('.scroller') as HTMLElement;
      // Same effect as a control calling ctx.back(): the flyout is gone before the click bubbles.
      scroller.addEventListener('click', () => parent.dispatchEvent(new MouseEvent('mouseleave')));

      scroller.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(parent.querySelector('.tbw-context-menu-subpanel')).toBeNull();
      expect(plugin.isMenuOpen()).toBe(true);
    });
  });

  describe('submenu arrow and plugin icons (#938)', () => {
    let plugin: ContextMenuPlugin;

    function open(gridConfig: Record<string, unknown>, styleVars: Record<string, string> = {}): HTMLElement {
      plugin = new ContextMenuPlugin({
        items: [{ id: 'parent', name: 'Parent', subMenu: [{ id: 'child', name: 'Child', action: vi.fn() }] }],
      });
      const grid = document.createElement('div');
      for (const [name, value] of Object.entries(styleVars)) grid.style.setProperty(name, value);
      Object.assign(grid, {
        rows: [{ id: 1 }],
        columns: [{ field: 'id' }],
        gridConfig,
        effectiveConfig: {},
        disconnectSignal: new AbortController().signal,
        requestRender: vi.fn(),
        requestAfterRender: vi.fn(),
        getPluginByName: vi.fn(),
        query: vi.fn(() => []),
        _hostElement: grid,
      });
      grid.dispatchEvent = vi.fn();
      document.body.appendChild(grid);
      plugin.attach(grid as never);
      plugin.showMenu(10, 10, { rowIndex: 0, field: 'id' });
      return document.querySelector('.tbw-context-menu') as HTMLElement;
    }

    afterEach(() => {
      plugin.detach();
      document.body.innerHTML = '';
    });

    it('falls back to the expand icon override, and prefers submenuArrow when both are set', () => {
      expect(open({ icons: { expand: '<b>›</b>' } }).querySelector('.tbw-context-menu-arrow')?.innerHTML).toBe(
        '<b>›</b>',
      );
      plugin.detach();
      document.body.innerHTML = '';

      const menu = open({ icons: { expand: '<b>›</b>', submenuArrow: '<i>»</i>' } });
      expect(menu.querySelector('.tbw-context-menu-arrow')?.innerHTML).toBe('<i>»</i>');
    });

    it('copies the arrow mask, expand fallback and plugin icon vars onto the body-level menu', () => {
      const vars = {
        '--tbw-icon-submenu-arrow-mask': 'url("a.svg")',
        '--tbw-icon-expand': "'>'",
        '--tbw-icon-close': "'x'",
        '--tbw-icon-pin-left': "'<'",
        '--tbw-icon-hide-column': "'-'",
      };
      const style = open({}, vars).getAttribute('style') ?? '';
      for (const name of Object.keys(vars)) expect(style).toContain(`${name}:`);
    });
  });

  describe('keyboard navigation', () => {
    describe('setupMenuKeyboard', () => {
      let menu: HTMLElement;
      let onClose: Mock<() => void>;

      beforeEach(() => {
        const items: ContextMenuItem[] = [
          { id: 'item1', name: 'Item 1', action: vi.fn() },
          { id: 'item2', name: 'Item 2', action: vi.fn() },
          { id: 'item3', name: 'Item 3', action: vi.fn(), disabled: true },
          { id: 'item4', name: 'Item 4', action: vi.fn() },
        ];
        const params = createMockParams();
        onClose = vi.fn<() => void>();
        menu = createMenuElement(items, params, vi.fn());
        document.body.appendChild(menu);
        setupMenuKeyboard(menu, onClose);
      });

      afterEach(() => {
        menu.remove();
      });

      it('should move focus down with ArrowDown', () => {
        const items = menu.querySelectorAll<HTMLElement>('[role="menuitem"]:not(.disabled)');
        items[0].focus();

        menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        expect(document.activeElement).toBe(items[1]);
      });

      it('should skip group headers with ArrowDown', () => {
        const grouped = createMenuElement(
          [
            { id: 'a', name: 'A', action: vi.fn() },
            { id: 'h', name: '', separator: true, label: 'Group' },
            { id: 'b', name: 'B', action: vi.fn() },
          ],
          createMockParams(),
          vi.fn(),
        );
        document.body.appendChild(grouped);
        setupMenuKeyboard(grouped, onClose);
        const [a, b] = grouped.querySelectorAll<HTMLElement>('[role="menuitem"]');
        a.focus();

        grouped.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        expect(document.activeElement).toBe(b);
        grouped.remove();
      });

      it('should wrap focus from last to first with ArrowDown', () => {
        const items = menu.querySelectorAll<HTMLElement>('[role="menuitem"]:not(.disabled)');
        // Focus the last non-disabled item
        items[items.length - 1].focus();

        menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        expect(document.activeElement).toBe(items[0]);
      });

      it('should move focus up with ArrowUp', () => {
        const items = menu.querySelectorAll<HTMLElement>('[role="menuitem"]:not(.disabled)');
        items[1].focus();

        menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
        expect(document.activeElement).toBe(items[0]);
      });

      it('should wrap focus from first to last with ArrowUp', () => {
        const items = menu.querySelectorAll<HTMLElement>('[role="menuitem"]:not(.disabled)');
        items[0].focus();

        menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
        expect(document.activeElement).toBe(items[items.length - 1]);
      });

      it('should activate item with Enter', () => {
        const items = menu.querySelectorAll<HTMLElement>('[role="menuitem"]:not(.disabled)');
        const clickSpy = vi.spyOn(items[0], 'click');
        items[0].focus();

        menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        expect(clickSpy).toHaveBeenCalled();
      });

      it('should activate item with Space', () => {
        const items = menu.querySelectorAll<HTMLElement>('[role="menuitem"]:not(.disabled)');
        const clickSpy = vi.spyOn(items[0], 'click');
        items[0].focus();

        menu.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
        expect(clickSpy).toHaveBeenCalled();
      });

      it('should call onClose with Escape', () => {
        menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(onClose).toHaveBeenCalled();
      });

      it('should skip disabled items', () => {
        // item3 is disabled — disabled items should not appear in non-disabled query
        const enabledItems = menu.querySelectorAll<HTMLElement>('[role="menuitem"]:not(.disabled)');
        expect(enabledItems).toHaveLength(3); // item1, item2, item4
      });
    });

    describe('focusFirstMenuItem', () => {
      it('should focus the first non-disabled item', () => {
        const items: ContextMenuItem[] = [
          { id: 'disabled1', name: 'Disabled', disabled: true },
          { id: 'first', name: 'First Enabled' },
          { id: 'second', name: 'Second' },
        ];
        const params = createMockParams();
        const menu = createMenuElement(items, params, vi.fn());
        document.body.appendChild(menu);

        focusFirstMenuItem(menu);

        const focused = document.activeElement as HTMLElement;
        expect(focused?.getAttribute('data-id')).toBe('first');

        menu.remove();
      });
    });

    describe('menu items have tabindex', () => {
      it('should set tabindex="-1" on menu items', () => {
        const items: ContextMenuItem[] = [
          { id: 'item1', name: 'Item 1' },
          { id: 'item2', name: 'Item 2' },
        ];
        const params = createMockParams();
        const menu = createMenuElement(items, params, vi.fn());

        const menuItems = menu.querySelectorAll('[role="menuitem"]');
        menuItems.forEach((item) => {
          expect(item.getAttribute('tabindex')).toBe('-1');
        });
      });
    });
  });

  // #region Integration tests (plugin-level with mock grid)

  /**
   * Creates a mock grid element with a `.tbw-grid-root` container and data cells.
   * Returns { grid, plugin } ready for integration testing.
   */
  function createMockGrid(
    config: Partial<import('./types').ContextMenuConfig> = {},
    options: { rows?: Record<string, unknown>[]; columns?: { field: string; header?: string }[] } = {},
  ) {
    const rows = options.rows ?? [
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ];
    const columns = options.columns ?? [
      { field: 'id', header: 'ID' },
      { field: 'name', header: 'Name' },
    ];

    const plugin = new ContextMenuPlugin({
      items: [
        { id: 'copy', name: 'Copy', action: vi.fn() },
        { id: 'delete', name: 'Delete', action: vi.fn() },
      ],
      ...config,
    });

    const grid = document.createElement('div');
    grid.className = 'tbw-grid';

    // Build container with rows + cells
    const container = document.createElement('div');
    container.className = 'tbw-grid-root';

    // Header row
    const headerRow = document.createElement('div');
    headerRow.setAttribute('role', 'row');
    columns.forEach((col, ci) => {
      const headerCell = document.createElement('div');
      headerCell.setAttribute('part', 'header-cell');
      headerCell.setAttribute('data-col', String(ci));
      headerCell.textContent = col.header ?? col.field;
      headerRow.appendChild(headerCell);
    });
    container.appendChild(headerRow);

    // Data rows with cells
    rows.forEach((row, ri) => {
      const rowEl = document.createElement('div');
      rowEl.setAttribute('role', 'row');
      columns.forEach((col, ci) => {
        const cell = document.createElement('div');
        cell.setAttribute('data-row', String(ri));
        cell.setAttribute('data-col', String(ci));
        cell.textContent = String(row[col.field] ?? '');
        rowEl.appendChild(cell);
      });
      container.appendChild(rowEl);
    });

    grid.appendChild(container);

    Object.assign(grid, {
      rows,
      columns,
      _visibleColumns: columns,
      gridConfig: {},
      effectiveConfig: {},
      _focusRow: 0,
      _focusCol: 0,
      disconnectSignal: new AbortController().signal,
      requestRender: vi.fn(),
      requestAfterRender: vi.fn(),
      forceLayout: vi.fn().mockResolvedValue(undefined),
      getPlugin: vi.fn(),
      getPluginByName: vi.fn(),
      query: vi.fn(() => []),
      queryPlugins: vi.fn().mockReturnValue([]),
      _hostElement: grid,
    });
    // Spy without replacing the implementation: happy-dom bubbles by calling the
    // ancestor's own `dispatchEvent`, so a stubbed one would swallow cell events
    // before they reach the plugin's host-level `contextmenu` listener.
    vi.spyOn(grid, 'dispatchEvent');
    document.body.appendChild(grid);

    plugin.attach(grid as never);

    return { grid, plugin, container, rows, columns };
  }

  describe('onKeyDown', () => {
    afterEach(() => {
      document.body.innerHTML = '';
    });

    it('should open context menu on Shift+F10', () => {
      const { plugin } = createMockGrid();

      const event = new KeyboardEvent('keydown', { key: 'F10', shiftKey: true });
      const preventSpy = vi.spyOn(event, 'preventDefault');
      plugin.onKeyDown(event);

      expect(preventSpy).toHaveBeenCalled();
      expect(document.querySelectorAll('.tbw-context-menu')).toHaveLength(1);
      expect(plugin.isMenuOpen()).toBe(true);

      plugin.detach();
    });

    it('should open context menu on ContextMenu key', () => {
      const { plugin } = createMockGrid();

      const event = new KeyboardEvent('keydown', { key: 'ContextMenu' });
      plugin.onKeyDown(event);

      expect(document.querySelectorAll('.tbw-context-menu')).toHaveLength(1);
      expect(plugin.isMenuOpen()).toBe(true);

      plugin.detach();
    });

    it('should ignore other keys', () => {
      const { plugin } = createMockGrid();

      const event = new KeyboardEvent('keydown', { key: 'Enter' });
      const result = plugin.onKeyDown(event);

      expect(result).toBeUndefined();
      expect(document.querySelectorAll('.tbw-context-menu')).toHaveLength(0);

      plugin.detach();
    });

    it('should ignore F10 without Shift', () => {
      const { plugin } = createMockGrid();

      const event = new KeyboardEvent('keydown', { key: 'F10', shiftKey: false });
      const result = plugin.onKeyDown(event);

      expect(result).toBeUndefined();
      expect(document.querySelectorAll('.tbw-context-menu')).toHaveLength(0);

      plugin.detach();
    });

    it('should return true when menu is opened', () => {
      const { plugin } = createMockGrid();

      const event = new KeyboardEvent('keydown', { key: 'F10', shiftKey: true });
      const result = plugin.onKeyDown(event);

      expect(result).toBe(true);

      plugin.detach();
    });

    it('should build params from the focused cell', () => {
      const actionFn = vi.fn();
      const { grid, plugin } = createMockGrid({
        items: [{ id: 'test', name: 'Test', action: actionFn }],
      });

      // Set focus to row 1, col 1 (Bob, name)
      (grid as any)._focusRow = 1;
      (grid as any)._focusCol = 1;

      const event = new KeyboardEvent('keydown', { key: 'F10', shiftKey: true });
      plugin.onKeyDown(event);

      // Click the menu item to verify params are correct
      const menuItem = document.querySelector<HTMLElement>('[role="menuitem"]');
      menuItem?.click();

      expect(actionFn).toHaveBeenCalledWith(
        expect.objectContaining({
          rowIndex: 1,
          columnIndex: 1,
          field: 'name',
          value: 'Bob',
          isHeader: false,
        }),
      );

      plugin.detach();
    });

    it('should focus first menu item when opened via keyboard', () => {
      const { plugin } = createMockGrid();

      const event = new KeyboardEvent('keydown', { key: 'F10', shiftKey: true });
      plugin.onKeyDown(event);

      const firstItem = document.querySelector<HTMLElement>('[role="menuitem"]');
      expect(document.activeElement).toBe(firstItem);

      plugin.detach();
    });
  });

  describe('default actions', () => {
    function attachDefaultMenu(availablePlugins: string[]) {
      const { grid, plugin: configuredPlugin } = createMockGrid();
      configuredPlugin.detach();

      const query = vi.fn(() => []);
      Object.assign(grid, {
        query,
        getPluginByName: vi.fn((name: string) => (availablePlugins.includes(name) ? {} : undefined)),
      });

      const plugin = new ContextMenuPlugin();
      plugin.attach(grid as never);
      return { grid, plugin, query };
    }

    afterEach(() => {
      document.body.innerHTML = '';
    });

    it('routes default Copy and Export CSV actions through their grid queries', () => {
      const { plugin, query } = attachDefaultMenu(['clipboard', 'export']);

      plugin.showMenu(10, 10, { rowIndex: 0, columnIndex: 0 });
      document.querySelector<HTMLElement>('[data-id="copy"]')?.click();

      plugin.showMenu(10, 10, { rowIndex: 0, columnIndex: 0 });
      document.querySelector<HTMLElement>('[data-id="export-csv"]')?.click();

      expect(query).toHaveBeenCalledWith('clipboard:copy', undefined);
      expect(query).toHaveBeenCalledWith('export:csv', undefined);
      plugin.detach();
    });

    it('hides default actions when their handling plugins are not attached', () => {
      const { plugin } = attachDefaultMenu([]);

      plugin.showMenu(10, 10, { rowIndex: 0, columnIndex: 0 });

      expect(document.querySelector('[data-id="copy"]')).toBeNull();
      expect(document.querySelector('[data-id="export-csv"]')).toBeNull();
      plugin.detach();
    });

    it('shows each default action only when its handling plugin is attached', () => {
      const clipboardOnly = attachDefaultMenu(['clipboard']);
      clipboardOnly.plugin.showMenu(10, 10, { rowIndex: 0, columnIndex: 0 });
      expect(document.querySelector('[data-id="copy"]')).not.toBeNull();
      expect(document.querySelector('[data-id="export-csv"]')).toBeNull();
      clipboardOnly.plugin.detach();

      document.body.innerHTML = '';
      const exportOnly = attachDefaultMenu(['export']);
      exportOnly.plugin.showMenu(10, 10, { rowIndex: 0, columnIndex: 0 });
      expect(document.querySelector('[data-id="copy"]')).toBeNull();
      expect(document.querySelector('[data-id="export-csv"]')).not.toBeNull();
      exportOnly.plugin.detach();
    });
  });

  describe('afterRender', () => {
    afterEach(() => {
      document.body.innerHTML = '';
    });

    it('should bind contextmenu handler on afterRender', () => {
      const { container, plugin } = createMockGrid();
      plugin.afterRender();

      const cell = container.querySelector('[data-row="0"][data-col="0"]')!;
      cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));

      expect(document.querySelectorAll('.tbw-context-menu')).toHaveLength(1);

      plugin.detach();
    });

    it('should not double-bind on repeated afterRender calls', () => {
      const { grid, container, plugin } = createMockGrid();
      const cell = container.querySelector('[data-row="0"][data-col="0"]')!;
      // Normalized against happy-dom's bubbling, which re-enters ancestor
      // dispatchEvent per hop — only the delta between runs is meaningful.
      const opens = () =>
        (grid.dispatchEvent as ReturnType<typeof vi.fn>).mock.calls.filter(
          ([e]) => (e as CustomEvent).type === 'context-menu-open',
        ).length;

      plugin.afterRender();
      cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
      const baseline = opens();

      plugin.afterRender();
      plugin.afterRender();
      cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));

      expect(opens() - baseline).toBe(baseline);

      plugin.detach();
    });

    it('should open menu at the focused cell for a synthesised contextmenu with no cell target', () => {
      const { grid, plugin } = createMockGrid();
      plugin.afterRender();

      // DevTools touch emulation (and the ContextMenu key) dispatch the event at
      // the focused host with button === -1 instead of at the cell under the pointer.
      HTMLElement.prototype.dispatchEvent.call(grid, new MouseEvent('contextmenu', { bubbles: true, button: -1 }));

      expect(document.querySelectorAll('.tbw-context-menu')).toHaveLength(1);

      plugin.detach();
    });

    it('should open menu on right-click of a data cell', () => {
      const { container, plugin } = createMockGrid();
      plugin.afterRender();

      const cell = container.querySelector('[data-row="0"][data-col="0"]')!;
      const event = new MouseEvent('contextmenu', { bubbles: true });
      cell.dispatchEvent(event);

      expect(document.querySelectorAll('.tbw-context-menu')).toHaveLength(1);

      plugin.detach();
    });

    it('should open menu on right-click of a header cell', () => {
      const { container, plugin } = createMockGrid();
      plugin.afterRender();

      const header = container.querySelector('[part~="header-cell"]')!;
      const event = new MouseEvent('contextmenu', { bubbles: true });
      header.dispatchEvent(event);

      expect(document.querySelectorAll('.tbw-context-menu')).toHaveLength(1);

      plugin.detach();
    });

    it('should not open menu on right-click outside cells', () => {
      const { container, plugin } = createMockGrid();
      plugin.afterRender();

      // Click on the container itself, not on a cell
      const event = new MouseEvent('contextmenu', { bubbles: false });
      container.dispatchEvent(event);

      expect(document.querySelectorAll('.tbw-context-menu')).toHaveLength(0);

      plugin.detach();
    });
  });

  describe('hideMenu / isMenuOpen', () => {
    afterEach(() => {
      document.body.innerHTML = '';
    });

    it('should report isMenuOpen as false when no menu is open', () => {
      const { plugin } = createMockGrid();

      expect(plugin.isMenuOpen()).toBe(false);

      plugin.detach();
    });

    it('should report isMenuOpen as true after showMenu', () => {
      const { plugin } = createMockGrid();

      plugin.showMenu(100, 100, { rowIndex: 0, field: 'id', value: '1' });

      expect(plugin.isMenuOpen()).toBe(true);

      plugin.detach();
    });

    it('should hide menu and report closed after hideMenu', () => {
      const { plugin } = createMockGrid();

      plugin.showMenu(100, 100, { rowIndex: 0, field: 'id', value: '1' });
      expect(plugin.isMenuOpen()).toBe(true);
      expect(document.querySelectorAll('.tbw-context-menu')).toHaveLength(1);

      plugin.hideMenu();

      expect(plugin.isMenuOpen()).toBe(false);
      expect(document.querySelectorAll('.tbw-context-menu')).toHaveLength(0);

      plugin.detach();
    });

    it('should be safe to call hideMenu when no menu is open', () => {
      const { plugin } = createMockGrid();

      expect(() => plugin.hideMenu()).not.toThrow();
      expect(plugin.isMenuOpen()).toBe(false);

      plugin.detach();
    });
  });
  // #endregion
});
