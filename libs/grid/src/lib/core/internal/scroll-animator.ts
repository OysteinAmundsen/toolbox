/**
 * Smooth-or-instant scrolling for stepped input — wheel notches and key presses (#1062).
 *
 * The grid positions rows itself, so stepped input that goes through its own code
 * loses the browser's smooth-scrolling setting. This module restores it:
 *
 * - **Motion preference:** `--tbw-animation-enabled: 0` (reduced motion, `animation.mode: 'off'`) → instant.
 * - **Browser setting:** no media query exists, but `scrollTo({ behavior: 'smooth' })` honours it and
 *   its result can be read synchronously — already at the target means the setting is off.
 *
 * When both allow it, a critically damped spring follows the target. Its time constant follows the
 * step cadence (slow steps glide, fast steps tighten up), it never trails more than one viewport, and
 * it integrates real elapsed time so a slow renderer gets fewer, larger steps rather than slow motion.
 * Any other writer of the scroll position (scrollbar drag, touch, a programmatic jump) wins: the next
 * frame sees a position it did not write and yields.
 */
import { isRTL } from './utils';

/** `false` under reduced motion (default `animation.mode`) or `animation.mode: 'off'`. */
export const isMotionEnabled = (el: Element): boolean =>
  getComputedStyle(el).getPropertyValue('--tbw-animation-enabled').trim() !== '0';

export interface ScrollAnimator {
  /** The pending target while an animation runs, otherwise `undefined`. */
  readonly target: number | undefined;
  /** Runs once when a running animation lands. Cleared by the next `to`/`by`/`stop` or when it yields. */
  settle?: () => void;
  /** Scroll to `to` (native units). Instant unless `smooth` and the browser's setting is on. */
  to(to: number, smooth: boolean): void;
  /** Scroll by `delta`; a reversal drops the remaining distance. */
  by(delta: number, smooth: boolean): void;
  stop(): void;
}

const animators = new WeakMap<HTMLElement, ScrollAnimator>();

/** The animator for a scroller (one per element, so wheel and keyboard share its state). */
export function getScrollAnimator(el: HTMLElement, horizontal = false): ScrollAnimator {
  let animator = animators.get(el);
  if (!animator) animators.set(el, (animator = createScrollAnimator(el, horizontal)));
  return animator;
}

function createScrollAnimator(el: HTMLElement, horizontal: boolean): ScrollAnimator {
  const key = horizontal ? 'scrollLeft' : 'scrollTop';
  // Keep the position in a variable: Chromium/WebKit round `scrollTop` at DPR 1, so `+= 0.4` never moves.
  let raf = 0;
  let pos = 0;
  let target = 0;
  let velocity = 0;
  let last = 0;
  let written = 0;
  let lastStep = 0;
  let omega = 1 / 35;

  const clamp = (n: number): number => {
    const max = horizontal ? el.scrollWidth - el.clientWidth : el.scrollHeight - el.clientHeight;
    return horizontal && isRTL(el) ? Math.min(0, Math.max(-max, n)) : Math.min(max, Math.max(0, n));
  };

  const tick = (now: number): void => {
    raf = 0;
    // Something else scrolled since our last write: yield to it.
    if (Math.abs(el[key] - written) > 1) return void (api.settle = undefined);
    // rAF timestamps can precede the event's `performance.now()`.
    const dt = Math.max(0, now - last);
    last = now;
    const span = horizontal ? el.clientWidth : el.clientHeight;
    pos = Math.min(Math.max(pos, target - span), target + span);
    const x = pos - target;
    const c = velocity + omega * x;
    const k = Math.exp(-omega * dt);
    pos = target + (x + c * dt) * k;
    velocity = (velocity - omega * c * dt) * k;
    if (Math.abs(target - pos) < 0.5 && Math.abs(velocity) < 0.02) {
      el[key] = target;
      const settle = api.settle;
      api.settle = undefined;
      settle?.();
      return;
    }
    el[key] = pos;
    written = el[key];
    raf = requestAnimationFrame(tick);
  };

  const api: ScrollAnimator = {
    get target() {
      return raf ? target : undefined;
    },
    to(to, smooth) {
      api.settle = undefined;
      if (!smooth) {
        api.stop();
        el[key] = to;
        return;
      }
      const now = performance.now();
      omega = 1 / Math.max(12, Math.min(35, (now - lastStep) / 2));
      lastStep = now;
      const next = clamp(to);
      // Reversing (a wheel turned back, Ctrl+Home during Ctrl+End): drop the old momentum.
      if (raf && Math.sign(next - pos) !== Math.sign(target - pos)) velocity = 0;
      target = next;
      if (raf) return;
      const from = el[key];
      el.scrollTo({ [horizontal ? 'left' : 'top']: target, behavior: 'smooth' });
      // Smooth scrolling is off in the browser: the jump already happened.
      if (Math.abs(el[key] - target) < 1) return;
      el[key] = from; // aborts the native animation; the spring takes over
      pos = from;
      velocity = 0;
      written = el[key];
      last = now;
      raf = requestAnimationFrame(tick);
    },
    by(delta, smooth) {
      // A reversal also drops the distance still to go; `to()` resets the momentum.
      if (raf && Math.sign(delta) !== Math.sign(target - pos)) target = pos;
      // Smooth steps accumulate on the pending target; an instant step stays 1:1 from where it is.
      api.to((raf && smooth ? target : el[key]) + delta, smooth);
    },
    stop() {
      cancelAnimationFrame(raf);
      raf = 0;
      api.settle = undefined;
    },
  };
  return api;
}
