/**
 * Undo/Redo feature for @toolbox-web/grid-angular
 *
 * Import this module to enable the `undoRedo` input on Grid directive.
 * Also exports `injectGridUndoRedo()` for programmatic undo/redo control.
 * Requires editing feature to be enabled.
 *
 * @example
 * ```typescript
 * import '@toolbox-web/grid-angular/features/editing';
 * import '@toolbox-web/grid-angular/features/undo-redo';
 *
 * <tbw-grid [editing]="'dblclick'" [undoRedo]="true" />
 * ```
 *
 * @example Using injectGridUndoRedo
 * ```typescript
 * import { injectGridUndoRedo } from '@toolbox-web/grid-angular/features/undo-redo';
 *
 * @Component({...})
 * export class MyComponent {
 *   private undoRedo = injectGridUndoRedo();
 *
 *   undo() { this.undoRedo.undo(); }
 *   redo() { this.undoRedo.redo(); }
 * }
 * ```
 *
 * @packageDocumentation
 */

import { signal, type Signal } from '@angular/core';
import { injectGridTarget, onGridPluginReady, type GridTarget } from '@toolbox-web/grid-angular';
import '@toolbox-web/grid/features/undo-redo';
import { UndoRedoPlugin, type UndoRedoAction } from '@toolbox-web/grid/plugins/undo-redo';
export { GridUndoRedoDirective } from './grid-undo-redo.directive';
export type { _Augmentation as _UndoRedoAugmentation } from '@toolbox-web/grid/features/undo-redo';

/**
 * Undo/Redo methods returned from injectGridUndoRedo.
 *
 * Uses lazy discovery - the grid is found on first method call, not during initialization.
 */
export interface UndoRedoMethods {
  /**
   * Undo the last edit action.
   * @returns The undone action (or compound action), or null if nothing to undo
   */
  undo: () => UndoRedoAction | null;

  /**
   * Redo the last undone action.
   * @returns The redone action (or compound action), or null if nothing to redo
   */
  redo: () => UndoRedoAction | null;

  /**
   * Reactive signal indicating whether undo is available.
   * Updates automatically when edits are made, undone, redone, or history is cleared.
   *
   * @example
   * ```typescript
   * // In template:
   * // <button [disabled]="!undoRedo.canUndo()">Undo</button>
   *
   * // In computed:
   * readonly undoAvailable = computed(() => this.undoRedo.canUndo());
   * ```
   */
  canUndo: Signal<boolean>;

  /**
   * Reactive signal indicating whether redo is available.
   * Updates automatically when edits are made, undone, redone, or history is cleared.
   *
   * @example
   * ```typescript
   * // In template:
   * // <button [disabled]="!undoRedo.canRedo()">Redo</button>
   *
   * // In computed:
   * readonly redoAvailable = computed(() => this.undoRedo.canRedo());
   * ```
   */
  canRedo: Signal<boolean>;

  /**
   * Clear all undo/redo history.
   */
  clearHistory: () => void;

  /**
   * Get a copy of the current undo stack.
   */
  getUndoStack: () => UndoRedoAction[];

  /**
   * Get a copy of the current redo stack.
   */
  getRedoStack: () => UndoRedoAction[];

  /**
   * Manually record an edit action.
   * If a transaction is active, the action is buffered; otherwise it's pushed to the undo stack.
   * Pass `rowId` (since 2.6.2) — e.g. `cell-commit`'s `detail.rowId` — when the row may not be
   * in the view; otherwise it is resolved from `rowIndex`.
   */
  recordEdit: (rowIndex: number, field: string, oldValue: unknown, newValue: unknown, rowId?: string) => void;

  /**
   * Begin a transaction. All edits recorded until `endTransaction()` are grouped
   * into a single compound action for undo/redo.
   * @throws If a transaction is already active
   */
  beginTransaction: () => void;

  /**
   * End the active transaction and push the compound action to the undo stack.
   * If only one edit was recorded, it's pushed as a plain EditAction.
   * If no edits were recorded, the transaction is discarded.
   * @throws If no transaction is active
   */
  endTransaction: () => void;

  /**
   * Signal indicating if grid is ready.
   */
  isReady: Signal<boolean>;
}

/**
 * Angular inject function for programmatic undo/redo control.
 *
 * Uses **lazy grid discovery** - the grid element is found when methods are called,
 * not during initialization.
 *
 * @example
 * ```typescript
 * import { Component } from '@angular/core';
 * import { Grid } from '@toolbox-web/grid-angular';
 * import '@toolbox-web/grid-angular/features/editing';
 * import '@toolbox-web/grid-angular/features/undo-redo';
 * import { injectGridUndoRedo } from '@toolbox-web/grid-angular/features/undo-redo';
 *
 * @Component({
 *   selector: 'app-my-grid',
 *   imports: [Grid],
 *   template: `
 *     <button (click)="undoRedo.undo()" [disabled]="!undoRedo.canUndo()">Undo</button>
 *     <button (click)="undoRedo.redo()" [disabled]="!undoRedo.canRedo()">Redo</button>
 *     <tbw-grid [rows]="rows" [editing]="'dblclick'" [undoRedo]="true"></tbw-grid>
 *   `
 * })
 * export class MyGridComponent {
 *   undoRedo = injectGridUndoRedo();
 * }
 * ```
 *
 * @param target - The grid to act on: a CSS selector (scoped to the component),
 *   the grid element, an `ElementRef`, the `Grid` directive, or a `Signal` of
 *   one such as `viewChild(Grid)`. Defaults to `'tbw-grid'` (first grid in the
 *   component).
 */
export function injectGridUndoRedo(target: GridTarget = 'tbw-grid'): UndoRedoMethods {
  const isReady = signal(false);

  // Reactive undo/redo availability signals
  const canUndoSignal = signal(false);
  const canRedoSignal = signal(false);

  /**
   * Sync canUndo/canRedo signals with the current plugin state.
   */
  const syncSignals = (): void => {
    const plugin = getPlugin();
    if (plugin) {
      canUndoSignal.set(plugin.canUndo());
      canRedoSignal.set(plugin.canRedo());
    }
  };

  // The plugin emits `history-change` on every undo/redo stack mutation.
  const getGrid = injectGridTarget(target, (grid) => {
    const unsub = grid.on('history-change', syncSignals);
    const cancel = onGridPluginReady(grid, 'undoRedo', () => {
      isReady.set(true);
      syncSignals();
    });
    return () => {
      unsub();
      cancel();
      isReady.set(false);
      canUndoSignal.set(false);
      canRedoSignal.set(false);
    };
  });

  const getPlugin = (): UndoRedoPlugin | undefined => {
    return getGrid()?.getPluginByName('undoRedo') as UndoRedoPlugin | undefined;
  };

  return {
    isReady: isReady.asReadonly(),
    canUndo: canUndoSignal.asReadonly(),
    canRedo: canRedoSignal.asReadonly(),

    undo: () => {
      const plugin = getPlugin();
      if (!plugin) {
        console.warn(
          `[tbw-grid:undoRedo] UndoRedoPlugin not found.\n\n` +
            `  → Enable undo/redo on the grid:\n` +
            `    <tbw-grid [editing]="'dblclick'" [undoRedo]="true" />`,
        );
        return null;
      }
      const result = plugin.undo();
      syncSignals();
      return result;
    },

    redo: () => {
      const plugin = getPlugin();
      if (!plugin) {
        console.warn(
          `[tbw-grid:undoRedo] UndoRedoPlugin not found.\n\n` +
            `  → Enable undo/redo on the grid:\n` +
            `    <tbw-grid [editing]="'dblclick'" [undoRedo]="true" />`,
        );
        return null;
      }
      const result = plugin.redo();
      syncSignals();
      return result;
    },

    clearHistory: () => {
      const plugin = getPlugin();
      if (!plugin) {
        console.warn(
          `[tbw-grid:undoRedo] UndoRedoPlugin not found.\n\n` +
            `  → Enable undo/redo on the grid:\n` +
            `    <tbw-grid [editing]="'dblclick'" [undoRedo]="true" />`,
        );
        return;
      }
      plugin.clearHistory();
      syncSignals();
    },

    getUndoStack: () => getPlugin()?.getUndoStack() ?? [],

    getRedoStack: () => getPlugin()?.getRedoStack() ?? [],

    recordEdit: (rowIndex: number, field: string, oldValue: unknown, newValue: unknown, rowId?: string) => {
      const plugin = getPlugin();
      if (!plugin) {
        console.warn(
          `[tbw-grid:undoRedo] UndoRedoPlugin not found.\n\n` +
            `  → Enable undo/redo on the grid:\n` +
            `    <tbw-grid [editing]="'dblclick'" [undoRedo]="true" />`,
        );
        return;
      }
      plugin.recordEdit(rowIndex, field, oldValue, newValue, rowId);
      syncSignals();
    },

    beginTransaction: () => {
      const plugin = getPlugin();
      if (!plugin) {
        console.warn(
          `[tbw-grid:undoRedo] UndoRedoPlugin not found.\n\n` +
            `  → Enable undo/redo on the grid:\n` +
            `    <tbw-grid [editing]="'dblclick'" [undoRedo]="true" />`,
        );
        return;
      }
      plugin.beginTransaction();
    },

    endTransaction: () => {
      const plugin = getPlugin();
      if (!plugin) {
        console.warn(
          `[tbw-grid:undoRedo] UndoRedoPlugin not found.\n\n` +
            `  → Enable undo/redo on the grid:\n` +
            `    <tbw-grid [editing]="'dblclick'" [undoRedo]="true" />`,
        );
        return;
      }
      plugin.endTransaction();
      syncSignals();
    },
  };
}
