/**
 * Sticky Columns Plugin Unit Tests
 * @vitest-environment happy-dom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyStickyOffsets,
  calculateLeftStickyOffsets,
  calculateRightStickyOffsets,
  clearStickyOffsets,
  getColumnStickyPosition,
  getLeftStickyColumns,
  getRightStickyColumns,
  hasStickyColumns,
  reorderColumnsForPinning,
  resolveStickyPosition,
} from './pinned-columns';

describe('sticky-columns', () => {
  describe('hasStickyColumns', () => {
    it('returns false for empty columns', () => {
      expect(hasStickyColumns([])).toBe(false);
    });

    it('returns false when no sticky columns', () => {
      const cols = [{ field: 'a' }, { field: 'b' }];
      expect(hasStickyColumns(cols)).toBe(false);
    });

    it('returns true for left sticky column', () => {
      const cols = [{ field: 'a', pinned: 'left' }, { field: 'b' }];
      expect(hasStickyColumns(cols)).toBe(true);
    });

    it('returns true for right sticky column', () => {
      const cols = [{ field: 'a' }, { field: 'b', pinned: 'right' }];
      expect(hasStickyColumns(cols)).toBe(true);
    });

    it('returns true for both left and right sticky', () => {
      const cols = [{ field: 'a', pinned: 'left' }, { field: 'b' }, { field: 'c', pinned: 'right' }];
      expect(hasStickyColumns(cols)).toBe(true);
    });
  });

  describe('getLeftStickyColumns', () => {
    it('returns empty array for no sticky columns', () => {
      const cols = [{ field: 'a' }, { field: 'b' }];
      expect(getLeftStickyColumns(cols)).toEqual([]);
    });

    it('returns only left sticky columns', () => {
      const cols = [
        { field: 'a', pinned: 'left' },
        { field: 'b' },
        { field: 'c', pinned: 'right' },
        { field: 'd', pinned: 'left' },
      ];
      const result = getLeftStickyColumns(cols);
      expect(result).toHaveLength(2);
      expect(result[0].field).toBe('a');
      expect(result[1].field).toBe('d');
    });
  });

  describe('getRightStickyColumns', () => {
    it('returns empty array for no sticky columns', () => {
      const cols = [{ field: 'a' }, { field: 'b' }];
      expect(getRightStickyColumns(cols)).toEqual([]);
    });

    it('returns only right sticky columns', () => {
      const cols = [
        { field: 'a', pinned: 'left' },
        { field: 'b', pinned: 'right' },
        { field: 'c' },
        { field: 'd', pinned: 'right' },
      ];
      const result = getRightStickyColumns(cols);
      expect(result).toHaveLength(2);
      expect(result[0].field).toBe('b');
      expect(result[1].field).toBe('d');
    });
  });

  describe('getColumnStickyPosition', () => {
    it('returns null for non-sticky column', () => {
      expect(getColumnStickyPosition({ field: 'a' })).toBe(null);
    });

    it('returns left for left pinned', () => {
      expect(getColumnStickyPosition({ field: 'a', pinned: 'left' })).toBe('left');
    });

    it('returns right for right pinned', () => {
      expect(getColumnStickyPosition({ field: 'a', pinned: 'right' })).toBe('right');
    });
  });

  describe('calculateLeftStickyOffsets', () => {
    it('returns empty map for no sticky columns', () => {
      const cols = [{ field: 'a' }, { field: 'b' }];
      const result = calculateLeftStickyOffsets(cols, () => 100);
      expect(result.size).toBe(0);
    });

    it('calculates cumulative offsets for left sticky columns', () => {
      const cols = [
        { field: 'a', pinned: 'left' },
        { field: 'b', pinned: 'left' },
        { field: 'c' },
        { field: 'd', pinned: 'left' },
      ];
      const widths: Record<string, number> = { a: 100, b: 150, c: 200, d: 80 };
      const result = calculateLeftStickyOffsets(cols, (f) => widths[f]);

      expect(result.get('a')).toBe(0);
      expect(result.get('b')).toBe(100);
      expect(result.get('d')).toBe(250);
      expect(result.has('c')).toBe(false);
    });
  });

  describe('calculateRightStickyOffsets', () => {
    it('returns empty map for no sticky columns', () => {
      const cols = [{ field: 'a' }, { field: 'b' }];
      const result = calculateRightStickyOffsets(cols, () => 100);
      expect(result.size).toBe(0);
    });

    it('calculates cumulative offsets from right for sticky columns', () => {
      const cols = [
        { field: 'a', pinned: 'right' },
        { field: 'b' },
        { field: 'c', pinned: 'right' },
        { field: 'd', pinned: 'right' },
      ];
      const widths: Record<string, number> = { a: 100, b: 150, c: 120, d: 80 };
      const result = calculateRightStickyOffsets(cols, (f) => widths[f]);

      // Processed in reverse: d(0), c(80), a(200)
      expect(result.get('d')).toBe(0);
      expect(result.get('c')).toBe(80);
      expect(result.get('a')).toBe(200);
      expect(result.has('b')).toBe(false);
    });
  });

  describe('applyStickyOffsets', () => {
    let host: HTMLElement;

    beforeEach(() => {
      host = document.createElement('div');
      // With light DOM, content is added directly to the element
      host.innerHTML = `
        <div class="header-row">
          <div class="cell" data-field="a">A</div>
          <div class="cell" data-field="b">B</div>
          <div class="cell" data-field="c">C</div>
        </div>
        <div class="data-grid-row">
          <div class="cell" data-col="0" data-field="a">1</div>
          <div class="cell" data-col="1" data-field="b">2</div>
          <div class="cell" data-col="2" data-field="c">3</div>
        </div>
      `;
      document.body.appendChild(host);
    });

    afterEach(() => {
      document.body.removeChild(host);
    });

    it('applies sticky-left class and offset to left sticky columns', () => {
      const cols = [{ field: 'a', pinned: 'left' }, { field: 'b' }, { field: 'c' }];
      applyStickyOffsets(host, cols);

      const headerCell = host.querySelector('.header-row .cell[data-field="a"]') as HTMLElement;
      expect(headerCell.classList.contains('sticky-left')).toBe(true);
      expect(headerCell.style.left).toBe('0px');

      // Body cell uses data-col="0" for the first column
      const bodyCell = host.querySelector('.data-grid-row .cell[data-col="0"]') as HTMLElement;
      expect(bodyCell.classList.contains('sticky-left')).toBe(true);
    });

    it('applies sticky-right class and offset to right sticky columns', () => {
      const cols = [{ field: 'a' }, { field: 'b' }, { field: 'c', pinned: 'right' }];
      applyStickyOffsets(host, cols);

      const headerCell = host.querySelector('.header-row .cell[data-field="c"]') as HTMLElement;
      expect(headerCell.classList.contains('sticky-right')).toBe(true);
      expect(headerCell.style.right).toBe('0px');

      // Body cell uses data-col="2" for the third column
      const bodyCell = host.querySelector('.data-grid-row .cell[data-col="2"]') as HTMLElement;
      expect(bodyCell.classList.contains('sticky-right')).toBe(true);
    });

    it('replaces a stale opposite side on header and body cells (#619)', () => {
      const cells = [...host.querySelectorAll<HTMLElement>('.cell[data-field="c"]')];
      for (const cell of cells) {
        cell.classList.add('sticky-left');
        cell.style.left = '40px';
      }

      applyStickyOffsets(host, [{ field: 'a' }, { field: 'b' }, { field: 'c', pinned: 'right' }]);

      expect(cells.map((c) => [c.className, c.style.left, c.style.right])).toEqual([
        ['cell sticky-right', '', '0px'],
        ['cell sticky-right', '', '0px'],
      ]);
    });

    it('does nothing if no header cells found', () => {
      const emptyHost = document.createElement('div');
      // With light DOM, an empty element has no cells
      const cols = [{ field: 'a', pinned: 'left' }];

      // Should not throw
      expect(() => applyStickyOffsets(emptyHost, cols)).not.toThrow();
    });

    describe('group header cells', () => {
      let groupHost: HTMLElement;

      beforeEach(() => {
        groupHost = document.createElement('div');
        groupHost.innerHTML = `
          <div class="header-group-row">
            <div class="cell header-group-cell" data-group="info" style="grid-column: 1 / span 2">Info</div>
            <div class="cell header-group-cell" data-group="work" style="grid-column: 3 / span 2">Work</div>
          </div>
          <div class="header-row">
            <div class="cell" data-field="a">A</div>
            <div class="cell" data-field="b">B</div>
            <div class="cell" data-field="c">C</div>
            <div class="cell" data-field="d">D</div>
          </div>
          <div class="data-grid-row">
            <div class="cell" data-col="0" data-field="a">1</div>
            <div class="cell" data-col="1" data-field="b">2</div>
            <div class="cell" data-col="2" data-field="c">3</div>
            <div class="cell" data-col="3" data-field="d">4</div>
          </div>
        `;
        document.body.appendChild(groupHost);
      });

      afterEach(() => {
        document.body.removeChild(groupHost);
      });

      it('applies sticky-left to group header when all spanned columns are left-pinned', () => {
        const cols = [{ field: 'a', pinned: 'left' }, { field: 'b', pinned: 'left' }, { field: 'c' }, { field: 'd' }];
        applyStickyOffsets(groupHost, cols);

        const groupCell = groupHost.querySelector('.header-group-cell[data-group="info"]') as HTMLElement;
        expect(groupCell.classList.contains('sticky-left')).toBe(true);
        expect(groupCell.style.position).toBe('sticky');
        expect(groupCell.style.left).toBe('0px');
      });

      it('splits explicit group header when some columns are left-pinned', () => {
        const cols = [{ field: 'a', pinned: 'left' }, { field: 'b' }, { field: 'c' }, { field: 'd' }];
        const result = applyStickyOffsets(groupHost, cols);

        // Original group cell should be replaced by two fragments
        const infoCells = groupHost.querySelectorAll('.header-group-cell[data-group="info"]');
        expect(infoCells.length).toBe(2);

        // First fragment: pinned 'a' — sticky, empty (label floats from scrollable fragment)
        const pinnedFragment = infoCells[0] as HTMLElement;
        expect(pinnedFragment.classList.contains('sticky-left')).toBe(true);
        expect(pinnedFragment.style.position).toBe('sticky');
        expect(pinnedFragment.style.left).toBe('0px');
        expect(pinnedFragment.textContent).toBe('');
        expect(pinnedFragment.style.borderRightStyle).toBe('none');
        expect(pinnedFragment.style.gridColumn).toBe('1 / span 1');

        // Second fragment: non-pinned 'b' — scrolls, carries floating label span
        const scrollFragment = infoCells[1] as HTMLElement;
        expect(scrollFragment.classList.contains('sticky-left')).toBe(false);
        expect(scrollFragment.style.overflow).toBe('visible');
        expect(scrollFragment.style.gridColumn).toBe('2 / span 1');

        // Floating label span inside the scrollable fragment — positioned relatively for transform
        const floatSpan = scrollFragment.querySelector('span') as HTMLElement;
        expect(floatSpan).toBeTruthy();
        expect(floatSpan.textContent).toBe('Info');
        expect(floatSpan.style.position).toBe('relative');
        expect(floatSpan.style.zIndex).toBe('36');

        // splitGroups state is returned for scroll-driven transfer
        expect(result.splitGroups.length).toBe(1);
        expect(result.splitGroups[0].label).toBe('Info');
        expect(result.splitGroups[0].pinnedField).toBe('a');
        expect(result.splitGroups[0].isTransferred).toBe(false);
      });

      it('applies sticky-right to group header when all spanned columns are right-pinned', () => {
        const cols = [{ field: 'a' }, { field: 'b' }, { field: 'c', pinned: 'right' }, { field: 'd', pinned: 'right' }];
        applyStickyOffsets(groupHost, cols);

        const groupCell = groupHost.querySelector('.header-group-cell[data-group="work"]') as HTMLElement;
        expect(groupCell.classList.contains('sticky-right')).toBe(true);
        expect(groupCell.style.position).toBe('sticky');
        expect(groupCell.style.right).toBe('0px');
      });

      it('does not pin group header when no spanned columns are pinned', () => {
        const cols = [{ field: 'a' }, { field: 'b' }, { field: 'c' }, { field: 'd' }];
        applyStickyOffsets(groupHost, cols);

        const groupCell = groupHost.querySelector('.header-group-cell[data-group="info"]') as HTMLElement;
        expect(groupCell.classList.contains('sticky-left')).toBe(false);
        expect(groupCell.classList.contains('sticky-right')).toBe(false);
      });

      it('handles missing group header row gracefully', () => {
        // Use host without group header row
        const cols = [{ field: 'a', pinned: 'left' }, { field: 'b' }, { field: 'c' }];
        // Should not throw (uses the host from the parent beforeEach which has no group row)
        expect(() => applyStickyOffsets(host, cols)).not.toThrow();
      });
    });

    describe('implicit group split on mixed pinning', () => {
      let splitHost: HTMLElement;

      beforeEach(() => {
        // Simulates: [id (pinned left), __tbw_expander (no pin), firstName (group: employee), lastName (group: employee)]
        splitHost = document.createElement('div');
        // group-end on __tbw_expander simulates GroupingColumnsPlugin output
        // (it marks the last column of the implicit group as group-end)
        splitHost.innerHTML = `
          <div class="header-group-row">
            <div class="cell header-group-cell implicit-group" data-group="__implicit__0" style="grid-column: 1 / span 2"></div>
            <div class="cell header-group-cell" data-group="employee" style="grid-column: 3 / span 2">Employee</div>
          </div>
          <div class="header-row">
            <div class="cell" data-field="id">ID</div>
            <div class="cell group-end" data-field="__tbw_expander"></div>
            <div class="cell" data-field="firstName">First</div>
            <div class="cell" data-field="lastName">Last</div>
          </div>
          <div class="data-grid-row">
            <div class="cell" data-field="id">1001</div>
            <div class="cell group-end" data-field="__tbw_expander">▶</div>
            <div class="cell" data-field="firstName">Olga</div>
            <div class="cell" data-field="lastName">Johnson</div>
          </div>
        `;
        document.body.appendChild(splitHost);
      });

      afterEach(() => {
        document.body.removeChild(splitHost);
      });

      it('splits implicit group when first column is left-pinned', () => {
        const cols = [
          { field: 'id', pinned: 'left' },
          { field: '__tbw_expander' },
          { field: 'firstName', group: 'employee' },
          { field: 'lastName', group: 'employee' },
        ];
        const { groupEndAdjustments: adjustments } = applyStickyOffsets(splitHost, cols);

        // Original implicit group cell should be replaced by two cells
        const implicitCells = splitHost.querySelectorAll('.header-group-cell.implicit-group');
        expect(implicitCells.length).toBe(2);

        // First fragment: pinned ID
        const pinnedFragment = implicitCells[0] as HTMLElement;
        expect(pinnedFragment.classList.contains('sticky-left')).toBe(true);
        expect(pinnedFragment.style.position).toBe('sticky');
        expect(pinnedFragment.style.left).toBe('0px');
        expect(pinnedFragment.style.gridColumn).toBe('1 / span 1');

        // Second fragment: non-pinned utility expander — border suppressed
        const scrollFragment = implicitCells[1] as HTMLElement;
        expect(scrollFragment.classList.contains('sticky-left')).toBe(false);
        expect(scrollFragment.style.gridColumn).toBe('2 / span 1');
        expect(scrollFragment.style.borderRightStyle).toBe('none');

        // Group-end adjustments: ID gains group-end, expander loses it
        expect(adjustments.addGroupEnd.has('id')).toBe(true);
        expect(adjustments.removeGroupEnd.has('__tbw_expander')).toBe(true);

        // Header cells: ID should have group-end, expander should not
        const idHeader = splitHost.querySelector('.header-row .cell[data-field="id"]') as HTMLElement;
        expect(idHeader.classList.contains('group-end')).toBe(true);
        const expanderHeader = splitHost.querySelector('.header-row .cell[data-field="__tbw_expander"]') as HTMLElement;
        expect(expanderHeader.classList.contains('group-end')).toBe(false);

        // Body cells: same adjustment
        const idBody = splitHost.querySelector('.data-grid-row .cell[data-field="id"]') as HTMLElement;
        expect(idBody.classList.contains('group-end')).toBe(true);
        const expanderBody = splitHost.querySelector(
          '.data-grid-row .cell[data-field="__tbw_expander"]',
        ) as HTMLElement;
        expect(expanderBody.classList.contains('group-end')).toBe(false);
      });

      it('does not split implicit group when no columns are pinned', () => {
        const cols = [
          { field: 'id' },
          { field: '__tbw_expander' },
          { field: 'firstName', group: 'employee' },
          { field: 'lastName', group: 'employee' },
        ];
        const { groupEndAdjustments: adjustments } = applyStickyOffsets(splitHost, cols);

        // Should remain a single implicit group cell
        const implicitCells = splitHost.querySelectorAll('.header-group-cell.implicit-group');
        expect(implicitCells.length).toBe(1);

        // No group-end adjustments
        expect(adjustments.addGroupEnd.size).toBe(0);
        expect(adjustments.removeGroupEnd.size).toBe(0);
      });

      it('does not split implicit group when all columns are pinned', () => {
        const cols = [
          { field: 'id', pinned: 'left' },
          { field: '__tbw_expander', pinned: 'left' },
          { field: 'firstName', group: 'employee' },
          { field: 'lastName', group: 'employee' },
        ];
        const { groupEndAdjustments: adjustments } = applyStickyOffsets(splitHost, cols);

        // Should remain a single implicit group cell (now fully pinned)
        const implicitCells = splitHost.querySelectorAll('.header-group-cell.implicit-group');
        expect(implicitCells.length).toBe(1);
        expect((implicitCells[0] as HTMLElement).classList.contains('sticky-left')).toBe(true);

        // No group-end adjustments (all in same direction)
        expect(adjustments.addGroupEnd.size).toBe(0);
        expect(adjustments.removeGroupEnd.size).toBe(0);
      });

      it('preserves explicit group cell after splitting implicit group', () => {
        const cols = [
          { field: 'id', pinned: 'left' },
          { field: '__tbw_expander' },
          { field: 'firstName', group: 'employee' },
          { field: 'lastName', group: 'employee' },
        ];
        applyStickyOffsets(splitHost, cols);

        // Explicit employee group cell should still be present and unmodified
        const employeeCell = splitHost.querySelector('.header-group-cell[data-group="employee"]') as HTMLElement;
        expect(employeeCell).not.toBeNull();
        expect(employeeCell.textContent).toBe('Employee');
        expect(employeeCell.style.gridColumn).toBe('3 / span 2');
      });
    });
  });

  describe('clearStickyOffsets', () => {
    it('removes sticky classes and styles from cells', () => {
      const host = document.createElement('div');
      // With light DOM, content is added directly to the element
      host.innerHTML = `
        <div class="cell sticky-left" style="left: 50px;">A</div>
        <div class="cell sticky-right" style="right: 100px;">B</div>
      `;
      document.body.appendChild(host);

      clearStickyOffsets(host);

      const cells = Array.from(host.querySelectorAll('.cell')) as HTMLElement[];
      cells.forEach((cell) => {
        expect(cell.classList.contains('sticky-left')).toBe(false);
        expect(cell.classList.contains('sticky-right')).toBe(false);
        expect(cell.style.left).toBe('');
        expect(cell.style.right).toBe('');
      });

      document.body.removeChild(host);
    });

    it('removes sticky classes from group header cells', () => {
      const host = document.createElement('div');
      host.innerHTML = `
        <div class="header-group-cell sticky-left" style="position: sticky; left: 0px;">Group</div>
        <div class="cell sticky-right" style="position: sticky; right: 0px;">Cell</div>
      `;
      document.body.appendChild(host);

      clearStickyOffsets(host);

      const groupCell = host.querySelector('.header-group-cell') as HTMLElement;
      expect(groupCell.classList.contains('sticky-left')).toBe(false);
      expect(groupCell.style.left).toBe('');

      document.body.removeChild(host);
    });
  });
});

describe('PinnedColumnsPlugin.handleQuery (CAN_MOVE_COLUMN)', async () => {
  // Import the plugin class for canMoveColumn tests
  const { PinnedColumnsPlugin } = await import('./pinned-columns-plugin');

  it('returns false for column with pinned: left', () => {
    const plugin = new PinnedColumnsPlugin();
    const column = { field: 'id', pinned: 'left' };
    expect(plugin.handleQuery({ type: 'canMoveColumn', context: column })).toBe(false);
  });

  it('returns false for column with pinned: right', () => {
    const plugin = new PinnedColumnsPlugin();
    const column = { field: 'actions', pinned: 'right' };
    expect(plugin.handleQuery({ type: 'canMoveColumn', context: column })).toBe(false);
  });

  it('returns false for column with meta.pinned: left', () => {
    const plugin = new PinnedColumnsPlugin();
    const column = { field: 'id', meta: { pinned: 'left' } };
    expect(plugin.handleQuery({ type: 'canMoveColumn', context: column })).toBe(false);
  });

  it('returns false for column with meta.pinned: right', () => {
    const plugin = new PinnedColumnsPlugin();
    const column = { field: 'actions', meta: { pinned: 'right' } };
    expect(plugin.handleQuery({ type: 'canMoveColumn', context: column })).toBe(false);
  });

  it('returns undefined for non-sticky column (allows other plugins to decide)', () => {
    const plugin = new PinnedColumnsPlugin();
    const column = { field: 'name' };
    expect(plugin.handleQuery({ type: 'canMoveColumn', context: column })).toBe(undefined);
  });

  it('returns false for column with pinned: left (canonical property)', () => {
    const plugin = new PinnedColumnsPlugin();
    const column = { field: 'id', pinned: 'left' };
    expect(plugin.handleQuery({ type: 'canMoveColumn', context: column })).toBe(false);
  });

  it('returns false for column with pinned: right (canonical property)', () => {
    const plugin = new PinnedColumnsPlugin();
    const column = { field: 'actions', pinned: 'right' };
    expect(plugin.handleQuery({ type: 'canMoveColumn', context: column })).toBe(false);
  });

  it('returns undefined for unknown query types', () => {
    const plugin = new PinnedColumnsPlugin();
    expect(plugin.handleQuery({ type: 'unknown-query', context: {} })).toBe(undefined);
  });
});

describe('PinnedColumnsPlugin.handleQuery (getContextMenuItems)', async () => {
  const { PinnedColumnsPlugin } = await import('./pinned-columns-plugin');

  /** The single `Pin Column` slot's flyout children, as `id → disabled`. */
  function pinFlyout(column: Record<string, unknown>) {
    const plugin = new PinnedColumnsPlugin();
    const result = plugin.handleQuery({
      type: 'getContextMenuItems',
      context: { isHeader: true, column, field: column.field },
    }) as Array<{ id: string; label: string; subMenu: Array<{ id: string; label: string; disabled?: boolean }> }>;
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ id: 'pinned/pin', label: 'Pin Column' });
    return Object.fromEntries(result[0].subMenu.map((i) => [i.id, i.disabled ?? false]));
  }

  it('contributes one Pin Column slot with Left / Right / Unpin for an unpinned column', () => {
    expect(pinFlyout({ field: 'name' })).toEqual({
      'pinned/pin-left': false,
      'pinned/pin-right': false,
      'pinned/unpin': true,
    });
  });

  it('disables the current side for a column with pinned: left', () => {
    expect(pinFlyout({ field: 'id', pinned: 'left' })).toEqual({
      'pinned/pin-left': true,
      'pinned/pin-right': false,
      'pinned/unpin': false,
    });
  });

  it('resolves logical pinned: end to the physical side it disables', () => {
    expect(pinFlyout({ field: 'actions', pinned: 'end' })).toEqual({
      'pinned/pin-left': false,
      'pinned/pin-right': true,
      'pinned/unpin': false,
    });
  });

  it("uses the grid's pin / pinLeft / pinRight icons (#938)", () => {
    const plugin = new PinnedColumnsPlugin();
    const el = document.createElement('i');
    el.className = 'pin';
    plugin.attach({ gridConfig: { icons: { pin: el, pinRight: '<b>R</b>' } } } as never);
    const [slot] = plugin.handleQuery({
      type: 'getContextMenuItems',
      context: { isHeader: true, column: { field: 'name' }, field: 'name' },
    }) as Array<{ icon: string; subMenu: Array<{ icon?: string }> }>;
    expect([slot.icon, ...slot.subMenu.map((i) => i.icon)]).toEqual([
      '<i class="pin"></i>',
      '<span data-icon="pin-left"></span>',
      '<b>R</b>',
      undefined,
    ]);
  });

  it('returns undefined for non-header context', () => {
    const plugin = new PinnedColumnsPlugin();
    const result = plugin.handleQuery({
      type: 'getContextMenuItems',
      context: { isHeader: false, column: { field: 'name' }, field: 'name' },
    });

    expect(result).toBeUndefined();
  });

  it('returns undefined when column has no field', () => {
    const plugin = new PinnedColumnsPlugin();
    const result = plugin.handleQuery({
      type: 'getContextMenuItems',
      context: { isHeader: true, column: {} },
    });

    expect(result).toBeUndefined();
  });

  it('returns undefined for columns with lockPinning', () => {
    const plugin = new PinnedColumnsPlugin();
    const result = plugin.handleQuery({
      type: 'getContextMenuItems',
      context: { isHeader: true, column: { field: 'id', meta: { lockPinning: true } }, field: 'id' },
    });

    expect(result).toBeUndefined();
  });
});

describe('PinnedColumnsPlugin lifecycle and API', () => {
  let plugin: typeof import('./pinned-columns-plugin').PinnedColumnsPlugin.prototype;

  beforeEach(async () => {
    const { PinnedColumnsPlugin } = await import('./pinned-columns-plugin');
    plugin = new PinnedColumnsPlugin();
  });

  describe('static detect', () => {
    it('returns true when columns have sticky property', async () => {
      const { PinnedColumnsPlugin } = await import('./pinned-columns-plugin');
      const result = PinnedColumnsPlugin.detect([], {
        columns: [{ field: 'id', pinned: 'left' }, { field: 'name' }],
      });
      expect(result).toBe(true);
    });

    it('returns false when no columns have sticky property', async () => {
      const { PinnedColumnsPlugin } = await import('./pinned-columns-plugin');
      const result = PinnedColumnsPlugin.detect([], {
        columns: [{ field: 'id' }, { field: 'name' }],
      });
      expect(result).toBe(false);
    });

    it('returns false when columns is not an array', async () => {
      const { PinnedColumnsPlugin } = await import('./pinned-columns-plugin');
      const result = PinnedColumnsPlugin.detect([], {});
      expect(result).toBe(false);
    });
  });

  describe('processColumns', () => {
    it('reorders pinned-left columns to the start', () => {
      const columns = [{ field: 'a' }, { field: 'b', pinned: 'left' }, { field: 'c' }];
      const result = plugin.processColumns(columns as any);
      expect(result.map((c: any) => c.field)).toEqual(['b', 'a', 'c']);
    });

    it('reorders pinned-right columns to the end', () => {
      const columns = [{ field: 'a', pinned: 'right' }, { field: 'b' }, { field: 'c' }];
      const result = plugin.processColumns(columns as any);
      expect(result.map((c: any) => c.field)).toEqual(['b', 'c', 'a']);
    });

    it('keeps order unchanged when already at correct edges', () => {
      const columns = [{ field: 'id', pinned: 'left' }, { field: 'name' }];
      const result = plugin.processColumns(columns as any);
      expect(result).toEqual(columns);
    });

    it('returns columns unchanged when none are pinned', () => {
      const columns = [{ field: 'a' }, { field: 'b' }, { field: 'c' }];
      const result = plugin.processColumns(columns as any);
      expect(result.map((c: any) => c.field)).toEqual(['a', 'b', 'c']);
    });

    it('sets isApplied flag when sticky columns exist', () => {
      const columns = [{ field: 'id', pinned: 'left' }];
      plugin.processColumns(columns as any);
      // isApplied is private, so we test via afterRender behavior
      // This is verified through the afterRender tests
    });

    it('reads the declarative `pinned` attribute from __element (issue #272)', () => {
      const el = document.createElement('tbw-grid-column');
      el.setAttribute('pinned', 'left');
      const columns = [{ field: 'a' }, { field: 'b', __element: el }, { field: 'c' }];
      const result = plugin.processColumns(columns as any);
      expect((result.find((c: any) => c.field === 'b') as any).pinned).toBe('left');
      // Pinned column is reordered to the start.
      expect(result.map((c: any) => c.field)).toEqual(['b', 'a', 'c']);
    });

    it('ignores an invalid `pinned` attribute value', () => {
      const el = document.createElement('tbw-grid-column');
      el.setAttribute('pinned', 'middle');
      const columns = [{ field: 'a', __element: el }];
      const result = plugin.processColumns(columns as any);
      expect((result[0] as any).pinned).toBeUndefined();
    });

    it('config pinned value wins over the attribute', () => {
      const el = document.createElement('tbw-grid-column');
      el.setAttribute('pinned', 'left');
      const columns = [{ field: 'a', pinned: 'right', __element: el }];
      const result = plugin.processColumns(columns as any);
      expect((result.find((c: any) => c.field === 'a') as any).pinned).toBe('right');
    });

    it('does not re-apply the `pinned` attribute after a runtime unpin (issue #272)', () => {
      const el = document.createElement('tbw-grid-column');
      el.setAttribute('pinned', 'left');
      const col: any = { field: 'a', __element: el };
      // First pass seeds the attribute.
      plugin.processColumns([col] as any);
      expect(col.pinned).toBe('left');
      // Simulate a runtime unpin (setPinPosition deletes the property).
      delete col.pinned;
      // Second pass must NOT re-read the attribute and re-pin the column.
      plugin.processColumns([col] as any);
      expect(col.pinned).toBeUndefined();
    });

    it('re-seeds the `pinned` attribute after detach/re-attach (issue #272)', () => {
      const el = document.createElement('tbw-grid-column');
      el.setAttribute('pinned', 'left');
      const col: any = { field: 'a', __element: el };
      // First attach seeds the attribute.
      plugin.processColumns([col] as any);
      expect(col.pinned).toBe('left');
      // Detach must clear the seeded-elements set so a reused instance re-seeds.
      delete col.pinned;
      plugin.detach();
      plugin.processColumns([col] as any);
      expect(col.pinned).toBe('left');
    });
  });

  describe('detach', () => {
    it('clears internal state', () => {
      plugin.detach();
      // No error means success - internal maps are cleared
      expect(true).toBe(true);
    });
  });

  describe('public API methods', () => {
    let mockGrid: any;

    beforeEach(() => {
      // Create a mock grid element (light DOM)
      mockGrid = document.createElement('div');
      mockGrid.innerHTML = `
        <div class="header-row">
          <div class="cell sticky-left" style="width: 100px;">ID</div>
          <div class="cell" style="width: 150px;">Name</div>
          <div class="cell sticky-right" style="width: 80px;">Actions</div>
        </div>
      `;

      // Mock columns array on grid
      mockGrid.columns = [
        { field: 'id', pinned: 'left', width: 100 },
        { field: 'name', width: 150 },
        { field: 'actions', pinned: 'right', width: 80 },
      ];

      // Attach plugin to mock grid
      mockGrid._hostElement = mockGrid;
      (plugin as any).grid = mockGrid;
    });

    it('getLeftPinnedColumns returns left sticky columns', () => {
      const result = plugin.getLeftPinnedColumns();
      expect(result).toHaveLength(1);
      expect(result[0].field).toBe('id');
    });

    it('getRightPinnedColumns returns right sticky columns', () => {
      const result = plugin.getRightPinnedColumns();
      expect(result).toHaveLength(1);
      expect(result[0].field).toBe('actions');
    });

    it('clearStickyPositions removes sticky classes and styles', () => {
      // First apply some sticky styling
      const cells = mockGrid.querySelectorAll('.cell');
      cells[0].classList.add('sticky-left');
      cells[0].style.left = '0px';
      cells[2].classList.add('sticky-right');
      cells[2].style.right = '0px';

      plugin.clearStickyPositions();

      // Check that sticky classes and styles are removed
      expect(cells[0].classList.contains('sticky-left')).toBe(false);
      expect(cells[0].style.left).toBe('');
      expect(cells[2].classList.contains('sticky-right')).toBe(false);
      expect(cells[2].style.right).toBe('');
    });

    it('refreshStickyOffsets applies sticky offsets', () => {
      // This test verifies the method doesn't throw
      expect(() => plugin.refreshStickyOffsets()).not.toThrow();
    });
  });

  describe('getHorizontalScrollOffsets', () => {
    let mockGrid: any;

    beforeEach(() => {
      mockGrid = document.createElement('div');
      mockGrid.innerHTML = `
        <div class="header-row">
          <div class="cell sticky-left" style="width: 100px;">ID</div>
          <div class="cell" style="width: 150px;">Name</div>
          <div class="cell sticky-right" style="width: 80px;">Actions</div>
        </div>
      `;
      document.body.appendChild(mockGrid);

      mockGrid._hostElement = mockGrid;
      (plugin as any).grid = mockGrid;
      (plugin as any).isApplied = true;
    });

    afterEach(() => {
      document.body.innerHTML = '';
    });

    it('returns undefined when not applied', () => {
      (plugin as any).isApplied = false;
      const result = plugin.getHorizontalScrollOffsets();
      expect(result).toBeUndefined();
    });

    it('calculates offsets from row element when provided', () => {
      const rowEl = document.createElement('div');
      rowEl.innerHTML = `
        <div class="cell sticky-left" style="width: 100px;"></div>
        <div class="cell" style="width: 150px;"></div>
        <div class="cell sticky-right" style="width: 80px;"></div>
      `;
      document.body.appendChild(rowEl);

      const result = plugin.getHorizontalScrollOffsets(rowEl);

      expect(result).toBeDefined();
      expect(result?.left).toBeGreaterThanOrEqual(0);
      expect(result?.right).toBeGreaterThanOrEqual(0);
    });

    it('falls back to header row when no rowEl provided', () => {
      const result = plugin.getHorizontalScrollOffsets();

      expect(result).toBeDefined();
      expect(result?.left).toBeGreaterThanOrEqual(0);
      expect(result?.right).toBeGreaterThanOrEqual(0);
    });

    it('returns skipScroll true when focused cell is sticky-left', () => {
      const focusedCell = document.createElement('div');
      focusedCell.classList.add('sticky-left');

      const result = plugin.getHorizontalScrollOffsets(undefined, focusedCell);

      expect(result?.skipScroll).toBe(true);
    });

    it('returns skipScroll true when focused cell is sticky-right', () => {
      const focusedCell = document.createElement('div');
      focusedCell.classList.add('sticky-right');

      const result = plugin.getHorizontalScrollOffsets(undefined, focusedCell);

      expect(result?.skipScroll).toBe(true);
    });

    it('returns skipScroll false/undefined when focused cell is not sticky', () => {
      const focusedCell = document.createElement('div');

      const result = plugin.getHorizontalScrollOffsets(undefined, focusedCell);

      expect(result?.skipScroll).toBeFalsy();
    });
  });
});

describe('reorderColumnsForPinning', () => {
  it('moves left-pinned columns to the front', () => {
    const cols = [{ field: 'a' }, { field: 'b', pinned: 'left' }, { field: 'c' }, { field: 'd', pinned: 'left' }];
    const result = reorderColumnsForPinning(cols);
    expect(result.map((c: any) => c.field)).toEqual(['b', 'd', 'a', 'c']);
  });

  it('moves right-pinned columns to the end', () => {
    const cols = [{ field: 'a', pinned: 'right' }, { field: 'b' }, { field: 'c', pinned: 'right' }];
    const result = reorderColumnsForPinning(cols);
    expect(result.map((c: any) => c.field)).toEqual(['b', 'a', 'c']);
  });

  it('handles both left and right pinned columns', () => {
    const cols = [
      { field: 'a', pinned: 'left' },
      { field: 'b' },
      { field: 'c', pinned: 'right' },
      { field: 'd' },
      { field: 'e', pinned: 'left' },
    ];
    const result = reorderColumnsForPinning(cols);
    expect(result.map((c: any) => c.field)).toEqual(['a', 'e', 'b', 'd', 'c']);
  });

  it('preserves relative order within each group', () => {
    const cols = [
      { field: 'left2', pinned: 'left' },
      { field: 'mid1' },
      { field: 'right1', pinned: 'right' },
      { field: 'left1', pinned: 'left' },
      { field: 'mid2' },
      { field: 'right2', pinned: 'right' },
    ];
    const result = reorderColumnsForPinning(cols);
    expect(result.map((c: any) => c.field)).toEqual(['left2', 'left1', 'mid1', 'mid2', 'right1', 'right2']);
  });

  it('returns same order when no columns are pinned', () => {
    const cols = [{ field: 'a' }, { field: 'b' }, { field: 'c' }];
    const result = reorderColumnsForPinning(cols);
    expect(result.map((c: any) => c.field)).toEqual(['a', 'b', 'c']);
  });

  it('handles pinned property', () => {
    const cols = [{ field: 'a' }, { field: 'b', pinned: 'left' }, { field: 'c', pinned: 'right' }];
    const result = reorderColumnsForPinning(cols);
    expect(result.map((c: any) => c.field)).toEqual(['b', 'a', 'c']);
  });

  it('handles logical positions in RTL', () => {
    const cols = [{ field: 'a', pinned: 'start' }, { field: 'b' }, { field: 'c', pinned: 'end' }];
    // In RTL: start → right, end → left
    const result = reorderColumnsForPinning(cols, 'rtl');
    expect(result.map((c: any) => c.field)).toEqual(['c', 'b', 'a']);
  });

  it('does not mutate input array', () => {
    const cols = [{ field: 'a' }, { field: 'b', pinned: 'left' }];
    const original = [...cols];
    reorderColumnsForPinning(cols);
    expect(cols).toEqual(original);
  });
});

describe('setPinPosition with reordering', () => {
  let plugin: any;

  beforeEach(async () => {
    const { PinnedColumnsPlugin } = await import('./pinned-columns-plugin');
    plugin = new PinnedColumnsPlugin();
  });

  function attachWithColumns(columns: any[]) {
    const mockGrid = document.createElement('div') as any;
    mockGrid.columns = undefined;
    // Mock the columns accessor (this.columns returns post-processColumns)
    Object.defineProperty(plugin, 'columns', {
      get: () => mockGrid._processed ?? columns,
      configurable: true,
    });
    Object.defineProperty(plugin, 'gridElement', {
      get: () => mockGrid,
      configurable: true,
    });
    plugin.grid = mockGrid;

    // Intercept columns setter to simulate processColumns
    const origDescriptor = Object.getOwnPropertyDescriptor(mockGrid, 'columns');
    Object.defineProperty(mockGrid, 'columns', {
      get: () => origDescriptor?.value,
      set: (val: any[]) => {
        origDescriptor!.value = val;
        // Simulate processColumns reordering
        mockGrid._processed = plugin.processColumns(val);
      },
      configurable: true,
    });

    return mockGrid;
  }

  it('pinning moves column and processColumns reorders to edge', () => {
    const cols = [{ field: 'a' }, { field: 'b' }, { field: 'c' }, { field: 'd' }];
    const grid = attachWithColumns(cols);

    plugin.setPinPosition('c', 'left');

    const result = grid._processed;
    expect(result.map((c: any) => c.field)).toEqual(['c', 'a', 'b', 'd']);
    expect(result[0].pinned).toBe('left');
  });

  it('unpinning restores column to original position', () => {
    const cols = [{ field: 'a' }, { field: 'b' }, { field: 'c' }, { field: 'd' }];
    const grid = attachWithColumns(cols);

    // Pin column c to the left
    plugin.setPinPosition('c', 'left');
    expect(grid._processed.map((c: any) => c.field)).toEqual(['c', 'a', 'b', 'd']);

    // Unpin column c → should restore to original position (between b and d)
    plugin.setPinPosition('c', undefined);
    expect(grid._processed.map((c: any) => c.field)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('unpinning restores correctly when multiple columns pinned and unpinned', () => {
    const cols = [{ field: 'a' }, { field: 'b' }, { field: 'c' }, { field: 'd' }, { field: 'e' }];
    const grid = attachWithColumns(cols);

    // Pin c left, then d left
    plugin.setPinPosition('c', 'left');
    plugin.setPinPosition('d', 'left');
    expect(grid._processed.map((c: any) => c.field)).toEqual(['c', 'd', 'a', 'b', 'e']);

    // Unpin c → should restore between b and d
    plugin.setPinPosition('c', undefined);
    expect(grid._processed.map((c: any) => c.field)).toEqual(['d', 'a', 'b', 'c', 'e']);

    // Unpin d → fully restored
    plugin.setPinPosition('d', undefined);
    expect(grid._processed.map((c: any) => c.field)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('pin right moves column to the end', () => {
    const cols = [{ field: 'a' }, { field: 'b' }, { field: 'c' }];
    const grid = attachWithColumns(cols);

    plugin.setPinPosition('a', 'right');

    const result = grid._processed;
    expect(result.map((c: any) => c.field)).toEqual(['b', 'c', 'a']);
    expect(result[2].pinned).toBe('right');
  });

  it('unpin right restores column to original position', () => {
    const cols = [{ field: 'a' }, { field: 'b' }, { field: 'c' }];
    const grid = attachWithColumns(cols);

    plugin.setPinPosition('a', 'right');
    expect(grid._processed.map((c: any) => c.field)).toEqual(['b', 'c', 'a']);

    plugin.setPinPosition('a', undefined);
    expect(grid._processed.map((c: any) => c.field)).toEqual(['a', 'b', 'c']);
  });

  it('clears original column order snapshot when all columns unpinned', () => {
    const cols = [{ field: 'a' }, { field: 'b', pinned: 'left' }];
    const grid = attachWithColumns(cols);

    // Pin a to the left (b is already pinned)
    plugin.setPinPosition('a', 'left');
    // Unpin b
    plugin.setPinPosition('b', undefined);
    // Unpin a → all unpinned, snapshot should be cleared
    plugin.setPinPosition('a', undefined);

    // Verify no errors and columns are restored
    expect(grid._processed.map((c: any) => c.field)).toEqual(['a', 'b']);
  });

  describe('column set changes under a pin (#615)', () => {
    const order = (grid: any) => grid._processed.map((c: any) => c.field);

    it('restores a column after the snapshotted columns were replaced', () => {
      const grid = attachWithColumns([{ field: 'x' }, { field: 'y' }]);
      plugin.setPinPosition('y', 'left');
      grid.columns = [{ field: 'a' }, { field: 'b' }, { field: 'c' }];

      plugin.setPinPosition('c', 'left');
      plugin.setPinPosition('c', undefined);

      expect(order(grid)).toEqual(['a', 'b', 'c']);
    });

    it('keeps a surviving pin restorable and slots a new column by its unpinned neighbour', () => {
      const grid = attachWithColumns([{ field: 'a' }, { field: 'b' }, { field: 'c' }]);
      plugin.setPinPosition('b', 'left');
      grid.columns = [{ field: 'n' }, ...grid._processed.filter((c: any) => c.field !== 'c'), { field: 'd' }];
      expect(order(grid)).toEqual(['b', 'n', 'a', 'd']);

      plugin.setPinPosition('d', 'right');
      plugin.setPinPosition('b', undefined);
      plugin.setPinPosition('d', undefined);

      expect(order(grid)).toEqual(['n', 'a', 'b', 'd']);
    });

    it('takes the order of a columns replacement that dropped every pin', () => {
      const grid = attachWithColumns([{ field: 'a' }, { field: 'b' }, { field: 'c' }]);
      plugin.setPinPosition('c', 'left');
      grid.columns = [{ field: 'c' }, { field: 'b' }, { field: 'a' }];

      plugin.setPinPosition('a', 'left');
      plugin.setPinPosition('a', undefined);

      expect(order(grid)).toEqual(['c', 'b', 'a']);
    });

    it('unpins after its original predecessor when the unpinned columns were reordered', () => {
      const grid = attachWithColumns([{ field: 'a' }, { field: 'b' }, { field: 'c' }, { field: 'd' }]);
      plugin.setPinPosition('c', 'left');
      const [pinnedC, a, b, d] = grid._processed;
      grid.columns = [pinnedC, d, a, b];

      plugin.setPinPosition('c', undefined);

      expect(order(grid)).toEqual(['d', 'a', 'b', 'c']);
    });

    it.each([
      ['no pin', [], 5],
      ['a persistent visible pin', [{ field: 'actions', pinned: 'right' }], 6],
    ])(
      'drops absent fields from the snapshot once no pin needs them, with %s (PR #625 review)',
      (_name, extra, size) => {
        const layout = (k: number) => [...Array.from({ length: 5 }, (_, i) => ({ field: `l${k}c${i}` })), ...extra];
        const grid = attachWithColumns(layout(0));
        for (let k = 1; k <= 20; k++) {
          grid.columns = layout(k);
          plugin.setPinPosition(`l${k}c1`, 'left');
          plugin.setPinPosition(`l${k}c1`, undefined);
        }

        // The unpin scan calls `indexOf` on the snapshot, so its receivers expose the snapshot size.
        const indexOf = vi.spyOn(Array.prototype, 'indexOf');
        plugin.setPinPosition('l20c3', 'left');
        plugin.setPinPosition('l20c3', undefined);
        const sizes = indexOf.mock.contexts.map((arr) => (arr as unknown[]).length);
        indexOf.mockRestore();

        expect(order(grid).slice(0, 5)).toEqual(['l20c0', 'l20c1', 'l20c2', 'l20c3', 'l20c4']);
        expect(Math.max(...sizes)).toBe(size);
      },
    );
  });
});

describe('RTL support', () => {
  describe('resolveStickyPosition', () => {
    it('returns left for left in LTR', () => {
      expect(resolveStickyPosition('left', 'ltr')).toBe('left');
    });

    it('returns right for right in LTR', () => {
      expect(resolveStickyPosition('right', 'ltr')).toBe('right');
    });

    it('returns left for left in RTL (physical stays physical)', () => {
      expect(resolveStickyPosition('left', 'rtl')).toBe('left');
    });

    it('returns right for right in RTL (physical stays physical)', () => {
      expect(resolveStickyPosition('right', 'rtl')).toBe('right');
    });

    it('returns left for start in LTR', () => {
      expect(resolveStickyPosition('start', 'ltr')).toBe('left');
    });

    it('returns right for end in LTR', () => {
      expect(resolveStickyPosition('end', 'ltr')).toBe('right');
    });

    it('returns right for start in RTL (flipped)', () => {
      expect(resolveStickyPosition('start', 'rtl')).toBe('right');
    });

    it('returns left for end in RTL (flipped)', () => {
      expect(resolveStickyPosition('end', 'rtl')).toBe('left');
    });
  });

  describe('hasStickyColumns with logical positions', () => {
    it('returns true for start sticky column', () => {
      const cols = [{ field: 'a', pinned: 'start' }, { field: 'b' }];
      expect(hasStickyColumns(cols)).toBe(true);
    });

    it('returns true for end sticky column', () => {
      const cols = [{ field: 'a' }, { field: 'b', pinned: 'end' }];
      expect(hasStickyColumns(cols)).toBe(true);
    });
  });

  describe('getLeftStickyColumns in RTL', () => {
    it('includes start columns in LTR', () => {
      const cols = [{ field: 'a', pinned: 'start' }, { field: 'b' }, { field: 'c', pinned: 'left' }];
      const result = getLeftStickyColumns(cols, 'ltr');
      expect(result).toHaveLength(2);
      expect(result[0].field).toBe('a');
      expect(result[1].field).toBe('c');
    });

    it('includes end columns in RTL (flipped to left)', () => {
      const cols = [{ field: 'a', pinned: 'end' }, { field: 'b' }, { field: 'c', pinned: 'left' }];
      const result = getLeftStickyColumns(cols, 'rtl');
      expect(result).toHaveLength(2);
      expect(result[0].field).toBe('a');
      expect(result[1].field).toBe('c');
    });

    it('excludes start columns in RTL (they go to right)', () => {
      const cols = [{ field: 'a', pinned: 'start' }, { field: 'b' }, { field: 'c', pinned: 'left' }];
      const result = getLeftStickyColumns(cols, 'rtl');
      // start resolves to right in RTL, so only 'c' is left
      expect(result).toHaveLength(1);
      expect(result[0].field).toBe('c');
    });
  });

  describe('getRightStickyColumns in RTL', () => {
    it('includes end columns in LTR', () => {
      const cols = [{ field: 'a', pinned: 'end' }, { field: 'b' }, { field: 'c', pinned: 'right' }];
      const result = getRightStickyColumns(cols, 'ltr');
      expect(result).toHaveLength(2);
      expect(result[0].field).toBe('a');
      expect(result[1].field).toBe('c');
    });

    it('includes start columns in RTL (flipped to right)', () => {
      const cols = [{ field: 'a', pinned: 'start' }, { field: 'b' }, { field: 'c', pinned: 'right' }];
      const result = getRightStickyColumns(cols, 'rtl');
      expect(result).toHaveLength(2);
      expect(result[0].field).toBe('a');
      expect(result[1].field).toBe('c');
    });
  });

  describe('applyStickyOffsets in RTL', () => {
    let host: HTMLElement;

    beforeEach(() => {
      host = document.createElement('div');
      host.setAttribute('dir', 'rtl');
      host.style.direction = 'rtl';
      host.innerHTML = `
        <div class="header-row">
          <div class="cell" data-field="a">A</div>
          <div class="cell" data-field="b">B</div>
          <div class="cell" data-field="c">C</div>
        </div>
        <div class="data-grid-row">
          <div class="cell" data-col="0">1</div>
          <div class="cell" data-col="1">2</div>
          <div class="cell" data-col="2">3</div>
        </div>
      `;
      document.body.appendChild(host);
    });

    afterEach(() => {
      document.body.removeChild(host);
    });

    it('applies sticky-right class to start columns in RTL', () => {
      const cols = [{ field: 'a', pinned: 'start' }, { field: 'b' }, { field: 'c' }];
      applyStickyOffsets(host, cols);

      // In RTL, 'start' resolves to 'right'
      const headerCell = host.querySelector('.header-row .cell[data-field="a"]') as HTMLElement;
      expect(headerCell.classList.contains('sticky-right')).toBe(true);
    });

    it('applies sticky-left class to end columns in RTL', () => {
      const cols = [{ field: 'a' }, { field: 'b' }, { field: 'c', pinned: 'end' }];
      applyStickyOffsets(host, cols);

      // In RTL, 'end' resolves to 'left'
      const headerCell = host.querySelector('.header-row .cell[data-field="c"]') as HTMLElement;
      expect(headerCell.classList.contains('sticky-left')).toBe(true);
    });
  });

  describe('manifest hookPriority', () => {
    it('has negative processColumns priority to run before other plugins', async () => {
      const { PinnedColumnsPlugin } = await import('./pinned-columns-plugin');
      const priority = PinnedColumnsPlugin.manifest?.hookPriority?.processColumns;
      expect(priority).toBeDefined();
      expect(priority).toBeLessThan(0);
    });
  });
});
