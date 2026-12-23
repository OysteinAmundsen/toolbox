/**
 * Number Filter Panel Renderer
 *
 * Renders a number range filter panel with min/max inputs,
 * a dual-thumb range slider, and a blank-value checkbox.
 */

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
 * Convert a value to a number with a fallback.
 */
function toNumber(val: unknown, fallback: number): number {
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const num = parseFloat(val);
    return isNaN(num) ? fallback : num;
  }
  return fallback;
}

// #endregion

// #region Panel Rendering

/**
 * Render a number range filter panel with min/max inputs and slider.
 *
 * Creates number inputs, a dual-thumb range slider, a blank checkbox,
 * and apply/clear buttons.
 *
 * @param panel - The panel container element
 * @param params - Filter panel parameters
 * @param uniqueValues - All unique values for this field
 * @param currentFilters - Map of field → FilterModel for current filter state
 */
export function renderNumberFilterPanel(
  panel: HTMLElement,
  params: FilterPanelParams,
  uniqueValues: unknown[],
  currentFilters: Map<string, FilterModel>,
): void {
  const { field, column } = params;

  // Get range configuration from filterParams, editorParams, or compute from data
  const filterParams = column.filterParams;
  const editorParams = column.editorParams as { min?: number; max?: number; step?: number } | undefined;

  // Compute min/max from data if not specified
  const numericValues = uniqueValues.filter((v) => typeof v === 'number' && !isNaN(v)) as number[];
  const numericBounds = numericValues.length > 0 ? minMax(numericValues) : null;
  const dataMin = numericBounds ? numericBounds.min : 0;
  const dataMax = numericBounds ? numericBounds.max : 100;

  // `min` / `max` define the slider/input domain (HTML min/max attributes).
  // `filterParams` wins here so consumers can widen the picker beyond the data.
  const min = toNumber(filterParams?.min ?? editorParams?.min, dataMin);
  const max = toNumber(filterParams?.max ?? editorParams?.max, dataMax);
  const step = filterParams?.step ?? editorParams?.step ?? 1;

  // `defaultMin` / `defaultMax` are the pre-populated values when no filter is
  // active AND the comparators used to detect a default-equal Apply. These
  // reflect the *actual data range* (clamped into the slider domain) so
  // narrowing the inputs by a small amount actually filters rows. When there's
  // no data, fall back to the slider domain.
  const defaultMin = numericValues.length > 0 ? Math.max(min, dataMin) : min;
  const defaultMax = numericValues.length > 0 ? Math.min(max, dataMax) : max;

  // Get current filter values if any
  const currentFilter = currentFilters.get(field);
  let currentMin = defaultMin;
  let currentMax = defaultMax;
  const isBlankFilter = currentFilter?.operator === 'blank';
  if (currentFilter?.operator === 'between') {
    currentMin = toNumber(currentFilter.value, defaultMin);
    currentMax = toNumber(currentFilter.valueTo, defaultMax);
  } else if (currentFilter?.operator === 'greaterThanOrEqual') {
    currentMin = toNumber(currentFilter.value, defaultMin);
  } else if (currentFilter?.operator === 'lessThanOrEqual') {
    currentMax = toNumber(currentFilter.value, defaultMax);
  }

  // Number inputs and slider thumbs share the same domain; min/max must be set before value
  const rangeInput = (type: string, className: string, value: number): HTMLInputElement => {
    const input = inputEl(type, className);
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(value);
    return input;
  };

  // Range inputs container
  const rangeContainer = el('div', 'tbw-filter-range-inputs');
  const minInput = rangeInput('number', 'tbw-filter-range-input', currentMin);
  const maxInput = rangeInput('number', 'tbw-filter-range-input', currentMax);
  appendRangeGroup(rangeContainer, 'tbw-filter-range-group', params.t('filter.min', 'Min'), minInput);
  rangeContainer.appendChild(el('span', 'tbw-filter-range-separator', '–'));
  appendRangeGroup(rangeContainer, 'tbw-filter-range-group', params.t('filter.max', 'Max'), maxInput);
  panel.appendChild(rangeContainer);

  // Range slider (dual thumb using two range inputs)
  const sliderContainer = el('div', 'tbw-filter-range-slider');
  const sliderFill = el('div', 'tbw-filter-range-fill');
  const minSlider = rangeInput('range', 'tbw-filter-range-thumb tbw-filter-range-thumb-min', currentMin);
  const maxSlider = rangeInput('range', 'tbw-filter-range-thumb tbw-filter-range-thumb-max', currentMax);
  sliderContainer.append(el('div', 'tbw-filter-range-track'), sliderFill, minSlider, maxSlider);
  panel.appendChild(sliderContainer);

  // "Blank" checkbox — filter rows with no value in this column; disables the range inputs
  const blankCheckbox = appendBlankOption(panel, 'Blank', isBlankFilter, (disabled) => {
    minInput.disabled = disabled;
    maxInput.disabled = disabled;
    minSlider.disabled = disabled;
    maxSlider.disabled = disabled;
    rangeContainer.classList.toggle('tbw-filter-disabled', disabled);
    sliderContainer.classList.toggle('tbw-filter-disabled', disabled);
  });

  // Update fill position
  const updateFill = () => {
    const minVal = parseFloat(minSlider.value);
    const maxVal = parseFloat(maxSlider.value);
    const range = max - min;
    const leftPercent = ((minVal - min) / range) * 100;
    const rightPercent = ((maxVal - min) / range) * 100;
    sliderFill.style.left = `${leftPercent}%`;
    sliderFill.style.width = `${rightPercent - leftPercent}%`;
  };

  // Sync inputs with sliders
  minSlider.addEventListener('input', () => {
    const val = Math.min(parseFloat(minSlider.value), parseFloat(maxSlider.value));
    minSlider.value = String(val);
    minInput.value = String(val);
    updateFill();
  });

  maxSlider.addEventListener('input', () => {
    const val = Math.max(parseFloat(maxSlider.value), parseFloat(minSlider.value));
    maxSlider.value = String(val);
    maxInput.value = String(val);
    updateFill();
  });

  // Sync sliders with inputs.
  // Use Number.isFinite(…) as the guard rather than `|| min` / `|| max` — the
  // latter silently rewrites a legitimate `0` input to the panel's lower bound
  // when the data range straddles zero (e.g. min=-100).
  minInput.addEventListener('input', () => {
    const parsed = parseFloat(minInput.value);
    let val = Number.isFinite(parsed) ? parsed : min;
    val = Math.max(min, Math.min(val, parseFloat(maxInput.value)));
    minSlider.value = String(val);
    updateFill();
  });

  maxInput.addEventListener('input', () => {
    const parsed = parseFloat(maxInput.value);
    let val = Number.isFinite(parsed) ? parsed : max;
    val = Math.min(max, Math.max(val, parseFloat(minInput.value)));
    maxSlider.value = String(val);
    updateFill();
  });

  // Initialize fill
  updateFill();

  const keepActiveFilter = createUnchangedApplyGuard(params, currentFilter, [minInput, maxInput, blankCheckbox]);

  appendFilterButtons(panel, params, () => {
    if (keepActiveFilter()) return;
    if (blankCheckbox.checked) {
      params.applyTextFilter('blank', '');
      return;
    }
    const minVal = parseFloat(minInput.value);
    const maxVal = parseFloat(maxInput.value);
    // An empty input parses to NaN; treat that as "not constrained" and fall
    // back to the data-derived default. Then, when neither side has actually
    // been moved from the defaults, Apply means "no filter" — applying a
    // `between` over the full range would silently drop blank rows.
    const effectiveMin = Number.isFinite(minVal) ? minVal : defaultMin;
    const effectiveMax = Number.isFinite(maxVal) ? maxVal : defaultMax;
    if (effectiveMin === defaultMin && effectiveMax === defaultMax) {
      params.clearFilter();
      return;
    }
    params.applyTextFilter('between', effectiveMin, effectiveMax);
  });
}

// #endregion
