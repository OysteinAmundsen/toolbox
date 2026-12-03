/**
 * Column Visibility Plugin (Class-based)
 *
 * Provides a UI for column visibility control via the shell's tool panel system.
 * Column visibility is a core grid feature - this plugin provides:
 * - A tool panel for column visibility management (registered with the shell)
 * - Backward-compatible API methods that delegate to grid.setColumnVisible(), etc.
 *
 * The grid emits 'column-visibility' events when columns are shown/hidden,
 * allowing consumers to save user preferences.
 *
 * When a reorder plugin is present, column rows become draggable for reordering.
 * Drag-drop emits 'column-reorder-request' events that the ReorderPlugin can listen for.
 */

import { GridClasses } from '../../core/constants';
import {
  BaseGridPlugin,
  type PluginDependency,
  type PluginManifest,
  type PluginQuery,
} from '../../core/plugin/base-plugin';
import type { ColumnConfig, ColumnInternal } from '../../core/types';
import type { ContextMenuParams, HeaderContextMenuItem } from '../context-menu/types';
import { dataFieldSelector } from '../shared/data-field-selector';
import {
  createDragAlternativeMenu,
  type DragAlternativeAction,
  type DragAlternativeMenu,
} from '../shared/drag-alternative-menu';
import { gridIconHTML } from '../shared/grid-icon';
import type { ToolPanelDefinition } from '../shell/types';
import type { ColumnGroupInfo, ColumnReorderRequestDetail, VisibilityConfig } from './types';
import styles from './visibility.css?inline';

/** Column metadata shape returned by `grid.getAllColumns()`. */
type ColumnEntry = {
  field: string;
  header: string;
  visible: boolean;
  lockVisible?: boolean;
  utility?: boolean;
};

/** A contiguous run of same-group columns, or a single ungrouped column. */
type PanelFragment = { group: ColumnGroupInfo | null; columns: ColumnEntry[] };

/** `el` holds focus in its own tree (document or shadow root). */
const isFocused = (el: Element): boolean =>
  el.isConnected && (el.getRootNode() as Document | ShadowRoot).activeElement === el;

/**
 * Focus fell away rather than moving somewhere the user chose: nothing in `el`'s own
 * root is focused, and each ancestor root focuses nothing, `<body>`, or the shadow
 * host on `el`'s path (the retargeted remnant of focus that was inside it).
 */
const focusWasDropped = (el: Element): boolean => {
  const body = el.ownerDocument.body;
  let pathHost: Element | null = null;
  for (let node: Node = el; ;) {
    const root = node.getRootNode() as Document | ShadowRoot;
    const active = root.activeElement;
    if (active && active !== body && active !== pathHost) return false;
    if (!(root instanceof ShadowRoot)) return true;
    pathHost = node = root.host;
  }
};

/**
 * Column Visibility Plugin for tbw-grid
 *
 * Gives users control over which columns are displayed. Hide less important columns
 * by default, let users toggle them via a column chooser UI, or programmatically
 * show/hide columns based on user preferences or screen size.
 *
 * > **Optional Enhancement:** When ReorderPlugin is also loaded, columns in the
 * > visibility panel become draggable for reordering.
 *
 * ## Installation
 *
 * ```ts
 * import { VisibilityPlugin } from '@toolbox-web/grid/plugins/visibility';
 * ```
 *
 * ## Column Configuration
 *
 * | Property | Type | Default | Description |
 * |----------|------|---------|-------------|
 * | `visible` | `boolean` | `true` | Initial visibility state |
 * | `lockVisible` | `boolean` | `false` | Prevent user from toggling (legacy `meta.lockVisibility` is honored) |
 *
 * ## CSS Custom Properties
 *
 * | Property | Default | Description |
 * |----------|---------|-------------|
 * | `--tbw-visibility-hover` | `var(--tbw-color-row-hover)` | Row hover background |
 * | `--tbw-panel-padding` | `0.75em` | Panel content padding |
 * | `--tbw-panel-gap` | `0.5em` | Gap between items |
 *
 * @example Columns Hidden by Default
 * ```ts
 * import { queryGrid } from '@toolbox-web/grid';
 * import { VisibilityPlugin } from '@toolbox-web/grid/plugins/visibility';
 *
 * const grid = queryGrid('tbw-grid');
 * grid.gridConfig = {
 *   columns: [
 *     { field: 'id', header: 'ID' },
 *     { field: 'name', header: 'Name' },
 *     { field: 'phone', header: 'Phone', visible: false }, // Hidden by default
 *     { field: 'address', header: 'Address', visible: false },
 *   ],
 *   plugins: [new VisibilityPlugin()],
 * };
 *
 * // Toggle programmatically
 * const plugin = grid.getPluginByName('visibility');
 * plugin.showColumn('phone');
 * ```
 *
 * @example With Drag-to-Reorder
 * ```ts
 * import { VisibilityPlugin } from '@toolbox-web/grid/plugins/visibility';
 * import { ReorderPlugin } from '@toolbox-web/grid/plugins/reorder-columns';
 *
 * grid.gridConfig = {
 *   plugins: [
 *     new ReorderPlugin(),      // Enables drag-drop in visibility panel
 *     new VisibilityPlugin(),
 *   ],
 * };
 * ```
 *
 * @see {@link VisibilityConfig} for configuration options
 * @see ReorderPlugin for drag-to-reorder integration
 *
 * @internal Extends BaseGridPlugin
 * @since 0.1.1
 */
export class VisibilityPlugin extends BaseGridPlugin<VisibilityConfig> {
  /**
   * Plugin dependencies.
   *
   * - `shell` (required): VisibilityPlugin renders its column list inside a
   *   shell tool panel. Without the shell plugin there is no host for the
   *   panel. The shell auto-registers today, so this only bites once the
   *   auto-register is removed at v3 (#370).
   * - `reorder` (optional): when present, columns in the visibility panel
   *   become draggable.
   * @internal
   */
  static override readonly dependencies: PluginDependency[] = [
    { name: 'shell', required: true, reason: 'VisibilityPlugin renders its column list in a shell tool panel' },
    { name: 'reorder', required: false, reason: 'Enables drag-to-reorder columns in visibility panel' },
  ];

  /**
   * Plugin manifest - declares handled queries.
   * @internal
   */
  static override readonly manifest: PluginManifest = {
    queries: [
      {
        type: 'getContextMenuItems',
        description: 'Contributes "Hide column" item to the header context menu',
      },
    ],
  };

  /** @internal */
  readonly name = 'visibility';

  /** Tool panel ID for shell integration */
  static readonly PANEL_ID = 'columns';
  /** @internal */
  override readonly styles = styles;

  /** @internal */
  protected override get defaultConfig(): Partial<VisibilityConfig> {
    return { searchable: false };
  }

  // #region Internal State
  private columnListElement: HTMLElement | null = null;
  #searchQuery = '';
  #searchStatus: HTMLElement | null = null;
  #searchController: AbortController | null = null;
  #panelSnapshot = '';
  /** Caret of a focused search the shell tore down; restored by the next panel render. */
  #searchRestore: { start: number | null; end: number | null; direction: 'forward' | 'backward' | 'none' } | null =
    null;

  // Drag state for reorder integration
  private isDragging = false;
  private draggedField: string | null = null;
  private draggedIndex: number | null = null;
  private dropIndex: number | null = null;
  /** When dragging a group, holds the group ID; null for individual column drags. */
  private draggedGroupId: string | null = null;
  /** Fields belonging to the group currently being dragged. */
  private draggedGroupFields: string[] = [];
  /** Click-only move menu (SC 2.5.7). One instance shared by every drag handle. */
  private moveMenu: DragAlternativeMenu | null = null;

  /** Clear drag-related classes from all rows and group headers in a list. */
  private clearDragClasses(container: HTMLElement): void {
    container.querySelectorAll('.tbw-visibility-row, .tbw-visibility-group-header').forEach((r) => {
      r.classList.remove(GridClasses.DRAGGING, 'drop-target', 'drop-before', 'drop-after');
    });
  }
  // #endregion

  // #region Lifecycle

  /** @internal */
  override attach(grid: import('../../core/plugin/base-plugin').GridElement): void {
    super.attach(grid);

    // Listen for column-move events (emitted by ReorderPlugin after any reorder,
    // including header drag-drop and visibility panel drag-drop) to keep the
    // panel list in sync with the grid's column order.
    this.gridElement.addEventListener(
      'column-move',
      () => {
        if (this.columnListElement) {
          // column-move fires BEFORE setColumnOrder runs. Defer the rebuild
          // to allow the full reorder cycle (setColumnOrder + renderHeader +
          // refreshVirtualWindow) to complete before reading the new order.
          // Use RAF to run after the current synchronous work and any
          // animation frames queued by the animation system.
          requestAnimationFrame(() => {
            if (this.columnListElement) {
              this.rebuildToggles(this.columnListElement);
            }
          });
        }
      },
      { signal: this.disconnectSignal },
    );
  }

  /** @internal */
  override detach(): void {
    this.#searchController?.abort();
    this.#searchController = null;
    this.#searchStatus = null;
    this.#panelSnapshot = '';
    this.#searchRestore = null;
    this.columnListElement = null;
    this.isDragging = false;
    this.draggedField = null;
    this.draggedIndex = null;
    this.dropIndex = null;
    this.moveMenu?.dispose();
    this.moveMenu = null;
  }
  // #endregion

  // #region Render Hooks

  /**
   * Read declarative visibility attributes from the originating
   * `<tbw-grid-column>` element (issue #272). `hidden` and `lock-visible`
   * only seed the initial state — the `=== undefined` guards ensure a runtime
   * toggle (`setColumnVisible`, which writes `col.hidden = false`) or an
   * explicit config value always wins over the attribute.
   * @internal
   */
  override processColumns(columns: ColumnConfig[]): ColumnConfig[] {
    for (const col of columns) {
      const el = (col as ColumnInternal).__element;
      if (!el) continue;
      if (col.hidden === undefined && el.hasAttribute('hidden') && el.getAttribute('hidden') !== 'false') {
        col.hidden = true;
      }
      if (
        col.lockVisible === undefined &&
        el.hasAttribute('lock-visible') &&
        el.getAttribute('lock-visible') !== 'false'
      ) {
        col.lockVisible = true;
      }
    }
    return columns;
  }

  /** @internal */
  override afterRender(): void {
    if (this.config.searchable && this.columnListElement) {
      this.rebuildToggles(this.columnListElement, true);
    }
  }
  // #endregion

  // #region Query Handlers

  /**
   * Handle inter-plugin queries.
   * Contributes a "Hide column" item to the header context menu.
   * @internal
   */
  override handleQuery(query: PluginQuery): unknown {
    if (query.type === 'getContextMenuItems') {
      const params = query.context as ContextMenuParams;
      if (!params.isHeader) return undefined;

      const column = params.column as ColumnConfig;
      if (!column?.field) return undefined;

      // Don't offer "Hide" for locked-visibility columns
      // (top-level `lockVisible` preferred; legacy `meta.lockVisibility` honored for back-compat)
      if (column.lockVisible || column.meta?.lockVisibility) return undefined;

      const items: HeaderContextMenuItem[] = [
        {
          id: 'visibility/hide-column',
          label: this.t('columns.hideColumn', 'Hide Column'),
          icon: gridIconHTML(this.grid?.gridConfig?.icons, 'hideColumn'),
          order: 30,
          action: () => this.hideColumn(column.field),
        },
      ];

      return items;
    }
    return undefined;
  }
  // #endregion

  // #region Shell Integration

  /**
   * Register the column visibility tool panel with the shell.
   * @internal
   */
  override getToolPanel(): ToolPanelDefinition | undefined {
    return {
      id: VisibilityPlugin.PANEL_ID,
      title: this.t('columns.panelTitle', 'Columns'),
      icon: gridIconHTML(this.grid?.gridConfig?.icons, 'columnsPanel'),
      tooltip: 'Column visibility',
      order: 100, // High order so it appears last
      render: (container) => this.renderPanelContent(container),
      // Runs after the content cleanup on close/collapse, never on a config-refresh
      // rebuild, so a closed panel never pulls focus back on reopen.
      onClose: () => {
        this.#searchRestore = null;
      },
    };
  }
  // #endregion

  // #region Public API

  /**
   * Resolve the shell plugin (#370). The visibility tool panel lives in the
   * shell, so panel open/close/toggle is delegated to the ShellPlugin instance
   * rather than the deprecated core `grid.*` shell delegates.
   */
  #shell() {
    return this.grid.getPluginByName('shell');
  }

  /**
   * Show the visibility sidebar panel.
   * Opens the tool panel and ensures this section is expanded.
   */
  show(): void {
    this.#shell()?.openToolPanel(VisibilityPlugin.PANEL_ID);
  }

  /**
   * Hide the visibility sidebar panel.
   */
  hide(): void {
    this.#shell()?.closeToolPanel();
  }

  /**
   * Toggle the visibility sidebar panel section.
   */
  toggle(): void {
    const shell = this.#shell();
    // If tool panel is closed, open it first
    if (!shell?.isToolPanelOpen) {
      shell?.openToolPanel();
    }
    shell?.toggleToolPanelSection(VisibilityPlugin.PANEL_ID);
  }

  /**
   * Check if a specific column is visible.
   * Delegates to grid.isColumnVisible().
   * @param field - The field name to check
   * @returns True if the column is visible
   */
  isColumnVisible(field: string): boolean {
    return this.grid.isColumnVisible(field);
  }

  /**
   * Set visibility for a specific column.
   * Delegates to grid.setColumnVisible().
   * @param field - The field name of the column
   * @param visible - Whether the column should be visible
   */
  setColumnVisible(field: string, visible: boolean): void {
    this.grid.setColumnVisible(field, visible);
  }

  /**
   * Get list of all visible column fields.
   * @returns Array of visible field names
   */
  getVisibleColumns(): string[] {
    return this.grid
      .getAllColumns()
      .filter((c) => c.visible)
      .map((c) => c.field);
  }

  /**
   * Get list of all hidden column fields.
   * @returns Array of hidden field names
   */
  getHiddenColumns(): string[] {
    return this.grid
      .getAllColumns()
      .filter((c) => !c.visible)
      .map((c) => c.field);
  }

  /**
   * Show all columns.
   * Delegates to grid.showAllColumns().
   */
  showAll(): void {
    this.grid.showAllColumns();
  }

  /**
   * Toggle visibility for a specific column.
   * Delegates to grid.toggleColumnVisibility().
   * @param field - The field name of the column
   */
  toggleColumn(field: string): void {
    this.grid.toggleColumnVisibility(field);
  }

  /**
   * Show a specific column.
   * Delegates to grid.setColumnVisible().
   * @param field - The field name of the column to show
   */
  showColumn(field: string): void {
    this.setColumnVisible(field, true);
  }

  /**
   * Hide a specific column.
   * Delegates to grid.setColumnVisible().
   * @param field - The field name of the column to hide
   */
  hideColumn(field: string): void {
    this.setColumnVisible(field, false);
  }

  /**
   * Get all columns with their visibility status.
   * Useful for building visibility UI.
   * @returns Array of column info with visibility status
   */
  getAllColumns(): Array<{
    field: string;
    header: string;
    visible: boolean;
    lockVisible?: boolean;
    utility?: boolean;
  }> {
    return this.grid.getAllColumns();
  }

  /**
   * Check if the sidebar panel is currently open.
   * @returns True if the panel section is expanded
   */
  isPanelVisible(): boolean {
    const shell = this.#shell();
    return !!shell?.isToolPanelOpen && shell.expandedToolPanelSections.includes(VisibilityPlugin.PANEL_ID);
  }
  // #endregion

  // #region Private Methods

  /**
   * Render the panel content into the shell's tool panel container.
   * Returns a cleanup function.
   */
  private renderPanelContent(container: HTMLElement): (() => void) | void {
    // Create content wrapper
    const wrapper = document.createElement('div');
    wrapper.className = 'tbw-visibility-content';

    const searchController = this.config.searchable ? new AbortController() : null;
    this.#searchController = searchController;
    let searchInput: HTMLInputElement | null = null;
    if (searchController) {
      const search = document.createElement('input');
      searchInput = search;
      search.type = 'search';
      search.className = 'tbw-visibility-search';
      search.setAttribute('aria-label', this.t('columns.searchLabel', 'Search columns'));
      search.placeholder = this.t('columns.searchPlaceholder', 'Search columns...');
      search.value = this.#searchQuery;
      const updateSearch = () => {
        this.#searchQuery = search.value;
        this.moveMenu?.close();
        this.rebuildToggles(columnList);
      };
      search.addEventListener(
        'input',
        (event) => {
          if (!(event as InputEvent).isComposing) updateSearch();
        },
        { signal: searchController.signal },
      );
      search.addEventListener('compositionend', updateSearch, { signal: searchController.signal });
      search.addEventListener(
        'keydown',
        (event) => {
          if (event.key !== 'Escape') event.stopPropagation();
        },
        { signal: searchController.signal },
      );
      wrapper.appendChild(search);

      this.#searchStatus = document.createElement('div');
      this.#searchStatus.className = 'tbw-visibility-search-status';
      this.#searchStatus.setAttribute('role', 'status');
      this.#searchStatus.setAttribute('aria-live', 'polite');
      wrapper.appendChild(this.#searchStatus);
    }

    // Column list container
    const columnList = document.createElement('div');
    columnList.className = 'tbw-visibility-list';
    wrapper.appendChild(columnList);

    // Show all button
    const showAllBtn = document.createElement('button');
    showAllBtn.type = 'button';
    showAllBtn.className = 'tbw-visibility-show-all';
    showAllBtn.textContent = this.t('columns.showAll', 'Show All');
    showAllBtn.addEventListener('click', () => {
      this.grid.showAllColumns();
      this.rebuildToggles(columnList);
    });
    wrapper.appendChild(showAllBtn);

    // Store reference
    this.columnListElement = columnList;

    // Build initial toggles
    this.rebuildToggles(columnList);

    // Append to container
    container.appendChild(wrapper);

    // A column change re-merges config, and ShellPlugin rebuilds every plugin panel
    // on merge. Give focus and caret back if that teardown dropped them (#651).
    const restore = this.#searchRestore;
    this.#searchRestore = null;
    if (restore && searchInput && focusWasDropped(searchInput)) {
      searchInput.focus({ preventScroll: true });
      searchInput.setSelectionRange(restore.start, restore.end, restore.direction);
    }

    // Return cleanup function
    return () => {
      searchController?.abort();
      if (searchInput && isFocused(searchInput)) {
        this.#searchRestore = {
          start: searchInput.selectionStart,
          end: searchInput.selectionEnd,
          direction: searchInput.selectionDirection ?? 'none',
        };
      }
      if (this.columnListElement === columnList) {
        this.#searchController = null;
        this.#searchStatus = null;
        this.columnListElement = null;
        this.moveMenu?.close();
      }
      wrapper.remove();
    };
  }

  /**
   * Check if a reorder plugin is present (by name to avoid static import).
   */
  private hasReorderPlugin(): boolean {
    const plugin = this.grid?.getPluginByName?.('reorder');
    // Duck-type check - just verify the plugin exists and has a moveColumn method
    return !!(plugin && typeof (plugin as { moveColumn?: unknown }).moveColumn === 'function');
  }

  /**
   * Ask the plugin system whether a column may be reordered.
   *
   * Looks up the real `ColumnConfig` by field (the projection from `getAllColumns()`
   * intentionally omits plugin-owned flags like `lockPosition`) and forwards it to
   * the `canMoveColumn` query handled by ReorderPlugin and vetoed by other plugins
   * (e.g. PinnedColumnsPlugin blocking sticky columns). Returns `false` when no
   * plugin answers, which keeps the panel non-draggable when reorder is absent.
   * Pass `configs` when checking many columns so each lookup is O(1).
   */
  private canMoveColumn(column: ColumnEntry, configs?: ReadonlyMap<string, ColumnConfig>): boolean {
    const config = configs ? configs.get(column.field) : this.grid.columns.find((c) => c.field === column.field);
    if (!config) return false;
    const responses = this.grid.query<boolean>('canMoveColumn', config);
    return responses.length > 0 && !responses.includes(false);
  }

  /**
   * Build the column toggle checkboxes.
   * When GroupingColumnsPlugin is present, renders columns under collapsible group headers.
   * Groups that are fragmented (same group split across non-contiguous positions) are
   * shown as separate sections to match the grid's visual layout.
   * When a reorder plugin is present, adds drag handles for reordering.
   */
  private rebuildToggles(columnList: HTMLElement, onlyIfChanged = false): void {
    const query = this.config.searchable ? this.#searchQuery.trim().toLowerCase() : '';
    const reorderEnabled = !query && this.hasReorderPlugin();

    // getAllColumns() returns columns in their effective display order
    // Filter out utility columns (e.g., expander column) as they're internal
    const matches = (column: ColumnEntry) => (column.header || column.field).toLowerCase().includes(query);
    const allColumns = this.grid.getAllColumns().filter((c) => !c.utility && (!query || matches(c)));
    const fragments = this.currentFragments()
      .map((fragment) => ({
        ...fragment,
        columns: query ? fragment.columns.filter(matches) : fragment.columns,
      }))
      .filter((fragment) => fragment.columns.length > 0);

    if (this.config.searchable) {
      // afterRender() runs this on every render, so keep the unchanged-panel check linear.
      let configs: Map<string, ColumnConfig> | undefined;
      if (reorderEnabled) {
        configs = new Map();
        // First match wins, mirroring the `find()` fallback in canMoveColumn().
        for (const c of this.grid.columns) if (!configs.has(c.field)) configs.set(c.field, c);
      }
      const snapshot = JSON.stringify([
        query,
        reorderEnabled,
        fragments.map((fragment) => [
          fragment.group?.id,
          fragment.group?.label,
          fragment.columns.map((column) => [
            column.field,
            column.header,
            column.visible,
            column.lockVisible,
            reorderEnabled && this.canMoveColumn(column, configs),
          ]),
        ]),
      ]);
      if (onlyIfChanged && snapshot === this.#panelSnapshot) return;
      this.#panelSnapshot = snapshot;
    }

    columnList.innerHTML = '';

    if (this.#searchStatus) {
      this.#searchStatus.textContent =
        query && allColumns.length === 0 ? this.t('columns.noMatchingColumns', 'No matching columns') : '';
    }

    if (fragments.every((f) => !f.group)) {
      // No grouping — render flat list (original behavior)
      this.renderFlatColumnList(allColumns, reorderEnabled, columnList);
      return;
    }

    for (const fragment of fragments) {
      if (fragment.group) {
        this.renderGroupSection(fragment.group, fragment.columns, reorderEnabled, columnList);
      } else {
        // Ungrouped column — render as individual row
        const fullIndex = allColumns.indexOf(fragment.columns[0]);
        columnList.appendChild(this.createColumnRow(fragment.columns[0], fullIndex, reorderEnabled, columnList));
      }
    }
  }

  /**
   * The panel's current top-level rows, in display order: one entry per group
   * fragment plus one per ungrouped column. Recomputed from live grid state on
   * every call so the move menu can never act on a stale panel.
   *
   * Walks columns in display order and detects contiguous fragments. A fragment
   * is a run of consecutive columns belonging to the same group. Fragmented
   * groups (same group ID at non-contiguous positions) produce separate sections
   * so the panel matches the grid's visual layout.
   */
  private currentFragments(): PanelFragment[] {
    const allColumns = this.grid.getAllColumns().filter((c) => !c.utility);

    // Query for column grouping info from GroupingColumnsPlugin (or any responder)
    const groupResults = this.grid.query<ColumnGroupInfo[]>('getColumnGrouping');
    const groups: ColumnGroupInfo[] = groupResults?.flat().filter((g) => g && g.fields.length > 0) ?? [];
    if (groups.length === 0) return allColumns.map((c) => ({ group: null, columns: [c] }));

    const fieldToGroup = new Map<string, ColumnGroupInfo>();
    for (const group of groups) {
      for (const field of group.fields) fieldToGroup.set(field, group);
    }
    return this.computeFragments(allColumns, fieldToGroup);
  }

  /**
   * Compute contiguous column fragments from display-order columns.
   * Each fragment is either a group section (contiguous run of same-group columns)
   * or a single ungrouped column.
   */
  private computeFragments(allColumns: ColumnEntry[], fieldToGroup: Map<string, ColumnGroupInfo>): PanelFragment[] {
    const fragments: PanelFragment[] = [];
    let currentGroup: ColumnGroupInfo | null = null;
    let currentCols: ColumnEntry[] = [];

    for (const col of allColumns) {
      const group = fieldToGroup.get(col.field) ?? null;

      if (group && currentGroup && group.id === currentGroup.id) {
        // Same group continues — extend fragment
        currentCols.push(col);
      } else {
        // Flush previous fragment
        if (currentCols.length > 0) {
          fragments.push({ group: currentGroup, columns: currentCols });
        }
        currentGroup = group;
        currentCols = [col];
      }
    }
    // Flush last fragment
    if (currentCols.length > 0) {
      fragments.push({ group: currentGroup, columns: currentCols });
    }

    return fragments;
  }

  /**
   * Render a group fragment section with header checkbox and indented column rows.
   * A fragment is a contiguous run of columns from the same group. When a group is
   * fragmented (split across non-contiguous positions), each fragment gets its own section.
   */
  private renderGroupSection(
    group: ColumnGroupInfo,
    columns: ColumnEntry[],
    reorderEnabled: boolean,
    container: HTMLElement,
  ): void {
    // The fragment's fields — only the columns in this contiguous section
    const fragmentFields = columns.map((c) => c.field);

    // Group header row
    const header = document.createElement('div');
    header.className = 'tbw-visibility-group-header';
    header.setAttribute('data-group-id', group.id);

    // Make group header draggable when reorder is enabled.
    // Pass only this fragment's fields so dragging moves just this
    // contiguous block, not all columns of the (possibly fragmented) group.
    if (reorderEnabled) {
      header.draggable = true;
      header.classList.add('reorderable');
      this.setupGroupDragListeners(header, group, fragmentFields, container);
    }

    const headerLabel = document.createElement('label');
    headerLabel.className = 'tbw-visibility-label';

    const groupCheckbox = document.createElement('input');
    groupCheckbox.type = 'checkbox';

    // Calculate tri-state: all visible, all hidden, or mixed
    const visibleCount = columns.filter((c) => c.visible).length;
    const allLocked = columns.every((c) => c.lockVisible);
    if (visibleCount === columns.length) {
      groupCheckbox.checked = true;
      groupCheckbox.indeterminate = false;
    } else if (visibleCount === 0) {
      groupCheckbox.checked = false;
      groupCheckbox.indeterminate = false;
    } else {
      groupCheckbox.checked = false;
      groupCheckbox.indeterminate = true;
    }
    groupCheckbox.disabled = allLocked;

    // Toggle all columns in group
    groupCheckbox.addEventListener('change', () => {
      const newVisible = groupCheckbox.checked;
      for (const col of columns) {
        if (col.lockVisible) continue;
        this.grid.setColumnVisible(col.field, newVisible);
      }
      setTimeout(() => this.rebuildToggles(container), 0);
    });

    const headerText = document.createElement('span');
    headerText.textContent = group.label;

    headerLabel.appendChild(groupCheckbox);
    headerLabel.appendChild(headerText);
    header.appendChild(headerLabel);

    // Add drag handle icon for group if reorderable
    if (reorderEnabled) {
      const handle = document.createElement('span');
      handle.className = 'tbw-visibility-handle';
      this.setIcon(handle, 'dragHandle');
      handle.title = this.t('columns.dragGroupHandle', 'Drag to reorder group, or click for move options');
      this.wireMoveHandle(handle, group.label, () => this.groupMoveActions(fragmentFields));
      // Insert handle before the label
      header.insertBefore(handle, headerLabel);
    }

    container.appendChild(header);

    // Render indented column rows
    const allColumnsFullList = this.grid.getAllColumns().filter((c) => !c.utility);
    for (const col of columns) {
      const fullIndex = allColumnsFullList.findIndex((c) => c.field === col.field);
      const row = this.createColumnRow(col, fullIndex, reorderEnabled, container);
      row.classList.add('tbw-visibility-row--grouped');
      container.appendChild(row);
    }
  }

  /**
   * Render a flat (ungrouped) list of column rows.
   */
  private renderFlatColumnList(columns: ColumnEntry[], reorderEnabled: boolean, container: HTMLElement): void {
    const allColumnsFullList = this.grid.getAllColumns().filter((c) => !c.utility);
    for (const col of columns) {
      const fullIndex = allColumnsFullList.findIndex((c) => c.field === col.field);
      container.appendChild(this.createColumnRow(col, fullIndex, reorderEnabled, container));
    }
  }

  /**
   * Create a single column visibility row element.
   */
  private createColumnRow(
    col: ColumnEntry,
    index: number,
    reorderEnabled: boolean,
    columnList: HTMLElement,
  ): HTMLElement {
    const label = col.header || col.field;

    const row = document.createElement('div');
    row.className = col.lockVisible ? 'tbw-visibility-row locked' : 'tbw-visibility-row';
    row.setAttribute('data-field', col.field);
    row.setAttribute('data-index', String(index));

    // Add drag handle if reorder is enabled
    if (reorderEnabled && this.canMoveColumn(col)) {
      row.draggable = true;
      row.classList.add('reorderable');
      this.setupDragListeners(row, col.field, index, columnList);
    }

    const labelWrapper = document.createElement('label');
    labelWrapper.className = 'tbw-visibility-label';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = col.visible;
    checkbox.disabled = col.lockVisible ?? false;
    checkbox.addEventListener('change', () => {
      this.grid.toggleColumnVisibility(col.field);
      // Refresh after toggle (grid may re-render)
      setTimeout(() => this.rebuildToggles(columnList), 0);
    });

    const text = document.createElement('span');
    text.textContent = label;

    labelWrapper.appendChild(checkbox);
    labelWrapper.appendChild(text);

    // Add drag handle icon if reorderable
    if (reorderEnabled && this.canMoveColumn(col)) {
      const handle = document.createElement('span');
      handle.className = 'tbw-visibility-handle';
      this.setIcon(handle, 'dragHandle');
      handle.title = this.t('columns.dragHandle', 'Drag to reorder, or click for move options');
      this.wireMoveHandle(handle, label, () => this.columnMoveActions(col.field));
      row.appendChild(handle);
    }

    row.appendChild(labelWrapper);
    return row;
  }

  /**
   * Turn a drag handle into the pointer alternative required by WCAG 2.2
   * SC 2.5.7: a press-and-release without movement never fires `dragstart`, so
   * a plain click on the handle is the tap the criterion asks us to honour.
   *
   * The handle stays part of the row's drag surface — it is deliberately not
   * marked `draggable="false"` — so dragging by the handle keeps working.
   * Actions are resolved on click, never at render time, so a stale panel can
   * never move the wrong column.
   */
  private wireMoveHandle(handle: HTMLElement, name: string, actions: () => DragAlternativeAction[]): void {
    handle.setAttribute('role', 'button');
    handle.tabIndex = -1;
    handle.setAttribute(
      'aria-label',
      `${name} — ${this.t('columns.moveHandleHint', 'drag, or activate for move options')}`,
    );
    handle.addEventListener('click', () => {
      this.moveMenu ??= createDragAlternativeMenu('tbw-visibility-move-menu', 'tbw-visibility-move-menu');
      this.moveMenu.open(handle, name, actions());
    });
  }

  /**
   * Emit the reorder request a drop at `dropIndex` would have produced.
   * `fromIndex`/`dropIndex` are positions in the panel's non-utility list;
   * `toIndex` is converted to the full column order the way the drop handler
   * does it, so the click path and the drag path can never diverge.
   */
  private requestColumnMove(field: string, fromIndex: number, dropIndex: number): void {
    const effectiveToIndex = dropIndex > fromIndex ? dropIndex - 1 : dropIndex;
    if (effectiveToIndex === fromIndex) return;

    const allColumns = this.grid.getAllColumns();
    const nonUtilityColumns = allColumns.filter((c) => !c.utility);
    const targetField = nonUtilityColumns[effectiveToIndex]?.field;
    const toIndex = targetField ? allColumns.findIndex((c) => c.field === targetField) : allColumns.length;

    this.emit<ColumnReorderRequestDetail>('column-reorder-request', { field, fromIndex, toIndex });
  }

  /** Click-only move actions for a single column row. */
  private columnMoveActions(field: string): DragAlternativeAction[] {
    const columns = this.grid.getAllColumns().filter((c) => !c.utility);
    const from = columns.findIndex((c) => c.field === field);
    const landable = (i: number) => i >= 0 && i < columns.length && this.canMoveColumn(columns[i]);

    return [
      {
        label: this.t('columns.moveUp', 'Move up'),
        disabled: !landable(from - 1),
        run: () => this.requestColumnMove(field, from, from - 1),
      },
      {
        label: this.t('columns.moveDown', 'Move down'),
        // The drop path takes an insert-before index, so stepping down one
        // place means aiming past the row that follows.
        disabled: !landable(from + 1),
        run: () => this.requestColumnMove(field, from, from + 2),
      },
      {
        label: this.t('columns.moveToTop', 'Move to top'),
        disabled: from <= 0 || !landable(0),
        run: () => this.requestColumnMove(field, from, 0),
      },
      {
        label: this.t('columns.moveToBottom', 'Move to bottom'),
        disabled: from < 0 || from >= columns.length - 1 || !landable(columns.length - 1),
        run: () => this.requestColumnMove(field, from, columns.length),
      },
    ];
  }

  /** Click-only move actions for a group fragment header. */
  private groupMoveActions(fragmentFields: string[]): DragAlternativeAction[] {
    const fragments = this.currentFragments();
    const at = fragments.findIndex((f) => f.columns[0]?.field === fragmentFields[0]);
    const fieldsAt = (i: number) => fragments[i].columns.map((c) => c.field);
    const first = at <= 0;
    const last = at < 0 || at >= fragments.length - 1;

    return [
      {
        label: this.t('columns.moveUp', 'Move up'),
        disabled: first,
        run: () => this.executeGroupDrop(fragmentFields, fieldsAt(at - 1), true),
      },
      {
        label: this.t('columns.moveDown', 'Move down'),
        disabled: last,
        run: () => this.executeGroupDrop(fragmentFields, fieldsAt(at + 1), false),
      },
      {
        label: this.t('columns.moveToTop', 'Move to top'),
        disabled: first,
        run: () => this.executeGroupDrop(fragmentFields, fieldsAt(0), true),
      },
      {
        label: this.t('columns.moveToBottom', 'Move to bottom'),
        disabled: last,
        run: () => this.executeGroupDrop(fragmentFields, fieldsAt(fragments.length - 1), false),
      },
    ];
  }

  /**
   * Set up drag-and-drop listeners for a group header row.
   * Dragging a group fragment moves only the columns in that fragment as a block.
   * When a group is fragmented, each fragment header drags independently.
   */
  private setupGroupDragListeners(
    header: HTMLElement,
    group: ColumnGroupInfo,
    fragmentFields: string[],
    columnList: HTMLElement,
  ): void {
    header.addEventListener('dragstart', (e: DragEvent) => {
      this.isDragging = true;
      this.draggedGroupId = group.id;
      this.draggedGroupFields = [...fragmentFields];
      // Use first field as representative for dataTransfer
      this.draggedField = null;
      this.draggedIndex = null;

      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', `group:${group.id}`);
      }

      // Mark entire group (header + children) as dragging
      header.classList.add(GridClasses.DRAGGING);
      columnList.querySelectorAll(`.tbw-visibility-row--grouped`).forEach((row) => {
        const field = row.getAttribute('data-field');
        if (field && this.draggedGroupFields.includes(field)) {
          row.classList.add(GridClasses.DRAGGING);
        }
      });
    });

    header.addEventListener('dragend', () => {
      this.isDragging = false;
      this.draggedGroupId = null;
      this.draggedGroupFields = [];
      this.draggedField = null;
      this.draggedIndex = null;
      this.dropIndex = null;
      this.clearDragClasses(columnList);
    });

    // Group headers are also drop targets for other groups (or other fragments of the same group)
    header.addEventListener('dragover', (e: DragEvent) => {
      e.preventDefault();
      if (!this.isDragging) return;
      // Can't drop onto the same fragment (same exact fields)
      if (
        this.draggedGroupFields.length === fragmentFields.length &&
        this.draggedGroupFields.every((f) => fragmentFields.includes(f))
      )
        return;
      // Can't drop individual columns onto group headers
      if (!this.draggedGroupId) return;

      const rect = header.getBoundingClientRect();
      const midY = rect.top + rect.height / 2;
      const before = e.clientY < midY;

      this.clearDragClasses(columnList);
      header.classList.add('drop-target');
      header.classList.toggle('drop-before', before);
      header.classList.toggle('drop-after', !before);
    });

    header.addEventListener('dragleave', () => {
      header.classList.remove('drop-target', 'drop-before', 'drop-after');
    });

    header.addEventListener('drop', (e: DragEvent) => {
      e.preventDefault();
      if (!this.isDragging || !this.draggedGroupId) return;
      // Can't drop onto the same fragment
      if (
        this.draggedGroupFields.length === fragmentFields.length &&
        this.draggedGroupFields.every((f) => fragmentFields.includes(f))
      )
        return;

      const rect = header.getBoundingClientRect();
      const before = e.clientY < rect.top + rect.height / 2;

      this.executeGroupDrop(this.draggedGroupFields, fragmentFields, before);
    });
  }

  /**
   * Execute a group drop — move the dragged fragment's fields as a block
   * to the position relative to the target group/column.
   * Routes through the ReorderPlugin when available for proper animation and
   * full render cycle, otherwise falls back to direct grid.setColumnOrder().
   */
  private executeGroupDrop(draggedFields: string[], targetFields: string[], before: boolean): void {
    const allColumns = this.grid.getAllColumns();
    const currentOrder = allColumns.map((c) => c.field);

    // Remove dragged fields from current order
    const remaining = currentOrder.filter((f) => !draggedFields.includes(f));

    // Find insertion point relative to target
    // Use the first field of target group if inserting before, last if after
    const anchorField = before ? targetFields[0] : targetFields[targetFields.length - 1];
    const insertAt = remaining.indexOf(anchorField);
    if (insertAt === -1) return;

    // Insert the dragged group block at the correct position
    const insertIndex = before ? insertAt : insertAt + 1;

    // Preserve the dragged fields' original relative order
    const draggedInOrder = currentOrder.filter((f) => draggedFields.includes(f));
    remaining.splice(insertIndex, 0, ...draggedInOrder);

    // Route through ReorderPlugin.setColumnOrder when available and attached —
    // this calls updateColumnOrder which handles animation and forceLayout for
    // proper body cell rebuilds. Fall back to direct grid.setColumnOrder otherwise.
    const reorderPlugin = this.grid.getPluginByName?.('reorder') as
      { setColumnOrder?: (o: string[]) => void; gridElement?: unknown } | undefined;
    if (reorderPlugin?.setColumnOrder && reorderPlugin.gridElement) {
      reorderPlugin.setColumnOrder(remaining);
    } else {
      this.grid.setColumnOrder(remaining);
    }

    // Panel rebuild is handled by the column-move listener when ReorderPlugin
    // emits the event. For the direct fallback path, trigger manually.
    requestAnimationFrame(() => {
      if (this.columnListElement) {
        this.rebuildToggles(this.columnListElement);
      }
    });
  }

  /**
   * Set up drag-and-drop event listeners for a row.
   * On drop, emits a 'column-reorder-request' event for other plugins to handle.
   */
  private setupDragListeners(row: HTMLElement, field: string, index: number, columnList: HTMLElement): void {
    row.addEventListener('dragstart', (e: DragEvent) => {
      this.isDragging = true;
      this.draggedField = field;
      this.draggedIndex = index;
      // Clear any stale group drag state
      this.draggedGroupId = null;
      this.draggedGroupFields = [];

      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', field);
      }

      row.classList.add(GridClasses.DRAGGING);
    });

    row.addEventListener('dragend', () => {
      this.isDragging = false;
      this.draggedField = null;
      this.draggedIndex = null;
      this.dropIndex = null;
      this.clearDragClasses(columnList);
    });

    row.addEventListener('dragover', (e: DragEvent) => {
      e.preventDefault();
      if (!this.isDragging) return;

      // If dragging a group, only allow drop on ungrouped rows
      if (this.draggedGroupId) {
        if (row.classList.contains('tbw-visibility-row--grouped')) return;
      } else if (this.draggedField === field) {
        return;
      }

      const rect = row.getBoundingClientRect();
      const midY = rect.top + rect.height / 2;

      this.dropIndex = e.clientY < midY ? index : index + 1;

      // Clear other highlights
      this.clearDragClasses(columnList);
      // Re-mark dragged elements
      if (this.draggedGroupId) {
        columnList
          .querySelector(`.tbw-visibility-group-header[data-group-id="${this.draggedGroupId}"]`)
          ?.classList.add(GridClasses.DRAGGING);
        columnList.querySelectorAll('.tbw-visibility-row--grouped').forEach((r) => {
          const f = r.getAttribute('data-field');
          if (f && this.draggedGroupFields.includes(f)) r.classList.add(GridClasses.DRAGGING);
        });
      } else if (this.draggedField) {
        columnList
          .querySelector(`.tbw-visibility-row${dataFieldSelector(this.draggedField)}`)
          ?.classList.add(GridClasses.DRAGGING);
      }

      row.classList.add('drop-target');
      row.classList.toggle('drop-before', e.clientY < midY);
      row.classList.toggle('drop-after', e.clientY >= midY);
    });

    row.addEventListener('dragleave', () => {
      row.classList.remove('drop-target', 'drop-before', 'drop-after');
    });

    row.addEventListener('drop', (e: DragEvent) => {
      e.preventDefault();

      if (!this.isDragging) return;

      // Group drop onto an ungrouped row
      if (this.draggedGroupId && this.draggedGroupFields.length > 0) {
        if (row.classList.contains('tbw-visibility-row--grouped')) return;
        const rect = row.getBoundingClientRect();
        const before = e.clientY < rect.top + rect.height / 2;
        this.executeGroupDrop(this.draggedGroupFields, [field], before);
        return;
      }

      // Individual column drop
      const draggedField = this.draggedField;
      const draggedIndex = this.draggedIndex;
      const dropIndex = this.dropIndex;

      if (draggedField === null || draggedIndex === null || dropIndex === null) {
        return;
      }

      // Calculate the effective target index (in the filtered non-utility list)
      const effectiveToIndex = dropIndex > draggedIndex ? dropIndex - 1 : dropIndex;

      if (effectiveToIndex !== draggedIndex) {
        // Convert from non-utility index to full column order index
        // by counting how many utility columns come before the target position
        const allColumns = this.grid.getAllColumns();
        const nonUtilityColumns = allColumns.filter((c) => !c.utility);

        // Find the target field at effectiveToIndex in non-utility list
        const targetField = nonUtilityColumns[effectiveToIndex]?.field;
        // Find its actual index in the full column order
        const fullOrderToIndex = targetField ? allColumns.findIndex((c) => c.field === targetField) : allColumns.length;

        // Emit a request event - other plugins (like ReorderPlugin) can listen and handle
        const detail: ColumnReorderRequestDetail = {
          field: draggedField,
          fromIndex: draggedIndex, // Not used by ReorderPlugin, just for info
          toIndex: fullOrderToIndex,
        };
        this.emit<ColumnReorderRequestDetail>('column-reorder-request', detail);
        // Panel rebuild is handled by the column-move listener in attach()
      }
    });
  }
  // #endregion
}
