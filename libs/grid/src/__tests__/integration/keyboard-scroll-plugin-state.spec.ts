/**
 * Integration tests: plugins repaint recycled rows when keyboard navigation or `focusCell()`
 * moves the virtual window (#1077), exactly as they do when the scrollbar moves it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import '../../index';
import { BaseGridPlugin } from '../../lib/core/plugin/base-plugin';
import '../../lib/features/selection';
import '../../lib/features/tree';

const ROW_HEIGHT = 30;
const VIEWPORT_HEIGHT = 300;

class HookLogPlugin extends BaseGridPlugin {
  readonly name = 'hookLog';
  /** First rendered row index at each `onScrollRender`. */
  readonly calls: number[] = [];

  override onScrollRender(): void {
    this.calls.push((this.grid as any)._virtualization.start);
  }
}

describe('plugin row state when keyboard navigation moves the window (#1077)', () => {
  let grid: any;

  const settle = () => new Promise((r) => setTimeout(r, 60));
  const press = (key: string, init: KeyboardEventInit = {}) =>
    grid.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));

  /** happy-dom has no layout, so give the scroller and the viewport a height. */
  async function setup(config: Record<string, unknown>, rows?: unknown[]) {
    grid.gridConfig = {
      columns: [{ field: 'id' }, { field: 'name' }],
      getRowId: (row: any) => row.id,
      rowHeight: ROW_HEIGHT,
      ...config,
    };
    grid.rows = rows ?? Array.from({ length: 1000 }, (_, i) => ({ id: `r${i}`, name: `N${i}` }));
    await grid.ready();
    const { container, viewportEl } = grid._virtualization;
    for (const el of new Set([container, viewportEl])) {
      Object.defineProperty(el, 'clientHeight', { configurable: true, value: VIEWPORT_HEIGHT });
    }
    grid.refreshVirtualWindow(true);
    await settle();
  }

  /** Rendered rows as `rowId → element`. */
  const rendered = () =>
    new Map<string, HTMLElement>(
      [...grid._bodyEl.querySelectorAll(':scope > .data-grid-row')].map((el: any) => [el.__rowDataRef.id, el]),
    );

  beforeEach(() => {
    grid = document.createElement('tbw-grid');
    document.body.appendChild(grid);
  });

  afterEach(() => {
    grid.remove();
    vi.restoreAllMocks();
  });

  it('runs onScrollRender once per window move, after the move', async () => {
    const plugin = new HookLogPlugin();
    // Instant scrolling: this asserts the synchronous window move, not the smooth path (#1062).
    await setup({ plugins: [plugin], animation: { mode: 'off' } });
    plugin.calls.length = 0;

    press('ArrowDown'); // stays inside the window
    expect(plugin.calls).toEqual([]);

    press('End', { ctrlKey: true });
    expect(rendered().has('r999')).toBe(true);
    expect(plugin.calls).toEqual([grid._virtualization.start]);

    grid.focusCell(400, 1);
    expect(rendered().has('r400')).toBe(true);
    expect(plugin.calls).toHaveLength(2);

    // The scroll event that follows finds the window up to date and must not repeat the hook.
    grid._virtualization.container.dispatchEvent(new Event('scroll'));
    await settle();
    expect(plugin.calls).toHaveLength(2);
  });

  it('moves row selection marks to the rows that are selected, and keeps the focus marker', async () => {
    await setup({ features: { selection: 'row' } });
    const selection = grid.getPluginByName('selection');
    selection.selectRows([0, 1, 401]);
    await settle();
    expect(rendered().get('r1')?.classList.contains('selected')).toBe(true);

    grid.focusCell(400, 1);
    await settle();

    const marks = [...rendered()]
      .filter(([, el]) => el.classList.contains('selected') || el.getAttribute('aria-selected') === 'true')
      .map(([id, el]) => [id, el.classList.contains('selected'), el.getAttribute('aria-selected')]);
    expect(marks).toEqual([['r401', true, 'true']]);
    expect(rendered().get('r400')?.querySelector('.cell-focus')?.getAttribute('data-col')).toBe('1');
  });

  it('updates treegrid positions of recycled rows', async () => {
    const rows = Array.from({ length: 200 }, (_, i) => ({
      id: `p${i}`,
      name: `P${i}`,
      children: [{ id: `c${i}`, name: `C${i}` }],
    }));
    await setup({ features: { tree: { defaultExpanded: true } } }, rows);

    grid.focusCell(300, 1);

    const positions = [...rendered()].map(([id, el]) => `${id}:${el.getAttribute('aria-level')}`);
    expect(positions.length).toBeGreaterThan(5);
    expect(positions).toEqual([...rendered().keys()].map((id) => `${id}:${id.startsWith('p') ? 1 : 2}`));
    expect(
      [...rendered()].filter(([id]) => id.startsWith('p')).map(([id, el]) => [id, el.getAttribute('aria-posinset')]),
    ).toEqual(
      [...rendered().keys()].filter((id) => id.startsWith('p')).map((id) => [id, String(Number(id.slice(1)) + 1)]),
    );
  });
});
