import { describe, expect, it, vi } from 'vitest';
import type { ColumnConfig, ColumnEditorContext } from '../../core/types';
import { defaultEditorFor, getInputValue, isSameEditorValue, setInputValue } from './editors';

/** Build the real select editor, so its options carry their configured values. */
function builtInSelect(col: ColumnConfig, value: unknown): HTMLSelectElement {
  const ctx = {
    row: {},
    value,
    field: 'tags',
    column: col,
    rowId: '',
    commit: vi.fn(),
    cancel: vi.fn(),
    updateRow: vi.fn(),
  } satisfies ColumnEditorContext;
  return defaultEditorFor(col)(ctx) as HTMLSelectElement;
}

// Read flags, not `selectedOptions` — happy-dom caches that collection across `option.selected` writes.
const selectedValues = (select: HTMLSelectElement) =>
  Array.from(select.options)
    .filter((o) => o.selected)
    .map((o) => o.value);

describe('built-in editor value preservation (#754)', () => {
  it('maps a single select back to its typed option value', () => {
    const column: ColumnConfig = {
      field: 'level',
      type: 'select',
      options: [
        { label: 'Low', value: 1 },
        { label: 'High', value: 2 },
      ],
    };
    const row = { level: 2 };
    const commit = vi.fn((value: unknown) => {
      row.level = value as number;
    });
    const ctx = {
      row,
      value: row.level,
      field: 'level',
      column,
      rowId: '',
      commit,
      cancel: vi.fn(),
      updateRow: vi.fn(),
    } satisfies ColumnEditorContext;
    const select = defaultEditorFor(column)(ctx) as HTMLSelectElement;

    select.value = '1';
    select.dispatchEvent(new Event('change'));
    expect(commit).toHaveBeenCalledWith(1);
  });

  it('does not commit an untouched single or text editor', () => {
    for (const value of [true, new Date(2026, 10, 30), ['x', 'y']]) {
      const column: ColumnConfig = { field: 'value', type: value instanceof Date ? 'date' : 'text' };
      const commit = vi.fn();
      const ctx = {
        row: { value },
        value,
        field: 'value',
        column,
        rowId: '',
        commit,
        cancel: vi.fn(),
        updateRow: vi.fn(),
      } satisfies ColumnEditorContext;
      const input = defaultEditorFor(column)(ctx) as HTMLInputElement;
      input.dispatchEvent(new Event('blur'));
      expect(commit).not.toHaveBeenCalled();
    }
  });

  it('returns the original numeric value when text input parsing is not finite', () => {
    const column: ColumnConfig = { field: 'price', type: 'currency' };
    const input = document.createElement('input');
    input.value = '1.234,50';
    expect(getInputValue(input, column, 1234.5)).toBe(1234.5);
  });

  it('preserves colliding typed single-select options across external round trips', () => {
    const column: ColumnConfig = {
      field: 'mixed',
      type: 'select',
      options: [
        { label: 'Number', value: 1 },
        { label: 'String', value: '1' },
      ],
    };
    const row = { mixed: 1 };
    const ctx = {
      row,
      value: row.mixed,
      field: 'mixed',
      column,
      rowId: '',
      commit: vi.fn(),
      cancel: vi.fn(),
      updateRow: vi.fn(),
    } satisfies ColumnEditorContext;
    const select = defaultEditorFor(column)(ctx) as HTMLSelectElement;

    setInputValue(select, '1', column);
    expect(getInputValue(select, column, '1')).toBe('1');
  });

  it('keeps untouched nullish native values unchanged', () => {
    const text = document.createElement('input');
    text.value = '';
    expect(getInputValue(text, { field: 'value', nullable: false }, null)).toBeNull();

    const number = document.createElement('input');
    number.type = 'number';
    number.value = '';
    expect(getInputValue(number, { field: 'value', nullable: false, editorParams: { min: 5 } }, null)).toBeNull();
  });
});

function multiSelect(values: string[], selected: string[]): HTMLSelectElement {
  const select = document.createElement('select');
  select.multiple = true;
  for (const v of values) {
    const o = document.createElement('option');
    o.value = v;
    o.selected = selected.includes(v);
    select.appendChild(o);
  }
  return select;
}

describe('getInputValue — multi-select (#551)', () => {
  const column: ColumnConfig = {
    field: 'tags',
    type: 'select',
    multi: true,
    options: [
      { label: 'A', value: 'a' },
      { label: 'B', value: 'b' },
    ],
  };

  it('returns every selected option, not just the first', () => {
    expect(getInputValue(multiSelect(['a', 'b'], ['a', 'b']), column, ['a', 'b'])).toEqual(['a', 'b']);
  });

  it('returns an empty array when nothing is selected', () => {
    expect(getInputValue(multiSelect(['a', 'b'], []), column, ['a'])).toEqual([]);
  });

  it('maps option strings back to typed option values', () => {
    const numeric: ColumnConfig = {
      ...column,
      options: [
        { label: 'One', value: 1 },
        { label: 'Two', value: 2 },
      ],
    };
    expect(getInputValue(multiSelect(['1', '2'], ['2']), numeric, [1])).toEqual([2]);
  });

  it('maps a lone nullable blank sentinel to null and drops it alongside real values', () => {
    const nullable: ColumnConfig = { ...column, nullable: true };
    expect(getInputValue(multiSelect(['__tbw_null__', 'a', 'b'], ['__tbw_null__']), nullable, null)).toBeNull();
    expect(getInputValue(multiSelect(['__tbw_null__', 'a', 'b'], ['__tbw_null__', 'b']), nullable, null)).toEqual([
      'b',
    ]);
  });

  it('keeps a sentinel-valued option intact on a non-nullable column', () => {
    const sentinel: ColumnConfig = { ...column, options: [{ label: 'S', value: '__tbw_null__' }] };
    expect(getInputValue(multiSelect(['__tbw_null__'], ['__tbw_null__']), sentinel, [])).toEqual(['__tbw_null__']);
  });

  it('keeps a configured sentinel-valued option intact on a nullable column', () => {
    const sentinel: ColumnConfig = {
      ...column,
      nullable: true,
      options: [
        { label: 'S', value: '__tbw_null__' },
        { label: 'A', value: 'a' },
      ],
    };
    expect(getInputValue(builtInSelect(sentinel, ['__tbw_null__']), sentinel, [])).toEqual(['__tbw_null__']);
    expect(getInputValue(builtInSelect(sentinel, ['__tbw_null__', 'a']), sentinel, [])).toEqual(['__tbw_null__', 'a']);
  });

  it('preserves option identity when distinct values share a string form', () => {
    const mixed: ColumnConfig = {
      ...column,
      options: [
        { label: 'Number one', value: 1 },
        { label: 'String one', value: '1' },
      ],
    };
    expect(getInputValue(builtInSelect(mixed, ['1']), mixed, ['1'])).toEqual(['1']);
  });
});

describe('date editors (#753)', () => {
  const column: ColumnConfig = { field: 'due', type: 'date' };

  it('seeds and reads a Date using the local calendar day without changing an untouched value', () => {
    const original = new Date(2026, 10, 30, 0, 30);
    const input = document.createElement('input');
    input.type = 'date';

    setInputValue(input, original, column);
    expect(input.value).toBe('2026-11-30');
    expect(getInputValue(input, column, original)).toBe(original);
  });

  it('round-trips years below 1000 in the required four-digit input format', () => {
    const original = new Date(2026, 0, 2, 12);
    original.setFullYear(42);
    const input = document.createElement('input');
    input.type = 'date';

    setInputValue(input, original, column);
    expect(input.value).toBe('0042-01-02');
    expect(getInputValue(input, column, original)).toBe(original);
  });

  it('preserves the time when changing a Date and preserves untouched ISO strings', () => {
    const original = new Date(2026, 10, 30, 14, 25, 30, 123);
    const input = document.createElement('input');
    input.type = 'date';
    input.value = '2026-12-01';
    expect(getInputValue(input, column, original)).toEqual(new Date(2026, 11, 1, 14, 25, 30, 123));

    input.value = '2026-11-30';
    const iso = '2026-11-30T14:25:00Z';
    expect(getInputValue(input, column, iso)).toBe(iso);
  });

  it('uses the same local date and preserves time for built-in editor changes', () => {
    const original = new Date(2026, 10, 30, 0, 30);
    const commit = vi.fn();
    const ctx = {
      row: { due: original },
      value: original,
      field: 'due',
      column,
      rowId: '',
      commit,
      cancel: vi.fn(),
      updateRow: vi.fn(),
    } satisfies ColumnEditorContext;
    const input = defaultEditorFor(column)(ctx) as HTMLInputElement;

    expect(input.value).toBe('2026-11-30');
    input.value = '2026-12-01';
    input.dispatchEvent(new Event('change'));
    expect(commit).toHaveBeenCalledWith(new Date(2026, 11, 1, 0, 30));
  });

  it('preserves a string date after clearing and choosing another day', () => {
    const row: { due: unknown } = { due: '2026-11-30' };
    const column: ColumnConfig = { field: 'due', type: 'date', nullable: true };
    const ctx = {
      row,
      value: row.due,
      field: 'due',
      column,
      rowId: '',
      commit: vi.fn((value: unknown) => {
        row.due = value;
      }),
      cancel: vi.fn(),
      updateRow: vi.fn(),
    } satisfies ColumnEditorContext;
    const input = defaultEditorFor(column)(ctx) as HTMLInputElement;

    input.value = '';
    input.dispatchEvent(new Event('change'));
    expect(row.due).toBeNull();

    input.value = '2026-12-01';
    input.dispatchEvent(new Event('change'));
    expect(row.due).toBe('2026-12-01');
  });

  it('compares Date values by their timestamps', () => {
    expect(isSameEditorValue(new Date(2026, 10, 30), new Date(2026, 10, 30))).toBe(true);
    expect(isSameEditorValue(new Date(2026, 10, 30), new Date(2026, 11, 1))).toBe(false);
  });
});

describe('setInputValue (#555)', () => {
  const column: ColumnConfig = {
    field: 'tags',
    type: 'select',
    multi: true,
    options: [
      { label: 'A', value: 'a' },
      { label: 'B', value: 'b' },
      { label: 'C', value: 'c' },
    ],
  };

  it('selects every array member on a multi-select instead of clearing it', () => {
    const select = builtInSelect(column, ['a']);
    setInputValue(select, ['a', 'c']);
    expect(selectedValues(select)).toEqual(['a', 'c']);
    expect(getInputValue(select, column, ['a'])).toEqual(['a', 'c']);
  });

  it('deselects everything for an empty array and selects a lone non-array value', () => {
    const select = builtInSelect(column, ['a', 'b']);
    setInputValue(select, []);
    expect(selectedValues(select)).toEqual([]);
    setInputValue(select, 'b');
    expect(selectedValues(select)).toEqual(['b']);
  });

  it('matches configured options by their original value, not their string form', () => {
    const mixed: ColumnConfig = {
      ...column,
      options: [
        { label: 'Number one', value: 1 },
        { label: 'String one', value: '1' },
      ],
    };
    const select = builtInSelect(mixed, []);
    setInputValue(select, [1]);
    expect(Array.from(select.options).map((o) => o.selected)).toEqual([true, false]);
    expect(getInputValue(select, mixed, [])).toEqual([1]);
  });

  it('falls back to string matching for options of a custom multi-select', () => {
    const select = multiSelect(['1', '2', '3'], []);
    setInputValue(select, [1, 3]);
    expect(selectedValues(select)).toEqual(['1', '3']);
  });

  it('selects only the blank sentinel for null on a nullable multi-select', () => {
    const nullable: ColumnConfig = { ...column, nullable: true };
    const select = builtInSelect(nullable, ['a']);
    setInputValue(select, null, nullable);
    expect(selectedValues(select)).toEqual(['__tbw_null__']);
    expect(getInputValue(select, nullable, ['a'])).toBeNull();
  });

  it('selects the blank sentinel for null on a nullable single select', () => {
    const single: ColumnConfig = { ...column, multi: false, nullable: true };
    const select = builtInSelect(single, 'a');
    setInputValue(select, null, single);
    expect(select.value).toBe('__tbw_null__');
    expect(getInputValue(select, single, 'a')).toBeNull();
    setInputValue(select, 'b', single);
    expect(select.value).toBe('b');
  });

  // A custom select on a non-nullable column may carry a real '__tbw_null__' option — the
  // writer must treat it as an ordinary value, exactly like the readers do.
  it('round-trips a real sentinel-valued option on a non-nullable custom multi-select', () => {
    const select = multiSelect(['__tbw_null__', 'a'], ['a']);
    setInputValue(select, ['__tbw_null__'], column);
    expect(selectedValues(select)).toEqual(['__tbw_null__']);
    expect(getInputValue(select, column, ['a'])).toEqual(['__tbw_null__']);
  });

  it('does not select a real sentinel-valued option for null on a non-nullable custom single select', () => {
    const single: ColumnConfig = { ...column, multi: false };
    const select = document.createElement('select');
    select.innerHTML = '<option value="__tbw_null__">Literal</option><option value="a" selected>A</option>';
    setInputValue(select, null, single);
    expect(select.value).not.toBe('__tbw_null__');
    expect(getInputValue(select, single, null)).toBe('');
  });

  it('writes Date objects and ISO strings into a date input', () => {
    const input = document.createElement('input');
    input.type = 'date';
    setInputValue(input, new Date(2026, 9, 23));
    expect(input.value).toBe('2026-10-23');
    setInputValue(input, '2026-01-02T10:00:00Z');
    expect(input.value).toBe('2026-01-02');
  });

  it('toggles checkboxes and stringifies plain inputs', () => {
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    setInputValue(checkbox, 1);
    expect(checkbox.checked).toBe(true);

    const text = document.createElement('input');
    setInputValue(text, 42);
    expect(text.value).toBe('42');
    setInputValue(text, null);
    expect(text.value).toBe('');
  });
});

describe('isSameEditorValue', () => {
  it('compares arrays as sets', () => {
    expect(isSameEditorValue(['b', 'a'], ['a', 'b'])).toBe(true);
    expect(isSameEditorValue(['a', 'b'], ['a'])).toBe(false);
    expect(isSameEditorValue(['a', 'b'], ['a', 'c'])).toBe(false);
    expect(isSameEditorValue([1], ['1'])).toBe(false);
  });

  it('ignores duplicate members when comparing sets', () => {
    expect(isSameEditorValue(['a', 'b'], ['a', 'a'])).toBe(false);
    expect(isSameEditorValue(['a', 'a', 'b'], ['a', 'b'])).toBe(true);
  });

  it('uses strict equality for non-arrays', () => {
    expect(isSameEditorValue('a', 'a')).toBe(true);
    expect(isSameEditorValue(null, null)).toBe(true);
    expect(isSameEditorValue(['a'], 'a')).toBe(false);
    expect(isSameEditorValue(1, '1')).toBe(false);
  });
});
