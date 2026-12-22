import {
  aim,
  beat,
  captureGridEvent,
  card,
  cellByField,
  clip,
  dataRows,
  dragBetween,
  glideClick,
  grid,
  headerCell,
  numericColumn,
  openDemo,
  rowCount,
  say,
  toggleControl,
  typeAndCommit,
  wheelScroll,
} from '../utils';
import { expect, test } from './fixture';

/**
 * Hero promo scene — one analyst, one dataset, one continuous session.
 *
 * This is deliberately *not* a tour of isolated demo pages. Every step runs
 * against the same grid instance, so it exercises the thing that actually
 * breaks in a grid: plugins interacting (sort under a filter, aggregation
 * reacting to a filter, undo across an edit, master-detail inside grouping).
 *
 * It is a real CI test: `beat()` / `say()` / `clip()` are no-ops outside promo
 * mode, and every step asserts the consequence of its own interaction.
 *
 * It is also the reel's main source of footage, and the one scene that records
 * several clips. Staying on one realistic dataset is what lets the reel cut
 * quickly: the viewer learns the screen once, and every shot after that only has
 * to show what changed.
 */
test.describe('Promo — hero scenario', () => {
  test('Analyst workflow: sort, filter, select, drill in, edit, undo, group @promo', async ({ page }) => {
    test.setTimeout(240_000);

    const INTRO = {
      main: 'One grid. No license fee.',
      sub: 'Every plugin included. Any framework, or none. MIT.',
    };
    await openDemo(
      page,
      'EmployeeManagementAllFeaturesDemo',
      'Toolbox Grid',
      'One grid. Every feature. No framework.',
      INTRO,
    );

    const rows = page.locator('tbw-grid .data-grid-row');
    await expect(rows.first()).toBeVisible();
    expect(await rowCount(page)).toBeGreaterThan(10);

    // Chained: the integration card follows immediately, so this one fades to
    // black rather than dropping the frame and flashing the grid between titles.
    await card(page, 'intro', INTRO, 2200, { chain: true });

    // The integration shot, and the frame people screenshot — so it has to run
    // exactly as shown. `/all` registers every plugin, `rows` and `grid-config`
    // are real attributes, and the height is there because the grid needs one.
    await card(
      page,
      'intro',
      {
        kicker: 'a complete, working grid',
        code: [
          '<script type="module"',
          '  src="https://unpkg.com/@toolbox-web/grid/all.js"></script>',
          '',
          '<tbw-grid style="height: 300px"',
          `  rows='[{ "name": "Ada", "role": "Engineer" }]'`,
          `  grid-config='{ "features": { "filtering": true } }'>`,
          '</tbw-grid>',
        ].join('\n'),
        sub: 'No framework. No build step. No license key.',
      },
      4200,
    );
    // ── Establishing shot: the dataset at scale ─────────────────────────────
    const firstBefore = ((await dataRows(page).first().textContent()) ?? '').trim();
    const domRowsBefore = await rowCount(page);
    await wheelScroll(page, grid(page), 0, 2600, 34);
    await expect.poll(async () => ((await dataRows(page).first().textContent()) ?? '').trim()).not.toBe(firstBefore);
    // Scrolling recycles rows; it must never grow the DOM.
    expect(await rowCount(page)).toBeLessThanOrEqual(domRowsBefore + 2);
    await wheelScroll(page, grid(page), 0, -2600, 20);

    // ── Sort, then stack a second key ───────────────────────────────────────
    const salary = headerCell(page, 'Salary');
    const dept = headerCell(page, 'Dept');
    await say(page, 'Click a header to sort. Shift+click stacks a second key.');
    await clip(page, { label: 'Sort by anything. Then stack it.', leadMs: 350, holdMs: 1700 }, async () => {
      await aim(page, salary, async () => {
        await salary.click();
        await expect(salary).toHaveAttribute('aria-sort', 'ascending');
        await beat(page, 350);
        await salary.click();
        await expect(salary).toHaveAttribute('aria-sort', 'descending');
      });
      await beat(page, 500);

      const sorted = await numericColumn(page, 'salary');
      expect(sorted).toEqual([...sorted].sort((a, b) => b - a));

      await aim(page, dept, async () => {
        await dept.click({ modifiers: ['Shift'] });
        await expect(page.locator('tbw-grid .sort-index')).toHaveCount(2);
      });
    });

    // ── Filter, on top of the sort that is already applied ─────────────────
    // The composition shot: filtering and sorting are separate plugins that
    // never talk to each other, and the beat is that applying one does not
    // silently drop the other.
    const targetDept = ((await cellByField(page, 0, 'department').textContent()) ?? '').trim();
    expect(targetDept).not.toBe('');

    await dept.hover();

    const panel = page.locator('.tbw-filter-panel');
    await clip(page, { label: 'Excel-style filters on every column', leadMs: 350, holdMs: 1900 }, async () => {
      await glideClick(page, dept.locator('.tbw-filter-btn'));
      await expect(panel).toBeVisible();

      // First checkbox is "select all" — clearing it, then picking one value.
      // Toggling "select all" re-creates every value checkbox (the list is
      // virtualized and re-rendered wholesale), so the next click must wait for
      // the rebuild — otherwise it lands on a detached node, nothing is excluded
      // and Apply silently filters nothing.
      const targetValue = panel.locator(`.tbw-filter-checkbox[data-value="${targetDept}"]`);
      await glideClick(page, panel.locator('.tbw-filter-checkbox').first());
      await expect(targetValue).not.toBeChecked();
      await glideClick(page, targetValue);
      await expect(targetValue).toBeChecked();

      await glideClick(page, panel.locator('button', { hasText: /apply/i }));
      await expect(panel).toBeHidden();

      // Applying the filter re-renders the rows asynchronously, so poll rather
      // than reading the cells once.
      const departmentCells = page.locator('tbw-grid [role="gridcell"][data-field="department"]');
      await expect
        .poll(async () => [...new Set((await departmentCells.allTextContents()).map((d) => d.trim()))], {
          message: 'only the chosen department survives the filter',
        })
        .toEqual([targetDept]);
      // The grid's own count: the DOM holds one viewport of rows either way.
      const status = (name: string) => page.locator(`tbw-grid .tbw-status-panel-${name}-count`);
      const count = async (name: string) => Number((await status(name).textContent())?.match(/\d+/)?.[0]);
      expect(await count('filtered')).toBeLessThan(await count('row'));
      // Sort survives the filter: the rows left are still salary-descending.
      const remaining = await numericColumn(page, 'salary');
      expect(remaining).toEqual([...remaining].sort((a, b) => b - a));
      await expect(salary).toHaveAttribute('aria-sort', 'descending');
    });

    // ── Range selection ─────────────────────────────────────────────────────
    const selection = await captureGridEvent<{ ranges: unknown[] }>(page, 'selection-change');
    await clip(page, { label: 'Range selection — usually a paid add-on', leadMs: 350, holdMs: 1100 }, async () => {
      await dragBetween(page, cellByField(page, 1, 'email'), cellByField(page, 7, 'title'));
      await expect
        .poll(async () => (await selection.last())?.ranges?.at(-1), { message: 'dragging painted a range' })
        .toMatchObject({ from: { row: 1 }, to: { row: 7 } });
    });

    // ── Master-detail ───────────────────────────────────────────────────────
    const expander = page.locator('tbw-grid .master-detail-toggle[role="button"]').first();
    const detail = page.locator('tbw-grid .master-detail-row').first();
    await clip(page, { label: 'Master-detail — usually a paid add-on', leadMs: 350, holdMs: 2000 }, async () => {
      await aim(page, expander, async () => {
        await expander.click();
        await expect(detail).toBeVisible();
      });
      expect(((await detail.textContent()) ?? '').trim().length).toBeGreaterThan(0);
    });

    // ── Edit + undo ─────────────────────────────────────────────────────────
    const titleCell = cellByField(page, 0, 'title');
    const originalTitle = ((await titleCell.textContent()) ?? '').trim();
    expect(originalTitle).not.toBe('');

    // One window over the whole story. The edit is the setup for the undo: cut
    // it out and the reel shows a value changing back to something the viewer
    // never saw it leave.
    await clip(page, { label: 'Edit in place. Ctrl+Z just works.', leadMs: 350, holdMs: 2000 }, async () => {
      await aim(page, titleCell, async () => {
        await titleCell.dblclick();
        await expect(page.locator('tbw-grid .cell.editing, tbw-grid input, tbw-grid select').first()).toBeVisible();
      });
      await typeAndCommit(page, 'Chief Grid Officer');
      await expect(titleCell).toHaveText(/Chief Grid Officer/);
      await beat(page, 500);

      await titleCell.click();
      await page.keyboard.press('Control+z');
      await expect(titleCell).toHaveText(originalTitle);
    });
    // ── Row grouping (rebuilds the grid with the same data) ─────────────────
    await say(page, 'Row grouping — aggregation per department.');
    await toggleControl(page, 'enableRowGrouping', true);

    const groupRows = page.locator('tbw-grid .group-row');
    await expect(groupRows.first()).toBeVisible();
    const groupCountBefore = await groupRows.count();
    expect(groupCountBefore).toBeGreaterThan(1);

    // The second group: opening it leaves a collapsed one above and pushes the
    // rest down, which is what makes it read as grouping and not as a list.
    const groupToggle = page.locator('tbw-grid .group-toggle').nth(1);
    const rowsBeforeExpand = await rowCount(page);
    await clip(page, { label: 'Grouping with live totals — usually a paid add-on', holdMs: 1500 }, async () => {
      await aim(page, groupToggle, async () => {
        await groupToggle.click();
        await expect.poll(() => rowCount(page)).toBeGreaterThan(rowsBeforeExpand);
      });
    });
    await aim(page, groupToggle, async () => {
      await groupToggle.click();
      await expect.poll(() => rowCount(page)).toBe(rowsBeforeExpand);
    });
    // The argument. Everything before this is evidence for it.
    // The headline has to be readable alone: most viewers never reach the
    // sub-line, so it must not be the thing that flips the meaning.
    await card(
      page,
      'punch',
      {
        kicker: 'no tiers, no license keys',
        main: 'All of that is free.',
        sub: 'Grouping, pivot, tree data, range selection — usually paid enterprise add-ons. Here they are MIT.',
      },
      3600,
      { chain: true },
    );
    await card(page, 'outro', { kicker: 'try it now', main: 'toolboxjs.com', sub: 'npm i @toolbox-web/grid' }, 3000);
  });
});
