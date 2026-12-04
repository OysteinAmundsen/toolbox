/**
 * Tests for the useGridOverlay hook (#251).
 *
 * @vitest-environment happy-dom
 */
import type { DataGridElement } from '@toolbox-web/grid';
import { createElement, useRef, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DataGridRef } from './data-grid';
import type { GridTarget } from './grid-element-context';
import { useGridOverlay } from './use-grid-overlay';

// #region Test harness

type FakeGrid = DataGridElement & {
  registerExternalFocusContainer: ReturnType<typeof vi.fn>;
  unregisterExternalFocusContainer: ReturnType<typeof vi.fn>;
};

function createFakeGrid(): FakeGrid {
  const el = document.createElement('tbw-grid') as DataGridElement;
  return Object.assign(el, {
    registerExternalFocusContainer: vi.fn(),
    unregisterExternalFocusContainer: vi.fn(),
  });
}

interface MountResult {
  panel: HTMLDivElement;
  container: HTMLDivElement;
  rerender: (open: boolean) => void;
  unmount: () => void;
}

function mountOverlay(
  grid: FakeGrid,
  initialOpen: boolean,
  gridElement: Exclude<GridTarget, string> = grid,
  panelParent: HTMLElement = document.body,
): MountResult {
  const container = document.createElement('div');
  document.body.appendChild(container);
  if (!grid.isConnected) document.body.appendChild(grid);
  const panel = document.createElement('div');
  // Simulate a portal: panel lives at <body>, but its ref is shared with
  // the React component that uses the hook. We pass `gridElement` to bypass
  // the closest('tbw-grid') resolution.
  panelParent.appendChild(panel);

  let setOpen: ((value: boolean) => void) | null = null;

  function TestComponent({ open }: { open: boolean }) {
    const panelRef = useRef<HTMLDivElement | null>(panel);
    useGridOverlay(panelRef as RefObject<HTMLElement | null>, { open, gridElement });
    return null;
  }

  const root = createRoot(container);
  flushSync(() => root.render(createElement(TestComponent, { open: initialOpen })));
  setOpen = (value) => flushSync(() => root.render(createElement(TestComponent, { open: value })));

  return {
    panel,
    container,
    rerender: (open) => setOpen?.(open),
    unmount: () => {
      flushSync(() => root.unmount());
      container.remove();
      panel.remove();
    },
  };
}

// #endregion

describe('useGridOverlay', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('registers the panel on mount when open=true', () => {
    const grid = createFakeGrid();
    const { panel, unmount } = mountOverlay(grid, true);

    expect(grid.registerExternalFocusContainer).toHaveBeenCalledTimes(1);
    expect(grid.registerExternalFocusContainer).toHaveBeenCalledWith(panel);
    expect(grid.unregisterExternalFocusContainer).not.toHaveBeenCalled();

    unmount();
  });

  it('resolves an explicit grid element ref when the panel is outside the grid DOM', () => {
    const grid = createFakeGrid();
    const gridRef: RefObject<DataGridRef | null> = {
      current: { element: grid as DataGridElement } as DataGridRef,
    };
    const { panel, unmount } = mountOverlay(grid, true, gridRef);

    expect(grid.registerExternalFocusContainer).toHaveBeenCalledWith(panel);

    unmount();
  });

  it('does not fall back to the panel grid while an explicit ref is unresolved', () => {
    const grid = createFakeGrid();
    const gridRef: RefObject<DataGridRef | null> = { current: null };
    document.body.appendChild(grid);
    const { unmount } = mountOverlay(grid, true, gridRef, grid);

    expect(grid.registerExternalFocusContainer).not.toHaveBeenCalled();

    unmount();
  });

  it('registers the panel when its explicit ref becomes available', async () => {
    const grid = createFakeGrid();
    const gridRef: RefObject<DataGridRef | null> = { current: null };
    const { panel, unmount } = mountOverlay(grid, true, gridRef);

    gridRef.current = { element: grid } as DataGridRef;
    document.body.appendChild(grid);
    await vi.waitFor(() => expect(grid.registerExternalFocusContainer).toHaveBeenCalledWith(panel));

    unmount();
  });

  it('does not register when open=false', () => {
    const grid = createFakeGrid();
    const { unmount } = mountOverlay(grid, false);

    expect(grid.registerExternalFocusContainer).not.toHaveBeenCalled();
    expect(grid.unregisterExternalFocusContainer).not.toHaveBeenCalled();

    unmount();
  });

  it('unregisters on unmount when previously open', () => {
    const grid = createFakeGrid();
    const { panel, unmount } = mountOverlay(grid, true);

    unmount();

    expect(grid.unregisterExternalFocusContainer).toHaveBeenCalledTimes(1);
    expect(grid.unregisterExternalFocusContainer).toHaveBeenCalledWith(panel);
  });

  it('registers/unregisters as open toggles', () => {
    const grid = createFakeGrid();
    const { panel, rerender, unmount } = mountOverlay(grid, true);

    expect(grid.registerExternalFocusContainer).toHaveBeenCalledTimes(1);

    rerender(false);
    expect(grid.unregisterExternalFocusContainer).toHaveBeenCalledTimes(1);
    expect(grid.unregisterExternalFocusContainer).toHaveBeenCalledWith(panel);

    rerender(true);
    expect(grid.registerExternalFocusContainer).toHaveBeenCalledTimes(2);

    unmount();
    expect(grid.unregisterExternalFocusContainer).toHaveBeenCalledTimes(2);
  });

  it('unregisters and re-registers an explicit grid target across disconnect and reconnect', async () => {
    const grid = createFakeGrid();
    const { unmount } = mountOverlay(grid, true);

    expect(grid.registerExternalFocusContainer).toHaveBeenCalledTimes(1);

    grid.remove();
    await vi.waitFor(() => expect(grid.unregisterExternalFocusContainer).toHaveBeenCalledTimes(1));
    expect(grid.registerExternalFocusContainer).toHaveBeenCalledTimes(1);

    document.body.appendChild(grid);
    await vi.waitFor(() => expect(grid.registerExternalFocusContainer).toHaveBeenCalledTimes(2));

    unmount();
    expect(grid.unregisterExternalFocusContainer).toHaveBeenCalledTimes(2);
  });

  it('falls back to closest("tbw-grid") when gridElement option is omitted', () => {
    const grid = createFakeGrid();
    document.body.appendChild(grid);
    const panel = document.createElement('div');
    grid.appendChild(panel);

    const container = document.createElement('div');
    document.body.appendChild(container);

    function TestComponent() {
      const panelRef = useRef<HTMLDivElement | null>(panel);
      useGridOverlay(panelRef as RefObject<HTMLElement | null>);
      return null;
    }

    const root = createRoot(container);
    flushSync(() => root.render(createElement(TestComponent)));

    expect(grid.registerExternalFocusContainer).toHaveBeenCalledWith(panel);

    flushSync(() => root.unmount());
    container.remove();
  });

  it('does nothing when panelRef.current is null', () => {
    const grid = createFakeGrid();
    document.body.appendChild(grid);
    const container = document.createElement('div');
    document.body.appendChild(container);

    function TestComponent() {
      const panelRef = useRef<HTMLElement | null>(null);
      useGridOverlay(panelRef, { open: true, gridElement: grid });
      return null;
    }

    const root = createRoot(container);
    flushSync(() => root.render(createElement(TestComponent)));

    expect(grid.registerExternalFocusContainer).not.toHaveBeenCalled();

    flushSync(() => root.unmount());
    container.remove();
  });

  it('does nothing when no grid can be resolved', () => {
    const panel = document.createElement('div');
    document.body.appendChild(panel);
    const container = document.createElement('div');
    document.body.appendChild(container);

    function TestComponent() {
      const panelRef = useRef<HTMLDivElement | null>(panel);
      useGridOverlay(panelRef as RefObject<HTMLElement | null>, { open: true });
      return null;
    }

    const root = createRoot(container);
    // Should not throw even though there's no grid in the DOM tree.
    expect(() => flushSync(() => root.render(createElement(TestComponent)))).not.toThrow();

    flushSync(() => root.unmount());
    container.remove();
  });
});
