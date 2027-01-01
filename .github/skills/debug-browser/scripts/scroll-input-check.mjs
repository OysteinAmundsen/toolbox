// Per-frame scroll trace of wheel and keyboard input on a real grid built from dist/ (#1062).
// Prints, per input: the synchronous jump, frames that moved, blank frames, the end position and the
// first 20 per-frame offsets. Compare the native `scrollTo` smooth row (the browser setting) with the
// grid's inputs: with smooth scrolling on, a notched wheel / single key press should glide; touchpad
// wheel and held keys stay 1:1.
//   bun nx build grid
//   node .github/skills/debug-browser/scripts/scroll-input-check.mjs [--no-smooth] [--reduced]
// Synthetic WheelEvents carry `wheelDeltaY` to pose as a notch (-120) or a touchpad (-3 × deltaY);
// Playwright's `mouse.wheel` never animates, even on a native scroller, so it is no baseline.
import { chromium } from 'playwright';
import { openGridPage } from './dist-page.mjs';

const noSmooth = process.argv.includes('--no-smooth');
const browser = await chromium.launch({
  args: [noSmooth ? '--disable-smooth-scrolling' : '--enable-smooth-scrolling'],
});
const page = await openGridPage(browser, { reducedMotion: process.argv.includes('--reduced') });

/** Run one named input in the page, then sample the rows' scroll offset for 40 frames. */
const track = (action) =>
  page.evaluate(async (action) => {
    const grid = document.querySelector('tbw-grid');
    const faux = grid.querySelector('.faux-vscroll');
    const content = grid.querySelector('.tbw-grid-content');
    const key = (k, init = {}) =>
      grid.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
    const wheel = (deltaY, wheelDeltaY) => {
      const e = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true });
      // No WheelEvent init carries the legacy delta (Firefox ignores it): define it on the event.
      Object.defineProperty(e, 'wheelDeltaY', { value: wheelDeltaY });
      content.dispatchEvent(e);
    };
    const actions = {
      'native scrollTo smooth +300': () => faux.scrollTo({ top: faux.scrollTop + 300, behavior: 'smooth' }),
      'notched wheel 100': () => wheel(100, -120),
      'touchpad wheel 7': () => wheel(7, -21),
      PageDown: () => key('PageDown'),
      'ArrowDown held ×12': () => {
        for (let i = 0; i < 12; i++) key('ArrowDown', { repeat: i > 0 });
      },
      'Ctrl+End': () => key('End', { ctrlKey: true }),
    };
    const start = faux.scrollTop;
    actions[action]();
    const sync = Math.round(faux.scrollTop - start);
    const frames = [];
    let blank = 0;
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      frames.push(Math.round(faux.scrollTop - start));
      const vp = grid.querySelector('.rows-viewport').getBoundingClientRect();
      const hit = document.elementFromPoint(Math.max(0, vp.left) + 20, vp.top + vp.height / 2);
      if (!hit?.closest('.data-grid-row')) blank++;
    }
    const moving = frames.filter((v, i) => v !== (i ? frames[i - 1] : sync)).length;
    return `${action}: sync=${sync} framesMoving=${moving} blank=${blank} end=${frames.at(-1)} | ${frames.slice(0, 20).join(' ')}`;
  }, action);

const resetTop = async () => {
  await page.evaluate(() => (document.querySelector('tbw-grid .faux-vscroll').scrollTop = 0));
  await page.waitForTimeout(200);
};

for (const action of ['native scrollTo smooth +300', 'notched wheel 100', 'touchpad wheel 7']) {
  console.log(await track(action));
  await resetTop();
}
// Keyboard needs a focused cell.
await page.locator('.data-grid-row').nth(3).locator('.cell').nth(1).click();
await page.waitForTimeout(200);
for (const action of ['PageDown', 'ArrowDown held ×12', 'Ctrl+End']) console.log(await track(action));
console.log(
  'focused row after Ctrl+End:',
  await page.evaluate(() => document.querySelector('tbw-grid .cell-focus')?.closest('.data-grid-row')?.ariaRowIndex),
);
await browser.close();
