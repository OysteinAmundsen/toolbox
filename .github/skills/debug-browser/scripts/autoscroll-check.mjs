// Middle-click autoscroll across engines on a real grid built from dist/ (#1062): press the middle
// button over the rows, move down/diagonally, then back up, and report the rows' scroll position, the
// page's scrollY, the `data-autoscroll` cover and the focused element at each step. Rows must move, the
// page must not, focus must not change, and the cover must be gone after the ending click.
// `--pref-off` turns Firefox autoscroll off (nothing may happen). Chromium needs the full build
// (`channel: 'chromium'`): the headless shell has no autoscroll.
//   bun nx build grid
//   node .github/skills/debug-browser/scripts/autoscroll-check.mjs [chromium|firefox|webkit] [startPx] [--rtl] [--pref-off] [--click]
import * as pw from 'playwright';
import { openGridPage } from './dist-page.mjs';

const engine = process.argv[2] ?? 'chromium';
const start = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? 3000);
const prefOff = process.argv.includes('--pref-off');
// --click: click-then-move (release before moving) instead of hold-and-drag.
const clickMode = process.argv.includes('--click');
const options =
  engine === 'chromium'
    ? { channel: 'chromium' }
    : engine === 'firefox'
      ? { firefoxUserPrefs: { 'general.autoScroll': !prefOff, 'middlemouse.paste': false } }
      : {};
const browser = await pw[engine].launch(options);
// Rows are ~28 px: size the grid so the requested start depth is reachable.
const page = await openGridPage(browser, {
  dir: process.argv.includes('--rtl') ? 'rtl' : 'ltr',
  rows: Math.max(5000, Math.ceil(start / 20)),
});

const state = () =>
  page.evaluate(() => {
    const g = document.querySelector('tbw-grid');
    return {
      top: Math.round(g.querySelector('.faux-vscroll').scrollTop),
      left: Math.round(g.querySelector('.tbw-scroll-area').scrollLeft),
      pageY: scrollY,
      cover: g.querySelector('.rows-viewport').dataset.autoscroll ?? null,
      focus: document.activeElement?.tagName,
      // Under the pointer at (500, 250): a cell means the cover is not intercepting.
      hit: document.elementFromPoint(500, 250)?.className,
    };
  });

await page.evaluate((s) => (document.querySelector('tbw-grid .faux-vscroll').scrollTop = s), start);
await page.waitForTimeout(150);
const before = await state();
if (before.top !== start) {
  console.error(`start=${start} was clamped to ${before.top}: the fixture is too short`);
  process.exit(1);
}
await page.mouse.move(500, 250);
await page.mouse.down({ button: 'middle' });
// Moving within one frame of the press can hand autoscroll to the page (Chromium).
await page.waitForTimeout(50);
if (clickMode) await page.mouse.up({ button: 'middle' });
await page.mouse.move(560, 400, { steps: 8 });
await page.waitForTimeout(700);
const down = await state();
await page.mouse.move(500, 250, { steps: 8 });
await page.mouse.move(420, 100, { steps: 8 });
await page.waitForTimeout(700);
const up = await state();
if (!clickMode) await page.mouse.up({ button: 'middle' });
const released = await state();
await page.mouse.click(500, 250); // ends autoscroll
await page.waitForTimeout(100);
console.log(engine, `start=${start}`, JSON.stringify({ before, down, up, released, after: await state() }));
await browser.close();
