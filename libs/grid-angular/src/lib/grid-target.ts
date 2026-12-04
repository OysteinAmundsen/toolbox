import { afterNextRender, DestroyRef, effect, ElementRef, inject, untracked, type Signal } from '@angular/core';
import type { DataGridElement } from '@toolbox-web/grid';

/**
 * A grid the feature accessors can act on: the `<tbw-grid>` element, an
 * `ElementRef` to it, or the `Grid` directive instance (through its `element`).
 *
 * @since 2.7.0
 */
export type GridTargetSource = HTMLElement | ElementRef<HTMLElement> | { readonly element: HTMLElement };

/**
 * Accepted ways to identify the grid an `injectGrid*()` feature accessor acts on.
 *
 * - A CSS selector, looked up inside the calling component's host element.
 * - A {@link GridTargetSource}: the element, an `ElementRef`, or the `Grid` directive.
 * - A `Signal` of either, such as `viewChild(Grid)` or `viewChild('grid', { read: ElementRef })`.
 *   It is read on every call, so a grid rendered later (`@if`, `@defer`) is picked up.
 *
 * @since 2.7.0
 */
export type GridTarget = string | GridTargetSource | Signal<GridTargetSource | null | undefined>;

/**
 * Resolve `target` to a grid element. Selectors are scoped to `host`.
 *
 * @internal
 */
export function resolveGridTarget<TRow = unknown>(target: GridTarget, host: HTMLElement): DataGridElement<TRow> | null {
  if (typeof target === 'string') return host.querySelector(target) as DataGridElement<TRow> | null;
  const source = typeof target === 'function' ? target() : target;
  if (!source) return null;
  if ('nativeElement' in source) return (source.nativeElement as DataGridElement<TRow> | null) ?? null;
  if ('element' in source) return (source.element as DataGridElement<TRow> | null) ?? null;
  return source as DataGridElement<TRow>;
}

/**
 * Shared grid discovery for the feature accessors. Must run in an injection context.
 *
 * Returns `getGrid`, which resolves `target` on each call and runs `bind` whenever
 * the resolved grid changes. The cleanup `bind` returns runs before the next bind,
 * when the target resolves to no grid, and on destroy.
 *
 * - Selector targets keep the first match, and a `MutationObserver` on the host
 *   discovers a grid rendered after the first render.
 * - Signal targets are tracked by an `effect`, so `viewChild(Grid)` rebinds as
 *   the grid is created or destroyed.
 *
 * @internal
 */
export function injectGridTarget<TRow = unknown>(
  target: GridTarget,
  bind: (grid: DataGridElement<TRow>) => (() => void) | void,
): () => DataGridElement<TRow> | null {
  const host = inject(ElementRef).nativeElement as HTMLElement;
  const destroyRef = inject(DestroyRef);
  const isSelector = typeof target === 'string';
  let current: DataGridElement<TRow> | null = null;
  let cleanup: (() => void) | void;
  let destroyed = false;

  const getGrid = (): DataGridElement<TRow> | null => {
    if (current && isSelector) return current;
    const grid = resolveGridTarget<TRow>(target, host);
    if (grid !== current && !destroyed) {
      cleanup?.();
      cleanup = undefined;
      current = grid;
      if (grid) cleanup = bind(grid);
    }
    return grid;
  };

  destroyRef.onDestroy(() => {
    destroyed = true;
    cleanup?.();
    cleanup = undefined;
  });

  if (typeof target === 'function') {
    effect(() => {
      target();
      untracked(getGrid);
    });
  }

  afterNextRender(() => {
    if (getGrid() || !isSelector) return;
    const observer = new MutationObserver(() => {
      if (getGrid()) observer.disconnect();
    });
    observer.observe(host, { childList: true, subtree: true });
    destroyRef.onDestroy(() => observer.disconnect());
  });

  return getGrid;
}

/**
 * Run `onReady` once `grid.ready()` resolves. When the plugin named `pluginName`
 * is not attached yet, waits one macrotask: the `Grid` directive applies
 * `gridConfig` in an effect + microtask that can land after `ready()`.
 * Returns a cancel function.
 *
 * @internal
 */
export function onGridPluginReady(
  grid: DataGridElement,
  pluginName: Parameters<DataGridElement['getPluginByName']>[0],
  onReady: () => void,
): () => void {
  let live = true;
  grid.ready?.().then(() => {
    if (!live) return;
    if (grid.getPluginByName(pluginName)) onReady();
    else
      setTimeout(() => {
        if (live) onReady();
      }, 0);
  });
  return () => {
    live = false;
  };
}
