import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ColumnConfig } from '../../core/types';
import { TooltipPlugin } from './tooltip-plugin';

// #region Mock Grid
function createMockGrid(overrides: Record<string, unknown> = {}) {
  const root = document.createElement('div');
  root.className = 'tbw-grid-root';

  const gridEl = document.createElement('div');
  gridEl.appendChild(root);
  document.body.appendChild(gridEl);

  return {
    rows: [],
    sourceRows: [],
    columns: [],
    _visibleColumns: [],
    effectiveConfig: {},
    gridConfig: {},
    getPlugin: () => undefined,
    getPluginByName: () => undefined,
    query: () => [],
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(() => true),
    requestRender: vi.fn(),
    querySelector: (sel: string) => gridEl.querySelector(sel),
    querySelectorAll: (sel: string) => gridEl.querySelectorAll(sel),
    children: [root],
    clientWidth: 800,
    classList: { add: vi.fn(), remove: vi.fn(), contains: vi.fn(() => false) },
    _hostElement: gridEl,
    _root: root,
    ...overrides,
  };
}
// #endregion

// #region Helpers
function createHeaderCell(field: string, colIndex: number, text: string, overflow = false): HTMLElement {
  const cell = document.createElement('div');
  cell.setAttribute('part', 'header-cell');
  cell.setAttribute('data-field', field);
  cell.setAttribute('data-col', String(colIndex));

  const span = document.createElement('span');
  span.textContent = text;
  cell.appendChild(span);

  if (overflow) {
    Object.defineProperty(span, 'scrollWidth', { value: 200, configurable: true });
    Object.defineProperty(span, 'clientWidth', { value: 100, configurable: true });
  }

  return cell;
}

function createDataCell(rowIndex: number, colIndex: number, text: string, overflow = false): HTMLElement {
  const cell = document.createElement('div');
  cell.setAttribute('data-row', String(rowIndex));
  cell.setAttribute('data-col', String(colIndex));
  cell.textContent = text;

  if (overflow) {
    Object.defineProperty(cell, 'scrollWidth', { value: 200, configurable: true });
    Object.defineProperty(cell, 'clientWidth', { value: 100, configurable: true });
  }

  return cell;
}

/** Get the shared popover element created by the plugin. */
function getPopover(): HTMLElement | null {
  return document.querySelector('.tbw-tooltip-popover');
}
// #endregion

describe('TooltipPlugin', () => {
  let plugin: TooltipPlugin;
  let grid: ReturnType<typeof createMockGrid>;

  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    plugin?.detach();
    document.body.innerHTML = '';
  });

  // #region Basic Plugin Tests
  it('should have correct name', () => {
    plugin = new TooltipPlugin();
    expect(plugin.name).toBe('tooltip');
  });

  it('should attach and detach cleanly', () => {
    plugin = new TooltipPlugin();
    grid = createMockGrid();
    plugin.attach(grid as any);
    plugin.detach();
  });

  it('should create a popover element after first render', () => {
    grid = createMockGrid();
    plugin = new TooltipPlugin();
    plugin.attach(grid as any);

    expect(getPopover()).toBeNull();
    plugin.afterRender();
    expect(getPopover()).not.toBeNull();
    expect(getPopover()!.getAttribute('popover')).toBe('hint');
  });

  it('should remove popover element on detach', () => {
    grid = createMockGrid();
    plugin = new TooltipPlugin();
    plugin.attach(grid as any);
    plugin.afterRender();

    expect(getPopover()).not.toBeNull();
    plugin.detach();
    expect(getPopover()).toBeNull();
  });

  it('should inject CSS via styles property', () => {
    plugin = new TooltipPlugin();
    expect(plugin.styles).toBeDefined();
    expect(typeof plugin.styles).toBe('string');
  });
  // #endregion

  // #region Header Tooltip Tests
  describe('header tooltips', () => {
    it('should show popover on overflowing header', () => {
      const columns: ColumnConfig[] = [{ field: 'name', header: 'Full Name' }];
      grid = createMockGrid({ _visibleColumns: columns });
      plugin = new TooltipPlugin();
      plugin.attach(grid as any);

      const headerCell = createHeaderCell('name', 0, 'Full Name', true);
      (grid as any)._root.appendChild(headerCell);

      plugin.afterRender();
      headerCell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

      const popover = getPopover();
      expect(popover).not.toBeNull();
      expect(popover!.textContent).toBe('Full Name');
    });

    it('should not show tooltip on non-overflowing header', () => {
      const columns: ColumnConfig[] = [{ field: 'name', header: 'Name' }];
      grid = createMockGrid({ _visibleColumns: columns });
      plugin = new TooltipPlugin();
      plugin.attach(grid as any);

      const headerCell = createHeaderCell('name', 0, 'Name', false);
      (grid as any)._root.appendChild(headerCell);

      plugin.afterRender();
      headerCell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

      const popover = getPopover();
      // Popover exists but should have no text set (no showPopover in happy-dom)
      expect(popover!.textContent).toBe('');
    });

    it('should show static headerTooltip regardless of overflow', () => {
      const columns: ColumnConfig[] = [{ field: 'revenue', header: 'Rev', headerTooltip: 'Total revenue in USD' }];
      grid = createMockGrid({ _visibleColumns: columns });
      plugin = new TooltipPlugin();
      plugin.attach(grid as any);

      const headerCell = createHeaderCell('revenue', 0, 'Rev', false);
      (grid as any)._root.appendChild(headerCell);

      plugin.afterRender();
      headerCell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

      expect(getPopover()!.textContent).toBe('Total revenue in USD');
    });

    it('should support dynamic headerTooltip function', () => {
      const columns: ColumnConfig[] = [
        {
          field: 'price',
          header: 'Price',
          headerTooltip: (ctx) => `${ctx.value} (sortable)`,
        },
      ];
      grid = createMockGrid({ _visibleColumns: columns });
      plugin = new TooltipPlugin();
      plugin.attach(grid as any);

      const headerCell = createHeaderCell('price', 0, 'Price', false);
      (grid as any)._root.appendChild(headerCell);

      plugin.afterRender();
      headerCell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

      expect(getPopover()!.textContent).toBe('Price (sortable)');
    });

    it('should suppress header tooltip when headerTooltip is false', () => {
      const columns: ColumnConfig[] = [{ field: 'id', header: 'ID', headerTooltip: false }];
      grid = createMockGrid({ _visibleColumns: columns });
      plugin = new TooltipPlugin();
      plugin.attach(grid as any);

      const headerCell = createHeaderCell('id', 0, 'ID', true);
      (grid as any)._root.appendChild(headerCell);

      plugin.afterRender();
      headerCell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

      // Popover exists but should have no text (tooltip suppressed)
      expect(getPopover()!.textContent).toBe('');
    });

    it('should not show header tooltips when header option is false', () => {
      const columns: ColumnConfig[] = [{ field: 'name', header: 'Full Name' }];
      grid = createMockGrid({ _visibleColumns: columns });
      plugin = new TooltipPlugin({ header: false });
      plugin.attach(grid as any);

      const headerCell = createHeaderCell('name', 0, 'Full Name', true);
      (grid as any)._root.appendChild(headerCell);

      plugin.afterRender();
      headerCell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

      expect(getPopover()!.textContent).toBe('');
    });
  });
  // #endregion

  // #region Cell Tooltip Tests
  describe('cell tooltips', () => {
    it('should show popover on overflowing cell', () => {
      const columns: ColumnConfig[] = [{ field: 'name' }];
      const rows = [{ name: 'Alice Anderson' }];
      grid = createMockGrid({ _visibleColumns: columns, rows });
      plugin = new TooltipPlugin();
      plugin.attach(grid as any);

      const cell = createDataCell(0, 0, 'Alice Anderson', true);
      (grid as any)._root.appendChild(cell);

      plugin.afterRender();
      cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

      expect(getPopover()!.textContent).toBe('Alice Anderson');
    });

    it('should exclude a custom cell loader from the overflow tooltip text', () => {
      const columns: ColumnConfig[] = [{ field: 'name' }];
      const rows = [{ name: 'Alice Anderson' }];
      grid = createMockGrid({ _visibleColumns: columns, rows });
      plugin = new TooltipPlugin();
      plugin.attach(grid as any);

      const cell = createDataCell(0, 0, 'Alice Anderson', true);
      const loader = document.createElement('div');
      loader.className = 'tbw-cell-loading-overlay';
      loader.textContent = 'Loading…';
      cell.appendChild(loader);
      (grid as any)._root.appendChild(cell);

      plugin.afterRender();
      cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

      expect(getPopover()!.textContent).toBe('Alice Anderson');
    });

    it('should forward wheel over the popover to the anchor cell and hide the tooltip', () => {
      const columns: ColumnConfig[] = [{ field: 'name' }];
      const rows = [{ name: 'Alice Anderson' }];
      grid = createMockGrid({ _visibleColumns: columns, rows });
      plugin = new TooltipPlugin();
      plugin.attach(grid as any);

      const cell = createDataCell(0, 0, 'Alice Anderson', true);
      (grid as any)._root.appendChild(cell);
      const received: number[] = [];
      const legacy: (number | undefined)[] = [];
      (grid as any)._root.addEventListener('wheel', (e: WheelEvent & { wheelDeltaY?: number }) => {
        received.push(e.deltaY);
        legacy.push(e.wheelDeltaY);
        e.preventDefault();
      });

      plugin.afterRender();
      cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      expect(cell.getAttribute('aria-describedby')).toBe('tbw-tooltip-popover');

      const wheel = new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true });
      // Core tells a notch from a touchpad by the legacy delta; the copy must keep it (#1062).
      Object.defineProperty(wheel, 'wheelDeltaY', { value: -120 });
      getPopover()!.dispatchEvent(wheel);

      expect(received).toEqual([100]);
      expect(legacy).toEqual([-120]);
      expect(wheel.defaultPrevented).toBe(true);
      expect(cell.hasAttribute('aria-describedby')).toBe(false);
    });

    it('should not show tooltip on non-overflowing cell', () => {
      const columns: ColumnConfig[] = [{ field: 'name' }];
      const rows = [{ name: 'Ali' }];
      grid = createMockGrid({ _visibleColumns: columns, rows });
      plugin = new TooltipPlugin();
      plugin.attach(grid as any);

      const cell = createDataCell(0, 0, 'Ali', false);
      (grid as any)._root.appendChild(cell);

      plugin.afterRender();
      cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

      expect(getPopover()!.textContent).toBe('');
    });

    it('should show static cellTooltip regardless of overflow', () => {
      const columns: ColumnConfig[] = [{ field: 'status', cellTooltip: 'Current status of this record' }];
      const rows = [{ status: 'Active' }];
      grid = createMockGrid({ _visibleColumns: columns, rows });
      plugin = new TooltipPlugin();
      plugin.attach(grid as any);

      const cell = createDataCell(0, 0, 'Active', false);
      (grid as any)._root.appendChild(cell);

      plugin.afterRender();
      cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

      expect(getPopover()!.textContent).toBe('Current status of this record');
    });

    it('should support dynamic cellTooltip function with row data', () => {
      const columns: ColumnConfig[] = [
        {
          field: 'name',
          cellTooltip: (ctx: any) => `${ctx.row.first} ${ctx.row.last}\nDept: ${ctx.row.dept}`,
        },
      ];
      const rows = [{ name: 'A. Smith', first: 'Alice', last: 'Smith', dept: 'Engineering' }];
      grid = createMockGrid({ _visibleColumns: columns, rows });
      plugin = new TooltipPlugin();
      plugin.attach(grid as any);

      const cell = createDataCell(0, 0, 'A. Smith', false);
      (grid as any)._root.appendChild(cell);

      plugin.afterRender();
      cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

      expect(getPopover()!.textContent).toBe('Alice Smith\nDept: Engineering');
    });

    it('should suppress cell tooltip when cellTooltip is false', () => {
      const columns: ColumnConfig[] = [{ field: 'actions', cellTooltip: false }];
      const rows = [{ actions: 'Edit | Delete' }];
      grid = createMockGrid({ _visibleColumns: columns, rows });
      plugin = new TooltipPlugin();
      plugin.attach(grid as any);

      const cell = createDataCell(0, 0, 'Edit | Delete', true);
      (grid as any)._root.appendChild(cell);

      plugin.afterRender();
      cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

      expect(getPopover()!.textContent).toBe('');
    });

    it('should suppress when dynamic function returns null', () => {
      const columns: ColumnConfig[] = [{ field: 'name', cellTooltip: () => null }];
      const rows = [{ name: 'Alice' }];
      grid = createMockGrid({ _visibleColumns: columns, rows });
      plugin = new TooltipPlugin();
      plugin.attach(grid as any);

      const cell = createDataCell(0, 0, 'Alice', true);
      (grid as any)._root.appendChild(cell);

      plugin.afterRender();
      cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

      expect(getPopover()!.textContent).toBe('');
    });

    it('should not show cell tooltips when cell option is false', () => {
      const columns: ColumnConfig[] = [{ field: 'name' }];
      const rows = [{ name: 'Alice Anderson' }];
      grid = createMockGrid({ _visibleColumns: columns, rows });
      plugin = new TooltipPlugin({ cell: false });
      plugin.attach(grid as any);

      const cell = createDataCell(0, 0, 'Alice Anderson', true);
      (grid as any)._root.appendChild(cell);

      plugin.afterRender();
      cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

      expect(getPopover()!.textContent).toBe('');
    });
  });
  // #endregion

  // #region Anchor Positioning Tests
  describe('CSS anchor positioning', () => {
    it('should set anchor-name on hovered cell', () => {
      const columns: ColumnConfig[] = [{ field: 'name' }];
      const rows = [{ name: 'Long text that overflows the cell container' }];
      grid = createMockGrid({ _visibleColumns: columns, rows });
      plugin = new TooltipPlugin();
      plugin.attach(grid as any);

      const cell = createDataCell(0, 0, 'Long text that overflows the cell container', true);
      (grid as any)._root.appendChild(cell);

      plugin.afterRender();
      cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

      expect(cell.style.getPropertyValue('anchor-name')).toBe('--tbw-tooltip-anchor');
    });

    it('should clear anchor-name on mouseout', () => {
      const columns: ColumnConfig[] = [{ field: 'name' }];
      const rows = [{ name: 'Long text' }];
      grid = createMockGrid({ _visibleColumns: columns, rows });
      // hideDelay: 0 opts out of the SC 1.4.13 "Hoverable" grace period so the
      // teardown is observable synchronously.
      plugin = new TooltipPlugin({ hideDelay: 0 });
      plugin.attach(grid as any);

      const cell = createDataCell(0, 0, 'Long text', true);
      (grid as any)._root.appendChild(cell);

      plugin.afterRender();

      // Show tooltip
      cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      expect(cell.style.getPropertyValue('anchor-name')).toBe('--tbw-tooltip-anchor');

      // Hide tooltip
      cell.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: (grid as any)._root }));
      expect(cell.style.getPropertyValue('anchor-name')).toBe('');
    });

    it('should hide when the pointer leaves straight from a nested grid inside the anchored cell (#585)', () => {
      const columns: ColumnConfig[] = [{ field: 'name' }];
      const rows = [{ name: 'Long text' }];
      grid = createMockGrid({ _visibleColumns: columns, rows });
      plugin = new TooltipPlugin({ hideDelay: 0 });
      plugin.attach(grid as any);

      const cell = createDataCell(0, 0, 'Long text', true);
      // A cell renderer that mounts a child grid: its cells carry the same
      // `data-row`/`data-col` attributes but belong to the nested host.
      const childGrid = document.createElement('div');
      childGrid.setAttribute('data-tbw-grid', '');
      const childCell = createDataCell(0, 0, 'child');
      childGrid.appendChild(childCell);
      cell.appendChild(childGrid);
      (grid as any)._root.appendChild(cell);
      plugin.afterRender();

      cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      expect(cell.style.getPropertyValue('anchor-name')).toBe('--tbw-tooltip-anchor');

      // Into the child grid: still inside the anchor, tooltip stays. The
      // child's own mouseover must not re-anchor the parent tooltip either.
      cell.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: childCell }));
      childCell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: cell }));
      expect(cell.style.getPropertyValue('anchor-name')).toBe('--tbw-tooltip-anchor');
      expect(childCell.style.getPropertyValue('anchor-name')).toBe('');

      // Out of the page directly from the child: the own cell never sees a
      // mouseout for this move, so the foreign one must dismiss.
      childCell.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
      expect(cell.style.getPropertyValue('anchor-name')).toBe('');
    });

    it('should skip cells that already have an anchor-name (e.g. overlay editors)', () => {
      const columns: ColumnConfig[] = [{ field: 'name' }];
      const rows = [{ name: 'Long text that overflows the cell container' }];
      grid = createMockGrid({ _visibleColumns: columns, rows });
      plugin = new TooltipPlugin();
      plugin.attach(grid as any);

      const cell = createDataCell(0, 0, 'Long text that overflows the cell container', true);
      // Simulate an overlay editor anchor already on the cell
      cell.style.setProperty('anchor-name', '--tbw-anchor-1');
      (grid as any)._root.appendChild(cell);

      plugin.afterRender();

      // Hover — tooltip should NOT show on cells with existing anchors
      cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      expect(getPopover()!.textContent).toBe('');
      // Editor anchor must remain untouched
      expect(cell.style.getPropertyValue('anchor-name')).toBe('--tbw-anchor-1');
    });

    it('should not remove anchor-name if another plugin replaced it before mouseout', () => {
      const columns: ColumnConfig[] = [{ field: 'name' }];
      const rows = [{ name: 'Long text that overflows the cell container' }];
      grid = createMockGrid({ _visibleColumns: columns, rows });
      plugin = new TooltipPlugin({ hideDelay: 0 });
      plugin.attach(grid as any);

      const cell = createDataCell(0, 0, 'Long text that overflows the cell container', true);
      (grid as any)._root.appendChild(cell);

      plugin.afterRender();

      // Show tooltip — sets anchor-name to --tbw-tooltip-anchor
      cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      expect(cell.style.getPropertyValue('anchor-name')).toBe('--tbw-tooltip-anchor');

      // Simulate overlay editor taking over the anchor while tooltip is still active
      cell.style.setProperty('anchor-name', '--tbw-anchor-1');

      // Mouseout — clearAnchor should NOT remove the editor's anchor
      cell.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: (grid as any)._root }));
      expect(cell.style.getPropertyValue('anchor-name')).toBe('--tbw-anchor-1');
    });
  });
  // #endregion

  // #region Placement Tests
  describe('placement (#449)', () => {
    /** happy-dom does no layout — hand the plugin a viewport-relative box. */
    function stubRect(el: HTMLElement, top: number, height = 24): void {
      Object.defineProperty(el, 'getBoundingClientRect', {
        value: () => ({ top, bottom: top + height, left: 40, right: 140, width: 100, height }),
        configurable: true,
      });
    }

    function setup(popoverHeight = 32) {
      const columns: ColumnConfig[] = [{ field: 'name' }];
      grid = createMockGrid({ _visibleColumns: columns, rows: [{ name: 'Long text' }, { name: 'Long text' }] });
      plugin = new TooltipPlugin();
      plugin.attach(grid as any);
      plugin.afterRender();
      Object.defineProperty(getPopover()!, 'offsetHeight', { value: popoverHeight, configurable: true });
      return (rowIndex: number, top: number) => {
        const cell = createDataCell(rowIndex, 0, 'Long text that overflows', true);
        stubRect(cell, top);
        (grid as any)._root.appendChild(cell);
        return cell;
      };
    }

    it('places the tooltip above the cell when there is room', () => {
      const addCell = setup();
      addCell(0, 400).dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

      expect(getPopover()!.classList.contains('tbw-tooltip-above')).toBe(true);
    });

    it('drops below the cell when the space above cannot fit the tooltip', () => {
      const addCell = setup();
      addCell(0, 4).dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

      expect(getPopover()!.classList.contains('tbw-tooltip-above')).toBe(false);
    });

    it('re-evaluates placement when re-anchoring while still visible', () => {
      const addCell = setup();
      const nearTop = addCell(0, 4);
      const middle = addCell(1, 400);

      nearTop.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      expect(getPopover()!.classList.contains('tbw-tooltip-above')).toBe(false);

      // No hide in between — the grace period keeps the popover open, which is
      // exactly the case where a stale arrow direction used to survive.
      middle.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      expect(getPopover()!.classList.contains('tbw-tooltip-above')).toBe(true);

      nearTop.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      expect(getPopover()!.classList.contains('tbw-tooltip-above')).toBe(false);
    });
  });
  // #endregion

  // #region Pointer Entry Tests
  describe('measures once per pointer entry (#449)', () => {
    /**
     * `mouseover` bubbles once per child boundary crossed, and the show path
     * reads `scrollWidth` then re-anchors the popover — so the read count is
     * the thing worth pinning.
     */
    function countScrollWidth(el: HTMLElement, scrollWidth: number, clientWidth: number): () => number {
      let reads = 0;
      Object.defineProperty(el, 'scrollWidth', { get: () => (reads++, scrollWidth), configurable: true });
      Object.defineProperty(el, 'clientWidth', { value: clientWidth, configurable: true });
      return () => reads;
    }

    it('skips a header mouseover that never left the cell', () => {
      const columns: ColumnConfig[] = [{ field: 'name', header: 'Full Name' }];
      grid = createMockGrid({ _visibleColumns: columns });
      plugin = new TooltipPlugin();
      plugin.attach(grid as any);

      const headerCell = createHeaderCell('name', 0, 'Full Name');
      const label = headerCell.firstElementChild as HTMLElement;
      const reads = countScrollWidth(label, 200, 100);
      (grid as any)._root.appendChild(headerCell);
      plugin.afterRender();

      label.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      expect(getPopover()!.textContent).toBe('Full Name');
      expect(reads()).toBe(1);

      // Pointer crossed into a child of the same header cell — not a new entry.
      label.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: label }));
      expect(reads()).toBe(1);
    });

    it('measures again when the pointer arrives from another header cell', () => {
      const columns: ColumnConfig[] = [
        { field: 'name', header: 'Full Name' },
        { field: 'email', header: 'Email Address' },
      ];
      grid = createMockGrid({ _visibleColumns: columns });
      plugin = new TooltipPlugin();
      plugin.attach(grid as any);

      const headerCell = createHeaderCell('name', 0, 'Full Name');
      const neighbour = createHeaderCell('email', 1, 'Email Address');
      const label = headerCell.firstElementChild as HTMLElement;
      const reads = countScrollWidth(label, 200, 100);
      (grid as any)._root.appendChild(headerCell);
      (grid as any)._root.appendChild(neighbour);
      plugin.afterRender();

      label.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      label.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: neighbour }));

      expect(reads()).toBe(2);
    });

    it('skips a data-cell mouseover that never left the cell', () => {
      const columns: ColumnConfig[] = [{ field: 'name' }];
      grid = createMockGrid({ _visibleColumns: columns, rows: [{ name: 'Alice' }] });
      plugin = new TooltipPlugin();
      plugin.attach(grid as any);

      // Not overflowing — the common case, where no tooltip is shown and so no
      // `anchor-name` is left behind to accidentally suppress the re-measure.
      const cell = createDataCell(0, 0, 'Alice');
      const child = document.createElement('span');
      cell.appendChild(child);
      const reads = countScrollWidth(cell, 100, 100);
      (grid as any)._root.appendChild(cell);
      plugin.afterRender();

      child.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      expect(reads()).toBe(1);

      child.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: child }));
      expect(reads()).toBe(1);
    });
  });
  // #endregion

  // #region Cleanup Tests
  describe('cleanup', () => {
    it('should clear popover content on mouseout', () => {
      const columns: ColumnConfig[] = [{ field: 'name' }];
      const rows = [{ name: 'Alice Anderson' }];
      grid = createMockGrid({ _visibleColumns: columns, rows });
      plugin = new TooltipPlugin({ hideDelay: 0 });
      plugin.attach(grid as any);

      const cell = createDataCell(0, 0, 'Alice Anderson', true);
      (grid as any)._root.appendChild(cell);

      plugin.afterRender();

      // Show tooltip
      cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      expect(getPopover()!.textContent).toBe('Alice Anderson');

      // Hide tooltip — relatedTarget outside the cell
      cell.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: (grid as any)._root }));

      // Anchor cleared
      expect(cell.style.getPropertyValue('anchor-name')).toBe('');
    });
  });
  // #endregion

  // #region Multi-line Content Tests
  describe('multi-line content', () => {
    it('should toggle tbw-tooltip-multiline class based on whether text contains newlines', () => {
      const columns: ColumnConfig[] = [
        { field: 'note', headerTooltip: 'line1\nline2' },
        { field: 'name', headerTooltip: 'single line' },
      ];
      grid = createMockGrid({ _visibleColumns: columns });
      plugin = new TooltipPlugin();
      plugin.attach(grid as any);

      const multiCell = createHeaderCell('note', 0, 'Note', false);
      const singleCell = createHeaderCell('name', 1, 'Name', false);
      (grid as any)._root.appendChild(multiCell);
      (grid as any)._root.appendChild(singleCell);

      plugin.afterRender();

      // Multi-line content adds the class
      multiCell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      const popover = getPopover()!;
      expect(popover.textContent).toBe('line1\nline2');
      expect(popover.classList.contains('tbw-tooltip-multiline')).toBe(true);

      // Subsequent single-line content removes the class (no stale state)
      singleCell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      expect(popover.textContent).toBe('single line');
      expect(popover.classList.contains('tbw-tooltip-multiline')).toBe(false);
    });
  });
  // #endregion

  // #region Accessibility (WCAG 2.2 SC 1.4.13)
  describe('accessibility — content on hover or focus (#449)', () => {
    /** Set up a grid with one overflowing data cell and show its tooltip. */
    function showCellTooltip(config?: ConstructorParameters<typeof TooltipPlugin>[0]) {
      const columns: ColumnConfig[] = [{ field: 'name' }];
      const rows = [{ name: 'Alice Anderson' }];
      grid = createMockGrid({ _visibleColumns: columns, rows });
      plugin = new TooltipPlugin(config);
      plugin.attach(grid as any);

      const cell = createDataCell(0, 0, 'Alice Anderson', true);
      (grid as any)._root.appendChild(cell);

      plugin.afterRender();
      cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      return { cell, root: (grid as any)._root as HTMLElement };
    }

    it('marks the popover as a tooltip so assistive tech announces it', () => {
      showCellTooltip();
      const popover = getPopover()!;
      expect(popover.id).toBe('tbw-tooltip-popover');
      expect(popover.getAttribute('role')).toBe('tooltip');
    });

    it('associates the anchor cell with the popover via aria-describedby', () => {
      const { cell } = showCellTooltip({ hideDelay: 0 });
      expect(cell.getAttribute('aria-describedby')).toBe('tbw-tooltip-popover');

      cell.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: (grid as any)._root }));
      expect(cell.hasAttribute('aria-describedby')).toBe(false);
    });

    // "Dismissible"
    it('hides on Escape pressed anywhere on the page', () => {
      const { cell } = showCellTooltip();
      expect(getPopover()!.textContent).toBe('Alice Anderson');

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

      expect(cell.style.getPropertyValue('anchor-name')).toBe('');
      expect(cell.hasAttribute('aria-describedby')).toBe(false);
    });

    it('does not consume Escape, so an in-progress edit can still cancel', () => {
      showCellTooltip();
      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      document.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    });

    // "Hoverable"
    it('keeps the tooltip up during the grace period after the pointer leaves', () => {
      vi.useFakeTimers();
      try {
        const { cell } = showCellTooltip();

        cell.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: (grid as any)._root }));
        // Still anchored — the pointer has time to travel onto the popover.
        expect(cell.style.getPropertyValue('anchor-name')).toBe('--tbw-tooltip-anchor');

        vi.advanceTimersByTime(200);
        expect(cell.style.getPropertyValue('anchor-name')).toBe('');
      } finally {
        vi.useRealTimers();
      }
    });

    it('cancels the pending hide when the pointer enters the popover', () => {
      vi.useFakeTimers();
      try {
        const { cell } = showCellTooltip();

        cell.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: (grid as any)._root }));
        getPopover()!.dispatchEvent(new MouseEvent('mouseenter'));

        vi.advanceTimersByTime(1000);
        expect(cell.style.getPropertyValue('anchor-name')).toBe('--tbw-tooltip-anchor');

        // Leaving the popover restarts the grace period.
        getPopover()!.dispatchEvent(new MouseEvent('mouseleave'));
        vi.advanceTimersByTime(200);
        expect(cell.style.getPropertyValue('anchor-name')).toBe('');
      } finally {
        vi.useRealTimers();
      }
    });

    it('hides immediately when hideDelay is 0', () => {
      const { cell } = showCellTooltip({ hideDelay: 0 });
      cell.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: (grid as any)._root }));
      expect(cell.style.getPropertyValue('anchor-name')).toBe('');
    });

    // Focus-triggered path — keyboard only, so mouse users see no change.
    describe('keyboard focus', () => {
      function makeFocusGrid(config?: ConstructorParameters<typeof TooltipPlugin>[0]) {
        const columns: ColumnConfig[] = [{ field: 'name' }];
        const rows = [{ name: 'Alice Anderson' }];
        grid = createMockGrid({ _visibleColumns: columns, rows });
        plugin = new TooltipPlugin(config);
        plugin.attach(grid as any);

        const cell = createDataCell(0, 0, 'Alice Anderson', true);
        cell.classList.add('cell-focus');
        (grid as any)._root.appendChild(cell);
        plugin.afterRender();
        return { cell, host: (grid as any)._hostElement as HTMLElement };
      }

      /** Dispatch a key on the grid container and flush the rAF the plugin queues. */
      function pressKey(root: HTMLElement, k: string): Promise<void> {
        root.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
        return new Promise((resolve) => requestAnimationFrame(() => resolve()));
      }

      it('shows the tooltip for the focused cell after arrow navigation', async () => {
        const { cell, host } = makeFocusGrid();
        await pressKey(host, 'ArrowDown');

        expect(getPopover()!.textContent).toBe('Alice Anderson');
        expect(cell.getAttribute('aria-describedby')).toBe('tbw-tooltip-popover');
      });

      it('hides the tooltip when a non-navigation key is pressed', async () => {
        const { cell, host } = makeFocusGrid();
        await pressKey(host, 'ArrowDown');
        expect(cell.style.getPropertyValue('anchor-name')).toBe('--tbw-tooltip-anchor');

        await pressKey(host, 'a');
        expect(cell.style.getPropertyValue('anchor-name')).toBe('');
      });

      it('does nothing when focus tooltips are disabled', async () => {
        const { host } = makeFocusGrid({ focus: false });
        await pressKey(host, 'ArrowDown');
        expect(getPopover()!.textContent).toBe('');
      });

      it('does nothing when cell tooltips are disabled', async () => {
        const { host } = makeFocusGrid({ cell: false });
        await pressKey(host, 'ArrowDown');
        expect(getPopover()!.textContent).toBe('');
      });

      it('hides when navigation lands on a cell with nothing to show', async () => {
        const { cell, host } = makeFocusGrid();
        await pressKey(host, 'ArrowDown');
        expect(cell.style.getPropertyValue('anchor-name')).toBe('--tbw-tooltip-anchor');

        // Move focus to a cell whose content is not truncated.
        cell.classList.remove('cell-focus');
        const short = createDataCell(1, 0, 'Al', false);
        short.classList.add('cell-focus');
        (grid as any)._root.appendChild(short);

        await pressKey(host, 'ArrowDown');
        expect(cell.style.getPropertyValue('anchor-name')).toBe('');
        expect(short.style.getPropertyValue('anchor-name')).toBe('');
        expect(short.hasAttribute('aria-describedby')).toBe(false);
      });

      it('keeps the tooltip when navigation is clamped and focus does not move', async () => {
        const { cell, host } = makeFocusGrid();
        await pressKey(host, 'ArrowDown');
        expect(cell.style.getPropertyValue('anchor-name')).toBe('--tbw-tooltip-anchor');

        // ArrowUp on the first row clamps — `.cell-focus` stays on the same cell.
        await pressKey(host, 'ArrowUp');
        expect(cell.style.getPropertyValue('anchor-name')).toBe('--tbw-tooltip-anchor');
        expect(cell.getAttribute('aria-describedby')).toBe('tbw-tooltip-popover');
        expect(getPopover()!.textContent).toBe('Alice Anderson');
      });

      it('hides when focus lands on a cell an overlay editor already anchors', async () => {
        const { cell, host } = makeFocusGrid();
        await pressKey(host, 'ArrowDown');
        expect(cell.style.getPropertyValue('anchor-name')).toBe('--tbw-tooltip-anchor');

        cell.classList.remove('cell-focus');
        const editing = createDataCell(1, 0, 'Bob Bobson', true);
        editing.classList.add('cell-focus');
        editing.style.setProperty('anchor-name', '--tbw-anchor-1');
        (grid as any)._root.appendChild(editing);

        await pressKey(host, 'ArrowDown');
        expect(cell.style.getPropertyValue('anchor-name')).toBe('');
        expect(editing.style.getPropertyValue('anchor-name')).toBe('--tbw-anchor-1');
        expect(editing.hasAttribute('aria-describedby')).toBe(false);
      });
    });
  });
  // #endregion
});
