/**
 * `GridClipboardDirective` — owns `[clipboard]`, `(tbwCopy)`, `(tbwPaste)`,
 * `(pasteRejected)` and the deprecated `(copy)` / `(paste)` on `<tbw-grid>`.
 * See `GridFilteringDirective` for the full rationale.
 *
 * @category Directive
 */
import { Directive, ElementRef, inject, input, OnDestroy, OnInit, output } from '@angular/core';
import type { DataGridElement } from '@toolbox-web/grid';
import { claimEvent, registerFeatureClaim, unclaimEvent, unregisterFeatureClaim } from '@toolbox-web/grid-angular';
import type {
  ClipboardConfig,
  CopyDetail,
  PasteDetail,
  PasteRejectedDetail,
} from '@toolbox-web/grid/plugins/clipboard';

/**
 * Owns the binding(s) `[clipboard], [tbwCopy], [tbwPaste], [pasteRejected]` (and the deprecated
 * `[copy], [paste]`) on `<tbw-grid>` for the matching feature plugin. See `GridFilteringDirective`
 * for the full rationale.
 *
 * @category Directive
 */
@Directive({
  selector:
    'tbw-grid[clipboard], tbw-grid[tbwCopy], tbw-grid[tbwPaste], tbw-grid[copy], tbw-grid[paste], tbw-grid[pasteRejected]',
  standalone: true,
})
export class GridClipboardDirective implements OnInit, OnDestroy {
  private readonly elementRef = inject(ElementRef<DataGridElement>);

  readonly clipboard = input<boolean | ClipboardConfig>();
  /**
   * Emitted once per grid copy with the unwrapped {@link CopyDetail}.
   *
   * Named `tbwCopy` (not `copy`) because Angular also binds a native DOM listener for an
   * output named like a DOM event.
   *
   * @example
   * ```html
   * <tbw-grid [clipboard]="true" (tbwCopy)="onCopy($event)">...</tbw-grid>
   * ```
   * @since 2.7.1
   */
  readonly tbwCopy = output<CopyDetail>();
  /**
   * Emitted once per grid paste with the unwrapped {@link PasteDetail}.
   *
   * Named `tbwPaste` (not `paste`) because Angular also binds a native DOM listener for an
   * output named like a DOM event.
   *
   * @example
   * ```html
   * <tbw-grid [clipboard]="true" (tbwPaste)="onPaste($event)">...</tbw-grid>
   * ```
   * @since 2.7.1
   */
  readonly tbwPaste = output<PasteDetail>();
  /**
   * @deprecated Use `(tbwCopy)`. Angular also binds `(copy)` as a native DOM listener, so the
   * handler additionally receives the browser's `ClipboardEvent` and the grid's `CustomEvent`.
   */
  readonly copy = output<CopyDetail>();
  /**
   * @deprecated Use `(tbwPaste)`. Angular also binds `(paste)` as a native DOM listener, so the
   * handler additionally receives the browser's `ClipboardEvent` and the grid's `CustomEvent`.
   */
  readonly paste = output<PasteDetail>();
  readonly pasteRejected = output<PasteRejectedDetail>();

  private readonly listeners = new Map<string, (e: Event) => void>();

  constructor() {
    const grid = this.elementRef.nativeElement;
    registerFeatureClaim(grid, 'clipboard', () => this.clipboard());
    claimEvent(grid, 'copy');
    claimEvent(grid, 'paste');
    claimEvent(grid, 'paste-rejected');
  }

  ngOnInit(): void {
    const grid = this.elementRef.nativeElement;
    const wire = <T>(name: string, ...outs: { emit: (v: T) => void }[]): void => {
      // Native `copy`/`paste` ClipboardEvents bubble from the focused cell; only the
      // plugin's CustomEvent carries a detail.
      const l = (e: Event): void => {
        if (!(e instanceof CustomEvent)) return;
        for (const out of outs) out.emit(e.detail as T);
      };
      grid.addEventListener(name, l);
      this.listeners.set(name, l);
    };
    wire<CopyDetail>('copy', this.tbwCopy, this.copy);
    wire<PasteDetail>('paste', this.tbwPaste, this.paste);
    wire<PasteRejectedDetail>('paste-rejected', this.pasteRejected);
  }

  ngOnDestroy(): void {
    const grid = this.elementRef.nativeElement;
    for (const [name, l] of this.listeners) grid.removeEventListener(name, l);
    this.listeners.clear();
    unregisterFeatureClaim(grid, 'clipboard');
    unclaimEvent(grid, 'copy');
    unclaimEvent(grid, 'paste');
    unclaimEvent(grid, 'paste-rejected');
  }
}
