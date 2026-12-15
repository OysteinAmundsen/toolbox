/**
 * Tests for `GridClipboardDirective` — the `(tbwCopy)`/`(tbwPaste)` outputs and the
 * deprecated `(copy)`/`(paste)` aliases (#815).
 *
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isEventClaimed } from '../../../src/lib/internal/feature-claims';

const outputs: Array<{ emissions: unknown[] }> = [];
let gridElementForTest: HTMLElement;

vi.mock('@angular/core', () => ({
  Directive: () => (target: unknown) => target,
  ElementRef: class ElementRef {},
  inject: vi.fn(() => ({ nativeElement: gridElementForTest })),
  input: vi.fn(() => () => undefined),
  output: vi.fn(() => {
    const out = { emissions: [] as unknown[], emit: (v: unknown) => out.emissions.push(v) };
    outputs.push(out);
    return out;
  }),
}));
vi.mock('@toolbox-web/grid-angular', () => import('../../../src/lib/internal/feature-claims'));

const { GridClipboardDirective } = await import('./grid-clipboard.directive');

describe('GridClipboardDirective', () => {
  let grid: HTMLElement;
  let directive: InstanceType<typeof GridClipboardDirective>;
  const emissions = (name: 'tbwCopy' | 'tbwPaste' | 'copy' | 'paste') =>
    outputs.find((o) => Object.is(o, directive[name]))?.emissions;

  beforeEach(() => {
    grid = document.createElement('tbw-grid');
    grid.appendChild(document.createElement('div'));
    gridElementForTest = grid;
    outputs.length = 0;
    directive = new GridClipboardDirective();
    directive.ngOnInit();
  });

  afterEach(() => {
    directive.ngOnDestroy();
  });

  it.each([
    ['copy', 'tbwCopy', 'copy'],
    ['paste', 'tbwPaste', 'paste'],
  ] as const)('forwards only the grid %s detail, once, to (%s) and the deprecated (%s)', (event, name, legacy) => {
    const detail = { rows: [] };
    // The native ClipboardEvent bubbling from a cell must not be forwarded.
    grid.firstElementChild!.dispatchEvent(new Event(event, { bubbles: true }));
    grid.dispatchEvent(new CustomEvent(event, { detail }));

    expect(isEventClaimed(grid, event)).toBe(true);
    expect(emissions(name)).toEqual([detail]);
    expect(emissions(legacy)).toEqual([detail]);
  });
});
