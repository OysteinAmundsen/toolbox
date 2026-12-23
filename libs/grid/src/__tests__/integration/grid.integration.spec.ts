import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../lib/core/grid';
// Shell is opt-in (#370): importing the feature registers its factory so
// `features: { shell }` activates the ShellPlugin.
import '../../lib/features/shell';
// Import plugins used by integration tests
import { nextFrame, waitUpgrade } from '../../../test/helpers';
import { ColumnVirtualizationPlugin } from '../../lib/plugins/column-virtualization';
import { EditingPlugin } from '../../lib/plugins/editing';
import { GroupingColumnsPlugin } from '../../lib/plugins/grouping-columns';
import { GroupingRowsPlugin } from '../../lib/plugins/grouping-rows';
import { PinnedColumnsPlugin } from '../../lib/plugins/pinned-columns';
import { ResponsivePlugin } from '../../lib/plugins/responsive';
import { SelectionPlugin } from '../../lib/plugins/selection';

describe('tbw-grid integration: inference, sorting, editing', () => {
  let grid: any;
  beforeEach(() => {
    document.body.innerHTML = '';
    grid = document.createElement('tbw-grid');
    document.body.appendChild(grid);
  });
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('infers columns when none provided', async () => {
    grid.rows = [{ id: 1, name: 'A' }];
    await nextFrame();
    expect(grid._columns.length).toBe(2);
  });

  it('normalizes shorthand strings assigned via the columns setter (#276)', async () => {
    grid.rows = [{ id: 1, name: 'A' }];
    grid.columns = ['id:number', 'name'];
    await waitUpgrade(grid);
    expect(grid._columns.map((c: any) => ({ field: c.field, header: c.header, type: c.type }))).toEqual([
      { field: 'id', header: 'ID', type: 'number' },
      { field: 'name', header: 'Name', type: undefined },
    ]);
  });

  it('normalizes shorthand strings from the columns JSON attribute (#276)', async () => {
    grid.rows = [{ id: 1, name: 'A' }];
    grid.setAttribute('columns', JSON.stringify(['id:number', 'name']));
    await waitUpgrade(grid);
    expect(grid._columns.map((c: any) => ({ field: c.field, header: c.header, type: c.type }))).toEqual([
      { field: 'id', header: 'ID', type: 'number' },
      { field: 'name', header: 'Name', type: undefined },
    ]);
  });

  it('emits sort-change cycling states', async () => {
    grid.rows = [{ id: 2 }, { id: 1 }];
    grid.columns = [{ field: 'id', sortable: true }];
    await nextFrame();
    const header = grid.querySelector('.header-row .cell') as HTMLElement;
    const directions: number[] = [];
    grid.on('sort-change', (detail: any) => directions.push(detail.direction));
    header.click();
    header.click();
    header.click();
    expect(directions).toEqual([1, -1, 0]);
  });

  it('emits cell-click with full cell context', async () => {
    grid.rows = [
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ];
    grid.columns = [{ field: 'id' }, { field: 'name' }];
    await nextFrame();
    await nextFrame();

    const events: any[] = [];
    grid.on('cell-click', (detail: any) => events.push(detail));

    // Click on the "name" cell of the second row (row=1, col=1)
    const rows = grid.querySelectorAll('.data-grid-row');
    const secondRow = rows[1] as HTMLElement;
    const nameCell = secondRow.querySelector('.cell[data-col="1"]') as HTMLElement;
    nameCell.click();

    expect(events.length).toBe(1);
    expect(events[0].rowIndex).toBe(1);
    expect(events[0].colIndex).toBe(1);
    expect(events[0].field).toBe('name');
    expect(events[0].value).toBe('Bob');
    expect(events[0].row).toEqual({ id: 2, name: 'Bob' });
    expect(events[0].cellEl).toBe(nameCell);
    expect(events[0].originalEvent).toBeInstanceOf(MouseEvent);
  });

  it('emits row-click with full row context', async () => {
    grid.rows = [
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ];
    grid.columns = [{ field: 'id' }, { field: 'name' }];
    await nextFrame();
    await nextFrame();

    const events: any[] = [];
    grid.on('row-click', (detail: any) => events.push(detail));

    // Click on the second row
    const rows = grid.querySelectorAll('.data-grid-row');
    const secondRow = rows[1] as HTMLElement;
    const cell = secondRow.querySelector('.cell') as HTMLElement;
    cell.click();

    expect(events.length).toBe(1);
    expect(events[0].rowIndex).toBe(1);
    expect(events[0].row).toEqual({ id: 2, name: 'Bob' });
    expect(events[0].rowEl).toBe(secondRow);
    expect(events[0].originalEvent).toBeInstanceOf(MouseEvent);
  });

  it('emits cell-activate with trigger:pointer on click', async () => {
    grid.rows = [
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ];
    grid.columns = [{ field: 'id' }, { field: 'name' }];
    await nextFrame();
    await nextFrame();

    const events: any[] = [];
    grid.on('cell-activate', (detail: any) => events.push(detail));

    // Click on the "name" cell of the second row
    const rows = grid.querySelectorAll('.data-grid-row');
    const secondRow = rows[1] as HTMLElement;
    const nameCell = secondRow.querySelector('.cell[data-col="1"]') as HTMLElement;
    nameCell.click();

    expect(events.length).toBe(1);
    expect(events[0].trigger).toBe('pointer');
    expect(events[0].rowIndex).toBe(1);
    expect(events[0].colIndex).toBe(1);
    expect(events[0].field).toBe('name');
    expect(events[0].value).toBe('Bob');
    expect(events[0].row).toEqual({ id: 2, name: 'Bob' });
    expect(events[0].originalEvent).toBeInstanceOf(MouseEvent);
  });

  it('emits cell-activate with trigger:keyboard on Enter', async () => {
    grid.rows = [
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ];
    grid.columns = [{ field: 'id' }, { field: 'name' }];
    await nextFrame();
    await nextFrame();

    const events: any[] = [];
    grid.on('cell-activate', (detail: any) => events.push(detail));

    // Focus the first cell, then navigate to second row, second column
    grid._focusRow = 1;
    grid._focusCol = 1;

    // Press Enter on the focused cell
    grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(events.length).toBe(1);
    expect(events[0].trigger).toBe('keyboard');
    expect(events[0].rowIndex).toBe(1);
    expect(events[0].colIndex).toBe(1);
    expect(events[0].field).toBe('name');
    expect(events[0].value).toBe('Bob');
    expect(events[0].row).toEqual({ id: 2, name: 'Bob' });
    expect(events[0].originalEvent).toBeInstanceOf(KeyboardEvent);
  });

  it('cell-activate preventDefault blocks editing on click', async () => {
    grid.gridConfig = {
      columns: [{ field: 'id' }, { field: 'name', editable: true }],
      plugins: [new EditingPlugin({ editOn: 'click' })],
    };
    grid.rows = [{ id: 1, name: 'Alpha' }];
    await nextFrame();
    await nextFrame();

    // Block activation via preventDefault
    grid.on('cell-activate', (_detail: any, e: CustomEvent) => {
      e.preventDefault();
    });

    const row = grid.querySelector('.data-grid-row') as HTMLElement;
    const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
    nameCell.click();
    await nextFrame();
    await nextFrame();

    // Should NOT have entered edit mode
    const input = nameCell.querySelector('input');
    expect(input).toBeNull();
  });

  it('cell-activate preventDefault blocks editing on Enter key', async () => {
    grid.gridConfig = {
      columns: [{ field: 'id' }, { field: 'name', editable: true }],
      plugins: [new EditingPlugin()],
    };
    grid.rows = [{ id: 1, name: 'Alpha' }];
    await nextFrame();
    await nextFrame();

    // Block activation via preventDefault
    grid.on('cell-activate', (_detail: any, e: CustomEvent) => {
      e.preventDefault();
    });

    // Focus the editable cell
    grid._focusRow = 0;
    grid._focusCol = 1;

    // Press Enter
    grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await nextFrame();
    await nextFrame();

    // Should NOT have entered edit mode
    const row = grid.querySelector('.data-grid-row') as HTMLElement;
    const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
    const input = nameCell.querySelector('input');
    expect(input).toBeNull();
  });

  it('row editing commit & revert (Escape)', async () => {
    grid.gridConfig = {
      columns: [{ field: 'id' }, { field: 'name', editable: true }],
      plugins: [new EditingPlugin({ editOn: 'dblclick' })],
    };
    grid.rows = [{ id: 1, name: 'Alpha' }];
    await nextFrame();
    await nextFrame();
    const row = grid.querySelector('.data-grid-row') as HTMLElement;
    const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
    nameCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await nextFrame();
    await nextFrame();
    const input = nameCell.querySelector('input') as HTMLInputElement;
    expect(input).toBeTruthy();
    input.value = 'Beta';
    input.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
    await nextFrame();
    expect(grid.rows[0].name).toBe('Beta');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await nextFrame();
    expect(grid.rows[0].name).toBe('Alpha');
    expect(grid.changedRows.length).toBe(0);
  });
});

describe('tbw-grid integration: config-based row grouping', () => {
  let grid: any;
  beforeEach(() => {
    document.body.innerHTML = '';
    grid = document.createElement('tbw-grid');
    document.body.appendChild(grid);
  });
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('does not render group rows without grouping-rows plugin enabled', async () => {
    grid.columns = [
      { field: 'dept', header: 'Dept' },
      { field: 'name', header: 'Name' },
    ];
    grid.rows = [
      { dept: 'A', name: 'One' },
      { dept: 'A', name: 'Two' },
      { dept: 'B', name: 'Three' },
    ];
    await waitUpgrade(grid);
    const groupRow = grid.querySelector('.group-row');
    expect(groupRow).toBeFalsy();
    const dataRows = grid.querySelectorAll('.data-grid-row');
    expect(dataRows.length).toBeGreaterThan(0);
  });

  it('renders group rows when grouping enabled', async () => {
    grid.columns = [
      { field: 'dept', header: 'Dept' },
      { field: 'name', header: 'Name' },
    ];
    grid.rows = [
      { dept: 'A', name: 'One' },
      { dept: 'A', name: 'Two' },
      { dept: 'B', name: 'Three' },
    ];
    grid.gridConfig = {
      plugins: [new GroupingRowsPlugin({ groupOn: (r: any) => r.dept })],
    };
    await waitUpgrade(grid);
    const groupRows = grid.querySelectorAll('.group-row');
    expect(groupRows.length).toBe(2);
    // Use :not(.group-row) to select actual data rows only (group rows also have .data-grid-row for keyboard navigation)
    const dataRowsInitial = grid.querySelectorAll('.data-grid-row:not(.group-row)');
    expect(dataRowsInitial.length).toBe(0);
  });

  it('toggles group expansion state', async () => {
    grid.columns = [
      { field: 'dept', header: 'Dept' },
      { field: 'name', header: 'Name' },
    ];
    grid.rows = [
      { dept: 'A', name: 'One' },
      { dept: 'A', name: 'Two' },
      { dept: 'B', name: 'Three' },
    ];
    grid.gridConfig = {
      plugins: [new GroupingRowsPlugin({ groupOn: (r: any) => r.dept })],
    };
    await waitUpgrade(grid);
    const firstToggle = grid.querySelector('.group-row .group-toggle') as HTMLButtonElement;
    firstToggle.click();
    await nextFrame();
    // Use :not(.group-row) to select actual data rows only
    const dataRowsExpandedOnce = grid.querySelectorAll('.data-grid-row:not(.group-row)');
    expect(dataRowsExpandedOnce.length).toBe(2);
    firstToggle.click();
    await nextFrame();
    const dataRowsAfterCollapse = grid.querySelectorAll('.data-grid-row:not(.group-row)');
    expect(dataRowsAfterCollapse.length).toBe(0);
  });

  it('supports nested grouping paths', async () => {
    grid.columns = [
      { field: 'region', header: 'Region' },
      { field: 'country', header: 'Country' },
      { field: 'city', header: 'City' },
    ];
    grid.rows = [
      { region: 'EU', country: 'DE', city: 'Berlin' },
      { region: 'EU', country: 'DE', city: 'Munich' },
      { region: 'EU', country: 'FR', city: 'Paris' },
      { region: 'NA', country: 'US', city: 'Austin' },
    ];
    grid.gridConfig = {
      plugins: [new GroupingRowsPlugin({ groupOn: (r: any) => [r.region, r.country] })],
    };
    await waitUpgrade(grid);
    const topGroups = grid.querySelectorAll('.group-row');
    expect(topGroups.length).toBe(2);
    const euToggle = (Array.from(topGroups) as HTMLElement[])
      .find((g) => g.textContent?.includes('EU'))!
      .querySelector('.group-toggle') as HTMLButtonElement;
    euToggle.click();
    await nextFrame();
    const allGroupRowsAfter = grid.querySelectorAll('.group-row');
    expect(allGroupRowsAfter.length).toBe(4);
    // Use :not(.group-row) to select actual data rows only
    const dataRowsNow = grid.querySelectorAll('.data-grid-row:not(.group-row)');
    expect(dataRowsNow.length).toBe(0);
    const deGroup = (Array.from(allGroupRowsAfter) as HTMLElement[]).find((g) => g.textContent?.includes('DE'))!;
    (deGroup.querySelector('.group-toggle') as HTMLButtonElement).click();
    await nextFrame();
    const dataRowsAfterDE = grid.querySelectorAll('.data-grid-row:not(.group-row)');
    expect(dataRowsAfterDE.length).toBe(2);
  });

  it('renders per-column aggregates in group rows when fullWidth: false', async () => {
    grid.columns = [
      { field: 'month', header: 'Month' },
      { field: 'cost', header: 'Cost', type: 'number' },
      { field: 'profit', header: 'Profit', type: 'number' },
    ];
    grid.rows = [
      { month: 'Jan', cost: 10, profit: 100 },
      { month: 'Jan', cost: 15, profit: 120 },
      { month: 'Feb', cost: 20, profit: 200 },
    ];
    grid.gridConfig = {
      plugins: [
        new GroupingRowsPlugin({
          groupOn: (r: any) => r.month,
          fullWidth: false,
          aggregators: {
            cost: 'sum',
            profit: 'sum',
          },
        }),
      ],
    };
    await waitUpgrade(grid);
    const groupRows = grid.querySelectorAll('.group-row');
    expect(groupRows.length).toBe(2);
    // Check that Jan group row has per-column cells with aggregated values
    const janRow = (Array.from(groupRows) as HTMLElement[]).find((g) => g.textContent?.includes('Jan'))!;
    const cells = janRow.querySelectorAll('.group-cell');
    expect(cells.length).toBe(3); // 3 columns
    // First cell should have group label + toggle
    expect(cells[0].textContent).toContain('Jan');
    expect(cells[0].querySelector('.group-toggle')).toBeTruthy();
    // Cost cell: sum of 10 + 15 = 25
    expect(cells[1].textContent?.trim()).toBe('25');
    // Profit cell: sum of 100 + 120 = 220
    expect(cells[2].textContent?.trim()).toBe('220');
  });

  it('uses formatLabel for group row labels', async () => {
    grid.columns = [
      { field: 'date', header: 'Date' },
      { field: 'value', header: 'Value', type: 'number' },
    ];
    grid.rows = [
      { date: '2024-01-15', value: 10 },
      { date: '2024-01-20', value: 15 },
    ];
    grid.gridConfig = {
      plugins: [
        new GroupingRowsPlugin({
          groupOn: (r: any) => r.date.substring(0, 7), // Group by YYYY-MM
          formatLabel: (value: string) => {
            const [year, month] = value.split('-');
            const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
            return `${months[parseInt(month, 10) - 1]} ${year}`;
          },
        }),
      ],
    };
    await waitUpgrade(grid);
    const groupRow = grid.querySelector('.group-row');
    expect(groupRow.textContent).toContain('Jan 2024');
  });
});

describe('tbw-grid integration: column grouping / sticky', () => {
  let grid: any;
  beforeEach(async () => {
    document.body.innerHTML = '';
    grid = document.createElement('tbw-grid');
    document.body.appendChild(grid);
    grid.columns = [
      { field: 'id', header: 'ID', group: 'meta', pinned: 'left' },
      { field: 'name', header: 'Name', group: { id: 'meta', label: 'Meta Data' } },
      { field: 'status', header: 'Status' },
      { field: 'amount', header: 'Amount' },
    ];
    grid.rows = [
      { id: 1, name: 'Alpha', status: 'open', amount: 10 },
      { id: 2, name: 'Beta', status: 'open', amount: 5 },
      { id: 3, name: 'Gamma', status: 'closed', amount: 7 },
    ];
    grid.gridConfig = {
      plugins: [new GroupingColumnsPlugin(), new PinnedColumnsPlugin()],
    };
    await waitUpgrade(grid);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('renders grouped header row', () => {
    const groupHeaders = grid.querySelectorAll('.header-group-cell');
    expect(groupHeaders.length).toBeGreaterThan(0);
  });

  it('renders data rows (no group rows in header-only grouping mode)', () => {
    const groupRow = grid.querySelector('.group-row');
    expect(groupRow).toBeFalsy();
    const dataRows = grid.querySelectorAll('.data-grid-row');
    expect(dataRows.length).toBeGreaterThan(0);
  });

  it('applies sticky class to left column', () => {
    const stickyHeader = grid.querySelector('.header-row .cell.sticky-left');
    expect(stickyHeader).toBeTruthy();
  });
});

describe('tbw-grid integration: setPinPosition via context menu', () => {
  let grid: any;
  beforeEach(async () => {
    document.body.innerHTML = '';
    grid = document.createElement('tbw-grid');
    grid.style.display = 'block';
    grid.style.height = '300px';
    document.body.appendChild(grid);
    // Use gridConfig (not columns prop) — matches real-world demos
    grid.gridConfig = {
      columns: [
        { field: 'id', header: 'ID', width: 60 },
        { field: 'name', header: 'Name', width: 120 },
        { field: 'email', header: 'Email', width: 200 },
        { field: 'dept', header: 'Department', width: 120 },
      ],
      fitMode: 'fixed' as const,
      plugins: [new PinnedColumnsPlugin()],
    };
    grid.rows = [
      { id: 1, name: 'Alice', email: 'alice@test.com', dept: 'Eng' },
      { id: 2, name: 'Bob', email: 'bob@test.com', dept: 'Sales' },
    ];
    await waitUpgrade(grid);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('pins a column left via setPinPosition', async () => {
    // Verify no sticky classes initially
    expect(grid.querySelector('.header-row .cell.sticky-left')).toBeFalsy();

    // Get the PinnedColumnsPlugin and pin 'email' left
    const pinnedPlugin = grid.getPluginByName('pinnedColumns');
    expect(pinnedPlugin).toBeTruthy();
    pinnedPlugin.setPinPosition('email', 'left');

    // Wait for re-render
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    // afterRender uses queueMicrotask, so wait for that too
    await new Promise((r) => setTimeout(r, 50));

    // Check that the email header cell has sticky-left class
    const emailHeader = grid.querySelector('.header-row .cell[data-field="email"]');
    expect(emailHeader).toBeTruthy();
    expect(emailHeader.classList.contains('sticky-left')).toBe(true);
  });

  it('pins a column right via setPinPosition', async () => {
    const pinnedPlugin = grid.getPluginByName('pinnedColumns');
    pinnedPlugin.setPinPosition('dept', 'right');

    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise((r) => setTimeout(r, 50));

    const deptHeader = grid.querySelector('.header-row .cell[data-field="dept"]');
    expect(deptHeader).toBeTruthy();
    expect(deptHeader.classList.contains('sticky-right')).toBe(true);
  });

  it('unpins a previously pinned column', async () => {
    const pinnedPlugin = grid.getPluginByName('pinnedColumns');
    // Pin first
    pinnedPlugin.setPinPosition('email', 'left');
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise((r) => setTimeout(r, 50));
    expect(grid.querySelector('.header-row .cell[data-field="email"]').classList.contains('sticky-left')).toBe(true);

    // Unpin
    pinnedPlugin.setPinPosition('email', undefined);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise((r) => setTimeout(r, 50));
    expect(grid.querySelector('.header-row .cell[data-field="email"]').classList.contains('sticky-left')).toBe(false);
  });
});

describe('tbw-grid integration: setPinPosition with column groups', () => {
  let grid: any;
  beforeEach(async () => {
    document.body.innerHTML = '';
    grid = document.createElement('tbw-grid');
    grid.style.display = 'block';
    grid.style.height = '300px';
    document.body.appendChild(grid);
    // Mirror the vanilla demo: gridConfig with column groups and multiple plugins
    grid.gridConfig = {
      columns: [
        { field: 'id', header: 'ID', width: 60 },
        { field: 'name', header: 'Name', width: 120 },
        { field: 'email', header: 'Email', width: 200 },
        { field: 'dept', header: 'Department', width: 120 },
        { field: 'salary', header: 'Salary', width: 100 },
      ],
      columnGroups: [
        { id: 'personal', header: 'Personal', children: ['name', 'email'] },
        { id: 'work', header: 'Work', children: ['dept', 'salary'] },
      ],
      fitMode: 'fixed' as const,
      plugins: [new GroupingColumnsPlugin(), new PinnedColumnsPlugin()],
    };
    grid.rows = [
      { id: 1, name: 'Alice', email: 'alice@test.com', dept: 'Eng', salary: 100000 },
      { id: 2, name: 'Bob', email: 'bob@test.com', dept: 'Sales', salary: 90000 },
    ];
    await waitUpgrade(grid);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('pins a grouped column left via setPinPosition', async () => {
    // Verify no sticky classes initially
    expect(grid.querySelector('.header-row .cell.sticky-left')).toBeFalsy();

    const pinnedPlugin = grid.getPluginByName('pinnedColumns');
    pinnedPlugin.setPinPosition('email', 'left');

    // Wait for re-render + afterRender microtask
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise((r) => setTimeout(r, 50));

    // Check email column now has pinned: 'left' in the effective config
    const emailCol = grid.columns.find((c: any) => c.field === 'email');
    expect(emailCol.pinned).toBe('left');

    // Check email is pinned in DOM
    const emailHeader = grid.querySelector('.header-row .cell[data-field="email"]');
    expect(emailHeader).toBeTruthy();
    expect(emailHeader.classList.contains('sticky-left')).toBe(true);
  });

  it('fragments group headers when a member is pinned to the edge', async () => {
    const pinnedPlugin = grid.getPluginByName('pinnedColumns');
    // Pin dept (Work group) to the left edge
    // Column order becomes: [dept, id, name, email, salary]
    // Work group fragments: dept alone at left + salary alone at right
    pinnedPlugin.setPinPosition('dept', 'left');

    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise((r) => setTimeout(r, 50));

    const groupHeaders = grid.querySelectorAll('.header-group-cell');
    expect(groupHeaders.length).toBeGreaterThan(0);

    // Find all group header cells labelled "Work"
    const workHeaders = Array.from(groupHeaders).filter((h: any) => h.textContent?.trim() === 'Work');
    // Should have two fragments (dept at left edge, salary at right)
    expect(workHeaders.length).toBe(2);
  });

  it('unpinning restores column to its original group position', async () => {
    const pinnedPlugin = grid.getPluginByName('pinnedColumns');

    // Pin dept left (fragments Work group)
    pinnedPlugin.setPinPosition('dept', 'left');
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise((r) => setTimeout(r, 50));

    // Verify dept is at the left edge
    const headerCells = Array.from(grid.querySelectorAll('.header-row .cell')) as HTMLElement[];
    expect(headerCells[0].getAttribute('data-field')).toBe('dept');

    // Unpin dept
    pinnedPlugin.setPinPosition('dept', undefined);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise((r) => setTimeout(r, 50));

    // Verify dept is back next to salary (both in Work group)
    const restoredCells = Array.from(grid.querySelectorAll('.header-row .cell')) as HTMLElement[];
    const fields = restoredCells.map((c) => c.getAttribute('data-field'));
    const deptIdx = fields.indexOf('dept');
    const salaryIdx = fields.indexOf('salary');
    // dept and salary should be adjacent (both in Work group)
    expect(Math.abs(deptIdx - salaryIdx)).toBe(1);

    // Work group header should be back to non-fragmented state
    const groupHeaders = grid.querySelectorAll('.header-group-cell');
    const workHeaders = Array.from(groupHeaders).filter((h: any) => h.textContent?.trim() === 'Work');
    expect(workHeaders.length).toBe(1);
  });

  it('pins columns from different groups simultaneously', async () => {
    const pinnedPlugin = grid.getPluginByName('pinnedColumns');

    // Pin email (Personal) left and salary (Work) right
    pinnedPlugin.setPinPosition('email', 'left');
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise((r) => setTimeout(r, 50));

    pinnedPlugin.setPinPosition('salary', 'right');
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise((r) => setTimeout(r, 50));

    // Both should be pinned
    const emailHeader = grid.querySelector('.header-row .cell[data-field="email"]');
    const salaryHeader = grid.querySelector('.header-row .cell[data-field="salary"]');
    expect(emailHeader.classList.contains('sticky-left')).toBe(true);
    expect(salaryHeader.classList.contains('sticky-right')).toBe(true);

    // Group headers should still render
    const groupHeaders = grid.querySelectorAll('.header-group-cell');
    expect(groupHeaders.length).toBeGreaterThan(0);
  });
});

describe('tbw-grid integration: setPinPosition with ColumnVirtualizationPlugin', () => {
  let grid: any;
  beforeEach(async () => {
    document.body.innerHTML = '';
    grid = document.createElement('tbw-grid');
    grid.style.display = 'block';
    grid.style.height = '300px';
    document.body.appendChild(grid);
    // Mirror real-world demo: gridConfig with ColumnVirtualizationPlugin + PinnedColumnsPlugin
    grid.gridConfig = {
      columns: [
        { field: 'id', header: 'ID', width: 60 },
        { field: 'name', header: 'Name', width: 120 },
        { field: 'email', header: 'Email', width: 200 },
        { field: 'dept', header: 'Department', width: 120 },
      ],
      fitMode: 'fixed' as const,
      plugins: [new PinnedColumnsPlugin(), new ColumnVirtualizationPlugin()],
    };
    grid.rows = [
      { id: 1, name: 'Alice', email: 'alice@test.com', dept: 'Eng' },
      { id: 2, name: 'Bob', email: 'bob@test.com', dept: 'Sales' },
    ];
    await waitUpgrade(grid);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('does not lose pinned property when ColumnVirtualizationPlugin is loaded', async () => {
    expect(grid.querySelector('.header-row .cell.sticky-left')).toBeFalsy();

    const pinnedPlugin = grid.getPluginByName('pinnedColumns');
    pinnedPlugin.setPinPosition('email', 'left');

    // Wait for re-render + afterRender microtask
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise((r) => setTimeout(r, 50));

    // Check email column retains pinned: 'left' in effective config
    const emailCol = grid.columns.find((c: any) => c.field === 'email');
    expect(emailCol.pinned).toBe('left');

    // Check email is pinned in DOM
    const emailHeader = grid.querySelector('.header-row .cell[data-field="email"]');
    expect(emailHeader).toBeTruthy();
    expect(emailHeader.classList.contains('sticky-left')).toBe(true);
  });
});

describe('tbw-grid integration: pinned columns with hidden columns (#512)', () => {
  let grid: any;
  beforeEach(() => {
    document.body.innerHTML = '';
    grid = document.createElement('tbw-grid');
    grid.style.display = 'block';
    grid.style.height = '300px';
    document.body.appendChild(grid);
  });
  afterEach(() => {
    document.body.innerHTML = '';
  });

  async function render(columns: any[], extra: Record<string, unknown> = {}) {
    grid.gridConfig = { columns, fitMode: 'fixed' as const, plugins: [new PinnedColumnsPlugin()], ...extra };
    grid.rows = [{ a: 1, b: 2, c: 3, d: 4, e: 5 }];
    await waitUpgrade(grid);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise((r) => setTimeout(r, 50));
  }

  const headerOrder = () =>
    Array.from(grid.querySelectorAll('.header-row [role="columnheader"]')).map((el: any) =>
      el.getAttribute('data-field'),
    );

  it.each([
    [
      'right-pinned before a hidden column',
      [{ field: 'a' }, { field: 'b', pinned: 'right' }, { field: 'c', hidden: true }, { field: 'd' }],
      ['a', 'd', 'b'],
    ],
    [
      'leading hidden column',
      [{ field: 'c', hidden: true }, { field: 'a' }, { field: 'b', pinned: 'right' }, { field: 'd' }],
      ['a', 'd', 'b'],
    ],
    [
      'logical end pin',
      [{ field: 'a' }, { field: 'b', pinned: 'end' }, { field: 'c', hidden: true }, { field: 'd' }],
      ['a', 'd', 'b'],
    ],
    [
      'left-pinned last column',
      [{ field: 'a' }, { field: 'b' }, { field: 'c', hidden: true }, { field: 'd', pinned: 'left' }],
      ['d', 'a', 'b'],
    ],
  ])('moves pinned columns to the edge with a %s', async (_label, columns, expected) => {
    await render(columns);
    expect(grid._visibleColumns.map((c: any) => c.field)).toEqual(expected);
    expect(headerOrder()).toEqual(expected);
  });

  it('keeps a hidden column where it would appear once shown', async () => {
    await render([
      { field: 'a' },
      { field: 'b', pinned: 'right' },
      { field: 'c', hidden: true },
      { field: 'd' },
      { field: 'e' },
    ]);
    // `b` is the column the plugin moved; `c` stays anchored to its unmoved neighbours.
    expect(grid.getColumnOrder()).toEqual(['a', 'c', 'd', 'e', 'b']);

    grid.toggleColumnVisibility('c');
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    expect(headerOrder()).toEqual(['a', 'c', 'd', 'e', 'b']);
  });

  it.each([
    [
      'right',
      [{ field: 'a' }, { field: 'b', pinned: 'right' }, { field: 'c', hidden: true }, { field: 'd' }],
      ['a', 'c', 'd', 'b'],
    ],
    [
      'left',
      [{ field: 'a' }, { field: 'b' }, { field: 'c', hidden: true }, { field: 'd', pinned: 'left' }],
      ['d', 'a', 'b', 'c'],
    ],
  ])('reveals a hidden column next to its source neighbours (%s pin, 4 columns)', async (_label, columns, expected) => {
    await render(columns);
    expect(grid.getColumnOrder()).toEqual(expected);

    grid.toggleColumnVisibility('c');
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    expect(headerOrder()).toEqual(expected);
  });

  it('makes the group header above a right-pinned column sticky while a column is hidden', async () => {
    grid.gridConfig = {
      columns: [
        { field: 'a', pinned: 'left' },
        { field: 'b' },
        { field: 'c', hidden: true },
        { field: 'd', pinned: 'right' },
      ],
      columnGroups: [{ id: 'g', header: 'G', children: ['b', 'c'] }],
      fitMode: 'fixed' as const,
      plugins: [new GroupingColumnsPlugin(), new PinnedColumnsPlugin()],
    };
    grid.rows = [{ a: 1, b: 2, c: 3, d: 4 }];
    await waitUpgrade(grid);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise((r) => setTimeout(r, 50));

    const groupCells = Array.from(grid.querySelectorAll('.header-group-row .header-group-cell')) as HTMLElement[];
    const first = groupCells[0];
    const last = groupCells[groupCells.length - 1];
    expect(first.classList.contains('sticky-left')).toBe(true);
    expect(last.classList.contains('implicit-group')).toBe(true);
    expect(last.classList.contains('sticky-right')).toBe(true);
    expect(last.style.position).toBe('sticky');
  });
});

describe('tbw-grid integration: aria row/col indices', () => {
  it('applies correct aria-rowindex / aria-colindex values', async () => {
    const grid = document.createElement('tbw-grid') as any;
    grid.style.display = 'block';
    grid.style.height = '260px';
    grid.rows = [
      { id: 1, name: 'Alpha', score: 10 },
      { id: 2, name: 'Bravo', score: 20 },
      { id: 3, name: 'Charlie', score: 30 },
    ];
    grid.columns = [
      { field: 'id', header: 'ID', sortable: true },
      { field: 'name', header: 'Name' },
      { field: 'score', header: 'Score', type: 'number' },
    ];
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    const shadow = grid;
    const headerRow = shadow.querySelector('.header-row') as HTMLElement;
    expect(headerRow.getAttribute('aria-rowindex')).toBe('1');
    const headerCells = Array.from(headerRow.querySelectorAll('.cell')) as HTMLElement[];
    headerCells.forEach((c, i) => expect(c.getAttribute('aria-colindex')).toBe(String(i + 1)));
    const dataRows = Array.from(shadow.querySelectorAll('.rows .data-grid-row')) as HTMLElement[];
    dataRows.forEach((r, i) => {
      expect(r.getAttribute('aria-rowindex')).toBe(String(i + 2));
      const cells = Array.from(r.querySelectorAll('.cell[data-col]')) as HTMLElement[];
      cells.forEach((c, ci) => expect(c.getAttribute('aria-colindex')).toBe(String(ci + 1)));
    });
    // aria-rowcount/colcount are on inner .rows-body (role=grid), not host element.
    // aria-rowcount includes the header row (#586).
    const innerGrid = shadow.querySelector('.rows-body');
    expect(innerGrid?.getAttribute('aria-rowcount')).toBe(String(grid.rows.length + 1));
    expect(innerGrid?.getAttribute('aria-colcount')).toBe(String(grid.columns.length));
  });
});

describe('tbw-grid integration: public API & events', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('registers the tbw-grid custom element', async () => {
    await import('../../index');
    expect(customElements.get('tbw-grid')).toBeTruthy();
  });

  it('dispatches and listens for a public event (cell-commit)', async () => {
    const grid = document.createElement('tbw-grid') as any;
    grid.gridConfig = {
      columns: [{ field: 'id' }, { field: 'name', editable: true }],
      plugins: [new EditingPlugin({ editOn: 'dblclick' })],
    };
    grid.rows = [{ id: 1, name: 'Alpha' }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    const commits: any[] = [];
    grid.on('cell-commit', (detail: any) => commits.push(detail));
    const row = grid.querySelector('.data-grid-row') as HTMLElement;
    const nameCell = row.querySelector('.cell[data-col="1"]') as HTMLElement;
    nameCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await nextFrame();
    await nextFrame();
    const input = nameCell.querySelector('input') as HTMLInputElement;
    expect(input).toBeTruthy();
    input.value = 'Beta';
    input.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
    await nextFrame();
    expect(commits.length).toBe(1);
    expect(commits[0]).toMatchObject({ field: 'name', value: 'Beta' });
  });
});

describe('tbw-grid integration: template sandbox rendering', () => {
  async function setupGrid(tpl: string, rows: any[] = [{ v: 1 }, { v: 2 }]) {
    const grid = document.createElement('tbw-grid') as any;
    grid.style.display = 'block';
    grid.style.height = '240px';
    grid.innerHTML = `
      <tbw-grid-column field="v" header="V">
        <tbw-grid-column-view>${tpl}</tbw-grid-column-view>
      </tbw-grid-column>
    `;
    grid.rows = rows;
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    return grid;
  }

  const blocked = [
    '{{ window.location }}',
    '{{ constructor }}',
    '{{ value.constructor }}',
    '{{ Function("return 1")() }}',
    '{{ (row.__proto__) }}',
    '{{ process.env }}',
    '{{ import("fs") }}',
    '{{ a.b.c.d }}',
    '{{ veryLongExpressionAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA }}',
    // Additional security-focused blocked expressions
    '{{ document.cookie }}',
    '{{ location.href }}',
    '{{ localStorage.getItem("x") }}',
    '{{ sessionStorage }}',
    '{{ fetch("evil.com") }}',
    '{{ XMLHttpRequest }}',
    '{{ this.shadowRoot }}',
    '{{ eval("1") }}',
    '{{ globalThis }}',
  ];
  blocked.forEach((tpl) => {
    it(`blocks expression: ${tpl}`, async () => {
      const grid = await setupGrid(`<span>${tpl}</span>`);
      const shadow = grid;
      const texts = Array.from(shadow.querySelectorAll('.rows .data-grid-row .cell')).map(
        (el) => (el as HTMLElement).textContent || '',
      );
      texts.forEach((t) => expect(t.trim().length === 0).toBe(true));
    });
  });

  it('allows simple arithmetic & row reference', async () => {
    const grid = await setupGrid('<span>{{ value + 2 }}</span>', [{ v: 3 }]);
    const cell = grid.querySelector('.rows .data-grid-row .cell') as HTMLElement;
    expect(cell.textContent?.trim()).toBe('5');
  });

  it('allows row.field direct access', async () => {
    const grid = await setupGrid('<span>{{ row.v }}</span>', [{ v: 42 }]);
    const cell = grid.querySelector('.rows .data-grid-row .cell') as HTMLElement;
    expect(cell.textContent?.trim()).toBe('42');
  });
});

// Note: tiny dataset virtualization bypass test is in tiny-dataset.spec.ts

describe('tbw-grid integration: inline plugin registration', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('should register and enable plugin when passed directly in plugins config', async () => {
    const grid = document.createElement('tbw-grid') as any;
    grid.gridConfig = {
      columns: [
        { field: 'id', header: 'ID' },
        { field: 'name', header: 'Name' },
        { field: 'category', header: 'Category' },
      ],
      plugins: [
        // Direct plugin instance = register + enable with defaults
        new GroupingRowsPlugin(),
      ],
    };
    grid.rows = [
      { id: 1, name: 'Alice', category: 'A' },
      { id: 2, name: 'Bob', category: 'A' },
    ];
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    await nextFrame();

    // Verify grid initialized correctly
    const shadow = grid;
    const dataRows = shadow.querySelectorAll('.data-grid-row');
    expect(dataRows.length).toBe(2);
  });

  it('should register and enable plugin with config via use property', async () => {
    const grid = document.createElement('tbw-grid') as any;
    grid.gridConfig = {
      columns: [
        { field: 'id', header: 'ID' },
        { field: 'name', header: 'Name' },
        { field: 'dept', header: 'Dept' },
      ],
      plugins: [
        // Plugin instance with custom config
        new GroupingRowsPlugin({ groupOn: (r: any) => r.dept }),
      ],
    };
    grid.rows = [
      { id: 1, name: 'Alice', dept: 'A' },
      { id: 2, name: 'Bob', dept: 'A' },
      { id: 3, name: 'Carol', dept: 'B' },
    ];
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    await nextFrame();

    // Verify grouping is active (group rows should be rendered)
    const shadow = grid;
    const groupRows = shadow.querySelectorAll('.group-row');
    expect(groupRows.length).toBeGreaterThan(0);
  });
});

describe('tbw-grid integration: shell header & tool panels', () => {
  let grid: any;

  afterEach(() => {
    document.body.innerHTML = '';
  });

  type PanelStub = { id: string; order?: number; render?: (container: HTMLElement) => void };

  async function mountWithPanels(shell: boolean | Record<string, unknown>, panels: PanelStub[] = [{ id: 'columns' }]) {
    grid = document.createElement('tbw-grid');
    grid.gridConfig = { features: { shell } };
    grid.rows = [{ id: 1 }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    const plugin = grid.getPluginByName('shell');
    for (const { id, order, render } of panels) {
      plugin.registerToolPanel({ id, title: id, icon: '☰', order, render: render ?? (() => undefined) });
    }
    await nextFrame();
    return plugin;
  }

  const settingsAndFilters: PanelStub[] = [
    { id: 'settings', order: 1 },
    { id: 'filters', order: 2 },
  ];

  async function clickPanelToggle() {
    const toggleBtn = grid.querySelector('[data-panel-toggle]') as HTMLButtonElement;
    expect(toggleBtn).not.toBeNull();
    toggleBtn.click();
    await nextFrame();
  }

  async function openAndExpectSection(shell: any, id: string) {
    shell.openToolPanel(id);
    await nextFrame();
    expect(shell.isToolPanelOpen).toBe(true);
    expect(shell.expandedToolPanelSections).toEqual([id]);
  }

  it('renders shell header when title is configured', async () => {
    grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      features: { shell: { header: { title: 'My Grid' } } },
    };
    grid.rows = [{ id: 1 }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    const shadow = grid;
    expect(shadow.querySelector('.tbw-shell-header')).not.toBeNull();
    expect(shadow.querySelector('.tbw-shell-title')?.textContent).toBe('My Grid');
  });

  it('renders shell when light-dom toolbar buttons container is provided', async () => {
    let clicked = false;
    grid = document.createElement('tbw-grid');

    // Create toolbar buttons container via light-DOM
    const toolButtons = document.createElement('tbw-grid-tool-buttons');
    const refreshBtn = document.createElement('button');
    refreshBtn.className = 'tbw-toolbar-btn';
    refreshBtn.setAttribute('data-btn', 'refresh');
    refreshBtn.title = 'Refresh';
    refreshBtn.textContent = '↻';
    refreshBtn.onclick = () => {
      clicked = true;
    };
    toolButtons.appendChild(refreshBtn);
    grid.appendChild(toolButtons);

    grid.gridConfig = { features: { shell: true } };
    grid.rows = [{ id: 1 }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    // Light DOM toolbar content is now unified - rendered into a slot
    // The content is registered as a single entry with id 'light-dom-toolbar-content'
    const slot = grid.querySelector('[data-toolbar-content="light-dom-toolbar-content"]');
    expect(slot).not.toBeNull();

    // Verify the button was moved from the container to the slot
    expect(slot?.contains(refreshBtn)).toBe(true);
    expect(toolButtons.contains(refreshBtn)).toBe(false);

    // Click the button (should work since it's now in the slot)
    refreshBtn.click();
    expect(clicked).toBe(true);
  });

  it('preserves toolbar buttons across gridConfig re-applies', async () => {
    let clickCount = 0;
    grid = document.createElement('tbw-grid');

    // Create toolbar buttons container via light-DOM
    const toolButtons = document.createElement('tbw-grid-tool-buttons');
    const exportBtn = document.createElement('button');
    exportBtn.className = 'tbw-toolbar-btn';
    exportBtn.setAttribute('data-btn', 'export');
    exportBtn.textContent = 'Export';
    exportBtn.onclick = () => {
      clickCount++;
    };
    toolButtons.appendChild(exportBtn);
    grid.appendChild(toolButtons);

    grid.gridConfig = { columns: [{ field: 'id' }], features: { shell: true } };
    grid.rows = [{ id: 1 }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    // Verify button is in the slot
    let slot = grid.querySelector('[data-toolbar-content="light-dom-toolbar-content"]');
    expect(slot?.contains(exportBtn)).toBe(true);
    expect(exportBtn.isConnected).toBe(true);

    // Click should work
    exportBtn.click();
    expect(clickCount).toBe(1);

    // Re-apply gridConfig (triggers re-render in some cases)
    grid.gridConfig = { columns: [{ field: 'id' }, { field: 'name' }], features: { shell: true } };
    await nextFrame();

    // Button should still be connected and in a slot
    slot = grid.querySelector('[data-toolbar-content="light-dom-toolbar-content"]');
    expect(slot).not.toBeNull();
    expect(exportBtn.isConnected).toBe(true);
    expect(slot?.contains(exportBtn)).toBe(true);

    // Click should still work
    exportBtn.click();
    expect(clickCount).toBe(2);
  });

  it('opens and closes tool panels via API', async () => {
    const shell = await mountWithPanels(true, [
      {
        id: 'test-panel',
        render: (container) => {
          container.innerHTML = '<span class="test-content">Hello</span>';
        },
      },
    ]);

    // Panel should be registered but closed
    expect(shell.isToolPanelOpen).toBe(false);

    // Open panel - first section is auto-expanded
    shell.openToolPanel();
    await nextFrame();
    expect(shell.isToolPanelOpen).toBe(true);
    // First (and only) panel should be auto-expanded
    expect(shell.expandedToolPanelSections).toContain('test-panel');

    const shadow = grid;
    const panel = shadow.querySelector('.tbw-tool-panel');
    expect(panel?.classList.contains('open')).toBe(true);
    expect(shadow.querySelector('.test-content')?.textContent).toBe('Hello');

    // Close panel
    shell.closeToolPanel();
    await nextFrame();
    expect(shell.isToolPanelOpen).toBe(false);
  });

  it('renders the tool panel as a popover in dropdown mode and anchors to the toggle', async () => {
    const shell = await mountWithPanels({ toolPanel: { mode: 'dropdown' } });

    const body = grid.querySelector('.tbw-shell-body');
    const panel = grid.querySelector('.tbw-tool-panel') as HTMLElement;
    expect(body?.getAttribute('data-mode')).toBe('dropdown');
    expect(panel?.getAttribute('popover')).toBe('manual');

    shell.openToolPanel();
    await nextFrame();
    expect(shell.isToolPanelOpen).toBe(true);
    // Anchored to the built-in toggle (drop below) when no explicit anchor given.
    expect(panel?.dataset.anchor).toBe('below');
    // `.open` is the CSS fallback that renders the popover when the Popover API
    // is unavailable (no `:popover-open`); it MUST be toggled in dropdown mode.
    expect(panel?.classList.contains('open')).toBe(true);

    shell.closeToolPanel();
    await nextFrame();
    expect(shell.isToolPanelOpen).toBe(false);
    expect(panel?.dataset.anchor).toBeUndefined();
    expect(panel?.classList.contains('open')).toBe(false);
  });

  it('updates the shell body data-mode when only toolPanel.mode changes (no panel-count/position change)', async () => {
    // Regression: a mode-only change (overlay → push → dropdown) on an already
    // rendered shell with an unchanged panel set went through the in-place
    // header update, which never rewrites `data-mode` on `.tbw-shell-body`. The
    // config (effectiveConfig.shell.toolPanel.mode) updated but the DOM did not,
    // so push/dropdown silently rendered as overlay.
    await mountWithPanels({ toolPanel: { mode: 'overlay' } });

    const mode = () => grid.querySelector('.tbw-shell-body')?.getAttribute('data-mode');
    expect(mode()).toBe('overlay');

    // Mode-only change to push — a NEW gridConfig object, same single panel.
    grid.gridConfig = { features: { shell: { toolPanel: { mode: 'push' } } } };
    await nextFrame();
    expect(grid.effectiveConfig?.shell?.toolPanel?.mode).toBe('push');
    expect(mode()).toBe('push');

    // And to dropdown.
    grid.gridConfig = { features: { shell: { toolPanel: { mode: 'dropdown' } } } };
    await nextFrame();
    expect(mode()).toBe('dropdown');
    expect(grid.querySelector('.tbw-tool-panel')?.getAttribute('popover')).toBe('manual');
  });

  it('applies toolPanel.width to --tbw-tool-panel-width and follows config changes (#575)', async () => {
    await mountWithPanels({ toolPanel: { width: 400 } });

    const cssVar = () => grid.style.getPropertyValue('--tbw-tool-panel-width');
    expect(cssVar()).toBe('400px');

    // Width-only change (non-structural) must still reach the DOM.
    grid.gridConfig = { features: { shell: { toolPanel: { width: 320 } } } };
    await nextFrame();
    expect(cssVar()).toBe('320px');

    grid.gridConfig = { features: { shell: { toolPanel: {} } } };
    await nextFrame();
    expect(cssVar()).toBe('');
  });

  it('omits the in-panel close button in dropdown mode (light-dismisses instead)', async () => {
    // Header hidden (would normally render a ✕) AND dropdown mode → no ✕ button.
    await mountWithPanels({ header: { visible: false }, toolPanel: { mode: 'dropdown' } });

    expect(grid.querySelector('[data-panel-close]')).toBeNull();
  });

  it('inlines the close button onto the single accordion header when the header bar is hidden (overlay)', async () => {
    await mountWithPanels({ header: { visible: false }, toolPanel: { mode: 'overlay' } });

    const closeBtn = grid.querySelector('[data-panel-close]') as HTMLButtonElement | null;
    expect(closeBtn).not.toBeNull();
    // Single panel → inlined onto the accordion header row, no dedicated header row.
    expect(closeBtn!.classList.contains('tbw-tool-panel-close--inline')).toBe(true);
    expect(closeBtn!.closest('.tbw-accordion-header-row')).not.toBeNull();
    expect(grid.querySelector('.tbw-tool-panel-header')).toBeNull();
  });

  it('anchors the dropdown to an explicit anchor element when provided', async () => {
    const shell = await mountWithPanels({ toolPanel: { mode: 'dropdown' } });

    const customAnchor = document.createElement('button');
    document.body.appendChild(customAnchor);

    shell.openToolPanel('columns', { anchor: customAnchor });
    await nextFrame();

    expect(shell.isToolPanelOpen).toBe(true);
    const panel = grid.querySelector('.tbw-tool-panel') as HTMLElement;
    expect(panel?.dataset.anchor).toBe('below');

    customAnchor.remove();
  });

  it('toggles tool panels', async () => {
    const shell = await mountWithPanels(true);

    // Toggle on
    shell.toggleToolPanel();
    expect(shell.isToolPanelOpen).toBe(true);

    // Toggle off
    shell.toggleToolPanel();
    expect(shell.isToolPanelOpen).toBe(false);
  });

  it('clicks panel toggle button to open panel', async () => {
    const shell = await mountWithPanels(true);

    await clickPanelToggle();
    expect(shell.isToolPanelOpen).toBe(true);
  });

  it('closes panel by toggling toolbar button again', async () => {
    const shell = await mountWithPanels(true);

    // Open panel
    shell.openToolPanel();
    await nextFrame();
    expect(shell.isToolPanelOpen).toBe(true);

    // Toggle via toolbar button to close
    await clickPanelToggle();
    expect(shell.isToolPanelOpen).toBe(false);
  });

  it('opens tool panel with explicit panelId expanding the requested section', async () => {
    const shell = await mountWithPanels(true, settingsAndFilters);

    // Open with explicit panelId — should expand 'filters' even though 'settings' is order:1
    await openAndExpectSection(shell, 'filters');
  });

  it('switches expanded section when openToolPanel is called with a different panelId while open', async () => {
    const shell = await mountWithPanels(true, settingsAndFilters);

    await openAndExpectSection(shell, 'settings');
    await openAndExpectSection(shell, 'filters');
  });

  it('falls back to default behavior when openToolPanel is called with an unknown panelId', async () => {
    const shell = await mountWithPanels(true, [{ id: 'settings', order: 1 }]);

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    shell.openToolPanel('does-not-exist');
    await nextFrame();
    expect(shell.isToolPanelOpen).toBe(true);
    expect(shell.expandedToolPanelSections).toEqual(['settings']);
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it('renders header content from plugin', async () => {
    grid = document.createElement('tbw-grid');
    grid.rows = [{ id: 1 }];
    grid.gridConfig = { features: { shell: true } };
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    const shell = grid.getPluginByName('shell');
    shell.registerHeaderContent({
      id: 'status',
      order: 10,
      render: (container: HTMLElement) => {
        container.innerHTML = '<span class="status-text">Ready</span>';
      },
    });
    await nextFrame();

    const shadow = grid;
    expect(shadow.querySelector('.tbw-shell-header')).not.toBeNull();
    expect(shadow.querySelector('.status-text')?.textContent).toBe('Ready');
  });

  it('renders header content registered after grid is already in DOM', async () => {
    // Reproduce the Astro demo pattern: grid already upgraded, THEN set config + register content
    grid = document.createElement('tbw-grid');
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    // Now set config (activating the shell feature) and register header content
    // (like ShellBasicDemo.rebuild)
    grid.gridConfig = {
      features: { shell: { header: { title: 'Test' } } },
      columns: [{ field: 'id' }],
    };
    grid.rows = [{ id: 1 }];
    await nextFrame();

    const shell = grid.getPluginByName('shell');
    shell.registerHeaderContent({
      id: 'row-count',
      order: 10,
      render: (container: HTMLElement) => {
        const span = document.createElement('span');
        span.className = 'row-count-text';
        span.textContent = 'Row count badge';
        container.appendChild(span);
        return () => span.remove();
      },
    });
    await nextFrame();

    expect(grid.querySelector('.tbw-shell-header')).not.toBeNull();
    expect(grid.querySelector('.tbw-shell-content')).not.toBeNull();
    expect(grid.querySelector('.row-count-text')?.textContent).toBe('Row count badge');

    // Now simulate a rebuild: set gridConfig again (triggers re-render)
    grid.gridConfig = {
      features: { shell: { header: { title: 'Updated' } } },
      columns: [{ field: 'id' }],
    };
    grid.rows = [{ id: 1 }, { id: 2 }];
    await nextFrame();

    // Header content should still be visible after gridConfig change
    expect(grid.querySelector('.tbw-shell-header')).not.toBeNull();
    expect(grid.querySelector('.row-count-text')?.textContent).toBe('Row count badge');
  });

  it('registers and unregisters toolbar content dynamically via render function', async () => {
    grid = document.createElement('tbw-grid');
    grid.gridConfig = { features: { shell: { header: { title: 'Test' } } } };
    grid.rows = [{ id: 1 }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    const shell = grid.getPluginByName('shell');

    // Create a button element
    const customBtn = document.createElement('button');
    customBtn.className = 'tbw-toolbar-btn';
    customBtn.id = 'custom-dynamic';
    customBtn.textContent = '★';

    // Register content with render function (auto-refreshes the shell header)
    shell.registerToolbarContent({
      id: 'dynamic',
      render: (container: HTMLElement) => {
        container.appendChild(customBtn);
      },
    });
    await nextFrame();

    const shadow = grid;
    let slot = shadow.querySelector('[data-toolbar-content="dynamic"]');
    expect(slot).not.toBeNull();

    // Unregister content
    shell.unregisterToolbarContent('dynamic');
    await nextFrame();

    slot = shadow.querySelector('[data-toolbar-content="dynamic"]');
    expect(slot).toBeNull();
  });

  it('does not render shell when nothing configured', async () => {
    grid = document.createElement('tbw-grid');
    grid.rows = [{ id: 1 }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    const shadow = grid;
    expect(shadow.querySelector('.tbw-shell-header')).toBeNull();
    expect(shadow.querySelector('.tbw-grid-root.has-shell')).toBeNull();
  });

  it('expands the configured default section but does not open the sidebar', async () => {
    grid = document.createElement('tbw-grid');
    // initialState: 'closed' opts into the v3 behavior (#259) where
    // defaultOpen only pre-selects the section without opening the sidebar.
    grid.gridConfig = {
      features: { shell: { toolPanel: { defaultOpen: 'columns', initialState: 'closed' } } },
    };
    grid.rows = [{ id: 1 }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    const shell = grid.getPluginByName('shell');
    shell.registerToolPanel({
      id: 'columns',
      title: 'Columns',
      icon: '☰',
      render: () => {
        /* noop */
      },
    });
    shell.registerToolPanel({
      id: 'filters',
      title: 'Filters',
      icon: '🔍',
      order: 0, // would otherwise be picked as the first section
      render: () => {
        /* noop */
      },
    });
    await nextFrame();

    expect(shell.isToolPanelOpen).toBe(false);
    expect(shell.expandedToolPanelSections).toContain('columns');
  });

  // TOOLPANEL-OPEN-259: `defaultOpen` alone implies the sidebar opens on load
  // when `initialState` is not set. See issue #259.
  it('defaultOpen alone opens the sidebar when initialState is unset (#259)', async () => {
    grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      features: { shell: { toolPanel: { defaultOpen: 'columns' } } },
    };
    grid.rows = [{ id: 1 }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    const shell = grid.getPluginByName('shell');
    shell.registerToolPanel({
      id: 'columns',
      title: 'Columns',
      icon: '☰',
      render: () => {
        /* noop */
      },
    });
    await nextFrame();

    expect(shell.isToolPanelOpen).toBe(true);
    expect(shell.expandedToolPanelSections).toContain('columns');
  });

  it('opens the sidebar on load when shell.toolPanel.initialState === "open"', async () => {
    grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      features: { shell: { toolPanel: { initialState: 'open' } } },
    };
    grid.rows = [{ id: 1 }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    const shell = grid.getPluginByName('shell');
    shell.registerToolPanel({
      id: 'columns',
      title: 'Columns',
      icon: '☰',
      render: () => {
        /* noop */
      },
    });
    await nextFrame();

    expect(shell.isToolPanelOpen).toBe(true);
    expect(shell.expandedToolPanelSections).toContain('columns');
  });

  it('opens the sidebar and expands defaultOpen when initialState === "open"', async () => {
    grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      features: { shell: { toolPanel: { initialState: 'open', defaultOpen: 'columns' } } },
    };
    grid.rows = [{ id: 1 }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    const shell = grid.getPluginByName('shell');
    shell.registerToolPanel({
      id: 'columns',
      title: 'Columns',
      icon: '☰',
      render: () => {
        /* noop */
      },
    });
    shell.registerToolPanel({
      id: 'filters',
      title: 'Filters',
      icon: '🔍',
      order: 0,
      render: () => {
        /* noop */
      },
    });
    await nextFrame();

    expect(shell.isToolPanelOpen).toBe(true);
    // defaultOpen wins over the order-based first panel.
    expect(shell.expandedToolPanelSections).toContain('columns');
    expect(shell.expandedToolPanelSections).not.toContain('filters');
  });

  it('locks the sidebar open and suppresses the built-in toggle button', async () => {
    grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      features: { shell: { toolPanel: { locked: true } } },
    };
    grid.rows = [{ id: 1 }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    const shell = grid.getPluginByName('shell');
    shell.registerToolPanel({
      id: 'columns',
      title: 'Columns',
      icon: '☰',
      render: () => {
        /* noop */
      },
    });
    await nextFrame();

    // Locked implies the sidebar is open on load.
    expect(shell.isToolPanelOpen).toBe(true);
    // The built-in toggle button is suppressed (consumer can't close it).
    expect(grid.querySelector('[data-panel-toggle]')).toBeNull();

    // closeToolPanel() is a no-op while locked.
    shell.closeToolPanel();
    expect(shell.isToolPanelOpen).toBe(true);

    // toggleToolPanel() is also a no-op (it routes through closeToolPanel).
    shell.toggleToolPanel();
    expect(shell.isToolPanelOpen).toBe(true);
  });

  it('re-renders tool panel when position changes from right to left', async () => {
    grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      features: { shell: { header: { title: 'Test' }, toolPanel: { position: 'right' } } },
    };
    grid.rows = [{ id: 1 }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    const shell = grid.getPluginByName('shell');
    shell.registerToolPanel({
      id: 'test-panel',
      title: 'Test',
      icon: '⚙',
      render: () => {
        /* noop */
      },
    });
    await nextFrame();

    // Panel should be on the right (default: panel after grid content in DOM)
    let panel = grid.querySelector('.tbw-tool-panel');
    expect(panel).not.toBeNull();
    expect(panel.dataset.position).toBe('right');

    // Change position to left
    grid.gridConfig = {
      features: { shell: { header: { title: 'Test' }, toolPanel: { position: 'left' } } },
    };
    await nextFrame();
    await nextFrame();

    // Panel should now be on the left
    panel = grid.querySelector('.tbw-tool-panel');
    expect(panel).not.toBeNull();
    expect(panel.dataset.position).toBe('left');

    // Verify DOM order: panel should come before grid content
    const shellBody = grid.querySelector('.tbw-shell-body');
    const children = Array.from(shellBody.children) as HTMLElement[];
    const panelIndex = children.findIndex((el: HTMLElement) => el.classList.contains('tbw-tool-panel'));
    const contentIndex = children.findIndex((el: HTMLElement) => el.classList.contains('tbw-grid-content'));
    expect(panelIndex).toBeLessThan(contentIndex);
  });

  it('unmounts the outgoing header before a shell layout change rebuilds the grid DOM (#813)', async () => {
    grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      columns: [{ field: 'id' }],
      features: { shell: { header: { title: 'Test' }, toolPanel: { position: 'right' } } },
    };
    grid.rows = [{ id: 1 }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);
    grid.getPluginByName('shell').registerToolPanel({ id: 'p', title: 'P', icon: '⚙', render: () => undefined });
    await nextFrame();

    const oldHeader = grid.querySelector('.header') as HTMLElement;
    const unmount = vi.fn((_el: HTMLElement) => undefined);
    grid.__frameworkAdapter = { unmount, releaseCell: vi.fn() };

    grid.gridConfig = {
      columns: [{ field: 'id' }],
      features: { shell: { header: { title: 'Test' }, toolPanel: { position: 'left' } } },
    };
    await nextFrame();
    await nextFrame();

    expect(grid.querySelector('.header')).not.toBe(oldHeader);
    expect(unmount).toHaveBeenCalledWith(oldHeader);
  });

  it('preserves open panel content when position changes', async () => {
    grid = document.createElement('tbw-grid');
    grid.gridConfig = {
      features: { shell: { header: { title: 'Test' }, toolPanel: { position: 'right' } } },
    };
    grid.rows = [{ id: 1 }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    const shell = grid.getPluginByName('shell');
    shell.registerToolPanel({
      id: 'test-panel',
      title: 'Test',
      icon: '⚙',
      render: (container: HTMLElement) => {
        container.innerHTML = '<span class="panel-content">Panel Content</span>';
        return () => {
          container.innerHTML = '';
        };
      },
    });
    await nextFrame();

    // Open the panel
    shell.openToolPanel();
    await nextFrame();
    expect(shell.isToolPanelOpen).toBe(true);
    expect(grid.querySelector('.panel-content')).not.toBeNull();

    // Change position while panel is open
    grid.gridConfig = {
      features: { shell: { header: { title: 'Test' }, toolPanel: { position: 'left' } } },
    };
    await nextFrame();
    await nextFrame();

    // Panel should still be open with content
    expect(shell.isToolPanelOpen).toBe(true);
    const panel = grid.querySelector('.tbw-tool-panel');
    expect(panel).not.toBeNull();
    expect(panel.dataset.position).toBe('left');
    expect(panel.classList.contains('open')).toBe(true);
    expect(grid.querySelector('.panel-content')?.textContent).toBe('Panel Content');

    // Switch back to right
    grid.gridConfig = {
      features: { shell: { header: { title: 'Test' }, toolPanel: { position: 'right' } } },
    };
    await nextFrame();
    await nextFrame();

    // Content should still be there
    expect(shell.isToolPanelOpen).toBe(true);
    expect(grid.querySelector('.panel-content')?.textContent).toBe('Panel Content');
  });

  it('preserves panel content when features + position change together', async () => {
    grid = document.createElement('tbw-grid');
    // Use features API (like the demo does) — triggers plugin re-init on each gridConfig set
    await import('../../lib/features/visibility');
    grid.gridConfig = {
      features: { shell: { header: { title: 'Test' }, toolPanel: { position: 'right' } }, visibility: true },
      columns: [{ field: 'id' }, { field: 'name' }],
    };
    grid.rows = [{ id: 1, name: 'Alice' }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    const shell = grid.getPluginByName('shell');

    // Open the panel
    shell.openToolPanel();
    await nextFrame();
    expect(shell.isToolPanelOpen).toBe(true);
    // Visibility plugin renders toggle checkboxes
    expect(grid.querySelector('.tbw-visibility-content')).not.toBeNull();

    // Change position (with features in same config — triggers plugin re-init + refreshShellHeader microtask)
    grid.gridConfig = {
      features: { shell: { header: { title: 'Test' }, toolPanel: { position: 'left' } }, visibility: true },
      columns: [{ field: 'id' }, { field: 'name' }],
    };
    await nextFrame();
    await nextFrame();

    // Panel should still be open with content after microtask fires
    expect(shell.isToolPanelOpen).toBe(true);
    const panel = grid.querySelector('.tbw-tool-panel');
    expect(panel?.dataset.position).toBe('left');
    expect(panel?.classList.contains('open')).toBe(true);
    expect(grid.querySelector('.tbw-visibility-content')).not.toBeNull();

    // Switch back to right
    grid.gridConfig = {
      features: { shell: { header: { title: 'Test' }, toolPanel: { position: 'right' } }, visibility: true },
      columns: [{ field: 'id' }, { field: 'name' }],
    };
    await nextFrame();
    await nextFrame();

    expect(shell.isToolPanelOpen).toBe(true);
    expect(grid.querySelector('.tbw-visibility-content')).not.toBeNull();
  });
});

describe('tbw-grid integration: selection plugin', () => {
  let grid: any;
  beforeEach(() => {
    document.body.innerHTML = '';
    grid = document.createElement('tbw-grid');
    document.body.appendChild(grid);
  });
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('sets aria-multiselectable on the role=grid element when SelectionPlugin is attached', async () => {
    grid.gridConfig = { plugins: [new SelectionPlugin({ mode: 'row' })] };
    grid.columns = [{ field: 'id', header: 'ID' }];
    grid.rows = [{ id: 1 }, { id: 2 }];
    await waitUpgrade(grid);
    await nextFrame();

    const rowsBody = grid.querySelector('.rows-body') as HTMLElement | null;
    expect(rowsBody).not.toBeNull();
    expect(rowsBody?.getAttribute('role')).toBe('grid');
    expect(rowsBody?.getAttribute('aria-multiselectable')).toBe('true');
  });

  it('sets aria-multiselectable="false" when multiSelect is disabled', async () => {
    grid.gridConfig = { plugins: [new SelectionPlugin({ mode: 'row', multiSelect: false })] };
    grid.columns = [{ field: 'id', header: 'ID' }];
    grid.rows = [{ id: 1 }, { id: 2 }];
    await waitUpgrade(grid);
    await nextFrame();

    const rowsBody = grid.querySelector('.rows-body') as HTMLElement | null;
    expect(rowsBody?.getAttribute('aria-multiselectable')).toBe('false');
  });

  it('range selection classes update correctly during scroll', async () => {
    // Create many rows to enable virtualization
    const rows = Array.from({ length: 100 }, (_, i) => ({ id: i, name: `Row ${i}` }));
    const selectionPlugin = new SelectionPlugin({ mode: 'range' });

    grid.gridConfig = {
      plugins: [selectionPlugin],
    };
    grid.columns = [
      { field: 'id', header: 'ID' },
      { field: 'name', header: 'Name' },
    ];
    grid.rows = rows;
    await waitUpgrade(grid);

    const shadow = grid;

    // Find a cell in the first visible row and click it to select
    const firstVisibleCell = shadow.querySelector('.cell[data-row="0"][data-col="0"]') as HTMLElement;
    expect(firstVisibleCell).not.toBeNull();

    // Click to select the cell
    firstVisibleCell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    firstVisibleCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    firstVisibleCell.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    await nextFrame();

    // Verify the cell has the selected class
    expect(firstVisibleCell.classList.contains('selected')).toBe(true);

    // Verify the selection plugin tracks the correct data indices
    const ranges = selectionPlugin.getSelection().ranges;
    expect(ranges.length).toBe(1);
    expect(ranges[0].from).toEqual({ row: 0, col: 0 });
    expect(ranges[0].to).toEqual({ row: 0, col: 0 });

    // Simulate scroll by triggering the scroll handler
    // The faux scrollbar container is used for virtualization
    const fauxScrollbar = grid._virtualization?.container;
    if (fauxScrollbar) {
      // Scroll down significantly
      fauxScrollbar.scrollTop = 500;
      fauxScrollbar.dispatchEvent(new Event('scroll'));
      await nextFrame();
      await nextFrame(); // Extra frame for scroll batching

      // After scrolling, row 0 should not be visible anymore
      // The DOM elements that previously showed row 0 now show different rows
      // But the selection should still be tied to data row 0

      // Verify no cells currently visible have the selected class
      // (since row 0 is scrolled out of view)
      const visibleSelectedCells = shadow.querySelectorAll('.cell.selected');
      // Row 0 should be scrolled out of view, so no selected cells
      for (const cell of visibleSelectedCells) {
        const cellRowIndex = parseInt(cell.getAttribute('data-row') ?? '-1', 10);
        // If any cells are selected, they should only be row 0
        expect(cellRowIndex).toBe(0);
      }

      // Scroll back to top
      fauxScrollbar.scrollTop = 0;
      fauxScrollbar.dispatchEvent(new Event('scroll'));
      await nextFrame();
      await nextFrame();

      // Now row 0 should be visible again with the selected class
      const restoredCell = shadow.querySelector('.cell[data-row="0"][data-col="0"]') as HTMLElement;
      expect(restoredCell).not.toBeNull();
      expect(restoredCell.classList.contains('selected')).toBe(true);
    }
  });

  it('row selection classes update correctly during scroll', async () => {
    // Create many rows to enable virtualization
    const rows = Array.from({ length: 100 }, (_, i) => ({ id: i, name: `Row ${i}` }));
    const selectionPlugin = new SelectionPlugin({ mode: 'row' });

    grid.gridConfig = {
      plugins: [selectionPlugin],
    };
    grid.columns = [
      { field: 'id', header: 'ID' },
      { field: 'name', header: 'Name' },
    ];
    grid.rows = rows;
    await waitUpgrade(grid);

    const shadow = grid;

    // Find a cell in the first visible row and click it to select the row
    const firstVisibleCell = shadow.querySelector('.cell[data-row="0"][data-col="0"]') as HTMLElement;
    expect(firstVisibleCell).not.toBeNull();

    // Click to select the row
    firstVisibleCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await nextFrame();

    // Verify the row has the row-focus class
    const firstRow = firstVisibleCell.closest('.data-grid-row') as HTMLElement;
    expect(firstRow.classList.contains('row-focus')).toBe(true);

    // Verify the selection plugin tracks the correct data index
    const selectedRows = selectionPlugin.getSelection().ranges.map((r) => r.from.row);
    expect(selectedRows).toEqual([0]);

    // Simulate scroll
    const fauxScrollbar = grid._virtualization?.container;
    if (fauxScrollbar) {
      fauxScrollbar.scrollTop = 500;
      fauxScrollbar.dispatchEvent(new Event('scroll'));
      await nextFrame();
      await nextFrame();

      // After scrolling, row 0 should not be visible
      // Verify no rows currently visible have the row-focus class for wrong data
      const visibleSelectedRows = shadow.querySelectorAll('.data-grid-row.row-focus');
      for (const row of visibleSelectedRows) {
        const firstCell = row.querySelector('.cell[data-row]');
        const rowIndex = parseInt(firstCell?.getAttribute('data-row') ?? '-1', 10);
        // Only row 0 should have row-focus
        expect(rowIndex).toBe(0);
      }

      // Scroll back to top
      fauxScrollbar.scrollTop = 0;
      fauxScrollbar.dispatchEvent(new Event('scroll'));
      await nextFrame();
      await nextFrame();

      // Now row 0 should be visible again with the row-focus class
      const restoredRow = shadow
        .querySelector('.data-grid-row .cell[data-row="0"]')
        ?.closest('.data-grid-row') as HTMLElement;
      expect(restoredRow).not.toBeNull();
      expect(restoredRow.classList.contains('row-focus')).toBe(true);
    }
  });
});

describe('tbw-grid integration: core cell focus', () => {
  let grid: any;
  beforeEach(() => {
    document.body.innerHTML = '';
    grid = document.createElement('tbw-grid');
    document.body.appendChild(grid);
  });
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('cell-focus class stays on correct data cell during scroll', async () => {
    // Create many rows to enable virtualization
    const rows = Array.from({ length: 100 }, (_, i) => ({ id: i, name: `Row ${i}` }));

    grid.columns = [
      { field: 'id', header: 'ID' },
      { field: 'name', header: 'Name' },
    ];
    grid.rows = rows;
    await waitUpgrade(grid);

    const shadow = grid;

    // Find a cell in the first visible row and click it to set focus
    const firstVisibleCell = shadow.querySelector('.cell[data-row="0"][data-col="0"]') as HTMLElement;
    expect(firstVisibleCell).not.toBeNull();

    // Click to focus the cell
    firstVisibleCell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await nextFrame();

    // Verify the cell has the cell-focus class
    expect(firstVisibleCell.classList.contains('cell-focus')).toBe(true);

    // Verify focusRow and focusCol are set correctly
    expect(grid._focusRow).toBe(0);
    expect(grid._focusCol).toBe(0);

    // Simulate scroll
    const fauxScrollbar = grid._virtualization?.container;
    if (fauxScrollbar) {
      fauxScrollbar.scrollTop = 500;
      fauxScrollbar.dispatchEvent(new Event('scroll'));
      await nextFrame();
      await nextFrame();

      // After scrolling, row 0 should not be visible anymore
      // No visible cell should have cell-focus unless it's data-row="0" data-col="0"
      const visibleFocusedCells = shadow.querySelectorAll('.cell.cell-focus');
      for (const cell of visibleFocusedCells) {
        const cellRowIndex = parseInt(cell.getAttribute('data-row') ?? '-1', 10);
        const cellColIndex = parseInt(cell.getAttribute('data-col') ?? '-1', 10);
        // Only row 0, col 0 should have focus
        expect(cellRowIndex).toBe(0);
        expect(cellColIndex).toBe(0);
      }

      // Scroll back to top
      fauxScrollbar.scrollTop = 0;
      fauxScrollbar.dispatchEvent(new Event('scroll'));
      await nextFrame();
      await nextFrame();

      // Now row 0 should be visible again with the cell-focus class
      const restoredCell = shadow.querySelector('.cell[data-row="0"][data-col="0"]') as HTMLElement;
      expect(restoredCell).not.toBeNull();
      expect(restoredCell.classList.contains('cell-focus')).toBe(true);
    }
  });
});

describe('tbw-grid integration: async filtering state persistence', () => {
  let grid: any;
  beforeEach(() => {
    document.body.innerHTML = '';
    grid = document.createElement('tbw-grid');
    document.body.appendChild(grid);
  });
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('should preserve filter state after async filterHandler completes', async () => {
    // Import the FilteringPlugin
    const { FilteringPlugin } = await import('../../lib/plugins/filtering');

    const data = [
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
      { id: 3, name: 'Charlie' },
    ];

    const plugin = new FilteringPlugin({
      valuesHandler: async (field: string) => {
        await new Promise((r) => setTimeout(r, 10));
        return [...new Set(data.map((row) => (row as Record<string, unknown>)[field]))];
      },
      filterHandler: async (filters: any[]) => {
        await new Promise((r) => setTimeout(r, 10));
        if (filters.length === 0) return data;
        return data.filter((row) => {
          return filters.every((filter: any) => {
            const excluded = filter.value as unknown[];
            if (!excluded || excluded.length === 0) return true;
            const val = (row as Record<string, unknown>)[filter.field];
            return !excluded.includes(val);
          });
        });
      },
    });

    grid.gridConfig = {
      columns: [
        { field: 'id', header: 'ID', filterable: false },
        { field: 'name', header: 'Name', filterable: true },
      ],
      plugins: [plugin],
    };
    grid.rows = data;
    await waitUpgrade(grid);
    await nextFrame();

    // Check initial state: no filters, button should not be active
    const shadow = grid;
    const nameHeaderCell = shadow.querySelector('[part~="header-cell"][data-col="1"]');
    expect(nameHeaderCell).not.toBeNull();

    let filterBtn = nameHeaderCell!.querySelector('.tbw-filter-btn') as HTMLElement;
    expect(filterBtn).not.toBeNull();
    expect(filterBtn.classList.contains('active')).toBe(false);

    // Verify filter state before applying
    expect(plugin.isFieldFiltered('name')).toBe(false);
    expect(plugin.getFilters()).toHaveLength(0);

    // Apply a filter programmatically (simulate what the panel does)
    const excludedValues = ['Alice', 'Charlie']; // Keep only 'Bob'
    plugin.setFilter('name', {
      type: 'set',
      operator: 'notIn',
      value: excludedValues,
    });

    // Wait for async handler to complete
    await new Promise((r) => setTimeout(r, 50));
    await nextFrame();
    await nextFrame();

    // Verify filter state is preserved
    expect(plugin.isFieldFiltered('name')).toBe(true);
    expect(plugin.getFilters()).toHaveLength(1);

    // Get the plugin instance from the grid to ensure we're checking the right one
    const attachedPlugin = grid.getPluginByName('filtering');
    expect(attachedPlugin).not.toBeNull();
    expect(attachedPlugin.isFieldFiltered('name')).toBe(true);

    // Force a render to ensure afterRender is called
    grid.refreshVirtualWindow(true);
    await nextFrame();
    await nextFrame();

    // Re-query the header cell since renderHeader rebuilds the DOM
    const updatedNameHeaderCell = shadow.querySelector('[part~="header-cell"][data-col="1"]');
    expect(updatedNameHeaderCell).not.toBeNull();

    // Check button is now active
    filterBtn = updatedNameHeaderCell!.querySelector('.tbw-filter-btn') as HTMLElement;
    expect(filterBtn).not.toBeNull();
    expect(filterBtn.classList.contains('active')).toBe(true);

    // Verify excludedValues is synced (for panel checkbox state)
    const excluded = (attachedPlugin as any).excludedValues.get('name') as Set<unknown>;
    expect(excluded).toBeDefined();
    expect(excluded.has('Alice')).toBe(true);
    expect(excluded.has('Charlie')).toBe(true);
    expect(excluded.has('Bob')).toBe(false);
  });

  it('should update filter button state after UI panel interaction', async () => {
    // Import the FilteringPlugin
    const { FilteringPlugin } = await import('../../lib/plugins/filtering');

    const data = [
      { id: 1, status: 'Active' },
      { id: 2, status: 'Inactive' },
      { id: 3, status: 'On Leave' },
    ];

    const plugin = new FilteringPlugin({});

    grid.gridConfig = {
      columns: [
        { field: 'id', header: 'ID', filterable: false },
        { field: 'status', header: 'Status', filterable: true },
      ],
      plugins: [plugin],
    };
    grid.rows = data;
    await waitUpgrade(grid);
    await nextFrame();

    const shadow = grid;
    const statusHeaderCell = shadow.querySelector('[part~="header-cell"][data-col="1"]');
    expect(statusHeaderCell).not.toBeNull();

    let filterBtn = statusHeaderCell!.querySelector('.tbw-filter-btn') as HTMLElement;
    expect(filterBtn).not.toBeNull();
    expect(filterBtn.classList.contains('active')).toBe(false);

    // Click filter button to open panel
    filterBtn.click();
    await nextFrame();

    // Find panel in document body
    const panel = document.body.querySelector('.tbw-filter-panel') as HTMLElement;
    expect(panel).not.toBeNull();

    // Find checkboxes and uncheck Active and On Leave (keep only Inactive)
    const checkboxes = panel.querySelectorAll('.tbw-filter-checkbox[data-value]');
    expect(checkboxes.length).toBe(3);

    // Uncheck Active and On Leave
    for (const cb of checkboxes) {
      const value = cb.getAttribute('data-value');
      if (value === 'Active' || value === 'On Leave') {
        (cb as HTMLInputElement).click();
      }
    }
    await nextFrame();

    // Click Apply button
    const applyBtn = panel.querySelector('.tbw-filter-apply-btn') as HTMLElement;
    expect(applyBtn).not.toBeNull();
    applyBtn.click();
    await nextFrame();
    await nextFrame();

    // Panel should be closed
    expect(document.body.querySelector('.tbw-filter-panel')).toBeNull();

    // Re-query header cell (DOM rebuilt)
    const updatedStatusHeaderCell = shadow.querySelector('[part~="header-cell"][data-col="1"]');
    expect(updatedStatusHeaderCell).not.toBeNull();

    // Verify filter button now has active class
    filterBtn = updatedStatusHeaderCell!.querySelector('.tbw-filter-btn') as HTMLElement;
    expect(filterBtn).not.toBeNull();
    expect(filterBtn.classList.contains('active')).toBe(true);

    // Verify filter state
    expect(plugin.isFieldFiltered('status')).toBe(true);
    const filters = plugin.getFilters();
    expect(filters).toHaveLength(1);
    expect(filters[0].field).toBe('status');
    expect(filters[0].type).toBe('set');
    expect(filters[0].value).toContain('Active');
    expect(filters[0].value).toContain('On Leave');

    // Verify rows are filtered
    expect(grid._rows).toHaveLength(1);
    expect(grid._rows[0].status).toBe('Inactive');
  });

  it('should sync excludedValues and panel checkboxes for "in" operator filters', async () => {
    // Regression: setFilterModel with operator: 'in' should populate excludedValues
    // so the filter panel correctly shows which values are checked/unchecked.
    const { FilteringPlugin } = await import('../../lib/plugins/filtering');

    const data = [
      { id: 1, status: 'Active' },
      { id: 2, status: 'Inactive' },
      { id: 3, status: 'On Leave' },
    ];

    const plugin = new FilteringPlugin({});

    grid.gridConfig = {
      columns: [
        { field: 'id', header: 'ID', filterable: false },
        { field: 'status', header: 'Status', filterable: true },
      ],
      plugins: [plugin],
    };
    grid.rows = data;
    await waitUpgrade(grid);
    await nextFrame();

    // Apply an "in" filter — only include 'Active'
    plugin.setFilterModel([{ field: 'status', type: 'set', operator: 'in', value: ['Active'] }]);
    await nextFrame();
    await nextFrame();

    // Verify rows are filtered (only Active passes)
    expect(grid._rows).toHaveLength(1);
    expect(grid._rows[0].status).toBe('Active');

    // Verify excludedValues is computed as the complement
    const attachedPlugin = grid.getPluginByName('filtering');
    const excluded = (attachedPlugin as any).excludedValues.get('status') as Set<unknown>;
    expect(excluded).toBeDefined();
    expect(excluded.has('Inactive')).toBe(true);
    expect(excluded.has('On Leave')).toBe(true);
    expect(excluded.has('Active')).toBe(false);

    // Open filter panel and verify checkbox states
    const statusHeaderCell = grid.querySelector('[part~="header-cell"][data-col="1"]');
    const filterBtn = statusHeaderCell!.querySelector('.tbw-filter-btn') as HTMLElement;
    filterBtn.click();
    await nextFrame();

    const panel = document.body.querySelector('.tbw-filter-panel') as HTMLElement;
    expect(panel).not.toBeNull();

    const checkboxes = panel.querySelectorAll('.tbw-filter-checkbox[data-value]');
    for (const cb of checkboxes) {
      const value = cb.getAttribute('data-value');
      const checked = (cb as HTMLInputElement).checked;
      if (value === 'Active') {
        expect(checked).toBe(true);
      } else {
        // 'Inactive' and 'On Leave' should be unchecked
        expect(checked).toBe(false);
      }
    }

    // Clean up panel
    panel.remove();
  });

  it('should preserve a restored notIn filter when applying the unchanged panel', async () => {
    const { FilteringPlugin } = await import('../../lib/plugins/filtering');
    const data = [
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
      { id: 3, name: 'Carol' },
    ];
    const plugin = new FilteringPlugin({ trackColumnState: true });

    grid.gridConfig = {
      columns: [
        { field: 'id', header: 'ID', filterable: false },
        { field: 'name', header: 'Name', filterable: true },
      ],
      plugins: [plugin],
    };
    grid.rows = data;
    await waitUpgrade(grid);

    grid.applyColumnState({
      columns: [
        {
          field: 'name',
          order: 0,
          visible: true,
          filter: { type: 'set', operator: 'notIn', value: ['Bob'] },
        },
        { field: 'id', order: 1, visible: true },
      ],
    });
    await nextFrame();
    await nextFrame();

    expect(grid._rows.map((row: { name: string }) => row.name)).toEqual(['Alice', 'Carol']);

    const filterButton = grid.querySelector('[part~="header-cell"][data-col="0"] .tbw-filter-btn') as HTMLElement;
    filterButton.click();
    await nextFrame();

    const panel = document.body.querySelector('.tbw-filter-panel') as HTMLElement;
    expect(panel).not.toBeNull();
    const checkedByValue = Object.fromEntries(
      [...panel.querySelectorAll<HTMLInputElement>('.tbw-filter-checkbox[data-value]')].map((checkbox) => [
        checkbox.getAttribute('data-value'),
        checkbox.checked,
      ]),
    );
    expect(checkedByValue).toEqual({ Alice: true, Bob: false, Carol: true });

    (panel.querySelector('.tbw-filter-apply-btn') as HTMLElement).click();
    await nextFrame();
    await nextFrame();

    expect(plugin.getFilter('name')).toMatchObject({
      type: 'set',
      operator: 'notIn',
      value: ['Bob'],
    });
    expect(grid._rows.map((row: { name: string }) => row.name)).toEqual(['Alice', 'Carol']);
  });

  it('should sync excludedValues for "in" filter applied via setFilter (single)', async () => {
    const { FilteringPlugin } = await import('../../lib/plugins/filtering');

    const data = [
      { id: 1, dept: 'Eng' },
      { id: 2, dept: 'HR' },
      { id: 3, dept: 'Sales' },
      { id: 4, dept: 'Eng' },
    ];

    const plugin = new FilteringPlugin({});

    grid.gridConfig = {
      columns: [
        { field: 'id', header: 'ID', filterable: false },
        { field: 'dept', header: 'Dept', filterable: true },
      ],
      plugins: [plugin],
    };
    grid.rows = data;
    await waitUpgrade(grid);
    await nextFrame();

    // Apply single "in" filter — include only 'Eng' and 'HR'
    plugin.setFilter('dept', { type: 'set', operator: 'in', value: ['Eng', 'HR'] });
    await nextFrame();
    await nextFrame();

    // Verify rows
    expect(grid._rows).toHaveLength(3);
    expect(grid._rows.every((r: any) => r.dept === 'Eng' || r.dept === 'HR')).toBe(true);

    // Verify excludedValues
    const excluded = (plugin as any).excludedValues.get('dept') as Set<unknown>;
    expect(excluded).toBeDefined();
    expect(excluded.has('Sales')).toBe(true);
    expect(excluded.has('Eng')).toBe(false);
    expect(excluded.has('HR')).toBe(false);
  });

  it('should preserve "in" operator through panel Apply round-trip', async () => {
    // Issue 1: opening the panel and clicking Apply should NOT convert `in` to `notIn`
    const { FilteringPlugin } = await import('../../lib/plugins/filtering');

    const data = [
      { id: 1, status: 'Active' },
      { id: 2, status: 'Inactive' },
      { id: 3, status: 'On Leave' },
    ];

    const plugin = new FilteringPlugin({});

    grid.gridConfig = {
      columns: [
        { field: 'id', header: 'ID', filterable: false },
        { field: 'status', header: 'Status', filterable: true },
      ],
      plugins: [plugin],
    };
    grid.rows = data;
    await waitUpgrade(grid);
    await nextFrame();

    // Set an "in" filter
    plugin.setFilter('status', { type: 'set', operator: 'in', value: ['Active'] });
    await nextFrame();

    // Verify initial operator
    expect(plugin.getFilter('status')?.operator).toBe('in');

    // Open panel
    const statusHeaderCell = grid.querySelector('[part~="header-cell"][data-col="1"]');
    const filterBtn = statusHeaderCell!.querySelector('.tbw-filter-btn') as HTMLElement;
    filterBtn.click();
    await nextFrame();

    const panel = document.body.querySelector('.tbw-filter-panel') as HTMLElement;
    expect(panel).not.toBeNull();

    // Click Apply without changing anything
    const applyBtn = panel.querySelector('.tbw-filter-apply-btn') as HTMLElement;
    applyBtn.click();
    await nextFrame();
    await nextFrame();

    // Operator should still be `in`, not converted to `notIn`
    const filter = plugin.getFilter('status');
    expect(filter).toBeDefined();
    expect(filter!.operator).toBe('in');
    expect(filter!.value).toEqual(['Active']);

    // Rows should still be filtered correctly
    expect(grid._rows).toHaveLength(1);
    expect(grid._rows[0].status).toBe('Active');
  });

  it('should compute excludedValues lazily when "in" filter is set before data', async () => {
    // Issue 2: setFilterModel called before rows are assigned should still
    // produce correct panel checkbox state once data arrives.
    const { FilteringPlugin } = await import('../../lib/plugins/filtering');

    const plugin = new FilteringPlugin({});

    grid.gridConfig = {
      columns: [
        { field: 'id', header: 'ID', filterable: false },
        { field: 'status', header: 'Status', filterable: true },
      ],
      plugins: [plugin],
    };
    // Plugin must be attached to grid before calling API
    await waitUpgrade(grid);
    await nextFrame();

    // Set filter BEFORE data is loaded
    plugin.setFilterModel([{ field: 'status', type: 'set', operator: 'in', value: ['Active'] }]);

    // excludedValues should NOT have been eagerly computed (no data yet)
    expect((plugin as any).excludedValues.has('status')).toBe(false);

    // Now load data
    grid.rows = [
      { id: 1, status: 'Active' },
      { id: 2, status: 'Inactive' },
      { id: 3, status: 'On Leave' },
    ];
    await nextFrame();
    await nextFrame();

    // Rows should be filtered
    expect(grid._rows).toHaveLength(1);
    expect(grid._rows[0].status).toBe('Active');

    // Open panel — should lazily recompute excludedValues from current data
    const statusHeaderCell = grid.querySelector('[part~="header-cell"][data-col="1"]');
    const filterBtn = statusHeaderCell!.querySelector('.tbw-filter-btn') as HTMLElement;
    filterBtn.click();
    await nextFrame();

    const panel = document.body.querySelector('.tbw-filter-panel') as HTMLElement;
    expect(panel).not.toBeNull();

    // Verify checkbox states: Active checked, others unchecked
    const checkboxes = panel.querySelectorAll('.tbw-filter-checkbox[data-value]');
    for (const cb of checkboxes) {
      const value = cb.getAttribute('data-value');
      const checked = (cb as HTMLInputElement).checked;
      if (value === 'Active') {
        expect(checked).toBe(true);
      } else {
        expect(checked).toBe(false);
      }
    }

    // Clean up
    panel.remove();
  });

  it('should return "in" values from getFilterModel / computeSelected for "in" filters', async () => {
    const { FilteringPlugin } = await import('../../lib/plugins/filtering');

    const plugin = new FilteringPlugin({});

    grid.gridConfig = {
      columns: [
        { field: 'id', header: 'ID', filterable: false },
        { field: 'dept', header: 'Dept', filterable: true },
      ],
      plugins: [plugin],
    };
    grid.rows = [
      { id: 1, dept: 'Eng' },
      { id: 2, dept: 'HR' },
      { id: 3, dept: 'Sales' },
    ];
    await waitUpgrade(grid);
    await nextFrame();

    // Track events to verify `selected` payload
    const events: any[] = [];
    grid.on('filter-change', (detail: any) => events.push(detail));

    plugin.setFilter('dept', { type: 'set', operator: 'in', value: ['Eng', 'HR'] });
    await nextFrame();

    // getFilterModel should return `in` with original values
    const model = plugin.getFilterModel();
    expect(model).toHaveLength(1);
    expect(model[0].operator).toBe('in');
    expect(model[0].value).toEqual(['Eng', 'HR']);

    // filter-change event should have correct selected map
    expect(events).toHaveLength(1);
    expect(events[0].selected.dept).toEqual(expect.arrayContaining(['Eng', 'HR']));
  });

  it('reports the real filteredRowCount on the local filter-change path (#856)', async () => {
    const { FilteringPlugin } = await import('../../lib/plugins/filtering');

    const plugin = new FilteringPlugin({});
    grid.gridConfig = {
      columns: [
        { field: 'id', header: 'ID' },
        { field: 'dept', header: 'Dept', filterable: true },
      ],
      plugins: [plugin],
    };
    grid.rows = [
      { id: 1, dept: 'Eng' },
      { id: 2, dept: 'HR' },
      { id: 3, dept: 'Eng' },
    ];
    await waitUpgrade(grid);
    await nextFrame();

    const counts: number[] = [];
    grid.on('filter-change', (detail: any) => counts.push(detail.filteredRowCount));

    plugin.setFilter('dept', { type: 'text', operator: 'equals', value: 'HR' });
    plugin.setFilterModel([{ field: 'dept', type: 'text', operator: 'equals', value: 'Eng' }]);
    plugin.clearFieldFilter('dept');
    await waitUpgrade(grid);

    expect(counts).toEqual([1, 2, 3]);
    expect(grid._rows).toHaveLength(3);

    // `grid.rows` replaced in the same tick as the filter: count the new rows, not the last rendered ones
    grid.rows = [
      { id: 4, dept: 'HR' },
      { id: 5, dept: 'HR' },
    ];
    plugin.setFilter('dept', { type: 'text', operator: 'equals', value: 'HR' });
    await waitUpgrade(grid);

    expect(counts.at(-1)).toBe(2);
    expect(grid._rows).toHaveLength(2);

    // Same-tick column change: the count pass must not cache a result built with the old `filterValue`
    grid.rows = [
      { id: 6, dept: 'HR', code: 'A' },
      { id: 7, dept: 'Eng', code: 'HR' },
      { id: 8, dept: 'Eng', code: 'B' },
    ];
    await waitUpgrade(grid);
    grid.columns = [
      { field: 'id', header: 'ID' },
      { field: 'dept', header: 'Dept', filterable: true, filterValue: (_v: unknown, row: any) => row.code },
    ];
    plugin.setFilter('dept', { type: 'text', operator: 'equals', value: 'HR' });
    await waitUpgrade(grid);

    expect(grid._rows.map((r: any) => r.id)).toEqual([7]);
  });
});

describe('tbw-grid scroll height calculation', () => {
  let grid: any;
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('creates correct DOM structure for shell + column groups + footer', async () => {
    // This test verifies the DOM structure is correct for scroll height calculation.
    // The actual height calculation can only be verified in a real browser since
    // happy-dom doesn't provide real layout (clientHeight returns 0).

    // Import PinnedRowsPlugin for footer
    const { PinnedRowsPlugin } = await import('../../lib/plugins/pinned-rows');

    // Generate 200 rows like the demo
    const rows = Array.from({ length: 200 }, (_, i) => ({
      id: 1001 + i,
      firstName: `First${i}`,
      lastName: `Last${i}`,
      department: 'Engineering',
      salary: 50000 + i * 100,
    }));

    // Create grid and configure BEFORE appending to DOM (like other shell tests)
    grid = document.createElement('tbw-grid');
    grid.style.height = '600px';
    grid.style.display = 'block';
    grid.gridConfig = {
      features: {
        shell: {
          header: { title: 'Test Grid' },
        },
      },
      columnGroups: [
        { id: 'personal', header: 'Personal Info', children: ['firstName', 'lastName'] },
        { id: 'work', header: 'Work Info', children: ['department', 'salary'] },
      ],
      columns: [
        { field: 'id', header: 'ID', type: 'number' },
        { field: 'firstName', header: 'First Name' },
        { field: 'lastName', header: 'Last Name' },
        { field: 'department', header: 'Department' },
        { field: 'salary', header: 'Salary', type: 'number' },
      ],
      plugins: [
        new GroupingColumnsPlugin(),
        new PinnedRowsPlugin({
          slots: [
            {
              id: 'Summary',
              position: 'bottom',
              cells: {
                salary: (r: unknown[]) => (r as any[]).reduce((a, b) => a + (b.salary || 0), 0),
              },
            },
          ],
        }),
      ],
    };
    grid.rows = rows;
    document.body.appendChild(grid);

    await waitUpgrade(grid);
    // Wait for plugins to render
    await nextFrame();
    await nextFrame();

    const shadow = grid;

    // Verify all critical DOM elements exist for scroll height calculation
    const fauxScrollbar = shadow.querySelector('.faux-vscroll');
    const spacer = shadow.querySelector('.faux-vscroll-spacer');
    const viewportEl = shadow.querySelector('.rows-viewport');
    const scrollArea = shadow.querySelector('.tbw-scroll-area');
    const shellHeader = shadow.querySelector('.tbw-shell-header');
    const headerGroupRow = shadow.querySelector('.header-group-row');

    // All elements must exist for proper height calculation
    expect(fauxScrollbar).not.toBeNull();
    expect(spacer).not.toBeNull();
    expect(viewportEl).not.toBeNull();
    expect(scrollArea).not.toBeNull();
    expect(shellHeader).not.toBeNull();
    expect(headerGroupRow).not.toBeNull();

    // Footer is created by PinnedRowsPlugin in afterRender - verify it exists
    // May need additional frames for plugin to render
    await nextFrame();
    const footer = shadow.querySelector('.tbw-footer');
    expect(footer).not.toBeNull();

    // Verify the faux-vscroll and scroll-area are siblings (correct structure for height calc)
    const gridContent = shadow.querySelector('.tbw-grid-content');
    expect(gridContent).not.toBeNull();
    expect(fauxScrollbar?.parentElement).toBe(gridContent);
    expect(scrollArea?.parentElement).toBe(gridContent);

    // Verify footer is inside scroll-area (so it affects viewport height)
    expect(footer?.closest('.tbw-scroll-area')).toBe(scrollArea);

    // Verify spacer has some height set (even if 0 in test env, style should exist)
    expect((spacer as HTMLElement).style.height).toBeDefined();
  });
});

describe('insertRow / removeRow', () => {
  let grid: any;
  beforeEach(() => {
    document.body.innerHTML = '';
    grid = document.createElement('tbw-grid');
    document.body.appendChild(grid);
  });
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('insertRow adds a row at the specified visible index', async () => {
    grid.columns = [
      { field: 'id', header: 'ID' },
      { field: 'name', header: 'Name' },
    ];
    grid.rows = [
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
      { id: 3, name: 'Charlie' },
    ];
    await waitUpgrade(grid);
    await nextFrame();

    grid.insertRow(1, { id: 99, name: 'Inserted' }, false);
    await nextFrame();

    expect(grid.rows.length).toBe(4);
    expect(grid.rows[1]).toEqual({ id: 99, name: 'Inserted' });
    expect(grid.rows.map((r: any) => r.id)).toEqual([1, 99, 2, 3]);
    // Source data also includes the new row
    expect(grid.sourceRows.length).toBe(4);
  });

  it('removeRow removes the row at the specified visible index', async () => {
    grid.columns = [
      { field: 'id', header: 'ID' },
      { field: 'name', header: 'Name' },
    ];
    grid.rows = [
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
      { id: 3, name: 'Charlie' },
    ];
    await waitUpgrade(grid);
    await nextFrame();

    const removed = await grid.removeRow(1, false);
    await nextFrame();

    expect(removed).toEqual({ id: 2, name: 'Bob' });
    expect(grid.rows.length).toBe(2);
    expect(grid.rows.map((r: any) => r.id)).toEqual([1, 3]);
    expect(grid.sourceRows.length).toBe(2);
  });

  it('insertRow preserves sorted view when core sort is active', async () => {
    grid.columns = [
      { field: 'id', header: 'ID', sortable: true },
      { field: 'name', header: 'Name' },
    ];
    grid.rows = [
      { id: 3, name: 'Charlie' },
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ];
    await waitUpgrade(grid);
    await nextFrame();

    // Click header to sort ascending by id
    const header = grid.querySelector('[role="columnheader"]');
    header?.click();
    await nextFrame();

    // Rows should now be sorted: Alice(1), Bob(2), Charlie(3)
    expect(grid.rows.map((r: any) => r.id)).toEqual([1, 2, 3]);

    // Insert at visible index 1 (between Alice and Bob)
    grid.insertRow(1, { id: 99, name: 'Inserted' }, false);
    await nextFrame();

    expect(grid.rows.length).toBe(4);
    expect(grid.rows[1]).toEqual({ id: 99, name: 'Inserted' });
    expect(grid.rows.map((r: any) => r.id)).toEqual([1, 99, 2, 3]);
    // Source data also includes the new row
    expect(grid.sourceRows.length).toBe(4);
  });

  it('core sort re-applies when rows are refreshed after sort', async () => {
    grid.columns = [
      { field: 'id', header: 'ID', sortable: true },
      { field: 'name', header: 'Name' },
    ];
    grid.rows = [
      { id: 3, name: 'Charlie' },
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ];
    await waitUpgrade(grid);
    await nextFrame();

    // Sort ascending by id
    const header = grid.querySelector('[role="columnheader"]');
    header?.click();
    await nextFrame();
    expect(grid.rows.map((r: any) => r.id)).toEqual([1, 2, 3]);

    // Replace rows entirely (simulating data refresh)
    grid.rows = [
      { id: 5, name: 'Eve' },
      { id: 4, name: 'Dave' },
    ];
    await nextFrame();
    await nextFrame();

    // Core sort should be re-applied to the new data
    expect(grid.rows.map((r: any) => r.id)).toEqual([4, 5]);
  });

  it('removeRow returns undefined for out-of-range index', async () => {
    grid.columns = [{ field: 'id', header: 'ID' }];
    grid.rows = [{ id: 1 }];
    await waitUpgrade(grid);
    await nextFrame();

    expect(await grid.removeRow(5, false)).toBeUndefined();
    expect(await grid.removeRow(-1, false)).toBeUndefined();
    expect(grid.rows.length).toBe(1);
  });

  it('insertRow clamps index to valid range', async () => {
    grid.columns = [{ field: 'id', header: 'ID' }];
    grid.rows = [{ id: 1 }, { id: 2 }];
    await waitUpgrade(grid);
    await nextFrame();

    // Insert beyond end — should append
    grid.insertRow(100, { id: 99 }, false);
    await nextFrame();
    expect(grid.rows[grid.rows.length - 1]).toEqual({ id: 99 });

    // Insert at negative — should prepend
    grid.insertRow(-5, { id: 0 }, false);
    await nextFrame();
    expect(grid.rows[0]).toEqual({ id: 0 });
  });
});

describe('tbw-grid integration: data-change event', () => {
  let grid: any;

  beforeEach(() => {
    document.body.innerHTML = '';
    grid = document.createElement('tbw-grid');
    document.body.appendChild(grid);
  });
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('fires data-change when rows are set', async () => {
    grid.columns = [{ field: 'id' }];
    grid.rows = [{ id: 1 }];
    await waitUpgrade(grid);
    await nextFrame();

    const events: any[] = [];
    grid.on('data-change', (detail: any) => events.push(detail));

    grid.rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
    // Wait for microtask (#queueUpdate) + RAF (scheduler flush)
    await nextFrame();
    await nextFrame();

    expect(events.length).toBeGreaterThanOrEqual(1);
    const last = events[events.length - 1];
    expect(last.rowCount).toBe(3);
    expect(last.sourceRowCount).toBe(3);
  });

  it('fires data-change on insertRow', async () => {
    grid.columns = [{ field: 'id' }];
    grid.rows = [{ id: 1 }];
    await waitUpgrade(grid);
    await nextFrame();

    const events: any[] = [];
    grid.on('data-change', (detail: any) => events.push(detail));

    await grid.insertRow(1, { id: 2 }, false);
    expect(events.length).toBeGreaterThanOrEqual(1);
    expect(events[events.length - 1].rowCount).toBe(2);
  });

  it('fires data-change on removeRow', async () => {
    grid.columns = [{ field: 'id' }];
    grid.rows = [{ id: 1 }, { id: 2 }];
    await waitUpgrade(grid);
    await nextFrame();

    const events: any[] = [];
    grid.on('data-change', (detail: any) => events.push(detail));

    await grid.removeRow(0, false);
    expect(events.length).toBeGreaterThanOrEqual(1);
    expect(events[events.length - 1].rowCount).toBe(1);
  });

  it('fires data-change on updateRow', async () => {
    grid.gridConfig = { columns: [{ field: 'id' }, { field: 'name' }], getRowId: (r: any) => String(r.id) };
    grid.rows = [{ id: 1, name: 'Alice' }];
    await waitUpgrade(grid);
    await nextFrame();

    const events: any[] = [];
    grid.on('data-change', (detail: any) => events.push(detail));

    grid.updateRow('1', { name: 'Bob' });
    expect(events.length).toBe(1);
    expect(events[0].rowCount).toBe(1);
    expect(events[0].sourceRowCount).toBe(1);
  });
});

describe('ResponsivePlugin + GroupingRowsPlugin integration', () => {
  let grid: any;

  beforeEach(() => {
    document.body.innerHTML = '';
    grid = document.createElement('tbw-grid');
    document.body.appendChild(grid);
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('renders group headers alongside responsive card layout', async () => {
    grid.gridConfig = {
      columns: [
        { field: 'name', header: 'Name' },
        { field: 'department', header: 'Department' },
        { field: 'salary', header: 'Salary', type: 'number' },
      ],
      plugins: [
        new GroupingRowsPlugin({ groupOn: (row: any) => [row.department], defaultExpanded: true }),
        new ResponsivePlugin({ breakpoint: 2000 }),
      ],
    };
    grid.rows = [
      { name: 'Alice', department: 'Engineering', salary: 95000 },
      { name: 'Bob', department: 'Engineering', salary: 90000 },
      { name: 'Carol', department: 'Sales', salary: 75000 },
    ];

    await waitUpgrade(grid);
    await nextFrame();

    // GroupingRowsPlugin should inject group header rows
    const processedRows = grid._rows ?? grid.rows;
    const groupHeaders = processedRows.filter((r: any) => r?.__isGroupRow);
    expect(groupHeaders.length).toBeGreaterThan(0);

    // Both plugins should be loaded without warnings
    const groupingPlugin = grid.getPluginByName('groupingRows');
    const responsivePlugin = grid.getPluginByName('responsive');
    expect(groupingPlugin).toBeDefined();
    expect(responsivePlugin).toBeDefined();
  });

  it('processRows produces group headers that ResponsivePlugin can handle', async () => {
    const groupingPlugin = new GroupingRowsPlugin({
      groupOn: (row: any) => [row.department],
      defaultExpanded: true,
    });
    const responsivePlugin = new ResponsivePlugin({ breakpoint: 2000 });

    grid.gridConfig = {
      columns: [
        { field: 'name', header: 'Name' },
        { field: 'department', header: 'Department' },
      ],
      plugins: [groupingPlugin, responsivePlugin],
    };
    grid.rows = [
      { name: 'Alice', department: 'Engineering' },
      { name: 'Bob', department: 'Sales' },
    ];

    await waitUpgrade(grid);
    await nextFrame();

    // Verify the processRows pipeline produces both group headers and data rows
    const rows = groupingPlugin.processRows(grid.rows);
    const hasGroupRow = rows.some((r: any) => r?.__isGroupRow);
    const hasDataRow = rows.some((r: any) => !r?.__isGroupRow);
    expect(hasGroupRow).toBe(true);
    expect(hasDataRow).toBe(true);
  });
});

describe('MasterDetailPlugin + GroupingRowsPlugin integration', () => {
  let grid: any;

  beforeEach(() => {
    document.body.innerHTML = '';
    grid = document.createElement('tbw-grid');
    document.body.appendChild(grid);
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('keeps the master-detail expander first when a source column is hidden', async () => {
    const { MasterDetailPlugin } = await import('../../lib/plugins/master-detail');

    grid.gridConfig = {
      columns: [
        { field: 'orderId', header: 'Order ID' },
        { field: 'customer', header: 'Customer', hidden: true },
        { field: 'total', header: 'Total' },
      ],
      plugins: [
        new MasterDetailPlugin({
          detailRenderer: () => '<div>details</div>',
          showExpandColumn: true,
        }),
      ],
    };
    grid.rows = [{ orderId: '1', customer: 'Ada', total: 100 }];
    await waitUpgrade(grid);
    await nextFrame();

    expect(grid._visibleColumns.map((column: any) => column.field)).toEqual(['__tbw_expander', 'orderId', 'total']);
  });

  it('renders expander toggle on data rows within expanded groups', async () => {
    const { MasterDetailPlugin } = await import('../../lib/plugins/master-detail');

    grid.gridConfig = {
      columns: [
        { field: 'dept', header: 'Dept' },
        { field: 'name', header: 'Name' },
      ],
      plugins: [
        new GroupingRowsPlugin({ groupOn: (r: any) => r.dept, defaultExpanded: true }),
        new MasterDetailPlugin({
          detailRenderer: (row: any) => `<div class="test-detail">Detail: ${row.name}</div>`,
          showExpandColumn: true,
        }),
      ],
    };
    grid.rows = [
      { dept: 'Eng', name: 'Alice' },
      { dept: 'Eng', name: 'Bob' },
      { dept: 'Sales', name: 'Carol' },
    ];
    await waitUpgrade(grid);
    await nextFrame();

    // Group rows should NOT have master-detail toggle
    const groupRows = grid.querySelectorAll('.group-row');
    expect(groupRows.length).toBe(2);
    for (const groupRow of groupRows) {
      expect(groupRow.querySelector('.master-detail-toggle')).toBeNull();
    }

    // Data rows SHOULD have master-detail toggle
    const dataRows = grid.querySelectorAll('.data-grid-row:not(.group-row)');
    expect(dataRows.length).toBe(3);
    for (const dataRow of dataRows) {
      expect(dataRow.querySelector('.master-detail-toggle')).not.toBeNull();
    }
  });

  it('expands detail for data rows within groups', async () => {
    const { MasterDetailPlugin } = await import('../../lib/plugins/master-detail');

    const masterDetail = new MasterDetailPlugin({
      detailRenderer: (row: any) => `<div class="test-detail">Detail: ${row.name}</div>`,
      showExpandColumn: true,
    });

    grid.gridConfig = {
      columns: [
        { field: 'dept', header: 'Dept' },
        { field: 'name', header: 'Name' },
      ],
      plugins: [new GroupingRowsPlugin({ groupOn: (r: any) => r.dept, defaultExpanded: true }), masterDetail],
    };
    grid.rows = [
      { dept: 'Eng', name: 'Alice' },
      { dept: 'Eng', name: 'Bob' },
    ];
    await waitUpgrade(grid);
    await nextFrame();

    // Click the first data row's toggle to expand detail
    const dataRows = grid.querySelectorAll('.data-grid-row:not(.group-row)');
    expect(dataRows.length).toBe(2);
    const toggle = dataRows[0].querySelector('.master-detail-toggle') as HTMLElement;
    expect(toggle).not.toBeNull();
    toggle.click();
    await nextFrame();
    await nextFrame();

    // Should show detail row
    const detailRows = grid.querySelectorAll('.master-detail-row');
    expect(detailRows.length).toBe(1);
    expect(detailRows[0].textContent).toContain('Detail: Alice');
  });

  it('expandAll skips group header rows', async () => {
    const { MasterDetailPlugin } = await import('../../lib/plugins/master-detail');

    const masterDetail = new MasterDetailPlugin({
      detailRenderer: (row: any) => `<div class="test-detail">Detail: ${row.name}</div>`,
      showExpandColumn: true,
    });

    grid.gridConfig = {
      columns: [
        { field: 'dept', header: 'Dept' },
        { field: 'name', header: 'Name' },
      ],
      plugins: [new GroupingRowsPlugin({ groupOn: (r: any) => r.dept, defaultExpanded: true }), masterDetail],
    };
    grid.rows = [
      { dept: 'Eng', name: 'Alice' },
      { dept: 'Sales', name: 'Bob' },
    ];
    await waitUpgrade(grid);
    await nextFrame();

    // Expand all should only expand data rows, not group rows
    masterDetail.expandAll();
    await nextFrame();
    await nextFrame();

    const expandedIndices = masterDetail.getExpandedRows();
    // Should have 2 expanded rows (data rows), not 4 (which would include group headers)
    expect(expandedIndices.length).toBe(2);
  });

  it('toggleAndEmit ignores clicks on group row expander', async () => {
    const { MasterDetailPlugin } = await import('../../lib/plugins/master-detail');

    const masterDetail = new MasterDetailPlugin({
      detailRenderer: (row: any) => `<div class="test-detail">Detail: ${row.name}</div>`,
      expandOnRowClick: true,
    });

    grid.gridConfig = {
      columns: [
        { field: 'dept', header: 'Dept' },
        { field: 'name', header: 'Name' },
      ],
      plugins: [new GroupingRowsPlugin({ groupOn: (r: any) => r.dept, defaultExpanded: true }), masterDetail],
    };
    grid.rows = [{ dept: 'Eng', name: 'Alice' }];
    await waitUpgrade(grid);
    await nextFrame();

    // Even with expandOnRowClick, clicking a group row should not create a detail
    const groupRow = grid.querySelector('.group-row') as HTMLElement;
    expect(groupRow).not.toBeNull();
    groupRow.click();
    await nextFrame();
    await nextFrame();

    const detailRows = grid.querySelectorAll('.master-detail-row');
    expect(detailRows.length).toBe(0);
  });
});
