# Filtering Plugin

Column filtering with text, number, date, set, and boolean filter types.

## Installation

```typescript
import { FilteringPlugin } from '@toolbox-web/grid/plugins/filtering';
```

## Usage

```typescript
import { FilteringPlugin } from '@toolbox-web/grid/plugins/filtering';

grid.gridConfig = {
  plugins: [
    new FilteringPlugin({
      debounceMs: 150, // Debounce filter input
    }),
  ],
};

// Enable filtering on specific columns
grid.columns = [
  { field: 'name', filterable: true },
  { field: 'status', filterable: true, filterType: 'set' },
  { field: 'price', filterable: true, filterType: 'number' },
];
```

## Configuration

| Option                | Type                             | Default | Description                                                                                  |
| --------------------- | -------------------------------- | ------- | -------------------------------------------------------------------------------------------- |
| `debounceMs`          | `number`                         | `300`   | Debounce delay for filter input                                                              |
| `caseSensitive`       | `boolean`                        | `false` | Whether text filtering is case sensitive                                                     |
| `trackColumnState`    | `boolean`                        | `false` | Persist filter state; restored filters also run through a configured `filterHandler`         |
| `filterPanelRenderer` | `FilterPanelRenderer`            | -       | Custom filter panel renderer                                                                 |
| `valuesMode`          | `'all' \| 'cascading'`           | `'all'` | Use all loaded values or values left by the other active column filters                      |
| `showInContextMenu`   | `boolean \| { header?, cells? }` | `false` | Context-menu `Filters ▸` panel (header) / `Filter ▸` quick filter (cells); needs ContextMenu |

## Column Options

| Option        | Type                               | Description                                                       |
| ------------- | ---------------------------------- | ----------------------------------------------------------------- |
| `filterable`  | `boolean`                          | Enable filtering on this column                                   |
| `filterType`  | `FilterType`                       | Filter type: `'text'`, `'number'`, `'date'`, `'set'`, `'boolean'` |
| `filterValue` | `(row: T) => unknown \| unknown[]` | Extract custom filter value(s) from a row for complex cell data   |

## Filter Types

### Text Filter

Case-insensitive text matching with operators: contains, equals, starts with, ends with, blank, notBlank.

### Number Filter

Numeric comparison with operators: equals, not equals, greater than, less than, between. Includes a **"Blank" checkbox** to filter rows with empty/null values.

### Date Filter

Date comparison with operators: equals, before, after, between. Includes a **"Show only blank" checkbox** to filter rows with no date.

### Set Filter

Checkbox list of unique values in the column. Rows with `null`, `undefined`, or empty values appear as a **(Blank)** entry in the checkbox list. Import the `BLANK_FILTER_VALUE` sentinel to identify or programmatically toggle blank entries:

```typescript
import { BLANK_FILTER_VALUE } from '@toolbox-web/grid/plugins/filtering';
```

### Boolean Filter

True/false toggle filter.

### Cascading Filter Values

Set `valuesMode: 'cascading'` to derive each set filter panel from rows that match every
other active column filter. The panel's own filter is excluded, so values unchecked in
that column remain visible and hidden selections survive later panel changes. The first apply
on an unfiltered column stores the checked values (`in`) when other filters narrowed the list,
so values hidden at that moment stay excluded when those filters widen (multi-value
`filterValue` columns keep `notIn`).

```typescript
new FilteringPlugin({
  valuesMode: 'cascading',
});
```

For server-backed `valuesHandler` functions, the third argument receives the other active
filters so the server can return the same cascaded value set:

```typescript
new FilteringPlugin({
  valuesMode: 'cascading',
  valuesHandler: async (field, column, context) => {
    return fetchDistinctValues(field, context?.filters);
  },
});
```

For a filter drawer outside the built-in panel, use `getFilterPanelValues` to read the same
current values. Unlike `getUniqueValues`, it reflects cascading filters and uses `valuesHandler`
when configured.

Local cascading is unavailable with a custom `filterHandler` or ServerSide `filterMode: 'server'`.
Configure `valuesHandler` to derive values from the other-filter context.

```typescript
const filtering = grid.getPluginByName('filtering');
if (!filtering) throw new Error('Filtering plugin is not enabled');

const refreshGradeOptions = async () => {
  renderGradeOptions(await filtering.getFilterPanelValues('grade'));
};
const onFilterChange = () => {
  void refreshGradeOptions().catch((error: unknown) => console.error(error));
};

grid.addEventListener('filter-change', onFilterChange);

// Refresh from the application's data-update flow as well.
grid.rows = freshRows;
onFilterChange();
```

`valuesHandler` errors reject the returned promise. `getUniqueValues(field)` remains an
all-data snapshot.

## Column Formatters in Filter Panel

When a column defines a `format` function, the built-in **set filter** panel automatically uses it to display formatted labels instead of raw values. This applies to:

- **Checkbox labels** — show the formatted value (e.g., `$9.99` instead of `9.99`)
- **Search** — matches against the formatted text, not the raw value
- **Sort order** — filter values are sorted alphabetically by their formatted display name

```typescript
grid.columns = [
  {
    field: 'price',
    filterable: true,
    format: (value) => `$${Number(value).toFixed(2)}`,
    // Filter checkboxes: ☑ $9.99  ☑ $19.50  ☑ $100.00
  },
  {
    field: 'departmentId',
    filterable: true,
    format: (value) => departmentMap.get(value as string) ?? String(value),
    // Filter checkboxes: ☑ Engineering  ☑ Sales  ☑ Marketing
  },
];
```

> **Note:** The filter panel lists each distinct value once and calls `format(value, row)` with
> the first row that holds the value, so formatters that read the row work there too. Values
> returned by a `valuesHandler` have no row: `row` is `undefined`, and a `format` that throws
> falls back to the raw value (TBW062 warning). Return `{ value, label }` entries from the
> `valuesHandler` to supply labels for those values instead.

For fully custom filter UIs, use the `filterPanelRenderer` config option or a type-level
`filterPanelRenderer` in `typeDefaults` (`gridConfig.typeDefaults`, or app-wide through a framework
adapter's `GridTypeProvider` / `provideGridTypeDefaults`).

## Custom Filter Panels

The `filterPanelRenderer` option receives a `FilterPanelParams` object with these key properties:

| Property         | Type           | Description                                                                        |
| ---------------- | -------------- | ---------------------------------------------------------------------------------- |
| `currentFilter`  | `FilterModel?` | The currently active filter for this field (if any)                                |
| `uniqueValues`   | `unknown[]`    | Values currently available in the panel (includes `BLANK_FILTER_VALUE` for blanks) |
| `excludedValues` | `Set<unknown>` | Currently excluded values                                                          |

Key methods:

| Method            | Signature                                                                         | Description                                            |
| ----------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `applySetFilter`  | `(excluded: unknown[], valueTo?: unknown) => void`                                | Apply a set filter; optional `valueTo` stores metadata |
| `applyTextFilter` | `(op: FilterOperator, val: string \| number, valueTo?: string \| number) => void` | Apply a text/number/date filter with operator          |
| `clearFilter`     | `() => void`                                                                      | Clear the filter for this field                        |
| `closePanel`      | `() => void`                                                                      | Close the filter panel                                 |

Use `currentFilter` to pre-populate your custom panel with the currently active filter state.

## Events

### `filter-change`

Fired when filter model changes.

## API Methods

Access via `grid.getPluginByName('filtering')`:

```typescript
const filtering = grid.getPluginByName('filtering');

// Get all active filters
const filters = filtering.getFilters();
// or: const filters = filtering.getFilterModel(); // alias

// Set filter on a specific field
filtering.setFilter('name', { type: 'text', operator: 'contains', value: 'John' });
filtering.setFilter('price', { type: 'number', operator: 'greaterThan', value: 100 });

// Set filter model (replaces all existing filters)
filtering.setFilterModel([
  { field: 'name', type: 'text', operator: 'contains', value: 'John' },
  { field: 'price', type: 'number', operator: 'greaterThan', value: 100 },
]);

// Clear all filters
filtering.clearAllFilters();

// Clear filter for specific column
filtering.clearFieldFilter('name');

// Check if a field has an active filter
filtering.isFieldFiltered('name');

// Read the current filter-panel values (including cascading values)
const gradeValues = await filtering.getFilterPanelValues('grade');

// Silent mode: update filter state without re-rendering
// Useful for setting multiple filters, then applying at once
filtering.setFilter('name', { type: 'text', operator: 'contains', value: 'John' }, { silent: true });
filtering.setFilter('price', { type: 'number', operator: 'greaterThan', value: 100 }); // last call triggers render

// Also available on setFilterModel, clearAllFilters, clearFieldFilter:
filtering.setFilterModel(filters, { silent: true });
filtering.clearAllFilters({ silent: true });
```

## Accessibility

The filter button exposes `aria-expanded` and `aria-controls` for the open filter panel.
Opening a panel moves focus to its first control; <kbd>Escape</kbd> closes the panel and
returning from Apply, Clear, or the close path restores focus to the filter button.
When the trigger is inside an open shadow root, the panel and its stylesheet stay in that root.
This automatic behavior satisfies [SC 2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html),
[SC 2.4.3 Focus Order](https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html),
and [SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html).

### Stale Filter Detection

```typescript
// Get set filters whose values no longer match any rows
const stale = filtering.getStaleFilters();
```

### Blank Filter Toggle

```typescript
// Check blank filter state
filtering.getBlankMode('email'); // 'all' | 'blanksOnly' | 'nonBlanksOnly'

// Toggle blank mode (stashes/restores active range/text filters)
filtering.toggleBlankFilter('email', 'blanksOnly');
filtering.toggleBlankFilter('email', 'nonBlanksOnly');
filtering.toggleBlankFilter('email', 'all'); // restores previous filter
```

## CSS Variables

| Variable                    | Description             |
| --------------------------- | ----------------------- |
| `--tbw-filter-panel-bg`     | Panel background        |
| `--tbw-filter-panel-fg`     | Panel text color        |
| `--tbw-filter-panel-border` | Panel border            |
| `--tbw-filter-active-color` | Active filter indicator |
| `--tbw-filter-input-bg`     | Input background        |
| `--tbw-filter-input-focus`  | Input focus border      |
