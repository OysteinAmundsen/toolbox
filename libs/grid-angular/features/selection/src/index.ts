/**
 * Selection feature for @toolbox-web/grid-angular
 *
 * Import this module to enable the `selection` input on Grid directive.
 * Also exports `injectGridSelection()` for programmatic selection control.
 *
 * @example
 * ```typescript
 * import '@toolbox-web/grid-angular/features/selection';
 *
 * <tbw-grid [selection]="'range'" />
 * ```
 *
 * @example Using injectGridSelection
 * ```typescript
 * import { injectGridSelection } from '@toolbox-web/grid-angular/features/selection';
 *
 * @Component({...})
 * export class MyComponent {
 *   private selection = injectGridSelection<Employee>();
 *
 *   selectAll() {
 *     this.selection.selectAll();
 *   }
 *
 *   getSelected() {
 *     return this.selection.getSelection();
 *   }
 * }
 * ```
 *
 * @packageDocumentation
 */

import { signal, type Signal } from '@angular/core';
import { injectGridTarget, onGridPluginReady, type GridTarget } from '@toolbox-web/grid-angular';
import '@toolbox-web/grid/features/selection';
import {
  SelectionPlugin,
  type CellRange,
  type SelectionChangeDetail,
  type SelectionResult,
} from '@toolbox-web/grid/plugins/selection';
export { GridSelectionDirective } from './grid-selection.directive';
export type { _Augmentation as _SelectionAugmentation } from '@toolbox-web/grid/features/selection';

/**
 * Selection methods returned from injectGridSelection.
 *
 * Uses lazy discovery - the grid is found on first method call, not during initialization.
 * This ensures it works with lazy-rendered tabs, conditional rendering, etc.
 */
export interface SelectionMethods<TRow = unknown> {
  /**
   * Select all selectable rows (row mode) or one range over every row and all
   * non-hidden columns (range mode).
   * Array modes use their row/range axis.
   */
  selectAll: () => void;

  /**
   * Clear all selection.
   */
  clearSelection: () => void;

  /**
   * Get the current selection state (imperative, point-in-time snapshot).
   * For reactive selection state, use the `selection` signal instead.
   */
  getSelection: () => SelectionResult | null;

  /**
   * Check if a specific cell is selected.
   */
  isCellSelected: (row: number, col: number) => boolean;

  /**
   * Set selection ranges programmatically.
   */
  setRanges: (ranges: CellRange[]) => void;

  /**
   * Get actual row objects for the current selection (imperative, point-in-time
   * snapshot). Works in all selection modes (row, cell, range) — resolves
   * indices against the grid's processed (sorted/filtered) rows.
   *
   * For reactive selected rows, use the `selectedRows` signal instead.
   */
  getSelectedRows: () => TRow[];

  /**
   * Reactive selection state. Updates automatically whenever the selection changes.
   * Null when no SelectionPlugin is active or no selection has been made yet.
   *
   * @example
   * ```typescript
   * readonly selection = injectGridSelection();
   *
   * // In template:
   * // {{ selection.selection()?.ranges?.length ?? 0 }} cells selected
   *
   * // In computed:
   * readonly hasSelection = computed(() => (this.selection.selection()?.ranges?.length ?? 0) > 0);
   * ```
   */
  selection: Signal<SelectionResult | null>;

  /**
   * Reactive selected row indices (sorted ascending). Updates automatically.
   * Convenience signal for row-mode selection — returns `[]` in cell/range modes
   * or when nothing is selected.
   *
   * **Prefer `selectedRows`** for getting actual row objects — it handles
   * index-to-object resolution correctly regardless of sorting/filtering.
   *
   * @example
   * ```typescript
   * readonly selection = injectGridSelection();
   *
   * // In template:
   * // {{ selection.selectedRowIndices().length }} rows selected
   * ```
   */
  selectedRowIndices: Signal<number[]>;

  /**
   * Reactive selected row objects. Updates automatically whenever the selection changes.
   * Works in all selection modes (row, cell, range) — returns the actual row objects
   * from the grid's processed (sorted/filtered) rows.
   *
   * This is the recommended way to get selected rows. Unlike manual index mapping,
   * it correctly resolves rows even when the grid is sorted or filtered.
   *
   * @example
   * ```typescript
   * readonly selection = injectGridSelection<Employee>();
   *
   * // In template:
   * // {{ selection.selectedRows().length }} rows selected
   *
   * // In computed:
   * readonly hasSelection = computed(() => this.selection.selectedRows().length > 0);
   * ```
   */
  selectedRows: Signal<TRow[]>;

  /**
   * Signal indicating if grid is ready.
   * The grid is discovered lazily, so this updates when first method call succeeds.
   */
  isReady: Signal<boolean>;
}

/**
 * Angular inject function for programmatic selection control.
 *
 * Uses **lazy grid discovery** - the grid element is found when methods are called,
 * not during initialization. This ensures it works reliably with:
 * - Lazy-rendered tabs
 * - Conditional rendering (*ngIf)
 * - Dynamic component loading
 *
 * @example
 * ```typescript
 * import { Component } from '@angular/core';
 * import { Grid } from '@toolbox-web/grid-angular';
 * import '@toolbox-web/grid-angular/features/selection';
 * import { injectGridSelection } from '@toolbox-web/grid-angular/features/selection';
 *
 * @Component({
 *   selector: 'app-my-grid',
 *   imports: [Grid],
 *   template: `
 *     <button (click)="handleSelectAll()">Select All</button>
 *     <tbw-grid [rows]="rows" [selection]="'range'"></tbw-grid>
 *   `
 * })
 * export class MyGridComponent {
 *   selection = injectGridSelection();
 *
 *   handleSelectAll() {
 *     this.selection.selectAll();
 *   }
 *
 *   getSelectedRows() {
 *     const selection = this.selection.getSelection();
 *     if (!selection) return [];
 *     // Derive rows from selection.ranges as needed
 *   }
 * }
 * ```
 *
 * @param target - The grid to act on: a CSS selector (scoped to the component),
 *   the grid element, an `ElementRef`, the `Grid` directive, or a `Signal` of
 *   one such as `viewChild(Grid)`. Defaults to `'tbw-grid'` (first grid in the
 *   component).
 */
export function injectGridSelection<TRow = unknown>(target: GridTarget = 'tbw-grid'): SelectionMethods<TRow> {
  const isReady = signal(false);

  // Reactive selection state
  const selectionSignal = signal<SelectionResult | null>(null);
  const selectedRowIndicesSignal = signal<number[]>([]);
  const selectedRowsSignal = signal<TRow[]>([]);

  /**
   * Refresh the reactive signals from the plugin. `mode` may be a single mode
   * or an array (multi-mode selection); falls back to the plugin's config.
   */
  const sync = (mode?: SelectionChangeDetail['mode']): void => {
    const plugin = getPlugin();
    if (!plugin) return;
    const resolvedMode = mode ?? ((plugin as any).config?.mode as SelectionChangeDetail['mode'] | undefined);
    const isRowMode = Array.isArray(resolvedMode) ? resolvedMode.includes('row') : resolvedMode === 'row';
    selectionSignal.set(plugin.getSelection());
    selectedRowIndicesSignal.set(isRowMode ? plugin.getSelectedRowIndices() : []);
    selectedRowsSignal.set(plugin.getSelectedRows<TRow>());
  };

  // Bound to whichever grid the target resolves to; rebinding resets the state.
  const getGrid = injectGridTarget<TRow>(target, (grid) => {
    const unsub = grid.on('selection-change', (detail: unknown) => sync((detail as SelectionChangeDetail).mode));
    const cancel = onGridPluginReady(grid, 'selection', () => {
      isReady.set(true);
      sync();
    });
    return () => {
      unsub();
      cancel();
      isReady.set(false);
      selectionSignal.set(null);
      selectedRowIndicesSignal.set([]);
      selectedRowsSignal.set([]);
    };
  });

  const getPlugin = (): SelectionPlugin | undefined => {
    return getGrid()?.getPluginByName('selection') as SelectionPlugin | undefined;
  };

  return {
    isReady: isReady.asReadonly(),
    selection: selectionSignal.asReadonly(),
    selectedRowIndices: selectedRowIndicesSignal.asReadonly(),
    selectedRows: selectedRowsSignal.asReadonly(),

    selectAll: () => {
      const plugin = getPlugin();
      if (!plugin) {
        console.warn(
          `[tbw-grid:selection] SelectionPlugin not found.\n\n` +
            `  → Enable selection on the grid:\n` +
            `    <tbw-grid [selection]="'range'" />`,
        );
        return;
      }
      plugin.selectAll();
    },

    clearSelection: () => {
      getPlugin()?.clearSelection();
    },

    getSelection: () => {
      return getPlugin()?.getSelection() ?? null;
    },

    isCellSelected: (row: number, col: number) => {
      return getPlugin()?.isCellSelected(row, col) ?? false;
    },

    setRanges: (ranges: CellRange[]) => {
      getPlugin()?.setRanges(ranges);
    },

    getSelectedRows: () => {
      return getPlugin()?.getSelectedRows<TRow>() ?? [];
    },
  };
}
