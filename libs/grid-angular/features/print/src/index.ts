/**
 * Print feature for @toolbox-web/grid-angular
 *
 * Import this module to enable the `print` input on Grid directive.
 * Also exports `injectGridPrint()` for programmatic print control.
 *
 * @example
 * ```typescript
 * import '@toolbox-web/grid-angular/features/print';
 *
 * <tbw-grid [print]="true" />
 * ```
 *
 * @example Using injectGridPrint
 * ```typescript
 * import { injectGridPrint } from '@toolbox-web/grid-angular/features/print';
 *
 * @Component({...})
 * export class MyComponent {
 *   private gridPrint = injectGridPrint();
 *
 *   printReport() {
 *     this.gridPrint.print({ title: 'My Report' });
 *   }
 * }
 * ```
 *
 * @packageDocumentation
 */

import { signal, type Signal } from '@angular/core';
import { injectGridTarget, onGridPluginReady, type GridTarget } from '@toolbox-web/grid-angular';
import '@toolbox-web/grid/features/print';
import { PrintPlugin, type PrintParams } from '@toolbox-web/grid/plugins/print';
export { GridPrintDirective } from './grid-print.directive';
export type { _Augmentation as _PrintAugmentation } from '@toolbox-web/grid/features/print';

/**
 * Print methods returned from injectGridPrint.
 *
 * Uses lazy discovery - the grid is found on first method call, not during initialization.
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
   * Signal indicating if grid is ready.
   */
  isReady: Signal<boolean>;
}

/**
 * Angular inject function for programmatic print control.
 *
 * Uses **lazy grid discovery** - the grid element is found when methods are called,
 * not during initialization.
 *
 * @example
 * ```typescript
 * import { Component } from '@angular/core';
 * import { Grid } from '@toolbox-web/grid-angular';
 * import '@toolbox-web/grid-angular/features/print';
 * import { injectGridPrint } from '@toolbox-web/grid-angular/features/print';
 *
 * @Component({
 *   selector: 'app-my-grid',
 *   imports: [Grid],
 *   template: `
 *     <button (click)="handlePrint()" [disabled]="gridPrint.isPrinting()">
 *       {{ gridPrint.isPrinting() ? 'Printing...' : 'Print' }}
 *     </button>
 *     <tbw-grid [rows]="rows" [print]="true"></tbw-grid>
 *   `
 * })
 * export class MyGridComponent {
 *   gridPrint = injectGridPrint();
 *
 *   async handlePrint() {
 *     await this.gridPrint.print({ title: 'Employee Report', isolate: true });
 *     console.log('Print dialog closed');
 *   }
 * }
 * ```
 *
 * @param target - The grid to act on: a CSS selector (scoped to the component),
 *   the grid element, an `ElementRef`, the `Grid` directive, or a `Signal` of
 *   one such as `viewChild(Grid)`. Defaults to `'tbw-grid'` (first grid in the
 *   component).
 */
export function injectGridPrint(target: GridTarget = 'tbw-grid'): PrintMethods {
  const isReady = signal(false);

  const getGrid = injectGridTarget(target, (grid) => {
    const cancel = onGridPluginReady(grid, 'print', () => isReady.set(true));
    return () => {
      cancel();
      isReady.set(false);
    };
  });

  const getPlugin = (): PrintPlugin | undefined => {
    return getGrid()?.getPluginByName('print') as PrintPlugin | undefined;
  };

  return {
    isReady: isReady.asReadonly(),

    print: async (params?: PrintParams) => {
      const plugin = getPlugin();
      if (!plugin) {
        console.warn(
          `[tbw-grid:print] PrintPlugin not found.\n\n` +
            `  → Enable print on the grid:\n` +
            `    <tbw-grid [print]="true" />`,
        );
        return;
      }
      await plugin.print(params);
    },

    isPrinting: () => getPlugin()?.isPrinting() ?? false,
  };
}
