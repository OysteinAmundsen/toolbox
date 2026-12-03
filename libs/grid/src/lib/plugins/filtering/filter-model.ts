/**
 * Filter Model Core Logic
 *
 * Pure functions for filtering operations.
 */

import { parseDateOnly } from '../../core/internal/date-only';
import { createFieldReader, isPlainField } from '../../core/internal/value-accessor';
import type { FilterModel, FilterValueOption } from './types';

/**
 * Sentinel value used in set-filter unique values to represent rows with
 * no value (null, undefined, empty array via filterValue extractor).
 * Exported so server-side implementations can use the same constant.
 * @since 1.18.0
 */
export const BLANK_FILTER_VALUE = '(Blank)';

/** A row object as seen by the filter engine. */
type RowRecord = Record<string, unknown>;

/** A compiled filter predicate. */
type RowPredicate = (row: RowRecord) => boolean;

/** Reads one column's raw value from a row (nested dotted paths included). */
type FieldReader = (row: RowRecord) => unknown;

/** Resolves the comparable cell value for a row (direct or via extractor). */
type ValueGetter = (row: RowRecord) => unknown;

/** Optional extractor for complex cell values (arrays, objects, computed columns). */
type FilterValueExtractor = (value: unknown, row: RowRecord) => unknown | unknown[];

/**
 * Reject blanks before coercion. A value is blank when it is null, undefined,
 * '' or NaN (NaN is strictly an error state but is treated as "no value" here).
 * Kept intentionally loose (doesn't force a number type) so numeric strings,
 * Date objects and ISO date strings keep flowing through the coercion in
 * `>`/`<`/`toNumeric`.
 */
function isBlank(value: unknown): boolean {
  return value == null || value === '' || (typeof value === 'number' && isNaN(value));
}

/**
 * Convert a value to a comparable number.
 * Handles Date objects, numeric values, and date/ISO strings.
 */
function toNumeric(value: unknown): number {
  if (typeof value === 'number') return value;
  if (value instanceof Date) return value.getTime();
  const n = Number(value);
  if (!isNaN(n)) return n;
  if (typeof value === 'string') {
    const dayStart = localDayStart(value);
    if (dayStart !== undefined) return dayStart;
  }
  // Try parsing as a date string (ISO 8601, etc.)
  const d = new Date(value as string);
  return d.getTime(); // NaN if unparseable
}

/**
 * Resolve a `YYYY-MM-DD` string to the first millisecond of that calendar day in
 * the user's time zone. Returns `undefined` for any other string (NaN for an
 * impossible day such as `2024-02-30`).
 *
 * Date-only strings are civil days with no zone — core renders them as that day
 * (see `formatDateValue`) — while `Date`s and timestamps render as their local
 * day. Mapping date-only strings onto local days puts thresholds from the date
 * panel and date-only cell values on the same scale as local instants (#762).
 *
 * A day the zone skipped entirely (e.g. 2011-12-30 in `Pacific/Apia`) resolves
 * to the millisecond before the next day starts, so it stays strictly between
 * its neighbours instead of colliding with the following day.
 */
function localDayStart(value: string, dayOffset = 0): number | undefined {
  if (value.length !== 10) return undefined;
  const utc = parseDateOnly(value);
  if (utc === undefined) return undefined;
  if (utc === null) return NaN;
  if (dayOffset) utc.setUTCDate(utc.getUTCDate() + dayOffset);
  const day = utc.getUTCDate();
  const local = new Date(0);
  local.setFullYear(utc.getUTCFullYear(), utc.getUTCMonth(), day);
  local.setHours(0, 0, 0, 0);
  return local.getDate() === day ? local.getTime() : local.getTime() - 1;
}

/**
 * Upper-bound threshold: a `YYYY-MM-DD` value includes its whole local day, so
 * the bound is the last millisecond before the next local midnight (DST-safe).
 * Any other value resolves exactly like {@link toNumeric}.
 */
function toUpperBound(value: unknown): number {
  if (typeof value === 'string') {
    const nextDay = localDayStart(value, 1);
    if (nextDay !== undefined) return nextDay - 1;
  }
  return toNumeric(value);
}

/**
 * Convert a `Date` or date string to epoch milliseconds using the same
 * day semantics as the filter engine (`YYYY-MM-DD` → local midnight).
 * Returns NaN for anything else or an unparseable string.
 * @internal
 */
export function toFilterDateTime(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value !== 'string') return NaN;
  return localDayStart(value) ?? new Date(value).getTime();
}

/**
 * Check if a single row matches a filter condition.
 *
 * Delegates to `compileFilter` to avoid duplicating operator logic. The compiled
 * predicate is created per call, so prefer `filterRows` (which pre-compiles once)
 * for bulk filtering.
 *
 * @param row - The row data object
 * @param filter - The filter to apply
 * @param caseSensitive - Whether text comparisons are case sensitive
 * @param filterValue - Optional extractor for complex cell values (arrays, objects)
 * @returns True if the row matches the filter
 */
export function matchesFilter(
  row: Record<string, unknown>,
  filter: FilterModel,
  caseSensitive = false,
  filterValue?: (value: unknown, row: Record<string, unknown>) => unknown | unknown[],
): boolean {
  return compileFilter(filter, caseSensitive, filterValue)(row);
}

/**
 * Compile a single filter into a specialized predicate with pre-resolved values.
 * Avoids repeated type coercion and string conversion inside the hot loop.
 *
 * Delegates to one operator-family compiler at a time; the first that claims the
 * operator wins. Unknown operators pass every row through.
 */
function compileFilter(filter: FilterModel, caseSensitive: boolean, filterValue?: FilterValueExtractor): RowPredicate {
  const field = filter.field;

  // Precompiled once per filter: resolves the plain / unsafe / dotted-path
  // decision up front so the per-row loop is a single monomorphic call.
  // Using it (rather than a raw `row[field]`) is what makes nested dotted
  // fields (`address.city`) filterable at all — see issue #438.
  const read = createFieldReader(field);

  // When a filterValue extractor is provided, use it instead of the direct
  // field read. This supports virtual/computed columns whose field doesn't
  // exist on the row data object.
  const getValue: ValueGetter = filterValue ? (row) => filterValue(read(row), row) : read;

  return (
    compileBlankPredicate(filter, getValue) ??
    compileSetPredicate(filter, read, filterValue) ??
    compileNumericPredicate(filter, field, getValue, filterValue === undefined) ??
    compileTextPredicate(filter, caseSensitive, getValue) ??
    // Unknown operator — pass row through
    (() => true)
  );
}

/**
 * `blank` / `notBlank` — no filter value needed.
 *
 * The blank test is inlined rather than delegating to {@link isBlank}: these are
 * the only predicates where the check IS the whole body, so the extra call would
 * be pure overhead in the per-row hot loop.
 */
function compileBlankPredicate(filter: FilterModel, getValue: ValueGetter): RowPredicate | undefined {
  if (filter.operator === 'blank')
    return (row) => {
      const v = getValue(row);
      return v == null || v === '' || (typeof v === 'number' && isNaN(v));
    };
  if (filter.operator === 'notBlank')
    return (row) => {
      const v = getValue(row);
      return v != null && v !== '' && !(typeof v === 'number' && isNaN(v));
    };
  return undefined;
}

/**
 * Set operators (`in` / `notIn`) — pre-convert the filter value to a Set for
 * O(1) lookups. With a `filterValue` extractor the extracted value may be an
 * array (multi-value cells); a row that yields no values matches the
 * {@link BLANK_FILTER_VALUE} sentinel.
 */
function compileSetPredicate(
  filter: FilterModel,
  read: FieldReader,
  filterValue?: FilterValueExtractor,
): RowPredicate | undefined {
  const op = filter.operator;
  if (op !== 'in' && op !== 'notIn') return undefined;

  const negate = op === 'notIn';
  if (!Array.isArray(filter.value)) return negate ? () => true : () => false;
  const lookup = new Set(filter.value);

  if (filterValue) {
    return (row) => {
      const extracted = filterValue(read(row), row);
      const values = Array.isArray(extracted) ? extracted : extracted != null ? [extracted] : [];
      const matched = values.length === 0 ? lookup.has(BLANK_FILTER_VALUE) : values.some((v) => lookup.has(v));
      return negate ? !matched : matched;
    };
  }
  return (row) => {
    const v = read(row);
    const matched = v == null || v === '' ? lookup.has(BLANK_FILTER_VALUE) : lookup.has(v);
    return negate ? !matched : matched;
  };
}

/**
 * Numeric / date operators — pre-resolve the threshold(s) once.
 *
 * When the filter type is `'number'` and there's no custom extractor, row values
 * are expected to already be JS numbers — emit a tighter predicate that skips
 * `toNumeric()`. When a `filterValue` extractor is present, always use the
 * cautious path since the extracted value may need conversion.
 *
 * Numeric comparisons must always exclude blank values, otherwise JS coercion
 * leaks them through (e.g. `null >= 0` is `true`, `Number('') === 0`). Blank rows
 * are only matched by the explicit `blank` operator.
 */
function compileNumericPredicate(
  filter: FilterModel,
  field: string,
  getValue: ValueGetter,
  noExtractor: boolean,
): RowPredicate | undefined {
  const op = filter.operator;
  const isNumType = filter.type === 'number' && noExtractor;
  // Hot path: a declared-numeric column with no extractor and a plain top-level
  // key reads the cell **inline**. These predicate bodies are two operations
  // long, so routing the read through the reader closure measurably dominates
  // them (~8% on `filter-model.bench`). Dotted paths keep the closure — they
  // have to walk the path anyway. `plainField` non-null implies `isNumType`.
  const plainField = isNumType && isPlainField(field) ? field : null;

  // `>` and `<=` take the END of a date-only day ("after Jan 15" / "up to and
  // including Jan 15"); `>=` / `<` take its start. Numbers, Dates and
  // timestamps are unaffected (exact-instant bounds, e.g. quick-filter #930).
  if (op === 'greaterThan') {
    const threshold = toUpperBound(filter.value);
    if (plainField)
      return (row) => {
        const v = row[plainField];
        return !isBlank(v) && (v as number) > threshold;
      };
    return isNumType
      ? (row) => {
          const v = getValue(row);
          return !isBlank(v) && (v as number) > threshold;
        }
      : (row) => {
          const v = getValue(row);
          if (isBlank(v)) return false;
          const n = toNumeric(v);
          return !isNaN(n) && n > threshold;
        };
  }
  if (op === 'greaterThanOrEqual') {
    const threshold = toNumeric(filter.value);
    if (plainField)
      return (row) => {
        const v = row[plainField];
        return !isBlank(v) && (v as number) >= threshold;
      };
    return isNumType
      ? (row) => {
          const v = getValue(row);
          return !isBlank(v) && (v as number) >= threshold;
        }
      : (row) => {
          const v = getValue(row);
          if (isBlank(v)) return false;
          const n = toNumeric(v);
          return !isNaN(n) && n >= threshold;
        };
  }
  if (op === 'lessThan') {
    const threshold = toNumeric(filter.value);
    if (plainField)
      return (row) => {
        const v = row[plainField];
        return !isBlank(v) && (v as number) < threshold;
      };
    return isNumType
      ? (row) => {
          const v = getValue(row);
          return !isBlank(v) && (v as number) < threshold;
        }
      : (row) => {
          const v = getValue(row);
          if (isBlank(v)) return false;
          const n = toNumeric(v);
          return !isNaN(n) && n < threshold;
        };
  }
  if (op === 'lessThanOrEqual') {
    const threshold = toUpperBound(filter.value);
    if (plainField)
      return (row) => {
        const v = row[plainField];
        return !isBlank(v) && (v as number) <= threshold;
      };
    return isNumType
      ? (row) => {
          const v = getValue(row);
          return !isBlank(v) && (v as number) <= threshold;
        }
      : (row) => {
          const v = getValue(row);
          if (isBlank(v)) return false;
          const n = toNumeric(v);
          return !isNaN(n) && n <= threshold;
        };
  }
  if (op === 'between') {
    const lo = toNumeric(filter.value);
    const hi = toUpperBound(filter.valueTo);
    if (plainField)
      return (row) => {
        const v = row[plainField];
        if (isBlank(v)) return false;
        const n = v as number;
        return n >= lo && n <= hi;
      };
    return isNumType
      ? (row) => {
          const v = getValue(row);
          if (isBlank(v)) return false;
          const n = v as number;
          return n >= lo && n <= hi;
        }
      : (row) => {
          const v = getValue(row);
          if (isBlank(v)) return false;
          const n = toNumeric(v);
          return !isNaN(n) && n >= lo && n <= hi;
        };
  }
  return undefined;
}

/**
 * Text operators — pre-resolve the filter comparison value (and its lower-cased
 * form) once, then emit a case-sensitive or case-insensitive specialization.
 */
function compileTextPredicate(
  filter: FilterModel,
  caseSensitive: boolean,
  getValue: ValueGetter,
): RowPredicate | undefined {
  const op = filter.operator;
  const compareFilterValue = caseSensitive ? String(filter.value) : String(filter.value).toLowerCase();

  if (op === 'contains') {
    return caseSensitive
      ? (row) => {
          const v = getValue(row);
          return v != null && String(v).includes(compareFilterValue);
        }
      : (row) => {
          const v = getValue(row);
          return v != null && String(v).toLowerCase().includes(compareFilterValue);
        };
  }
  if (op === 'notContains') {
    return caseSensitive
      ? (row) => {
          const v = getValue(row);
          return v != null && !String(v).includes(compareFilterValue);
        }
      : (row) => {
          const v = getValue(row);
          return v != null && !String(v).toLowerCase().includes(compareFilterValue);
        };
  }
  if (op === 'equals') {
    return caseSensitive
      ? (row) => {
          const v = getValue(row);
          return v != null && String(v) === compareFilterValue;
        }
      : (row) => {
          const v = getValue(row);
          return v != null && String(v).toLowerCase() === compareFilterValue;
        };
  }
  if (op === 'notEquals') {
    return caseSensitive
      ? (row) => {
          const v = getValue(row);
          return v != null && String(v) !== compareFilterValue;
        }
      : (row) => {
          const v = getValue(row);
          return v != null && String(v).toLowerCase() !== compareFilterValue;
        };
  }
  if (op === 'startsWith') {
    return caseSensitive
      ? (row) => {
          const v = getValue(row);
          return v != null && String(v).startsWith(compareFilterValue);
        }
      : (row) => {
          const v = getValue(row);
          return v != null && String(v).toLowerCase().startsWith(compareFilterValue);
        };
  }
  if (op === 'endsWith') {
    return caseSensitive
      ? (row) => {
          const v = getValue(row);
          return v != null && String(v).endsWith(compareFilterValue);
        }
      : (row) => {
          const v = getValue(row);
          return v != null && String(v).toLowerCase().endsWith(compareFilterValue);
        };
  }
  return undefined;
}

/**
 * Compile a non-empty filter list into one row predicate (AND logic).
 *
 * Pre-compiles each filter into a specialized predicate to avoid
 * repeated type coercion and branch checks inside the hot loop.
 *
 * @param filters - Filters to combine (must not be empty)
 * @param caseSensitive - Whether text comparisons are case sensitive
 * @param filterValues - Optional map of field → value extractor for complex columns
 * @returns Predicate that is true when the row matches every filter
 */
export function compileFilters<T extends Record<string, unknown>>(
  filters: readonly FilterModel[],
  caseSensitive = false,
  filterValues?: Map<string, (value: unknown, row: T) => unknown | unknown[]>,
): (row: T) => boolean {
  const predicates = filters.map((f) =>
    compileFilter(
      f,
      caseSensitive,
      filterValues?.get(f.field) as ((value: unknown, row: Record<string, unknown>) => unknown | unknown[]) | undefined,
    ),
  );

  // Single-filter fast path avoids per-row loop overhead
  if (predicates.length === 1) return predicates[0];
  return (row: T) => {
    for (let i = 0; i < predicates.length; i++) {
      if (!predicates[i](row)) return false;
    }
    return true;
  };
}

/**
 * Filter rows based on multiple filter conditions (AND logic).
 * All filters must match for a row to be included.
 *
 * @param rows - The rows to filter
 * @param filters - Array of filters to apply
 * @param caseSensitive - Whether text comparisons are case sensitive
 * @param filterValues - Optional map of field → value extractor for complex columns
 * @param keep - Optional predicate for rows that bypass the filters (e.g. loading placeholders)
 * @returns Filtered rows
 */
export function filterRows<T extends Record<string, unknown>>(
  rows: readonly T[],
  filters: FilterModel[],
  caseSensitive = false,
  filterValues?: Map<string, (value: unknown, row: T) => unknown | unknown[]>,
  keep?: (row: T) => boolean,
): T[] {
  if (!filters.length) return rows as T[];

  const matchAll = compileFilters(filters, caseSensitive, filterValues);

  if (keep) return rows.filter((row) => keep(row) || matchAll(row));
  return rows.filter(matchAll);
}

/**
 * Compute a cache key for a set of filters.
 * Used for memoization of filter results.
 *
 * @param filters - Array of filters
 * @returns Stable string key for the filter set
 */
export function computeFilterCacheKey(filters: FilterModel[]): string {
  return JSON.stringify(
    filters.map((f) => ({
      field: f.field,
      operator: f.operator,
      value: f.value,
      valueTo: f.valueTo,
    })),
  );
}

/**
 * Extract unique values from a field across all rows.
 * Useful for populating "set" filter dropdowns.
 *
 * When `filterValue` is provided, the extractor is called for each row's cell value.
 * If it returns an array, each element is added individually (flattened).
 * This enables complex-valued cells (e.g., arrays of objects) to expose
 * their individual filterable values.
 *
 * @param rows - The rows to extract values from
 * @param field - The field name
 * @param filterValue - Optional extractor for complex cell values
 * @param rowsByValue - Optional map filled with the first row each value was seen in, so the
 *   filter panel can call `column.format(value, row)` with a real row. The blank sentinel has no entry.
 * @returns Sorted array of unique non-null values
 */
export function getUniqueValues<T extends Record<string, unknown>>(
  rows: T[],
  field: string,
  filterValue?: (value: unknown, row: T) => unknown | unknown[],
  rowsByValue?: Map<unknown, T>,
): unknown[] {
  const values = new Set<unknown>();
  let hasBlank = false;
  const read = createFieldReader(field);
  for (const row of rows) {
    const cellValue = read(row);
    if (filterValue) {
      const extracted = filterValue(cellValue, row);
      if (Array.isArray(extracted)) {
        if (extracted.length === 0) {
          hasBlank = true;
        }
        for (const v of extracted) {
          if (v != null) {
            values.add(v);
            if (rowsByValue && !rowsByValue.has(v)) rowsByValue.set(v, row);
          }
        }
      } else if (extracted != null) {
        values.add(extracted);
        if (rowsByValue && !rowsByValue.has(extracted)) rowsByValue.set(extracted, row);
      } else {
        hasBlank = true;
      }
    } else {
      if (cellValue != null && cellValue !== '') {
        values.add(cellValue);
        if (rowsByValue && !rowsByValue.has(cellValue)) rowsByValue.set(cellValue, row);
      } else {
        hasBlank = true;
      }
    }
  }
  // When some rows have no values (null, undefined, or empty string),
  // include a "(Blank)" sentinel so users can explicitly filter empty rows.
  if (hasBlank) {
    values.add(BLANK_FILTER_VALUE);
  }
  return [...values].sort((a, b) => {
    // Handle mixed types gracefully
    if (typeof a === 'number' && typeof b === 'number') {
      return a - b;
    }
    return String(a).localeCompare(String(b));
  });
}

/**
 * Extract unique values for multiple fields in a single pass through the rows.
 * This is more efficient than calling `getUniqueValues` N times when
 * computing derived state for several set filters at once.
 *
 * @param rows - The rows to extract values from
 * @param fields - Array of { field, filterValue? } descriptors
 * @returns Map of field → sorted unique values (same contract as `getUniqueValues`)
 */
export function getUniqueValuesBatch<T extends Record<string, unknown>>(
  rows: T[],
  fields: { field: string; filterValue?: (value: unknown, row: T) => unknown | unknown[] }[],
): Map<string, unknown[]> {
  // Per-field accumulators
  const acc = new Map<string, { values: Set<unknown>; hasBlank: boolean; hasExtractor: boolean }>();
  const readers = new Map<string, FieldReader>();
  for (const { field, filterValue } of fields) {
    acc.set(field, { values: new Set(), hasBlank: false, hasExtractor: !!filterValue });
    readers.set(field, createFieldReader(field));
  }

  // Single pass through all rows
  for (const row of rows) {
    for (const { field, filterValue } of fields) {
      const entry = acc.get(field)!;
      const cellValue = readers.get(field)!(row);
      if (filterValue) {
        const extracted = filterValue(cellValue, row);
        if (Array.isArray(extracted)) {
          if (extracted.length === 0) entry.hasBlank = true;
          for (const v of extracted) {
            if (v != null) entry.values.add(v);
          }
        } else if (extracted != null) {
          entry.values.add(extracted);
        } else {
          entry.hasBlank = true;
        }
      } else {
        if (cellValue != null && cellValue !== '') {
          entry.values.add(cellValue);
        } else {
          entry.hasBlank = true;
        }
      }
    }
  }

  // Build sorted output
  const result = new Map<string, unknown[]>();
  for (const [field, { values, hasBlank }] of acc) {
    if (hasBlank) values.add(BLANK_FILTER_VALUE);
    result.set(
      field,
      [...values].sort((a, b) => {
        if (typeof a === 'number' && typeof b === 'number') return a - b;
        return String(a).localeCompare(String(b));
      }),
    );
  }
  return result;
}

/** Whether a `valuesHandler` entry is a `{ value, label }` option rather than a plain value. */
function isFilterValueOption(entry: unknown): entry is FilterValueOption {
  return (
    typeof entry === 'object' &&
    entry !== null &&
    'value' in entry &&
    'label' in entry &&
    typeof entry.label === 'string'
  );
}

/**
 * Normalize a `valuesHandler` result for the set filter panel: unwrap `{ value, label }`
 * options into plain values plus a label map, and map blank values onto
 * {@link BLANK_FILTER_VALUE} — the representation `compileSetPredicate` matches blank cells
 * against. Without that, unchecking a server-supplied `null` would submit `notIn: [null]`,
 * which never hides a blank row.
 *
 * Blank means `null` / `undefined`, plus `''` when `emptyStringIsBlank` — `false` for columns
 * with a `filterValue` / `valueAccessor` extractor, whose predicate treats `''` as a real value.
 * Duplicate values (e.g. `null` and `''`) collapse to their first occurrence and first label.
 *
 * @returns Values in first-seen order, and `labels` (value → label) when any option was present.
 */
export function normalizeValuesHandlerResult(
  entries: readonly unknown[],
  emptyStringIsBlank: boolean,
): {
  values: unknown[];
  labels: Map<unknown, string> | undefined;
} {
  let labels: Map<unknown, string> | undefined;
  const seen = new Set<unknown>();
  const values: unknown[] = [];
  for (const entry of entries) {
    const option = isFilterValueOption(entry) ? entry : undefined;
    const raw = option ? option.value : entry;
    const value = raw == null || (emptyStringIsBlank && raw === '') ? BLANK_FILTER_VALUE : raw;
    if (seen.has(value)) continue;
    seen.add(value);
    values.push(value);
    if (option) (labels ??= new Map()).set(value, option.label);
  }
  return { values, labels };
}
