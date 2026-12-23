/**
 * Date Filter Panel Renderer
 *
 * Renders a date range filter panel with from/to date inputs,
 * min/max constraints, a blank-value checkbox, and apply/clear buttons.
 */

import { formatLocalDate } from '../shared/local-date';
import { toFilterDateTime } from './filter-model';
import {
  appendBlankOption,
  appendFilterButtons,
  appendRangeGroup,
  createUnchangedApplyGuard,
  el,
  inputEl,
  minMax,
} from './filter-panel-shared';
import type { FilterModel, FilterPanelParams } from './types';

// #region Helpers

/**
 * Format a Date as its local calendar day for `<input type="date">` — the day
 * core displays; the UTC day would be off by one on either side of UTC (#762).
 */
function formatDateForInput(date: Date | null): string {
  return date ? formatLocalDate(date) : '';
}

/**
 * Parse a filter parameter value to a date string suitable for `<input type="date">`.
 */
function parseFilterParam(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return formatDateForInput(new Date(value));
  return '';
}

// #endregion

// #region Panel Rendering

/**
 * Render a date range filter panel with from/to inputs and a blank checkbox.
 *
 * Computes min/max date constraints from the data when not specified via
 * `filterParams` or `editorParams` on the column.
 *
 * @param panel - The panel container element
 * @param params - Filter panel parameters
 * @param uniqueValues - All unique values for this field
 * @param currentFilters - Map of field → FilterModel for current filter state
 */
export function renderDateFilterPanel(
  panel: HTMLElement,
  params: FilterPanelParams,
  uniqueValues: unknown[],
  currentFilters: Map<string, FilterModel>,
): void {
  const { field, column } = params;

  // Get range configuration from filterParams, editorParams, or compute from data
  const filterParams = column.filterParams;
  const editorParams = column.editorParams as { min?: string; max?: string } | undefined;

  // Compute min/max from data if not specified. Date-only strings map to their
  // local day so the pre-filled bounds show the same day the cells display.
  const times = uniqueValues.map(toFilterDateTime).filter((t) => !isNaN(t));

  const timeBounds = times.length > 0 ? minMax(times) : null;
  const dataMin = timeBounds ? new Date(timeBounds.min) : null;
  const dataMax = timeBounds ? new Date(timeBounds.max) : null;

  // `inputMin` / `inputMax` constrain what the user can enter (the HTML
  // `<input type="date">` min/max attributes). `filterParams` wins here so
  // consumers can widen the picker beyond what's currently in the data.
  const inputMin =
    parseFilterParam(filterParams?.min) || parseFilterParam(editorParams?.min) || formatDateForInput(dataMin);
  const inputMax =
    parseFilterParam(filterParams?.max) || parseFilterParam(editorParams?.max) || formatDateForInput(dataMax);

  // `defaultFrom` / `defaultTo` are the values that pre-populate the inputs
  // when no filter is active, AND the comparators used to detect a default-
  // equal submission on Apply. These must reflect the *actual data range* so
  // narrowing the inputs by a small amount actually filters rows. Falling
  // back to filterParams/editorParams only when there's no data ensures the
  // panel still functions when uniqueValues is empty (e.g. async data).
  const defaultFrom =
    formatDateForInput(dataMin) || parseFilterParam(filterParams?.min) || parseFilterParam(editorParams?.min);
  const defaultTo =
    formatDateForInput(dataMax) || parseFilterParam(filterParams?.max) || parseFilterParam(editorParams?.max);

  // Get current filter values if any. When no filter is set, pre-populate the
  // inputs with the data-derived defaults so the panel shows the actual data
  // range. For single-bound filters (gte/lte), keep the other input at its
  // default rather than blanking it — matches the number panel's behaviour.
  const currentFilter = currentFilters.get(field);
  let currentFrom = defaultFrom;
  let currentTo = defaultTo;
  const isBlankFilter = currentFilter?.operator === 'blank';
  if (currentFilter?.operator === 'between') {
    currentFrom = parseFilterParam(currentFilter.value) || defaultFrom;
    currentTo = parseFilterParam(currentFilter.valueTo) || defaultTo;
  } else if (currentFilter?.operator === 'greaterThanOrEqual') {
    currentFrom = parseFilterParam(currentFilter.value) || defaultFrom;
  } else if (currentFilter?.operator === 'lessThanOrEqual') {
    currentTo = parseFilterParam(currentFilter.value) || defaultTo;
  }
  // For 'blank' (and any other operator we don't recognise), keep the defaults
  // populated — the blank checkbox already conveys the active state and the
  // date inputs are disabled while it's checked.

  // Date range inputs container
  const dateInput = (value: string): HTMLInputElement => {
    const input = inputEl('date', 'tbw-filter-date-input');
    if (inputMin) input.min = inputMin;
    if (inputMax) input.max = inputMax;
    input.value = value;
    return input;
  };
  const rangeContainer = el('div', 'tbw-filter-date-range');
  const fromInput = dateInput(currentFrom);
  const toInput = dateInput(currentTo);
  appendRangeGroup(rangeContainer, 'tbw-filter-date-group', params.t('filter.from', 'From'), fromInput);
  rangeContainer.appendChild(el('span', 'tbw-filter-range-separator', '–'));
  appendRangeGroup(rangeContainer, 'tbw-filter-date-group', 'To', toInput);
  panel.appendChild(rangeContainer);

  // "Show only blank" checkbox; disables the date inputs while checked
  const blankCheckbox = appendBlankOption(panel, 'Show only blank', isBlankFilter, (disabled) => {
    fromInput.disabled = disabled;
    toInput.disabled = disabled;
    rangeContainer.classList.toggle('tbw-filter-disabled', disabled);
  });

  const keepActiveFilter = createUnchangedApplyGuard(params, currentFilter, [fromInput, toInput, blankCheckbox]);

  appendFilterButtons(panel, params, () => {
    if (keepActiveFilter()) return;
    if (blankCheckbox.checked) {
      params.applyTextFilter('blank', '');
      return;
    }

    const from = fromInput.value;
    const to = toInput.value;

    // Treat each bound that equals the data-derived default as "no constraint
    // on that side". A `from` equal to the default min is no narrower than the
    // open lower bound; same for `to` equal to the default max. Collapsing
    // these to empty here means a Both-Defaults submission becomes Clear, and
    // a Single-Defaults submission becomes a one-sided gte/lte — mirroring
    // the number panel's behaviour and avoiding silently-stored no-op filters.
    const effectiveFrom = from && from !== defaultFrom ? from : '';
    const effectiveTo = to && to !== defaultTo ? to : '';

    if (effectiveFrom && effectiveTo) {
      params.applyTextFilter('between', effectiveFrom, effectiveTo);
    } else if (effectiveFrom) {
      params.applyTextFilter('greaterThanOrEqual', effectiveFrom);
    } else if (effectiveTo) {
      params.applyTextFilter('lessThanOrEqual', effectiveTo);
    } else {
      params.clearFilter();
    }
  });
}

// #endregion
