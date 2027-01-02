<script lang="ts">
import { DataGridElement as GridElement } from '@toolbox-web/grid';
import { GridAdapter } from './vue-grid-adapter';

// Must live in a plain <script> block: top-level statements in <script setup>
// compile into setup() and would create + register a new adapter per <TbwGrid> (#835).
let globalAdapter: GridAdapter | null = null;

function ensureAdapterRegistered(): GridAdapter {
  if (!globalAdapter) {
    globalAdapter = new GridAdapter();
    GridElement.registerAdapter(globalAdapter);
  }
  return globalAdapter;
}

// Register at module load so the adapter exists before any grid parses its light DOM.
ensureAdapterRegistered();
</script>

<script setup lang="ts" generic="TRow = unknown">
import type {
  BaseGridPlugin,
  ColumnConfig,
  ColumnInferenceMode,
  DataGridElement,
  FitMode,
  GridConfig,
} from '@toolbox-web/grid';
import type {
  BaselinesCapturedDetail,
  BeforeEditCloseDetail,
  CellActivateDetail,
  CellCancelDetail,
  CellChangeDetail,
  CellClickDetail,
  CellCommitDetail,
  ChangedRowsResetDetail,
  ClipboardConfig,
  ColumnMoveDetail,
  ColumnResizeDetail,
  ColumnResizeResetDetail,
  ColumnVirtualizationConfig,
  ColumnVisibilityDetail,
  ContextMenuConfig,
  ContextMenuOpenDetail,
  CopyDetail,
  DataChangeDetail,
  DataGridEventMap,
  DetailExpandDetail,
  DetailLoadErrorDetail,
  DirtyChangeDetail,
  EditCloseDetail,
  EditingConfig,
  EditOpenDetail,
  ExportCompleteDetail,
  ExportConfig,
  FilterChangeDetail,
  FilterConfig,
  GridColumnState,
  GroupCollapseDetail,
  GroupExpandDetail,
  GroupingColumnsConfig,
  GroupingRowsConfig,
  GroupLoadErrorDetail,
  GroupToggleDetail,
  HistoryChangeDetail,
  MasterDetailConfig,
  MultiSortConfig,
  PasteDetail,
  PasteRejectedDetail,
  PinnedRowsConfig,
  PivotConfig,
  PrintCompleteDetail,
  PrintConfig,
  PrintStartDetail,
  RenderDetail,
  ReorderConfig,
  ResponsiveChangeDetail,
  ResponsivePluginConfig,
  RowClickDetail,
  RowCommitDetail,
  RowDragDropConfig,
  RowDragEndDetail,
  RowDragStartDetail,
  RowDropDetail,
  RowMoveDetail,
  RowTransferDetail,
  SelectionChangeDetail,
  SelectionConfig,
  ServerSideConfig,
  SortChangeDetail,
  StickyRowsConfig,
  TbwScrollDetail,
  TooltipConfig,
  TreeConfig,
  TreeExpandDetail,
  TreeLoadEndDetail,
  TreeLoadErrorDetail,
  TreeLoadStartDetail,
  UndoRedoConfig,
  UndoRedoDetail,
  VisibilityConfig,
} from '@toolbox-web/grid/all';
import { createPluginsFromFeatures } from '@toolbox-web/grid/features/registry';
import {
  computed,
  inject,
  nextTick,
  onActivated,
  onBeforeUnmount,
  onBeforeUpdate,
  onDeactivated,
  onMounted,
  provide,
  ref,
  shallowRef,
  toRaw,
  useAttrs,
  watch,
  type PropType,
} from 'vue';
import { applyColumnDefaults, normalizeColumns, type ColumnShorthand } from './column-shorthand';
import { getFeaturePropKeys } from './feature-prop-keys';
import {
  bindSlotOwners,
  resolveFeatureCallback,
  updateFeatureCallbackSlots,
  wrapFeatureCallback,
  type FeatureCallbackSlot,
} from './feature-callback-slots';
import { useGridIcons } from './grid-icon-registry';
import { useGridTypeDefaults } from './grid-type-registry';
import { setTeleportManager } from './teleport-bridge';
import { TeleportManager, type TeleportManagerHandle } from './teleport-manager';
import { GRID_ELEMENT_KEY, GRID_OWNER_KEY, registerOwnedGrid } from './use-grid';
import { notifyPostMount } from './post-mount-refresh-hooks';
import { computeRowDiff, isUnmutated } from './row-diff';

// TbwGrid renders a fragment root (<TeleportManager> + <tbw-grid>). Disable
// Vue's automatic attribute fallthrough — we forward `class`, `style` and any
// other non-feature attributes onto the inner `<tbw-grid>` element instead.
// Without this, Vue logs an
// "Extraneous non-props attributes" warning whenever consumers add `class=`
// or any custom attribute to the component.
defineOptions({ inheritAttrs: false });

/**
 * Props for TbwGrid component
 */
const props = defineProps({
  /** Row data to display */
  rows: {
    type: Array as PropType<TRow[]>,
    default: () => [],
  },
  /**
   * Column definitions. Accepts either full ColumnConfig objects or shorthand
   * strings such as `'name'` or `'salary:number'`. Shorthands auto-generate
   * human-readable headers from the field name.
   *
   * @example
   * ```vue
   * <TbwGrid :columns="['id:number', 'name', { field: 'status', editable: true }]" />
   * ```
   */
  columns: {
    type: Array as PropType<ColumnShorthand<TRow>[]>,
    default: undefined,
  },
  /**
   * Default column properties applied to every column in `columns`.
   * Individual column properties override these defaults.
   *
   * @example
   * ```vue
   * <TbwGrid
   *   :column-defaults="{ sortable: true, resizable: true }"
   *   :columns="[{ field: 'id', sortable: false }, { field: 'name' }]"
   * />
   * ```
   */
  columnDefaults: {
    type: Object as PropType<Partial<ColumnConfig<TRow>>>,
    default: undefined,
  },
  /** Full grid configuration */
  gridConfig: {
    type: Object as PropType<GridConfig<TRow>>,
    default: undefined,
  },
  /**
   * Manually instantiated plugins (escape hatch for advanced configuration).
   * When provided, feature props are ignored — only plugins from this list
   * plus any declared in `gridConfig.plugins` are used.
   *
   * @example
   * ```ts
   * import { SelectionPlugin } from '@toolbox-web/grid/plugins/selection';
   * const plugins = [new SelectionPlugin({ mode: 'range', checkbox: true })];
   * // <TbwGrid :rows="rows" :plugins="plugins" />
   * ```
   */
  plugins: {
    type: Array as PropType<BaseGridPlugin[]>,
    default: undefined,
  },
  /** Fit mode shorthand */
  fitMode: {
    type: String as PropType<FitMode>,
    default: undefined,
  },
  /**
   * How automatic column inference combines with explicitly provided columns.
   * - `'auto'` (default): infer only when no columns are provided.
   * - `'merge'`: always infer from data, then overlay provided columns by `field`.
   */
  columnInference: {
    type: String as PropType<ColumnInferenceMode>,
    default: undefined,
  },

  // ═══════════════════════════════════════════════════════════════════
  // GRID-WIDE TOGGLES
  // ═══════════════════════════════════════════════════════════════════

  /**
   * Grid-wide sorting toggle.
   * When false, disables sorting for all columns regardless of their individual `sortable` setting.
   * @default true
   */
  sortable: {
    type: Boolean as PropType<boolean>,
    default: undefined,
  },
  /**
   * Grid-wide filtering toggle.
   * When false, disables filtering for all columns regardless of their individual `filterable` setting.
   * Requires the FilteringPlugin to be loaded (via `filtering` prop or feature import).
   * @default true
   */
  filterable: {
    type: Boolean as PropType<boolean>,
    default: undefined,
  },
  /**
   * Grid-wide selection toggle.
   * When false, disables selection for all rows/cells.
   * Requires the SelectionPlugin to be loaded (via `selection` prop or feature import).
   * @default true
   */
  selectable: {
    type: Boolean as PropType<boolean>,
    default: undefined,
  },
  /**
   * Show a loading overlay on the grid.
   * Use this during initial data fetch or refresh operations.
   * @default false
   */
  loading: {
    type: Boolean as PropType<boolean>,
    default: undefined,
  },
  /**
   * Custom CSS styles to inject into the grid via `document.adoptedStyleSheets`.
   */
  customStyles: {
    type: String as PropType<string>,
    default: undefined,
  },

  // ═══════════════════════════════════════════════════════════════════
  // FEATURE PROPS - Declarative plugin configuration
  // ═══════════════════════════════════════════════════════════════════

  /** Enable cell/row/range selection */
  selection: {
    type: [String, Object] as PropType<'cell' | 'row' | 'range' | SelectionConfig<TRow>>,
    default: undefined,
  },
  /** Enable inline cell editing */
  editing: {
    type: [Boolean, String, Object] as PropType<boolean | 'click' | 'dblclick' | 'manual' | EditingConfig>,
    default: undefined,
  },
  /** Enable clipboard copy/paste */
  clipboard: {
    type: [Boolean, Object] as PropType<boolean | ClipboardConfig>,
    default: undefined,
  },
  /** Enable right-click context menu */
  contextMenu: {
    type: [Boolean, Object] as PropType<boolean | ContextMenuConfig>,
    default: undefined,
  },
  /** Enable multi-column sorting */
  multiSort: {
    type: [Boolean, String, Object] as PropType<boolean | 'single' | 'multi' | MultiSortConfig>,
    default: undefined,
  },
  /** Enable column filtering */
  filtering: {
    type: [Boolean, Object] as PropType<boolean | FilterConfig<TRow>>,
    default: undefined,
  },
  /** Enable column drag-to-reorder */
  reorderColumns: {
    type: [Boolean, Object] as PropType<boolean | ReorderConfig>,
    default: undefined,
  },
  /** Enable column visibility toggle panel */
  visibility: {
    type: [Boolean, Object] as PropType<boolean | VisibilityConfig>,
    default: undefined,
  },
  /** Enable pinned/sticky columns */
  pinnedColumns: {
    type: Boolean as PropType<boolean>,
    default: undefined,
  },
  /** Enable multi-level column headers */
  groupingColumns: {
    type: [Boolean, Object] as PropType<boolean | GroupingColumnsConfig>,
    default: undefined,
  },
  /** Enable horizontal column virtualization */
  columnVirtualization: {
    type: [Boolean, Object] as PropType<boolean | ColumnVirtualizationConfig>,
    default: undefined,
  },
  /** Enable row drag-and-drop within and across grids */
  rowDragDrop: {
    type: [Boolean, Object] as PropType<boolean | RowDragDropConfig<TRow>>,
    default: undefined,
  },
  /** Enable row grouping by field values */
  groupingRows: {
    type: Object as PropType<GroupingRowsConfig>,
    default: undefined,
  },
  /** Enable pinned rows */
  pinnedRows: {
    type: [Boolean, Object] as PropType<boolean | PinnedRowsConfig>,
    default: undefined,
  },
  /** Enable rows that stick to the viewport top while their section scrolls */
  stickyRows: {
    type: Object as PropType<StickyRowsConfig>,
    default: undefined,
  },
  /** Enable hierarchical tree view */
  tree: {
    type: [Boolean, Object] as PropType<boolean | TreeConfig>,
    default: undefined,
  },
  /** Enable master-detail expandable rows */
  masterDetail: {
    type: Object as PropType<MasterDetailConfig>,
    default: undefined,
  },
  /** Enable responsive card layout */
  responsive: {
    type: [Boolean, Object] as PropType<boolean | ResponsivePluginConfig>,
    default: undefined,
  },
  /** Enable undo/redo for cell edits */
  undoRedo: {
    type: [Boolean, Object] as PropType<boolean | UndoRedoConfig>,
    default: undefined,
  },
  /** Enable CSV/JSON export */
  export: {
    type: [Boolean, Object] as PropType<boolean | ExportConfig>,
    default: undefined,
  },
  /** Enable print functionality */
  print: {
    type: [Boolean, Object] as PropType<boolean | PrintConfig>,
    default: undefined,
  },
  /** Enable pivot table functionality */
  pivot: {
    type: Object as PropType<PivotConfig>,
    default: undefined,
  },
  /** Enable server-side data operations */
  serverSide: {
    type: Object as PropType<ServerSideConfig>,
    default: undefined,
  },
  /** Enable tooltip display for header and cell content */
  tooltip: {
    type: [Boolean, Object] as PropType<boolean | TooltipConfig>,
    default: undefined,
  },
});

/**
 * Grid events forwarded as Vue emits (`grid.on` → `emit`). Payload types live on
 * `defineEmits`; `satisfies` rejects names that are not core grid events.
 */
const FORWARDED_EVENTS = [
  'cell-click',
  'row-click',
  'cell-activate',
  'cell-change',
  'cell-commit',
  'cell-cancel',
  'row-commit',
  'changed-rows-reset',
  'edit-open',
  'before-edit-close',
  'edit-close',
  'dirty-change',
  'baselines-captured',
  'data-change',
  'sort-change',
  'filter-change',
  'column-resize',
  'column-resize-reset',
  'column-move',
  'column-visibility',
  'column-state-change',
  'selection-change',
  'row-move',
  'row-drag-start',
  'row-drag-end',
  'row-drop',
  'row-transfer',
  'group-toggle',
  'group-expand',
  'group-collapse',
  'group-load-error',
  'tree-expand',
  'tree-load-start',
  'tree-load-end',
  'tree-load-error',
  'detail-expand',
  'detail-load-error',
  'responsive-change',
  'context-menu-open',
  'copy',
  'paste',
  'paste-rejected',
  // The UndoRedoPlugin emits two distinct events: `undo` and `redo` (not the
  // combined `undo-redo` name). Listening to `undo-redo` would silently never
  // fire — keep these separate to mirror the React adapter and match the
  // plugin's actual emit calls.
  'undo',
  'redo',
  'history-change',
  'export-complete',
  'print-start',
  'print-complete',
  'tbw-scroll',
  'render',
] as const satisfies readonly (keyof DataGridEventMap<unknown>)[];

// ──────────────────────────────────────────────────────────────────────
// Forward-only event coverage guard (mirrors React `event-props.ts` and the
// Angular `Grid` directive). If a new event lands in core's `DataGridEventMap`
// — including via plugin module augmentation from `@toolbox-web/grid/all` — but
// `FORWARDED_EVENTS` lacks it, the assignment below stops type-checking.
//
// `mount-external-editor` / `mount-external-view` are internal plumbing (the
// adapter itself is the sole listener); `column-reorder-request` is an
// inter-plugin request.
//
// NOTE: the `= true` assignment is load-bearing — a bare `type` alias is never
// checked, which is how Angular's equivalent guard sat inert for releases.
// ──────────────────────────────────────────────────────────────────────
type _IntentionallyOmittedEvents = 'mount-external-editor' | 'mount-external-view' | 'column-reorder-request';

type _MissingEmits = Exclude<
  keyof DataGridEventMap<unknown>,
  (typeof FORWARDED_EVENTS)[number] | _IntentionallyOmittedEvents
>;

const _emitsCoverCore: [_MissingEmits] extends [never]
  ? true
  : ['Missing Vue emits for core grid events:', _MissingEmits] = true;
void _emitsCoverCore;

/**
 * Emits for TbwGrid — all grid events forwarded as Vue emits.
 */
const emit = defineEmits<{
  (e: 'cell-click', event: CustomEvent<CellClickDetail<TRow>>): void;
  (e: 'row-click', event: CustomEvent<RowClickDetail<TRow>>): void;
  (e: 'cell-activate', event: CustomEvent<CellActivateDetail<TRow>>): void;
  (e: 'cell-change', event: CustomEvent<CellChangeDetail<TRow>>): void;
  (e: 'cell-commit', event: CustomEvent<CellCommitDetail<TRow>>): void;
  (e: 'cell-cancel', event: CustomEvent<CellCancelDetail>): void;
  (e: 'row-commit', event: CustomEvent<RowCommitDetail<TRow>>): void;
  (e: 'changed-rows-reset', event: CustomEvent<ChangedRowsResetDetail<TRow>>): void;
  (e: 'edit-open', event: CustomEvent<EditOpenDetail<TRow>>): void;
  (e: 'before-edit-close', event: CustomEvent<BeforeEditCloseDetail<TRow>>): void;
  (e: 'edit-close', event: CustomEvent<EditCloseDetail<TRow>>): void;
  (e: 'dirty-change', event: CustomEvent<DirtyChangeDetail<TRow>>): void;
  (e: 'baselines-captured', event: CustomEvent<BaselinesCapturedDetail>): void;
  (e: 'data-change', event: CustomEvent<DataChangeDetail>): void;
  (e: 'sort-change', event: CustomEvent<SortChangeDetail>): void;
  (e: 'filter-change', event: CustomEvent<FilterChangeDetail>): void;
  (e: 'column-resize', event: CustomEvent<ColumnResizeDetail>): void;
  (e: 'column-resize-reset', event: CustomEvent<ColumnResizeResetDetail>): void;
  (e: 'column-move', event: CustomEvent<ColumnMoveDetail>): void;
  (e: 'column-visibility', event: CustomEvent<ColumnVisibilityDetail>): void;
  (e: 'column-state-change', event: CustomEvent<GridColumnState>): void;
  (e: 'selection-change', event: CustomEvent<SelectionChangeDetail>): void;
  (e: 'row-move', event: CustomEvent<RowMoveDetail<TRow>>): void;
  (e: 'row-drag-start', event: CustomEvent<RowDragStartDetail<TRow>>): void;
  (e: 'row-drag-end', event: CustomEvent<RowDragEndDetail<TRow>>): void;
  (e: 'row-drop', event: CustomEvent<RowDropDetail<TRow>>): void;
  (e: 'row-transfer', event: CustomEvent<RowTransferDetail<TRow>>): void;
  (e: 'group-toggle', event: CustomEvent<GroupToggleDetail>): void;
  (e: 'group-expand', event: CustomEvent<GroupExpandDetail>): void;
  (e: 'group-collapse', event: CustomEvent<GroupCollapseDetail>): void;
  (e: 'group-load-error', event: CustomEvent<GroupLoadErrorDetail>): void;
  (e: 'tree-expand', event: CustomEvent<TreeExpandDetail<TRow>>): void;
  (e: 'tree-load-start', event: CustomEvent<TreeLoadStartDetail<TRow>>): void;
  (e: 'tree-load-end', event: CustomEvent<TreeLoadEndDetail<TRow>>): void;
  (e: 'tree-load-error', event: CustomEvent<TreeLoadErrorDetail<TRow>>): void;
  (e: 'detail-expand', event: CustomEvent<DetailExpandDetail>): void;
  (e: 'detail-load-error', event: CustomEvent<DetailLoadErrorDetail>): void;
  (e: 'responsive-change', event: CustomEvent<ResponsiveChangeDetail>): void;
  (e: 'context-menu-open', event: CustomEvent<ContextMenuOpenDetail>): void;
  (e: 'copy', event: CustomEvent<CopyDetail>): void;
  (e: 'paste', event: CustomEvent<PasteDetail>): void;
  (e: 'paste-rejected', event: CustomEvent<PasteRejectedDetail>): void;
  (e: 'undo', event: CustomEvent<UndoRedoDetail>): void;
  (e: 'redo', event: CustomEvent<UndoRedoDetail>): void;
  (e: 'history-change', event: CustomEvent<HistoryChangeDetail>): void;
  (e: 'export-complete', event: CustomEvent<ExportCompleteDetail>): void;
  (e: 'print-start', event: CustomEvent<PrintStartDetail>): void;
  (e: 'print-complete', event: CustomEvent<PrintCompleteDetail>): void;
  (e: 'tbw-scroll', event: CustomEvent<TbwScrollDetail>): void;
  (e: 'render', event: CustomEvent<RenderDetail>): void;
}>();

// Template ref for the grid element
const gridRef = ref<DataGridElement<TRow> | null>(null);

// The custom-element tag this bundle's grid is registered under. Equals
// `'tbw-grid'` in the single-version case; falls back to a version-suffixed
// tag when a different grid version was registered first. See issue #339.
const gridTag = GridElement.activeTag;

// Template ref for the TeleportManager — exposes a TeleportManagerHandle
// that the teleport-bridge uses to render Vue content into grid containers
// while preserving the parent Vue context (provide/inject, Pinia, Router, i18n).
const teleportManagerRef = ref<TeleportManagerHandle | null>(null);

// Provide grid element to descendants (for useGrid composable)
provide(GRID_ELEMENT_KEY, gridRef);

// Register with the nearest component that called a grid composable (#834);
// shadow the key so grids placed directly in our slots never register with it.
const gridOwner = inject(GRID_OWNER_KEY, null);
provide(GRID_OWNER_KEY, null);
let releaseOwner: (() => void) | undefined;
const claimOwner = () => {
  if (gridOwner && gridRef.value && !releaseOwner) {
    releaseOwner = registerOwnedGrid(gridOwner, gridRef.value as DataGridElement);
  }
};
const unclaimOwner = () => {
  releaseOwner?.();
  releaseOwner = undefined;
};
onMounted(claimOwner);
onActivated(claimOwner);
onDeactivated(unclaimOwner);
onBeforeUnmount(unclaimOwner);

// Get type defaults and icons from providers
const typeDefaults = useGridTypeDefaults();
const iconOverrides = useGridIcons();
const attrs = useAttrs();

const featureCallbackTokens = new WeakMap<Function, number>();
const featureObjectTokens = new WeakMap<object, number>();
let nextFeatureCallbackToken = 0;
let nextFeatureObjectToken = 0;

/**
 * VNodes and component objects are plain objects, but copying them or wrapping `setup`
 * (Vue reads `setup.length`) would break them, so their callbacks keep identity tokens.
 */
function isVueComponentLike(value: object): boolean {
  const record = value as Record<string, unknown>;
  return '__v_isVNode' in record || '__name' in record || typeof record['setup'] === 'function';
}

/**
 * Serialize feature props for change detection. Callbacks reached through plain objects
 * and arrays are recorded in `slotPaths` and served from latest-ref slots, so their
 * identity stays out of the signature (#824); other callbacks keep an identity token.
 */
function featureValueSignature(
  value: unknown,
  seen: WeakMap<object, number>,
  circular: number[],
  slotPaths: string[][],
  path: string[] = [],
  wrappable = true,
): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'undefined':
      return 'undefined';
    case 'string':
      return `string:${JSON.stringify(value)}`;
    case 'number':
      return `number:${Object.is(value, -0) ? '-0' : String(value)}`;
    case 'boolean':
      return `boolean:${value}`;
    case 'bigint':
      return `bigint:${value.toString()}`;
    case 'symbol':
      return `symbol:${String(value)}`;
    case 'function': {
      // path[0] is the feature name; a feature value that is itself a function stays tokenized.
      if (wrappable && path.length > 1) {
        slotPaths.push(path);
        // Bridges branch on arity (imperative `(container, params)` filter panels), so it stays in the key.
        return `function:arity:${value.length}`;
      }
      let token = featureCallbackTokens.get(value);
      if (token === undefined) {
        token = ++nextFeatureCallbackToken;
        featureCallbackTokens.set(value, token);
      }
      return `function:${token}`;
    }
  }

  if (typeof value !== 'object') return String(value);

  let seenId = seen.get(value);
  if (seenId === undefined) {
    seenId = circular.length;
    circular.push(seenId);
    seen.set(value, seenId);
  } else {
    return `cycle:${seenId}`;
  }
  // `seen` holds ancestors only: a shared, non-cyclic object is described (and its callbacks
  // slotted) at every path that reaches it.
  try {
    return objectSignature(value, seen, circular, slotPaths, path, wrappable);
  } finally {
    seen.delete(value);
  }
}

function objectSignature(
  value: object,
  seen: WeakMap<object, number>,
  circular: number[],
  slotPaths: string[][],
  path: string[],
  wrappable: boolean,
): string {
  if (Array.isArray(value)) {
    return `array:[${value.map((item, index) => featureValueSignature(item, seen, circular, slotPaths, [...path, String(index)], wrappable)).join(',')}]`;
  }
  if (value instanceof Map) {
    return `map:{${Array.from(
      value.entries(),
      ([key, item]) =>
        `${featureValueSignature(key, seen, circular, slotPaths, path, false)}=>${featureValueSignature(item, seen, circular, slotPaths, path, false)}`,
    ).join(',')}}`;
  }
  if (value instanceof Set) {
    return `set:{${Array.from(value, (item) => featureValueSignature(item, seen, circular, slotPaths, path, false)).join(',')}}`;
  }
  if (value instanceof Date) return `date:${value.getTime()}`;
  if (value instanceof RegExp) return `regexp:${value.toString()}`;

  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    let token = featureObjectTokens.get(value);
    if (token === undefined) {
      token = ++nextFeatureObjectToken;
      featureObjectTokens.set(value, token);
    }
    return `instance:${token}`;
  }

  const entries = Object.keys(value)
    .sort()
    .map(
      (key) =>
        `${JSON.stringify(key)}:${featureValueSignature((value as Record<string, unknown>)[key], seen, circular, slotPaths, [...path, key], wrappable && !isVueComponentLike(value))}`,
    );
  return `object:{${entries.join(',')}}`;
}

function splitFeatureAttrs() {
  const keys = new Set<string>(getFeaturePropKeys());
  const features: Record<string, unknown> = {};
  const forwarded: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(attrs)) {
    const feature = key.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
    if (keys.has(feature)) features[feature] = value;
    else forwarded[key] = value;
  }
  return { features, forwarded };
}

// Vue attributes are not watchable, so snapshot feature values on component updates.
const featureAttrs = shallowRef(splitFeatureAttrs().features);
const featureAttrsVersion = ref(0);
watch(featureAttrs, () => featureAttrsVersion.value++, { deep: true });
onBeforeUpdate(() => {
  const next = splitFeatureAttrs().features;
  const previous = featureAttrs.value;
  if (
    Object.keys(next).length !== Object.keys(previous).length ||
    Object.keys(next).some((key) => !Object.is(next[key], previous[key]))
  ) {
    featureAttrs.value = next;
  }
});

/**
 * Create plugins from feature props. Delegates to the core registry's
 * `createPluginsFromFeatures` so dependency validation (e.g. `undoRedo`
 * requires `editing`, `clipboard` requires `selection`) and dependency
 * ordering are shared with the React adapter and `gridConfig.features`.
 *
 * The list of feature prop names is read from the `feature-prop-keys`
 * registry (pre-populated with all built-ins at module load) so third-party
 * features can extend the recognised prop set via `registerFeaturePropKey`
 * without forking `<TbwGrid>`.
 */
function createFeaturePlugins(featureProps: Record<string, unknown>): BaseGridPlugin[] {
  // Manual `plugins` prop is an escape hatch: when present it takes over
  // entirely, matching `<DataGrid plugins={...}>` in the React adapter.
  if (props.plugins) return [];
  return createPluginsFromFeatures(featureProps) as BaseGridPlugin[];
}

let cachedFeatureKey: string | undefined;
let cachedFeaturePlugins: BaseGridPlugin[] = [];
let featureCallbackSlots: FeatureCallbackSlot[] = [];

function collectFeatureProps(): Record<string, unknown> {
  const featureProps: Record<string, unknown> = { ...featureAttrs.value };
  for (const feature of getFeaturePropKeys()) {
    const propValue = props[feature as keyof typeof props];
    if (propValue !== undefined) {
      featureProps[feature] = propValue;
    }
  }
  return featureProps;
}

const featurePlugins = computed(() => {
  if (props.plugins) return [] as BaseGridPlugin[];

  const featureProps = collectFeatureProps();
  void featureAttrsVersion.value;
  const slotPaths: string[][] = [];
  const key = featureValueSignature(featureProps, new WeakMap(), [], slotPaths);
  if (key !== cachedFeatureKey) {
    cachedFeatureKey = key;
    const slots: FeatureCallbackSlot[] = [];
    let wrapped: unknown = featureProps;
    for (const path of slotPaths) wrapped = wrapFeatureCallback(wrapped, path, slots);
    bindSlotOwners(slots, wrapped, featureProps);
    featureCallbackSlots = slots;
    cachedFeaturePlugins = createFeaturePlugins(wrapped as Record<string, unknown>);
  }
  return cachedFeaturePlugins;
});

// A new callback identity with an unchanged signature re-processes rows instead of re-creating plugins (#824).
// The source reads each slot's callback path, so in-place mutation of a reactive config is tracked too;
// reading `featurePlugins` re-subscribes when the slots are rebuilt.
watch(
  () => {
    void featurePlugins.value;
    const featureProps = collectFeatureProps();
    return featureCallbackSlots.map((slot) => resolveFeatureCallback(featureProps, slot.path));
  },
  () => {
    if (updateFeatureCallbackSlots(featureCallbackSlots, collectFeatureProps())) gridRef.value?.requestRender();
  },
);

// Merged config with feature plugins
const mergedConfig = computed<GridConfig<TRow> | undefined>(() => {
  const baseConfig = props.gridConfig ?? {};
  const configPlugins = (baseConfig.plugins as BaseGridPlugin[]) ?? [];
  const manualPlugins = props.plugins ?? [];

  // Merge: manual plugins first, then feature plugins, then config plugins
  const mergedPlugins = [...manualPlugins, ...featurePlugins.value, ...configPlugins];

  // Apply icon overrides if provided
  const icons = iconOverrides ? { ...baseConfig.icons, ...iconOverrides } : baseConfig.icons;

  // Build core config overrides from individual props
  const coreConfigOverrides: Record<string, unknown> = {};
  if (props.sortable !== undefined) {
    coreConfigOverrides['sortable'] = props.sortable;
  }
  if (props.filterable !== undefined) {
    coreConfigOverrides['filterable'] = props.filterable;
  }
  if (props.selectable !== undefined) {
    coreConfigOverrides['selectable'] = props.selectable;
  }

  // Normalize shorthand strings to ColumnConfig objects and apply column
  // defaults. Individual column props override defaults.
  const processedColumns = props.columns
    ? applyColumnDefaults(normalizeColumns<TRow>(props.columns), props.columnDefaults)
    : undefined;

  return {
    ...baseConfig,
    ...coreConfigOverrides,
    ...(processedColumns ? { columns: processedColumns } : {}),
    ...(mergedPlugins.length > 0 ? { plugins: mergedPlugins } : {}),
    ...(icons ? { icons } : {}),
  } as GridConfig<TRow>;
});

// Unsubscribe functions for grid event listeners
const eventCleanups: (() => void)[] = [];

/**
 * Previous rows snapshot for in-place diffing (see rows watcher below).
 * Not reactive — plain variable so Vue doesn't track it.
 */
let prevRowsSnapshot: TRow[] = [];
/** Shallow copy of `prevRowsSnapshot`, used to detect that the consumer mutated that array in place. */
let prevRowsCopy: TRow[] = [];

/** Record the rows the grid now renders as the baseline for the next diff. */
function trackRows(rows: TRow[]): void {
  prevRowsSnapshot = rows ?? [];
  // Copy the raw array: iterating a reactive one would create a proxy per row.
  prevRowsCopy = mergedConfig.value?.getRowId ? [...toRaw(prevRowsSnapshot)] : [];
}

// Setup and cleanup
onMounted(() => {
  const grid = gridRef.value;
  if (!grid) return;

  // Attach the framework adapter to the grid element
  // This enables MasterDetailPlugin and ResponsivePlugin to use Vue-based renderers
  const adapter = ensureAdapterRegistered();
  (grid as any).__frameworkAdapter = adapter;

  // Wire the TeleportManager to the bridge so non-Vue code (adapter, feature
  // bridge files) can render Vue content while preserving the parent context
  // tree. Without this, the bridge falls back to `createApp()` which mounts
  // each cell renderer / editor / detail panel / tool panel in an isolated
  // Vue tree that loses provide/inject, Pinia stores, Router, and i18n.
  if (teleportManagerRef.value) {
    setTeleportManager(grid, teleportManagerRef.value);
  }

  // Pass type defaults to the adapter
  adapter.setTypeDefaults(typeDefaults ?? null, grid);

  // Subscribe to grid events and store unsubscribe functions
  // Subscribe to all grid events and forward as Vue emits
  for (const eventName of FORWARDED_EVENTS) {
    eventCleanups.push(grid.on(eventName as string, (_d: unknown, e: CustomEvent) => emit(eventName as any, e)));
  }

  // Set initial data
  if (props.rows.length > 0) {
    grid.rows = props.rows;
    trackRows(props.rows);
  }
  if (mergedConfig.value) {
    // Process through adapter before passing to grid
    grid.gridConfig = mergedConfig.value;
  }
  if (props.fitMode) {
    grid.fitMode = props.fitMode;
  }
  if (props.columnInference) {
    grid.columnInference = props.columnInference;
  }
  if (props.loading !== undefined) {
    grid.loading = props.loading;
  }
  // Handle initial custom styles
  if (props.customStyles) {
    grid.ready?.().then(() => {
      if (gridRef.value) {
        gridRef.value.registerStyles?.('vue-custom-styles', props.customStyles as string);
      }
    });
  }

  // Refresh plugins after Vue children have mounted so that late-registered
  // light DOM templates (TbwGridDetailPanel, TbwGridResponsiveCard,
  // TbwGridToolPanel, TbwGridColumn slots) are picked up by the grid.
  // Mirrors the React adapter's post-mount refresh in data-grid.tsx.
  void nextTick(() => {
    const gridEl = gridRef.value;
    if (!gridEl) return;
    // Narrow with an intersection cast instead of `as unknown as` (TS
    // conventions Priority 1). `refreshColumns`/`refreshShellHeader` are
    // optional core methods that may be absent on older grid builds.
    const g = gridEl as DataGridElement<TRow> & {
      refreshColumns?: () => void;
      refreshShellHeader?: () => void;
    };
    // Feature secondary entries (e.g. `features/master-detail`,
    // `features/responsive`) install their own refresh hooks via
    // `registerPostMountRefresh`. The adapter core no longer knows which
    // plugins need refreshing or what their refresh method is called.
    notifyPostMount(gridEl);
    // Refresh columns to pick up Vue-rendered light DOM elements
    g.refreshColumns?.();
    // Refresh shell header to pick up tool panel templates
    g.refreshShellHeader?.();
  });
});

onBeforeUnmount(() => {
  const grid = gridRef.value as unknown as HTMLElement & DataGridElement<TRow>;
  if (!grid) return;

  // Unregister TeleportManager from the bridge
  setTeleportManager(grid, null);

  // Clean up custom styles
  if (props.customStyles) {
    (grid as DataGridElement).unregisterStyles?.('vue-custom-styles');
  }

  // Unsubscribe all grid event listeners
  eventCleanups.forEach((fn) => fn());
  eventCleanups.length = 0;
});

// Watch for prop changes
//
// Smart diff: when getRowId is configured and the same rows appear in the same
// order with only their values changed, hand the new array over through
// _syncRows(): the grid takes the new row objects (it never writes into the
// previous ones, which the host may pass back, #1080) and data plugins treat
// each changed value as authoritative host data. Mirrors the React and Angular
// adapters.
//
// Rows are immutable input: assign a new array to update the grid. This must not
// be a deep watch, which would traverse every row and field (#839). `length` is
// watched so in-place adds and removes still reach a grid that holds a different
// array: one mounted with empty rows, or one changed through insertRow() or a transaction.
watch([() => props.rows, () => props.rows?.length] as const, ([newRows], [oldRows]) => {
  const grid = gridRef.value;
  if (!grid) return;

  // Same reference, different length. Core doesn't re-render an array it already
  // holds; drop the baseline then, so the next new array is a full replace.
  if (newRows === oldRows) {
    const renders = grid.sourceRows !== newRows;
    grid.rows = newRows;
    if (renders) trackRows(newRows);
    else prevRowsCopy = [];
    return;
  }

  // New array reference: attempt value-only diff.
  const getId = mergedConfig.value?.getRowId as ((row: TRow) => string) | undefined;
  const diff =
    getId && isUnmutated(toRaw(prevRowsSnapshot), prevRowsCopy)
      ? computeRowDiff(newRows, prevRowsSnapshot, getId)
      : null;

  if (diff !== null) {
    // Same rows with the same values: nothing is handed over, so the rows the grid holds stay the
    // diff baseline (a later grid edit to them must still compare as a change).
    if (diff.length === 0) return;
    try {
      grid._syncRows(newRows, diff);
    } catch {
      // The grid could not resolve the rows it holds (e.g. a `getRowId` that throws on a
      // group row): a full replace still applies the new array.
      grid.rows = newRows;
    }
    trackRows(newRows);
    return;
  }

  // Structural change (adds/removes/reorder), previous array mutated in place,
  // no getRowId, or initial load — full replace.
  grid.rows = newRows;
  trackRows(newRows);
});

watch(
  mergedConfig,
  (newConfig) => {
    if (gridRef.value && newConfig) {
      gridRef.value.gridConfig = newConfig;
    }
  },
  { deep: true },
);

watch(
  () => props.fitMode,
  (newFitMode) => {
    if (gridRef.value && newFitMode) {
      gridRef.value.fitMode = newFitMode;
    }
  },
);

watch(
  () => props.columnInference,
  (newColumnInference) => {
    if (gridRef.value) {
      gridRef.value.columnInference = newColumnInference;
    }
  },
);

watch(
  () => props.loading,
  (newLoading) => {
    if (gridRef.value && newLoading !== undefined) {
      gridRef.value.loading = newLoading;
    }
  },
);

watch(
  () => props.customStyles,
  (newStyles, oldStyles) => {
    if (!gridRef.value) return;
    const grid = gridRef.value;
    if (oldStyles && !newStyles) {
      grid.unregisterStyles?.('vue-custom-styles');
    } else if (newStyles) {
      grid.ready?.().then(() => {
        if (gridRef.value) {
          gridRef.value.registerStyles?.('vue-custom-styles', newStyles);
        }
      });
    }
  },
);

// Watch for type defaults changes
watch(
  () => typeDefaults,
  (newTypeDefaults) => {
    const grid = gridRef.value;
    if (!grid) return;
    ensureAdapterRegistered().setTypeDefaults(newTypeDefaults ?? null, grid);
  },
  { deep: true },
);

// Expose the grid element for programmatic access
defineExpose({
  /** The underlying grid element */
  gridElement: gridRef,
  /** Force a layout recalculation */
  forceLayout: () => gridRef.value?.forceLayout(),
  /** Get current grid configuration */
  getConfig: () => gridRef.value?.getConfig(),
  /** Wait for grid to be ready */
  ready: () => gridRef.value?.ready(),
});
</script>

<template>
  <!--
    TeleportManager renders portal-style Vue content into grid containers
    (cells, editors, detail panels, tool panels) while preserving the parent
    Vue context tree. Mounted as a sibling of the grid so it inherits the
    surrounding component's provide/inject, Pinia, Router, and i18n setup.
  -->
  <TeleportManager ref="teleportManagerRef" />
  <!--
    Render via `<component :is>` instead of the literal `<tbw-grid>` tag.
    When two `@toolbox-web/grid` versions coexist on a page, the second
    bundle to load registers itself under a version-suffixed tag (e.g.
    `tbw-grid-v2-11-0`); `GridElement.activeTag` reflects whichever tag
    THIS bundle actually owns. See issue #339.
  -->
  <component :is="gridTag" ref="gridRef" v-bind="splitFeatureAttrs().forwarded">
    <slot></slot>
  </component>
</template>
