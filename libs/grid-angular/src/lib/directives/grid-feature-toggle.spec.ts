/**
 * @vitest-environment happy-dom
 */
import '@angular/compiler';
import { signal } from '@angular/core';
import { DataGridElement } from '@toolbox-web/grid';
import '@toolbox-web/grid/features/filtering';
import '@toolbox-web/grid/features/selection';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerFeatureClaim, unregisterFeatureClaim } from '../internal/feature-claims';

const state = vi.hoisted(() => ({
  grid: null as HTMLElement | null,
  effects: [] as Array<() => void>,
}));

vi.mock('@angular/core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@angular/core')>();
  return {
    ...core,
    inject: (token: unknown) => {
      if (token === core.ElementRef) return { nativeElement: state.grid };
      if (token === core.EnvironmentInjector) return { get: () => null };
      return null;
    },
    input: (initial?: unknown) => () => initial,
    output: () => ({ emit: () => undefined }),
    effect: (callback: () => void) => {
      state.effects.push(callback);
      return { destroy: () => undefined };
    },
  };
});

const { Grid } = await import('./grid.directive');

afterEach(() => {
  state.effects.length = 0;
  document.body.innerHTML = '';
});

describe('Grid feature directives', () => {
  it.each([false, undefined])('removes the last feature when filtering becomes %s', async (disabled) => {
    const grid = document.createElement('tbw-grid') as DataGridElement;
    state.grid = grid;
    document.body.appendChild(grid);
    grid.rows = [{ name: 'Alice' }];
    const filtering = signal<boolean | undefined>(true);
    registerFeatureClaim(grid, 'filtering', () => filtering());

    const directive = new Grid();
    directive.ngOnInit();
    state.effects[0]();
    await vi.waitFor(() => expect(grid.getPluginByName('filtering')).toBeDefined());

    filtering.set(disabled);
    state.effects[0]();
    await vi.waitFor(() => expect(grid.getPluginByName('filtering')).toBeUndefined());

    unregisterFeatureClaim(grid, 'filtering');
    directive.ngOnDestroy();
  });

  it('preserves the base config and another feature when filtering is disabled and re-enabled', async () => {
    const grid = document.createElement('tbw-grid') as DataGridElement;
    state.grid = grid;
    document.body.appendChild(grid);
    grid.rows = [{ name: 'Alice' }];
    const filtering = signal(true);
    registerFeatureClaim(grid, 'filtering', () => filtering());
    registerFeatureClaim(grid, 'selection', () => 'row');

    const directive = new Grid();
    Object.defineProperty(directive, 'gridConfig', { value: () => ({ rowHeight: 40 }) });
    directive.ngOnInit();
    state.effects[0]();
    await vi.waitFor(() => expect(grid.getPluginByName('filtering')).toBeDefined());
    filtering.set(false);
    state.effects[0]();
    await vi.waitFor(() => expect(grid.getPluginByName('filtering')).toBeUndefined());
    expect(grid.getPluginByName('selection')).toBeDefined();
    expect(grid.gridConfig?.rowHeight).toBe(40);
    filtering.set(true);
    state.effects[0]();
    await vi.waitFor(() => expect(grid.getPluginByName('filtering')).toBeDefined());
    expect(grid.getPluginByName('selection')).toBeDefined();

    unregisterFeatureClaim(grid, 'filtering');
    unregisterFeatureClaim(grid, 'selection');
    directive.ngOnDestroy();
  });

  it('preserves feature plugin instances across unrelated config and core input changes', async () => {
    const grid = document.createElement('tbw-grid') as DataGridElement;
    state.grid = grid;
    document.body.appendChild(grid);

    const filteringConfig = signal({ debounceMs: 50 });
    const gridConfig = signal({ rowHeight: 40 });
    const sortable = signal(false);
    registerFeatureClaim(grid, 'filtering', () => filteringConfig());

    const directive = new Grid();
    Object.defineProperty(directive, 'gridConfig', { value: () => gridConfig() });
    Object.defineProperty(directive, 'sortable', { value: () => sortable() });
    directive.ngOnInit();
    state.effects[0]();
    await vi.waitFor(() => expect(grid.getPluginByName('filtering')).toBeDefined());
    const initialPlugin = grid.getPluginByName('filtering');
    initialPlugin?.setFilter('name', { type: 'text', operator: 'contains', value: 'Alice' }, { silent: true });
    expect(initialPlugin?.getFilter('name')).toBeDefined();

    gridConfig.set({ rowHeight: 48 });
    sortable.set(true);
    state.effects[0]();
    await vi.waitFor(() => expect(grid.gridConfig?.rowHeight).toBe(48));
    expect(grid.getPluginByName('filtering')?.getFilter('name')).toMatchObject({ value: 'Alice' });
    expect(grid.getPluginByName('filtering')).toBe(initialPlugin);

    filteringConfig.set({ debounceMs: 100 });
    state.effects[0]();
    await vi.waitFor(() => expect(grid.getPluginByName('filtering')).not.toBe(initialPlugin));

    unregisterFeatureClaim(grid, 'filtering');
    directive.ngOnDestroy();
  });

  it('clears the last standalone config override when it becomes undefined', async () => {
    const grid = document.createElement('tbw-grid') as DataGridElement;
    state.grid = grid;
    document.body.appendChild(grid);
    let sortable: boolean | undefined = false;
    const directive = new Grid();
    Object.defineProperty(directive, 'sortable', { value: () => sortable });
    directive.ngOnInit();

    state.effects[0]();
    await vi.waitFor(() => expect(grid.gridConfig.sortable).toBe(false));
    sortable = undefined;
    state.effects[0]();
    await vi.waitFor(() => expect(grid._sourceConfig?.sortable).toBeUndefined());
    directive.ngOnDestroy();
  });
});

describe('Grid rows input (#1071)', () => {
  it('replaces grid.rows when the previous array was mutated in place before a copy is assigned', async () => {
    type Row = { id: number; name: string };
    const grid = document.createElement('tbw-grid') as DataGridElement<Row>;
    state.grid = grid;
    document.body.appendChild(grid);
    const syncRows = vi.spyOn(grid, '_syncRows').mockImplementation(() => undefined);

    let rows: Row[] = [{ id: 1, name: 'a' }];
    const directive = new Grid();
    Object.defineProperty(directive, 'gridConfig', { value: () => ({ getRowId: (row: Row) => String(row.id) }) });
    Object.defineProperty(directive, 'rows', { value: () => rows });
    const renderedRows = () => [...grid.querySelectorAll('.data-grid-row')].map((row) => row.textContent);
    const runEffects = () => state.effects.forEach((run) => run());
    runEffects();
    // Push after the first render, which would otherwise pick the row up from the mutated array.
    await vi.waitFor(() => expect(renderedRows()).toEqual(['1a']));

    rows.push({ id: 2, name: 'b' });
    rows = [...rows];
    runEffects();
    await vi.waitFor(() => expect(renderedRows()).toEqual(['1a', '2b']));

    // The replaced array is a clean baseline again.
    rows = [{ id: 1, name: 'A' }, rows[1]];
    runEffects();
    expect(syncRows).toHaveBeenCalledExactlyOnceWith(rows, [{ id: '1', row: rows[0] }]);

    // Equal values in new objects hand nothing over and keep the held rows as the baseline.
    const held = rows;
    rows = held.map((row) => ({ ...row }));
    runEffects();
    expect(syncRows).toHaveBeenCalledTimes(1);
    held[0].name = 'edited'; // a grid edit to the row it holds
    rows = held.map((row) => ({ ...row, name: row.id === 1 ? 'A' : row.name }));
    runEffects();
    expect(syncRows).toHaveBeenCalledTimes(2);

    // A sync the grid cannot resolve falls back to a full replace.
    syncRows.mockImplementation(() => {
      throw new Error('getRowId failed on a group row');
    });
    rows = [rows[0], { id: 2, name: 'B' }];
    runEffects();
    expect(grid.sourceRows).toBe(rows);
  });

  it('renders an earlier rows array passed back after a value-only update (#1080)', async () => {
    type Row = { id: number; name: string };
    const grid = document.createElement('tbw-grid') as DataGridElement<Row>;
    state.grid = grid;
    document.body.appendChild(grid);
    const original: Row[] = [{ id: 1, name: 'orig' }];
    let rows = original;
    const directive = new Grid();
    Object.defineProperty(directive, 'gridConfig', { value: () => ({ getRowId: (row: Row) => String(row.id) }) });
    Object.defineProperty(directive, 'rows', { value: () => rows });
    const renderedRows = () => [...grid.querySelectorAll('.data-grid-row')].map((row) => row.textContent);
    const runEffects = () => state.effects.forEach((run) => run());
    runEffects();
    await vi.waitFor(() => expect(renderedRows()).toEqual(['1orig']));

    rows = [{ id: 1, name: 'optimistic' }];
    runEffects();
    await vi.waitFor(() => expect(renderedRows()).toEqual(['1optimistic']));
    expect(original[0].name).toBe('orig');

    rows = original;
    runEffects();
    await vi.waitFor(() => expect(renderedRows()).toEqual(['1orig']));
  });
});

describe('Grid render outputs (#815)', () => {
  it('emits the render detail once to (tbwRender) and the deprecated (render), and detaches both', () => {
    const grid = document.createElement('div');
    state.grid = grid;
    const directive = new Grid();
    const tbwRender = vi.fn();
    const render = vi.fn();
    Object.defineProperty(directive, 'tbwRender', { value: { emit: tbwRender } });
    Object.defineProperty(directive, 'render', { value: { emit: render } });
    directive.ngOnInit();

    const detail = { phase: 4 };
    grid.dispatchEvent(new CustomEvent('render', { detail }));
    expect(tbwRender.mock.calls).toEqual([[detail]]);
    expect(render.mock.calls).toEqual([[detail]]);

    directive.ngOnDestroy();
    grid.dispatchEvent(new CustomEvent('render', { detail }));
    expect(tbwRender).toHaveBeenCalledTimes(1);
    expect(render).toHaveBeenCalledTimes(1);
  });
});
