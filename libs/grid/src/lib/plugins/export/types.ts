/**
 * Export Plugin Types
 *
 * Type definitions for the data export feature.
 */

import type { HeaderRowCell, HeaderRowContribution } from '../../core/plugin/types';

/**
 * Supported export file formats.
 *
 * | Format   | Output | Notes |
 * |----------|--------|-------|
 * | `'csv'`  | Comma-separated values (`.csv`) | Plain text, universally supported. Large datasets export fast. |
 * | `'excel'`| Excel workbook (`.xlsx`) | Preserves column types and headers. Requires a serializer that can produce OOXML. |
 * | `'json'` | JSON array (`.json`) | Exports row objects as-is; useful for programmatic consumption or re-import. |
 * @since 0.1.1
 */
export type ExportFormat = 'csv' | 'excel' | 'json';

/**
 * Controls how cell values are produced for export.
 *
 * - `'raw'` — underlying values straight from the row (i.e. what
 *   `resolveCellValue` returns). No display formatting applied. Use when you
 *   want underlying typed values (Dates stay Dates, numbers stay numbers) —
 *   ideal for handing rows to a third-party serializer. **This matches the
 *   behavior of today's `exportCsv` / `exportExcel` / `exportJson`.**
 *
 * - `'formatted'` — applies display formatting where available: column-type
 *   default formatter → `column.format(value, row)`. When a format function
 *   is found the result is coerced to `string` (the same string the cell
 *   renders); for typed columns without a custom `format` the value may stay
 *   typed (e.g. boolean columns coerce to `true`/`false`, date columns use
 *   `formatDateValue`). `processCell` runs **last** and may return any type,
 *   so the final cell value is `processCell(formattedValue, ...)` when one
 *   is provided.
 *
 * Default: `'raw'` — preserves current export behavior exactly. Opt in to
 * displayed values per call with `{ mode: 'formatted' }`.
 * @since 2.4.0
 */
export type ExportMode = 'raw' | 'formatted';

/**
 * Configuration options for the export plugin
 *
 * @since 0.1.1
 */
export interface ExportConfig {
  /** Default file name for exports (default: 'export') */
  fileName?: string;
  /** Include column headers in export (default: true) */
  includeHeaders?: boolean;
  /** Export only visible columns (default: true) */
  onlyVisible?: boolean;
  /**
   * Export only the rows touched by the current SelectionPlugin selection — row, cell or
   * range mode. Exports every row when nothing is selected or SelectionPlugin is absent.
   * (default: false)
   */
  onlySelected?: boolean;
}

/**
 * Parameters for a specific export operation
 *
 * @since 0.1.1
 */
export interface ExportParams {
  /** Export format */
  format: ExportFormat;
  /** File name for the export (without extension) */
  fileName?: string;
  /**
   * Override the file extension for Excel export.
   *
   * Defaults to `'.xls'` so the file opens in Excel on most operating systems.
   * Set to `'.xml'` to avoid Excel's "format mismatch" warning — but note
   * that `.xml` files open in a browser by default on most systems.
   *
   * Only applies to Excel format exports.
   */
  fileExtension?: string;
  /** Specific column fields to export */
  columns?: string[];
  /** Specific row indices to export */
  rowIndices?: number[];
  /** Include column headers in export */
  includeHeaders?: boolean;
  /** Custom cell value processor */
  processCell?: (value: any, field: string, row: any) => any;
  /** Custom header processor */
  processHeader?: (header: string, field: string) => string;
  /**
   * Custom processor for cells in **plugin-contributed header rows** (e.g. the
   * column-group header row above the leaf headers). Runs once per cell.
   *
   * Return `null` to blank a cell (its `span` is preserved so neighbours stay
   * aligned). If **every** cell in a row is blank after processing, the
   * entire row is dropped from the output. Return the same `cell` unchanged
   * to keep it as-is.
   *
   * @param cell  - The contributed cell (`label`, `span`, optional `source`).
   * @param rowIndex - 0-based index of the contributed row (top-down).
   * @since 2.10.0
   */
  processHeaderRow?: (cell: HeaderRowCell, rowIndex: number) => HeaderRowCell | null;
  /**
   * Controls how cell values are produced. See {@link ExportMode}.
   *
   * Default: `'raw'` — preserves current behaviour (passthrough + `processCell`).
   * Use `'formatted'` to apply column-type defaults and `column.format` so the
   * output mirrors what the grid displays.
   */
  mode?: ExportMode;
  /** Excel style configuration (only applies to Excel export) */
  excelStyles?: ExcelStyleConfig;
  /**
   * Plugin-contributed extra header rows that sit **above** the leaf header
   * row. Normally populated automatically from the `'collectHeaderRows'`
   * broadcast in `ExportPlugin.export*()`; you only set it manually when
   * calling the pure formatters ({@link ExportPlugin.formatCsv} /
   * {@link ExportPlugin.formatExcel}) with pre-built row data.
   *
   * Ignored when `includeHeaders` is `false`.
   * @since 2.10.0
   */
  headerRows?: HeaderRowContribution[];
}

// #region Excel Style Types

/**
 * Configuration for styled Excel export.
 *
 * Controls header styles, per-column and per-cell formatting,
 * column widths, and auto-fit behavior in Excel XML output.
 * @since 2.0.0
 */
export interface ExcelStyleConfig {
  /** Style applied to all header cells */
  headerStyle?: ExcelCellStyle;
  /**
   * Style applied to cells in **plugin-contributed header rows** (e.g. the
   * column-group header row). Falls back to `headerStyle` when omitted.
   *
   * Use this to visually distinguish group/super headers from leaf headers
   * (e.g. heavier weight, larger font, accent fill).
   * @since 2.10.0
   */
  groupHeaderStyle?: ExcelCellStyle;
  /** Default style for all data cells */
  defaultStyle?: ExcelCellStyle;
  /** Per-column style overrides (keyed by field name) */
  columnStyles?: Record<string, ExcelCellStyle>;
  /** Callback for per-cell dynamic styling */
  cellStyle?: (value: unknown, field: string, row: unknown) => ExcelCellStyle | undefined;
  /** Column width overrides in characters (keyed by field name) */
  columnWidths?: Record<string, number>;
  /** Auto-fit column widths based on content (default: false) */
  autoFitColumns?: boolean;
}

/**
 * Style definition for an Excel cell.
 *
 * @since 2.0.0
 */
export interface ExcelCellStyle {
  /** Font configuration */
  font?: {
    name?: string;
    size?: number;
    bold?: boolean;
    italic?: boolean;
    color?: string;
  };
  /** Fill / background color */
  fill?: {
    color: string;
    pattern?: 'Solid' | 'None';
  };
  /** Number format string (Excel format codes) */
  numberFormat?: string;
  /** Text alignment */
  alignment?: {
    horizontal?: 'Left' | 'Center' | 'Right';
    vertical?: 'Top' | 'Center' | 'Bottom';
    wrapText?: boolean;
  };
  /** Cell borders */
  borders?: {
    top?: ExcelBorder;
    bottom?: ExcelBorder;
    left?: ExcelBorder;
    right?: ExcelBorder;
  };
}

/**
 * Border definition for an Excel cell edge.
 *
 * @since 2.0.0
 */
export interface ExcelBorder {
  style: 'Thin' | 'Medium' | 'Thick';
  color?: string;
}

// #endregion

/** Internal state managed by the export plugin */
export interface ExportState {
  /** Whether an export is currently in progress */
  isExporting: boolean;
  /** Information about the last export */
  lastExport: { format: ExportFormat; timestamp: Date } | null;
}

/**
 * Event detail emitted when export completes
 *
 * @since 0.1.1
 */
export interface ExportCompleteDetail {
  /** Format of the export */
  format: ExportFormat;
  /** File name of the export */
  fileName: string;
  /** Number of rows exported */
  rowCount: number;
  /** Number of columns exported */
  columnCount: number;
}

// Module Augmentation - Register plugin name for type-safe getPluginByName()
declare module '../../core/types' {
  interface DataGridEventMap {
    /** Fired when an export operation completes. Provides the format, filename, and row/column counts. @group Export Events */
    'export-complete': ExportCompleteDetail;
  }

  interface PluginNameMap {
    export: import('./export-plugin').ExportPlugin;
  }
}
