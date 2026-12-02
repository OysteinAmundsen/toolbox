/**
 * Context Menu Plugin Types
 *
 * Type definitions for the context menu feature.
 */

/**
 * Context menu item definition.
 * Supports icons, shortcuts, submenus, separators, group headers (labelled separators),
 * and dynamic disabled/hidden states.
 * @since 0.1.1
 */
export interface ContextMenuItem {
  /** Unique identifier for the menu item */
  id: string;
  /** Display label for the menu item */
  name: string;
  /** Optional icon (HTML string, emoji, or icon class) */
  icon?: string;
  /** Optional keyboard shortcut hint (display only). String array renders as key combo (e.g. ['Ctrl', 'A'] → `<code>Ctrl</code>+<code>A</code>`) */
  shortcut?: string | string[];
  /** Whether the item is disabled (static or dynamic) */
  disabled?: boolean | ((params: ContextMenuParams) => boolean);
  /** Whether the item is hidden (static or dynamic) */
  hidden?: boolean | ((params: ContextMenuParams) => boolean);
  /** Action handler when the item is clicked */
  action?: (params: ContextMenuParams) => void;
  /** Nested submenu items */
  subMenu?: ContextMenuItem[];
  /**
   * Render arbitrary content into a flyout instead of a list of sub-items — for
   * example a small form. Called when the item is hovered, clicked, or opened with
   * <kbd>→</kbd>/<kbd>Enter</kbd>/<kbd>Space</kbd>. `action` is not invoked for
   * such an item.
   *
   * Return a cleanup function to release resources; it runs whenever the flyout
   * closes (pointer leaves it, <kbd>Escape</kbd>, or the whole menu closes).
   *
   * @example
   * ```ts
   * {
   *   id: 'rename',
   *   name: 'Rename',
   *   subPanel: (container, ctx) => {
   *     const input = document.createElement('input');
   *     input.addEventListener('change', () => { rename(input.value); ctx.close(); });
   *     container.appendChild(input);
   *   },
   * }
   * ```
   * @since 3.13.0
   */
  subPanel?: ContextMenuSubPanelRenderer;
  /** Whether this is a separator (id and name required but ignored) */
  separator?: boolean;
  /**
   * Turns a separator into a **group header** — a divider with this text inline,
   * labelling the items that follow it. Only read when `separator: true`.
   *
   * Like plain separators, group headers are not focusable or clickable. A header
   * whose group has no visible items (all hidden) is dropped automatically, and a
   * plain separator directly before a header is absorbed by it. Unlike a plain
   * separator, a header may lead the menu.
   *
   * @example
   * ```ts
   * { id: 'row-group', name: '', separator: true, label: 'Row' }
   * ```
   * @since 3.11.0
   */
  label?: string;
  /** Optional CSS class to add to the menu item */
  cssClass?: string;
  /**
   * Tooltip text (the item's `title` attribute) — e.g. the full text of a truncated label.
   * @since 3.13.0
   */
  title?: string;
}

/**
 * Controls handed to a {@link ContextMenuSubPanelRenderer}.
 * @since 3.13.0
 */
export interface ContextMenuSubPanelContext {
  /** Close the whole context menu (e.g. after the panel applied its change). */
  close(): void;
  /** Close only this flyout and return focus to the menu item that opened it. */
  back(): void;
}

/**
 * Renders rich content into a context-menu flyout. Return a cleanup function to
 * release resources when the flyout closes.
 * @since 3.13.0
 */
export type ContextMenuSubPanelRenderer = (
  container: HTMLElement,
  ctx: ContextMenuSubPanelContext,
) => void | (() => void);

/**
 * Parameters passed to context menu callbacks.
 * Provides context about what element triggered the menu.
 * @since 0.1.1
 */
export interface ContextMenuParams {
  /** The row data object (null for header clicks) */
  row: unknown;
  /** The row index (-1 for header clicks) */
  rowIndex: number;
  /** The column configuration */
  column: unknown;
  /** The column index */
  columnIndex: number;
  /** The field name of the column */
  field: string;
  /** The cell value (null for header clicks) */
  value: unknown;
  /** Whether the context menu was triggered on a header */
  isHeader: boolean;
  /** The original mouse or keyboard event */
  event: MouseEvent | KeyboardEvent;
  /**
   * The currently selected row indices (sorted ascending), after the selection
   * was synced to the target cell — identically for right-click, touch
   * long-press, Shift+F10, and the ContextMenu key.
   * Populated from the SelectionPlugin in every mode: the selected rows in
   * row mode, the selected cell's row in cell mode, and every row a selected
   * range covers in range mode.
   * If the target row is not part of the selection (or no SelectionPlugin is
   * loaded), this contains only the target row index.
   */
  selectedRows: number[];
}

/**
 * Configuration options for the context menu plugin.
 * @since 0.1.1
 */
export interface ContextMenuConfig {
  /** Menu items - static array or function returning items */
  items?: ContextMenuItem[] | ((params: ContextMenuParams) => ContextMenuItem[]);
  /**
   * How items contributed by other plugins (Filtering, Visibility, Pinned Columns,
   * Reorder Columns, Selection, …) are laid out.
   *
   * - `'nested'` (default): each plugin takes one slot. A plugin with several actions
   *   shows a single item that opens them in a flyout (e.g. `Pin Column ▸`).
   * - `'flat'`: every plugin action is listed directly in the menu, with a divider
   *   between plugin groups. Items that render rich content (`subPanel`) still open
   *   as a flyout, since they cannot be shown as a list.
   *
   * Your own `items` are never rearranged.
   *
   * @default 'nested'
   * @since 3.13.0
   */
  pluginItemLayout?: 'nested' | 'flat';
}

/**
 * Context menu item contributed by plugins via the `getContextMenuItems` query.
 *
 * Plugins return these from `handleQuery({ type: 'getContextMenuItems' })` to add
 * items to the right-click context menu. Unlike user-configured `ContextMenuItem`,
 * these are lightweight and statically typed — no dynamic `disabled`/`hidden` callbacks
 * (the plugin decides at query time what to include).
 *
 * **One slot per plugin:** return at most **one** top-level item per menu. Put any
 * further actions in that item's {@link HeaderContextMenuItem.subMenu | subMenu}
 * (a list flyout) or {@link HeaderContextMenuItem.subPanel | subPanel} (rich
 * content). This keeps the menu short no matter how many plugins contribute; a
 * development warning (`TBW026`) names any plugin that returns more.
 *
 * @example
 * ```typescript
 * override handleQuery(query: PluginQuery): unknown {
 *   if (query.type === 'getContextMenuItems') {
 *     const { column } = query.context as ContextMenuParams;
 *     return [
 *       { id: 'hide-column', label: 'Hide Column', icon: '👁', action: () => this.hideColumn(column.field) },
 *     ] satisfies HeaderContextMenuItem[];
 *   }
 * }
 * ```
 *
 * @category Plugin Development
 * @since 1.15.0
 */
export interface HeaderContextMenuItem {
  /** Unique identifier for the menu item */
  id: string;
  /** Display label */
  label: string;
  /** Optional icon (HTML string, emoji, or SVG string) */
  icon?: string;
  /** Optional keyboard shortcut hint (display only). String array renders as key combo (e.g. ['Ctrl', 'A'] → `<code>Ctrl</code>+<code>A</code>`) */
  shortcut?: string | string[];
  /** Whether the item is disabled */
  disabled?: boolean;
  /** Action handler when the item is clicked. Not invoked when `subMenu` or `subPanel` is set. */
  action: () => void;
  /** Whether this is a separator (only `id` is required) */
  separator?: boolean;
  /** Optional CSS class to add to the menu item (e.g. 'danger') */
  cssClass?: string;
  /**
   * Tooltip text (the item's `title` attribute) — e.g. the full text of a truncated label.
   * @since 3.13.0
   */
  title?: string;
  /**
   * Sort order for positioning within the menu.
   * Lower values appear first. Default is `100`.
   * Built-in ranges: sort (10-19), filter (20-29), visibility (30-39),
   * pinning (40-49), column move (50-59), selection (60-69).
   * Ignored on items inside a `subMenu` (array order is used).
   */
  order?: number;
  /**
   * Nested items shown in a list flyout when this item is hovered or opened
   * with the keyboard. Use it to keep a plugin to one top-level slot.
   * @since 3.13.0
   */
  subMenu?: HeaderContextMenuItem[];
  /**
   * Rich content shown in a flyout instead of a list. See {@link ContextMenuItem.subPanel}.
   * @since 3.13.0
   */
  subPanel?: ContextMenuSubPanelRenderer;
}

/**
 * Internal state managed by the context menu plugin.
 */
export interface ContextMenuState {
  /** Whether the menu is currently open */
  isOpen: boolean;
  /** Current menu position in viewport coordinates */
  position: { x: number; y: number };
  /** Parameters from the context menu trigger */
  params: ContextMenuParams | null;
  /** Reference to the menu DOM element */
  menuElement: HTMLElement | null;
}

/**
 * Event detail for the `context-menu-open` event.
 *
 * @since 1.25.0
 */
export interface ContextMenuOpenDetail {
  /** Context about what element triggered the menu */
  params: ContextMenuParams;
  /** The resolved menu items being displayed */
  items: ContextMenuItem[];
}

// Module Augmentation - Register plugin name for type-safe getPluginByName()
declare module '../../core/types' {
  interface DataGridEventMap {
    /** Fired when the context menu opens. Provides the trigger context and resolved menu items. @group Context Menu Events */
    'context-menu-open': ContextMenuOpenDetail;
  }

  interface PluginNameMap {
    contextMenu: import('./context-menu-plugin').ContextMenuPlugin;
  }
}
