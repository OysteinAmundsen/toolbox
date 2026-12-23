/**
 * Helpers shared by the built-in filter panels (set, number, date).
 *
 * The DOM builders exist to keep the Filtering plugin within its bundle budget —
 * every panel used to repeat the same `createElement` + `className` scaffolding.
 */

import type { FilterModel, FilterPanelParams } from './types';

/** `document.createElement` with an optional class name and text content. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * Compute the smallest and largest value of a non-empty numeric array.
 *
 * Avoids `Math.min(...values)` / `Math.max(...values)`, which pass every
 * element as a function argument and throw `RangeError: Maximum call stack
 * size exceeded` on high-cardinality columns (~125k+ distinct values in V8).
 */
export function minMax(values: readonly number[]): { min: number; max: number } {
  let min = values[0];
  let max = values[0];
  for (let i = 1; i < values.length; i++) {
    const value = values[i];
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return { min, max };
}

/** Create an `<input>` of the given type and class. */
export function inputEl(type: string, className: string): HTMLInputElement {
  const input = el('input', className);
  input.type = type;
  return input;
}

/** Append a range-panel input group: `<div class={groupClass}><label>{text}</label>{input}</div>`. */
export function appendRangeGroup(container: HTMLElement, groupClass: string, text: string, input: HTMLElement): void {
  const group = el('div', groupClass);
  group.append(el('label', 'tbw-filter-range-label', text), input);
  container.appendChild(group);
}

/**
 * Append the "blank" checkbox row. `onToggle` runs immediately with the initial
 * state and again on every change, so callers can disable their range inputs.
 */
export function appendBlankOption(
  panel: HTMLElement,
  text: string,
  checked: boolean,
  onToggle: (checked: boolean) => void,
): HTMLInputElement {
  const row = el('label', 'tbw-filter-blank-option');
  const checkbox = inputEl('checkbox', 'tbw-filter-blank-checkbox');
  checkbox.checked = checked;
  row.append(checkbox, text);
  onToggle(checked);
  checkbox.addEventListener('change', () => onToggle(checkbox.checked));
  panel.appendChild(row);
  return checkbox;
}

/** Append the shared Apply / Clear Filter button row. */
export function appendFilterButtons(panel: HTMLElement, params: FilterPanelParams, onApply: () => void): void {
  const row = el('div', 'tbw-filter-buttons');
  const addButton = (className: string, text: string, onClick: () => void): void => {
    const button = el('button', className, text);
    button.type = 'button';
    button.addEventListener('click', onClick);
    row.appendChild(button);
  };
  addButton('tbw-filter-apply-btn', params.t('filter.apply', 'Apply'), onApply);
  addButton('tbw-filter-clear-btn', params.t('filter.clear', 'Clear Filter'), () => params.clearFilter());
  panel.appendChild(row);
}

/**
 * Snapshot a range panel's controls at render and return an Apply guard.
 *
 * The range panels can only represent `between`/`>=`/`<=`/`blank`, so any other
 * active filter (`notBlank`, `notEquals`, exact-instant dates, …) is shown lossily.
 * The guard closes the panel and returns `true` when a filter is active and no
 * control changed, so an unchanged Apply keeps that filter (#930).
 */
export function createUnchangedApplyGuard(
  params: FilterPanelParams,
  currentFilter: FilterModel | undefined,
  controls: HTMLInputElement[],
): () => boolean {
  const snapshot = () => controls.map((c) => (c.type === 'checkbox' ? String(c.checked) : c.value)).join('|');
  const initial = snapshot();
  return () => {
    if (!currentFilter || snapshot() !== initial) return false;
    params.closePanel();
    return true;
  };
}
