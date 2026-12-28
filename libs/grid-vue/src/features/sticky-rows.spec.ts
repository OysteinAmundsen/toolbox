/**
 * A stuck row re-rendered outside the render window mounts its cell components only until their
 * content is copied; the teleports must not outlive that (#797).
 *
 * @vitest-environment happy-dom
 */
import '@toolbox-web/grid';
import type { DataGridElement } from '@toolbox-web/grid';
import { afterEach, expect, it } from 'vitest';
import { createApp, defineComponent, h, onMounted, onUnmounted, shallowRef, type App } from 'vue';
import TbwGrid from '../lib/TbwGrid.vue';
import './sticky-rows';

let app: App | undefined;
afterEach(() => {
  app?.unmount();
  document.body.innerHTML = '';
});

const makeRows = (prefix: string) =>
  Array.from({ length: 500 }, (_, i) => ({ id: `r${i}`, section: i % 100 === 0, name: `${prefix}-${i}` }));
const frames = async (count: number) => {
  for (let i = 0; i < count; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
};

it('disposes the cell teleports of a re-rendered stuck row', async () => {
  const mounted = new Set<{ readonly value: string }>();
  const shown = () => [...mounted].map(({ value }) => value);
  const Cell = defineComponent({
    props: { value: { type: String, required: true } },
    setup(props) {
      onMounted(() => mounted.add(props));
      onUnmounted(() => mounted.delete(props));
      return () => h('b', props.value);
    },
  });
  const rows = shallowRef(makeRows('old'));
  const columns = [{ field: 'name', renderer: ({ value }: { value: string }) => h(Cell, { value }) }];
  const gridConfig = { getRowId: (row: { id: string }) => row.id };
  const host = document.body.appendChild(document.createElement('div'));
  app = createApp({
    render: () => h(TbwGrid, { rows: rows.value, columns, gridConfig, stickyRows: { isSticky: 'section' } }),
  });
  app.mount(host);
  const grid = host.querySelector('tbw-grid') as DataGridElement;
  await grid.ready();
  await frames(4);
  const scroller = grid._virtualization.container as HTMLElement;
  for (const el of [grid._virtualization.viewportEl as HTMLElement, scroller]) {
    Object.defineProperty(el, 'clientHeight', { configurable: true, value: 280 });
  }
  await grid.forceLayout();
  scroller.scrollTop = 50 * grid._virtualization.rowHeight + 1;
  scroller.dispatchEvent(new Event('scroll'));
  await frames(4);

  rows.value = makeRows('new');
  await frames(6);

  expect(grid.querySelector('.tbw-sticky-row b')?.textContent).toBe('new-0');
  expect(shown()).toContain('new-50');
  expect(shown()).not.toContain('new-0');
});
