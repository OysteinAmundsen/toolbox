import { isBlankCell } from '../../core/internal/aggregators';
import { createValueKeys } from './pivot-model';
import type { PivotConfig, PivotResult, PivotRow, PivotSortConfig, PivotSortDir, PivotValueField } from './types';

/** @since 0.1.1 */
export type PivotDataRow = Record<string, unknown>;

/**
 * Build a hierarchical pivot result from flat data.
 * Supports multiple row group fields for nested hierarchy.
 */
export function buildPivot(rows: PivotDataRow[], config: PivotConfig): PivotResult {
  const rowGroupFields = config.rowGroupFields ?? [];
  const columnGroupFields = config.columnGroupFields ?? [];
  const valueFields = config.valueFields ?? [];

  // Get unique column combinations
  const columnKeys = getUniqueColumnKeys(rows, columnGroupFields, config.sortColumns);

  // Build hierarchical pivot rows
  const pivotRows = buildHierarchicalPivotRows(
    rows,
    rowGroupFields,
    columnGroupFields,
    columnKeys,
    valueFields,
    0, // starting depth
    '', // parent key prefix
  );

  // Sort row groups if configured
  if (config.sortRows) {
    sortPivotRows(pivotRows, config.sortRows, valueFields);
  }

  // Calculate grand totals
  const totals = calculateTotals(pivotRows, columnKeys, valueFields, rows, columnGroupFields);
  const grandTotal = calculateGrandTotal(rows, valueFields);

  return {
    rows: pivotRows,
    columnKeys,
    totals,
    grandTotal,
  };
}

/**
 * Get unique column key combinations from the data.
 */
export function getUniqueColumnKeys(
  rows: PivotDataRow[],
  columnFields: string[],
  sortDir: PivotSortDir = 'asc',
): string[] {
  if (columnFields.length === 0) return ['value'];

  const keys = new Set<string>();
  for (const row of rows) {
    const key = columnFields.map((f) => String(row[f] ?? '')).join('|');
    keys.add(key);
  }
  const sorted = [...keys].sort();
  return sortDir === 'desc' ? sorted.reverse() : sorted;
}

/**
 * Group rows by a single field.
 */
export function groupByField(rows: PivotDataRow[], field: string): Map<string, PivotDataRow[]> {
  const groups = new Map<string, PivotDataRow[]>();

  for (const row of rows) {
    const key = String(row[field] ?? '');
    const existing = groups.get(key);
    if (existing) {
      existing.push(row);
    } else {
      groups.set(key, [row]);
    }
  }

  return groups;
}

/**
 * Group rows by multiple fields (legacy flat grouping).
 */
export function groupByFields(rows: PivotDataRow[], fields: string[]): Map<string, PivotDataRow[]> {
  const groups = new Map<string, PivotDataRow[]>();

  for (const row of rows) {
    const key = fields.map((f) => String(row[f] ?? '')).join('|');
    const existing = groups.get(key);
    if (existing) {
      existing.push(row);
    } else {
      groups.set(key, [row]);
    }
  }

  return groups;
}

// Built-in branches must stay in sync with `builtInValueAggregators` in core/internal/aggregators.ts;
// they are inlined here to aggregate without materializing a number[] per group.
function aggregateValueField(rows: PivotDataRow[], valueField: PivotValueField): number | null {
  const { aggFunc, field } = valueField;
  if (typeof aggFunc === 'function') {
    const numbers: number[] = [];
    for (let i = 0; i < rows.length; i++) {
      const raw = rows[i][field];
      if (isBlankCell(raw)) continue;
      const value = Number(raw);
      if (!isNaN(value)) numbers.push(value);
    }
    return numbers.length > 0 ? aggFunc(numbers) : null;
  }

  if (aggFunc === 'count') return rows.length;

  if (aggFunc === 'first') {
    for (let i = 0; i < rows.length; i++) {
      const raw = rows[i][field];
      if (isBlankCell(raw)) continue;
      const value = Number(raw);
      if (!isNaN(value)) return value;
    }
    return null;
  }

  if (aggFunc === 'last') {
    for (let i = rows.length - 1; i >= 0; i--) {
      const raw = rows[i][field];
      if (isBlankCell(raw)) continue;
      const value = Number(raw);
      if (!isNaN(value)) return value;
    }
    return null;
  }

  let result = aggFunc === 'min' ? Infinity : aggFunc === 'max' ? -Infinity : 0;
  let count = 0;
  for (let i = 0; i < rows.length; i++) {
    const raw = rows[i][field];
    if (isBlankCell(raw)) continue;
    const value = Number(raw);
    if (isNaN(value)) continue;

    count++;
    if (aggFunc === 'min') {
      if (value < result) result = value;
    } else if (aggFunc === 'max') {
      if (value > result) result = value;
    } else {
      result += value;
    }
  }

  if (count === 0) return null;
  if (aggFunc === 'avg') return result / count;
  return result;
}

function aggregateSharedBuiltIns(
  rows: PivotDataRow[],
  field: string,
  valueFields: PivotValueField[],
  valueKeys: string[],
  values: Record<string, number | null>,
): void {
  let sum = 0;
  let numericCount = 0;
  const rowCount = rows.length;
  let min = Infinity;
  let max = -Infinity;
  let first: number | null = null;
  let last: number | null = null;

  for (let i = 0; i < rows.length; i++) {
    const raw = rows[i][field];
    if (isBlankCell(raw)) continue;
    const value = Number(raw);
    if (isNaN(value)) continue;

    if (numericCount === 0) first = value;
    last = value;
    sum += value;
    numericCount++;
    if (value < min) min = value;
    if (value > max) max = value;
  }

  for (let i = 0; i < valueFields.length; i++) {
    const valueField = valueFields[i];
    if (valueField.field !== field || typeof valueField.aggFunc === 'function') continue;

    let result: number | null;
    if (valueField.aggFunc === 'count') {
      result = rowCount;
    } else if (numericCount === 0) {
      result = null;
    } else if (valueField.aggFunc === 'avg') {
      result = sum / numericCount;
    } else if (valueField.aggFunc === 'min') {
      result = min;
    } else if (valueField.aggFunc === 'max') {
      result = max;
    } else if (valueField.aggFunc === 'first') {
      result = first;
    } else if (valueField.aggFunc === 'last') {
      result = last;
    } else {
      result = sum;
    }
    values[valueKeys[i]] = result;
  }
}

function aggregateValueFields(
  rows: PivotDataRow[],
  valueFields: PivotValueField[],
  valueKeys: string[],
  values: Record<string, number | null>,
): void {
  for (let i = 0; i < valueFields.length; i++) {
    const valueField = valueFields[i];
    let fieldHandled = false;
    let builtInCount = 0;
    for (let j = 0; j < valueFields.length; j++) {
      if (valueFields[j].field !== valueField.field) continue;
      if (j < i) fieldHandled = true;
      if (typeof valueFields[j].aggFunc !== 'function') builtInCount++;
    }
    if (fieldHandled) continue;

    if (builtInCount > 1) {
      aggregateSharedBuiltIns(rows, valueField.field, valueFields, valueKeys, values);
    }
    for (let j = i; j < valueFields.length; j++) {
      const candidate = valueFields[j];
      if (candidate.field !== valueField.field) continue;
      if (builtInCount > 1 && typeof candidate.aggFunc !== 'function') continue;
      values[valueKeys[j]] = aggregateValueField(rows, candidate);
    }
  }
}

/**
 * Build hierarchical pivot rows recursively.
 * Each level of rowGroupFields creates a new depth level.
 */
export function buildHierarchicalPivotRows(
  rows: PivotDataRow[],
  rowGroupFields: string[],
  columnFields: string[],
  columnKeys: string[],
  valueFields: PivotValueField[],
  depth: number,
  parentKey: string,
): PivotRow[] {
  const result: PivotRow[] = [];

  // If no more row group fields, we're at the leaf level - aggregate the data
  if (rowGroupFields.length === 0) {
    // This shouldn't normally happen as we need at least one grouping field
    // But handle it by creating a single aggregated row
    const values = aggregateValues(rows, columnFields, columnKeys, valueFields);
    const total = calculateRowTotal(rows, valueFields);
    result.push({
      rowKey: parentKey || 'all',
      rowLabel: parentKey || 'All',
      depth,
      values,
      total,
      isGroup: false,
      rowCount: rows.length,
    });
    return result;
  }

  // Get the current grouping field
  const currentField = rowGroupFields[0];
  const remainingFields = rowGroupFields.slice(1);
  const hasChildren = remainingFields.length > 0;

  // Group rows by current field
  const grouped = groupByField(rows, currentField);

  for (const [groupValue, groupRows] of grouped) {
    const rowKey = parentKey ? `${parentKey}|${groupValue}` : groupValue;

    // Aggregate values for this group (sum of all child rows)
    const values = aggregateValues(groupRows, columnFields, columnKeys, valueFields);
    const total = calculateRowTotal(groupRows, valueFields);

    // Build children if there are more grouping levels
    let children: PivotRow[] | undefined;
    if (hasChildren) {
      children = buildHierarchicalPivotRows(
        groupRows,
        remainingFields,
        columnFields,
        columnKeys,
        valueFields,
        depth + 1,
        rowKey,
      );
    }

    result.push({
      rowKey,
      rowLabel: groupValue || '(blank)',
      depth,
      values,
      total,
      isGroup: hasChildren,
      children,
      rowCount: groupRows.length,
    });
  }

  return result;
}

/**
 * Aggregate values for a set of rows across all column keys.
 * Pre-groups rows by column key in a single pass to avoid O(rows × colKeys) repeated filtering.
 */
export function aggregateValues(
  rows: PivotDataRow[],
  columnFields: string[],
  columnKeys: string[],
  valueFields: PivotValueField[],
): Record<string, number | null> {
  const values: Record<string, number | null> = {};

  if (columnFields.length === 0) {
    // No column grouping — all rows match every key
    const valueKeys = createValueKeys(['value'], valueFields);
    aggregateValueFields(rows, valueFields, valueKeys, values);
    return values;
  }

  // Pre-group rows by column key in a single O(rows) pass
  const rowsByColKey = new Map<string, PivotDataRow[]>();
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    let key = String(row[columnFields[0]] ?? '');
    for (let j = 1; j < columnFields.length; j++) {
      key += '|';
      key += String(row[columnFields[j]] ?? '');
    }
    const existing = rowsByColKey.get(key);
    if (existing) {
      existing.push(row);
    } else {
      rowsByColKey.set(key, [row]);
    }
  }

  for (const colKey of columnKeys) {
    const valueKeys = createValueKeys([colKey], valueFields);
    const matchingRows = rowsByColKey.get(colKey);
    if (!matchingRows || matchingRows.length === 0) {
      for (const valueKey of valueKeys) {
        values[valueKey] = null;
      }
      continue;
    }

    aggregateValueFields(matchingRows, valueFields, valueKeys, values);
  }

  return values;
}

/**
 * Calculate the total for a row's values.
 */
export function calculateRowTotal(rows: PivotDataRow[], valueFields: PivotValueField[]): number {
  return calculateSourceTotal(rows, valueFields);
}

function calculateGrandTotal(rows: PivotDataRow[], valueFields: PivotValueField[]): number {
  return calculateSourceTotal(rows, valueFields);
}

function calculateSourceTotal(rows: PivotDataRow[], valueFields: PivotValueField[]): number {
  if (valueFields.length === 1) {
    const valueField = valueFields[0];
    const valueKey = createValueKeys(['value'], [valueField])[0];
    const values = aggregateValues(rows, [], ['value'], [valueField]);
    return values[valueKey] ?? 0;
  }

  let total = 0;
  for (const valueField of valueFields) {
    if (valueField.aggFunc !== 'sum' && valueField.aggFunc !== 'count') continue;
    const valueKey = createValueKeys(['value'], [valueField])[0];
    const values = aggregateValues(rows, [], ['value'], [valueField]);
    total += values[valueKey] ?? 0;
  }
  return total;
}

/**
 * Calculate grand totals across all pivot rows.
 */
export function calculateTotals(
  pivotRows: PivotRow[],
  columnKeys: string[],
  valueFields: PivotValueField[],
  sourceRows?: PivotDataRow[],
  columnFields?: string[],
): Record<string, number> {
  const totals: Record<string, number> = {};

  if (sourceRows && columnFields) {
    const values = aggregateValues(sourceRows, columnFields, columnKeys, valueFields);
    for (const colKey of columnKeys) {
      for (const valueKey of createValueKeys([colKey], valueFields)) {
        totals[valueKey] = values[valueKey] ?? 0;
      }
    }
    return totals;
  }

  const allValueKeys = columnKeys.flatMap((colKey) => createValueKeys([colKey], valueFields));

  // Recursively sum all rows (including nested children)
  function sumRows(rows: PivotRow[]) {
    for (const row of rows) {
      // Only count leaf rows to avoid double-counting
      if (!row.isGroup || !row.children?.length) {
        for (const valueKey of allValueKeys) {
          totals[valueKey] = (totals[valueKey] ?? 0) + (row.values[valueKey] ?? 0);
        }
      } else if (row.children) {
        sumRows(row.children);
      }
    }
  }

  sumRows(pivotRows);
  return totals;
}

/**
 * The fields a pivot row shows in the grid (label, value and total columns), keyed by column field.
 */
export function pivotRowFields(row: PivotRow): PivotDataRow {
  return { __pivotLabel: row.rowLabel, __pivotTotal: row.total, ...row.values };
}

/**
 * Keep the pivot rows that match `keep`, plus the ancestors of every match so the hierarchy
 * stays readable. Returns `rows` itself when nothing is removed; a row whose children were
 * pruned is shallow-copied, so the built pivot tree is never mutated.
 */
export function filterPivotRows(rows: PivotRow[], keep: (row: PivotRow) => boolean): PivotRow[] {
  const result: PivotRow[] = [];
  let changed = false;
  for (const row of rows) {
    const children = row.children && filterPivotRows(row.children, keep);
    if (!children?.length && !keep(row)) {
      changed = true;
      continue;
    }
    if (children === row.children) {
      result.push(row);
    } else {
      changed = true;
      result.push({ ...row, children });
    }
  }
  return changed ? result : rows;
}

/**
 * Flatten hierarchical pivot rows for rendering.
 * Respects expanded state - only includes children of expanded groups.
 */
export function flattenPivotRows(rows: PivotRow[], expandedKeys?: Set<string>, defaultExpanded = true): PivotRow[] {
  const result: PivotRow[] = [];

  visitFlattenedPivotRows(rows, expandedKeys, defaultExpanded, (row) => {
    result.push(row);
    return null;
  });

  return result;
}

function visitFlattenedPivotRows(
  rows: PivotRow[],
  expandedKeys: Set<string> | undefined,
  defaultExpanded: boolean,
  visit: (row: PivotRow, parentCacheKey: string | null) => string | null,
): void {
  function flatten(row: PivotRow, parentCacheKey: string | null): void {
    const cacheKey = visit(row, parentCacheKey);
    const isExpanded = expandedKeys ? expandedKeys.has(row.rowKey) : defaultExpanded;

    if (row.children && isExpanded) {
      for (const child of row.children) {
        flatten(child, cacheKey);
      }
    }
  }

  for (const row of rows) {
    flatten(row, null);
  }
}

export function flattenPivotRowsWithCacheKeys(
  rows: PivotRow[],
  expandedKeys?: Set<string>,
  defaultExpanded = true,
): Array<{ row: PivotRow; cacheKey: string }> {
  const result: Array<{ row: PivotRow; cacheKey: string }> = [];
  visitFlattenedPivotRows(rows, expandedKeys, defaultExpanded, (row, parentCacheKey) => {
    // Length-prefix the parent path so delimiter-containing group values cannot alias another path.
    const cacheKey = `${parentCacheKey?.length ?? 0}:${parentCacheKey ?? ''}${row.rowKey}`;
    result.push({ row, cacheKey });
    return cacheKey;
  });
  return result;
}

/**
 * Get all group keys from pivot rows (for expand all / collapse all).
 */
export function getAllGroupKeys(rows: PivotRow[]): string[] {
  const keys: string[] = [];

  function collectKeys(row: PivotRow) {
    if (row.isGroup) {
      keys.push(row.rowKey);
    }
    if (row.children) {
      for (const child of row.children) {
        collectKeys(child);
      }
    }
  }

  for (const row of rows) {
    collectKeys(row);
  }

  return keys;
}

/**
 * Recursively sort pivot rows at each level.
 */
export function sortPivotRows(rows: PivotRow[], sortConfig: PivotSortConfig, valueFields: PivotValueField[]): void {
  const dir = sortConfig.direction === 'desc' ? -1 : 1;

  rows.sort((a, b) => {
    if (sortConfig.by === 'value') {
      const field = sortConfig.valueField ?? valueFields[0]?.field;
      if (field) {
        const aVal = a.total ?? 0;
        const bVal = b.total ?? 0;
        return (aVal - bVal) * dir;
      }
    }
    // Default: sort by label
    return a.rowLabel.localeCompare(b.rowLabel) * dir;
  });

  for (const row of rows) {
    if (row.children?.length) {
      sortPivotRows(row.children, sortConfig, valueFields);
    }
  }
}

/**
 * Sort pivot rows by multiple criteria (from MultiSort's sort model).
 * Each criterion is a PivotSortConfig; earlier entries take precedence.
 * Maintains hierarchy by sorting children recursively at each level.
 */
export function sortPivotMulti(rows: PivotRow[], configs: PivotSortConfig[], valueFields: PivotValueField[]): void {
  if (configs.length === 0) return;

  const knownValueFields = new Set(valueFields.map((vf) => vf.field));

  /** Resolve the numeric sort value for a row given a valueField key. */
  const getSortValue = (row: PivotRow, valueField: string): number => {
    // Direct match (full value key like "Q1|sales")
    if (row.values[valueField] != null) {
      return typeof row.values[valueField] === 'number' ? (row.values[valueField] as number) : 0;
    }
    // Suffix match — sum all matching columns for a bare field name
    if (knownValueFields.has(valueField)) {
      const suffix = `|${valueField}`;
      let sum = 0;
      let found = false;
      for (const key of Object.keys(row.values)) {
        if (key.endsWith(suffix)) {
          sum += typeof row.values[key] === 'number' ? (row.values[key] as number) : 0;
          found = true;
        }
      }
      if (found) return sum;
    }
    return row.total ?? 0;
  };

  // Precompute accessors for deterministic ordering (same accessor for both a and b)
  const accessors = configs.map((cfg) => {
    if (cfg.by === 'value') {
      if (cfg.valueField) {
        return (row: PivotRow) => getSortValue(row, cfg.valueField!);
      }
      return (row: PivotRow) => row.total ?? 0;
    }
    return null; // label sort — uses localeCompare directly
  });

  rows.sort((a, b) => {
    for (let i = 0; i < configs.length; i++) {
      const cfg = configs[i];
      const dir = cfg.direction === 'desc' ? -1 : 1;
      let cmp: number;

      if (cfg.by === 'value') {
        const accessor = accessors[i] as (row: PivotRow) => number;
        cmp = (accessor(a) - accessor(b)) * dir;
      } else {
        cmp = a.rowLabel.localeCompare(b.rowLabel) * dir;
      }

      if (cmp !== 0) return cmp;
    }
    return 0;
  });

  for (const row of rows) {
    if (row.children?.length) {
      sortPivotMulti(row.children, configs, valueFields);
    }
  }
}

/**
 * Resolve `defaultExpanded` config to a set of keys.
 *
 * Deliberately NOT the same function as `resolveDefaultExpanded` in
 * `plugins/grouping-rows/grouping-rows.ts`: pivot treats `undefined` as
 * expand-all (a pivot with everything collapsed shows nothing useful), whereas
 * grouping-rows treats it as collapse-all. Merging them would silently flip one
 * plugin's default.
 */
export function resolveDefaultExpanded(
  value: boolean | number | string | string[] | undefined,
  allGroupKeys: string[],
): Set<string> {
  if (value === true || value === undefined) return new Set(allGroupKeys);
  if (value === false) return new Set();
  if (typeof value === 'number') {
    const key = allGroupKeys[value];
    return key ? new Set([key]) : new Set();
  }
  if (typeof value === 'string') return new Set([value]);
  if (Array.isArray(value)) return new Set(value);
  return new Set();
}

/**
 * Calculate column totals (sum of all leaf row values per column key).
 * Used for percentage-of-column calculations.
 */
export function getColumnTotals(
  rows: PivotRow[],
  columnKeys: string[],
  valueFields: PivotValueField[],
): Record<string, number> {
  const totals: Record<string, number> = {};
  const allValueKeys = columnKeys.flatMap((colKey) => createValueKeys([colKey], valueFields));

  function sumLeaves(rows: PivotRow[]) {
    for (const row of rows) {
      if (!row.isGroup || !row.children?.length) {
        for (const valueKey of allValueKeys) {
          totals[valueKey] = (totals[valueKey] ?? 0) + (row.values[valueKey] ?? 0);
        }
      } else if (row.children) {
        sumLeaves(row.children);
      }
    }
  }

  sumLeaves(rows);
  return totals;
}
