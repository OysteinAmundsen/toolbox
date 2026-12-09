/**
 * VirtualizationManager — encapsulates all virtualization state and logic
 * that was previously inline in the DataGridElement class.
 *
 * Owns the VirtualState, position/height caches, and the core
 * refreshVirtualWindow algorithm. Takes the grid reference directly
 * (tightly coupled — this manager can never live outside the grid).
 */
import type { InternalGrid, VirtualState } from '../types';
import { RenderPhase } from './render-scheduler';
import {
  computeAverageExcludingPluginRows,
  computeScrollMapping,
  createIdentityScrollMapping,
  getRowIndexAtOffset,
  getTotalHeight,
  measureRenderedRowHeights,
  rebuildPositionCache,
  toVirtualScrollTop,
  updateRowHeight,
} from './virtualization';

/** Safety valve for `#scheduleGeometryVerification` against a layout that never settles. */
const MAX_GEOMETRY_VERIFY_PASSES = 3;

/** A rendered row's height: its box, or its tallest cell when a custom renderer overflows it. */
function measureRenderedRow(row: HTMLElement): number {
  let maxCellHeight = 0;
  for (const cell of row.querySelectorAll<HTMLElement>('.cell'))
    maxCellHeight = Math.max(maxCellHeight, cell.offsetHeight);
  return Math.max(row.getBoundingClientRect().height, maxCellHeight);
}

// #region VirtualizationManager

export class VirtualizationManager<T = any> {
  readonly #grid: InternalGrid<T>;

  // The full virtualization state — still a plain object so plugins can read
  // fields directly via `grid._virtualization` (they access the same reference).
  readonly state: VirtualState;

  #geometryVerifyHandle = 0;
  #geometryVerifyPasses = 0;

  constructor(grid: InternalGrid<T>, initialState?: Partial<VirtualState>) {
    this.#grid = grid;
    this.state = {
      enabled: true,
      rowHeight: 28,
      bypassThreshold: 24,
      start: 0,
      end: 0,
      container: null,
      viewportEl: null,
      totalHeightEl: null,
      positionCache: null,
      heightCache: {
        byKey: new Map<string, number>(),
        byRef: new WeakMap<object, number>(),
      },
      averageHeight: 28,
      measuredCount: 0,
      variableHeights: false,
      cachedViewportHeight: 0,
      cachedFauxHeight: 0,
      cachedScrollAreaHeight: 0,
      scrollAreaEl: null,
      scrollMapping: createIdentityScrollMapping(),
      ...initialState,
    };
  }

  // #region Cached Geometry

  /**
   * Live geometry read shared by the force-path spacer calculation and the post-render
   * verification, so a cache write and the check of that cache resolve element fallbacks
   * identically. `updateCachedGeometry()` deliberately does not use it — it must keep the
   * last known values rather than cache zeros when the elements are detached.
   */
  #readGeometry(): { fauxHeight: number; viewportHeight: number; scrollAreaHeight: number } {
    const s = this.state;
    const fauxScrollbar = s.container ?? this.#grid._hostElement;
    const viewportEl = s.viewportEl ?? fauxScrollbar;
    const fauxHeight = fauxScrollbar?.clientHeight ?? 0;
    return {
      fauxHeight,
      viewportHeight: viewportEl?.clientHeight ?? 0,
      scrollAreaHeight: s.scrollAreaEl ? s.scrollAreaEl.clientHeight : fauxHeight,
    };
  }

  /**
   * Update cached viewport and faux scrollbar geometry.
   * Called by ResizeObserver and on force-refresh to avoid forced layout reads during scroll.
   */
  updateCachedGeometry(): void {
    const s = this.state;
    const fauxScrollbar = s.container;
    const viewportEl = s.viewportEl ?? fauxScrollbar;
    if (viewportEl) {
      s.cachedViewportHeight = viewportEl.clientHeight;
    }
    if (fauxScrollbar) {
      s.cachedFauxHeight = fauxScrollbar.clientHeight;
    }
    const scrollAreaEl = s.scrollAreaEl;
    if (scrollAreaEl) {
      s.cachedScrollAreaHeight = scrollAreaEl.clientHeight;
    }
  }

  // #endregion

  // #region Spacer Height

  /**
   * Calculate total height for the faux scrollbar spacer element.
   * Used by both bypass and virtualized rendering paths to ensure consistent scroll behavior.
   *
   * @param totalRows - Total number of rows to calculate height for
   * @param forceRead - When true, reads fresh geometry from DOM (used after structural changes).
   *   When false, uses cached values from ResizeObserver to avoid forced synchronous layout.
   */
  calculateTotalSpacerHeight(totalRows: number, forceRead = false): number {
    const s = this.state;

    let fauxScrollHeight: number;
    let viewportHeight: number;
    let scrollAreaHeight: number;

    if (forceRead) {
      ({ fauxHeight: fauxScrollHeight, viewportHeight, scrollAreaHeight } = this.#readGeometry());

      s.cachedFauxHeight = fauxScrollHeight;
      s.cachedViewportHeight = viewportHeight;
      s.cachedScrollAreaHeight = scrollAreaHeight;
    } else {
      fauxScrollHeight = s.cachedFauxHeight;
      viewportHeight = s.cachedViewportHeight;
      scrollAreaHeight = s.cachedScrollAreaHeight || fauxScrollHeight;
    }

    const viewportHeightDiff = scrollAreaHeight - viewportHeight;
    const hScrollbarPadding = Math.max(0, fauxScrollHeight - scrollAreaHeight);

    let rowContentHeight: number;

    if (s.variableHeights && s.positionCache) {
      rowContentHeight = getTotalHeight(s.positionCache);
    } else {
      rowContentHeight = totalRows * s.rowHeight;
    }

    // Clamp the row-content portion to the browser's max element height. Above
    // this cap (Chromium ~33.5M px), a single element's rendered height is silently
    // truncated, so the tail of huge datasets becomes unreachable via the native
    // scrollbar / Ctrl+End. Storing the mapping here lets refreshVirtualWindow
    // (and the scroll listener / scrollToRow) translate between spacer-space
    // scrollTop and virtual row-content space.
    s.scrollMapping = computeScrollMapping(rowContentHeight, viewportHeight);

    return s.scrollMapping.spacerHeight + viewportHeightDiff + hScrollbarPadding;
  }

  // #endregion

  // #region Position Cache

  /**
   * Initialize or rebuild the position cache for variable row heights.
   * Called when rows change or variable heights mode is enabled.
   */
  initializePositionCache(): void {
    const s = this.state;
    if (!s.variableHeights) return;

    const grid = this.#grid;
    const rows = grid._rows;
    const estimatedHeight = s.rowHeight || 28;
    const getRowId = grid.effectiveConfig?.getRowId;
    const rowIdFn = getRowId ? (row: T) => getRowId(row) : undefined;

    s.positionCache = rebuildPositionCache(
      rows,
      s.heightCache,
      estimatedHeight,
      { rowId: rowIdFn },
      this.#assignedRowHeightResolver(),
    );

    const stats = computeAverageExcludingPluginRows(s.positionCache, rows, estimatedHeight, (row, index) =>
      grid._pluginManager?.getRowHeight(row, index),
    );
    s.measuredCount = stats.measuredCount;
    if (stats.measuredCount > 0) {
      s.averageHeight = stats.averageHeight;
    }
  }

  /**
   * Height a plugin or a consumer `rowHeight(row, index)` assigns to a row; `undefined`
   * leaves the row to DOM auto-measurement. Shared by the position-cache rebuild and
   * `measureRenderedRowHeights` so a DOM read never overrides an assigned height.
   */
  #assignedRowHeightResolver(): (row: T, index: number) => number | undefined {
    const grid = this.#grid;
    // `rowHeight` may be a number — a plugin with `getRowHeight()` enables variable heights
    // regardless of its form, so the callable form must be checked, not assumed.
    const userRowHeight = grid.effectiveConfig?.rowHeight;
    const rowHeightFn =
      typeof userRowHeight === 'function'
        ? (userRowHeight as (row: T, index: number) => number | undefined)
        : undefined;
    // A numeric `rowHeight` is a contract: never replaced by a measured height.
    const fixedHeight = typeof userRowHeight === 'number' && userRowHeight > 0 ? userRowHeight : undefined;
    return (row, index) => {
      const pluginHeight = grid._pluginManager?.getRowHeight(row, index);
      if (pluginHeight !== undefined) return pluginHeight;
      // A consumer `rowHeight(row, index)` never sees a loading placeholder (#508): it
      // keeps the estimate, matching the default height its DOM is rendered at.
      if (rowHeightFn && (row as { __loading?: unknown } | null)?.__loading !== true) {
        const height = rowHeightFn(row, index);
        if (height !== undefined && height > 0) return height;
      }
      return fixedHeight;
    };
  }

  /**
   * Invalidate a row's height in the position cache.
   * Call this when a plugin changes a row's height (e.g., expanding/collapsing a detail panel).
   * Updates the position cache incrementally O(1) + offset recalc O(k) without a full rebuild.
   *
   * @param rowIndex - Index of the row whose height changed
   * @param newHeight - Optional new height. If not provided, queries plugins for height.
   */
  invalidateRowHeight(rowIndex: number, newHeight?: number): void {
    const s = this.state;
    if (!s.variableHeights) return;
    if (!s.positionCache) return;

    const rows = this.#grid._rows;
    if (rowIndex < 0 || rowIndex >= rows.length) return;

    const row = rows[rowIndex];

    let height = newHeight;
    if (height === undefined) {
      height = this.#grid._pluginManager?.getRowHeight(row, rowIndex);
    }
    if (height === undefined) {
      height = s.rowHeight;
    }

    const currentEntry = s.positionCache[rowIndex];
    if (!currentEntry || Math.abs(currentEntry.height - height) < 1) {
      return;
    }

    updateRowHeight(s.positionCache, rowIndex, height);
    this.writeSpacerHeight(rows.length);
  }

  /** Size the faux-scrollbar spacer for `totalRows` (no-op before the DOM exists). */
  writeSpacerHeight(totalRows: number): void {
    const spacer = this.state.totalHeightEl;
    if (spacer) spacer.style.height = `${this.calculateTotalSpacerHeight(totalRows)}px`;
  }

  // #endregion

  // #region Row Measurement

  /**
   * Measure rendered row heights and update position cache.
   * Called after rows are rendered to capture actual DOM heights.
   * Only runs when variable heights mode is enabled.
   */
  measureRenderedRowHeights(start: number, end: number): void {
    const s = this.state;
    if (!s.variableHeights) return;
    if (!s.positionCache) return;

    const grid = this.#grid;
    const bodyEl = grid._bodyEl;
    if (!bodyEl) return;

    // Direct children only — a nested grid (e.g. in a detail panel) has its own local aria-rowindex values.
    const rowElements = bodyEl.querySelectorAll(':scope > .data-grid-row');
    const getRowId = grid.effectiveConfig?.getRowId;
    const rows = grid._rows;

    const result = measureRenderedRowHeights(
      {
        positionCache: s.positionCache,
        heightCache: s.heightCache,
        rows,
        defaultHeight: s.rowHeight,
        start,
        end,
        headerRowCount: grid.__cachedHeaderRowCount ?? 1,
        getPluginHeight: this.#assignedRowHeightResolver(),
        getRowId: getRowId ? (row: T) => getRowId(row) : undefined,
      },
      rowElements,
    );

    if (result.hasChanges) {
      s.measuredCount = result.measuredCount;
      s.averageHeight = result.averageHeight;
      this.writeSpacerHeight(rows.length);
    }
  }

  // #endregion

  // #region Core Virtual Window

  /**
   * Render every row without a virtual window (virtualization disabled).
   */
  #renderUnvirtualized(totalRows: number, skipAfterRender: boolean): boolean {
    const grid = this.#grid;
    grid._renderVisibleRows(0, totalRows);
    if (!skipAfterRender) grid._afterPluginRender();
    return true;
  }

  /**
   * Small-dataset bypass — render every row but keep the spacer, position cache
   * and ARIA counts in sync so a later growth past the threshold is seamless.
   */
  #renderBypassWindow(bodyEl: HTMLElement, totalRows: number, force: boolean, skipAfterRender: boolean): boolean {
    const s = this.state;
    const grid = this.#grid;
    // Bypass renders every row, so the window only ever changes on a force
    // refresh or a row-count change — claiming a change on every scroll frame
    // made callers re-run plugin onScrollRender() for nothing.
    const windowChanged = force || s.start !== 0 || s.end !== totalRows;
    s.start = 0;
    s.end = totalRows;
    grid._renderVisibleRows(0, totalRows, grid.__rowRenderEpoch);
    if (force) {
      if (s.variableHeights) this.initializePositionCache();
      // Both layout reads happen before either write, so the whole force path
      // costs a single reflow.
      let offset = s.container?.scrollTop ?? 0;
      if (s.totalHeightEl) {
        const spacerHeight = this.calculateTotalSpacerHeight(totalRows, true);
        s.totalHeightEl.style.height = `${spacerHeight}px`;
        // The browser clamps scrollTop to the resized spacer, but not until the
        // next layout — mirror that here rather than paying a second read.
        const maxScroll = spacerHeight - s.cachedFauxHeight;
        if (offset > maxScroll) offset = maxScroll > 0 ? maxScroll : 0;
      }
      // Re-apply the live scroll offset. Hard-coding translateY(0) desynced the
      // rows from the faux scrollbar, which keeps its scrollTop across a force
      // refresh — the tail rows became unreachable. Raw (un-mapped) scrollTop is
      // correct here and matches grid.ts's bypass scroll listener: a dataset small
      // enough to bypass is always far below MAX_ELEMENT_HEIGHT_PX, so the scroll
      // mapping is identity.
      bodyEl.style.transform = `translateY(${-offset}px)`;
    }
    grid._updateAriaCounts(totalRows);
    if (!skipAfterRender) grid._afterPluginRender();
    return windowChanged;
  }

  /**
   * Resolve the first row index of the visible window, applying zebra-stripe
   * parity, defensive clamping and any plugin-requested backwards extension.
   */
  #computeWindowStart(scrollTop: number, totalRows: number): number {
    const s = this.state;
    const positionCache = s.positionCache;

    let start: number;
    // Variable row heights: use binary search on position cache
    if (s.variableHeights && positionCache && positionCache.length > 0) {
      start = getRowIndexAtOffset(positionCache, scrollTop);
      if (start === -1) start = 0;
    } else {
      start = Math.floor(scrollTop / s.rowHeight);
    }

    // Round down to even number for zebra stripe parity
    start = start - (start % 2);
    if (start < 0) start = 0;
    // Defensive upper-clamp: with a capped scrollMapping the spacer's actual
    // scrollable extent can slightly exceed `spacerHeight - viewportHeight`
    // (e.g. horizontal-scrollbar padding, sub-pixel rounding), so a maxed-out
    // raw scrollTop could otherwise translate to a `start` past the end of the
    // dataset. Cap to the last possible row so `end` clamping (further below)
    // doesn't leave the renderer with `start > end`.
    if (totalRows > 0 && start > totalRows - 1) start = totalRows - 1;

    // Allow plugins to extend the start index backwards
    const pluginAdjustedStart = this.#grid._pluginManager?.adjustVirtualStart(start, scrollTop, s.rowHeight);
    if (pluginAdjustedStart !== undefined && pluginAdjustedStart < start) {
      start = pluginAdjustedStart - (pluginAdjustedStart % 2);
      if (start < 0) start = 0;
    }
    return start;
  }

  /**
   * Resolve the exclusive end index of the visible window (viewport + 3 rows overscan).
   */
  #computeWindowEnd(start: number, viewportHeight: number, totalRows: number): number {
    const s = this.state;
    const rowHeight = s.rowHeight;
    const positionCache = s.positionCache;

    let end: number;
    if (s.variableHeights && positionCache && positionCache.length > 0) {
      const targetHeight = viewportHeight + rowHeight * 3; // 3 rows overscan
      let accumulatedHeight = 0;
      end = start;

      while (end < totalRows && accumulatedHeight < targetHeight) {
        accumulatedHeight += positionCache[end].height;
        end++;
      }

      const minRows = Math.ceil(viewportHeight / rowHeight) + 3;
      if (end - start < minRows) {
        end = Math.min(start + minRows, totalRows);
      }
    } else {
      end = start + Math.ceil(viewportHeight / rowHeight) + 3;
    }

    return end > totalRows ? totalRows : end;
  }

  /**
   * Recalculate the spacer height in a microtask so DOM changes made by plugin
   * `afterRender` hooks (expanded detail rows, cards) are reflected.
   */
  #scheduleSpacerRecalc(totalRows: number): void {
    const s = this.state;
    queueMicrotask(() => {
      if (!s.totalHeightEl) return;
      const newTotalHeight = this.calculateTotalSpacerHeight(totalRows);
      if (s.cachedFauxHeight === 0 && s.cachedViewportHeight > 0) return;
      s.totalHeightEl.style.height = `${newTotalHeight}px`;
    });
  }

  /**
   * Re-read viewport geometry on the next frame and re-run virtualization if it
   * moved.
   *
   * A force refresh reads `viewportEl`/`scrollAreaEl` heights synchronously,
   * immediately after the scheduler re-rendered the header. Framework adapters
   * commit header renderers asynchronously (React portals, Angular embedded
   * views), so at that instant the header can be momentarily collapsed to its
   * CSS minimum — the spacer then gets `scrollAreaHeight - viewportHeight`
   * short and the tail rows become unreachable. The viewport ResizeObserver
   * cannot recover from this: the collapse and the restore happen within a
   * single frame, so the observed size never nets a change and the callback
   * never fires. A microtask (`#scheduleSpacerRecalc`) is also too early — it
   * still runs before the adapter's commit.
   */
  #scheduleGeometryVerification(): void {
    const s = this.state;
    if (this.#geometryVerifyHandle) return;
    this.#geometryVerifyHandle = requestAnimationFrame(() => {
      this.#geometryVerifyHandle = 0;
      const grid = this.#grid;
      // Teardown ends the burst: a reconnect must start from a full budget.
      if (!grid._schedulerIsConnected || !s.totalHeightEl) {
        this.#geometryVerifyPasses = 0;
        return;
      }

      const { fauxHeight, viewportHeight, scrollAreaHeight } = this.#readGeometry();
      if (
        viewportHeight === s.cachedViewportHeight &&
        scrollAreaHeight === s.cachedScrollAreaHeight &&
        fauxHeight === s.cachedFauxHeight
      ) {
        this.#geometryVerifyPasses = 0;
        return;
      }
      // Give up on an oscillating layout. Not re-requesting is what breaks the loop, so the
      // budget resets here — otherwise a later unrelated burst would skip a real correction.
      if (this.#geometryVerifyPasses >= MAX_GEOMETRY_VERIFY_PASSES) {
        this.#geometryVerifyPasses = 0;
        return;
      }
      this.#geometryVerifyPasses++;
      grid._requestSchedulerPhase(RenderPhase.VIRTUALIZATION);
    });
  }

  /** Sub-pixel `.rows` transform that puts row `start` where virtual `scrollTop` expects it. */
  #translateRows(bodyEl: HTMLElement, scrollTop: number, start: number): void {
    const s = this.state;
    const entry = s.variableHeights ? s.positionCache?.[start] : undefined;
    bodyEl.style.transform = `translateY(${-(scrollTop - (entry ? entry.offset : start * s.rowHeight))}px)`;
  }

  /**
   * Core virtualization routine. Chooses between bypass (small datasets), grouped window rendering,
   * or standard row window rendering.
   * @param force - Whether to force a full refresh (not just scroll update)
   * @param skipAfterRender - When true, skip calling afterRender (used by scheduler which calls it separately)
   * @returns Whether the visible row window changed (start/end differ from previous)
   */
  refreshVirtualWindow(force = false, skipAfterRender = false): boolean {
    const s = this.state;
    const grid = this.#grid;
    const bodyEl = grid._bodyEl;
    if (!bodyEl) return false;

    const totalRows = grid._rows.length;

    if (!s.enabled) return this.#renderUnvirtualized(totalRows, skipAfterRender);
    if (force) this.#scheduleGeometryVerification();
    if (totalRows <= s.bypassThreshold) return this.#renderBypassWindow(bodyEl, totalRows, force, skipAfterRender);

    // --- Normal virtualization path with faux scrollbar pattern ---
    const fauxScrollbar = s.container!;
    const viewportEl = s.viewportEl ?? fauxScrollbar;

    const viewportHeight = force
      ? (s.cachedViewportHeight = viewportEl.clientHeight)
      : s.cachedViewportHeight || (s.cachedViewportHeight = viewportEl.clientHeight);
    let rawScrollTop = fauxScrollbar.scrollTop;

    // On force refresh with variable heights, rebuild the position cache
    // to pick up any height changes from plugins (e.g., ResponsivePlugin
    // measuring actual card heights from DOM after first render).
    if (force && s.variableHeights) {
      this.initializePositionCache();
    }

    let spacerHeight: number | undefined;
    if (force) {
      s.cachedFauxHeight = fauxScrollbar.clientHeight;
      if (s.scrollAreaEl) s.cachedScrollAreaHeight = s.scrollAreaEl.clientHeight;
      if (s.cachedFauxHeight === 0 && viewportHeight > 0) {
        grid._requestSchedulerPhase(RenderPhase.VIRTUALIZATION);
        return false;
      }
      if (s.totalHeightEl) {
        spacerHeight = this.calculateTotalSpacerHeight(totalRows);
        // The browser clamps scrollTop after the spacer write; mirror it without a layout read.
        rawScrollTop = Math.min(rawScrollTop, Math.max(0, spacerHeight - s.cachedFauxHeight));
      }
    }

    // Use the mapping for the rebuilt position cache before choosing the window.
    const scrollTop = toVirtualScrollTop(rawScrollTop, s.scrollMapping);
    const start = this.#computeWindowStart(scrollTop, totalRows);
    const end = this.#computeWindowEnd(start, viewportHeight, totalRows);

    // Early-exit: visible window unchanged and not force
    if (!force && start === s.start && end === s.end) return false;

    s.start = start;
    s.end = end;

    // Read faux scrollbar height (cached on scroll path, fresh on force)
    const fauxScrollHeight = s.cachedFauxHeight || (s.cachedFauxHeight = fauxScrollbar.clientHeight);

    // Guard: stale DOM references
    if (fauxScrollHeight === 0 && viewportHeight > 0) {
      grid._requestSchedulerPhase(RenderPhase.VIRTUALIZATION);
      return false;
    }

    // Recalculate spacer height on force refresh
    if (spacerHeight !== undefined && s.totalHeightEl) s.totalHeightEl.style.height = `${spacerHeight}px`;

    this.#translateRows(bodyEl, scrollTop, start);

    grid._renderVisibleRows(start, end, grid.__rowRenderEpoch);

    // Measure rendered row heights on force refresh
    if (force && s.variableHeights) {
      const previousMapping = s.scrollMapping;
      this.measureRenderedRowHeights(start, end);
      if (s.scrollMapping !== previousMapping) {
        const measuredSpacerHeight = this.calculateTotalSpacerHeight(totalRows);
        const measuredRawScrollTop = Math.min(rawScrollTop, Math.max(0, measuredSpacerHeight - s.cachedFauxHeight));
        const measuredScrollTop = toVirtualScrollTop(measuredRawScrollTop, s.scrollMapping);
        const measuredStart = this.#computeWindowStart(measuredScrollTop, totalRows);
        const measuredEnd = this.#computeWindowEnd(measuredStart, viewportHeight, totalRows);
        this.#translateRows(bodyEl, measuredScrollTop, measuredStart);
        if (measuredStart !== start || measuredEnd !== end) {
          s.start = measuredStart;
          s.end = measuredEnd;
          grid._renderVisibleRows(measuredStart, measuredEnd, grid.__rowRenderEpoch);
        }
      }
    }

    grid._updateAriaCounts(totalRows);

    // Run plugin afterRender hooks on force refresh
    if (force && !skipAfterRender) {
      grid._afterPluginRender();
      this.#scheduleSpacerRecalc(totalRows);
    }

    return true;
  }

  // #endregion

  // #region Row Height Measurement

  /** Set when a plugin drives variable heights but the user gave no `rowHeight` function. */
  #needsRowHeightMeasurement = false;

  /** Last positive numeric `gridConfig.rowHeight` seen, so merges can detect a mode change. */
  #configuredRowHeight: number | null = null;

  /**
   * Last value the `--tbw-row-height` CSS variable resolved to.
   * Used by `measureRowHeight` to distinguish a real theme switch (resolved value changed)
   * from natural drift between CSS-resolved height and `state.rowHeight` after content growth
   * pushed the latter above the former. 0 means "never resolved" — first resolution seeds it.
   */
  #lastResolvedCssRowHeight = 0;

  #rowHeightObserver?: ResizeObserver;
  #rowHeightObserverSetup = false;
  #rowHeightObservedElement?: HTMLElement;

  #hasRowHeightPlugin(): boolean {
    return this.#grid._pluginManager?.hasRowHeightPlugin?.() ?? false;
  }

  /**
   * Configure variable row heights based on plugins and user config.
   *
   * Handles three scenarios:
   * 1. Variable heights needed (rowHeight function or plugin with getRowHeight) → enable + init cache
   * 2. Fixed numeric rowHeight → set directly
   * 3. No config → measure from DOM after first paint
   */
  configureVariableHeights(): void {
    const s = this.state;
    const userRowHeight = this.#grid.effectiveConfig?.rowHeight;
    const hasRowHeightPlugin = this.#hasRowHeightPlugin();
    const fixedHeight = typeof userRowHeight === 'number' && userRowHeight > 0 ? userRowHeight : null;

    if (typeof userRowHeight === 'function' || hasRowHeightPlugin) {
      // Re-run on every merge, not just the first: `rowHeight` can gain, change or lose its
      // numeric form long after a plugin turned variable heights on.
      if (!s.variableHeights || fixedHeight !== this.#configuredRowHeight) {
        s.variableHeights = true;
        s.rowHeight = fixedHeight ?? (s.rowHeight || 28);
        this.initializePositionCache();
        // A numeric `rowHeight` is a contract, not a hint — never measure over it.
        this.#needsRowHeightMeasurement = typeof userRowHeight !== 'function' && fixedHeight === null;
      }
    } else if (!hasRowHeightPlugin && typeof userRowHeight !== 'function' && s.variableHeights) {
      // Plugin was removed — revert to fixed heights
      s.variableHeights = false;
      s.positionCache = null;
      this.#needsRowHeightMeasurement = false;
    } else if (fixedHeight !== null) {
      s.rowHeight = fixedHeight;
      s.variableHeights = false;
    } else {
      // No config — measure from DOM after first paint.
      // The ResizeObserver below handles subsequent dynamic changes.
      requestAnimationFrame(() => this.#measureRowHeight());
    }

    this.#configuredRowHeight = fixedHeight;
  }

  /**
   * Measure actual row height from DOM.
   *
   * Called from `requestAnimationFrame` after first paint (when no explicit rowHeight was
   * configured) and from a ResizeObserver on the first row (which catches dynamic CSS loading,
   * lazy images, font loading, etc.).
   */
  #measureRowHeight(): void {
    const grid = this.#grid;
    const s = this.state;

    // Skip if a plugin is managing variable row heights (e.g., ResponsivePlugin
    // with groups). The plugin handles height via getRowHeight() and we must
    // not override the base row height — that would cause oscillation loops.
    if (this.#hasRowHeightPlugin()) return;

    // Skip if the user provided an explicit numeric `gridConfig.rowHeight`.
    // The user has expressed intent ("rows are this tall") and the grid must
    // honor it absolutely — overriding via DOM measurement turns the user's
    // value into a no-op hint and creates the following nasty failure mode:
    // when content rows render at one height and placeholder/loading rows at
    // another (e.g. server-side plugin while a block is in flight), the
    // ResizeObserver alternates between the two heights, the measure logic
    // ratchets `state.rowHeight` to whichever is observed first, and the
    // virtualization window mis-fits the viewport — visible as either flicker
    // during scroll or a permanent gap before the pinned footer where the
    // bottom of the body should be filled.
    //
    // Users who want measurement-driven sizing should either omit `rowHeight`
    // (default branch below) or pass a function — both opt into the dynamic
    // path. A numeric value is a contract; respect it.
    const userRowHeight = grid.effectiveConfig?.rowHeight;
    if (typeof userRowHeight === 'number' && userRowHeight > 0) return;

    const bodyEl = grid._bodyEl;
    if (!bodyEl?.querySelector('.data-grid-row')) return;

    // Resolve the --tbw-row-height CSS variable to detect theme changes.
    // When a theme is swapped, the computed value changes (e.g., 52px → 28px).
    // Compared against the previously-resolved CSS value (NOT against the
    // current `state.rowHeight`) so that natural drift between CSS-resolved
    // height and a content-grown rowHeight doesn't masquerade as a theme
    // switch on every observation.
    const cssRowHeight = this.#resolveCssRowHeight();

    // Sample every currently-rendered body row and take the MEDIAN height.
    //
    // The old "trust the first row" approach made `state.rowHeight` hostage to
    // whatever the first row happened to look like at the moment the
    // ResizeObserver fired. That broke as soon as a single row deviated:
    //   - Editing the first row inflates it (framework form-field chrome)
    //     for as long as the editor is open. Single-row measurement ratchets
    //     `rowHeight` up to the inflated value, shrinks the virtual window
    //     to half its rows, and never recovers because the ratchet doesn't
    //     shrink.
    //   - A custom renderer in row[0] (taller chip, wrapping text, image)
    //     similarly poisons the global height for every other row.
    //
    // Median is robust to ~half of samples being outliers and degrades
    // gracefully when only one row is rendered (returns that row).
    //
    // Rows with an explicit per-row `--tbw-row-height` override are excluded
    // from the sample — they're intentional one-off heights (e.g. expanded
    // master-detail rows) and would skew the global default.
    const sampledHeights: number[] = [];
    for (const row of bodyEl.querySelectorAll<HTMLElement>('.data-grid-row')) {
      if (row.style.getPropertyValue('--tbw-row-height')) continue;
      const h = measureRenderedRow(row);
      if (h > 0) sampledHeights.push(h);
    }
    if (sampledHeights.length === 0) return;
    sampledHeights.sort((a, b) => a - b);
    const mid = sampledHeights.length >> 1;
    const measuredHeight =
      sampledHeights.length % 2 === 1 ? sampledHeights[mid] : (sampledHeights[mid - 1] + sampledHeights[mid]) / 2;

    const currentHeight = s.rowHeight;
    const lastCss = this.#lastResolvedCssRowHeight;
    const cssChanged = cssRowHeight > 0 && lastCss > 0 && Math.abs(cssRowHeight - lastCss) > 1;
    const cssFirstResolved = cssRowHeight > 0 && lastCss === 0;
    const contentGrew = measuredHeight > 0 && measuredHeight - currentHeight > 1;

    if (cssRowHeight > 0) {
      this.#lastResolvedCssRowHeight = cssRowHeight;
    }

    if (cssChanged || cssFirstResolved || contentGrew) {
      // For real CSS changes (theme switch) and first resolution, take the
      // larger of CSS and measured so rows are never undersized. For content
      // growth (only direction we ratchet automatically), use the measurement.
      const next = cssChanged || cssFirstResolved ? Math.max(cssRowHeight, measuredHeight) : measuredHeight;
      if (Math.abs(next - currentHeight) > 1) {
        s.rowHeight = next;
        grid._requestSchedulerPhase(RenderPhase.VIRTUALIZATION);
      }
    }
  }

  /**
   * Resolve the --tbw-row-height CSS variable to a pixel value.
   * Reads from an existing row cell (which uses min-height: var(--tbw-row-height))
   * to avoid creating/removing temporary DOM elements.
   * Returns 0 if no row is available or the variable is unset.
   */
  #resolveCssRowHeight(): number {
    const host = this.#grid._hostElement;
    if (!host) return 0;
    const raw = getComputedStyle(host).getPropertyValue('--tbw-row-height').trim();
    if (!raw) return 0;
    // Pure pixel value — fast path, no DOM measurement needed
    if (raw.endsWith('px')) return parseFloat(raw) || 0;
    // Relative units (em, rem, etc.) — resolve from an existing cell's computed min-height.
    // Cells bind to --tbw-row-height via CSS, so their resolved min-height gives the pixel value.
    const cell = this.#grid._bodyEl?.querySelector(
      '.data-grid-row:not([style*="--tbw-row-height"]) > .cell',
    ) as HTMLElement | null;
    if (!cell) return 0;
    const minHeight = parseFloat(getComputedStyle(cell).minHeight);
    return minHeight > 0 ? minHeight : 0;
  }

  /**
   * Post-render hook for row-height bookkeeping. Installs the first-row observer once the rows
   * exist in the DOM, then performs the one-shot base-height measurement that
   * `configureVariableHeights` defers when a plugin drives heights but no `rowHeight` function
   * was supplied.
   *
   * The measurement latch is only spent once rows are actually renderable. Nothing re-arms it —
   * `configureVariableHeights` sets it inside `if (!s.variableHeights)`, and the ResizeObserver
   * path bails on `#hasRowHeightPlugin()` — so burning it on an empty body (async data lands on a
   * later render) would leave `state.rowHeight` at its 28px default forever.
   */
  afterRenderRowHeights(): void {
    if (this.state.enabled) this.#setupRowHeightObserver();
    if (!this.#needsRowHeightMeasurement) return;
    if (!this.#grid._bodyEl?.querySelector('.data-grid-row')) return;
    this.#needsRowHeightMeasurement = false;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        // No usable height two frames later (rows gone again, or a zero-height/hidden layout) —
        // re-arm rather than lose the one-shot.
        if (!this.#measureRowHeightForPlugins()) this.#needsRowHeightMeasurement = true;
      });
    });
  }

  /**
   * Like `#measureRowHeight`, but rebuilds the position cache afterwards — the cache may have been
   * built with the wrong estimated height even if `rowHeight` was later corrected.
   *
   * @returns Whether a usable height was measured — `false` when no row is rendered or the
   * rendered row measures 0px.
   */
  #measureRowHeightForPlugins(): boolean {
    // Same contract as `#measureRowHeight`: a numeric `rowHeight` is never measured over.
    if (this.#configuredRowHeight !== null) return true;

    const firstRow = this.#grid._bodyEl?.querySelector<HTMLElement>('.data-grid-row');
    if (!firstRow) return false;

    const measuredHeight = measureRenderedRow(firstRow);
    if (measuredHeight <= 0) return false;

    const s = this.state;
    if (Math.abs(measuredHeight - s.rowHeight) > 1) {
      s.rowHeight = measuredHeight;
    }
    this.initializePositionCache();
    this.writeSpacerHeight(this.#grid._rows.length);
    return true;
  }

  /**
   * Observe the first row for height changes (dynamic CSS, lazy images, font loading,
   * column virtualization). Self-guarding: only installs once per connected lifecycle.
   */
  #setupRowHeightObserver(): void {
    const firstRow = this.#grid._bodyEl?.querySelector('.data-grid-row') as HTMLElement | null;
    if (!firstRow) {
      this.disposeRowHeightObserver();
      return;
    }

    if (
      this.#rowHeightObserverSetup &&
      this.#rowHeightObservedElement === firstRow &&
      firstRow.isConnected
    ) {
      return;
    }

    this.#rowHeightObserver?.disconnect();

    // Observe the row element itself, not individual cells — that catches every height change
    // at once. ResizeObserver fires on initial observation, so no separate measure call.
    this.#rowHeightObservedElement = firstRow;
    this.#rowHeightObserverSetup = true;
    this.#rowHeightObserver = new ResizeObserver(() => this.#measureRowHeight());
    this.#rowHeightObserver.observe(firstRow);
  }

  /** Tear down row-height observation and measurement state on disconnect. */
  disposeRowHeightObserver(): void {
    this.#rowHeightObserver?.disconnect();
    this.#rowHeightObserver = undefined;
    this.#rowHeightObserverSetup = false;
    this.#rowHeightObservedElement = undefined;
    this.#lastResolvedCssRowHeight = 0;
  }

  // #endregion
}

// #endregion
