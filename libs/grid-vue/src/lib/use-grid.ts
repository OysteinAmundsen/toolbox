import type { ColumnConfig, DataGridElement, GridConfig } from '@toolbox-web/grid';
import {
  computed,
  getCurrentInstance,
  inject,
  provide,
  ref,
  toValue,
  unref,
  type ComponentInternalInstance,
  type InjectionKey,
  type MaybeRef,
  type MaybeRefOrGetter,
  type Ref,
} from 'vue';
import { useGridIsReady, watchGrid } from './use-grid-is-ready';

/**
 * Injection key for the grid element.
 * @since 0.1.0
 */
export const GRID_ELEMENT_KEY: InjectionKey<Ref<DataGridElement | null>> = Symbol('tbw-grid');

/**
 * The grids a component rendered, registered so its composables can resolve
 * them (#834). `inject` only reads ancestor provides, so `GRID_ELEMENT_KEY` is
 * invisible to the component that renders `<TbwGrid>`.
 *
 * @internal
 */
export interface GridOwner {
  /** First registered grid that is still mounted and active. */
  element: Ref<DataGridElement | null>;
  grids: DataGridElement[];
}

/**
 * Internal key through which `<TbwGrid>` registers with the nearest component
 * that called a composable. `TbwGrid` re-provides it as `null` so grids placed
 * directly in its slots never register with the outer owner.
 *
 * @internal
 */
export const GRID_OWNER_KEY: InjectionKey<GridOwner | null> = Symbol('tbw-grid-owner');

const resolvedRefs = new WeakMap<ComponentInternalInstance, Ref<DataGridElement | null>>();

/**
 * Register `grid` with `owner`; returns the release function.
 *
 * @internal
 */
export function registerOwnedGrid(owner: GridOwner, grid: DataGridElement): () => void {
  owner.grids.push(grid);
  owner.element.value = owner.grids[0];
  return () => {
    const index = owner.grids.indexOf(grid);
    if (index >= 0) owner.grids.splice(index, 1);
    owner.element.value = owner.grids[0] ?? null;
  };
}

/**
 * Resolve the grid element ref for a composable (#834).
 *
 * Prefers the first `<TbwGrid>` the calling component renders. Otherwise falls
 * back to the grid the caller is nested in (`GRID_ELEMENT_KEY`). All composables
 * of one component share the same ref. Outside a component instance an inert
 * ref is returned.
 *
 * @internal
 */
export function injectGridElement<TRow = unknown>(): Ref<DataGridElement<TRow> | null> {
  const instance = getCurrentInstance();
  if (!instance) return ref(null) as Ref<DataGridElement<TRow> | null>;
  let resolved = resolvedRefs.get(instance);
  if (!resolved) {
    const injected = inject(GRID_ELEMENT_KEY, null);
    const owner: GridOwner = { element: ref(null), grids: [] };
    provide(GRID_OWNER_KEY, owner);
    resolved = computed(() => owner.element.value ?? injected?.value ?? null) as Ref<DataGridElement | null>;
    resolvedRefs.set(instance, resolved);
  }
  return resolved as Ref<DataGridElement<TRow> | null>;
}

/**
 * A grid the feature composables can act on: the `<tbw-grid>` element, a
 * `<TbwGrid>` component instance (its exposed `gridElement`), or the return
 * value of {@link useGrid} (its `element`).
 *
 * @since 2.7.0
 */
export type GridTargetSource =
  | Element
  | { readonly element: MaybeRef<Element | null | undefined> }
  | { readonly gridElement: MaybeRef<Element | null | undefined> };

/**
 * Accepted ways to identify the grid a feature composable acts on.
 *
 * - A CSS selector, looked up in the document.
 * - A {@link GridTargetSource}, or a ref or getter of one, such as the template
 *   ref of a `<TbwGrid>` (`useTemplateRef('grid')`).
 *
 * Refs and getters are read on every call, so a grid that mounts later is
 * picked up.
 *
 * @since 2.7.0
 */
export type GridTarget = string | MaybeRefOrGetter<GridTargetSource | null | undefined>;

/**
 * Resolve `target` to a grid element.
 *
 * @internal
 */
export function resolveGridTarget<TRow = unknown>(target: GridTarget): DataGridElement<TRow> | null {
  if (typeof target === 'string') {
    return typeof document === 'undefined' ? null : (document.querySelector(target) as DataGridElement<TRow> | null);
  }
  const source = toValue(target);
  if (!source) return null;
  let element: Element | null | undefined;
  if ('element' in source) element = unref(source.element);
  else if ('gridElement' in source) element = unref(source.gridElement);
  else element = source;
  return (element ?? null) as DataGridElement<TRow> | null;
}

/**
 * Grid getter for a feature composable. Without a target it resolves the grid
 * the calling component renders or is nested in ({@link injectGridElement}).
 * Reads of refs and template refs are reactive, so `watchGrid` rebinds when the
 * target changes; selector lookups are not.
 *
 * @internal
 */
export function useGridTarget<TRow = unknown>(target?: GridTarget): () => DataGridElement<TRow> | null {
  if (target === undefined || target === '') {
    const element = injectGridElement<TRow>();
    return () => element.value;
  }
  return () => resolveGridTarget<TRow>(target);
}

/**
 * Warn that a composable found no grid at all — distinct from "plugin not
 * found", which would wrongly suggest enabling an already-enabled feature.
 *
 * @internal
 */
export function warnNoGrid(feature: string, composable: string): void {
  console.warn(
    `[tbw-grid:${feature}] No grid resolved for ${composable}().\n\n` +
      `  → Call it in the component that renders <TbwGrid> or in a descendant of it,\n` +
      `    or pass the grid's template ref or a CSS selector: ${composable}(gridRef)`,
  );
}

/**
 * Return type for useGrid composable.
 * @since 0.1.0
 */
export interface UseGridReturn<TRow = unknown> {
  /** The grid element reference */
  element: Ref<DataGridElement<TRow> | null>;
  /**
   * The grid element reference.
   * @deprecated Use {@link UseGridReturn.element} instead, which matches the
   * React and Angular adapters. This alias points at the same `Ref` and will
   * be removed in a future major.
   */
  gridElement: Ref<DataGridElement<TRow> | null>;
  /** Whether the grid is ready */
  isReady: Ref<boolean>;
  /** Current grid configuration (reactive) */
  config: Ref<GridConfig<TRow> | null>;
  /** Get the effective configuration */
  getConfig: () => Promise<GridConfig<TRow> | null>;
  /** Wait for the grid to finish its first render */
  ready: () => Promise<void>;
  /** Force a layout recalculation */
  forceLayout: () => Promise<void>;
  /** Get a plugin by its class */
  getPlugin: <T>(pluginClass: new (...args: unknown[]) => T) => T | undefined;
  /**
   * Get a plugin by its registered name (preferred).
   * Uses the type-safe PluginNameMap for auto-completion and return type narrowing.
   */
  getPluginByName: DataGridElement['getPluginByName'];
  /** Toggle a group row */
  toggleGroup: (key: string) => Promise<void>;
  /** Register custom styles via `document.adoptedStyleSheets` */
  registerStyles: (id: string, css: string) => void;
  /** Unregister previously registered custom styles */
  unregisterStyles: (id: string) => void;
  /** Get currently visible columns (excluding hidden columns) */
  getVisibleColumns: () => ColumnConfig<TRow>[];
}

/**
 * Composable for programmatic access to the grid.
 *
 * Call it in the component that renders `<TbwGrid>` or in any descendant of
 * it. In the rendering component it resolves the first `<TbwGrid>` it renders.
 *
 * @example
 * ```vue
 * <script setup>
 * import { useGrid } from '@toolbox-web/grid-vue';
 *
 * const { forceLayout, getConfig, isReady, getVisibleColumns } = useGrid();
 *
 * async function handleResize() {
 *   await forceLayout();
 * }
 * </script>
 * ```
 * @param selector - Optional CSS selector to target a specific grid element via
 *   DOM query instead of using Vue's provide/inject. Use when the component
 *   contains multiple grids, e.g. `'tbw-grid.primary'` or `'#my-grid'`.
 * @since 0.1.0
 */
export function useGrid<TRow = unknown>(selector?: string): UseGridReturn<TRow> {
  const element = selector ? (ref(null) as Ref<DataGridElement<TRow> | null>) : injectGridElement<TRow>();
  const config = ref<GridConfig<TRow> | null>(null) as Ref<GridConfig<TRow> | null>;

  /**
   * Resolve the grid element. When a selector is provided, uses a DOM query;
   * otherwise falls back to the injected ref.
   */
  const getGrid = (): DataGridElement<TRow> | null => {
    if (selector) {
      const el = document.querySelector(selector) as DataGridElement<TRow> | null;
      if (el && !element.value) element.value = el;
      return el;
    }
    return element.value;
  };
  const isReady = useGridIsReady(() => getGrid() as DataGridElement | null);

  // `isReady` is owned by `useGridIsReady`; this only resolves the effective config.
  watchGrid(getGrid, (grid) => {
    config.value = null;
    if (!grid) return;
    let live = true;
    void (async () => {
      try {
        await grid.ready?.();
        const effectiveConfig = await grid.getConfig?.();
        if (live && effectiveConfig) config.value = effectiveConfig as GridConfig<TRow>;
      } catch {
        // Grid may not be available yet
      }
    })();
    return () => {
      live = false;
    };
  });

  return {
    element,
    // Same `Ref` instance, not a copy — see the `@deprecated` note on the type.
    gridElement: element,
    isReady,
    config,
    forceLayout: async () => {
      await getGrid()?.forceLayout();
    },
    getConfig: async () => {
      const effectiveConfig = await getGrid()?.getConfig?.();
      return (effectiveConfig as GridConfig<TRow>) ?? null;
    },
    ready: async () => {
      await getGrid()?.ready?.();
    },
    getPlugin: <T>(pluginClass: new (...args: unknown[]) => T) => {
      return getGrid()?.getPlugin(pluginClass);
    },
    getPluginByName: ((name: string) => {
      return getGrid()?.getPluginByName(name);
    }) as DataGridElement['getPluginByName'],
    toggleGroup: async (key: string) => {
      const grid = getGrid() as DataGridElement<TRow> & { toggleGroup?: (key: string) => Promise<void> };
      await grid?.toggleGroup?.(key);
    },
    registerStyles: (id: string, css: string) => {
      getGrid()?.registerStyles?.(id, css);
    },
    unregisterStyles: (id: string) => {
      getGrid()?.unregisterStyles?.(id);
    },
    getVisibleColumns: () => {
      // Reads the *effective* config resolved on mount (light-DOM columns and
      // inferred columns included), matching React/Angular. `grid.gridConfig`
      // would only expose the raw user-supplied config.
      const columns = config.value?.columns;
      if (!columns) return [];
      return columns.filter((col: ColumnConfig<TRow>) => !col.hidden) as ColumnConfig<TRow>[];
    },
  };
}
