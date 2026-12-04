/**
 * Tests for the grid-target helpers shared by the feature accessors (#891).
 *
 * @vitest-environment happy-dom
 */
import '@angular/compiler';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let host: HTMLElement;
let destroyCallbacks: Array<() => void> = [];
let afterNextRenderCallbacks: Array<() => void> = [];
let effectCallbacks: Array<() => void> = [];

vi.mock('@angular/core', async () => {
  const actual = await vi.importActual<typeof import('@angular/core')>('@angular/core');
  return {
    ...actual,
    inject: (token: unknown) =>
      token === actual.ElementRef
        ? { nativeElement: host }
        : { onDestroy: (cb: () => void) => destroyCallbacks.push(cb) },
    afterNextRender: (cb: () => void) => afterNextRenderCallbacks.push(cb),
    effect: (cb: () => void) => {
      effectCallbacks.push(cb);
      cb();
    },
  };
});

import { ElementRef, signal } from '@angular/core';
import type { DataGridElement } from '@toolbox-web/grid';
import { injectGridTarget, onGridPluginReady, resolveGridTarget, type GridTargetSource } from './grid-target';

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function createGrid(id?: string, plugin: unknown = {}): DataGridElement {
  const grid = document.createElement('tbw-grid');
  if (id) grid.id = id;
  Object.assign(grid, {
    ready: vi.fn(() => Promise.resolve()),
    getPluginByName: vi.fn(() => plugin),
  });
  return grid as DataGridElement;
}

function trackBinds() {
  const bound: Array<DataGridElement | null> = [];
  const released: DataGridElement[] = [];
  const bind = vi.fn((grid: DataGridElement) => {
    bound.push(grid);
    return () => released.push(grid);
  });
  return { bind, bound, released };
}

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  destroyCallbacks = [];
  afterNextRenderCallbacks = [];
  effectCallbacks = [];
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('resolveGridTarget', () => {
  it('scopes selectors to the host', () => {
    const outside = createGrid('g');
    document.body.appendChild(outside);
    expect(resolveGridTarget('#g', host)).toBeNull();

    const inside = createGrid('g');
    host.appendChild(inside);
    expect(resolveGridTarget('#g', host)).toBe(inside);
  });

  it('accepts the element, an ElementRef, the Grid directive and signals of them', () => {
    const grid = createGrid();
    expect(resolveGridTarget(grid, host)).toBe(grid);
    expect(resolveGridTarget(new ElementRef(grid), host)).toBe(grid);
    expect(resolveGridTarget({ element: grid }, host)).toBe(grid);
    expect(resolveGridTarget(signal<GridTargetSource | undefined>({ element: grid }), host)).toBe(grid);
    expect(resolveGridTarget(signal<GridTargetSource | undefined>(undefined), host)).toBeNull();
  });
});

describe('injectGridTarget', () => {
  it('keeps the first selector match and binds it once', () => {
    const first = createGrid();
    host.appendChild(first);
    const { bind } = trackBinds();
    const getGrid = injectGridTarget('tbw-grid', bind);
    expect(getGrid()).toBe(first);

    host.prepend(createGrid());
    expect(getGrid()).toBe(first);
    expect(getGrid()).toBe(first);
    expect(bind).toHaveBeenCalledOnce();
  });

  it('discovers a selector match rendered after the first render, then stops observing', async () => {
    const { bind, bound } = trackBinds();
    injectGridTarget('tbw-grid', bind);
    afterNextRenderCallbacks.forEach((cb) => cb());

    const grid = createGrid();
    host.appendChild(grid);
    await flush();
    expect(bound).toEqual([grid]);

    host.appendChild(createGrid());
    await flush();
    expect(bind).toHaveBeenCalledOnce();
  });

  it('disconnects the selector observer on destroy', async () => {
    const { bind } = trackBinds();
    injectGridTarget('tbw-grid', bind);
    afterNextRenderCallbacks.forEach((cb) => cb());
    destroyCallbacks.forEach((cb) => cb());

    host.appendChild(createGrid());
    await flush();
    expect(bind).not.toHaveBeenCalled();
  });

  it('rebinds when a signal target changes, and releases when it clears', () => {
    const a = createGrid();
    const b = createGrid();
    const target = signal<GridTargetSource | undefined>(undefined);
    const { bind, bound, released } = trackBinds();
    const getGrid = injectGridTarget(target, bind);
    expect(bind).not.toHaveBeenCalled();

    target.set({ element: a });
    effectCallbacks.forEach((cb) => cb());
    expect(bound).toEqual([a]);

    target.set(new ElementRef(b));
    expect(getGrid()).toBe(b);
    expect(released).toEqual([a]);
    expect(bound).toEqual([a, b]);

    target.set(undefined);
    effectCallbacks.forEach((cb) => cb());
    expect(released).toEqual([a, b]);
  });

  it('binds a static element target after the first render and releases it on destroy', () => {
    const grid = createGrid();
    const { bind, bound, released } = trackBinds();
    const getGrid = injectGridTarget(grid, bind);
    afterNextRenderCallbacks.forEach((cb) => cb());
    expect(bound).toEqual([grid]);

    destroyCallbacks.forEach((cb) => cb());
    expect(released).toEqual([grid]);
    expect(getGrid()).toBe(grid);
    expect(bind).toHaveBeenCalledOnce();
  });
});

describe('onGridPluginReady', () => {
  it('runs after ready() when the plugin is attached', async () => {
    const onReady = vi.fn();
    onGridPluginReady(createGrid(), 'export', onReady);
    await Promise.resolve();
    expect(onReady).toHaveBeenCalledOnce();
  });

  it('defers one macrotask when the plugin is not attached yet', async () => {
    const onReady = vi.fn();
    onGridPluginReady(createGrid(undefined, null), 'export', onReady);
    await Promise.resolve();
    expect(onReady).not.toHaveBeenCalled();
    await flush();
    expect(onReady).toHaveBeenCalledOnce();
  });

  it('does nothing once cancelled', async () => {
    const early = vi.fn();
    onGridPluginReady(createGrid(), 'export', early)();
    const deferred = vi.fn();
    const cancel = onGridPluginReady(createGrid(undefined, null), 'export', deferred);
    await Promise.resolve();
    cancel();
    await flush();
    expect(early).not.toHaveBeenCalled();
    expect(deferred).not.toHaveBeenCalled();
  });
});
