/**
 * Integration tests for TbwGrid that verify the runtime plumbing the
 * wrapper component is responsible for:
 *
 * 1. Mounting `<TeleportManager>` and registering it via `setTeleportManager`
 *    so cell/editor/detail/tool-panel renderers preserve the parent Vue
 *    context tree (provide/inject, Pinia, Router, i18n) instead of falling
 *    back to an isolated `createApp()` tree.
 * 2. Calling the grid's post-mount refresh hooks so framework children
 *    that mount after the grid's first light-DOM scan are picked up.
 *
 * @vitest-environment happy-dom
 */
import { BaseGridPlugin, DataGridElement } from '@toolbox-web/grid';
import { registerFeature } from '@toolbox-web/grid/features/registry';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, defineComponent, h, inject, KeepAlive, nextTick, reactive, ref, type App } from 'vue';
import '../features/editing';
import '../features/filtering';
import '../features/master-detail';
import '../features/selection';
import { useGridSelection } from '../features/selection';
import '../features/server-side';
import TbwGrid from './TbwGrid.vue';
import TbwGridColumn from './TbwGridColumn.vue';
import { clearFeaturePropKeys, getFeaturePropKeys, registerFeaturePropKey } from './feature-prop-keys';
import type { FeatureName } from './feature-registry';
import { GridTypeProvider } from './grid-type-registry';
import { getTeleportManager, renderToContainer } from './teleport-bridge';
import { resolveGridTarget, useGrid, type GridTargetSource } from './use-grid';

declare module '@toolbox-web/grid' {
  interface FeatureConfig<TRow> {
    auditFeature?: { prefix: string; options?: { label: string }; row?: TRow } | false;
  }
}

class AuditPlugin extends BaseGridPlugin<{ prefix: string; options?: { label: string } }> {
  readonly name = 'auditFeature';
}

describe('TbwGrid integration', () => {
  let mountEl: HTMLElement;
  let app: App;
  let featureKeys: readonly FeatureName[];

  beforeEach(() => {
    featureKeys = getFeaturePropKeys();
    mountEl = document.createElement('div');
    document.body.appendChild(mountEl);
  });

  afterEach(() => {
    try {
      app?.unmount();
    } catch {
      /* ignore */
    }
    clearFeaturePropKeys();
    featureKeys.forEach(registerFeaturePropKey);
    document.body.innerHTML = '';
  });

  it('shares one module-level adapter across grid instances and never re-registers it (#835)', async () => {
    const mountGrids = async () => {
      app = createApp({
        setup() {
          return () => [h(TbwGrid, { rows: [] }), h(TbwGrid, { rows: [] })];
        },
      });
      app.mount(mountEl);
      await nextTick();
      await nextTick();
      return Array.from(mountEl.querySelectorAll('tbw-grid')) as Array<HTMLElement & { __frameworkAdapter?: unknown }>;
    };

    const [first, second] = await mountGrids();
    const adapterCount = DataGridElement.getAdapters().length;
    expect(first.__frameworkAdapter).toBeDefined();
    expect(second.__frameworkAdapter).toBe(first.__frameworkAdapter);
    expect(DataGridElement.getAdapters()).toContain(first.__frameworkAdapter);

    app.unmount();
    const [remounted] = await mountGrids();

    expect(remounted.__frameworkAdapter).toBe(first.__frameworkAdapter);
    expect(DataGridElement.getAdapters().length).toBe(adapterCount);
  });

  it('should mount a TeleportManager and register it on the grid element', async () => {
    app = createApp({
      setup() {
        return () => h(TbwGrid, { rows: [] });
      },
    });
    app.mount(mountEl);

    // Wait for component lifecycle
    await nextTick();
    await nextTick();

    const gridEl = mountEl.querySelector('tbw-grid') as HTMLElement | null;
    expect(gridEl).not.toBeNull();

    const tm = getTeleportManager(gridEl!);
    expect(tm).not.toBeNull();
    expect(typeof tm!.renderTeleport).toBe('function');
  });

  it('renders an earlier reactive rows array passed back after a value-only update (#1080)', async () => {
    type Row = { id: number; name: string };
    const original: Row[] = [{ id: 1, name: 'orig' }];
    const rows = ref<Row[]>(original);
    app = createApp({
      setup() {
        return () =>
          h(TbwGrid, {
            rows: rows.value,
            gridConfig: {
              columns: [
                { field: 'id', header: 'ID' },
                { field: 'name', header: 'Name' },
              ],
              getRowId: (row: Row) => String(row.id),
            },
          });
      },
    });
    app.mount(mountEl);
    const renderedRows = () => [...mountEl.querySelectorAll('.data-grid-row')].map((row) => row.textContent);
    await vi.waitFor(() => expect(renderedRows()).toEqual(['1orig']));
    const held = rows.value;

    rows.value = [{ id: 1, name: 'optimistic' }];
    await vi.waitFor(() => expect(renderedRows()).toEqual(['1optimistic']));
    expect(held[0].name).toBe('orig');

    rows.value = held;
    await vi.waitFor(() => expect(renderedRows()).toEqual(['1orig']));
  });

  it('keeps each grid on its own GridTypeProvider when sibling grids use different providers (#957)', async () => {
    const rows = [{ id: 1, price: 5 }];
    const columns = [{ field: 'price', type: 'money' }];
    const grid = () => h(TbwGrid, { rows, columns });
    const provided = (prefix: string) =>
      h(GridTypeProvider, { defaults: { money: { format: (v: unknown) => `${prefix} ${v}` } } }, { default: grid });
    app = createApp({
      setup: () => () => [
        h('div', { class: 'a' }, [provided('AAA')]),
        h('div', { class: 'b' }, [provided('BBB')]),
        h('div', { class: 'c' }, [grid()]),
      ],
    });
    app.mount(mountEl);

    const text = (cls: string) => mountEl.querySelector(`.${cls} tbw-grid`)?.textContent ?? '';
    await vi.waitFor(() => {
      expect(text('a')).toContain('AAA 5');
      expect(text('b')).toContain('BBB 5');
    });
    // Re-render every grid after all three have synced their (shared) adapter.
    mountEl.querySelectorAll<DataGridElement>('tbw-grid').forEach((el) => (el.rows = [{ id: 1, price: 6 }]));
    await vi.waitFor(() => {
      expect(text('a')).toContain('AAA 6');
      expect(text('b')).toContain('BBB 6');
      expect(text('c')).toContain('6');
    });
    expect(text('a')).not.toContain('BBB');
    expect(text('c')).not.toMatch(/AAA|BBB/);
  });

  it.each([false, undefined])('removes the last feature when filtering becomes %s', async (disabled) => {
    const filtering = ref<boolean | undefined>(true);
    app = createApp({
      setup: () => () => h(TbwGrid, { rows: [{ name: 'Alice' }], filtering: filtering.value }),
    });

    app.mount(mountEl);
    const grid = mountEl.querySelector('tbw-grid') as DataGridElement;
    await vi.waitFor(() => expect(grid.getPluginByName('filtering')).toBeDefined());

    filtering.value = disabled;
    await nextTick();
    await vi.waitFor(() => expect(grid.getPluginByName('filtering')).toBeUndefined());
  });

  describe('column slots stay within their grid (#837)', () => {
    const rows = [{ id: 1, status: 'active' }];
    const cellText = (selector: string) =>
      Array.from(mountEl.querySelectorAll(`${selector} [role="gridcell"]`), (cell) => cell.textContent);
    const slottedGrid = () =>
      h(TbwGrid, { key: 'slotted', class: 'slotted', rows, editing: 'dblclick' }, () =>
        h(
          TbwGridColumn,
          { field: 'status', editable: true },
          { cell: (ctx: { value: unknown }) => h('b', `custom:${ctx.value}`), editor: () => h('input') },
        ),
      );
    const plainGrid = () =>
      h(TbwGrid, { key: 'plain', class: 'plain', rows }, () => h(TbwGridColumn, { field: 'status' }));

    it('renders a plain same-named column in a grid mounted after the slotted grid unmounted', async () => {
      const showSlotted = ref(true);
      app = createApp({ render: () => h('div', [showSlotted.value ? slottedGrid() : plainGrid()]) });
      app.mount(mountEl);
      await vi.waitFor(() => expect(cellText('.slotted')).toEqual(['custom:active']));

      showSlotted.value = false;

      await vi.waitFor(() => expect(cellText('.plain')).toEqual(['active']));
    });

    it('renders a plain same-named column next to a mounted slotted grid', async () => {
      app = createApp({ render: () => h('div', [slottedGrid(), plainGrid()]) });
      app.mount(mountEl);

      await vi.waitFor(() => {
        expect(cellText('.slotted')).toEqual(['custom:active']);
        expect(cellText('.plain')).toEqual(['active']);
      });
    });
  });

  it('preserves feature plugin and filtering state across unrelated parent re-renders', async () => {
    const rows = ref([
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ]);
    const extra = ref('first');
    const filteringConfig = ref({ debounceMs: 50 });
    app = createApp({
      setup: () => () =>
        h(TbwGrid, {
          rows: rows.value,
          gridConfig: {
            getRowId: (row: { id: number }) => String(row.id),
          },
          selection: 'row',
          filtering: { debounceMs: filteringConfig.value.debounceMs },
          'data-extra': extra.value,
        }),
    });

    app.mount(mountEl);
    const grid = mountEl.querySelector('tbw-grid') as DataGridElement;
    await vi.waitFor(() => expect(grid.getPluginByName('selection')).toBeDefined());
    await vi.waitFor(() => expect(grid.getPluginByName('filtering')).toBeDefined());

    const selectionBefore = grid.getPluginByName('selection');
    const filteringBefore = grid.getPluginByName('filtering');

    extra.value = 'second';
    await nextTick();
    await nextTick();

    expect(grid.getPluginByName('selection')).toBe(selectionBefore);
    expect(grid.getPluginByName('filtering')).toBe(filteringBefore);

    rows.value = [
      { id: 1, name: 'Alice updated' },
      { id: 2, name: 'Bob updated' },
    ];
    await nextTick();
    await nextTick();

    expect(grid.getPluginByName('selection')).toBe(selectionBefore);
    expect(grid.getPluginByName('filtering')).toBe(filteringBefore);
  });

  it('keeps feature plugins when a parent re-render passes a new inline callback (#824)', async () => {
    const extra = ref('first');
    app = createApp({
      setup: () => () =>
        h(TbwGrid, {
          rows: [{ id: 1, name: 'Alice' }],
          selection: { mode: 'row', isSelectable: () => extra.value !== 'none' },
          filtering: true,
          'data-extra': extra.value,
        }),
    });

    app.mount(mountEl);
    const grid = mountEl.querySelector('tbw-grid') as DataGridElement;
    await vi.waitFor(() => expect(grid.getPluginByName('selection')).toBeDefined());
    const selectionBefore = grid.getPluginByName('selection');
    const filteringBefore = grid.getPluginByName('filtering');
    const requestRender = vi.spyOn(grid, 'requestRender');

    extra.value = 'none';
    await nextTick();
    await nextTick();

    expect(grid.getPluginByName('selection')).toBe(selectionBefore);
    expect(grid.getPluginByName('filtering')).toBe(filteringBefore);
    expect(selectionBefore!.resolvedConfig.isSelectable?.({ id: 1, name: 'Alice' }, 0)).toBe(false);
    expect(requestRender).toHaveBeenCalled();
  });

  it('uses a callback assigned in place on a reactive feature config (#824)', async () => {
    // `mode` is a ref inside the reactive config: the adapter's copy must see the unwrapped value.
    const selection = reactive({ mode: ref<'row'>('row'), isSelectable: () => true });
    app = createApp({ setup: () => () => h(TbwGrid, { rows: [{ id: 1, name: 'Alice' }], selection }) });

    app.mount(mountEl);
    const grid = mountEl.querySelector('tbw-grid') as DataGridElement;
    await vi.waitFor(() => expect(grid.getPluginByName('selection')).toBeDefined());
    const plugin = grid.getPluginByName('selection');
    expect(plugin!.resolvedConfig.mode).toBe('row');
    const requestRender = vi.spyOn(grid, 'requestRender');

    selection.isSelectable = () => false;
    await nextTick();
    await nextTick();

    expect(grid.getPluginByName('selection')).toBe(plugin);
    expect(plugin!.resolvedConfig.isSelectable?.({ id: 1, name: 'Alice' }, 0)).toBe(false);
    expect(requestRender).toHaveBeenCalled();
  });

  it('re-renders an open detail panel when an inline renderer changes (#824)', async () => {
    const label = ref<string | null>(null);
    const rows = [{ id: 1, name: 'Alice' }];
    const columns = [{ field: 'name' }];
    app = createApp({
      setup: () => () => {
        const text = label.value;
        return h(TbwGrid, {
          rows,
          columns,
          masterDetail: {
            detailRenderer: (row: { name: string }) => (text ? h('b', `${text} ${row.name}`) : null),
          },
        });
      },
    });

    app.mount(mountEl);
    const grid = mountEl.querySelector('tbw-grid') as DataGridElement;
    await vi.waitFor(() => expect(grid.getPluginByName('masterDetail')).toBeDefined());
    const plugin = grid.getPluginByName('masterDetail')!;
    plugin.expand(0);
    await vi.waitFor(() => expect(mountEl.querySelector('.master-detail-cell')).not.toBeNull());
    label.value = 'first';
    await vi.waitFor(() => expect(mountEl.textContent).toContain('first Alice'));

    label.value = 'second';
    await vi.waitFor(() => expect(mountEl.textContent).toContain('second Alice'));
    expect(grid.getPluginByName('masterDetail')).toBe(plugin);
    expect(plugin.isExpanded(0)).toBe(true);
    label.value = null;
    await vi.waitFor(() => expect(mountEl.textContent).not.toContain('second Alice'));
    label.value = 'third';
    await vi.waitFor(() => expect(mountEl.textContent).toContain('third Alice'));
  });

  it('recreates a server-side feature plugin when its class-based data source instance changes', async () => {
    class DataSourceA {
      kind = 'a';
    }
    class DataSourceB {
      kind = 'b';
    }
    const dataSource = ref(new DataSourceA());
    app = createApp({
      setup: () => () =>
        h(TbwGrid, {
          rows: [],
          serverSide: { dataSource: dataSource.value },
        }),
    });

    app.mount(mountEl);
    const grid = mountEl.querySelector('tbw-grid') as DataGridElement;
    await vi.waitFor(() => expect(grid.getPluginByName('serverSide')).toBeDefined());
    const first = grid.getPluginByName('serverSide');

    dataSource.value = new DataSourceB() as DataSourceA;
    await nextTick();
    await vi.waitFor(() => expect(grid.getPluginByName('serverSide')).not.toBe(first));
  });

  it('uses registered third-party feature attributes without forwarding them to the DOM', async () => {
    const factory = vi.fn(
      (config: { prefix: string; options?: { label: string } } | false | undefined) => new AuditPlugin(config || {}),
    );
    registerFeature('auditFeature', factory, { override: true });
    registerFeaturePropKey('auditFeature');
    const original = reactive({ prefix: 'first' });
    const config = ref<{ prefix: string; options?: { label: string } } | false>(original);
    const extra = ref('kept');
    app = createApp({
      components: { TbwGrid },
      setup: () => ({ config, extra }),
      template: '<TbwGrid :audit-feature="config" :data-extra="extra" />',
    });
    app.mount(mountEl);
    const grid = mountEl.querySelector('tbw-grid') as DataGridElement;
    await vi.waitFor(() => expect(factory).toHaveBeenCalledWith({ prefix: 'first' }));
    expect(grid.getAttribute('audit-feature')).toBeNull();
    expect(grid.getAttribute('data-extra')).toBe('kept');
    expect(grid.getPluginByName('auditFeature')).toBeDefined();

    config.value = { prefix: 'second', options: { label: 'initial' } };
    await vi.waitFor(() =>
      expect((grid.getPluginByName('auditFeature') as AuditPlugin | undefined)?.resolvedConfig.prefix).toBe('second'),
    );
    const callsAfterReplacement = factory.mock.calls.length;
    original.prefix = 'obsolete';
    await nextTick();
    expect(factory).toHaveBeenCalledTimes(callsAfterReplacement);

    const callsBeforeMutation = factory.mock.calls.length;
    config.value.prefix = 'third';
    await vi.waitFor(() => expect(factory.mock.calls.length).toBeGreaterThan(callsBeforeMutation));
    await vi.waitFor(() =>
      expect((grid.getPluginByName('auditFeature') as AuditPlugin | undefined)?.resolvedConfig.prefix).toBe('third'),
    );

    const callsBeforeNestedMutation = factory.mock.calls.length;
    config.value.options!.label = 'updated';
    await vi.waitFor(() => expect(factory.mock.calls.length).toBeGreaterThan(callsBeforeNestedMutation));
    await vi.waitFor(() =>
      expect((grid.getPluginByName('auditFeature') as AuditPlugin | undefined)?.resolvedConfig.options?.label).toBe(
        'updated',
      ),
    );

    const calls = factory.mock.calls.length;
    extra.value = 'changed';
    await nextTick();
    expect(grid.getAttribute('data-extra')).toBe('changed');
    expect(factory).toHaveBeenCalledTimes(calls);

    config.value = false;
    await vi.waitFor(() => expect(grid.getPluginByName('auditFeature')).toBeUndefined());
  });

  it('accepts camel-case feature attributes and removes a feature when its attribute is removed', async () => {
    const factory = vi.fn(() => new AuditPlugin());
    registerFeature('auditFeature', factory, { override: true });
    registerFeaturePropKey('auditFeature');
    const enabled = ref(true);
    app = createApp({
      setup: () => () => h(TbwGrid, enabled.value ? { auditFeature: { prefix: 'camel' } } : {}),
    });
    app.mount(mountEl);
    const grid = mountEl.querySelector('tbw-grid') as DataGridElement;
    await vi.waitFor(() => expect(grid.getPluginByName('auditFeature')).toBeDefined());
    expect(factory).toHaveBeenCalledWith({ prefix: 'camel' });
    expect(grid.hasAttribute('auditfeature')).toBe(false);

    enabled.value = false;
    await vi.waitFor(() => expect(grid.getPluginByName('auditFeature')).toBeUndefined());
  });

  it('should let teleport-bridge.renderToContainer preserve provide()d values', async () => {
    // This is the regression test for the silent-context-loss bug.
    // When TbwGrid does not mount a TeleportManager, renderToContainer
    // falls back to createApp() and inject() returns undefined.
    const provided = { value: 'context-preserved' };

    const Child = defineComponent({
      setup() {
        const v = inject<{ value: string }>('test-key', { value: 'fallback-no-context' });
        return () => h('span', { class: 'child' }, v.value);
      },
    });

    app = createApp({
      setup() {
        // Provide at the app root, above TbwGrid
        return () => h(TbwGrid, { rows: [] });
      },
    });
    app.provide('test-key', provided);
    app.mount(mountEl);

    await nextTick();
    await nextTick();

    const gridEl = mountEl.querySelector('tbw-grid') as HTMLElement | null;
    expect(gridEl).not.toBeNull();

    // Render a Vue component into a target container via the bridge,
    // simulating what an adapter renderer would do.
    const target = document.createElement('div');
    gridEl!.appendChild(target);

    renderToContainer(target, h(Child) as never, undefined, gridEl!);

    // Allow the TeleportManager's microtask flush + Vue render
    await new Promise((r) => queueMicrotask(r));
    await nextTick();
    await nextTick();

    expect(target.querySelector('.child')?.textContent).toBe('context-preserved');
  });

  // #832: with two grids the old "exactly one manager" heuristic failed and the
  // detached container fell back to an isolated createApp() tree.
  it('should preserve provide()d values for a detached container when two grids are mounted', async () => {
    const Child = defineComponent({
      setup() {
        const v = inject<string>('test-key', 'MISSING');
        return () => h('span', { class: 'child' }, v);
      },
    });

    app = createApp({
      setup: () => () => [h(TbwGrid, { rows: [] }), h(TbwGrid, { rows: [] })],
    });
    app.provide('test-key', 'FROM-HOST-APP');
    app.mount(mountEl);
    await nextTick();
    await nextTick();

    const grids = mountEl.querySelectorAll('tbw-grid');
    expect(grids).toHaveLength(2);

    // Renderers build the container before the grid attaches it to a cell.
    const target = document.createElement('div');
    renderToContainer(target, h(Child) as never);
    grids[1].appendChild(target);

    await vi.waitFor(() => expect(target.querySelector('.child')?.textContent).toBe('FROM-HOST-APP'));
  });

  // #950: the teleport renders after core's post-mount microtask looked for the control.
  it('names and focuses a config editor that mounts through the teleport', async () => {
    app = createApp({
      setup: () => () =>
        h(TbwGrid, {
          rows: [{ name: 'A' }],
          gridConfig: { columns: [{ field: 'name', header: 'Name', editable: true, editor: () => h('input') }] },
          editing: 'click',
        }),
    });
    app.mount(mountEl);
    const grid = mountEl.querySelector('tbw-grid') as DataGridElement;
    await vi.waitFor(() => expect(grid.querySelector('.cell[data-col="0"]')).not.toBeNull());

    grid.getPluginByName('editing')!.beginCellEdit(0, 'name');

    await vi.waitFor(() => {
      const input = grid.querySelector<HTMLInputElement>('.tbw-editor-host input');
      expect(input?.getAttribute('aria-label')).toBe('Name');
      expect(document.activeElement).toBe(input);
    });
  });

  it('accepts the documented EditingConfig object form for the editing prop (#868)', async () => {
    const warnings: string[] = [];
    app = createApp({
      setup: () => () =>
        h(TbwGrid, {
          rows: [{ name: 'A' }],
          gridConfig: { columns: [{ field: 'name', editable: true }] },
          editing: { mode: 'row', editOn: 'dblclick' },
        }),
    });
    app.config.warnHandler = (msg) => warnings.push(msg);
    app.mount(mountEl);
    const grid = mountEl.querySelector('tbw-grid') as DataGridElement;
    await vi.waitFor(() => expect(grid.getPluginByName('editing')).toBeDefined());

    expect(warnings.filter((msg) => msg.includes('"editing"'))).toEqual([]);
  });

  it('should unregister the TeleportManager when TbwGrid is unmounted', async () => {
    app = createApp({
      setup() {
        return () => h(TbwGrid, { rows: [] });
      },
    });
    app.mount(mountEl);
    await nextTick();
    await nextTick();

    const gridEl = mountEl.querySelector('tbw-grid') as HTMLElement | null;
    expect(gridEl).not.toBeNull();
    expect(getTeleportManager(gridEl!)).not.toBeNull();

    app.unmount();
    expect(getTeleportManager(gridEl!)).toBeNull();
  });

  it('normalizes column shorthand strings into ColumnConfig objects', async () => {
    app = createApp({
      setup() {
        return () =>
          h(TbwGrid, {
            rows: [],
            columns: ['id:number', 'firstName', 'email'] as unknown as never,
          });
      },
    });
    app.mount(mountEl);
    await nextTick();
    await nextTick();

    const gridEl = mountEl.querySelector('tbw-grid') as HTMLElement & {
      gridConfig?: { columns?: Array<{ field: string; header?: string; type?: string }> };
    };
    const cols = gridEl.gridConfig?.columns ?? [];
    expect(cols.length).toBe(3);
    expect(cols[0]).toMatchObject({ field: 'id', header: 'ID', type: 'number' });
    expect(cols[1]).toMatchObject({ field: 'firstName', header: 'First Name' });
    expect(cols[2]).toMatchObject({ field: 'email', header: 'Email' });
  });

  it('applies columnDefaults to every column; individual props override', async () => {
    app = createApp({
      setup() {
        return () =>
          h(TbwGrid, {
            rows: [],
            columns: [{ field: 'a' }, { field: 'b', sortable: false }] as unknown as never,
            columnDefaults: { sortable: true, resizable: true } as unknown as never,
          });
      },
    });
    app.mount(mountEl);
    await nextTick();
    await nextTick();

    const gridEl = mountEl.querySelector('tbw-grid') as HTMLElement & {
      gridConfig?: { columns?: Array<{ field: string; sortable?: boolean; resizable?: boolean }> };
    };
    const cols = gridEl.gridConfig?.columns ?? [];
    expect(cols[0]).toMatchObject({ field: 'a', sortable: true, resizable: true });
    // Individual prop wins over default
    expect(cols[1]).toMatchObject({ field: 'b', sortable: false, resizable: true });
  });

  describe('composables called in the component that renders TbwGrid (#834)', () => {
    it('resolves the grid for useGrid() and feature composables in the owner component', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      let grid!: ReturnType<typeof useGrid>;
      let selection!: ReturnType<typeof useGridSelection>;
      app = createApp({
        setup() {
          grid = useGrid();
          selection = useGridSelection();
          return () => h(TbwGrid, { rows: [{ id: 1 }], selection: 'row' });
        },
      });
      app.mount(mountEl);

      const gridEl = mountEl.querySelector('tbw-grid');
      expect(grid.element.value).toBe(gridEl);
      await vi.waitFor(() => expect(grid.isReady.value).toBe(true));
      await vi.waitFor(() => expect(grid.config.value).not.toBeNull());
      await vi.waitFor(() => expect(selection.isReady.value).toBe(true));

      selection.selectAll();
      expect(warnSpy).not.toHaveBeenCalled();
      warnSpy.mockRestore();
    });

    it('does not let a grid nested in the slot claim the owner', async () => {
      let grid!: ReturnType<typeof useGrid>;
      app = createApp({
        setup() {
          grid = useGrid();
          return () =>
            h(TbwGrid, { rows: [], class: 'outer' }, { default: () => h(TbwGrid, { rows: [], class: 'inner' }) });
        },
      });
      app.mount(mountEl);

      expect(grid.element.value).toBe(mountEl.querySelector('tbw-grid.outer'));
    });

    it('clears and re-resolves the element when the grid is toggled with v-if', async () => {
      const show = ref(true);
      let grid!: ReturnType<typeof useGrid>;
      app = createApp({
        setup() {
          grid = useGrid();
          return () => (show.value ? h(TbwGrid, { rows: [] }) : null);
        },
      });
      app.mount(mountEl);
      const first = grid.element.value;
      expect(first).not.toBeNull();

      show.value = false;
      await nextTick();
      expect(grid.element.value).toBeNull();

      show.value = true;
      await nextTick();
      expect(grid.element.value).toBe(mountEl.querySelector('tbw-grid'));
      expect(grid.element.value).not.toBe(first);
    });

    it('tracks readiness, config and selection for a grid rendered after the owner mounted', async () => {
      const show = ref(false);
      let grid!: ReturnType<typeof useGrid>;
      let selection!: ReturnType<typeof useGridSelection>;
      app = createApp({
        setup() {
          grid = useGrid();
          selection = useGridSelection();
          return () => (show.value ? h(TbwGrid, { rows: [{ id: 1 }], selection: 'row' }) : null);
        },
      });
      app.mount(mountEl);
      expect(grid.isReady.value).toBe(false);

      show.value = true;
      await vi.waitFor(() => expect(grid.isReady.value).toBe(true));
      await vi.waitFor(() => expect(grid.config.value).not.toBeNull());
      await vi.waitFor(() => expect(selection.isReady.value).toBe(true));

      const gridEl = mountEl.querySelector('tbw-grid') as DataGridElement;
      gridEl.getPluginByName('selection')!.selectAll();
      await vi.waitFor(() => expect(selection.selectedRows.value).toHaveLength(1));

      show.value = false;
      await nextTick();
      expect(grid.isReady.value).toBe(false);
    });

    it('falls back to a still-mounted grid when the claimed grid unmounts', async () => {
      const showFirst = ref(true);
      let grid!: ReturnType<typeof useGrid>;
      app = createApp({
        setup() {
          grid = useGrid();
          return () => [
            showFirst.value ? h(TbwGrid, { rows: [], class: 'first' }) : null,
            h(TbwGrid, { rows: [], class: 'second' }),
          ];
        },
      });
      app.mount(mountEl);
      expect(grid.element.value).toBe(mountEl.querySelector('tbw-grid.first'));

      showFirst.value = false;
      await nextTick();
      expect(grid.element.value).toBe(mountEl.querySelector('tbw-grid.second'));
    });

    it('releases a grid deactivated by KeepAlive', async () => {
      const tab = ref<'a' | 'b'>('a');
      let grid!: ReturnType<typeof useGrid>;
      const GridA = defineComponent({ setup: () => () => h(TbwGrid, { rows: [], class: 'a' }) });
      const GridB = defineComponent({ setup: () => () => h(TbwGrid, { rows: [], class: 'b' }) });
      app = createApp({
        setup() {
          grid = useGrid();
          return () => h(KeepAlive, null, [tab.value === 'a' ? h(GridA) : h(GridB)]);
        },
      });
      app.mount(mountEl);
      expect(grid.element.value?.classList.contains('a')).toBe(true);

      tab.value = 'b';
      await nextTick();
      await nextTick();
      expect(grid.element.value?.classList.contains('b')).toBe(true);
    });

    it('prefers the grid a component renders over an ancestor grid it is nested in', () => {
      let inner!: ReturnType<typeof useGrid>;
      const Inner = defineComponent({
        setup() {
          inner = useGrid();
          return () => h(TbwGrid, { rows: [], class: 'inner' });
        },
      });
      app = createApp({
        setup: () => () => h(TbwGrid, { rows: [], class: 'outer' }, { default: () => h(Inner) }),
      });
      app.mount(mountEl);

      expect(inner.element.value).toBe(mountEl.querySelector('tbw-grid.inner'));
    });

    it('shares one owner ref between composables in the same component', () => {
      let a!: ReturnType<typeof useGrid>;
      let b!: ReturnType<typeof useGrid>;
      app = createApp({
        setup() {
          a = useGrid();
          b = useGrid();
          return () => h(TbwGrid, { rows: [] });
        },
      });
      app.mount(mountEl);

      expect(a.element).toBe(b.element);
      expect(a.element.value).toBe(mountEl.querySelector('tbw-grid'));
    });
  });

  describe('feature composables with an explicit grid target (#891)', () => {
    it('acts on the grid a template ref points to, not the first grid the component renders', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const secondRef = ref<GridTargetSource | null>(null);
      let selection!: ReturnType<typeof useGridSelection>;
      let firstSelection!: ReturnType<typeof useGridSelection>;
      app = createApp({
        setup() {
          selection = useGridSelection(secondRef);
          firstSelection = useGridSelection('tbw-grid.first');
          return () => [
            h(TbwGrid, { rows: [{ id: 1 }], selection: 'row', class: 'first' }),
            h(TbwGrid, { rows: [{ id: 2 }, { id: 3 }], selection: 'row', class: 'second', ref: secondRef }),
          ];
        },
      });
      app.mount(mountEl);

      await vi.waitFor(() => expect(selection.isReady.value).toBe(true));
      await vi.waitFor(() => expect(firstSelection.isReady.value).toBe(true));
      selection.selectAll();
      await vi.waitFor(() => expect(selection.selectedRows.value).toEqual([{ id: 2 }, { id: 3 }]));
      expect(firstSelection.getSelectedRows()).toEqual([]);
      expect(warnSpy).not.toHaveBeenCalled();
      warnSpy.mockRestore();
    });

    it('rebinds readiness and selection state when the target ref changes', async () => {
      const aRef = ref<GridTargetSource | null>(null);
      const bRef = ref<GridTargetSource | null>(null);
      const useB = ref(false);
      let selection!: ReturnType<typeof useGridSelection>;
      app = createApp({
        setup() {
          selection = useGridSelection(() => (useB.value ? bRef.value : aRef.value));
          return () => [
            h(TbwGrid, { rows: [{ id: 1 }], selection: 'row', ref: aRef }),
            h(TbwGrid, { rows: [{ id: 2 }], selection: 'row', ref: bRef }),
          ];
        },
      });
      app.mount(mountEl);
      await vi.waitFor(() => expect(selection.isReady.value).toBe(true));
      selection.selectAll();
      await vi.waitFor(() => expect(selection.selectedRows.value).toEqual([{ id: 1 }]));

      useB.value = true;
      await nextTick();
      expect(selection.selectedRows.value).toEqual([]);
      await vi.waitFor(() => expect(selection.isReady.value).toBe(true));
      selection.selectAll();
      await vi.waitFor(() => expect(selection.selectedRows.value).toEqual([{ id: 2 }]));
    });

    it('accepts the useGrid() return value, the element, a getter and a selector', () => {
      let owner!: ReturnType<typeof useGrid>;
      app = createApp({
        setup() {
          owner = useGrid();
          return () => h(TbwGrid, { rows: [], id: 'target-grid' });
        },
      });
      app.mount(mountEl);
      const gridEl = mountEl.querySelector('tbw-grid')!;

      expect(resolveGridTarget(owner)).toBe(gridEl);
      expect(resolveGridTarget(gridEl)).toBe(gridEl);
      expect(resolveGridTarget(() => gridEl)).toBe(gridEl);
      expect(resolveGridTarget('#target-grid')).toBe(gridEl);
      expect(resolveGridTarget(ref(null))).toBeNull();
    });
  });
});

type DiffRow = { id: number; name: string };

/**
 * Smart row diffing: when `getRowId` is configured and only values changed
 * (same count, same IDs, same order), the adapter routes through
 * `grid._syncRows(rows, updates)` instead of reassigning `grid.rows`. Structural
 * changes (add / remove / reorder) fall back to the full `grid.rows` replace.
 */
describe('TbwGrid smart row diffing', () => {
  let mountEl: HTMLElement;
  let app: App;

  beforeEach(() => {
    mountEl = document.createElement('div');
    document.body.appendChild(mountEl);
  });

  afterEach(() => {
    try {
      app?.unmount();
    } catch {
      /* ignore */
    }
    document.body.innerHTML = '';
  });

  async function mountWithSpies(initial: DiffRow[]) {
    const gridConfig = {
      columns: [{ field: 'id' }, { field: 'name' }],
      getRowId: (r: DiffRow) => String(r.id),
    };
    const rowsRef = ref<DiffRow[]>(initial);
    app = createApp({
      setup() {
        return () => h(TbwGrid, { rows: rowsRef.value, gridConfig });
      },
    });
    app.mount(mountEl);
    await nextTick();
    await nextTick();

    const gridEl = mountEl.querySelector('tbw-grid') as HTMLElement;
    expect(gridEl).not.toBeNull();

    // Record _syncRows() calls (do not call through — we only assert routing).
    const syncRowsCalls: Array<[unknown, unknown]> = [];
    (gridEl as unknown as { _syncRows: unknown })._syncRows = (rows: unknown, updates: unknown) => {
      syncRowsCalls.push([rows, updates]);
    };

    // Count writes to the `rows` setter from this point (post-mount).
    let rowsSetCount = 0;
    const proto = Object.getPrototypeOf(gridEl);
    const desc = Object.getOwnPropertyDescriptor(proto, 'rows')!;
    Object.defineProperty(gridEl, 'rows', {
      configurable: true,
      get: desc.get,
      set(value) {
        rowsSetCount++;
        desc.set!.call(this, value);
      },
    });

    return {
      gridEl,
      rowsRef,
      syncRowsCalls,
      getRowsSetCount: () => rowsSetCount,
      setRows: async (r: DiffRow[]) => {
        rowsRef.value = r;
        await nextTick();
        await nextTick();
      },
    };
  }

  it('hands a value-only change to grid._syncRows() with the new row objects, without reassigning grid.rows', async () => {
    const spies = await mountWithSpies([
      { id: 1, name: 'a' },
      { id: 2, name: 'b' },
    ]);

    await spies.setRows([
      { id: 1, name: 'A' },
      { id: 2, name: 'b' },
    ]);

    const next = spies.rowsRef.value;
    // Row 2 is a new object with equal values: nothing to sync for it.
    expect(spies.syncRowsCalls).toEqual([[next, [{ id: '1', row: next[0] }]]]);
    expect(spies.syncRowsCalls[0][0]).toBe(next);
    expect(spies.getRowsSetCount()).toBe(0);
  });

  it('keeps the rows the grid holds as the diff baseline when equal values are skipped', async () => {
    const spies = await mountWithSpies([{ id: 1, name: 'a' }]);
    const held = spies.rowsRef.value[0];

    await spies.setRows([{ id: 1, name: 'a' }]);
    expect(spies.syncRowsCalls).toHaveLength(0);
    held.name = 'edited'; // a grid edit to the row it holds
    await spies.setRows([{ id: 1, name: 'a' }]);

    expect(spies.syncRowsCalls).toHaveLength(1);
  });

  it('falls back to grid.rows assignment when grid._syncRows() throws', async () => {
    const spies = await mountWithSpies([{ id: 1, name: 'a' }]);
    (spies.gridEl as unknown as { _syncRows: () => void })._syncRows = () => {
      throw new Error('getRowId failed on a group row');
    };

    await spies.setRows([{ id: 1, name: 'A' }]);

    expect(spies.getRowsSetCount()).toBe(1);
    expect((spies.gridEl as DataGridElement<DiffRow>).sourceRows).toBe(spies.rowsRef.value);
  });

  it('falls back to grid.rows assignment for a structural change (reorder)', async () => {
    const spies = await mountWithSpies([
      { id: 1, name: 'a' },
      { id: 2, name: 'b' },
    ]);

    await spies.setRows([
      { id: 2, name: 'b' },
      { id: 1, name: 'a' },
    ]);

    expect(spies.syncRowsCalls.length).toBe(0);
    expect(spies.getRowsSetCount()).toBeGreaterThan(0);
  });

  it('does not watch row contents (#839)', async () => {
    const spies = await mountWithSpies([{ id: 1, name: 'a' }]);

    spies.rowsRef.value[0].name = 'A';
    await nextTick();
    expect(spies.getRowsSetCount()).toBe(0);

    await spies.setRows([{ id: 3, name: 'c' }]);
    expect(spies.getRowsSetCount()).toBe(1);
  });

  it.each([
    ['the same tick', false],
    ['a later tick', true],
  ])('renders a pushed row when the array is reassigned in %s (#1071)', async (_label, flushBetween) => {
    const spies = await mountWithSpies([{ id: 1, name: 'a' }]);
    const renderedRows = () =>
      [...spies.gridEl.querySelectorAll('.data-grid-row')].map((row) => row.textContent?.replace(/\s+/g, ''));
    // Push after the first render, which would otherwise pick the row up from the mutated array.
    await vi.waitFor(() => expect(renderedRows()).toEqual(['1a']));

    spies.rowsRef.value.push({ id: 2, name: 'b' });
    // Even awaiting a resolved promise would run the watcher between the two changes.
    if (flushBetween) await nextTick();
    await spies.setRows([...spies.rowsRef.value]);

    await vi.waitFor(() => expect(renderedRows()).toEqual(['1a', '2b']));

    // The replaced array is a clean baseline again.
    await spies.setRows([
      { id: 1, name: 'A' },
      { id: 2, name: 'b' },
    ]);
    expect(spies.syncRowsCalls.length).toBe(1);
  });

  it('renders rows pushed into an array that was empty on mount (#839)', async () => {
    const spies = await mountWithSpies([]);

    spies.rowsRef.value.push({ id: 1, name: 'first' }, { id: 2, name: 'second' });

    await vi.waitFor(() => {
      const rows = [...spies.gridEl.querySelectorAll('.data-grid-row')];
      expect(rows.map((row) => row.textContent?.replace(/\s+/g, ''))).toEqual(['1first', '2second']);
    });
  });
});
