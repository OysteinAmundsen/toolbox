import { test as base } from '@playwright/test';
import { attachPromoTimeline, installOverlay, markPageStart, PROMO } from './overlay';
import { CAPTURE, FPS } from './stage';

/**
 * Test object for promo scenes.
 *
 * Promo specs must import `test` from here rather than from `@playwright/test`,
 * because the recording is made here and not by Playwright's `video` option:
 *
 * 1. **Quality.** `video` is fixed at 25 fps and a bitrate that smears text.
 *    `page.screencast` records the native frame at {@link FPS}.
 * 2. **Sync.** `video` never says when its first frame was written, so clip
 *    windows had to be guessed from the file length and landed up to a second
 *    early. Starting the screencast ourselves gives an exact zero.
 *
 * The `clip()` windows are attached next to the video as `promo-timeline`, which
 * is how the stitcher finds the money shots inside a multi-minute recording.
 *
 * All of it is skipped when `PW_PROMO_OVERLAY` is unset, so these specs behave
 * exactly like any other test in the normal CI run.
 */
export const test = base.extend({
  page: async ({ page }, use, testInfo) => {
    if (!PROMO) {
      await use(page);
      return;
    }
    await installOverlay(page);
    const video = testInfo.outputPath('video.webm');
    await page.screencast.start({ path: video, size: CAPTURE, fps: FPS, quality: 92 });
    markPageStart(page);
    try {
      await use(page);
    } finally {
      await page.screencast.stop();
      await attachPromoTimeline(page, testInfo);
      await testInfo.attach('video', { contentType: 'video/webm', path: video });
    }
  },
});

export { expect } from '@playwright/test';
