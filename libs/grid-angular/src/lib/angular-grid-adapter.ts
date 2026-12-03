import {
  ApplicationRef,
  ComponentRef,
  createComponent,
  EmbeddedViewRef,
  EnvironmentInjector,
  TemplateRef,
  Type,
  ViewContainerRef,
} from '@angular/core';
import type {
  ColumnConfig as BaseColumnConfig,
  GridConfig as BaseGridConfig,
  TypeDefault as BaseTypeDefault,
  CellRenderContext,
  ColumnEditorContext,
  ColumnEditorSpec,
  ColumnViewRenderer,
  EmptyContext,
  FrameworkAdapter,
  HeaderCellContext,
  HeaderLabelContext,
  LoadingContext,
} from '@toolbox-web/grid';
import { isComponentClass, type ColumnConfig, type GridConfig, type TypeDefault } from './angular-column-config';
import {
  getHeaderLabelTemplate,
  getHeaderTemplate,
  type GridHeaderContext,
  type GridHeaderLabelContext,
} from './directives/grid-column-header.directive';
import { getViewTemplate, GridCellContext } from './directives/grid-column-view.directive';
import { getStructuralViewTemplate } from './directives/structural-directives';
import { notifyEditorMounted, registerEditorMountHook, type EditorMountHook } from './editor-mount-hooks';
import { wireEditorCallbacks } from './editor-wiring';
import type { FeatureName } from './feature-registry';
import { GridTypeRegistry } from './grid-type-registry';
import {
  getDetailRendererBridge,
  getEditorSpecBridge,
  getFilterPanelTypeDefaultBridge,
  getResponsiveCardRendererBridge,
  getToolPanelRendererBridge,
} from './internal/feature-bridges';
import { getFeatureConfigPreprocessor } from './internal/feature-extensions';

// Re-export so feature secondary entries can install editor-mount hooks via
// `import { registerEditorMountHook } from '@toolbox-web/grid-angular'`.
export { makeFlushFocusedInput } from './editor-mount-hooks';
export { createEditorWiring, EDITOR_CANCEL_EVENT, EDITOR_COMMIT_EVENT } from './editor-wiring';
export type { EditorWiring } from './editor-wiring';
export {
  registerDetailRendererBridge,
  registerEditorSpecBridge,
  registerFilterPanelTypeDefaultBridge,
  registerResponsiveCardRendererBridge,
  registerToolPanelRendererBridge,
} from './internal/feature-bridges';
export type {
  EditorSpecBridge,
  FilterPanelTypeDefaultBridge,
  RowRendererBridge,
  ToolPanelRendererBridge,
} from './internal/feature-bridges';
export { registerEditorMountHook, type EditorMountHook };

// #region Feature bridge registries
// (Storage lives in `./internal/feature-bridges` so feature subpaths can
// install bridges without pulling Angular runtime into specs that mock
// `@angular/core` — see filtering feature spec.)
// #endregion

/**
 * Helper to get view template from either structural directive or nested directive.
 */
function getAnyViewTemplate(element: HTMLElement): TemplateRef<GridCellContext> | undefined {
  // First check structural directive registry (for *tbwRenderer syntax)
  const structuralTemplate = getStructuralViewTemplate(element);
  if (structuralTemplate) return structuralTemplate as unknown as TemplateRef<GridCellContext>;

  // Fall back to nested directive (for <tbw-grid-column-view> syntax)
  return getViewTemplate(element);
}

/**
 * Framework adapter that enables zero-boilerplate integration of Angular components
 * with the grid's light DOM configuration API.
 *
 * ## Usage
 *
 * **One-time setup in your app:**
 * ```typescript
 * import { Component, inject, EnvironmentInjector, ApplicationRef, ViewContainerRef } from '@angular/core';
 * import { GridElement } from '@toolbox-web/grid';
 * import { GridAdapter } from '@toolbox-web/grid-angular';
 *
 * @Component({
 *   selector: 'app-root',
 *   // ...
 * })
 * export class AppComponent {
 *   constructor() {
 *     const injector = inject(EnvironmentInjector);
 *     const appRef = inject(ApplicationRef);
 *     const viewContainerRef = inject(ViewContainerRef);
 *     GridElement.registerAdapter(new GridAdapter(injector, appRef, viewContainerRef));
 *   }
 * }
 * ```
 *
 * **Declarative configuration in templates (structural directive - recommended):**
 * ```html
 * <tbw-grid>
 *   <tbw-grid-column field="status">
 *     <app-status-badge *tbwRenderer="let value; row as row" [value]="value" />
 *     <app-status-editor *tbwEditor="let value" [value]="value" />
 *   </tbw-grid-column>
 * </tbw-grid>
 * ```
 *
 * **Declarative configuration in templates (nested directive - legacy):**
 * ```html
 * <tbw-grid>
 *   <tbw-grid-column field="status">
 *     <tbw-grid-column-view>
 *       <ng-template let-value let-row="row">
 *         <app-status-badge [value]="value" [row]="row" />
 *       </ng-template>
 *     </tbw-grid-column-view>
 *     <tbw-grid-column-editor>
 *       <ng-template let-value let-onCommit="onCommit" let-onCancel="onCancel">
 *         <app-status-select [value]="value" (commit)="onCommit($event)" (cancel)="onCancel()" />
 *       </ng-template>
 *     </tbw-grid-column-editor>
 *   </tbw-grid-column>
 * </tbw-grid>
 * ```
 *
 * The adapter automatically:
 * - Detects Angular templates registered by directives (both structural and nested)
 * - Creates embedded views with cell context (value, row, column)
 * - Handles editor callbacks (onCommit/onCancel)
 * - Manages view lifecycle and change detection
 */

/**
 * Synchronize an embedded view's rootNodes into a stable container element.
 *
 * Angular's control flow blocks (@if, @for, @switch) can dynamically add or
 * remove rootNodes during `detectChanges()`. This helper ensures the container
 * always reflects the current set of rootNodes, preventing orphaned or stale
 * nodes when the template's DOM structure changes between renders.
 */
function syncRootNodes(viewRef: EmbeddedViewRef<unknown>, container: HTMLElement): void {
  // Fast path: if the container already holds exactly the right nodes, skip DOM mutations.
  const rootNodes: Node[] = viewRef.rootNodes;
  const children = container.childNodes;

  let needsSync = children.length !== rootNodes.length;
  if (!needsSync) {
    for (let i = 0; i < rootNodes.length; i++) {
      if (children[i] !== rootNodes[i]) {
        needsSync = true;
        break;
      }
    }
  }

  if (needsSync) {
    // Clear and re-append. replaceChildren is efficient (single reflow).
    container.replaceChildren(...rootNodes);
  }
}

/** @since 0.11.0 */
export class GridAdapter implements FrameworkAdapter {
  private viewRefs: Set<EmbeddedViewRef<unknown>> = new Set();
  private componentRefs: Set<ComponentRef<unknown>> = new Set();
  /** Editor-specific view refs tracked separately for per-cell cleanup via releaseCell. */
  private editorViewRefs: Set<EmbeddedViewRef<unknown>> = new Set();
  /** Editor-specific component refs tracked separately for per-cell cleanup via releaseCell. */
  private editorComponentRefs: Set<ComponentRef<unknown>> = new Set();
  private viewRefsByContainer: WeakMap<HTMLElement, Set<EmbeddedViewRef<unknown>>> = new WeakMap();
  private componentRefsByContainer: WeakMap<HTMLElement, Set<ComponentRef<unknown>>> = new WeakMap();
  /** Renderer refs released inside an open batch, keyed to the container that indexes them. */
  private pendingViews: Map<EmbeddedViewRef<unknown>, HTMLElement> = new Map();
  private pendingComponents: Map<ComponentRef<unknown>, HTMLElement> = new Map();
  private batchDepth = 0;
  /**
   * Per-editor mount-hook teardown functions, keyed by editor host element.
   *
   * Populated by {@link runEditorMountHooks} (which invokes
   * {@link notifyEditorMounted}) and torn down per-cell from
   * {@link releaseCell}, with full sweep on {@link destroy}. The actual
   * lifecycle behaviour is supplied by feature secondary entries (e.g.
   * `@toolbox-web/grid-angular/features/editing` installs the
   * `before-edit-close` blur bridge).
   */
  private editorMountTeardowns: Map<HTMLElement, () => void> = new Map();
  private typeRegistry: GridTypeRegistry | null = null;

  constructor(
    private injector: EnvironmentInjector,
    private appRef: ApplicationRef,
    private viewContainerRef: ViewContainerRef,
  ) {
    // Register globally for directive access
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__ANGULAR_GRID_ADAPTER__ = this;

    // Try to get the type registry from the injector
    try {
      this.typeRegistry = this.injector.get(GridTypeRegistry, null);
    } catch {
      // GridTypeRegistry not available - type defaults won't be resolved
    }
  }

  /**
   * Processes an Angular grid configuration, converting component class references
   * to actual renderer/editor functions.
   *
   * Call this method on your gridConfig before passing it to the grid.
   *
   * @example
   * ```typescript
   * import { GridAdapter, type GridConfig } from '@toolbox-web/grid-angular';
   *
   * const config: GridConfig<Employee> = {
   *   columns: [
   *     { field: 'status', renderer: StatusBadgeComponent, editor: StatusEditorComponent },
   *   ],
   * };
   *
   * // In component
   * constructor() {
   *   const adapter = inject(GridAdapter); // or create new instance
   *   this.processedConfig = adapter.processGridConfig(config);
   * }
   * ```
   *
   * @param config - Angular grid configuration with possible component class references
   * @returns Processed GridConfig with actual renderer/editor functions
   */
  processGridConfig<TRow = unknown>(config: GridConfig<TRow>): BaseGridConfig<TRow> {
    return this.processConfig(config as BaseGridConfig<TRow>);
  }

  /**
   * FrameworkAdapter.processConfig implementation.
   * Called automatically by the grid's `set gridConfig` setter.
   */
  processConfig<TRow = unknown>(config: BaseGridConfig<TRow>): BaseGridConfig<TRow> {
    // Cast to Angular's extended GridConfig since the config may contain
    // Angular component classes as renderers/editors at runtime
    const angularConfig = config as unknown as GridConfig<TRow>;
    const result = { ...angularConfig };

    // Process columns
    if (angularConfig.columns) {
      result.columns = angularConfig.columns.map((col) => this.processColumn(col));
    }

    // Process typeDefaults - convert Angular component classes to renderer/editor functions
    if (angularConfig.typeDefaults) {
      result.typeDefaults = this.processTypeDefaults(angularConfig.typeDefaults) as typeof angularConfig.typeDefaults;
    }

    // Process feature configs - bridge Angular component classes embedded in
    // `gridConfig.features.<name>` (e.g. `groupingColumns.groupHeaderRenderer`,
    // per-group `renderer`) to plain renderer functions via the per-feature
    // preprocessors registered by the feature secondary entries. Without this,
    // component-class renderers supplied through `gridConfig.features` reach the
    // core plugin factory raw and are invoked without `new` at render time.
    // (The directive-input path bridges these in `createFeaturePlugins`; this
    // covers the equivalent `gridConfig.features` path.)
    if (angularConfig.features && typeof angularConfig.features === 'object') {
      const features = angularConfig.features as Record<string, unknown>;
      const processedFeatures: Record<string, unknown> = { ...features };
      let featuresChanged = false;
      for (const [name, featureConfig] of Object.entries(features)) {
        if (!featureConfig || typeof featureConfig !== 'object') continue;
        const preprocess = getFeatureConfigPreprocessor(name as FeatureName);
        if (!preprocess) continue;
        const processedFeature = preprocess(featureConfig, this);
        if (processedFeature !== featureConfig) {
          processedFeatures[name] = processedFeature;
          featuresChanged = true;
        }
      }
      if (featuresChanged) {
        (result as { features?: unknown }).features = processedFeatures;
      }
    }

    // Process loadingRenderer - convert Angular component class to function
    if (angularConfig.loadingRenderer && isComponentClass(angularConfig.loadingRenderer)) {
      (result as BaseGridConfig<TRow>).loadingRenderer = this.createComponentLoadingRenderer(
        angularConfig.loadingRenderer,
      ) as unknown as BaseGridConfig<TRow>['loadingRenderer'];
    }

    // Process emptyRenderer - convert Angular component class to function.
    // `null` is a valid opt-out value (suppresses the built-in default message);
    // non-component values (vanilla functions, null) are forwarded unchanged.
    if (angularConfig.emptyRenderer && isComponentClass(angularConfig.emptyRenderer)) {
      (result as BaseGridConfig<TRow>).emptyRenderer = this.createComponentEmptyRenderer(
        angularConfig.emptyRenderer,
      ) as unknown as BaseGridConfig<TRow>['emptyRenderer'];
    }

    return result as BaseGridConfig<TRow>;
  }

  /**
   * Processes typeDefaults configuration, converting component class references
   * to actual renderer/editor functions.
   *
   * @param typeDefaults - Angular type defaults with possible component class references
   * @returns Processed TypeDefault record
   */
  processTypeDefaults<TRow = unknown>(
    typeDefaults: Record<string, TypeDefault<TRow>>,
  ): Record<string, BaseTypeDefault<TRow>> {
    const processed: Record<string, BaseTypeDefault<TRow>> = {};

    for (const [type, config] of Object.entries(typeDefaults)) {
      const processedConfig: BaseTypeDefault<TRow> = { ...config } as BaseTypeDefault<TRow>;

      // Convert renderer component class to function
      if (config.renderer && isComponentClass(config.renderer)) {
        processedConfig.renderer = this.createComponentRenderer(config.renderer);
      }

      // Convert editor component class to function
      if (config.editor && isComponentClass(config.editor)) {
        (processedConfig as any).editor = this.createComponentEditor(config.editor);
      }

      // Convert filterPanelRenderer component class to function via the
      // filtering feature bridge. Without `@toolbox-web/grid-angular/features/filtering`
      // imported, component-class filterPanelRenderers are dropped silently.
      if (config.filterPanelRenderer && isComponentClass(config.filterPanelRenderer)) {
        const wrapped = getFilterPanelTypeDefaultBridge()?.(config.filterPanelRenderer, this);
        if (wrapped) processedConfig.filterPanelRenderer = wrapped;
      }

      processed[type] = processedConfig;
    }

    return processed;
  }

  /**
   * Processes a single column configuration, converting component class references
   * to actual renderer/editor functions.
   *
   * @param column - Angular column configuration
   * @returns Processed ColumnConfig
   */
  processColumn<TRow = unknown>(column: ColumnConfig<TRow>): BaseColumnConfig<TRow> {
    const processed = { ...column } as BaseColumnConfig<TRow>;

    // Convert renderer component class to function
    if (column.renderer && isComponentClass(column.renderer)) {
      processed.renderer = this.createComponentRenderer(column.renderer);
    }

    // Convert editor component class to function
    if (column.editor && isComponentClass(column.editor)) {
      processed.editor = this.createComponentEditor(column.editor);
    }

    // Convert headerRenderer component class to function
    if (column.headerRenderer && isComponentClass(column.headerRenderer)) {
      processed.headerRenderer = this.createComponentHeaderRenderer(column.headerRenderer) as any;
    }

    // Convert headerLabelRenderer component class to function
    if (column.headerLabelRenderer && isComponentClass(column.headerLabelRenderer)) {
      processed.headerLabelRenderer = this.createComponentHeaderLabelRenderer(column.headerLabelRenderer) as any;
    }

    return processed;
  }

  /**
   * Determines if this adapter can handle the given element.
   * Checks if a template is registered for this element (structural or nested
   * view template, or a template-based editor resolved by the editing feature).
   */
  canHandle(element: HTMLElement): boolean {
    return (
      getAnyViewTemplate(element) !== undefined ||
      getHeaderTemplate(element) !== undefined ||
      getHeaderLabelTemplate(element) !== undefined ||
      getEditorSpecBridge()?.(element, this) !== undefined
    );
  }

  /**
   * Creates a DOM-returning header renderer for a `<tbw-grid-column>` element
   * that declared a `*tbwHeader` template. Returns undefined when none was
   * declared, letting the grid fall back to its built-in header.
   *
   * Angular counterpart of React's `<GridColumn headerRenderer>` render prop
   * and Vue's `#header` slot.
   */
  createHeaderRenderer<TRow = unknown>(
    element: HTMLElement,
  ): ((ctx: HeaderCellContext<TRow>) => HTMLElement) | undefined {
    const template = getHeaderTemplate(element);
    if (!template) return undefined;

    return (ctx: HeaderCellContext<TRow>) => {
      const context: GridHeaderContext = {
        $implicit: ctx.value,
        value: ctx.value,
        column: ctx.column,
        sortState: ctx.sortState,
        filterActive: ctx.filterActive,
        cellEl: ctx.cellEl,
        renderSortIcon: ctx.renderSortIcon,
        renderFilterButton: ctx.renderFilterButton,
      };
      return this.renderTemplateToContainer(template, context);
    };
  }

  /**
   * Creates a DOM-returning header *label* renderer for a `<tbw-grid-column>`
   * element that declared a `*tbwHeaderLabel` template. Returns undefined when
   * none was declared.
   */
  createHeaderLabelRenderer<TRow = unknown>(
    element: HTMLElement,
  ): ((ctx: HeaderLabelContext<TRow>) => HTMLElement) | undefined {
    const template = getHeaderLabelTemplate(element);
    if (!template) return undefined;

    return (ctx: HeaderLabelContext<TRow>) => {
      const context: GridHeaderLabelContext = {
        $implicit: ctx.value,
        value: ctx.value,
        column: ctx.column,
      };
      return this.renderTemplateToContainer(template, context);
    };
  }

  /**
   * Create an embedded view from `template` and return a stable
   * `display: contents` wrapper holding its root nodes. Headers re-render from
   * scratch on every grid render, so no per-cell caching is needed here.
   */
  private renderTemplateToContainer<TCtx extends object>(template: TemplateRef<TCtx>, context: TCtx): HTMLElement {
    const viewRef = this.viewContainerRef.createEmbeddedView(template, context);
    this.viewRefs.add(viewRef);
    viewRef.detectChanges();

    const container = document.createElement('span');
    container.style.display = 'contents';
    syncRootNodes(viewRef, container);
    this.trackViewContainer(container, viewRef);
    return container;
  }

  /**
   * Creates a view renderer function that creates an embedded view
   * from the registered template and returns its DOM element.
   *
   * Returns undefined if no template is registered for this element,
   * allowing the grid to use its default rendering.
   */
  createRenderer<TRow = unknown, TValue = unknown>(element: HTMLElement): ColumnViewRenderer<TRow, TValue> | undefined {
    const template = getAnyViewTemplate(element) as TemplateRef<GridCellContext<TValue, TRow>> | undefined;

    if (!template) {
      // Return undefined so the grid uses default rendering
      // This is important when only an editor template is provided (no view template)
      return undefined;
    }

    // Cell cache for this column - maps cell element to its view ref and container.
    // When the grid recycles pool elements during scroll, the same cellEl is reused
    // for different row data. By caching per cellEl, we reuse the Angular view and
    // just update its context instead of creating a new embedded view every time.
    // This matches what React and Vue adapters do with their cell caches.
    //
    // IMPORTANT: We always use a stable wrapper container (display:contents) rather
    // than caching individual rootNodes. This is critical because Angular's control
    // flow (@if, @for, @switch) can dynamically add/remove rootNodes during
    // detectChanges(). If we cached a single rootNode, newly created nodes (e.g.,
    // from an @if becoming true) would be orphaned outside the grid cell.
    const cellCache = new WeakMap<
      HTMLElement,
      { viewRef: EmbeddedViewRef<GridCellContext<TValue, TRow>>; container: HTMLElement }
    >();

    return (ctx: CellRenderContext<TRow, TValue>) => {
      // Skip rendering if the cell is in editing mode
      // This prevents the renderer from overwriting the editor when the grid re-renders
      if (ctx.cellEl?.classList.contains('editing')) {
        return null;
      }

      const cellEl = ctx.cellEl as HTMLElement | undefined;

      if (cellEl) {
        const cached = cellCache.get(cellEl);
        if (cached && !cached.viewRef.destroyed) {
          // Reuse existing view - just update context and re-run change detection
          cached.viewRef.context.$implicit = ctx.value;
          cached.viewRef.context.value = ctx.value;
          cached.viewRef.context.row = ctx.row;
          cached.viewRef.context.column = ctx.column;
          cached.viewRef.detectChanges();
          // Re-sync rootNodes into the container. Angular's control flow (@if/@for)
          // may have added or removed nodes during detectChanges().
          syncRootNodes(cached.viewRef, cached.container);
          return cached.container;
        }
      }

      // Create the context for the template
      const context: GridCellContext<TValue, TRow> = {
        $implicit: ctx.value,
        value: ctx.value,
        row: ctx.row,
        column: ctx.column,
      };

      // Create embedded view from template
      const viewRef = this.viewContainerRef.createEmbeddedView(template, context);
      this.viewRefs.add(viewRef);

      // Trigger change detection
      viewRef.detectChanges();

      // Always use a stable wrapper container so Angular can freely add/remove
      // rootNodes (via @if, @for, etc.) without orphaning them outside the grid cell.
      const container = document.createElement('span');
      container.style.display = 'contents';
      syncRootNodes(viewRef, container);
      this.trackViewContainer(container, viewRef);

      // Cache for reuse on scroll recycles
      if (cellEl) {
        cellCache.set(cellEl, { viewRef, container });
      }

      return container;
    };
  }

  /**
   * Creates an editor spec that creates an embedded view.
   *
   * **Auto-wiring**: The adapter automatically listens for `commit` and `cancel`
   * CustomEvents on the rendered component. If the component emits these events,
   * the adapter will call the grid's commit/cancel functions automatically.
   *
   * This means templates can be simplified from:
   * ```html
   * <app-editor *tbwEditor="let value; onCommit as onCommit"
   *   [value]="value" (commit)="onCommit($event)" />
   * ```
   * To just:
   * ```html
   * <app-editor *tbwEditor="let value" [value]="value" />
   * ```
   * As long as the component emits `(commit)` with the new value.
   */
  createEditor<TRow = unknown, TValue = unknown>(element: HTMLElement): ColumnEditorSpec<TRow, TValue> | undefined {
    // Template-based editors (`*tbwEditor` / `<tbw-grid-column-editor>`) are
    // owned by `@toolbox-web/grid-angular/features/editing`. Delegate to its
    // bridge, which returns undefined when the feature is not imported or no
    // editor template is registered for this element. Component-class editors
    // (column `editor` / type-default `editor`) are handled separately and do
    // not require the editing feature import.
    return getEditorSpecBridge()?.<TRow, TValue>(element, this);
  }

  /**
   * Creates a detail renderer function for MasterDetailPlugin. Delegates to
   * the bridge installed by `@toolbox-web/grid-angular/features/master-detail`.
   * Returns undefined if the feature is not imported or no `<tbw-grid-detail>`
   * template is registered for this grid.
   */
  createDetailRenderer<TRow = unknown>(gridElement: HTMLElement): ((row: TRow) => HTMLElement) | undefined {
    return getDetailRendererBridge()?.<TRow>(gridElement, this) as ((row: TRow) => HTMLElement) | undefined;
  }

  /**
   * FrameworkAdapter hook called by MasterDetailPlugin during attach(). Delegates
   * to {@link createDetailRenderer} (bridge installed by master-detail feature).
   */
  parseDetailElement<TRow = unknown>(
    detailElement: Element,
  ): ((row: TRow, rowIndex: number) => HTMLElement | string) | undefined {
    const gridElement = detailElement.closest('tbw-grid, [data-tbw-grid]') as HTMLElement | null;
    if (!gridElement) return undefined;
    return getDetailRendererBridge()?.<TRow>(gridElement, this);
  }

  /**
   * Creates a responsive card renderer function for ResponsivePlugin. Delegates
   * to the bridge installed by `@toolbox-web/grid-angular/features/responsive`.
   */
  createResponsiveCardRenderer<TRow = unknown>(
    gridElement: HTMLElement,
  ): ((row: TRow, rowIndex: number) => HTMLElement) | undefined {
    return getResponsiveCardRendererBridge()?.<TRow>(gridElement, this);
  }

  /**
   * FrameworkAdapter hook called by ResponsivePlugin during attach(). Delegates
   * to {@link createResponsiveCardRenderer} (bridge installed by responsive feature).
   */
  parseResponsiveCardElement<TRow = unknown>(
    cardElement: Element,
  ): ((row: TRow, rowIndex: number) => HTMLElement) | undefined {
    const gridElement = cardElement.closest('tbw-grid, [data-tbw-grid]') as HTMLElement | null;
    if (!gridElement) return undefined;
    return getResponsiveCardRendererBridge()?.<TRow>(gridElement, this);
  }

  /**
   * Creates a tool panel renderer from a light DOM element. Tool-panel
   * templates are owned by `@toolbox-web/grid-angular/features/shell`; delegate
   * to its bridge, which returns undefined when the feature is not imported or
   * no tool-panel template is registered for this element.
   */
  createToolPanelRenderer(element: HTMLElement): ((container: HTMLElement) => void | (() => void)) | undefined {
    return getToolPanelRendererBridge()?.(element, this);
  }

  /**
   * Gets type-level defaults from the application's GridTypeRegistry.
   *
   * This enables application-wide type defaults configured via `provideGridTypeDefaults()`.
   * The returned TypeDefault contains renderer/editor functions that instantiate
   * Angular components dynamically.
   *
   * @example
   * ```typescript
   * // app.config.ts
   * export const appConfig: ApplicationConfig = {
   *   providers: [
   *     provideGridTypeDefaults({
   *       country: {
   *         renderer: CountryCellComponent,
   *         editor: CountryEditorComponent
   *       }
   *     })
   *   ]
   * };
   *
   * // Any grid with type: 'country' columns will use these components
   * gridConfig = {
   *   columns: [{ field: 'country', type: 'country' }]
   * };
   * ```
   */
  getTypeDefault<TRow = unknown>(type: string, _gridEl?: HTMLElement): BaseTypeDefault<TRow> | undefined {
    if (!this.typeRegistry) {
      return undefined;
    }

    const config = this.typeRegistry.get(type);
    if (!config) {
      return undefined;
    }

    const typeDefault: BaseTypeDefault<TRow> = {
      editorParams: config.editorParams,
    };

    // Create renderer function that instantiates the Angular component
    if (config.renderer) {
      typeDefault.renderer = this.createComponentRenderer<TRow, unknown>(config.renderer);
    }

    // Create editor function that instantiates the Angular component
    if (config.editor) {
      // Type assertion needed: adapter bridges TRow to core's unknown
      typeDefault.editor = this.createComponentEditor<TRow, unknown>(config.editor) as BaseTypeDefault<TRow>['editor'];
    }

    // Create filterPanelRenderer function that instantiates the Angular component
    // via the filtering feature bridge. Drop silently if the feature is not imported.
    if (config.filterPanelRenderer && isComponentClass(config.filterPanelRenderer)) {
      const wrapped = getFilterPanelTypeDefaultBridge()?.(config.filterPanelRenderer, this);
      if (wrapped) typeDefault.filterPanelRenderer = wrapped;
    } else if (config.filterPanelRenderer) {
      typeDefault.filterPanelRenderer = config.filterPanelRenderer as BaseTypeDefault['filterPanelRenderer'];
    }

    return typeDefault;
  }

  /**
   * Generalized component-mount primitive. All `createComponent*Renderer` methods
   * are thin wrappers around this. Returns a function `(ctx) => { hostElement, componentRef }`
   * so callers that need the `componentRef` (editor wiring, value-change subscription)
   * still have it; callers that only need the host element use `.hostElement`.
   *
   * Public so feature secondary entries can compose their own component renderers
   * without re-implementing the mount/track plumbing.
   *
   * @param componentClass Angular component class to instantiate per call.
   * @param mapInputs Maps the renderer context to a `setInput()` bag.
   * @param pool Which `componentRefs[]` array tracks the instance for cleanup.
   *   `'render'` (default) is the long-lived pool cleared at `dispose()`.
   *   `'editor'` is the per-cell pool swept by `releaseCell()`.
   * @internal
   */
  mountComponentRenderer<TCtx>(
    componentClass: Type<unknown>,
    mapInputs: (ctx: TCtx) => Record<string, unknown>,
    pool: 'render' | 'editor' = 'render',
  ): (ctx: TCtx) => { hostElement: HTMLSpanElement; componentRef: ComponentRef<unknown> } {
    return (ctx: TCtx) => {
      const hostElement = document.createElement('span');
      hostElement.style.display = 'contents';
      const componentRef = createComponent(componentClass, {
        environmentInjector: this.injector,
        hostElement,
      });
      this.setComponentInputs(componentRef, mapInputs(ctx));
      this.appRef.attachView(componentRef.hostView);
      (pool === 'editor' ? this.editorComponentRefs : this.componentRefs).add(componentRef);
      this.trackComponentContainer(hostElement, componentRef);
      componentRef.changeDetectorRef.detectChanges();
      return { hostElement, componentRef };
    };
  }

  /**
   * Creates a renderer function from an Angular component class.
   * Wraps {@link mountComponentRenderer} with a per-cell `WeakMap` cache so
   * scroll-recycled cells reuse the existing component (just refresh inputs)
   * instead of mounting a fresh one.
   * @internal
   */
  private createComponentRenderer<TRow = unknown, TValue = unknown>(
    componentClass: Type<unknown>,
  ): ColumnViewRenderer<TRow, TValue> {
    const cellCache = new WeakMap<HTMLElement, { componentRef: ComponentRef<unknown>; hostElement: HTMLSpanElement }>();
    const mount = this.mountComponentRenderer<CellRenderContext<TRow, TValue>>(componentClass, (ctx) => ({
      value: ctx.value,
      row: ctx.row,
      column: ctx.column,
    }));

    return (ctx: CellRenderContext<TRow, TValue>) => {
      const cellEl = ctx.cellEl as HTMLElement | undefined;

      if (cellEl) {
        const cached = cellCache.get(cellEl);
        if (cached && !cached.componentRef.hostView.destroyed) {
          // Reuse existing component - just update inputs.
          this.setComponentInputs(cached.componentRef, {
            value: ctx.value,
            row: ctx.row,
            column: ctx.column,
          });
          cached.componentRef.changeDetectorRef.detectChanges();
          return cached.hostElement;
        }
      }

      const { hostElement, componentRef } = mount(ctx);
      if (cellEl) cellCache.set(cellEl, { componentRef, hostElement });
      return hostElement;
    };
  }

  /**
   * Creates an editor function from an Angular component class.
   * Wraps {@link mountComponentRenderer} (using the `'editor'` pool for per-cell
   * cleanup) plus editor-specific wiring: callback bridge, mount-hook fan-out
   * (see {@link runEditorMountHooks}), and external value-change subscription.
   * @internal
   */
  private createComponentEditor<TRow = unknown, TValue = unknown>(
    componentClass: Type<unknown>,
  ): ColumnEditorSpec<TRow, TValue> {
    const mount = this.mountComponentRenderer<ColumnEditorContext<TRow, TValue>>(
      componentClass,
      (ctx) => ({ value: ctx.value, row: ctx.row, column: ctx.column }),
      'editor',
    );

    return (ctx: ColumnEditorContext<TRow, TValue>) => {
      const { hostElement, componentRef } = mount(ctx);

      wireEditorCallbacks<TValue>(
        hostElement,
        componentRef.instance as Record<string, unknown>,
        (value) => ctx.commit(value),
        () => ctx.cancel(),
      );
      this.runEditorMountHooks(hostElement);

      // Auto-update editor when value changes externally (e.g., via updateRow cascade
      // or Escape-revert). Update the component input and run detectChanges() —
      // the component's own template handles rendering regardless of editor type.
      ctx.onValueChange?.((newVal: unknown) => {
        try {
          // Notify the editor so it can clear stale internal state (e.g., searchText
          // in autocomplete editors) before the value input updates.
          const instance = componentRef.instance;
          if (typeof (instance as Record<string, unknown>)['onExternalValueChange'] === 'function') {
            (instance as { onExternalValueChange: (v: unknown) => void }).onExternalValueChange(newVal);
          }
          componentRef.setInput('value', newVal);
          componentRef.changeDetectorRef.detectChanges();
        } catch {
          // Component is destroyed — nothing to update.
        }
      });

      return hostElement;
    };
  }

  /**
   * Creates a header renderer function from an Angular component class.
   * Mounts the component with full header context (column, value, sortState, etc.).
   * @internal
   */
  private createComponentHeaderRenderer<TRow = unknown>(
    componentClass: Type<unknown>,
  ): (ctx: HeaderCellContext<TRow>) => HTMLElement {
    const mount = this.mountComponentRenderer<HeaderCellContext<TRow>>(componentClass, (ctx) => ({
      column: ctx.column,
      value: ctx.value,
      sortState: ctx.sortState,
      filterActive: ctx.filterActive,
      renderSortIcon: ctx.renderSortIcon,
      renderFilterButton: ctx.renderFilterButton,
    }));
    return (ctx) => mount(ctx).hostElement;
  }

  /**
   * Creates a header label renderer function from an Angular component class.
   * Mounts the component with label context (column, value).
   * @internal
   */
  private createComponentHeaderLabelRenderer<TRow = unknown>(
    componentClass: Type<unknown>,
  ): (ctx: HeaderLabelContext<TRow>) => HTMLElement {
    const mount = this.mountComponentRenderer<HeaderLabelContext<TRow>>(componentClass, (ctx) => ({
      column: ctx.column,
      value: ctx.value,
    }));
    return (ctx) => mount(ctx).hostElement;
  }

  /**
   * Creates a loading renderer function from an Angular component class.
   *
   * The component should accept a `size` input ('large' | 'small').
   * @internal
   */
  private createComponentLoadingRenderer(componentClass: Type<unknown>): (ctx: LoadingContext) => HTMLElement {
    const mount = this.mountComponentRenderer<LoadingContext>(componentClass, (ctx) => ({ size: ctx.size }));
    return (ctx) => mount(ctx).hostElement;
  }

  /**
   * Creates an empty-state renderer function from an Angular component class.
   *
   * The component receives `sourceRowCount` and `filteredOut` inputs.
   * @internal
   */
  private createComponentEmptyRenderer(componentClass: Type<unknown>): (ctx: EmptyContext) => HTMLElement {
    const mount = this.mountComponentRenderer<EmptyContext>(componentClass, (ctx) => ({
      sourceRowCount: ctx.sourceRowCount,
      filteredOut: ctx.filteredOut,
    }));
    return (ctx) => mount(ctx).hostElement;
  }

  /**
   * Create an embedded view from a `TemplateRef` and append-track it on the
   * adapter's view-ref pool so it is cleaned up on `destroy()` / `unmount()`.
   * Public so feature secondary entries can mount Angular templates (e.g.
   * master-detail rows, responsive cards) without reaching into the adapter's
   * private `viewContainerRef` / `viewRefs`.
   * @internal
   */
  createTrackedEmbeddedView<TCtx>(template: TemplateRef<TCtx>, context: TCtx): EmbeddedViewRef<TCtx> {
    const viewRef = this.viewContainerRef.createEmbeddedView(template, context);
    this.viewRefs.add(viewRef);
    viewRef.detectChanges();
    return viewRef;
  }

  /**
   * Associate a tracked embedded view with the container that owns its DOM.
   * @internal
   */
  trackViewContainer(container: HTMLElement, ref: EmbeddedViewRef<unknown>): void {
    let refs = this.viewRefsByContainer.get(container);
    if (!refs) {
      refs = new Set();
      this.viewRefsByContainer.set(container, refs);
    }
    refs.add(ref);
  }

  /**
   * Create an editor embedded view from a `TemplateRef`: tracks it in the
   * per-cell editor pool (swept by `releaseCell()` when the grid recycles the
   * cell), wraps its root nodes in a stable `display:contents` span, and runs
   * the registered editor-mount hooks against that span. Public so the editing
   * feature secondary entry can mount `*tbwEditor` / `<tbw-grid-column-editor>`
   * templates without reaching into the adapter's private view pools or
   * mount-hook fan-out.
   * @internal
   * @since 3.0.0
   */
  createEditorTemplateView<TCtx>(
    template: TemplateRef<TCtx>,
    context: TCtx,
  ): { container: HTMLElement; viewRef: EmbeddedViewRef<TCtx> } {
    const viewRef = this.viewContainerRef.createEmbeddedView(template, context);
    // Track in editor-specific pool for per-cell cleanup via releaseCell().
    this.editorViewRefs.add(viewRef);
    viewRef.detectChanges();
    // Stable wrapper so Angular's rootNodes (which may include comment
    // placeholders from <ng-container>/control flow) live inside one element.
    const container = document.createElement('span');
    container.style.display = 'contents';
    syncRootNodes(viewRef, container);
    this.trackViewContainer(container, viewRef);
    this.runEditorMountHooks(container);
    return { container, viewRef };
  }

  /**
   * Re-sync an editor embedded view's root nodes into its `display:contents`
   * container after an external `detectChanges()` (Angular control flow may
   * have added/removed nodes). Public for the editing feature's external
   * value-change handler.
   * @internal
   * @since 3.0.0
   */
  syncEditorTemplateView(viewRef: EmbeddedViewRef<unknown>, container: HTMLElement): void {
    syncRootNodes(viewRef, container);
  }

  /**
   * Processes a GroupingColumnsConfig. Delegates to the feature config
   * preprocessor installed by `@toolbox-web/grid-angular/features/grouping-columns`,
   * which handles converting Angular component class references to actual
   * renderer functions. Returns the input config unchanged if the feature
   * is not imported.
   */
  processGroupingColumnsConfig<TConfig>(config: TConfig): TConfig {
    return this.applyFeatureConfigPreprocessor('groupingColumns', config);
  }

  /**
   * Processes a GroupingRowsConfig. Delegates to the feature config preprocessor
   * installed by `@toolbox-web/grid-angular/features/grouping-rows`.
   */
  processGroupingRowsConfig<TConfig>(config: TConfig): TConfig {
    return this.applyFeatureConfigPreprocessor('groupingRows', config);
  }

  /**
   * Processes a PinnedRowsConfig. Delegates to the feature config preprocessor
   * installed by `@toolbox-web/grid-angular/features/pinned-rows`.
   */
  processPinnedRowsConfig<TConfig>(config: TConfig): TConfig {
    return this.applyFeatureConfigPreprocessor('pinnedRows', config);
  }

  /**
   * Run a registered feature-config preprocessor against `config`, returning
   * the original config unchanged when the feature is not imported.
   * @internal
   */
  private applyFeatureConfigPreprocessor<TConfig>(name: FeatureName, config: TConfig): TConfig {
    if (!config || typeof config !== 'object') return config;
    const preprocessor = getFeatureConfigPreprocessor(name);
    if (!preprocessor) return config;
    return preprocessor(config, this) as TConfig;
  }

  /**
   * Sets component inputs using Angular's setInput API.
   * @internal
   */
  private setComponentInputs(componentRef: ComponentRef<unknown>, inputs: Record<string, unknown>): void {
    for (const [key, value] of Object.entries(inputs)) {
      try {
        componentRef.setInput(key, value);
      } catch {
        // Input doesn't exist on component - that's okay, some inputs are optional
      }
    }
  }

  /**
   * Called when a cell's content is about to be wiped (e.g., exiting edit mode,
   * scroll-recycling a row, or rebuilding a row).
   *
   * Destroys any embedded views or component refs whose DOM is
   * inside the given cell element. This prevents memory leaks from
   * orphaned Angular views that would otherwise stay in the change
   * detection tree indefinitely. Inside a batch, renderer refs are only
   * destroyed at the outermost {@link endBatch} if their DOM was not
   * re-mounted meanwhile (e.g. a cached card host moved to a surviving row).
   */
  releaseCell(cellEl: HTMLElement): void {
    if (this.batchDepth > 0) {
      this.deferInside(cellEl);
    } else {
      this.destroyViewsInside(this.viewRefs, cellEl);
      this.destroyComponentsInside(this.componentRefs, cellEl);
    }
    this.destroyViewsInside(this.editorViewRefs, cellEl);
    this.destroyComponentsInside(this.editorComponentRefs, cellEl, true);
    // Detach editor-mount hook teardowns for editor hosts inside this cell.
    for (const [hostEl, unsub] of this.editorMountTeardowns) {
      if (cellEl.contains(hostEl)) {
        unsub();
        this.editorMountTeardowns.delete(hostEl);
      }
    }
  }

  /**
   * Open a teardown batch. Renderer refs released by {@link releaseCell} or
   * {@link unmount} while a batch is open are destroyed at the outermost
   * {@link endBatch} only if their DOM was not re-mounted in the meantime, so
   * a cached component host that moves to another row keeps its local state.
   * Calls nest.
   */
  beginBatch(_gridEl?: HTMLElement): void {
    this.batchDepth++;
  }

  /**
   * Close a teardown batch opened by {@link beginBatch}; the outermost call
   * destroys every deferred ref whose DOM is no longer mounted.
   */
  endBatch(gridEl?: HTMLElement): void {
    this.batchDepth = Math.max(0, this.batchDepth - 1);
    if (this.batchDepth !== 0) return;
    // A render can run while the grid itself is detached, so DOM still inside the grid counts as mounted.
    const isLive = (node: Node) => node.isConnected || !!gridEl?.contains(node);
    for (const [ref, container] of this.pendingViews) {
      if (!this.viewRefs.has(ref)) continue;
      if (!ref.destroyed && ref.rootNodes.some(isLive)) continue;
      ref.destroy();
      this.viewRefs.delete(ref);
      this.untrack(this.viewRefsByContainer, container, ref);
    }
    for (const [ref, container] of this.pendingComponents) {
      if (!this.componentRefs.has(ref)) continue;
      if (!ref.hostView.destroyed && isLive(ref.location.nativeElement)) continue;
      ref.destroy();
      this.componentRefs.delete(ref);
      this.untrack(this.componentRefsByContainer, container, ref);
    }
    this.pendingViews.clear();
    this.pendingComponents.clear();
  }

  /**
   * Unmount a specific container (e.g., detail panel, tool panel).
   * Finds the matching view or component ref whose DOM nodes are inside
   * the container and properly destroys it to prevent memory leaks.
   */
  unmount(container: HTMLElement): void {
    if (this.batchDepth > 0) {
      this.deferInside(container);
      return;
    }
    this.destroyViewsInside(this.viewRefs, container);
    this.destroyComponentsInside(this.componentRefs, container);
  }

  /** Queue the renderer refs indexed under `container` (or a descendant) for the outermost {@link endBatch}. */
  private deferInside(container: HTMLElement): void {
    for (const descendant of [container, ...container.querySelectorAll<HTMLElement>('*')]) {
      const views = this.viewRefsByContainer.get(descendant);
      if (views) {
        for (const ref of views) {
          if (this.viewRefs.has(ref)) this.pendingViews.set(ref, descendant);
        }
      }
      const components = this.componentRefsByContainer.get(descendant);
      if (components) {
        for (const ref of components) {
          if (this.componentRefs.has(ref)) this.pendingComponents.set(ref, descendant);
        }
      }
    }
  }

  private untrack<TRef>(index: WeakMap<HTMLElement, Set<TRef>>, container: HTMLElement, ref: TRef): void {
    const refs = index.get(container);
    if (!refs) return;
    refs.delete(ref);
    if (refs.size === 0) index.delete(container);
  }

  private destroyViewsInside(pool: Set<EmbeddedViewRef<unknown>>, container: HTMLElement): void {
    for (const descendant of [container, ...container.querySelectorAll<HTMLElement>('*')]) {
      const refs = this.viewRefsByContainer.get(descendant);
      if (!refs) continue;
      for (const ref of refs) {
        if (pool.has(ref)) {
          ref.destroy();
          pool.delete(ref);
          refs.delete(ref);
        }
      }
      if (refs.size === 0) this.viewRefsByContainer.delete(descendant);
    }
  }

  private destroyComponentsInside(
    pool: Set<ComponentRef<unknown>>,
    container: HTMLElement,
    fallbackToContainment = false,
  ): void {
    let matched = false;
    for (const descendant of [container, ...container.querySelectorAll<HTMLElement>('*')]) {
      const refs = this.componentRefsByContainer.get(descendant);
      if (!refs) continue;
      for (const ref of refs) {
        if (pool.has(ref)) {
          matched = true;
          ref.destroy();
          pool.delete(ref);
          refs.delete(ref);
        }
      }
      if (refs.size === 0) this.componentRefsByContainer.delete(descendant);
    }
    if (fallbackToContainment && !matched) {
      for (const ref of pool) {
        if (container.contains(ref.location.nativeElement)) {
          ref.destroy();
          pool.delete(ref);
        }
      }
    }
  }

  private trackComponentContainer(container: HTMLElement, ref: ComponentRef<unknown>): void {
    let refs = this.componentRefsByContainer.get(container);
    if (!refs) {
      refs = new Set();
      this.componentRefsByContainer.set(container, refs);
    }
    refs.add(ref);
  }

  /**
   * Clean up all view references and component references.
   * Call this when your app/component is destroyed.
   */
  destroy(): void {
    this.viewRefs.forEach((ref) => ref.destroy());
    this.viewRefs = new Set();
    this.editorViewRefs.forEach((ref) => ref.destroy());
    this.editorViewRefs = new Set();
    this.componentRefs.forEach((ref) => ref.destroy());
    this.componentRefs = new Set();
    this.editorComponentRefs.forEach((ref) => ref.destroy());
    this.editorComponentRefs = new Set();
    this.editorMountTeardowns.forEach((unsub) => unsub());
    this.editorMountTeardowns.clear();
    this.pendingViews.clear();
    this.pendingComponents.clear();
    this.viewRefsByContainer = new WeakMap();
    this.componentRefsByContainer = new WeakMap();
  }

  /**
   * Runs every registered {@link EditorMountHook} against a freshly mounted
   * editor host once it has been parented to the grid. The grid is resolved
   * lazily via `queueMicrotask` because the host is appended to the cell
   * *after* the editor wrapper returns. Mirror of Vue's
   * `attachBeforeEditCloseFlush` and React's `wrapReactEditor`
   * queueMicrotask bridge.
   *
   * Without any feature imports the hook list is empty and this is a no-op
   * — `before-edit-close` blur handling lives in
   * `@toolbox-web/grid-angular/features/editing`.
   * @internal
   */
  private runEditorMountHooks(host: HTMLElement): void {
    queueMicrotask(() => {
      const gridEl = host.closest('tbw-grid, [data-tbw-grid]') as HTMLElement | null;
      if (!gridEl) return;
      this.editorMountTeardowns.set(host, notifyEditorMounted(host, gridEl));
    });
  }
}
