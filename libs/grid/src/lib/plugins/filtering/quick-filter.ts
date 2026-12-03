/**
 * Context-menu quick filter (#919): resolves the right-clicked cell's filter value, its label,
 * and the filters "Show only" / "Exclude" apply. Pure — the plugin wires the actions.
 */

import { createFieldReader } from '../../core/internal/value-accessor';
import type { ColumnConfig, Translate } from '../../core/types';
import type { HeaderContextMenuItem } from '../context-menu/types';
import { tryFormat } from '../shared/format-value';
import { BLANK_FILTER_VALUE } from './filter-model';
import type { FilterModel } from './types';

/**
 * Default icon of the filtering context-menu slots: the grid's CSS `filter` icon (#934), bound in
 * `filtering.css` like the header button's. Replaced by a `gridConfig.icons.filter` override.
 */
export const FILTER_MENU_ICON = '<span data-icon="filter"></span>';
/** Longest value label shown in the quick-filter flyout; longer ones are truncated (full text in `title`). */
const MAX_LABEL = 24;

type Extractor = (value: unknown, row: Record<string, unknown>) => unknown;
const noop = (): undefined => undefined;

/** A single-valued cell's quick-filter value. */
export interface QuickFilterValue {
  /** Label text (formatted, truncated) for `{value}` in the item labels. */
  label: string;
  /** The full label when `label` was truncated. */
  title?: string;
  /** "Show only" filter; replaces the column's filter. */
  showOnly: Omit<FilterModel, 'field'>;
  /**
   * "Exclude" filter for number/date columns. Set columns get `excludeValue` instead, which
   * the plugin adds to the column's unticked values (composing with an existing set filter).
   */
  exclude?: Omit<FilterModel, 'field'>;
  /** The set value to untick (set columns only). */
  excludeValue?: unknown;
}

/**
 * Resolve the quick filter for `row`'s cell in `column`, the way the panel resolves its values:
 * `extractor` (`filterValue` → `valueAccessor`) or the field, labelled with `format` unless the
 * column has `filterValue`. Number/date columns (by `filterType ?? type`, like the panel choice)
 * get a one-value `between` range and `notEquals`; set columns `in` / an unticked value. Blank
 * cells use the blank sentinel (set) or the `blank`/`notBlank` operators (number/date).
 *
 * @returns `undefined` for a multi-valued cell (the extractor returned an array).
 */
export function resolveQuickFilter(
  column: ColumnConfig,
  row: Record<string, unknown>,
  extractor: Extractor | undefined,
  onFormatError: (error: unknown) => void,
): QuickFilterValue | undefined {
  const raw = createFieldReader(column.field)(row);
  const value = extractor ? extractor(raw, row) : raw;
  if (Array.isArray(value)) return undefined;

  const kind = column.filterType ?? column.type;
  const condition = kind === 'number' || kind === 'date';
  const blank = isBlankCell(value, condition, !!extractor);
  const text = blank ? BLANK_FILTER_VALUE : formatLabel(column, value, row, onFormatError);
  const label = text.length > MAX_LABEL ? `${text.slice(0, MAX_LABEL - 1)}…` : text;
  const filters = condition ? conditionFilters(kind as FilterModel['type'], value, blank) : setFilters(value, blank);
  return { label, title: label === text ? undefined : text, ...filters };
}

/**
 * Blank by the rules of the filter that will match it: number/date predicates treat `null`,
 * `''` and `NaN` as blank; the set predicate only `null` (and `''` without an extractor).
 */
function isBlankCell(value: unknown, condition: boolean, hasExtractor: boolean): boolean {
  if (value == null) return true;
  if (condition) return value === '' || (typeof value === 'number' && isNaN(value));
  return !hasExtractor && value === '';
}

/** The panel's label for a non-blank value: `format` (skipped with `filterValue`), else `String`. */
function formatLabel(
  column: ColumnConfig,
  value: unknown,
  row: Record<string, unknown>,
  onFormatError: (error: unknown) => void,
): string {
  const formatted = column.format && !column.filterValue && tryFormat(column.format, value, row, onFormatError);
  return formatted || String(value);
}

type QuickFilters = Pick<QuickFilterValue, 'showOnly' | 'exclude' | 'excludeValue'>;

/** Set columns: `in [value]`, and the value to untick (blank = the sentinel). */
function setFilters(value: unknown, blank: boolean): QuickFilters {
  const setValue = blank ? BLANK_FILTER_VALUE : value;
  return { showOnly: { type: 'set', operator: 'in', value: [setValue] }, excludeValue: setValue };
}

/**
 * Number/date columns: a one-value `between` range and `notEquals` (blank: `blank`/`notBlank`).
 * Date bounds are epoch ms (Date objects and parseable date strings alike), which survives JSON
 * and which the date panel can display (it rejects ISO datetime strings). `notEquals` keeps a
 * Date as `String(date)` — the very text the predicate compares the row's Date with.
 */
function conditionFilters(type: FilterModel['type'], value: unknown, blank: boolean): QuickFilters {
  if (blank) {
    return { showOnly: { type, operator: 'blank', value: '' }, exclude: { type, operator: 'notBlank', value: '' } };
  }
  const isDate = value instanceof Date;
  // Same precedence as the predicate's `toNumeric`: numeric strings stay numbers, others parse as dates.
  const parsed = type === 'date' && typeof value === 'string' && isNaN(Number(value)) ? Date.parse(value) : NaN;
  const bound = isDate ? value.getTime() : isNaN(parsed) ? value : parsed;
  return {
    showOnly: { type, operator: 'between', value: bound, valueTo: bound },
    exclude: { type, operator: 'notEquals', value: isDate ? String(value) : value },
  };
}

/**
 * The applicable clear actions as `[clear this column, clear all]`, each `undefined` when it
 * would do nothing — "clear all" also when this column holds the only filter (same effect).
 */
export function clearFilterItems(
  t: Translate,
  fieldFiltered: boolean,
  filterCount: number,
  clearColumn: () => void,
  clearAll: () => void,
  clearColumnLabel = t('filter.clear', 'Clear Filter'),
): [HeaderContextMenuItem | undefined, HeaderContextMenuItem | undefined] {
  return [
    fieldFiltered
      ? { id: 'filtering/clear-column-filter', label: clearColumnLabel, icon: '✕', order: 20, action: clearColumn }
      : undefined,
    filterCount > (fieldFiltered ? 1 : 0)
      ? {
          id: 'filtering/clear-all-filters',
          label: t('filter.clearAll', 'Clear All Filters'),
          icon: '✕',
          order: 20,
          action: clearAll,
        }
      : undefined,
  ];
}

/**
 * The cell slot: `Filter ▸` (with the menu `icon`) holding "Show only" / "Exclude" (when `quick` is
 * defined) and the applicable clear actions; `undefined` when it would be empty.
 */
export function quickFilterMenu(
  t: Translate,
  quick: QuickFilterValue | undefined,
  apply: (filter: Omit<FilterModel, 'field'>) => void,
  untick: (value: unknown) => void,
  clear: [HeaderContextMenuItem | undefined, HeaderContextMenuItem | undefined],
  icon: string,
): HeaderContextMenuItem[] | undefined {
  const items: HeaderContextMenuItem[] = [];
  if (quick) {
    const { label: value, title, showOnly, exclude } = quick;
    items.push(
      {
        id: 'filtering/show-only',
        label: t('filter.showOnly', 'Show only "{value}"', { value }),
        title,
        action: () => apply(showOnly),
      },
      {
        id: 'filtering/exclude',
        label: t('filter.exclude', 'Exclude "{value}"', { value }),
        title,
        action: () => (exclude ? apply(exclude) : untick(quick.excludeValue)),
      },
    );
  }
  const clearItems = clear.filter((item): item is HeaderContextMenuItem => !!item);
  if (items.length && clearItems.length) {
    items.push({ id: 'filtering/quick-filter-separator', label: '', separator: true, action: noop });
  }
  items.push(...clearItems);
  if (!items.length) return undefined;
  const label = t('filter.cellMenuLabel', 'Filter');
  return [{ id: 'filtering/quick-filter', label, icon, order: 20, action: noop, subMenu: items }];
}
