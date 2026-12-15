/**
 * Context Menu Plugin (Class-based)
 *
 * Provides right-click context menu functionality for tbw-grid.
 * Supports custom menu items, submenus, icons, shortcuts, and dynamic item generation.
 */

import { CONTEXT_MENU_SLOT_OVERFLOW } from '../../core/internal/diagnostics';
import { getDeepActiveElement, isDevelopment } from '../../core/internal/utils';
import type { PluginManifest } from '../../core/plugin/base-plugin';
import { BaseGridPlugin } from '../../core/plugin/base-plugin';
import contextMenuStyles from './context-menu.css?inline';
import {
  buildMenuItems,
  closeInnermostFlyout,
  collapseSeparators,
  createMenuElement,
  disposeMenu,
  focusFirstMenuItem,
  positionMenu,
  setupMenuKeyboard,
} from './menu';
import type { ContextMenuConfig, ContextMenuItem, ContextMenuParams, HeaderContextMenuItem } from './types';

/** Query type for collecting context menu items from plugins */
const QUERY_GET_CONTEXT_MENU_ITEMS = 'getContextMenuItems';

/** Shared AbortController for global document listeners (all instances share one) */
let globalAbortController: AbortController | null = null;
/** Global stylesheet for context menu (injected once) */
let globalStyleSheet: HTMLStyleElement | null = null;
/** Reference count for instances using global handlers */
let globalHandlerRefCount = 0;
/**
 * Active plugin instances. The shared global close handlers (Escape / scroll /
 * click outside) iterate this set and call `hideMenu()` on each instance so
 * per-instance state (`isOpen`) stays in sync when a
 * menu is closed without going through the owning plugin's API.
 */
const activeInstances = new Set<ContextMenuPlugin>();

/** Remove every context menu in the document, running open flyouts' cleanups first. */
function disposeAllMenuElements(): void {
  document.querySelectorAll<HTMLElement>('.tbw-context-menu').forEach(disposeMenu);
}

/** Whether focus has fallen back to the document (its owner was removed or blurred). */
function isFocusLost(): boolean {
  const active = document.activeElement;
  return !active || active === document.body;
}

/**
 * Whether an event originated inside an open context menu (or one of its flyouts).
 * For clicks this MUST be evaluated in the capture phase: a `subPanel` control that
 * calls `ctx.back()` removes its target before the click bubbles to the document.
 */
function isInsideMenu(e: Event): boolean {
  const target = e.target;
  return target instanceof Element && target.closest('.tbw-context-menu') !== null;
}

/**
 * Context Menu Plugin for tbw-grid
 *
 * Adds a customizable right-click menu to grid cells. Build anything from simple
 * copy/paste actions to complex nested menus with conditional visibility, icons,
 * and keyboard shortcuts.
 *
 * ## Installation
 *
 * ```ts
 * import { ContextMenuPlugin } from '@toolbox-web/grid/plugins/context-menu';
 * ```
 *
 * ## Menu Item Structure
 *
 * | Property | Type | Description |
 * |----------|------|-------------|
 * | `id` | `string` | Unique item identifier |
 * | `name` | `string` | Display label |
 * | `icon` | `string` | Icon class or HTML |
 * | `shortcut` | `string` | Keyboard shortcut hint |
 * | `action` | `(params) => void` | Click handler |
 * | `disabled` | `boolean \| (params) => boolean` | Disable condition |
 * | `visible` | `boolean \| (params) => boolean` | Visibility condition |
 * | `items` | `MenuItem[]` | Submenu items |
 * | `subPanel` | `(container, ctx) => cleanup?` | Rich flyout content instead of a submenu list |
 * | `separator` | `boolean` | Create a divider line |
 * | `label` | `string` | With `separator: true`, renders a group header (divider with inline label) |
 *
 * ## Menu Context (params)
 *
 * | Property | Type | Description |
 * |----------|------|-------------|
 * | `rowIndex` | `number` | Clicked row index |
 * | `colIndex` | `number` | Clicked column index |
 * | `field` | `string` | Column field name |
 * | `value` | `any` | Cell value |
 * | `row` | `any` | Full row data |
 * | `column` | `ColumnConfig` | Column configuration |
 *
 * ## CSS Custom Properties
 *
 * | Property | Default | Description |
 * |----------|---------|-------------|
 * | `--tbw-context-menu-bg` | `var(--tbw-color-panel-bg)` | Menu background |
 * | `--tbw-context-menu-fg` | `var(--tbw-color-fg)` | Menu text color |
 * | `--tbw-context-menu-hover` | `var(--tbw-color-row-hover)` | Item hover background |
 * | `--tbw-context-menu-group-header-fg` | `var(--tbw-context-menu-muted)` | Group header label color |
 * | `--tbw-context-menu-group-header-size` | `var(--tbw-font-size-xs)` | Group header label size |
 *
 * @example Basic Context Menu
 * ```ts
 * import '@toolbox-web/grid';
 * import { ContextMenuPlugin } from '@toolbox-web/grid/plugins/context-menu';
 *
 * grid.gridConfig = {
 *   plugins: [
 *     new ContextMenuPlugin({
 *       items: [
 *         { id: 'copy', name: 'Copy', shortcut: 'Ctrl+C', action: (ctx) => navigator.clipboard.writeText(ctx.value) },
 *         { separator: true, id: 'sep1', name: '' },
 *         { id: 'delete', name: 'Delete', action: (ctx) => removeRow(ctx.rowIndex) },
 *       ],
 *     }),
 *   ],
 * };
 * ```
 *
 * @example Conditional Menu Items
 * ```ts
 * new ContextMenuPlugin({
 *   items: [
 *     { id: 'edit', name: 'Edit', visible: (ctx) => ctx.column.editable === true },
 *     { id: 'delete', name: 'Delete', disabled: (ctx) => ctx.row.locked === true },
 *   ],
 * })
 * ```
 *
 * ## Plugin contributions
 *
 * Other plugins add items through the `getContextMenuItems` query. Each plugin gets
 * **one** top-level slot per menu and nests further actions in that item's
 * `subMenu`/`subPanel`; a plugin returning more logs a development warning (`TBW026`).
 * Set `pluginItemLayout: 'flat'` to list every plugin action inline instead.
 *
 * ## Touch input and the long-press priority order
 *
 * The menu is opened by a native `contextmenu` event, which browsers already
 * synthesise from a right-click, a trackpad two-finger tap **and** a touch
 * long-press. There is therefore no long-press polyfill here — but a long-press
 * is an overloaded gesture, so the grid resolves it in a fixed order:
 *
 * | Target | Long-press opens | Condition |
 * |---|---|---|
 * | Header cell | Column header menu | When the header-menu plugin is registered (#270, not yet built) |
 * | Row | Touch selection mode | When `SelectionPlugin` runs in `mode: 'row'` |
 * | Cell | Cell range painting | When `SelectionPlugin` runs in `mode: 'cell'` or `'range'` |
 * | Row / cell | **This menu** | Otherwise |
 *
 * The mechanism is deliberately passive. `event-delegation.ts` promotes a
 * coarse long-press after 400 ms and offers it to the plugins; if one *claims*
 * it, the grid suppresses the browser's own `contextmenu` for a short window so
 * a menu does not pop on top of the gesture that was just consumed. If nothing
 * claims it, no suppression happens and this plugin opens exactly as it does
 * for a right-click.
 *
 * When selection mode has consumed the long-press, these items remain reachable
 * through the **More…** button in `SelectionPlugin`'s selection toolbar, so
 * touch users never lose right-click parity.
 *
 * @see {@link ContextMenuConfig} for configuration options
 * @see {@link ContextMenuItem} for menu item structure
 * @see {@link ContextMenuParams} for action callback parameters
 *
 * @internal Extends BaseGridPlugin
 * @since 0.1.1
 */
export class ContextMenuPlugin extends BaseGridPlugin<ContextMenuConfig> {
  /**
   * Plugin manifest - declares queries used by this plugin.
   * @internal
   */
  static override readonly manifest: PluginManifest = {
    queries: [
      {
        type: QUERY_GET_CONTEXT_MENU_ITEMS,
        description: 'Collects context menu items from other plugins for header right-click menus',
      },
    ],
  };

  /** @internal */
  readonly name = 'contextMenu';

  /** @internal */
  protected override get defaultConfig(): Partial<ContextMenuConfig> {
    return {
      items: this.createDefaultItems(),
    };
  }

  private createDefaultItems(): ContextMenuItem[] {
    return [
      {
        id: 'copy',
        name: 'Copy',
        shortcut: 'Ctrl+C',
        hidden: () => !this.grid?.getPluginByName('clipboard'),
        action: () => {
          this.grid?.query('clipboard:copy', undefined);
        },
      },
      { separator: true, id: 'sep1', name: '' },
      {
        id: 'export-csv',
        name: 'Export CSV',
        hidden: () => !this.grid?.getPluginByName('export'),
        action: () => {
          this.grid?.query('export:csv', undefined);
        },
      },
    ];
  }

  // #region Internal State
  private isOpen = false;
  private position = { x: 0, y: 0 };
  private params: ContextMenuParams | null = null;
  private menuElement: HTMLElement | null = null;
  /** Element focused when the menu opened; focus returns there when the menu closes while holding it (#780). */
  private returnFocus: HTMLElement | null = null;
  /** Host element the `contextmenu` listener is currently bound to (guards against double-binding). */
  private boundHost: HTMLElement | null = null;
  /** Item-id sets already reported by {@link reportSlotOverflow} (one warning per offender). */
  private reportedOverflows = new Set<string>();
  // #endregion

  // #region Lifecycle

  /** @internal */
  override attach(grid: import('../../core/plugin/base-plugin').GridElement): void {
    super.attach(grid);
    this.installGlobalHandlers();
    globalHandlerRefCount++;
    activeInstances.add(this);
  }

  /** @internal */
  override detach(): void {
    this.hideMenu();
    this.params = null;
    this.boundHost = null;
    activeInstances.delete(this);
    this.uninstallGlobalHandlers();
  }
  // #endregion

  // #region Private Methods

  /**
   * Sync the selection with the cell the menu was invoked on — identically for
   * every invocation (mouse right-click, touch long-press, Shift+F10, the
   * ContextMenu key, a synthesised `contextmenu`), since all of them land here.
   *
   * `SelectionPlugin` keeps a selection the cell is already part of (so the menu
   * acts on all of it) and otherwise moves the selection to that row/cell, in
   * every selection mode. Queried rather than imported for loose coupling.
   *
   * @returns Sorted row indices the menu acts on — `[rowIndex]` when no selection
   * plugin is loaded or the target could not be selected (e.g. `isSelectable`).
   */
  private syncSelectionOnContextMenu(rowIndex: number, colIndex: number): number[] {
    if (rowIndex < 0) return [];
    const selected = this.grid?.query<number[]>('selectContextMenuTarget', { rowIndex, colIndex })?.[0];
    return selected?.includes(rowIndex) ? selected : [rowIndex];
  }

  /**
   * CSS variables to copy from the grid element to the context menu.
   * Includes both base variables and context-menu specific overrides.
   */
  private static readonly CSS_VARS_TO_COPY = [
    // Base palette (for themes that only set base vars)
    '--tbw-color-panel-bg',
    '--tbw-color-fg',
    '--tbw-color-fg-muted',
    '--tbw-color-border',
    '--tbw-color-row-hover',
    '--tbw-color-shadow',
    '--tbw-color-danger',
    '--tbw-border-radius',
    '--tbw-font-family',
    '--tbw-font-size-sm',
    '--tbw-font-size-xs',
    '--tbw-font-size-2xs',
    '--tbw-spacing-xs',
    '--tbw-spacing-sm',
    '--tbw-icon-size',
    '--tbw-menu-min-width',
    '--tbw-menu-item-padding',
    '--tbw-menu-item-gap',
    // Context menu specific overrides
    '--tbw-context-menu-bg',
    '--tbw-context-menu-fg',
    '--tbw-context-menu-border',
    '--tbw-context-menu-radius',
    '--tbw-context-menu-shadow',
    '--tbw-context-menu-hover',
    '--tbw-context-menu-danger',
    '--tbw-context-menu-muted',
    '--tbw-context-menu-min-width',
    '--tbw-context-menu-font-size',
    '--tbw-context-menu-font-family',
    '--tbw-context-menu-item-padding',
    '--tbw-context-menu-item-gap',
    '--tbw-context-menu-icon-size',
    '--tbw-context-menu-shortcut-size',
    '--tbw-context-menu-arrow-size',
    '--tbw-context-menu-group-header-fg',
    '--tbw-context-menu-group-header-size',
    // Icon variables for context menu icons rendered outside tbw-grid. The submenu
    // arrow falls back to the expand icon (#938).
    '--tbw-icon-submenu-arrow',
    '--tbw-icon-submenu-arrow-mask',
    '--tbw-icon-expand',
    '--tbw-icon-expand-mask',
    // Filtering's menu slots render its `filter` icon (#934)
    '--tbw-icon-filter',
    '--tbw-icon-filter-mask',
    // Plugin icons in contributed menu items (#938): Filtering's clear items,
    // PinnedColumns' pin items, Visibility's hide item
    '--tbw-icon-close',
    '--tbw-icon-close-mask',
    '--tbw-icon-pin',
    '--tbw-icon-pin-mask',
    '--tbw-icon-pin-left',
    '--tbw-icon-pin-left-mask',
    '--tbw-icon-pin-right',
    '--tbw-icon-pin-right-mask',
    '--tbw-icon-hide-column',
    '--tbw-icon-hide-column-mask',
  ];

  /**
   * Copy CSS custom properties from the grid element to the menu element.
   * This allows the context menu (appended to document.body) to inherit
   * theme variables set on tbw-grid.
   */
  private copyGridStyles(menuElement: HTMLElement): void {
    const gridEl = this.gridElement;
    if (!gridEl) return;

    const computed = getComputedStyle(gridEl);
    const styles: string[] = [];

    // Copy color-scheme so light-dark() can resolve in the context menu
    const colorScheme = computed.getPropertyValue('color-scheme').trim();
    if (colorScheme) {
      styles.push(`color-scheme: ${colorScheme}`);
    }

    for (const varName of ContextMenuPlugin.CSS_VARS_TO_COPY) {
      const value = computed.getPropertyValue(varName).trim();
      if (value) {
        styles.push(`${varName}: ${value}`);
      }
    }

    if (styles.length > 0) {
      // Append to existing inline styles (don't overwrite)
      const existing = menuElement.getAttribute('style') || '';
      menuElement.setAttribute('style', existing + styles.join('; ') + ';');
    }
  }

  private installGlobalHandlers(): void {
    // Inject global stylesheet for context menu (once)
    // Only inject if we have valid CSS text (Vite's ?inline import)
    // When importing from source without Vite, the import is a module object, not a string
    if (
      !globalStyleSheet &&
      typeof document !== 'undefined' &&
      typeof contextMenuStyles === 'string' &&
      contextMenuStyles
    ) {
      globalStyleSheet = document.createElement('style');
      globalStyleSheet.id = 'tbw-context-menu-styles';
      globalStyleSheet.textContent = contextMenuStyles;
      document.head.appendChild(globalStyleSheet);
    }

    if (!globalAbortController) {
      globalAbortController = new AbortController();
      const signal = globalAbortController.signal;

      const closeAllMenus = () => {
        // Route through each plugin instance so per-instance state
        // (`isOpen`) stays consistent. Falls back to
        // a DOM sweep for any orphaned menus (e.g. plugin already detached).
        for (const instance of activeInstances) {
          if (instance.isMenuOpen()) instance.hideMenu();
        }
        disposeAllMenuElements();
      };

      // Close menu on click outside. Clicks inside the menu belong to it — a disabled
      // item, a flyout parent, or interactive `subPanel` content must not close it.
      // Decided while capturing: before any handler can detach the target, and before
      // a handler that calls `stopPropagation()` (e.g. a header filter button) can
      // hide the click from the document (#972).
      document.addEventListener(
        'click',
        (e: MouseEvent) => {
          if (!isInsideMenu(e)) closeAllMenus();
        },
        { capture: true, signal },
      );

      // Close on escape — the innermost open flyout first (e.g. one opened by hover
      // while focus stayed outside the menu), then every menu. Skipped when a handler
      // already consumed the key.
      document.addEventListener(
        'keydown',
        (e: KeyboardEvent) => {
          if (e.key !== 'Escape' || e.defaultPrevented) return;
          if (!closeInnermostFlyout(document)) closeAllMenus();
        },
        { signal },
      );

      // Close on scroll (any scrollable ancestor) — but not when scrolling a list inside the menu.
      document.addEventListener(
        'scroll',
        (e: Event) => {
          if (!isInsideMenu(e)) closeAllMenus();
        },
        { capture: true, signal },
      );
    }
  }

  /**
   * Clean up global handlers when the last instance detaches.
   * Uses reference counting to ensure handlers persist while any grid uses the plugin.
   */
  private uninstallGlobalHandlers(): void {
    globalHandlerRefCount--;
    if (globalHandlerRefCount > 0) return;

    // Last instance - abort all global listeners at once
    if (globalAbortController) {
      globalAbortController.abort();
      globalAbortController = null;
    }
    if (globalStyleSheet) {
      globalStyleSheet.remove();
      globalStyleSheet = null;
    }
  }

  /**
   * Query all plugins for context menu items via the query system.
   * Each plugin that handles `getContextMenuItems` can return an array of HeaderContextMenuItem.
   *
   * Each plugin owns ONE top-level slot: further actions belong in the item's
   * `subMenu`/`subPanel`. A response with more is still rendered (dropping
   * actions would be worse than clutter) but reported once in development.
   * Plugin items render as one block ordered by `order` — no per-band separators,
   * which would put a divider between almost every single-slot item. With
   * `pluginItemLayout: 'flat'` the `subMenu`s are expanded inline instead and the
   * tens-band dividers return.
   */
  private collectPluginItems(params: ContextMenuParams): HeaderContextMenuItem[] {
    if (!this.grid) return [];

    const responses = this.grid.query<HeaderContextMenuItem[]>(QUERY_GET_CONTEXT_MENU_ITEMS, params);
    const items: HeaderContextMenuItem[] = [];

    for (const response of responses) {
      if (Array.isArray(response)) {
        if (isDevelopment()) this.reportSlotOverflow(response);
        items.push(...response);
      }
    }

    // Sort by order (default 100), then stable by insertion order
    items.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
    if (this.config.pluginItemLayout !== 'flat') return items;
    return this.insertGroupSeparators(this.flattenPluginItems(items));
  }

  /**
   * Expand every list flyout in place: a `subMenu` item is replaced by its children,
   * which take over its `order` (and so its band) and inherit its `disabled` state —
   * switching layout must never enable an action. `subPanel` items stay as flyouts.
   */
  private flattenPluginItems(items: HeaderContextMenuItem[]): HeaderContextMenuItem[] {
    return items.flatMap((item) =>
      item.subMenu?.length && !item.subPanel
        ? this.flattenPluginItems(
            item.subMenu.map((child) => ({
              ...child,
              order: item.order,
              disabled: !!(child.disabled || item.disabled),
            })),
          )
        : [item],
    );
  }

  /**
   * Insert separators between groups of items with different order ranges.
   * Groups are defined by the tens digit (10-19, 20-29, etc.). Flat layout only.
   */
  private insertGroupSeparators(items: HeaderContextMenuItem[]): HeaderContextMenuItem[] {
    const result: HeaderContextMenuItem[] = [];
    let lastGroup = -1;
    for (const item of items) {
      const group = Math.floor((item.order ?? 100) / 10);
      if (!item.separator && lastGroup >= 0 && group !== lastGroup) {
        result.push({ id: `__sep-${lastGroup}-${group}`, label: '', separator: true, action: () => undefined });
      }
      if (!item.separator) lastGroup = group;
      result.push(item);
    }
    return result;
  }

  /** Warn (once per distinct item set) when one plugin's response holds more than one top-level item. */
  private reportSlotOverflow(response: HeaderContextMenuItem[]): void {
    const ids = response.filter((item) => item && !item.separator).map((item) => item.id);
    if (ids.length < 2) return;
    const key = ids.join('|');
    if (this.reportedOverflows.has(key)) return;
    this.reportedOverflows.add(key);
    this.warn(
      CONTEXT_MENU_SLOT_OVERFLOW,
      `A plugin contributed ${ids.length} top-level context-menu items (${ids.join(', ')}). ` +
        `Each plugin gets one slot per menu — nest the extra actions in that item's \`subMenu\` (or \`subPanel\`).`,
    );
  }

  /**
   * Convert plugin-contributed HeaderContextMenuItems to the internal ContextMenuItem format.
   */
  private convertPluginItems(items: HeaderContextMenuItem[]): ContextMenuItem[] {
    return items.map((item) => ({
      id: item.id,
      name: item.label,
      icon: item.icon,
      shortcut: item.shortcut,
      disabled: item.disabled ?? false,
      action: () => item.action(),
      separator: item.separator,
      cssClass: item.cssClass,
      title: item.title,
      subMenu: item.subMenu?.length ? this.convertPluginItems(item.subMenu) : undefined,
      subPanel: item.subPanel,
    }));
  }
  // #endregion

  // #region Hooks

  /**
   * Shared logic to build menu items, create the menu element, and show it.
   * Used by both the contextmenu mouse handler and keyboard triggers.
   *
   * @param params - Context menu parameters
   * @param x - Viewport X coordinate
   * @param y - Viewport Y coordinate
   * @param focusFirst - Whether to focus the first menu item (keyboard-triggered)
   */
  private openMenuAt(params: ContextMenuParams, x: number, y: number, focusFirst = false): void {
    this.params = params;
    this.position = { x, y };

    // Collect plugin-contributed items via the query system
    const pluginItems = this.collectPluginItems(params);

    // Build configured items
    let items = buildMenuItems(this.config.items ?? this.createDefaultItems(), params);

    // Merge plugin items with configured items
    if (pluginItems.length > 0) {
      const converted = this.convertPluginItems(pluginItems);
      if (items.length > 0 && converted.length > 0) {
        items = [...items, { id: '__plugin-sep', name: '', separator: true }, ...converted];
      } else {
        items = [...items, ...converted];
      }
    }

    // Collapse consecutive/leading/trailing separators
    items = collapseSeparators(items);

    if (!items.length) return;

    // Close any open context menu (including from other grids)
    for (const instance of activeInstances) {
      if (instance !== this && instance.isMenuOpen()) instance.hideMenu();
    }
    this.hideMenu();
    disposeAllMenuElements();

    const focused = getDeepActiveElement();
    this.returnFocus = focused instanceof HTMLElement && focused !== document.body ? focused : null;

    this.menuElement = createMenuElement(
      items,
      params,
      (item) => {
        if (item.action) {
          item.action(params);
        }
        this.hideMenu();
      },
      // The submenu arrow defaults to the expand icon (#938), mirroring the CSS fallback.
      this.grid?.gridConfig?.icons?.submenuArrow ?? this.grid?.gridConfig?.icons?.expand,
      // `ctx.close()` comes from panel content, which may already have removed its focused control.
      () => this.closeMenu(true),
    );

    // Attach keyboard navigation (arrow keys, Enter, Escape)
    setupMenuKeyboard(this.menuElement, () => this.hideMenu());

    document.body.appendChild(this.menuElement);
    this.copyGridStyles(this.menuElement);
    positionMenu(this.menuElement, x, y);
    this.isOpen = true;

    if (focusFirst) {
      focusFirstMenuItem(this.menuElement);
    }

    this.emit('context-menu-open', { params, items });
  }

  /**
   * Open the menu on the currently focused cell, positioned under it.
   *
   * Shared by the keyboard triggers and by `contextmenu` events that carry no
   * usable target (see {@link handleContextMenu}).
   */
  private openMenuAtFocusedCell(event: MouseEvent | KeyboardEvent): boolean {
    const grid = this.grid;
    if (!grid) return false;

    const rowIndex = grid._focusRow;
    const colIndex = grid._focusCol;
    if (rowIndex < 0 || colIndex < 0) return false;

    const column = this.visibleColumns[colIndex];
    const row = this.rows[rowIndex];

    // Find the focused cell element to position the menu near it
    const cellEl = this.gridElement?.querySelector<HTMLElement>(`[data-row="${rowIndex}"][data-col="${colIndex}"]`);
    // A loading placeholder rendered as a loading row has no cells, and right-clicking
    // it opens nothing — keep the keyboard path in line so consumer `items(params)`
    // never receives one. (`placeholderRendering: 'columns'` renders real cells.)
    if (!cellEl && (row as { __loading?: unknown } | undefined)?.__loading === true) return false;
    let x = 0;
    let y = 0;
    if (cellEl) {
      const rect = cellEl.getBoundingClientRect();
      x = rect.left + rect.width / 2;
      y = rect.bottom;
    }

    const selectedRows = this.syncSelectionOnContextMenu(rowIndex, colIndex);

    this.openMenuAt(
      {
        row,
        rowIndex,
        column,
        columnIndex: colIndex,
        field: column?.field ?? '',
        value: row?.[column?.field as keyof typeof row] ?? null,
        isHeader: false,
        event,
        selectedRows,
      },
      x,
      y,
      true,
    );
    return true;
  }

  /**
   * Open the menu for a `contextmenu` event.
   *
   * `event.target` is authoritative for a real right-click and for a real touch
   * long-press. It is *not* for a synthesised menu (`button === -1` — the
   * ContextMenu key, and DevTools touch emulation, which routes right-click and
   * two-finger tap through that same path): Chrome discards the gesture
   * position and dispatches at `document.activeElement`, with coordinates at
   * that element's centre. Hit-testing those coordinates would therefore resolve
   * an arbitrary cell, so the only safe fallback is the focused cell.
   */
  private handleContextMenu = (e: Event): void => {
    const event = e as MouseEvent;
    // A right-click inside a nested grid is that grid's menu to open (#585).
    if (!this.isOwnTarget(event)) return;
    event.preventDefault();

    const target = event.target as HTMLElement | null;
    const cell = target?.closest('[data-row][data-col]');
    const header = target?.closest('[part~="header-cell"]');

    let params: ContextMenuParams;

    if (cell) {
      const rowIndex = parseInt(cell.getAttribute('data-row') ?? '-1', 10);
      const colIndex = parseInt(cell.getAttribute('data-col') ?? '-1', 10);
      const column = this.visibleColumns[colIndex];
      const row = this.rows[rowIndex];

      const selectedRows = this.syncSelectionOnContextMenu(rowIndex, colIndex);

      params = {
        row,
        rowIndex,
        column,
        columnIndex: colIndex,
        field: column?.field ?? '',
        value: row?.[column?.field as keyof typeof row] ?? null,
        isHeader: false,
        event,
        selectedRows,
      };
    } else if (header) {
      const colIndex = parseInt(header.getAttribute('data-col') ?? '-1', 10);
      const column = this.visibleColumns[colIndex];

      params = {
        row: null,
        rowIndex: -1,
        column,
        columnIndex: colIndex,
        field: column?.field ?? '',
        value: null,
        isHeader: true,
        event,
        selectedRows: [],
      };
    } else {
      // Synthesised menu that hit nothing resolvable — treat it like the
      // keyboard trigger and open on the focused cell.
      if (event.button === -1 && event.target === this.boundHost) {
        this.openMenuAtFocusedCell(event);
      }
      return;
    }

    this.openMenuAt(params, event.clientX, event.clientY);
  };

  /** @internal */
  override afterRender(): void {
    const gridEl = this.gridElement;
    if (!gridEl || this.boundHost === gridEl) return;
    this.boundHost = gridEl;

    // Bound on the host rather than `.tbw-grid-root`: a synthesised
    // `contextmenu` is dispatched at the focused element — which is the host
    // itself — and would never reach a listener on the inner container.
    gridEl.addEventListener('contextmenu', this.handleContextMenu, { signal: this.disconnectSignal });
  }

  /**
   * Handle keyboard shortcuts to open the context menu.
   * Shift+F10 and the dedicated ContextMenu key open the menu at the focused cell.
   * @internal
   */
  override onKeyDown(event: KeyboardEvent): boolean | void {
    // Shift+F10 or the dedicated ContextMenu/Application key
    const isShiftF10 = event.key === 'F10' && event.shiftKey;
    const isContextMenuKey = event.key === 'ContextMenu';

    if (!isShiftF10 && !isContextMenuKey) return;

    // Prevent the browser's native context menu from appearing
    event.preventDefault();

    if (!this.openMenuAtFocusedCell(event)) return;
    return true;
  }
  // #endregion

  // #region Public API

  /**
   * Programmatically show the context menu at the specified position.
   *
   * Use this to open the menu from custom UI elements or keyboard shortcuts
   * without requiring a native `contextmenu` event.
   *
   * @param x - Viewport X coordinate (pixels)
   * @param y - Viewport Y coordinate (pixels)
   * @param params - Partial context menu parameters — unspecified fields receive sensible defaults
   *
   * @example
   * ```ts
   * const menu = grid.getPluginByName('context-menu');
   * // Open menu at a button's position with row context
   * const rect = button.getBoundingClientRect();
   * menu.showMenu(rect.left, rect.bottom, {
   *   row: selectedRow,
   *   rowIndex: 3,
   *   column: columns[0],
   * });
   * ```
   */
  showMenu(x: number, y: number, params: Partial<ContextMenuParams>): void {
    const fullParams: ContextMenuParams = {
      row: params.row ?? null,
      rowIndex: params.rowIndex ?? -1,
      column: params.column ?? null,
      columnIndex: params.columnIndex ?? -1,
      field: params.field ?? '',
      value: params.value ?? null,
      isHeader: params.isHeader ?? false,
      event: params.event ?? new MouseEvent('contextmenu'),
      selectedRows: params.selectedRows ?? [],
    };

    this.openMenuAt(fullParams, x, y);
  }

  /**
   * Hide the context menu if it is currently open.
   *
   * When focus is inside the menu, it returns to the element that was focused
   * when the menu opened (or to the grid when that element is gone).
   * Safe to call even when the menu is already closed.
   */
  hideMenu(): void {
    this.closeMenu(false);
  }

  /**
   * Close the menu and return focus it held (#780).
   *
   * @param reclaimLostFocus - The close was requested from inside the menu, so focus on
   *   `<body>` means a menu control holding it was removed first (e.g. a `subPanel` that
   *   unmounts its content before calling `ctx.close()`).
   */
  private closeMenu(reclaimLostFocus: boolean): void {
    const menu = this.menuElement;
    const returnFocus = this.returnFocus;
    // Cleared before disposal so a `subPanel` cleanup that calls back in is a no-op.
    this.menuElement = null;
    this.returnFocus = null;
    this.isOpen = false;
    if (!menu) return;
    // Only reclaim focus the menu still holds: an action or outside click may have moved it on purpose.
    const hadFocus = menu.contains(document.activeElement) || (reclaimLostFocus && isFocusLost());
    disposeMenu(menu);
    // A `subPanel` cleanup may itself have moved focus during disposal.
    if (!hadFocus || !isFocusLost()) return;
    const target = returnFocus?.isConnected ? returnFocus : this.gridElement;
    target?.focus({ preventScroll: true });
  }

  /**
   * Check if the context menu is currently open.
   *
   * @returns `true` when the menu is visible
   */
  isMenuOpen(): boolean {
    return this.isOpen;
  }
  // #endregion

  // Styles are injected globally via installGlobalHandlers() since menu renders in document.body
}
