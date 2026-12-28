import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResponsivePlugin } from './responsive-plugin';

// Mock ResizeObserver
/** Only `width` is read by the plugin; `height` exists so tests can express a height-only resize. */
type MockResizeEntry = { contentRect: { width: number; height?: number } };

const mockResizeObserverCallback = vi.fn();
let resizeObserverInstance: {
  observe: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  callback: (entries: MockResizeEntry[]) => void;
} | null = null;

class MockResizeObserver {
  callback: (entries: MockResizeEntry[]) => void;
  observe = vi.fn();
  disconnect = vi.fn();
  unobserve = vi.fn();

  constructor(callback: (entries: MockResizeEntry[]) => void) {
    this.callback = callback;
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    resizeObserverInstance = this;
    mockResizeObserverCallback(callback);
  }
}

// Replace global ResizeObserver
vi.stubGlobal('ResizeObserver', MockResizeObserver);

describe('ResponsivePlugin', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    resizeObserverInstance = null;
    vi.useFakeTimers();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  const createMockGrid = (rows: unknown[] = [], columns: unknown[] = []) => {
    const grid = document.createElement('div');
    grid.className = 'tbw-grid';

    // Add mock grid structure
    const container = document.createElement('div');
    container.className = 'tbw-grid-root';
    grid.appendChild(container);

    // The grid's own header; `_headerRowEl` is how the plugin finds it.
    const header = document.createElement('div');
    header.className = 'header';
    const headerRow = document.createElement('div');
    headerRow.className = 'header-row';
    header.appendChild(headerRow);
    grid.appendChild(header);

    // Add row and cell elements
    const row = document.createElement('div');
    row.className = 'data-grid-row';
    const cell = document.createElement('div');
    cell.className = 'cell';
    cell.setAttribute('data-field', 'name');
    row.appendChild(cell);
    container.appendChild(row);

    document.body.appendChild(grid);

    const mockGrid = Object.assign(grid, {
      rows,
      columns,
      gridConfig: {},
      disconnectSignal: new AbortController().signal,
      requestRender: vi.fn(),
      requestAfterRender: vi.fn(),
      forceLayout: vi.fn().mockResolvedValue(undefined),
      refreshVirtualWindow: vi.fn(),
      getPlugin: vi.fn(),
      getPluginByName: vi.fn(),
      dispatchEvent: vi.fn(),
      _hostElement: grid,
      // Morph naming is scoped to the grid's own row container.
      _bodyEl: container,
      _headerRowEl: headerRow,
    });

    return mockGrid;
  };

  describe('lifecycle', () => {
    it('should initialize with default config', () => {
      const plugin = new ResponsivePlugin({});
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      expect(plugin.name).toBe('responsive');
      expect(plugin.isResponsive()).toBe(false);
    });

    it('should initialize with configured breakpoint', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      plugin.attach(createMockGrid() as never);

      expect(plugin.isResponsive()).toBe(false);
    });

    it('should observe the grid element', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      expect(resizeObserverInstance?.observe).toHaveBeenCalledWith(mockGrid);
    });

    it('should disconnect observer on detach', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);
      plugin.detach();

      expect(resizeObserverInstance?.disconnect).toHaveBeenCalled();
    });

    it('should remove data-responsive attribute on detach', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      // Simulate entering responsive mode
      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      vi.runAllTimers();

      expect(mockGrid.hasAttribute('data-responsive')).toBe(true);

      plugin.detach();
      expect(mockGrid.hasAttribute('data-responsive')).toBe(false);
    });

    it('should leave no responsive styling hooks behind on detach', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, hideHeader: true, hiddenColumns: ['name'] });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      vi.runAllTimers();
      plugin.afterRender();

      expect(mockGrid.hasAttribute('data-responsive-hide-header')).toBe(true);
      expect(mockGrid.querySelector('.cell[data-responsive-hidden]')).not.toBeNull();

      plugin.detach();

      // `[data-responsive-animate]` transitions rows even without `[data-responsive]`.
      expect(mockGrid.hasAttribute('data-responsive-animate')).toBe(false);
      expect(mockGrid.hasAttribute('data-responsive-hide-header')).toBe(false);
      expect(mockGrid.hasAttribute('data-responsive-transition')).toBe(false);
      expect(mockGrid.querySelector('[data-responsive-hidden], [data-responsive-value-only]')).toBeNull();
    });

    it('should mark only its own card-layout targets and clear them when card mode ends', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, hideHeader: true });
      const mockGrid = createMockGrid();
      const ownRow = mockGrid.querySelector('.data-grid-row')!;
      const ownScrollArea = document.createElement('div');
      ownScrollArea.className = 'tbw-scroll-area';
      mockGrid.appendChild(ownScrollArea);
      const ownFooter = document.createElement('div');
      ownFooter.className = 'tbw-footer';
      mockGrid.appendChild(ownFooter);

      const nestedGrid = document.createElement('tbw-grid');
      const nestedRow = document.createElement('div');
      nestedRow.className = 'data-grid-row';
      nestedGrid.appendChild(nestedRow);
      const nestedScrollArea = document.createElement('div');
      nestedScrollArea.className = 'tbw-scroll-area';
      nestedGrid.appendChild(nestedScrollArea);
      const nestedFooter = document.createElement('div');
      nestedFooter.className = 'tbw-footer';
      nestedGrid.appendChild(nestedFooter);
      ownRow.querySelector('.cell')!.appendChild(nestedGrid);

      plugin.attach(mockGrid as never);
      mockGrid.setAttribute('data-responsive', '');
      mockGrid.setAttribute('data-responsive-hide-header', '');
      plugin.afterRender();

      expect(ownRow.hasAttribute('data-responsive-card')).toBe(true);
      expect(ownRow.hasAttribute('data-responsive-card-hide-header')).toBe(true);
      expect(ownScrollArea.hasAttribute('data-responsive-card')).toBe(true);
      expect(ownFooter.hasAttribute('data-responsive-card')).toBe(true);
      expect(nestedRow.hasAttribute('data-responsive-card')).toBe(false);
      expect(nestedScrollArea.hasAttribute('data-responsive-card')).toBe(false);
      expect(nestedFooter.hasAttribute('data-responsive-card')).toBe(false);

      mockGrid.removeAttribute('data-responsive');
      mockGrid.removeAttribute('data-responsive-hide-header');
      plugin.afterRender();

      expect(ownRow.hasAttribute('data-responsive-card')).toBe(false);
      expect(ownRow.hasAttribute('data-responsive-card-hide-header')).toBe(false);
      expect(ownScrollArea.hasAttribute('data-responsive-card')).toBe(false);
      expect(ownFooter.hasAttribute('data-responsive-card')).toBe(false);
      plugin.detach();
    });

    it('should mark rows created by virtualized scroll rendering', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, hideHeader: true });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);
      plugin.setResponsive(true);

      const scrolledRow = document.createElement('div');
      scrolledRow.className = 'data-grid-row';
      scrolledRow.innerHTML = '<div class="cell"></div>';
      mockGrid.querySelector('.tbw-grid-root')!.appendChild(scrolledRow);

      plugin.onScrollRender();

      expect(scrolledRow.hasAttribute('data-responsive-card')).toBe(true);
      expect(scrolledRow.hasAttribute('data-responsive-card-hide-header')).toBe(true);
      expect(scrolledRow.querySelector('.cell')?.hasAttribute('data-responsive-animate')).toBe(true);
    });

    it('should mark newly rendered rows and cells without lifecycle render hooks', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, hideHeader: true });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);
      plugin.setResponsive(true);
      mockGrid.setAttribute('data-responsive-transition', '');

      const row = document.createElement('div');
      row.className = 'data-grid-row';
      expect(plugin.renderRow({ id: 1 }, row, 1)).toBeUndefined();
      expect(row.hasAttribute('data-responsive-card')).toBe(true);
      expect(row.hasAttribute('data-responsive-card-hide-header')).toBe(true);

      const cell = document.createElement('div');
      plugin.afterCellRender({
        row: { id: 1 },
        rowIndex: 1,
        column: { field: 'name' },
        colIndex: 0,
        value: 'Ada',
        cellElement: cell,
        rowElement: row,
      });

      expect(cell.hasAttribute('data-responsive-animate')).toBe(true);
      expect(cell.hasAttribute('data-responsive-transition-cell')).toBe(true);
    });

    it('should leave unchanged sticky clones alone during scroll rendering', async () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, hideHeader: true });
      const mockGrid = createMockGrid();
      mockGrid.getPluginByName.mockImplementation((name: string) => (name === 'stickyRows' ? {} : undefined));
      const overlay = document.createElement('div');
      overlay.className = 'tbw-sticky-rows';
      const clone = document.createElement('div');
      clone.className = 'tbw-sticky-row';
      clone.innerHTML = '<div class="cell"></div>';
      overlay.appendChild(clone);
      mockGrid.appendChild(overlay);
      plugin.attach(mockGrid as never);
      plugin.setResponsive(true);
      plugin.afterRender();
      await Promise.resolve();

      expect(clone.hasAttribute('data-responsive-card')).toBe(true);
      const cloneWrites = vi.spyOn(clone, 'toggleAttribute');
      const cellWrites = vi.spyOn(clone.firstElementChild!, 'toggleAttribute');
      const row = mockGrid.querySelector('.data-grid-row')!;
      row.removeAttribute('data-responsive-card');
      plugin.onScrollRender();
      await Promise.resolve();

      expect(row.hasAttribute('data-responsive-card')).toBe(true);
      expect(cloneWrites).not.toHaveBeenCalled();
      expect(cellWrites).not.toHaveBeenCalled();
      plugin.detach();
      expect(clone.hasAttribute('data-responsive-card')).toBe(false);
    });

    it('should mark rows created by a card-height refresh before skipped afterRender hooks', async () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, hideHeader: true });
      const mockGrid = createMockGrid();
      const measuredRow = mockGrid.querySelector('.data-grid-row') as HTMLElement;
      measuredRow.getBoundingClientRect = vi.fn(() => ({ height: 80 }) as DOMRect);
      const refreshedRow = document.createElement('div');
      refreshedRow.className = 'data-grid-row';
      mockGrid.refreshVirtualWindow.mockImplementation((_force: boolean, _skipAfterRender: boolean) => {
        plugin.renderRow({ id: 2 }, refreshedRow, 1);
        return true;
      });
      plugin.attach(mockGrid as never);
      plugin.setResponsive(true);

      plugin.afterRender();
      await Promise.resolve();

      expect(mockGrid.refreshVirtualWindow).toHaveBeenCalledWith(true, true);
      expect(refreshedRow.hasAttribute('data-responsive-card')).toBe(true);
      expect(refreshedRow.hasAttribute('data-responsive-card-hide-header')).toBe(true);
    });

    it('should synchronize row markers before measuring card height', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);
      plugin.setResponsive(true);

      const row = mockGrid.querySelector('.data-grid-row') as HTMLElement;
      row.removeAttribute('data-responsive-card');
      row.getBoundingClientRect = vi.fn(() => {
        expect(row.hasAttribute('data-responsive-card')).toBe(true);
        return { height: 80 } as DOMRect;
      });

      plugin.afterRender();

      expect(row.getBoundingClientRect).toHaveBeenCalled();
    });

    it('should resync chrome created after the pinnedRows afterRender hook', async () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGrid();
      mockGrid.getPluginByName.mockImplementation((name: string) => (name === 'pinnedRows' ? {} : undefined));
      plugin.attach(mockGrid as never);
      plugin.setResponsive(true);
      plugin.afterRender();

      const footer = document.createElement('div');
      footer.className = 'tbw-footer';
      mockGrid.appendChild(footer);

      expect(footer.hasAttribute('data-responsive-card')).toBe(false);
      await Promise.resolve();
      expect(mockGrid.getPluginByName).toHaveBeenCalledWith('pinnedRows');
      expect(footer.hasAttribute('data-responsive-card')).toBe(true);
    });

    it('should sync owned sticky-row overlay markers and clear them on detach', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, hideHeader: true });
      const mockGrid = createMockGrid();
      const overlay = document.createElement('div');
      overlay.className = 'tbw-sticky-rows';
      const clone = document.createElement('div');
      clone.className = 'tbw-sticky-row';
      clone.innerHTML = '<div class="cell"></div>';
      overlay.appendChild(clone);
      mockGrid.appendChild(overlay);
      plugin.attach(mockGrid as never);
      plugin.setResponsive(true);
      plugin.afterRender();

      expect(clone.hasAttribute('data-responsive-card')).toBe(true);
      expect(clone.hasAttribute('data-responsive-card-hide-header')).toBe(true);

      plugin.detach();

      expect(clone.hasAttribute('data-responsive-card')).toBe(false);
      expect(clone.hasAttribute('data-responsive-card-hide-header')).toBe(false);
    });
  });

  describe('breakpoint detection', () => {
    it('should enter responsive mode when width < breakpoint', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      // Simulate resize to below breakpoint
      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      vi.runAllTimers();

      expect(plugin.isResponsive()).toBe(true);
      expect(mockGrid.hasAttribute('data-responsive')).toBe(true);
    });

    it('should exit responsive mode when width >= breakpoint', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      // Enter responsive mode
      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      vi.runAllTimers();
      expect(plugin.isResponsive()).toBe(true);

      // Exit responsive mode
      resizeObserverInstance?.callback([{ contentRect: { width: 600 } }]);
      vi.runAllTimers();
      expect(plugin.isResponsive()).toBe(false);
      expect(mockGrid.hasAttribute('data-responsive')).toBe(false);
    });

    it('should emit responsive-change event when crossing breakpoint', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      vi.runAllTimers();

      expect(mockGrid.dispatchEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'responsive-change',
          detail: {
            isResponsive: true,
            width: 400,
            breakpoint: 500,
          },
        }),
      );
    });

    it('should apply the first width change immediately', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, debounceMs: 200 });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);

      // No timer advance — a settled width must not wait out the debounce.
      expect(plugin.isResponsive()).toBe(true);
    });

    it('should ignore resizes that only change height', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, debounceMs: 200 });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      resizeObserverInstance?.callback([{ contentRect: { width: 600, height: 100 } }]);
      vi.runAllTimers();

      const callsAfterFirst = mockGrid.dispatchEvent.mock.calls.length;

      // Height animating while width stays put must not schedule any work.
      resizeObserverInstance?.callback([{ contentRect: { width: 600, height: 200 } }]);
      resizeObserverInstance?.callback([{ contentRect: { width: 600, height: 300 } }]);
      vi.runAllTimers();

      expect(mockGrid.dispatchEvent.mock.calls.length).toBe(callsAfterFirst);
    });

    it('should rate-limit rapid width changes to one switch per window', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, debounceMs: 200 });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      // First crossing applies on the leading edge.
      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      expect(plugin.isResponsive()).toBe(true);

      // Crossings back and forth inside the window are deferred, not applied.
      resizeObserverInstance?.callback([{ contentRect: { width: 600 } }]);
      resizeObserverInstance?.callback([{ contentRect: { width: 550 } }]);
      expect(plugin.isResponsive()).toBe(true);

      // The trailing evaluation settles on the final width.
      vi.runAllTimers();
      expect(plugin.isResponsive()).toBe(false);
    });
  });

  describe('manual control', () => {
    it('should allow forcing responsive mode with setResponsive()', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);
      expect(plugin.isResponsive()).toBe(true);
      expect(mockGrid.hasAttribute('data-responsive')).toBe(true);

      plugin.setResponsive(false);
      expect(plugin.isResponsive()).toBe(false);
      expect(mockGrid.hasAttribute('data-responsive')).toBe(false);
    });

    it('should not set data-responsive-hide-header by default', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);
      expect(mockGrid.hasAttribute('data-responsive')).toBe(true);
      expect(mockGrid.hasAttribute('data-responsive-hide-header')).toBe(false);
    });

    it('should toggle data-responsive-hide-header when hideHeader is true', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, hideHeader: true });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);
      expect(mockGrid.hasAttribute('data-responsive-hide-header')).toBe(true);

      // Attribute should clear when leaving card mode so it can't affect non-responsive layouts
      plugin.setResponsive(false);
      expect(mockGrid.hasAttribute('data-responsive-hide-header')).toBe(false);
    });

    it('should allow updating breakpoint with setBreakpoint()', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      // Set current width to 450
      resizeObserverInstance?.callback([{ contentRect: { width: 450 } }]);
      vi.runAllTimers();
      expect(plugin.isResponsive()).toBe(true);

      // Update breakpoint to 400 - should exit responsive mode
      plugin.setBreakpoint(400);
      expect(plugin.isResponsive()).toBe(false);
    });

    it('should return current width with getWidth()', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      resizeObserverInstance?.callback([{ contentRect: { width: 750 } }]);
      vi.runAllTimers();

      expect(plugin.getWidth()).toBe(750);
    });
  });

  describe('missing breakpoint warning', () => {
    it('should warn when no breakpoint is configured', () => {
      const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(vi.fn());
      const plugin = new ResponsivePlugin({});
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      // Trigger a resize check
      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      vi.runAllTimers();

      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('No breakpoint configured'));

      consoleSpy.mockRestore();
    });

    it('should only warn once about missing breakpoint', () => {
      const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(vi.fn());
      const plugin = new ResponsivePlugin({});
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      // Multiple resize checks
      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      vi.runAllTimers();
      resizeObserverInstance?.callback([{ contentRect: { width: 300 } }]);
      vi.runAllTimers();

      expect(consoleSpy).toHaveBeenCalledTimes(1);

      consoleSpy.mockRestore();
    });
  });

  describe('hidden columns', () => {
    it('should mark cells for hidden columns in responsive mode', () => {
      const plugin = new ResponsivePlugin({
        breakpoint: 500,
        hiddenColumns: ['name'],
      });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      // Enter responsive mode
      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      vi.runAllTimers();

      // Call afterRender to apply hidden column markers
      plugin.afterRender();

      const cell = mockGrid.querySelector('.cell[data-field="name"]');
      expect(cell?.hasAttribute('data-responsive-hidden')).toBe(true);
    });

    it('should not mark cells when not in responsive mode', () => {
      const plugin = new ResponsivePlugin({
        breakpoint: 500,
        hiddenColumns: ['name'],
      });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      // Stay in normal mode
      resizeObserverInstance?.callback([{ contentRect: { width: 600 } }]);
      vi.runAllTimers();

      plugin.afterRender();

      const cell = mockGrid.querySelector('.cell[data-field="name"]');
      expect(cell?.hasAttribute('data-responsive-hidden')).toBe(false);
    });

    it('should release hidden cells when the table layout returns', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, hiddenColumns: ['name'] });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      vi.runAllTimers();
      plugin.afterRender();

      const cell = mockGrid.querySelector('.cell[data-field="name"]');
      expect(cell?.hasAttribute('data-responsive-hidden')).toBe(true);

      // Cells come from a recycled pool, so the attribute written in card mode
      // survives the switch unless the table render explicitly clears it.
      resizeObserverInstance?.callback([{ contentRect: { width: 600 } }]);
      vi.runAllTimers();
      plugin.afterRender();

      expect(cell?.hasAttribute('data-responsive-hidden')).toBe(false);
      expect(cell?.hasAttribute('aria-hidden')).toBe(false);
    });
  });

  describe('keyboard navigation', () => {
    const createMockGridWithFocus = () => {
      const mockGrid = createMockGrid(
        [{ id: 1 }, { id: 2 }, { id: 3 }],
        [{ field: 'id' }, { field: 'name' }, { field: 'email' }],
      );

      // Create a mock body element for ensureCellVisible
      const bodyEl = document.createElement('div');
      bodyEl.className = 'tbw-body';
      // Add 3 rows with 3 cells each
      for (let r = 0; r < 3; r++) {
        const row = document.createElement('div');
        row.className = 'data-grid-row';
        for (let c = 0; c < 3; c++) {
          const cell = document.createElement('div');
          cell.className = 'cell';
          cell.setAttribute('data-col', String(c));
          row.appendChild(cell);
        }
        bodyEl.appendChild(row);
      }
      mockGrid.appendChild(bodyEl);

      // Add focus state properties and properties needed by ensureCellVisible
      Object.assign(mockGrid, {
        _focusRow: 1,
        _focusCol: 1,
        _rows: [{ id: 1 }, { id: 2 }, { id: 3 }],
        _visibleColumns: [{ field: 'id' }, { field: 'name' }, { field: 'email' }],
        _bodyEl: bodyEl,
        _activeEditRows: -1,
        _virtualization: { enabled: false, start: 0, end: 3 },
        refreshVirtualWindow: vi.fn(),
        _hostElement: mockGrid,
      });
      return mockGrid as typeof mockGrid & {
        _focusRow: number;
        _focusCol: number;
        _rows: unknown[];
        _visibleColumns: unknown[];
      };
    };

    it('should not intercept keys when not in responsive mode', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGridWithFocus();
      plugin.attach(mockGrid as never);

      const event = new KeyboardEvent('keydown', { key: 'ArrowDown' });
      const handled = plugin.onKeyDown(event);

      expect(handled).toBe(false);
    });

    it('should swap ArrowDown to move within card (next field)', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGridWithFocus();
      plugin.attach(mockGrid as never);

      // Enter responsive mode
      plugin.setResponsive(true);

      const event = new KeyboardEvent('keydown', { key: 'ArrowDown' });
      Object.defineProperty(event, 'preventDefault', { value: vi.fn() });

      const handled = plugin.onKeyDown(event);

      expect(handled).toBe(true);
      expect(mockGrid._focusRow).toBe(1); // Same row (card)
      expect(mockGrid._focusCol).toBe(2); // Moved to next field within card
      expect(event.preventDefault).toHaveBeenCalled();
    });

    it('should swap ArrowUp to move within card (previous field)', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGridWithFocus();
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);

      const event = new KeyboardEvent('keydown', { key: 'ArrowUp' });
      Object.defineProperty(event, 'preventDefault', { value: vi.fn() });

      const handled = plugin.onKeyDown(event);

      expect(handled).toBe(true);
      expect(mockGrid._focusRow).toBe(1); // Same row (card)
      expect(mockGrid._focusCol).toBe(0); // Moved to previous field within card
    });

    it('should swap ArrowRight to move between cards (next card)', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGridWithFocus();
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);

      const event = new KeyboardEvent('keydown', { key: 'ArrowRight' });
      Object.defineProperty(event, 'preventDefault', { value: vi.fn() });

      const handled = plugin.onKeyDown(event);

      expect(handled).toBe(true);
      expect(mockGrid._focusRow).toBe(2); // Moved to next card
      expect(mockGrid._focusCol).toBe(1); // Same field
    });

    it('should swap ArrowLeft to move between cards (previous card)', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGridWithFocus();
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);

      const event = new KeyboardEvent('keydown', { key: 'ArrowLeft' });
      Object.defineProperty(event, 'preventDefault', { value: vi.fn() });

      const handled = plugin.onKeyDown(event);

      expect(handled).toBe(true);
      expect(mockGrid._focusRow).toBe(0); // Moved to previous card
      expect(mockGrid._focusCol).toBe(1); // Same field
    });

    it('should wrap to next card when at bottom of current card', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGridWithFocus();
      mockGrid._focusCol = 2; // Last column (at bottom of card)
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);

      const event = new KeyboardEvent('keydown', { key: 'ArrowDown' });
      Object.defineProperty(event, 'preventDefault', { value: vi.fn() });

      const handled = plugin.onKeyDown(event);

      expect(handled).toBe(true);
      expect(mockGrid._focusRow).toBe(2); // Moved to next card
      expect(mockGrid._focusCol).toBe(0); // First field of next card
    });

    it('should not move past boundaries at first card/first field', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGridWithFocus();
      mockGrid._focusRow = 0;
      mockGrid._focusCol = 0;
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);

      // Try to go above first field (ArrowUp at top of first card)
      const upEvent = new KeyboardEvent('keydown', { key: 'ArrowUp' });
      const handledUp = plugin.onKeyDown(upEvent);
      expect(handledUp).toBe(true); // Claimed, or core would navigate along the table axis
      expect(mockGrid._focusRow).toBe(0);
      expect(mockGrid._focusCol).toBe(0);

      // Try to go to previous card (ArrowLeft at first card)
      const leftEvent = new KeyboardEvent('keydown', { key: 'ArrowLeft' });
      const handledLeft = plugin.onKeyDown(leftEvent);
      expect(handledLeft).toBe(true);
      expect(mockGrid._focusRow).toBe(0);
    });

    it('should not intercept navigation when cardRenderer is provided', () => {
      const plugin = new ResponsivePlugin({
        breakpoint: 500,
        cardRenderer: () => document.createElement('div'),
      });
      const mockGrid = createMockGridWithFocus();
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);

      const event = new KeyboardEvent('keydown', { key: 'ArrowDown' });
      const handled = plugin.onKeyDown(event);

      // Should NOT handle - let implementor handle it
      expect(handled).toBe(false);
      expect(mockGrid._focusRow).toBe(1); // Unchanged
    });
  });

  describe('cardRenderer (Phase 2)', () => {
    // PR #511: loading placeholders are drawn by their owning plugin at the height reported here.
    it('getRowHeight reserves the real card slot for loading placeholders in both card modes', () => {
      const placeholder = { __loading: true, __index: 3 };
      const withRenderer = new ResponsivePlugin({
        breakpoint: 500,
        cardRowHeight: 120,
        cardRenderer: () => document.createElement('div'),
      });
      withRenderer.attach(createMockGrid() as never);
      expect(withRenderer.getRowHeight(placeholder, 3)).toBeUndefined(); // table mode
      withRenderer.setResponsive(true);
      expect(withRenderer.getRowHeight(placeholder, 3)).toBe(120);
      expect(withRenderer.getRowHeight({ id: 1 }, 0)).toBe(120);

      // CSS-only cards grow to fit their cells; `cardRowHeight` does not size them,
      // so a placeholder takes the MEASURED card height, never the config value.
      const cssOnly = new ResponsivePlugin({ breakpoint: 500, cardRowHeight: 120 });
      const grid = createMockGrid();
      cssOnly.attach(grid as never);
      cssOnly.setResponsive(true);
      expect(cssOnly.getRowHeight(placeholder, 3)).toBeUndefined(); // not measured yet → grid estimate
      const card = grid.querySelector('.data-grid-row') as HTMLElement;
      card.getBoundingClientRect = () => ({ height: 73 }) as DOMRect;
      cssOnly.afterRender();
      expect(cssOnly.getRowHeight(placeholder, 3)).toBe(73);
      // CSS-only data rows stay unreported (uniform height via the measured card).
      expect(cssOnly.getRowHeight({ id: 1 }, 0)).toBeUndefined();
    });

    it('should not call cardRenderer when not in responsive mode', () => {
      const cardRenderer = vi.fn(() => document.createElement('div'));
      const plugin = new ResponsivePlugin({
        breakpoint: 500,
        cardRenderer,
      });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      const rowEl = document.createElement('div');
      rowEl.className = 'data-grid-row';

      // Not in responsive mode - should return undefined (let default render)
      const result = plugin.renderRow({ id: 1, name: 'Alice' }, rowEl, 0);

      expect(result).toBeUndefined();
      expect(cardRenderer).not.toHaveBeenCalled();
    });

    it('should call cardRenderer when in responsive mode', () => {
      const cardRenderer = vi.fn(() => {
        const card = document.createElement('div');
        card.className = 'custom-card';
        card.textContent = 'Custom content';
        return card;
      });
      const plugin = new ResponsivePlugin({
        breakpoint: 500,
        cardRenderer,
      });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      // Enter responsive mode
      plugin.setResponsive(true);

      const rowEl = document.createElement('div');
      rowEl.className = 'data-grid-row';
      const rowData = { id: 1, name: 'Alice' };

      const result = plugin.renderRow(rowData, rowEl, 0);

      expect(result).toBe(true); // Handled rendering
      expect(cardRenderer).toHaveBeenCalledWith(rowData, 0);
      expect(rowEl.querySelector('.custom-card')).toBeTruthy();
      expect(rowEl.textContent).toBe('Custom content');
    });

    it('mounts a card once and leaves an already-mounted card host in place (no reconnect)', () => {
      const tag = 'tbw-test-connect-probe';
      const events: string[] = [];
      if (!customElements.get(tag)) {
        customElements.define(
          tag,
          class extends HTMLElement {
            connectedCallback() {
              events.push('connect');
            }
            disconnectedCallback() {
              events.push('disconnect');
            }
          },
        );
      }
      const card = document.createElement('div');
      card.appendChild(document.createElement(tag));
      const plugin = new ResponsivePlugin({ breakpoint: 500, cardRenderer: () => card });
      plugin.attach(createMockGrid() as never);
      plugin.setResponsive(true);
      const rowEl = document.body.appendChild(document.createElement('div'));

      plugin.renderRow({ id: 1 }, rowEl, 0);
      expect(events).toEqual(['connect']);

      // Re-render with the same cached host plus a stray sibling (e.g. a wiped row loader).
      rowEl.appendChild(document.createElement('span'));
      plugin.renderRow({ id: 1 }, rowEl, 0);
      expect(events).toEqual(['connect']);
      expect(Array.from(rowEl.childNodes)).toEqual([card]);
      rowEl.remove();
    });

    it('should pass correct rowIndex to cardRenderer', () => {
      const cardRenderer = vi.fn(() => document.createElement('div'));
      const plugin = new ResponsivePlugin({
        breakpoint: 500,
        cardRenderer,
      });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);

      const rowEl = document.createElement('div');
      plugin.renderRow({ id: 5 }, rowEl, 42);

      expect(cardRenderer).toHaveBeenCalledWith({ id: 5 }, 42);
    });

    it('should add responsive-card class to row element', () => {
      const plugin = new ResponsivePlugin({
        breakpoint: 500,
        cardRenderer: () => document.createElement('div'),
      });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);

      const rowEl = document.createElement('div');
      plugin.renderRow({ id: 1 }, rowEl, 0);

      expect(rowEl.classList.contains('responsive-card')).toBe(true);
    });

    it('should expose the card as a gridcell so role="row" keeps valid children', () => {
      const plugin = new ResponsivePlugin({
        breakpoint: 500,
        cardRenderer: () => document.createElement('div'),
      });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);

      const rowEl = document.createElement('div');
      plugin.renderRow({ id: 1 }, rowEl, 0);

      const card = rowEl.firstElementChild as HTMLElement;
      expect(card.getAttribute('role')).toBe('gridcell');
      expect(card.getAttribute('aria-colindex')).toBe('1');
    });

    it('should not override a role the card renderer already assigned', () => {
      const plugin = new ResponsivePlugin({
        breakpoint: 500,
        cardRenderer: () => {
          const card = document.createElement('div');
          card.setAttribute('role', 'rowheader');
          return card;
        },
      });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);

      const rowEl = document.createElement('div');
      plugin.renderRow({ id: 1 }, rowEl, 0);

      expect((rowEl.firstElementChild as HTMLElement).getAttribute('role')).toBe('rowheader');
    });

    it('should clear existing content before rendering card', () => {
      const plugin = new ResponsivePlugin({
        breakpoint: 500,
        cardRenderer: () => {
          const card = document.createElement('div');
          card.textContent = 'New content';
          return card;
        },
      });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);

      const rowEl = document.createElement('div');
      rowEl.innerHTML = '<span>Old content</span><span>More old content</span>';

      plugin.renderRow({ id: 1 }, rowEl, 0);

      expect(rowEl.textContent).toBe('New content');
      expect(rowEl.querySelectorAll('span').length).toBe(0);
    });

    it('should apply explicit cardRowHeight when provided', () => {
      const plugin = new ResponsivePlugin({
        breakpoint: 500,
        cardRenderer: () => document.createElement('div'),
        cardRowHeight: 120,
      });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);

      const rowEl = document.createElement('div');
      plugin.renderRow({ id: 1 }, rowEl, 0);

      expect(rowEl.style.height).toBe('120px');
    });

    it('should set height to auto when cardRowHeight is auto', () => {
      const plugin = new ResponsivePlugin({
        breakpoint: 500,
        cardRenderer: () => document.createElement('div'),
        cardRowHeight: 'auto',
      });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);

      const rowEl = document.createElement('div');
      rowEl.style.height = '50px'; // Simulate virtualization height
      plugin.renderRow({ id: 1 }, rowEl, 0);

      expect(rowEl.style.height).toBe('auto');
    });

    it('should default to auto height when cardRowHeight not specified', () => {
      const plugin = new ResponsivePlugin({
        breakpoint: 500,
        cardRenderer: () => document.createElement('div'),
        // No cardRowHeight specified
      });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);

      const rowEl = document.createElement('div');
      rowEl.style.height = '50px';
      plugin.renderRow({ id: 1 }, rowEl, 0);

      expect(rowEl.style.height).toBe('auto');
    });

    it('should not use cardRenderer for CSS-only mode (no cardRenderer provided)', () => {
      const plugin = new ResponsivePlugin({
        breakpoint: 500,
        // No cardRenderer
      });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);

      const rowEl = document.createElement('div');
      rowEl.innerHTML = '<div class="cell">Original cell</div>';

      const result = plugin.renderRow({ id: 1 }, rowEl, 0);

      // Should not handle - let CSS-only mode work via default rendering
      expect(result).toBeUndefined();
      expect(rowEl.textContent).toBe('Original cell'); // Unchanged
    });

    it('should skip group rows when cardRenderer is provided', () => {
      const cardRenderer = vi.fn(() => document.createElement('div'));
      const plugin = new ResponsivePlugin({
        breakpoint: 500,
        cardRenderer,
      });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);

      // Simulate a group row from GroupingRowsPlugin
      const groupRow = {
        __isGroupRow: true,
        __groupKey: 'Engineering',
        __groupRows: [{ id: 1 }, { id: 2 }],
      };

      const rowEl = document.createElement('div');
      rowEl.innerHTML = '<div class="cell">Group header content</div>';

      const result = plugin.renderRow(groupRow, rowEl, 0);

      // Should return undefined to let GroupingRowsPlugin handle group row rendering
      expect(result).toBeUndefined();
      // cardRenderer should NOT have been called for group rows
      expect(cardRenderer).not.toHaveBeenCalled();
      // Content should be unchanged
      expect(rowEl.textContent).toBe('Group header content');
    });

    it('should allow updating cardRenderer via setCardRenderer', () => {
      const plugin = new ResponsivePlugin<{ id: number }>({
        breakpoint: 500,
      });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);

      // Initially no cardRenderer - renderRow returns undefined
      const rowEl = document.createElement('div');
      expect(plugin.renderRow({ id: 1 }, rowEl, 0)).toBeUndefined();

      // Set a cardRenderer dynamically
      const newRenderer = (row: { id: number }) => {
        const el = document.createElement('div');
        el.textContent = `Custom-${row.id}`;
        return el;
      };
      plugin.setCardRenderer(newRenderer);

      // Now renderRow should use the new renderer
      const rowEl2 = document.createElement('div');
      const result = plugin.renderRow({ id: 42 }, rowEl2, 0);

      expect(result).toBe(true);
      expect(rowEl2.textContent).toBe('Custom-42');
    });
  });

  describe('multiple breakpoints', () => {
    it('should activate breakpoints based on width', () => {
      const plugin = new ResponsivePlugin({
        breakpoints: [
          { maxWidth: 800, hiddenColumns: ['secondary'] },
          { maxWidth: 600, hiddenColumns: ['secondary', 'tertiary'] },
          { maxWidth: 400, cardLayout: true },
        ],
      });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      // Above all breakpoints - none active
      resizeObserverInstance?.callback([{ contentRect: { width: 900 } }]);
      vi.runAllTimers();
      expect(plugin.getActiveBreakpoint()).toBeNull();
      expect(plugin.isResponsive()).toBe(false);

      // At 800px - first breakpoint active
      resizeObserverInstance?.callback([{ contentRect: { width: 800 } }]);
      vi.runAllTimers();
      expect(plugin.getActiveBreakpoint()?.maxWidth).toBe(800);
      expect(plugin.isResponsive()).toBe(false);

      // At 600px - second breakpoint active (most specific match)
      resizeObserverInstance?.callback([{ contentRect: { width: 600 } }]);
      vi.runAllTimers();
      expect(plugin.getActiveBreakpoint()?.maxWidth).toBe(600);
      expect(plugin.isResponsive()).toBe(false);

      // At 400px - card layout breakpoint active
      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      vi.runAllTimers();
      expect(plugin.getActiveBreakpoint()?.maxWidth).toBe(400);
      expect(plugin.isResponsive()).toBe(true);
    });

    it('should apply breakpoint-specific hiddenColumns', () => {
      const plugin = new ResponsivePlugin({
        breakpoints: [
          { maxWidth: 800, hiddenColumns: ['secondary'] },
          { maxWidth: 500, hiddenColumns: ['secondary', 'tertiary'] },
        ],
      });
      const mockGrid = createMockGridWithMultipleCells();
      plugin.attach(mockGrid as never);

      // Trigger 800px breakpoint
      resizeObserverInstance?.callback([{ contentRect: { width: 800 } }]);
      vi.runAllTimers();
      plugin.afterRender();

      // Check that 'secondary' is marked hidden
      const secondaryCell = mockGrid.querySelector('.cell[data-field="secondary"]');
      expect(secondaryCell?.hasAttribute('data-responsive-hidden')).toBe(true);

      const tertiaryCell = mockGrid.querySelector('.cell[data-field="tertiary"]');
      expect(tertiaryCell?.hasAttribute('data-responsive-hidden')).toBe(false);

      // Trigger 500px breakpoint
      resizeObserverInstance?.callback([{ contentRect: { width: 500 } }]);
      vi.runAllTimers();
      plugin.afterRender();

      // Both should be hidden now
      expect(secondaryCell?.hasAttribute('data-responsive-hidden')).toBe(true);
      expect(tertiaryCell?.hasAttribute('data-responsive-hidden')).toBe(true);
    });

    it('collapses the aggregation cells of hidden columns with their track (#798)', async () => {
      const plugin = new ResponsivePlugin({ breakpoints: [{ maxWidth: 800, hiddenColumns: ['secondary'] }] });
      const mockGrid = Object.assign(createMockGridWithMultipleCells(), {
        getPluginByName: (name: string) => (name === 'pinnedRows' ? {} : undefined),
      });
      plugin.attach(mockGrid as never);
      resizeObserverInstance?.callback([{ contentRect: { width: 800 } }]);
      vi.runAllTimers();

      plugin.afterRender();
      // PinnedRows builds its cells after this hook when it is registered later.
      for (const field of ['secondary', 'tertiary']) {
        const cell = document.createElement('div');
        cell.className = 'tbw-aggregation-cell';
        cell.dataset.field = field;
        mockGrid.appendChild(cell);
      }
      await Promise.resolve();

      const isHidden = (field: string) =>
        mockGrid.querySelector(`.tbw-aggregation-cell[data-field="${field}"]`)?.hasAttribute('data-responsive-hidden');
      expect(isHidden('secondary')).toBe(true);
      expect(isHidden('tertiary')).toBe(false);
    });

    it('should fall back to top-level hiddenColumns when breakpoint has none', () => {
      const plugin = new ResponsivePlugin({
        hiddenColumns: ['fallback'],
        breakpoints: [
          { maxWidth: 800 }, // No hiddenColumns specified
        ],
      });
      const mockGrid = createMockGridWithMultipleCells();
      plugin.attach(mockGrid as never);

      // Trigger 800px breakpoint (no specific hiddenColumns)
      resizeObserverInstance?.callback([{ contentRect: { width: 800 } }]);
      vi.runAllTimers();
      plugin.afterRender();

      // Should use top-level hiddenColumns
      const fallbackCell = mockGrid.querySelector('.cell[data-field="fallback"]');
      expect(fallbackCell?.hasAttribute('data-responsive-hidden')).toBe(true);
    });

    it('should emit responsive-change event for breakpoint changes', () => {
      const plugin = new ResponsivePlugin({
        breakpoints: [{ maxWidth: 600, hiddenColumns: ['secondary'] }],
      });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      // Trigger breakpoint
      resizeObserverInstance?.callback([{ contentRect: { width: 600 } }]);
      vi.runAllTimers();

      expect(mockGrid.dispatchEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'responsive-change',
          detail: expect.objectContaining({
            isResponsive: false,
            width: 600,
            breakpoint: 600,
          }),
        }),
      );
    });
  });

  describe('enhanced hiddenColumns', () => {
    it('should support string values (hide entire cell)', () => {
      const plugin = new ResponsivePlugin({
        breakpoint: 500,
        hiddenColumns: ['name'],
      });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      // Enter responsive mode
      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      vi.runAllTimers();
      plugin.afterRender();

      const cell = mockGrid.querySelector('.cell[data-field="name"]');
      expect(cell?.hasAttribute('data-responsive-hidden')).toBe(true);
      expect(cell?.hasAttribute('data-responsive-value-only')).toBe(false);
    });

    it('should support object syntax with showValue: true', () => {
      const plugin = new ResponsivePlugin({
        breakpoint: 500,
        hiddenColumns: [{ field: 'email', showValue: true }],
      });
      const mockGrid = createMockGridWithMultipleCells();
      plugin.attach(mockGrid as never);

      // Enter responsive mode
      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      vi.runAllTimers();
      plugin.afterRender();

      const emailCell = mockGrid.querySelector('.cell[data-field="email"]');
      expect(emailCell?.hasAttribute('data-responsive-value-only')).toBe(true);
      expect(emailCell?.hasAttribute('data-responsive-hidden')).toBe(false);
    });

    it('should support mixed hidden and value-only columns', () => {
      const plugin = new ResponsivePlugin({
        breakpoint: 500,
        hiddenColumns: ['secondary', { field: 'email', showValue: true }, 'tertiary'],
      });
      const mockGrid = createMockGridWithMultipleCells();
      plugin.attach(mockGrid as never);

      // Enter responsive mode
      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      vi.runAllTimers();
      plugin.afterRender();

      const secondaryCell = mockGrid.querySelector('.cell[data-field="secondary"]');
      expect(secondaryCell?.hasAttribute('data-responsive-hidden')).toBe(true);

      const emailCell = mockGrid.querySelector('.cell[data-field="email"]');
      expect(emailCell?.hasAttribute('data-responsive-value-only')).toBe(true);

      const tertiaryCell = mockGrid.querySelector('.cell[data-field="tertiary"]');
      expect(tertiaryCell?.hasAttribute('data-responsive-hidden')).toBe(true);
    });

    it('should clear responsive attributes on non-hidden cells', () => {
      const plugin = new ResponsivePlugin({
        breakpoint: 500,
        hiddenColumns: ['secondary'],
      });
      const mockGrid = createMockGridWithMultipleCells();
      plugin.attach(mockGrid as never);

      // Add a stale attribute to a cell
      const nameCell = mockGrid.querySelector('.cell[data-field="name"]');
      nameCell?.setAttribute('data-responsive-hidden', '');

      // Enter responsive mode
      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      vi.runAllTimers();
      plugin.afterRender();

      // Stale attribute should be removed
      expect(nameCell?.hasAttribute('data-responsive-hidden')).toBe(false);
    });

    it('should not fade columns out while the table shows every column', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, hiddenColumns: ['secondary'] });
      const mockGrid = createMockGridWithMultipleCells();
      const secondary = mockGrid.querySelector<HTMLElement>('.cell[data-field="secondary"]');
      const animate = vi.fn(() => ({ id: '', currentTime: 0, cancel: vi.fn() }));
      Object.assign(secondary as object, { animate, getAnimations: () => [] });

      // Attaching in table layout must not start a fade: the column stays
      // visible, so a forwards-filling fade-out would strand it at opacity 0.
      plugin.attach(mockGrid as never);
      plugin.afterRender();

      expect(animate).not.toHaveBeenCalled();
      expect(mockGrid.hasAttribute('data-responsive-column-fade')).toBe(false);
    });

    it('should restore the card layout attributes when re-attached in card mode', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, hideHeader: true });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);
      plugin.setResponsive(true);

      // A `gridConfig` rebuild detaches and re-attaches the same instance.
      plugin.detach();
      expect(mockGrid.hasAttribute('data-responsive')).toBe(false);
      plugin.attach(mockGrid as never);

      expect(plugin.isResponsive()).toBe(true);
      expect(mockGrid.hasAttribute('data-responsive')).toBe(true);
      expect(mockGrid.hasAttribute('data-responsive-hide-header')).toBe(true);
    });
  });

  describe('animation', () => {
    it('should enable animations by default', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);

      expect(mockGrid.hasAttribute('data-responsive-animate')).toBe(true);
    });

    it('should disable animations when animate: false', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, animate: false });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);

      expect(mockGrid.hasAttribute('data-responsive-animate')).toBe(false);
    });

    it('should disable animations when animation: false', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, animation: false });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);

      expect(mockGrid.hasAttribute('data-responsive-animate')).toBe(false);
    });

    it('should let animation win over the deprecated animate flag', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, animate: false, animation: 'fade' });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);

      expect(mockGrid.hasAttribute('data-responsive-animate')).toBe(true);
    });

    it('should set custom animation duration CSS variable', () => {
      const plugin = new ResponsivePlugin({
        breakpoint: 500,
        animationDuration: 350,
      });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      plugin.setResponsive(true);

      expect(mockGrid.style.getPropertyValue('--tbw-responsive-duration')).toBe('350ms');
    });

    it('should fade only the column whose visibility changed', () => {
      const plugin = new ResponsivePlugin({
        debounceMs: 0,
        breakpoints: [
          { maxWidth: 800, hiddenColumns: ['secondary'] },
          { maxWidth: 500, hiddenColumns: ['secondary', 'tertiary'] },
        ],
      });
      const mockGrid = createMockGridWithMultipleCells();
      plugin.attach(mockGrid as never);

      // happy-dom implements neither of these.
      const animate = vi.fn(() => ({ id: '', currentTime: 0 }));
      for (const cell of mockGrid.querySelectorAll('.cell[data-field]')) {
        Object.assign(cell, { animate, getAnimations: () => [] });
      }

      resizeObserverInstance?.callback([{ contentRect: { width: 800 } }]);
      plugin.afterRender();

      // `secondary` is the only column that changed, so it is the only one that moves.
      expect(animate).toHaveBeenCalledTimes(1);
      expect(animate.mock.instances[0]).toBe(mockGrid.querySelector('.cell[data-field="secondary"]'));
      expect(animate).toHaveBeenCalledWith([{ opacity: 1 }, { opacity: 0 }], {
        duration: 200,
        easing: 'ease-out',
        fill: 'forwards',
      });
      // The cell collapses with its track straight away; the track transition carries it.
      expect(mockGrid.querySelector('.cell[data-field="secondary"]')?.hasAttribute('data-responsive-hidden')).toBe(
        true,
      );
      expect(mockGrid.hasAttribute('data-responsive-column-fade')).toBe(true);

      // Once the window closes the column stops animating and the transition is lifted.
      animate.mockClear();
      vi.advanceTimersByTime(200);
      plugin.afterRender();
      expect(animate).not.toHaveBeenCalled();
      expect(mockGrid.hasAttribute('data-responsive-column-fade')).toBe(false);
      expect(mockGrid.querySelector('.cell[data-field="secondary"]')?.hasAttribute('data-responsive-hidden')).toBe(
        true,
      );

      // Hiding `tertiary` must not drag the already-hidden `secondary` back into view.
      resizeObserverInstance?.callback([{ contentRect: { width: 500 } }]);
      plugin.afterRender();

      expect(animate).toHaveBeenCalledTimes(1);
      expect(animate.mock.instances[0]).toBe(mockGrid.querySelector('.cell[data-field="tertiary"]'));
      expect(mockGrid.querySelector('.cell[data-field="secondary"]')?.hasAttribute('data-responsive-hidden')).toBe(
        true,
      );
    });

    it('should fade a reappearing column back in', () => {
      const plugin = new ResponsivePlugin({
        debounceMs: 0,
        breakpoints: [{ maxWidth: 800, hiddenColumns: ['secondary'] }],
      });
      const mockGrid = createMockGridWithMultipleCells();
      plugin.attach(mockGrid as never);

      const animate = vi.fn(() => ({ id: '', currentTime: 0 }));
      for (const cell of mockGrid.querySelectorAll('.cell[data-field]')) {
        Object.assign(cell, { animate, getAnimations: () => [] });
      }

      resizeObserverInstance?.callback([{ contentRect: { width: 800 } }]);
      vi.advanceTimersByTime(200);
      plugin.afterRender();
      animate.mockClear();

      resizeObserverInstance?.callback([{ contentRect: { width: 1000 } }]);
      plugin.afterRender();

      expect(animate).toHaveBeenCalledTimes(1);
      expect(animate.mock.instances[0]).toBe(mockGrid.querySelector('.cell[data-field="secondary"]'));
      expect(animate).toHaveBeenCalledWith([{ opacity: 0 }, { opacity: 1 }], {
        duration: 200,
        easing: 'ease-out',
        fill: 'none',
      });
      expect(mockGrid.querySelector('.cell[data-field="secondary"]')?.hasAttribute('data-responsive-hidden')).toBe(
        false,
      );
    });

    it('should collapse the grid track of a hidden column and restore it', () => {
      const plugin = new ResponsivePlugin({
        debounceMs: 0,
        breakpoints: [{ maxWidth: 800, hiddenColumns: ['secondary'] }],
      });
      const mockGrid = createMockGridWithMultipleCells();
      const template = '60px 150px 1fr 100px minmax(80px, 1fr)';
      Object.assign(mockGrid, {
        _gridTemplate: template,
        _visibleColumns: [
          { field: 'name' },
          { field: 'email' },
          { field: 'secondary' },
          { field: 'tertiary' },
          { field: 'fallback' },
        ],
      });
      plugin.attach(mockGrid as never);

      resizeObserverInstance?.callback([{ contentRect: { width: 800 } }]);
      plugin.afterRender();

      // Only the hidden track collapses, and it keeps its unit family so the
      // track list still interpolates pairwise.
      expect(mockGrid.style.getPropertyValue('--tbw-column-template')).toBe('60px 150px 0fr 100px minmax(80px, 1fr)');

      // The collapse outlives the fade window — it is the resting state.
      vi.advanceTimersByTime(200);
      plugin.afterRender();
      expect(mockGrid.style.getPropertyValue('--tbw-column-template')).toBe('60px 150px 0fr 100px minmax(80px, 1fr)');

      resizeObserverInstance?.callback([{ contentRect: { width: 1000 } }]);
      plugin.afterRender();
      expect(mockGrid.style.getPropertyValue('--tbw-column-template')).toBe(template);
    });
  });

  describe('view transitions', () => {
    /** Stand in for `Element.startViewTransition()`, which happy-dom does not implement. */
    const stubViewTransition = (grid: HTMLElement) => {
      const finishers: Array<() => void> = [];
      const state = {
        calls: 0,
        update: undefined as (() => Promise<void>) | undefined,
        /** Settle the transition started by the nth call, or every pending one. */
        finish: (index?: number) => {
          if (index === undefined) finishers.forEach((resolve) => resolve());
          else finishers[index]?.();
        },
      };
      Object.assign(grid, {
        startViewTransition: (update: () => Promise<void>) => {
          state.calls++;
          state.update = update;
          let resolveFinished = (): void => undefined;
          const finished = new Promise<void>((resolve) => {
            resolveFinished = resolve;
          });
          finishers.push(resolveFinished);
          return { finished };
        },
      });
      return state;
    };

    it('should switch synchronously when view transitions are unsupported', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);

      expect(mockGrid.hasAttribute('data-responsive')).toBe(true);
      expect(mockGrid.hasAttribute('data-responsive-transition')).toBe(false);
    });

    it('should drive the layout switch through a view transition when supported', async () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);
      const transition = stubViewTransition(mockGrid);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);

      expect(transition.calls).toBe(1);
      expect(mockGrid.hasAttribute('data-responsive-transition')).toBe(true);
      // The DOM change is deferred into the transition's update callback...
      expect(mockGrid.hasAttribute('data-responsive')).toBe(false);
      // ...but the observable state flips immediately.
      expect(plugin.isResponsive()).toBe(true);

      await transition.update?.();
      expect(mockGrid.hasAttribute('data-responsive')).toBe(true);

      transition.finish();
      await vi.advanceTimersByTimeAsync(0);
      expect(mockGrid.hasAttribute('data-responsive-transition')).toBe(false);
    });

    it('should not use a view transition when animate is false', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, animate: false });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);
      const transition = stubViewTransition(mockGrid);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);

      expect(transition.calls).toBe(0);
      expect(mockGrid.hasAttribute('data-responsive')).toBe(true);
    });

    it('should withhold the keyframe fade when a view transition drives the switch', async () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);
      const transition = stubViewTransition(mockGrid);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      await transition.update?.();

      // Leaving it on would replay `responsive-card-enter` once the transition
      // ends and `data-responsive-transition` is removed.
      expect(mockGrid.hasAttribute('data-responsive-animate')).toBe(false);
    });

    it('should mark the header aria-hidden only once data-responsive is applied, not when the flag flips', async () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, debounceMs: 0 });
      const mockGrid = createMockGrid();
      const header = mockGrid.querySelector('.header');
      plugin.attach(mockGrid as never);
      const transition = stubViewTransition(mockGrid);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      expect(plugin.isResponsive()).toBe(true);
      // A render lands before the update callback: the DOM is still table mode,
      // so the header must stay in the accessibility tree.
      plugin.afterRender();
      expect(header?.hasAttribute('aria-hidden')).toBe(false);
      expect(header?.hasAttribute('data-responsive-header-hidden')).toBe(false);

      await transition.update?.();
      expect(mockGrid.hasAttribute('data-responsive')).toBe(true);
      expect(header?.getAttribute('aria-hidden')).toBe('true');
      expect(header?.hasAttribute('data-responsive-header-hidden')).toBe(true);
      transition.finish(0);
      await vi.advanceTimersByTimeAsync(0);

      // Exit: the flag flips back while the card snapshot is still applied, so
      // the header must not reappear in the accessibility tree yet.
      resizeObserverInstance?.callback([{ contentRect: { width: 800 } }]);
      expect(plugin.isResponsive()).toBe(false);
      plugin.afterRender();
      expect(header?.getAttribute('aria-hidden')).toBe('true');
      expect(header?.hasAttribute('data-responsive-header-hidden')).toBe(true);

      await transition.update?.();
      expect(mockGrid.hasAttribute('data-responsive')).toBe(false);
      expect(header?.hasAttribute('aria-hidden')).toBe(false);
      expect(header?.hasAttribute('data-responsive-header-hidden')).toBe(false);
    });

    it('should not re-apply the card layout when detached before the pending update callback runs', async () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, debounceMs: 0 });
      const mockGrid = createMockGrid();
      const header = mockGrid.querySelector('.header') as HTMLElement;
      plugin.attach(mockGrid as never);
      const transition = stubViewTransition(mockGrid);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      expect(transition.calls).toBe(1);
      expect(plugin.isResponsive()).toBe(true);
      expect(mockGrid.hasAttribute('data-responsive')).toBe(false);

      // Removed while the UA is still capturing the old-state snapshot.
      plugin.detach();
      await transition.update?.();

      // Nothing is left to undo these, so the stale callback must not write them.
      expect(mockGrid.hasAttribute('data-responsive')).toBe(false);
      expect(mockGrid.hasAttribute('data-responsive-transition')).toBe(false);
      expect(header.hasAttribute('aria-hidden')).toBe(false);
      expect(header.hasAttribute('data-responsive-header-hidden')).toBe(false);

      transition.finish();
      await vi.advanceTimersByTimeAsync(0);
      expect(mockGrid.hasAttribute('data-responsive')).toBe(false);
    });

    it('should not re-apply morph names when detached while the update callback awaits forceLayout', async () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, debounceMs: 0, animation: 'morph-rows' });
      const mockGrid = createMockGrid();
      const row = mockGrid.querySelector<HTMLElement>('.data-grid-row');
      row?.setAttribute('aria-rowindex', '2');
      let settleLayout = (): void => undefined;
      const forceLayout = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            settleLayout = resolve;
          }),
      );
      Object.assign(mockGrid, { forceLayout });
      plugin.attach(mockGrid as never);
      const transition = stubViewTransition(mockGrid);
      const name = () => row?.style.getPropertyValue('view-transition-name');

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      expect(name()).toMatch(/^tbw-responsive-row-\d+-\d+$/);

      const updated = transition.update?.();
      expect(mockGrid.hasAttribute('data-responsive')).toBe(true);
      expect(forceLayout).toHaveBeenCalledTimes(1);

      // Removed mid-render: detach strips the layout and the names...
      plugin.detach();
      expect(mockGrid.hasAttribute('data-responsive')).toBe(false);
      expect(name()).toBe('');

      // ...and the callback resuming after the await must not put the names back.
      settleLayout();
      await updated;
      expect(name()).toBe('');
      expect(mockGrid.hasAttribute('data-responsive')).toBe(false);
    });

    it('leaves a header aria-hidden marker it did not write alone on exit and on detach, but still hides the header', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, animate: false, debounceMs: 0 });
      const mockGrid = createMockGrid();
      const header = mockGrid.querySelector('.header') as HTMLElement;
      // A consumer (or another plugin on the same contract) hid the header first.
      header.setAttribute('aria-hidden', 'true');
      plugin.attach(mockGrid as never);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      expect(mockGrid.hasAttribute('data-responsive')).toBe(true);
      expect(header.getAttribute('aria-hidden')).toBe('true');
      // The CSS hide rule keys on this marker, which is always ours to write.
      expect(header.hasAttribute('data-responsive-header-hidden')).toBe(true);

      resizeObserverInstance?.callback([{ contentRect: { width: 800 } }]);
      plugin.afterRender();
      expect(mockGrid.hasAttribute('data-responsive')).toBe(false);
      expect(header.getAttribute('aria-hidden')).toBe('true');
      expect(header.hasAttribute('data-responsive-header-hidden')).toBe(false);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      expect(header.hasAttribute('data-responsive-header-hidden')).toBe(true);
      plugin.detach();
      expect(header.getAttribute('aria-hidden')).toBe('true');
      expect(header.hasAttribute('data-responsive-header-hidden')).toBe(false);
    });

    it('takes over aria-hidden when the other owner withdraws theirs mid card mode, and restores on exit', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, animate: false, debounceMs: 0 });
      const mockGrid = createMockGrid();
      const header = mockGrid.querySelector('.header') as HTMLElement;
      header.setAttribute('aria-hidden', 'true');
      plugin.attach(mockGrid as never);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      expect(header.hasAttribute('data-responsive-header-hidden')).toBe(true);

      // The other owner removes its marker while the header is still display:none.
      header.removeAttribute('aria-hidden');
      plugin.afterRender();
      // Core must keep excluding the header, so Responsive re-asserts and now owns it.
      expect(header.getAttribute('aria-hidden')).toBe('true');

      resizeObserverInstance?.callback([{ contentRect: { width: 800 } }]);
      // Restored to what the other owner left behind: nothing.
      expect(header.hasAttribute('aria-hidden')).toBe(false);
    });

    it('restores the value the other owner changed to, not the original "true"', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, animate: false, debounceMs: 0 });
      const mockGrid = createMockGrid();
      const header = mockGrid.querySelector('.header') as HTMLElement;
      header.setAttribute('aria-hidden', 'true');
      plugin.attach(mockGrid as never);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      header.setAttribute('aria-hidden', 'false');
      plugin.afterRender();
      expect(header.getAttribute('aria-hidden')).toBe('true');

      resizeObserverInstance?.callback([{ contentRect: { width: 800 } }]);
      expect(header.getAttribute('aria-hidden')).toBe('false');
    });

    it('removes the header aria-hidden marker it wrote on detach', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, animate: false });
      const mockGrid = createMockGrid();
      const header = mockGrid.querySelector('.header') as HTMLElement;
      plugin.attach(mockGrid as never);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      expect(header.getAttribute('aria-hidden')).toBe('true');
      expect(header.hasAttribute('data-responsive-header-hidden')).toBe(true);

      plugin.detach();
      expect(header.hasAttribute('aria-hidden')).toBe(false);
      expect(header.hasAttribute('data-responsive-header-hidden')).toBe(false);
    });

    it('restores a pre-existing aria-hidden="false" on the header instead of removing it', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, animate: false, debounceMs: 0 });
      const mockGrid = createMockGrid();
      const header = mockGrid.querySelector('.header') as HTMLElement;
      header.setAttribute('aria-hidden', 'false');
      plugin.attach(mockGrid as never);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      expect(header.getAttribute('aria-hidden')).toBe('true');

      resizeObserverInstance?.callback([{ contentRect: { width: 800 } }]);
      expect(header.getAttribute('aria-hidden')).toBe('false');
    });

    it('does not strip a replacement header marked by someone else after a DOM rebuild', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, animate: false, debounceMs: 0 });
      const mockGrid = createMockGrid();
      const oldHeader = mockGrid.querySelector('.header') as HTMLElement;
      plugin.attach(mockGrid as never);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      expect(oldHeader.getAttribute('aria-hidden')).toBe('true');

      // Structural rebuild: a new header element, already hidden by another plugin.
      const newHeader = document.createElement('div');
      newHeader.className = 'header';
      const newHeaderRow = document.createElement('div');
      newHeaderRow.className = 'header-row';
      newHeader.appendChild(newHeaderRow);
      newHeader.setAttribute('aria-hidden', 'true');
      oldHeader.replaceWith(newHeader);
      Object.assign(mockGrid, { _headerRowEl: newHeaderRow });
      plugin.afterRender();
      // The old element is released (it is detached), the new one is not ours.
      expect(oldHeader.hasAttribute('aria-hidden')).toBe(false);

      resizeObserverInstance?.callback([{ contentRect: { width: 800 } }]);
      plugin.afterRender();
      expect(newHeader.getAttribute('aria-hidden')).toBe('true');

      plugin.detach();
      expect(newHeader.getAttribute('aria-hidden')).toBe('true');
    });

    it("should name rows for morphing only when animation is 'morph-rows'", async () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, animation: 'morph-rows' });
      const mockGrid = createMockGrid();
      const row = mockGrid.querySelector<HTMLElement>('.data-grid-row');
      // Names key on the DATA index decoded from the grid-stamped aria-rowindex
      // (one header row in the mock → aria 9 is data row 7); it shifts when the
      // header leaves the row count on the switch into card mode.
      row?.setAttribute('aria-rowindex', '9');
      plugin.attach(mockGrid as never);
      const transition = stubViewTransition(mockGrid);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);

      expect(row?.style.getPropertyValue('view-transition-name')).toMatch(/^tbw-responsive-row-\d+-7$/);

      await transition.update?.();
      transition.finish();
      await vi.advanceTimersByTimeAsync(0);
      expect(row?.style.getPropertyValue('view-transition-name')).toBe('');
    });

    it("should ignore a custom card's own data-row and decode the grid-stamped aria-rowindex", () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, animation: 'morph-rows' });
      const mockGrid = createMockGrid();
      const row = mockGrid.querySelector<HTMLElement>('.data-grid-row');
      // A cardRenderer may return `.cell[data-row="0"]` on every card — that
      // attribute belongs to the renderer, so it must not drive the name.
      row?.setAttribute('aria-rowindex', '2');
      row?.querySelector('.cell')?.setAttribute('data-row', '0');
      const sibling = row?.cloneNode(true) as HTMLElement;
      sibling.setAttribute('aria-rowindex', '3');
      row?.parentElement?.appendChild(sibling);
      plugin.attach(mockGrid as never);
      stubViewTransition(mockGrid);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);

      expect(row?.style.getPropertyValue('view-transition-name')).toMatch(/^tbw-responsive-row-\d+-0$/);
      expect(sibling.style.getPropertyValue('view-transition-name')).toMatch(/^tbw-responsive-row-\d+-1$/);
    });

    it('should decode the data index from aria-rowindex when no cell carries data-row', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, animation: 'morph-rows' });
      const mockGrid = createMockGrid();
      const row = mockGrid.querySelector<HTMLElement>('.data-grid-row');
      // Custom card renderers drop `data-row`; one header row → aria 2 is data row 0.
      row?.setAttribute('aria-rowindex', '2');
      plugin.attach(mockGrid as never);
      stubViewTransition(mockGrid);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);

      expect(row?.style.getPropertyValue('view-transition-name')).toMatch(/^tbw-responsive-row-\d+-0$/);
    });

    it("should not name a nested grid's rows (their data indices restart at 0 and would collide)", () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, animation: 'morph-rows' });
      const mockGrid = createMockGrid();
      const row = mockGrid.querySelector<HTMLElement>('.data-grid-row');
      row?.setAttribute('aria-rowindex', '2');
      row?.querySelector('.cell')?.setAttribute('data-row', '0');
      // A nested grid rendered inside the cell carries its own rows.
      const nestedRow = document.createElement('div');
      nestedRow.className = 'data-grid-row';
      nestedRow.setAttribute('aria-rowindex', '2');
      nestedRow.innerHTML = '<div class="cell" data-row="0"></div>';
      row?.querySelector('.cell')?.appendChild(nestedRow);
      plugin.attach(mockGrid as never);
      stubViewTransition(mockGrid);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);

      expect(row?.style.getPropertyValue('view-transition-name')).toMatch(/^tbw-responsive-row-\d+-0$/);
      expect(nestedRow.style.getPropertyValue('view-transition-name')).toBe('');
    });

    it('should leave rows unnamed by default', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      const mockGrid = createMockGrid();
      const row = mockGrid.querySelector<HTMLElement>('.data-grid-row');
      row?.setAttribute('aria-rowindex', '2');
      plugin.attach(mockGrid as never);
      stubViewTransition(mockGrid);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);

      expect(row?.style.getPropertyValue('view-transition-name')).toBe('');
    });

    it("should name cells instead of rows when animation is 'morph-cells'", async () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, animation: 'morph-cells' });
      const mockGrid = createMockGrid();
      const row = mockGrid.querySelector<HTMLElement>('.data-grid-row');
      const cell = mockGrid.querySelector<HTMLElement>('.data-grid-row > .cell');
      row?.setAttribute('aria-rowindex', '9');
      cell?.setAttribute('aria-colindex', '3');
      plugin.attach(mockGrid as never);
      const transition = stubViewTransition(mockGrid);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);

      expect(cell?.style.getPropertyValue('view-transition-name')).toMatch(/^tbw-responsive-cell-\d+-7-3$/);
      // Naming the row too would lift the cell out of the row's own snapshot.
      expect(row?.style.getPropertyValue('view-transition-name')).toBe('');

      await transition.update?.();
      transition.finish();
      await vi.advanceTimersByTimeAsync(0);
      expect(cell?.style.getPropertyValue('view-transition-name')).toBe('');
    });

    it('should fall back to row morphing when the cell count exceeds the budget', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, animation: 'morph-cells' });
      const mockGrid = createMockGrid();
      const row = mockGrid.querySelector<HTMLElement>('.data-grid-row');
      row?.setAttribute('aria-rowindex', '9');
      for (let i = 0; i < 151; i++) {
        const cell = document.createElement('div');
        cell.className = 'cell';
        cell.setAttribute('aria-colindex', String(i + 1));
        row?.appendChild(cell);
      }
      plugin.attach(mockGrid as never);
      stubViewTransition(mockGrid);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);

      expect(row?.style.getPropertyValue('view-transition-name')).toMatch(/^tbw-responsive-row-\d+-7$/);
      const cells = row?.querySelectorAll<HTMLElement>('.cell[aria-colindex]') ?? [];
      for (const cell of cells) {
        expect(cell.style.getPropertyValue('view-transition-name')).toBe('');
      }
    });

    it('should keep the newest transition intact when a superseded one settles', async () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, debounceMs: 0, animation: 'morph-cells' });
      const mockGrid = createMockGrid();
      const row = mockGrid.querySelector<HTMLElement>('.data-grid-row');
      row?.setAttribute('aria-rowindex', '9');
      row?.querySelector('.cell')?.setAttribute('aria-colindex', '3');
      plugin.attach(mockGrid as never);
      const transition = stubViewTransition(mockGrid);

      // Dragging across the breakpoint starts a second switch before the first
      // one has settled.
      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      resizeObserverInstance?.callback([{ contentRect: { width: 800 } }]);
      expect(transition.calls).toBe(2);

      transition.finish(0);
      await vi.advanceTimersByTimeAsync(0);

      const cell = row?.querySelector<HTMLElement>('.cell[aria-colindex]');
      expect(mockGrid.hasAttribute('data-responsive-transition')).toBe(true);
      expect(cell?.style.getPropertyValue('view-transition-name')).toMatch(/^tbw-responsive-cell-\d+-7-3$/);

      transition.finish(1);
      await vi.advanceTimersByTimeAsync(0);
      expect(mockGrid.hasAttribute('data-responsive-transition')).toBe(false);
      expect(cell?.style.getPropertyValue('view-transition-name')).toBe('');
    });

    it('should not snapshot the grid when only the hidden-column set changed', () => {
      const plugin = new ResponsivePlugin({
        debounceMs: 0,
        breakpoints: [
          { maxWidth: 900, hiddenColumns: ['startDate'] },
          { maxWidth: 700, hiddenColumns: ['startDate', 'email'] },
          { maxWidth: 400, cardLayout: true },
        ],
      });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);
      const transition = stubViewTransition(mockGrid);

      // Crossing 900 then 700 only changes which columns are hidden. Nothing
      // moves, so a whole-grid cross-fade would make every column shimmer.
      resizeObserverInstance?.callback([{ contentRect: { width: 800 } }]);
      resizeObserverInstance?.callback([{ contentRect: { width: 600 } }]);
      expect(transition.calls).toBe(0);
      expect(mockGrid.hasAttribute('data-responsive-transition')).toBe(false);

      // Crossing into card layout is a real layout switch.
      resizeObserverInstance?.callback([{ contentRect: { width: 300 } }]);
      expect(transition.calls).toBe(1);
    });

    it('should collapse the motion duration to zero when animation is off', () => {
      const plugin = new ResponsivePlugin({ breakpoint: 500, animate: false, animationDuration: 300 });
      const mockGrid = createMockGrid();
      plugin.attach(mockGrid as never);

      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);

      expect(mockGrid.style.getPropertyValue('--tbw-responsive-duration')).toBe('0ms');
    });
  });

  describe('light DOM configuration', () => {
    const createMockGridWithLightDom = (innerHTML: string) => {
      const grid = document.createElement('div');
      grid.className = 'tbw-grid';

      // Add light DOM element
      grid.innerHTML = innerHTML;

      // Add mock grid structure
      const container = document.createElement('div');
      container.className = 'tbw-grid-root';
      grid.appendChild(container);

      document.body.appendChild(grid);

      Object.assign(grid, {
        rows: [],
        columns: [],
        gridConfig: {},
        disconnectSignal: new AbortController().signal,
        requestRender: vi.fn(),
        requestAfterRender: vi.fn(),
        getPlugin: vi.fn(),
        getPluginByName: vi.fn(),
        _hostElement: grid,
      });

      grid.dispatchEvent = vi.fn();

      return grid as unknown as HTMLElement & {
        rows: unknown[];
        columns: unknown[];
        gridConfig: object;
        disconnectSignal: AbortSignal;
        requestRender: ReturnType<typeof vi.fn>;
        dispatchEvent: ReturnType<typeof vi.fn>;
      };
    };

    it('should parse breakpoint from light DOM element', () => {
      const mockGrid = createMockGridWithLightDom(
        '<tbw-grid-responsive-card breakpoint="600"></tbw-grid-responsive-card>',
      );
      const plugin = new ResponsivePlugin({});
      plugin.attach(mockGrid as never);

      // Trigger resize to check breakpoint
      resizeObserverInstance?.callback([{ contentRect: { width: 500 } }]);
      vi.runAllTimers();

      expect(plugin.isResponsive()).toBe(true);
    });

    it('should parse card-row-height from light DOM element', () => {
      const mockGrid = createMockGridWithLightDom(
        '<tbw-grid-responsive-card breakpoint="500" card-row-height="120"></tbw-grid-responsive-card>',
      );
      const plugin = new ResponsivePlugin({});
      plugin.attach(mockGrid as never);

      // Access private config via type assertion for testing
      const config = (plugin as unknown as { config: { cardRowHeight?: number | 'auto' } }).config;
      expect(config.cardRowHeight).toBe(120);
    });

    it('should parse card-row-height="auto" from light DOM element', () => {
      const mockGrid = createMockGridWithLightDom(
        '<tbw-grid-responsive-card breakpoint="500" card-row-height="auto"></tbw-grid-responsive-card>',
      );
      const plugin = new ResponsivePlugin({});
      plugin.attach(mockGrid as never);

      const config = (plugin as unknown as { config: { cardRowHeight?: number | 'auto' } }).config;
      expect(config.cardRowHeight).toBe('auto');
    });

    it('should parse hidden-columns from light DOM element', () => {
      const mockGrid = createMockGridWithLightDom(
        '<tbw-grid-responsive-card breakpoint="500" hidden-columns="createdAt, updatedAt, status"></tbw-grid-responsive-card>',
      );
      const plugin = new ResponsivePlugin({});
      plugin.attach(mockGrid as never);

      const config = (plugin as unknown as { config: { hiddenColumns?: string[] } }).config;
      expect(config.hiddenColumns).toEqual(['createdAt', 'updatedAt', 'status']);
    });

    it('should parse hide-header from light DOM element', () => {
      const mockGrid = createMockGridWithLightDom(
        '<tbw-grid-responsive-card breakpoint="500" hide-header="false"></tbw-grid-responsive-card>',
      );
      const plugin = new ResponsivePlugin({});
      plugin.attach(mockGrid as never);

      const config = (plugin as unknown as { config: { hideHeader?: boolean } }).config;
      expect(config.hideHeader).toBe(false);
    });

    it('should parse debounce-ms from light DOM element', () => {
      const mockGrid = createMockGridWithLightDom(
        '<tbw-grid-responsive-card breakpoint="500" debounce-ms="200"></tbw-grid-responsive-card>',
      );
      const plugin = new ResponsivePlugin({});
      plugin.attach(mockGrid as never);

      const config = (plugin as unknown as { config: { debounceMs?: number } }).config;
      expect(config.debounceMs).toBe(200);
    });

    it('should create cardRenderer from innerHTML template', () => {
      const mockGrid = createMockGridWithLightDom(
        `<tbw-grid-responsive-card breakpoint="500">
          <div class="custom-card">{{ row.name }}</div>
        </tbw-grid-responsive-card>`,
      );
      const plugin = new ResponsivePlugin({});
      plugin.attach(mockGrid as never);

      const config = (plugin as unknown as { config: { cardRenderer?: (row: unknown, idx: number) => HTMLElement } })
        .config;
      expect(config.cardRenderer).toBeDefined();

      // Test the renderer
      const result = config.cardRenderer!({ name: 'Alice' }, 0);
      expect(result).toBeInstanceOf(HTMLElement);
      expect(result.innerHTML).toContain('Alice');
      expect(result.classList.contains('tbw-responsive-card-content')).toBe(true);
    });

    it('should not override constructor config with light DOM if not present', () => {
      const mockGrid = createMockGridWithLightDom(
        '<tbw-grid-responsive-card breakpoint="600"></tbw-grid-responsive-card>',
      );
      const plugin = new ResponsivePlugin({ debounceMs: 300, hideHeader: false });
      plugin.attach(mockGrid as never);

      const config = (plugin as unknown as { config: { debounceMs?: number; hideHeader?: boolean } }).config;
      // Light DOM breakpoint overrides
      // But debounceMs and hideHeader should remain from constructor since not in light DOM
      expect(config.debounceMs).toBe(300);
      expect(config.hideHeader).toBe(false);
    });

    it('should light DOM values override constructor config when both present', () => {
      const mockGrid = createMockGridWithLightDom(
        '<tbw-grid-responsive-card breakpoint="600" debounce-ms="150"></tbw-grid-responsive-card>',
      );
      const plugin = new ResponsivePlugin({ breakpoint: 400, debounceMs: 300 });
      plugin.attach(mockGrid as never);

      const config = (plugin as unknown as { config: { breakpoint?: number; debounceMs?: number } }).config;
      // Light DOM values should override
      expect(config.breakpoint).toBe(600);
      expect(config.debounceMs).toBe(150);
    });

    it('should ignore light DOM parsing if no element present', () => {
      const mockGrid = createMockGridWithLightDom('');
      const plugin = new ResponsivePlugin({ breakpoint: 500 });
      plugin.attach(mockGrid as never);

      // Should use constructor config
      resizeObserverInstance?.callback([{ contentRect: { width: 400 } }]);
      vi.runAllTimers();

      expect(plugin.isResponsive()).toBe(true);
    });
  });
});

// Helper to create mock grid with multiple cells
function createMockGridWithMultipleCells() {
  const grid = document.createElement('div');
  grid.className = 'tbw-grid';

  const container = document.createElement('div');
  container.className = 'tbw-grid-root';
  grid.appendChild(container);

  // Row with multiple cells
  const row = document.createElement('div');
  row.className = 'data-grid-row';

  for (const field of ['name', 'email', 'secondary', 'tertiary', 'fallback']) {
    const cell = document.createElement('div');
    cell.className = 'cell';
    cell.setAttribute('data-field', field);
    row.appendChild(cell);
  }

  container.appendChild(row);
  document.body.appendChild(grid);

  Object.assign(grid, {
    rows: [],
    columns: [],
    gridConfig: {},
    disconnectSignal: new AbortController().signal,
    requestRender: vi.fn(),
    requestAfterRender: vi.fn(),
    getPlugin: vi.fn(),
    getPluginByName: vi.fn(),
    _hostElement: grid,
  });

  grid.dispatchEvent = vi.fn();

  return grid as unknown as HTMLElement & {
    rows: unknown[];
    columns: unknown[];
    gridConfig: object;
    disconnectSignal: AbortSignal;
    requestRender: ReturnType<typeof vi.fn>;
    dispatchEvent: ReturnType<typeof vi.fn>;
  };
}
