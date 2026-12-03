/**
 * Shared `isReady` tracking for `useGrid` and the feature composables
 * (`useGridExport`, `useGridFiltering`, `useGridPrint`, `useGridSelection`,
 * `useGridUndoRedo`).
 *
 * Every adapter exposes an `isReady` flag on each feature accessor so consumers
 * can gate toolbar buttons before the grid has finished its first render.
 * `@toolbox-web/grid-react` mirrors this as `useGridIsReady`; Angular tracks the
 * same flag inline per accessor because signals need no hook boundary.
 *
 * @internal
 */

import type { DataGridElement } from '@toolbox-web/grid';
import { onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue';

/**
 * Run `bind` for the grid `getGrid` resolves once the calling component has
 * mounted, and again whenever that grid changes. That happens when a `<TbwGrid>`
 * rendered by the calling component mounts or unmounts later (`v-if`). The cleanup
 * returned by `bind` runs before each rebind and on unmount.
 *
 * @internal
 */
export function watchGrid<G extends object = DataGridElement>(
  getGrid: () => G | null,
  bind: (grid: G | null) => (() => void) | void,
): void {
  let mounted = false;
  let current: G | null = null;
  let cleanup: (() => void) | void;
  const rebind = (grid: G | null): void => {
    cleanup?.();
    current = grid;
    cleanup = bind(grid);
  };

  onMounted(() => {
    mounted = true;
    rebind(getGrid());
  });
  // Only the injected/owner ref is reactive; selector lookups never re-trigger.
  watch(getGrid, (grid) => {
    if (mounted && grid !== current) rebind(grid);
  });
  onBeforeUnmount(() => {
    mounted = false;
    cleanup?.();
    cleanup = undefined;
  });
}

/**
 * Resolve `true` once the grid element returned by `getGrid` has completed
 * `ready()`. Stays `false` when no grid is present.
 *
 * @internal
 */
export function useGridIsReady(getGrid: () => DataGridElement | null): Ref<boolean> {
  const isReady = ref(false) as Ref<boolean>;

  watchGrid(getGrid, (grid) => {
    isReady.value = false;
    if (!grid) return;
    let live = true;
    // `ready` is optional on the element type and genuinely absent until the
    // custom element upgrades, so unwrap through `Promise.resolve`.
    Promise.resolve(grid.ready?.()).then(() => {
      if (live) isReady.value = true;
    });
    return () => {
      live = false;
    };
  });

  return isReady;
}
