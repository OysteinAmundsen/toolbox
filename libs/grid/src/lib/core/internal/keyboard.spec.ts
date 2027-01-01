import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleGridKeyDown } from './keyboard';
import { getScrollAnimator } from './scroll-animator';
import { createIdentityScrollMapping } from './virtualization';

/**
 * The mock grids below are plain objects, but a single key press reads the motion preference
 * off the host (#1062). Resolve them as reduced motion so the scroll geometry is applied instantly.
 */
function treatMockGridsAsReducedMotion(): void {
  const reduced = document.createElement('div');
  reduced.style.setProperty('--tbw-animation-enabled', '0');
  document.body.append(reduced);
  const real = globalThis.getComputedStyle;
  vi.spyOn(globalThis, 'getComputedStyle').mockImplementation((el, pseudo) =>
    real(el instanceof Element ? el : reduced, pseudo),
  );
}

function key(grid: any, k: string, opts: any = {}) {
  const e: any = new KeyboardEvent('keydown', {
    key: k,
    bubbles: true,
    cancelable: true,
    shiftKey: !!opts.shiftKey,
    ctrlKey: !!opts.ctrlKey,
    metaKey: !!opts.metaKey,
  });
  if (opts.target) {
    // Provide a composedPath shim returning the supplied target to exercise early-return logic
    e.composedPath = () => [opts.target];
  }
  handleGridKeyDown(grid, e);
  return e;
}

describe('keyboard navigation', () => {
  beforeEach(treatMockGridsAsReducedMotion);
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  function makeGrid(rows = 5, cols = 3) {
    const grid: any = {
      _rows: Array.from({ length: rows }, (_, i) => ({ id: i, v: i })),
      _columns: Array.from({ length: cols }, (_, i) => ({ field: 'c' + i })),
      get _visibleColumns() {
        return this._columns.filter((c: any) => !c.hidden);
      },
      _focusRow: 0,
      _focusCol: 0,
      _virtualization: { enabled: false, start: 0, end: rows },
      _bodyEl: document.createElement('div'),
      refreshVirtualWindow: () => {
        /* empty */
      },
      __events: [] as any[],
      dispatchEvent(ev: any) {
        grid.__events.push(ev);
      },
      querySelector(_selector: string) {
        return null; // Mock - no DOM elements in unit tests
      },
    };
    return grid;
  }
  it('arrow navigation clamps within bounds', () => {
    const g = makeGrid();
    key(g, 'ArrowRight');
    expect(g._focusCol).toBe(1);
    key(g, 'ArrowLeft');
    expect(g._focusCol).toBe(0);
    key(g, 'ArrowUp');
    expect(g._focusRow).toBe(0);
    key(g, 'ArrowDown');
    expect(g._focusRow).toBe(1);
  });
  it('tab forward wraps to next row and commits', () => {
    const g = makeGrid(3, 2);
    g.commitActiveRowEdit = vi.fn();
    g._focusCol = 1;
    key(g, 'Tab');
    expect(g._focusRow).toBe(1);
    expect(g._focusCol).toBe(0);
  });
  it('shift+tab reverse wraps and commits', () => {
    const g = makeGrid(3, 2);
    g.commitActiveRowEdit = vi.fn();
    g._focusRow = 1;
    g._focusCol = 0;
    key(g, 'Tab', { shiftKey: true });
    expect(g._focusRow).toBe(0);
    expect(g._focusCol).toBe(1);
  });
  it('home/end navigation moves to first/last column', () => {
    const g = makeGrid(2, 4);
    key(g, 'End');
    expect(g._focusCol).toBe(3);
    key(g, 'Home');
    expect(g._focusCol).toBe(0);
  });
  it('CTRL+Home navigates to first row, first cell', () => {
    const g = makeGrid(10, 5);
    g._focusRow = 5;
    g._focusCol = 3;
    key(g, 'Home', { ctrlKey: true });
    expect(g._focusRow).toBe(0);
    expect(g._focusCol).toBe(0);
  });
  it('CTRL+End navigates to last row, last cell', () => {
    const g = makeGrid(10, 5);
    g._focusRow = 2;
    g._focusCol = 1;
    key(g, 'End', { ctrlKey: true });
    expect(g._focusRow).toBe(9);
    expect(g._focusCol).toBe(4);
  });
  it('CTRL+Home/End commits active row edit', () => {
    const g = makeGrid(10, 5);
    g._focusRow = 5;
    g._focusCol = 3;
    g._activeEditRows = 5;
    g.commitActiveRowEdit = vi.fn();
    key(g, 'Home', { ctrlKey: true });
    expect(g.commitActiveRowEdit).toHaveBeenCalledTimes(1);
    g._focusRow = 5;
    g._focusCol = 3;
    g._activeEditRows = 5;
    key(g, 'End', { ctrlKey: true });
    expect(g.commitActiveRowEdit).toHaveBeenCalledTimes(2);
  });
  it.each([
    ['ctrlKey', { ctrlKey: true }],
    ['metaKey', { metaKey: true }],
  ])('%s+ArrowDown/Up jumps to last/first row in the same column (#493)', (_label, mod) => {
    const g = makeGrid(10, 5);
    g._focusRow = 4;
    g._focusCol = 2;
    const down = key(g, 'ArrowDown', mod);
    expect(g._focusRow).toBe(9);
    expect(g._focusCol).toBe(2);
    expect(down.defaultPrevented).toBe(true);
    const up = key(g, 'ArrowUp', mod);
    expect(g._focusRow).toBe(0);
    expect(g._focusCol).toBe(2);
    expect(up.defaultPrevented).toBe(true);
  });
  it('CTRL+ArrowUp/Down commits active row edit', () => {
    const g = makeGrid(10, 5);
    g._focusRow = 5;
    g._activeEditRows = 5;
    g.commitActiveRowEdit = vi.fn();
    key(g, 'ArrowDown', { ctrlKey: true });
    expect(g.commitActiveRowEdit).toHaveBeenCalledTimes(1);
    g._activeEditRows = 9;
    key(g, 'ArrowUp', { ctrlKey: true });
    expect(g.commitActiveRowEdit).toHaveBeenCalledTimes(2);
  });
  // NEW TESTS FOR ADDITIONAL BRANCHES
  it('shift+tab simple decrement without wrap and no commit', () => {
    const g = makeGrid(2, 3);
    g._focusRow = 0;
    g._focusCol = 2;
    g.commitActiveRowEdit = vi.fn();
    key(g, 'Tab', { shiftKey: true });
    expect(g._focusCol).toBe(1);
    expect(g.commitActiveRowEdit).not.toHaveBeenCalled();
  });
  it('tab at last cell last row still commits but does not move beyond', () => {
    const g = makeGrid(2, 2);
    g._focusRow = 1;
    g._focusCol = 1;
    g.commitActiveRowEdit = vi.fn();
    const e = key(g, 'Tab');
    expect(g._focusRow).toBe(1);
    expect(g._focusCol).toBe(1); // stays put
    expect(g.commitActiveRowEdit).toHaveBeenCalledTimes(1);
    expect(e.defaultPrevented).toBe(false); // native Tab leaves the grid (#746)
  });
  it('Tab is only cancelled when it moves focus; it leaves at either end and with no rows (#746)', () => {
    const g = makeGrid(2, 2);
    expect(key(g, 'Tab').defaultPrevented).toBe(true);
    expect(key(g, 'Tab', { shiftKey: true }).defaultPrevented).toBe(true);
    // First cell: Shift+Tab leaves.
    expect(key(g, 'Tab', { shiftKey: true }).defaultPrevented).toBe(false);
    expect([g._focusRow, g._focusCol]).toEqual([0, 0]);

    const empty = makeGrid(0, 3);
    expect(key(empty, 'Tab').defaultPrevented).toBe(false);
    expect(key(empty, 'Tab', { shiftKey: true }).defaultPrevented).toBe(false);
    expect(empty._focusCol).toBe(0); // no phantom column walk
  });
  it('arrow down while editing commits active row edit', () => {
    const g = makeGrid(5, 2);
    g._focusRow = 1;
    g._activeEditRows = 1;
    g.commitActiveRowEdit = vi.fn();
    key(g, 'ArrowDown');
    expect(g.commitActiveRowEdit).toHaveBeenCalled();
    expect(g._focusRow).toBe(2);
  });
  it('editing select column swallows ArrowDown without commit or movement', () => {
    const g = makeGrid(5, 2);
    g._columns[0].type = 'select';
    g._focusCol = 0;
    g._activeEditRows = 0;
    g.commitActiveRowEdit = vi.fn();
    g._focusRow = 0;
    key(g, 'ArrowDown');
    expect(g.commitActiveRowEdit).not.toHaveBeenCalled();
    expect(g._focusRow).toBe(0); // unchanged
  });
  it('Home/End inside input form field early-return without moving', () => {
    const g = makeGrid(2, 4);
    g._focusCol = 2;
    const input = document.createElement('input');
    key(g, 'End', { target: input });
    expect(g._focusCol).toBe(2); // unchanged because early return
    key(g, 'Home', { target: input });
    expect(g._focusCol).toBe(2); // unchanged
  });
  it('ArrowUp/Down inside number input early return no movement', () => {
    const g = makeGrid(5, 2);
    g._focusRow = 3;
    const input = document.createElement('input');
    input.type = 'number';
    key(g, 'ArrowDown', { target: input });
    expect(g._focusRow).toBe(3);
    key(g, 'ArrowUp', { target: input });
    expect(g._focusRow).toBe(3);
  });
  it('PageDown and PageUp fall back to 20 rows before layout and clamp', () => {
    const g = makeGrid(50, 2);
    g._focusRow = 0;
    key(g, 'PageDown');
    expect(g._focusRow).toBe(20);
    key(g, 'PageUp');
    expect(g._focusRow).toBe(0);
    g._focusRow = 40;
    key(g, 'PageDown');
    expect(g._focusRow).toBe(49); // clamped to last row (49)
  });
  // NOTE: Enter key editing is now handled by EditingPlugin, not core keyboard handler
  it('Enter dispatches cell-activate event', () => {
    const g = makeGrid(5, 2);
    const events: CustomEvent[] = [];
    g.dispatchEvent = (ev: Event) => {
      events.push(ev as CustomEvent);
      return true;
    };
    key(g, 'Enter');
    const activate = events.find((e) => e.type === 'cell-activate');
    expect(activate).toBeTruthy();
    expect(activate!.detail.rowIndex).toBe(0);
    expect(activate!.detail.colIndex).toBe(0);
  });
  it('Enter does not block keyboard navigation', () => {
    const g = makeGrid(5, 2);
    g._focusRow = 0;
    // Press Enter - should not prevent further navigation
    key(g, 'Enter');
    // Arrow Down should still work
    key(g, 'ArrowDown');
    expect(g._focusRow).toBe(1);
  });

  describe('Home/End scroll behavior', () => {
    function makeGridWithScrollArea(rows = 5, cols = 10) {
      // Create a grid with a mock scroll area element
      const scrollArea = document.createElement('div');
      scrollArea.className = 'tbw-scroll-area';
      // Mock scroll dimensions
      Object.defineProperty(scrollArea, 'scrollWidth', { value: 1000, configurable: true });
      Object.defineProperty(scrollArea, 'clientWidth', { value: 500, configurable: true });
      scrollArea.scrollLeft = 250; // Start in the middle

      const bodyEl = document.createElement('div');
      // Create mock rows with cells
      for (let r = 0; r < rows; r++) {
        const row = document.createElement('div');
        row.className = 'data-grid-row';
        for (let c = 0; c < cols; c++) {
          const cell = document.createElement('div');
          cell.className = 'cell';
          row.appendChild(cell);
        }
        bodyEl.appendChild(row);
      }

      const grid: any = {
        _rows: Array.from({ length: rows }, (_, i) => ({ id: i })),
        _columns: Array.from({ length: cols }, (_, i) => ({ field: 'c' + i })),
        get _visibleColumns() {
          return this._columns;
        },
        _focusRow: 0,
        _focusCol: 5, // Start in the middle column
        _virtualization: { enabled: false, start: 0, end: rows },
        _bodyEl: bodyEl,
        // Mock querySelector for light DOM grid element
        querySelector: (selector: string) => {
          if (selector === '.tbw-scroll-area') return scrollArea;
          return null;
        },
        refreshVirtualWindow: () => {
          /* empty */
        },
        focus: () => {
          /* mock focus for ensureCellVisible */
        },
        getHorizontalScrollOffsets: () => ({ left: 100, right: 100, skipScroll: false }),
      };
      return { grid, scrollArea };
    }

    it('Home key scrolls to far left (scrollLeft = 0)', () => {
      const { grid, scrollArea } = makeGridWithScrollArea();
      scrollArea.scrollLeft = 500; // Start scrolled right
      key(grid, 'Home');
      expect(scrollArea.scrollLeft).toBe(0);
    });

    it('End key scrolls to far right (scrollLeft = scrollWidth - clientWidth)', () => {
      const { grid, scrollArea } = makeGridWithScrollArea();
      scrollArea.scrollLeft = 0; // Start scrolled left
      key(grid, 'End');
      expect(scrollArea.scrollLeft).toBe(500); // 1000 - 500
    });

    it('End key scrolls to inline-end in RTL (#850)', () => {
      const { grid, scrollArea } = makeGridWithScrollArea();
      scrollArea.setAttribute('dir', 'rtl');
      scrollArea.style.direction = 'rtl';
      scrollArea.scrollLeft = 0;
      key(grid, 'End');
      expect(scrollArea.scrollLeft).toBe(-500);
    });

    it('End key honors a computed LTR override under RTL ancestry (#850)', () => {
      const { grid, scrollArea } = makeGridWithScrollArea();
      const ancestry = document.createElement('div');
      ancestry.setAttribute('dir', 'rtl');
      const host = document.createElement('div');
      host.style.direction = 'ltr';
      ancestry.appendChild(host);
      host.appendChild(scrollArea);
      scrollArea.scrollLeft = 0;
      const styleSpy = vi.spyOn(globalThis, 'getComputedStyle').mockReturnValue({
        direction: 'ltr',
      } as CSSStyleDeclaration);

      key(grid, 'End');

      expect(scrollArea.scrollLeft).toBe(500);
      styleSpy.mockRestore();
    });

    it('Home key scrolls left even when target cell is pinned (would normally skip scroll)', () => {
      const { grid, scrollArea } = makeGridWithScrollArea();
      // Make getHorizontalScrollOffsets return skipScroll: true (as if first column is pinned)
      grid.getHorizontalScrollOffsets = () => ({ left: 100, right: 0, skipScroll: true });
      scrollArea.scrollLeft = 500;
      key(grid, 'Home');
      // Should still scroll to 0 because Home forces scroll
      expect(scrollArea.scrollLeft).toBe(0);
    });

    it('CTRL+Home scrolls to far left and navigates to first row', () => {
      const { grid, scrollArea } = makeGridWithScrollArea();
      grid._focusRow = 3;
      grid._focusCol = 5;
      scrollArea.scrollLeft = 500;
      key(grid, 'Home', { ctrlKey: true });
      expect(grid._focusRow).toBe(0);
      expect(grid._focusCol).toBe(0);
      expect(scrollArea.scrollLeft).toBe(0);
    });

    it('CTRL+End scrolls to far right and navigates to last row', () => {
      const { grid, scrollArea } = makeGridWithScrollArea();
      grid._focusRow = 0;
      grid._focusCol = 0;
      scrollArea.scrollLeft = 0;
      key(grid, 'End', { ctrlKey: true });
      expect(grid._focusRow).toBe(4); // 5 rows, last is index 4
      expect(grid._focusCol).toBe(9); // 10 cols, last is index 9
      expect(scrollArea.scrollLeft).toBe(500); // 1000 - 500
    });

    it('CTRL+End scrolls to inline-end in RTL (#850)', () => {
      const { grid, scrollArea } = makeGridWithScrollArea();
      scrollArea.setAttribute('dir', 'rtl');
      scrollArea.style.direction = 'rtl';
      grid._focusRow = 0;
      grid._focusCol = 0;
      scrollArea.scrollLeft = 0;
      key(grid, 'End', { ctrlKey: true });
      expect(grid._focusRow).toBe(4);
      expect(grid._focusCol).toBe(9);
      expect(scrollArea.scrollLeft).toBe(-500);
    });
  });

  describe('cell-activate event', () => {
    it('dispatches cell-activate event on Enter key with correct detail', () => {
      const grid = makeGrid(3, 3);
      grid._focusRow = 1;
      grid._focusCol = 2;

      key(grid, 'Enter');

      // The mock grid captures events in __events array
      const activateEvent = grid.__events.find((e: CustomEvent) => e.type === 'cell-activate');
      expect(activateEvent).toBeDefined();
      expect(activateEvent.detail.rowIndex).toBe(1);
      expect(activateEvent.detail.colIndex).toBe(2);
    });

    it('dispatches cancelable cell-activate event', () => {
      const grid = makeGrid(3, 3);
      grid._focusRow = 1;
      grid._focusCol = 1;

      key(grid, 'Enter');

      const activateEvent = grid.__events.find((e: CustomEvent) => e.type === 'cell-activate');
      expect(activateEvent).toBeDefined();
      expect(activateEvent.cancelable).toBe(true);
    });

    it('keyboard cell-activate bubbles and crosses shadow roots like the pointer one', () => {
      const grid = makeGrid(3, 3);
      grid._focusRow = 1;
      grid._focusCol = 1;

      key(grid, 'Enter');

      const activateEvent = grid.__events.find((e: CustomEvent) => e.type === 'cell-activate');
      expect(activateEvent.detail.trigger).toBe('keyboard');
      expect(activateEvent.bubbles).toBe(true);
      expect(activateEvent.composed).toBe(true);
    });

    it('prevents keyboard default when event.preventDefault() is called', () => {
      // Override dispatchEvent to simulate preventDefault
      const grid = makeGrid(3, 3);
      grid._focusRow = 1;
      grid._focusCol = 1;
      grid.dispatchEvent = (ev: CustomEvent) => {
        grid.__events.push(ev);
        // Simulate consumer calling preventDefault
        ev.preventDefault();
        return false;
      };

      const e = key(grid, 'Enter');

      // The keyboard handler should have called preventDefault on the original keydown event
      expect(e.defaultPrevented).toBe(true);
    });
  });

  describe('focus management', () => {
    /**
     * Create a grid mock with real DOM elements so focus behavior can be tested.
     * The grid element itself is an ordinary div with tabindex=0 that acts as
     * the host element (standing in for <tbw-grid>).
     */
    function makeGridWithDOM(rows = 5, cols = 3) {
      const gridEl = document.createElement('div');
      gridEl.tabIndex = 0;
      document.body.appendChild(gridEl);

      const bodyEl = document.createElement('div');
      gridEl.appendChild(bodyEl);

      for (let r = 0; r < rows; r++) {
        const rowEl = document.createElement('div');
        rowEl.className = 'data-grid-row';
        for (let c = 0; c < cols; c++) {
          const cell = document.createElement('div');
          cell.className = 'cell';
          cell.setAttribute('data-row', String(r));
          cell.setAttribute('data-col', String(c));
          rowEl.appendChild(cell);
        }
        bodyEl.appendChild(rowEl);
      }

      // Build a mock InternalGrid backed by the real DOM
      const grid: any = Object.create(gridEl);
      Object.assign(grid, {
        _rows: Array.from({ length: rows }, (_, i) => ({ id: i })),
        _columns: Array.from({ length: cols }, (_, i) => ({ field: 'c' + i })),
        get _visibleColumns() {
          return this._columns;
        },
        _focusRow: 0,
        _focusCol: 0,
        _virtualization: { enabled: false, start: 0, end: rows },
        _bodyEl: bodyEl,
        refreshVirtualWindow: () => false,
        querySelector: (sel: string) => gridEl.querySelector(sel),
        dispatchEvent: (ev: Event) => gridEl.dispatchEvent(ev),
        focus: (opts?: FocusOptions) => gridEl.focus(opts),
      });
      return { grid, gridEl, bodyEl };
    }

    afterEach(() => {
      document.body.innerHTML = '';
    });

    it('ArrowDown keeps focus on the grid element, not individual cells', () => {
      const { grid, gridEl } = makeGridWithDOM();
      gridEl.focus();
      expect(document.activeElement).toBe(gridEl);

      key(grid, 'ArrowDown');

      // Focus should remain on the grid element — NOT on a cell.
      // Focusing cells directly risks losing focus to <body> when cells are
      // detached by virtualization recycling.
      expect(document.activeElement).toBe(gridEl);
      expect(grid._focusRow).toBe(1);
    });

    it('Shift+ArrowDown keeps focus on grid element', () => {
      const { grid, gridEl } = makeGridWithDOM();
      gridEl.focus();

      key(grid, 'ArrowDown', { shiftKey: true });

      expect(document.activeElement).toBe(gridEl);
      expect(grid._focusRow).toBe(1);
    });

    it('Tab keeps focus on grid element when not editing', () => {
      const { grid, gridEl } = makeGridWithDOM();
      gridEl.focus();

      key(grid, 'Tab');

      expect(document.activeElement).toBe(gridEl);
    });

    it('ArrowDown focuses editor when in editing mode', () => {
      const { grid, gridEl, bodyEl } = makeGridWithDOM(5, 2);
      grid._activeEditRows = 1;
      grid.commitActiveRowEdit = vi.fn();

      // Mark the target cell (row 2, col 0) as editing with a focusable editor
      const targetRow = bodyEl.querySelectorAll('.data-grid-row')[2];
      const targetCell = targetRow.querySelector('.cell[data-col="0"]') as HTMLElement;
      targetCell.classList.add('editing');
      const input = document.createElement('input');
      input.type = 'text';
      targetCell.appendChild(input);

      gridEl.focus();
      grid._focusRow = 1;
      grid._focusCol = 0;

      key(grid, 'ArrowDown');

      // Should focus the editor input inside the editing cell
      expect(document.activeElement).toBe(input);
    });
  });

  // Regression for #326: above the browser height cap the spacer is clamped
  // and `scrollTop` lives in a different coordinate space than `rowIndex *
  // rowHeight`. ensureCellVisible() must translate through the scroll mapping
  // so per-row keyboard nav still keeps the focused row in view.
  describe('above MAX_ELEMENT_HEIGHT_PX (fractional scroll mapping)', () => {
    function makeCappedGrid(focusRow: number) {
      const rowHeight = 34;
      const totalRows = 10_000_000;
      const viewportHeight = 400;
      const rawContentHeight = totalRows * rowHeight; // 340M px
      const spacerHeight = 33_500_000; // MAX_ELEMENT_HEIGHT_PX
      const scrollEl = {
        scrollTop: 0,
        clientHeight: viewportHeight,
      } as unknown as HTMLElement;
      const viewportEl = { clientHeight: viewportHeight } as unknown as HTMLElement;
      const grid: any = {
        _rows: { length: totalRows } as any[],
        _columns: [{ field: 'c0' }],
        get _visibleColumns() {
          return this._columns;
        },
        _focusRow: focusRow,
        _focusCol: 0,
        _virtualization: {
          enabled: true,
          rowHeight,
          container: scrollEl,
          viewportEl,
          start: focusRow,
          end: focusRow + 12,
          scrollMapping: {
            rawContentHeight,
            spacerHeight,
            viewportHeight,
            capped: true,
          },
        },
        _bodyEl: document.createElement('div'),
        refreshVirtualWindow: () => {
          /* empty */
        },
        dispatchEvent: () => true,
        querySelector: () => null,
      };
      return { grid, scrollEl, rowHeight, spacerHeight, viewportHeight };
    }

    it('ArrowDown one row at a time advances by exactly one row index', () => {
      const { grid } = makeCappedGrid(5_000_000);
      key(grid, 'ArrowDown');
      expect(grid._focusRow).toBe(5_000_001);
      key(grid, 'ArrowDown');
      expect(grid._focusRow).toBe(5_000_002);
    });

    it('ArrowDown writes a scrollTop within the clamped spacer (never past the cap)', () => {
      const { grid, scrollEl, spacerHeight, viewportHeight } = makeCappedGrid(5_000_000);
      // Simulate the native scrollTop the browser would currently report for
      // a focused row near the middle of the dataset (mapped from virtual).
      scrollEl.scrollTop = (5_000_000 * 34 * (spacerHeight - viewportHeight)) / (10_000_000 * 34 - viewportHeight);

      key(grid, 'ArrowDown');

      // The new scrollTop must fit inside the clamped spacer's scrollable
      // extent. The pre-fix code would write ~5_000_001 * 34 = 170M, which
      // the browser silently clamps to MAX, leaving focus off-screen.
      expect(scrollEl.scrollTop).toBeLessThanOrEqual(spacerHeight - viewportHeight);
      expect(scrollEl.scrollTop).toBeGreaterThan(0);
    });

    it('ArrowUp from a row near the end maps back to a reachable scrollTop', () => {
      const { grid, scrollEl, spacerHeight, viewportHeight } = makeCappedGrid(9_999_999);
      // Place native scrollTop at the bottom of the clamped spacer.
      scrollEl.scrollTop = spacerHeight - viewportHeight;

      key(grid, 'ArrowUp');

      expect(grid._focusRow).toBe(9_999_998);
      expect(scrollEl.scrollTop).toBeLessThanOrEqual(spacerHeight - viewportHeight);
      expect(scrollEl.scrollTop).toBeGreaterThanOrEqual(0);
    });
  });

  // WCAG 2.2 SC 2.4.11 Focus Not Obscured (Minimum)
  describe('vertical scroll offsets (#449)', () => {
    const ROW_H = 30;
    const VIEWPORT_H = 300; // 10 rows

    /** happy-dom has no layout engine, so `clientHeight` must be stubbed explicitly. */
    function makeViewportEl(clientHeight: number): HTMLElement {
      const el = document.createElement('div');
      Object.defineProperty(el, 'clientHeight', { value: clientHeight });
      return el;
    }

    function makeVirtualGrid(focusRow: number, offsets?: Record<string, unknown>) {
      const scrollEl = makeViewportEl(VIEWPORT_H);
      const grid: any = {
        _rows: Array.from({ length: 100 }, (_, i) => ({ id: i })),
        _columns: [{ field: 'c0' }],
        get _visibleColumns() {
          return this._columns;
        },
        _focusRow: focusRow,
        _focusCol: 0,
        _virtualization: {
          enabled: true,
          rowHeight: ROW_H,
          container: scrollEl,
          viewportEl: makeViewportEl(VIEWPORT_H),
          scrollMapping: createIdentityScrollMapping(),
          start: 0,
          end: 100,
        },
        _bodyEl: document.createElement('div'),
        refreshVirtualWindow: () => {
          /* empty */
        },
        dispatchEvent: () => true,
        querySelector: () => null,
        _pluginManager: { onKeyDown: () => false, getVerticalScrollOffsets: () => offsets ?? { top: 0, bottom: 0 } },
      };
      return { grid, scrollEl };
    }

    it('PageDown/PageUp move one viewport of rows', () => {
      const { grid } = makeVirtualGrid(5);
      key(grid, 'PageDown');
      expect(grid._focusRow).toBe(15); // 300px / 30px = 10 rows
      key(grid, 'PageUp');
      expect(grid._focusRow).toBe(5);
    });

    it('PageDown excludes the band an overlay obscures', () => {
      const { grid } = makeVirtualGrid(0, { top: 60, bottom: 30 });
      key(grid, 'PageDown');
      expect(grid._focusRow).toBe(7); // (300 - 90) / 30
    });

    it('PageDown reaches the last row when the viewport shows every row', () => {
      const { grid } = makeVirtualGrid(0);
      grid._virtualization.viewportEl = makeViewportEl(100 * ROW_H);
      key(grid, 'PageDown');
      expect(grid._focusRow).toBe(99);
    });

    it('PageDown/PageUp page by pixel height with variable row heights', () => {
      const { grid } = makeVirtualGrid(0);
      // Rows alternate 30px / 90px; a 300px page from row 0 lands inside row 5 (270-360px).
      let offset = 0;
      grid._virtualization.variableHeights = true;
      grid._virtualization.positionCache = grid._rows.map((_: unknown, i: number) => {
        const height = i % 2 ? 90 : 30;
        const entry = { offset, height, measured: true };
        offset += height;
        return entry;
      });
      key(grid, 'PageDown');
      expect(grid._focusRow).toBe(5);
      key(grid, 'PageUp');
      expect(grid._focusRow).toBe(0);
    });

    it('PageDown still advances when a row is taller than the viewport', () => {
      const { grid } = makeVirtualGrid(3);
      grid._virtualization.variableHeights = true;
      grid._virtualization.positionCache = grid._rows.map((_: unknown, i: number) => ({
        offset: i * 1000,
        height: 1000,
        measured: true,
      }));
      key(grid, 'PageDown');
      expect(grid._focusRow).toBe(4);
      key(grid, 'PageUp');
      expect(grid._focusRow).toBe(3);
    });

    it('scrolls a variable-height row fully into view using its measured geometry', () => {
      // Rows are 90px tall: row 4 spans 360..450, below the 300px viewport.
      // A uniform `index × rowHeight` estimate (120..150) would wrongly treat it as visible.
      const { grid, scrollEl } = makeVirtualGrid(3);
      grid._virtualization.variableHeights = true;
      grid._virtualization.positionCache = grid._rows.map((_: unknown, i: number) => ({
        offset: i * 90,
        height: 90,
        measured: true,
      }));
      key(grid, 'ArrowDown');
      expect(grid._focusRow).toBe(4);
      expect(scrollEl.scrollTop).toBe(150); // 450 - 300
    });

    it('scrolls a row clear of an overlay covering the top of the viewport', () => {
      // Sticky-rows overlay is 60px (2 rows) tall. Focus row 4 sits at y=120.
      const { grid, scrollEl } = makeVirtualGrid(5, { top: 60, bottom: 0 });
      scrollEl.scrollTop = 150; // rows 0-4 scrolled off; row 5 (y=150) is under the overlay

      key(grid, 'ArrowUp'); // → row 4, y = 120

      // Without the offset the grid would scroll to 120 and leave the row
      // hidden beneath the 60px overlay. It must land at 120 - 60 = 60.
      expect(grid._focusRow).toBe(4);
      expect(scrollEl.scrollTop).toBe(60);
    });

    it('leaves scroll untouched when the row is already below the overlay', () => {
      const { grid, scrollEl } = makeVirtualGrid(4, { top: 60, bottom: 0 });
      scrollEl.scrollTop = 60; // visible band is y 120..360; row 5 at y=150 is clear

      key(grid, 'ArrowDown'); // → row 5

      expect(grid._focusRow).toBe(5);
      expect(scrollEl.scrollTop).toBe(60);
    });

    it('accounts for a bottom offset when scrolling downward', () => {
      const { grid, scrollEl } = makeVirtualGrid(9, { top: 0, bottom: 45 });
      scrollEl.scrollTop = 0; // usable band is y 0..255, so row 9 (150..180) is fine

      key(grid, 'ArrowDown'); // → row 10, y = 300..330, past the 255 usable bottom

      expect(grid._focusRow).toBe(10);
      // target = y - usableHeight + rowHeight = 300 - 255 + 30 = 75
      expect(scrollEl.scrollTop).toBe(75);
    });

    it('honours skipScroll from a plugin that already renders the row', () => {
      const { grid, scrollEl } = makeVirtualGrid(5, { top: 60, bottom: 0, skipScroll: true });
      scrollEl.scrollTop = 500;

      key(grid, 'ArrowUp');

      expect(grid._focusRow).toBe(4);
      expect(scrollEl.scrollTop).toBe(500);
    });

    it('behaves as before when no plugin reports an offset', () => {
      const { grid, scrollEl } = makeVirtualGrid(5);
      scrollEl.scrollTop = 150;

      key(grid, 'ArrowUp'); // → row 4 at y=120

      expect(scrollEl.scrollTop).toBe(120);
    });

    it('ignores offsets that would leave no usable viewport', () => {
      const { grid, scrollEl } = makeVirtualGrid(5, { top: 400, bottom: 0 });
      scrollEl.scrollTop = 150;

      key(grid, 'ArrowUp');

      expect(grid._focusRow).toBe(4);
      expect(scrollEl.scrollTop).toBe(150);
    });

    it('never writes a negative scrollTop for rows near the top', () => {
      const { grid, scrollEl } = makeVirtualGrid(1, { top: 60, bottom: 0 });
      scrollEl.scrollTop = 30;

      key(grid, 'ArrowUp'); // → row 0 at y=0; 0 - 60 would be negative

      expect(scrollEl.scrollTop).toBe(0);
    });
  });

  // #1062: a single press follows the browser's smooth-scrolling setting; a held key stays instant.
  describe('smooth single presses (#1062)', () => {
    const ROW_H = 30;
    let frames: FrameRequestCallback[];
    let now: number;

    beforeEach(() => {
      frames = [];
      now = 0;
      vi.spyOn(performance, 'now').mockImplementation(() => now);
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => frames.push(cb));
      vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => (frames = []));
    });

    /** A real host (the motion preference is read off it) with 100 rows and rows 0–9 rendered. */
    function makeHostGrid() {
      const host = document.createElement('div');
      host.style.setProperty('--tbw-animation-enabled', '1');
      document.body.append(host);
      const scrollEl = document.createElement('div');
      let top = 0;
      Object.defineProperties(scrollEl, {
        scrollTop: { get: () => top, set: (v: number) => (top = Math.min(2700, Math.max(0, v))) },
        scrollHeight: { value: 3000 },
        clientHeight: { value: 300 },
      });
      // Browser setting on: the native smooth scroll has not moved when scrollTo returns.
      scrollEl.scrollTo = vi.fn() as typeof scrollEl.scrollTo;
      const bodyEl = document.createElement('div');
      for (let i = 0; i < 10; i++) {
        bodyEl.insertAdjacentHTML(
          'beforeend',
          '<div class="data-grid-row"><div class="cell" data-col="0"></div></div>',
        );
      }
      const grid = Object.assign(host, {
        _rows: Array.from({ length: 100 }, (_, i) => ({ id: i })),
        _columns: [{ field: 'c0' }],
        _visibleColumns: [{ field: 'c0' }],
        _focusRow: 0,
        _focusCol: 0,
        _virtualization: {
          enabled: true,
          rowHeight: ROW_H,
          container: scrollEl,
          viewportEl: scrollEl,
          scrollMapping: createIdentityScrollMapping(),
          start: 0,
          end: 10,
        },
        _bodyEl: bodyEl,
        refreshVirtualWindow: () => false,
      });
      return { grid, scrollEl, bodyEl };
    }

    /** Run animation frames until the scroll animation settles. */
    const runFrames = () => {
      for (let i = 0; i < 200 && frames.length; i++) {
        now += 16;
        frames.splice(0).forEach((cb) => cb(now));
      }
    };

    const press = (grid: HTMLElement, k: string, init: KeyboardEventInit = {}) =>
      handleGridKeyDown(
        grid as any,
        new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }),
      );

    it('animates a single press and applies focus once the animated row renders', () => {
      const { grid, scrollEl, bodyEl } = makeHostGrid();
      press(grid, 'End', { ctrlKey: true });
      expect(grid._focusRow).toBe(99);
      expect(scrollEl.scrollTo).toHaveBeenCalledWith({ top: 2700, behavior: 'smooth' });
      expect(scrollEl.scrollTop).toBe(0);
      // Row 99 is not rendered yet, so nothing carries the focus ring.
      expect(bodyEl.querySelector('.cell-focus')).toBeNull();

      // The scroll events render rows 90–99 while the animation runs.
      grid._virtualization.start = 90;
      grid._virtualization.end = 100;
      runFrames();
      expect(scrollEl.scrollTop).toBe(2700);
      expect(bodyEl.children[9].querySelector('.cell')?.classList.contains('cell-focus')).toBe(true);
    });

    it('does not pull focus back when it left the grid during the animation', () => {
      const { grid, scrollEl, bodyEl } = makeHostGrid();
      // Even into a registered external focus container, which containsFocus accepts.
      Object.assign(grid, { containsFocus: () => true });
      press(grid, 'End', { ctrlKey: true });
      const outside = document.createElement('input');
      document.body.append(outside);
      outside.focus();
      grid._virtualization.start = 90;
      grid._virtualization.end = 100;
      runFrames();
      expect(scrollEl.scrollTop).toBe(2700);
      expect(document.activeElement).toBe(outside);
      expect(bodyEl.querySelector('.cell-focus')).toBeNull();
    });

    it('a held key cancels a running animation and scrolls from where it is', () => {
      const { grid, scrollEl } = makeHostGrid();
      press(grid, 'End', { ctrlKey: true });
      expect(scrollEl.scrollTop).toBe(0);
      // The row is visible at the animation's destination, not yet on screen.
      press(grid, 'End', { ctrlKey: true, repeat: true });
      expect(scrollEl.scrollTop).toBe(2700);
      expect(frames).toHaveLength(0);
    });

    it('a newer request that finds its cell replaces a pending completion (Home during Ctrl+End)', () => {
      const { grid, scrollEl } = makeHostGrid();
      press(grid, 'End', { ctrlKey: true });
      expect(getScrollAnimator(scrollEl).settle).toBeDefined();
      // Row 99 rendered mid-glide; Home now finds its cell straight away.
      grid._virtualization.start = 90;
      grid._virtualization.end = 100;
      press(grid, 'Home');
      expect(getScrollAnimator(scrollEl).settle).toBeUndefined();
    });

    it('a focus move stops a running horizontal wheel glide', () => {
      const { grid } = makeHostGrid();
      const scrollArea = document.createElement('div');
      scrollArea.className = 'tbw-scroll-area';
      Object.defineProperties(scrollArea, { scrollWidth: { value: 2000 }, clientWidth: { value: 500 } });
      scrollArea.scrollTo = vi.fn() as typeof scrollArea.scrollTo;
      grid.append(scrollArea);
      grid._bodyEl.remove();
      scrollArea.append(grid._bodyEl);
      const glide = getScrollAnimator(scrollArea, true);
      glide.by(300, true);
      expect(glide.target).toBe(300);
      press(grid, 'ArrowDown'); // row 1: visible, no vertical scroll
      expect(glide.target).toBeUndefined();
    });

    it('scrolls instantly for a key pressed while editing, even when the key commits the edit', () => {
      const { grid, scrollEl } = makeHostGrid();
      Object.assign(grid, {
        _activeEditRows: 0,
        commitActiveRowEdit: () => Object.assign(grid, { _activeEditRows: -1 }),
      });
      press(grid, 'End', { ctrlKey: true });
      expect(grid._focusRow).toBe(99);
      expect(scrollEl.scrollTop).toBe(2700);
      expect(scrollEl.scrollTo).not.toHaveBeenCalled();
    });

    it('scrolls instantly while a key is held', () => {
      const { grid, scrollEl } = makeHostGrid();
      grid._focusRow = 9;
      press(grid, 'ArrowDown', { repeat: true });
      expect(grid._focusRow).toBe(10);
      expect(scrollEl.scrollTop).toBe(30);
      expect(scrollEl.scrollTo).not.toHaveBeenCalled();
      // Positive control: the same press, not held, animates.
      press(grid, 'ArrowDown');
      expect(scrollEl.scrollTo).toHaveBeenCalledWith({ top: 60, behavior: 'smooth' });
    });
  });
});
