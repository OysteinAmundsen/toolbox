/**
 * Tests for DataGrid ref callback behaviour.
 *
 * @vitest-environment happy-dom
 *
 * Regression: the ref callback used to assign `gridConfig`, `rows`, and `columns`
 * onto the underlying `<tbw-grid>` element on every render. React detaches and
 * re-attaches inline ref callbacks on every render, which meant any parent re-render
 * (e.g. a height-resize observer firing) would re-set `gridConfig`. That caused
 * ConfigManager to flag sources as changed, and the next merge() would rebuild
 * `effectiveConfig.columns` from the original `gridConfig.columns`, wiping
 * runtime state like `col.hidden` written by the visibility plugin or
 * `applyColumnState`. The ref callback must only sync on first attach.
 */
import type { DataGridElement, GridConfig } from '@toolbox-web/grid';
import { EditingPlugin } from '@toolbox-web/grid/plugins/editing';
import type { ExportPlugin } from '@toolbox-web/grid/plugins/export';
import { FilteringPlugin } from '@toolbox-web/grid/plugins/filtering';
import { GroupingRowsPlugin } from '@toolbox-web/grid/plugins/grouping-rows';
import { act, createContext, StrictMode, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import '../features/editing';
import '../features/grouping-columns';
import '../features/grouping-rows';
import '../features/master-detail';
import '../features/pinned-rows';
import { useGridExport } from '../features/export';
import { useGridFiltering } from '../features/filtering';
import { useGridPrint } from '../features/print';
import { useGridSelection } from '../features/selection';
import { useGridUndoRedo } from '../features/undo-redo';
import { DataGrid } from './data-grid';
import { GridColumn } from './grid-column';
import { GridDetailPanel } from './grid-detail-panel';
import { GridTypeProvider } from './grid-type-registry';
import { getPortalManager, setPortalManager } from './portal-bridge';
import type { GridConfig as ReactGridConfig } from './react-column-config';
import type { DataGridRef } from './data-grid';

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
});

type Row = { id: number; name: string };

describe('DataGrid feature props', () => {
  async function waitForRenderer(renderer: () => unknown) {
    await act(async () => vi.waitFor(() => expect(renderer).toHaveBeenCalled()));
  }

  async function unmount(root: ReturnType<typeof createRoot>, container: HTMLElement) {
    await act(async () => root.unmount());
    container.remove();
  }

  it('uses the latest grouping renderer after a callback-only change', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const groupOn = (row: { department: string }) => row.department;
    const first = vi.fn(() => <span>A</span>);
    const second = vi.fn(() => <span>B</span>);
    const initialRows = [{ department: 'Engineering', name: 'Alice' }];

    await act(async () => {
      root.render(
        <DataGrid rows={initialRows} groupingRows={{ groupOn, defaultExpanded: false, groupRowRenderer: first }} />,
      );
    });
    await waitForRenderer(first);
    const grid = container.querySelector('tbw-grid') as DataGridElement;
    const initialPlugin = grid.getPluginByName('groupingRows');

    await act(async () => {
      root.render(
        <DataGrid rows={initialRows} groupingRows={{ groupOn, defaultExpanded: false, groupRowRenderer: first }} />,
      );
    });
    expect(grid.getPluginByName('groupingRows')).toBe(initialPlugin);
    const grouping = grid.getPlugin(GroupingRowsPlugin);
    if (!grouping) throw new Error('Grouping plugin was not attached');
    await act(async () => grouping.expand('Engineering'));
    expect(grouping.isExpanded('Engineering')).toBe(true);

    await act(async () => {
      root.render(
        <DataGrid rows={initialRows} groupingRows={{ groupOn, defaultExpanded: false, groupRowRenderer: second }} />,
      );
    });
    await waitForRenderer(second);
    await act(async () => vi.waitFor(() => expect(container.textContent).toContain('B')));

    const updatedPlugin = grid.getPluginByName('groupingRows');
    expect(grid.getPlugin(GroupingRowsPlugin)?.isExpanded('Engineering')).toBe(true);
    expect(updatedPlugin).toBe(initialPlugin);
    await act(async () => {
      root.render(<DataGrid rows={initialRows} groupingRows={{ groupOn, defaultExpanded: false }} />);
    });
    expect(grid.getPluginByName('groupingRows')).not.toBe(updatedPlugin);
    await act(async () => vi.waitFor(() => expect(container.textContent).toContain('Engineering')));

    await unmount(root, container);
  });

  it('updates a nested pinned-row renderer when its callback changes', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows = [{ name: 'Alice', department: 'Engineering' }];
    const groupOn = (row: { department: string }) => row.department;
    const first = vi.fn(() => 'A');
    const second = vi.fn(() => 'B');

    await act(async () => {
      root.render(
        <DataGrid
          rows={rows}
          groupingRows={{ groupOn, defaultExpanded: false }}
          pinnedRows={{ slots: [{ position: 'top', render: first }] }}
        />,
      );
    });
    await waitForRenderer(first);
    const grid = container.querySelector('tbw-grid') as DataGridElement;
    const plugin = grid.getPluginByName('pinnedRows');
    const grouping = grid.getPlugin(GroupingRowsPlugin);
    if (!grouping) throw new Error('Grouping plugin was not attached');
    await act(async () => grouping.expand('Engineering'));
    await act(async () => {
      root.render(
        <DataGrid
          rows={rows}
          groupingRows={{ groupOn, defaultExpanded: false }}
          pinnedRows={{ slots: [{ position: 'top', render: first }] }}
        />,
      );
    });
    expect(grid.getPluginByName('pinnedRows')).toBe(plugin);
    await act(async () => {
      root.render(
        <DataGrid
          rows={rows}
          groupingRows={{ groupOn, defaultExpanded: false }}
          pinnedRows={{ slots: [{ position: 'top', render: second }] }}
        />,
      );
    });
    await waitForRenderer(second);
    expect(grid.getPluginByName('pinnedRows')).toBe(plugin);
    expect(grid.getPlugin(GroupingRowsPlugin)?.isExpanded('Engineering')).toBe(true);

    await unmount(root, container);
  });

  it('does not emit data-change when only a renderer changes', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows = [{ department: 'Engineering' }];
    const groupOn = (row: (typeof rows)[number]) => row.department;
    const first = vi.fn(() => 'A');
    const second = vi.fn(() => 'B');

    await act(async () => root.render(<DataGrid rows={rows} groupingRows={{ groupOn, groupRowRenderer: first }} />));
    await waitForRenderer(first);
    const grid = container.querySelector('tbw-grid') as DataGridElement;
    const onDataChange = vi.fn();
    grid.addEventListener('data-change', onDataChange);
    await act(async () => root.render(<DataGrid rows={rows} groupingRows={{ groupOn, groupRowRenderer: second }} />));
    await waitForRenderer(second);
    expect(onDataChange).not.toHaveBeenCalled();

    await unmount(root, container);
  });

  it('does not emit data-change when a pinned-row renderer changes', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows = [{ name: 'Alice' }];
    const first = vi.fn(() => 'A');
    const second = vi.fn(() => 'B');
    const render = async (renderer: typeof first) => {
      await act(async () =>
        root.render(<DataGrid rows={rows} pinnedRows={{ slots: [{ position: 'top', render: renderer }] }} />),
      );
    };
    await render(first);
    await waitForRenderer(first);
    const grid = container.querySelector('tbw-grid') as DataGridElement;
    const onDataChange = vi.fn();
    grid.addEventListener('data-change', onDataChange);
    await render(second);
    await waitForRenderer(second);
    expect(onDataChange).not.toHaveBeenCalled();

    await unmount(root, container);
  });

  it('preserves group renderer component state and focus on callback changes', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows = [{ department: 'Engineering' }];
    const groupOn = (row: (typeof rows)[number]) => row.department;
    function StatefulGroup({ label }: { label: string }) {
      const [count, setCount] = useState(0);
      return <button onClick={() => setCount(count + 1)}>{`${label}:${count}`}</button>;
    }
    const first = vi.fn(() => <StatefulGroup label="A" />);
    const second = vi.fn(() => <StatefulGroup label="B" />);

    await act(async () => root.render(<DataGrid rows={rows} groupingRows={{ groupOn, groupRowRenderer: first }} />));
    await waitForRenderer(first);
    const button = container.querySelector('button');
    if (!button) throw new Error('Group renderer button was not rendered');
    await act(async () => button.click());
    button.focus();
    expect(button.textContent).toBe('A:1');
    await act(async () => root.render(<DataGrid rows={rows} groupingRows={{ groupOn, groupRowRenderer: second }} />));
    await waitForRenderer(second);
    await act(async () => vi.waitFor(() => expect(container.textContent).toContain('B:1')));
    expect(container.querySelector('button')).toBe(button);
    expect(document.activeElement).toBe(button);

    await unmount(root, container);
  });

  it('updates group renderers when their result changes between React, DOM and empty output', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows = [{ department: 'Engineering' }];
    const groupOn = (row: (typeof rows)[number]) => row.department;
    const render = async (groupRowRenderer: (() => ReactNode) | (() => HTMLElement)) => {
      await act(async () => root.render(<DataGrid rows={rows} groupingRows={{ groupOn, groupRowRenderer }} />));
    };
    const cleanup = vi.fn();
    function Group() {
      useEffect(() => cleanup, []);
      return <span>React</span>;
    }
    const dom = document.createElement('strong');
    dom.textContent = 'DOM';
    await render(() => <Group />);
    await act(async () => vi.waitFor(() => expect(container.textContent).toContain('React')));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    const grid = container.querySelector('tbw-grid') as DataGridElement;
    const onDataChange = vi.fn();
    grid.addEventListener('data-change', onDataChange);
    await render(() => dom);
    await act(async () => vi.waitFor(() => expect(container.textContent).toContain('DOM')));
    await act(async () => vi.waitFor(() => expect(cleanup).toHaveBeenCalledOnce()));
    await render(() => null);
    await act(async () => vi.waitFor(() => expect(container.textContent).not.toContain('DOM')));
    await render(() => <span>React again</span>);
    await act(async () => vi.waitFor(() => expect(container.textContent).toContain('React again')));
    expect(onDataChange).not.toHaveBeenCalled();

    await unmount(root, container);
  });

  it('keeps a focused group host connected when another group changes output type', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows = [{ department: 'Engineering' }, { department: 'Sales' }];
    const groupOn = (row: (typeof rows)[number]) => row.department;
    const sales = document.createElement('span');
    sales.textContent = 'Sales group';
    const render = async (label: string) => {
      await act(async () =>
        root.render(
          <DataGrid
            rows={rows}
            groupingRows={{
              groupOn,
              groupRowRenderer: ({ value }) =>
                value === 'Engineering' ? <input aria-label={label} /> : label === 'second' ? sales : null,
            }}
          />,
        ),
      );
    };
    await render('first');
    await act(async () => vi.waitFor(() => expect(container.querySelector('input')).not.toBeNull()));
    const input = container.querySelector('input');
    const row = input?.closest('.group-row');
    if (!input || !row) throw new Error('Group input was not rendered');
    const replaceChildren = vi.spyOn(row, 'replaceChildren');
    input.focus();
    await render('second');
    await act(async () => vi.waitFor(() => expect(input.getAttribute('aria-label')).toBe('second')));
    expect(container.textContent).toContain('Sales group');
    expect(replaceChildren).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
    await unmount(root, container);
  });

  it('unmounts pinned React output when its renderer changes to DOM or empty', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows = [{ name: 'Alice' }];
    const cleanup = vi.fn();
    function Panel() {
      useEffect(() => cleanup, []);
      return <span>React panel</span>;
    }
    const render = async (renderer: () => ReactNode | HTMLElement) => {
      await act(async () =>
        root.render(
          <DataGrid rows={rows} pinnedRows={{ slots: [{ id: 'panel', position: 'top', render: renderer }] }} />,
        ),
      );
    };
    const dom = document.createElement('strong');
    dom.textContent = 'DOM panel';
    await render(() => <Panel />);
    await act(async () => vi.waitFor(() => expect(container.textContent).toContain('React panel')));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    await render(() => dom);
    await act(async () => vi.waitFor(() => expect(cleanup).toHaveBeenCalledTimes(1)));
    await render(() => <Panel />);
    await act(async () => vi.waitFor(() => expect(container.textContent).toContain('React panel')));
    await render(() => null);
    await act(async () => vi.waitFor(() => expect(cleanup).toHaveBeenCalledTimes(2)));
    await unmount(root, container);
  });

  it('preserves each grid context when pinned output changes from empty or DOM to React', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows = [{ name: 'Alice' }];
    const Context = createContext('fallback');
    const dom = document.createElement('strong');
    function Panel() {
      return <span>{useContext(Context)}</span>;
    }
    const empty = vi.fn(() => null);
    const render = async (show: boolean) => {
      await act(async () =>
        root.render(
          <>
            <Context.Provider value="first context">
              <DataGrid
                rows={rows}
                pinnedRows={{ slots: [{ position: 'top', render: show ? () => <Panel /> : empty }] }}
              />
            </Context.Provider>
            <Context.Provider value="second context">
              <DataGrid
                rows={rows}
                pinnedRows={{ slots: [{ position: 'top', render: show ? () => <Panel /> : () => dom }] }}
              />
            </Context.Provider>
          </>,
        ),
      );
    };
    await render(false);
    await waitForRenderer(empty);
    await act(async () => vi.waitFor(() => expect(container.contains(dom)).toBe(true)));
    await render(true);
    await act(async () => vi.waitFor(() => expect(container.textContent).toContain('first context')));
    await act(async () => vi.waitFor(() => expect(container.textContent).toContain('second context')));
    expect(container.textContent).not.toContain('fallback');
    await unmount(root, container);
  });

  it('keeps an anonymous pinned panel focused on callback-only updates', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows = [{ name: 'Alice' }];
    const render = async (label: string) => {
      await act(async () =>
        root.render(
          <DataGrid
            rows={rows}
            pinnedRows={{ slots: [{ position: 'top', render: () => <input aria-label={label} /> }] }}
          />,
        ),
      );
    };
    await render('first');
    await act(async () => vi.waitFor(() => expect(container.querySelector('input')).not.toBeNull()));
    const input = container.querySelector('input');
    const wrapper = input?.closest('.tbw-header-pinned');
    if (!input || !wrapper) throw new Error('Pinned input was not rendered');
    const replaceChildren = vi.spyOn(wrapper, 'replaceChildren');
    input.focus();
    await render('second');
    await act(async () => vi.waitFor(() => expect(input.getAttribute('aria-label')).toBe('second')));
    expect(replaceChildren).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
    await unmount(root, container);
  });

  it('updates grouping and pinned renderers in StrictMode', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows = [{ department: 'Engineering' }];
    const groupOn = (row: (typeof rows)[number]) => row.department;
    const render = async (label: string) => {
      await act(async () =>
        root.render(
          <StrictMode>
            <DataGrid
              rows={rows}
              groupingRows={{ groupOn, groupRowRenderer: () => <span>group {label}</span> }}
              pinnedRows={{ slots: [{ position: 'top', render: () => <span>panel {label}</span> }] }}
            />
          </StrictMode>,
        ),
      );
    };
    await render('first');
    await act(async () => vi.waitFor(() => expect(container.textContent).toContain('group first')));
    await act(async () => vi.waitFor(() => expect(container.textContent).toContain('panel first')));
    await render('second');
    await act(async () => vi.waitFor(() => expect(container.textContent).toContain('group second')));
    await act(async () => vi.waitFor(() => expect(container.textContent).toContain('panel second')));
    await unmount(root, container);
  });

  it('uses the nearest versioned grid portal manager when a group changes to React output', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows = [{ department: 'Engineering' }];
    const groupOn = (row: (typeof rows)[number]) => row.department;
    const placeholder = document.createElement('span');
    const render = async (groupRowRenderer: () => ReactNode | HTMLElement) => {
      await act(async () => root.render(<DataGrid rows={rows} groupingRows={{ groupOn, groupRowRenderer }} />));
    };
    await render(() => placeholder);
    await act(async () => vi.waitFor(() => expect(placeholder.isConnected).toBe(true)));
    const grid = container.querySelector('tbw-grid');
    if (!grid) throw new Error('Grid was not rendered');
    const manager = getPortalManager(grid);
    if (!manager) throw new Error('Grid portal manager was not registered');
    const versionedGrid = document.createElement('tbw-grid-v1');
    versionedGrid.setAttribute('data-tbw-grid', '');
    placeholder.replaceWith(versionedGrid);
    versionedGrid.appendChild(placeholder);
    const renderPortal = vi.fn(manager.renderPortal);
    setPortalManager(versionedGrid, { ...manager, renderPortal });
    await render(() => <span>React group</span>);
    expect(renderPortal).toHaveBeenCalled();
    setPortalManager(versionedGrid, null);
    await unmount(root, container);
  });

  it('preserves a focused pinned zone when a sibling changes output', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows = [{ name: 'Alice' }];
    const dom = document.createElement('strong');
    dom.textContent = 'Other zone';
    const render = async (show: boolean) => {
      await act(async () =>
        root.render(
          <DataGrid
            rows={rows}
            pinnedRows={{
              slots: [
                {
                  id: 'panel',
                  position: 'top',
                  render: [
                    { zone: 'left', render: () => <input aria-label="focused" /> },
                    { zone: 'right', render: () => (show ? dom : null) },
                  ],
                },
              ],
            }}
          />,
        ),
      );
    };
    await render(false);
    await act(async () => vi.waitFor(() => expect(container.querySelector('input')).not.toBeNull()));
    const input = container.querySelector('input');
    const wrapper = input?.closest('.tbw-header-pinned');
    if (!input || !wrapper) throw new Error('Pinned input was not rendered');
    const replaceChildren = vi.spyOn(wrapper, 'replaceChildren');
    input.focus();
    await render(true);
    await act(async () => vi.waitFor(() => expect(container.textContent).toContain('Other zone')));
    expect(replaceChildren).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
    await unmount(root, container);
  });

  it('does not request a pinned refresh for unchanged empty and DOM output', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows = [{ name: 'Alice' }];
    const dom = document.createElement('strong');
    const render = async () => {
      await act(async () =>
        root.render(
          <DataGrid
            rows={rows}
            pinnedRows={{
              slots: [
                { position: 'top', render: () => null },
                { position: 'bottom', render: () => dom },
              ],
            }}
          />,
        ),
      );
    };
    await render();
    await act(async () => vi.waitFor(() => expect(container.contains(dom)).toBe(true)));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    const grid = container.querySelector('tbw-grid') as DataGridElement;
    const requestAfterRender = vi.spyOn(grid, 'requestAfterRender');
    await render();
    expect(requestAfterRender).not.toHaveBeenCalled();
    await unmount(root, container);
  });

  it('updates zoned pinned-row renderers independently', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows = [{ name: 'Alice' }];
    const first = vi.fn(() => 'A');
    const second = vi.fn(() => 'B');
    const right = vi.fn(() => 'R');
    const render = async (left: typeof first) => {
      await act(async () => {
        root.render(
          <DataGrid
            rows={rows}
            pinnedRows={{
              slots: [
                {
                  position: 'top',
                  render: [
                    { zone: 'left', render: left },
                    { zone: 'right', render: right },
                  ],
                },
              ],
            }}
          />,
        );
      });
    };

    await render(first);
    await waitForRenderer(first);
    const grid = container.querySelector('tbw-grid') as DataGridElement;
    const plugin = grid.getPluginByName('pinnedRows');
    await render(second);
    await waitForRenderer(second);
    expect(grid.getPluginByName('pinnedRows')).toBe(plugin);
    expect(right).toHaveBeenCalled();

    await unmount(root, container);
  });

  it('updates a renderer omitted by the feature configuration toJSON', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows = [{ department: 'Engineering' }];
    const groupOn = (row: { department: string }) => row.department;
    const first = vi.fn(() => 'A');
    const second = vi.fn(() => 'B');
    const config = (renderer: typeof first) => ({
      groupOn,
      groupRowRenderer: renderer,
      toJSON() {
        return { groupOn };
      },
    });

    await act(async () => root.render(<DataGrid rows={rows} groupingRows={config(first)} />));
    await waitForRenderer(first);
    const grid = container.querySelector('tbw-grid') as DataGridElement;
    const plugin = grid.getPluginByName('groupingRows');
    await act(async () => root.render(<DataGrid rows={rows} groupingRows={config(second)} />));
    await waitForRenderer(second);
    expect(grid.getPluginByName('groupingRows')).toBe(plugin);
    const withoutRenderer = { groupOn, toJSON: () => ({ groupOn }) };
    await act(async () => root.render(<DataGrid rows={rows} groupingRows={withoutRenderer} />));
    expect(grid.getPluginByName('groupingRows')).not.toBe(plugin);

    await unmount(root, container);
  });

  it('updates a renderer in a cyclic feature configuration', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows = [{ department: 'Engineering' }];
    const first = vi.fn(() => 'A');
    const second = vi.fn(() => 'B');
    const extra: { self?: unknown } = {};
    extra.self = extra;
    const config = { groupOn: (row: { department: string }) => row.department, groupRowRenderer: first, extra };

    await act(async () => root.render(<DataGrid rows={rows} groupingRows={config} />));
    await waitForRenderer(first);
    const grid = container.querySelector('tbw-grid') as DataGridElement;
    const plugin = grid.getPluginByName('groupingRows');
    config.groupRowRenderer = second;
    await act(async () => root.render(<DataGrid rows={rows} groupingRows={config} />));
    await waitForRenderer(second);
    expect(grid.getPluginByName('groupingRows')).toBe(plugin);

    await unmount(root, container);
  });

  it('regroups with a changed unregistered callback without replacing the plugin', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows = [{ department: 'Engineering', name: 'Alice' }];
    const byDepartment = (row: (typeof rows)[number]) => row.department;
    const byName = (row: (typeof rows)[number]) => row.name;

    await act(async () => root.render(<DataGrid rows={rows} groupingRows={{ groupOn: byDepartment }} />));
    const grid = container.querySelector('tbw-grid') as DataGridElement;
    await act(async () => vi.waitFor(() => expect(container.textContent).toContain('Engineering')));
    expect(container.textContent).not.toContain('Alice');
    const plugin = grid.getPluginByName('groupingRows');
    await act(async () => root.render(<DataGrid rows={rows} groupingRows={{ groupOn: byName }} />));
    await act(async () => vi.waitFor(() => expect(container.textContent).toContain('Alice')));
    expect(grid.getPluginByName('groupingRows')).toBe(plugin);

    await unmount(root, container);
  });

  it('keeps every plugin when a parent re-render passes a new inline callback (#824)', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows = [{ department: 'Engineering', name: 'Alice' }];
    const render = () =>
      root.render(
        <DataGrid
          rows={rows}
          selection="row"
          groupingRows={{ groupOn: (row: (typeof rows)[number]) => row.department }}
        />,
      );

    await act(async () => render());
    const grid = container.querySelector('tbw-grid') as DataGridElement;
    await act(async () => vi.waitFor(() => expect(grid.getPluginByName('selection')).toBeDefined()));
    const selection = grid.getPluginByName('selection');
    const grouping = grid.getPluginByName('groupingRows');
    const assign = vi.fn();
    const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(grid), 'gridConfig')!;
    Object.defineProperty(grid, 'gridConfig', {
      configurable: true,
      get: () => descriptor.get!.call(grid),
      set: (value) => {
        assign();
        descriptor.set!.call(grid, value);
      },
    });

    await act(async () => render());
    await act(async () => render());
    expect(assign).not.toHaveBeenCalled();
    expect(grid.getPluginByName('selection')).toBe(selection);
    expect(grid.getPluginByName('groupingRows')).toBe(grouping);

    await unmount(root, container);
  });

  it('re-renders an open detail panel when an inline renderer changes (#824)', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows = [{ id: 1, name: 'Alice' }];
    const render = (label: string | null) =>
      root.render(
        <DataGrid
          rows={rows}
          columns={[{ field: 'name' }]}
          masterDetail={{
            detailRenderer: (row: (typeof rows)[number]) => (label ? <b>{`${label} ${row.name}`}</b> : null),
          }}
        />,
      );

    await act(async () => render(null));
    const grid = container.querySelector('tbw-grid') as DataGridElement;
    await act(async () => vi.waitFor(() => expect(grid.getPluginByName('masterDetail')).toBeDefined()));
    const plugin = grid.getPluginByName('masterDetail')!;
    await act(async () => plugin.expand(0));
    await act(async () => vi.waitFor(() => expect(container.querySelector('.master-detail-cell')).not.toBeNull()));
    await act(async () => render('first'));
    await act(async () => vi.waitFor(() => expect(container.textContent).toContain('first Alice')));

    await act(async () => render('second'));
    await act(async () => vi.waitFor(() => expect(container.textContent).toContain('second Alice')));
    expect(grid.getPluginByName('masterDetail')).toBe(plugin);
    expect(plugin.isExpanded(0)).toBe(true);
    await act(async () => render(null));
    await act(async () => vi.waitFor(() => expect(container.textContent).not.toContain('second Alice')));
    await act(async () => render('third'));
    await act(async () => vi.waitFor(() => expect(container.textContent).toContain('third Alice')));

    await unmount(root, container);
  });

  it('passes the current row index when refreshing a detail panel after reordering (#824)', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const alice = { id: 1, name: 'Alice' };
    const bob = { id: 2, name: 'Bob' };
    const columns = [{ field: 'name' }];
    const render = (rows: (typeof alice)[], label: string) =>
      root.render(
        <DataGrid
          rows={rows}
          columns={columns}
          masterDetail={{
            detailRenderer: (row: typeof alice, index: number) => <b>{`${label} ${row.name} ${index}`}</b>,
          }}
        />,
      );

    await act(async () => render([alice, bob], 'first'));
    const grid = container.querySelector('tbw-grid') as DataGridElement;
    await act(async () => vi.waitFor(() => expect(grid.getPluginByName('masterDetail')).toBeDefined()));
    await act(async () => grid.getPluginByName('masterDetail')!.expand(1));
    await act(async () => vi.waitFor(() => expect(container.textContent).toContain('first Bob 1')));
    await act(async () => render([bob, alice], 'first'));
    await act(async () => vi.waitFor(() => expect(grid.rows[0]).toBe(bob)));
    await act(async () => render([bob, alice], 'second'));
    await act(async () => vi.waitFor(() => expect(container.textContent).toContain('second Bob 0')));

    await unmount(root, container);
  });

  it.each([false, undefined])('removes the last feature when filtering becomes %s', async (disabled) => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows = [{ name: 'Alice' }];

    await act(async () => {
      root.render(<DataGrid rows={rows} filtering />);
    });
    const grid = container.querySelector('tbw-grid') as DataGridElement;
    await vi.waitFor(() => expect(grid.getPluginByName('filtering')).toBeDefined());

    await act(async () => {
      root.render(<DataGrid rows={rows} filtering={disabled} />);
    });
    await vi.waitFor(() => expect(grid.getPluginByName('filtering')).toBeUndefined());

    await act(async () => root.unmount());
    container.remove();
  });

  it('preserves the base config and another feature when filtering is disabled and re-enabled', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows = [{ name: 'Alice' }];
    const gridConfig = { rowHeight: 40 };
    const render = async (filtering: boolean) => {
      await act(async () => {
        root.render(<DataGrid rows={rows} gridConfig={gridConfig} selection="row" filtering={filtering} />);
      });
    };

    await render(true);
    const grid = container.querySelector('tbw-grid') as DataGridElement;
    await vi.waitFor(() => expect(grid.getPluginByName('filtering')).toBeDefined());
    await render(false);
    await vi.waitFor(() => expect(grid.getPluginByName('filtering')).toBeUndefined());
    expect(grid.getPluginByName('selection')).toBeDefined();
    expect(grid.gridConfig?.rowHeight).toBe(40);
    await render(true);
    await vi.waitFor(() => expect(grid.getPluginByName('filtering')).toBeDefined());
    expect(grid.getPluginByName('selection')).toBeDefined();

    await act(async () => root.unmount());
    container.remove();
  });

  it('preserves the filtering plugin and its active filter when gridConfig changes', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows = [{ name: 'Alice' }, { name: 'Bob' }];
    const filteringConfig = { debounceMs: 50 };
    const render = async (rowHeight: number) => {
      await act(async () => {
        root.render(<DataGrid rows={rows} gridConfig={{ rowHeight }} filtering={filteringConfig} />);
      });
    };

    await render(40);
    const grid = container.querySelector('tbw-grid') as DataGridElement;
    await vi.waitFor(() => expect(grid.getPluginByName('filtering')).toBeDefined());

    const filtering = grid.getPlugin(FilteringPlugin);
    if (!filtering) throw new Error('Filtering plugin was not attached');
    filtering.setFilter('name', { type: 'text', operator: 'contains', value: 'Alice' }, { silent: true });

    await render(48);

    expect(grid.getPlugin(FilteringPlugin)).toBe(filtering);
    expect(grid.getPlugin(FilteringPlugin)?.getFilter('name')).toMatchObject({ value: 'Alice' });

    await act(async () => root.unmount());
    container.remove();
  });
});

describe('DataGrid ref callback', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('resolves feature hooks passed the DataGrid ref from their parent', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows: Row[] = [{ id: 1, name: 'Alice' }];
    let readiness: boolean[] = [];
    let exportMethods: ReturnType<typeof useGridExport> | null = null;

    function Toolbar() {
      const gridRef = useRef<DataGridRef<Row>>(null);
      const selection = useGridSelection<Row>(gridRef);
      const filtering = useGridFiltering(gridRef);
      const exporter = useGridExport(gridRef);
      const printing = useGridPrint(gridRef);
      const undoRedo = useGridUndoRedo(gridRef);

      readiness = [selection.isReady, filtering.isReady, exporter.isReady, printing.isReady, undoRedo.isReady];
      exportMethods = exporter;

      return <DataGrid ref={gridRef} rows={rows} selection="row" filtering export print editing="dblclick" undoRedo />;
    }

    await act(async () => root.render(<Toolbar />));
    await act(async () => vi.waitFor(() => expect(readiness).toEqual([true, true, true, true, true])));

    const grid = container.querySelector('tbw-grid') as DataGridElement;
    const exportPlugin = grid.getPluginByName('export') as ExportPlugin | undefined;
    if (!exportPlugin) throw new Error('Export plugin was not attached');
    const exportCsv = vi.spyOn(exportPlugin, 'exportCsv');
    exportMethods?.exportToCsv('employees.csv');
    expect(exportCsv).toHaveBeenCalledWith({ fileName: 'employees.csv' });

    await act(async () => root.unmount());
    container.remove();
  });

  it('resolves a ref target when its grid mounts after the hook', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows: Row[] = [{ id: 1, name: 'Alice' }];
    let mountGrid!: () => void;
    let selectionIsReady = false;

    function Parent() {
      const [showGrid, setShowGrid] = useState(false);
      const gridRef = useRef<DataGridRef<Row>>(null);
      selectionIsReady = useGridSelection<Row>(gridRef).isReady;
      mountGrid = () => setShowGrid(true);

      return showGrid ? <DataGrid ref={gridRef} rows={rows} selection="row" /> : null;
    }

    await act(async () => root.render(<Parent />));
    expect(selectionIsReady).toBe(false);

    await act(async () => mountGrid());
    await act(async () => vi.waitFor(() => expect(selectionIsReady).toBe(true)));

    await act(async () => root.unmount());
    container.remove();
  });

  it('resolves a retained selector-target method against the current grid after selector attributes change', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows: Row[] = [{ id: 1, name: 'Alice' }];
    let initialExporter: ReturnType<typeof useGridExport> | null = null;
    let exporterIsReady = false;

    function Parent() {
      const exporter = useGridExport('#target');
      const initialExporterRef = useRef<ReturnType<typeof useGridExport> | null>(null);
      initialExporterRef.current ??= exporter;
      initialExporter = initialExporterRef.current;
      exporterIsReady = exporter.isReady;
      return (
        <>
          <DataGrid rows={rows} export />
          <DataGrid rows={rows} export />
        </>
      );
    }

    await act(async () => root.render(<Parent />));
    const [firstGrid, secondGrid] = container.querySelectorAll('tbw-grid') as NodeListOf<DataGridElement>;

    await act(async () => {
      firstGrid.id = 'target';
      secondGrid.id = 'other';
    });
    await act(async () => vi.waitFor(() => expect(exporterIsReady).toBe(true)));

    let resolveSecondGridReady!: () => void;
    const secondGridReady = vi
      .spyOn(secondGrid, 'ready')
      .mockReturnValue(new Promise<void>((resolve) => (resolveSecondGridReady = resolve)));

    await act(async () => {
      firstGrid.id = 'other';
      secondGrid.id = 'target';
    });
    await act(async () => vi.waitFor(() => expect(exporterIsReady).toBe(false)));
    await act(async () => resolveSecondGridReady());
    await act(async () => vi.waitFor(() => expect(exporterIsReady).toBe(true)));

    const exportPlugin = secondGrid.getPluginByName('export') as ExportPlugin | undefined;
    if (!exportPlugin) throw new Error('Export plugin was not attached to the new target');
    const exportCsv = vi.spyOn(exportPlugin, 'exportCsv');
    initialExporter?.exportToCsv('employees.csv');
    expect(exportCsv).toHaveBeenCalledWith({ fileName: 'employees.csv' });

    await act(async () => root.unmount());
    secondGridReady.mockRestore();
    container.remove();
  });

  it('clears feature hook readiness when its target grid unmounts', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows: Row[] = [{ id: 1, name: 'Alice' }];
    let setGridVisible!: (visible: boolean) => void;
    let selectionIsReady = false;

    function Parent() {
      const [gridVisible, setVisible] = useState(true);
      const gridRef = useRef<DataGridRef<Row>>(null);
      selectionIsReady = useGridSelection<Row>(gridRef).isReady;
      setGridVisible = setVisible;

      return gridVisible ? <DataGrid ref={gridRef} rows={rows} selection="row" /> : null;
    }

    await act(async () => root.render(<Parent />));
    await act(async () => vi.waitFor(() => expect(selectionIsReady).toBe(true)));

    await act(async () => setGridVisible(false));
    await act(async () => vi.waitFor(() => expect(selectionIsReady).toBe(false)));

    await act(async () => root.unmount());
    container.remove();
  });

  it('clears selection readiness and state when a retained ref target disconnects', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows: Row[] = [{ id: 1, name: 'Alice' }];
    let selection: ReturnType<typeof useGridSelection<Row>> | null = null;

    function Parent() {
      const gridRef = useRef<DataGridRef<Row>>(null);
      selection = useGridSelection<Row>(gridRef);
      return (
        <div>
          <DataGrid ref={gridRef} rows={rows} selection="row" />
        </div>
      );
    }

    await act(async () => root.render(<Parent />));
    await act(async () => vi.waitFor(() => expect(selection?.isReady).toBe(true)));
    await act(async () => {
      selection?.selectAll();
      await vi.waitFor(() => expect(selection?.selection).not.toBeNull());
    });

    const wrapper = container.firstElementChild;
    if (!(wrapper instanceof HTMLElement)) throw new Error('Grid wrapper was not rendered');
    await act(async () => wrapper.remove());
    await act(async () => vi.waitFor(() => expect(selection?.isReady).toBe(false)));
    expect(selection?.selection).toBeNull();

    await act(async () => container.append(wrapper));
    await act(async () => vi.waitFor(() => expect(selection?.isReady).toBe(true)));

    await act(async () => root.unmount());
    container.remove();
  });

  it('resets selection readiness when the target changes to another initializing grid', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows: Row[] = [{ id: 1, name: 'Alice' }];
    let setTarget!: (target: 'first' | 'second') => void;
    let selectionIsReady = false;

    function Parent() {
      const [target, setActiveTarget] = useState<'first' | 'second'>('first');
      const firstGridRef = useRef<DataGridRef<Row>>(null);
      const secondGridRef = useRef<DataGridRef<Row>>(null);
      selectionIsReady = useGridSelection<Row>(target === 'first' ? firstGridRef : secondGridRef).isReady;
      setTarget = setActiveTarget;

      return (
        <>
          <DataGrid ref={firstGridRef} rows={rows} selection="row" />
          <DataGrid ref={secondGridRef} rows={rows} selection="row" />
        </>
      );
    }

    await act(async () => root.render(<Parent />));
    await act(async () => vi.waitFor(() => expect(selectionIsReady).toBe(true)));

    const secondGrid = container.querySelectorAll('tbw-grid')[1] as DataGridElement;
    let resolveSecondGridReady!: () => void;
    const secondGridReady = vi
      .spyOn(secondGrid, 'ready')
      .mockReturnValue(new Promise<void>((resolve) => (resolveSecondGridReady = resolve)));

    await act(async () => setTarget('second'));
    expect(selectionIsReady).toBe(false);

    await act(async () => root.unmount());
    resolveSecondGridReady();
    secondGridReady.mockRestore();
    container.remove();
  });

  it('resets readiness and rebinds selection when a stable ref targets another mounted grid', async () => {
    const gridContainer = document.createElement('div');
    const hookContainer = document.createElement('div');
    document.body.append(gridContainer, hookContainer);
    const gridRoot = createRoot(gridContainer);
    const hookRoot = createRoot(hookContainer);
    const rows: Row[] = [{ id: 1, name: 'Alice' }];
    const targetRef: { current: DataGridRef<Row> | null } = { current: null };
    let selection: ReturnType<typeof useGridSelection<Row>> | null = null;
    let retainedSelection: ReturnType<typeof useGridSelection<Row>> | null = null;
    let rerender!: () => void;

    function Parent() {
      const [, setVersion] = useState(0);
      const currentSelection = useGridSelection<Row>(targetRef);
      const retainedSelectionRef = useRef<ReturnType<typeof useGridSelection<Row>> | null>(null);
      retainedSelectionRef.current ??= currentSelection;
      selection = currentSelection;
      retainedSelection = retainedSelectionRef.current;
      rerender = () => setVersion((version) => version + 1);
      return null;
    }

    await act(async () =>
      gridRoot.render(
        <>
          <DataGrid rows={rows} selection="row" />
          <DataGrid rows={rows} selection="row" />
        </>,
      ),
    );
    const [firstGrid, secondGrid] = gridContainer.querySelectorAll('tbw-grid') as NodeListOf<DataGridElement>;
    targetRef.current = { element: firstGrid } as DataGridRef<Row>;

    let resolveSecondGridReady!: () => void;
    const secondGridReady = vi
      .spyOn(secondGrid, 'ready')
      .mockReturnValue(new Promise<void>((resolve) => (resolveSecondGridReady = resolve)));

    await act(async () => hookRoot.render(<Parent />));
    await act(async () => vi.waitFor(() => expect(selection?.isReady).toBe(true)));
    await act(async () => retainedSelection?.selectAll());
    await act(async () => vi.waitFor(() => expect(selection?.selection).not.toBeNull()));

    targetRef.current = { element: secondGrid } as DataGridRef<Row>;
    await act(async () => rerender());

    expect(selection?.isReady).toBe(false);
    expect(selection?.selection).toBeNull();
    expect(secondGridReady).toHaveBeenCalled();

    await act(async () => resolveSecondGridReady());
    await act(async () => vi.waitFor(() => expect(selection?.isReady).toBe(true)));
    await act(async () => retainedSelection?.selectAll());
    await act(async () => vi.waitFor(() => expect(selection?.selectedRows).toEqual(rows)));

    await act(async () => hookRoot.unmount());
    await act(async () => gridRoot.unmount());
    secondGridReady.mockRestore();
    gridContainer.remove();
    hookContainer.remove();
  });

  it('server-renders feature hooks with selector targets', () => {
    function ExportStatus() {
      return <span>{String(useGridExport('#grid').isReady)}</span>;
    }

    vi.stubGlobal('document', undefined);
    try {
      expect(() => renderToString(<ExportStatus />)).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('passes grid context to feature hooks rendered through the PortalManager', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows: Row[] = [{ id: 1, name: 'Alice' }];
    let hookIsReady = false;

    function ExportStatus() {
      hookIsReady = useGridExport().isReady;
      return <span>export-hook</span>;
    }

    await act(async () =>
      root.render(
        <DataGrid
          rows={rows}
          export
          groupingRows={{
            groupOn: (row: Row) => row.name,
            groupRowRenderer: () => <ExportStatus />,
          }}
        />,
      ),
    );

    const grid = container.querySelector('tbw-grid') as DataGridElement;
    await act(async () => vi.waitFor(() => expect(grid.textContent).toContain('export-hook')));
    await act(async () => vi.waitFor(() => expect(hookIsReady).toBe(true)));

    await act(async () => root.unmount());
    container.remove();
  });

  it('renders identical fields independently in two grids', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows: Row[] = [{ id: 1, name: 'one' }];
    const firstConfig: ReactGridConfig<Row> = { plugins: [new EditingPlugin()] };
    const secondConfig: ReactGridConfig<Row> = { plugins: [new EditingPlugin()] };

    await act(async () => {
      root.render(
        <>
          <DataGrid rows={rows} gridConfig={firstConfig}>
            <GridColumn<Row> field="name">{() => 'first-grid-renderer'}</GridColumn>
          </DataGrid>
          <DataGrid rows={rows} gridConfig={secondConfig}>
            <GridColumn<Row> field="name">{() => 'second-grid-renderer'}</GridColumn>
          </DataGrid>
        </>,
      );
    });

    const [first, second] = container.querySelectorAll('tbw-grid');
    await act(async () => {
      await vi.waitFor(() => {
        expect(first.textContent).toContain('first-grid-renderer');
        expect(second.textContent).toContain('second-grid-renderer');
      });
    });
    await act(async () => root.unmount());
  });

  it('keeps feature renderers in their own grid React tree after gridConfig.features changes (#826)', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const Owner = createContext('none');
    const Label = () => <b className="owner">{useContext(Owner)}</b>;
    const rows = [{ a: 1, b: 2 }];
    const renderers = [vi.fn(() => <Label />), vi.fn(() => <Label />)];
    const config = (revision: number): ReactGridConfig<{ a: number; b: number }> => ({
      columns: [{ field: 'a' }, { field: 'b' }],
      features: {
        groupingColumns: {
          columnGroups: [{ id: 'g', header: 'G', children: ['a', 'b'] }],
          groupHeaderRenderer: renderers[revision],
        },
      },
    });
    const firstConfig = config(0);
    const renderPair = (secondConfig: ReactGridConfig<{ a: number; b: number }>) =>
      root.render(
        <>
          <Owner.Provider value="first">
            <DataGrid rows={rows} gridConfig={firstConfig} />
          </Owner.Provider>
          <Owner.Provider value="second">
            <DataGrid rows={rows} gridConfig={secondConfig} />
          </Owner.Provider>
        </>,
      );
    const ownerLabels = (grid: Element) => [...grid.querySelectorAll('.owner')].map((el) => el.textContent);

    await act(async () => renderPair(config(0)));
    const second = container.querySelectorAll('tbw-grid')[1];
    await act(async () => vi.waitFor(() => expect(ownerLabels(second)).toEqual(['second'])));

    // A new `features` value re-runs the factory; core keeps the cached plugin
    // and adopts the fresh renderer closures (refreshUserConfigFrom).
    await act(async () => renderPair(config(1)));
    await act(async () => vi.waitFor(() => expect(renderers[1]).toHaveBeenCalled()));
    await act(async () => vi.waitFor(() => expect(ownerLabels(second)).toEqual(['second'])));
    await act(async () => root.unmount());
  });

  it('re-shows a JSX loading overlay with its own grid context after a loading toggle (#826)', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const Owner = createContext('none');
    const Loader = () => <b className="loader">{useContext(Owner)}</b>;
    const rows = [{ id: 1, name: 'one' }];
    const gridConfig: ReactGridConfig<Row> = { columns: [{ field: 'name' }], loadingRenderer: () => <Loader /> };
    const renderPair = (loading: boolean) =>
      root.render(
        <>
          <Owner.Provider value="first">
            <DataGrid rows={rows} gridConfig={gridConfig} />
          </Owner.Provider>
          <Owner.Provider value="second">
            <DataGrid rows={rows} gridConfig={gridConfig} loading={loading} />
          </Owner.Provider>
        </>,
      );
    const loaderText = (grid: Element) => grid.querySelector('.tbw-loading-overlay .loader')?.textContent;

    await act(async () => renderPair(false));
    const second = container.querySelectorAll('tbw-grid')[1] as DataGridElement;
    await act(async () => second.ready());
    await act(async () => renderPair(true));
    await act(async () => vi.waitFor(() => expect(loaderText(second)).toBe('second')));

    await act(async () => renderPair(false));
    // Make the PortalManager render while the overlay is hidden — it drops detached portals.
    const probe = second.appendChild(document.createElement('div'));
    await act(async () => getPortalManager(second)!.renderPortal('loading-toggle-probe', probe, <i />));

    await act(async () => renderPair(true));
    await act(async () => vi.waitFor(() => expect(loaderText(second)).toBe('second')));
    await act(async () => root.unmount());
  });

  it.each(['none', 'column', 'detail'] as const)(
    'does not re-assign gridConfig on parent re-render (child: %s)',
    async (child) => {
      // Spy on the gridConfig setter on the grid element prototype so we count how
      // many times the ref callback writes to it across renders.
      const container = document.createElement('div');
      document.body.appendChild(container);
      const root = createRoot(container);

      const gridConfig: ReactGridConfig<Row> = {
        columns: [
          { field: 'id', header: 'ID' },
          { field: 'name', header: 'Name' },
        ],
      };
      const rows: Row[] = [{ id: 1, name: 'one' }];

      let setRenderToken!: (n: number) => void;
      function Wrapper() {
        const [renderToken, _setRenderToken] = useState(0);
        setRenderToken = _setRenderToken;
        // Pass an unstable style to simulate a parent that re-renders on resize.
        return (
          <DataGrid<Row> rows={rows} gridConfig={gridConfig} style={{ height: 400 + renderToken }} selection="row">
            {child === 'column' && <GridColumn<Row> field="name" />}
            {child === 'detail' && <GridDetailPanel<Row>>{({ row }) => row.name}</GridDetailPanel>}
          </DataGrid>
        );
      }

      await act(async () => {
        root.render(<Wrapper />);
      });

      const gridEl = container.querySelector('tbw-grid') as DataGridElement | null;
      expect(gridEl).toBeTruthy();
      await act(async () => vi.waitFor(() => expect(gridEl?.getPluginByName('selection')).toBeDefined()));
      const selection = gridEl?.getPluginByName('selection');

      // Wrap the gridConfig setter to count writes from this point forward.
      // The initial mount has already happened; we're measuring re-render writes.
      let configWriteCount = 0;
      const proto = Object.getPrototypeOf(gridEl);
      const desc = Object.getOwnPropertyDescriptor(proto, 'gridConfig');
      expect(desc?.set).toBeTypeOf('function');
      const originalSet = desc!.set!;
      Object.defineProperty(gridEl!, 'gridConfig', {
        configurable: true,
        get: desc!.get,
        set(value) {
          configWriteCount++;
          originalSet.call(this, value);
        },
      });

      // Trigger several parent re-renders without changing gridConfig.
      await act(async () => {
        setRenderToken(1);
      });
      await act(async () => {
        setRenderToken(2);
      });
      await act(async () => {
        setRenderToken(3);
      });

      // The dedicated useEffect that syncs gridConfig only runs when
      // processedGridConfig changes (memoized on gridConfig identity), so
      // re-rendering with the same gridConfig must not re-write the setter.
      expect(configWriteCount).toBe(0);
      expect(gridEl?.getPluginByName('selection')).toBe(selection);

      await act(async () => {
        root.unmount();
      });
    },
  );
});

/**
 * #828 — documented inputs that used to be silently ignored.
 */
describe('DataGrid documented inputs (#828)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  async function mount(node: ReactNode) {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(node));
    return { container, root };
  }

  it('renders JSX renderers passed through the columns prop', async () => {
    const rows: Row[] = [{ id: 1, name: 'one' }];
    const { container, root } = await mount(
      <DataGrid<Row> rows={rows} columns={[{ field: 'name', renderer: () => <b className="jsx-cell">X</b> }]} />,
    );

    await act(async () => vi.waitFor(() => expect(container.querySelector('.jsx-cell')?.textContent).toBe('X')));
    await act(async () => root.unmount());
  });

  it('mounts columns-prop JSX renderers under the React providers when two grids are mounted', async () => {
    const Ctx = createContext('missing');
    const Reader = ({ cls }: { cls: string }) => <i className={cls}>{useContext(Ctx)}</i>;
    const rows: Row[] = [{ id: 1, name: 'one' }];
    const columns = [
      {
        field: 'name',
        renderer: () => <Reader cls="ctx-cell" />,
        headerRenderer: () => <Reader cls="ctx-header" />,
      },
    ];
    const { container, root } = await mount(
      <Ctx.Provider value="provided">
        <DataGrid<Row> rows={rows} columns={columns} />
        <DataGrid<Row> rows={rows} columns={columns} />
      </Ctx.Provider>,
    );

    const texts = (selector: string) => [...container.querySelectorAll(selector)].map((el) => el.textContent);
    await act(async () =>
      vi.waitFor(() => {
        expect(texts('.ctx-cell')).toEqual(['provided', 'provided']);
        expect(texts('.ctx-header')).toEqual(['provided', 'provided']);
      }),
    );
    await act(async () => root.unmount());
  });

  it('applies the non-renderer fields of a GridTypeProvider default (format)', async () => {
    const rows = [{ id: 1, price: 5 }];
    const { container, root } = await mount(
      <GridTypeProvider defaults={{ money: { format: (v: unknown) => `USD ${v}` } }}>
        <DataGrid rows={rows} columns={[{ field: 'price', type: 'money' }]} />
      </GridTypeProvider>,
    );

    await act(async () => vi.waitFor(() => expect(container.textContent).toContain('USD 5')));
    await act(async () => root.unmount());
  });

  it('keeps each grid on its own GridTypeProvider when sibling grids use different providers (#957)', async () => {
    const rows = [{ id: 1, price: 5 }];
    const columns = [{ field: 'price', type: 'money' }];
    const { container, root } = await mount(
      <>
        <div className="a">
          <GridTypeProvider defaults={{ money: { format: (v: unknown) => `AAA ${v}` } }}>
            <DataGrid rows={rows} columns={columns} />
          </GridTypeProvider>
        </div>
        <div className="b">
          <GridTypeProvider defaults={{ money: { format: (v: unknown) => `BBB ${v}` } }}>
            <DataGrid rows={rows} columns={columns} />
          </GridTypeProvider>
        </div>
        <div className="c">
          <DataGrid rows={rows} columns={columns} />
        </div>
      </>,
    );

    const text = (cls: string) => container.querySelector(`.${cls} tbw-grid`)?.textContent ?? '';
    await act(async () =>
      vi.waitFor(() => {
        expect(text('a')).toContain('AAA 5');
        expect(text('b')).toContain('BBB 5');
      }),
    );
    expect(text('a')).not.toContain('BBB');
    expect(text('c')).not.toMatch(/AAA|BBB/);
    await act(async () => root.unmount());
  });

  it('applies layout and class fields of a GridTypeProvider default (#942)', async () => {
    const rows = [{ id: 1, price: 5 }];
    const { container, root } = await mount(
      <GridTypeProvider defaults={{ money: { cellClass: () => 'td-neg', width: 222 } }}>
        <DataGrid rows={rows} columns={[{ field: 'price', type: 'money' }]} />
      </GridTypeProvider>,
    );

    const grid = container.querySelector('tbw-grid') as HTMLElement & { columns: { field: string; width?: number }[] };
    await act(async () =>
      vi.waitFor(() => {
        expect(container.querySelector('.td-neg')).not.toBeNull();
        expect(grid.columns.find((c) => c.field === 'price')?.width).toBe(222);
      }),
    );
    await act(async () => root.unmount());
  });

  it('attaches the adapter and type defaults before the first gridConfig assignment (#942)', async () => {
    const proto = customElements.get('tbw-grid')!.prototype as object;
    const setGridConfig = Object.getOwnPropertyDescriptor(proto, 'gridConfig')!.set!;
    const seen: { adapter: boolean; width: unknown }[] = [];
    vi.spyOn(proto as { gridConfig: unknown }, 'gridConfig', 'set').mockImplementation(function (
      this: HTMLElement & {
        __frameworkAdapter?: { getTypeDefault?(t: string, gridEl?: HTMLElement): { width?: number } | undefined };
      },
      value: unknown,
    ) {
      seen.push({
        adapter: !!this.__frameworkAdapter,
        width: this.__frameworkAdapter?.getTypeDefault?.('money', this)?.width,
      });
      setGridConfig.call(this, value);
    });

    const { root } = await mount(
      <GridTypeProvider defaults={{ money: { width: 222 } }}>
        <DataGrid rows={[{ id: 1, price: 5 }]} gridConfig={{ columns: [{ field: 'price', type: 'money' }] }} />
      </GridTypeProvider>,
    );

    expect(seen[0]).toEqual({ adapter: true, width: 222 });
    await act(async () => root.unmount());
  });

  it('warns once that onRowsChange is deprecated', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const rows: Row[] = [{ id: 1, name: 'one' }];
    const { root } = await mount(
      <>
        <DataGrid<Row> rows={rows} onRowsChange={() => undefined} />
        <DataGrid<Row> rows={rows} onRowsChange={() => undefined} />
      </>,
    );

    const calls = warn.mock.calls.filter(([msg]) => String(msg).includes('onRowsChange'));
    expect(calls).toHaveLength(1);
    await act(async () => root.unmount());
  });
});

/**
 * Smart row diffing: when `getRowId` is configured and only values changed
 * (same count, same IDs, same order), the adapter routes through
 * `el._syncRows(rows, updates)` instead of reassigning `el.rows`. Structural
 * changes (add / remove / reorder) fall back to the full `el.rows` replace.
 */
describe('DataGrid smart row diffing', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  async function mountWithSpies(initial: Row[]) {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    // Stable config so re-renders don't re-process gridConfig.
    const gridConfig: GridConfig<Row> = {
      columns: [
        { field: 'id', header: 'ID' },
        { field: 'name', header: 'Name' },
      ],
      getRowId: (r) => String(r.id),
    };

    let setRows!: (r: Row[]) => void;
    function Wrapper() {
      const [rows, _setRows] = useState<Row[]>(initial);
      setRows = _setRows;
      return <DataGrid<Row> rows={rows} gridConfig={gridConfig} />;
    }
    await act(async () => {
      root.render(<Wrapper />);
    });

    const gridEl = container.querySelector('tbw-grid') as DataGridElement<Row>;
    expect(gridEl).toBeTruthy();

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
      renderedRows: () => [...gridEl.querySelectorAll('.data-grid-row')].map((row) => row.textContent),
      syncRowsCalls,
      getRowsSetCount: () => rowsSetCount,
      setRows: (r: Row[]) => act(async () => setRows(r)),
      unmount: () => act(async () => root.unmount()),
    };
  }

  it('hands a value-only change to el._syncRows() with the new row objects, without reassigning el.rows', async () => {
    const h = await mountWithSpies([
      { id: 1, name: 'a' },
      { id: 2, name: 'b' },
    ]);

    // Same ids, same order, same length — only a value changed (new identities).
    const next = [
      { id: 1, name: 'A' },
      { id: 2, name: 'b' },
    ];
    await h.setRows(next);

    // Row 2 is a new object with equal values: nothing to sync for it.
    expect(h.syncRowsCalls).toEqual([[next, [{ id: '1', row: next[0] }]]]);
    expect(h.syncRowsCalls[0][0]).toBe(next);
    expect(h.getRowsSetCount()).toBe(0);

    await h.unmount();
  });

  it('keeps the rows the grid holds as the diff baseline when equal values are skipped', async () => {
    const initial = [{ id: 1, name: 'a' }];
    const h = await mountWithSpies(initial);

    await h.setRows([{ ...initial[0] }]);
    expect(h.syncRowsCalls).toHaveLength(0);
    initial[0].name = 'edited'; // a grid edit to the row it holds
    const next = [{ id: 1, name: 'a' }];
    await h.setRows(next);

    expect(h.syncRowsCalls).toEqual([[next, [{ id: '1', row: next[0] }]]]);

    await h.unmount();
  });

  it('falls back to el.rows assignment when el._syncRows() throws', async () => {
    const h = await mountWithSpies([{ id: 1, name: 'a' }]);
    (h.gridEl as unknown as { _syncRows: () => void })._syncRows = () => {
      throw new Error('getRowId failed on a group row');
    };

    const next = [{ id: 1, name: 'A' }];
    await h.setRows(next);

    expect(h.getRowsSetCount()).toBe(1);
    expect(h.gridEl.sourceRows).toBe(next);

    await h.unmount();
  });

  it('falls back to el.rows assignment for a structural change (reorder)', async () => {
    const h = await mountWithSpies([
      { id: 1, name: 'a' },
      { id: 2, name: 'b' },
    ]);

    // Same ids/length but reordered → structural → full replace.
    await h.setRows([
      { id: 2, name: 'b' },
      { id: 1, name: 'a' },
    ]);

    expect(h.syncRowsCalls.length).toBe(0);
    expect(h.getRowsSetCount()).toBeGreaterThan(0);

    await h.unmount();
  });

  it('falls back to el.rows assignment when a row is added', async () => {
    const h = await mountWithSpies([
      { id: 1, name: 'a' },
      { id: 2, name: 'b' },
    ]);

    await h.setRows([
      { id: 1, name: 'a' },
      { id: 2, name: 'b' },
      { id: 3, name: 'c' },
    ]);

    expect(h.syncRowsCalls.length).toBe(0);
    expect(h.getRowsSetCount()).toBeGreaterThan(0);

    await h.unmount();
  });

  it('replaces el.rows when the previous array was mutated in place before a copy is assigned (#1071)', async () => {
    const rows = [{ id: 1, name: 'a' }];
    const h = await mountWithSpies(rows);
    // Push after the queued mount renders, which would otherwise pick the row up from the mutated array.
    await act(async () => {
      for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(h.renderedRows()).toEqual(['1a']);

    rows.push({ id: 2, name: 'b' });
    await h.setRows([...rows]);
    await vi.waitFor(() => expect(h.renderedRows()).toEqual(['1a', '2b']));

    // The replaced array is a clean baseline again.
    await h.setRows([
      { id: 1, name: 'A' },
      { id: 2, name: 'b' },
    ]);
    expect(h.syncRowsCalls.length).toBe(1);

    await h.unmount();
  });

  it('drops a row pushed into the previous array when the next array does not have it (#1071)', async () => {
    const rows = [{ id: 1, name: 'a' }];
    const h = await mountWithSpies(rows);
    const original = [...rows];

    rows.push({ id: 2, name: 'b' });
    await h.setRows(original);

    expect(h.gridEl.sourceRows.map((row) => row.id)).toEqual([1]);

    await h.unmount();
  });

  it('renders an earlier rows array passed back after a value-only update (#1080)', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const gridConfig: GridConfig<Row> = {
      columns: [
        { field: 'id', header: 'ID' },
        { field: 'name', header: 'Name' },
      ],
      getRowId: (r) => String(r.id),
    };
    const original: Row[] = [{ id: 1, name: 'orig' }];
    let setRows!: (r: Row[]) => void;
    function Wrapper() {
      const [rows, _setRows] = useState<Row[]>(original);
      setRows = _setRows;
      return <DataGrid<Row> rows={rows} gridConfig={gridConfig} />;
    }
    await act(async () => root.render(<Wrapper />));
    const grid = container.querySelector('tbw-grid') as DataGridElement<Row>;
    const renderedRows = () => [...grid.querySelectorAll('.data-grid-row')].map((row) => row.textContent);
    await vi.waitFor(() => expect(renderedRows()).toEqual(['1orig']));

    await act(async () => setRows([{ id: 1, name: 'optimistic' }]));
    await vi.waitFor(() => expect(renderedRows()).toEqual(['1optimistic']));
    expect(original[0].name).toBe('orig');

    await act(async () => setRows(original));
    await vi.waitFor(() => expect(renderedRows()).toEqual(['1orig']));

    await act(async () => root.unmount());
  });
});

describe('DataGrid cell loading renderer lifecycle', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('preserves a React loading renderer while a React cell renderer is released for editing', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let loadingUnmounts = 0;

    function LoadingProbe({ size }: { size: 'large' | 'small' }) {
      useEffect(
        () => () => {
          loadingUnmounts++;
        },
        [],
      );
      return <span className="react-loading-probe">{size}</span>;
    }

    const editingPlugin = new EditingPlugin({ editOn: 'manual' });
    const gridConfig: ReactGridConfig<Row> = {
      columns: [
        { field: 'id', header: 'ID' },
        { field: 'name', header: 'Name', editable: true, renderer: () => <span>Cell</span> },
      ],
      getRowId: (row) => String(row.id),
      plugins: [editingPlugin],
      loadingRenderer: ({ size }) => <LoadingProbe size={size} />,
    };

    await act(async () => {
      root.render(<DataGrid<Row> rows={[{ id: 1, name: 'Alpha' }]} gridConfig={gridConfig} />);
    });

    const grid = container.querySelector('tbw-grid') as DataGridElement<Row>;
    await act(async () => {
      await grid.ready();
    });

    const nameCell = grid.querySelector('.data-grid-row .cell[data-col="1"]') as HTMLElement;
    await act(async () => {
      grid.setCellLoading('1', 'name', true);
      await Promise.resolve();
    });
    const loadingOverlay = nameCell.querySelector(':scope > .tbw-cell-loading-overlay');
    await vi.waitFor(() => {
      expect(loadingOverlay?.querySelector('.react-loading-probe')?.textContent).toBe('small');
    });

    act(() => editingPlugin.beginCellEdit(0, 'name'));

    expect(loadingUnmounts).toBe(0);
    expect(nameCell.querySelector('.tbw-editor-host')).not.toBeNull();
    expect(nameCell.querySelector(':scope > .tbw-cell-loading-overlay')).toBe(loadingOverlay);
    expect(loadingOverlay?.querySelector('.react-loading-probe')?.textContent).toBe('small');

    // Closing the edit releases the editor through React's releaseCell; the loader must survive.
    await act(async () => {
      editingPlugin.cancelActiveRowEdit();
      await Promise.resolve();
    });

    const closedCell = grid.querySelector('.data-grid-row .cell[data-col="1"]') as HTMLElement;
    expect(closedCell.querySelector('.tbw-editor-host')).toBeNull();
    expect(loadingUnmounts).toBe(0);
    expect(closedCell.querySelector(':scope > .tbw-cell-loading-overlay')).toBe(loadingOverlay);
    expect(loadingOverlay?.querySelector('.react-loading-probe')?.textContent).toBe('small');

    act(() => grid.setCellLoading('1', 'name', false));
    expect(loadingUnmounts).toBe(1);

    await act(async () => {
      root.unmount();
    });
  });
});

describe('DataGrid declarative <GridColumn editable>', () => {
  it('keeps columns editable after the adapter attaches and refreshes them (#825)', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const rows = [{ id: 1, name: 'Alpha' }];

    await act(async () => {
      root.render(
        <DataGrid<Row> rows={rows} editing="dblclick">
          <GridColumn field="id" />
          <GridColumn field="name" editable />
        </DataGrid>,
      );
    });
    const grid = container.querySelector('tbw-grid') as DataGridElement<Row>;
    // The mount effect's refreshColumns() runs in the first frame, its render in the next one.
    await act(async () => {
      await grid.ready();
      for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    act(() => grid.getPlugin(EditingPlugin)?.beginBulkEdit(0));
    const editing = [...grid.querySelectorAll('.cell.editing')].map((cell) => cell.getAttribute('data-field'));
    expect(editing).toEqual(['name']);

    await act(async () => root.unmount());
    container.remove();
  });
});
