/**
 * Status Bar Rendering Logic
 *
 * Pure functions for creating and updating the status bar UI.
 * Includes both info bar and aggregation row rendering.
 */

import { GridClasses } from '../../core/constants';
import { aggregatorRegistry } from '../../core/internal/aggregators';
import type { ColumnConfig } from '../../core/types';
import { applyCellStickyOffset, type StickyOffsets } from '../shared/pin-order';
import type {
  AggregationRowConfig,
  AggregatorConfig,
  AggregatorDefinition,
  PanelRender,
  PanelSlot,
  PanelZone,
  PinnedRowsContext,
  ZonedPanelRender,
} from './types';

/**
 * Check if an aggregator definition is a full config object (with aggFunc and optional formatter).
 */
function isAggregatorConfig(def: AggregatorDefinition): def is AggregatorConfig {
  return typeof def === 'object' && def !== null && 'aggFunc' in def;
}

/**
 * Creates a container for aggregation rows at top or bottom.
 *
 * @param position - 'top' or 'bottom'
 * @returns The container element
 */
export function createAggregationContainer(position: 'top' | 'bottom'): HTMLElement {
  const container = document.createElement('div');
  container.className = `tbw-aggregation-rows tbw-aggregation-rows-${position}`;
  // Use presentation role since aggregation rows are outside the role="grid" element for layout reasons
  container.setAttribute('role', 'presentation');
  return container;
}

/**
 * Renders aggregation rows into a container.
 *
 * @param container - The container to render into
 * @param rows - Aggregation row configurations
 * @param columns - Current column configuration
 * @param dataRows - Current row data for aggregation calculations
 * @param globalFullWidth - Global fullWidth default from PinnedRowsConfig (default: false)
 */
export function renderAggregationRows(
  container: HTMLElement,
  rows: AggregationRowConfig[],
  columns: ColumnConfig[],
  dataRows: unknown[],
  globalFullWidth = false,
): void {
  container.innerHTML = '';

  for (const rowConfig of rows) {
    const rowEl = document.createElement('div');
    rowEl.className = 'tbw-aggregation-row';
    // Use presentation role since aggregation rows are outside the role="grid" element
    rowEl.setAttribute('role', 'presentation');
    if (rowConfig.id) {
      rowEl.setAttribute('data-aggregation-id', rowConfig.id);
    }

    // Per-row fullWidth overrides global default
    const isFullWidth = rowConfig.fullWidth ?? globalFullWidth;

    if (isFullWidth) {
      renderFullWidthAggregationRow(rowEl, rowConfig, columns, dataRows);
    } else {
      renderPerColumnAggregationRow(rowEl, rowConfig, columns, dataRows);
    }

    container.appendChild(rowEl);
  }
}

/**
 * Renders a full-width aggregation row: single spanning cell with label and inline aggregated values.
 */
function renderFullWidthAggregationRow(
  rowEl: HTMLElement,
  rowConfig: AggregationRowConfig,
  columns: ColumnConfig[],
  dataRows: unknown[],
): void {
  const cell = document.createElement('div');
  cell.className = 'tbw-aggregation-cell tbw-aggregation-cell-full';
  cell.style.gridColumn = '1 / -1';

  // Label (static string or dynamic function)
  const labelValue = typeof rowConfig.label === 'function' ? rowConfig.label(dataRows, columns) : rowConfig.label;
  if (labelValue) {
    const labelSpan = document.createElement('span');
    labelSpan.className = 'tbw-aggregation-label';
    labelSpan.textContent = labelValue;
    cell.appendChild(labelSpan);
  }

  // Inline aggregated values
  const aggregatesContainer = renderInlineAggregates(rowConfig, columns, dataRows);
  if (aggregatesContainer) {
    cell.appendChild(aggregatesContainer);
  }

  // If nothing was added (no label, no aggregates), ensure cell is empty but present
  rowEl.appendChild(cell);
}

/**
 * Renders per-column aggregation cells aligned to the grid template.
 */
function renderPerColumnAggregationRow(
  rowEl: HTMLElement,
  rowConfig: AggregationRowConfig,
  columns: ColumnConfig[],
  dataRows: unknown[],
): void {
  for (const col of columns) {
    const cell = document.createElement('div');
    cell.className = 'tbw-aggregation-cell';
    cell.setAttribute('data-field', col.field);

    const { value, formatter } = resolveAggregatedValue(rowConfig, col, dataRows);

    if (value != null) {
      cell.textContent = formatter ? formatter(value, col.field, col) : String(value);
    } else {
      cell.textContent = '';
    }
    rowEl.appendChild(cell);
  }

  // Overlay label: positioned at the left edge, independent of column alignment
  const labelValue = typeof rowConfig.label === 'function' ? rowConfig.label(dataRows, columns) : rowConfig.label;
  if (labelValue) {
    const labelEl = document.createElement('span');
    labelEl.className = 'tbw-aggregation-label';
    labelEl.textContent = labelValue;
    rowEl.appendChild(labelEl);
  }
}

/**
 * Resolves the aggregated value for a single column in an aggregation row.
 * Returns the computed value and an optional formatter function.
 */
function resolveAggregatedValue(
  rowConfig: AggregationRowConfig,
  col: ColumnConfig,
  dataRows: unknown[],
): { value: unknown; formatter?: (value: unknown, field: string, column?: ColumnConfig) => string } {
  let value: unknown;
  let formatter: ((value: unknown, field: string, column?: ColumnConfig) => string) | undefined;

  // Check for aggregator first
  const aggDef =
    rowConfig.aggregators && Object.prototype.hasOwnProperty.call(rowConfig.aggregators, col.field)
      ? rowConfig.aggregators[col.field]
      : undefined;
  if (aggDef) {
    if (isAggregatorConfig(aggDef)) {
      const aggFn = aggregatorRegistry.get(aggDef.aggFunc);
      if (aggFn) {
        value = aggFn(dataRows, col.field, col);
      }
      formatter = aggDef.formatter;
    } else {
      const aggFn = aggregatorRegistry.get(aggDef);
      if (aggFn) {
        value = aggFn(dataRows, col.field, col);
      }
    }
  } else if (rowConfig.cells && Object.prototype.hasOwnProperty.call(rowConfig.cells, col.field)) {
    const staticVal = rowConfig.cells[col.field];
    if (typeof staticVal === 'function') {
      value = staticVal(dataRows, col.field, col);
    } else {
      value = staticVal;
    }
  }

  return { value, formatter };
}

/**
 * Renders inline aggregate values for a full-width aggregation row.
 * Returns a container element with aggregate spans, or null if no aggregates are defined.
 */
function renderInlineAggregates(
  rowConfig: AggregationRowConfig,
  columns: ColumnConfig[],
  dataRows: unknown[],
): HTMLElement | null {
  // Collect fields that have aggregators or cell values
  const hasAggregators = rowConfig.aggregators && Object.keys(rowConfig.aggregators).length > 0;
  const hasCells = rowConfig.cells && Object.keys(rowConfig.cells).length > 0;
  if (!hasAggregators && !hasCells) return null;

  const container = document.createElement('span');
  container.className = 'tbw-aggregation-aggregates';

  for (const col of columns) {
    const { value, formatter } = resolveAggregatedValue(rowConfig, col, dataRows);
    if (value != null) {
      const span = document.createElement('span');
      span.className = 'tbw-aggregation-aggregate';
      span.setAttribute('data-field', col.field);
      const header = col.header ?? col.field;
      const displayValue = formatter ? formatter(value, col.field, col) : String(value);
      span.textContent = `${header}: ${displayValue}`;
      container.appendChild(span);
    }
  }

  return container.children.length > 0 ? container : null;
}

/**
 * Builds the status bar context from grid state and plugin states.
 *
 * @param rows - Current row data
 * @param columns - Current column configuration
 * @param grid - Grid element reference
 * @param selectedRows - Row count of the current selection (0 without SelectionPlugin)
 * @returns The status bar context
 */
export function buildContext(
  rows: unknown[],
  columns: unknown[],
  grid: HTMLElement,
  selectedRows = 0,
): PinnedRowsContext {
  // Prefer live counts from the grid element so filteredRows reflects the
  // actual processed row count regardless of which mechanism did the
  // filtering (built-in filter plugin, column filters, custom pipeline, etc.).
  // Fall back to the passed `rows` when the grid element does not expose
  // these properties (e.g. in unit tests using a plain <div>).
  //
  // When `sourceRows` is empty (e.g. ServerSidePlugin owns the data and the
  // user never assigned `grid.rows = ...`), fall back to the processed count
  // so we report a meaningful total instead of 0.
  const gridSourceRows = (grid as unknown as { sourceRows?: unknown[] })?.sourceRows;
  const gridProcessedRows = (grid as unknown as { rows?: unknown[] })?.rows;
  const sourceLen = Array.isArray(gridSourceRows) ? gridSourceRows.length : rows.length;
  const processedCount = Array.isArray(gridProcessedRows) ? gridProcessedRows.length : rows.length;
  const totalRows = sourceLen > 0 ? sourceLen : processedCount;

  // filteredRows resolution:
  // 1. Pipeline signal: processed < source means a filter (FilteringPlugin, a
  //    custom pipeline, …) removed rows.
  // 2. Otherwise totalRows, so the renderer's `filteredRows !== totalRows` check
  //    hides the panel when no filter is active. This is critical for the
  //    server-side case where processedCount > sourceLen (placeholders inflate
  //    grid.rows beyond grid.sourceRows.length) and would otherwise show a
  //    spurious "Filtered: N" panel.
  const filteredRows = processedCount < sourceLen ? processedCount : totalRows;

  return {
    totalRows,
    filteredRows,
    selectedRows,
    columns: columns as PinnedRowsContext['columns'],
    rows,
    grid,
  };
}

// #region Slot-aware (issue #255) renderers

/**
 * Built-in panel renderer: total row count.
 * Always renders. Output: `<span class="tbw-status-panel tbw-status-panel-row-count">Total: N rows</span>`.
 * @since 2.6.0
 */
export function rowCountPanel(): PanelRender {
  return (ctx) => {
    const el = document.createElement('span');
    el.className = 'tbw-status-panel tbw-status-panel-row-count';
    el.textContent = `Total: ${ctx.totalRows} rows`;
    return el;
  };
}

/**
 * Built-in panel renderer: selected row count.
 * Returns `null` (skipped) when no rows are selected.
 * @since 2.6.0
 */
export function selectedCountPanel(): PanelRender {
  return (ctx) => {
    if (ctx.selectedRows <= 0) return null;
    const el = document.createElement('span');
    el.className = 'tbw-status-panel tbw-status-panel-selected-count';
    el.textContent = `Selected: ${ctx.selectedRows}`;
    return el;
  };
}

/**
 * Built-in panel renderer: filtered row count.
 * Returns `null` (skipped) when the filtered count equals the total (no filter active).
 * @since 2.6.0
 */
export function filteredCountPanel(): PanelRender {
  return (ctx) => {
    if (ctx.filteredRows === ctx.totalRows) return null;
    const el = document.createElement('span');
    el.className = 'tbw-status-panel tbw-status-panel-filtered-count';
    el.textContent = `Filtered: ${ctx.filteredRows}`;
    return el;
  };
}

/**
 * Wraps the user's panel HTMLElement in the standard `.tbw-status-panel` envelope.
 * Mirrors the legacy custom-panel DOM shape so consumer CSS keeps working.
 *
 * Intentionally does NOT set an `id` — a panel slot may produce multiple
 * wrappers (one per `ZonedPanelRender` entry) and duplicating the slot id
 * across them would violate HTML id uniqueness. The owning row already
 * carries `data-pinned-row-id={slot.id}` for identification.
 */
function wrapCustomPanelElement(element: HTMLElement): HTMLElement {
  const panelEl = document.createElement('div');
  panelEl.className = 'tbw-status-panel tbw-status-panel-custom';
  panelEl.appendChild(element);
  return panelEl;
}

/**
 * Per-row memo of the per-renderer outputs that were last appended into the
 * row. Lets {@link renderPanelSlot} reuse a previously-built row when the
 * user's render callbacks return the same element references on subsequent
 * grid renders — avoiding a wipe + re-append that would otherwise force
 * consumers (Angular/React/Vue component mounts) to be torn down on every
 * grid render and cause feedback loops via ResizeObserver-based row-height
 * autosizers.
 *
 * Keyed by row element so the memo is GC'd with the row.
 */
const rowOutputsCache = new WeakMap<HTMLElement, (HTMLElement | null)[]>();

/**
 * Renders a single {@link PanelSlot} as a `.tbw-pinned-rows` row with three zones.
 * Returns `null` if no panel content was produced (all renders returned null).
 *
 * When `previousRow` is supplied, unchanged renderer outputs retain their
 * existing elements while changed outputs are reconciled within their zones.
 */
export function renderPanelSlot(
  slot: PanelSlot,
  context: PinnedRowsContext,
  previousRow?: HTMLElement | null,
): HTMLElement | null {
  const renderers: ZonedPanelRender[] = Array.isArray(slot.render)
    ? slot.render
    : [{ zone: 'left', render: slot.render }];

  // Collect outputs in renderer order; we compare these to the previous row's
  // outputs to decide whether to reuse the row as-is.
  const outputs: (HTMLElement | null)[] = renderers.map((entry) => entry.render(context) ?? null);

  if (outputs.every((out) => out == null)) return null;

  if (previousRow) {
    const prevOutputs = rowOutputsCache.get(previousRow);
    if (prevOutputs && prevOutputs.length === outputs.length && prevOutputs.every((out, i) => out === outputs[i])) {
      return previousRow;
    }
    if (prevOutputs && previousRow.children.length === 3) {
      const zones = Array.from(previousRow.children) as HTMLElement[];
      const desired: HTMLElement[][] = [[], [], []];
      const zoneIndex: Record<PanelZone, number> = { left: 0, center: 1, right: 2 };
      for (let i = 0; i < outputs.length; i++) {
        const out = outputs[i];
        if (!out) continue;
        const index = zoneIndex[renderers[i].zone ?? 'left'];
        const existing =
          prevOutputs[i] === out ? (out.classList.contains('tbw-status-panel') ? out : out.parentElement) : null;
        desired[index].push(
          existing && existing.parentElement === zones[index]
            ? existing
            : out.classList.contains('tbw-status-panel')
              ? out
              : wrapCustomPanelElement(out),
        );
      }
      for (let i = 0; i < zones.length; i++) {
        const zone = zones[i];
        for (const child of Array.from(zone.children)) {
          if (!desired[i].includes(child as HTMLElement)) child.remove();
        }
        for (let j = 0; j < desired[i].length; j++) {
          if (zone.children[j] !== desired[i][j]) zone.insertBefore(desired[i][j], zone.children[j] ?? null);
        }
      }
      rowOutputsCache.set(previousRow, outputs);
      return previousRow;
    }
  }

  // Build a fresh row.
  const row = document.createElement('div');
  row.className = 'tbw-pinned-rows';
  row.setAttribute('role', 'presentation');
  row.setAttribute('aria-live', 'polite');
  if (slot.id) row.setAttribute('data-pinned-row-id', slot.id);

  const left = document.createElement('div');
  left.className = 'tbw-pinned-rows-left';
  const center = document.createElement('div');
  center.className = 'tbw-pinned-rows-center';
  const right = document.createElement('div');
  right.className = 'tbw-pinned-rows-right';

  const zoneOf: Record<PanelZone, HTMLElement> = { left, center, right };

  for (let i = 0; i < renderers.length; i++) {
    const entry = renderers[i];
    const out = outputs[i];
    if (out == null) continue;
    const zone = entry.zone ?? 'left';
    // Built-in panels return their element ready-to-append; wrap others
    // (user-supplied via render array) consistently in .tbw-status-panel only
    // when not already a status panel, to preserve existing semantics.
    const isAlreadyStatusPanel = out.classList?.contains('tbw-status-panel');
    zoneOf[zone].appendChild(isAlreadyStatusPanel ? out : wrapCustomPanelElement(out));
  }

  if (left.children.length === 0 && center.children.length === 0 && right.children.length === 0) {
    return null;
  }

  row.appendChild(left);
  row.appendChild(center);
  row.appendChild(right);
  rowOutputsCache.set(row, outputs);
  return row;
}

/**
 * Renders a single {@link AggregationRowConfig} (slot variant) as one
 * `.tbw-aggregation-rows` container holding one `.tbw-aggregation-row`.
 *
 * The container class includes `-top` or `-bottom` to preserve existing CSS
 * (e.g. border-top vs border-bottom).
 */
export function renderAggregationSlot(
  slot: AggregationRowConfig,
  position: 'top' | 'bottom',
  columns: ColumnConfig[],
  dataRows: unknown[],
  globalFullWidth = false,
): HTMLElement {
  const container = createAggregationContainer(position);
  renderAggregationRows(container, [slot], columns, dataRows, globalFullWidth);
  return container;
}

/**
 * Keeps the per-column aggregation cells of a top/bottom wrapper under their pinned columns (#798).
 *
 * @param wrapper - The `.tbw-header-pinned` or `.tbw-footer` element
 * @param offsets - PinnedColumnsPlugin's measured offsets
 * @param collapsed - Fields of columns ResponsivePlugin collapsed to zero width
 */
export function applyAggregationPins(
  wrapper: HTMLElement,
  offsets: StickyOffsets,
  collapsed: ReadonlySet<string | null>,
): void {
  // `:scope >` keeps out a grid nested in a custom panel.
  const rows = wrapper.querySelectorAll<HTMLElement>(':scope > .tbw-aggregation-rows > .tbw-aggregation-row');
  for (const row of rows) {
    const cells = [...row.querySelectorAll<HTMLElement>(':scope > .tbw-aggregation-cell[data-field]')];
    for (const cell of cells) {
      const field = cell.getAttribute('data-field') ?? '';
      // Own keys only: a field can be named `constructor` or `toString`.
      const offset = (side: Record<string, number>) =>
        Object.prototype.hasOwnProperty.call(side, field) ? side[field] : undefined;
      applyCellStickyOffset(cell, offset(offsets.left), offset(offsets.right));
    }

    // Pinned cells hide the label beneath them, so repeat it on top of the leading empty ones. The copy is
    // clipped to those cells: outside them, the original label still yields to the values.
    const label = row.querySelector<HTMLElement>(':scope > .tbw-aggregation-label');
    if (!label) continue;
    label.nextElementSibling?.remove();
    const isPinned = (cell: HTMLElement) => cell.classList.contains(GridClasses.STICKY_LEFT);
    const isBlank = (cell?: HTMLElement): cell is HTMLElement =>
      !!cell && (!cell.textContent || collapsed.has(cell.getAttribute('data-field')));
    let start = 0;
    // MasterDetail and RowDragDrop put an unpinned utility column before the pinned ones.
    while (isBlank(cells[start]) && !isPinned(cells[start])) start++;
    let end = start;
    while (isBlank(cells[end]) && isPinned(cells[end])) {
      // Explicit positions, or auto-placement would skip the tracks the copy spans.
      cells[end].style.gridArea = `1 / ${++end}`;
    }
    if (start === end) continue;
    const copy = document.createElement('div');
    // The shared class lets PinnedColumns' `clearStickyPositions()` switch the copy off with the cells.
    copy.className = `tbw-aggregation-label-pinned ${GridClasses.STICKY_LEFT}`;
    copy.setAttribute('aria-hidden', 'true');
    copy.style.gridArea = `1 / ${start + 1} / auto / ${end + 1}`;
    copy.appendChild(label.cloneNode(true));
    row.appendChild(copy);
  }
}

// #endregion
