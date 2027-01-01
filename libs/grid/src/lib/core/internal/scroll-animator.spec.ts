import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getScrollAnimator, isMotionEnabled } from './scroll-animator';

/** A vertical scroller whose `scrollTo` honours (or ignores) a browser smooth-scrolling setting. */
function createScroller(smoothSetting: boolean, max = 10_000, viewport = 400) {
  const el = document.createElement('div');
  let top = 0;
  Object.defineProperties(el, {
    scrollTop: {
      get: () => top,
      // Browsers clamp and round writes; rounding is what makes `+= 0.4` a no-op.
      set: (v: number) => (top = Math.round(Math.min(max, Math.max(0, v)))),
    },
    scrollHeight: { value: max + viewport },
    clientHeight: { value: viewport },
  });
  // Setting on: the native animation has not moved yet when `scrollTo` returns.
  el.scrollTo = vi.fn((options?: ScrollToOptions | number) => {
    if (!smoothSetting && typeof options === 'object') el.scrollTop = options.top ?? top;
  }) as typeof el.scrollTo;
  return el;
}

describe('scroll-animator', () => {
  let frames: FrameRequestCallback[];
  let now: number;

  /** Advance the clock by `dt` ms and run the queued animation frame. */
  const frame = (dt = 16): void => {
    now += dt;
    frames.splice(0).forEach((cb) => cb(now));
  };
  /** Run frames until the animation settles; returns how many it took. */
  const settle = (dt = 16): number => {
    let n = 0;
    while (frames.length && n < 500) {
      frame(dt);
      n++;
    }
    return n;
  };

  beforeEach(() => {
    frames = [];
    now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => frames.push(cb));
    vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => (frames = []));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('jumps instantly when not smooth', () => {
    const el = createScroller(true);
    getScrollAnimator(el).by(100, false);
    expect(el.scrollTop).toBe(100);
    expect(el.scrollTo).not.toHaveBeenCalled();
    expect(frames).toHaveLength(0);
  });

  it("follows the browser's setting: off → the native jump stands, no animation", () => {
    const el = createScroller(false);
    getScrollAnimator(el).by(100, true);
    expect(el.scrollTop).toBe(100);
    expect(el.scrollTo).toHaveBeenCalledWith({ top: 100, behavior: 'smooth' });
    expect(frames).toHaveLength(0);
  });

  it('setting on: moves from the next frame, over several frames, and lands exactly on target', () => {
    const el = createScroller(true);
    const animator = getScrollAnimator(el);
    animator.by(100, true);
    // The native animation is aborted; nothing moved yet.
    expect(el.scrollTop).toBe(0);
    expect(animator.target).toBe(100);
    frame();
    expect(el.scrollTop).toBeGreaterThan(0);
    expect(el.scrollTop).toBeLessThan(100);
    expect(settle()).toBeGreaterThan(3);
    expect(el.scrollTop).toBe(100);
    expect(animator.target).toBeUndefined();
  });

  it('accumulates steps, tightens up for fast steps and clamps to the scroll range', () => {
    const el = createScroller(true, 500);
    const animator = getScrollAnimator(el);
    for (let i = 0; i < 10; i++) {
      animator.by(100, true);
      frame(10);
    }
    expect(animator.target).toBe(500);
    // Fast cadence → short time constant: done well within ~150 ms of the last step.
    expect(settle(10)).toBeLessThanOrEqual(15);
    expect(el.scrollTop).toBe(500);
  });

  it('never trails more than one viewport behind the target', () => {
    const el = createScroller(true, 100_000, 400);
    const animator = getScrollAnimator(el);
    animator.to(50_000, true);
    frame();
    expect(50_000 - el.scrollTop).toBeLessThanOrEqual(400);
  });

  it('a slow renderer gets fewer, larger steps, not slow motion', () => {
    const fast = getScrollAnimator(createScroller(true));
    const slowEl = createScroller(true);
    const slow = getScrollAnimator(slowEl);
    fast.by(100, true);
    const fastFrames = settle(16);
    slow.by(100, true);
    const slowFrames = settle(100);
    expect(slowFrames).toBeLessThan(fastFrames);
    expect(slowFrames * 100).toBeLessThan(fastFrames * 16 * 2);
    expect(slowEl.scrollTop).toBe(100);
  });

  it('reversing direction drops the remaining distance and turns on the next frame', () => {
    const el = createScroller(true);
    const animator = getScrollAnimator(el);
    animator.by(300, true);
    frame();
    frame();
    const at = el.scrollTop;
    animator.by(-100, true);
    expect(animator.target).toBeLessThan(at);
    frame();
    expect(el.scrollTop).toBeLessThan(at);
    settle();
    expect(el.scrollTop).toBe(animator.target ?? el.scrollTop);
  });

  it('yields to any other writer of the scroll position', () => {
    const el = createScroller(true);
    const animator = getScrollAnimator(el);
    const landed = vi.fn();
    animator.by(300, true);
    animator.settle = landed;
    frame();
    el.scrollTop = 5000; // scrollbar drag, touch, programmatic jump…
    frame();
    expect(el.scrollTop).toBe(5000);
    expect(frames).toHaveLength(0);
    expect(landed).not.toHaveBeenCalled();
  });

  it('calls `settle` once when it lands; a new step clears it', () => {
    const el = createScroller(true);
    const animator = getScrollAnimator(el);
    const first = vi.fn();
    animator.to(200, true);
    animator.settle = first;
    animator.to(300, true);
    const second = vi.fn();
    animator.settle = second;
    settle();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('an instant step during an animation moves 1:1 from where it is, not from the target', () => {
    const el = createScroller(true);
    const animator = getScrollAnimator(el);
    animator.by(100, true);
    animator.by(7, false); // a touchpad event right after a notch
    expect(el.scrollTop).toBe(7);
    expect(animator.target).toBeUndefined();
  });

  it('a direct target in the other direction drops the old momentum (Ctrl+Home during Ctrl+End)', () => {
    const el = createScroller(true);
    const animator = getScrollAnimator(el);
    animator.to(300, true);
    frame();
    frame();
    const at = el.scrollTop;
    animator.to(0, true);
    frame();
    expect(el.scrollTop).toBeLessThan(at);
  });

  it('stop() cancels the animation where it is', () => {
    const el = createScroller(true);
    const animator = getScrollAnimator(el);
    animator.by(300, true);
    frame();
    const at = el.scrollTop;
    animator.stop();
    frame();
    expect(el.scrollTop).toBe(at);
    expect(animator.target).toBeUndefined();
  });

  it('clamps a horizontal RTL scroller to its signed range', () => {
    const el = document.createElement('div');
    el.style.direction = 'rtl';
    document.body.append(el);
    let left = 0;
    Object.defineProperties(el, {
      scrollLeft: { get: () => left, set: (v: number) => (left = Math.min(0, Math.max(-600, v))) },
      scrollWidth: { value: 1000 },
      clientWidth: { value: 400 },
    });
    el.scrollTo = vi.fn() as typeof el.scrollTo;
    const animator = getScrollAnimator(el, true);
    animator.by(-5000, true);
    expect(animator.target).toBe(-600);
    settle();
    expect(el.scrollLeft).toBe(-600);
    el.remove();
  });

  it('isMotionEnabled reads --tbw-animation-enabled', () => {
    const host = document.createElement('div');
    document.body.append(host);
    host.style.setProperty('--tbw-animation-enabled', '1');
    expect(isMotionEnabled(host)).toBe(true);
    host.style.setProperty('--tbw-animation-enabled', '0');
    expect(isMotionEnabled(host)).toBe(false);
    host.remove();
  });
});
