/**
 * Pivot Row Data and Rendering
 *
 * Pure functions for rendering pivot rows (group rows, leaf rows, grand total).
 * Separated from PivotPlugin for better code organization.
 *
 * IMPORTANT: These functions bypass the grid's normal cell rendering pipeline.
 * Column-level features (format, cellRenderer, cellClass) must be applied manually.
 * When adding new cell rendering logic, always check for `col.format` on value columns.
 * Create cells with `createPivotCell`: PinnedColumns finds body cells by `data-field` (#613).
 */

import type { ColumnConfig, GridIcons, Translate } from '../../core/types';
import { PIVOT_TOGGLE_CLASS } from '../shared/structural-toggle';

/**
 * Field of the row-label column. The label cell is found by field, not position: `columns` is the
 * RENDERED set, which column virtualization can start past the label column (#603).
 */
const PIVOT_LABEL_FIELD = '__pivotLabel';

/** Row data with pivot metadata */
export interface PivotRowData {
  __pivotRowKey?: string;
  __rowCacheKey?: string;
  __pivotLabel?: string;
  __pivotDepth?: number;
  __pivotIndent?: number;
  __pivotExpanded?: boolean;
  __pivotHasChildren?: boolean;
  __pivotRowCount?: number;
  __pivotIsGrandTotal?: boolean;
  [key: string]: unknown;
}

export function createPivotRowIdentity(
  rowKey: string,
  rowCacheKey: string,
): Pick<PivotRowData, '__pivotRowKey' | '__rowCacheKey'> {
  return {
    __pivotRowKey: rowKey,
    __rowCacheKey: rowCacheKey,
  };
}

/** Context for row rendering */
export interface RowRenderContext {
  columns: ColumnConfig[];
  rowIndex: number;
  onToggle: (key: string) => void;
  setIcon: (element: HTMLElement, iconKey: keyof GridIcons) => void;
}

/**
 * Create a pivot body cell. Every cell carries `data-field`: PinnedColumns finds body cells by
 * it (#613). Grid rows (`rowIndex` given) also get `data-row` and `role=gridcell`.
 */
function createPivotCell(col: ColumnConfig, colIdx: number, rowIndex?: number): HTMLDivElement {
  const cell = document.createElement('div');
  cell.className = 'cell';
  cell.setAttribute('data-col', String(colIdx));
  cell.setAttribute('data-field', col.field);
  if (rowIndex !== undefined) {
    cell.setAttribute('data-row', String(rowIndex));
    cell.setAttribute('role', 'gridcell');
  }
  return cell;
}

/**
 * Render a pivot group row (has children, can expand/collapse).
 */
export function renderPivotGroupRow(row: PivotRowData, rowEl: HTMLElement, ctx: RowRenderContext): boolean {
  rowEl.className = 'data-grid-row pivot-group-row';
  rowEl.setAttribute('data-pivot-depth', String(row.__pivotDepth ?? 0));
  rowEl.setAttribute('data-pivot-key', String(row.__pivotRowKey ?? ''));
  rowEl.setAttribute('role', 'row');
  // Note: aria-expanded is not set here because it's only valid in treegrid, not grid
  // The expand/collapse state is conveyed via the toggle button's aria-label
  rowEl.innerHTML = '';

  ctx.columns.forEach((col, colIdx) => {
    const cell = createPivotCell(col, colIdx, ctx.rowIndex);

    if (col.field === PIVOT_LABEL_FIELD) {
      // First column: indent + toggle + label + count
      const indent = Number(row.__pivotIndent) || 0;
      cell.style.paddingLeft = `${indent}px`;

      // Toggle button
      const rowKey = String(row.__pivotRowKey);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = PIVOT_TOGGLE_CLASS;
      btn.setAttribute('aria-label', row.__pivotExpanded ? 'Collapse group' : 'Expand group');
      ctx.setIcon(btn, row.__pivotExpanded ? 'collapse' : 'expand');
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        ctx.onToggle(rowKey);
      });
      cell.appendChild(btn);

      // Group label
      const label = document.createElement('span');
      label.className = 'pivot-label';
      label.textContent = String(row.__pivotLabel ?? '');
      cell.appendChild(label);

      // Row count
      const count = document.createElement('span');
      count.className = 'pivot-count';
      count.textContent = ` (${Number(row.__pivotRowCount) || 0})`;
      cell.appendChild(count);
    } else {
      // Other columns: render value, applying column format when available
      const value = row[col.field];
      cell.textContent = value != null ? (col.format ? col.format(value, row) : String(value)) : '';
    }

    rowEl.appendChild(cell);
  });

  return true;
}

/**
 * Render a pivot leaf row (no children, just indentation).
 */
export function renderPivotLeafRow(
  row: PivotRowData,
  rowEl: HTMLElement,
  columns: ColumnConfig[],
  rowIndex: number,
): boolean {
  rowEl.className = 'data-grid-row pivot-leaf-row';
  rowEl.setAttribute('data-pivot-depth', String(row.__pivotDepth ?? 0));
  rowEl.setAttribute('data-pivot-key', String(row.__pivotRowKey ?? ''));
  rowEl.innerHTML = '';

  columns.forEach((col, colIdx) => {
    const cell = createPivotCell(col, colIdx, rowIndex);

    if (col.field === PIVOT_LABEL_FIELD) {
      // First column: indent + label (no toggle for leaves)
      const indent = Number(row.__pivotIndent) || 0;
      // Add extra indent for alignment with toggle button
      cell.style.paddingLeft = `${indent + 20}px`;

      const label = document.createElement('span');
      label.className = 'pivot-label';
      label.textContent = String(row.__pivotLabel ?? '');
      cell.appendChild(label);
    } else {
      // Other columns: render value, applying column format when available
      const value = row[col.field];
      cell.textContent = value != null ? (col.format ? col.format(value, row) : String(value)) : '';
    }

    rowEl.appendChild(cell);
  });

  return true;
}

/**
 * Render the grand total row.
 * Used both for the sticky footer and for in-row-model rendering.
 */
export function renderPivotGrandTotalRow(
  row: PivotRowData,
  rowEl: HTMLElement,
  columns: ColumnConfig[],
  t: Translate = (_key, fallback) => fallback,
): boolean {
  rowEl.className = 'data-grid-row pivot-grand-total-row';
  rowEl.innerHTML = '';

  columns.forEach((col, colIdx) => {
    // No rowIndex: the footer row has role=presentation, so its cells need no grid semantics
    const cell = createPivotCell(col, colIdx);

    if (col.field === PIVOT_LABEL_FIELD) {
      // First column: Grand Total label
      const label = document.createElement('span');
      label.className = 'pivot-label';
      label.textContent = t('pivot.grandTotal', 'Grand Total');
      cell.appendChild(label);
    } else {
      // Other columns: render totals, applying column format when available
      const value = row[col.field];
      cell.textContent = value != null ? (col.format ? col.format(value, row) : String(value)) : '';
    }

    rowEl.appendChild(cell);
  });

  return true;
}
