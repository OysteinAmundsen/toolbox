/**
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, waitUpgrade } from '../../../test/helpers';
import '../../lib/core/grid';
import type { ColumnConfig, GridPlugin } from '../../lib/core/types';
import { MasterDetailPlugin } from '../../lib/plugins/master-detail';
import { PinnedColumnsPlugin } from '../../lib/plugins/pinned-columns/pinned-columns-plugin';
import { PinnedRowsPlugin } from '../../lib/plugins/pinned-rows/pinned-rows-plugin';
import type { AggregationRowConfig } from '../../lib/plugins/pinned-rows/types';
import { ResponsivePlugin } from '../../lib/plugins/responsive';

/** Per-column aggregation cells must stay under pinned columns, or a pinned header sits above another column's total. */
describe('PinnedRows aggregation cells follow pinned columns (#798)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function setup(
    slot: Partial<AggregationRowConfig>,
    columns?: ColumnConfig[],
    plugins: GridPlugin[] = [],
    before: GridPlugin[] = [],
  ) {
    const grid = createGrid();
    const pinned = new PinnedColumnsPlugin();
    grid.gridConfig = {
      fitMode: 'fixed',
      columns: columns ?? [
        { field: 'id', width: 50, pinned: 'left' },
        { field: 'name', width: 100, pinned: 'left' },
        { field: 'q1', width: 100 },
        { field: 'q2', width: 100 },
        { field: 'total', width: 80, pinned: 'right' },
      ],
      plugins: [...before, new PinnedRowsPlugin({ slots: [{ position: 'bottom', ...slot }] }), pinned, ...plugins],
    };
    grid.rows = [{ id: 1, name: 'a', q1: 1, q2: 2, total: 3 }];
    // happy-dom has no layout: a cell is as wide as its track in the applied template.
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      const index = grid._visibleColumns.findIndex((c) => c.field === this.getAttribute('data-field'));
      return parseFloat(grid.style.getPropertyValue('--tbw-column-template').split(' ')[index]) || 0;
    });
    await waitUpgrade(grid);
    const pin = (field: string) => {
      const cell = grid.querySelector<HTMLElement>(`.tbw-aggregation-cell[data-field="${field}"]`)!;
      const side = ['sticky-left', 'sticky-right'].filter((c) => cell.classList.contains(c)).join();
      return `${side}|${cell.style.left}|${cell.style.right}`;
    };
    const labelCopies = () => [...grid.querySelectorAll<HTMLElement>('.tbw-aggregation-label-pinned')];
    return { grid, pinned, pin, labelCopies };
  }

  it.each(['top', 'bottom'] as const)('makes cells of pinned columns sticky in a %s slot', async (position) => {
    const { pin } = await setup({ position, aggregators: { q1: 'sum', total: 'sum' } });

    expect(pin('id')).toBe('sticky-left|0px|');
    expect(pin('name')).toBe('sticky-left|50px|');
    expect(pin('total')).toBe('sticky-right||0px');
    expect(pin('q1')).toBe('||');
  });

  it('leaves an unpinned column named like an Object.prototype member alone', async () => {
    const { pin } = await setup({ aggregators: { total: 'sum' } }, [
      { field: 'constructor', width: 100 },
      { field: 'total', width: 80, pinned: 'right' },
    ]);

    expect(pin('constructor')).toBe('||');
    expect(pin('total')).toBe('sticky-right||0px');
  });

  it('follows runtime side switches and unpins', async () => {
    const { grid, pinned, pin } = await setup({ aggregators: { total: 'sum' } });

    pinned.setPinPosition('name', 'right');
    await waitUpgrade(grid);
    expect(pin('name')).toBe('sticky-right||80px');

    pinned.setPinPosition('name', undefined);
    await waitUpgrade(grid);
    expect(pin('name')).toBe('||');
    expect(pin('total')).toBe('sticky-right||0px');
  });

  it('moves with an in-place resize, which renders nothing', async () => {
    const { grid, pin } = await setup({ aggregators: { total: 'sum' } });

    grid._resizeController.setColumnWidth(0, 90);
    await waitUpgrade(grid);

    expect(pin('name')).toBe('sticky-left|90px|');
  });

  it('repeats the label over the leading pinned empty cells only, once', async () => {
    const { grid, labelCopies } = await setup({ label: 'Totals', aggregators: { q2: 'sum' } });

    // A resize re-applies the pins to the same row.
    grid._resizeController.setColumnWidth(0, 90);
    await waitUpgrade(grid);

    // Ends at `q1`: any further and it would cover values that scroll past.
    expect(labelCopies().map((l) => [l.textContent, l.style.gridArea, l.getAttribute('aria-hidden')])).toEqual([
      ['Totals', '1 / 1 / auto / 3', 'true'],
    ]);
    // Without explicit positions these cells are auto-placed after the copy.
    const cells = [...grid.querySelectorAll<HTMLElement>('.tbw-aggregation-cell')];
    expect(cells.slice(0, 2).map((c) => c.style.gridArea)).toEqual(['1 / 1', '1 / 2']);
  });

  it('repeats the label over the pinned cells when an unpinned utility column comes first', async () => {
    const { grid, labelCopies } = await setup({ label: 'Totals', aggregators: { q2: 'sum' } }, undefined, [
      new MasterDetailPlugin({ detailRenderer: () => 'detail' }),
    ]);

    expect(grid._visibleColumns.map((c) => c.pinned)).toEqual([
      undefined,
      'left',
      'left',
      undefined,
      undefined,
      'right',
    ]);
    expect(labelCopies().map((l) => l.style.gridArea)).toEqual(['1 / 2 / auto / 4']);
  });

  it('drops the label copy with clearStickyPositions() and restores it on the next measure', async () => {
    const { pinned, pin, labelCopies } = await setup({ label: 'Totals', aggregators: { q2: 'sum' } });
    const isSticky = () => labelCopies().map((l) => l.classList.contains('sticky-left'));
    expect(isSticky()).toEqual([true]);

    pinned.clearStickyPositions();
    expect(pin('id')).toBe('||');
    expect(isSticky()).toEqual([false]);

    pinned.refreshStickyOffsets();
    expect(pin('id')).toBe('sticky-left|0px|');
    expect(isSticky()).toEqual([true]);
  });

  it.each(['before', 'after'] as const)(
    'repeats the label past a filled pinned column that Responsive (registered %s) collapsed',
    async (order) => {
      const observers: { callback: ResizeObserverCallback; target?: Element }[] = [];
      vi.stubGlobal(
        'ResizeObserver',
        class {
          #entry: (typeof observers)[number];
          constructor(callback: ResizeObserverCallback) {
            this.#entry = { callback };
            observers.push(this.#entry);
          }
          observe(target: Element) {
            this.#entry.target = target;
          }
          unobserve = vi.fn();
          disconnect = vi.fn();
        },
      );
      const responsive = new ResponsivePlugin({ breakpoints: [{ maxWidth: 600, hiddenColumns: ['id'] }] });
      const { grid, labelCopies } = await setup(
        { label: 'Totals', aggregators: { id: 'count', q2: 'sum' } },
        undefined,
        order === 'after' ? [responsive] : [],
        order === 'before' ? [responsive] : [],
      );
      expect(labelCopies()).toHaveLength(0);

      for (const { callback, target } of observers) {
        const entry = {
          target,
          contentRect: { width: 500, height: 300 },
        } as Partial<ResizeObserverEntry> as ResizeObserverEntry;
        if (target === grid) callback([entry], {} as ResizeObserver);
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
      await waitUpgrade(grid);

      expect(grid.querySelector('.header-row .cell[data-field="id"]')?.hasAttribute('data-responsive-hidden')).toBe(
        true,
      );
      expect(labelCopies().map((l) => l.style.gridArea)).toEqual(['1 / 1 / auto / 3']);
    },
  );

  it('does not repeat the label when the first cell is unpinned or has a value', async () => {
    const unpinnedFirst = await setup({ label: 'Totals' }, [
      { field: 'q1', width: 100 },
      { field: 'total', width: 80, pinned: 'right' },
    ]);
    expect(unpinnedFirst.labelCopies()).toHaveLength(0);

    const filledFirst = await setup({ label: 'Totals', aggregators: { id: 'count' } });
    expect(filledFirst.labelCopies()).toHaveLength(0);
  });
});
