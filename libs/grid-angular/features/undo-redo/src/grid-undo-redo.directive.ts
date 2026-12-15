/**
 * `GridUndoRedoDirective` — owns `[undoRedo]`, `(tbwUndo)`, `(tbwRedo)`, `(historyChange)` and the
 * deprecated `(undo)` / `(redo)` on `<tbw-grid>`. See `GridFilteringDirective` for the full rationale.
 *
 * @category Directive
 */
import { Directive, ElementRef, inject, input, OnDestroy, OnInit, output } from '@angular/core';
import type { DataGridElement } from '@toolbox-web/grid';
import { claimEvent, registerFeatureClaim, unclaimEvent, unregisterFeatureClaim } from '@toolbox-web/grid-angular';
import type { HistoryChangeDetail, UndoRedoConfig, UndoRedoDetail } from '@toolbox-web/grid/plugins/undo-redo';

/**
 * Owns the binding(s) `[undoRedo], [tbwUndo], [tbwRedo], [historyChange]` (and the deprecated
 * `[undo], [redo]`) on `<tbw-grid>` for the matching feature plugin. See `GridFilteringDirective`
 * for the full rationale.
 *
 * @category Directive
 */
@Directive({
  selector:
    'tbw-grid[undoRedo], tbw-grid[tbwUndo], tbw-grid[tbwRedo], tbw-grid[undo], tbw-grid[redo], tbw-grid[historyChange]',
  standalone: true,
})
export class GridUndoRedoDirective implements OnInit, OnDestroy {
  private readonly elementRef = inject(ElementRef<DataGridElement>);

  readonly undoRedo = input<boolean | UndoRedoConfig>();
  /**
   * Emitted once per undo with the unwrapped {@link UndoRedoDetail}.
   *
   * Named `tbwUndo` (not `undo`) because Angular binds `(undo)` as a native DOM listener too,
   * so that handler additionally receives the grid's `CustomEvent`.
   *
   * @example
   * ```html
   * <tbw-grid [undoRedo]="true" (tbwUndo)="onUndo($event)">...</tbw-grid>
   * ```
   * @since 2.7.1
   */
  readonly tbwUndo = output<UndoRedoDetail>();
  /**
   * Emitted once per redo with the unwrapped {@link UndoRedoDetail}.
   *
   * Named `tbwRedo` (not `redo`) for the same reason as `tbwUndo`.
   *
   * @example
   * ```html
   * <tbw-grid [undoRedo]="true" (tbwRedo)="onRedo($event)">...</tbw-grid>
   * ```
   * @since 2.7.1
   */
  readonly tbwRedo = output<UndoRedoDetail>();
  /**
   * @deprecated Use `(tbwUndo)`. Angular also binds `(undo)` as a native DOM listener, so the
   * handler additionally receives the grid's `CustomEvent`.
   */
  readonly undo = output<UndoRedoDetail>();
  /**
   * @deprecated Use `(tbwRedo)`. Angular also binds `(redo)` as a native DOM listener, so the
   * handler additionally receives the grid's `CustomEvent`.
   */
  readonly redo = output<UndoRedoDetail>();
  /**
   * Fired whenever the undo/redo history changes (edit recorded, undo, redo, history cleared).
   * @since 2.6.3
   */
  readonly historyChange = output<HistoryChangeDetail>();

  private readonly listeners = new Map<string, (e: Event) => void>();

  constructor() {
    const grid = this.elementRef.nativeElement;
    registerFeatureClaim(grid, 'undoRedo', () => this.undoRedo());
    claimEvent(grid, 'undo');
    claimEvent(grid, 'redo');
    claimEvent(grid, 'history-change');
  }

  ngOnInit(): void {
    const grid = this.elementRef.nativeElement;
    const wire = <T>(name: string, ...outs: { emit: (v: T) => void }[]): void => {
      const l = (e: Event): void => {
        const detail = (e as CustomEvent<T>).detail;
        for (const out of outs) out.emit(detail);
      };
      grid.addEventListener(name, l);
      this.listeners.set(name, l);
    };
    wire<UndoRedoDetail>('undo', this.tbwUndo, this.undo);
    wire<UndoRedoDetail>('redo', this.tbwRedo, this.redo);
    wire<HistoryChangeDetail>('history-change', this.historyChange);
  }

  ngOnDestroy(): void {
    const grid = this.elementRef.nativeElement;
    for (const [name, l] of this.listeners) grid.removeEventListener(name, l);
    this.listeners.clear();
    unregisterFeatureClaim(grid, 'undoRedo');
    unclaimEvent(grid, 'undo');
    unclaimEvent(grid, 'redo');
    unclaimEvent(grid, 'history-change');
  }
}
