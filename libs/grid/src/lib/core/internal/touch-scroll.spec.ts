import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getScrollAnimator } from './scroll-animator';
import {
  cancelMomentum,
  createTouchScrollState,
  handleTouchEnd,
  handleTouchMove,
  handleTouchStart,
  resetTouchState,
  setupMiddleClickAutoscroll,
  setupTouchScrollListeners,
  setupWheelScrollListeners,
  type TouchScrollElements,
  type TouchScrollState,
} from './touch-scroll';

describe('touch-scroll', () => {
  describe('createTouchScrollState', () => {
    it('should create initial state with null values', () => {
      const state = createTouchScrollState();

      expect(state.startY).toBeNull();
      expect(state.startX).toBeNull();
      expect(state.lastY).toBeNull();
      expect(state.lastX).toBeNull();
      expect(state.lastTime).toBeNull();
      expect(state.velocityY).toBe(0);
      expect(state.velocityX).toBe(0);
      expect(state.momentumRaf).toBe(0);
      expect(state.locked).toBe(false);
      expect(state.activePointerId).toBeNull();
    });
  });

  describe('resetTouchState', () => {
    it('should reset position and time values to null', () => {
      const state = createTouchScrollState();
      state.startY = 100;
      state.startX = 50;
      state.lastY = 90;
      state.lastX = 45;
      state.lastTime = 1000;
      state.locked = true;

      resetTouchState(state);

      expect(state.startY).toBeNull();
      expect(state.startX).toBeNull();
      expect(state.lastY).toBeNull();
      expect(state.lastX).toBeNull();
      expect(state.lastTime).toBeNull();
      expect(state.locked).toBe(false);
      state.activePointerId = 7;
      resetTouchState(state);
      expect(state.activePointerId).toBeNull();
    });

    it('should not reset velocity or momentumRaf', () => {
      const state = createTouchScrollState();
      state.velocityY = 0.5;
      state.velocityX = 0.3;
      state.momentumRaf = 123;

      resetTouchState(state);

      expect(state.velocityY).toBe(0.5);
      expect(state.velocityX).toBe(0.3);
      expect(state.momentumRaf).toBe(123);
    });
  });

  describe('cancelMomentum', () => {
    it('should cancel animation frame when momentumRaf is set', () => {
      const cancelSpy = vi.spyOn(globalThis, 'cancelAnimationFrame');
      const state = createTouchScrollState();
      state.momentumRaf = 456;

      cancelMomentum(state);

      expect(cancelSpy).toHaveBeenCalledWith(456);
      expect(state.momentumRaf).toBe(0);
      cancelSpy.mockRestore();
    });

    it('should not call cancelAnimationFrame when momentumRaf is 0', () => {
      const cancelSpy = vi.spyOn(globalThis, 'cancelAnimationFrame');
      const state = createTouchScrollState();
      state.momentumRaf = 0;

      cancelMomentum(state);

      expect(cancelSpy).not.toHaveBeenCalled();
      cancelSpy.mockRestore();
    });
  });

  describe('handleTouchStart', () => {
    let state: TouchScrollState;
    let fauxScrollbar: HTMLElement;

    beforeEach(() => {
      state = createTouchScrollState();
      fauxScrollbar = document.createElement('div');
      Object.defineProperty(fauxScrollbar, 'scrollTop', { value: 100, writable: true });
    });

    it('should initialize touch state from coordinates', () => {
      handleTouchStart(50, 200, state);

      expect(state.startY).toBe(200);
      expect(state.startX).toBe(50);
      expect(state.lastY).toBe(200);
      expect(state.lastX).toBe(50);
      expect(state.velocityY).toBe(0);
      expect(state.velocityX).toBe(0);
      expect(state.locked).toBe(false);
    });

    it('should cancel ongoing momentum animation', () => {
      const cancelSpy = vi.spyOn(globalThis, 'cancelAnimationFrame');
      state.momentumRaf = 789;

      handleTouchStart(50, 200, state);

      expect(cancelSpy).toHaveBeenCalledWith(789);
      expect(state.momentumRaf).toBe(0);
      cancelSpy.mockRestore();
    });
  });

  describe('handleTouchMove', () => {
    let state: TouchScrollState;
    let elements: TouchScrollElements;
    let fauxScrollbar: HTMLElement;

    beforeEach(() => {
      state = createTouchScrollState();
      fauxScrollbar = document.createElement('div');

      // Mock scrollable element
      Object.defineProperties(fauxScrollbar, {
        scrollTop: { value: 100, writable: true },
        scrollHeight: { value: 1000 },
        clientHeight: { value: 400 },
      });

      elements = { fauxScrollbar, scrollArea: null };

      // Initialize state as if touchstart occurred
      state.startY = 200;
      state.startX = 50;
      state.lastY = 200;
      state.lastX = 50;
      state.lastTime = performance.now() - 16;
    });

    it('should return false when state is not initialized', () => {
      state.lastY = null;

      const result = handleTouchMove(50, 180, state, elements);

      expect(result).toBe(false);
    });

    it('should return false for small movements (below 3px threshold)', () => {
      const result = handleTouchMove(50, 199, state, elements);

      expect(result).toBe(false);
    });

    it('should return true and lock when scrolling vertically', () => {
      // Move > 3px to trigger lock
      const result = handleTouchMove(50, 180, state, elements);

      expect(result).toBe(true);
      expect(state.locked).toBe(true);
    });

    it('should use incremental deltas for scroll', () => {
      // First move: from 200 to 180 (incr = 20)
      handleTouchMove(50, 180, state, elements);
      expect(fauxScrollbar.scrollTop).toBe(120); // 100 + 20

      // Second move: from 180 to 170 (incr = 10), should add incrementally
      handleTouchMove(50, 170, state, elements);
      expect(fauxScrollbar.scrollTop).toBe(130); // 120 + 10
    });

    it('should update velocity based on touch movement', () => {
      handleTouchMove(50, 180, state, elements);

      expect(state.velocityY).toBeGreaterThan(0);
      expect(state.lastY).toBe(180);
    });

    it('should keep preventing default once locked', () => {
      // First move locks
      handleTouchMove(50, 180, state, elements);
      expect(state.locked).toBe(true);

      // Subsequent moves stay locked even with small delta
      const result = handleTouchMove(50, 179, state, elements);
      expect(result).toBe(true);
    });

    it('should propagate to window when locked and at bottom boundary scrolling down', () => {
      const scrollBySpy = vi.spyOn(window, 'scrollBy').mockImplementation(vi.fn());

      // Set scrollTop to bottom boundary
      Object.defineProperties(fauxScrollbar, {
        scrollTop: { value: 600, writable: true }, // scrollHeight(1000) - clientHeight(400)
        scrollHeight: { value: 1000 },
        clientHeight: { value: 400 },
      });

      // Lock the gesture
      state.locked = true;

      // Scroll down (positive incrY: lastY - clientY > 0 means clientY < lastY)
      const result = handleTouchMove(50, 190, state, elements); // incrY = 200 - 190 = 10 (down)
      expect(result).toBe(true);
      expect(scrollBySpy).toHaveBeenCalledWith(0, 10);
      // scrollTop should NOT have changed
      expect(fauxScrollbar.scrollTop).toBe(600);

      scrollBySpy.mockRestore();
    });

    it('should propagate to window when locked and at top boundary scrolling up', () => {
      const scrollBySpy = vi.spyOn(window, 'scrollBy').mockImplementation(vi.fn());

      Object.defineProperties(fauxScrollbar, {
        scrollTop: { value: 0, writable: true },
        scrollHeight: { value: 1000 },
        clientHeight: { value: 400 },
      });

      state.locked = true;

      // Scroll up (negative incrY: lastY - clientY < 0 means clientY > lastY)
      const result = handleTouchMove(50, 210, state, elements); // incrY = 200 - 210 = -10 (up)
      expect(result).toBe(true);
      expect(scrollBySpy).toHaveBeenCalledWith(0, -10);
      expect(fauxScrollbar.scrollTop).toBe(0);

      scrollBySpy.mockRestore();
    });

    it('should scroll grid normally when locked at boundary but reversing direction', () => {
      const scrollBySpy = vi.spyOn(window, 'scrollBy').mockImplementation(vi.fn());

      Object.defineProperties(fauxScrollbar, {
        scrollTop: { value: 600, writable: true }, // at bottom
        scrollHeight: { value: 1000 },
        clientHeight: { value: 400 },
      });

      state.locked = true;

      // Scroll UP from bottom boundary (should scroll grid, not window)
      handleTouchMove(50, 210, state, elements); // incrY = 200 - 210 = -10 (up)
      expect(scrollBySpy).not.toHaveBeenCalled();
      expect(fauxScrollbar.scrollTop).toBe(590); // 600 - 10

      scrollBySpy.mockRestore();
    });

    it('should propagate horizontal scroll to window at boundary', () => {
      const scrollBySpy = vi.spyOn(window, 'scrollBy').mockImplementation(vi.fn());

      const scrollArea = document.createElement('div');
      Object.defineProperties(scrollArea, {
        scrollLeft: { value: 400, writable: true }, // at right boundary
        scrollWidth: { value: 800 },
        clientWidth: { value: 400 },
      });
      elements.scrollArea = scrollArea;

      // At vertical bottom too so vertical doesn't consume the event
      Object.defineProperties(fauxScrollbar, {
        scrollTop: { value: 600, writable: true },
        scrollHeight: { value: 1000 },
        clientHeight: { value: 400 },
      });

      state.locked = true;

      // Scroll right (positive incrX: lastX - clientX > 0)
      handleTouchMove(40, 200, state, elements); // incrX = 50 - 40 = 10 (right)
      expect(scrollBySpy).toHaveBeenCalledWith(10, 0);
      expect(scrollArea.scrollLeft).toBe(400); // unchanged

      scrollBySpy.mockRestore();
    });

    it('should handle horizontal scrolling when scrollArea is present', () => {
      const scrollArea = document.createElement('div');
      Object.defineProperties(scrollArea, {
        scrollLeft: { value: 50, writable: true },
        scrollWidth: { value: 800 },
        clientWidth: { value: 400 },
      });
      elements.scrollArea = scrollArea;

      const result = handleTouchMove(30, 200, state, elements);
      expect(result).toBe(true);
      expect(scrollArea.scrollLeft).toBe(70); // 50 + 20
    });

    it('should scroll toward inline-end in RTL instead of propagating to the page (#850)', () => {
      const scrollBySpy = vi.spyOn(window, 'scrollBy').mockImplementation(vi.fn());
      const scrollArea = document.createElement('div');
      scrollArea.setAttribute('dir', 'rtl');
      scrollArea.style.direction = 'rtl';
      scrollArea.style.direction = 'rtl';
      Object.defineProperties(scrollArea, {
        scrollLeft: { value: -100, writable: true },
        scrollWidth: { value: 800 },
        clientWidth: { value: 400 },
      });
      elements.scrollArea = scrollArea;
      state.locked = true;

      handleTouchMove(70, 200, state, elements);

      expect(scrollBySpy).not.toHaveBeenCalled();
      expect(scrollArea.scrollLeft).toBe(-120);
      scrollBySpy.mockRestore();
    });

    it('should scroll toward inline-start in RTL instead of propagating at the inner boundary (#850)', () => {
      const scrollBySpy = vi.spyOn(window, 'scrollBy').mockImplementation(vi.fn());
      const scrollArea = document.createElement('div');
      scrollArea.setAttribute('dir', 'rtl');
      Object.defineProperties(scrollArea, {
        scrollLeft: { value: -100, writable: true },
        scrollWidth: { value: 800 },
        clientWidth: { value: 400 },
      });
      elements.scrollArea = scrollArea;
      state.locked = true;

      handleTouchMove(30, 200, state, elements);

      expect(scrollBySpy).not.toHaveBeenCalled();
      expect(scrollArea.scrollLeft).toBe(-80);
      scrollBySpy.mockRestore();
    });

    it('should honor a computed LTR override under RTL ancestry (#850)', () => {
      const scrollBySpy = vi.spyOn(window, 'scrollBy').mockImplementation(vi.fn());
      const scrollArea = document.createElement('div');
      const ancestry = document.createElement('div');
      ancestry.setAttribute('dir', 'rtl');
      const host = document.createElement('div');
      host.style.direction = 'ltr';
      ancestry.appendChild(host);
      host.appendChild(scrollArea);
      Object.defineProperties(scrollArea, {
        scrollLeft: { value: 100, writable: true },
        scrollWidth: { value: 800 },
        clientWidth: { value: 400 },
      });
      elements.scrollArea = scrollArea;
      state.locked = true;
      const styleSpy = vi.spyOn(globalThis, 'getComputedStyle').mockReturnValue({
        direction: 'ltr',
      } as CSSStyleDeclaration);

      handleTouchMove(30, 200, state, elements);

      expect(scrollBySpy).not.toHaveBeenCalled();
      expect(scrollArea.scrollLeft).toBe(120);
      styleSpy.mockRestore();
      scrollBySpy.mockRestore();
    });

    it('should propagate a positive delta to the page at the RTL inline-start boundary (#850)', () => {
      const scrollBySpy = vi.spyOn(window, 'scrollBy').mockImplementation(vi.fn());
      const scrollArea = document.createElement('div');
      scrollArea.setAttribute('dir', 'rtl');
      scrollArea.style.direction = 'rtl';
      Object.defineProperties(scrollArea, {
        scrollLeft: { value: 0, writable: true },
        scrollWidth: { value: 800 },
        clientWidth: { value: 400 },
      });
      elements.scrollArea = scrollArea;
      state.locked = true;

      handleTouchMove(30, 200, state, elements);

      expect(scrollBySpy).toHaveBeenCalledWith(20, 0);
      expect(scrollArea.scrollLeft).toBe(0);
      scrollBySpy.mockRestore();
    });
  });

  describe('handleTouchEnd', () => {
    let state: TouchScrollState;
    let elements: TouchScrollElements;

    beforeEach(() => {
      state = createTouchScrollState();
      state.startY = 200;
      state.lastY = 180;
      state.lastTime = performance.now();

      const fauxScrollbar = document.createElement('div');
      Object.defineProperties(fauxScrollbar, {
        scrollTop: { value: 120, writable: true },
        scrollHeight: { value: 1000 },
        clientHeight: { value: 400 },
      });
      elements = { fauxScrollbar, scrollArea: null };
    });

    afterEach(() => {
      cancelMomentum(state);
    });

    it('should reset touch state', () => {
      state.velocityY = 0; // Below threshold, won't start momentum

      handleTouchEnd(state, elements);

      expect(state.startY).toBeNull();
      expect(state.startX).toBeNull();
      expect(state.lastY).toBeNull();
      expect(state.lastX).toBeNull();
    });

    it('should start momentum animation when velocity is significant', () => {
      const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame').mockReturnValue(999);
      state.velocityY = 0.5; // Above threshold

      handleTouchEnd(state, elements);

      expect(rafSpy).toHaveBeenCalled();
      expect(state.momentumRaf).toBe(999);
      rafSpy.mockRestore();
    });

    it('should not start momentum when velocity is below threshold', () => {
      const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame');
      state.velocityY = 0.05; // Below threshold

      handleTouchEnd(state, elements);

      expect(rafSpy).not.toHaveBeenCalled();
      rafSpy.mockRestore();
    });

    it('should zero velocity when finger was stationary before release', () => {
      const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame');
      state.velocityY = 0.5; // High velocity from earlier movement

      // Simulate 100ms hold: last move was 100ms ago
      state.lastTime = performance.now() - 100;

      handleTouchEnd(state, elements);

      // Should not start momentum because velocity was zeroed
      expect(rafSpy).not.toHaveBeenCalled();
      rafSpy.mockRestore();
    });

    it('should preserve velocity when finger was still moving at release', () => {
      const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame').mockReturnValue(999);
      state.velocityY = 0.5;

      // Last move was just 10ms ago (still actively moving)
      state.lastTime = performance.now() - 10;

      handleTouchEnd(state, elements);

      expect(rafSpy).toHaveBeenCalled();
      expect(state.momentumRaf).toBe(999);
      rafSpy.mockRestore();
    });

    it('should scale momentum displacement with elapsed frame time', () => {
      let now = 1000;
      let frame: FrameRequestCallback | undefined;
      vi.spyOn(performance, 'now').mockImplementation(() => now);
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
        frame = callback;
        return 999;
      });
      state.velocityY = 2;
      state.lastTime = now;

      handleTouchEnd(state, elements);

      now = 1008;
      frame?.(now);

      const decayRate = -Math.log(0.95) / 16;
      const integratedDistance = 2 * ((1 - Math.pow(0.95, 8 / 16)) / decayRate);
      expect(elements.fauxScrollbar.scrollTop).toBeCloseTo(120 + integratedDistance, 5);
      vi.restoreAllMocks();
    });

    it('should integrate momentum displacement across a delayed frame', () => {
      let now = 1000;
      let frame: FrameRequestCallback | undefined;
      vi.spyOn(performance, 'now').mockImplementation(() => now);
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
        frame = callback;
        return 999;
      });
      state.velocityY = 2;
      state.lastTime = now;

      handleTouchEnd(state, elements);

      now = 1033;
      frame?.(now);

      const decayRate = -Math.log(0.95) / 16;
      const integratedDistance = 2 * ((1 - Math.pow(0.95, 33 / 16)) / decayRate);
      expect(elements.fauxScrollbar.scrollTop).toBeCloseTo(120 + integratedDistance, 5);
      vi.restoreAllMocks();
    });

    it('should cap momentum displacement and decay after a delayed frame', () => {
      let now = 1000;
      let frame: FrameRequestCallback | undefined;
      vi.spyOn(performance, 'now').mockImplementation(() => now);
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
        frame = callback;
        return 999;
      });
      state.velocityY = 2;
      state.lastTime = now;

      handleTouchEnd(state, elements);

      now = 1400;
      frame?.(now);

      const decay = Math.pow(0.95, 50 / 16);
      const decayRate = -Math.log(0.95) / 16;
      const integratedDistance = 2 * ((1 - decay) / decayRate);
      expect(elements.fauxScrollbar.scrollTop).toBeCloseTo(120 + integratedDistance, 5);
      expect(state.velocityY).toBeCloseTo(2 * decay, 5);
      vi.restoreAllMocks();
    });

    it('should continue low-velocity momentum at 120 Hz', () => {
      let now = 1000;
      let frame: FrameRequestCallback | undefined;
      vi.spyOn(performance, 'now').mockImplementation(() => now);
      const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
        frame = callback;
        return 999;
      });
      state.velocityY = 0.11;
      state.lastTime = now;

      handleTouchEnd(state, elements);

      now = 1008;
      frame?.(now);

      expect(rafSpy).toHaveBeenCalledTimes(2);
      vi.restoreAllMocks();
    });

    it('yields to a newer wheel or key scroll animation (#1062)', () => {
      let now = 1000;
      const frames: FrameRequestCallback[] = [];
      vi.spyOn(performance, 'now').mockImplementation(() => now);
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => frames.push(cb));
      state.velocityY = 2;
      state.lastTime = now;
      handleTouchEnd(state, elements);
      // A notch or key press starts the shared animator on the same scroller (browser setting on).
      const faux = elements.fauxScrollbar;
      faux.scrollTo = vi.fn() as typeof faux.scrollTo;
      getScrollAnimator(faux).to(420, true);
      now += 16;
      frames.shift()?.(now); // the fling's next frame
      expect(faux.scrollTop).toBe(120);
      expect(state.momentumRaf).toBe(0);
      getScrollAnimator(faux).stop();
      vi.restoreAllMocks();
    });

    it('yields to a newer horizontal (Shift+wheel) animation too', () => {
      let now = 1000;
      const frames: FrameRequestCallback[] = [];
      vi.spyOn(performance, 'now').mockImplementation(() => now);
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => frames.push(cb));
      const scrollArea = document.createElement('div');
      Object.defineProperties(scrollArea, {
        scrollLeft: { value: 0, writable: true },
        scrollWidth: { value: 2000 },
        clientWidth: { value: 500 },
      });
      scrollArea.scrollTo = vi.fn() as typeof scrollArea.scrollTo;
      elements.scrollArea = scrollArea;
      state.velocityX = 2;
      state.lastTime = now;
      handleTouchEnd(state, elements);
      getScrollAnimator(scrollArea, true).to(300, true);
      now += 16;
      frames.shift()?.(now);
      expect(scrollArea.scrollLeft).toBe(0);
      expect(state.momentumRaf).toBe(0);
      getScrollAnimator(scrollArea, true).stop();
      vi.restoreAllMocks();
    });
  });

  describe('setupTouchScrollListeners', () => {
    let gridContentEl: HTMLElement;
    let state: TouchScrollState;
    let elements: TouchScrollElements;
    let controller: AbortController;

    beforeEach(() => {
      gridContentEl = document.createElement('div');
      // Mock setPointerCapture/releasePointerCapture
      gridContentEl.setPointerCapture = vi.fn();
      gridContentEl.releasePointerCapture = vi.fn();
      state = createTouchScrollState();
      const fauxScrollbar = document.createElement('div');
      Object.defineProperties(fauxScrollbar, {
        scrollTop: { value: 0, writable: true },
        scrollHeight: { value: 1000 },
        clientHeight: { value: 400 },
      });
      elements = { fauxScrollbar, scrollArea: null };
      controller = new AbortController();
    });

    afterEach(() => {
      controller.abort();
    });

    it('should add pointer event listeners', () => {
      const addSpy = vi.spyOn(gridContentEl, 'addEventListener');

      setupTouchScrollListeners(gridContentEl, state, elements, controller.signal);

      expect(addSpy).toHaveBeenCalledWith(
        'pointerdown',
        expect.any(Function),
        expect.objectContaining({ passive: true }),
      );
      expect(addSpy).toHaveBeenCalledWith(
        'pointermove',
        expect.any(Function),
        expect.objectContaining({ passive: false }),
      );
      expect(addSpy).toHaveBeenCalledWith(
        'pointerup',
        expect.any(Function),
        expect.objectContaining({ passive: true }),
      );
      expect(addSpy).toHaveBeenCalledWith(
        'pointercancel',
        expect.any(Function),
        expect.objectContaining({ passive: true }),
      );
      expect(addSpy).toHaveBeenCalledWith(
        'lostpointercapture',
        expect.any(Function),
        expect.objectContaining({ passive: true }),
      );
    });

    it('should set pointer capture on touch pointerdown', () => {
      setupTouchScrollListeners(gridContentEl, state, elements, controller.signal);

      gridContentEl.dispatchEvent(
        createPointerEvent('pointerdown', { clientX: 50, clientY: 200, pointerId: 1, pointerType: 'touch' }),
      );

      expect(state.activePointerId).toBe(1);
      expect(state.startY).toBe(200);
      expect(gridContentEl.setPointerCapture).toHaveBeenCalledWith(1);
    });

    it('should ignore mouse pointerdown events', () => {
      setupTouchScrollListeners(gridContentEl, state, elements, controller.signal);

      gridContentEl.dispatchEvent(
        createPointerEvent('pointerdown', { clientX: 50, clientY: 200, pointerId: 1, pointerType: 'mouse' }),
      );

      expect(state.activePointerId).toBeNull();
      expect(state.startY).toBeNull();
    });

    it('should ignore second touch while first is active', () => {
      setupTouchScrollListeners(gridContentEl, state, elements, controller.signal);

      gridContentEl.dispatchEvent(
        createPointerEvent('pointerdown', { clientX: 50, clientY: 200, pointerId: 1, pointerType: 'touch' }),
      );
      gridContentEl.dispatchEvent(
        createPointerEvent('pointerdown', { clientX: 100, clientY: 300, pointerId: 2, pointerType: 'touch' }),
      );

      expect(state.activePointerId).toBe(1);
      expect(state.startY).toBe(200);
    });

    it('should remove listeners when signal is aborted', () => {
      setupTouchScrollListeners(gridContentEl, state, elements, controller.signal);

      // Dispatch pointerdown and verify it updates state
      gridContentEl.dispatchEvent(
        createPointerEvent('pointerdown', { clientX: 50, clientY: 200, pointerId: 1, pointerType: 'touch' }),
      );
      expect(state.startY).toBe(200);

      controller.abort();

      setupTouchScrollListeners(gridContentEl, state, elements, new AbortController().signal);

      gridContentEl.dispatchEvent(
        createPointerEvent('pointerdown', { clientX: 50, clientY: 300, pointerId: 2, pointerType: 'touch' }),
      );
      expect(state.activePointerId).toBe(2);
      expect(state.startY).toBe(300);
    });

    it('should clean up state on pointercancel', () => {
      setupTouchScrollListeners(gridContentEl, state, elements, controller.signal);

      gridContentEl.dispatchEvent(
        createPointerEvent('pointerdown', { clientX: 50, clientY: 200, pointerId: 1, pointerType: 'touch' }),
      );
      expect(state.activePointerId).toBe(1);

      gridContentEl.dispatchEvent(createPointerEvent('pointercancel', { pointerId: 1, pointerType: 'touch' }));
      expect(state.activePointerId).toBeNull();
      expect(state.locked).toBe(false);
    });

    it('should clean up state on lostpointercapture', () => {
      setupTouchScrollListeners(gridContentEl, state, elements, controller.signal);

      gridContentEl.dispatchEvent(
        createPointerEvent('pointerdown', { clientX: 50, clientY: 200, pointerId: 1, pointerType: 'touch' }),
      );
      expect(state.activePointerId).toBe(1);

      gridContentEl.dispatchEvent(createPointerEvent('lostpointercapture', { pointerId: 1, pointerType: 'touch' }));
      expect(state.activePointerId).toBeNull();
      expect(state.locked).toBe(false);
    });
  });

  // #1062: wheel follows the browser's smooth-scrolling setting; middle-click hands over to autoscroll.
  describe('setupWheelScrollListeners', () => {
    let gridContentEl: HTMLElement;
    let fauxScrollbar: HTMLElement;
    let controller: AbortController;
    let frames: FrameRequestCallback[];

    beforeEach(() => {
      frames = [];
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => frames.push(cb));
      vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => (frames = []));
      gridContentEl = document.createElement('div');
      gridContentEl.style.setProperty('--tbw-animation-enabled', '1');
      document.body.append(gridContentEl);
      fauxScrollbar = document.createElement('div');
      let top = 0;
      Object.defineProperties(fauxScrollbar, {
        scrollTop: { get: () => top, set: (v: number) => (top = Math.min(1000, Math.max(0, v))) },
        scrollHeight: { value: 1400 },
        clientHeight: { value: 400 },
      });
      // Browser setting on: the native smooth scroll has not moved yet when scrollTo returns.
      fauxScrollbar.scrollTo = vi.fn() as typeof fauxScrollbar.scrollTo;
      controller = new AbortController();
      setupWheelScrollListeners(gridContentEl, { fauxScrollbar, scrollArea: null }, controller.signal);
    });

    afterEach(() => {
      controller.abort();
      gridContentEl.remove();
      vi.restoreAllMocks();
    });

    function wheel(deltaY: number, legacy?: number, deltaMode = 0): WheelEvent {
      const e = new WheelEvent('wheel', { deltaY, deltaMode, bubbles: true, cancelable: true });
      if (legacy !== undefined) Object.defineProperty(e, 'wheelDeltaY', { value: legacy });
      gridContentEl.dispatchEvent(e);
      return e;
    }

    it('animates a notched wheel', () => {
      const e = wheel(100, -120);
      expect(e.defaultPrevented).toBe(true);
      expect(fauxScrollbar.scrollTo).toHaveBeenCalledWith({ top: 100, behavior: 'smooth' });
      expect(fauxScrollbar.scrollTop).toBe(0);
      expect(frames).toHaveLength(1);
    });

    it('converts line deltas to pixels and treats them as notches', () => {
      wheel(3, undefined, 1);
      expect(fauxScrollbar.scrollTo).toHaveBeenCalledWith({ top: 120, behavior: 'smooth' });
    });

    it('writes touchpad and unclassifiable deltas 1:1', () => {
      expect(wheel(7, -21).defaultPrevented).toBe(true); // touchpad: wheelDelta === -3 × delta
      expect(fauxScrollbar.scrollTop).toBe(7);
      wheel(5); // no legacy delta (e.g. a synthetic event)
      expect(fauxScrollbar.scrollTop).toBe(12);
      expect(fauxScrollbar.scrollTo).not.toHaveBeenCalled();
      expect(frames).toHaveLength(0);
    });

    it('is instant under reduced motion', () => {
      gridContentEl.style.setProperty('--tbw-animation-enabled', '0');
      wheel(100, -120);
      expect(fauxScrollbar.scrollTop).toBe(100);
      expect(frames).toHaveLength(0);
    });

    it('keeps the wheel while animating, and hands it to the page once settled at the edge', () => {
      fauxScrollbar.scrollTop = 1000;
      expect(wheel(100, -120).defaultPrevented).toBe(false);
      expect(wheel(-100, 120).defaultPrevented).toBe(true);
      // Still at the bottom edge (animation pending), but the wheel belongs to the grid.
      expect(fauxScrollbar.scrollTop).toBe(1000);
      expect(wheel(100, -120).defaultPrevented).toBe(true);
    });

    it('a pointerdown interrupts a running animation', () => {
      wheel(100, -120);
      expect(frames).toHaveLength(1);
      gridContentEl.dispatchEvent(createPointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse' }));
      expect(frames).toHaveLength(0);
    });
  });

  describe('setupMiddleClickAutoscroll', () => {
    let host: HTMLElement;
    let viewport: HTMLElement;
    let cell: HTMLElement;
    let fauxScrollbar: HTMLElement;
    let controller: AbortController;

    beforeEach(() => {
      viewport = document.createElement('div');
      viewport.className = 'rows-viewport';
      cell = document.createElement('div');
      viewport.append(cell);
      host = document.createElement('div');
      host.append(viewport);
      document.body.append(host);
      // The cover scroller: plenty of room once active.
      Object.defineProperties(viewport, {
        scrollTop: { value: 0, writable: true },
        scrollLeft: { value: 0, writable: true },
      });
      fauxScrollbar = document.createElement('div');
      Object.defineProperties(fauxScrollbar, {
        scrollTop: { value: 500, writable: true },
        scrollHeight: { value: 10_000, configurable: true },
        clientHeight: { value: 400 },
      });
      controller = new AbortController();
      setupMiddleClickAutoscroll(host, viewport, { fauxScrollbar, scrollArea: null }, controller.signal);
    });

    afterEach(() => {
      controller.abort();
      host.remove();
      vi.useRealTimers();
    });

    function press(target: Element, button = 1): void {
      target.dispatchEvent(
        new PointerEvent('pointerdown', { button, pointerType: 'mouse', bubbles: true, cancelable: true }),
      );
    }

    it('turns the viewport into a centred scroller and forwards its movement to the rows', () => {
      press(cell);
      expect(viewport.dataset.autoscroll).toBe('y');
      expect(viewport.scrollTop).toBe(2000);
      viewport.scrollTop = 2150;
      viewport.dispatchEvent(new Event('scroll'));
      expect(fauxScrollbar.scrollTop).toBe(650);
      viewport.scrollTop = 2100;
      viewport.dispatchEvent(new Event('scroll'));
      expect(fauxScrollbar.scrollTop).toBe(600);
      // Recentres far from the middle so it never runs out.
      viewport.scrollTop = 3200;
      viewport.dispatchEvent(new Event('scroll'));
      expect(fauxScrollbar.scrollTop).toBe(1700);
      expect(viewport.scrollTop).toBe(2000);
    });

    it('any other input removes the cover', () => {
      press(cell);
      window.dispatchEvent(new KeyboardEvent('keydown'));
      expect(viewport.dataset.autoscroll).toBeUndefined();
      press(cell);
      document.body.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }));
      expect(viewport.dataset.autoscroll).toBeUndefined();
    });

    it('ignores other buttons, links and editors, and grids with nothing to scroll', () => {
      press(cell, 0);
      expect(viewport.dataset.autoscroll).toBeUndefined();
      const link = document.createElement('a');
      cell.append(link);
      press(link);
      expect(viewport.dataset.autoscroll).toBeUndefined();
      Object.defineProperty(fauxScrollbar, 'scrollHeight', { value: 400 });
      press(cell);
      expect(viewport.dataset.autoscroll).toBeUndefined();
    });

    it('ignores a nested grid and controls inside shadow roots', () => {
      const nested = document.createElement('div');
      nested.setAttribute('data-tbw-grid', '');
      const nestedHeader = document.createElement('div');
      nested.append(nestedHeader);
      cell.append(nested);
      press(nestedHeader);
      expect(viewport.dataset.autoscroll).toBeUndefined();
      // A link in a cell renderer's shadow root: the event is retargeted to the renderer.
      const renderer = document.createElement('div');
      const link = document.createElement('a');
      renderer.attachShadow({ mode: 'open' }).append(link);
      cell.append(renderer);
      link.dispatchEvent(
        new PointerEvent('pointerdown', { button: 1, pointerType: 'mouse', bubbles: true, composed: true }),
      );
      expect(viewport.dataset.autoscroll).toBeUndefined();
      // Positive control.
      press(cell);
      expect(viewport.dataset.autoscroll).toBe('y');
    });

    it('where the browser does not autoscroll, moving away removes the cover', () => {
      vi.useFakeTimers();
      press(cell);
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: 30, clientY: 0 }));
      expect(viewport.dataset.autoscroll).toBe('y');
      vi.advanceTimersByTime(150);
      expect(viewport.dataset.autoscroll).toBeUndefined();
    });

    it('keeps the cover once autoscroll moves, and makes it inert', () => {
      vi.useFakeTimers();
      press(cell);
      expect(viewport.dataset.autoscroll).toBe('y');
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: 100, clientY: 0 }));
      viewport.scrollTop = 2010;
      viewport.dispatchEvent(new Event('scroll'));
      vi.advanceTimersByTime(150);
      expect(viewport.dataset.autoscroll).toBe('y inert');
    });

    it("a previous press's pending check never ends the next press", () => {
      vi.useFakeTimers();
      press(cell);
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: 30, clientY: 0 }));
      vi.advanceTimersByTime(100);
      press(cell); // a new gesture within 150 ms
      vi.advanceTimersByTime(100);
      expect(viewport.dataset.autoscroll).toBe('y');
    });

    it('a move inside the autoscroll dead zone keeps the cover', () => {
      vi.useFakeTimers();
      press(cell);
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: 12, clientY: 0 }));
      vi.advanceTimersByTime(500);
      expect(viewport.dataset.autoscroll).toBe('y');
    });

    it('releasing a hold-and-drag autoscroll removes the cover; a click-then-move release does not', () => {
      const release = () => window.dispatchEvent(new PointerEvent('pointerup', { button: 1 }));
      press(cell);
      release(); // click-then-move: released before any scrolling
      expect(viewport.dataset.autoscroll).toBe('y');
      viewport.scrollTop = 2050;
      viewport.dispatchEvent(new Event('scroll'));
      release(); // released after scrolling: the browser's autoscroll is over
      expect(viewport.dataset.autoscroll).toBeUndefined();
    });
  });
});

/**
 * Helper to create pointer events for testing.
 */
function createPointerEvent(
  type: string,
  opts: { clientX?: number; clientY?: number; pointerId: number; pointerType: string },
): PointerEvent {
  return new PointerEvent(type, {
    clientX: opts.clientX ?? 0,
    clientY: opts.clientY ?? 0,
    pointerId: opts.pointerId,
    pointerType: opts.pointerType,
    bubbles: true,
    cancelable: true,
  });
}
