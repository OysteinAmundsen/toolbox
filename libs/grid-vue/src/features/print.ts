/**
 * Print feature for @toolbox-web/grid-vue
 *
 * Import this module to enable the `print` prop on TbwGrid.
 * Also exports `useGridPrint()` composable for programmatic print control.
 *
 * @example
 * ```vue
 * <script setup>
 * import '@toolbox-web/grid-vue/features/print';
 * </script>
 *
 * <template>
 *   <TbwGrid print />
 * </template>
 * ```
 *
 * @example Using the composable
 * ```vue
 * <script setup>
 * import { useGridPrint } from '@toolbox-web/grid-vue/features/print';
 *
 * const { print, isPrinting } = useGridPrint();
 * </script>
 *
 * <template>
 *   <button @click="print" :disabled="isPrinting()">Print Grid</button>
 * </template>
 * ```
 *
 * @packageDocumentation
 */

import { type PrintParams, type PrintPlugin } from '@toolbox-web/grid/plugins/print';
import type { Ref } from 'vue';
import { useGridTarget, warnNoGrid, type GridTarget } from '../lib/use-grid';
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
  isReady: Ref<boolean>;
}

/**
 * Composable for programmatic print control.
 *
 * Call it in the component that renders `<TbwGrid>` (with print enabled) or in
 * any descendant of it.
 *
 * @example
 * ```vue
 * <script setup>
 * import { useGridPrint } from '@toolbox-web/grid-vue/features/print';
 *
 * const { print, isPrinting } = useGridPrint();
 *
 * async function handlePrint() {
 *   await print({ title: 'My Report', isolate: true });
 *   console.log('Print completed');
 * }
 * </script>
 *
 * <template>
 *   <button @click="handlePrint" :disabled="isPrinting()">
 *     {{ isPrinting() ? 'Printing...' : 'Print' }}
 *   </button>
 * </template>
 * ```
 * @param target - The grid to act on: a CSS selector, the `<TbwGrid>` template
 *   ref, the return value of `useGrid()`, or the grid element (or a ref or
 *   getter of one). When omitted, resolves the grid the calling component
 *   renders or is nested in.
 */
export function useGridPrint(target?: GridTarget): PrintMethods {
  const getGrid = useGridTarget(target);

  const getPlugin = (): PrintPlugin | undefined => {
    return getGrid()?.getPluginByName('print');
  };

  const warnMissing = (): void => {
    if (!getGrid()) return warnNoGrid('print', 'useGridPrint');
    console.warn(
      `[tbw-grid:print] PrintPlugin not found.\n\n` + `  → Enable print on the grid:\n` + `    <TbwGrid print />`,
    );
  };

  const isReady = useGridIsReady(getGrid);

  return {
    isReady,
    print: async (params?: PrintParams) => {
      const plugin = getPlugin();
      if (!plugin) return warnMissing();
      await plugin.print(params);
    },

    isPrinting: () => getPlugin()?.isPrinting() ?? false,
  };
}
