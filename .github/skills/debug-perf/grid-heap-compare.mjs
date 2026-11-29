#!/usr/bin/env node
/**
 * Retained-heap + operation-timing comparison: @toolbox-web/grid vs AG Grid Community.
 *
 * Measures, per row count, in headless Chromium via CDP:
 *   - retained heap (after 3x forced GC) on top of the row data: mounted, after sort,
 *     after the first `getRow()` (builds the lazy row-ID map)
 *   - wall time (call → next frame) of a same-content `gridConfig` reassignment
 *   - a sort sequence that switches columns and flips direction, with first-row
 *     postconditions so a "fast" number can't come from a no-op
 *
 * Usage (repo root, after `bun nx build grid`):
 *   node .github/skills/debug-perf/grid-heap-compare.mjs [--sizes 100000,1000000] [--no-ag | --only-ag]
 *
 * AG Grid is loaded from the public jsDelivr CDN (same source as the docs comparison page).
 * Heap numbers are V8 `usedSize` deltas — compare sides within one run, never across machines.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const { chromium } = createRequire(`${repoRoot}package.json`)('playwright');
const GRID_JS = readFileSync(`${repoRoot}dist/libs/grid/index.js`, 'utf8');

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
};
const SIZES = (arg('--sizes') ?? '100000,1000000').split(',').map(Number);
const KINDS = process.argv.includes('--only-ag')
  ? ['ag-grid']
  : process.argv.includes('--no-ag')
    ? ['toolbox']
    : ['toolbox', 'ag-grid'];
const COLS = ['id', 'name', 'dept', 'salary', 'active'];
const SORT_SEQUENCE = [
  ['salary', 'asc'],
  ['salary', 'desc'],
  ['name', 'asc'],
  ['salary', 'asc'],
  ['name', 'desc'],
];

const mb = (b) => (b / 1048576).toFixed(1);

async function heap(cdp) {
  for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
  return (await cdp.send('Runtime.getHeapUsage')).usedSize;
}

/** Two rAFs + a macrotask: the scheduler flush and paint have both happened. */
const settle = (page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 300)))));

async function run(kind, n) {
  const log = (step) => console.error(`[${kind} ${n}] ${step}`);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    await page.route('http://bench.local/**', (route) =>
      route.request().url().endsWith('/grid.js')
        ? route.fulfill({ contentType: 'text/javascript', body: GRID_JS })
        : route.fulfill({
            contentType: 'text/html',
            body: '<!doctype html><body><div id="host" style="height:600px;width:1100px"></div></body>',
          }),
    );
    await page.goto('http://bench.local/');
    if (kind === 'toolbox') await page.addScriptTag({ url: 'http://bench.local/grid.js', type: 'module' });
    else
      await page.addScriptTag({ url: 'https://cdn.jsdelivr.net/npm/ag-grid-community/dist/ag-grid-community.min.js' });
    const cdp = await page.context().newCDPSession(page);

    await page.evaluate((n) => {
      const rows = new Array(n);
      for (let i = 0; i < n; i++)
        rows[i] = {
          id: i,
          name: 'Name ' + i,
          dept: 'D' + (i % 17),
          salary: (i * 7919) % 100000,
          active: (i & 1) === 0,
        };
      window.rows = rows;
    }, n);
    const base = await heap(cdp);
    log('data ready');

    await page.evaluate(
      async ({ kind, cols }) => {
        const columns = cols.map((f) => ({ field: f, sortable: true }));
        if (kind === 'toolbox') {
          await customElements.whenDefined('tbw-grid');
          const g = document.createElement('tbw-grid');
          g.style.height = '600px';
          document.getElementById('host').appendChild(g);
          g.gridConfig = { columns };
          g.rows = window.rows;
          window.adapter = {
            sort: (f, d) => g.sort(f, d),
            first: (f) => g._rows[0][f],
            count: () => g._rows.length,
            reassignConfig: () => (g.gridConfig = { ...g.gridConfig }),
            getRow: (id) => g.getRow(id),
          };
        } else {
          const api = agGrid.createGrid(document.getElementById('host'), {
            columnDefs: columns,
            rowData: window.rows,
            getRowId: (p) => String(p.data.id),
          });
          window.adapter = {
            sort: (f, d) => api.applyColumnState({ state: [{ colId: f, sort: d }], defaultState: { sort: null } }),
            first: (f) => api.getDisplayedRowAtIndex(0).data[f],
            count: () => api.getDisplayedRowCount(),
            reassignConfig: null,
            getRow: (id) => api.getRowNode(id),
          };
        }
      },
      { kind, cols: COLS },
    );
    await settle(page);
    const modelRows = await page.evaluate(() => window.adapter.count());
    if (modelRows !== n) throw new Error(`${kind}: expected ${n} model rows, got ${modelRows}`);
    const mounted = await heap(cdp);
    log('mounted');

    const sorts = await page.evaluate(async (seq) => {
      const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
      const out = [];
      for (const [f, d] of seq) {
        const t0 = performance.now();
        window.adapter.sort(f, d);
        await frame();
        out.push({ step: `${f}/${d}`, ms: Math.round(performance.now() - t0), first: window.adapter.first(f) });
      }
      return out;
    }, SORT_SEQUENCE);
    for (const s of sorts) {
      const ok = s.step.endsWith('/asc') ? s.first === (s.step.startsWith('name') ? 'Name 0' : 0) : true;
      if (!ok) throw new Error(`${kind}: sort ${s.step} postcondition failed (first=${s.first})`);
    }
    await settle(page);
    const sorted = await heap(cdp);
    log('sorted');

    let cfgReassign = 'n/a';
    if (kind === 'toolbox') {
      const ms = await page.evaluate(async () => {
        const t0 = performance.now();
        window.adapter.reassignConfig();
        await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
        return Math.round(performance.now() - t0);
      });
      cfgReassign = `${ms} ms`;
      await settle(page);
    }

    // Return nothing: Playwright would serialise an AG RowNode's whole object graph.
    await page.evaluate(() => void window.adapter.getRow('42'));
    const byId = await heap(cdp);

    return {
      row: {
        kind,
        rows: n,
        dataMB: mb(base),
        mountedMB: mb(mounted - base),
        afterSortMB: mb(sorted - base),
        afterGetRowMB: mb(byId - base),
        cfgReassign,
      },
      sorts: Object.fromEntries(sorts.map((s, i) => [`${i + 1}:${s.step}`, s.ms])),
    };
  } finally {
    await browser.close();
  }
}

const heapRows = [];
const sortRows = [];
for (const n of SIZES) {
  for (const kind of KINDS) {
    const { row, sorts } = await run(kind, n);
    heapRows.push(row);
    sortRows.push({ kind, rows: n, ...sorts });
  }
}
console.log('Retained heap on top of row data (MB) + same-content gridConfig reassignment:');
console.table(heapRows);
console.log('Sort sequence, ms from call to next frame (order matters — each step sorts the previous output):');
console.table(sortRows);
