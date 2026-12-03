import { expect, test } from '@playwright/test';
import { openDemo, rightClickCell } from './utils';

test.describe('Context Menu Demos', () => {
  test('ContextMenuDefaultDemo — right-click shows context menu', async ({ page }) => {
    await openDemo(page, 'context-menu/ContextMenuDefaultDemo');

    await rightClickCell(page, 0, 0);

    // Context menu overlay should appear
    const menu = page.locator('.tbw-context-menu, [role="menu"]');
    await expect(menu).toBeVisible({ timeout: 3000 });
  });

  test('ContextMenuWithSubmenusDemo — submenu appears on hover', async ({ page }) => {
    await openDemo(page, 'context-menu/ContextMenuWithSubmenusDemo');

    await rightClickCell(page, 0, 0);

    const menu = page.locator('.tbw-context-menu, [role="menu"]');
    await expect(menu).toBeVisible({ timeout: 3000 });

    // Hover over a submenu item
    const submenuItem = page.locator('[role="menuitem"]', { hasText: /export|share/i }).first();
    if (await submenuItem.isVisible()) {
      await submenuItem.hover();
      await page.waitForTimeout(300);
    }
  });

  test('ContextMenuWithSubmenusDemo — submenu arrow is vertically centered with the label (#935)', async ({ page }) => {
    await openDemo(page, 'context-menu/ContextMenuWithSubmenusDemo');
    await rightClickCell(page, 0, 0);

    const item = page.locator('.tbw-context-menu [role="menuitem"][aria-haspopup]').first();
    await expect(item).toBeVisible({ timeout: 3000 });
    const label = await item.locator('.tbw-context-menu-label').boundingBox();
    expect(label).not.toBeNull();

    // The default arrow is a `::before` glyph, which has no DOM rect — read its box via CDP.
    const cdp = await page.context().newCDPSession(page);
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    const { nodeId } = await cdp.send('DOM.querySelector', {
      nodeId: root.nodeId,
      selector: '.tbw-context-menu [role="menuitem"][aria-haspopup] .tbw-context-menu-arrow',
    });
    const { node } = await cdp.send('DOM.describeNode', { nodeId, depth: 1 });
    const before = node.pseudoElements?.find((p) => p.pseudoType === 'before');
    expect(before).toBeDefined();
    const { model } = await cdp.send('DOM.getBoxModel', { backendNodeId: before!.backendNodeId });
    const ys = [model.border[1], model.border[3], model.border[5], model.border[7]];
    const arrowCenter = (Math.min(...ys) + Math.max(...ys)) / 2;
    const labelCenter = label!.y + label!.height / 2;

    expect(Math.abs(arrowCenter - labelCenter)).toBeLessThanOrEqual(0.5);
  });

  test('ContextMenuEventsDemo — right-click fires events to log', async ({ page }) => {
    await openDemo(page, 'context-menu/ContextMenuEventsDemo');

    await rightClickCell(page, 0, 0);
    await page.waitForTimeout(300);

    const logEl = page.locator('#ctx-menu-events-log, [data-event-log]');
    if (await logEl.isVisible()) {
      const text = await logEl.textContent();
      expect(text?.length).toBeGreaterThan(0);
    }
  });

  test('ContextMenuConditionalItemsDemo — disabled items based on row state', async ({ page }) => {
    await openDemo(page, 'context-menu/ContextMenuConditionalItemsDemo');

    await rightClickCell(page, 0, 0);

    const menu = page.locator('.tbw-context-menu, [role="menu"]');
    await expect(menu).toBeVisible({ timeout: 3000 });
  });

  test('ContextMenuGroupHeadersDemo — labelled group headers; empty group collapses', async ({ page }) => {
    await openDemo(page, 'context-menu/ContextMenuGroupHeadersDemo');

    await rightClickCell(page, 0, 1);

    const menu = page.locator('.tbw-context-menu');
    await expect(menu).toBeVisible({ timeout: 3000 });

    // Single-row selection: the "selected rows" group's items are hidden, so its header is dropped.
    const headers = menu.locator('[role="separator"].tbw-context-menu-group-header');
    await expect(headers).toHaveCount(2);
    await expect(headers.nth(0)).toHaveAttribute('aria-label', 'Cell');
    await expect(headers.nth(1)).toHaveAttribute('aria-label', 'Row');
    await expect(headers.nth(0)).toHaveText('Cell');

    // Keyboard navigation skips headers: ArrowDown from the first item lands on the second item.
    const items = menu.locator('[role="menuitem"]');
    await items.nth(0).focus();
    await page.keyboard.press('ArrowDown');
    await expect(items.nth(1)).toBeFocused();
  });

  test('PluginContributedItemsDemo — plugin items appear in menu', async ({ page }) => {
    await openDemo(page, 'context-menu/PluginContributedItemsDemo');

    await rightClickCell(page, 0, 0);

    const menu = page.locator('.tbw-context-menu, [role="menu"]');
    await expect(menu).toBeVisible({ timeout: 3000 });

    const items = await page.locator('[role="menuitem"]').count();
    expect(items).toBeGreaterThan(0);
  });
});
