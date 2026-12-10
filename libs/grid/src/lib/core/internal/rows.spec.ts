import { describe, expect, it, vi } from 'vitest';
import { setCellLoadingState, setRowLoadingState } from './loading';
import { handleRowClick, renderVisibleRows, syncHeaderRowCount } from './rows';

/**
 * Creates a minimal InternalGrid mock for row rendering tests.
 */
function makeGrid() {
  const bodyEl = document.createElement('div');
  // Create a real DOM element for the grid to support querySelector
  const gridEl = document.createElement('div') as any;
  gridEl._rows = [
    { id: 1, name: 'Alpha', active: true, date: new Date('2024-01-01') },
    { id: 2, name: 'Beta', active: false, date: '2024-01-02' },
  ];
  gridEl._columns = [
    { field: 'id' },
    { field: 'name' },
    { field: 'active', type: 'boolean', editable: true },
    { field: 'date', type: 'date' },
  ];
  Object.defineProperty(gridEl, '_visibleColumns', {
    get() {
      return this._columns.filter((c: any) => !c.hidden);
    },
  });
  gridEl._bodyEl = bodyEl;
  gridEl._rowPool = [];
  gridEl._changedRowIdsSet = new Set<string>();
  gridEl._rowEditSnapshots = new Map<number, any>();
  gridEl._activeEditRows = -1;
  Object.defineProperty(gridEl, 'changedRowIds', {
    get() {
      return Array.from(this._changedRowIdsSet) as string[];
    },
  });
  Object.defineProperty(gridEl, 'changedRows', {
    get() {
      return this._rows.filter((row: any) => {
        const id = row.id != null ? String(row.id) : undefined;
        return id && this._changedRowIdsSet.has(id);
      });
    },
  });
  gridEl.getRowId = (row: any) => {
    if (row.id != null) return String(row.id);
    throw new Error('No ID');
  };
  gridEl.findRenderedRowElement = (ri: number) => bodyEl.querySelectorAll('.data-grid-row')[ri] || null;
  gridEl._focusRow = -1;
  gridEl._focusCol = -1;
  gridEl.__events = [];
  gridEl.dispatchEvent = (ev: any) => {
    gridEl.__events.push(ev);
  };
  gridEl.effectiveConfig = {};
  return gridEl;
}

describe('renderVisibleRows', () => {
  it('creates row elements for visible range', () => {
    const g = makeGrid();
    renderVisibleRows(g, 0, 2, 1);
    const rows = g._bodyEl.querySelectorAll('.data-grid-row');
    expect(rows.length).toBe(2);
  });

  it('sets role=row on each row element', () => {
    const g = makeGrid();
    renderVisibleRows(g, 0, 2, 1);
    const rows = g._bodyEl.querySelectorAll('.data-grid-row');
    rows.forEach((row: Element) => {
      expect(row.getAttribute('role')).toBe('row');
    });
  });

  it('renders cells for each column', () => {
    const g = makeGrid();
    renderVisibleRows(g, 0, 1, 1);
    const row = g._bodyEl.querySelector('.data-grid-row')!;
    const cells = row.querySelectorAll('.cell');
    expect(cells.length).toBe(4);
  });

  it('keeps editable and boolean cells out of the tab order', () => {
    const g = makeGrid();
    renderVisibleRows(g, 0, 1, 1);
    const row = g._bodyEl.querySelector('.data-grid-row')!;
    const activeCell = row.querySelector('.cell[data-col="2"]') as HTMLElement;
    expect(activeCell.tabIndex).toBe(-1);
  });

  it('formats boolean cells with checkbox glyphs', () => {
    const g = makeGrid();
    renderVisibleRows(g, 0, 2, 1);
    const rows = g._bodyEl.querySelectorAll('.data-grid-row');
    const activeCell0 = rows[0].querySelector('.cell[data-col="2"]') as HTMLElement;
    const activeCell1 = rows[1].querySelector('.cell[data-col="2"]') as HTMLElement;
    expect(activeCell0.textContent?.length).toBeGreaterThan(0);
    expect(activeCell1.textContent?.length).toBeGreaterThan(0);
  });

  it('formats date cells', () => {
    const g = makeGrid();
    renderVisibleRows(g, 0, 2, 1);
    const rows = g._bodyEl.querySelectorAll('.data-grid-row');
    const dateCell0 = rows[0].querySelector('.cell[data-col="3"]') as HTMLElement;
    const dateCell1 = rows[1].querySelector('.cell[data-col="3"]') as HTMLElement;
    expect(dateCell0.textContent?.length).toBeGreaterThan(0);
    expect(dateCell1.textContent?.length).toBeGreaterThan(0);
  });

  it('uses row pool for efficient DOM reuse', () => {
    const g = makeGrid();
    renderVisibleRows(g, 0, 2, 1);
    expect(g._rowPool.length).toBe(2);
    const firstPool = [...g._rowPool];
    renderVisibleRows(g, 0, 2, 1);
    expect(g._rowPool[0]).toBe(firstPool[0]);
    expect(g._rowPool[1]).toBe(firstPool[1]);
  });

  it('fast patch updates modified cell content', () => {
    const g = makeGrid();
    renderVisibleRows(g, 0, 2, 1);
    g._rows[1].name = 'BetaX';
    renderVisibleRows(g, 0, 2, 1);
    const secondRow = g._bodyEl.querySelectorAll('.data-grid-row')[1];
    const nameCell = secondRow.querySelector('.cell[data-col="1"]') as HTMLElement;
    expect(nameCell.textContent).toBe('BetaX');
  });

  it('rebuilds external view placeholder when missing', () => {
    const bodyEl = document.createElement('div');
    const g = document.createElement('div') as any;
    g._rows = [{ id: 1, viewval: 'A' }];
    g._columns = [
      {
        field: 'viewval',
        externalView: {
          mount: ({ placeholder, context }: any) => {
            placeholder.textContent = context.value;
          },
        },
      },
    ];
    Object.defineProperty(g, '_visibleColumns', {
      get() {
        return this._columns.filter((c: any) => !c.hidden);
      },
    });
    g._bodyEl = bodyEl;
    g._rowPool = [];
    g._changedRowIdsSet = new Set<string>();
    g.changedRowIds = [];
    g.getRowId = (row: any) => (row.id != null ? String(row.id) : undefined);
    g._rowEditSnapshots = new Map<number, any>();
    g._activeEditRows = -1;
    g.findRenderedRowElement = (ri: number) => bodyEl.querySelectorAll('.data-grid-row')[ri] || null;
    g._focusRow = 0;
    g._focusCol = 0;
    g.dispatchEvent = () => {
      /* noop */
    };
    renderVisibleRows(g, 0, 1, 1);
    const rowEl = bodyEl.querySelector('.data-grid-row')!;
    const placeholder = rowEl.querySelector('[data-external-view]');
    placeholder?.remove();
    renderVisibleRows(g, 0, 1, 1);
    expect(rowEl.querySelector('[data-external-view]')).toBeTruthy();
  });

  it('shrinks row pool when fewer rows needed', () => {
    const g = makeGrid();
    renderVisibleRows(g, 0, 2, 1);
    expect(g._rowPool.length).toBe(2);
    g._rows = [g._rows[0]];
    renderVisibleRows(g, 0, 1, 1);
    expect(g._rowPool.length).toBe(1);
  });

  it('supports renderer as an alias for viewRenderer (string template)', () => {
    const bodyEl = document.createElement('div');
    const g = document.createElement('div') as any;
    g._rows = [{ id: 1, status: 'active' }];
    g._columns = [
      {
        field: 'status',
        // Using 'renderer' alias instead of 'viewRenderer'
        renderer: (ctx: any) => `<span class="badge">${ctx.value}</span>`,
      },
    ];
    Object.defineProperty(g, '_visibleColumns', {
      get() {
        return this._columns.filter((c: any) => !c.hidden);
      },
    });
    g._bodyEl = bodyEl;
    g._rowPool = [];
    g._changedRowIdsSet = new Set<string>();
    g.changedRowIds = [];
    g.getRowId = (row: any) => (row.id != null ? String(row.id) : undefined);
    g._rowEditSnapshots = new Map<number, any>();
    g._activeEditRows = -1;
    g.findRenderedRowElement = (ri: number) => bodyEl.querySelectorAll('.data-grid-row')[ri] || null;
    g._focusRow = 0;
    g._focusCol = 0;
    g.dispatchEvent = () => {
      /* noop */
    };
    renderVisibleRows(g, 0, 1, 1);
    const cell = bodyEl.querySelector('.cell') as HTMLElement;
    const badge = cell.querySelector('.badge');
    expect(badge).toBeTruthy();
    expect(badge?.textContent).toBe('active');
  });

  it('supports renderer as an alias for viewRenderer (DOM element)', () => {
    const bodyEl = document.createElement('div');
    const g = document.createElement('div') as any;
    g._rows = [{ id: 1, name: 'Test' }];
    g._columns = [
      {
        field: 'name',
        // Using 'renderer' alias with DOM element return
        renderer: (ctx: any) => {
          const btn = document.createElement('button');
          btn.className = 'action-btn';
          btn.textContent = ctx.value;
          return btn;
        },
      },
    ];
    Object.defineProperty(g, '_visibleColumns', {
      get() {
        return this._columns.filter((c: any) => !c.hidden);
      },
    });
    g._bodyEl = bodyEl;
    g._rowPool = [];
    g._changedRowIdsSet = new Set<string>();
    g.changedRowIds = [];
    g.getRowId = (row: any) => (row.id != null ? String(row.id) : undefined);
    g._rowEditSnapshots = new Map<number, any>();
    g._activeEditRows = -1;
    g.findRenderedRowElement = (ri: number) => bodyEl.querySelectorAll('.data-grid-row')[ri] || null;
    g._focusRow = 0;
    g._focusCol = 0;
    g.dispatchEvent = () => {
      /* noop */
    };
    renderVisibleRows(g, 0, 1, 1);
    const cell = bodyEl.querySelector('.cell') as HTMLElement;
    const btn = cell.querySelector('button.action-btn');
    expect(btn).toBeTruthy();
    expect(btn?.textContent).toBe('Test');
  });

  it('passes grid reference in CellRenderContext', () => {
    const bodyEl = document.createElement('div');
    const g = document.createElement('div') as any;
    let capturedGrid: unknown = undefined;
    g._rows = [{ id: 1, name: 'Test' }];
    g._columns = [
      {
        field: 'name',
        viewRenderer: (ctx: any) => {
          capturedGrid = ctx.grid;
          return document.createTextNode(ctx.value);
        },
      },
    ];
    Object.defineProperty(g, '_visibleColumns', {
      get() {
        return this._columns.filter((c: any) => !c.hidden);
      },
    });
    g._bodyEl = bodyEl;
    g._rowPool = [];
    g._changedRowIdsSet = new Set<string>();
    g.changedRowIds = [];
    g.getRowId = (row: any) => (row.id != null ? String(row.id) : undefined);
    g._rowEditSnapshots = new Map<number, any>();
    g._activeEditRows = -1;
    g.findRenderedRowElement = (ri: number) => bodyEl.querySelectorAll('.data-grid-row')[ri] || null;
    g._focusRow = 0;
    g._focusCol = 0;
    g.dispatchEvent = () => {
      /* noop */
    };
    renderVisibleRows(g, 0, 1, 1);
    expect(capturedGrid).toBe(g);
  });

  it('passes grid reference in CellRenderContext during fastPatchRow', () => {
    const g = makeGrid();
    const capturedGridRefs: unknown[] = [];
    g._columns = [
      {
        field: 'name',
        viewRenderer: (ctx: any) => {
          capturedGridRefs.push(ctx.grid);
          return document.createTextNode(ctx.value);
        },
      },
    ];
    g.__hasSpecialColumns = undefined;

    // Initial render at epoch 1 (renderInlineRow path)
    renderVisibleRows(g, 0, 1, 1);
    expect(capturedGridRefs.length).toBe(1);
    expect(capturedGridRefs[0]).toBe(g);

    // Replace row data, same epoch — triggers fastPatchRow path
    g._rows = [{ id: 1, name: 'Updated' }];
    capturedGridRefs.length = 0;
    renderVisibleRows(g, 0, 1, 1);
    expect(capturedGridRefs.length).toBe(1);
    expect(capturedGridRefs[0]).toBe(g);
  });
});

describe('syncHeaderRowCount (#583)', () => {
  /** Attach a `.header > .header-row` to the mock so the probe is scoped to this grid. */
  function withHeader(g: any) {
    const header = document.createElement('div');
    header.className = 'header';
    const headerRow = document.createElement('div');
    headerRow.className = 'header-row';
    headerRow.setAttribute('role', 'row');
    headerRow.setAttribute('aria-rowindex', '1');
    header.appendChild(headerRow);
    g.appendChild(header);
    g.appendChild(g._bodyEl);
    g._headerRowEl = headerRow;
    return header;
  }

  function addGroupRow(header: HTMLElement) {
    const groupRow = document.createElement('div');
    groupRow.className = 'header-group-row';
    groupRow.setAttribute('role', 'row');
    header.insertBefore(groupRow, header.firstChild);
    return groupRow;
  }

  it('shifts aria-rowindex on pooled rows when a group header row appears after the ROWS pass', () => {
    const g = makeGrid();
    const header = withHeader(g);
    renderVisibleRows(g, 0, 2, 1);
    const rows = g._bodyEl.querySelectorAll('.data-grid-row');
    expect(g.__cachedHeaderRowCount).toBe(1);
    expect(rows[0].getAttribute('aria-rowindex')).toBe('2');

    // GroupingColumnsPlugin.afterRender inserts the row AFTER renderVisibleRows ran.
    const groupRow = addGroupRow(header);
    expect(syncHeaderRowCount(g)).toBe(true);
    expect(g.__cachedHeaderRowCount).toBe(2);
    expect(rows[0].getAttribute('aria-rowindex')).toBe('3');
    expect(rows[1].getAttribute('aria-rowindex')).toBe('4');
    // Header rows are renumbered 1..n in DOM order too.
    expect(groupRow.getAttribute('aria-rowindex')).toBe('1');
    expect(g._headerRowEl.getAttribute('aria-rowindex')).toBe('2');
  });

  it('shifts back when the group header row is removed at runtime', () => {
    const g = makeGrid();
    const header = withHeader(g);
    const groupRow = addGroupRow(header);
    renderVisibleRows(g, 0, 2, 1);
    const rows = g._bodyEl.querySelectorAll('.data-grid-row');
    expect(rows[0].getAttribute('aria-rowindex')).toBe('3');

    groupRow.remove();
    expect(syncHeaderRowCount(g)).toBe(true);
    expect(g.__cachedHeaderRowCount).toBe(1);
    expect(rows[0].getAttribute('aria-rowindex')).toBe('2');
    expect(g._headerRowEl.getAttribute('aria-rowindex')).toBe('1');
  });

  it('renumbers the header rows even when the count is unchanged (renderHeader resets .header-row to 1)', () => {
    const g = makeGrid();
    const header = withHeader(g);
    const groupRow = addGroupRow(header);
    renderVisibleRows(g, 0, 2, 1);
    syncHeaderRowCount(g);
    expect(g._headerRowEl.getAttribute('aria-rowindex')).toBe('2');

    // A HEADER-phase render re-stamps .header-row as 1 while the group row persists.
    g._headerRowEl.setAttribute('aria-rowindex', '1');
    const rows = g._bodyEl.querySelectorAll('.data-grid-row');
    expect(syncHeaderRowCount(g)).toBe(false);
    expect(groupRow.getAttribute('aria-rowindex')).toBe('1');
    expect(g._headerRowEl.getAttribute('aria-rowindex')).toBe('2');
    expect(rows[0].getAttribute('aria-rowindex')).toBe('3');
  });

  it('is a no-op when the header structure is unchanged', () => {
    const g = makeGrid();
    const header = withHeader(g);
    addGroupRow(header);
    renderVisibleRows(g, 0, 2, 1);
    const rows = g._bodyEl.querySelectorAll('.data-grid-row');
    expect(syncHeaderRowCount(g)).toBe(false);
    expect(rows[0].getAttribute('aria-rowindex')).toBe('3');
  });

  it('keeps the next render consistent with the re-stamped rows', () => {
    const g = makeGrid();
    const header = withHeader(g);
    renderVisibleRows(g, 0, 2, 1);
    addGroupRow(header);
    syncHeaderRowCount(g);
    // A subsequent ROWS pass reads the updated cache and leaves the rows alone.
    renderVisibleRows(g, 0, 2, 1);
    const rows = g._bodyEl.querySelectorAll('.data-grid-row');
    expect(rows[0].getAttribute('aria-rowindex')).toBe('3');
    expect(rows[1].getAttribute('aria-rowindex')).toBe('4');
  });

  it("ignores a nested grid's group header row (probe is scoped to this grid's header)", () => {
    const g = makeGrid();
    withHeader(g);
    renderVisibleRows(g, 0, 2, 1);
    // A nested grid rendered inside a cell carries its own .header-group-row.
    const nested = document.createElement('div');
    nested.innerHTML =
      '<div class="header"><div class="header-group-row" role="row"></div><div class="header-row" role="row"></div></div>';
    g._bodyEl.querySelector('.cell').appendChild(nested);
    expect(syncHeaderRowCount(g)).toBe(false);
    expect(g.__cachedHeaderRowCount).toBe(1);
  });

  it('counts zero header rows when the header has no role="row" (no columns, #586)', () => {
    const g = makeGrid();
    withHeader(g);
    // renderHeader strips role="row" from a header without columnheader children.
    g._headerRowEl.removeAttribute('role');
    renderVisibleRows(g, 0, 2, 1);
    expect(g.__cachedHeaderRowCount).toBe(0);
    const rows = g._bodyEl.querySelectorAll('.data-grid-row');
    expect(rows[0].getAttribute('aria-rowindex')).toBe('1');

    // Columns arrive: the header becomes a row again and the data rows shift down.
    g._headerRowEl.setAttribute('role', 'row');
    expect(syncHeaderRowCount(g)).toBe(true);
    expect(g.__cachedHeaderRowCount).toBe(1);
    expect(rows[0].getAttribute('aria-rowindex')).toBe('2');
  });

  it('excludes a header the Responsive plugin hid from the accessibility tree (card mode)', () => {
    const g = makeGrid();
    const header = withHeader(g);
    addGroupRow(header);
    renderVisibleRows(g, 0, 2, 1);
    const rows = g._bodyEl.querySelectorAll('.data-grid-row');
    expect(rows[0].getAttribute('aria-rowindex')).toBe('3');

    // Card mode: `.header` is display:none, declared via aria-hidden on the container.
    header.setAttribute('aria-hidden', 'true');
    expect(syncHeaderRowCount(g)).toBe(true);
    expect(g.__cachedHeaderRowCount).toBe(0);
    expect(rows[0].getAttribute('aria-rowindex')).toBe('1');
    expect(rows[1].getAttribute('aria-rowindex')).toBe('2');

    header.removeAttribute('aria-hidden');
    expect(syncHeaderRowCount(g)).toBe(true);
    expect(g.__cachedHeaderRowCount).toBe(2);
    expect(rows[0].getAttribute('aria-rowindex')).toBe('3');
  });
});

describe('handleRowClick', () => {
  function gridForClickMode(editOn: 'click' | 'dblClick' | false = 'dblClick') {
    const bodyEl = document.createElement('div');
    const grid = document.createElement('div') as any;
    grid._rows = [{ id: 1, a: 'A', b: 'B' }];
    grid._columns = [{ field: 'id' }, { field: 'a', editable: true }, { field: 'b', editable: true }];
    Object.defineProperty(grid, '_visibleColumns', {
      get() {
        return this._columns.filter((c: any) => !c.hidden);
      },
    });
    grid._bodyEl = bodyEl;
    grid._rowPool = [];
    grid._changedRowIdsSet = new Set<string>();
    grid.changedRowIds = [];
    grid.getRowId = (row: any) => (row.id != null ? String(row.id) : undefined);
    grid._rowEditSnapshots = new Map<number, any>();
    grid._activeEditRows = -1;
    grid._focusRow = -1;
    grid._focusCol = -1;
    grid.editOn = editOn;
    grid.refreshVirtualWindow = () => {
      /* noop */
    };
    grid._virtualization = { start: 0, end: 1, enabled: false };
    grid.findRenderedRowElement = (ri: number) => bodyEl.querySelectorAll('.data-grid-row')[ri] || null;
    grid.__events = [];
    grid.dispatchEvent = (ev: any) => grid.__events.push(ev);
    renderVisibleRows(grid, 0, 1, 1);
    return grid;
  }

  it('does not enter edit when editOn is false', () => {
    const g = gridForClickMode(false);
    const rowEl = g._bodyEl.querySelector('.data-grid-row')!;
    const targetCell = rowEl.querySelector('.cell[data-col="1"]') as HTMLElement;

    // Try single click
    const clickEv = new MouseEvent('click', { bubbles: true });
    Object.defineProperty(clickEv, 'target', { value: targetCell });
    handleRowClick(g, clickEv, rowEl, false);
    expect(g._activeEditRows).toBe(-1);

    // Try double click
    const dblClickEv = new MouseEvent('dblclick', { bubbles: true });
    Object.defineProperty(dblClickEv, 'target', { value: targetCell });
    handleRowClick(g, dblClickEv, rowEl, true);
    expect(g._activeEditRows).toBe(-1);
    expect(targetCell.classList.contains('editing')).toBe(false);
  });

  it('sets focus row and column on click', () => {
    const g = gridForClickMode('click');
    const rowEl = g._bodyEl.querySelector('.data-grid-row')!;
    const targetCell = rowEl.querySelector('.cell[data-col="1"]') as HTMLElement;
    const ev = new MouseEvent('click', { bubbles: true });
    Object.defineProperty(ev, 'target', { value: targetCell });
    handleRowClick(g, ev, rowEl, false);
    expect(g._focusRow).toBe(0);
    expect(g._focusCol).toBe(1);
  });

  it('does not enter edit on single click in dblClick mode', () => {
    const g = gridForClickMode('dblClick');
    const rowEl = g._bodyEl.querySelector('.data-grid-row')!;
    const targetCell = rowEl.querySelector('.cell[data-col="1"]') as HTMLElement;
    const ev = new MouseEvent('click', { bubbles: true });
    Object.defineProperty(ev, 'target', { value: targetCell });
    handleRowClick(g, ev, rowEl, false);
    expect(g._activeEditRows).toBe(-1);
  });

  it('clears existing editing cells on double click', () => {
    const g = gridForClickMode('dblClick');
    const rowEl = g._bodyEl.querySelector('.data-grid-row')!;
    rowEl.querySelectorAll('.cell').forEach((c: any) => c.classList.add('editing'));
    const targetCell = rowEl.querySelector('.cell[data-col="1"]') as HTMLElement;
    const ev = new MouseEvent('dblclick', { bubbles: true });
    Object.defineProperty(ev, 'target', { value: targetCell });
    handleRowClick(g, ev, rowEl, true);
    const editingCells = rowEl.querySelectorAll('.cell.editing');
    expect(editingCells.length).toBeGreaterThan(0);
  });
});

describe('rowClass callback', () => {
  it('applies dynamic classes from rowClass callback', () => {
    const g = makeGrid();
    g.effectiveConfig = {
      rowClass: (row: any) => (row.active ? ['active-row'] : ['inactive-row']),
    };
    renderVisibleRows(g, 0, 2, 1);
    const rows = g._bodyEl.querySelectorAll('.data-grid-row');
    expect(rows[0].classList.contains('active-row')).toBe(true);
    expect(rows[1].classList.contains('inactive-row')).toBe(true);
  });

  it('stores dynamic classes in data attribute for cleanup', () => {
    const g = makeGrid();
    g.effectiveConfig = {
      rowClass: (_row: any) => ['dynamic-class', 'another-class'],
    };
    renderVisibleRows(g, 0, 1, 1);
    const row = g._bodyEl.querySelector('.data-grid-row')!;
    expect(row.getAttribute('data-dynamic-classes')).toBe('dynamic-class another-class');
  });

  it('removes previous dynamic classes when row data changes', () => {
    const g = makeGrid();
    g.effectiveConfig = {
      rowClass: (row: any) => (row.active ? ['active'] : ['inactive']),
    };
    renderVisibleRows(g, 0, 1, 1);
    const row = g._bodyEl.querySelector('.data-grid-row')!;
    expect(row.classList.contains('active')).toBe(true);

    // Change the row data
    g._rows[0] = { ...g._rows[0], active: false };
    renderVisibleRows(g, 0, 1, 2);
    expect(row.classList.contains('active')).toBe(false);
    expect(row.classList.contains('inactive')).toBe(true);
  });

  it('handles empty array from rowClass callback', () => {
    const g = makeGrid();
    g.effectiveConfig = {
      rowClass: () => [],
    };
    renderVisibleRows(g, 0, 1, 1);
    const row = g._bodyEl.querySelector('.data-grid-row')!;
    expect(row.hasAttribute('data-dynamic-classes')).toBe(false);
  });

  it('handles errors in rowClass callback gracefully', () => {
    const g = makeGrid();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {
      /* noop */
    });
    g.effectiveConfig = {
      rowClass: () => {
        throw new Error('Test error');
      },
    };
    renderVisibleRows(g, 0, 1, 1);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('rowClass callback error'));
    warnSpy.mockRestore();
  });

  it('applies rowClass to rows a plugin renderRow hook took over', () => {
    const g = makeGrid();
    g.effectiveConfig = {
      rowClass: (row: any) => (row.active ? ['active-row'] : ['inactive-row']),
    };
    // Mirrors ResponsivePlugin.renderRow: replaces the content and assigns className wholesale.
    const hook = (_row: any, rowEl: HTMLElement) => {
      rowEl.replaceChildren();
      rowEl.className = 'data-grid-row responsive-card';
      return true;
    };
    renderVisibleRows(g, 0, 2, 1, hook);
    const rows = g._bodyEl.querySelectorAll('.data-grid-row');
    expect(rows[0].classList.contains('responsive-card')).toBe(true);
    expect(rows[0].classList.contains('active-row')).toBe(true);
    expect(rows[1].classList.contains('inactive-row')).toBe(true);
  });

  it('re-evaluates rowClass on plugin-rendered rows when the data changes', () => {
    const g = makeGrid();
    g.effectiveConfig = {
      rowClass: (row: any) => (row.active ? ['active'] : ['inactive']),
    };
    const hook = (_row: any, rowEl: HTMLElement) => {
      rowEl.className = 'data-grid-row responsive-card';
      return true;
    };
    renderVisibleRows(g, 0, 1, 1, hook);
    const row = g._bodyEl.querySelector('.data-grid-row')!;
    expect(row.classList.contains('active')).toBe(true);

    g._rows[0] = { ...g._rows[0], active: false };
    renderVisibleRows(g, 0, 1, 2, hook);
    expect(row.classList.contains('active')).toBe(false);
    expect(row.classList.contains('inactive')).toBe(true);
  });

  it('removes the previous rowClass output when the hook keeps the existing className', () => {
    const g = makeGrid();
    g.effectiveConfig = {
      rowClass: (row: any) => (row.active ? ['active'] : ['inactive']),
    };
    // Unlike ResponsivePlugin, this hook leaves `className` alone — only `clearDynamicClasses`
    // can drop the stale class here.
    const hook = (_row: any, rowEl: HTMLElement) => {
      rowEl.classList.add('custom-chrome');
      return true;
    };
    renderVisibleRows(g, 0, 1, 1, hook);
    const row = g._bodyEl.querySelector('.data-grid-row')!;
    expect(row.classList.contains('active')).toBe(true);

    g._rows[0] = { ...g._rows[0], active: false };
    renderVisibleRows(g, 0, 1, 2, hook);
    expect(row.classList.contains('active')).toBe(false);
    expect(row.classList.contains('inactive')).toBe(true);
    expect(row.classList.contains('custom-chrome')).toBe(true);
  });

  it('does not invoke rowClass for plugin-synthesized rows', () => {
    const g = makeGrid();
    g._rows = [
      { __isGroupRow: true, __groupKey: 'a' },
      { __loading: true, __groupKey: 'b' },
      { __pivotRowKey: 'x' },
      { __pivotIsGrandTotal: true },
    ];
    const rowClass = vi.fn(() => ['tagged']);
    g.effectiveConfig = { rowClass };
    renderVisibleRows(g, 0, 4, 1, (_row: any, rowEl: HTMLElement) => {
      rowEl.className = 'data-grid-row group-row';
      return true;
    });
    expect(rowClass).not.toHaveBeenCalled();
    g._bodyEl.querySelectorAll('.data-grid-row').forEach((el: Element) => {
      expect(el.classList.contains('tagged')).toBe(false);
    });
  });
});

describe('cellClass callback', () => {
  it('applies dynamic classes from cellClass callback', () => {
    const g = makeGrid();
    g._columns[0].cellClass = (value: any) => (value > 1 ? ['high-id'] : ['low-id']);
    renderVisibleRows(g, 0, 2, 1);
    const rows = g._bodyEl.querySelectorAll('.data-grid-row');
    const cell0 = rows[0].querySelector('.cell[data-col="0"]')!;
    const cell1 = rows[1].querySelector('.cell[data-col="0"]')!;
    expect(cell0.classList.contains('low-id')).toBe(true);
    expect(cell1.classList.contains('high-id')).toBe(true);
  });

  it('stores dynamic classes in data attribute for cleanup', () => {
    const g = makeGrid();
    g._columns[1].cellClass = () => ['highlight', 'bold'];
    renderVisibleRows(g, 0, 1, 1);
    const cell = g._bodyEl.querySelector('.cell[data-col="1"]')!;
    expect(cell.getAttribute('data-dynamic-classes')).toBe('highlight bold');
  });

  it('receives value, row, and column in callback', () => {
    const g = makeGrid();
    const callbackSpy = vi.fn().mockReturnValue(['test-class']);
    g._columns[1].cellClass = callbackSpy;
    renderVisibleRows(g, 0, 1, 1);
    expect(callbackSpy).toHaveBeenCalledWith('Alpha', g._rows[0], g._columns[1]);
  });

  it('handles errors in cellClass callback gracefully', () => {
    const g = makeGrid();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {
      /* noop */
    });
    g._columns[0].cellClass = () => {
      throw new Error('Test error');
    };
    renderVisibleRows(g, 0, 1, 1);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("cellClass callback error for column 'id'"));
    warnSpy.mockRestore();
  });

  it('filters out invalid class names', () => {
    const g = makeGrid();
    g._columns[0].cellClass = () => ['valid-class', '', null as any, undefined as any, 'another-valid'];
    renderVisibleRows(g, 0, 1, 1);
    const cell = g._bodyEl.querySelector('.cell[data-col="0"]')!;
    expect(cell.getAttribute('data-dynamic-classes')).toBe('valid-class another-valid');
    expect(cell.classList.contains('valid-class')).toBe(true);
    expect(cell.classList.contains('another-valid')).toBe(true);
  });
});

/** The grid's plugin-manager stub, created on first use (render hooks dispatch through it). */
function hooks(g: any) {
  return (g._pluginManager ??= {
    hasAfterCellRenderHook: () => false,
    hasAfterRowRenderHook: () => false,
    afterCellRender: () => undefined,
    afterRowRender: () => undefined,
  });
}

describe('afterCellRender hook', () => {
  it('calls hook for each cell when plugin has hook registered', () => {
    const g = makeGrid();
    const hookCalls: { rowIndex: number; colIndex: number; value: any }[] = [];

    // Mock the hook detection and call methods
    hooks(g).hasAfterCellRenderHook = () => true;
    hooks(g).afterCellRender = (ctx: any) => {
      hookCalls.push({
        rowIndex: ctx.rowIndex,
        colIndex: ctx.colIndex,
        value: ctx.value,
      });
    };

    renderVisibleRows(g, 0, 1, 1);

    // Should be called for each cell (4 columns × 1 row = 4 calls)
    expect(hookCalls.length).toBe(4);
    expect(hookCalls[0]).toEqual({ rowIndex: 0, colIndex: 0, value: 1 });
    expect(hookCalls[1]).toEqual({ rowIndex: 0, colIndex: 1, value: 'Alpha' });
    expect(hookCalls[2]).toEqual({ rowIndex: 0, colIndex: 2, value: true });
    expect(hookCalls[3].rowIndex).toBe(0);
    expect(hookCalls[3].colIndex).toBe(3);
  });

  it('does not call hook when no plugin has hook registered', () => {
    const g = makeGrid();
    const hookCalls: any[] = [];

    hooks(g).hasAfterCellRenderHook = () => false;
    hooks(g).afterCellRender = (ctx: any) => {
      hookCalls.push(ctx);
    };

    renderVisibleRows(g, 0, 1, 1);

    // Should not be called when hasAfterCellRenderHook returns false
    expect(hookCalls.length).toBe(0);
  });

  it('provides correct context with cellElement and rowElement', () => {
    const g = makeGrid();
    let capturedContext: any = null;

    hooks(g).hasAfterCellRenderHook = () => true;
    hooks(g).afterCellRender = (ctx: any) => {
      if (ctx.colIndex === 1) capturedContext = ctx;
    };

    renderVisibleRows(g, 0, 1, 1);

    expect(capturedContext).not.toBeNull();
    expect(capturedContext.row).toEqual(g._rows[0]);
    expect(capturedContext.column).toBe(g._columns[1]);
    expect(capturedContext.cellElement).toBeInstanceOf(HTMLElement);
    expect(capturedContext.rowElement).toBeInstanceOf(HTMLElement);
    expect(capturedContext.cellElement.classList.contains('cell')).toBe(true);
  });

  it('allows plugin to modify cell element during hook', () => {
    const g = makeGrid();

    hooks(g).hasAfterCellRenderHook = () => true;
    hooks(g).afterCellRender = (ctx: any) => {
      if (ctx.colIndex === 0) {
        ctx.cellElement.classList.add('plugin-modified');
        ctx.cellElement.setAttribute('data-plugin-test', 'true');
      }
    };

    renderVisibleRows(g, 0, 1, 1);

    const cell = g._bodyEl.querySelector('.cell[data-col="0"]')!;
    expect(cell.classList.contains('plugin-modified')).toBe(true);
    expect(cell.getAttribute('data-plugin-test')).toBe('true');
  });
});

describe('afterRowRender hook', () => {
  it('calls hook for each row when plugin has hook registered', () => {
    const g = makeGrid();
    const hookCalls: { rowIndex: number; row: any }[] = [];

    // Mock the hook detection and call methods
    hooks(g).hasAfterRowRenderHook = () => true;
    hooks(g).afterRowRender = (ctx: any) => {
      hookCalls.push({
        rowIndex: ctx.rowIndex,
        row: ctx.row,
      });
    };

    renderVisibleRows(g, 0, 2, 1);

    // Should be called for each row (2 rows)
    expect(hookCalls.length).toBe(2);
    expect(hookCalls[0].rowIndex).toBe(0);
    expect(hookCalls[0].row).toBe(g._rows[0]);
    expect(hookCalls[1].rowIndex).toBe(1);
    expect(hookCalls[1].row).toBe(g._rows[1]);
  });

  it('does not call hook when no plugin has hook registered', () => {
    const g = makeGrid();
    const hookCalls: any[] = [];

    hooks(g).hasAfterRowRenderHook = () => false;
    hooks(g).afterRowRender = (ctx: any) => {
      hookCalls.push(ctx);
    };

    renderVisibleRows(g, 0, 2, 1);

    // Should not be called when hasAfterRowRenderHook returns false
    expect(hookCalls.length).toBe(0);
  });

  it('provides correct context with rowElement', () => {
    const g = makeGrid();
    let capturedContext: any = null;

    hooks(g).hasAfterRowRenderHook = () => true;
    hooks(g).afterRowRender = (ctx: any) => {
      if (ctx.rowIndex === 1) capturedContext = ctx;
    };

    renderVisibleRows(g, 0, 2, 1);

    expect(capturedContext).not.toBeNull();
    expect(capturedContext.row).toEqual(g._rows[1]);
    expect(capturedContext.rowIndex).toBe(1);
    expect(capturedContext.rowElement).toBeInstanceOf(HTMLElement);
    expect(capturedContext.rowElement.classList.contains('data-grid-row')).toBe(true);
  });

  it('allows plugin to modify row element during hook', () => {
    const g = makeGrid();

    hooks(g).hasAfterRowRenderHook = () => true;
    hooks(g).afterRowRender = (ctx: any) => {
      if (ctx.rowIndex === 0) {
        ctx.rowElement.classList.add('plugin-modified-row');
        ctx.rowElement.setAttribute('data-plugin-row-test', 'true');
      }
    };

    renderVisibleRows(g, 0, 1, 1);

    const row = g._bodyEl.querySelector('.data-grid-row')!;
    expect(row.classList.contains('plugin-modified-row')).toBe(true);
    expect(row.getAttribute('data-plugin-row-test')).toBe('true');
  });

  it('is called after all cells are rendered', () => {
    const g = makeGrid();
    let cellsRenderedBeforeRowHook = 0;

    hooks(g).hasAfterCellRenderHook = () => true;
    hooks(g).afterCellRender = () => {
      cellsRenderedBeforeRowHook++;
    };

    hooks(g).hasAfterRowRenderHook = () => true;
    hooks(g).afterRowRender = (ctx: any) => {
      // At the point afterRowRender is called, all cells for this row should be rendered
      const rowEl = ctx.rowElement;
      const cellCount = rowEl.querySelectorAll('.cell').length;
      expect(cellCount).toBe(4); // 4 visible columns
    };

    renderVisibleRows(g, 0, 1, 1);

    // All cell hooks should have been called (4 cells)
    expect(cellsRenderedBeforeRowHook).toBe(4);
  });
});

// #region releaseCell integration tests
describe('releaseCell lifecycle', () => {
  /**
   * Tests that the grid core calls FrameworkAdapter.releaseCell()
   * before wiping cell DOM, preventing memory leaks in framework
   * adapters (Angular EmbeddedViewRefs, React roots, Vue apps).
   */

  it('calls adapter.releaseCell for each cell in renderInlineRow', () => {
    const g = makeGrid();
    const releaseSpy = vi.fn();
    g.__frameworkAdapter = {
      canHandle: () => false,
      createRenderer: () => () => null,
      createEditor: () => () => document.createElement('input'),
      releaseCell: releaseSpy,
    };

    // Initial render creates cells
    renderVisibleRows(g, 0, 1, 1);
    releaseSpy.mockClear();

    // Force full rebuild by bumping epoch — this triggers renderInlineRow
    renderVisibleRows(g, 0, 1, 2);

    // Should have been called once per cell in the row (4 columns)
    expect(releaseSpy).toHaveBeenCalledTimes(4);
    // Each call should receive a cell element
    for (const call of releaseSpy.mock.calls) {
      expect(call[0]).toBeInstanceOf(HTMLElement);
      expect((call[0] as HTMLElement).classList.contains('cell')).toBe(true);
    }
  });

  it('calls adapter.releaseCell before innerHTML wipe in fastPatchRow standard path', () => {
    const releaseSpy = vi.fn();
    const g = makeGrid();
    // Add a renderer so we hit the standard path (not ultra-fast)
    g._columns = [
      { field: 'id' },
      {
        field: 'name',
        renderer: (ctx: any) => {
          const el = document.createElement('span');
          el.textContent = String(ctx.value);
          return el;
        },
      },
    ];
    g.__frameworkAdapter = {
      canHandle: () => false,
      createRenderer: () => () => null,
      createEditor: () => () => document.createElement('input'),
      releaseCell: releaseSpy,
    };
    g.__hasSpecialColumns = undefined; // Reset cache

    // Initial render
    renderVisibleRows(g, 0, 1, 1);

    // Inject fake editor content into a cell to simulate post-edit state
    const row = g._bodyEl.querySelector('.data-grid-row') as HTMLElement;
    const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
    const editorHost = document.createElement('div');
    editorHost.className = 'tbw-editor-host';
    nameCell.innerHTML = '';
    nameCell.appendChild(editorHost);

    releaseSpy.mockClear();

    // Change data to trigger fastPatchRow standard path
    g._rows[0] = { ...g._rows[0], name: 'Changed' };
    renderVisibleRows(g, 0, 1, 1);

    // releaseCell should have been called for the cell with the renderer
    // (renderer returns a new Node, so parentElement !== cell, triggering innerHTML wipe)
    expect(releaseSpy).toHaveBeenCalled();
    const calledCells = releaseSpy.mock.calls.map((c: any[]) => c[0] as HTMLElement);
    // The name cell (with renderer) should have been released
    expect(calledCells.some((el: HTMLElement) => el.getAttribute('data-field') === 'name')).toBe(true);
  });

  it('calls adapter.releaseCell in ultra-fast path for cells with element children', () => {
    const releaseSpy = vi.fn();
    const g = makeGrid();
    // Use only plain columns (no renderers) for ultra-fast path
    g._columns = [{ field: 'id' }, { field: 'name' }];
    g.__frameworkAdapter = {
      canHandle: () => false,
      createRenderer: () => () => null,
      createEditor: () => () => document.createElement('input'),
      releaseCell: releaseSpy,
    };
    g.__hasSpecialColumns = false; // Force ultra-fast path

    // Initial render
    renderVisibleRows(g, 0, 1, 1);

    // Inject a child element into a cell (simulating editor host from prior editing)
    const row = g._bodyEl.querySelector('.data-grid-row') as HTMLElement;
    const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
    nameCell.innerHTML = '<div class="tbw-editor-host"><input /></div>';

    releaseSpy.mockClear();

    // Re-render same data (same ref) triggers fastPatchRow
    renderVisibleRows(g, 0, 1, 1);

    // releaseCell should have been called for the cell with element children
    expect(releaseSpy).toHaveBeenCalled();
    const calledCells = releaseSpy.mock.calls.map((c: any[]) => c[0] as HTMLElement);
    expect(calledCells.some((el: HTMLElement) => el.getAttribute('data-field') === 'name')).toBe(true);
  });

  it('does NOT call releaseCell for cells in editing mode', () => {
    const releaseSpy = vi.fn();
    const g = makeGrid();
    g._columns = [{ field: 'id' }, { field: 'name' }];
    g.__frameworkAdapter = {
      canHandle: () => false,
      createRenderer: () => () => null,
      createEditor: () => () => document.createElement('input'),
      releaseCell: releaseSpy,
    };
    g.__hasSpecialColumns = false;

    renderVisibleRows(g, 0, 1, 1);

    // Mark a cell as editing
    const row = g._bodyEl.querySelector('.data-grid-row') as HTMLElement;
    const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
    nameCell.classList.add('editing');
    nameCell.innerHTML = '<div class="tbw-editor-host"><input /></div>';
    // Set editing state on row to trigger the editing-aware path
    (row as any).__editingCellCount = 1;
    row.setAttribute('data-has-editing', '');
    g._activeEditRows = 0;

    releaseSpy.mockClear();
    renderVisibleRows(g, 0, 1, 1);

    // The editing cell should NOT have been released (editing cells are preserved)
    const calledCells = releaseSpy.mock.calls.map((c: any[]) => c[0] as HTMLElement);
    expect(calledCells.every((el: HTMLElement) => !el.classList.contains('editing'))).toBe(true);
  });

  it('does not error when adapter has no releaseCell method', () => {
    const g = makeGrid();
    g.__frameworkAdapter = {
      canHandle: () => false,
      createRenderer: () => () => null,
      createEditor: () => () => document.createElement('input'),
      // No releaseCell method
    };

    renderVisibleRows(g, 0, 1, 1);
    // Should not throw when re-rendering
    expect(() => renderVisibleRows(g, 0, 1, 2)).not.toThrow();
  });

  it('releases cells when pool shrinks (excess rows removed) (#250)', () => {
    const releaseSpy = vi.fn();
    const g = makeGrid();
    g.__frameworkAdapter = {
      canHandle: () => false,
      createRenderer: () => () => null,
      createEditor: () => () => document.createElement('input'),
      releaseCell: releaseSpy,
    };

    // Render 2 rows, populating the pool
    renderVisibleRows(g, 0, 2, 1);
    // Inject adapter-managed children into the cells of the row that will be evicted
    const lastRow = g._rowPool[1] as HTMLElement;
    for (const cell of Array.from(lastRow.children)) {
      cell.innerHTML = '<div class="react-cell-renderer"></div>';
    }
    releaseSpy.mockClear();

    // Shrink to 1 row — pool element[1] is detached
    renderVisibleRows(g, 0, 1, 1);

    expect(releaseSpy).toHaveBeenCalled();
    const released = releaseSpy.mock.calls.map((c: any[]) => c[0] as HTMLElement);
    // All released elements should be cells with adapter-managed children
    for (const cell of released) {
      expect(cell.classList.contains('cell')).toBe(true);
    }
  });

  it('releases cells when row is recycled for a different data row', () => {
    const releaseSpy = vi.fn();
    const g = makeGrid();
    g._rows = [
      { id: 1, name: 'Alpha', active: true, date: new Date('2024-01-01') },
      { id: 2, name: 'Beta', active: false, date: '2024-01-02' },
      { id: 3, name: 'Gamma', active: true, date: '2024-01-03' },
    ];
    g.__frameworkAdapter = {
      canHandle: () => false,
      createRenderer: () => () => null,
      createEditor: () => () => document.createElement('input'),
      releaseCell: releaseSpy,
    };

    // Render rows 0-1
    renderVisibleRows(g, 0, 2, 1);
    releaseSpy.mockClear();

    // Now render rows 1-2 (row 0's pool element is recycled for row 2)
    // This triggers a full rebuild since data ref changed, calling renderInlineRow
    renderVisibleRows(g, 1, 3, 2);

    // releaseCell should have been called for cells being recycled
    expect(releaseSpy).toHaveBeenCalled();
  });

  it('clears loading state when the virtual window recycles a pooled row', () => {
    const g = makeGrid();
    const unmount = vi.fn((_container: HTMLElement) => undefined);
    g.__frameworkAdapter = { unmount };
    g._rows = [
      { id: 1, name: 'Alpha' },
      { id: 2, name: 'Beta' },
      { id: 3, name: 'Gamma' },
    ];

    renderVisibleRows(g, 0, 2, 1);
    const recycledCell = (g._rowPool[0] as HTMLElement).children[1] as HTMLElement;
    setCellLoadingState(
      recycledCell,
      true,
      () => {
        const loader = document.createElement('span');
        loader.className = 'custom-cell-loader';
        return loader;
      },
      g.__frameworkAdapter,
    );
    const overlay = recycledCell.querySelector(':scope > .tbw-cell-loading-overlay');

    renderVisibleRows(g, 1, 3, 1);

    expect((g._rowPool[0] as HTMLElement).children[1]).toBe(recycledCell);
    expect(recycledCell.classList.contains('tbw-cell-loading')).toBe(false);
    expect(recycledCell.classList.contains('tbw-cell-loading-custom')).toBe(false);
    expect(recycledCell.getAttribute('aria-busy')).toBeNull();
    expect(recycledCell.querySelector('.tbw-cell-loading-overlay')).toBeNull();
    expect(unmount).toHaveBeenCalledWith(overlay);
  });

  it('batches loader unmounts when the virtual window recycles several loading cells (#330)', () => {
    const order: string[] = [];
    const g = makeGrid();
    g.__frameworkAdapter = {
      unmount: () => order.push('unmount'),
      beginBatch: () => order.push('begin'),
      endBatch: () => order.push('end'),
    };
    g._rows = [
      { id: 1, name: 'Alpha' },
      { id: 2, name: 'Beta' },
      { id: 3, name: 'Gamma' },
    ];

    renderVisibleRows(g, 0, 2, 1);
    const renderer = () => document.createElement('span');
    for (const cell of Array.from((g._rowPool[0] as HTMLElement).children)) {
      setCellLoadingState(cell as HTMLElement, true, renderer, g.__frameworkAdapter);
    }
    order.length = 0;

    renderVisibleRows(g, 1, 3, 1);

    let depth = 0;
    let unmounts = 0;
    let unbatched = 0;
    for (const ev of order) {
      if (ev === 'begin') depth++;
      else if (ev === 'end') depth--;
      else if (++unmounts && depth === 0) unbatched++;
    }
    expect(unmounts).toBeGreaterThanOrEqual(2);
    expect(unbatched).toBe(0);
    expect(depth).toBe(0);
  });

  it('unmounts a loading renderer when a row is rebuilt', () => {
    const g = makeGrid();
    const unmount = vi.fn((_container: HTMLElement) => undefined);
    g.__frameworkAdapter = { unmount };
    g._rows = [{ id: 1, name: 'Alpha' }];
    g._columns = [{ field: 'name' }];

    renderVisibleRows(g, 0, 1, 1);
    const cell = (g._rowPool[0] as HTMLElement).children[0] as HTMLElement;
    setCellLoadingState(cell, true, () => document.createElement('span'), g.__frameworkAdapter);
    const overlay = cell.querySelector(':scope > .tbw-cell-loading-overlay');

    renderVisibleRows(g, 0, 1, 2);

    expect(unmount).toHaveBeenCalledWith(overlay);
  });

  it('keeps a loading renderer mounted while patching a plain cell', () => {
    const g = makeGrid();
    const unmount = vi.fn((_container: HTMLElement) => undefined);
    g.__frameworkAdapter = { unmount };
    g._rows = [{ id: 1, name: 'Alpha' }];
    g._columns = [{ field: 'name' }];
    g.__hasSpecialColumns = false;

    renderVisibleRows(g, 0, 1, 1);
    const cell = (g._rowPool[0] as HTMLElement).children[0] as HTMLElement;
    setCellLoadingState(cell, true, () => document.createElement('span'), g.__frameworkAdapter);
    const overlay = cell.querySelector(':scope > .tbw-cell-loading-overlay');
    g._rows[0].name = 'Updated';

    renderVisibleRows(g, 0, 1, 1);

    expect(unmount).not.toHaveBeenCalled();
    expect(cell.lastElementChild).toBe(overlay);
    expect(cell.firstChild?.textContent).toBe('Updated');
  });

  it('keeps loaders mounted and connected when same-identity rows patch special cells', () => {
    const g = makeGrid();
    const overlays: Element[] = [];
    const releasedWithLoader: boolean[] = [];
    const disconnectedLoaders: boolean[] = [];
    const unmount = vi.fn((_container: HTMLElement) => undefined);
    g.__frameworkAdapter = {
      unmount,
      releaseCell: (cell: HTMLElement) => {
        releasedWithLoader.push(!!cell.querySelector('.tbw-cell-loading-overlay'));
        disconnectedLoaders.push(overlays.some((o) => !o.isConnected));
      },
    };
    g._rows = [
      { id: 1, name: 'Alpha', status: 'active' },
      { id: 2, name: 'Beta', status: 'idle' },
    ];
    g._columns = [
      { field: 'name', format: (v: unknown) => `#${v}` },
      { field: 'status', renderer: ({ value }: { value: unknown }) => `<b>${value}</b>` },
    ];
    document.body.appendChild(g._bodyEl);

    renderVisibleRows(g, 0, 2, 1);
    for (const rowEl of g._rowPool as HTMLElement[]) {
      for (const cell of Array.from(rowEl.children) as HTMLElement[]) {
        setCellLoadingState(cell, true, () => document.createElement('span'), g.__frameworkAdapter);
        overlays.push(cell.querySelector(':scope > .tbw-cell-loading-overlay')!);
      }
    }

    // Unchanged row objects and column structure: only the patch pass runs.
    releasedWithLoader.length = 0;
    renderVisibleRows(g, 0, 2, 1);

    expect(unmount).not.toHaveBeenCalled();
    expect(releasedWithLoader.length).toBeGreaterThan(0);
    expect(releasedWithLoader.every((v) => !v)).toBe(true);
    expect(disconnectedLoaders.every((v) => !v)).toBe(true);
    const cells = (g._rowPool as HTMLElement[]).flatMap((r) => Array.from(r.children) as HTMLElement[]);
    expect(cells.map((c) => c.lastElementChild)).toEqual(overlays);
    expect(cells[1].querySelector('b')?.textContent).toBe('active');
    g._bodyEl.remove();
  });

  it('unmounts a loading renderer when a custom row renderer replaces an unchanged row', () => {
    const g = makeGrid();
    const unmount = vi.fn((_container: HTMLElement) => undefined);
    g.__frameworkAdapter = { unmount };
    g._rows = [{ id: 1, name: 'Alpha' }];
    g._columns = [{ field: 'name' }];

    renderVisibleRows(g, 0, 1, 1);
    const cell = (g._rowPool[0] as HTMLElement).children[0] as HTMLElement;
    setCellLoadingState(cell, true, () => document.createElement('span'), g.__frameworkAdapter);
    const overlay = cell.querySelector(':scope > .tbw-cell-loading-overlay');

    // Same row object, same epoch: only the switch to a card renderer changes.
    const renderRowHook = vi.fn((_row: unknown, rowEl: HTMLElement) => {
      rowEl.replaceChildren(document.createElement('article'));
      return true;
    });
    renderVisibleRows(g, 0, 1, 1, renderRowHook);

    expect(renderRowHook).toHaveBeenCalled();
    expect(unmount).toHaveBeenCalledWith(overlay);
  });

  it('keeps a cell loader alive when the custom row renderer declines the row', () => {
    const g = makeGrid();
    const unmount = vi.fn((_container: HTMLElement) => undefined);
    g.__frameworkAdapter = { unmount };
    g._rows = [{ id: 1, name: 'Alpha' }];
    g._columns = [{ field: 'name' }];

    renderVisibleRows(g, 0, 1, 1);
    const rowEl = g._rowPool[0] as HTMLElement;
    const cell = rowEl.children[0] as HTMLElement;
    setCellLoadingState(cell, true, () => document.createElement('span'), g.__frameworkAdapter);

    // Declining hook must not consume the snapshot — the regular patch path owns
    // the cell from here, and the row keeps its loading breadcrumb.
    renderVisibleRows(g, 0, 1, 1, () => false);

    expect((rowEl as HTMLElement & { __hasCellLoading?: boolean }).__hasCellLoading).toBe(true);
  });

  it('unmounts an active row loader wiped by a custom row renderer on an unchanged row', () => {
    const g = makeGrid();
    const unmount = vi.fn((_container: HTMLElement) => undefined);
    g.__frameworkAdapter = { unmount };
    g._rows = [{ id: 1, name: 'Alpha' }];
    g._columns = [{ field: 'name' }];

    renderVisibleRows(g, 0, 1, 1);
    const rowEl = g._rowPool[0] as HTMLElement;
    setRowLoadingState(rowEl, true, () => document.createElement('span'), g.__frameworkAdapter);
    const overlay = rowEl.querySelector(':scope > .tbw-row-loading-overlay');

    // Same row object: a card renderer (ResponsivePlugin) wipes the row on every pass.
    renderVisibleRows(g, 0, 1, 1, (_row, el) => {
      el.replaceChildren(document.createElement('article'));
      return true;
    });

    expect(unmount).toHaveBeenCalledExactlyOnceWith(overlay);
  });

  it('keeps an active row loader mounted when the custom row renderer leaves it in place', () => {
    const g = makeGrid();
    const unmount = vi.fn((_container: HTMLElement) => undefined);
    g.__frameworkAdapter = { unmount };
    g._rows = [{ id: 1, name: 'Alpha' }];
    g._columns = [{ field: 'name' }];

    renderVisibleRows(g, 0, 1, 1);
    const rowEl = g._rowPool[0] as HTMLElement;
    setRowLoadingState(rowEl, true, () => document.createElement('span'), g.__frameworkAdapter);

    renderVisibleRows(g, 0, 1, 1, () => true);

    expect(unmount).not.toHaveBeenCalled();
  });

  it('skips the loader lookup on patch passes for rows that never showed a cell loader', () => {
    const g = makeGrid();
    g._rows = [{ id: 1, name: 'Alpha' }];
    g._columns = [{ field: 'name', renderer: ({ value }: { value: unknown }) => `<b>${value}</b>` }];

    renderVisibleRows(g, 0, 1, 1);
    const cell = (g._rowPool[0] as HTMLElement).children[0] as HTMLElement;
    const querySpy = vi.spyOn(cell, 'querySelector');

    renderVisibleRows(g, 0, 1, 1);

    expect(querySpy).not.toHaveBeenCalledWith(':scope > .tbw-cell-loading-overlay');
    expect(cell.querySelector('b')?.textContent).toBe('Alpha');
  });

  it('calls adapter.releaseCell in fastPatchRow standard path for format-only cells with editor children', () => {
    const releaseSpy = vi.fn();
    const g = makeGrid();
    // Add a format function to a column so the standard path handles it
    g._columns = [{ field: 'id' }, { field: 'name', format: (v: string) => v?.toUpperCase() }];
    g.__frameworkAdapter = {
      canHandle: () => false,
      createRenderer: () => () => null,
      createEditor: () => () => document.createElement('input'),
      releaseCell: releaseSpy,
    };
    g.__hasSpecialColumns = undefined; // Reset cache

    // Initial render
    renderVisibleRows(g, 0, 1, 1);

    // Inject fake editor content into the format cell (simulating post-edit teardown)
    const row = g._bodyEl.querySelector('.data-grid-row') as HTMLElement;
    const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
    nameCell.innerHTML = '<div class="tbw-editor-host"><input /></div>';

    releaseSpy.mockClear();

    // Re-render triggers fastPatchRow standard path → format branch
    renderVisibleRows(g, 0, 1, 1);

    // releaseCell should have been called for the format cell with leftover editor DOM
    expect(releaseSpy).toHaveBeenCalled();
    const calledCells = releaseSpy.mock.calls.map((c: any[]) => c[0] as HTMLElement);
    expect(calledCells.some((el: HTMLElement) => el.getAttribute('data-field') === 'name')).toBe(true);
  });

  // #region beginBatch / endBatch wrapping (#330)

  it('wraps row-pool shrink releases in adapter.beginBatch / endBatch (#330)', () => {
    const calls: string[] = [];
    const g = makeGrid();
    // Use text-only columns so untouched cells have no `firstElementChild`
    // and only the cells we inject below trigger `releaseCell` — keeps the
    // assertion focused on the pool-shrink batch.
    g._columns = [{ field: 'id' }, { field: 'name' }];
    g.__frameworkAdapter = {
      canHandle: () => false,
      createRenderer: () => () => null,
      createEditor: () => () => document.createElement('input'),
      releaseCell: () => calls.push('release'),
      beginBatch: () => calls.push('begin'),
      endBatch: () => calls.push('end'),
    };

    // Populate pool with 2 rows and inject adapter-managed children so
    // releaseCell is actually invoked during the shrink.
    renderVisibleRows(g, 0, 2, 1);
    for (const cell of Array.from((g._rowPool[1] as HTMLElement).children)) {
      cell.innerHTML = '<div class="react-cell-renderer"></div>';
    }
    calls.length = 0;

    // Shrink to 1 row — pool element[1] is detached after per-cell release.
    renderVisibleRows(g, 0, 1, 1);

    expect(calls[0]).toBe('begin');
    expect(calls[calls.length - 1]).toBe('end');
    expect(calls.filter((c) => c === 'release').length).toBeGreaterThan(0);
    // Both the visible-row pass and pool shrink contribute balanced nested batches.
    expect(calls.filter((c) => c === 'begin').length).toBeGreaterThan(0);
    expect(calls.filter((c) => c === 'end').length).toBe(calls.filter((c) => c === 'begin').length);
  });

  it('keeps pool-shrink releases and the re-mount pass in one outer batch (#813, shift + shrink)', () => {
    const events: string[] = [];
    const released: HTMLElement[] = [];
    let depth = 0;
    const g = makeGrid();
    g._rows = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
    g.__frameworkAdapter = {
      canHandle: () => false,
      createRenderer: () => () => null,
      createEditor: () => () => document.createElement('input'),
      releaseCell: (cell: HTMLElement) => {
        events.push('release');
        released.push(cell);
      },
      beginBatch: () => depth++,
      endBatch: () => {
        if (--depth === 0) events.push('flush');
      },
    };
    // Card-style hook: each row holds a cached per-row host, like ResponsivePlugin's cardRenderer.
    // The hosts hold no element: text-only and inactive `@if` (comment anchor) cards, and an
    // empty-template component host with no child nodes at all.
    const fill: Array<(host: HTMLElement) => void> = [
      (h) => h.append('card text'),
      (h) => h.append(document.createComment('@if')),
      (h) => h.append(document.createComment('@if')),
      () => undefined,
    ];
    const hosts = new Map<unknown, HTMLElement>();
    const hook = (row: unknown, rowEl: HTMLElement) => {
      let host = hosts.get(row);
      if (!host) {
        host = document.createElement('div');
        fill[hosts.size](host);
        hosts.set(row, host);
      }
      events.push('mount');
      rowEl.replaceChildren(host);
      return true;
    };

    renderVisibleRows(g, 0, 4, 1, hook);
    events.length = 0;

    // Window [A, B, C, D] → [C, D]: pool rows 2–3 are released, then C and D re-mount into rows 0–1.
    renderVisibleRows(g, 2, 4, 1, hook);

    expect(released).toEqual(expect.arrayContaining([hosts.get(g._rows[2]), hosts.get(g._rows[3])]));
    expect(events.filter((e) => e === 'flush')).toEqual(['flush']);
    expect(events[events.length - 1]).toBe('flush');
    expect(events.indexOf('release')).toBeLessThan(events.indexOf('mount'));
  });

  it('still calls endBatch in finally when releaseCell throws during pool shrink (#330)', () => {
    const order: string[] = [];
    const g = makeGrid();
    g._columns = [{ field: 'id' }, { field: 'name' }];
    g.__frameworkAdapter = {
      canHandle: () => false,
      createRenderer: () => () => null,
      createEditor: () => () => document.createElement('input'),
      releaseCell: () => {
        order.push('release');
        throw new Error('boom');
      },
      beginBatch: () => order.push('begin'),
      endBatch: () => order.push('end'),
    };

    renderVisibleRows(g, 0, 2, 1);
    for (const cell of Array.from((g._rowPool[1] as HTMLElement).children)) {
      cell.innerHTML = '<div class="react-cell-renderer"></div>';
    }
    order.length = 0;

    expect(() => renderVisibleRows(g, 0, 1, 1)).toThrow('boom');
    expect(order[0]).toBe('begin');
    expect(order[order.length - 1]).toBe('end');
  });

  it('wraps renderInlineRow releases in adapter.beginBatch / endBatch (#330)', () => {
    const calls: string[] = [];
    const g = makeGrid();
    g.__frameworkAdapter = {
      canHandle: () => false,
      createRenderer: () => () => null,
      createEditor: () => () => document.createElement('input'),
      releaseCell: () => calls.push('release'),
      beginBatch: () => calls.push('begin'),
      endBatch: () => calls.push('end'),
    };

    renderVisibleRows(g, 0, 1, 1);
    calls.length = 0;

    // Bumping the epoch triggers a full rebuild → renderInlineRow,
    // which wipes rowEl.innerHTML after a per-cell release loop.
    renderVisibleRows(g, 0, 1, 2);

    expect(calls[0]).toBe('begin');
    expect(calls[calls.length - 1]).toBe('end');
    expect(calls.filter((c) => c === 'release').length).toBeGreaterThan(0);
  });

  it('still calls endBatch in finally when releaseCell throws during renderInlineRow (#330)', () => {
    const order: string[] = [];
    const g = makeGrid();
    g.__frameworkAdapter = {
      canHandle: () => false,
      createRenderer: () => () => null,
      createEditor: () => () => document.createElement('input'),
      releaseCell: () => {
        order.push('release');
        throw new Error('boom');
      },
      beginBatch: () => order.push('begin'),
      endBatch: () => order.push('end'),
    };

    renderVisibleRows(g, 0, 1, 1);
    order.length = 0;

    expect(() => renderVisibleRows(g, 0, 1, 2)).toThrow('boom');
    expect(order[0]).toBe('begin');
    expect(order[order.length - 1]).toBe('end');
  });

  // #endregion
});
// #endregion

// #region Epoch Optimization Tests
describe('renderVisibleRows — epoch-based row reuse', () => {
  it('uses fastPatchRow (no releaseCell) when epoch unchanged and same row refs', () => {
    const releaseSpy = vi.fn();
    const g = makeGrid();
    // Use only plain text columns (no boolean/date) so cells have no element children
    g._columns = [{ field: 'id' }, { field: 'name' }];
    g.__frameworkAdapter = {
      canHandle: () => false,
      createRenderer: () => () => null,
      createEditor: () => () => document.createElement('input'),
      releaseCell: releaseSpy,
    };

    // Initial render at epoch 1
    renderVisibleRows(g, 0, 2, 1);
    releaseSpy.mockClear();

    // Re-render at same epoch with same row refs — fastPatchRow, no releaseCell
    renderVisibleRows(g, 0, 2, 1);

    expect(releaseSpy).not.toHaveBeenCalled();
  });

  it('uses fastPatchRow when epoch unchanged but data refs changed', () => {
    const releaseSpy = vi.fn();
    const g = makeGrid();
    // Use only plain text columns (no boolean/date) so cells have no element children
    g._columns = [{ field: 'id' }, { field: 'name' }];
    g.__frameworkAdapter = {
      canHandle: () => false,
      createRenderer: () => () => null,
      createEditor: () => () => document.createElement('input'),
      releaseCell: releaseSpy,
    };

    // Initial render at epoch 1
    renderVisibleRows(g, 0, 2, 1);
    releaseSpy.mockClear();

    // Replace rows with new objects (different refs, same epoch)
    g._rows = [
      { id: 10, name: 'New1' },
      { id: 20, name: 'New2' },
    ];

    // Same epoch — should use fastPatchRow, NOT renderInlineRow
    renderVisibleRows(g, 0, 2, 1);

    // fastPatchRow doesn't call releaseCell for plain text cells
    // (only called when cell has firstElementChild, which plain text cells don't)
    expect(releaseSpy).not.toHaveBeenCalled();

    // Verify data was updated correctly
    const cells = g._bodyEl.querySelectorAll('.data-grid-row:first-child .cell');
    expect((cells[0] as HTMLElement).textContent).toBe('10');
    expect((cells[1] as HTMLElement).textContent).toBe('New1');
  });

  it('forces full renderInlineRow when epoch changes (column structure change)', () => {
    const releaseSpy = vi.fn();
    const g = makeGrid();
    g.__frameworkAdapter = {
      canHandle: () => false,
      createRenderer: () => () => null,
      createEditor: () => () => document.createElement('input'),
      releaseCell: releaseSpy,
    };

    // Initial render at epoch 1
    renderVisibleRows(g, 0, 2, 1);
    releaseSpy.mockClear();

    // Bump epoch (simulating column structure change) — forces full rebuild
    renderVisibleRows(g, 0, 2, 2);

    // renderInlineRow calls releaseCell for each cell before wiping
    expect(releaseSpy).toHaveBeenCalledTimes(g._columns.length * 2);
  });

  it('preserves renderer container when fastPatchRow reuses cached view', () => {
    const g = makeGrid();
    // Use a renderer that returns the same container element
    const container = document.createElement('span');
    container.style.display = 'contents';
    g._columns = [
      {
        field: 'name',
        renderer: (ctx: any) => {
          container.textContent = String(ctx.value);
          return container;
        },
      },
    ];
    g.__hasSpecialColumns = undefined;

    // Initial render at epoch 1
    renderVisibleRows(g, 0, 1, 1);

    const row = g._bodyEl.querySelector('.data-grid-row') as HTMLElement;
    const cell = row.querySelector('.cell') as HTMLElement;
    // Container should be appended
    expect(cell.contains(container)).toBe(true);

    // Replace row with different data, same epoch
    g._rows = [{ id: 99, name: 'Updated', active: false, date: '2025-06-01' }];
    renderVisibleRows(g, 0, 1, 1);

    // Container should still be the same DOM element (reused, not recreated)
    expect(cell.contains(container)).toBe(true);
    expect(container.textContent).toBe('Updated');
  });

  it('updates compiled view template cells during fastPatchRow', () => {
    const g = makeGrid();
    const compiledFn = vi.fn((ctx: any) => `<b>${ctx.value}</b>`) as any;
    compiledFn.__blocked = false;
    g._columns = [{ field: 'name', __compiledView: compiledFn }];
    g.__hasSpecialColumns = undefined;

    // Initial render at epoch 1
    renderVisibleRows(g, 0, 1, 1);
    const row = g._bodyEl.querySelector('.data-grid-row') as HTMLElement;
    const cell = row.querySelector('.cell') as HTMLElement;
    expect(cell.innerHTML).toContain('Alpha');

    compiledFn.mockClear();

    // Replace row data, same epoch — fastPatchRow should re-evaluate template
    g._rows = [{ id: 1, name: 'Changed', active: true, date: '2024-01-01' }];
    renderVisibleRows(g, 0, 1, 1);

    expect(compiledFn).toHaveBeenCalledWith(expect.objectContaining({ value: 'Changed' }));
    expect(cell.innerHTML).toContain('Changed');
  });

  it('skips editing cells during fastPatchRow (preserves editors)', () => {
    const g = makeGrid();
    g._columns = [{ field: 'id' }, { field: 'name' }];
    g.__hasSpecialColumns = undefined;

    // Initial render
    renderVisibleRows(g, 0, 1, 1);
    const row = g._bodyEl.querySelector('.data-grid-row') as HTMLElement;
    const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

    // Simulate editor in name cell
    nameCell.classList.add('editing');
    (row as any).__editingCellCount = 1;
    const editorInput = document.createElement('input');
    editorInput.value = 'editing value';
    nameCell.innerHTML = '';
    nameCell.appendChild(editorInput);

    // Replace row data, same epoch — fastPatchRow should SKIP the editing cell
    g._rows = [{ id: 1, name: 'NewValue', active: true, date: '2024-01-01' }];
    g._activeEditRows = 0; // This row is actively being edited
    renderVisibleRows(g, 0, 1, 1);

    // Editor should still be there
    expect(nameCell.classList.contains('editing')).toBe(true);
    expect(nameCell.querySelector('input')).toBeTruthy();
    expect((nameCell.querySelector('input') as HTMLInputElement).value).toBe('editing value');

    // Non-editing cell should be updated
    const idCell = row.querySelector('.cell[data-col="0"]') as HTMLElement;
    expect(idCell.textContent).toBe('1');
  });

  it('fastPatchRow does NOT toggle cell-focus on editing cells', () => {
    // Regression test: when fastPatchRow ran on an actively edited row,
    // it toggled cell-focus on editing cells. This fired MutationObservers
    // (e.g., overlay editors) causing premature overlay teardown during
    // re-renders triggered by resize events.
    const g = makeGrid();
    g._rows = [{ id: 1, name: 'Alpha', active: true, date: '2024-01-01' }];
    g._columns = [{ field: 'id' }, { field: 'name' }, { field: 'active', type: 'boolean', editable: true }];
    renderVisibleRows(g, 0, 1, 1);

    const row = g._bodyEl.querySelector('.data-grid-row')!;

    // Simulate row edit: mark all cells as editing
    const cells = row.querySelectorAll('.cell') as NodeListOf<HTMLElement>;
    cells.forEach((cell) => {
      cell.classList.add('editing');
    });
    (row as any).__editingCellCount = cells.length;

    // Set focus on the last cell (simulating tab to overlay editor column)
    g._focusRow = 0;
    g._focusCol = 2;

    // Manually set cell-focus on the target cell (as ensureCellVisible would)
    cells[2].classList.add('cell-focus');
    g._activeEditRows = 0;

    // Track class mutations on the focused editing cell
    let focusClassChanged = false;
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'attributes' && m.attributeName === 'class') {
          focusClassChanged = true;
        }
      }
    });
    observer.observe(cells[2], { attributes: true, attributeFilter: ['class'] });

    // Replace row data (simulating Angular signal-driven rows update)
    // Same epoch → fastPatchRow path via structureValid + dataRefChanged
    g._rows = [{ id: 1, name: 'Alpha', active: true, date: '2024-01-01' }];
    renderVisibleRows(g, 0, 1, 1);

    // Flush pending MutationObserver records synchronously
    observer.takeRecords();
    observer.disconnect();

    // cell-focus should NOT have been toggled on the editing cell
    expect(focusClassChanged).toBe(false);
    expect(cells[2].classList.contains('cell-focus')).toBe(true);
  });

  it('fastPatchRow still toggles cell-focus on non-editing cells', () => {
    // Ensure the fix doesn't break focus toggling on non-editing cells
    const g = makeGrid();
    g._rows = [{ id: 1, name: 'Alpha', active: true, date: '2024-01-01' }];
    g._columns = [{ field: 'id' }, { field: 'name' }];
    renderVisibleRows(g, 0, 1, 1);

    // Set focus on first cell
    g._focusRow = 0;
    g._focusCol = 0;

    // Replace row data to trigger fastPatchRow (same epoch, dataRefChanged)
    g._rows = [{ id: 1, name: 'Beta', active: true, date: '2024-01-01' }];
    renderVisibleRows(g, 0, 1, 1);

    const row = g._bodyEl.querySelector('.data-grid-row')!;
    const firstCell = row.querySelector('.cell[data-col="0"]') as HTMLElement;
    const secondCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;

    // First cell should have cell-focus
    expect(firstCell.classList.contains('cell-focus')).toBe(true);
    // Second cell should NOT have cell-focus
    expect(secondCell.classList.contains('cell-focus')).toBe(false);
  });
});

describe('renderVisibleRows — edit row relocation (#572)', () => {
  const makeRows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i, name: `R${i}` }));

  function setup(rowCount: number) {
    const g = makeGrid();
    g._columns = [{ field: 'id' }, { field: 'name' }];
    g._rows = makeRows(rowCount);
    return g;
  }

  /** Put a live editor holding `draft` into the name cell of `rowEl` (as EditingPlugin would). */
  function markEditing(rowEl: HTMLElement, draft: string): HTMLInputElement {
    const cell = rowEl.querySelector('.cell[data-col="1"]') as HTMLElement;
    cell.classList.add('editing');
    (rowEl as any).__editingCellCount = 1;
    const input = document.createElement('input');
    input.value = draft;
    cell.replaceChildren(input);
    return input;
  }

  /** DOM order and pool order agree, and every row shows its own id. */
  function expectAligned(g: any, start: number) {
    const domRows = [...g._bodyEl.querySelectorAll('.data-grid-row')];
    expect(domRows).toEqual(g._rowPool);
    domRows.forEach((el, i) => {
      expect(el.querySelector('.cell[data-col="0"]')?.textContent).toBe(String(g._rows[start + i].id));
    });
  }

  it('keeps the edit element with its row when the virtual window shifts (scroll)', () => {
    const g = setup(6);
    renderVisibleRows(g, 0, 4, 1);
    const editEl = g._rowPool[2];
    const input = markEditing(editEl, 'draft');
    g._activeEditRows = 2;
    g._focusRow = 3; // on another row: a scroll must not drag it along

    renderVisibleRows(g, 1, 5, 1);

    expect(g._rowPool[1]).toBe(editEl);
    expect(editEl.querySelector('input')).toBe(input);
    expect(input.value).toBe('draft');
    expect(g._focusRow).toBe(3);
    expectAligned(g, 1);
  });

  it('moves the edit element down when rows are inserted above it', () => {
    const g = setup(3);
    renderVisibleRows(g, 0, 3, 1);
    const editEl = g._rowPool[0];
    const input = markEditing(editEl, 'draft');
    g._activeEditRows = 0; // stale — insertRow-style paths skip processRows
    g._focusRow = 0;
    g._focusCol = 0;

    const [r0, r1, r2] = g._rows;
    g._rows = [r1, r2, r0];
    renderVisibleRows(g, 0, 3, 1);

    expect(g._rowPool[2]).toBe(editEl);
    expect(editEl.querySelector('input')).toBe(input);
    // The focus cursor follows the editor, before the cells are patched.
    expect(g._focusRow).toBe(2);
    expect(editEl.querySelector('.cell[data-col="0"]')?.classList.contains('cell-focus')).toBe(true);
    expectAligned(g, 0);
  });

  it('moves the focus cursor when the edit row stays in the same pool slot', () => {
    // Row 2 → index 4 while the window start moves 0 → 2: same slot, no DOM move needed,
    // but the focus cursor must still follow the editor.
    const g = setup(6);
    renderVisibleRows(g, 0, 4, 1);
    const editEl = g._rowPool[2];
    const input = markEditing(editEl, 'draft');
    g._activeEditRows = 2;
    g._focusRow = 2;
    g._focusCol = 0;

    const [r0, r1, r2, r3, r4, r5] = g._rows;
    g._rows = [r0, r1, r3, r4, r2, r5];
    renderVisibleRows(g, 2, 6, 1);

    expect(g._rowPool[2]).toBe(editEl);
    expect(editEl.querySelector('input')).toBe(input);
    expect(g._focusRow).toBe(4);
    const ring = [...g._bodyEl.querySelectorAll('.cell-focus')];
    expect(ring.length).toBe(1);
    expect(ring[0].closest('.data-grid-row')).toBe(editEl);
    expectAligned(g, 2);
  });

  it('rescues the edit element from a trailing slot when the window shrinks', () => {
    const g = setup(2);
    renderVisibleRows(g, 0, 2, 1);
    const editEl = g._rowPool[1];
    const input = markEditing(editEl, 'draft');
    g._activeEditRows = 1;

    g._rows = [g._rows[1]];
    renderVisibleRows(g, 0, 1, 1);

    expect(g._rowPool).toEqual([editEl]);
    expect(editEl.querySelector('input')).toBe(input);
    expectAligned(g, 0);
  });

  it('lets normal recycling clear the editors when the edit row leaves the window', () => {
    const g = setup(6);
    renderVisibleRows(g, 0, 3, 1);
    const editEl = g._rowPool[0];
    markEditing(editEl, 'draft');
    g._activeEditRows = 0;

    renderVisibleRows(g, 3, 6, 1);

    expect(g._bodyEl.querySelector('input')).toBeNull();
    expect(g._bodyEl.querySelector('.cell.editing')).toBeNull();
    expectAligned(g, 3);
  });

  it('does not relocate in grid edit mode', () => {
    const g = setup(6);
    renderVisibleRows(g, 0, 4, 1);
    const pool = [...g._rowPool];
    markEditing(pool[2], 'draft');
    g._isGridEditMode = true;
    // An active index too, so only the grid-mode guard can prevent the relocation.
    g._activeEditRows = 2;

    renderVisibleRows(g, 1, 5, 1);

    expect(g._rowPool).toEqual(pool);
  });
});

describe('renderVisibleRows — variable row height CSS property', () => {
  it('sets --tbw-row-height on rows where rowHeight function returns a value', () => {
    const g = makeGrid();
    g._rows = [
      { id: 1, name: 'Short', aliases: [] },
      { id: 2, name: 'Tall', aliases: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] },
      { id: 3, name: 'Short2', aliases: [] },
    ];
    g._columns = [{ field: 'name' }];
    g._virtualization = { variableHeights: true, rowHeight: 35 };
    g.effectiveConfig = {
      rowHeight: (row: any) => {
        if (row.aliases && row.aliases.length > 5) {
          return 70;
        }
        return undefined;
      },
    };

    renderVisibleRows(g, 0, 3, 1);

    const rows = g._bodyEl.querySelectorAll('.data-grid-row');
    expect(rows.length).toBe(3);

    // Row 0: normal height → no CSS variable override
    expect((rows[0] as HTMLElement).style.getPropertyValue('--tbw-row-height')).toBe('');
    // Row 1: tall → CSS variable set to 70px
    expect((rows[1] as HTMLElement).style.getPropertyValue('--tbw-row-height')).toBe('70px');
    // Row 2: normal height → no CSS variable override
    expect((rows[2] as HTMLElement).style.getPropertyValue('--tbw-row-height')).toBe('');
  });

  it('does not pass synthetic rows to the consumer rowHeight callback', () => {
    const g = makeGrid();
    g._rows = [
      { id: 1 },
      { __isGroupRow: true },
      { __loading: true },
      { __pivotIsGrandTotal: true },
      { __pivotRowKey: 'pivot' },
    ];
    g._columns = [];
    g._virtualization = { variableHeights: true, rowHeight: 35 };
    const rowHeight = vi.fn((row: { id?: number }) => (row.id === undefined ? 60 : undefined));
    g.effectiveConfig = { rowHeight };

    renderVisibleRows(g, 0, g._rows.length, 1);

    expect(rowHeight).toHaveBeenCalledOnce();
    expect(rowHeight).toHaveBeenCalledWith(g._rows[0], 0);
    g._bodyEl.querySelectorAll('.data-grid-row').forEach((row: HTMLElement) => {
      expect(row.style.getPropertyValue('--tbw-row-height')).toBe('');
    });
  });

  it('clears a consumer height override when a plugin renders a recycled synthetic row', () => {
    const g = makeGrid();
    g._rows = [{ id: 1 }];
    g._columns = [];
    g._virtualization = { variableHeights: true, rowHeight: 35 };
    g.effectiveConfig = { rowHeight: () => 60 };

    renderVisibleRows(g, 0, 1, 1);
    const rowEl = g._rowPool[0] as HTMLElement;
    expect(rowEl.style.getPropertyValue('--tbw-row-height')).toBe('60px');

    g._rows = [{ __pivotRowKey: 'pivot' }];
    renderVisibleRows(g, 0, 1, 1, (_row, recycledRow) => {
      recycledRow.replaceChildren();
      recycledRow.className = 'data-grid-row pivot-row';
      return true;
    });

    expect(rowEl.style.getPropertyValue('--tbw-row-height')).toBe('');
  });

  it('clears --tbw-row-height when row pool recycling assigns a normal row to a previously tall element', () => {
    const g = makeGrid();
    g._rows = [{ id: 1, name: 'Tall', aliases: ['a', 'b', 'c', 'd', 'e', 'f'] }];
    g._columns = [{ field: 'name' }];
    g._virtualization = { variableHeights: true, rowHeight: 35 };
    g.effectiveConfig = {
      rowHeight: (row: any) => {
        if (row.aliases && row.aliases.length > 5) {
          return 70;
        }
        return undefined;
      },
    };

    // Render the tall row
    renderVisibleRows(g, 0, 1, 1);
    const row = g._bodyEl.querySelector('.data-grid-row') as HTMLElement;
    expect(row.style.getPropertyValue('--tbw-row-height')).toBe('70px');

    // Recycle the same pool element for a normal row
    g._rows = [{ id: 2, name: 'Short', aliases: [] }];
    renderVisibleRows(g, 0, 1, 2);
    expect(row.style.getPropertyValue('--tbw-row-height')).toBe('');
  });

  it('clears a core-owned override when rowHeight becomes unavailable', () => {
    const g = makeGrid();
    g._rows = [{ id: 1 }];
    g._columns = [{ field: 'name' }];
    g._virtualization = { variableHeights: true, rowHeight: 35 };
    g.effectiveConfig = { rowHeight: () => 70 };

    renderVisibleRows(g, 0, 1, 1);
    const row = g._bodyEl.querySelector('.data-grid-row') as HTMLElement;
    expect(row.style.getPropertyValue('--tbw-row-height')).toBe('70px');

    g.effectiveConfig = {};
    renderVisibleRows(g, 0, 1, 2);
    expect(row.style.getPropertyValue('--tbw-row-height')).toBe('');
  });

  it('preserves a consumer-set row height when rowHeight becomes unavailable', () => {
    const g = makeGrid();
    g._rows = [{ id: 1 }];
    g._columns = [{ field: 'name' }];
    g._virtualization = { variableHeights: true, rowHeight: 35 };
    g.effectiveConfig = {};
    renderVisibleRows(g, 0, 1, 1);

    const row = g._bodyEl.querySelector('.data-grid-row') as HTMLElement;
    row.style.setProperty('--tbw-row-height', '44px');
    renderVisibleRows(g, 0, 1, 2);

    expect(row.style.getPropertyValue('--tbw-row-height')).toBe('44px');
  });

  it('preserves a consumer overwrite of a core-owned row height', () => {
    const g = makeGrid();
    g._rows = [{ id: 1 }];
    g._columns = [{ field: 'name' }];
    g._virtualization = { variableHeights: true, rowHeight: 35 };
    g.effectiveConfig = { rowHeight: () => 70 };

    renderVisibleRows(g, 0, 1, 1);
    const row = g._bodyEl.querySelector('.data-grid-row') as HTMLElement;
    row.style.setProperty('--tbw-row-height', '44px');

    g._rows = [{ __pivotRowKey: 'pivot' }];
    renderVisibleRows(g, 0, 1, 2, (_row, recycledRow) => {
      recycledRow.replaceChildren();
      recycledRow.className = 'data-grid-row pivot-row';
      return true;
    });

    expect(row.style.getPropertyValue('--tbw-row-height')).toBe('44px');
  });
});
