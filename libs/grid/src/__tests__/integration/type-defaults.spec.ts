/**
 * Tests for type-level renderer and editor defaults.
 *
 * Tests the resolution priority:
 * 1. Column-level (highest priority)
 * 2. Grid-level typeDefaults
 * 3. App-level (framework adapter getTypeDefault)
 * 4. Built-in
 * 5. Fallback (plain text)
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../lib/core/grid';
import type { ColumnConfig, FrameworkAdapter, GridConfig } from '../../lib/core/types';
import { EditingPlugin } from '../../lib/plugins/editing';
import { waitUpgrade } from '../../../test/helpers';

interface TestRow {
  id: number;
  name: string;
  country: string;
  status: string;
  price: number;
}

const testData: TestRow[] = [
  { id: 1, name: 'Alice', country: 'US', status: 'active', price: 100 },
  { id: 2, name: 'Bob', country: 'UK', status: 'pending', price: 200 },
];

describe('Type Defaults - Renderer Resolution', () => {
  let grid: HTMLElement & { gridConfig: GridConfig<TestRow>; rows: TestRow[] };

  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('uses column-level renderer over type default', async () => {
    grid = document.createElement('tbw-grid') as any;
    document.body.appendChild(grid);

    const columnRenderer = vi.fn((ctx) => {
      const span = document.createElement('span');
      span.className = 'column-renderer';
      span.textContent = ctx.value;
      return span;
    });

    const typeRenderer = vi.fn((ctx) => {
      const span = document.createElement('span');
      span.className = 'type-renderer';
      span.textContent = ctx.value;
      return span;
    });

    grid.gridConfig = {
      columns: [{ field: 'name' }, { field: 'country', type: 'country' as any, renderer: columnRenderer }],
      typeDefaults: {
        country: { renderer: typeRenderer },
      },
    };
    grid.rows = testData;

    await waitUpgrade(grid);

    // Column-level renderer should be called, not type-level
    expect(columnRenderer).toHaveBeenCalled();
    expect(typeRenderer).not.toHaveBeenCalled();

    // Verify the DOM has the column renderer's output (use .cell to target data cells, not header)
    const cell = grid.querySelector('.cell[data-field="country"] .column-renderer');
    expect(cell).toBeTruthy();
  }, 20000);

  it('uses grid-level typeDefaults when column has no renderer', async () => {
    grid = document.createElement('tbw-grid') as any;
    document.body.appendChild(grid);

    const typeRenderer = vi.fn((ctx) => {
      const span = document.createElement('span');
      span.className = 'type-renderer';
      span.textContent = `🏳️ ${ctx.value}`;
      return span;
    });

    grid.gridConfig = {
      columns: [{ field: 'name' }, { field: 'country', type: 'country' as any }],
      typeDefaults: {
        country: { renderer: typeRenderer },
      },
    };
    grid.rows = testData;

    await waitUpgrade(grid);

    // Type-level renderer should be called
    expect(typeRenderer).toHaveBeenCalled();

    // Verify the DOM has the type renderer's output (use .cell to target data cells)
    const cell = grid.querySelector('.cell[data-field="country"] .type-renderer');
    expect(cell).toBeTruthy();
    expect(cell!.textContent).toContain('🏳️');
  }, 20000);

  it('uses built-in renderer when no custom renderer is defined', async () => {
    grid = document.createElement('tbw-grid') as any;
    document.body.appendChild(grid);

    grid.gridConfig = {
      columns: [{ field: 'name' }, { field: 'status', type: 'boolean' as any }],
      typeDefaults: {}, // Empty - no type defaults
    };
    // Override status to be a boolean for this test
    grid.rows = [{ id: 1, name: 'Alice', country: 'US', status: true as any, price: 100 }];

    await waitUpgrade(grid);

    // Built-in boolean renderer should create checkbox
    const checkbox = grid.querySelector('[data-field="status"] [role="checkbox"]');
    expect(checkbox).toBeTruthy();
  }, 20000);

  it('overrides built-in boolean renderer with grid-level typeDefaults', async () => {
    grid = document.createElement('tbw-grid') as any;
    document.body.appendChild(grid);

    const customBooleanRenderer = vi.fn((ctx) => {
      const span = document.createElement('span');
      span.className = 'custom-boolean-renderer';
      span.textContent = ctx.value ? '✓ Yes' : '✗ No';
      return span;
    });

    grid.gridConfig = {
      columns: [{ field: 'name' }, { field: 'active', type: 'boolean' }],
      typeDefaults: {
        boolean: { renderer: customBooleanRenderer },
      },
    };
    grid.rows = [
      { id: 1, name: 'Alice', country: 'US', status: 'active', price: 100, active: true } as any,
      { id: 2, name: 'Bob', country: 'UK', status: 'pending', price: 200, active: false } as any,
    ];

    await waitUpgrade(grid);

    // Custom boolean renderer should be called instead of built-in
    expect(customBooleanRenderer).toHaveBeenCalled();

    // Verify the DOM has the custom renderer's output (NOT the built-in checkbox)
    const customCell = grid.querySelector('.custom-boolean-renderer');
    expect(customCell).toBeTruthy();
    expect(customCell?.textContent).toContain('Yes');

    // Should NOT have the built-in checkbox
    const checkbox = grid.querySelector('[data-field="active"] [role="checkbox"]');
    expect(checkbox).toBeFalsy();
  }, 20000);

  it('overrides built-in boolean renderer when columns and gridConfig are separate props', async () => {
    grid = document.createElement('tbw-grid') as any;
    document.body.appendChild(grid);

    const customBooleanRenderer = vi.fn((ctx) => {
      const span = document.createElement('span');
      span.className = 'custom-boolean-renderer';
      span.textContent = ctx.value ? '✓ Yes' : '✗ No';
      return span;
    });

    // Simulating how cargo-tracker-apps passes props:
    // - columns as separate property
    // - gridConfig with only typeDefaults
    grid.gridConfig = {
      typeDefaults: {
        boolean: { renderer: customBooleanRenderer },
      },
    };
    (grid as any).columns = [
      { field: 'name' },
      { field: 'available', header: 'Available', type: 'boolean', width: 75 },
    ];
    grid.rows = [{ id: 1, name: 'Alice', available: true } as any, { id: 2, name: 'Bob', available: false } as any];

    await waitUpgrade(grid);

    // Custom boolean renderer should be called instead of built-in
    expect(customBooleanRenderer).toHaveBeenCalled();

    // Verify the DOM has the custom renderer's output
    const customCell = grid.querySelector('.custom-boolean-renderer');
    expect(customCell).toBeTruthy();

    // Should NOT have the built-in checkbox
    const checkbox = grid.querySelector('[data-field="available"] [role="checkbox"]');
    expect(checkbox).toBeFalsy();
  }, 20000);

  it('uses plain text fallback for custom type without renderer', async () => {
    grid = document.createElement('tbw-grid') as any;
    document.body.appendChild(grid);

    grid.gridConfig = {
      columns: [{ field: 'name' }, { field: 'country', type: 'unknown-custom-type' as any }],
      typeDefaults: {}, // No type defaults for 'unknown-custom-type'
    };
    grid.rows = testData;

    await waitUpgrade(grid);

    // Should render as plain text (use role="gridcell" to target data cells, not headers)
    const cell = grid.querySelector('[role="gridcell"][data-field="country"]');
    expect(cell?.textContent?.trim()).toBe('US');
  }, 20000);

  it('supports multiple custom types with different renderers', async () => {
    grid = document.createElement('tbw-grid') as any;
    document.body.appendChild(grid);

    const countryRenderer = vi.fn((ctx) => {
      const span = document.createElement('span');
      span.className = 'country-cell';
      span.textContent = `🌍 ${ctx.value}`;
      return span;
    });

    const statusRenderer = vi.fn((ctx) => {
      const span = document.createElement('span');
      span.className = 'status-badge';
      span.textContent = ctx.value.toUpperCase();
      return span;
    });

    grid.gridConfig = {
      columns: [
        { field: 'name' },
        { field: 'country', type: 'country' as any },
        { field: 'status', type: 'status' as any },
      ],
      typeDefaults: {
        country: { renderer: countryRenderer },
        status: { renderer: statusRenderer },
      },
    };
    grid.rows = testData;

    await waitUpgrade(grid);

    expect(countryRenderer).toHaveBeenCalled();
    expect(statusRenderer).toHaveBeenCalled();

    const countryCell = grid.querySelector('.country-cell');
    const statusCell = grid.querySelector('.status-badge');
    expect(countryCell?.textContent).toContain('🌍');
    expect(statusCell?.textContent).toBe('ACTIVE');
  }, 20000);
});

describe('Type Defaults - Editor Resolution', () => {
  let grid: HTMLElement & { gridConfig: GridConfig<TestRow>; rows: TestRow[] };

  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('uses column-level editor over type default editor', async () => {
    grid = document.createElement('tbw-grid') as any;
    document.body.appendChild(grid);

    const columnEditor = vi.fn((ctx) => {
      const input = document.createElement('input');
      input.className = 'column-editor';
      input.value = ctx.value;
      return input;
    });

    const typeEditor = vi.fn((ctx) => {
      const input = document.createElement('input');
      input.className = 'type-editor';
      input.value = ctx.value;
      return input;
    });

    grid.gridConfig = {
      columns: [{ field: 'name' }, { field: 'country', type: 'country' as any, editable: true, editor: columnEditor }],
      typeDefaults: {
        country: { editor: typeEditor },
      },
      plugins: [new EditingPlugin({ editOn: 'click' })],
    };
    grid.rows = testData;

    await waitUpgrade(grid);

    // Simulate click to start editing (use role="gridcell" to target data cells)
    const cell = grid.querySelector('[role="gridcell"][data-field="country"]') as HTMLElement;
    expect(cell).toBeTruthy();
    cell?.click();
    await new Promise((r) => setTimeout(r, 100));

    // Column-level editor should be called
    expect(columnEditor).toHaveBeenCalled();
    expect(typeEditor).not.toHaveBeenCalled();

    const editor = grid.querySelector('.column-editor');
    expect(editor).toBeTruthy();
  }, 20000);

  it('uses grid-level typeDefaults editor when column has no editor', async () => {
    grid = document.createElement('tbw-grid') as any;
    document.body.appendChild(grid);

    const typeEditor = vi.fn((ctx) => {
      const select = document.createElement('select');
      select.className = 'type-editor';
      ['US', 'UK', 'CA'].forEach((code) => {
        const opt = document.createElement('option');
        opt.value = code;
        opt.textContent = code;
        opt.selected = code === ctx.value;
        select.appendChild(opt);
      });
      return select;
    });

    grid.gridConfig = {
      columns: [{ field: 'name' }, { field: 'country', type: 'country' as any, editable: true }],
      typeDefaults: {
        country: { editor: typeEditor },
      },
      plugins: [new EditingPlugin({ editOn: 'click' })],
    };
    grid.rows = testData;

    await waitUpgrade(grid);

    // Simulate click to start editing (use role="gridcell" to target data cells)
    const cell = grid.querySelector('[role="gridcell"][data-field="country"]') as HTMLElement;
    expect(cell).toBeTruthy();
    cell?.click();
    await new Promise((r) => setTimeout(r, 100));

    // Type-level editor should be called
    expect(typeEditor).toHaveBeenCalled();

    const editor = grid.querySelector('.type-editor');
    expect(editor).toBeTruthy();
    expect(editor?.tagName).toBe('SELECT');
  }, 20000);
});

describe('Type Defaults - editorParams Merging', () => {
  let grid: HTMLElement & { gridConfig: GridConfig<TestRow>; rows: TestRow[] };

  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('merges type-level editorParams with column-level (column wins on conflict)', async () => {
    grid = document.createElement('tbw-grid') as any;
    document.body.appendChild(grid);

    grid.gridConfig = {
      columns: [
        { field: 'name' },
        {
          field: 'price',
          type: 'number',
          editable: true,
          editorParams: { max: 500 }, // Column-level overrides max
        },
      ],
      typeDefaults: {
        number: {
          editorParams: { min: 0, max: 1000, step: 0.01 }, // Type-level defaults
        },
      },
      plugins: [new EditingPlugin({ editOn: 'click' })],
    };
    grid.rows = testData;

    await waitUpgrade(grid);

    // Get the effective column config
    const config = await (grid as any).getConfig();
    const priceCol = config.columns.find((c: ColumnConfig) => c.field === 'price');

    // Should have merged: min=0 (from type), max=500 (column wins), step=0.01 (from type)
    expect(priceCol.editorParams).toEqual({
      min: 0,
      max: 500,
      step: 0.01,
    });
  }, 20000);

  it('uses type-level editorParams when column has none', async () => {
    grid = document.createElement('tbw-grid') as any;
    document.body.appendChild(grid);

    grid.gridConfig = {
      columns: [{ field: 'name' }, { field: 'price', type: 'number', editable: true }],
      typeDefaults: {
        number: {
          editorParams: { min: 0, max: 1000, step: 0.01 },
        },
      },
      plugins: [new EditingPlugin({ editOn: 'click' })],
    };
    grid.rows = testData;

    await waitUpgrade(grid);

    const config = await (grid as any).getConfig();
    const priceCol = config.columns.find((c: ColumnConfig) => c.field === 'price');

    // Should have type-level editorParams
    expect(priceCol.editorParams).toEqual({
      min: 0,
      max: 1000,
      step: 0.01,
    });
  }, 20000);
});

describe('Type Defaults - ColumnType Extension', () => {
  it('allows custom type strings while keeping IntelliSense for built-ins', () => {
    // This test verifies TypeScript accepts custom type strings
    // The actual type checking happens at compile time
    const columns: ColumnConfig<TestRow>[] = [
      { field: 'name', type: 'string' }, // Built-in
      { field: 'price', type: 'number' }, // Built-in
      { field: 'country', type: 'country' as any }, // Custom type
      { field: 'status', type: 'status' as any }, // Custom type
    ];

    expect(columns).toHaveLength(4);
    expect(columns[0].type).toBe('string');
    expect(columns[2].type).toBe('country');
  });
});

describe('Type Defaults - Framework Adapter Integration', () => {
  let grid: HTMLElement & { gridConfig: GridConfig<TestRow>; rows: TestRow[]; __frameworkAdapter?: FrameworkAdapter };

  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('uses app-level registry from framework adapter when no grid-level default', async () => {
    grid = document.createElement('tbw-grid') as any;
    document.body.appendChild(grid);

    const adapterRenderer = vi.fn((ctx) => {
      const span = document.createElement('span');
      span.className = 'adapter-renderer';
      span.textContent = `[Adapter] ${ctx.value}`;
      return span;
    });

    // Mock framework adapter with getTypeDefault
    const mockAdapter: FrameworkAdapter = {
      canHandle: () => false,
      createRenderer: () => () => null,
      createEditor: () => () => document.createElement('input'),
      getTypeDefault: (type: string) => {
        if (type === 'country') {
          return { renderer: adapterRenderer };
        }
        return undefined;
      },
    };

    grid.gridConfig = {
      columns: [{ field: 'name' }, { field: 'country', type: 'country' as any }],
      // No typeDefaults - should fall through to adapter
    };
    grid.rows = testData;

    // Inject mock adapter before upgrade
    (grid as any).__frameworkAdapter = mockAdapter;

    await waitUpgrade(grid);

    // Adapter renderer should be called
    expect(adapterRenderer).toHaveBeenCalled();

    const cell = grid.querySelector('.adapter-renderer');
    expect(cell).toBeTruthy();
    expect(cell?.textContent).toContain('[Adapter]');
  }, 20000);

  it('uses an adapter viewRenderer as a renderer alias (#942)', async () => {
    grid = document.createElement('tbw-grid') as any;
    document.body.appendChild(grid);
    const viewRenderer = vi.fn((ctx) => {
      const span = document.createElement('span');
      span.className = 'adapter-view-renderer';
      span.textContent = String(ctx.value);
      return span;
    });
    (grid as any).__frameworkAdapter = {
      canHandle: () => false,
      createRenderer: () => () => null,
      createEditor: () => () => document.createElement('input'),
      getTypeDefault: (type: string) => (type === 'country' ? { viewRenderer } : undefined),
    } satisfies FrameworkAdapter;
    grid.gridConfig = { columns: [{ field: 'name' }, { field: 'country', type: 'country' as any }] };
    grid.rows = testData;

    await waitUpgrade(grid);

    expect(grid.querySelector('.adapter-view-renderer')).toBeTruthy();
  }, 20000);

  it('grid-level typeDefaults take precedence over adapter', async () => {
    grid = document.createElement('tbw-grid') as any;
    document.body.appendChild(grid);

    const gridRenderer = vi.fn((ctx) => {
      const span = document.createElement('span');
      span.className = 'grid-renderer';
      span.textContent = `[Grid] ${ctx.value}`;
      return span;
    });

    const adapterRenderer = vi.fn((ctx) => {
      const span = document.createElement('span');
      span.className = 'adapter-renderer';
      span.textContent = `[Adapter] ${ctx.value}`;
      return span;
    });

    const mockAdapter: FrameworkAdapter = {
      canHandle: () => false,
      createRenderer: () => () => null,
      createEditor: () => () => document.createElement('input'),
      getTypeDefault: (type: string) => {
        if (type === 'country') {
          return { renderer: adapterRenderer };
        }
        return undefined;
      },
    };

    grid.gridConfig = {
      columns: [{ field: 'name' }, { field: 'country', type: 'country' as any }],
      typeDefaults: {
        country: { renderer: gridRenderer },
      },
    };
    grid.rows = testData;

    (grid as any).__frameworkAdapter = mockAdapter;

    await waitUpgrade(grid);

    // Grid-level renderer should be called, not adapter
    expect(gridRenderer).toHaveBeenCalled();
    expect(adapterRenderer).not.toHaveBeenCalled();

    const cell = grid.querySelector('.grid-renderer');
    expect(cell).toBeTruthy();
  }, 20000);
});

describe('Type Defaults - Light DOM tbw-grid-type', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('registers declarative type defaults and reuses one template across multiple columns', async () => {
    const grid = document.createElement('tbw-grid') as any;
    grid.innerHTML = `
      <tbw-grid-type name="currency" data-currency="USD">
        <tbw-grid-column-view>
          <span class="currency-cell">{{ typeDefault.currency }} {{ value }}</span>
        </tbw-grid-column-view>
      </tbw-grid-type>
      <tbw-grid-column field="price" type="currency"></tbw-grid-column>
      <tbw-grid-column field="cost" type="currency"></tbw-grid-column>
      <tbw-grid-column field="name" type="string"></tbw-grid-column>
    `;
    grid.rows = [
      { id: 1, name: 'Alice', country: 'US', status: 'active', price: 100, cost: 50 },
      { id: 2, name: 'Bob', country: 'UK', status: 'pending', price: 200, cost: 80 },
    ];
    document.body.appendChild(grid);

    await waitUpgrade(grid);

    const priceCell = grid.querySelector('[role="gridcell"][data-field="price"] .currency-cell');
    const costCell = grid.querySelector('[role="gridcell"][data-field="cost"] .currency-cell');
    expect(priceCell?.textContent).toContain('USD 100');
    expect(costCell?.textContent).toContain('USD 50');
  }, 20000);

  it('lets programmatic typeDefaults override declarative tbw-grid-type', async () => {
    const grid = document.createElement('tbw-grid') as any;
    const programmaticRenderer = vi.fn((ctx) => {
      const el = document.createElement('span');
      el.className = 'programmatic-currency';
      el.textContent = `OVERRIDE ${ctx.value}`;
      return el;
    });

    grid.innerHTML = `
      <tbw-grid-type name="currency" data-currency="USD">
        <tbw-grid-column-view>
          <span class="currency-cell">{{ typeDefault.currency }} {{ value }}</span>
        </tbw-grid-column-view>
      </tbw-grid-type>
      <tbw-grid-column field="price" type="currency"></tbw-grid-column>
    `;
    grid.gridConfig = {
      typeDefaults: {
        currency: {
          renderer: programmaticRenderer,
        },
      },
    };
    grid.rows = [{ id: 1, name: 'Alice', country: 'US', status: 'active', price: 100 }];
    document.body.appendChild(grid);

    await waitUpgrade(grid);

    expect(programmaticRenderer).toHaveBeenCalled();
    expect(grid.querySelector('.programmatic-currency')).toBeTruthy();
    // The declarative template must NOT render into cells (programmatic won).
    // Scope to rendered cells: the raw `<tbw-grid-type>` template markup stays
    // in light DOM by design (config elements are hidden via CSS, not removed),
    // so an unscoped `.currency-cell` query would match the inert template.
    expect(grid.querySelector('[role="gridcell"] .currency-cell')).toBeFalsy();
  }, 20000);

  /**
   * Mount a grid whose `currency` type carries only a `<tbw-grid-column-editor>`
   * template, click the price cell, and resolve with the rendered editor input.
   * Scoped to the rendered cell — the raw template input stays in light DOM by
   * design, so an unscoped `.currency-editor` query would match the inert
   * template (value `{{ value }}`) first.
   */
  async function openCurrencyTypeEditor(price: number | null): Promise<HTMLInputElement> {
    const grid = document.createElement('tbw-grid') as any;
    grid.innerHTML = `
      <tbw-grid-type name="currency" data-currency="USD">
        <tbw-grid-column-editor>
          <input class="currency-editor" value="{{ value }}" />
        </tbw-grid-column-editor>
      </tbw-grid-type>
      <tbw-grid-column field="price" type="currency" editable></tbw-grid-column>
    `;
    grid.gridConfig = { plugins: [new EditingPlugin({ editOn: 'click' })] };
    grid.rows = [{ id: 1, name: 'Alice', country: 'US', status: 'active', price }];
    document.body.appendChild(grid);
    await waitUpgrade(grid);

    const priceCell = grid.querySelector('[role="gridcell"][data-field="price"]') as HTMLElement;
    expect(priceCell).toBeTruthy();
    priceCell.click();
    const selector = '[role="gridcell"][data-field="price"] .currency-editor';
    await vi.waitFor(() => expect(grid.querySelector(selector)).toBeTruthy());
    return grid.querySelector(selector) as HTMLInputElement;
  }

  it('supports editor-only tbw-grid-type definitions for editing plugin', async () => {
    const editor = await openCurrencyTypeEditor(100);
    expect(editor.value).toBe('100');
  }, 20000);

  it('renders a tbw-grid-type editor template for a blank cell (every {{ }} empty, PR #578)', async () => {
    const editor = await openCurrencyTypeEditor(null);
    expect(editor.value).toBe('');
  }, 20000);
});
