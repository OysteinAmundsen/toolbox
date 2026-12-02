/**
 * Context Menu Rendering Logic
 *
 * Pure functions for building and positioning context menus.
 */

import { setSanitizedHTML } from '../../core/internal/sanitize';
import { toIconAttr } from '../../core/plugin/base-plugin';
import type { IconValue } from '../../core/types';
import type { ContextMenuItem, ContextMenuParams, ContextMenuSubPanelRenderer } from './types';

/**
 * Build the visible menu items by resolving dynamic items and filtering hidden ones.
 *
 * @param items - Menu items configuration (array or factory function)
 * @param params - Context menu parameters for evaluating dynamic properties
 * @returns Filtered array of visible menu items
 */
export function buildMenuItems(
  items: ContextMenuItem[] | ((params: ContextMenuParams) => ContextMenuItem[]),
  params: ContextMenuParams,
): ContextMenuItem[] {
  const menuItems = typeof items === 'function' ? items(params) : items;

  return menuItems.filter((item) => {
    if (item.hidden === true) return false;
    if (typeof item.hidden === 'function' && item.hidden(params)) return false;
    return true;
  });
}

/**
 * Whether a menu item is a group header (a separator carrying a label).
 *
 * @param item - The menu item to check
 * @returns True if the item is a labelled separator
 */
export function isGroupHeader(item: ContextMenuItem): boolean {
  return !!item.separator && !!item.label;
}

/**
 * Remove redundant separators and empty group headers from a menu item list.
 *
 * - Plain separators: leading, trailing, and consecutive ones are dropped.
 * - Group headers may lead the menu, but a header with no items before the next
 *   separator/header (or the end) is dropped — its group is empty.
 * - When two dividers meet, the later one wins (a header after a plain separator
 *   absorbs it; a plain separator after a header means the header's group is empty).
 *
 * @param items - Array of menu items
 * @returns Cleaned array with no redundant separators or empty groups
 */
export function collapseSeparators(items: ContextMenuItem[]): ContextMenuItem[] {
  const result: ContextMenuItem[] = [];
  for (const item of items) {
    if (item.separator) {
      if (result.length > 0 && result[result.length - 1].separator) result.pop();
      if (result.length === 0 && !isGroupHeader(item)) continue;
    }
    result.push(item);
  }
  while (result.length > 0 && result[result.length - 1].separator) {
    result.pop();
  }
  return result;
}

/**
 * Check if a menu item is disabled.
 *
 * @param item - The menu item to check
 * @param params - Context menu parameters for evaluating dynamic disabled state
 * @returns True if the item is disabled
 */
export function isItemDisabled(item: ContextMenuItem, params: ContextMenuParams): boolean {
  if (item.disabled === true) return true;
  if (typeof item.disabled === 'function') return item.disabled(params);
  return false;
}

/**
 * Create the DOM element for a separator or group header.
 *
 * @param item - A menu item with `separator: true`
 * @returns The separator element
 */
function createSeparatorElement(item: ContextMenuItem): HTMLElement {
  const separator = document.createElement('div');
  separator.className = 'tbw-context-menu-separator';
  separator.setAttribute('role', 'separator');
  if (isGroupHeader(item)) {
    // `separator` has presentational children, so the visible text needs `aria-label` to be exposed.
    separator.classList.add('tbw-context-menu-group-header');
    separator.setAttribute('aria-label', item.label as string);
    const text = document.createElement('span');
    text.className = 'tbw-context-menu-group-label';
    text.textContent = item.label as string;
    separator.appendChild(text);
  }
  return separator;
}

/** Class of a rich-content (`subPanel`) flyout container. */
const SUBPANEL_CLASS = 'tbw-context-menu-subpanel';
/** Matches every flyout element (list submenu or rich subPanel). */
const FLYOUT_SELECTOR = `.tbw-context-submenu, .${SUBPANEL_CLASS}`;

/** Cleanup callbacks for open `subPanel` flyouts, keyed by the flyout container. */
const flyoutCleanups = new WeakMap<HTMLElement, () => void>();
/** Flyouts already closed or disposed — lets a renderer that closes synchronously still be cleaned up. */
const closedFlyouts = new WeakSet<HTMLElement>();

/** The open flyout directly owned by a parent menu item, if any. */
function getFlyout(menuItem: HTMLElement): HTMLElement | null {
  for (const child of Array.from(menuItem.children)) {
    if (child instanceof HTMLElement && child.matches(FLYOUT_SELECTOR)) return child;
  }
  return null;
}

/** Run (once) the cleanup registered for a flyout container. */
function runFlyoutCleanup(flyout: HTMLElement): void {
  closedFlyouts.add(flyout);
  const cleanup = flyoutCleanups.get(flyout);
  if (!cleanup) return;
  flyoutCleanups.delete(flyout);
  cleanup();
}

/** Run the cleanups of every open flyout inside `root`, deepest first. */
function cleanupFlyoutsWithin(root: HTMLElement): void {
  const flyouts = Array.from(root.querySelectorAll<HTMLElement>(FLYOUT_SELECTOR)).reverse();
  for (const flyout of flyouts) runFlyoutCleanup(flyout);
}

/**
 * Close the flyout opened from `menuItem` (no-op when none is open).
 *
 * @param menuItem - The parent menu item
 * @param restoreFocus - Move focus back to `menuItem`. Focus is always restored
 *   when it was inside the flyout, so it never falls back to `document.body`.
 */
export function closeFlyout(menuItem: HTMLElement, restoreFocus = false): void {
  const flyout = getFlyout(menuItem);
  if (!flyout) return;
  const hadFocus = flyout.contains(document.activeElement);
  cleanupFlyoutsWithin(flyout);
  runFlyoutCleanup(flyout);
  flyout.remove();
  menuItem.setAttribute('aria-expanded', 'false');
  if (restoreFocus || hadFocus) menuItem.focus();
}

/**
 * Remove a menu element, first running the cleanup of every open `subPanel`
 * flyout inside it. Safe to call on an already-removed or nested menu.
 *
 * @param menu - The menu element to dispose
 */
export function disposeMenu(menu: HTMLElement): void {
  cleanupFlyoutsWithin(menu);
  menu.remove();
}

/**
 * Keep a flyout inside the viewport. It opens to the right of its parent item,
 * flips to the left when the right side lacks room, and — when neither side has
 * room — is clamped inside the viewport, overlapping its parent. It shifts up when
 * it would overflow the bottom edge (never above the viewport top).
 */
function positionFlyout(flyout: HTMLElement): void {
  flyout.style.position = 'absolute';
  flyout.style.left = '100%';
  flyout.style.right = '';
  flyout.style.top = '0';
  flyout.style.maxHeight = '';
  flyout.style.overflowY = '';
  const item = flyout.parentElement;
  if (!item) return;
  const anchor = item.getBoundingClientRect();
  const { width, height } = flyout.getBoundingClientRect();
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  if (anchor.right + width > viewportWidth) {
    if (anchor.left - width >= 0) {
      flyout.style.left = 'auto';
      flyout.style.right = '100%';
    } else {
      flyout.style.left = `${Math.max(0, viewportWidth - width) - anchor.left}px`;
    }
  }
  if (height > viewportHeight) {
    // Taller than the viewport: pin to its top and scroll inside, so every control stays reachable.
    flyout.style.maxHeight = `${viewportHeight}px`;
    flyout.style.overflowY = 'auto';
    flyout.style.top = `${-anchor.top}px`;
    return;
  }
  const overflow = anchor.top + height - viewportHeight;
  if (overflow > 0) {
    flyout.style.top = `${-Math.min(overflow, Math.max(0, anchor.top))}px`;
  }
}

/**
 * Run a `subPanel` renderer into its (already attached) flyout container and
 * register the cleanup that runs when the flyout closes.
 *
 * - `ctx.close()` / `ctx.back()` are bound to THIS panel: once it has closed they
 *   are no-ops, so a late async call cannot close a menu or flyout opened since.
 * - Content often renders after the renderer returns (framework mounts, fetched
 *   data), so a `ResizeObserver` re-runs {@link positionFlyout} whenever the panel's
 *   size changes; it is disconnected with the cleanup.
 */
function mountSubPanel(
  panel: HTMLElement,
  menuItem: HTMLElement,
  renderer: ContextMenuSubPanelRenderer,
  onClose?: () => void,
): void {
  const userCleanup = renderer(panel, {
    close: () => {
      if (!closedFlyouts.has(panel)) onClose?.();
    },
    back: () => {
      if (getFlyout(menuItem) === panel) closeFlyout(menuItem, true);
    },
  });
  const observer =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          if (!closedFlyouts.has(panel)) positionFlyout(panel);
        })
      : null;
  const cleanup = (): void => {
    observer?.disconnect();
    if (typeof userCleanup === 'function') userCleanup();
  };
  // A renderer that closed the menu synchronously still gets its cleanup.
  if (closedFlyouts.has(panel)) {
    cleanup();
    return;
  }
  flyoutCleanups.set(panel, cleanup);
  observer?.observe(panel);
}

/**
 * Focus the first focusable element of a `subPanel` flyout, or the container itself.
 * Candidates that do not take focus (`type="hidden"`, inside a hidden section) are skipped.
 */
function focusPanel(panel: HTMLElement): void {
  const candidates = panel.querySelectorAll<HTMLElement>(
    'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
  );
  for (const candidate of Array.from(candidates)) {
    candidate.focus();
    if (document.activeElement === candidate) return;
  }
  panel.focus();
}

/** Close the flyouts opened from every item of `menu` except `menuItem`. */
function closeSiblingFlyouts(menu: HTMLElement, menuItem: HTMLElement): void {
  for (const sibling of Array.from(menu.children)) {
    if (sibling !== menuItem && sibling instanceof HTMLElement) closeFlyout(sibling);
  }
}

/** The focusable (non-disabled) items owned directly by a menu element. */
function ownItems(menu: HTMLElement): HTMLElement[] {
  return Array.from(menu.children).filter(
    (el): el is HTMLElement =>
      el instanceof HTMLElement && el.getAttribute('role') === 'menuitem' && !el.classList.contains('disabled'),
  );
}

/**
 * Create the menu DOM element from a list of menu items.
 *
 * @param items - Array of menu items to render
 * @param params - Context menu parameters for evaluating dynamic properties
 * @param onAction - Callback when a menu item action is triggered
 * @param submenuArrow - Optional custom submenu arrow icon
 * @param onClose - Closes the whole menu; handed to `subPanel` renderers as `ctx.close()`
 * @returns The created menu element
 */
export function createMenuElement(
  items: ContextMenuItem[],
  params: ContextMenuParams,
  onAction: (item: ContextMenuItem) => void,
  submenuArrow?: IconValue,
  onClose?: () => void,
): HTMLElement {
  const menu = document.createElement('div');
  menu.className = 'tbw-context-menu';
  menu.setAttribute('role', 'menu');

  // Check if any non-separator item has an icon
  const hasAnyIcon = items.some((item) => !item.separator && item.icon);

  for (const item of items) {
    if (item.separator) {
      menu.appendChild(createSeparatorElement(item));
      continue;
    }

    const menuItem = document.createElement('div');
    menuItem.className = 'tbw-context-menu-item';
    if (item.cssClass) menuItem.classList.add(item.cssClass);
    if (item.title) menuItem.title = item.title;
    menuItem.setAttribute('role', 'menuitem');
    menuItem.setAttribute('data-id', item.id);
    menuItem.setAttribute('tabindex', '-1');

    const disabled = isItemDisabled(item, params);
    if (disabled) {
      menuItem.classList.add('disabled');
      menuItem.setAttribute('aria-disabled', 'true');
    }

    if (item.icon) {
      const icon = document.createElement('span');
      icon.className = 'tbw-context-menu-icon';
      setSanitizedHTML(icon, item.icon);
      menuItem.appendChild(icon);
    } else if (hasAnyIcon) {
      // Add empty placeholder to align labels when other items have icons
      const icon = document.createElement('span');
      icon.className = 'tbw-context-menu-icon';
      icon.innerHTML = '&nbsp;';
      menuItem.appendChild(icon);
    }

    const label = document.createElement('span');
    label.className = 'tbw-context-menu-label';
    label.textContent = item.name;
    menuItem.appendChild(label);

    if (item.shortcut) {
      const shortcut = document.createElement('span');
      shortcut.className = 'tbw-context-menu-shortcut';
      if (Array.isArray(item.shortcut)) {
        item.shortcut.forEach((key, i) => {
          if (i > 0) shortcut.appendChild(document.createTextNode('+'));
          const kbd = document.createElement('kbd');
          kbd.textContent = key;
          shortcut.appendChild(kbd);
        });
      } else {
        const kbd = document.createElement('kbd');
        kbd.textContent = item.shortcut;
        shortcut.appendChild(kbd);
      }
      menuItem.appendChild(shortcut);
    }

    // Hovering any item closes a flyout a sibling left open (e.g. one kept open by focus).
    menuItem.addEventListener('mouseenter', () => closeSiblingFlyouts(menu, menuItem));

    const subMenu = item.subMenu?.length ? item.subMenu : undefined;
    const subPanel = item.subPanel;

    if (subMenu || subPanel) {
      const arrow = document.createElement('span');
      arrow.className = 'tbw-context-menu-arrow';
      arrow.dataset.icon = toIconAttr('submenuArrow');
      // Only inject content if a JS icon override was provided
      if (submenuArrow !== undefined) {
        if (typeof submenuArrow === 'string') {
          setSanitizedHTML(arrow, submenuArrow);
        } else if (submenuArrow instanceof HTMLElement) {
          arrow.appendChild(submenuArrow.cloneNode(true));
        }
      }
      menuItem.appendChild(arrow);
      menuItem.setAttribute('aria-haspopup', subPanel ? 'dialog' : 'menu');
      menuItem.setAttribute('aria-expanded', 'false');

      const open = (focus: boolean): void => {
        if (disabled) return;
        let flyout = getFlyout(menuItem);
        if (!flyout) {
          // One open flyout per menu level, whichever way it was opened (pointer or keyboard).
          closeSiblingFlyouts(menu, menuItem);
          if (subPanel) {
            flyout = document.createElement('div');
            flyout.className = SUBPANEL_CLASS;
            flyout.setAttribute('role', 'dialog');
            flyout.setAttribute('aria-label', item.name);
            flyout.tabIndex = -1;
          } else {
            const children = collapseSeparators(buildMenuItems(subMenu as ContextMenuItem[], params));
            flyout = createMenuElement(children, params, onAction, submenuArrow, onClose);
            flyout.classList.add('tbw-context-submenu');
          }
          menuItem.style.position = 'relative';
          menuItem.appendChild(flyout);
          menuItem.setAttribute('aria-expanded', 'true');
          if (subPanel) mountSubPanel(flyout, menuItem, subPanel, onClose);
          if (closedFlyouts.has(flyout) || flyout.parentElement !== menuItem) return;
          positionFlyout(flyout);
        }
        if (!focus) return;
        if (subPanel) focusPanel(flyout);
        else ownItems(flyout)[0]?.focus();
      };

      menuItem.addEventListener('mouseenter', () => open(false));
      // Leaving closes the flyout — unless focus is inside it (e.g. typing in a panel's input).
      menuItem.addEventListener('mouseleave', () => {
        const flyout = getFlyout(menuItem);
        if (flyout && !flyout.contains(document.activeElement)) closeFlyout(menuItem);
      });
      // Clicks from inside the flyout belong to its content. Classified in the capture
      // phase, while the DOM is intact: a control calling `ctx.back()` removes the flyout
      // before the click bubbles back up here. Scoped to THIS item: an ancestor's record
      // must not swallow the click that opens a nested flyout.
      const contentClicks = new WeakSet<Event>();
      menuItem.addEventListener(
        'click',
        (e) => {
          if (getFlyout(menuItem)?.contains(e.target as Node)) contentClicks.add(e);
        },
        true,
      );
      menuItem.addEventListener('click', (e) => {
        if (contentClicks.has(e)) return;
        e.stopPropagation();
        open(true);
      });
    } else if (!disabled && item.action) {
      menuItem.addEventListener('click', (e) => {
        e.stopPropagation();
        onAction(item);
      });
    }

    menu.appendChild(menuItem);
  }

  return menu;
}

/**
 * Position the menu at the given viewport coordinates.
 * Menu is rendered in document.body with fixed positioning for top-layer behavior.
 *
 * @param menu - The menu element to position
 * @param x - Desired X coordinate (viewport)
 * @param y - Desired Y coordinate (viewport)
 */
export function positionMenu(menu: HTMLElement, x: number, y: number): void {
  // Use fixed positioning for top-layer behavior
  menu.style.position = 'fixed';
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;
  menu.style.visibility = 'hidden';
  menu.style.zIndex = '10000';

  // Force layout to get dimensions
  const menuRect = menu.getBoundingClientRect();

  // Calculate visible area within viewport
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;

  let left = x;
  let top = y;

  // Check if menu overflows right edge of viewport
  if (x + menuRect.width > viewportWidth) {
    left = x - menuRect.width;
  }
  // Check if menu overflows bottom edge of viewport
  if (y + menuRect.height > viewportHeight) {
    top = y - menuRect.height;
  }

  // Ensure we don't go negative
  left = Math.max(0, left);
  top = Math.max(0, top);

  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  menu.style.visibility = 'visible';
}

/**
 * Attach keyboard navigation to a context menu element and every flyout opened inside it.
 *
 * - <kbd>↑</kbd>/<kbd>↓</kbd> move between the items of the menu (or submenu) that owns focus, wrapping.
 * - <kbd>→</kbd> opens the focused item's flyout and focuses into it; <kbd>←</kbd> closes a submenu.
 * - <kbd>Enter</kbd>/<kbd>Space</kbd> activate the focused item (or open its flyout).
 * - <kbd>Escape</kbd> closes the innermost flyout first, then the menu itself.
 *
 * @param menu - The root menu element (must have role="menu" children with role="menuitem")
 * @param onClose - Callback to run when the menu is closed via keyboard
 */
export function setupMenuKeyboard(menu: HTMLElement, onClose: () => void): void {
  // Recorded while capturing: a panel control that handles the key by calling
  // `ctx.back()` detaches its target before the event bubbles back up here.
  const panelKeys = new WeakMap<Event, HTMLElement>();
  menu.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      const panel = (e.target as Element).closest?.(`.${SUBPANEL_CLASS}`);
      if (panel instanceof HTMLElement && menu.contains(panel)) panelKeys.set(e, panel);
    },
    true,
  );
  menu.addEventListener('keydown', (e: KeyboardEvent) => {
    const panel = panelKeys.get(e);
    if (panel) {
      onPanelKey(e, panel);
      return;
    }
    if (e.key === 'Escape') {
      // The innermost open flyout closes first — wherever focus is (a hover-opened
      // flyout, or a submenu without enabled items, leaves it on the parent).
      e.preventDefault();
      if (closeInnermostFlyout(menu, true)) e.stopPropagation();
      else onClose();
      return;
    }
    const owner = (e.target as HTMLElement).closest<HTMLElement>('.tbw-context-menu') ?? menu;
    onMenuKey(e, owner, owner === menu ? null : owner.parentElement);
  });
}

/**
 * Keys inside a `subPanel` belong to its content; only <kbd>Escape</kbd> steps back
 * out, unless the content already handled it (`preventDefault()`, or it removed the
 * panel itself via `ctx.back()`). Escape never reaches the document's close-all handler.
 */
function onPanelKey(e: KeyboardEvent, panel: HTMLElement): void {
  if (e.key !== 'Escape') return;
  e.stopPropagation();
  const parentItem = panel.parentElement;
  if (!parentItem || e.defaultPrevented) return;
  e.preventDefault();
  closeFlyout(parentItem, true);
}

/** Arrow / Enter / Space navigation within the menu or submenu (`owner`) that has focus. */
function onMenuKey(e: KeyboardEvent, owner: HTMLElement, parentItem: HTMLElement | null): void {
  const items = ownItems(owner);
  const current = document.activeElement as HTMLElement;
  const idx = items.indexOf(current);

  switch (e.key) {
    case 'ArrowDown':
    case 'ArrowUp': {
      if (!items.length) return;
      e.preventDefault();
      const next =
        e.key === 'ArrowDown' ? (idx < items.length - 1 ? idx + 1 : 0) : idx > 0 ? idx - 1 : items.length - 1;
      items[next].focus();
      break;
    }
    case 'ArrowRight': {
      if (idx >= 0 && current.hasAttribute('aria-haspopup')) {
        e.preventDefault();
        current.click();
      }
      break;
    }
    case 'ArrowLeft': {
      // The focused item's own open flyout first (one without enabled items leaves
      // focus on its parent), else the submenu that holds focus.
      const target = idx >= 0 && current.getAttribute('aria-expanded') === 'true' ? current : parentItem;
      if (target) {
        e.preventDefault();
        e.stopPropagation();
        closeFlyout(target, true);
      }
      break;
    }
    case 'Enter':
    case ' ': {
      e.preventDefault();
      if (idx >= 0) current.click();
      break;
    }
  }
}

/**
 * Close the innermost open flyout inside `root` (document order puts the deepest
 * open parent last).
 *
 * @param root - Where to look (a menu element, or `document` for every open menu)
 * @param restoreFocus - Move focus to the flyout's parent item
 * @returns Whether a flyout was closed
 */
export function closeInnermostFlyout(root: ParentNode, restoreFocus = false): boolean {
  const open = root.querySelectorAll<HTMLElement>('.tbw-context-menu-item[aria-expanded="true"]');
  const innermost = open[open.length - 1];
  if (!innermost) return false;
  closeFlyout(innermost, restoreFocus);
  return true;
}

/**
 * Focus the first non-disabled menu item.
 *
 * @param menu - The menu element
 */
export function focusFirstMenuItem(menu: HTMLElement): void {
  const first = menu.querySelector<HTMLElement>('[role="menuitem"]:not(.disabled)');
  first?.focus();
}
