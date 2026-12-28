import type { ColumnConfig, ColumnInternal, GridHost } from '../types';
import { FitModeEnum } from '../types';
import { parseColumnShorthand } from './column-shorthand';
import { INVALID_COLUMN_WIDTH, warnDiagnostic } from './diagnostics';
import { isOwnTarget } from './utils';

// #region Light DOM Parsing
/** Global DataGridElement class (may or may not be registered) */
interface FrameworkAdapterStub {
  canHandle: (el: HTMLElement) => boolean;
  createRenderer: (el: HTMLElement) => ((ctx: unknown) => Node | string | void) | undefined;
  createEditor: (el: HTMLElement) => ((ctx: unknown) => HTMLElement | string) | undefined;
  createHeaderRenderer?: (el: HTMLElement) => ((ctx: unknown) => Node | string | void | null) | undefined;
  createHeaderLabelRenderer?: (el: HTMLElement) => ((ctx: unknown) => Node | string | void | null) | undefined;
}

interface DataGridElementClass {
  getAdapters?: () => readonly FrameworkAdapterStub[];
}

function getOrderedAdapters(
  element: HTMLElement,
  adapters: readonly FrameworkAdapterStub[],
): readonly FrameworkAdapterStub[] {
  const gridEl = element.closest('tbw-grid, [data-tbw-grid]') as
    | (HTMLElement & {
        __frameworkAdapter?: FrameworkAdapterStub;
      })
    | null;
  const instanceAdapter = gridEl?.__frameworkAdapter;
  return instanceAdapter ? [instanceAdapter, ...adapters.filter((adapter) => adapter !== instanceAdapter)] : adapters;
}

/**
 * Parse `<tbw-grid-column>` elements from the host light DOM into column config objects,
 * capturing template elements for later cloning / compilation. Columns of a grid nested in
 * a cell or detail panel belong to that grid and are skipped.
 */
export function parseLightDomColumns(host: HTMLElement): ColumnInternal[] {
  const domColumns = Array.from(host.querySelectorAll<HTMLElement>('tbw-grid-column')).filter((el) =>
    isOwnTarget(host, el),
  );
  return domColumns
    .map((el) => {
      const rawField = el.getAttribute('field') || '';
      if (!rawField) return null;
      // Support `field="price:number"` shorthand (issue #276). The suffix is
      // only split off when it names a recognized primitive type. A non-empty
      // `type`/`header` attribute wins over the shorthand-derived value; an
      // empty attribute falls through to the shorthand, matching the truthy
      // (`|| undefined`) checks used elsewhere in this parser.
      const shorthand = rawField.includes(':') ? parseColumnShorthand(rawField) : undefined;
      const field = shorthand?.field ?? rawField;
      // Core does not gate `type` to a fixed allowlist — any string passes
      // through so custom column types (resolved by plugins/typeDefaults)
      // work declaratively. `ColumnConfig.type` is `ColumnType`
      // (`PrimitiveColumnType | (string & {})`), so no cast is needed.
      const type = el.getAttribute('type') || shorthand?.type || undefined;
      const header = el.getAttribute('header') || shorthand?.header || undefined;
      // Treat `attr="false"` as false. Framework adapters (notably Vue)
      // serialize boolean props to string attributes on custom elements,
      // so a Vue template `:sortable="false"` reaches the DOM as
      // `sortable="false"`. Without this guard `hasAttribute('sortable')`
      // would return true and force the column to be sortable.
      const sortable = el.hasAttribute('sortable') ? el.getAttribute('sortable') !== 'false' : undefined;
      // `__element` exposes the originating light-DOM element so plugins can
      // read their own attributes in `processColumns` (issue #272). Core no
      // longer parses plugin-owned attributes such as `editable` (editing),
      // `pinned` (pinned-columns) or `hidden`/`lock-visible` (visibility).
      const config: ColumnInternal = { field, type, header, sortable, __element: el };

      // Parse width attribute (supports px values, percentages, or plain numbers)
      const widthAttr = el.getAttribute('width');
      if (widthAttr) {
        const numericWidth = parseFloat(widthAttr);
        if (!isNaN(numericWidth) && /^\d+(\.\d+)?$/.test(widthAttr.trim())) {
          config.width = numericWidth;
        } else {
          config.width = widthAttr; // e.g. "100px", "20%", "1fr"
        }
      }

      // Parse minWidth attribute (numeric only)
      const minWidthAttr = el.getAttribute('minWidth') || el.getAttribute('min-width');
      if (minWidthAttr) {
        const numericMinWidth = parseFloat(minWidthAttr);
        if (!isNaN(numericMinWidth)) {
          config.minWidth = numericMinWidth;
        }
      }

      // Parse order attribute (non-negative integer only)
      const orderAttr = el.getAttribute('order');
      if (orderAttr) {
        const numericOrder = parseInt(orderAttr, 10);
        if (Number.isFinite(numericOrder) && numericOrder >= 0) {
          config.order = numericOrder;
        }
      }

      if (el.hasAttribute('resizable')) {
        // `resizable` defaults to true at the column level, so an explicit
        // `resizable="false"` (e.g. emitted by Vue's `:resizable="false"`)
        // must propagate as `false` — not be left undefined — or the
        // header renderer will fall back to the default and add a handle.
        config.resizable = el.getAttribute('resizable') !== 'false';
      }

      // Parse options attribute for select/typeahead: "value1:Label1,value2:Label2" or "value1,value2"
      const optionsAttr = el.getAttribute('options');
      if (optionsAttr) {
        config.options = optionsAttr.split(',').map((item) => {
          const [value, label] = item.includes(':') ? item.split(':') : [item.trim(), item.trim()];
          return { value: value.trim(), label: label?.trim() || value.trim() };
        });
      }
      const viewTpl = el.querySelector('tbw-grid-column-view');
      // The editor template is plugin-owned (editing reads it from `__element`)
      // but the framework-adapter editor path below still needs the element.
      const editorTpl = el.querySelector('tbw-grid-column-editor');
      const headerTpl = el.querySelector('tbw-grid-column-header');
      if (viewTpl) config.__viewTemplate = viewTpl as HTMLElement;
      if (headerTpl) config.__headerTemplate = headerTpl as HTMLElement;

      // Check if framework adapters can handle template wrapper elements or the column element itself
      // React adapter registers on the column element, Angular uses inner template wrappers
      const DataGridElementClassRef = (globalThis as { DataGridElement?: DataGridElementClass }).DataGridElement;
      const adapters = DataGridElementClassRef?.getAdapters?.() ?? [];
      const orderedAdapters = getOrderedAdapters(el, adapters);

      // First check inner view template, then column element itself
      const viewTarget = (viewTpl ?? el) as HTMLElement;
      const viewAdapter = orderedAdapters.find((a) => a.canHandle(viewTarget));
      if (viewAdapter) {
        // Only assign if adapter returns a truthy renderer
        // Adapters return undefined when only an editor is registered (no view template)
        const renderer = viewAdapter.createRenderer(viewTarget);
        if (renderer) {
          config.viewRenderer = renderer;
        }
      }

      // First check inner editor template, then column element itself
      const editorTarget = (editorTpl ?? el) as HTMLElement;
      const editorAdapter = orderedAdapters.find((a) => a.canHandle(editorTarget));
      if (editorAdapter) {
        // Only assign if adapter returns a truthy editor
        const editor = editorAdapter.createEditor(editorTarget);
        if (editor) {
          config.editor = editor;
        }
      }

      // Header (full cell) + header label renderers. Both hooks are
      // optional on the adapter — only Vue's slot-based <TbwGridColumn>
      // currently registers them today, but the API is symmetric so any
      // adapter exposing a template/slot surface for header customization
      // can opt in. Pulls from the column element itself; no inner
      // template wrapper is involved (slot/template lives in the SFC).
      const headerAdapter = orderedAdapters.find(
        (a) => a.canHandle(el) && (a.createHeaderRenderer || a.createHeaderLabelRenderer),
      );
      if (headerAdapter) {
        const headerRenderer = headerAdapter.createHeaderRenderer?.(el);
        if (headerRenderer) {
          config.headerRenderer = headerRenderer as ColumnInternal['headerRenderer'];
        }
        const headerLabelRenderer = headerAdapter.createHeaderLabelRenderer?.(el);
        if (headerLabelRenderer) {
          config.headerLabelRenderer = headerLabelRenderer as ColumnInternal['headerLabelRenderer'];
        }
      }

      return config;
    })
    .filter((c): c is ColumnInternal => !!c);
}

/**
 * Parse direct-child `<tbw-grid-type>` elements from the host light DOM into
 * lightweight type-default template definitions.
 */
export function parseLightDomTypeDefaults(host: HTMLElement): Array<{
  name: string;
  params: Record<string, unknown>;
  viewTemplate: HTMLElement | undefined;
  viewRenderer: ((ctx: unknown) => Node | string | void) | undefined;
}> {
  type ParsedTypeDefault = {
    name: string;
    params: Record<string, unknown>;
    viewTemplate: HTMLElement | undefined;
    viewRenderer: ((ctx: unknown) => Node | string | void) | undefined;
  };

  const DataGridElementClassRef = (globalThis as { DataGridElement?: DataGridElementClass }).DataGridElement;
  const adapters = DataGridElementClassRef?.getAdapters?.() ?? [];

  const typeElements = Array.from(host.children).filter((el) => el.tagName.toLowerCase() === 'tbw-grid-type');

  return typeElements
    .map((el) => {
      const name = el.getAttribute('name')?.trim();
      if (!name) return null;

      const children = Array.from(el.children) as HTMLElement[];
      const viewTemplate = children.find((child) => child.tagName.toLowerCase() === 'tbw-grid-column-view');

      // Match the column light-DOM path: adapters can source renderer
      // from wrapper elements OR directly from the host element.
      const viewTarget = (viewTemplate ?? el) as HTMLElement;
      const viewAdapter = getOrderedAdapters(viewTarget, adapters).find((a) => a.canHandle(viewTarget));
      const viewRenderer = viewAdapter?.createRenderer(viewTarget);

      const params: Record<string, unknown> = {};
      for (const attr of Array.from(el.attributes)) {
        if (!attr.name.startsWith('data-')) continue;
        const key = attr.name
          .slice(5)
          .replace(/-([a-z])/g, (_m, letter: string) => letter.toUpperCase())
          .trim();
        if (!key) continue;
        params[key] = attr.value;
      }

      return {
        name,
        params,
        viewTemplate,
        viewRenderer,
      } as ParsedTypeDefault;
    })
    .filter((def): def is ParsedTypeDefault => def !== null);
}
// #endregion

// #region Column Ordering
/**
 * Apply initial column ordering based on the `order` property.
 *
 * Reorders columns using a splice-based algorithm: columns without an explicit `order`
 * stay in their relative order, then columns with `order` are inserted (ascending by order value)
 * at their target indices in the final result.
 *
 * A column whose `__placedOrder` equals its `order` is a runtime column fed back as a source
 * (e.g. `setPinPosition` assigning `grid.columns`): it already sits where `order` put it, and the
 * list may since have been pinned or reordered, so it keeps its position like an unordered one (#629).
 *
 * @param columns - Column array to reorder (mutated in-place)
 * @returns The mutated columns array (same reference)
 *
 * @example
 * // Columns: [{ field: 'a' }, { field: 'b', order: 0 }, { field: 'c' }]
 * // Result:  [{ field: 'b' }, { field: 'a' }, { field: 'c' }]
 */
export function applyInitialOrder<T>(columns: ColumnInternal<T>[]): ColumnInternal<T>[] {
  // Separate ordered and unordered columns, filtering for finite non-negative integers
  const ordered: Array<{ col: ColumnInternal<T>; order: number }> = [];
  const unordered: ColumnInternal<T>[] = [];

  for (const col of columns) {
    if (
      typeof col.order === 'number' &&
      Number.isFinite(col.order) &&
      col.order >= 0 &&
      col.__placedOrder !== col.order
    ) {
      ordered.push({ col, order: Math.floor(col.order) });
    } else {
      unordered.push(col);
    }
  }

  if (ordered.length === 0) {
    return columns; // No reordering needed
  }

  // Sort ordered columns by their order value (stable sort, so duplicates keep declaration order)
  ordered.sort((a, b) => a.order - b.order);

  // Build result: fill indices with unordered columns, then splice ordered at their positions
  const result: ColumnInternal<T>[] = [];
  let unorderedIndex = 0;
  let prevOrder = -1;
  let prevPos = -1;

  // Process each ordered column and insert it at its target index
  for (const { col, order } of ordered) {
    // Fill up to the target index with unordered columns
    while (result.length < order && unorderedIndex < unordered.length) {
      result.push(unordered[unorderedIndex++]);
    }

    // Insert at the target index (clamped to result.length). A tie goes right after the previous
    // column of the same order, keeping declaration order and making a re-run a no-op (PR #639).
    const insertPos = order === prevOrder ? prevPos + 1 : Math.min(order, result.length);
    result.splice(insertPos, 0, col);
    prevOrder = order;
    prevPos = insertPos;
  }

  // Append remaining unordered columns
  while (unorderedIndex < unordered.length) {
    result.push(unordered[unorderedIndex++]);
  }

  // Copy result back to original array
  columns.length = 0;
  columns.push(...result);

  return columns;
}

/**
 * Fields of the source columns whose relative order survived plugin processing —
 * the longest increasing subsequence of their source indices in `processed` order.
 * Every other source column was moved by a plugin (e.g. pinned to an edge).
 */
function stableSourceFields(processed: readonly ColumnConfig[], sourceIndex: Map<string, number>): Set<string> {
  const seq: Array<{ field: string; idx: number }> = [];
  for (const col of processed) {
    const idx = sourceIndex.get(col.field);
    if (idx !== undefined) seq.push({ field: col.field, idx });
  }

  // Patience sorting: tails[k] = position in `seq` of the smallest tail of an increasing run of length k+1.
  const tails: number[] = [];
  const prev = new Array<number>(seq.length).fill(-1);
  for (let i = 0; i < seq.length; i++) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (seq[tails[mid]].idx < seq[i].idx) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i;
  }

  const stable = new Set<string>();
  for (let i = tails.length ? tails[tails.length - 1] : -1; i !== -1; i = prev[i]) stable.add(seq[i].field);
  return stable;
}

/**
 * Re-insert hidden columns into the plugin-processed visible columns.
 *
 * The processed order is authoritative — plugins may add (expander, selection), drop
 * (column virtualization) or annotate visible columns. Built-in plugins that MOVE columns do
 * it in the `orderColumns` hook on the full list beforehand, so `sourceColumns` already holds
 * every hidden column at its final place and nothing moves here. The anchoring below covers a
 * plugin that still reorders inside `processColumns`: each hidden column follows its nearest
 * preceding source column that kept its relative order (LIS of source indices); with no such
 * predecessor it goes before the first of them, keeping plugin-prepended columns in front.
 *
 * A column a plugin hid DURING processing (e.g. VisibilityPlugin seeding a declarative
 * `hidden`) is still in `processedVisible` and is not inserted a second time.
 *
 * @param sourceColumns - All columns (visible + hidden) in source order
 * @param processedVisible - Visible columns as returned by the plugin pipeline
 * @returns `processedVisible` with every remaining hidden source column interleaved
 */
export function interleaveHiddenColumns<C extends ColumnConfig>(
  sourceColumns: readonly C[],
  processedVisible: readonly C[],
): C[] {
  const sourceIndex = new Map<string, number>();
  sourceColumns.forEach((col, i) => sourceIndex.set(col.field, i));
  const stable = stableSourceFields(processedVisible, sourceIndex);
  const processedFields = new Set(processedVisible.map((col) => col.field));

  const leading: C[] = [];
  const trailing = new Map<string, C[]>();
  let anchor: string | undefined;
  for (const col of sourceColumns) {
    if (stable.has(col.field)) {
      anchor = col.field;
    } else if (col.hidden && !processedFields.has(col.field)) {
      if (anchor === undefined) {
        leading.push(col);
      } else {
        const list = trailing.get(anchor);
        if (list) list.push(col);
        else trailing.set(anchor, [col]);
      }
    }
  }

  const result: C[] = [];
  for (const col of processedVisible) {
    if (leading.length && stable.has(col.field)) result.push(...leading.splice(0));
    result.push(col);
    const after = trailing.get(col.field);
    if (after) result.push(...after);
  }
  result.push(...leading);
  return result;
}
// #endregion

// #region Column Merging
/** Keys a merge source fills only when the target's value is falsy and the source's truthy. */
const FILL_TRUTHY = ['header', 'type', '__element', 'editor'] as const;
/** Duplicate DOM columns for one field also pool header renderers (the programmatic merge keeps them exclusive). */
const DOM_DUPLICATE_FILL = [...FILL_TRUTHY, 'headerRenderer', 'headerLabelRenderer'] as const;

/**
 * Supplement `target` from `source` without overwriting what `target` defines:
 * `truthyKeys` fill when falsy, `width`/`minWidth` when nullish, view/header templates
 * always win, and a renderer (`renderer` alias or `viewRenderer`) fills when `target` has none.
 */
function fillMissing<K extends keyof ColumnInternal>(
  target: ColumnInternal,
  source: ColumnInternal,
  truthyKeys: readonly K[],
): void {
  for (const k of truthyKeys) if (source[k] && !target[k]) target[k] = source[k];
  if (source.width != null && target.width == null) target.width = source.width;
  if (source.minWidth != null && target.minWidth == null) target.minWidth = source.minWidth;
  if (source.__viewTemplate) target.__viewTemplate = source.__viewTemplate;
  if (source.__headerTemplate) target.__headerTemplate = source.__headerTemplate;
  const renderer = source.renderer || source.viewRenderer;
  if (renderer && !(target.renderer || target.viewRenderer)) {
    target.viewRenderer = renderer;
    if (source.renderer) target.renderer = renderer;
  }
}

/**
 * Merge programmatic columns with light DOM columns by field name, allowing DOM-provided
 * attributes / templates to supplement (not overwrite) programmatic definitions.
 * Any DOM columns without a programmatic counterpart are appended.
 * When multiple DOM columns exist for the same field (e.g., separate renderer and editor),
 * their properties are merged together.
 */
export function mergeColumns(
  programmatic: ColumnConfig[] | undefined,
  dom: ColumnConfig[] | undefined,
): ColumnInternal[] {
  if ((!programmatic || !programmatic.length) && (!dom || !dom.length)) return [];
  if (!programmatic || !programmatic.length) return (dom || []) as ColumnInternal[];
  if (!dom || !dom.length) return programmatic as ColumnInternal[];

  // Build domMap by merging multiple DOM columns with the same field
  // This supports React pattern where renderer and editor are in separate GridColumn elements
  const domMap: Record<string, ColumnInternal> = {};
  const domArr = dom as ColumnInternal[];
  for (let i = 0; i < domArr.length; i++) {
    const c = domArr[i];
    const existing = domMap[c.field];
    if (existing) {
      // Merge this column's properties into the existing one
      fillMissing(existing, c, DOM_DUPLICATE_FILL);
      if (existing.sortable == null || c.sortable === true) existing.sortable = c.sortable;
      if (existing.resizable == null || c.resizable === true) existing.resizable = c.resizable;
    } else {
      domMap[c.field] = { ...c };
    }
  }

  const merged: ColumnInternal[] = (programmatic as ColumnInternal[]).map((c) => {
    const d = domMap[c.field];
    if (!d) return c;
    const m: ColumnInternal = { ...c };
    fillMissing(m, d, FILL_TRUTHY);
    m.sortable = c.sortable ?? d.sortable;
    m.resizable = c.resizable ?? d.resizable;
    // Header renderers are mutually exclusive: `headerRenderer` (full control) has precedence
    // over `headerLabelRenderer` in `renderHeader`. Only fill from DOM when the programmatic
    // column has neither — otherwise a DOM `headerRenderer` would shadow a programmatic
    // `headerLabelRenderer` (and vice versa).
    if (!m.headerRenderer && !m.headerLabelRenderer) {
      if (d.headerRenderer) m.headerRenderer = d.headerRenderer;
      else if (d.headerLabelRenderer) m.headerLabelRenderer = d.headerLabelRenderer;
    }
    delete domMap[c.field];
    return m;
  });
  const remainingFields = Object.keys(domMap);
  for (let i = 0; i < remainingFields.length; i++) merged.push(domMap[remainingFields[i]]);
  return merged;
}

/** The declared position (sequence and `order`) of the columns whose field is also in `others`. */
export function declaredLayout(columns: readonly ColumnConfig[], others: readonly ColumnConfig[]): string {
  const fields = new Set(others.map((c) => c.field));
  return JSON.stringify(columns.filter((c) => fields.has(c.field)).map((c) => [c.field, c.order]));
}

/** Copy a width set at runtime. */
export function carryColumnWidth(from: ColumnInternal, to: ColumnInternal): void {
  if (from.__renderedWidth == null) return;
  to.width = from.width;
  to.__renderedWidth = from.__renderedWidth;
  to.__userResized = from.__userResized;
}

/**
 * Carry runtime state from `runtime` over to `next`, the columns rebuilt after a light-DOM change
 * (#1050). `declared` are the sources `runtime` was built from: a width counts as runtime state
 * while its declaration is unchanged, visibility once it was set at runtime (`__visibilitySet`).
 *
 * @param keepOrder - Also keep the runtime order. A new column then goes after every column it is
 * declared after, wherever those were moved.
 * @returns `next`, reordered when `keepOrder` is set
 */
export function carryColumnState<T>(
  runtime: readonly ColumnInternal<T>[],
  declared: readonly ColumnInternal<T>[],
  next: ColumnInternal<T>[],
  keepOrder: boolean,
): ColumnInternal<T>[] {
  const declaredByField = new Map(declared.map((c) => [c.field, c]));
  const nextByField = new Map(next.map((c) => [c.field, c]));
  const kept = new Set<ColumnInternal<T>>();
  for (const prev of runtime) {
    const was = declaredByField.get(prev.field);
    const col = nextByField.get(prev.field);
    if (!was || !col) continue; // plugin-generated, or removed
    kept.add(col);
    // In the runtime order pins sit at the edge, so a pin must not re-record its unpin slot from it.
    if (keepOrder && was.order === col.order) delete col.__freshOrder;
    if (was.width === col.width) carryColumnWidth(prev, col);
    if (prev.__visibilitySet) {
      col.hidden = prev.hidden;
      col.__visibilitySet = true;
    }
  }
  if (!keepOrder) return next;

  const ordered = [...kept];
  let index = 0;
  for (const col of next) {
    if (kept.has(col)) index = Math.max(index, ordered.indexOf(col) + 1);
    else ordered.splice(index++, 0, col);
  }
  return ordered;
}
// #endregion

// #region Auto-Sizing
/**
 * Measure rendered header + visible cell content to assign initial pixel widths
 * to columns when in `content` fit mode. Runs only once unless fit mode changes.
 */
export function autoSizeColumns(grid: GridHost): void {
  const mode = grid.effectiveConfig?.fitMode || grid.fitMode || FitModeEnum.STRETCH;
  // Run for both stretch (to derive baseline pixel widths before fr distribution) and fixed.
  if (mode !== FitModeEnum.STRETCH && mode !== FitModeEnum.FIXED) return;
  if (grid.__didInitialAutoSize) return;
  if (!grid.isConnected) return;
  const headerCells = Array.from(grid._headerRowEl?.children || []) as HTMLElement[];
  if (!headerCells.length) return;
  let changed = false;
  const visibleCols = grid._visibleColumns;
  for (let i = 0; i < visibleCols.length; i++) {
    const col = visibleCols[i] as ColumnInternal;
    if (col.width) continue;
    const headerCell = headerCells[i];
    let max = headerCell ? headerCell.scrollWidth : 0;
    for (let j = 0; j < grid._rowPool.length; j++) {
      const cell = grid._rowPool[j].children[i] as HTMLElement | undefined;
      if (cell) {
        const w = cell.scrollWidth;
        if (w > max) max = w;
      }
    }
    if (max > 0) {
      col.width = max + 2;
      col.__autoSized = true;
      changed = true;
    }
  }
  if (changed) updateTemplate(grid);
  grid.__didInitialAutoSize = true;
}
// #endregion

// #region Template Generation
/**
 * Compute and apply the CSS grid template string that drives column layout.
 * A column's `width` is emitted verbatim as its track; width-less columns fall
 * back to a `fitMode`-specific flexible or content-based track.
 */
// Valid CSS grid track size patterns: numbers with units (px, %, fr, em, rem, etc.),
// calc(), min-content, max-content, minmax(), fit-content(), auto
const VALID_CSS_WIDTH =
  /^(?:\d+(?:\.\d+)?(?:px|%|fr|em|rem|ch|vw|vh|vmin|vmax)|calc\(.+\)|min-content|max-content|minmax\(.+\)|fit-content\(.+\)|auto)$/i;

/** Resolve a column width to a CSS grid track value. Numbers get `px` appended; strings pass through with a dev-mode validity check. */
function resolveWidth(width: string | number, field?: string): string {
  if (typeof width === 'number') return `${width}px`;
  if (!VALID_CSS_WIDTH.test(width)) {
    warnDiagnostic(
      INVALID_COLUMN_WIDTH,
      `Column '${field ?? '?'}' has an invalid CSS width value: '${width}'. Expected a number (px) or a valid CSS unit string (e.g. '30%', '2fr', 'calc(...)').`,
    );
  }
  return width;
}

export function updateTemplate(grid: GridHost): void {
  // An explicit `width` always wins; the mode only decides the width-less track:
  //  - 'stretch': minmax(minWidth, 1fr) when minWidth is set, else 1fr
  //  - 'fixed':   max-content
  const mode = grid.effectiveConfig?.fitMode || grid.fitMode || FitModeEnum.STRETCH;

  if (mode === FitModeEnum.STRETCH) {
    grid._gridTemplate = grid._visibleColumns
      .map((c: ColumnInternal) => {
        if (c.width != null) return resolveWidth(c.width, c.field);
        // Flexible column: pure 1fr unless minWidth specified
        const min = c.minWidth;
        return min != null ? `minmax(${min}px, 1fr)` : '1fr';
      })
      .join(' ')
      .trim();
  } else {
    // fixed mode: explicit pixel widths or max-content for content-based sizing
    grid._gridTemplate = grid._visibleColumns
      .map((c: ColumnInternal) => {
        if (c.width != null) return resolveWidth(c.width, c.field);
        return 'max-content';
      })
      .join(' ');
  }
  grid.style.setProperty('--tbw-column-template', grid._gridTemplate);
}
// #endregion
