/**
 * Export feature for @toolbox-web/grid-vue
 *
 * Import this module to enable the `export` prop on TbwGrid.
 * Also exports `useGridExport()` composable for programmatic export control.
 *
 * @example
 * ```vue
 * <script setup>
 * import '@toolbox-web/grid-vue/features/export';
 * </script>
 *
 * <template>
 *   <TbwGrid export />
 * </template>
 * ```
 *
 * @example Using the composable
 * ```vue
 * <script setup>
 * import { useGridExport } from '@toolbox-web/grid-vue/features/export';
 *
 * const { exportToCsv, exportToExcel, exportToJson } = useGridExport();
 *
 * function handleExport() {
 *   exportToCsv('employees.csv');
 * }
 * </script>
 * ```
 *
 * @packageDocumentation
 */

import { type ExportFormat, type ExportParams, type ExportPlugin } from '@toolbox-web/grid/plugins/export';
import type { Ref } from 'vue';
import { useGridTarget, warnNoGrid, type GridTarget } from '../lib/use-grid';
import { useGridIsReady } from '../lib/use-grid-is-ready';

// Delegate to core feature registration
import '@toolbox-web/grid/features/export';
// Named type re-export surfaces the core `FeatureConfig` augmentation to dist
// consumers — a bare side-effect import alone is stripped from the emitted
// `.d.ts`. See `.github/knowledge/adapters.md`.
export type { _Augmentation as _ExportAugmentation } from '@toolbox-web/grid/features/export';

/**
 * Export methods returned from useGridExport.
 */
export interface ExportMethods {
  /**
   * Export grid data to CSV file.
   * @param filename - Optional filename (defaults to 'export.csv')
   * @param params - Optional export parameters
   */
  exportToCsv: (filename?: string, params?: Partial<ExportParams>) => void;

  /**
   * Export grid data to Excel file (XML Spreadsheet format).
   * @param filename - Optional filename (defaults to 'export.xlsx')
   * @param params - Optional export parameters
   */
  exportToExcel: (filename?: string, params?: Partial<ExportParams>) => void;

  /**
   * Export grid data to JSON file.
   * @param filename - Optional filename (defaults to 'export.json')
   * @param params - Optional export parameters
   */
  exportToJson: (filename?: string, params?: Partial<ExportParams>) => void;

  /**
   * Check if an export is currently in progress.
   */
  isExporting: () => boolean;

  /**
   * Get information about the last export.
   */
  getLastExport: () => { format: ExportFormat; timestamp: Date } | null;

  /**
   * Whether the grid has finished its first render.
   *
   * @since 2.5.0
   */
  isReady: Ref<boolean>;
}

/**
 * Composable for programmatic export control.
 *
 * Call it in the component that renders `<TbwGrid>` (with the export feature
 * enabled) or in any descendant of it.
 *
 * @example
 * ```vue
 * <script setup>
 * import { useGridExport } from '@toolbox-web/grid-vue/features/export';
 *
 * const { exportToCsv, exportToExcel, isExporting } = useGridExport();
 *
 * async function handleExport(format: 'csv' | 'excel' | 'json') {
 *   if (isExporting()) return; // Prevent concurrent exports
 *
 *   switch (format) {
 *     case 'csv': exportToCsv('data.csv'); break;
 *     case 'excel': exportToExcel('data.xlsx'); break;
 *     case 'json': exportToJson('data.json'); break;
 *   }
 * }
 * </script>
 * ```
 * @param target - The grid to act on: a CSS selector, the `<TbwGrid>` template
 *   ref, the return value of `useGrid()`, or the grid element (or a ref or
 *   getter of one). When omitted, resolves the grid the calling component
 *   renders or is nested in.
 */
export function useGridExport(target?: GridTarget): ExportMethods {
  const getGrid = useGridTarget(target);

  const getPlugin = (): ExportPlugin | undefined => {
    return getGrid()?.getPluginByName('export');
  };

  const warnMissing = (): void => {
    if (!getGrid()) return warnNoGrid('export', 'useGridExport');
    console.warn(
      `[tbw-grid:export] ExportPlugin not found.\n\n` +
        `  → Enable export on the grid:\n` +
        `    <TbwGrid :export="true" />`,
    );
  };

  const isReady = useGridIsReady(getGrid);

  return {
    isReady,
    exportToCsv: (filename?: string, params?: Partial<ExportParams>) => {
      const plugin = getPlugin();
      if (!plugin) return warnMissing();
      plugin.exportCsv({ ...params, fileName: filename ?? params?.fileName ?? 'export.csv' });
    },

    exportToExcel: (filename?: string, params?: Partial<ExportParams>) => {
      const plugin = getPlugin();
      if (!plugin) return warnMissing();
      plugin.exportExcel({ ...params, fileName: filename ?? params?.fileName ?? 'export.xlsx' });
    },

    exportToJson: (filename?: string, params?: Partial<ExportParams>) => {
      const plugin = getPlugin();
      if (!plugin) return warnMissing();
      plugin.exportJson({ ...params, fileName: filename ?? params?.fileName ?? 'export.json' });
    },

    isExporting: () => {
      return getPlugin()?.isExporting() ?? false;
    },

    getLastExport: () => {
      return getPlugin()?.getLastExport() ?? null;
    },
  };
}
