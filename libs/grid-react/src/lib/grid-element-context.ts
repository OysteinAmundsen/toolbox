import type { DataGridElement } from '@toolbox-web/grid';
import { createContext, useCallback, useEffect, useState, type RefObject } from 'react';
import type { DataGridRef } from './data-grid';

/**
 * Accepted ways to identify a grid for React adapter hooks.
 *
 * @since 2.6.9
 */
export type GridTarget<TRow = unknown> =
  | string
  | DataGridElement<TRow>
  | RefObject<DataGridElement<TRow> | null>
  | DataGridRef<TRow>
  | RefObject<DataGridRef<TRow> | null>;

/** @internal */
export function resolveGridTarget<TRow = unknown>(
  target: GridTarget<TRow> | undefined,
  contextElement?: DataGridElement | null,
): DataGridElement<TRow> | null {
  if (target === undefined || target === '') return (contextElement as DataGridElement<TRow> | null) ?? null;
  if (typeof target === 'string') {
    if (typeof document === 'undefined') return null;
    return document.querySelector(target) as DataGridElement<TRow> | null;
  }

  const resolved = 'current' in target ? target.current : target;
  if (!resolved) return null;
  return 'element' in resolved ? resolved.element : (resolved as DataGridElement<TRow>);
}

// Ref.current changes do not trigger renders, so track DOM changes for mutable targets.
const gridTargetListeners = new Map<() => void, boolean>();
let gridTargetObserver: MutationObserver | null = null;

function observeGridTargetChanges(): void {
  if (!gridTargetObserver) return;
  gridTargetObserver.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: [...gridTargetListeners.values()].some(Boolean),
  });
}

function subscribeToGridTargetChanges(listener: () => void, observeAttributes: boolean): () => void {
  if (typeof document === 'undefined' || !document.documentElement) return () => undefined;

  if (!gridTargetObserver) {
    gridTargetObserver = new MutationObserver(() => {
      gridTargetListeners.forEach((_observeAttributes, notify) => notify());
    });
  }
  gridTargetListeners.set(listener, observeAttributes);
  observeGridTargetChanges();

  return () => {
    gridTargetListeners.delete(listener);
    if (gridTargetListeners.size === 0) {
      gridTargetObserver?.disconnect();
      gridTargetObserver = null;
    } else {
      observeGridTargetChanges();
    }
  };
}

function targetCanChange<TRow>(
  target: GridTarget<TRow> | undefined,
  contextRef?: RefObject<DataGridElement | null> | null,
): boolean {
  return contextRef != null || (target !== undefined && target !== '');
}

/** @internal */
export function useGridTarget<TRow = unknown>(
  target: GridTarget<TRow> | undefined,
  contextRef?: RefObject<DataGridElement | null> | null,
): { grid: DataGridElement<TRow> | null; getGrid: () => DataGridElement<TRow> | null } {
  const [version, setVersion] = useState(0);
  const grid = resolveGridTarget(target, contextRef?.current);
  const getGrid = useCallback(() => {
    const currentGrid = resolveGridTarget(target, contextRef?.current);
    return currentGrid?.isConnected ? currentGrid : null;
  }, [target, contextRef, version, grid]);

  useEffect(() => {
    let observedGrid = grid;
    let observedIsConnected = observedGrid?.isConnected ?? false;
    const update = () => {
      const resolved = resolveGridTarget(target, contextRef?.current);
      const isConnected = resolved?.isConnected ?? false;
      if (resolved !== observedGrid || isConnected !== observedIsConnected) {
        observedGrid = resolved;
        observedIsConnected = isConnected;
        setVersion((version) => version + 1);
      }
    };
    update();
    if (!targetCanChange(target, contextRef)) return;
    return subscribeToGridTargetChanges(update, typeof target === 'string' && target.length > 0);
  }, [target, contextRef, grid, grid?.isConnected]);

  return { grid, getGrid };
}

/**
 * Context for sharing the grid element ref with child components.
 * Used by feature-specific hooks like useGridSelection, useGridExport.
 *
 * Extracted to a standalone file so that feature entry points can import
 * the context without pulling in the entire DataGrid module graph,
 * keeping the Rollup shared chunk minimal.
 *
 * @internal
 */
export const GridElementContext = createContext<RefObject<DataGridElement | null> | null>(null);
