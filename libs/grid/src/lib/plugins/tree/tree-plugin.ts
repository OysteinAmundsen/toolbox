/**
 * Tree Data Plugin
 *
 * Enables hierarchical tree data with expand/collapse, sorting, and auto-detection.
 */

import { GridClasses } from '../../core/constants';
import { createDefaultSpinner } from '../../core/internal/loading';
import { setSanitizedHTML } from '../../core/internal/sanitize';
import { builtInSort } from '../../core/internal/sorting';
import type { GridElement } from '../../core/plugin/base-plugin';
import {
  BaseGridPlugin,
  CellClickEvent,
  HeaderClickEvent,
  type PluginManifest,
  type PluginQuery,
} from '../../core/plugin/base-plugin';
import type { AfterRowRenderContext } from '../../core/plugin/types';
import type {
  CellChangeDetail,
  ColumnConfig,
  ColumnViewRenderer,
  RowElementInternal,
  SortHandler,
} from '../../core/types';
import type { HierarchyContributor, HierarchyNode, HierarchyRowMeta, HierarchySiblingContext } from '../hierarchy';
import { buildHierarchy, HierarchyPlugin } from '../hierarchy';
import type {
  DataSourceChildrenDetail,
  DataSourceDataDetail,
  DataSourceErrorDetail,
  FetchChildrenQuery,
  Subscribable,
  ViewportMappingQuery,
} from '../server-side/datasource-types';
import { collapseAll, expandAll, expandToKey, nodesInOrder, rootsInView, toggleExpand, toNodes } from './tree-data';
import { isEditorKeyTarget } from '../shared/form-field-target';
import type { RowMoveQuery, RowMoveResolution } from '../shared/row-move';
import { mapViewportToRoots } from './tree-datasource';
import { detectTreeStructure, inferChildrenField } from './tree-detect';
import { currentLoadKey, TreeKeys, type KeyScope } from './tree-keys';
import { resolveTreeMove } from './tree-move';
import { resolveRevertCoveredRowIds, type TreeRevertCoverageContext } from './tree-revert-coverage';
import { syncTreeRowState } from './tree-row-state';
import {
  collapsedViewRoots,
  collectTreeRows,
  type CollapsedView,
  indexTreeRows,
  isIndexedRowLinked,
  listTreeRows,
  resolveSyncOwner,
  safeRowId,
  treeRowAnchors,
  type TreeRowIndex,
  type TreeSyncOwnerContext,
} from './tree-row-lookup';
import { childrenToShow, isViewStale, type ShownChildren } from './tree-shown-children';
import styles from './tree.css?inline';
import type {
  ExpandCollapseAnimation,
  FlattenedTreeRow,
  TreeConfig,
  TreeExpandDetail,
  TreeLoadEndDetail,
  TreeLoadErrorDetail,
  TreeLoadStartDetail,
  TreeRow,
} from './types';

/** Narrow a `loadChildren` result to the Subscribable branch. */
function isSubscribable<T>(value: Promise<T> | Subscribable<T>): value is Subscribable<T> {
  return typeof (value as Subscribable<T>).subscribe === 'function';
}

/**
 * Tree Data Plugin for tbw-grid
 *
 * Transforms your flat grid into a hierarchical tree view with expandable parent-child
 * relationships. Ideal for file explorers, organizational charts, nested categories,
 * or any data with a natural hierarchy.
 *
 * ## Installation
 *
 * ```ts
 * import { TreePlugin } from '@toolbox-web/grid/plugins/tree';
 * ```
 *
 * ## CSS Custom Properties
 *
 * | Property | Default | Description |
 * |----------|---------|-------------|
 * | `--tbw-tree-toggle-size` | `1.25em` | Toggle icon width |
 * | `--tbw-tree-indent-width` | `var(--tbw-tree-toggle-size)` | Indentation per level |
 * | `--tbw-tree-accent` | `var(--tbw-color-accent)` | Toggle icon hover color |
 * | `--tbw-animation-duration` | `200ms` | Expand/collapse animation duration |
 * | `--tbw-animation-easing` | `ease-out` | Animation curve |
 *
 * @example Basic Tree with Nested Children
 * ```ts
 * import { queryGrid } from '@toolbox-web/grid';
 * import { TreePlugin } from '@toolbox-web/grid/plugins/tree';
 *
 * const grid = queryGrid('tbw-grid');
 * grid.gridConfig = {
 *   columns: [
 *     { field: 'name', header: 'Name' },
 *     { field: 'type', header: 'Type' },
 *     { field: 'size', header: 'Size' },
 *   ],
 *   plugins: [new TreePlugin({ childrenField: 'children', indentWidth: 24 })],
 * };
 * grid.rows = [
 *   {
 *     id: 1,
 *     name: 'Documents',
 *     type: 'folder',
 *     children: [
 *       { id: 2, name: 'Report.docx', type: 'file', size: '24 KB' },
 *     ],
 *   },
 * ];
 * ```
 *
 * @example Expanded by Default with Custom Animation
 * ```ts
 * new TreePlugin({
 *   defaultExpanded: true,
 *   animation: 'fade', // 'slide' | 'fade' | false
 *   indentWidth: 32,
 * })
 * ```
 *
 * @see {@link TreeConfig} for all configuration options
 * @see {@link FlattenedTreeRow} for the flattened row structure
 *
 * @internal Extends BaseGridPlugin
 * @since 0.1.1
 */
export class TreePlugin extends BaseGridPlugin<TreeConfig> implements HierarchyContributor {
  static override readonly manifest: PluginManifest = {
    modifiesRowStructure: true,
    hookPriority: {
      processRows: 10, // Run after ServerSide (-10) so we receive managedNodes[]
      // Claim toggle clicks before Editing/Selection, whatever the registration order (#565)
      onCellClick: -10,
    },
    incompatibleWith: [
      {
        name: 'pivot',
        reason:
          'PivotPlugin replaces the entire row and column structure with aggregated pivot data. ' +
          'Tree hierarchy cannot coexist with pivot aggregation.',
      },
    ],
    events: [
      {
        type: 'tree-expand',
        description:
          'Emitted when tree expansion state changes (toggle, expand all, collapse all). Broadcast to both DOM consumers and plugin bus.',
      },
      {
        type: 'tree-load-start',
        description: 'Emitted when lazy child loading starts for a node whose children are not yet loaded.',
      },
      {
        type: 'tree-load-end',
        description: 'Emitted when lazy child loading completes and children have been merged into the parent row.',
      },
      {
        type: 'tree-load-error',
        description: 'Emitted when lazy child loading fails. The node leaves its loading state and can be retried.',
      },
    ],
    queries: [
      {
        type: 'rows:resolve-move',
        description:
          'Resolves row drag-drop moves in the tree: siblings reorder with their subtrees, parent changes need canReparent',
      },
      {
        type: 'rows:resolve-source-row',
        description: 'Resolves Tree descendants by ID, including descendants hidden by collapsed ancestors.',
      },
      {
        type: 'rows:resolve-source-rows',
        description:
          'Resolves multiple Tree row IDs in one traversal or indexes descendants of supplied roots (`all`: lists the roots and descendants instead); optional field guard matches the configured children field; optional baselines are spliced into the roots in place.',
      },
      {
        type: 'rows:resolve-sync-owner',
        description:
          'Finds the Tree row that owns a synced (possibly dotted) field write and whether it replaces Tree rows.',
      },
      {
        type: 'rows:resolve-revert-covered-row-ids',
        description: 'Finds matching descendants in baseline and current rows.',
      },
      {
        type: 'datasource:viewport-mapping',
        description: 'Translates flat viewport row indices to top-level node indices for ServerSide pagination.',
      },
    ],
  };

  /**
   * Optional dependency on MultiSort for coordinated sorting.
   * When MultiSort is loaded, Tree defers header click sorting to it and queries the
   * sort model in processRows. When MultiSort is absent, Tree uses its own sort state.
   */
  static override readonly dependencies = [
    {
      name: 'hierarchy',
      required: true,
      reason: 'Builds the hierarchical row model',
      provide: () => new HierarchyPlugin(),
    },
    { name: 'multiSort', required: false, reason: 'Queries sort model for coordinated tree sorting' },
    { name: 'serverSide', required: false, reason: 'Consumes datasource events for lazy-loaded tree data' },
  ];

  /** @internal */
  readonly name = 'tree';
  /** @internal */
  readonly hierarchyStage = 'structure';
  /** @internal */
  override readonly styles = styles;

  /** @internal */
  protected override get defaultConfig(): Partial<TreeConfig> {
    return {
      childrenField: 'children',
      autoDetect: true,
      defaultExpanded: false,
      indentWidth: 20,
      showExpandIcons: true,
      animation: 'slide',
    };
  }

  // #region State

  private expandedKeys = new Set<string>();
  private initialExpansionDone = false;
  private flattenedRows: FlattenedTreeRow[] = [];
  private rowKeyMap = new Map<string, FlattenedTreeRow>();
  private previousVisibleKeys = new Set<string>();
  private keysToAnimate = new Set<string>();
  /** Root-node ordinal per row of the FINAL row list — group rows interleave with tree rows when composed. */
  #rootOwners: number[] = [];
  #rootCount = 0;
  private sortState: { field: string; direction: 1 | -1 } | null = null;
  /** Sort applied to every sibling list during the current rebuild. */
  #levelSort: { field: string; direction: 1 | -1 } | null = null;
  /**
   * In-flight lazy child loads, keyed by node key. `row` is the row OBJECT the
   * request is for — a ServerSide refetch can hand a new object for the same key
   * while the old request is still pending (#527). Both routes carry a
   * `controller`: local `loadChildren` gets its `signal`, ServerSide receives it
   * as `FetchChildrenQuery.signal` and links it to `getChildRows({ signal })`.
   */
  #loads = new Map<string, { row: TreeRow; depth: number; controller: AbortController }>();
  /**
   * Row objects whose children have already been fetched. Prevents a re-fetch on
   * collapse → re-expand, and prevents an infinite retry loop when a node
   * legitimately resolves to zero children but a custom `hasChildren`
   * predicate keeps reporting `true`.
   *
   * Keyed by row IDENTITY, not by node key: a ServerSide refetch (server
   * sort/filter change, `refresh()`) or a `grid.rows` reassignment delivers a
   * NEW object for the same key whose children are lazy again (#527).
   */
  #loadedRows = new WeakSet<object>();
  /**
   * Tree detection's parent signal besides embedded/lazy children: the
   * `hasChildren` predicate, or a row object whose children Tree already had
   * (#671) — a folder emptied by row moves keeps the data a tree, while fresh
   * data with only `children: []` stays flat.
   */
  #isParent = (row: TreeRow): boolean => this.#loadedRows.has(row as object) || !!this.config.hasChildren?.(row);
  /**
   * Row objects with a child fetch that was started and NOT cancelled (in
   * flight, loaded, or failed). Limits the automatic re-request of
   * still-expanded lazy nodes (see {@link endHierarchy}) to one attempt per row
   * object, so a failing fetch can't retry on every render.
   */
  #requestedRows = new WeakSet<object>();
  /**
   * Row objects whose load was cancelled because a same-key row superseded it.
   * Kept apart from {@link #requestedRows} so a restored row (A → B → A) loads
   * again automatically, while a late response for the cancelled request is
   * still dropped.
   */
  #cancelledRows = new WeakSet<object>();
  /** What the view was last built from, recorded only while a row edit is open (its cancel may undo it). */
  #shownChildren: ShownChildren | null = null;
  /** Rendered nodes queued for load reconciliation (cancel / auto-request), flushed in one microtask. */
  #pendingReconcile: Array<{ meta: FlattenedTreeRow; flat: boolean }> = [];

  /**
   * Stable node key per row (see `tree-keys.ts`).
   *
   * INVARIANT: never mutate row objects to attach tree metadata — keep all
   * tree-specific state in this map and `#rowMeta` (see plugin-author rule
   * in `.github/knowledge/grid-plugins.md`).
   */
  #keys = new TreeKeys();
  /** Root rows of the last rebuild, as displayed (a `sortHandler` may return copies). `rows` can't stand in: it is the flattened view. */
  #roots: readonly TreeRow[] = [];
  /** `sourceRows` as of the last rebuild. */
  #rootSource: readonly TreeRow[] = [];

  /**
   * Per-row tree metadata (depth, hasChildren, isExpanded, key) keyed by
   * row identity. Looked up by the column renderer via {@link getRowMeta}.
   * Reassigned to a fresh `WeakMap` at the start of each `processRows` call so
   * collapsed/hidden rows don't return stale metadata from a prior pass.
   */
  #rowMeta = new WeakMap<object, FlattenedTreeRow>();

  /** Index of each rendered tree row in the final row list (rebuilt in `endHierarchy`). */
  #rowOrder = new WeakMap<object, number>();

  /** Cached original (unwrapped) renderer to prevent re-wrapping on repeated processColumns calls. */
  private originalTreeColumnRenderer: ColumnViewRenderer | undefined;
  /** Property used by the original renderer, matching core's renderer precedence. */
  private originalTreeColumnRendererProperty: 'renderer' | 'viewRenderer' = 'viewRenderer';
  /** Field name of the column currently wrapped with tree decorations. */
  private wrappedTreeColumnField: string | undefined;
  /** True while `processColumns` has the tree renderer installed on the tree column. */
  #treeColumnWrapped = false;
  /** Guards `#syncTreeColumn` against queueing more than one microtask. */
  #treeColumnSyncScheduled = false;
  /** Same-task single-row lookup indexes: `[full, viewOnly]` (see `#findSourceRow`). */
  #lookups: (TreeRowIndex | undefined)[] = [];
  /** Whether the microtask that drops `#lookups` is queued. */
  #lookupsExpire = false;

  /** @internal */
  override detach(): void {
    this.expandedKeys.clear();
    this.initialExpansionDone = false;
    this.flattenedRows = [];
    this.#shownChildren = null;
    this.#rootOwners = [];
    this.#rootCount = 0;
    this.#roots = [];
    this.#rootSource = [];
    this.#rowMeta = new WeakMap();
    this.rowKeyMap.clear();
    this.previousVisibleKeys.clear();
    this.keysToAnimate.clear();
    this.sortState = null;
    this.#levelSort = null;
    this.#loadedRows = new WeakSet();
    this.#requestedRows = new WeakSet();
    this.#cancelledRows = new WeakSet();
    this.#pendingReconcile = [];
    // Silent on teardown — no `tree-load-end` for loads the detach aborts.
    for (const load of this.#loads.values()) load.controller.abort();
    this.#loads.clear();
    this.originalTreeColumnRenderer = undefined;
    this.originalTreeColumnRendererProperty = 'viewRenderer';
    this.wrappedTreeColumnField = undefined;
    this.#treeColumnWrapped = false;
    this.#lookups = [];
    // WeakMaps GC themselves once row references are dropped — nothing to clear.
  }

  /**
   * Handle plugin queries.
   * @internal
   */
  override handleQuery(query: PluginQuery): unknown {
    if (query.type === 'rows:resolve-source-row') {
      const { id, viewOnly } = query.context as { id: string; viewOnly?: boolean };
      return this.#findSourceRow(id, viewOnly === true);
    }

    if (query.type === 'rows:resolve-source-rows') {
      const { all, ids, roots, field, baselines, accept } = query.context as {
        all?: boolean;
        ids?: readonly string[];
        roots?: readonly TreeRow[];
        field?: string;
        baselines?: Pick<ReadonlyMap<string, TreeRow>, 'get'>;
        accept?: Map<string, TreeRow>;
      };
      const childrenField = this.config.childrenField ?? 'children';
      const getRowId = this.grid.effectiveConfig?.getRowId;
      if (all) return listTreeRows(roots ?? [], childrenField);
      if (field !== undefined && field !== childrenField) return new Map<string, TreeRow>();
      if (roots) {
        return collectTreeRows(
          roots,
          childrenField,
          getRowId,
          undefined,
          false,
          undefined,
          undefined,
          baselines,
          accept,
        );
      }
      if (!ids?.length) return new Map<string, TreeRow>();
      return this.#resolveSourceRows(ids, childrenField, getRowId);
    }

    if (query.type === 'rows:resolve-sync-owner') {
      return resolveSyncOwner(
        query.context as TreeSyncOwnerContext,
        this.config.childrenField ?? 'children',
        this.grid.effectiveConfig?.getRowId,
      );
    }

    if (query.type === 'rows:resolve-revert-covered-row-ids') {
      return resolveRevertCoveredRowIds(
        query.context as TreeRevertCoverageContext,
        this.config.childrenField ?? 'children',
        this.grid.effectiveConfig?.getRowId,
      );
    }
    if (query.type === 'rows:resolve-move') {
      return this.#resolveRowMove(query.context as RowMoveQuery);
    }

    if (query.type === 'datasource:viewport-mapping') {
      // Translate visible flat row indices → top-level node indices for ServerSide pagination
      const { viewportStart, viewportEnd } = query.context as ViewportMappingQuery;
      if (this.flattenedRows.length === 0) return undefined;
      return mapViewportToRoots(this.#rootOwners, this.#rootCount, viewportStart, viewportEnd);
    }

    return undefined;
  }

  /**
   * Single-row lookup, backed by an ID index reused for the rest of the current task so
   * an `updateRows` batch of collapsed rows costs one traversal, not one per row. A hit is
   * re-verified (same ID, parent links intact, same source/view arrays, ServerSide
   * loaded-roots array — replaced whenever its block cache changes — and the rows other
   * plugins currently pin) because earlier updates in the batch may change IDs, replace
   * subtrees, purge the cache, or end the edit that retained a row; a failed check
   * rebuilds. Loaded roots are indexed WITH their roots (filtering may hide them; they
   * are absent from `sourceRows`), so a miss is final.
   */
  #findSourceRow(id: string, viewOnly: boolean): TreeRow | undefined {
    const childrenField = this.config.childrenField ?? 'children';
    const getRowId = this.grid.effectiveConfig?.getRowId;
    const loadedRoots = this.grid.query<TreeRow[]>('datasource:loaded-roots', undefined)[0];
    const pinned = this.#pinnedRows();
    const keys = [this.sourceRows, this.rows, this.flattenedRows, loadedRoots, ...pinned];
    let index = this.#lookups[+viewOnly];
    const fresh = index?.keys.length === keys.length && index.keys.every((key, at) => key === keys[at]);
    let hit = fresh ? index?.rows.get(id) : undefined;
    if (!hit || safeRowId(hit, getRowId) !== id || !isIndexedRowLinked(index as TreeRowIndex, hit, childrenField)) {
      index = treeRowAnchors(keys);
      const groups = [this.#visibleCollapsedRoots(index, viewOnly, pinned)];
      if (!viewOnly) groups.push(this.sourceRows as TreeRow[], loadedRoots ?? []);
      this.#lookups[+viewOnly] = indexTreeRows(groups, childrenField, getRowId, index, [loadedRoots]);
      if (!this.#lookupsExpire) {
        this.#lookupsExpire = true;
        queueMicrotask(() => {
          this.#lookups = [];
          this.#lookupsExpire = false;
        });
      }
      hit = index.rows.get(id);
    }
    return hit;
  }

  /** Rows other plugins pin by ID (`getRowSubstitutes`, e.g. Editing's retained edit row). */
  #pinnedRows(): unknown[] {
    return this.grid
      .query<ReadonlyMap<string, unknown>>('getRowSubstitutes', null)
      .flatMap((map) => [...(map?.values() ?? [])]);
  }

  /** Visible collapsed rows for lookups, anchored in `anchors` (see `collapsedViewRoots`). */
  #visibleCollapsedRoots(anchors: TreeRowIndex, viewOnly = false, pinned = this.#pinnedRows()): TreeRow[] {
    const view: CollapsedView = {
      flattenedRows: this.flattenedRows,
      rows: this.rows,
      rowKeyMap: this.rowKeyMap,
      sourceRows: this.sourceRows as TreeRow[],
      childrenField: this.config.childrenField ?? 'children',
      loadedRoots: () => this.grid.query<TreeRow[]>('datasource:loaded-roots', undefined)[0],
      pinnedRows: () => pinned,
    };
    return collapsedViewRoots(view, anchors, viewOnly);
  }

  #resolveSourceRows(
    ids: readonly string[],
    childrenField: string,
    getRowId?: (row: TreeRow) => string,
  ): Map<string, TreeRow> {
    const remaining = new Set(ids);
    const found = new Map<string, TreeRow>();
    const visited = new WeakSet<object>();
    const roots = this.#visibleCollapsedRoots(treeRowAnchors([]));

    // Roots included: a visible (even leaf) row is marked visited here, so its current ID
    // must be resolved now — the source pass below would skip it.
    collectTreeRows(roots, childrenField, getRowId, remaining, true, found, visited);
    collectTreeRows(this.sourceRows as TreeRow[], childrenField, getRowId, remaining, true, found, visited);
    if (remaining.size > 0) {
      const loadedRoots = this.grid.query<TreeRow[]>('datasource:loaded-roots', undefined)[0];
      if (loadedRoots) collectTreeRows(loadedRoots, childrenField, getRowId, remaining, true, found, visited);
    }
    return found;
  }

  /**
   * `rows:resolve-move` (#663): siblings reorder with their subtrees, parent
   * changes go through {@link TreeConfig.canReparent}. Not a tree → `undefined`
   * (RowDragDrop's flat splice applies).
   */
  #resolveRowMove(query: RowMoveQuery): RowMoveResolution | false | undefined {
    // Incoming rows may carry a subtree even while this grid's own data is still flat.
    if (this.flattenedRows.length === 0 && query.op !== 'insert') return undefined;
    // A sorted level re-sorts on the next render, so a manual order cannot stick.
    if (query.op === 'move' && this.#levelSort) return false;
    // An active data source renders its own nodes, not `sourceRows`: an insert would vanish.
    if (query.op === 'insert' && this.queryBoolean('datasource:is-active')) return false;
    const field = this.config.childrenField ?? 'children';
    if (query.op === 'insert') query = { ...query, target: this.#insertTarget(query.target) };
    const answer = resolveTreeMove(
      {
        roots: this.sourceRows as TreeRow[],
        childrenField: field,
        metaOf: (row) => this.#rowMeta.get(row as object),
        metaByKey: (key) => this.rowKeyMap.get(key),
        canReparent: this.config.canReparent,
        wasParent: (row) => this.#loadedRows.has(row),
        orderOf: (row) => this.#rowOrder.get(row as object),
        // A copied ancestor keeps its node key (so it stays expanded) and its "children
        // loaded" state — fetched, or embedded (so a list emptied by the move isn't fetched).
        onCopy: (original, copy) => {
          this.#keys.copy(original, copy);
          const embedded = original[field];
          if (this.#loadedRows.has(original) || (Array.isArray(embedded) && embedded.length > 0)) {
            this.#loadedRows.add(copy);
          }
        },
      },
      query,
    );
    // Into a parent still loading its children: the copy would abort that load and, holding
    // the moved row, never retry it. Allowed again once the load has settled.
    const into = answer ? answer.toParent : null;
    if (into && this.#loads.get(this.#rowMeta.get(into as object)?.key ?? '')?.row === into) return false;
    return answer;
  }

  /**
   * A drop target that is neither a tree node nor a root (a GroupingRows header)
   * stands for the next displayed tree row — rows dropped on a header land
   * before that group's first row (`position` stays `'before'`).
   */
  #insertTarget(target: unknown): unknown {
    if (target == null) return target;
    const roots = new Set(this.sourceRows);
    const isTreeRow = (row: unknown) => roots.has(row) || this.#rowMeta.has(row as object);
    if (isTreeRow(target)) return target;
    const rows = this.rows;
    for (let i = rows.indexOf(target) + 1; i > 0 && i < rows.length; i++) if (isTreeRow(rows[i])) return rows[i];
    return null;
  }

  // #endregion

  // #region Lifecycle

  /** @internal */
  override attach(grid: GridElement): void {
    super.attach(grid);

    // Listen for datasource:data from ServerSidePlugin — claim data for tree processing
    this.on('datasource:data', (detail: unknown) => {
      (detail as DataSourceDataDetail).claimed = true;
      // Data flows through processRows pipeline — Tree receives it via the rows parameter
      // since ServerSide's processRows (hookPriority -10) runs first and returns managedNodes[]
    });

    // A host sync (#1080) replaced the rows: a load for a row it dropped would merge children
    // into the host's earlier object before the next render cancels it, so cancel it now.
    this.on('row-sync', (rows: unknown) => {
      if (!this.#loads.size || this.queryBoolean('datasource:is-active')) return; // ServerSide owns its parents
      const live = new Set(listTreeRows(rows as TreeRow[], this.config.childrenField ?? 'children'));
      for (const [key, load] of [...this.#loads]) if (!live.has(load.row)) this.#cancelLoad(key);
    });

    // Listen for datasource:children — consume child rows from ServerSide
    this.on('datasource:children', (detail: unknown) => {
      const d = detail as DataSourceChildrenDetail;
      if (d.context?.source !== 'tree') return;
      d.claimed = true;

      // Merge children into the parent node
      const parentRow = d.context.parentNode as TreeRow | undefined;
      if (parentRow) {
        const key = this.#keys.of(parentRow);
        const load = this.#takeLoad(key, parentRow);
        // Requested by Tree but no longer active: superseded and already reported
        // as cancelled — never merge stale children into the replaced row.
        if (!load && (this.#requestedRows.has(parentRow as object) || this.#cancelledRows.has(parentRow as object))) {
          return;
        }
        this.#mergeChildren(parentRow, (d.rows ?? []) as TreeRow[]);
        this.broadcast<TreeLoadEndDetail>('tree-load-end', {
          key,
          row: parentRow,
          depth: load?.depth ?? this.rowKeyMap.get(key)?.depth ?? 0,
          childCount: d.rows?.length ?? 0,
        });
        this.requestRender();
      }
    });

    // Listen for datasource:error — release the node's loading state so the
    // user can retry by collapsing and re-expanding. Without this the load
    // stays in `#loads` forever and `requestLazyChildren` short-circuits.
    this.on('datasource:error', (detail: unknown) => {
      const d = detail as DataSourceErrorDetail;
      if (d.context?.source !== 'tree') return;
      const parentRow = d.context.parentNode as TreeRow | undefined;
      if (!parentRow) return;
      const key = this.#keys.of(parentRow);
      const load = this.#takeLoad(key, parentRow);
      if (!load) return;
      this.broadcast<TreeLoadErrorDetail>('tree-load-error', {
        key,
        row: parentRow,
        depth: load.depth,
        error: d.error,
      });
      this.requestRender();
    });

    // Core only re-renders cells after `updateRow(s)`. Re-flatten when the write replaced
    // tree rows, else the view keeps showing (and editing) the detached ones (#1043).
    this.gridElement?.addEventListener(
      'cell-change',
      (event) => {
        if (!this.isOwnTarget(event)) return;
        const { row, field, oldValue, newValue } = (event as CustomEvent<CellChangeDetail<TreeRow>>).detail;
        const { structural } = resolveSyncOwner(
          { row, field, values: [oldValue, newValue] },
          this.config.childrenField ?? 'children',
          this.grid.effectiveConfig?.getRowId,
        );
        if (structural) this.requestRender();
      },
      { signal: this.disconnectSignal },
    );

    // Cancelling a row edit can restore child rows replaced meanwhile, without a `cell-change`.
    // Only a real difference rebuilds: that also re-sorts and moves `insertRow()` rows.
    this.on('cell-edit-reverted', (detail: unknown) => {
      const { row } = detail as { row?: TreeRow };
      if (!row || !this.#shownChildren) return;
      const field = this.config.childrenField ?? 'children';
      const parentKey = this.#rowMeta.get(row)?.parentKey;
      const parent = parentKey == null ? undefined : this.rowKeyMap.get(parentKey)?.data;
      const current = (shown: TreeRow) =>
        childrenToShow(shown, field, this.expandedKeys.has(this.#keys.of(shown)), this.config.hasChildren);
      if (isViewStale(this.#shownChildren, row, parent, this.rows, field, current)) this.requestRender();
    });
  }

  // #endregion

  // #region Animation

  /**
   * Get expand/collapse animation style from plugin config.
   * Uses base class isAnimationEnabled to respect grid-level settings.
   */
  private get animationStyle(): ExpandCollapseAnimation {
    if (!this.isAnimationEnabled) return false;
    return this.config.animation ?? 'slide';
  }

  // #endregion

  // #region Auto-Detection

  detect(rows: readonly unknown[]): boolean {
    if (!this.config.autoDetect) return false;
    const treeRows = rows as readonly TreeRow[];
    const field = this.config.childrenField ?? inferChildrenField(treeRows) ?? 'children';
    return detectTreeStructure(treeRows, field);
  }

  // #endregion

  // #region Data Processing

  /** @internal */
  override processRows(rows: readonly unknown[]): TreeRow[] {
    const hierarchy = this.grid?.getPluginByName?.('hierarchy');
    return (hierarchy ? hierarchy.process(rows, this) : buildHierarchy(rows, [this])) as TreeRow[];
  }

  /** @internal Hierarchy contributor hook */
  beginHierarchy(rows: readonly unknown[]): boolean {
    const treeRows = rows as readonly TreeRow[];
    this.#roots = treeRows;
    this.#rootSource = this.sourceRows;
    this.#shownChildren = (this.grid?._activeEditRows ?? -1) >= 0 ? new Map() : null;
    if (
      treeRows.length === 0 ||
      !detectTreeStructure(treeRows, this.config.childrenField ?? 'children', this.#isParent)
    ) {
      this.flattenedRows = [];
      for (const row of treeRows) this.#shownChildren?.set(row, false);
      // Flat data: no row is a tree node any more (stale metadata misplaced cross-grid inserts).
      this.#rowMeta = new WeakMap();
      this.#rowOrder = new WeakMap();
      this.#rootOwners = [];
      this.#rootCount = 0;
      this.rowKeyMap.clear();
      this.previousVisibleKeys.clear();
      this.#reconcileFlatRows(treeRows);
      this.#syncTreeColumn();
      return false;
    }

    // A ServerSide data source in `sortMode: 'server'` already ordered the roots
    // (`getRows({ sortModel })`) and lazy children (`getChildRows({ sortModel })`)
    // — keep its order (#524). Otherwise prefer MultiSort's model over local sort
    // state so Tree and MultiSort don't fight over sort ownership.
    const serverSorts = this.grid?.query?.<'server' | 'local'>('datasource:sort-mode', null)?.[0] === 'server';
    this.#levelSort = serverSorts ? null : this.resolveEffectiveSortState();

    if (this.config.defaultExpanded && !this.initialExpansionDone) {
      this.expandedKeys = expandAll(treeRows, this.config, this.#keys.walker(this.#keyScope(treeRows)));
      this.initialExpansionDone = true;
    }
    this.#keys.begin(this.#keyScope(treeRows));
    this.#rowMeta = new WeakMap();
    return true;
  }

  /**
   * Sort one sibling list and attach each expanded node's children, never
   * cloning row objects — `data` on each FlattenedTreeRow stays `===` the
   * user's source row.
   * @internal Hierarchy contributor hook
   */
  processSiblings(nodes: HierarchyNode[], context: HierarchySiblingContext): HierarchyNode[] {
    const { parentKey, depth } = context;
    const childrenField = this.config.childrenField ?? 'children';
    // Assign path keys BEFORE sorting: they name the source index. They are cached by
    // row identity, so the lookup in the post-sort loop returns the same key.
    this.#keys.assignNodes(nodes, parentKey, context.parent as TreeRow | null);
    const sort = this.#levelSort;
    const ordered = sort ? this.#sortNodes(nodes, sort.field, sort.direction, parentKey) : nodes;

    for (let i = 0; i < ordered.length; i++) {
      const node = ordered[i];
      const row = node.row as TreeRow;
      const key = this.#keys.resolve(row, i, parentKey);
      const isExpanded = this.expandedKeys.has(key);
      const children = childrenToShow(row, childrenField, isExpanded, this.config.hasChildren);
      const hasChildren = children !== false;
      this.#shownChildren?.set(row, typeof children === 'boolean' ? children : children.slice());

      this.#rowMeta.set(row as object, {
        key,
        data: row,
        depth,
        hasChildren,
        isExpanded,
        parentKey,
        posInSet: i + 1,
        setSize: ordered.length,
      });

      node.key = key;
      if (typeof children !== 'boolean') {
        node.expanded = true;
        node.children = toNodes(children);
        // Empty slots are gone from the nodes; key the rows by source index while it is known.
        if (node.children.length < children.length) this.#keys.assignSlots(children, key, row);
      }
    }
    return ordered;
  }

  /** @internal Hierarchy contributor hook */
  endHierarchy(rows: readonly unknown[], positionOf: (row: unknown) => HierarchyRowMeta | undefined): boolean {
    // Keep metadata for rendered rows only, so rows hidden by a collapsed
    // ancestor don't return stale entries via getRowMeta().
    const processed = this.#rowMeta;
    this.#rowMeta = new WeakMap();
    this.#rowOrder = new WeakMap();
    this.flattenedRows = [];
    this.rowKeyMap.clear();
    this.keysToAnimate.clear();
    const currentKeys = new Set<string>();
    const rootOwners = new Array<number>(rows.length);
    let rootOrdinal = -1;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const meta = processed.get(row as object);
      if (meta?.parentKey === null) rootOrdinal++;
      rootOwners[i] = rootOrdinal;
      if (!meta) continue;
      // Indent below any levels another contributor (e.g. grouping) inserted above this row.
      const level = positionOf(row)?.level;
      if (level !== undefined) meta.depth = level - 1;
      this.flattenedRows.push(meta);
      this.rowKeyMap.set(meta.key, meta);
      this.#rowMeta.set(row as object, meta);
      this.#rowOrder.set(row as object, i);
      currentKeys.add(meta.key);
      if (!this.previousVisibleKeys.has(meta.key) && meta.depth > 0) {
        this.keysToAnimate.add(meta.key);
      }
      if (this.#needsReconcile(meta)) this.#queueReconcile(meta);
    }
    this.previousVisibleKeys = currentKeys;
    this.#keys.end();
    this.#rootOwners = rootOwners;
    this.#rootCount = rootOrdinal + 1;

    this.#syncTreeColumn();
    return true;
  }

  /**
   * Keep the tree column decoration in sync with whether the current data is a
   * tree.
   *
   * `processColumns` bails out while `flattenedRows` is empty, and a ROWS-only
   * render (async `grid.rows` assignment, a ServerSide block landing) never
   * re-runs the COLUMNS phase — so without this the toggle/indent renderer is
   * never installed for data that arrives after the first render.
   *
   * The comparison is deferred to a microtask so that a COLUMNS-phase render —
   * whose `processColumns` runs later in the same synchronous scheduler flush —
   * settles the flag first and costs no extra frame.
   */
  #syncTreeColumn(): void {
    if (this.#treeColumnSyncScheduled) return;
    this.#treeColumnSyncScheduled = true;
    queueMicrotask(() => {
      this.#treeColumnSyncScheduled = false;
      if (!this.grid) return;
      if (this.#treeColumnWrapped !== this.flattenedRows.length > 0) {
        this.requestColumnsRender();
      }
    });
  }

  #keyScope(roots: readonly TreeRow[]): KeyScope {
    // `sourceRows` lacks the roots a data source owns.
    const source = this.grid?.query?.<TreeRow[]>('datasource:loaded-roots', undefined)?.[0] ?? this.sourceRows;
    const substitute = () => this.grid?.getPluginByName?.('hierarchy')?.rowSubstitute();
    const handlerSorted = !!this.grid?.effectiveConfig?.sortHandler && !!(this.#levelSort ?? this.grid._sortState);
    const { config, expandedKeys: expanded } = this;
    return { roots, source, config, handlerSorted, expanded, loads: this.#loads, substitute };
  }

  /** Root rows of the current data, also between a data change and its rebuild, and how to walk them. */
  #currentTree() {
    const roots = rootsInView(this.#roots, this.rows, this.sourceRows, this.#rootSource, this.#rowMeta, this.#keys);
    return { roots, walk: this.#keys.walker(this.#keyScope(roots)) };
  }

  /** Order a sibling list's nodes by their rows via {@link #sortLevel}. */
  #sortNodes(nodes: HierarchyNode[], field: string, dir: 1 | -1, parentKey: string | null): HierarchyNode[] {
    const rows = nodes.map((node) => node.row as TreeRow);
    const sorted = this.#sortLevel(rows, field, dir);
    this.#keys.assignSorted(rows, sorted, parentKey);
    if (parentKey === null) this.#roots = sorted;
    return nodesInOrder(nodes, sorted);
  }

  /**
   * Sort rows at a single level, returning a new array of the SAME row references
   * in sorted order. Never clones row objects, and never mutates the input array
   * (children arrays are user-owned for tree rows — we always pass a shallow copy
   * to the handler so a custom in-place sortHandler can't corrupt user data).
   *
   * Delegates to the same handler chain core uses: `gridConfig.sortHandler` when
   * provided, otherwise `builtInSort` (which honors per-column `sortComparator`
   * and `valueAccessor`). Async handlers cannot be awaited inside the synchronous
   * tree flatten — fall back to `builtInSort` when one is detected, and swallow
   * any rejection so it doesn't surface as an unhandled promise rejection.
   */
  #sortLevel(rows: readonly TreeRow[], field: string, dir: 1 | -1): TreeRow[] {
    const host = this.grid;
    const columns = (host?._columns ?? []) as ColumnConfig<TreeRow>[];
    const handler: SortHandler<TreeRow> = host?.effectiveConfig?.sortHandler ?? builtInSort;
    const sortState = { field, direction: dir };
    // Always pass a shallow copy: `rows` may be a user-owned `row.children`
    // array, and a non-defensive sortHandler could otherwise mutate it.
    const input = [...rows] as TreeRow[];
    const result = handler(input, sortState, columns);
    if (result && typeof (result as Promise<unknown[]>).then === 'function') {
      void (result as Promise<unknown[]>).catch(() => undefined);
      return builtInSort(input, sortState, columns);
    }
    return result as TreeRow[];
  }

  /** Write fetched children onto the parent row and mark the node as loaded. */
  #mergeChildren(row: TreeRow, children: TreeRow[]): void {
    (row as Record<string, unknown>)[this.config.childrenField ?? 'children'] = children;
    this.#loadedRows.add(row as object);
    if (this.grid.effectiveConfig?.sortHandler) this.#keys.loaded(row);
  }

  /**
   * Whether a node's children still need to be fetched — it reports having
   * children (via the lazy indicator or a custom `hasChildren` predicate) but
   * none are embedded yet, and no previous fetch for this row object has resolved.
   */
  #needsChildFetch(row: TreeRow): boolean {
    if (this.#loadedRows.has(row as object)) return false;
    const children = row[this.config.childrenField ?? 'children'];
    if (Array.isArray(children) && children.length > 0) return false;
    const custom = this.config.hasChildren;
    return custom ? custom(row) : children != null && !Array.isArray(children) && !!children;
  }

  /**
   * Whether a rendered node needs reconciling with `#loads`:
   * - a pending load belongs to a DIFFERENT row object under this key — the row
   *   was replaced, so that load is obsolete whether or not the replacement needs
   *   a fetch (it may embed its children, or the node may be collapsed);
   * - or the node is expanded with lazy children its row object never requested
   *   — e.g. a root replaced by a ServerSide refetch (#527), or a node passed to
   *   {@link expand} before its row existed.
   *
   * ServerSide placeholders never supersede a load: their path key can collide
   * with a real row's id.
   */
  #needsReconcile(meta: FlattenedTreeRow): boolean {
    if (meta.data.__loading === true) return false;
    const load = this.#loads.get(meta.key);
    if (load) return load.row !== meta.data;
    return (
      meta.isExpanded &&
      meta.hasChildren &&
      !this.#requestedRows.has(meta.data as object) &&
      this.#needsChildFetch(meta.data)
    );
  }

  /**
   * Cancel pending loads whose key now belongs to a different row object in data
   * that is no longer a tree (e.g. the only lazy root replaced by a same-key row
   * with `children: []`). `endHierarchy` never runs for flat data, so the
   * {@link #needsReconcile} pass doesn't see these replacements. Cancel-only:
   * flat data never requests children. Placeholders are skipped as in
   * `#needsReconcile`; on duplicate keys the last row owns the key, as in `rowKeyMap`.
   */
  #reconcileFlatRows(rows: readonly TreeRow[]): void {
    if (this.#loads.size === 0) return;
    const owners = new Map<string, TreeRow>();
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (row.__loading === true) continue;
      const key = this.#keys.peek(row, i);
      if (this.#loads.has(key)) owners.set(key, row);
    }
    for (const [key, row] of owners) {
      if (this.#loads.get(key)?.row === row) continue;
      this.#queueReconcile(
        { key, data: row, depth: 0, hasChildren: false, isExpanded: false, parentKey: null, posInSet: 0, setSize: 0 },
        true,
      );
    }
  }

  /**
   * Queue a node for {@link #needsReconcile} handling. Deferred to ONE microtask:
   * `endHierarchy` runs inside the render pipeline, and cancelling / requesting
   * broadcasts `tree-load-end` / `tree-load-start` and queries ServerSide
   * synchronously. Loads of nodes that are not rendered (hidden under a
   * collapsed ancestor, or gone from the data) are left to settle.
   *
   * @param flat - Entry from {@link #reconcileFlatRows}: cancel only. `rowKeyMap`
   *   is empty for flat data, so the owner check was already applied by the caller.
   */
  #queueReconcile(meta: FlattenedTreeRow, flat = false): void {
    if (this.#pendingReconcile.push({ meta, flat }) > 1) return;
    queueMicrotask(() => {
      const pending = this.#pendingReconcile;
      this.#pendingReconcile = [];
      if (!this.grid) return;
      let started = false;
      for (const { meta: node, flat: cancelOnly } of pending) {
        // Only the key's current owner acts — skips rows replaced again by a later
        // rebuild, and keeps duplicate keys from cancelling each other in a loop.
        if (!cancelOnly && this.rowKeyMap.get(node.key)?.data !== node.data) continue;
        const load = this.#loads.get(node.key);
        if (load && load.row !== node.data) this.#cancelLoad(node.key);
        if (cancelOnly || !this.expandedKeys.has(node.key) || this.#requestedRows.has(node.data as object)) continue;
        // One automatic attempt per row object, even when no loader is configured.
        this.#requestedRows.add(node.data as object);
        started = this.requestLazyChildren(node) || started;
      }
      if (started) this.requestRender();
    });
  }

  /**
   * Request lazy children for a node that is being expanded.
   *
   * Two routes, in precedence order:
   * 1. **ServerSide** — when `ServerSidePlugin` is active, dispatch the
   *    `datasource:fetch-children` query; the result arrives asynchronously as
   *    a `datasource:children` (or `datasource:error`) broadcast.
   * 2. **Local `loadChildren`** — invoke the config callback directly. Works
   *    without `ServerSidePlugin` for grids that only need lazy tree children
   *    and not server-side root pagination/sorting/filtering.
   *
   * No-op when neither route is configured, this row is already loading, or
   * its children are already embedded. A pending load for a DIFFERENT row
   * object under the same key (replaced by a refetch) is cancelled first.
   *
   * @returns `true` when a fetch was started.
   */
  private requestLazyChildren(flatRow: FlattenedTreeRow): boolean {
    const { key, depth, data: row } = flatRow;
    const active = this.#loads.get(key);
    if (active?.row === row) return false;
    if (!this.#needsChildFetch(row)) return false;

    const isServerSideActive = this.queryBoolean('datasource:is-active');
    const { loadChildren } = this.config;
    if (!isServerSideActive && !loadChildren) return false;

    if (active) this.#cancelLoad(key);
    const controller = new AbortController();
    this.#loads.set(key, { row, depth, controller });
    this.#requestedRows.add(row as object);
    this.#cancelledRows.delete(row as object);
    this.broadcast<TreeLoadStartDetail>('tree-load-start', { key, row, depth });

    if (isServerSideActive) {
      this.grid.query('datasource:fetch-children', {
        context: { source: 'tree', parentNode: row, nodePath: [key] },
        signal: controller.signal,
      } satisfies FetchChildrenQuery);
      return true;
    }

    this.#loadChildrenLocally(key, row, depth, controller);
    return true;
  }

  /** Whether `meta`'s row object (not just its key) has a child load in flight. */
  #isLoading(meta: FlattenedTreeRow): boolean {
    return this.#loads.get(meta.key)?.row === meta.data;
  }

  /** Remove and return the in-flight load for `key` when it belongs to `row`. */
  #takeLoad(key: string, row: TreeRow): { row: TreeRow; depth: number; controller: AbortController } | undefined {
    const load = this.#loads.get(key);
    if (load?.row !== row) return undefined;
    this.#loads.delete(key);
    return load;
  }

  /**
   * Abort a superseded load and close its event pair with a cancelled
   * `tree-load-end`, so every `tree-load-start` gets exactly one end or error.
   */
  #cancelLoad(key: string): void {
    const load = this.#loads.get(key);
    if (!load) return;
    this.#loads.delete(key);
    // Not a settled attempt: a restored row must be able to load again automatically.
    this.#requestedRows.delete(load.row as object);
    this.#cancelledRows.add(load.row as object);
    load.controller.abort();
    this.broadcast<TreeLoadEndDetail>('tree-load-end', {
      key,
      row: load.row,
      depth: load.depth,
      childCount: 0,
      cancelled: true,
    });
  }

  /**
   * Drive the local `loadChildren` callback. Supports both `Promise` and
   * `Subscribable` results; the subscription is torn down on abort so an
   * Angular `HttpClient` request is cancelled natively.
   */
  #loadChildrenLocally(key: string, row: TreeRow, depth: number, controller: AbortController): void {
    // A callback is guaranteed by the caller's guard.
    const loadChildren = this.config.loadChildren as NonNullable<TreeConfig['loadChildren']>;

    const finish = (): boolean => {
      // Superseded (already reported as cancelled) or detached — drop the result.
      if (controller.signal.aborted) return false;
      key = currentLoadKey(this.#loads, key, controller);
      this.#loads.delete(key);
      return true;
    };

    const onSuccess = (rows: TreeRow[] | null | undefined) => {
      if (!finish()) return;
      const children = rows ?? [];
      this.#mergeChildren(row, children);
      this.broadcast<TreeLoadEndDetail>('tree-load-end', { key, row, depth, childCount: children.length });
      this.requestRender();
    };

    const onError = (error: unknown) => {
      if (!finish()) return;
      this.broadcast<TreeLoadErrorDetail>('tree-load-error', { key, row, depth, error });
      this.requestRender();
    };

    let result: Promise<TreeRow[]> | Subscribable<TreeRow[]>;
    try {
      result = loadChildren({ row, key, depth, signal: controller.signal });
    } catch (error) {
      onError(error);
      return;
    }

    if (result && isSubscribable(result)) {
      // Take-one semantics: `onSuccess`/`onError` are single-shot (guarded by
      // `finish()`), so hold the subscription only until the first emission.
      // Without this, a source that never completes (a subject-like stream)
      // stays subscribed forever once its value has been consumed, because
      // `finish()` has already removed the load whose controller `detach()` aborts.
      let settled = false;
      let active: { unsubscribe(): void } | null = null;
      const release = (): void => {
        settled = true;
        active?.unsubscribe();
        active = null;
      };
      const subscription = result.subscribe({
        next: (rows) => {
          onSuccess(rows);
          release();
        },
        error: (error) => {
          onError(error);
          release();
        },
      });
      // A synchronous emission ran `release()` before `subscription` was bound.
      if (settled) {
        subscription.unsubscribe();
        return;
      }
      active = subscription;
      controller.signal.addEventListener('abort', release, { once: true });
      return;
    }
    Promise.resolve(result).then(onSuccess, onError);
  }

  /**
   * Resolve the effective sort state: prefer MultiSort's model when available,
   * fall back to local tree sort state.
   * This follows the same pattern as GroupingRowsPlugin.resolveGroupSortDirections.
   */
  private resolveEffectiveSortState(): { field: string; direction: 1 | -1 } | null {
    // When MultiSort is loaded, prefer its model for consistency
    const multiSortResults = this.grid?.query?.('sort:get-model', null);
    if (Array.isArray(multiSortResults) && multiSortResults.length > 0) {
      const sortModel = multiSortResults[0] as Array<{ field: string; direction: 'asc' | 'desc' }>;
      if (Array.isArray(sortModel) && sortModel.length > 0) {
        // Use the primary sort column from MultiSort
        return {
          field: sortModel[0].field,
          direction: sortModel[0].direction === 'desc' ? -1 : 1,
        };
      }
    }
    // Fallback: local sort state (when MultiSort is not loaded)
    return this.sortState;
  }

  /** @internal */
  override processColumns(columns: readonly ColumnConfig[]): ColumnConfig[] {
    if (this.flattenedRows.length === 0) {
      const cols = [...columns] as ColumnConfig[];
      // The wrapper cannot simply be dropped: `_schedulerMergeConfig` reseeds
      // `#baseColumns` from `_columns`, so a previously wrapped renderer is
      // already baked into the columns handed to us. Put the original back.
      if (this.#treeColumnWrapped) {
        const idx = cols.findIndex((c) => c.field === this.wrappedTreeColumnField);
        if (idx >= 0) {
          cols[idx] = {
            ...cols[idx],
            renderer:
              this.originalTreeColumnRendererProperty === 'renderer' ? this.originalTreeColumnRenderer : undefined,
          };
        }
      }
      this.#treeColumnWrapped = false;
      this.originalTreeColumnRenderer = undefined;
      this.originalTreeColumnRendererProperty = 'viewRenderer';
      this.wrappedTreeColumnField = undefined;
      return cols;
    }

    const cols = [...columns] as ColumnConfig[];
    if (cols.length === 0) return cols;

    // Determine which column gets the tree toggle and indentation.
    // If treeColumn is configured, find it by field name; otherwise use the first column.
    const { treeColumn } = this.config;
    let targetIndex = 0;
    if (treeColumn) {
      const idx = cols.findIndex((c) => c.field === treeColumn);
      if (idx >= 0) targetIndex = idx;
    }
    const targetCol = cols[targetIndex];
    const targetField = targetCol.field;

    // Capture the original (unwrapped) renderer only once per target column.
    // On subsequent processColumns calls, reuse the cached original so we
    // don't nest tree-cell-wrappers.
    if (this.wrappedTreeColumnField !== targetField) {
      this.originalTreeColumnRenderer = targetCol.renderer || targetCol.viewRenderer;
      this.originalTreeColumnRendererProperty = targetCol.renderer ? 'renderer' : 'viewRenderer';
      this.wrappedTreeColumnField = targetField;
    }
    const originalRenderer = this.originalTreeColumnRenderer;
    const getConfig = () => this.config;
    const setIconFn = this.setIcon.bind(this);

    const wrappedRenderer: ColumnViewRenderer = (ctx) => {
      const { row, value } = ctx;
      const { showExpandIcons = true, indentWidth } = getConfig();
      const meta = this.#rowMeta.get(row as object);
      const depth = meta?.depth ?? 0;

      const container = document.createElement('span');
      container.className = 'tree-cell-wrapper';
      container.style.setProperty('--tbw-tree-depth', String(depth));
      // Allow config-based indentWidth to override CSS default
      if (indentWidth !== undefined) {
        container.style.setProperty('--tbw-tree-indent-width', `${indentWidth}px`);
      }

      // Add expand/collapse icon, loading spinner, or spacer
      if (showExpandIcons) {
        if (meta && this.#isLoading(meta)) {
          // Reuse the core loading UI (`.tbw-spinner--small`) instead of a
          // tree-specific indicator so custom spinner theming applies here too.
          const spinner = createDefaultSpinner('small');
          spinner.classList.add('tree-loading');
          container.appendChild(spinner);
        } else if (meta && meta.hasChildren) {
          const icon = document.createElement('span');
          icon.className = `${GridClasses.TREE_TOGGLE}${meta.isExpanded ? ` ${GridClasses.EXPANDED}` : ''}`;
          setIconFn(icon, meta.isExpanded ? 'collapse' : 'expand');
          icon.setAttribute('data-tree-key', meta.key);
          container.appendChild(icon);
        } else {
          const spacer = document.createElement('span');
          spacer.className = 'tree-spacer';
          container.appendChild(spacer);
        }
      }

      // Add the original content
      const content = document.createElement('span');
      content.className = 'tree-content';
      if (originalRenderer) {
        const result = originalRenderer(ctx);
        if (result instanceof Node) {
          content.appendChild(result);
        } else if (typeof result === 'string') {
          setSanitizedHTML(content, result);
        }
      } else {
        content.textContent = value != null ? String(value) : '';
      }
      container.appendChild(content);

      return container;
    };

    cols[targetIndex] = { ...targetCol, renderer: wrappedRenderer };
    this.#treeColumnWrapped = true;
    return cols;
  }

  // #endregion

  // #region Event Handlers

  /** @internal */
  override onCellClick(event: CellClickEvent): boolean {
    // closest(): a custom icon (setIcon HTML/element) puts the click target inside the toggle
    const toggle = (event.originalEvent?.target as Element | null)?.closest?.(`.${GridClasses.TREE_TOGGLE}`);
    if (!toggle) return false;
    // #568: core also routes `dblclick` here; toggle only on clicks so a double-click
    // toggles twice (click, click), not three times. Still claim it — the toggle owns it.
    if (event.originalEvent.type === 'dblclick') return true;

    const key = toggle.getAttribute('data-tree-key');
    if (!key) return false;

    const flatRow = this.rowKeyMap.get(key);
    if (!flatRow) return false;

    this.expandedKeys = toggleExpand(this.expandedKeys, key);

    // Request lazy children when expanding a node without embedded children
    if (this.expandedKeys.has(key)) {
      this.requestLazyChildren(flatRow);
    }

    this.broadcast<TreeExpandDetail>('tree-expand', {
      key,
      row: flatRow.data,
      expanded: this.expandedKeys.has(key),
      depth: flatRow.depth,
      expandedKeys: [...this.expandedKeys],
    });
    this.requestRender();
    return true;
  }

  /** @internal */
  override onKeyDown(event: KeyboardEvent): boolean | void {
    // SPACE toggles expansion when on a row with children
    if (event.key !== ' ') return;
    // An open editor (or any input in the row) owns Space — let it type (#546).
    if (isEditorKeyTarget(event, this.grid)) return;

    const focusRow = this.grid._focusRow;
    const flatRow = this.#rowMeta.get(this.rows[focusRow] as object);
    if (!flatRow?.hasChildren) return;

    event.preventDefault();
    this.expandedKeys = toggleExpand(this.expandedKeys, flatRow.key);

    // Request lazy children when expanding a node without embedded children
    if (this.expandedKeys.has(flatRow.key)) {
      this.requestLazyChildren(flatRow);
    }

    this.broadcast<TreeExpandDetail>('tree-expand', {
      key: flatRow.key,
      row: flatRow.data,
      expanded: this.expandedKeys.has(flatRow.key),
      depth: flatRow.depth,
      expandedKeys: [...this.expandedKeys],
    });
    this.requestRenderWithFocus();
    return true;
  }

  /** @internal */
  override onHeaderClick(event: HeaderClickEvent): boolean {
    if (this.flattenedRows.length === 0 || !event.column.sortable) return false;

    // When MultiSort is active, let it handle header clicks entirely.
    // Tree will pick up the sort model in processRows via resolveEffectiveSortState().
    const multiSortResults = this.grid?.query?.('sort:get-model', null);
    if (Array.isArray(multiSortResults) && multiSortResults.length > 0) {
      // MultiSort is loaded — don't consume the event, let MultiSort handle it
      return false;
    }

    // Fallback: manage own sort state when MultiSort is not loaded
    const { field } = event.column;
    if (!this.sortState || this.sortState.field !== field) {
      this.sortState = { field, direction: 1 };
    } else if (this.sortState.direction === 1) {
      this.sortState = { field, direction: -1 };
    } else {
      this.sortState = null;
    }

    // Sync grid sort indicator
    const gridEl = this.grid;
    if (gridEl._sortState !== undefined) {
      gridEl._sortState = this.sortState ? { ...this.sortState } : null;
    }

    this.broadcast('sort-change', { field, direction: this.sortState?.direction ?? 0 });
    this.requestRender();
    return true;
  }

  /**
   * Mark a row rendered outside the row pool (a stuck StickyRows row), which `afterRender` never visits.
   * @internal
   */
  override afterRowRender({ row, rowElement }: AfterRowRenderContext): void {
    if (rowElement.isConnected) return;
    const treeRow = this.#rowMeta.get(row as object);
    if (treeRow) syncTreeRowState(rowElement, treeRow, this.#isLoading(treeRow));
  }

  /** @internal */
  override afterRender(): void {
    const body = this.gridElement?.querySelector('.rows');
    if (!body) return;

    const style = this.animationStyle;
    const shouldAnimate = style !== false && this.keysToAnimate.size > 0;
    const animClass = style === 'fade' ? 'tbw-tree-fade-in' : 'tbw-tree-slide-in';

    for (const rowEl of body.querySelectorAll('.data-grid-row')) {
      // Look up by row identity: other hierarchy contributors (group rows)
      // may be interleaved with tree rows in the rendered list.
      const treeRow = this.#rowMeta.get((rowEl as RowElementInternal).__rowDataRef as object);
      if (!treeRow) continue;

      syncTreeRowState(rowEl, treeRow, this.#isLoading(treeRow));

      if (shouldAnimate && treeRow.key && this.keysToAnimate.has(treeRow.key)) {
        rowEl.classList.add(animClass);
        rowEl.addEventListener('animationend', () => rowEl.classList.remove(animClass), { once: true });
      }
    }
    this.keysToAnimate.clear();
  }

  // #endregion

  // #region Public API

  /**
   * Expand a specific tree node, revealing its children.
   *
   * If the node is already expanded, this is a no-op.
   * Does **not** emit a `tree-expand` event (use {@link toggle} for event emission).
   *
   * @param key - The unique key of the node to expand (from {@link FlattenedTreeRow.key})
   *
   * @example
   * ```ts
   * const tree = grid.getPluginByName('tree');
   * tree.expand('documents');          // Expand a root node
   * tree.expand('documents||reports');  // Expand a nested node
   * ```
   */
  expand(key: string): void {
    this.expandedKeys.add(key);
    const flatRow = this.rowKeyMap.get(key);
    if (flatRow) {
      this.requestLazyChildren(flatRow);
    }
    this.requestRender();
  }

  /**
   * Collapse a specific tree node, hiding its children.
   *
   * If the node is already collapsed, this is a no-op.
   * Does **not** emit a `tree-expand` event (use {@link toggle} for event emission).
   *
   * @param key - The unique key of the node to collapse (from {@link FlattenedTreeRow.key})
   *
   * @example
   * ```ts
   * const tree = grid.getPluginByName('tree');
   * tree.collapse('documents');
   * ```
   */
  collapse(key: string): void {
    this.expandedKeys.delete(key);
    this.requestRender();
  }

  /**
   * Toggle the expanded state of a tree node.
   *
   * If the node is expanded it will be collapsed, and vice versa.
   * Emits a `tree-expand` event (broadcast to both DOM consumers and plugin bus).
   *
   * @param key - The unique key of the node to toggle (from {@link FlattenedTreeRow.key})
   *
   * @example
   * ```ts
   * const tree = grid.getPluginByName('tree');
   * tree.toggle('documents');  // Expand if collapsed, collapse if expanded
   * ```
   */
  toggle(key: string): void {
    this.expandedKeys = toggleExpand(this.expandedKeys, key);
    const flatRow = this.rowKeyMap.get(key);
    if (flatRow) {
      // Request lazy children when expanding a node without embedded children
      if (this.expandedKeys.has(key)) {
        this.requestLazyChildren(flatRow);
      }
      this.broadcast<TreeExpandDetail>('tree-expand', {
        key,
        row: flatRow.data,
        expanded: this.expandedKeys.has(key),
        depth: flatRow.depth,
        expandedKeys: [...this.expandedKeys],
      });
    } else {
      this.emitPluginEvent('tree-expand', { expandedKeys: [...this.expandedKeys] });
    }
    this.requestRender();
  }

  /**
   * Expand all tree nodes recursively.
   *
   * Every node with children will be expanded, revealing the full tree hierarchy.
   * Emits a `tree-expand` plugin event.
   *
   * @example
   * ```ts
   * const tree = grid.getPluginByName('tree');
   * tree.expandAll();
   * ```
   */
  expandAll(): void {
    const { roots, walk } = this.#currentTree();
    this.expandedKeys = expandAll(roots, this.config, walk);
    this.emitPluginEvent('tree-expand', { expandedKeys: [...this.expandedKeys] });
    this.requestRender();
  }

  /**
   * Collapse all tree nodes.
   *
   * Every node will be collapsed, showing only root-level rows.
   * Emits a `tree-expand` plugin event.
   *
   * @example
   * ```ts
   * const tree = grid.getPluginByName('tree');
   * tree.collapseAll();
   * ```
   */
  collapseAll(): void {
    this.expandedKeys = collapseAll();
    this.emitPluginEvent('tree-expand', { expandedKeys: [...this.expandedKeys] });
    this.requestRender();
  }

  /**
   * Check whether a specific tree node is currently expanded.
   *
   * @param key - The unique key of the node to check
   * @returns `true` if the node is expanded, `false` otherwise
   */
  isExpanded(key: string): boolean {
    return this.expandedKeys.has(key);
  }

  /**
   * Get the keys of all currently expanded nodes.
   *
   * Returns a snapshot copy — mutating the returned array does not affect the tree state.
   *
   * @returns Array of expanded node keys
   *
   * @example
   * ```ts
   * const tree = grid.getPluginByName('tree');
   * const keys = tree.getExpandedKeys();
   * localStorage.setItem('treeState', JSON.stringify(keys));
   * ```
   */
  getExpandedKeys(): string[] {
    return [...this.expandedKeys];
  }

  /**
   * Get the flattened row model used for rendering.
   *
   * Returns a snapshot copy of the internal flattened tree rows, including
   * hierarchy metadata (depth, hasChildren, isExpanded, parentKey).
   *
   * @returns Array of {@link FlattenedTreeRow} objects
   */
  getFlattenedRows(): FlattenedTreeRow[] {
    return [...this.flattenedRows];
  }

  /**
   * Get tree metadata (depth, key, hasChildren, isExpanded, parentKey) for a
   * specific row reference. Returns `undefined` if the row is not part of the
   * currently-flattened tree (e.g. collapsed under a parent or never processed).
   *
   * Tree metadata lives in a parallel WeakMap keyed by row identity \u2014 it is
   * NOT stored on the row object itself. This preserves the invariant that
   * `_rows[i]` IS the user's source row reference, so `grid.updateRow(s)`
   * mutations survive the next ROWS-phase rebuild.
   *
   * @example
   * ```ts
   * const tree = grid.getPluginByName('tree');
   * const meta = tree.getRowMeta(grid.rows[0]);
   * console.log(meta?.depth, meta?.hasChildren);
   * ```
   */
  getRowMeta(row: TreeRow): FlattenedTreeRow | undefined {
    return this.#rowMeta.get(row as object);
  }

  /**
   * Look up an original row data object by its tree key.
   *
   * @param key - The unique key of the node
   * @returns The original row data, or `undefined` if not found
   */
  getRowByKey(key: string): TreeRow | undefined {
    return this.rowKeyMap.get(key)?.data;
  }

  /**
   * Expand all ancestor nodes of the target key, revealing it in the tree.
   *
   * Useful for "scroll to node" or search-and-reveal scenarios where a deeply
   * nested node needs to be made visible.
   *
   * @param key - The unique key of the node to reveal
   *
   * @example
   * ```ts
   * const tree = grid.getPluginByName('tree');
   * // Reveal a deeply nested node by expanding all its parents
   * tree.expandToKey('root||child||grandchild');
   * ```
   */
  expandToKey(key: string): void {
    const { roots, walk } = this.#currentTree();
    this.expandedKeys = expandToKey(roots, key, this.config, this.expandedKeys, walk);
    this.requestRender();
  }

  // #endregion
}
