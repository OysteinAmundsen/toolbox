import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GridElement } from '../../../public';
import type { ColumnConfig } from '../../core/types';
import { buildClipboardHtml, parseClipboardHtmlPayload } from './clipboard-payload';
import { ClipboardPlugin } from './clipboard-plugin';
import { copyToClipboard } from './copy';
import { parseClipboardText, readFromClipboard } from './paste';
import type { ClipboardConfig, CopyOptions, PasteDetail } from './types';
import { defaultPasteHandler } from './types';

/** Minimal grid stand-in for exercising `ClipboardPlugin` without a rendered grid. */
function createGridMockForPlugin(rows: Record<string, unknown>[] = [], columns: ColumnConfig[] = []) {
  return {
    rows,
    sourceRows: rows,
    columns,
    _columns: columns,
    _visibleColumns: columns,
    _focusRow: 0,
    _focusCol: 0,
    gridConfig: {},
    effectiveConfig: {},
    getPlugin: () => undefined,
    query: () => [],
    queryPlugins: () => [],
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn((_event: Event) => true),
    requestRender: vi.fn(),
    children: [document.createElement('div')],
    querySelectorAll: () => [],
    querySelector: () => null,
    clientWidth: 800,
    classList: { add: vi.fn(), remove: vi.fn() },
  };
}

class FakeClipboardItem {
  constructor(readonly items: Record<string, Blob>) {}
}

function stubClipboardItemClipboard() {
  const write = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    value: { write, writeText: vi.fn().mockResolvedValue(undefined) },
    writable: true,
    configurable: true,
  });
  vi.stubGlobal('ClipboardItem', FakeClipboardItem);
  return write;
}

/** The `text/plain` the plugin would copy for `rows` × `columns` — the live copy path. */
function copyText(
  rows: Record<string, unknown>[],
  columns: ColumnConfig[],
  config: ClipboardConfig = {},
  options?: CopyOptions,
): string {
  const plugin = new ClipboardPlugin(config);
  plugin.attach(createGridMockForPlugin(rows, columns) as any);
  return plugin.getSelectionAsText(options);
}

describe('clipboard', () => {
  describe('copy text formatting (getSelectionAsText)', () => {
    const column: ColumnConfig[] = [{ field: 'v', header: 'V' }];

    it('renders null / undefined as empty', () => {
      expect(copyText([{ v: null }, { v: undefined }], column)).toBe('\n');
    });

    it('formats Date as ISO string', () => {
      expect(copyText([{ v: new Date('2024-01-15T10:30:00.000Z') }], column)).toBe('2024-01-15T10:30:00.000Z');
    });

    it('formats objects and arrays as JSON', () => {
      expect(copyText([{ v: { name: 'test', value: 123 } }, { v: [1, 2, 3] }], column)).toBe(
        '{"name":"test","value":123}\n[1,2,3]',
      );
    });

    it('stringifies numbers and booleans', () => {
      expect(copyText([{ v: 42 }, { v: true }, { v: false }], column)).toBe('42\ntrue\nfalse');
    });

    it('quotes strings containing the delimiter, a newline or a double quote', () => {
      expect(copyText([{ v: 'hello\tworld' }, { v: 'hello\nworld' }, { v: 'say "hello"' }], column)).toBe(
        '"hello\tworld"\n"hello\nworld"\n"say ""hello"""',
      );
    });

    it('quotes every string when quoteStrings is true, but never numbers', () => {
      expect(copyText([{ v: 'simple' }, { v: 7 }], column, { quoteStrings: true })).toBe('"simple"\n7');
    });

    it('neutralizes formula-triggering STRING values by default (CWE-1236)', () => {
      const rows = [{ v: '=1+1' }, { v: '+47 123' }, { v: '-x' }, { v: '@me' }];
      expect(copyText(rows, column)).toBe("'=1+1\n'+47 123\n'-x\n'@me");
    });

    it('never formula-escapes a non-string value, even when its display text starts with "-"', () => {
      const formatted: ColumnConfig[] = [{ field: 'v', header: 'V', format: (n) => `-${n}` }];
      expect(copyText([{ v: -5 }, { v: 3 }], column)).toBe('-5\n3');
      expect(copyText([{ v: 5 }], formatted)).toBe('-5');
    });

    it('escapeFormulas: false copies the string verbatim', () => {
      expect(copyText([{ v: '=1+1' }], column, { escapeFormulas: false })).toBe('=1+1');
    });

    it('uses custom processCell verbatim (no quoting or escaping) and passes field + row', () => {
      const rows = [{ v: '=raw', name: 'Alice' }];
      const config: ClipboardConfig = {
        processCell: (value, field, row) => `[${field}:${value}:${(row as { name: string }).name}]`,
      };
      expect(copyText(rows, column, config)).toBe('[v:=raw:Alice]');
    });

    it('a per-call processCell overrides the configured one', () => {
      const config: ClipboardConfig = { processCell: () => 'config' };
      expect(copyText([{ v: 1 }], column, config, { processCell: () => 'call' })).toBe('call');
    });
  });

  describe('copy text layout (getSelectionAsText)', () => {
    const columns: ColumnConfig[] = [
      { field: 'id', header: 'ID' },
      { field: 'name', header: 'Name' },
      { field: 'email', header: 'Email' },
    ];

    const rows = [
      { id: 1, name: 'Alice', email: 'alice@example.com' },
      { id: 2, name: 'Bob', email: 'bob@example.com' },
      { id: 3, name: 'Charlie', email: 'charlie@example.com' },
    ];

    it('builds text from the requested rows', () => {
      expect(copyText(rows, columns, {}, { rowIndices: [0, 2] })).toBe(
        '1\tAlice\talice@example.com\n3\tCharlie\tcharlie@example.com',
      );
    });

    it('includes headers when configured', () => {
      expect(copyText(rows, columns, { includeHeaders: true }, { rowIndices: [1] })).toBe(
        'ID\tName\tEmail\n2\tBob\tbob@example.com',
      );
    });

    it('uses a custom delimiter', () => {
      expect(copyText(rows, columns, { delimiter: ',' }, { rowIndices: [0] })).toBe('1,Alice,alice@example.com');
    });

    it('uses a custom newline', () => {
      expect(copyText(rows, columns, { newline: '\r\n' }, { rowIndices: [0, 1] })).toBe(
        '1\tAlice\talice@example.com\r\n2\tBob\tbob@example.com',
      );
    });

    it('sorts unordered row indices', () => {
      expect(copyText(rows, columns, {}, { rowIndices: [2, 0] })).toBe(
        '1\tAlice\talice@example.com\n3\tCharlie\tcharlie@example.com',
      );
    });

    it('filters out hidden columns', () => {
      const withHidden: ColumnConfig[] = [
        { field: 'id', header: 'ID' },
        { field: 'name', header: 'Name', hidden: true },
        { field: 'email', header: 'Email' },
      ];
      expect(copyText(rows, withHidden, {}, { rowIndices: [0] })).toBe('1\talice@example.com');
    });

    it('filters out internal (__-prefixed) columns', () => {
      const withInternal: ColumnConfig[] = [
        { field: '__selection', header: '' },
        { field: 'id', header: 'ID' },
        { field: 'name', header: 'Name' },
      ];
      const tagged = rows.map((r) => ({ ...r, __selection: true }));
      expect(copyText(tagged, withInternal, {}, { rowIndices: [0] })).toBe('1\tAlice');
    });

    it('returns an empty string when there is nothing to copy', () => {
      expect(copyText([], columns)).toBe('');
      expect(copyText(rows, [])).toBe('');
      expect(copyText(rows, columns, { includeHeaders: true }, { rowIndices: [99] })).toBe('');
    });

    it('skips out-of-range row indices', () => {
      expect(copyText(rows, columns, {}, { rowIndices: [0, 99, 1] })).toBe(
        '1\tAlice\talice@example.com\n2\tBob\tbob@example.com',
      );
    });

    it('quotes a header containing the delimiter and never formula-escapes headers', () => {
      const special: ColumnConfig[] = [
        { field: 'id', header: 'ID,Value' },
        { field: 'name', header: '=Name' },
      ];
      expect(copyText(rows, special, { delimiter: ',', includeHeaders: true }, { rowIndices: [0] })).toBe(
        '"ID,Value",=Name\n1,Alice',
      );
    });

    it('renders missing fields as empty cells', () => {
      const ab: ColumnConfig[] = [
        { field: 'a', header: 'A' },
        { field: 'b', header: 'B' },
      ];
      expect(copyText([{ a: 1 }, { b: 2 }], ab)).toBe('1\t\n\t2');
    });

    it('round-trips special characters through parseClipboardText', () => {
      const config: ClipboardConfig = { delimiter: '\t', newline: '\n' };
      const rows = [{ text: 'hello\tworld' }, { text: 'line1\nline2' }, { text: 'say "hi"' }];
      const copied = copyText(rows, [{ field: 'text', header: 'Text' }], config);
      expect(parseClipboardText(copied, config)).toEqual([['hello\tworld'], ['line1\nline2'], ['say "hi"']]);
    });
  });

  describe('parseClipboardText', () => {
    const defaultConfig: ClipboardConfig = {
      delimiter: '\t',
      newline: '\n',
    };

    it('should parse simple tab-separated text', () => {
      const text = '1\tAlice\talice@example.com\n2\tBob\tbob@example.com';
      const result = parseClipboardText(text, defaultConfig);

      expect(result).toEqual([
        ['1', 'Alice', 'alice@example.com'],
        ['2', 'Bob', 'bob@example.com'],
      ]);
    });

    it('should parse comma-separated text with custom delimiter', () => {
      const text = '1,Alice,alice@example.com\n2,Bob,bob@example.com';
      const result = parseClipboardText(text, { ...defaultConfig, delimiter: ',' });

      expect(result).toEqual([
        ['1', 'Alice', 'alice@example.com'],
        ['2', 'Bob', 'bob@example.com'],
      ]);
    });

    it('should handle quoted values', () => {
      const text = '"hello, world"\ttest';
      const result = parseClipboardText(text, defaultConfig);

      expect(result).toEqual([['hello, world', 'test']]);
    });

    it('should handle escaped quotes in quoted values', () => {
      const text = '"say ""hello"""\tnormal';
      const result = parseClipboardText(text, defaultConfig);

      expect(result).toEqual([['say "hello"', 'normal']]);
    });

    it('should handle newlines in quoted values', () => {
      const text = '"line1\nline2"\tnormal';
      const result = parseClipboardText(text, defaultConfig);

      // The newline in quotes is preserved as part of the value
      expect(result).toEqual([['line1\nline2', 'normal']]);
    });

    it('should filter out empty lines', () => {
      const text = '1\tAlice\n\n2\tBob\n';
      const result = parseClipboardText(text, defaultConfig);

      expect(result).toEqual([
        ['1', 'Alice'],
        ['2', 'Bob'],
      ]);
    });

    it('should handle Windows CRLF line endings', () => {
      const text = '1\tAlice\r\n2\tBob\r\n';
      const result = parseClipboardText(text, defaultConfig);

      expect(result).toEqual([
        ['1', 'Alice'],
        ['2', 'Bob'],
      ]);
    });

    it('should preserve quotes inside unquoted values', () => {
      const text = '5" pipe\t10\n6" pipe\t20';

      expect(parseClipboardText(text, defaultConfig)).toEqual([
        ['5" pipe', '10'],
        ['6" pipe', '20'],
      ]);
    });

    it('should parse normalized line endings when CRLF is configured', () => {
      const text = 'a\tb\r\nc\td\r\n';

      expect(parseClipboardText(text, { ...defaultConfig, newline: '\r\n' })).toEqual([
        ['a', 'b'],
        ['c', 'd'],
      ]);
    });

    it('should handle old Mac CR line endings', () => {
      const text = '1\tAlice\r2\tBob';
      const result = parseClipboardText(text, defaultConfig);

      expect(result).toEqual([
        ['1', 'Alice'],
        ['2', 'Bob'],
      ]);
    });

    it('should handle single cell', () => {
      const text = 'hello';
      const result = parseClipboardText(text, defaultConfig);

      expect(result).toEqual([['hello']]);
    });

    it('should handle empty cells', () => {
      const text = 'a\t\tb\n\tc\t';
      const result = parseClipboardText(text, defaultConfig);

      expect(result).toEqual([
        ['a', '', 'b'],
        ['', 'c', ''],
      ]);
    });

    it('should return empty array for whitespace-only input', () => {
      const text = '   \n   \n   ';
      const result = parseClipboardText(text, defaultConfig);

      expect(result).toEqual([]);
    });

    it('should handle complex quoted scenarios', () => {
      const text = 'a\t"b\tc"\t"d""e"\t"f\ng"';
      const result = parseClipboardText(text, defaultConfig);

      expect(result).toEqual([['a', 'b\tc', 'd"e', 'f\ng']]);
    });
  });

  describe('clipboard HTML payload (cross-window round-trip)', () => {
    it('round-trips a structured payload through buildClipboardHtml → parseClipboardHtmlPayload', () => {
      const payload = {
        v: 1 as const,
        fields: ['owners', 'note'],
        rows: [
          [[{ id: '1', name: 'Å' }], 'unicode: café'],
          [null, 42],
        ],
      };
      const html = buildClipboardHtml(
        ['Owners', 'Note'],
        [
          ['Å', 'café'],
          ['', '42'],
        ],
        payload,
      );

      // Carries a real table (external targets get a table) + the marker attr.
      expect(html).toContain('<table');
      expect(html).toContain('data-tbw-clip="');
      expect(html).toContain('<td>café</td>');

      const parsed = parseClipboardHtmlPayload(html);
      expect(parsed).toEqual(payload);
    });

    it('returns null for external HTML with no payload marker', () => {
      expect(parseClipboardHtmlPayload('<table><tr><td>hi</td></tr></table>')).toBeNull();
      expect(parseClipboardHtmlPayload('')).toBeNull();
      expect(parseClipboardHtmlPayload(undefined)).toBeNull();
    });

    it('returns null for a corrupt payload attribute (never throws)', () => {
      expect(parseClipboardHtmlPayload('<table data-tbw-clip="!!!not-base64!!!"></table>')).toBeNull();
    });
  });

  describe('defaultPasteHandler', () => {
    // Mock grid with the minimal surface defaultPasteHandler touches. Typed via
    // `satisfies Partial<GridElement>` so member shapes stay checked (unlike an
    // `as unknown as` cast), then widened to GridElement for the call.
    const createMockGrid = (rows: Record<string, unknown>[], columns: ColumnConfig[]): GridElement => {
      let sourceRows = [...rows];
      const mock = ({
        rows: [...rows],
        requestRender: vi.fn(),
        updateRows: vi.fn(),
        effectiveConfig: { columns },
        // Simulate the editing plugin responding to the `getCellEditableResolver`
        // query: it returns a predicate that resolves per-cell editability from
        // the column's `editable` value (`true` / `false` / `(row) => boolean`).
        query: <U>(type: string): U[] => {
          if (type === 'getCellEditableResolver') {
            const resolver = (field: string, row: unknown): boolean => {
              const col = columns.find((c) => c.field === field);
              if (!col) return false;
              const editable = col.editable as boolean | ((row: unknown) => boolean) | undefined;
              if (typeof editable === 'function') return editable(row);
              return editable === true;
            };
            return [resolver] as U[];
          }
          return [];
        },
      }) satisfies Partial<GridElement> as GridElement;
      Object.defineProperty(mock, 'sourceRows', {
        get: () => sourceRows,
        set: (value: Record<string, unknown>[]) => {
          sourceRows = value;
          mock.rows = value;
        },
      });
      return mock;
    };

    const columns: ColumnConfig[] = [
      { field: 'col1', header: 'Column 1', editable: true },
      { field: 'col2', header: 'Column 2', editable: true },
      { field: 'col3', header: 'Column 3', editable: true },
    ];

    const createFilteredMockGrid = (
      visibleRows: Record<string, unknown>[],
      sourceRows: Record<string, unknown>[],
      serverSideActive = false,
      effectiveColumns: ColumnConfig[] = columns,
    ): GridElement =>
      ({
        rows: visibleRows,
        sourceRows,
        requestRender: vi.fn(),
        updateRows: vi.fn(),
        effectiveConfig: { columns: effectiveColumns },
        getRowId: (row: Record<string, unknown>): string => {
          if (row.id == null) throw new Error('Missing row id');
          return String(row.id);
        },
        query: <U>(type: string): U[] => {
          if (type === 'getCellEditableResolver') {
            return [(_field: string, _row: unknown) => true] as U[];
          }
          if (type === 'datasource:is-active') {
            return [serverSideActive] as U[];
          }
          return [];
        },
      }) satisfies Partial<GridElement> as GridElement;

    it('preserves filtered-out source rows when pasting an id-less direct write', () => {
      const filteredOut = { col1: 'HIDDEN', col2: 'KEEP', col3: 'ME' };
      const visible = { col1: 'VISIBLE', col2: 'OLD', col3: 'ME' };
      const sourceRows = [filteredOut, visible];
      const grid = createFilteredMockGrid([visible], sourceRows);

      const detail: PasteDetail = {
        rows: [['PASTED']],
        text: 'PASTED',
        target: { row: 0, col: 0, field: 'col1', bounds: null },
        fields: ['col1'],
      };

      defaultPasteHandler(detail, grid);

      expect(grid.sourceRows).toEqual([filteredOut, { col1: 'PASTED', col2: 'OLD', col3: 'ME' }]);
      expect(grid.rows).toEqual([{ col1: 'PASTED', col2: 'OLD', col3: 'ME' }]);
    });

    it('appends pasted rows to source rows instead of replacing filtered source rows', () => {
      const hidden = { col1: 'HIDDEN', col2: 'KEEP', col3: 'ME' };
      const visible = { col1: 'VISIBLE', col2: 'OLD', col3: 'ME' };
      const sourceRows = [hidden, visible];
      const grid = createFilteredMockGrid([visible], sourceRows);

      const detail: PasteDetail = {
        rows: [['VISIBLE-EDIT'], ['NEW-1'], ['NEW-2']],
        text: 'VISIBLE-EDIT\nNEW-1\nNEW-2',
        target: { row: 0, col: 0, field: 'col1', bounds: null },
        fields: ['col1'],
      };

      defaultPasteHandler(detail, grid);

      expect(grid.sourceRows).toHaveLength(4);
      expect(grid.sourceRows[0]).toBe(hidden);
      expect(grid.sourceRows[1].col1).toBe('VISIBLE-EDIT');
      expect(grid.sourceRows[2].col1).toBe('NEW-1');
      expect(grid.sourceRows[3].col1).toBe('NEW-2');
    });

    it('does not grow server-side source data when sourceRows is empty', () => {
      const loaded = { col1: 'LOADED', col2: 'OLD', col3: 'ME' };
      const grid = createFilteredMockGrid([loaded], [], true);

      const detail: PasteDetail = {
        rows: [['EDITED'], ['PASTED']],
        text: 'EDITED\nPASTED',
        target: { row: 0, col: 0, field: 'col1', bounds: null },
        fields: ['col1'],
      };

      defaultPasteHandler(detail, grid);

      expect(grid.sourceRows).toEqual([]);
      expect(grid.rows).toEqual([{ col1: 'EDITED', col2: 'OLD', col3: 'ME' }]);
    });

    it('writes directly to appended id-backed rows instead of routing empty IDs through updateRows', () => {
      const sourceRows = [{ id: 1, col1: 'EXISTING' }];
      const idColumns: ColumnConfig[] = [
        { field: 'id', header: 'ID', editable: true },
        { field: 'col1', header: 'Column 1', editable: true },
        { field: 'col2', header: 'Column 2', editable: true },
        { field: 'col3', header: 'Column 3', editable: true },
      ];
      const grid = createFilteredMockGrid(sourceRows, sourceRows, false, idColumns);

      const detail: PasteDetail = {
        rows: [['EDITED'], ['APPENDED']],
        text: 'EDITED\nAPPENDED',
        target: { row: 0, col: 0, field: 'col1', bounds: null },
        fields: ['col1'],
      };

      const updateRows = vi.spyOn(grid, 'updateRows');
      defaultPasteHandler(detail, grid);

      expect(updateRows).toHaveBeenCalledWith(
        [{ id: '1', changes: { col1: 'EDITED' } }],
        'paste',
      );
      expect(grid.sourceRows).toHaveLength(2);
      expect(grid.sourceRows[1].id).toBe('');
      expect(grid.sourceRows[1].col1).toBe('APPENDED');
    });

    it('should apply paste data starting at target cell', () => {
      const rows = [
        { col1: 'A1', col2: 'B1', col3: 'C1' },
        { col1: 'A2', col2: 'B2', col3: 'C2' },
      ];
      const grid = createMockGrid(rows, columns);

      const detail: PasteDetail = {
        rows: [['X', 'Y']],
        text: 'X\tY',
        target: { row: 0, col: 1, field: 'col2', bounds: null },
        fields: ['col2', 'col3'],
      };

      defaultPasteHandler(detail, grid);

      expect(grid.rows[0]).toEqual({ col1: 'A1', col2: 'X', col3: 'Y' });
      expect(grid.rows[1]).toEqual({ col1: 'A2', col2: 'B2', col3: 'C2' });
    });

    it('should handle multi-row paste', () => {
      const rows = [
        { col1: 'A1', col2: 'B1', col3: 'C1' },
        { col1: 'A2', col2: 'B2', col3: 'C2' },
        { col1: 'A3', col2: 'B3', col3: 'C3' },
      ];
      const grid = createMockGrid(rows, columns);

      const detail: PasteDetail = {
        rows: [
          ['X1', 'Y1'],
          ['X2', 'Y2'],
        ],
        text: 'X1\tY1\nX2\tY2',
        target: { row: 1, col: 0, field: 'col1', bounds: null },
        fields: ['col1', 'col2'],
      };

      defaultPasteHandler(detail, grid);

      expect(grid.rows[0]).toEqual({ col1: 'A1', col2: 'B1', col3: 'C1' });
      expect(grid.rows[1]).toEqual({ col1: 'X1', col2: 'Y1', col3: 'C2' });
      expect(grid.rows[2]).toEqual({ col1: 'X2', col2: 'Y2', col3: 'C3' });
    });

    it('applies raw structured values from rawRows (same-grid object round-trip)', () => {
      const owners = [{ id: '1', name: 'A' }];
      const rows = [
        { col1: 'A1', col2: 'B1', col3: 'C1' },
        { col1: 'A2', col2: 'B2', col3: 'C2' },
      ];
      const grid = createMockGrid(rows, columns);

      const detail: PasteDetail = {
        rows: [['A']], // lossy text (what an external target would see)
        rawRows: [[owners]], // raw object payload (same-grid round-trip)
        text: 'A',
        target: { row: 1, col: 0, field: 'col1', bounds: null },
        fields: ['col1'],
      };

      defaultPasteHandler(detail, grid);

      // The raw object landed (not the text), and it's a distinct clone.
      expect(grid.rows[1].col1).toEqual(owners);
      expect(grid.rows[1].col1).not.toBe(owners);
    });

    it('clones structured values per target so tiled pastes never share a reference', () => {
      const owners = [{ id: '1', name: 'A' }];
      const rows = [{ col1: 'r0' }, { col1: 'r1' }, { col1: 'r2' }];
      const grid = createMockGrid(rows, [{ field: 'col1', header: 'C1', editable: true }]);

      const detail: PasteDetail = {
        rows: [['A']],
        rawRows: [[owners]],
        text: 'A',
        target: { row: 0, col: 0, field: 'col1', bounds: { endRow: 2, endCol: 0 } },
        fields: ['col1'],
        fillSelection: true,
      };

      defaultPasteHandler(detail, grid);

      const a = grid.rows[0].col1 as { name: string }[];
      const b = grid.rows[1].col1 as { name: string }[];
      expect(a).toEqual(owners);
      expect(b).toEqual(owners);
      expect(a).not.toBe(b); // distinct clones
      // Mutating one target must not affect another.
      a[0].name = 'MUTATED';
      expect((grid.rows[1].col1 as { name: string }[])[0].name).toBe('A');
    });

    it('should add new rows when pasting beyond current data (no bounds)', () => {
      const rows = [{ col1: 'A1', col2: 'B1', col3: 'C1' }];
      const grid = createMockGrid(rows, columns);

      const detail: PasteDetail = {
        rows: [
          ['X1', 'Y1'],
          ['X2', 'Y2'],
          ['X3', 'Y3'],
        ],
        text: 'X1\tY1\nX2\tY2\nX3\tY3',
        target: { row: 0, col: 0, field: 'col1', bounds: null },
        fields: ['col1', 'col2'],
      };

      defaultPasteHandler(detail, grid);

      expect(grid.rows).toHaveLength(3);
      expect(grid.rows[0]).toEqual({ col1: 'X1', col2: 'Y1', col3: 'C1' });
      expect(grid.rows[1]).toEqual({ col1: 'X2', col2: 'Y2', col3: '' });
      expect(grid.rows[2]).toEqual({ col1: 'X3', col2: 'Y3', col3: '' });
    });

    it('should clip paste to selection bounds (row constraint)', () => {
      // User's example: clipboard has 2 rows, selection is 2 rows, should paste both
      const rows = [
        { col1: 'A1', col2: 'A2', col3: 'A3' },
        { col1: 'B1', col2: 'B2', col3: 'B3' },
      ];
      const grid = createMockGrid(rows, columns);

      // Clipboard: X1 X2 X3 / Y1 Y2 Y3
      // Selection: from (0,1) to (1,2) -> A2:B3
      // Result: A1 X1 X2 / B1 Y1 Y2
      const detail: PasteDetail = {
        rows: [
          ['X1', 'X2', 'X3'],
          ['Y1', 'Y2', 'Y3'],
        ],
        text: 'X1\tX2\tX3\nY1\tY2\tY3',
        target: { row: 0, col: 1, field: 'col2', bounds: { endRow: 1, endCol: 2 } },
        fields: ['col2', 'col3'], // Only 2 fields because bounds.endCol = 2
      };

      defaultPasteHandler(detail, grid);

      // X3 and Y3 should be clipped (only col2 and col3 in selection)
      expect(grid.rows[0]).toEqual({ col1: 'A1', col2: 'X1', col3: 'X2' });
      expect(grid.rows[1]).toEqual({ col1: 'B1', col2: 'Y1', col3: 'Y2' });
    });

    it('should not add rows when bounds are set', () => {
      const rows = [
        { col1: 'A1', col2: 'B1', col3: 'C1' },
        { col1: 'A2', col2: 'B2', col3: 'C2' },
      ];
      const grid = createMockGrid(rows, columns);

      // Try to paste 4 rows into a 2-row selection
      const detail: PasteDetail = {
        rows: [['X1'], ['X2'], ['X3'], ['X4']],
        text: 'X1\nX2\nX3\nX4',
        target: { row: 0, col: 0, field: 'col1', bounds: { endRow: 1, endCol: 0 } },
        fields: ['col1'],
      };

      defaultPasteHandler(detail, grid);

      // Only first 2 rows should be updated
      expect(grid.rows).toHaveLength(2);
      expect(grid.rows[0]).toEqual({ col1: 'X1', col2: 'B1', col3: 'C1' });
      expect(grid.rows[1]).toEqual({ col1: 'X2', col2: 'B2', col3: 'C2' });
    });

    it('should fill a single-cell source across the whole selection when fillSelection is set', () => {
      const rows = [
        { col1: 'A1', col2: 'B1', col3: 'C1' },
        { col1: 'A2', col2: 'B2', col3: 'C2' },
      ];
      const grid = createMockGrid(rows, columns);

      // 1 copied cell, selection 2 rows × 2 cols (col1:col2)
      const detail: PasteDetail = {
        rows: [['X']],
        text: 'X',
        target: { row: 0, col: 0, field: 'col1', bounds: { endRow: 1, endCol: 1 } },
        fields: ['col1', 'col2'],
        fillSelection: true,
      };

      defaultPasteHandler(detail, grid);

      expect(grid.rows[0]).toEqual({ col1: 'X', col2: 'X', col3: 'C1' });
      expect(grid.rows[1]).toEqual({ col1: 'X', col2: 'X', col3: 'C2' });
    });

    it('should tile a 1×2 source across a wider selection (val1,val2,val1,val2)', () => {
      const cols4: ColumnConfig[] = [
        { field: 'col1', header: 'Column 1', editable: true },
        { field: 'col2', header: 'Column 2', editable: true },
        { field: 'col3', header: 'Column 3', editable: true },
        { field: 'col4', header: 'Column 4', editable: true },
      ];
      const rows4 = [{ col1: 'A1', col2: 'B1', col3: 'C1', col4: 'D1' }];
      const grid = createMockGrid(rows4, cols4);

      // 2 copied values, selection is 4 columns wide
      const detail: PasteDetail = {
        rows: [['v1', 'v2']],
        text: 'v1\tv2',
        target: { row: 0, col: 0, field: 'col1', bounds: { endRow: 0, endCol: 3 } },
        fields: ['col1', 'col2', 'col3', 'col4'],
        fillSelection: true,
      };

      defaultPasteHandler(detail, grid);

      expect(grid.rows[0]).toEqual({ col1: 'v1', col2: 'v2', col3: 'v1', col4: 'v2' });
    });

    it('should tile a 2×2 block across a 4×4 selection', () => {
      const rows = [
        { col1: '', col2: '', col3: '', col4: '' },
        { col1: '', col2: '', col3: '', col4: '' },
        { col1: '', col2: '', col3: '', col4: '' },
        { col1: '', col2: '', col3: '', col4: '' },
      ];
      const cols4: ColumnConfig[] = [
        { field: 'col1', header: 'Column 1', editable: true },
        { field: 'col2', header: 'Column 2', editable: true },
        { field: 'col3', header: 'Column 3', editable: true },
        { field: 'col4', header: 'Column 4', editable: true },
      ];
      const grid = createMockGrid(rows, cols4);

      const detail: PasteDetail = {
        rows: [
          ['a', 'b'],
          ['c', 'd'],
        ],
        text: 'a\tb\nc\td',
        target: { row: 0, col: 0, field: 'col1', bounds: { endRow: 3, endCol: 3 } },
        fields: ['col1', 'col2', 'col3', 'col4'],
        fillSelection: true,
      };

      defaultPasteHandler(detail, grid);

      expect(grid.rows[0]).toEqual({ col1: 'a', col2: 'b', col3: 'a', col4: 'b' });
      expect(grid.rows[1]).toEqual({ col1: 'c', col2: 'd', col3: 'c', col4: 'd' });
      expect(grid.rows[2]).toEqual({ col1: 'a', col2: 'b', col3: 'a', col4: 'b' });
      expect(grid.rows[3]).toEqual({ col1: 'c', col2: 'd', col3: 'c', col4: 'd' });
    });

    it('should not tile when fillSelection is unset (default behavior preserved)', () => {
      const rows = [
        { col1: 'A1', col2: 'B1', col3: 'C1' },
        { col1: 'A2', col2: 'B2', col3: 'C2' },
      ];
      const grid = createMockGrid(rows, columns);

      const detail: PasteDetail = {
        rows: [['X']],
        text: 'X',
        target: { row: 0, col: 0, field: 'col1', bounds: { endRow: 1, endCol: 1 } },
        fields: ['col1'],
      };

      defaultPasteHandler(detail, grid);

      // Only the single source cell is written; no tiling
      expect(grid.rows[0]).toEqual({ col1: 'X', col2: 'B1', col3: 'C1' });
      expect(grid.rows[1]).toEqual({ col1: 'A2', col2: 'B2', col3: 'C2' });
    });

    it('should skip non-editable columns when filling', () => {
      const rows = [{ col1: 'A1', col2: 'B1', col3: 'C1' }];
      const mixedCols: ColumnConfig[] = [
        { field: 'col1', header: 'Column 1', editable: true },
        { field: 'col2', header: 'Column 2', editable: false },
        { field: 'col3', header: 'Column 3', editable: true },
      ];
      const grid = createMockGrid(rows, mixedCols);

      const detail: PasteDetail = {
        rows: [['X']],
        text: 'X',
        target: { row: 0, col: 0, field: 'col1', bounds: { endRow: 0, endCol: 2 } },
        fields: ['col1', 'col2', 'col3'],
        fillSelection: true,
      };

      defaultPasteHandler(detail, grid);

      // col2 is not editable → left untouched
      expect(grid.rows[0]).toEqual({ col1: 'X', col2: 'B1', col3: 'X' });
    });

    it('should honor row-conditional editable during paste', () => {
      // col2 is editable only for rows where col1 === 'yes'. Editability is
      // resolved against the pre-paste row state.
      const conditionalCols: ColumnConfig[] = [
        { field: 'col1', header: 'Column 1', editable: true },
        { field: 'col2', header: 'Column 2', editable: (row) => (row as { col1?: string }).col1 === 'yes' },
      ];
      const rows = [
        { col1: 'yes', col2: 'B1' },
        { col1: 'no', col2: 'B2' },
      ];
      const grid = createMockGrid(rows, conditionalCols);

      const detail: PasteDetail = {
        rows: [
          ['X1', 'Y1'],
          ['X2', 'Y2'],
        ],
        text: 'X1\tY1\nX2\tY2',
        target: { row: 0, col: 0, field: 'col1', bounds: null },
        fields: ['col1', 'col2'],
      };

      defaultPasteHandler(detail, grid);

      // Row 0 (col1 was 'yes'): col2 editable → both pasted
      expect(grid.rows[0]).toEqual({ col1: 'X1', col2: 'Y1' });
      // Row 1 (col1 was 'no'): col2 not editable → keeps original value
      expect(grid.rows[1]).toEqual({ col1: 'X2', col2: 'B2' });
    });

    it('should do nothing when target is null', () => {
      const rows = [{ col1: 'A1', col2: 'B1', col3: 'C1' }];
      const grid = createMockGrid(rows, columns);

      const detail: PasteDetail = {
        rows: [['X', 'Y']],
        text: 'X\tY',
        target: null,
        fields: [],
      };

      defaultPasteHandler(detail, grid);

      // Should remain unchanged
      expect(grid.rows[0]).toEqual({ col1: 'A1', col2: 'B1', col3: 'C1' });
    });

    it('should handle paste with fewer columns than fields', () => {
      const rows = [{ col1: 'A1', col2: 'B1', col3: 'C1' }];
      const grid = createMockGrid(rows, columns);

      const detail: PasteDetail = {
        rows: [['X']], // Only one value
        text: 'X',
        target: { row: 0, col: 0, field: 'col1', bounds: null },
        fields: ['col1', 'col2'], // But two fields
      };

      defaultPasteHandler(detail, grid);

      // Only first field should be updated
      expect(grid.rows[0]).toEqual({ col1: 'X', col2: 'B1', col3: 'C1' });
    });

    it('should apply paste in place (mutates rows like an edit)', () => {
      const originalRow = { col1: 'A1', col2: 'B1', col3: 'C1' };
      const rows = [originalRow];
      const grid = createMockGrid(rows, columns);

      const detail: PasteDetail = {
        rows: [['X']],
        text: 'X',
        target: { row: 0, col: 0, field: 'col1', bounds: null },
        fields: ['col1'],
      };

      defaultPasteHandler(detail, grid);

      // Paste now routes through the edit pipeline and mutates the row in place
      // (consistent with interactive editing), rather than cloning.
      expect(grid.rows[0]).toEqual({ col1: 'X', col2: 'B1', col3: 'C1' });
      expect(originalRow.col1).toBe('X');
    });

    it('should skip non-editable columns during paste', () => {
      // Columns with mixed editable state: col1=editable, col2=NOT editable, col3=editable
      const mixedColumns: ColumnConfig[] = [
        { field: 'col1', header: 'Column 1', editable: true },
        { field: 'col2', header: 'Column 2', editable: false },
        { field: 'col3', header: 'Column 3', editable: true },
      ];
      const rows = [
        { col1: 'A1', col2: 'B1', col3: 'C1' },
        { col1: 'A2', col2: 'B2', col3: 'C2' },
      ];
      const grid = createMockGrid(rows, mixedColumns);

      // Pasting 3 columns of data across all columns
      const detail: PasteDetail = {
        rows: [
          ['X1', 'X2', 'X3'],
          ['Y1', 'Y2', 'Y3'],
        ],
        text: 'X1\tX2\tX3\nY1\tY2\tY3',
        target: { row: 0, col: 0, field: 'col1', bounds: null },
        fields: ['col1', 'col2', 'col3'],
      };

      defaultPasteHandler(detail, grid);

      // col2 should remain unchanged (not editable)
      expect(grid.rows[0]).toEqual({ col1: 'X1', col2: 'B1', col3: 'X3' });
      expect(grid.rows[1]).toEqual({ col1: 'Y1', col2: 'B2', col3: 'Y3' });
    });

    it('should skip columns without editable property during paste', () => {
      // Columns without editable property should default to not editable
      const noEditableColumns: ColumnConfig[] = [
        { field: 'col1', header: 'Column 1' },
        { field: 'col2', header: 'Column 2' },
      ];
      const rows = [{ col1: 'A1', col2: 'B1' }];
      const grid = createMockGrid(rows, noEditableColumns);

      const detail: PasteDetail = {
        rows: [['X1', 'X2']],
        text: 'X1\tX2',
        target: { row: 0, col: 0, field: 'col1', bounds: null },
        fields: ['col1', 'col2'],
      };

      defaultPasteHandler(detail, grid);

      // Neither column should be updated (no editable: true)
      expect(grid.rows[0]).toEqual({ col1: 'A1', col2: 'B1' });
    });
  });

  // #region copyToClipboard & readFromClipboard

  describe('copyToClipboard', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('should write text using navigator.clipboard API', async () => {
      const writeTextMock = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: writeTextMock },
        writable: true,
        configurable: true,
      });

      const result = await copyToClipboard('hello world');
      expect(result).toBe(true);
      expect(writeTextMock).toHaveBeenCalledWith('hello world');
    });

    it('should return false when clipboard API fails', async () => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
        writable: true,
        configurable: true,
      });
      // Mock execCommand fallback (not available in happy-dom)
      document.execCommand = vi.fn(() => false);

      const result = await copyToClipboard('test');
      expect(result).toBe(false);
    });
  });

  describe('readFromClipboard', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('should read text from navigator.clipboard API', async () => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { readText: vi.fn().mockResolvedValue('clipboard content') },
        writable: true,
        configurable: true,
      });

      const result = await readFromClipboard();
      expect(result).toBe('clipboard content');
    });

    it('should return empty string when clipboard API fails', async () => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { readText: vi.fn().mockRejectedValue(new Error('denied')) },
        writable: true,
        configurable: true,
      });

      const result = await readFromClipboard();
      expect(result).toBe('');
    });
  });

  // #endregion

  // #region ClipboardPlugin class

  describe('ClipboardPlugin class', () => {
    it('should have correct name', () => {
      const plugin = new ClipboardPlugin();
      expect(plugin.name).toBe('clipboard');
    });

    it('should have selection as optional dependency', () => {
      expect(ClipboardPlugin.dependencies).toBeDefined();
      const dep = ClipboardPlugin.dependencies![0];
      expect(dep.name).toBe('selection');
      expect(dep.required).toBe(false);
    });

    it('should attach and detach cleanly', () => {
      const plugin = new ClipboardPlugin();
      const grid = createGridMockForPlugin();
      plugin.attach(grid as any);
      expect(grid.addEventListener).toHaveBeenCalled();

      plugin.detach();
      expect(plugin.getLastCopied()).toBeNull();
    });

    it('should return null from getLastCopied when nothing copied', () => {
      const plugin = new ClipboardPlugin();
      expect(plugin.getLastCopied()).toBeNull();
    });

    it('should return empty string from getSelectionAsText when no data', () => {
      const plugin = new ClipboardPlugin();
      const grid = createGridMockForPlugin([], []);
      plugin.attach(grid as any);

      const text = plugin.getSelectionAsText();
      expect(text).toBe('');
    });

    it('should build text from all rows when no selection', () => {
      const columns: ColumnConfig[] = [
        { field: 'name', header: 'Name' },
        { field: 'age', header: 'Age' },
      ];
      const rows = [
        { name: 'Alice', age: 30 },
        { name: 'Bob', age: 25 },
      ];
      const plugin = new ClipboardPlugin();
      const grid = createGridMockForPlugin(rows, columns);
      plugin.attach(grid as any);

      const text = plugin.getSelectionAsText();
      expect(text).toContain('Alice');
      expect(text).toContain('Bob');
    });

    it('should include headers when configured', () => {
      const columns: ColumnConfig[] = [{ field: 'name', header: 'Name' }];
      const rows = [{ name: 'Alice' }];
      const plugin = new ClipboardPlugin({ includeHeaders: true });
      const grid = createGridMockForPlugin(rows, columns);
      plugin.attach(grid as any);

      const text = plugin.getSelectionAsText();
      expect(text).toContain('Name');
      expect(text).toContain('Alice');
    });

    it('should respect options override for includeHeaders', () => {
      const columns: ColumnConfig[] = [{ field: 'name', header: 'Name' }];
      const rows = [{ name: 'Alice' }];
      const plugin = new ClipboardPlugin({ includeHeaders: false });
      const grid = createGridMockForPlugin(rows, columns);
      plugin.attach(grid as any);

      const text = plugin.getSelectionAsText({ includeHeaders: true });
      expect(text).toContain('Name');
    });

    it('should respect columns option in getSelectionAsText', () => {
      const columns: ColumnConfig[] = [
        { field: 'name', header: 'Name' },
        { field: 'age', header: 'Age' },
        { field: 'email', header: 'Email' },
      ];
      const rows = [{ name: 'Alice', age: 30, email: 'alice@test.com' }];
      const plugin = new ClipboardPlugin();
      const grid = createGridMockForPlugin(rows, columns);
      plugin.attach(grid as any);

      const text = plugin.getSelectionAsText({ columns: ['name', 'email'] });
      expect(text).toContain('Alice');
      expect(text).toContain('alice@test.com');
      expect(text).not.toContain('30');
    });

    it('should copy data and update lastCopied', async () => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: vi.fn().mockResolvedValue(undefined) },
        writable: true,
        configurable: true,
      });

      const columns: ColumnConfig[] = [{ field: 'name', header: 'Name' }];
      const rows = [{ name: 'Alice' }];
      const plugin = new ClipboardPlugin();
      const grid = createGridMockForPlugin(rows, columns);
      plugin.attach(grid as any);

      const text = await plugin.copy();
      expect(text).toContain('Alice');
      expect(plugin.getLastCopied()).not.toBeNull();
      expect(plugin.getLastCopied()?.text).toBe(text);
    });

    it('should emit copy event on successful copy', async () => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: vi.fn().mockResolvedValue(undefined) },
        writable: true,
        configurable: true,
      });

      const columns: ColumnConfig[] = [{ field: 'name', header: 'Name' }];
      const rows = [{ name: 'Alice' }];
      const plugin = new ClipboardPlugin();
      const grid = createGridMockForPlugin(rows, columns);
      plugin.attach(grid as any);

      await plugin.copy();
      expect(grid.dispatchEvent).toHaveBeenCalled();
      const event = grid.dispatchEvent.mock.calls[0][0] as CustomEvent;
      expect(event.type).toBe('copy');
      expect(event.detail.rowCount).toBe(1);
      expect(event.detail.columnCount).toBe(1);
    });

    it('should return empty string from copy when no data', async () => {
      const plugin = new ClipboardPlugin();
      const grid = createGridMockForPlugin([], []);
      plugin.attach(grid as any);

      const text = await plugin.copy();
      expect(text).toBe('');
    });

    // #region Native paste guard — must not swallow paste into editor inputs
    it('should NOT preventDefault when paste targets a form control inside the grid', () => {
      // Regression: when EditingPlugin was active and a cell editor was open,
      // the user's Ctrl+V was eaten by ClipboardPlugin's grid-level paste
      // listener — the input never received the pasted text.
      const plugin = new ClipboardPlugin();
      const grid = createGridMockForPlugin([{ name: 'Alice' }], [{ field: 'name', header: 'Name' }]);
      plugin.attach(grid as any);

      const handler = grid.addEventListener.mock.calls.find((c: unknown[]) => c[0] === 'paste')?.[1] as
        ((e: ClipboardEvent) => void) | undefined;
      expect(handler).toBeDefined();

      const input = document.createElement('input');
      const dt = new DataTransfer();
      dt.setData('text/plain', 'pasted text');
      const event = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
      Object.defineProperty(event, 'target', { value: input });
      const preventSpy = vi.spyOn(event, 'preventDefault');

      handler!(event);

      expect(preventSpy).not.toHaveBeenCalled();
      expect(grid.dispatchEvent).not.toHaveBeenCalled();
    });

    it('should preventDefault and handle paste when target is a non-editable cell', () => {
      const plugin = new ClipboardPlugin();
      const grid = createGridMockForPlugin([{ name: 'Alice' }], [{ field: 'name', header: 'Name' }]);
      plugin.attach(grid as any);

      const handler = grid.addEventListener.mock.calls.find((c: unknown[]) => c[0] === 'paste')?.[1] as
        ((e: ClipboardEvent) => void) | undefined;
      expect(handler).toBeDefined();

      const cell = document.createElement('div');
      cell.className = 'cell';
      const dt = new DataTransfer();
      dt.setData('text/plain', 'pasted text');
      const event = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
      Object.defineProperty(event, 'target', { value: cell });
      const preventSpy = vi.spyOn(event, 'preventDefault');

      handler!(event);

      expect(preventSpy).toHaveBeenCalled();
    });
    // #endregion

    // #region Header row stripping on paste
    const getPasteHandler = (grid: ReturnType<typeof createGridMockForPlugin>) =>
      grid.addEventListener.mock.calls.find((c: unknown[]) => c[0] === 'paste')?.[1] as (e: ClipboardEvent) => void;

    const emittedPasteDetail = (grid: ReturnType<typeof createGridMockForPlugin>): PasteDetail => {
      const event = grid.dispatchEvent.mock.calls
        .map(([dispatchedEvent]) => dispatchedEvent)
        .find((dispatchedEvent): dispatchedEvent is CustomEvent<PasteDetail> =>
          dispatchedEvent instanceof CustomEvent && dispatchedEvent.type === 'paste',
        );
      if (!event) throw new Error('Expected a paste event');
      return event.detail;
    };

    const firePaste = (handler: (e: ClipboardEvent) => void, text: string, html?: string) => {
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      if (html) dt.setData('text/html', html);
      const event = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
      Object.defineProperty(event, 'target', { value: document.createElement('div') });
      handler(event);
    };

    const emittedPasteRows = (grid: ReturnType<typeof createGridMockForPlugin>) => {
      const call = grid.dispatchEvent.mock.calls.find((c: unknown[]) => (c[0] as CustomEvent).type === 'paste');
      return (call![0] as CustomEvent).detail.rows as string[][];
    };

    it('should strip a copied header row on paste when includeHeaders is set', () => {
      const columns: ColumnConfig[] = [
        { field: 'name', header: 'Name' },
        { field: 'email', header: 'Email' },
      ];
      const plugin = new ClipboardPlugin({ includeHeaders: true });
      const grid = createGridMockForPlugin([{ name: 'Alice', email: 'a@x' }], columns);
      plugin.attach(grid as any);

      firePaste(getPasteHandler(grid), 'Name\tEmail\nBob\tb@x');

      // Header row dropped — only the value row remains
      expect(emittedPasteRows(grid)).toEqual([['Bob', 'b@x']]);
    });

    it('should strip the header for a single-cell copy round-trip', () => {
      const columns: ColumnConfig[] = [{ field: 'name', header: 'Name' }];
      const plugin = new ClipboardPlugin({ includeHeaders: true });
      const grid = createGridMockForPlugin([{ name: 'Alice' }], columns);
      plugin.attach(grid as any);

      firePaste(getPasteHandler(grid), 'Name\nBob');

      expect(emittedPasteRows(grid)).toEqual([['Bob']]);
    });

    it('should strip a copied header from a different column (cross-column paste)', () => {
      const columns: ColumnConfig[] = [
        { field: 'name', header: 'Name' },
        { field: 'email', header: 'Email' },
      ];
      const plugin = new ClipboardPlugin({ includeHeaders: true });
      const grid = createGridMockForPlugin([{ name: 'Alice', email: 'a@x' }], columns);
      plugin.attach(grid as any);

      // Copied the "Email" column (header "Email") but pasting at the "Name"
      // column (col 0). The header must still be recognized as one of this
      // grid's labels and stripped, even though it doesn't equal the TARGET
      // column's own label — otherwise the header lands in a data cell.
      firePaste(getPasteHandler(grid), 'Email\nb@x');

      expect(emittedPasteRows(grid)).toEqual([['b@x']]);
    });

    it('should keep the first row when it does not match the headers (external paste)', () => {
      const columns: ColumnConfig[] = [
        { field: 'name', header: 'Name' },
        { field: 'email', header: 'Email' },
      ];
      const plugin = new ClipboardPlugin({ includeHeaders: true });
      const grid = createGridMockForPlugin([{ name: 'Alice', email: 'a@x' }], columns);
      plugin.attach(grid as any);

      firePaste(getPasteHandler(grid), 'Foo\tBar\nBob\tb@x');

      expect(emittedPasteRows(grid)).toEqual([
        ['Foo', 'Bar'],
        ['Bob', 'b@x'],
      ]);
    });

    it('should not strip any row when includeHeaders is off', () => {
      const columns: ColumnConfig[] = [
        { field: 'name', header: 'Name' },
        { field: 'email', header: 'Email' },
      ];
      const plugin = new ClipboardPlugin(); // includeHeaders defaults to false
      const grid = createGridMockForPlugin([{ name: 'Alice', email: 'a@x' }], columns);
      plugin.attach(grid as any);

      firePaste(getPasteHandler(grid), 'Name\tEmail\nBob\tb@x');

      // Even though the first row matches the headers, nothing is stripped
      expect(emittedPasteRows(grid)).toEqual([
        ['Name', 'Email'],
        ['Bob', 'b@x'],
      ]);
    });

    it('should not strip a header-only paste (would leave nothing)', () => {
      const columns: ColumnConfig[] = [{ field: 'name', header: 'Name' }];
      const plugin = new ClipboardPlugin({ includeHeaders: true });
      const grid = createGridMockForPlugin([{ name: 'Alice' }], columns);
      plugin.attach(grid as any);

      firePaste(getPasteHandler(grid), 'Name');

      expect(emittedPasteRows(grid)).toEqual([['Name']]);
    });
    // #endregion

    // #region Paste target resolution
    const emittedPasteTarget = (grid: ReturnType<typeof createGridMockForPlugin>) => {
      const call = grid.dispatchEvent.mock.calls.find((c: unknown[]) => (c[0] as CustomEvent).type === 'paste');
      return (call![0] as CustomEvent).detail.target as { row: number; col: number; field: string } | null;
    };

    it('should target the selection anchor when ranges are empty (keyboard nav in range mode)', () => {
      const columns: ColumnConfig[] = [
        { field: 'month', header: 'Month' },
        { field: 'blDate', header: 'BL Date' },
      ];
      const grid = createGridMockForPlugin(
        [
          { month: 'a', blDate: 'x' },
          { month: 'b', blDate: 'y' },
        ],
        columns,
      );
      // Range mode clears `ranges` on plain arrow nav, leaving the focused cell
      // only as the selection anchor. Paste must target that anchor, not (0,0).
      (grid as { query: unknown }).query = <U>(type: string): U[] =>
        type === 'getSelection'
          ? ([{ mode: 'range', ranges: [], anchor: { row: 1, col: 1 } }] as unknown as U[])
          : ([] as U[]);
      const plugin = new ClipboardPlugin({ includeHeaders: true });
      plugin.attach(grid as any);

      firePaste(getPasteHandler(grid), 'BL Date\nz');

      expect(emittedPasteTarget(grid)).toMatchObject({ row: 1, col: 1, field: 'blDate' });
    });

    it('should default the paste target to (0,0) when there is no selection or anchor', () => {
      const columns: ColumnConfig[] = [
        { field: 'month', header: 'Month' },
        { field: 'blDate', header: 'BL Date' },
      ];
      const grid = createGridMockForPlugin([{ month: 'a', blDate: 'x' }], columns);
      const plugin = new ClipboardPlugin();
      plugin.attach(grid as any);

      firePaste(getPasteHandler(grid), 'z');

      expect(emittedPasteTarget(grid)).toMatchObject({ row: 0, col: 0, field: 'month' });
    });
    // #endregion

    // #region Copy target resolution (empty ranges)
    it('should copy the anchor cell when ranges are empty (keyboard nav in range mode)', () => {
      const columns: ColumnConfig[] = [
        { field: 'month', header: 'Month' },
        { field: 'blDate', header: 'BL Date' },
      ];
      const grid = createGridMockForPlugin(
        [
          { month: 'm0', blDate: 'b0' },
          { month: 'm1', blDate: 'b1' },
        ],
        columns,
      );
      // Range mode clears `ranges` on plain arrow nav, keeping the active cell
      // only as `anchor`; DOM focus is not on a cell. Copy must use the anchor.
      (grid as { query: unknown }).query = <U>(type: string): U[] =>
        type === 'getSelection'
          ? ([{ mode: 'range', ranges: [], anchor: { row: 1, col: 1 } }] as unknown as U[])
          : ([] as U[]);
      const plugin = new ClipboardPlugin();
      plugin.attach(grid as any);
      const copySpy = vi.spyOn(plugin, 'copy').mockResolvedValue('');

      const evt = new KeyboardEvent('keydown', { key: 'c', ctrlKey: true });
      Object.defineProperty(evt, 'target', { value: document.createElement('div') });
      plugin.onKeyDown(evt);

      expect(copySpy).toHaveBeenCalledWith({ rowIndices: [1], columns: ['blDate'] });
    });

    it('should copy the focused DOM cell when there is no anchor (mouse focus edge)', () => {
      const columns: ColumnConfig[] = [
        { field: 'month', header: 'Month' },
        { field: 'blDate', header: 'BL Date' },
      ];
      const grid = createGridMockForPlugin([{ month: 'm0', blDate: 'b0' }], columns);
      (grid as { query: unknown }).query = <U>(type: string): U[] =>
        type === 'getSelection' ? ([{ mode: 'range', ranges: [], anchor: null }] as unknown as U[]) : ([] as U[]);
      const plugin = new ClipboardPlugin();
      plugin.attach(grid as any);
      const copySpy = vi.spyOn(plugin, 'copy').mockResolvedValue('');

      // Focused cell carries the canonical `data-field` / `data-row` (NOT the
      // stale `data-field-cache`).
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.setAttribute('data-field', 'blDate');
      cell.setAttribute('data-row', '0');
      const evt = new KeyboardEvent('keydown', { key: 'c', ctrlKey: true });
      Object.defineProperty(evt, 'target', { value: cell });
      plugin.onKeyDown(evt);

      expect(copySpy).toHaveBeenCalledWith({ rowIndices: [0], columns: ['blDate'] });
    });
    // #endregion

    // #region Multi-range copy (issue #453)
    const MULTI_RANGE_COLUMNS: ColumnConfig[] = [
      { field: 'a', header: 'A' },
      { field: 'b', header: 'B' },
      { field: 'c', header: 'C' },
    ];
    const MULTI_RANGE_ROWS = [0, 1, 2, 3].map((i) => ({ a: `a${i}`, b: `b${i}`, c: `c${i}` }));

    type MockCellRange = { from: { row: number; col: number }; to: { row: number; col: number } };

    function createRangeSelectionGrid(ranges: MockCellRange[], mode: string | string[] = 'range', activeAxis?: string) {
      const grid = createGridMockForPlugin(MULTI_RANGE_ROWS, MULTI_RANGE_COLUMNS);
      const selection = [{ mode, activeAxis, ranges, anchor: null }];
      (grid as { query: unknown }).query = (type: string) => (type === 'getSelection' ? selection : []);
      return grid;
    }

    const disjointRanges = [
      { from: { row: 0, col: 0 }, to: { row: 1, col: 0 } },
      { from: { row: 2, col: 2 }, to: { row: 3, col: 2 } },
    ];

    function createDisjointRangeClipboard() {
      const grid = createRangeSelectionGrid(disjointRanges);
      const plugin = new ClipboardPlugin();
      plugin.attach(grid as any);
      return { grid, plugin };
    }

    it('copies the union bounding box of two disjoint ranges, blanking the gaps', () => {
      const grid = createRangeSelectionGrid([
        { from: { row: 0, col: 0 }, to: { row: 1, col: 0 } },
        { from: { row: 2, col: 2 }, to: { row: 3, col: 2 } },
      ]);
      const plugin = new ClipboardPlugin();
      plugin.attach(grid as any);

      expect(plugin.getSelectionAsText()).toBe(['a0\t\t', 'a1\t\t', '\t\tc2', '\t\tc3'].join('\n'));
    });

    it('does not duplicate or drop cells for overlapping ranges', () => {
      const grid = createRangeSelectionGrid([
        { from: { row: 0, col: 0 }, to: { row: 1, col: 1 } },
        { from: { row: 1, col: 1 }, to: { row: 2, col: 2 } },
      ]);
      const plugin = new ClipboardPlugin();
      plugin.attach(grid as any);

      expect(plugin.getSelectionAsText()).toBe(['a0\tb0\t', 'a1\tb1\tc1', '\tb2\tc2'].join('\n'));
    });

    it('leaves a single range unchanged', () => {
      const grid = createRangeSelectionGrid([{ from: { row: 0, col: 0 }, to: { row: 1, col: 1 } }]);
      const plugin = new ClipboardPlugin();
      plugin.attach(grid as any);

      expect(plugin.getSelectionAsText()).toBe(['a0\tb0', 'a1\tb1'].join('\n'));
    });

    it('leaves row-mode selection unmasked (all columns, all selected rows)', () => {
      const grid = createRangeSelectionGrid([{ from: { row: 0, col: 0 }, to: { row: 1, col: 2 } }], 'row');
      const plugin = new ClipboardPlugin();
      plugin.attach(grid as any);

      expect(plugin.getSelectionAsText()).toBe(['a0\tb0\tc0', 'a1\tb1\tc1'].join('\n'));
    });

    it('drops unselected rows between disjoint row-mode ranges', () => {
      // Row mode merges Ctrl+clicked indices into several ranges; whole rows are
      // selected, so the gaps must be omitted, not copied (and not blanked).
      const grid = createRangeSelectionGrid(
        [
          { from: { row: 0, col: 0 }, to: { row: 0, col: 2 } },
          { from: { row: 3, col: 0 }, to: { row: 3, col: 2 } },
        ],
        'row',
      );
      const plugin = new ClipboardPlugin();
      plugin.attach(grid as any);

      expect(plugin.getSelectionAsText()).toBe(['a0\tb0\tc0', 'a3\tb3\tc3'].join('\n'));
    });

    it('drops unselected rows for array mode [row, column] with the row axis active (#488)', () => {
      const grid = createRangeSelectionGrid(
        [
          { from: { row: 0, col: 0 }, to: { row: 0, col: 2 } },
          { from: { row: 3, col: 0 }, to: { row: 3, col: 2 } },
        ],
        ['row', 'column'],
        'row',
      );
      const plugin = new ClipboardPlugin();
      plugin.attach(grid as any);

      expect(plugin.getSelectionAsText()).toBe(['a0\tb0\tc0', 'a3\tb3\tc3'].join('\n'));
    });

    it('bounds a multi-cell paste for array mode [range, column] with the range axis active (#488)', () => {
      const grid = createRangeSelectionGrid(
        [{ from: { row: 1, col: 0 }, to: { row: 2, col: 1 } }],
        ['range', 'column'],
        'range',
      );
      const plugin = new ClipboardPlugin();
      plugin.attach(grid as any);

      firePaste(getPasteHandler(grid), 'z');

      expect(emittedPasteTarget(grid)).toMatchObject({ row: 1, col: 0, bounds: { endRow: 2, endCol: 1 } });
    });

    it('does not mask when the caller supplies explicit rowIndices', async () => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: vi.fn().mockResolvedValue(undefined) },
        writable: true,
        configurable: true,
      });
      const { plugin } = createDisjointRangeClipboard();

      await expect(plugin.copyRows([0, 3])).resolves.toBe(['a0\tb0\tc0', 'a3\tb3\tc3'].join('\n'));
    });

    it('does not mask when the caller supplies explicit columns', () => {
      const { plugin } = createDisjointRangeClipboard();

      expect(plugin.getSelectionAsText({ columns: ['a'] })).toBe(['a0', 'a1', 'a2', 'a3'].join('\n'));
    });

    it('masks the text/html payload identically to text/plain', async () => {
      const write = stubClipboardItemClipboard();

      const { plugin } = createDisjointRangeClipboard();
      await plugin.copy();

      const item = write.mock.calls[0][0][0] as FakeClipboardItem;
      const html = await item.items['text/html'].text();
      expect(html).toContain('<td>a0</td><td></td><td></td>');
      expect(html).toContain('<td></td><td></td><td>c3</td>');
      expect(html).not.toContain('b0');

      // The structured payload must not resurrect the masked cells either.
      expect(parseClipboardHtmlPayload(html)?.rows).toEqual([
        ['a0', '', ''],
        ['a1', '', ''],
        ['', '', 'c2'],
        ['', '', 'c3'],
      ]);
      vi.unstubAllGlobals();
    });
    // #endregion

    // #region Structured (same-grid) paste payload
    it('carries raw structured values on a same-grid paste (copy → paste round-trip)', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, writable: true, configurable: true });

      const owners = [{ id: '1', name: 'A' }];
      const columns: ColumnConfig[] = [{ field: 'owners', header: 'Owners' }];
      const grid = createGridMockForPlugin([{ owners }], columns);
      const plugin = new ClipboardPlugin({
        includeHeaders: false,
        processCell: (v) => (Array.isArray(v) ? v.map((o) => (o as { name: string }).name).join(', ') : String(v)),
      });
      plugin.attach(grid as any);

      const text = await plugin.copy(); // no selection → copies the single cell, stashes raw payload

      firePaste(getPasteHandler(grid), text); // exact same text → same-grid round-trip

      const call = grid.dispatchEvent.mock.calls.find((c: unknown[]) => (c[0] as CustomEvent).type === 'paste');
      const detail = (call![0] as CustomEvent).detail as { rawRows?: unknown[][] };
      // The raw object payload is carried (a clone of the copied value), not the text.
      expect(detail.rawRows).toEqual([[owners]]);
      expect(detail.rawRows?.[0][0]).not.toBe(owners);
    });

    it('does NOT carry raw values for an external paste (text differs from last copy)', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, writable: true, configurable: true });

      const columns: ColumnConfig[] = [{ field: 'owners', header: 'Owners' }];
      const grid = createGridMockForPlugin([{ owners: [{ id: '1', name: 'A' }] }], columns);
      const plugin = new ClipboardPlugin({ includeHeaders: false, processCell: () => 'A' });
      plugin.attach(grid as any);

      await plugin.copy();
      firePaste(getPasteHandler(grid), 'Some external text'); // different text

      const call = grid.dispatchEvent.mock.calls.find((c: unknown[]) => (c[0] as CustomEvent).type === 'paste');
      const detail = (call![0] as CustomEvent).detail as { rawRows?: unknown[][] };
      expect(detail.rawRows).toBeUndefined();
    });

    it('recovers raw values from a cross-window paste via the text/html payload (no in-memory match)', () => {
      const owners = [{ id: '1', name: 'A' }];
      const columns: ColumnConfig[] = [{ field: 'owners', header: 'Owners' }];
      // Fresh plugin with an EMPTY in-memory buffer (simulates another grid /
      // window). The structured payload rides along in text/html.
      const grid = createGridMockForPlugin([{ owners: null }], columns);
      const plugin = new ClipboardPlugin({ includeHeaders: false });
      plugin.attach(grid as any);

      const html = buildClipboardHtml(null, [['A']], { v: 1, fields: ['owners'], rows: [[owners]] });
      firePaste(getPasteHandler(grid), 'A', html);

      const call = grid.dispatchEvent.mock.calls.find((c: unknown[]) => (c[0] as CustomEvent).type === 'paste');
      const detail = (call![0] as CustomEvent).detail as { rawRows?: unknown[][] };
      expect(detail.rawRows).toEqual([[owners]]);
    });

    it('uses the source HTML payload when another grid has matching text in memory', async () => {
      const write = stubClipboardItemClipboard();

      try {
        const columns: ColumnConfig[] = [{ field: 'owners' }];
        const target = createGridMockForPlugin([{ owners: [{ id: 'target' }] }], columns);
        const source = createGridMockForPlugin([{ owners: [{ id: 'source' }] }], columns);
        const targetPlugin = new ClipboardPlugin({ processCell: () => 'same' });
        const sourcePlugin = new ClipboardPlugin({ processCell: () => 'same' });
        targetPlugin.attach(target as any);
        sourcePlugin.attach(source as any);
        await targetPlugin.copy();
        const text = await sourcePlugin.copy();
        const html = await (write.mock.calls[1][0][0] as FakeClipboardItem).items['text/html'].text();

        firePaste(getPasteHandler(target), text, html);

        const detail = emittedPasteDetail(target);
        expect(detail.rawRows).toEqual([[[{ id: 'source' }]]]);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('prefers a legacy HTML payload without a copy ID over matching local text', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText },
        writable: true,
        configurable: true,
      });

      const columns: ColumnConfig[] = [{ field: 'owners' }];
      const grid = createGridMockForPlugin([{ owners: [{ id: 'target' }] }], columns);
      const plugin = new ClipboardPlugin({ processCell: () => 'same' });
      plugin.attach(grid as any);
      await plugin.copy();

      const legacyHtml = buildClipboardHtml(null, [['same']], {
        v: 1,
        fields: ['owners'],
        rows: [[{ id: 'source' }]],
      });
      firePaste(getPasteHandler(grid), 'same', legacyHtml);

      const detail = emittedPasteDetail(grid);
      expect(detail.rawRows).toEqual([[{ id: 'source' }]]);
    });

    it('preserves same-grid Date values when a structured payload is present', async () => {
      const write = stubClipboardItemClipboard();

      try {
        const date = new Date('2026-12-09T12:00:00.000Z');
        const columns: ColumnConfig[] = [{ field: 'createdAt' }];
        const grid = createGridMockForPlugin([{ createdAt: date }], columns);
        const plugin = new ClipboardPlugin();
        plugin.attach(grid as any);
        const text = await plugin.copy();
        const html = await (write.mock.calls[0][0][0] as FakeClipboardItem).items['text/html'].text();

        firePaste(getPasteHandler(grid), text, html);

        const detail = emittedPasteDetail(grid);
        expect(detail.rawRows?.[0][0]).toBeInstanceOf(Date);
        expect(detail.rawRows?.[0][0]).toEqual(date);
      } finally {
        vi.unstubAllGlobals();
      }
    });
    // #endregion

    it('should copy specific rows via copyRows', async () => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: vi.fn().mockResolvedValue(undefined) },
        writable: true,
        configurable: true,
      });

      const columns: ColumnConfig[] = [{ field: 'name', header: 'Name' }];
      const rows = [{ name: 'Alice' }, { name: 'Bob' }, { name: 'Charlie' }];
      const plugin = new ClipboardPlugin();
      const grid = createGridMockForPlugin(rows, columns);
      plugin.attach(grid as any);

      const text = await plugin.copyRows([0, 2]);
      expect(text).toContain('Alice');
      expect(text).toContain('Charlie');
      expect(text).not.toContain('Bob');
    });

    it('should return empty string from copyRows with empty indices', async () => {
      const plugin = new ClipboardPlugin();
      const grid = createGridMockForPlugin([], []);
      plugin.attach(grid as any);

      const text = await plugin.copyRows([]);
      expect(text).toBe('');
    });

    it('should parse clipboard content via paste()', async () => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { readText: vi.fn().mockResolvedValue('A\tB\nC\tD') },
        writable: true,
        configurable: true,
      });

      const plugin = new ClipboardPlugin();
      const grid = createGridMockForPlugin();
      plugin.attach(grid as any);

      const result = await plugin.paste();
      expect(result).toEqual([
        ['A', 'B'],
        ['C', 'D'],
      ]);
    });

    it('should return null from paste() when clipboard is empty', async () => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { readText: vi.fn().mockResolvedValue('') },
        writable: true,
        configurable: true,
      });

      const plugin = new ClipboardPlugin();
      const grid = createGridMockForPlugin();
      plugin.attach(grid as any);

      const result = await plugin.paste();
      expect(result).toBeNull();
    });

    it('should handle onKeyDown for Ctrl+C when event.key is uppercase', () => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: vi.fn().mockResolvedValue(undefined) },
        writable: true,
        configurable: true,
      });

      const columns: ColumnConfig[] = [{ field: 'name', header: 'Name' }];
      const rows = [{ name: 'Alice' }];
      const plugin = new ClipboardPlugin();
      const grid = createGridMockForPlugin(rows, columns);
      plugin.attach(grid as any);
      const copySpy = vi.spyOn(plugin, 'copy').mockResolvedValue('');

      const event = new KeyboardEvent('keydown', { key: 'C', ctrlKey: true });
      const preventSpy = vi.spyOn(event, 'preventDefault');
      const cell = document.createElement('div');
      Object.defineProperty(event, 'target', { value: cell });

      const result = plugin.onKeyDown(event);
      expect(result).toBe(true);
      expect(preventSpy).toHaveBeenCalled();
      expect(copySpy).toHaveBeenCalled();
    });

    it('should not handle onKeyDown for Ctrl+Shift+C', () => {
      const columns: ColumnConfig[] = [{ field: 'name', header: 'Name' }];
      const rows = [{ name: 'Alice' }];
      const plugin = new ClipboardPlugin();
      const grid = createGridMockForPlugin(rows, columns);
      plugin.attach(grid as any);
      const copySpy = vi.spyOn(plugin, 'copy');

      const event = new KeyboardEvent('keydown', { key: 'C', ctrlKey: true, shiftKey: true });
      const preventSpy = vi.spyOn(event, 'preventDefault');
      Object.defineProperty(event, 'target', { value: document.createElement('div') });

      expect(plugin.onKeyDown(event)).toBe(false);
      expect(preventSpy).not.toHaveBeenCalled();
      expect(copySpy).not.toHaveBeenCalled();
    });

    it('should not handle onKeyDown for non-copy keys', () => {
      const plugin = new ClipboardPlugin();
      const grid = createGridMockForPlugin();
      plugin.attach(grid as any);

      const event = new KeyboardEvent('keydown', { key: 'a', ctrlKey: true });
      const result = plugin.onKeyDown(event);
      expect(result).toBe(false);
    });

    it('should clear lastCopied on detach', async () => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: vi.fn().mockResolvedValue(undefined) },
        writable: true,
        configurable: true,
      });

      const columns: ColumnConfig[] = [{ field: 'name', header: 'Name' }];
      const rows = [{ name: 'Alice' }];
      const plugin = new ClipboardPlugin();
      const grid = createGridMockForPlugin(rows, columns);
      plugin.attach(grid as any);

      await plugin.copy();
      expect(plugin.getLastCopied()).not.toBeNull();

      plugin.detach();
      expect(plugin.getLastCopied()).toBeNull();
    });

    // #region Copy-what-you-see (format function default)
    it('should use column format function when no processCell is provided', () => {
      const columns: ColumnConfig[] = [
        { field: 'price', header: 'Price', format: (v: unknown) => `$${Number(v).toFixed(2)}` },
        { field: 'name', header: 'Name' },
      ];
      const rows = [
        { price: 42.5, name: 'Widget' },
        { price: 100, name: 'Gadget' },
      ];
      const plugin = new ClipboardPlugin();
      const grid = createGridMockForPlugin(rows, columns);
      plugin.attach(grid as any);

      const text = plugin.getSelectionAsText();
      expect(text).toBe('$42.50\tWidget\n$100.00\tGadget');
    });

    it('should prioritize processCell over column format', () => {
      const columns: ColumnConfig[] = [
        { field: 'price', header: 'Price', format: (v: unknown) => `$${Number(v).toFixed(2)}` },
      ];
      const rows = [{ price: 42.5 }];
      const plugin = new ClipboardPlugin({
        processCell: (value) => `CUSTOM:${value}`,
      });
      const grid = createGridMockForPlugin(rows, columns);
      plugin.attach(grid as any);

      const text = plugin.getSelectionAsText();
      expect(text).toBe('CUSTOM:42.5');
    });

    it('should fall back to formatValueAsText for columns without format or renderer', () => {
      const columns: ColumnConfig[] = [{ field: 'value', header: 'Value' }];
      const rows = [{ value: 42 }, { value: null }, { value: true }];
      const plugin = new ClipboardPlugin();
      const grid = createGridMockForPlugin(rows, columns);
      plugin.attach(grid as any);

      const text = plugin.getSelectionAsText();
      expect(text).toBe('42\n\ntrue');
    });

    it('should use DOM textContent for columns with renderer when row is visible', () => {
      const columns: ColumnConfig[] = [
        {
          field: 'status',
          header: 'Status',
          renderer: () => document.createElement('span'), // has renderer, no format
        },
      ];
      const rows = [{ status: 'active' }];
      const plugin = new ClipboardPlugin();

      // Create a mock grid with a querySelector that simulates rendered cells
      const mockCell = document.createElement('div');
      mockCell.textContent = 'Active Badge';

      const grid = {
        ...createGridMockForPlugin(rows, columns),
        querySelector: (selector: string) => {
          if (selector.includes('data-field="status"')) return mockCell;
          return null;
        },
      };
      // Ensure _hostElement points to the grid object itself for gridElement access
      (grid as any)._hostElement = grid;

      plugin.attach(grid as any);

      const text = plugin.getSelectionAsText();
      expect(text).toBe('Active Badge');
    });

    it('should read renderer text for a quoted data-derived field', () => {
      const field = '24" monitor|c1';
      const columns: ColumnConfig[] = [
        { field, header: 'Monitor', renderer: () => document.createElement('span') },
      ];
      const rows = [{ [field]: 'active' }];
      const host = document.createElement('div');
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.setAttribute('data-row', '0');
      cell.setAttribute('data-field', field);
      cell.textContent = 'Active Badge';
      host.appendChild(cell);
      const grid = {
        ...createGridMockForPlugin(rows, columns),
        _hostElement: host,
      };
      const plugin = new ClipboardPlugin();
      plugin.attach(grid as any);

      expect(plugin.getSelectionAsText()).toBe('Active Badge');
    });

    it('should exclude a custom cell loader from DOM text of a loading renderer cell', () => {
      const columns: ColumnConfig[] = [
        { field: 'status', header: 'Status', renderer: () => document.createElement('span') },
      ];
      const rows = [{ status: 'active' }];
      const plugin = new ClipboardPlugin();

      const mockCell = document.createElement('div');
      mockCell.innerHTML = '<span>Active</span><div class="tbw-cell-loading-overlay" aria-hidden="true">Loading…</div>';

      const grid = {
        ...createGridMockForPlugin(rows, columns),
        querySelector: (selector: string) => (selector.includes('data-field="status"') ? mockCell : null),
      };
      (grid as any)._hostElement = grid;

      plugin.attach(grid as any);

      expect(plugin.getSelectionAsText()).toBe('Active');
    });

    it('should fall back to raw value for renderer columns when row is not in DOM', () => {
      const columns: ColumnConfig[] = [
        {
          field: 'status',
          header: 'Status',
          renderer: () => document.createElement('span'), // has renderer, no format
        },
      ];
      const rows = [{ status: 'active' }];
      const plugin = new ClipboardPlugin();
      // Default mock returns null for querySelector — simulates non-visible row
      const grid = createGridMockForPlugin(rows, columns);
      plugin.attach(grid as any);

      const text = plugin.getSelectionAsText();
      expect(text).toBe('active');
    });

    it('should handle format function that returns null gracefully', () => {
      const columns: ColumnConfig[] = [{ field: 'val', header: 'Val', format: () => null as unknown as string }];
      const rows = [{ val: 42 }];
      const plugin = new ClipboardPlugin();
      const grid = createGridMockForPlugin(rows, columns);
      plugin.attach(grid as any);

      const text = plugin.getSelectionAsText();
      expect(text).toBe('');
    });

    it('should handle format function that throws gracefully', () => {
      const columns: ColumnConfig[] = [
        {
          field: 'val',
          header: 'Val',
          format: () => {
            throw new Error('format error');
          },
        },
      ];
      const rows = [{ val: 42 }];
      const plugin = new ClipboardPlugin();
      const grid = createGridMockForPlugin(rows, columns);
      plugin.attach(grid as any);

      // Should fall back to raw value
      const text = plugin.getSelectionAsText();
      expect(text).toBe('42');
    });
    // #endregion
  });

  // #endregion
});
