/**
 * Print feature for @toolbox-web/grid-react
 *
 * Import this module to enable the `print` prop on DataGrid.
 * Also exports `useGridPrint()` hook for programmatic print control.
 *
 * @example
 * ```tsx
 * import '@toolbox-web/grid-react/features/print';
 *
 * <DataGrid print />
 * ```
 *
 * @example Using the hook
 * ```tsx
 * import { useGridPrint } from '@toolbox-web/grid-react/features/print';
 *
 * function PrintButton() {
 *   const { print, isPrinting } = useGridPrint();
 *
 *   return (
 *     <button onClick={() => print()} disabled={isPrinting()}>
 *       {isPrinting() ? 'Printing...' : 'Print'}
 *     </button>
 *   );
 * }
 * ```
 *
 * @packageDocumentation
 */

import { type PrintParams, type PrintPlugin } from '@toolbox-web/grid/plugins/print';
import { useCallback, useContext } from 'react';
import { GridElementContext, useGridTarget, type GridTarget } from '../lib/grid-element-context';
import { useGridIsReady } from '../lib/use-grid-is-ready';

// Delegate to core feature registration
import '@toolbox-web/grid/features/print';
// Named type re-export surfaces the core `FeatureConfig` augmentation to dist
// consumers — a bare side-effect import alone is stripped from the emitted
// `.d.ts`. See `.github/knowledge/adapters.md`.
export type { _Augmentation as _PrintAugmentation } from '@toolbox-web/grid/features/print';

/**
 * Print methods returned from useGridPrint.
 */
export interface PrintMethods {
  /**
   * Print the grid.
   * Opens browser print dialog after preparing the grid for printing.
   * @param params - Optional print parameters
   */
  print: (params?: PrintParams) => Promise<void>;

  /**
   * Check if a print operation is currently in progress.
   */
  isPrinting: () => boolean;

  /**
   * Whether the grid has finished its first render.
   *
   * @since 2.5.0
   */
  isReady: boolean;
}

/**
 * Hook for programmatic print control.
 *
 * Print must be enabled on the target grid. When used outside the DataGrid
 * subtree, pass the grid's ref or selector as `target`.
 *
 * @example
 * ```tsx
 * import { useGridPrint } from '@toolbox-web/grid-react/features/print';
 *
 * function PrintToolbar() {
 *   const { print, isPrinting } = useGridPrint();
 *
 *   const handlePrint = async () => {
 *     await print({ title: 'My Report', isolate: true });
 *     console.log('Print dialog closed');
 *   };
 *
 *   return (
 *     <button onClick={handlePrint} disabled={isPrinting()}>
 *       {isPrinting() ? 'Printing...' : 'Print Report'}
 *     </button>
 *   );
 * }
 * ```
 * @param target - Optional CSS selector, grid element, ref, or `DataGridRef`.
 *   When omitted, the hook uses the nearest `<DataGrid>` context.
 */
export function useGridPrint<TRow = unknown>(target?: GridTarget<TRow>): PrintMethods {
  const gridRef = useContext(GridElementContext);
  const { getGrid } = useGridTarget(target, gridRef);

  const getPlugin = useCallback((): PrintPlugin | undefined => {
    return getGrid()?.getPluginByName('print');
  }, [getGrid]);

  const isReady = useGridIsReady(getGrid);

  const print = useCallback(
    async (params?: PrintParams) => {
      const plugin = getPlugin();
      if (!plugin) {
        console.warn(
          `[tbw-grid:print] PrintPlugin not found.\n\n` + `  → Enable print on the grid:\n` + `    <DataGrid print />`,
        );
        return;
      }
      await plugin.print(params);
    },
    [getPlugin],
  );

  const isPrinting = useCallback(() => getPlugin()?.isPrinting() ?? false, [getPlugin]);

  return { print, isPrinting, isReady };
}
