/**
 * Default Editors Module
 *
 * Provides built-in editor factories for different column types.
 * Each editor type has its own factory function for consistency and readability.
 *
 * IMPORTANT: Editor factories should NOT call focus() on elements - they are called
 * before the element is appended to the DOM. The calling code (beginBulkEdit,
 * inlineEnterEdit) is responsible for focusing the correct editor after insertion.
 */

import { readCellField } from '../../core/internal/value-accessor';
import type { ColumnConfig, ColumnEditorContext } from '../../core/types';
import { formatLocalDate } from '../shared/local-date';
import { isEscapeForOpenOverlay } from './internal/escape-overlay';
import type { DateEditorParams, NumberEditorParams, SelectEditorParams, TextEditorParams } from './types';

// ============================================================================
// Type Aliases
// ============================================================================

/** Option shape used by select editor (matches column.options) */
type ColumnOption = { label: string; value: unknown };

/** Column with any row type (used for editor factories) */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyColumn = ColumnConfig<any>;

// ============================================================================
// Utilities
// ============================================================================

function resolveLiveEditorRow(ctx: ColumnEditorContext): unknown {
  const grid = ctx.grid as
    | (typeof ctx.grid & {
        _getRowEntry?: (rowId: string) => { row: unknown } | undefined;
      })
    | undefined;
  return ctx.rowId && grid?._getRowEntry ? (grid._getRowEntry(ctx.rowId)?.row ?? ctx.row) : ctx.row;
}

function resolveLiveEditorValue(ctx: ColumnEditorContext): unknown {
  return readCellField(resolveLiveEditorRow(ctx) as Record<string, unknown>, ctx.field);
}

function cancelOnEscape(event: KeyboardEvent, editor: HTMLElement, ctx: ColumnEditorContext): void {
  if (event.key === 'Escape' && !isEscapeForOpenOverlay(event, editor.parentElement)) ctx.cancel();
}

/** Resolve column.options (handles both array and function forms) */
function resolveOptions(column: AnyColumn): ColumnOption[] {
  const raw = column.options;
  if (!raw) return [];
  return typeof raw === 'function' ? raw() : raw;
}

// ============================================================================
// Editor Factories
// ============================================================================

/** Creates a number input editor */
function createNumberEditor(column: AnyColumn): (ctx: ColumnEditorContext) => HTMLElement {
  return (ctx) => {
    const params = column.editorParams as NumberEditorParams | undefined;
    const input = document.createElement('input');
    input.type = 'number';
    input.value = ctx.value != null ? String(ctx.value) : '';

    if (params?.min !== undefined) input.min = String(params.min);
    if (params?.max !== undefined) input.max = String(params.max);
    if (params?.step !== undefined) input.step = String(params.step);
    if (params?.placeholder) input.placeholder = params.placeholder;

    const commit = () => {
      if (input.value === '') {
        const liveValue = resolveLiveEditorValue(ctx);
        if (liveValue == null) return;
        if (column.nullable) {
          ctx.commit(null);
        } else {
          // Non-nullable: fall back to min value or 0
          ctx.commit(params?.min ?? 0);
        }
      } else {
        ctx.commit(Number(input.value));
      }
    };
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') commit();
      cancelOnEscape(e, input, ctx);
    });

    return input;
  };
}

/** Creates a checkbox editor for boolean values */
function createBooleanEditor(): (ctx: ColumnEditorContext) => HTMLElement {
  return (ctx) => {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = !!ctx.value;
    input.addEventListener('change', () => ctx.commit(input.checked));
    return input;
  };
}

/** Creates a date input editor */
function createDateEditor(column: AnyColumn): (ctx: ColumnEditorContext) => HTMLElement {
  return (ctx) => {
    const params = column.editorParams as DateEditorParams | undefined;
    const input = document.createElement('input');
    input.type = 'date';

    setInputValue(input, ctx.value, column);
    if (params?.min) input.min = params.min;
    if (params?.max) input.max = params.max;
    if (params?.placeholder) input.placeholder = params.placeholder;

    // Commit function preserves original type (string vs Date)
    const commit = () => {
      if (!input.value) {
        if (column.nullable) {
          ctx.commit(null);
        } else {
          // Non-nullable: use configured default or today
          const fallback = params?.default;
          if (typeof ctx.value === 'string' || typeof fallback === 'string') {
            // String mode: use default string or today as YYYY-MM-DD
            ctx.commit(typeof fallback === 'string' ? fallback : formatLocalDate(fallback ?? new Date()));
          } else {
            // Date object mode
            ctx.commit(fallback instanceof Date ? fallback : new Date());
          }
        }
        return;
      }
      ctx.commit(readDateValue(input, column, readCellField(ctx.row, ctx.field) ?? ctx.value));
    };

    input.addEventListener('change', commit);
    input.addEventListener('keydown', (e) => cancelOnEscape(e, input, ctx));

    return input;
  };
}

/** Sentinel value used internally to identify the nullable "(Blank)" option */
const NULLABLE_BLANK_VALUE = '__tbw_null__';

/** Configured value behind each built-in select `<option>` — string matching would conflate `1` and `'1'`. */
const optionValues = new WeakMap<HTMLOptionElement, unknown>();

/**
 * Read a `multiple` select as an array of the configured option values, preserving
 * their original type (DOM option values are always strings). For nullable columns the
 * blank sentinel maps to `null` when it is the only selection and is dropped otherwise.
 */
function readMultiSelectValue(select: HTMLSelectElement, column?: AnyColumn): unknown {
  let options: ReturnType<typeof resolveOptions> | undefined;
  const values: unknown[] = [];
  let blankSelected = false;
  // Filter `options` rather than read `selectedOptions`: happy-dom caches that collection
  // and misses programmatic `option.selected` writes (e.g. setInputValue's external push).
  for (const o of [...select.options]) {
    if (!o.selected) continue;
    if (optionValues.has(o)) {
      values.push(optionValues.get(o));
      continue;
    }
    if (column?.nullable && o.value === NULLABLE_BLANK_VALUE) {
      blankSelected = true;
      continue;
    }
    // Fallback for selects not built by createSelectEditor (custom editors).
    options ??= column ? resolveOptions(column) : [];
    const match = options.find((opt) => String(opt.value) === o.value);
    values.push(match ? match.value : o.value);
  }
  return blankSelected && values.length === 0 ? null : values;
}

/** Creates a select dropdown editor */
function createSelectEditor(column: AnyColumn): (ctx: ColumnEditorContext) => HTMLElement {
  return (ctx) => {
    const params = column.editorParams as SelectEditorParams | undefined;
    const select = document.createElement('select');
    if (column.multi) select.multiple = true;

    // Add blank option: nullable columns always get one, otherwise respect includeEmpty
    const showBlank = column.nullable || params?.includeEmpty;
    if (showBlank) {
      const emptyOpt = document.createElement('option');
      emptyOpt.value = column.nullable ? NULLABLE_BLANK_VALUE : '';
      emptyOpt.textContent = column.nullable ? (params?.emptyLabel ?? '(Blank)') : (params?.emptyLabel ?? '');
      if (ctx.value == null) emptyOpt.selected = true;
      select.appendChild(emptyOpt);
    }

    // Populate options from column.options
    const options = resolveOptions(column);
    options.forEach((opt) => {
      const o = document.createElement('option');
      o.value = String(opt.value);
      o.textContent = opt.label;
      optionValues.set(o, opt.value);
      if (column.multi && Array.isArray(ctx.value) && ctx.value.includes(opt.value)) {
        o.selected = true;
      } else if (!column.multi && ctx.value === opt.value) {
        o.selected = true;
      }
      select.appendChild(o);
    });

    const commit = () => {
      if (column.multi) {
        const next = readMultiSelectValue(select, column);
        // Compare with the row, not a local cache: a vetoed commit leaves it unchanged, so blur retries.
        if (isSameEditorValue(readCellField(resolveLiveEditorRow(ctx) as Record<string, unknown>, ctx.field), next))
          return;
        ctx.commit(next);
      } else if (column.nullable && select.value === NULLABLE_BLANK_VALUE) {
        ctx.commit(null);
      } else {
        const selected = [...select.options].find((option) => option.selected);
        const next = selected && optionValues.has(selected) ? optionValues.get(selected) : select.value;
        if (isSameEditorValue(resolveLiveEditorValue(ctx), next)) return;
        ctx.commit(next);
      }
    };

    select.addEventListener('change', commit);
    select.addEventListener('blur', commit);
    select.addEventListener('keydown', (e) => cancelOnEscape(e, select, ctx));

    return select;
  };
}

/** `value` as a single-line `<input>` holds it. */
const stripLineBreaks = (value: string): string => value.replace(/[\n\r]/g, '');

/** `value` as a text `<input>` shows it. */
const asInputText = (value: unknown): string =>
  typeof value === 'string' ? stripLineBreaks(value) : String(value ?? '');

/** Creates a text input editor (default) */
function createTextEditor(column: AnyColumn): (ctx: ColumnEditorContext) => HTMLElement {
  return (ctx) => {
    const params = column.editorParams as TextEditorParams | undefined;
    const input = document.createElement('input');
    input.type = 'text';
    input.value = ctx.value != null ? String(ctx.value) : '';

    if (params?.maxLength !== undefined) input.maxLength = params.maxLength;
    if (params?.pattern) input.pattern = params.pattern;
    if (params?.placeholder) input.placeholder = params.placeholder;

    // The text last in sync with the row. An editor outlives commits and re-renders, so while it still
    // shows this text there is nothing to commit, even if the row has moved on without telling it.
    let synced = asInputText(ctx.value);
    ctx.onValueChange?.((value) => (synced = asInputText(value)));

    const commit = () => {
      const inputVal = input.value;
      const liveValue = resolveLiveEditorValue(ctx);
      if (inputVal === asInputText(liveValue)) synced = inputVal;
      if (inputVal === synced) return;

      let next: unknown = inputVal;
      if (inputVal === '') {
        // Non-nullable: commit empty string so the field is never null
        if (column.nullable) next = null;
      } else if (typeof liveValue === 'number') {
        // Preserve numeric type for custom column types (e.g., currency)
        next = Number(inputVal);
        if (Number.isNaN(next)) return;
      }
      ctx.commit(next);
      // A vetoed commit leaves the row unchanged and stays retryable.
      if (isSameEditorValue(resolveLiveEditorValue(ctx), next)) synced = inputVal;
    };

    input.addEventListener('blur', commit);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') commit();
      cancelOnEscape(e, input, ctx);
    });

    return input;
  };
}

// ============================================================================
// Main Entry Point
// ============================================================================

/**
 * Returns a default editor factory function for the given column type.
 * Each editor handles commit on blur/Enter, and cancel on Escape.
 *
 * Note: Focus is NOT called here - the calling code handles focusing after DOM insertion.
 * @since 0.4.0
 */
export function defaultEditorFor(column: AnyColumn): (ctx: ColumnEditorContext) => HTMLElement | string {
  switch (column.type) {
    case 'number':
      return createNumberEditor(column);
    case 'boolean':
      return createBooleanEditor();
    case 'date':
      return createDateEditor(column);
    case 'select':
      return createSelectEditor(column);
    default:
      return createTextEditor(column);
  }
}

// ============================================================================
// Utility Export (used by EditingPlugin)
// ============================================================================

/**
 * Resolve a numeric editor value. Empty input falls back to `null` for nullable
 * columns, otherwise to the configured `min` (or `0`).
 */
function readNumericValue(raw: string, column?: AnyColumn): unknown {
  if (raw === '') {
    if (column?.nullable) return null;
    const params = column?.editorParams as NumberEditorParams | undefined;
    return params?.min ?? 0;
  }
  return Number(raw);
}

/**
 * Resolve a `<input type="date">` value, preserving the original value's type
 * (string dates stay `YYYY-MM-DD` strings, Date objects stay `Date`).
 */
function readDateValue(input: HTMLInputElement, column?: AnyColumn, originalValue?: unknown): unknown {
  if (!input.value) {
    if (column?.nullable) return null;
    // Non-nullable: preserve original or fall back to today
    if (typeof originalValue === 'string') return originalValue || new Date().toISOString().slice(0, 10);
    return (originalValue as Date) ?? new Date();
  }
  if (originalValue instanceof Date) {
    if (input.value === formatLocalDate(originalValue)) return originalValue;
    const [year, month, day] = input.value.split('-').map(Number);
    const result = new Date(originalValue.getTime());
    result.setFullYear(year, month - 1, day);
    return result;
  }
  if (typeof originalValue === 'string') {
    return input.value === originalValue.split('T')[0] ? originalValue : input.value;
  }
  const [year, month, day] = input.value.split('-').map(Number);
  const result = new Date(0);
  result.setHours(0, 0, 0, 0);
  result.setFullYear(year, month - 1, day);
  return result;
}

/**
 * Resolve a plain text `<input>` value, preserving numeric originals and values
 * containing characters `<input>` cannot represent.
 */
function readTextInputValue(input: HTMLInputElement, column?: AnyColumn, originalValue?: unknown): unknown {
  // For text inputs, check if original value was a number to preserve type
  if (typeof originalValue === 'number') {
    if (input.value === String(originalValue)) return originalValue;
    const next = readNumericValue(input.value, column);
    return typeof next === 'number' && Number.isNaN(next) ? originalValue : next;
  }
  if (typeof originalValue === 'boolean') {
    if (input.value === String(originalValue)) return originalValue;
  }
  if (originalValue instanceof Date) {
    if (input.value === String(originalValue)) return originalValue;
  }
  if (Array.isArray(originalValue)) {
    if (input.value === String(originalValue)) return originalValue;
  }
  // Untouched nullish values must not be converted by native readers.
  if (input.value === '' && (originalValue === null || originalValue === undefined)) return originalValue;
  // Preserve values with characters <input> can't represent (newlines, etc.)
  if (typeof originalValue === 'string' && input.value === stripLineBreaks(originalValue)) {
    return originalValue;
  }
  return input.value;
}

/**
 * Resolve a `<textarea>` / `<select>` value using the column type or the
 * original value's type.
 */
function readTextControlValue(
  input: HTMLTextAreaElement | HTMLSelectElement,
  column?: AnyColumn,
  originalValue?: unknown,
): unknown {
  // `input.value` on a multi-select is only the FIRST selected option — read the full set.
  if (input instanceof HTMLSelectElement && input.multiple) return readMultiSelectValue(input, column);
  // Nullable select's "(Blank)" option carries an internal sentinel — map it back to null
  // (before the numeric branch, which would turn it into NaN). Mirrors createSelectEditor's commit.
  if (input instanceof HTMLSelectElement && column?.nullable && input.value === NULLABLE_BLANK_VALUE) {
    return null;
  }
  if (input instanceof HTMLSelectElement) {
    const selected = [...input.options].find((option) => option.selected);
    if (selected && optionValues.has(selected)) {
      const next = optionValues.get(selected);
      if (originalValue === next) return originalValue;
      return next;
    }
  }
  // Check column type OR original value type — preserves numeric type for
  // custom column types (e.g., currency).
  if (input.value !== '' && (column?.type === 'number' || typeof originalValue === 'number')) {
    return Number(input.value);
  }
  // Nullable: empty → null; non-nullable: empty → ''
  if ((originalValue === null || originalValue === undefined) && input.value === '') {
    return column?.nullable ? null : '';
  }
  return input.value;
}

/**
 * Get the typed value from an input element based on its type, column config, and original value.
 * Preserves the type of the original value (e.g., numeric currency values stay as numbers,
 * string dates stay as strings, null/undefined for empty fields).
 */
export function getInputValue(
  input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  column?: AnyColumn,
  originalValue?: unknown,
): unknown {
  if (!(input instanceof HTMLInputElement)) return readTextControlValue(input, column, originalValue);
  switch (input.type) {
    case 'checkbox':
      return input.checked;
    case 'number':
      if (input.value === '' && (originalValue === null || originalValue === undefined)) {
        return originalValue;
      }
      return readNumericValue(input.value, column);
    case 'date':
      return readDateValue(input, column, originalValue);
    default:
      return readTextInputValue(input, column, originalValue);
  }
}

/**
 * Write a value into a native editor — the inverse of {@link getInputValue}. Used to push
 * external row updates (`updateRow`, cascades, reverts) into an open editor, where a blind
 * `input.value = String(value)` would corrupt it: a multi-select matches no option for
 * `'a,c'` and drops its whole selection, a date input rejects `Date.toString()`, and a
 * nullable select has no `''` option for `null`. Pass the column so the nullable blank
 * sentinel is only honoured where {@link getInputValue} decodes it.
 */
export function setInputValue(
  input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: unknown,
  column?: AnyColumn,
): void {
  if (input instanceof HTMLSelectElement) {
    writeSelectValue(input, value, !!column?.nullable);
  } else if (input instanceof HTMLInputElement && input.type === 'checkbox') {
    input.checked = !!value;
  } else if (input instanceof HTMLInputElement && input.type === 'date' && value instanceof Date) {
    input.value = formatLocalDate(value);
  } else if (input instanceof HTMLInputElement && input.type === 'date' && typeof value === 'string') {
    input.value = value.split('T')[0];
  } else {
    input.value = String(value ?? '');
  }
}

/**
 * Whether `o` is the nullable "(Blank)" option built by `createSelectEditor`. Like the readers,
 * only on nullable columns: elsewhere a `'__tbw_null__'` option is an ordinary value.
 */
function isBlankSentinel(o: HTMLOptionElement, nullable: boolean): boolean {
  return nullable && o.value === NULLABLE_BLANK_VALUE && !optionValues.has(o);
}

function writeSelectValue(select: HTMLSelectElement, value: unknown, nullable: boolean): void {
  if (select.multiple) {
    writeMultiSelectValue(select, value, nullable);
  } else if (value == null && [...select.options].some((o) => isBlankSentinel(o, nullable))) {
    select.value = NULLABLE_BLANK_VALUE;
  } else {
    const configured = [...select.options].find(
      (option) => optionValues.has(option) && optionValues.get(option) === value,
    );
    if (configured) {
      select.selectedIndex = configured.index;
      return;
    }
    select.value = String(value ?? '');
  }
}

/**
 * Select the options of a `multiple` select that match `value` (an array, a lone value, or
 * `null` → the blank sentinel on nullable columns). Mirrors {@link readMultiSelectValue}: configured options
 * match their original value strictly, others fall back to string matching.
 */
function writeMultiSelectValue(select: HTMLSelectElement, value: unknown, nullable: boolean): void {
  const values = Array.isArray(value) ? value : value == null ? [] : [value];
  for (const o of [...select.options]) {
    if (optionValues.has(o)) {
      const configured = optionValues.get(o);
      o.selected = values.some((v) => v === configured);
    } else if (isBlankSentinel(o, nullable)) {
      o.selected = value == null;
    } else {
      o.selected = values.some((v) => String(v) === o.value);
    }
  }
}

/**
 * Whether a value re-read from an editor equals the cell's original value.
 * Dates compare by timestamp and arrays (multi-select) compare as sets.
 */
export function isSameEditorValue(originalValue: unknown, value: unknown): boolean {
  if (originalValue instanceof Date && value instanceof Date) {
    return originalValue.getTime() === value.getTime();
  }
  if (Array.isArray(originalValue) && Array.isArray(value)) {
    const original = new Set(originalValue);
    const next = new Set(value);
    return original.size === next.size && [...next].every((v) => original.has(v));
  }
  return originalValue === value;
}
