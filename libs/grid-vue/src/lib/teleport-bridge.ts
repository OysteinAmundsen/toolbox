/**
 * Teleport bridge — module-level registry that connects non-Vue code
 * (the grid adapter, feature bridge files) to the TeleportManager
 * mounted inside each TbwGrid component tree.
 *
 * Each TbwGrid instance registers its own TeleportManager via
 * `setTeleportManager(gridEl, handle)`. The bridge resolves the correct
 * manager for a given container from the explicit `gridEl` parameter, the
 * grid a key was first rendered into, or `container.closest('tbw-grid, [data-tbw-grid]')`.
 * Detached containers are re-resolved one microtask later when that is ambiguous.
 *
 * When no TeleportManager is available (e.g., adapter used standalone),
 * the bridge falls back to `createApp()`.
 *
 * @internal
 */

import { createApp, type App, type VNode } from 'vue';
import type { TeleportManagerHandle } from './teleport-manager';

// #region Types

interface FallbackEntry {
  app: App;
  container: HTMLElement;
}

// #endregion

// #region State

/** Map of grid elements to their TeleportManager handles. */
const teleportManagers = new Map<HTMLElement, TeleportManagerHandle>();

/** Reverse lookup: teleport key → owning grid element. */
const keyToGrid = new Map<string, HTMLElement>();

/** Fallback Vue apps for when no TeleportManager is available. */
const fallbackApps = new Map<string, FallbackEntry>();

/**
 * Renders whose owning grid could not be resolved yet (detached container while
 * several grids are registered). Flushed one microtask later, once the grid has
 * attached the container, so the render lands in the correct TeleportManager.
 */
const pendingRenders = new Map<string, { container: HTMLElement; vnode: VNode }>();

let nextKey = 0;

// #endregion

// #region Bridge management

/**
 * Register (or unregister) a TeleportManager for a specific grid element.
 * Called from TbwGrid on mount/unmount.
 *
 * @param gridEl - The `<tbw-grid>` DOM element that owns the TeleportManager.
 * @param tm - The TeleportManager handle, or `null` to unregister.
 */
export function setTeleportManager(gridEl: HTMLElement, tm: TeleportManagerHandle | null): void {
  if (tm) {
    teleportManagers.set(gridEl, tm);
  } else {
    teleportManagers.delete(gridEl);
    cleanupOrphanedFallbackApps(gridEl);
  }
}

/**
 * Get the TeleportManager handle for a specific grid element.
 * If no grid element is provided, returns the first available handle
 * (single-grid convenience).
 */
export function getTeleportManager(gridEl?: HTMLElement): TeleportManagerHandle | null {
  if (gridEl) return teleportManagers.get(gridEl) ?? null;
  if (teleportManagers.size === 1) return teleportManagers.values().next().value!;
  return null;
}

// #endregion

// #region Internal helpers

/**
 * Resolve the owning grid element for a container.
 * Tries explicit `gridEl`, then DOM traversal, then single-TM fallback.
 */
function resolveGrid(container: HTMLElement, gridEl?: HTMLElement): HTMLElement | undefined {
  if (gridEl) return gridEl;
  const closest = container.closest('tbw-grid, [data-tbw-grid]') as HTMLElement | null;
  if (closest) return closest;
  // Single-grid optimization: if only one TM is registered, use it
  if (teleportManagers.size === 1) return teleportManagers.keys().next().value!;
  return undefined;
}

/**
 * Clean up a fallback app if one exists for the given key.
 * Prevents leaks when transitioning from fallback → TeleportManager.
 */
function cleanupFallbackApp(key: string): void {
  const entry = fallbackApps.get(key);
  if (entry) {
    try {
      entry.app.unmount();
    } catch {
      // Ignore cleanup errors
    }
    fallbackApps.delete(key);
  }
}

/**
 * Unmount fallback apps that live inside an unregistering grid or have left the
 * DOM, and cancel renders parked inside that grid (they would otherwise flush
 * into an isolated app after teardown). Nothing else ever unmounts these
 * isolated apps. The grid's own containers must be matched by containment:
 * TbwGrid unregisters in `onBeforeUnmount`, while its DOM is still connected.
 */
function cleanupOrphanedFallbackApps(gridEl: HTMLElement): void {
  for (const [key, entry] of pendingRenders) {
    if (gridEl.contains(entry.container)) pendingRenders.delete(key);
  }
  for (const [key, entry] of fallbackApps) {
    if (!entry.container.isConnected || gridEl.contains(entry.container)) cleanupFallbackApp(key);
  }
}

function mountIntoContainer(key: string, container: HTMLElement, vnode: VNode, grid: HTMLElement | undefined): void {
  const tm = grid ? teleportManagers.get(grid) : undefined;

  if (tm && grid) {
    // Transitioning from fallback → TeleportManager: clean up old app
    cleanupFallbackApp(key);
    keyToGrid.set(key, grid);
    tm.renderTeleport(key, container, vnode);
    return;
  }

  const existing = fallbackApps.get(key);
  if (existing) {
    // Update: unmount old, mount new
    try {
      existing.app.unmount();
    } catch {
      // Ignore
    }
  }
  const app = createApp({
    render() {
      return vnode;
    },
  });
  app.mount(container);
  fallbackApps.set(key, { app, container });
}

function flushPendingRender(key: string): void {
  const entry = pendingRenders.get(key);
  if (!entry) return;
  pendingRenders.delete(key);
  mountIntoContainer(key, entry.container, entry.vnode, resolveGrid(entry.container));
}

// #endregion

// #region Render helpers

/**
 * Render a Vue VNode into a DOM container.
 *
 * - If a TeleportManager is available for the owning grid, creates a teleport
 *   (context-preserving).
 * - If several grids are registered and the owner cannot be resolved yet (the
 *   container is still detached), defers one microtask and re-resolves from the
 *   attached container, so multi-grid pages keep the host app context.
 * - Otherwise, falls back to `createApp()` (isolated tree, no context).
 *
 * @param container - The DOM element to render into.
 * @param vnode - The Vue VNode to render.
 * @param existingKey - Reuse a previously-returned key for updates.
 * @param gridEl - Explicit grid element (avoids DOM traversal).
 * @returns The teleport key (for future updates or removal).
 */
export function renderToContainer(
  container: HTMLElement,
  vnode: VNode,
  existingKey?: string,
  gridEl?: HTMLElement,
): string {
  const key = existingKey ?? `t-${nextKey++}`;
  const grid = resolveGrid(container, gridEl ?? (existingKey ? keyToGrid.get(existingKey) : undefined));

  if (!grid && teleportManagers.size > 1) {
    if (!pendingRenders.has(key)) queueMicrotask(() => flushPendingRender(key));
    pendingRenders.set(key, { container, vnode });
    return key;
  }

  pendingRenders.delete(key);
  mountIntoContainer(key, container, vnode, grid);
  return key;
}

/**
 * Remove a teleport (or fallback app) by key.
 */
export function removeFromContainer(key: string): void {
  pendingRenders.delete(key);

  // Find the correct TeleportManager via reverse lookup
  const grid = keyToGrid.get(key);
  const tm = grid ? teleportManagers.get(grid) : undefined;
  tm?.removeTeleport(key);
  keyToGrid.delete(key);

  cleanupFallbackApp(key);
}

/**
 * Remove all teleports and fallback apps for a specific grid.
 * Preferred over `clearAllContainers()` in multi-grid scenarios.
 */
export function clearContainersForGrid(gridEl: HTMLElement): void {
  const tm = teleportManagers.get(gridEl);
  tm?.clear();

  // Clean up reverse lookup entries for this grid
  for (const [key, grid] of keyToGrid) {
    if (grid === gridEl) {
      cleanupFallbackApp(key);
      keyToGrid.delete(key);
    }
  }
}

/**
 * Remove all teleports and fallback apps across all grids.
 * Use `clearContainersForGrid()` in multi-grid scenarios instead.
 */
export function clearAllContainers(): void {
  pendingRenders.clear();
  for (const tm of teleportManagers.values()) {
    tm.clear();
  }
  keyToGrid.clear();

  for (const entry of fallbackApps.values()) {
    try {
      entry.app.unmount();
    } catch {
      // Ignore cleanup errors
    }
  }
  fallbackApps.clear();
}

/**
 * Wrap a Vue-returning render function as a vanilla `(ctx) => HTMLElement | null`
 * suitable for any grid renderer slot (cell renderer, group header, pinned-row
 * panel, etc.). Returns `null` when the Vue function returns `null` /
 * `undefined`, so built-in conditional renderers can opt out.
 *
 * The wrapper is a `<div style="display:contents">` so it imposes no layout.
 * Each call mounts a fresh teleport entry — call sites that need to update the
 * same container instead should use `renderToContainer` directly with
 * `existingKey`.
 */
export function createNodeBridge<TCtx>(
  vueFn: (ctx: TCtx) => VNode | null | undefined,
): (ctx: TCtx) => HTMLElement | null {
  return (ctx) => {
    const vnode = vueFn(ctx);
    if (vnode == null) return null;
    // Pass through: vanilla renderers (e.g. `rowCountPanel()` from
    // `@toolbox-web/grid/plugins/pinned-rows`) return a real DOM node, not a
    // VNode. Mounting a Node through Vue's renderer would error; the grid
    // only needs an HTMLElement, so just hand it back.
    if (vnode instanceof Node) return vnode as unknown as HTMLElement;
    const wrapper = document.createElement('div');
    wrapper.style.display = 'contents';
    renderToContainer(wrapper, vnode);
    return wrapper;
  };
}

/**
 * Reset the key counter. Only use in tests.
 * @internal
 */
export function resetKeyCounter(): void {
  nextKey = 0;
}

/**
 * Reset all bridge state. Only use in tests.
 * Clears all TeleportManager registrations, key mappings, and fallback apps.
 * @internal
 */
export function resetBridge(): void {
  clearAllContainers();
  teleportManagers.clear();
  keyToGrid.clear();
  nextKey = 0;
}

// #endregion
