# @toolbox-web/grid

[![npm](https://img.shields.io/npm/v/@toolbox-web/grid)](https://www.npmjs.com/package/@toolbox-web/grid)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![GitHub Sponsors](https://img.shields.io/badge/Sponsor-❤-ea4aaa?logo=github)](https://github.com/sponsors/OysteinAmundsen)

A high-performance, framework-agnostic data grid built with pure TypeScript and native Web Components. Zero runtime dependencies.

## Installation

```bash
npm install @toolbox-web/grid
```

## Quick Start

```typescript
import '@toolbox-web/grid';
import { createGrid } from '@toolbox-web/grid';

const grid = createGrid<Employee>({
  columns: [
    { field: 'name', header: 'Name' },
    { field: 'email', header: 'Email' },
  ],
});
grid.rows = data;
document.body.appendChild(grid);
```

### Factory Functions

Use `createGrid<T>()` for typed grid creation (avoids manual casting):

```typescript
import { createGrid, queryGrid } from '@toolbox-web/grid';

// Create a new typed grid
const grid = createGrid<Employee>({
  columns: [{ field: 'name' }],
  features: { selection: 'row' },
});

// Query an existing grid with proper typing
const existing = queryGrid<Employee>('#my-grid');
```

> [!TIP]
> For complete examples, see the [documentation](https://toolboxjs.com/).

---

## Configuration

The grid supports multiple configuration methods, all converging into a **single source of truth** (`effectiveConfig`).

### Configuration Methods

**1. Via `gridConfig` (recommended for complex setups):**

```typescript
import '@toolbox-web/grid/features/selection';
import '@toolbox-web/grid/features/editing';

grid.gridConfig = {
  columns: [{ field: 'name' }, { field: 'age', type: 'number' }],
  fitMode: 'stretch',
  features: { selection: 'row', editing: true },
  shell: { header: { title: 'My Data Grid' } },
};
```

**2. Via individual properties (convenience for simple cases):**

```typescript
grid.columns = [{ field: 'name' }, { field: 'age' }];
grid.fitMode = 'stretch';
```

**3. Via Light DOM (declarative HTML):**

```html
<tbw-grid>
  <tbw-grid-column field="name" header="Name" sortable></tbw-grid-column>
  <tbw-grid-column field="age" header="Age" type="number"></tbw-grid-column>
  <tbw-grid-header title="My Data Grid">
    <tbw-grid-header-content>
      <span>Custom content</span>
    </tbw-grid-header-content>
  </tbw-grid-header>
</tbw-grid>
```

### Precedence

When the same property is set via multiple methods, higher precedence wins:

1. Individual props (`fitMode`) - highest
2. `columns` prop
3. Light DOM elements
4. `gridConfig` property - lowest

---

## Features

<table>
<tr><th colspan="2">Core Capabilities</th></tr>
<tr><td>Virtualization</td><td>Row and column virtualization for datasets with 100k+ rows</td></tr>
<tr><td>Keyboard Navigation</td><td>Full keyboard support including arrow keys, Tab, Enter, Home/End, PageUp/PageDown</td></tr>
<tr><td>Accessibility</td><td>ARIA attributes and screen reader support</td></tr>
<tr><td>Theming</td><td>CSS custom properties with 6 built-in themes</td></tr>
<tr><td>Column Inference</td><td>Automatic column type detection from data</td></tr>
<tr><th colspan="2">Editing</th></tr>
<tr><td>Inline Editing</td><td>Cell and row editing modes with configurable triggers</td></tr>
<tr><td>Undo/Redo</td><td>Edit history with Ctrl+Z / Ctrl+Y</td></tr>
<tr><td>Clipboard</td><td>Copy/paste with configurable delimiters</td></tr>
<tr><td>Change Tracking</td><td>Track modified rows with commit/reset lifecycle</td></tr>
<tr><th colspan="2">Data Operations</th></tr>
<tr><td>Sorting</td><td>Single and multi-column sorting</td></tr>
<tr><td>Filtering</td><td>Text, number, date, set, and boolean filters</td></tr>
<tr><td>Aggregations</td><td>Built-in aggregators (sum, avg, count, min, max) plus custom functions</td></tr>
<tr><td>Row Grouping</td><td>Hierarchical grouping with nested aggregations</td></tr>
<tr><td>Tree Data</td><td>Nested data structures with expand/collapse</td></tr>
<tr><td>Pivot Tables</td><td>Data transformation with row/column groups</td></tr>
<tr><td>Server-Side Data</td><td>Lazy loading with block caching</td></tr>
<tr><th colspan="2">Column Features</th></tr>
<tr><td>Pinning</td><td>Sticky columns on left or right edges</td></tr>
<tr><td>Resizing</td><td>Drag-to-resize with auto-sizing</td></tr>
<tr><td>Reordering</td><td>Drag-and-drop repositioning</td></tr>
<tr><td>Visibility</td><td>Show/hide columns programmatically or via UI</td></tr>
<tr><td>Header Groups</td><td>Multi-level column headers</td></tr>
<tr><th colspan="2">Selection & Export</th></tr>
<tr><td>Selection Modes</td><td>Cell, row, or range selection</td></tr>
<tr><td>Context Menus</td><td>Configurable right-click menus</td></tr>
<tr><td>Master/Detail</td><td>Expandable detail rows</td></tr>
<tr><td>Export</td><td>CSV, Excel (XML), and JSON formats</td></tr>
</table>

---

## API Reference

### Element

```html
<tbw-grid></tbw-grid>
```

### HTML Attributes

The grid supports configuration via HTML attributes with JSON-serialized values:

| Attribute     | Type   | Description                                 |
| ------------- | ------ | ------------------------------------------- |
| `rows`        | JSON   | Data array (JSON-serialized)                |
| `columns`     | JSON   | Column definitions (JSON-serialized)        |
| `grid-config` | JSON   | Full configuration object (JSON-serialized) |
| `fit-mode`    | string | Column sizing: `'stretch'` or `'fixed'`     |

**Example with HTML attributes:**

```html
<tbw-grid
  rows='[{"id":1,"name":"Alice"},{"id":2,"name":"Bob"}]'
  columns='[{"field":"id","header":"ID"},{"field":"name","header":"Name"}]'
  fit-mode="stretch"
>
</tbw-grid>
```

### Properties

| Property      | Type                                               | Description                                        |
| ------------- | -------------------------------------------------- | -------------------------------------------------- |
| `rows`        | `T[]`                                              | Data array                                         |
| `columns`     | `ColumnConfig[]`                                   | Column definitions (→ `gridConfig.columns`)        |
| `gridConfig`  | `GridConfig`                                       | Full configuration object (single source of truth) |
| `fitMode`     | `'stretch' \| 'fixed'`                             | Column sizing behavior (→ `gridConfig.fitMode`)    |
| `loading`     | `boolean \| LoadingContext`                        | Grid-level loading state                           |
| `columnState` | `GridColumnState[]`                                | Get/set column widths, order, visibility, sort     |
| `changedRows` | `T[]` (readonly)                                   | Rows with pending edits (requires EditingPlugin)   |
| `sortState`   | `Map<string, SortState>` (readonly)                | Current sort state per column                      |
| `focusedCell` | `{ rowIndex, colIndex, field } \| null` (readonly) | Currently focused cell position                    |

### Methods

#### Data Methods

| Method                            | Returns               | Description                                    |
| --------------------------------- | --------------------- | ---------------------------------------------- |
| `ready()`                         | `Promise<void>`       | Resolves when fully initialized                |
| `forceLayout()`                   | `Promise<void>`       | Force re-layout                                |
| `getConfig()`                     | `Promise<GridConfig>` | Get effective configuration                    |
| `getRowId(row)`                   | `string`              | Get unique identifier for a row                |
| `getRow(id)`                      | `T \| undefined`      | Get a visible row or collapsed Tree descendant |
| `updateRow(id, changes, source?)` | `void`                | Update a single row by ID                      |
| `updateRows(updates, source?)`    | `void`                | Batch update multiple rows                     |

#### Editing Methods (require EditingPlugin)

| Method                      | Returns | Description             |
| --------------------------- | ------- | ----------------------- |
| `beginBulkEdit(rowIndex)`   | `void`  | Start row editing       |
| `commitActiveRowEdit()`     | `void`  | Commit current row edit |
| `cancelActiveRowEdit()`     | `void`  | Cancel current row edit |
| `resetChangedRows(silent?)` | `void`  | Clear change tracking   |

#### Focus & Navigation Methods

| Method                             | Returns | Description                         |
| ---------------------------------- | ------- | ----------------------------------- |
| `focusCell(rowIndex, column)`      | `void`  | Focus a cell by index or field name |
| `scrollToRow(rowIndex, options?)`  | `void`  | Scroll row into view                |
| `scrollToRowById(rowId, options?)` | `void`  | Scroll to row by ID                 |

#### Column Methods

| Method                             | Returns             | Description                            |
| ---------------------------------- | ------------------- | -------------------------------------- |
| `setColumnVisible(field, visible)` | `boolean`           | Set column visibility                  |
| `toggleColumnVisibility(field)`    | `void`              | Toggle column visible/hidden           |
| `isColumnVisible(field)`           | `boolean`           | Check if column is visible             |
| `showAllColumns()`                 | `void`              | Show all hidden columns                |
| `setColumnOrder(order)`            | `void`              | Reorder columns by field array         |
| `getColumnOrder()`                 | `string[]`          | Get current column order               |
| `getAllColumns()`                  | `ColumnInfo[]`      | Get all columns with visibility status |
| `getColumnState()`                 | `GridColumnState[]` | Get column state (for persistence)     |
| `resetColumnState()`               | `void`              | Reset to initial column configuration  |

#### Shell Methods

| Method                                | Returns                 | Description                                                                    |
| ------------------------------------- | ----------------------- | ------------------------------------------------------------------------------ |
| `openToolPanel(panelId?)`             | `void`                  | Open the tool panel sidebar; optional `panelId` jumps straight to that section |
| `closeToolPanel()`                    | `void`                  | Close the tool panel sidebar                                                   |
| `toggleToolPanel()`                   | `void`                  | Toggle tool panel open/closed                                                  |
| `toggleToolPanelSection(sectionId)`   | `void`                  | Toggle a tool panel accordion section                                          |
| `isToolPanelOpen`                     | `boolean` (getter)      | Whether tool panel is open                                                     |
| `expandedToolPanelSections`           | `string[]` (getter)     | IDs of expanded accordion sections                                             |
| `getToolPanels()`                     | `ToolPanelDefinition[]` | Get registered tool panels                                                     |
| `registerToolPanel(panel)`            | `void`                  | Register a custom tool panel                                                   |
| `unregisterToolPanel(panelId)`        | `void`                  | Remove a registered tool panel                                                 |
| `registerHeaderContent(content)`      | `void`                  | Add custom header content                                                      |
| `unregisterHeaderContent(contentId)`  | `void`                  | Remove custom header content                                                   |
| `registerToolbarContent(content)`     | `void`                  | Add custom toolbar button                                                      |
| `unregisterToolbarContent(contentId)` | `void`                  | Remove custom toolbar button                                                   |

#### Style Methods

| Method                    | Returns                      | Description                              |
| ------------------------- | ---------------------------- | ---------------------------------------- |
| `registerStyles(id, css)` | `void`                       | Register custom CSS (adoptedStyleSheets) |
| `unregisterStyles(id)`    | `void`                       | Remove custom CSS by ID                  |
| `getRegisteredStyles()`   | `Map<string, CSSStyleSheet>` | Get all registered styles                |

#### Loading Methods

| Method                                  | Returns   | Description                      |
| --------------------------------------- | --------- | -------------------------------- |
| `setRowLoading(rowId, loading)`         | `void`    | Show/hide row loading indicator  |
| `setCellLoading(rowId, field, loading)` | `void`    | Show/hide cell loading indicator |
| `isRowLoading(rowId)`                   | `boolean` | Check if row is loading          |
| `isCellLoading(rowId, field)`           | `boolean` | Check if cell is loading         |
| `clearAllLoading()`                     | `void`    | Clear all loading states         |

#### Row Mutation Methods

| Method                            | Returns                   | Description                                        |
| --------------------------------- | ------------------------- | -------------------------------------------------- |
| `insertRow(index, row, animate?)` | `Promise<void>`           | Insert a row at a visible position (auto-animates) |
| `removeRow(index, animate?)`      | `Promise<T \| undefined>` | Remove a row at a visible position (auto-animates) |

#### Animation Methods

| Method                       | Returns            | Description                                 |
| ---------------------------- | ------------------ | ------------------------------------------- |
| `animateRow(index, type)`    | `Promise<boolean>` | Animate a single row (change/insert/remove) |
| `animateRows(indices, type)` | `Promise<number>`  | Animate multiple rows at once               |
| `animateRowById(id, type)`   | `Promise<boolean>` | Animate row by ID (resolves true if found)  |

#### Plugin Methods

| Method                   | Returns               | Description                                                               |
| ------------------------ | --------------------- | ------------------------------------------------------------------------- |
| `getPluginByName(name)`  | `Plugin \| undefined` | Get plugin instance by name — **preferred** (type-safe, no import needed) |
| `getPlugin(PluginClass)` | `P \| undefined`      | Get plugin instance by class (requires import)                            |

### Events

#### Core Events

| Event                   | Detail                      | Description                                       |
| ----------------------- | --------------------------- | ------------------------------------------------- |
| `cell-click`            | `CellClickDetail`           | Cell clicked                                      |
| `row-click`             | `RowClickDetail`            | Row clicked                                       |
| `cell-activate`         | `CellActivateDetail`        | Cell activated via keyboard or click (cancelable) |
| `cell-change`           | `CellChangeDetail`          | Row updated via Row Update API                    |
| `sort-change`           | `SortChangeDetail`          | Sort state changed                                |
| `column-resize`         | `ColumnResizeDetail`        | Column resized                                    |
| `column-state-change`   | `GridColumnState`           | Column state changed                              |
| `group-toggle`          | `GroupToggleDetail`         | Row group expanded/collapsed                      |
| `mount-external-view`   | `ExternalMountViewDetail`   | External view mount request                       |
| `mount-external-editor` | `ExternalMountEditorDetail` | External editor mount request                     |

#### Editing Events (require EditingPlugin)

| Event                | Detail                   | Description                       |
| -------------------- | ------------------------ | --------------------------------- |
| `cell-commit`        | `CellCommitDetail`       | Cell value committed (cancelable) |
| `row-commit`         | `RowCommitDetail`        | Row edit committed (cancelable)   |
| `edit-open`          | `EditOpenDetail`         | Row entered edit mode             |
| `edit-close`         | `EditCloseDetail`        | Row left edit mode                |
| `changed-rows-reset` | `ChangedRowsResetDetail` | Change tracking cleared           |
| `dirty-change`       | `DirtyChangeDetail`      | Row dirty state changed           |

Use the typed `grid.on()` API (recommended) or `addEventListener` with the
event name as a string literal — both are type-checked against
`DataGridEventMap`, so typos fail at compile time and `event.detail` is
correctly typed:

```typescript
import type { DataGridEventMap } from '@toolbox-web/grid';

// Recommended: grid.on() returns an unsubscribe function
const off = grid.on('cell-commit', ({ row, field, newValue }) => {
  saveToServer(row, field, newValue);
});

// Equivalent with addEventListener
grid.addEventListener('cell-commit', (e) => {
  saveToServer(e.detail.row, e.detail.field, e.detail.newValue);
});
```

### Insert & Remove Rows

Add or remove rows at a specific visible position without re-running the sort/filter pipeline:

```typescript
// Insert with animation (default)
grid.insertRow(3, newEmployee);

// Insert without animation
grid.insertRow(3, newEmployee, false);

// Remove with fade-out animation and await completion
await grid.removeRow(5);

// Remove without animation
const removed = await grid.removeRow(5, false);
```

Both methods update the source data automatically. The next full `grid.rows = freshData` assignment re-sorts/re-filters normally. Do **not** use them for bulk data refreshes — assign `grid.rows` directly instead.

### Row Animation API

All animation methods return **Promises** that resolve when the animation completes:

```typescript
// Flash highlight for updated row
await grid.animateRow(5, 'change');

// Animate by row ID
await grid.animateRowById('emp-123', 'change');

// Animate multiple rows
await grid.animateRows([0, 1, 2], 'change');
```

> **Note:** `insertRow` and `removeRow` handle animation automatically — you only need `animateRow` directly for highlighting existing rows (e.g., after an external data update).

**Animation Types:** `'change'` | `'insert'` | `'remove'`

### Animation Configuration

Configure animation behavior globally:

```typescript
grid.gridConfig = {
  animation: {
    mode: 'on', // 'on' | 'off' | 'reduced-motion'
    style: 'smooth', // Animation easing (alias for `easing`)
    duration: 200, // Default duration in ms
  },
};
```

The grid respects `prefers-reduced-motion` media query automatically when `mode` is `'reduced-motion'`.

---

## Column Configuration

```typescript
interface ColumnConfig {
  field: string; // Required: property key in row data
  header?: string; // Display label (defaults to field name)
  type?: 'string' | 'number' | 'date' | 'boolean' | 'select';
  width?: number | string; // Pixels, '1fr', or percentage
  sortable?: boolean; // Enable sorting (default: true)
  resizable?: boolean; // Enable resize (default: true)
  editable?: boolean; // Enable editing
  hidden?: boolean; // Initially hidden
  lockVisible?: boolean; // Prevent hiding
  format?: (value: any, row: T) => string;
}
```

### Plugin-Provided Column Properties

Some column properties are added via [TypeScript module augmentation](#typescript-module-augmentation) when you import a plugin:

| Property      | Plugin            | Description              |
| ------------- | ----------------- | ------------------------ |
| `sticky`      | `pinnedColumns`   | Pin column left or right |
| `group`       | `groupingColumns` | Column header group      |
| `filterable`  | `filtering`       | Enable column filter     |
| `filterType`  | `filtering`       | Filter type              |
| `reorderable` | `reorder`         | Enable column reordering |

See the [documentation](https://toolboxjs.com/) for complete configuration examples.

---

## Grid Configuration

```typescript
interface GridConfig {
  columns?: ColumnConfig[];
  fitMode?: 'stretch' | 'fixed';
  features?: Partial<FeatureConfig>; // Declarative feature configuration (recommended)
  plugins?: BaseGridPlugin[]; // Manual plugin instances (advanced)
  icons?: GridIcons; // Centralized icon configuration
  shell?: ShellConfig; // Optional header bar and tool panels
  getRowId?: (row: T) => string; // Custom row ID resolver
  typeDefaults?: Record<string, TypeDefault<T>>; // Type-level column defaults
}
```

### Row Identification

The grid uses row IDs for the [Row Update API](#methods). By default, it looks for `id` or `_id` properties on row objects. Rows without an identifiable ID are not accessible via the Row Update API. For custom ID fields, provide a `getRowId` function:

```typescript
grid.gridConfig = {
  columns: [...],
  getRowId: (row) => row.employeeNumber, // Use custom field as ID
};
```

### Icons Configuration

The grid provides a **CSS-first hybrid icon system**. By default, all icons render via CSS custom properties (see [Theming — Icon Customization](https://toolboxjs.com/grid/guides/theming/#icon-customization)). For programmatic control or `HTMLElement` icons, use `gridConfig.icons` — these take precedence over CSS.

```typescript
import { DEFAULT_GRID_ICONS } from '@toolbox-web/grid';

grid.gridConfig = {
  icons: {
    expand: '▶', // Collapsed tree/group/detail icon
    collapse: '▼', // Expanded tree/group/detail icon
    sortAsc: '▲', // Sort ascending indicator
    sortDesc: '▼', // Sort descending indicator
    sortNone: '⇅', // Unsorted column indicator
    submenuArrow: '▶', // Context menu submenu arrow (defaults to the expand icon)
    dragHandle: '⋮⋮', // Column reorder drag handle
    close: '✕', // Tool-panel close, "Clear filter" items, pivot remove buttons
    pin: '📌', // "Pin Column" menu item (also pinLeft '⬅' / pinRight '➡')
  },
};
```

See the [`GridIcons`](https://toolboxjs.com/grid/api/core/interfaces/gridicons/) interface for every key.

Icons can be strings (text or HTML) or `HTMLElement` instances. Plugins use grid-level icons by default but can override with their own config when needed.

### Type-Level Defaults

Define column config at the type level that applies to all columns with a matching `type`. A type
default accepts **any** `ColumnConfig` property, plus the column properties contributed by whichever
plugins you import (`editor` / `editorParams` from the editing plugin, `filterType` from the
filtering plugin, and so on).

These six properties are never inherited, because they identify or position a single column:
`field`, `header`, `order`, `group`, `hidden`, `utility`.

```typescript
grid.gridConfig = {
  typeDefaults: {
    country: {
      renderer: (ctx) => {
        const span = document.createElement('span');
        span.textContent = `🌍 ${ctx.value}`;
        return span;
      },
      editor: (ctx) => {
        const select = document.createElement('select');
        ['USA', 'UK', 'Germany'].forEach((c) => {
          const opt = document.createElement('option');
          opt.value = c;
          opt.textContent = c;
          select.appendChild(opt);
        });
        select.value = ctx.value;
        select.onchange = () => ctx.commit(select.value);
        return select;
      },
    },
    currency: {
      editorParams: { min: 0, step: 0.01 },
      width: 120,
      cellClass: 'numeric',
    },
  },
  columns: [
    { field: 'country', type: 'country', editable: true }, // Uses country renderer/editor
    { field: 'salary', type: 'currency', editable: true }, // Uses currency editorParams, width, cellClass
    { field: 'bonus', type: 'currency', width: 200 }, // Column-level width wins
  ],
};
```

**Resolution Priority:** Column-level → `gridConfig.typeDefaults` → Framework adapter → Built-in

Resolution is per-property and shallow: a column keeps any value it defines itself (including falsy
ones such as `sortable: false`), and inherits the type-level value only where it left the property
`undefined` or `null`.

Framework adapters (`@toolbox-web/grid-react`, `@toolbox-web/grid-angular`) provide app-level type registries for React/Angular components.

### Plugin Configuration Example

#### Feature Props (Recommended)

The simplest way to enable plugins is via **feature props** on `gridConfig.features`. Import the feature side-effect modules, then set the config declaratively:

```typescript
import '@toolbox-web/grid/features/selection';
import '@toolbox-web/grid/features/grouping-rows';
import '@toolbox-web/grid/features/filtering';

grid.gridConfig = {
  features: {
    selection: { mode: 'row', multiple: true },
    groupingRows: { groupOn: (row) => row.category, fullWidth: false, aggregators: { total: 'sum' } },
    filtering: { debounceMs: 200 },
  },
};
```

Each feature import registers a factory; the grid creates the plugin instances from your config. This pattern is **tree-shakeable** — only imported features are bundled.

> [!TIP]
> For prototyping, import all features at once: `import '@toolbox-web/grid/features';`

#### Manual Plugin Instantiation (Advanced)

For full control (e.g., custom plugin subclasses or mixed feature+plugin setups), pass class instances to `plugins`:

```typescript
import { GroupingRowsPlugin } from '@toolbox-web/grid/plugins/grouping-rows';
import { SelectionPlugin } from '@toolbox-web/grid/plugins/selection';

grid.gridConfig = {
  plugins: [
    new GroupingRowsPlugin({
      groupOn: (row) => row.category,
      fullWidth: false,
      aggregators: { total: 'sum' },
    }),
    new SelectionPlugin({
      mode: 'row',
      multiple: true,
    }),
  ],
};
```

---

## Theming

Apply a built-in theme:

```css
@import '@toolbox-web/grid/themes/dg-theme-standard.css';
```

Available themes: `standard`, `contrast`, `vibrant`, `large`, `bootstrap`, `material`

### Custom Theming

Override CSS custom properties on `tbw-grid` or a parent element:

```css
tbw-grid {
  --tbw-color-bg: #ffffff;
  --tbw-color-fg: #1a1a1a;
  --tbw-color-border: #e5e5e5;
  --tbw-color-header-bg: #f5f5f5;
  --tbw-row-height: 32px;
}
```

For a complete list of available CSS variables, see [grid.css](./src/lib/core/grid.css).

### Core CSS Variables

| Variable                | Description                               |
| ----------------------- | ----------------------------------------- |
| `--tbw-color-bg`        | Grid background                           |
| `--tbw-color-fg`        | Text color                                |
| `--tbw-color-fg-muted`  | Secondary text color                      |
| `--tbw-color-accent`    | Accent/primary color                      |
| `--tbw-color-border`    | Border color                              |
| `--tbw-color-header-bg` | Header background                         |
| `--tbw-color-header-fg` | Header text color                         |
| `--tbw-color-selection` | Selected cell/row background              |
| `--tbw-color-row-hover` | Row hover background                      |
| `--tbw-row-height`      | Data row height                           |
| `--tbw-header-height`   | Header row min-height (presentation only) |
| `--tbw-font-family`     | Font family                               |
| `--tbw-font-size`       | Base font size                            |
| `--tbw-border-radius`   | Corner radius                             |
| `--tbw-focus-outline`   | Focus ring style                          |

### Plugin CSS Variables

Plugins define their own CSS variables following a **layered fallback pattern**:

```
var(--tbw-{plugin}-{property}, var(--tbw-{global-property}))
```

This allows you to:

1. Override a specific plugin's style: `--tbw-selection-bg`
2. Or let it inherit from the global variable: `--tbw-color-selection`

**Example: Customizing the selection plugin**

```css
tbw-grid {
  /* Override just the selection plugin's background */
  --tbw-selection-bg: #e0f2fe;

  /* Or change the global selection color (affects all plugins) */
  --tbw-color-selection: #e0f2fe;
}
```

**Common plugin variables:**

| Plugin        | Variables                                                  |
| ------------- | ---------------------------------------------------------- |
| `selection`   | `--tbw-selection-bg`, `--tbw-selection-border`             |
| `filtering`   | `--tbw-filtering-panel-bg`, `--tbw-filtering-input-border` |
| `contextMenu` | `--tbw-context-menu-bg`, `--tbw-context-menu-hover`        |
| `pinnedRows`  | `--tbw-pinned-rows-bg`, `--tbw-pinned-rows-border`         |
| `tree`        | `--tbw-tree-indent`, `--tbw-tree-toggle-color`             |

Check each plugin's `styles` property for the full list of customizable variables.

---

## Plugins

The grid uses a plugin architecture for optional features. Each plugin has its own documentation:

| Plugin                | Description                    | Documentation                                               |
| --------------------- | ------------------------------ | ----------------------------------------------------------- |
| Editing               | Inline cell editing            | [README](./src/lib/plugins/editing/README.md)               |
| Selection             | Cell, row, and range selection | [README](./src/lib/plugins/selection/README.md)             |
| Multi-Sort            | Multi-column sorting           | [README](./src/lib/plugins/multi-sort/README.md)            |
| Filtering             | Column filters                 | [README](./src/lib/plugins/filtering/README.md)             |
| Row Grouping          | Row grouping with aggregation  | [README](./src/lib/plugins/grouping-rows/README.md)         |
| Column Grouping       | Column header groups           | [README](./src/lib/plugins/grouping-columns/README.md)      |
| Tree                  | Tree/hierarchical data         | [README](./src/lib/plugins/tree/README.md)                  |
| Pivot                 | Pivot table transformation     | [README](./src/lib/plugins/pivot/README.md)                 |
| Master-Detail         | Expandable detail rows         | [README](./src/lib/plugins/master-detail/README.md)         |
| Pinned Columns        | Sticky columns                 | [README](./src/lib/plugins/pinned-columns/README.md)        |
| Pinned Rows           | Footer aggregations            | [README](./src/lib/plugins/pinned-rows/README.md)           |
| Reorder Columns       | Column drag reordering         | [README](./src/lib/plugins/reorder-columns/README.md)       |
| Reorder Rows          | Row drag reordering            | [README](./src/lib/plugins/reorder-rows/README.md)          |
| Visibility            | Column visibility UI           | [README](./src/lib/plugins/visibility/README.md)            |
| Responsive            | Card layout for mobile         | [README](./src/lib/plugins/responsive/README.md)            |
| Clipboard             | Copy/paste                     | [README](./src/lib/plugins/clipboard/README.md)             |
| Context Menu          | Right-click menus              | [README](./src/lib/plugins/context-menu/README.md)          |
| Export                | CSV/Excel/JSON export          | [README](./src/lib/plugins/export/README.md)                |
| Print                 | Print-optimized layout         | [README](./src/lib/plugins/print/README.md)                 |
| Undo/Redo             | Edit history                   | [README](./src/lib/plugins/undo-redo/README.md)             |
| Server-Side           | Lazy data loading              | [README](./src/lib/plugins/server-side/README.md)           |
| Column Virtualization | Horizontal virtualization      | [README](./src/lib/plugins/column-virtualization/README.md) |

### Creating Custom Plugins

Plugins extend the `BaseGridPlugin` class:

```typescript
import { BaseGridPlugin } from '@toolbox-web/grid';
import styles from './my-plugin.css?inline';

interface MyPluginConfig {
  myOption?: boolean;
}

export class MyPlugin extends BaseGridPlugin<MyPluginConfig> {
  readonly name = 'myPlugin';
  override readonly styles = styles; // CSS imported via Vite

  // Default config (override in constructor)
  protected override get defaultConfig(): Partial<MyPluginConfig> {
    return { myOption: true };
  }

  // Called when plugin is attached to grid
  override attach(grid: GridElement): void {
    super.attach(grid);
    // Setup event listeners using this.disconnectSignal for auto-cleanup
  }

  // Called when plugin is detached
  override detach(): void {
    // Cleanup (listeners with disconnectSignal auto-cleanup)
  }

  // Hook: Called after grid renders
  override afterRender(): void {
    // Access DOM via this.gridElement
  }
}
```

### Inter-Plugin Communication

Plugins can communicate with each other using three systems:

1. **Event Bus** - For async notifications between plugins
2. **Query System** - For sync state retrieval
3. **Broadcast** - For events that both external consumers AND other plugins need

#### Event Bus

Emit and subscribe to plugin events (distinct from DOM events):

```typescript
import { BaseGridPlugin, type PluginManifest } from '@toolbox-web/grid';

export class MyPlugin extends BaseGridPlugin<MyConfig> {
  // Declare events this plugin emits
  static override readonly manifest: PluginManifest = {
    events: [{ type: 'my-event', description: 'Emitted when something happens' }],
  };

  override attach(grid: GridElementRef): void {
    super.attach(grid);
    // Subscribe to events from other plugins
    this.on('filter-change', (detail) => {
      console.log('Filter changed:', detail);
    });
  }

  private doSomething(): void {
    // Emit to other plugins only (not DOM events)
    this.emitPluginEvent('my-event', { data: 'value' });

    // Emit to both plugins AND external addEventListener consumers
    this.broadcast('sort-change', { sortModel: [...this.sortModel] });
  }
}
```

**Choosing the right emission method:**

| Method                               | Audience           | Use when                                           |
| ------------------------------------ | ------------------ | -------------------------------------------------- |
| `this.emit(type, detail)`            | External consumers | Consumer-facing events with no plugin subscribers  |
| `this.emitPluginEvent(type, detail)` | Other plugins only | Plugin-internal notifications                      |
| `this.broadcast(type, detail)`       | Both               | State changes that both plugins and consumers need |

#### Query System

Respond to queries from other plugins:

```typescript
import { BaseGridPlugin, type PluginManifest, type PluginQuery } from '@toolbox-web/grid';

export class MyPlugin extends BaseGridPlugin<MyConfig> {
  // Declare queries this plugin handles
  static override readonly manifest: PluginManifest = {
    queries: [{ type: 'canMoveColumn', description: 'Check if column can be moved' }],
  };

  override handleQuery(query: PluginQuery): unknown {
    if (query.type === 'canMoveColumn') {
      const column = query.context as ColumnConfig;
      if (this.isLocked(column)) return false;
      return undefined; // Let other plugins decide
    }
    return undefined;
  }
}
```

**Querying other plugins:**

```typescript
// Simplified API
const responses = grid.query<boolean>('canMoveColumn', column);
const canMove = !responses.includes(false);

// Or full query object
const responses = grid.queryPlugins<boolean>({
  type: PLUGIN_QUERIES.CAN_MOVE_COLUMN,
  context: column,
});
```

**Built-in query types:**

| Query Type            | Context             | Response            | Description                     |
| --------------------- | ------------------- | ------------------- | ------------------------------- |
| `sort:get-model`      | —                   | `SortModel`         | Get current sort model          |
| `sort:set-model`      | `SortModel`         | —                   | Set sort model programmatically |
| `canMoveColumn`       | `ColumnConfig`      | `boolean`           | Can the column be reordered?    |
| `canMoveRow`          | row object          | `boolean`           | Can the row be reordered?       |
| `rows:resolve-move`   | `RowMoveQuery`      | `RowMoveResolution` | Translate a row move (Tree)     |
| `clipboard:copy`      | —                   | —                   | Trigger copy action             |
| `export:csv`          | —                   | —                   | Trigger CSV export              |
| `getContextMenuItems` | `ContextMenuParams` | `ContextMenuItem[]` | Get menu items for context menu |

Plugins can also define custom query types for their own inter-plugin communication.

### Accessing Plugin Instances

Use `grid.getPluginByName()` to get a plugin instance for inter-plugin communication or API access:

```typescript
const selection = grid.getPluginByName('selection');
if (selection) {
  selection.selectAll();
}
```

---

## TypeScript

All types are exported from the package:

```typescript
import type { GridConfig, ColumnConfig, CellCommitDetail, BaseGridPlugin } from '@toolbox-web/grid';
```

### Plugin Type Exports

Each plugin exports its class and configuration types from its own entry point:

```typescript
import { SelectionPlugin, SelectionConfig } from '@toolbox-web/grid/plugins/selection';
import { FilteringPlugin, FilterConfig, FilterModel } from '@toolbox-web/grid/plugins/filtering';
import { TreePlugin, TreeConfig, TreeState } from '@toolbox-web/grid/plugins/tree';
```

### All-in-One Bundle

For convenience, you can import everything from the all-in-one bundle:

```typescript
import {
  SelectionPlugin,
  FilteringPlugin,
  TreePlugin,
  // ... all other plugins
} from '@toolbox-web/grid/all';
```

Note: This includes all plugins in your bundle. For smaller bundles, import plugins individually.

---

## Browser Support

Modern evergreen browsers: **Chrome/Edge 123+, Firefox 120+, Safari 17.5+**.
The baseline is driven by the CSS features the default theme relies on (notably
`light-dark()`), not by the Web Components APIs. Popover, CSS anchor positioning
and View Transitions are progressively enhanced with automatic fallbacks.

---

## Development

```bash
bun run build
bun run test
bun run coverage
bun run start
```

For architecture details, rendering pipeline, and plugin development, see [ARCHITECTURE.md](./ARCHITECTURE.md).

---

## Support This Project

This grid is built and maintained by a single developer in spare time. If it saves you time or money, consider sponsoring to keep development going:

[![GitHub Sponsors](https://img.shields.io/badge/Sponsor_on_GitHub-ea4aaa?style=for-the-badge&logo=github)](https://github.com/sponsors/OysteinAmundsen)
[![Patreon](https://img.shields.io/badge/Support_on_Patreon-f96854?style=for-the-badge&logo=patreon)](https://www.patreon.com/c/OysteinAmundsen)

**What sponsorship enables:**

- 🚀 Faster feature development (see [ROADMAP](./ROADMAP.md))
- 🐛 Priority bug fixes and support
- 📚 Better documentation and examples
- 💼 Corporate sponsors get logo placement and priority support

---

## License

MIT
