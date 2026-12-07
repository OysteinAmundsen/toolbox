/**
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExportPlugin } from './export-plugin';
import type { ExportCompleteDetail } from './types';

// Mock download functions to prevent actual file downloads
vi.mock('./csv', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    downloadCsv: vi.fn(),
    downloadBlob: vi.fn(),
  };
});

vi.mock('./excel', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    downloadExcel: vi.fn(),
  };
});

function createGridMock(rows: any[] = [], columns: any[] = []) {
  const gridEl = document.createElement('div');
  return {
    rows,
    sourceRows: rows,
    columns,
    _visibleColumns: columns.filter((c: any) => !c.hidden),
    _hostElement: gridEl,
    gridConfig: {},
    effectiveConfig: {},
    getPlugin: () => undefined,
    query: vi.fn((_type: string, _context?: unknown): unknown[] => []),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(() => true),
    requestRender: vi.fn(),
    requestStateChange: vi.fn(),
    children: [document.createElement('div')],
    querySelectorAll: () => [],
    querySelector: () => null,
    clientWidth: 800,
    classList: { add: vi.fn(), remove: vi.fn() },
    disconnectSignal: new AbortController().signal,
  };
}

const sampleColumns = [
  { field: 'name', header: 'Name' },
  { field: 'age', header: 'Age', type: 'number' as const },
  { field: 'city', header: 'City' },
];

const sampleRows = [
  { name: 'Alice', age: 30, city: 'New York' },
  { name: 'Bob', age: 25, city: 'Los Angeles' },
  { name: 'Charlie', age: 35, city: 'Chicago' },
];

describe('ExportPlugin', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('constructor & defaults', () => {
    it('should have name "export"', () => {
      const plugin = new ExportPlugin();
      expect(plugin.name).toBe('export');
    });

    it('should use default config values', () => {
      const plugin = new ExportPlugin();
      const grid = createGridMock(sampleRows, sampleColumns);
      plugin.attach(grid as any);

      // Verify defaults by exercising the plugin
      expect(plugin.isExporting()).toBe(false);
      expect(plugin.getLastExport()).toBeNull();
    });

    it('should accept custom config', () => {
      const plugin = new ExportPlugin({
        fileName: 'my-export',
        includeHeaders: false,
        onlyVisible: false,
        onlySelected: true,
      });
      expect(plugin.name).toBe('export');
    });
  });

  describe('exportCsv', () => {
    it('should export CSV and emit export-complete event', async () => {
      const plugin = new ExportPlugin({ fileName: 'test' });
      const grid = createGridMock(sampleRows, sampleColumns);
      plugin.attach(grid as any);

      plugin.exportCsv();

      expect(grid.dispatchEvent).toHaveBeenCalled();
      const event = grid.dispatchEvent.mock.calls[0][0] as CustomEvent<ExportCompleteDetail>;
      expect(event.type).toBe('export-complete');
      expect(event.detail.format).toBe('csv');
      expect(event.detail.fileName).toBe('test.csv');
      expect(event.detail.rowCount).toBe(3);
      expect(event.detail.columnCount).toBe(3);
    });

    it('should not double-append .csv extension', () => {
      const plugin = new ExportPlugin({ fileName: 'test.csv' });
      const grid = createGridMock(sampleRows, sampleColumns);
      plugin.attach(grid as any);

      plugin.exportCsv();

      const event = grid.dispatchEvent.mock.calls[0][0] as CustomEvent<ExportCompleteDetail>;
      expect(event.detail.fileName).toBe('test.csv');
    });

    it('should pass params override to export', () => {
      const plugin = new ExportPlugin({ fileName: 'default' });
      const grid = createGridMock(sampleRows, sampleColumns);
      plugin.attach(grid as any);

      plugin.exportCsv({ fileName: 'override' });

      const event = grid.dispatchEvent.mock.calls[0][0] as CustomEvent<ExportCompleteDetail>;
      expect(event.detail.fileName).toBe('override.csv');
    });
  });

  describe('exportExcel', () => {
    it('should export Excel and emit export-complete event', () => {
      const plugin = new ExportPlugin({ fileName: 'test' });
      const grid = createGridMock(sampleRows, sampleColumns);
      plugin.attach(grid as any);

      plugin.exportExcel();

      const event = grid.dispatchEvent.mock.calls[0][0] as CustomEvent<ExportCompleteDetail>;
      expect(event.type).toBe('export-complete');
      expect(event.detail.format).toBe('excel');
      expect(event.detail.fileName).toBe('test.xls');
      expect(event.detail.rowCount).toBe(3);
      expect(event.detail.columnCount).toBe(3);
    });

    it('should not double-append .xls extension', () => {
      const plugin = new ExportPlugin({ fileName: 'test.xls' });
      const grid = createGridMock(sampleRows, sampleColumns);
      plugin.attach(grid as any);

      plugin.exportExcel();

      const event = grid.dispatchEvent.mock.calls[0][0] as CustomEvent<ExportCompleteDetail>;
      expect(event.detail.fileName).toBe('test.xls');
    });

    it('should pass excelStyles through to buildExcelXml', async () => {
      const { downloadExcel } = await import('./excel');
      const plugin = new ExportPlugin({ fileName: 'styled' });
      const grid = createGridMock(sampleRows, sampleColumns);
      plugin.attach(grid as any);

      plugin.exportExcel({
        excelStyles: {
          headerStyle: { font: { bold: true } },
          columnStyles: { age: { numberFormat: '0' } },
        },
      });

      const xmlContent = (downloadExcel as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0] as string;
      expect(xmlContent).toContain('<Styles>');
      expect(xmlContent).toContain('ss:Bold="1"');
      expect(xmlContent).toContain('ss:Format="0"');
    });

    it('should use .xml extension when fileExtension is overridden', () => {
      const plugin = new ExportPlugin({ fileName: 'report' });
      const grid = createGridMock(sampleRows, sampleColumns);
      plugin.attach(grid as any);

      plugin.exportExcel({ fileExtension: '.xml' });

      const event = grid.dispatchEvent.mock.calls[0][0] as CustomEvent<ExportCompleteDetail>;
      expect(event.detail.fileName).toBe('report.xml');
    });

    it('should normalize fileExtension without leading dot', () => {
      const plugin = new ExportPlugin({ fileName: 'report' });
      const grid = createGridMock(sampleRows, sampleColumns);
      plugin.attach(grid as any);

      plugin.exportExcel({ fileExtension: 'xml' });

      const event = grid.dispatchEvent.mock.calls[0][0] as CustomEvent<ExportCompleteDetail>;
      expect(event.detail.fileName).toBe('report.xml');
    });
  });

  describe('exportJson', () => {
    it('should export JSON and emit export-complete event', () => {
      const plugin = new ExportPlugin({ fileName: 'data' });
      const grid = createGridMock(sampleRows, sampleColumns);
      plugin.attach(grid as any);

      plugin.exportJson();

      const event = grid.dispatchEvent.mock.calls[0][0] as CustomEvent<ExportCompleteDetail>;
      expect(event.type).toBe('export-complete');
      expect(event.detail.format).toBe('json');
      expect(event.detail.fileName).toBe('data.json');
      expect(event.detail.rowCount).toBe(3);
      expect(event.detail.columnCount).toBe(3);
    });

    it('should not double-append .json extension', () => {
      const plugin = new ExportPlugin({ fileName: 'data.json' });
      const grid = createGridMock(sampleRows, sampleColumns);
      plugin.attach(grid as any);

      plugin.exportJson();

      const event = grid.dispatchEvent.mock.calls[0][0] as CustomEvent<ExportCompleteDetail>;
      expect(event.detail.fileName).toBe('data.json');
    });
  });

  describe('isExporting', () => {
    it('should return false when not exporting', () => {
      const plugin = new ExportPlugin();
      const grid = createGridMock(sampleRows, sampleColumns);
      plugin.attach(grid as any);

      expect(plugin.isExporting()).toBe(false);
    });

    it('should return false after export completes', () => {
      const plugin = new ExportPlugin();
      const grid = createGridMock(sampleRows, sampleColumns);
      plugin.attach(grid as any);

      plugin.exportCsv();

      expect(plugin.isExporting()).toBe(false);
    });
  });

  describe('getLastExport', () => {
    it('should return null when no export has occurred', () => {
      const plugin = new ExportPlugin();
      const grid = createGridMock(sampleRows, sampleColumns);
      plugin.attach(grid as any);

      expect(plugin.getLastExport()).toBeNull();
    });

    it('should return info about the last CSV export', () => {
      const plugin = new ExportPlugin();
      const grid = createGridMock(sampleRows, sampleColumns);
      plugin.attach(grid as any);

      plugin.exportCsv();

      const info = plugin.getLastExport();
      expect(info).not.toBeNull();
      expect(info!.format).toBe('csv');
      expect(info!.timestamp).toBeInstanceOf(Date);
    });

    it('should return info about the last Excel export', () => {
      const plugin = new ExportPlugin();
      const grid = createGridMock(sampleRows, sampleColumns);
      plugin.attach(grid as any);

      plugin.exportExcel();

      const info = plugin.getLastExport();
      expect(info!.format).toBe('excel');
    });

    it('should return info about the last JSON export', () => {
      const plugin = new ExportPlugin();
      const grid = createGridMock(sampleRows, sampleColumns);
      plugin.attach(grid as any);

      plugin.exportJson();

      const info = plugin.getLastExport();
      expect(info!.format).toBe('json');
    });

    it('should update to latest export', () => {
      const plugin = new ExportPlugin();
      const grid = createGridMock(sampleRows, sampleColumns);
      plugin.attach(grid as any);

      plugin.exportCsv();
      plugin.exportExcel();

      const info = plugin.getLastExport();
      expect(info!.format).toBe('excel');
    });
  });

  describe('onlyVisible columns', () => {
    it('should exclude hidden columns when onlyVisible is true', () => {
      const columns = [
        { field: 'name', header: 'Name' },
        { field: 'secret', header: 'Secret', hidden: true },
        { field: 'age', header: 'Age' },
      ];
      const rows = [{ name: 'Alice', secret: 'foo', age: 30 }];

      const plugin = new ExportPlugin({ onlyVisible: true });
      const grid = createGridMock(rows, columns);
      plugin.attach(grid as any);

      plugin.exportCsv();

      const event = grid.dispatchEvent.mock.calls[0][0] as CustomEvent<ExportCompleteDetail>;
      expect(event.detail.columnCount).toBe(2);
    });

    it('should include hidden columns when onlyVisible is false', () => {
      const columns = [
        { field: 'name', header: 'Name' },
        { field: 'secret', header: 'Secret', hidden: true },
        { field: 'age', header: 'Age' },
      ];
      const rows = [{ name: 'Alice', secret: 'foo', age: 30 }];

      const plugin = new ExportPlugin({ onlyVisible: false });
      const grid = createGridMock(rows, columns);
      plugin.attach(grid as any);

      plugin.exportCsv();

      const event = grid.dispatchEvent.mock.calls[0][0] as CustomEvent<ExportCompleteDetail>;
      expect(event.detail.columnCount).toBe(3);
    });

    it('should exclude utility columns', () => {
      const columns = [
        { field: '__select', header: '', meta: { utility: true } },
        { field: 'name', header: 'Name' },
        { field: 'age', header: 'Age' },
      ];
      const rows = [{ name: 'Alice', age: 30 }];

      const plugin = new ExportPlugin({ onlyVisible: true });
      const grid = createGridMock(rows, columns);
      plugin.attach(grid as any);

      plugin.exportCsv();

      const event = grid.dispatchEvent.mock.calls[0][0] as CustomEvent<ExportCompleteDetail>;
      expect(event.detail.columnCount).toBe(2);
    });
  });

  describe('onlySelected rows', () => {
    it('should export only selected rows when onlySelected is true and rows are selected', () => {
      const plugin = new ExportPlugin({ onlySelected: true });
      const grid = createGridMock(sampleRows, sampleColumns);
      grid.query.mockImplementation((type) => (type === 'getSelectedRowIndices' ? [[0, 2]] : []));
      plugin.attach(grid as any);

      plugin.exportCsv();

      const event = grid.dispatchEvent.mock.calls[0][0] as CustomEvent<ExportCompleteDetail>;
      expect(event.detail.rowCount).toBe(2);
    });

    it('should export all rows when onlySelected is true but no rows are selected', () => {
      const plugin = new ExportPlugin({ onlySelected: true });
      const grid = createGridMock(sampleRows, sampleColumns);
      grid.query.mockImplementation((type) => (type === 'getSelectedRowIndices' ? [[]] : []));
      plugin.attach(grid as any);

      plugin.exportCsv();

      const event = grid.dispatchEvent.mock.calls[0][0] as CustomEvent<ExportCompleteDetail>;
      expect(event.detail.rowCount).toBe(3);
    });

    it('should export all rows when onlySelected is true but selection plugin is not loaded', () => {
      const plugin = new ExportPlugin({ onlySelected: true });
      const grid = createGridMock(sampleRows, sampleColumns);
      plugin.attach(grid as any);

      plugin.exportCsv();

      const event = grid.dispatchEvent.mock.calls[0][0] as CustomEvent<ExportCompleteDetail>;
      expect(event.detail.rowCount).toBe(3);
    });
  });

  describe('rowIndices parameter', () => {
    it('should export specific rows by index', () => {
      const plugin = new ExportPlugin();
      const grid = createGridMock(sampleRows, sampleColumns);
      plugin.attach(grid as any);

      plugin.exportCsv({ rowIndices: [1] });

      const event = grid.dispatchEvent.mock.calls[0][0] as CustomEvent<ExportCompleteDetail>;
      expect(event.detail.rowCount).toBe(1);
    });
  });

  describe('columns parameter', () => {
    it('should export specific columns by field name', () => {
      const plugin = new ExportPlugin();
      const grid = createGridMock(sampleRows, sampleColumns);
      plugin.attach(grid as any);

      plugin.exportCsv({ columns: ['name', 'city'] });

      const event = grid.dispatchEvent.mock.calls[0][0] as CustomEvent<ExportCompleteDetail>;
      expect(event.detail.columnCount).toBe(2);
    });
  });

  describe('processCell parameter', () => {
    it('should apply processCell to JSON export', () => {
      const plugin = new ExportPlugin();
      const grid = createGridMock([{ name: 'Alice', age: 30 }], sampleColumns);
      plugin.attach(grid as any);

      // The processCell callback is passed through to buildCsv/buildExcelXml/JSON builder
      // For JSON, we can verify the output indirectly through the event
      plugin.exportJson({
        processCell: (value, field) => (field === 'age' ? value * 2 : value),
      });

      const event = grid.dispatchEvent.mock.calls[0][0] as CustomEvent<ExportCompleteDetail>;
      expect(event.detail.format).toBe('json');
      expect(event.detail.rowCount).toBe(1);
    });
  });

  describe('empty data', () => {
    it('should handle export with no rows', () => {
      const plugin = new ExportPlugin();
      const grid = createGridMock([], sampleColumns);
      plugin.attach(grid as any);

      plugin.exportCsv();

      const event = grid.dispatchEvent.mock.calls[0][0] as CustomEvent<ExportCompleteDetail>;
      expect(event.detail.rowCount).toBe(0);
      expect(event.detail.columnCount).toBe(3);
    });

    it('should handle export with no columns', () => {
      const plugin = new ExportPlugin({ onlyVisible: false });
      const grid = createGridMock(sampleRows, []);
      plugin.attach(grid as any);

      plugin.exportCsv();

      const event = grid.dispatchEvent.mock.calls[0][0] as CustomEvent<ExportCompleteDetail>;
      expect(event.detail.columnCount).toBe(0);
    });
  });

  describe('default fileName', () => {
    it('should use "export" as default fileName', () => {
      const plugin = new ExportPlugin();
      const grid = createGridMock(sampleRows, sampleColumns);
      plugin.attach(grid as any);

      plugin.exportCsv();

      const event = grid.dispatchEvent.mock.calls[0][0] as CustomEvent<ExportCompleteDetail>;
      expect(event.detail.fileName).toBe('export.csv');
    });
  });

  describe('data accessors (export, formatCsv, formatExcel, getResolvedColumns)', () => {
    it('export() excludes synthetic grouping and loading rows', () => {
      const columns = [
        { field: 'id', header: 'Id' },
        { field: 'dept', header: 'Dept' },
      ];
      const rows = [
        { id: 1, dept: 'A' },
        {
          __isGroupRow: true,
          __groupKey: 'A',
          __groupExpanded: false,
          __groupRows: [{ id: 2, dept: 'A' }],
        },
        { __loading: true, __groupKey: 'B' },
      ];
      const plugin = new ExportPlugin();
      const grid = createGridMock(rows, columns);
      plugin.attach(grid as any);

      expect(plugin.export()).toEqual([
        { id: 1, dept: 'A' },
        { id: 2, dept: 'A' },
      ]);
    });

    it('export() preserves repeated row references', () => {
      const row = { id: 1, dept: 'A' };
      const plugin = new ExportPlugin();
      const grid = createGridMock([row, row], [
        { field: 'id', header: 'Id' },
        { field: 'dept', header: 'Dept' },
      ]);
      plugin.attach(grid as any);

      expect(plugin.export()).toEqual([
        { id: 1, dept: 'A' },
        { id: 1, dept: 'A' },
      ]);
    });

    it('rowIndices excludes synthetic group headers instead of expanding their members', () => {
      const rows = [
        { id: 1, dept: 'A' },
        { __isGroupRow: true, __groupKey: 'B', __groupExpanded: false, __groupRows: [{ id: 2, dept: 'B' }] },
        { id: 3, dept: 'C' },
      ];
      const plugin = new ExportPlugin();
      const grid = createGridMock(rows, [
        { field: 'id', header: 'Id' },
        { field: 'dept', header: 'Dept' },
      ]);
      plugin.attach(grid as any);

      expect(plugin.export({ rowIndices: [0, 1, 2] })).toEqual([
        { id: 1, dept: 'A' },
        { id: 3, dept: 'C' },
      ]);
    });

    const formattedColumns = [
      { field: 'name', header: 'Name' },
      {
        field: 'salary',
        header: 'Salary',
        type: 'number' as const,
        format: (v: unknown) => `$${(v as number).toFixed(2)}`,
      },
      { field: 'hired', header: 'Hired', type: 'date' as const },
      { field: 'active', header: 'Active', type: 'boolean' as const },
    ];

    const hireDate = new Date('2023-04-01T00:00:00Z');
    const formattedRows = [
      { name: 'Alice', salary: 95000, hired: hireDate, active: true },
      { name: 'Bob', salary: 75000, hired: hireDate, active: false },
    ];

    it('export() default mode "raw" returns underlying typed values', () => {
      const plugin = new ExportPlugin();
      const grid = createGridMock(formattedRows, formattedColumns);
      plugin.attach(grid as any);

      const data = plugin.export();

      expect(data).toHaveLength(2);
      expect(data[0]).toEqual({
        name: 'Alice',
        salary: 95000,
        hired: hireDate,
        active: true,
      });
      // Date stays Date, number stays number
      expect(data[0]['hired']).toBeInstanceOf(Date);
      expect(typeof data[0]['salary']).toBe('number');
    });

    it('export({ mode: "formatted" }) applies column.format and column-type defaults', () => {
      const plugin = new ExportPlugin();
      const grid = createGridMock(formattedRows, formattedColumns);
      plugin.attach(grid as any);

      const data = plugin.export({ mode: 'formatted' });

      // column.format applied to salary
      expect(data[0]['salary']).toBe('$95000.00');
      // date column-type default formatter applied (formatDateValue → toLocaleDateString)
      expect(typeof data[0]['hired']).toBe('string');
      expect(data[0]['hired']).not.toBe('');
      // boolean stays as boolean primitive
      expect(data[0]['active']).toBe(true);
      expect(data[1]['active']).toBe(false);
    });

    it('export() honours processCell after formatting', () => {
      const plugin = new ExportPlugin();
      const grid = createGridMock(formattedRows, formattedColumns);
      plugin.attach(grid as any);

      const data = plugin.export({
        mode: 'formatted',
        processCell: (v, field) => (field === 'name' ? `Mr. ${v}` : v),
      });

      expect(data[0]['name']).toBe('Mr. Alice');
      expect(data[0]['salary']).toBe('$95000.00');
    });

    it('export() honours columns + rowIndices filters', () => {
      const plugin = new ExportPlugin();
      const grid = createGridMock(formattedRows, formattedColumns);
      plugin.attach(grid as any);

      const data = plugin.export({ columns: ['name'], rowIndices: [1] });

      expect(data).toEqual([{ name: 'Bob' }]);
    });

    it('exportCsv() default behaviour matches the regression snapshot', async () => {
      const { downloadCsv } = await import('./csv');
      const plugin = new ExportPlugin({ fileName: 'snap' });
      const grid = createGridMock(formattedRows, formattedColumns);
      plugin.attach(grid as any);

      plugin.exportCsv();

      const csv = (downloadCsv as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0] as string;
      // Strip BOM for assertions
      const body = csv.replace(/^\uFEFF/, '');
      // Headers + 2 data rows; raw values (numbers stay numbers, Date → ISO via formatCsvValue)
      expect(body.split('\n')[0]).toBe('Name,Salary,Hired,Active');
      expect(body).toContain('Alice,95000,');
      expect(body).toContain('Bob,75000,');
      expect(body).toContain(hireDate.toISOString());
    });

    it('exportCsv({ mode: "formatted" }) reflects column.format output', async () => {
      const { downloadCsv } = await import('./csv');
      const plugin = new ExportPlugin({ fileName: 'snap' });
      const grid = createGridMock(formattedRows, formattedColumns);
      plugin.attach(grid as any);

      plugin.exportCsv({ mode: 'formatted' });

      const csv = (downloadCsv as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0] as string;
      const body = csv.replace(/^\uFEFF/, '');
      // $95000.00 contains no special chars → unquoted
      expect(body).toContain('Alice,$95000.00,');
      expect(body).toContain('Bob,$75000.00,');
    });

    it('exportCsv({ mode: "formatted" }) does not formula-escape formatted numbers, but escapes everything else (#866)', async () => {
      const { downloadCsv } = await import('./csv');
      const plugin = new ExportPlugin({ fileName: 'snap' });
      const longRejectedLabel = '-1' + ' '.repeat(32000) + '!';
      const columns = [
        { field: 'name', header: '=Name' },
        { field: 'n', header: 'N', type: 'number' as const, format: (v: unknown) => (v as number).toFixed(2) },
        { field: 'tags', header: 'Tags', format: (v: unknown) => (v as string[]).join(' ') },
        { field: 'm', header: 'M', type: 'number' as const },
        { field: 'id', header: 'Id', type: 'number' as const, format: (_v: unknown, row: any) => row.label },
      ];
      const grid = createGridMock(
        [
          { name: 'ann', n: -5, tags: ['a'], m: 1, id: 1, label: '-$1,234.50' },
          { name: '=1+1', n: 3, tags: ['=cmd'], m: 2, id: 2, label: '-cmd|calc' },
          { name: 'x', n: 0, tags: [], m: 3, id: 3, label: '=1+1' },
          { name: 'y', n: 0, tags: [], m: 4, id: 4, label: '-SUM(1)' },
          { name: 'z', n: 0, tags: [], m: 5, id: 5, label: '-A1' },
          { name: 'w', n: 0, tags: [], m: 6, id: 6, label: '-$A$1' },
          { name: 'v', n: 0, tags: [], m: 7, id: 7, label: '- A1' },
          { name: 'u', n: 0, tags: [], m: 8, id: 8, label: '-5 kr' },
          { name: 't', n: 0, tags: [], m: 9, id: 9, label: '-1.5e-7' },
          { name: 's', n: -1e21, tags: [], m: 10, id: 10, label: '-1e+21' },
          { name: 'r', n: 0, tags: [], m: 11, id: 11, label: longRejectedLabel },
        ],
        columns,
      );
      plugin.attach(grid as any);

      plugin.exportCsv({
        mode: 'formatted',
        processCell: (v, field, row) => (field === 'm' && (row as { m: number }).m === 2 ? '@evil' : v),
      });

      const csv = (downloadCsv as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0] as string;
      const lines = csv.replace(/^\uFEFF/, '').split('\n');
      expect(lines[0]).toBe("'=Name,N,Tags,M,Id");
      expect(lines[1]).toBe('ann,-5.00,a,1,"-$1,234.50"');
      // A number column's formatter can return arbitrary row data — only number-looking text is exempt.
      expect(lines[2]).toBe("'=1+1,3.00,'=cmd,'@evil,'-cmd|calc");
      expect(lines[3]).toBe("x,0.00,,3,'=1+1");
      expect(lines[4]).toBe("y,0.00,,4,'-SUM(1)");
      expect(lines[5]).toBe("z,0.00,,5,'-A1");
      expect(lines[6]).toBe("w,0.00,,6,'-$A$1");
      expect(lines[7]).toBe("v,0.00,,7,'- A1");
      expect(lines[8]).toBe('u,0.00,,8,-5 kr');
      expect(lines[9]).toBe('t,0.00,,9,-1.5e-7');
      expect(lines[10]).toBe('s,-1e+21,,10,-1e+21');
      expect(lines[11]).toContain("'" + longRejectedLabel);
    });

    it('formatCsv() and exportCsv() produce the same output for the same data + params', async () => {
      const { downloadCsv } = await import('./csv');
      const plugin = new ExportPlugin({ fileName: 'snap' });
      const grid = createGridMock(formattedRows, formattedColumns);
      plugin.attach(grid as any);

      plugin.exportCsv();
      const downloadedCsv = ((downloadCsv as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0] as string).replace(
        /^\uFEFF/,
        '',
      );

      const data = plugin.export();
      const composed = plugin.formatCsv(data);

      expect(composed).toBe(downloadedCsv);
    });

    it('formatExcel() and exportExcel() produce identical XML for the same data + params', async () => {
      const { downloadExcel } = await import('./excel');
      const plugin = new ExportPlugin({ fileName: 'snap' });
      const grid = createGridMock(formattedRows, formattedColumns);
      plugin.attach(grid as any);

      plugin.exportExcel();
      const downloadedXml = (downloadExcel as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0] as string;

      const data = plugin.export();
      const composed = plugin.formatExcel(data);

      expect(composed).toBe(downloadedXml);
    });

    it('formatCsv() respects the options argument (delimiter, newline, bom)', () => {
      const plugin = new ExportPlugin();
      const grid = createGridMock(formattedRows, formattedColumns);
      plugin.attach(grid as any);

      const csv = plugin.formatCsv(
        plugin.export({ columns: ['name', 'salary'] }),
        { columns: ['name', 'salary'] },
        {
          delimiter: ';',
          newline: '\r\n',
          bom: true,
        },
      );

      expect(csv.startsWith('\uFEFF')).toBe(true);
      expect(csv).toContain('Name;Salary');
      expect(csv.split('\r\n').length).toBeGreaterThan(1);
    });

    it('formatCsv() defaults to quoting strings with special characters when quoteStrings is omitted', () => {
      const cols: ColumnConfig[] = [{ field: 'note', header: 'Note' }];
      const rows = [{ note: 'has, comma' }];
      const plugin = new ExportPlugin();
      const grid = createGridMock(rows, cols);
      plugin.attach(grid as any);

      const csv = plugin.formatCsv(plugin.export());
      expect(csv).toContain('"has, comma"');
    });

    it('formatCsv() disables quoting when quoteStrings is explicitly false', () => {
      const cols: ColumnConfig[] = [{ field: 'note', header: 'Note' }];
      const rows = [{ note: 'has, comma' }];
      const plugin = new ExportPlugin();
      const grid = createGridMock(rows, cols);
      plugin.attach(grid as any);

      const csv = plugin.formatCsv(plugin.export(), undefined, { quoteStrings: false });
      expect(csv).toContain('has, comma');
      expect(csv).not.toContain('"has, comma"');
    });

    it('getResolvedColumns() returns the columns an export would include', () => {
      const cols = [
        { field: 'a', header: 'A' },
        { field: 'b', header: 'B', hidden: true },
        { field: 'c', header: 'C' },
      ];
      const plugin = new ExportPlugin();
      const grid = createGridMock([], cols);
      plugin.attach(grid as any);

      // Default onlyVisible=true filters out hidden
      const visible = plugin.getResolvedColumns();
      expect(visible.map((c) => c.field)).toEqual(['a', 'c']);

      // Explicit columns filter is honoured
      const filtered = plugin.getResolvedColumns({ columns: ['c'] });
      expect(filtered.map((c) => c.field)).toEqual(['c']);
    });

    it('exportJson() default raw output matches JSON.stringify(export())', async () => {
      const { downloadBlob } = await import('./csv');
      const plugin = new ExportPlugin({ fileName: 'snap' });
      const grid = createGridMock(formattedRows, formattedColumns);
      plugin.attach(grid as any);

      plugin.exportJson();
      const blob = (downloadBlob as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0] as Blob;
      const text = await blob.text();

      const expected = JSON.stringify(plugin.export(), null, 2);
      expect(text).toBe(expected);
    });

    it('valueAccessor on a column is honoured during export() and not double-applied downstream', () => {
      const cols = [
        { field: 'name', header: 'Name' },
        {
          field: 'fullName',
          header: 'Full',
          valueAccessor: ({ row }: { row: Record<string, unknown> }) => `${row['first']} ${row['last']}`,
        },
      ];
      const rows = [{ name: 'A', first: 'Ada', last: 'Lovelace' }];
      const plugin = new ExportPlugin();
      const grid = createGridMock(rows, cols);
      plugin.attach(grid as any);

      const data = plugin.export();

      expect(data[0]).toEqual({ name: 'A', fullName: 'Ada Lovelace' });

      // CSV path also resolves the accessor via #buildExportData (not re-applied to synthetic rows)
      const csv = plugin.formatCsv(data);
      expect(csv).toContain('Ada Lovelace');
    });

    it('formatCsv() honours processCell on the data passed in', () => {
      const cols: ColumnConfig[] = [
        { field: 'name', header: 'Name' },
        { field: 'age', header: 'Age' },
      ];
      const rows = [{ name: 'Alice', age: 30 }];
      const plugin = new ExportPlugin();
      const grid = createGridMock(rows, cols);
      plugin.attach(grid as any);

      const csv = plugin.formatCsv(plugin.export(), {
        processCell: (v, field) => (field === 'age' ? Number(v) * 2 : v),
      });

      expect(csv).toContain('Alice,60');
    });

    it('formatExcel() honours processCell on the data passed in', () => {
      const cols: ColumnConfig[] = [
        { field: 'name', header: 'Name' },
        { field: 'age', header: 'Age' },
      ];
      const rows = [{ name: 'Alice', age: 30 }];
      const plugin = new ExportPlugin();
      const grid = createGridMock(rows, cols);
      plugin.attach(grid as any);

      const xml = plugin.formatExcel(plugin.export(), {
        processCell: (v, field) => (field === 'age' ? Number(v) * 2 : v),
      });

      expect(xml).toContain('60');
    });
  });
});
