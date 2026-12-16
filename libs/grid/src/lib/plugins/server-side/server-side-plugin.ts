/**
 * Server-Side Data Plugin (Class-based)
 *
 * Central data orchestrator for the grid. Owns fetch + cache + row-model management.
 * Structural plugins (Tree, GroupingRows) claim data via events; core grid uses it
 * as flat rows when unclaimed.
 */

import {
  DATASOURCE_CHILD_FETCH_ERROR,
  DATASOURCE_FETCH_ERROR,
  DATASOURCE_NO_CHILD_HANDLER,
  DATASOURCE_THROTTLED,
  debugDiagnostic,
  errorDiagnostic,
  warnDiagnostic,
} from '../../core/internal/diagnostics';
import { builtInSort } from '../../core/internal/sorting';
import {
  BaseGridPlugin,
  ScrollEvent,
  type GridElement,
  type PluginManifest,
  type PluginQuery,
} from '../../core/plugin/base-plugin';
import type { ColumnConfig } from '../../core/types';
import { renderLoadingPlaceholderRow } from '../shared/loading-placeholder';
import { createUrlDataSource, getBlockNumber, getRequiredBlocks, isUrlDataSource, loadBlock } from './datasource';
import type {
  DataSourceChildrenDetail,
  DataSourceDataDetail,
  DataSourceErrorDetail,
  DataSourceLoadingDetail,
  FetchChildrenQuery,
  GetChildRowsResult,
  GetRowsParams,
  GetRowsResult,
  ServerSideDataSource,
  ViewportMappingQuery,
  ViewportMappingResponse,
} from './datasource-types';
import { createLoadingPlaceholder, isLoadingPlaceholder } from './placeholder';
import type { ServerSideConfig } from './types';

/** Scroll debounce delay in ms */
const SCROLL_DEBOUNCE_MS = 100;
/** First retry delay for a block whose request failed; doubles per consecutive failure. */
const FAILED_BLOCK_BACKOFF_MS = 1000;
/** Upper bound for the failed-block retry delay. */
const FAILED_BLOCK_MAX_BACKOFF_MS = 30_000;

/** Short description of a `getRows()` result that lacks a `rows` array, for the diagnostic. */
function describeMalformedResult(result: unknown): string {
  if (result === null) return 'null';
  if (Array.isArray(result)) return 'an array (expected { rows: [...] })';
  if (typeof result === 'object') return 'an object without a rows array';
  return typeof result;
}

/** Add the blocks covering nodes `[start, end)`, clamped to `[0, knownTotal)`. */
function addRangeBlocks(blocks: Set<number>, start: number, end: number, blockSize: number, knownTotal: number): void {
  const from = Math.max(0, start);
  const to = Math.min(knownTotal, end);
  if (to > from) for (const block of getRequiredBlocks(from, to, blockSize)) blocks.add(block);
}

/**
 * Server-Side Data Plugin for tbw-grid
 *
 * Central data orchestrator for the grid. Manages fetch, cache, and row-model for
 * server-side data loading. Structural plugins (Tree, GroupingRows) can claim data
 * via events; the core grid uses it as flat rows when unclaimed.
 *
 * ## Installation
 *
 * ```ts
 * import { ServerSidePlugin } from '@toolbox-web/grid/plugins/server-side';
 * ```
 *
 * ## DataSource Interface
 *
 * ```ts
 * interface ServerSideDataSource {
 *   getRows(params: GetRowsParams): Promise<GetRowsResult>;
 *   getChildRows?(params: GetChildRowsParams): Promise<GetChildRowsResult>;
 * }
 * ```
 *
 * @example Basic Server-Side Loading
 * ```ts
 * import '@toolbox-web/grid';
 * import '@toolbox-web/grid/features/server-side';
 *
 * grid.gridConfig = {
 *   columns: [...],
 *   features: {
 *     serverSide: {
 *       pageSize: 50,
 *       dataSource: {
 *         async getRows(params) {
 *           const response = await fetch(
 *             `/api/data?start=${params.startNode}&end=${params.endNode}`
 *           );
 *           const data = await response.json();
 *           return { rows: data.rows, totalNodeCount: data.total };
 *         },
 *       },
 *     },
 *   },
 * };
 * ```
 *
 * @see {@link ServerSideConfig} for configuration options
 * @see {@link ServerSideDataSource} for data source interface
 *
 * @internal Extends BaseGridPlugin
 * @since 0.1.1
 */
export class ServerSidePlugin extends BaseGridPlugin<ServerSideConfig> {
  /**
   * Plugin manifest declaring capabilities, hooks, events, and queries.
   * @internal
   */
  static override readonly manifest: PluginManifest = {
    modifiesRowStructure: true,
    hookPriority: {
      processRows: -10, // Run before structural plugins (Tree, GroupingRows)
      renderRow: -10, // Claim placeholders before row renderers (e.g. Responsive cardRenderer) see them
    },
    incompatibleWith: [
      {
        name: 'pivot',
        reason:
          'PivotPlugin requires the full dataset to compute aggregations. ' +
          'ServerSidePlugin lazy-loads rows in blocks, so pivot aggregation cannot be performed client-side.',
      },
    ],
    events: [
      { type: 'datasource:data', description: 'Root data page/block loaded' },
      { type: 'datasource:children', description: 'Child data loaded for a parent context' },
      { type: 'datasource:loading', description: 'Loading state changed' },
      { type: 'datasource:error', description: 'Fetch operation failed' },
    ],
    queries: [
      { type: 'datasource:fetch-children', description: 'Request child rows for a parent context' },
      { type: 'datasource:is-active', description: 'Check if ServerSide plugin has an active data source' },
      {
        type: 'datasource:filter-mode',
        description: "Who filters rows while a data source is active: 'server' (data source) or 'local' (grid)",
      },
      {
        type: 'datasource:sort-mode',
        description: "Who sorts rows while a data source is active: 'server' (data source) or 'local' (grid)",
      },
      {
        type: 'datasource:loaded-roots',
        description: 'Get loaded root rows for full-source hierarchy lookup (same array until the block cache changes)',
      },
    ],
  };

  /** @internal */
  readonly name = 'serverSide';

  /** @internal */
  protected override get defaultConfig(): Partial<ServerSideConfig> {
    return {
      maxConcurrentRequests: 2,
    };
  }

  // #region Internal State
  private dataSource: ServerSideDataSource | null = null;
  private totalNodeCount = 0;
  private totalNodeCountKnown = false;
  private totalNodeCountInferred = false;
  private infiniteScrollMode = false;
  private loadedBlocks = new Map<number, unknown[]>();
  private loadingBlocks = new Set<number>();
  /**
   * Root blocks whose last request failed: consecutive failure count and the time
   * before which per-frame viewport checks skip them (#802). Without it a failing
   * block in view is re-requested on every scroll frame.
   */
  private failedBlocks = new Map<number, { failures: number; retryAt: number }>();
  /**
   * Required blocks owed one scroll-stop retry: armed by the scroll-stop debounce for
   * every unloaded required block, they may bypass their own failure backoff once.
   * Consumed when the block is dispatched, so a throttled block keeps it until a
   * slot frees and a block in flight at scroll stop takes it if it then fails.
   * Cleared by the next scroll, on success, and by every discard.
   */
  private stopRetryBlocks = new Set<number>();
  /**
   * Per-block AbortControllers for in-flight requests. Aborted when a block
   * is superseded (sort/filter change, refresh, purgeCache, detach) so data
   * sources that honor `params.signal` (e.g. `fetch`, RxJS via `fromObservable`)
   * can cancel the underlying network call.
   */
  private blockControllers = new Map<number, AbortController>();
  private blockRequests = new Map<number, Promise<void>>();
  private blockRequestReplacements = new Map<
    number,
    { replacement?: { startNode: number; endNode: number; wasCached: boolean } }
  >();
  /**
   * In-flight `getChildRows` requests. Aborted only on `detach()` or when the
   * requester's `FetchChildrenQuery.signal` fires — NOT on sort/filter/refresh:
   * cancellation is requester-owned (Tree, GroupingRows, MasterDetail each
   * abort their own stale loads). An abort broadcasts only `datasource:loading`
   * `false`, which no requester treats as a release, so an unrequested abort
   * would strand its loading state.
   */
  private childControllers = new Set<AbortController>();
  private scrollDebounceTimer?: ReturnType<typeof setTimeout>;
  /**
   * One-shot flag set when a block lands; consumed in `afterRender()` to re-check
   * required blocks against the viewport produced by the render that the new data
   * triggered (a synchronous check would see the pre-render virtual window).
   */
  private pendingViewportCheck = false;
  /**
   * Source whose block-0 fetch `attach()` deferred to a microtask, so the grid can
   * restore the declared `columnState` (filters, sort) before the first request
   * captures the query (#647). Cleared when the fetch starts or is superseded.
   */
  private pendingInitialSource: ServerSideDataSource | null = null;
  /** Coalesces a column-state filter event with MultiSort's queued sort event. */
  private pendingModelChange = false;
  private modelChangeScheduleId = 0;
  /** Persistent node array with stable placeholder references to avoid unnecessary DOM rebuilds. */
  private managedNodes: unknown[] = [];
  /**
   * Bumped whenever the block cache is discarded; stamped on `datasource:data` so
   * structural consumers (GroupingRows) can tell an appended block from a new dataset.
   */
  #generation = 0;
  /**
   * Memoized `datasource:loaded-roots` answer, dropped on every `loadedBlocks` change so its
   * identity is a cache key (Tree's same-task lookup index re-validates against it).
   */
  #loadedRoots: unknown[] | undefined;
  // #endregion

  // #region Lifecycle

  /** @internal */
  override attach(grid: GridElement): void {
    super.attach(grid);

    // Invalidate cache and refetch on sort/filter changes — gated by sortMode/filterMode.
    // 'local' (opt-in): keep cache; sort/filter the loaded rows in place via a re-render.
    // See getEnrichmentParams() — local-mode state is also omitted from block fetch params
    // so scroll-triggered loadRequiredBlocks() doesn't leak local state to the backend.
    this.on('sort-change', () => {
      if (this.sortMode === 'local') {
        this.requestRender();
      } else if (this.pendingModelChange) {
        this.scheduleModelChange();
      } else {
        this.onModelChange();
      }
    });
    this.on<{ source?: string }>('filter-change', (detail) => {
      if (this.filterMode === 'local') {
        // The filter can reject rows above unloaded placeholders, moving them into
        // view without a scroll — re-check the viewport after this render (#520).
        this.pendingViewportCheck = true;
        this.requestRender();
      } else if (detail.source === 'column-state' || this.pendingModelChange) {
        this.scheduleModelChange();
      } else {
        this.onModelChange();
      }
    });

    // Auto-initialize from config when dataSource is provided declaratively
    if (this.config.dataSource) {
      this.deferInitialFetch(this.config.dataSource);
      return;
    }

    // Declarative `data-src` shorthand (issue #273): when no JS dataSource is
    // configured, read the host's `data-src` attribute and fetch the whole
    // dataset from that URL. Enables a zero-JS HTML page to render
    // server-fetched rows. A JS `dataSource` config always takes precedence.
    const src = this.gridElement?.getAttribute('data-src');
    if (src) {
      this.deferInitialFetch(createUrlDataSource(src));
    }
  }

  /** @internal */
  override detach(): void {
    this.pendingInitialSource = null;
    this.dataSource = null;
    this.discardCache(true);
    for (const controller of this.childControllers) controller.abort();
    this.childControllers.clear();
  }
  // #endregion

  // #region Private Methods

  /**
   * Abort in-flight block requests and drop the block cache. Every discard path
   * (`setDataSource`, `scheduleModelChange`, `onModelChange`, `purgeCache`, `detach`)
   * goes through here so `#generation` is bumped exactly once per discard and no deferred fetch — the
   * `afterRender()` viewport check or the scroll debounce — can refetch what was
   * just dropped. `resetTotal` also forgets `totalNodeCount` / infinite-scroll
   * mode; `purgeCache()` keeps them so the grid keeps rendering placeholders for
   * the known row count instead of collapsing to empty.
   */
  private discardCache(resetTotal: boolean): void {
    this.modelChangeScheduleId++;
    this.pendingModelChange = false;
    this.abortAllBlocks();
    this.loadedBlocks.clear();
    this.#loadedRoots = undefined;
    this.failedBlocks.clear();
    this.stopRetryBlocks.clear();
    this.#generation++;
    this.managedNodes = [];
    this.pendingViewportCheck = false;
    this.clearScrollDebounce();
    if (resetTotal) {
      this.totalNodeCount = 0;
      this.totalNodeCountKnown = false;
      this.totalNodeCountInferred = false;
      this.infiniteScrollMode = false;
    }
  }

  private clearScrollDebounce(): void {
    if (this.scrollDebounceTimer) {
      clearTimeout(this.scrollDebounceTimer);
      this.scrollDebounceTimer = undefined;
    }
  }

  /**
   * Abort all in-flight block requests and release their loading slots. Called
   * when the plugin tears down, the data source is replaced, the cache is purged,
   * or the sort/filter model changes (the previously loaded block coordinates no
   * longer apply).
   */
  private abortAllBlocks(): void {
    for (const controller of this.blockControllers.values()) {
      controller.abort();
    }
    this.blockControllers.clear();
    this.blockRequests.clear();
    this.blockRequestReplacements.clear();
    this.loadingBlocks.clear();
  }

  /** Broadcast `datasource:loading` `false` once no root block request is in flight. */
  private broadcastIdleIfSettled(): void {
    if (this.loadingBlocks.size === 0) {
      this.broadcast<DataSourceLoadingDetail>('datasource:loading', { loading: false });
    }
  }

  /**
   * Release `blockNum`'s in-flight slot when its request settles — but only if
   * `controller` still owns it. An aborted request settles a microtask after the
   * abort, by which time a superseding request (refresh, sort/filter change) may
   * have re-registered the same block; deleting that entry would orphan the new
   * request from `abortAllBlocks()` and let stale rows land in the cache.
   */
  private releaseBlock(blockNum: number, controller: AbortController): void {
    if (this.blockControllers.get(blockNum) !== controller) return;
    this.blockControllers.delete(blockNum);
    this.blockRequests.delete(blockNum);
    this.blockRequestReplacements.delete(blockNum);
    this.loadingBlocks.delete(blockNum);
  }

  /**
   * Effective sort/filter ownership. The `data-src` URL source only slices a cached
   * dataset and ignores `sortModel` / `filterModel`, so it is always `'local'` —
   * otherwise a sort or filter would refetch the unchanged rows and nobody would
   * apply it.
   */
  private get sortMode(): 'server' | 'local' {
    return isUrlDataSource(this.dataSource) ? 'local' : (this.config.sortMode ?? 'server');
  }

  private get filterMode(): 'server' | 'local' {
    return isUrlDataSource(this.dataSource) ? 'local' : (this.config.filterMode ?? 'server');
  }

  /**
   * Build enrichment params by querying sort/filter models from loaded plugins.
   *
   * When `sortMode === 'local'` the `sortModel` is omitted so scroll-triggered
   * block fetches don't ask the backend for an ordering it isn't applying.
   * Same for `filterMode === 'local'` and `filterModel`.
   */
  private getEnrichmentParams(): Partial<GetRowsParams> {
    const sortLocal = this.sortMode === 'local';
    const filterLocal = this.filterMode === 'local';
    const sortResults = sortLocal
      ? undefined
      : (this.grid?.query?.('sort:get-model', null) as
          Array<{ field: string; direction: 'asc' | 'desc' }>[] | undefined);
    const filterResults = filterLocal
      ? undefined
      : (this.grid?.query?.('filter:get-model', null) as Record<string, unknown>[] | undefined);

    // Fallback to core single-column sort state when no plugin answers the
    // 'sort:get-model' query (e.g. MultiSortPlugin not loaded). Translate the
    // numeric direction (1/-1) to the public 'asc'/'desc' string form.
    let sortModel = sortResults?.[0];
    const host = this.grid;
    if (!sortLocal && !sortModel && host?._sortState) {
      const { field, direction } = host._sortState;
      sortModel = [{ field, direction: direction === 1 ? 'asc' : 'desc' }];
    }

    return {
      sortModel,
      filterModel: filterResults?.[0],
    };
  }

  /**
   * Blocks (ascending) the viewport — expanded by `threshold` rows both ways to
   * prefetch — needs loaded. The viewport is translated through a structural
   * plugin's `datasource:viewport-mapping` when one responds, else 1:1 (flat data).
   *
   * When the displayed rows are not `managedNodes` itself, a later stage may have
   * dropped or reordered rows (local filter or sort), or a structural plugin
   * renumbered the rows it kept (Tree counts the remaining roots from zero). Then a
   * display index is no longer a node index, so the blocks of the placeholders on
   * screen are added: their `__index` is their node index, and loaded rows need no fetch.
   */
  private getRequiredBlockNumbers(
    viewportStart: number,
    viewportEnd: number,
    threshold: number,
    blockSize: number,
  ): number[] {
    // Blocks past the end of data are never requested (see `knownTotal`).
    const knownTotal = this.knownTotal;
    const blocks = new Set<number>();
    const mapped = this.queryViewportMapping(viewportStart, viewportEnd);
    const displayDiffers = this.displayDiffers;

    if (mapped || !displayDiffers) {
      const range = mapped ?? { startNode: viewportStart, endNode: viewportEnd };
      addRangeBlocks(blocks, range.startNode - threshold, range.endNode + threshold, blockSize, knownTotal);
    }
    if (displayDiffers) {
      this.addPlaceholderBlocks(blocks, viewportStart - threshold, viewportEnd + threshold, blockSize, knownTotal);
    }
    return [...blocks].sort((a, b) => a - b);
  }

  /**
   * `totalNodeCount`, or `Infinity` while it is unknown. A known zero represents an
   * empty dataset; an initial or malformed zero leaves block 0 fetchable. `purgeCache()`
   * keeps the known total.
   */
  private get knownTotal(): number {
    if (this.infiniteScrollMode || !this.totalNodeCountKnown) return Infinity;
    return this.totalNodeCount;
  }

  /** Whether the displayed rows are not `managedNodes` itself, so display indices may not be node indices. */
  private get displayDiffers(): boolean {
    return this.rows !== this.managedNodes && this.managedNodes.length > 0;
  }

  /** A structural plugin's (Tree, GroupingRows) translation of the viewport to node space, if any. */
  private queryViewportMapping(viewportStart: number, viewportEnd: number): ViewportMappingResponse | undefined {
    const query: ViewportMappingQuery = { viewportStart, viewportEnd };
    const results = this.grid?.query?.('datasource:viewport-mapping', query) as ViewportMappingResponse[] | undefined;
    return results?.[0];
  }

  /** Add the block of every placeholder displayed in `[displayStart, displayEnd)` (may be fractional). */
  private addPlaceholderBlocks(
    blocks: Set<number>,
    displayStart: number,
    displayEnd: number,
    blockSize: number,
    knownTotal: number,
  ): void {
    const rows = this.rows;
    const last = Math.min(rows.length, Math.ceil(displayEnd));
    for (let i = Math.max(0, Math.floor(displayStart)); i < last; i++) {
      const row = rows[i];
      if (isLoadingPlaceholder(row) && row.__index < knownTotal) blocks.add(getBlockNumber(row.__index, blockSize));
    }
  }

  /**
   * Invalidate in-flight requests immediately, then coalesce batched sort/filter
   * notifications before refetching. Column-state restore emits filter-change
   * synchronously and MultiSort emits sort-change in a microtask, so two turns
   * let both models settle before reading them.
   */
  private scheduleModelChange(): void {
    if (this.pendingInitialSource || !this.dataSource) return;
    if (!this.pendingModelChange) {
      this.discardCache(true);
      this.pendingModelChange = true;
    }
    const scheduleId = ++this.modelChangeScheduleId;
    const generation = this.#generation;
    queueMicrotask(() => {
      queueMicrotask(() => {
        if (scheduleId !== this.modelChangeScheduleId || generation !== this.#generation) return;
        this.pendingModelChange = false;
        this.refetchCurrentModel();
      });
    });
  }

  /** Purge cache and refetch the current viewport with the settled enrichment params. */
  private onModelChange(): void {
    if (!this.dataSource) return;
    // The deferred initial fetch has not captured the query yet — it will read this model.
    if (this.pendingInitialSource) return;
    this.discardCache(true);
    this.refetchCurrentModel();
  }

  /** Render and fetch after the cache is invalidated and the current model has settled. */
  private refetchCurrentModel(): void {
    if (!this.dataSource) return;
    this.requestRender();
    // Eagerly fetch the current viewport with the new enrichment params.
    // Without this, the table stays blank until the user scrolls (no other
    // path triggers a fetch — processRows just rebuilds from cached blocks).
    this.loadRequiredBlocks();
    // An empty viewport (block 0 still in flight, or the previous query matched
    // nothing) requires no block, so restart from block 0 like setDataSource().
    if (this.loadingBlocks.size === 0) this.fetchInitialBlock(this.dataSource);
  }

  /**
   * Apply server response metadata: resolve totalNodeCount and infinite scroll mode.
   * When `lastNode` is provided, it takes priority and finalizes the total.
   * When `totalNodeCount` is -1, switch to infinite scroll only if no finite total is known.
   * When a block returns fewer rows than blockSize, detect end-of-data.
   * A malformed total (missing, negative, non-finite) is stored as `0` ("unknown")
   * so `getTotalNodeCount()` and `knownTotal` never see `undefined`.
   */
  private applyServerResult(result: GetRowsResult, blockNum: number, blockSize: number): void {
    const hasFiniteTotal = Number.isFinite(result.totalNodeCount) && result.totalNodeCount >= 0;
    if (result.lastNode !== undefined && Number.isFinite(result.lastNode) && result.lastNode >= -1) {
      // Server declared the exact end
      this.totalNodeCount = result.lastNode + 1;
      this.totalNodeCountKnown = true;
      this.totalNodeCountInferred = false;
      this.infiniteScrollMode = false;
    } else if (hasFiniteTotal) {
      this.totalNodeCount = result.totalNodeCount;
      this.totalNodeCountKnown = true;
      this.totalNodeCountInferred = false;
      this.infiniteScrollMode = false;
    } else if (!this.totalNodeCountKnown && result.totalNodeCount === -1) {
      this.infiniteScrollMode = true;
    } else if (!this.totalNodeCountKnown) {
      this.totalNodeCount = 0;
      this.totalNodeCountInferred = false;
      this.infiniteScrollMode = false;
    }

    // A short unknown-total block provides an end bound; later short blocks can refine it.
    if (
      result.totalNodeCount === -1 &&
      result.rows.length < blockSize &&
      (!this.totalNodeCountKnown || this.totalNodeCountInferred)
    ) {
      const inferredTotal = blockNum * blockSize + result.rows.length;
      this.totalNodeCount = this.totalNodeCountKnown ? Math.min(this.totalNodeCount, inferredTotal) : inferredTotal;
      this.totalNodeCountKnown = true;
      this.totalNodeCountInferred = true;
      this.infiniteScrollMode = false;
    }
  }

  /**
   * Estimate the row count for infinite scroll mode.
   * Returns loaded rows + one extra block of placeholders to trigger next fetch.
   */
  private getInfiniteScrollEstimate(blockSize: number): number {
    let maxLoadedEnd = 0;
    for (const [block, rows] of this.loadedBlocks) {
      const end = block * blockSize + rows.length;
      if (end > maxLoadedEnd) maxLoadedEnd = end;
    }
    return maxLoadedEnd + blockSize;
  }

  /** Length `managedNodes` must have: the infinite-scroll estimate, else `totalNodeCount`. */
  private getNodeCount(blockSize: number): number {
    return this.infiniteScrollMode ? this.getInfiniteScrollEstimate(blockSize) : this.totalNodeCount;
  }

  /**
   * Check current viewport and load any missing blocks. Blocks whose last request
   * failed are skipped until their backoff elapses, unless they are owed a
   * scroll-stop retry; `armStopRetry` (the scroll-stop debounce) owes one to every
   * unloaded required block.
   */
  private loadRequiredBlocks(armStopRetry = false): void {
    if (!this.dataSource || this.pendingInitialSource || this.pendingModelChange) return;

    const { _virtualization } = this.grid;
    const blockSize = this.config.pageSize ?? 100;

    // Blocks the viewport covers in node space, expanded by loadThreshold in both
    // directions to prefetch blocks the user is about to scroll into.
    const threshold = Math.max(0, this.config.loadThreshold ?? 0);
    const requiredBlocks = this.getRequiredBlockNumbers(
      _virtualization.start,
      _virtualization.end,
      threshold,
      blockSize,
    );
    if (requiredBlocks.length === 0) return;

    const enrichment = this.getEnrichmentParams();
    const gridId = this.grid?.getAttribute?.('id') ?? undefined;
    const now = Date.now();
    this.armStopRetry(requiredBlocks, armStopRetry);

    // Load missing blocks
    for (const blockNum of requiredBlocks) {
      if (!this.needsFetch(blockNum, now)) continue;

      // Check concurrent request limit
      if (this.loadingBlocks.size >= (this.config.maxConcurrentRequests ?? 2)) {
        debugDiagnostic(DATASOURCE_THROTTLED, 'Concurrent request limit reached, deferring block load', gridId);
        break;
      }

      this.stopRetryBlocks.delete(blockNum);
      void this.fetchBlock(this.dataSource, blockNum, blockSize, enrichment, gridId).catch(() => undefined);
    }
  }

  /** Owe every unloaded block in `requiredBlocks` one scroll-stop retry (only when `arm`). */
  private armStopRetry(requiredBlocks: readonly number[], arm: boolean): void {
    if (!arm) return;
    for (const blockNum of requiredBlocks) if (!this.loadedBlocks.has(blockNum)) this.stopRetryBlocks.add(blockNum);
  }

  /** Whether `blockNum` is neither cached, in flight, nor backing off after a failure (unless owed a scroll-stop retry). */
  private needsFetch(blockNum: number, now: number): boolean {
    if (this.loadedBlocks.has(blockNum) || this.loadingBlocks.has(blockNum)) return false;
    const failed = this.failedBlocks.get(blockNum);
    return !failed || failed.retryAt <= now || this.stopRetryBlocks.has(blockNum);
  }

  /**
   * Start the request for `blockNum`, register its abort controller and loading
   * slot, and on settlement land the rows (or surface the error) and schedule the
   * render that shows them. Shared by `setDataSource()` (block 0, `initial`) and
   * `loadRequiredBlocks()`; the caller guarantees the block is neither loaded nor
   * in flight.
   */
  private fetchBlock(
    dataSource: ServerSideDataSource,
    blockNum: number,
    blockSize: number,
    enrichment: Partial<GetRowsParams>,
    gridId: string | undefined,
    initial = false,
    replacement?: { startNode: number; endNode: number; wasCached: boolean },
  ): Promise<void> {
    const existing = this.blockRequests.get(blockNum);
    if (existing) return existing;

    const requestContext = { replacement };
    this.blockRequestReplacements.set(blockNum, requestContext);
    this.loadingBlocks.add(blockNum);
    const controller = new AbortController();
    this.blockControllers.set(blockNum, controller);
    this.broadcast<DataSourceLoadingDetail>('datasource:loading', { loading: true });

    const request = loadBlock(dataSource, blockNum, blockSize, enrichment, controller.signal)
      .then((result) => {
        const activeReplacement = requestContext.replacement;
        // Drop results from a request that was superseded after the await
        // resolved (data source ignored the abort signal). Without this guard
        // a stale block would land in the cache after a sort/filter change.
        if (controller.signal.aborted) {
          this.releaseBlock(blockNum, controller);
          this.broadcastIdleIfSettled();
          return;
        }
        // Validate before caching: a cached non-array poisons every later
        // processRows() and marks the block loaded, so it is never refetched (#802).
        // Rejections keep the slot registered until `.catch`, so a discard in
        // between still aborts this request and its failure is dropped.
        if (!Array.isArray((result as Partial<GetRowsResult> | null | undefined)?.rows)) {
          throw new TypeError(`expected a result with a rows array, received ${describeMalformedResult(result)}`);
        }
        if (activeReplacement) this.assertReloadResult(result, blockNum, blockSize, activeReplacement.wasCached);
        this.releaseBlock(blockNum, controller);
        this.loadedBlocks.set(blockNum, result.rows);
        this.#loadedRoots = undefined;
        this.failedBlocks.delete(blockNum);
        this.stopRetryBlocks.delete(blockNum);
        // Capture pre-update length so we can detect whether processRows must
        // re-run to grow the managedNodes array (e.g. after onModelChange reset).
        const previousManagedLength = this.managedNodes.length;
        this.applyServerResult(result, blockNum, blockSize);

        // Update managed nodes in place for this block (avoids full processRows rebuild)
        const start = blockNum * blockSize;
        const updateEnd = Math.min(activeReplacement?.endNode ?? start + result.rows.length, this.managedNodes.length);
        for (let nodeIndex = start; nodeIndex < updateEnd; nodeIndex++) {
          const rowOffset = nodeIndex - start;
          this.managedNodes[nodeIndex] =
            rowOffset < result.rows.length ? result.rows[rowOffset] : createLoadingPlaceholder(nodeIndex);
        }

        // Broadcast data event with claimed flag
        const detail: DataSourceDataDetail = {
          rows: result.rows,
          totalNodeCount: result.totalNodeCount,
          startNode: start,
          endNode: start + result.rows.length,
          claimed: false,
          generation: this.#generation,
          ...(activeReplacement
            ? { replacement: { startNode: activeReplacement.startNode, endNode: activeReplacement.endNode } }
            : {}),
        };
        this.broadcast('datasource:data', detail);
        this.broadcastIdleIfSettled();

        // If managedNodes is not sized for the (possibly newly known) node count
        // — reset to 0 by onModelChange() / setDataSource() right before this
        // fetch, an infinite-scroll estimate that grows by a block, or a short
        // block that finalized a smaller total — we MUST run processRows to
        // resize the array. The in-place writes above cannot grow or shrink it.
        // Without this, sort/filter changes leave the grid permanently blank
        // and infinite scroll stalls after the second block.
        // A structural plugin (Tree, GroupingRows) that claimed the data derives
        // its own row model from `managedNodes`. The in-place element swap above
        // is invisible to that derived model — it still references the discarded
        // placeholder objects — so processRows MUST re-run for it to re-derive.
        // The same holds when `_rows` is not `managedNodes` itself: a later
        // processRows stage (local sort, local filter, MultiSort) produced it
        // from the previous contents (#520).
        // With variable row heights the loaded rows can differ in height from the
        // placeholders they replace; only the ROWS → forced-refresh path rebuilds
        // the position cache and spacer (refreshVirtualWindow(false) does neither).
        // The initial block always rebuilds: it skips the sync re-check below, so
        // its post-render viewport check is the only refill it triggers — a
        // scroll-started block that landed first must not demote it to the
        // virtual-refresh path and strand the slot it frees.
        const needsRowModelRebuild =
          initial ||
          previousManagedLength === 0 ||
          detail.claimed ||
          this.rows !== this.managedNodes ||
          this.managedNodes.length !== this.getNodeCount(blockSize) ||
          this.grid._virtualization?.variableHeights === true;

        if (needsRowModelRebuild) {
          // New identity so downstream processRows caches keyed on the input
          // reference (e.g. FilteringPlugin) see the loaded rows (#520).
          this.managedNodes = this.managedNodes.slice();
          // Scheduled render: re-check against its viewport in afterRender() —
          // checking now would read the PRE-render virtual window (empty when
          // this is block 0 of a fresh data source).
          this.pendingViewportCheck = true;
          this.requestRender();
        } else {
          // Re-render visible rows without force geometry recalculation.
          // requestVirtualRefresh() skips spacer height writes that cause oscillation
          // with the scheduler's afterRender microtask. Node count hasn't changed and
          // row heights are uniform — only cached data replaced placeholders — so
          // geometry is stable.
          this.requestVirtualRefresh();
        }

        // Re-check now in case the user scrolled while the block was in flight
        // (requestVirtualRefresh() is synchronous, so the window is current).
        // Not for the initial block of a fresh data source: nothing of it has
        // rendered yet, so the current window is empty or the previous dataset's
        // — the scheduled render's afterRender() check fills the viewport.
        if (!initial) this.loadRequiredBlocks();
      })
      .catch((error: unknown) => {
        const activeReplacement = requestContext.replacement;
        this.releaseBlock(blockNum, controller);
        // A superseded request may surface as either an AbortError or as a
        // user-thrown error after the data source detected the abort —
        // suppress diagnostics in both cases. Real failures still surface.
        if (controller.signal.aborted) {
          this.broadcastIdleIfSettled();
          return;
        }
        const err = error instanceof Error ? error : new Error(String(error));
        const failures = (this.failedBlocks.get(blockNum)?.failures ?? 0) + 1;
        const backoff = Math.min(FAILED_BLOCK_BACKOFF_MS * 2 ** (failures - 1), FAILED_BLOCK_MAX_BACKOFF_MS);
        this.failedBlocks.set(blockNum, { failures, retryAt: Date.now() + backoff });
        const message = activeReplacement
          ? `reloadBlocks() failed: ${err.message}`
          : `getRows() failed: ${err.message}`;
        errorDiagnostic(DATASOURCE_FETCH_ERROR, message, gridId);
        this.broadcast<DataSourceErrorDetail>('datasource:error', { error: err, blockIndex: blockNum });
        this.broadcastIdleIfSettled();
        // Scroll-stop retries still owed (this block's if it was in flight at the
        // stop, or one throttled behind it) can use the slot this failure freed.
        if (this.stopRetryBlocks.size > 0) this.loadRequiredBlocks();
        throw err;
      });
    this.blockRequests.set(blockNum, request);
    return request;
  }

  private assertReloadResult(result: GetRowsResult, blockNum: number, blockSize: number, wasCached: boolean): void {
    const startNode = blockNum * blockSize;
    const lastNode = result.lastNode;
    const hasLastNode = typeof lastNode === 'number' && Number.isFinite(lastNode) && lastNode >= -1;
    const hasFiniteTotal = Number.isFinite(result.totalNodeCount) && result.totalNodeCount >= 0;
    const hasShortUnknownEnd = result.totalNodeCount === -1 && !hasLastNode && result.rows.length < blockSize;
    const resultTotal = hasLastNode
      ? lastNode + 1
      : hasFiniteTotal
        ? result.totalNodeCount
        : hasShortUnknownEnd
          ? startNode + result.rows.length
          : undefined;
    const hasKnownTotal = this.totalNodeCountKnown && !this.infiniteScrollMode;
    if (wasCached && !hasKnownTotal) {
      throw new Error('reloadBlocks() cannot verify root offsets without a known totalNodeCount; call refresh()');
    }

    let validationTotal = resultTotal;
    if (hasKnownTotal) {
      validationTotal = this.totalNodeCount;
      if (resultTotal !== undefined && resultTotal !== this.totalNodeCount) {
        if (this.totalNodeCountInferred && hasShortUnknownEnd && !wasCached) {
          validationTotal = Math.min(this.totalNodeCount, resultTotal);
        } else {
          throw new Error(
            'reloadBlocks() received a changed totalNodeCount; call refresh() to reload the dataset safely',
          );
        }
      }
    }

    if (validationTotal === undefined) {
      if (result.rows.length !== blockSize) {
        throw new Error('reloadBlocks() received an incomplete block; call refresh() to reload the dataset safely');
      }
      return;
    }

    const expectedRows = Math.max(0, Math.min(blockSize, validationTotal - startNode));
    if (result.rows.length !== expectedRows) {
      throw new Error('reloadBlocks() received an incomplete block; call refresh() to reload the dataset safely');
    }

    if (!hasKnownTotal || validationTotal < this.totalNodeCount) {
      for (const [cachedBlock, cachedRows] of this.loadedBlocks) {
        if (
          cachedBlock !== blockNum &&
          cachedRows.length > 0 &&
          cachedBlock * blockSize + cachedRows.length > validationTotal
        ) {
          throw new Error(
            'reloadBlocks() would invalidate another cached block; call refresh() to reload the dataset safely',
          );
        }
      }
    }
  }

  // #endregion

  // #region Hooks

  /** @internal */
  override processRows(rows: readonly unknown[]): unknown[] {
    if (!this.dataSource) return [...rows];

    const blockSize = this.config.pageSize ?? 100;
    const nodeCount = this.getNodeCount(blockSize);

    // Grow array with stable placeholder objects (created once, reused across renders)
    while (this.managedNodes.length < nodeCount) {
      this.managedNodes.push(createLoadingPlaceholder(this.managedNodes.length));
    }
    // Shrink if total decreased
    this.managedNodes.length = nodeCount;

    // Replace placeholders with cached data (stable refs for unchanged entries).
    // Walk the loaded blocks, not every node: O(loaded rows) instead of
    // O(totalNodeCount) Map lookups per pass. A slot no loaded block covers is
    // already a placeholder — every `loadedBlocks.clear()` goes through
    // discardCache(), which also resets managedNodes.
    for (const [block, rows] of this.loadedBlocks) {
      const start = block * blockSize;
      const end = Math.min(nodeCount, start + rows.length);
      for (let i = start; i < end; i++) {
        this.managedNodes[i] = rows[i - start];
      }
    }

    // Local-mode sort: when sortMode === 'local' the plugin owns ordering of
    // the loaded rows itself (core sort ran on the input but we discarded it
    // by returning managedNodes). Apply the current core sort state on top of
    // managedNodes so the user sees in-place sorting without a refetch.
    // Note: any plugin sort that runs after us (priority > -10, e.g. multi-sort)
    // will further re-sort our output, which is the intended chain.
    const host = this.grid;
    if (this.sortMode === 'local' && host?._sortState) {
      const columns = (host._columns ?? []) as ColumnConfig[];
      // Honor user's gridConfig.sortHandler when provided — same resolution
      // as core's reapplyCoreSort/applySort. processRows is synchronous, so
      // async handlers cannot be awaited here: keep the current managedNodes
      // order for this pass and swallow any rejection so it doesn't surface
      // as an unhandled promise rejection. The next core sort cycle (or the
      // next block load) will re-invoke this path with up-to-date state.
      const handler = host.effectiveConfig?.sortHandler ?? builtInSort;
      const result = handler(this.managedNodes, host._sortState, columns);
      if (result && typeof (result as Promise<unknown[]>).then === 'function') {
        void (result as Promise<unknown[]>).catch(() => undefined);
        return this.managedNodes;
      }
      return result as unknown[];
    }

    return this.managedNodes;
  }

  /** @internal */
  override renderRow(row: unknown, rowEl: HTMLElement, rowIndex: number): boolean {
    if (!isLoadingPlaceholder(row) || this.config.placeholderRendering === 'columns') return false;
    renderLoadingPlaceholderRow(this.grid, rowEl, row, rowIndex);
    return true;
  }

  /** @internal */
  override afterRender(): void {
    if (!this.pendingViewportCheck) return;
    this.pendingViewportCheck = false;
    this.loadRequiredBlocks();
  }

  /** @internal */
  override onScroll(_event: ScrollEvent): void {
    if (!this.dataSource) return;
    this.stopRetryBlocks.clear();

    // Immediate check for blocks
    this.loadRequiredBlocks();

    // Debounce: when scrolling stops, do a final check with fresh viewport
    if (this.scrollDebounceTimer) {
      clearTimeout(this.scrollDebounceTimer);
    }
    this.scrollDebounceTimer = setTimeout(() => {
      this.scrollDebounceTimer = undefined;
      this.loadRequiredBlocks(true);
    }, SCROLL_DEBOUNCE_MS);
  }

  /** @internal */
  override handleQuery(query: PluginQuery): unknown {
    switch (query.type) {
      case 'datasource:is-active':
        return this.dataSource != null;

      case 'datasource:filter-mode':
        return this.dataSource ? this.filterMode : undefined;

      case 'datasource:sort-mode':
        return this.dataSource ? this.sortMode : undefined;

      case 'datasource:loaded-roots': {
        if (!this.dataSource) return undefined;
        if (!this.#loadedRoots) {
          const roots: unknown[] = (this.#loadedRoots = []);
          for (const rows of this.loadedBlocks.values()) {
            for (const row of rows) roots.push(row);
          }
        }
        return this.#loadedRoots;
      }

      case 'datasource:fetch-children': {
        const { context, signal } = query.context as FetchChildrenQuery;
        this.fetchChildren(context, signal);
        return undefined;
      }
    }
    return undefined;
  }
  // #endregion

  // #region Child Data Fetching

  /**
   * Fetch child rows via the datasource and broadcast the result.
   * `requesterSignal` (from `FetchChildrenQuery.signal`) aborts the request;
   * an aborted request broadcasts only `datasource:loading` `false`.
   */
  private fetchChildren(context: { source: string; [key: string]: unknown }, requesterSignal?: AbortSignal): void {
    if (!this.dataSource) return;
    if (requesterSignal?.aborted) return;

    const gridId = this.grid?.getAttribute?.('id') ?? undefined;

    if (!this.dataSource.getChildRows) {
      const message = `Plugin "${context.source}" requested child rows but getChildRows() is not implemented on the dataSource`;
      warnDiagnostic(DATASOURCE_NO_CHILD_HANDLER, message, gridId);
      // Settle the request: requesters hold a pending-load entry from the moment
      // they query, and only `datasource:children`/`error` releases it (#539).
      this.broadcast<DataSourceErrorDetail>('datasource:error', { error: new Error(message), context });
      return;
    }

    const enrichment = this.getEnrichmentParams();
    const controller = new AbortController();
    const abort = (): void => controller.abort();
    // Untrack on abort rather than on settlement — a getChildRows() that ignores
    // the signal may never settle, and its controller must not outlive cancellation.
    const release = (): void => {
      this.childControllers.delete(controller);
      requesterSignal?.removeEventListener('abort', abort);
      controller.signal.removeEventListener('abort', release);
    };
    controller.signal.addEventListener('abort', release, { once: true });
    requesterSignal?.addEventListener('abort', abort, { once: true });
    this.childControllers.add(controller);
    // Settle the request; `false` when it was aborted and its result must be dropped.
    const settle = (): boolean => {
      release();
      if (!controller.signal.aborted) return true;
      this.broadcast<DataSourceLoadingDetail>('datasource:loading', { loading: false, context });
      return false;
    };
    this.broadcast<DataSourceLoadingDetail>('datasource:loading', { loading: true, context });

    let request: Promise<GetChildRowsResult>;
    try {
      request = this.dataSource.getChildRows({
        context,
        sortModel: enrichment.sortModel,
        filterModel: enrichment.filterModel,
        signal: controller.signal,
      });
    } catch (error) {
      // A non-async getChildRows() can throw synchronously — route it through .catch below.
      request = Promise.reject(error);
    }

    request
      .then((result) => {
        if (!settle()) return;
        const detail: DataSourceChildrenDetail = {
          rows: result.rows,
          context,
          claimed: false,
        };
        this.broadcast('datasource:children', detail);
        this.broadcast<DataSourceLoadingDetail>('datasource:loading', { loading: false, context });
      })
      .catch((error: unknown) => {
        if (!settle()) return;
        const err = error instanceof Error ? error : new Error(String(error));
        errorDiagnostic(DATASOURCE_CHILD_FETCH_ERROR, `getChildRows() failed: ${err.message}`, gridId);
        this.broadcast<DataSourceErrorDetail>('datasource:error', { error: err, context });
        this.broadcast<DataSourceLoadingDetail>('datasource:loading', { loading: false, context });
      });
  }
  // #endregion

  // #region Public API

  /**
   * Set the data source for server-side loading.
   * @param dataSource - Data source implementing the getRows method (and optionally getChildRows)
   */
  setDataSource(dataSource: ServerSideDataSource): void {
    this.pendingInitialSource = null;
    this.discardCache(true);
    this.dataSource = dataSource;
    this.fetchInitialBlock(dataSource);
  }

  /**
   * Activate the data source declared in config (or `data-src`) during `attach()`,
   * but defer its block-0 request to a microtask. Plugins attach before the grid
   * restores `gridConfig.columnState` / a pre-connect `applyColumnState()` (both
   * land later in the same task), so fetching now would capture an empty filter
   * and sort model (#647). The source is active immediately, so
   * `datasource:is-active` / `filter-mode` / `sort-mode` answer during the restore.
   */
  private deferInitialFetch(dataSource: ServerSideDataSource): void {
    this.discardCache(true);
    this.dataSource = dataSource;
    this.pendingInitialSource = dataSource;
    const generation = this.#generation;
    queueMicrotask(() => {
      // Superseded by setDataSource(), refresh(), detach(), or another cache discard.
      if (generation !== this.#generation || this.pendingInitialSource !== dataSource) return;
      // State-restore notifications (e.g. MultiSort's batched sort-change) may
      // be queued after attach() schedules this fetch. Let those same-turn
      // notifications update the model before capturing the initial request.
      queueMicrotask(() => {
        if (generation !== this.#generation || this.pendingInitialSource !== dataSource) return;
        this.pendingInitialSource = null;
        this.fetchInitialBlock(dataSource);
      });
    });
  }

  /** Load block 0; its landing schedules the render whose afterRender() fills the rest of the viewport. */
  private fetchInitialBlock(dataSource: ServerSideDataSource): void {
    const blockSize = this.config.pageSize ?? 100;
    const gridId = this.grid?.getAttribute?.('id') ?? undefined;
    void this.fetchBlock(dataSource, 0, blockSize, this.getEnrichmentParams(), gridId, true).catch(() => undefined);
  }

  /**
   * Reload root data blocks without clearing the other cached blocks. Existing rows
   * remain visible until a replacement succeeds; a failed reload leaves them intact.
   * Block indices are zero-based in the root node space, not the rendered row space.
   * A changed total or partial block cannot be applied safely; use `refresh()` instead.
   * Reloads reject if a data-source change, query change, refresh, or detach supersedes them.
   *
   * @param blockIndices - Root block numbers to reload, using the configured `pageSize`
   * @returns Resolves when all requested blocks have settled successfully
   * @throws When a block fails, the total changes, the indices are invalid, the source is unsupported, or the reload is superseded
   * @since 3.12.0
   */
  async reloadBlocks(blockIndices: readonly number[]): Promise<void> {
    if (!this.dataSource) throw new Error('reloadBlocks() requires an active data source');
    if (isUrlDataSource(this.dataSource)) {
      throw new Error('reloadBlocks() is not supported by the cached data-src source; provide a dataSource instead');
    }

    const blockSize = this.config.pageSize ?? 100;
    const blocks = [...new Set(blockIndices)];
    for (const blockNum of blocks) {
      if (!Number.isInteger(blockNum) || blockNum < 0)
        throw new RangeError('blockIndices must be non-negative integers');
      if (!this.totalNodeCountKnown && !this.infiniteScrollMode && this.loadedBlocks.has(blockNum)) {
        throw new Error('reloadBlocks() cannot verify root offsets without a known totalNodeCount; call refresh()');
      }
      if (
        this.totalNodeCountKnown &&
        !this.infiniteScrollMode &&
        (this.totalNodeCount === 0 ? blockNum > 0 : blockNum * blockSize >= this.totalNodeCount)
      ) {
        throw new RangeError(`Block ${blockNum} is past totalNodeCount`);
      }
    }

    const dataSource = this.dataSource;
    const generation = this.#generation;
    const assertCurrent = (): void => {
      if (this.dataSource !== dataSource || this.#generation !== generation) {
        throw new Error('reloadBlocks() was superseded by a data-source or query change');
      }
    };
    const enrichment = this.getEnrichmentParams();
    const gridId = this.grid?.getAttribute?.('id') ?? undefined;
    const requests: Promise<void>[] = [];
    const maxConcurrentRequests = this.config.maxConcurrentRequests ?? 2;
    let rejectRequestedFailure!: (reason: unknown) => void;
    const requestFailure = new Promise<never>((_resolve, reject) => {
      rejectRequestedFailure = reject;
    });
    void requestFailure.catch(() => undefined);

    for (const blockNum of blocks) {
      assertCurrent();
      let request = this.blockRequests.get(blockNum);
      while (!request && this.loadingBlocks.size >= maxConcurrentRequests) {
        const activeRequests = [...this.blockRequests.values()];
        if (activeRequests.length === 0) break;
        const capacity = Promise.race(
          activeRequests.map((active) =>
            active.then(
              () => undefined,
              () => undefined,
            ),
          ),
        );
        await Promise.race([capacity, requestFailure]);
        assertCurrent();
        request = this.blockRequests.get(blockNum);
      }

      if (!request) {
        const startNode = blockNum * blockSize;
        request = this.fetchBlock(dataSource, blockNum, blockSize, enrichment, gridId, false, {
          startNode,
          endNode: startNode + blockSize,
          wasCached: this.loadedBlocks.has(blockNum),
        });
      } else {
        const startNode = blockNum * blockSize;
        const requestContext = this.blockRequestReplacements.get(blockNum);
        if (requestContext && !requestContext.replacement) {
          requestContext.replacement = {
            startNode,
            endNode: startNode + blockSize,
            wasCached: this.loadedBlocks.has(blockNum),
          };
        }
      }
      requests.push(request);
      void request.catch(rejectRequestedFailure);
    }

    await Promise.all(requests);
    assertCurrent();
  }

  /**
   * Refresh all data from the server.
   * Purges cache and refetches from block 0.
   */
  refresh(): void {
    if (this.dataSource) this.setDataSource(this.dataSource);
  }

  /**
   * Clear all cached data without refreshing. The known total is kept so the
   * grid keeps rendering placeholders; nothing is fetched until the next scroll.
   */
  purgeCache(): void {
    this.pendingInitialSource = null;
    this.discardCache(false);
  }

  /**
   * Get the total node count from the server.
   */
  getTotalNodeCount(): number {
    return this.totalNodeCount;
  }

  /**
   * Check if a specific node is loaded in the cache.
   * @param nodeIndex - Node index to check
   */
  isNodeLoaded(nodeIndex: number): boolean {
    const blockSize = this.config.pageSize ?? 100;
    const blockNum = getBlockNumber(nodeIndex, blockSize);
    return this.loadedBlocks.has(blockNum);
  }

  /**
   * Get the number of loaded cache blocks.
   */
  getLoadedBlockCount(): number {
    return this.loadedBlocks.size;
  }
  // #endregion
}
