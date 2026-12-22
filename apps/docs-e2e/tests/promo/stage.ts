/**
 * The promo frame, shared by the three places that have to agree on it: the
 * recording config, the recorder in `./fixture`, and `tools/stitch-promo.ts`.
 *
 * Kept free of imports so the config can load it before `PW_PROMO_OVERLAY` is
 * set — `./overlay` reads that flag at module scope.
 */

/**
 * Width of the control rail, in CSS px. Scenes have to click the demo controls,
 * so the rail is parked in an overhang to the right of the delivered frame and
 * cropped off by the stitcher. The stage CSS in `./overlay` reserves the same
 * width.
 */
export const RAIL = 312;

/**
 * Height of the title band, in CSS px. A camera push-in holds it still and moves
 * only the stage below it. Matches `.tbw-promo-title` in `./overlay`.
 */
export const TITLE_BAND = 52;

/** The page as laid out: a deliberately small 1280x720 stage, plus the rail. */
export const VIEWPORT = { width: 1280 + RAIL, height: 720 };

/**
 * Device pixels per CSS px. Applied as a **browser flag**, never as Playwright's
 * `deviceScaleFactor`: with an emulated scale the screencast still delivers
 * CSS-px frames and pastes them into the corner of a larger canvas. 1.5 lands
 * the stage on exactly 1920x1080; 2 halves the captured frame rate.
 */
export const SCALE = 1.5;

/** The recording, in device pixels. */
export const CAPTURE = { width: VIEWPORT.width * SCALE, height: VIEWPORT.height * SCALE };

/** The delivered frame: the capture without its rail. */
export const FRAME = { width: 1920, height: 1080 };

export const FPS = 60;
