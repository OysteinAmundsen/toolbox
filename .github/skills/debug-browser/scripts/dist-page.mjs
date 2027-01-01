// Shared page fixture for the browser scripts (debug-browser, bundle-check/css-parity): serves the
// built `dist/libs/grid` at http://grid.test/ with an import map for `@toolbox-web/grid`.
// `openGridPage` also mounts a 12-column grid (5000 rows by default), 400 px tall, in a page that can itself scroll (3000 px
// body), so "the page moved" is observable. Run `bun nx build grid` first.
import { existsSync, readFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';

const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json' };

/** Route http://grid.test/ to `dist/libs/grid` (`/` = an empty `<tbw-grid>` page) and open it. */
export async function serveDist(page, { dir = 'ltr', style = 'tbw-grid{height:400px;display:block}' } = {}) {
  const dist = resolve('dist/libs/grid');
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.route('http://grid.test/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/') {
      return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><html dir="${dir}"><head>
<script type="importmap">{"imports":{"@toolbox-web/grid":"/index.js"}}</script>
<style>body{margin:0;font-family:sans-serif} ${style}</style>
</head><body><tbw-grid></tbw-grid></body></html>`,
      });
    }
    const file = resolve(dist, '.' + url.pathname);
    if (!existsSync(file)) return route.fulfill({ status: 404, body: 'not found: ' + file });
    return route.fulfill({ contentType: MIME[extname(file)] ?? 'application/octet-stream', body: readFileSync(file) });
  });
  await page.goto('http://grid.test/');
}

/** Open a page with a ready grid (`rows`, default 5000, ~28 px each). `dir: 'rtl'` mirrors it. */
export async function openGridPage(browser, { dir = 'ltr', reducedMotion = false, rows = 5000 } = {}) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  if (reducedMotion) await page.emulateMedia({ reducedMotion: 'reduce' });
  await serveDist(page, { dir, style: 'body{height:3000px} tbw-grid{height:400px;display:block}' });
  await page.addScriptTag({
    type: 'module',
    content: `
import '/index.js';
const grid = document.querySelector('tbw-grid');
grid.gridConfig = { columns: Array.from({ length: 12 }, (_, i) => ({ field: 'c' + i, header: 'C' + i, width: 140 })) };
grid.rows = Array.from({ length: ${rows} }, (_, r) => Object.fromEntries(Array.from({ length: 12 }, (_, i) => ['c' + i, r + ':' + i])));
await grid.ready();
await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
window.__ready = true;`,
  });
  await page.waitForFunction(() => window.__ready === true);
  return page;
}
