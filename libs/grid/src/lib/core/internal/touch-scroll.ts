/**
 * Non-native scroll input for the faux-scrollbar pattern — touch gestures and wheel forwarding.
 *
 * Uses pointer events with setPointerCapture to ensure events are delivered
 * directly to the grid element, even when DOM virtualization replaces the
 * original touch target element mid-gesture.
 *
 * Without pointer capture, touch events are dispatched to the original target
 * element (e.g., a cell or card). When virtualization recycles that element's
 * content, the target is removed from the DOM and subsequent touchmove/touchend
 * events are lost — causing scrolling to stop after ~2 rows.
 *
 * setPointerCapture routes all events for a pointer ID directly to the capture
 * element (.tbw-grid-content), bypassing target resolution entirely.
 *
 * Uses incremental deltas (frame-to-frame) rather than absolute offsets from
 * the gesture start, which is more robust when virtualized content height
 * changes during scrolling (e.g., responsive card mode with variable-height rows).
 */

import { getScrollAnimator, isMotionEnabled } from './scroll-animator';
import { GRID_HOST_SELECTOR, isRTL } from './utils';

function canScrollVertically(el: HTMLElement, delta: number): boolean {
  const { scrollTop, scrollHeight, clientHeight } = el;
  return (delta > 0 && scrollTop < scrollHeight - clientHeight) || (delta < 0 && scrollTop > 0);
}

/** Whether `el` has content to scroll on the axis (vertical unless `horizontal`). */
function overflows(el: HTMLElement | null, horizontal?: boolean): boolean {
  return !!el && (horizontal ? el.scrollWidth > el.clientWidth : el.scrollHeight > el.clientHeight);
}

function canScrollHorizontally(scrollArea: HTMLElement, delta: number): boolean {
  if (!delta) return false;
  const { scrollLeft, scrollWidth, clientWidth } = scrollArea;
  const maxScroll = scrollWidth - clientWidth;
  if (isRTL(scrollArea)) {
    return delta < 0 ? scrollLeft > -maxScroll : scrollLeft < 0;
  }
  return delta > 0 ? scrollLeft < maxScroll : scrollLeft > 0;
}

// #region Types
export interface TouchScrollState {
  startY: number | null;
  startX: number | null;
  lastY: number | null;
  lastX: number | null;
  lastTime: number | null;
  velocityY: number;
  velocityX: number;
  momentumRaf: number;
  /** Once we start scrolling the grid, lock until gesture ends to prevent browser takeover */
  locked: boolean;
  /** Active pointer ID for setPointerCapture tracking (null = no active gesture) */
  activePointerId: number | null;
}

export interface TouchScrollElements {
  fauxScrollbar: HTMLElement;
  scrollArea: HTMLElement | null;
}
// #endregion

// #region State Management
/**
 * Create initial touch scroll state.
 */
export function createTouchScrollState(): TouchScrollState {
  return {
    startY: null,
    startX: null,
    lastY: null,
    lastX: null,
    lastTime: null,
    velocityY: 0,
    velocityX: 0,
    momentumRaf: 0,
    locked: false,
    activePointerId: null,
  };
}

/**
 * Reset touch scroll state (called on touchend or cleanup).
 */
export function resetTouchState(state: TouchScrollState): void {
  state.startY = null;
  state.startX = null;
  state.lastY = null;
  state.lastX = null;
  state.lastTime = null;
  state.locked = false;
  state.activePointerId = null;
}

/**
 * Cancel any ongoing momentum animation.
 */
export function cancelMomentum(state: TouchScrollState): void {
  if (state.momentumRaf) {
    cancelAnimationFrame(state.momentumRaf);
    state.momentumRaf = 0;
  }
}
// #endregion

// #region Touch Handlers
/**
 * Handle gesture start (from pointerdown).
 */
export function handleTouchStart(clientX: number, clientY: number, state: TouchScrollState): void {
  // Cancel any ongoing momentum animation
  cancelMomentum(state);

  state.startY = clientY;
  state.startX = clientX;
  state.lastY = clientY;
  state.lastX = clientX;
  state.lastTime = performance.now();
  state.velocityY = 0;
  state.velocityX = 0;
  state.locked = false;
}

/**
 * Handle gesture move (from pointermove).
 * Uses incremental deltas (from previous position) for robustness.
 * Returns true if the event should be prevented (grid is handling scroll).
 */
export function handleTouchMove(
  clientX: number,
  clientY: number,
  state: TouchScrollState,
  elements: TouchScrollElements,
): boolean {
  if (state.lastY === null || state.lastX === null) {
    return false;
  }

  const now = performance.now();

  // Incremental delta since last move (not from gesture start)
  const incrY = state.lastY - clientY;
  const incrX = state.lastX - clientX;

  // Calculate velocity for momentum scrolling
  if (state.lastTime !== null) {
    const dt = now - state.lastTime;
    if (dt > 0) {
      state.velocityY = incrY / dt;
      state.velocityX = incrX / dt;
    }
  }
  state.lastY = clientY;
  state.lastX = clientX;
  state.lastTime = now;

  // If already locked to grid scrolling, check boundaries before scrolling
  if (state.locked) {
    if (canScrollVertically(elements.fauxScrollbar, incrY)) {
      elements.fauxScrollbar.scrollTop += incrY;
    } else if (incrY !== 0) {
      // At vertical boundary — propagate scroll to the page
      window.scrollBy(0, incrY);
    }

    if (elements.scrollArea) {
      const canScrollX = canScrollHorizontally(elements.scrollArea, incrX);

      if (canScrollX) {
        elements.scrollArea.scrollLeft += incrX;
      } else if (incrX !== 0) {
        // At horizontal boundary — propagate scroll to the page
        window.scrollBy(incrX, 0);
      }
    }

    return true;
  }

  // Determine scroll direction on first significant move (> 3px from start)
  const totalDeltaY = state.startY !== null ? Math.abs(state.startY - clientY) : 0;
  const totalDeltaX = state.startX !== null ? Math.abs(state.startX - clientX) : 0;
  if (totalDeltaY < 3 && totalDeltaX < 3) return false;

  // Determine primary gesture direction from total delta, not micro-frame delta.
  // Using totalDelta avoids mis-detection from finger jitter between frames.
  const isVerticalGesture = totalDeltaY >= totalDeltaX;

  // Check if grid has scrollable content in this axis.
  // Boundary position checks happen in the locked branch above.
  if (isVerticalGesture ? overflows(elements.fauxScrollbar) : overflows(elements.scrollArea, true)) {
    // Lock to grid scrolling for the rest of this gesture
    state.locked = true;
    elements.fauxScrollbar.scrollTop += incrY;
    if (elements.scrollArea) {
      elements.scrollArea.scrollLeft += incrX;
    }
    return true;
  }

  // Grid can't scroll in this direction — let the page scroll
  return false;
}

/**
 * Handle touchend event.
 * Starts momentum scrolling if velocity is significant.
 */
export function handleTouchEnd(state: TouchScrollState, elements: TouchScrollElements): void {
  const minVelocity = 0.1; // pixels per ms threshold

  // Zero velocity when the finger was stationary before release.
  // pointermove events fire every ~16ms during active movement. If the last
  // move was more than ~60ms ago (4 frames), the user was holding still and
  // expects scrolling to stop — not to resume with stale velocity from the
  // earlier movement phase.
  if (state.lastTime !== null) {
    const timeSinceLastMove = performance.now() - state.lastTime;
    if (timeSinceLastMove > 60) {
      state.velocityY = 0;
      state.velocityX = 0;
    }
  }

  // Start momentum scrolling if there's significant velocity
  if (Math.abs(state.velocityY) > minVelocity || Math.abs(state.velocityX) > minVelocity) {
    startMomentumScroll(state, elements);
  }

  resetTouchState(state);
}
// #endregion

// #region Momentum Scrolling
/**
 * Start momentum scrolling animation.
 *
 * Uses time-based friction so deceleration is consistent regardless of actual
 * frame timing. If the browser delays a rAF callback (mobile power-saving,
 * compositor throttling), the elapsed time is still accounted for correctly.
 */
function startMomentumScroll(state: TouchScrollState, elements: TouchScrollElements): void {
  const friction = 0.95; // Deceleration factor per 16ms frame
  const minFrameScroll = 1; // Stop when per-frame scroll < 1px
  let lastFrameTime = performance.now();

  const animate = () => {
    // A newer wheel or key scroll owns the rows now (either axis): the fling must not make it yield.
    const { fauxScrollbar, scrollArea } = elements;
    if (
      getScrollAnimator(fauxScrollbar).target !== undefined ||
      (scrollArea && getScrollAnimator(scrollArea, true).target !== undefined)
    ) {
      return void (state.momentumRaf = 0);
    }
    const now = performance.now();
    const elapsed = Math.min(now - lastFrameTime, 50);
    lastFrameTime = now;

    // Apply friction proportional to actual elapsed time.
    const frames = elapsed / 16;
    const decay = Math.pow(friction, frames);
    const initialVelocityY = state.velocityY;
    const initialVelocityX = state.velocityX;
    state.velocityY *= decay;
    state.velocityX *= decay;

    // Integrate the exponential velocity curve over the elapsed interval.
    const decayRate = -Math.log(friction) / 16;
    const scrollY = (initialVelocityY * (1 - decay)) / decayRate;
    const scrollX = (initialVelocityX * (1 - decay)) / decayRate;

    const movingY = Math.abs(state.velocityY * 16) >= minFrameScroll;
    const movingX = Math.abs(state.velocityX * 16) >= minFrameScroll;

    // Only apply scroll when per-frame amount is visible (>= 1px).
    // Without this guard, a delayed rAF callback (e.g. 400ms gap from
    // browser throttling) would still write a sub-pixel amount that
    // rounds to 1px — producing the visible "late jump."
    if (movingY) {
      elements.fauxScrollbar.scrollTop += scrollY;
    }
    if (movingX && elements.scrollArea) {
      elements.scrollArea.scrollLeft += scrollX;
    }

    if (movingY || movingX) {
      state.momentumRaf = requestAnimationFrame(animate);
    } else {
      state.momentumRaf = 0;
    }
  };

  state.momentumRaf = requestAnimationFrame(animate);
}
// #endregion

// #region Setup
/**
 * Set up pointer event listeners on the grid content element for touch scrolling.
 *
 * Uses pointer events + setPointerCapture instead of touch events because
 * DOM virtualization can destroy the original touch target mid-gesture,
 * causing touch events to stop being delivered. Pointer capture routes
 * all events directly to the grid element regardless of DOM changes.
 */
export function setupTouchScrollListeners(
  gridContentEl: HTMLElement,
  state: TouchScrollState,
  elements: TouchScrollElements,
  signal: AbortSignal,
): void {
  resetTouchState(state);

  gridContentEl.addEventListener(
    'pointerdown',
    (e: PointerEvent) => {
      // Only handle touch (not mouse/pen), and only one finger at a time
      if (e.pointerType !== 'touch' || state.activePointerId !== null) return;
      state.activePointerId = e.pointerId;
      gridContentEl.setPointerCapture(e.pointerId);
      handleTouchStart(e.clientX, e.clientY, state);
    },
    { passive: true, signal },
  );

  gridContentEl.addEventListener(
    'pointermove',
    (e: PointerEvent) => {
      if (e.pointerId !== state.activePointerId) return;
      const shouldPrevent = handleTouchMove(e.clientX, e.clientY, state, elements);
      if (shouldPrevent) {
        e.preventDefault();
      }
    },
    { passive: false, signal },
  );

  // `pointercancel`, and lost capture as a safety net, end the gesture without momentum.
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    gridContentEl.addEventListener(
      type,
      (e) => {
        if ((e as PointerEvent).pointerId !== state.activePointerId) return;
        state.activePointerId = null;
        if (type === 'pointerup') handleTouchEnd(state, elements);
        else resetTouchState(state);
      },
      { passive: true, signal },
    );
  }
}

/**
 * Forward wheel gestures from the content area to the faux scrollbar / scroll area.
 *
 * The content area never scrolls natively (rows are positioned via transforms), so
 * without this the mouse wheel would do nothing over the grid. When the target axis
 * is already at its limit the event is left to bubble so the page scrolls instead.
 *
 * Notched wheels animate when the user's browser scrolls smoothly (#1062); touchpads and
 * high-resolution wheels are already fine-grained, so easing them would only add delay.
 */
export function setupWheelScrollListeners(
  gridContentEl: HTMLElement,
  elements: TouchScrollElements,
  signal: AbortSignal,
): void {
  const { fauxScrollbar, scrollArea } = elements;
  const stop = (): void => {
    getScrollAnimator(fauxScrollbar).stop();
    if (scrollArea) getScrollAnimator(scrollArea, true).stop();
  };
  signal.addEventListener('abort', stop);
  // Any other scroll input wins over a running animation.
  gridContentEl.addEventListener('pointerdown', stop, { passive: true, signal });
  gridContentEl.addEventListener(
    'wheel',
    (e: WheelEvent & { wheelDeltaX?: number; wheelDeltaY?: number }) => {
      // A native <select> picker renders in the top layer but its wheel events still
      // target the grid content; scrolling the grid would close the picker.
      try {
        if (gridContentEl.querySelector('select:open')) return stop();
      } catch {
        /* :open pseudo-class not supported — ignore */
      }

      const isHorizontal = e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY);
      const target = isHorizontal ? scrollArea : fauxScrollbar;
      if (!target) return;
      const useY = !isHorizontal || e.shiftKey;
      // Read the delta before `deltaMode`: reading `deltaMode` first switches Firefox to line units.
      const raw = useY ? e.deltaY : e.deltaX;
      const legacy = useY ? e.wheelDeltaY : e.wheelDeltaX;
      const mode = e.deltaMode;
      const delta = raw * (mode ? (mode < 2 ? 40 : isHorizontal ? target.clientWidth : target.clientHeight) : 1);
      const animator = getScrollAnimator(target, isHorizontal);
      // Keep the wheel while animating; once settled at an edge, let the page scroll.
      if (
        animator.target === undefined &&
        !(isHorizontal ? canScrollHorizontally(target, delta) : canScrollVertically(target, delta))
      ) {
        return;
      }
      e.preventDefault();
      // No standard tells a notched wheel from a touchpad. A notch reports `wheelDelta` in multiples
      // of 120 that are not the touchpad's `-3 × delta`; anything ambiguous keeps the instant path.
      const notched = mode !== 0 || (!!legacy && legacy % 120 === 0 && legacy !== -3 * raw);
      animator.by(delta, notched && isMotionEnabled(gridContentEl));
    },
    { passive: false, signal },
  );
}

/**
 * Let the browser's own middle-click autoscroll drive the rows (#1062).
 *
 * The vertical scroller is a sibling of the rows, so a middle press over them would
 * autoscroll the page instead. While a press is active, `.rows-viewport` becomes an
 * invisible native scroller covering the rows (`[data-autoscroll]` in `base.css`), and its
 * movement is forwarded as deltas. The icon, speed, platform rules and the user's
 * preference all stay the browser's: where it does not autoscroll, nothing scrolls.
 */
export function setupMiddleClickAutoscroll(
  host: Element,
  viewport: HTMLElement,
  elements: TouchScrollElements,
  signal: AbortSignal,
): void {
  const { fauxScrollbar, scrollArea } = elements;
  const center = 2000;
  let active = false;
  let scrolled = false;
  let horizontal = false;
  let y = 0;
  let x = 0;
  let startX = 0;
  let startY = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const recenter = (): void => {
    viewport.scrollTop = center;
    viewport.scrollLeft = isRTL(viewport) ? -center : center;
    y = viewport.scrollTop;
    x = viewport.scrollLeft;
  };
  const end = (): void => {
    clearTimeout(timer);
    timer = undefined;
    if (!active) return;
    active = false;
    viewport.scrollTop = viewport.scrollLeft = 0;
    delete viewport.dataset.autoscroll;
  };
  // While active the cover blocks hover and clicks, so any other input removes it. `blur` is the
  // window's own (non-capture): element blurs, such as the press moving focus, must not end it.
  for (const type of ['pointerdown', 'keydown', 'wheel', 'blur']) {
    window.addEventListener(type, end, { capture: type !== 'blur', signal });
  }
  // Hold-and-drag autoscroll ends on release; a click-then-move press releases before any scrolling.
  // Once autoscroll moves, the cover turns inert (`data-autoscroll~=inert`): Chromium and WebKit
  // swallow the click that ends click-then-move autoscroll, so the cover may outlast it, invisibly.
  window.addEventListener('pointerup', (e) => e.button === 1 && scrolled && end(), { capture: true, signal });
  signal.addEventListener('abort', end);

  viewport.addEventListener(
    'pointerdown',
    (e: PointerEvent) => {
      if (e.button !== 1 || e.pointerType !== 'mouse') return;
      // A nested grid (rows, header or scrollbar) handles its own press; keep middle-click on links
      // (new tab), editors and other controls. The composed path also sees inside shadow roots.
      for (const node of e.composedPath()) {
        if (node === host) break;
        if (
          (node as Element).matches?.(`${GRID_HOST_SELECTOR},a,button,input,select,textarea,[contenteditable],.editing`)
        )
          return;
      }
      horizontal = overflows(scrollArea, true);
      // Nothing to scroll: leave autoscroll to the page.
      if (!horizontal && !overflows(fauxScrollbar)) return;
      active = true;
      scrolled = false;
      startX = e.clientX;
      startY = e.clientY;
      viewport.dataset.autoscroll = horizontal ? 'x' : 'y';
      recenter();
    },
    { signal },
  );

  viewport.addEventListener(
    'scroll',
    () => {
      if (!active) return;
      const dy = viewport.scrollTop - y;
      const dx = viewport.scrollLeft - x;
      if (!dy && !dx) return;
      // The browser's autoscroll is bound to this scroller now: the cover can stop taking hits.
      scrolled = true;
      viewport.dataset.autoscroll = (horizontal ? 'x' : 'y') + ' inert';
      // Forward movement, never position: copying the grid's position in failed deep in the grid.
      fauxScrollbar.scrollTop += dy;
      if (scrollArea) scrollArea.scrollLeft += dx;
      y += dy;
      x += dx;
      // Never run out of room.
      if (Math.abs(y - center) > 1000 || (horizontal && Math.abs(Math.abs(x) - center) > 1000)) recenter();
    },
    { passive: true, signal },
  );

  // The pointer moved past the browsers' ~15 px autoscroll dead zone, yet nothing scrolled: this
  // browser does not autoscroll here. Its first step lands within ~60 ms, so wait 150 ms. A move
  // inside the dead zone cannot be told apart from "not started yet" (ending then breaks Chromium).
  // On window: the pointer may leave the viewport straight away.
  window.addEventListener(
    'pointermove',
    (e: PointerEvent) => {
      if (active && !scrolled && !timer && Math.hypot(e.clientX - startX, e.clientY - startY) > 24) {
        timer = setTimeout(() => scrolled || end(), 150);
      }
    },
    { passive: true, signal },
  );
}
// #endregion
