/**
 * Sticky Rows Plugin (Class-based)
 *
 * Pins selected data rows below the header as the user scrolls past them.
 * See `types.ts` for configuration.
 *
 * @module Plugins/Sticky Rows
 */

import { GridClasses } from '../../core/constants';
import { clearRowForRebuild } from '../../core/internal/row-teardown';
import type { RowPosition } from '../../core/internal/virtualization';
import { BaseGridPlugin, type GridElement } from '../../core/plugin/base-plugin';
import type { ScrollEvent } from '../../core/plugin/types';
import type { ColumnConfig } from '../../core/types';
import {
  getResponsiveStyleMarkerState,
  syncResponsiveStyleMarkers,
  type ResponsiveStyleMarkerState,
} from '../shared/responsive-style-markers';
import styles from './sticky-rows.css?inline';
import type { StickyPredicate, StickyRowsConfig } from './types';

/** Internal shape of the virtualization state we read from the grid. */
interface VirtualStateLike {
  start?: number;
  end?: number;
  rowHeight?: number;
  positionCache?: RowPosition[] | null;
  /** The faux-scroll element — the source of truth for the live scroll
   *  position (per-pixel, unlike `start` which only updates when the
   *  rendered window shifts). */
  container?: HTMLElement | null;
}

/** A stuck row's element with the row and columns it shows, to tell when it is out of date. */
interface StickyClone {
  el: HTMLElement;
  row: unknown;
  columns: readonly ColumnConfig[];
}

/** The rows named by `cell-change` and by Editing's commit/revert bus events. */
interface ChangedRowDetail {
  row?: unknown;
  /** A `Map` by row ID for a bulk revert. */
  rows?: { values(): Iterable<unknown> };
  rowIndex?: number;
}

/** Elements that are tab stops by default. */
const NATIVE_TAB_STOPS =
  'a[href],area[href],button,input,select,textarea,summary,iframe,audio[controls],video[controls],[contenteditable]';

/** Classes other plugins put on every body cell of a column. */
const COLUMN_CLASSES = [GridClasses.STICKY_LEFT, GridClasses.STICKY_RIGHT, 'group-end'];

function sameResponsiveStyleMarkerState(
  left: ResponsiveStyleMarkerState | undefined,
  right: ResponsiveStyleMarkerState,
): boolean {
  return (
    left !== undefined &&
    left.cardMode === right.cardMode &&
    left.hideHeader === right.hideHeader &&
    left.animate === right.animate &&
    left.transitioning === right.transitioning &&
    left.columnFade === right.columnFade
  );
}

/**
 * Sticky Rows plugin for `<tbw-grid>`.
 *
 * Marks specific rows as "sticky" so they pin below the grid header when their
 * natural scroll position would take them off-screen. Behavior when multiple
 * sticky rows would be stuck simultaneously is controlled by `mode`:
 *
 * - `'push'` (default) — only one stuck at a time; the next sticky row pushes
 *   the previous one out of view (iOS section-header behavior).
 * - `'stack'` — sticky rows stack below the header up to `maxStacked`.
 *
 * The plugin renders **clones** of the real rows; the originals continue to
 * exist in the data flow. Clones inherit the row's grid-template alignment so
 * they line up perfectly with the column boundaries below.
 *
 * @example
 * ```ts
 * import '@toolbox-web/grid/features/sticky-rows';
 *
 * grid.gridConfig = {
 *   features: { stickyRows: { isSticky: 'isSection', mode: 'stack' } },
 * };
 * ```
 *
 * @see {@link StickyRowsConfig} for all configuration options.
 *
 * @internal Extends BaseGridPlugin.
 * @since 2.7.0
 */
export class StickyRowsPlugin extends BaseGridPlugin<StickyRowsConfig> {
  /** @internal */
  readonly name = 'stickyRows';
  /** @internal */
  override readonly styles = styles;

  /** @internal */
  protected override get defaultConfig(): Partial<StickyRowsConfig> {
    return {
      mode: 'push',
      maxStacked: Infinity,
    };
  }

  // #region Internal State
  /** Container element that holds the stuck-row clones. */
  private container: HTMLElement | null = null;

  /** Indices in `grid.rows` whose rows are sticky, sorted ascending. */
  private stickyIndices: number[] = [];

  /** Clones keyed by row index. Survives the row leaving the virtualization
   *  window so we can keep showing it while stuck. Check {@link isCurrent}
   *  before showing an entry. */
  private cloneCache: Map<number, StickyClone> = new Map();

  /** Rows mutated in place since their clone was made. */
  private changedRows = new WeakSet<object>();

  /** Elements made by {@link renderStandIn} that still own framework views.
   *  `flushed` once their asynchronous cell content has been written. */
  private standIns: Map<HTMLElement, { index: number; flushed: boolean }> = new Map();

  /** Currently displayed indices (in DOM order). Used to skip work when the
   *  set hasn't changed between scroll ticks. */
  private displayedIndices: number[] = [];

  /** Last applied push-mode translation, to skip writes on no-op ticks. */
  private lastPushOffset = 0;

  /** Responsive state already applied to the displayed clones. */
  private lastResponsiveMarkerState?: ResponsiveStyleMarkerState;

  /** True while a deferred "settle" style pass is already queued. Coalesces
   *  multiple scroll ticks into a single re-capture. See
   *  {@link maybeScheduleSettlePass}. */
  private settlePassScheduled = false;
  // #endregion

  // #region Lifecycle
  /** @internal */
  override attach(grid: GridElement): void {
    super.attach(grid);
    const markChanged = (detail: ChangedRowDetail) => {
      const rows = detail.rows?.values() ?? [detail.row ?? this.rows[detail.rowIndex ?? -1]];
      for (const row of rows) if (row) this.changedRows.add(row as object);
    };
    this.on('cell-edit-committed', markChanged);
    this.on('cell-edit-reverted', markChanged);
    this.gridElement?.addEventListener(
      'cell-change',
      (event) => {
        if (this.isOwnTarget(event)) markChanged((event as CustomEvent<ChangedRowDetail>).detail);
      },
      { signal: this.disconnectSignal },
    );
  }

  /** @internal */
  override detach(): void {
    this.container?.remove();
    this.container = null;
    this.releaseHiddenStandIns();
    this.cloneCache.clear();
    this.stickyIndices = [];
    this.displayedIndices = [];
    this.lastPushOffset = 0;
    this.lastResponsiveMarkerState = undefined;
    this.settlePassScheduled = false;
  }
  // #endregion

  // #region Hooks

  /** @internal Recompute the sticky-index list and refresh display. */
  override afterRender(): void {
    // A style pass is now running — possibly the deferred settle pass we
    // requested. Clear the flag so a later scroll tick can queue a fresh one.
    this.settlePassScheduled = false;
    this.recomputeStickyIndices();
    this.ensureContainer();
    // Pre-cache clones for any sticky row currently in the rendered window
    // BEFORE it scrolls out — otherwise findRenderedRow() returns null at
    // display time and we'd have to render the row a second time.
    const replaced = this.primeCloneCache();
    this.freezeStandIns();
    // The live DOM is settled here, so the clones that are CURRENTLY displayed
    // are swapped for the fresh captures even when the displayed *set* is
    // unchanged. Symptom it fixes: scroll down past the sticky row, then up a
    // few px → a non-sticky row's content is pinned until you scroll all the
    // way to the absolute top.
    this.refreshDisplay(undefined, true);
    // Framework cells of a changed row still hold the old content at this point
    // (see `maybeScheduleSettlePass`): capture them again once they are flushed.
    // The next pass finds every clone current, so this does not repeat.
    if (replaced && this.grid.__frameworkAdapter) this.maybeScheduleSettlePass();
    if (this.standIns.size > 0) this.requestSettlePass();
  }

  /** @internal Re-render clones after a scroll-driven row pool refresh. */
  override onScrollRender(): void {
    // Pre-cache clones for any sticky row currently in the rendered window so
    // we have one ready when it scrolls past. Do NOT re-capture the DISPLAYED
    // clones synchronously here. WHY: when a sticky row is recycled back into
    // the window on scroll-up, the grid sets its cell `data-row` synchronously
    // but async framework adapters (React/Vue) flush the cell content a
    // microtask LATER — so a synchronous re-capture would paint the PREVIOUS
    // row's content for one frame before the deferred settle pass corrects it
    // (visible flash on the sticky row at the scroll boundary). Re-capturing
    // displayed clones is therefore deferred entirely to the settle pass
    // (`afterRender` → `refreshDisplay`), which runs after the
    // microtask flush. A settle pass is always scheduled below whenever a
    // sticky row is in the window — exactly the case this method could refresh
    // — so no displayed-clone update is lost, only delayed one frame.
    this.primeCloneCache();
    this.refreshDisplay();
    this.maybeScheduleSettlePass();
  }

  /** @internal Update which clones show / how they're positioned. */
  override onScroll(event: ScrollEvent): void {
    this.refreshDisplay(event.scrollTop);
  }

  /**
   * @internal Report how much of the rows viewport the clone overlay covers so
   * keyboard navigation can scroll a focused row clear of it (WCAG 2.2 SC
   * 2.4.11 Focus Not Obscured). The container is `position: absolute; top: 0`
   * over `.rows-viewport`, so a row scrolled to the exact top would otherwise
   * land underneath it.
   */
  override getVerticalScrollOffsets(
    focusedRowIndex?: number,
  ): { top: number; bottom: number; skipScroll?: boolean } | undefined {
    if (!this.container || this.displayedIndices.length === 0) return undefined;
    // The row IS one of the stuck clones — it is already pinned in view, and
    // scrolling to it would only push the row it is stuck above out of reach.
    if (focusedRowIndex != null && this.displayedIndices.includes(focusedRowIndex)) {
      return { top: 0, bottom: 0, skipScroll: true };
    }
    return { top: this.container.offsetHeight, bottom: 0 };
  }

  /**
   * Queue a single deferred style pass that re-captures sticky clones once
   * async framework cell content has settled.
   *
   * WHY: framework adapters (React/Vue) flush custom cell content on a
   * microtask (`PortalManager` batches via `queueMicrotask` + `flushSync`)
   * AFTER this synchronous scroll hook. When a sticky row is recycled back
   * into the rendered window on scroll-up, the grid sets the cell
   * `data-row` attribute synchronously but the cell's rendered content still
   * shows the PREVIOUS row. A clone captured during the hook therefore holds
   * stale content, and because clones are cached by index it stays wrong
   * forever (symptom: scrolling down, back up, then down again pins a
   * different row than the first time). Re-running `afterRender` on the next
   * style pass — after the microtask flush — re-captures the now-settled
   * clone. Only schedule when a sticky row is actually in the rendered window
   * (the only case where a stale capture could have happened) to avoid
   * needless style passes during ordinary scrolling.
   */
  private maybeScheduleSettlePass(): void {
    if (this.settlePassScheduled) return;
    if (!this.stickyIndices.some((idx) => this.findRenderedRow(idx) != null)) return;
    this.requestSettlePass();
  }

  private requestSettlePass(): void {
    if (this.settlePassScheduled) return;
    this.settlePassScheduled = true;
    this.requestAfterRender();
  }

  // #endregion

  // #region Private — predicate + indices

  private resolvePredicate(): StickyPredicate {
    const cfg = this.config.isSticky;
    if (typeof cfg === 'function') return cfg;
    if (typeof cfg === 'string') {
      const field = cfg;
      return (row) => {
        if (row == null || typeof row !== 'object') return false;
        return Boolean((row as Record<string, unknown>)[field]);
      };
    }
    return () => false;
  }

  private recomputeStickyIndices(): void {
    const rows = this.rows;
    const predicate = this.resolvePredicate();
    const next: number[] = [];
    for (let i = 0; i < rows.length; i++) {
      if (predicate(rows[i], i)) next.push(i);
    }
    // Keep only clones that still belong to the row at their index: a sort, a
    // filter or new data can put another row there (#797).
    const kept: Map<number, StickyClone> = new Map();
    for (const idx of next) {
      const clone = this.cloneCache.get(idx);
      if (clone && clone.row === rows[idx]) kept.set(idx, clone);
    }
    this.cloneCache = kept;
    this.stickyIndices = next;
  }

  // #endregion

  // #region Private — DOM container

  private ensureContainer(): void {
    const grid = this.gridElement;
    if (!grid) return;

    // Container is an OVERLAY positioned at the top of the rows-viewport
    // (not a flex child of rows-body). Why: a flow-positioned container
    // takes vertical space, which pushes the rows-viewport down by the
    // sticky height. The rows are positioned in scroll coordinates that
    // are agnostic of that shift, so live-row geometry ends up partially
    // overlapping the sticky container — producing duplicate visible rows
    // during the push transition (#279 follow-up). Overlaying on top of
    // the row pool, with `overflow: clip` on rows-viewport hiding the
    // live row underneath, eliminates the overlap entirely.
    const rowsViewport = grid.querySelector('.rows-viewport');
    if (!rowsViewport) {
      // Grid hasn't built its DOM yet; bail and try again on next afterRender.
      this.container = null;
      return;
    }

    if (this.container && rowsViewport.contains(this.container)) return;

    // Container was either never created or got wiped out. Re-create.
    this.container = document.createElement('div');
    this.container.className = 'tbw-sticky-rows';
    this.container.setAttribute('role', 'presentation');
    this.container.dataset['mode'] = this.config.mode ?? 'push';
    if (this.config.className) this.container.classList.add(this.config.className);

    // Insert as the FIRST child of rows-viewport so it overlays on top of
    // the row pool. Z-index in CSS keeps it above `.rows`.
    rowsViewport.insertBefore(this.container, rowsViewport.firstChild);
  }

  // #endregion

  // #region Private — offsets + which-to-display

  /** Pixel offset of the top of `index` from the start of the scroll area. */
  private offsetOf(index: number): number {
    const v = this.getVirtualState();
    const cache = v?.positionCache;
    if (cache && cache[index]) return cache[index].offset;
    const h = v?.rowHeight ?? 28;
    return index * h;
  }

  /** Estimated height of `index` (used for push-mode displacement). */
  private heightOf(index: number): number {
    const v = this.getVirtualState();
    const cache = v?.positionCache;
    if (cache && cache[index]) return cache[index].height;
    return v?.rowHeight ?? 28;
  }

  private getVirtualState(): VirtualStateLike | undefined {
    return this.grid?._virtualization;
  }

  private getCurrentScrollTop(): number {
    const v = this.getVirtualState();
    // PRIMARY source: the live `scrollTop` of the faux-scroll element. This
    // updates per-pixel as the user drags, unlike `_virtualization.start`
    // which only ticks over when the rendered window shifts (every
    // `rowHeight` px). Reading the stale start-derived value caused
    // `afterRender` to clobber the correct displayed-set that `onScroll`
    // had just computed (#279 follow-up).
    const liveScrollTop = v?.container?.scrollTop;
    if (typeof liveScrollTop === 'number') return liveScrollTop;
    // Fallbacks (unit tests / pre-mount): derive from window-start.
    if (
      typeof v?.start === 'number' &&
      typeof v?.rowHeight === 'number' &&
      (!v.positionCache || !v.positionCache.length)
    ) {
      return v.start * v.rowHeight;
    }
    if (v?.positionCache && typeof v.start === 'number' && v.positionCache[v.start]) {
      return v.positionCache[v.start].offset;
    }
    return 0;
  }

  /**
   * Compute the displayed sticky indices and any upward push offset, given
   * the current scroll offset.
   *
   * - `'push'` mode: a row qualifies once its top has scrolled past the
   *   viewport top (strict `<`); only the highest qualifying index is
   *   shown. As the next sticky approaches from below, the stuck clone
   *   slides upward by `heightOfStuck - distance` (iOS section-header
   *   behavior).
   * - `'stack'` mode: each subsequent sticky qualifies once its top
   *   reaches the bottom of the existing stack (`offsetOf(idx) < scrollTop
   *   + cumulativeHeightOfStuck`), so `— B —` latches when it meets
   *   `— A —`'s bottom — not after `— A —` covers it. When the stack is
   *   at `maxStacked` and the **live** next sticky row's top crosses the
   *   bottom of the stack (`distance <= 0`), the entire stack translates
   *   upward by `-distance`. Live rows above the stack (including the
   *   incoming sticky) scroll up naturally beneath the overlay; rows-
   *   viewport's `overflow: clip` hides anything above the top edge. When
   *   the oldest is fully off (pushOffset ≥ heightOf(oldest)), the next
   *   tick qualifies the new sticky and we slice to `last max` with
   *   transform reset — at that exact pixel the live new sticky is sitting
   *   precisely behind its slot in the new stack, producing a seamless
   *   swap with no duplicate row visible.
   *
   * Strict `<` keeps the qualification edge symmetric with push mode and
   * avoids briefly rendering both a clone and the live row at the swap
   * pixel.
   */
  private computeDisplay(scrollTop: number): { indices: number[]; pushOffset: number } {
    if (this.config.mode === 'stack') {
      const max = this.config.maxStacked ?? Infinity;
      const qualifying: number[] = [];
      let stuckHeight = 0;
      for (const idx of this.stickyIndices) {
        if (qualifying.length < max) {
          // Within the cap: a sticky qualifies once its top reaches the
          // bottom of the existing stack.
          if (this.offsetOf(idx) < scrollTop + stuckHeight) {
            qualifying.push(idx);
            stuckHeight += this.heightOf(idx);
          } else {
            break; // sorted ascending — anything after won't qualify either
          }
        } else {
          // At cap: evict-and-promote only after `idx` has fully crossed
          // the slot of the current oldest. WHY: while `idx` is mid-cross
          // (its top is past the stack bottom but the oldest isn't yet
          // off the top), we want to ANIMATE that transition by sliding
          // the existing stack upward — not snap to the post-evict state.
          // Without this clamp, qualification fires the instant the new
          // sticky crosses the stack bottom (same scrollTop where the
          // anticipation block would otherwise activate), and the
          // anticipation never gets a chance to render.
          const oldestH = this.heightOf(qualifying[0]);
          if (this.offsetOf(idx) < scrollTop + stuckHeight - oldestH) {
            qualifying.shift();
            stuckHeight -= oldestH;
            qualifying.push(idx);
            stuckHeight += this.heightOf(idx);
          } else {
            break;
          }
        }
      }

      // Anticipation: at-cap and the live next sticky has crossed the
      // stack bottom but not yet fully past the oldest's slot. Translate
      // the entire stack up by `-distance` so the user sees the live
      // next-sticky scrolling up against the bottom of the stack while
      // the oldest slides off the top — exactly mirroring iOS Contacts.
      // Do NOT add the new sticky to the displayed list during this
      // window: it's still in the row pool and visible there. Adding a
      // clone too would produce a visible duplicate AND would cover the
      // last regular row under the previous section while live-next is
      // still approaching.
      if (qualifying.length === max && qualifying.length > 0) {
        const next = this.findNextSticky(qualifying[qualifying.length - 1]);
        if (next != null) {
          const distance = this.offsetOf(next) - (scrollTop + stuckHeight);
          if (distance < 0) {
            const oldestH = this.heightOf(qualifying[0]);
            return { indices: qualifying, pushOffset: Math.min(-distance, oldestH) };
          }
        }
      }
      return { indices: qualifying, pushOffset: 0 };
    }

    // 'push' mode.
    const qualifying: number[] = [];
    for (const idx of this.stickyIndices) {
      if (this.offsetOf(idx) < scrollTop) qualifying.push(idx);
      else break;
    }
    if (qualifying.length === 0) return { indices: qualifying, pushOffset: 0 };
    const stuck = qualifying[qualifying.length - 1];
    const next = this.findNextSticky(stuck);
    let pushOffset = 0;
    if (next != null) {
      const stuckH = this.heightOf(stuck);
      const distance = this.offsetOf(next) - scrollTop;
      if (distance < stuckH) {
        pushOffset = stuckH - Math.max(0, distance);
      }
    }
    return { indices: [stuck], pushOffset };
  }

  // #endregion

  // #region Private — clone management

  /** Locate a rendered row by its data index, including rows without `data-row` cells (group rows, cards). */
  private findRenderedRow(index: number): HTMLElement | null {
    return this.grid?.findRenderedRowElement?.(index) ?? null;
  }

  /** Whether a clone still shows the current row and columns. */
  private isCurrent(index: number, clone: StickyClone | undefined): clone is StickyClone {
    return (
      clone !== undefined &&
      clone.row === this.rows[index] &&
      clone.columns === this.visibleColumns &&
      !this.changedRows.has(clone.row as object)
    );
  }

  /** Clone the live row of `index` into the cache; `null` when it is not rendered. */
  private captureClone(index: number): HTMLElement | null {
    const live = this.findRenderedRow(index);
    return live && this.cacheClone(index, live.cloneNode(true) as HTMLElement);
  }

  /** The element to show for `index`: the live row, else a current clone, else a new stand-in. */
  private resolveClone(index: number): HTMLElement | null {
    const captured = this.captureClone(index);
    if (captured) return captured;
    const cached = this.cloneCache.get(index);
    return this.isCurrent(index, cached) ? cached.el : this.renderStandIn(index);
  }

  /** Make `clone` decorative and cache it as the clone of the current row at `index`. */
  private cacheClone(index: number, clone: HTMLElement): HTMLElement {
    clone.classList.add('tbw-sticky-row');
    clone.removeAttribute('aria-rowindex');
    // Stuck clones are decorative — the original row is still present in the
    // accessibility tree below. Hide clones from AT to avoid double-reads.
    clone.setAttribute('aria-hidden', 'true');
    clone.dataset['stickyRow'] = String(index);
    // Drop any focus styling from the source — clones are non-interactive.
    clone.classList.remove('row-focus', 'cell-focus');
    clone.querySelectorAll('.cell-focus, .row-focus').forEach((el) => el.classList.remove('cell-focus', 'row-focus'));
    // Strip tabindex on cells so the clone isn't a tab target.
    clone.removeAttribute('tabindex');
    clone.querySelectorAll('[tabindex]').forEach((el) => el.removeAttribute('tabindex'));
    // Native controls are tab stops without a tabindex. Not `inert`: that would
    // also block pointer use, such as dragging a stuck row by its handle.
    clone.querySelectorAll(NATIVE_TAB_STOPS).forEach((el) => el.setAttribute('tabindex', '-1'));
    // `view-transition-name` is document-unique identity. A row captured mid-morph
    // (Responsive layout switch) carries one inline; a clone sharing it makes the
    // UA skip the whole transition, and a cached clone would keep colliding later.
    clone.style.removeProperty('view-transition-name');
    clone.querySelectorAll<HTMLElement>('[style]').forEach((el) => el.style.removeProperty('view-transition-name'));

    const row = this.rows[index];
    this.changedRows.delete(row as object);
    this.cloneCache.set(index, { el: clone, row, columns: this.visibleColumns });
    return clone;
  }

  /**
   * Render the row at `index` for display while its live row is outside the
   * virtualization window and no current clone exists.
   *
   * WHY: clones are DOM captures of live rows, so they cannot follow a change
   * made while the row is not rendered (new data, an in-place update, other
   * columns or another column window, #797), and a row that never passed through
   * the window has none (mount or config rebuild while scrolled deep). Core
   * renders the row from its data, so formats, renderers and row classes match
   * and no state of another row is carried over.
   */
  private renderStandIn(index: number): HTMLElement | null {
    const row = this.rows[index];
    if (row == null) return null;
    const el = this.grid._renderDetachedRow(index);
    el.classList.add('tbw-sticky-row');
    el.setAttribute('aria-hidden', 'true');
    el.dataset['stickyRow'] = String(index);
    // Marks the row as rendered from data rather than captured from the DOM.
    el.dataset['syntheticStickyRow'] = '';
    this.copyColumnLayout(el);
    this.cloneCache.set(index, { el, row, columns: this.visibleColumns });
    this.changedRows.delete(row as object);
    const state = { index, flushed: false };
    this.standIns.set(el, state);
    queueMicrotask(() => (state.flushed = true));
    // Selection marks the overlay in its own render hooks, which may already have run.
    this.requestSettlePass();
    return el;
  }

  /**
   * Replace each stand-in with a static copy once its content is written, like
   * the clones of live rows. Its own DOM is never edited: a renderer may return
   * the same element per row or group, and the live row takes it back later.
   */
  private freezeStandIns(): void {
    for (const [el, { index, flushed }] of this.standIns) {
      const cached = this.cloneCache.get(index);
      if (flushed && cached?.el === el && this.isCurrent(index, cached)) {
        this.cacheClone(index, el.cloneNode(true) as HTMLElement);
      }
    }
  }

  /**
   * Give a stand-in the column decorations plugins apply through the per-cell
   * hook it was rendered without: sticky offsets and group borders, copied from
   * a live row with the same columns, and the column window's offset.
   */
  private copyColumnLayout(el: HTMLElement): void {
    el.style.paddingLeft = this.gridElement.style.getPropertyValue('--tbw-column-window-offset');
    // Skips a row-loading overlay, which is appended after the cells.
    const cellsOf = (row: Element) => Array.from(row.querySelectorAll<HTMLElement>(':scope > .cell'));
    const cells = cellsOf(el);
    const live = Array.from(this.grid._bodyEl?.children ?? [], cellsOf).find(
      (row) => row.length === cells.length && cells.every((c, i) => c.dataset['field'] === row[i].dataset['field']),
    );
    if (!live) return;
    cells.forEach((cell, i) => {
      const from = live[i];
      cell.classList.remove('cell-focus');
      for (const name of COLUMN_CLASSES) if (from.classList.contains(name)) cell.classList.add(name);
      const { position, left, right } = from.style;
      Object.assign(cell.style, { position, left, right });
    });
  }

  /** Discard stand-ins that are hidden or replaced by their copy, releasing their framework views. */
  private releaseHiddenStandIns(): void {
    for (const [el, { index }] of this.standIns) {
      if (this.container && el.parentNode === this.container) continue;
      this.standIns.delete(el);
      if (this.cloneCache.get(index)?.el === el) this.cloneCache.delete(index);
      this.grid.__frameworkAdapter?.unmount?.(el);
      clearRowForRebuild(this.grid, el);
    }
  }

  /**
   * Capture every sticky row currently rendered in the viewport, so a clone is
   * ready when the row scrolls past.
   * @returns whether a capture replaced a missing or outdated clone
   */
  private primeCloneCache(): boolean {
    let replaced = false;
    for (const idx of this.stickyIndices) {
      const wasCurrent = this.isCurrent(idx, this.cloneCache.get(idx));
      if (this.captureClone(idx) && !wasCurrent) replaced = true;
    }
    return replaced;
  }

  /**
   * Reconcile the container DOM with the desired displayed indices.
   * @param settled - Whether live rows hold their final content, so displayed
   *   clones may be replaced by captures of them (see {@link onScrollRender})
   */
  private refreshDisplay(scrollTopOverride?: number, settled = false): void {
    if (!this.container) return;

    const scrollTop = scrollTopOverride ?? this.getCurrentScrollTop();
    const { indices: desired, pushOffset } = this.computeDisplay(scrollTop);
    const markerState = getResponsiveStyleMarkerState(this.gridElement);
    const markerStateChanged = !sameResponsiveStyleMarkerState(this.lastResponsiveMarkerState, markerState);

    // Update the container's mode marker (in case config changed).
    if (this.container.dataset['mode'] !== this.config.mode) {
      this.container.dataset['mode'] = this.config.mode ?? 'push';
    }

    const sameSet =
      desired.length === this.displayedIndices.length && desired.every((v, i) => v === this.displayedIndices[i]);

    if (!sameSet) {
      // Rebuild the container's children, preferring the live row of each index.
      const fragment = document.createDocumentFragment();
      const appended: number[] = [];
      for (const idx of desired) {
        const clone = this.resolveClone(idx);
        if (clone) {
          // Cached clones can outlive responsive layout changes and plugin detach.
          syncResponsiveStyleMarkers(clone, markerState);
          fragment.appendChild(clone);
          appended.push(idx);
        }
      }
      this.container.replaceChildren(fragment);
      // Track only the indices we actually appended so a subsequent refresh
      // (after a missing index gets primed via onScrollRender) will detect a
      // diff and retry rather than incorrectly believing the set is settled.
      this.displayedIndices = appended;
    } else {
      this.replaceOutdatedClones(this.container, markerState, settled);
    }
    this.releaseHiddenStandIns();

    // Apply the upward translation to the entire container so push-mode
    // (1 child) and stack-mode anticipation (max+1 children) both slide
    // uniformly. CSS `overflow: clip` on `.rows-viewport` hides anything
    // translated above its top edge.
    if (pushOffset !== this.lastPushOffset) {
      this.container.style.transform = pushOffset > 0 ? `translateY(${-pushOffset}px)` : '';
      this.lastPushOffset = pushOffset;
    }

    if (sameSet && markerStateChanged) {
      for (const clone of this.container.querySelectorAll<HTMLElement>(':scope > .tbw-sticky-row')) {
        syncResponsiveStyleMarkers(clone, markerState);
      }
    }
    this.lastResponsiveMarkerState = markerState;
  }

  /**
   * Swap displayed clones that no longer show the current row and columns. A row
   * that is rendered waits for the settled pass, which takes its fresh capture.
   */
  private replaceOutdatedClones(
    container: HTMLElement,
    markerState: ResponsiveStyleMarkerState,
    settled: boolean,
  ): void {
    for (let i = 0; i < this.displayedIndices.length; i++) {
      const idx = this.displayedIndices[i];
      const shown = container.children[i];
      const cached = this.cloneCache.get(idx);
      let clone: HTMLElement | null = null;
      if (this.isCurrent(idx, cached)) {
        if (settled) clone = cached.el;
      } else if (!this.findRenderedRow(idx)) {
        clone = this.renderStandIn(idx);
      }
      if (!clone || !shown || clone === shown) continue;
      syncResponsiveStyleMarkers(clone, markerState);
      shown.replaceWith(clone);
    }
  }

  /** Find the next sticky index strictly greater than `current`. */
  private findNextSticky(current: number): number | null {
    for (const idx of this.stickyIndices) {
      if (idx > current) return idx;
    }
    return null;
  }

  // #endregion
}
