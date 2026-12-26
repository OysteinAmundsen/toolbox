# Row Grouping Plugin

Group rows by field values with aggregations and expand/collapse.

## Installation

```typescript
import { GroupingRowsPlugin } from '@toolbox-web/grid/plugins/grouping-rows';
```

## Usage

```typescript
import { GroupingRowsPlugin } from '@toolbox-web/grid/plugins/grouping-rows';

grid.gridConfig = {
  plugins: [
    new GroupingRowsPlugin({
      groupOn: (row) => row.category,
      aggregators: {
        total: 'sum',
        count: 'count',
      },
    }),
  ],
};
```

## Configuration

| Option             | Type                                                        | Default   | Description                                          |
| ------------------ | ----------------------------------------------------------- | --------- | ---------------------------------------------------- |
| `groupOn`          | `(row, { parent, depth }) => any[] \| any \| null \| false` | -         | Function returning group key(s)                      |
| `groups`           | `GroupDefinition[]`                                         | -         | Pre-defined group structure                          |
| `aggregators`      | `Record<string, AggregatorRef>`                             | `{}`      | Aggregation functions per field                      |
| `fullWidth`        | `boolean`                                                   | `true`    | Group rows span full width                           |
| `defaultExpanded`  | `boolean \| number \| string \| string[]`                   | `false`   | Start groups expanded                                |
| `showRowCount`     | `boolean`                                                   | `true`    | Show row count in group headers                      |
| `indentWidth`      | `number`                                                    | `20`      | Indent width per depth level in pixels               |
| `animation`        | `false \| 'slide' \| 'fade'`                                | `'slide'` | Expand/collapse animation style                      |
| `accordion`        | `boolean \| (depth) => boolean`                             | `false`   | Only one group open at a time (optionally per depth) |
| `groupRowHeight`   | `number`                                                    | -         | Height of group header rows (px)                     |
| `groupRowRenderer` | `(params) => HTMLElement \| string \| void`                 | -         | Custom group row renderer                            |
| `formatLabel`      | `(value, depth, key) => string`                             | -         | Custom format function for group label               |

To sort groups from a column header, the group values must correspond to that column's
values and identify it uniquely. For collisions, GroupingRows checks the first grouped
row and up to eight following sibling rows. It leaves the depth unmapped if those rows
disagree or multiple columns still match.

## Multi-Level Grouping

Return an array from `groupOn` for nested groups:

```typescript
new GroupingRowsPlugin({
  groupOn: (row) => [row.region, row.country, row.city],
});
```

Paths may differ in length: a row whose path stops early is listed directly under its last group, ahead of that group's sub-groups. A row whose path is `null`, `false` or `[]` renders without a group header, ahead of the top-level groups.

## Grouping Tree Children

Combined with `TreePlugin`, grouping applies to the root rows and to the children of every expanded tree node. The second `groupOn` argument tells which list is being grouped (`parent` is the tree row, or `null` for the root rows); return `null` to leave a level ungrouped:

```typescript
plugins: [
  new TreePlugin({ childrenField: 'children' }),
  new GroupingRowsPlugin({ groupOn: (row, { depth }) => (depth > 0 ? row.kind : null) }),
];
```

Groups under a tree node get keys prefixed with its tree key (`'plan-1::Cargo'`). Both plugins depend on `HierarchyPlugin`, which the grid attaches automatically.

## Aggregators

Built-in aggregators: `'sum'`, `'avg'`, `'count'`, `'min'`, `'max'`, `'first'`, `'last'`

Custom aggregator:

```typescript
new GroupingRowsPlugin({
  groupOn: (row) => row.category,
  aggregators: {
    customTotal: (values) => values.reduce((a, b) => a + b, 0) * 1.1,
  },
});
```

For pre-defined groups, `GroupDefinition.aggregates` supplies server-computed values
(see [Imperative API](#imperative-api-without-serverside)). They need no `aggregators` entry, and win over one
for the same field, since an aggregator only sees the rows loaded so far.

## Events

### `group-toggle`

Fired when a group is expanded or collapsed.

```typescript
grid.addEventListener('group-toggle', (e) => {
  console.log('Group key:', e.detail.key);
  console.log('Expanded:', e.detail.expanded);
  console.log('Value:', e.detail.value);
  console.log('Depth:', e.detail.depth);
});
```

### `group-expand` / `group-collapse`

Fired in pre-defined groups mode when a group is expanded or collapsed.

```typescript
grid.addEventListener('group-expand', (e) => {
  console.log('Group expanded:', e.detail.groupKey);
  console.log('Group path:', e.detail.groupPath);
});
```

### `group-load-error`

Fired when the ServerSide `getChildRows()` request for a pre-defined group's rows fails
(see [Server-Side Data](#server-side-data-unified-datasource)). The group leaves its
loading state; collapsing and re-expanding it retries the fetch.

```typescript
grid.addEventListener('group-load-error', (e) => {
  console.error('Group', e.detail.groupKey, 'failed:', e.detail.error);
});
```

## API Methods

Access via `grid.getPluginByName('groupingRows')`:

```typescript
const grouping = grid.getPluginByName('groupingRows');

// Expand a group by key
grouping.expand(key);

// Collapse a group by key
grouping.collapse(key);

// Toggle a group
grouping.toggle(key);

// Check if group is expanded
const isExpanded = grouping.isExpanded(key);

// Expand all groups
grouping.expandAll();

// Collapse all groups
grouping.collapseAll();

// Get expanded group keys
const expanded = grouping.getExpandedGroups();

// Get current group state
const state = grouping.getGroupState();

// Get visible row count
const count = grouping.getRowCount();

// Get flattened row model
const rows = grouping.getFlattenedRows();

// Check if grouping is active
const active = grouping.isGroupingActive();

// Set groupOn dynamically
grouping.setGroupOn((row) => row.category);

// Set groupOn and immediately expand all new groups (issue #335).
// The optional second argument resolves against the *new* group set
// once the next render rebuilds the grouping.
grouping.setGroupOn((row) => row.counterparty, true);
// Or expand specific keys:
grouping.setGroupOn((row) => row.region, ['EMEA', 'AMER']);

// expandAll()/collapseAll() called immediately after setGroupOn(fn)
// also defer automatically, so this works as expected:
grouping.setGroupOn((row) => row.region);
grouping.expandAll();

// Refresh grouped row model
grouping.refreshGroups();
```

## Server-Side Data (Unified DataSource)

When used together with `ServerSidePlugin`, grouped data is loaded through the
unified DataSource architecture. The GroupingRows plugin automatically claims
`datasource:data` events (interpreting rows as group definitions) and receives
row data for expanded groups via `datasource:children` events.

```typescript
import { ServerSidePlugin } from '@toolbox-web/grid/plugins/server-side';
import { GroupingRowsPlugin } from '@toolbox-web/grid/plugins/grouping-rows';

grid.gridConfig = {
  plugins: [
    new ServerSidePlugin({
      dataSource: {
        getRows: async (params) => {
          const res = await fetch(`/api/groups?start=${params.startNode}&end=${params.endNode}`);
          return res.json();
          // Expected: { rows: [{ key: 'Eng', value: 'Engineering', rowCount: 150 }, ...], totalNodeCount: 5 }
        },
        getChildRows: async (params) => {
          const { groupKey } = params.context;
          const res = await fetch(`/api/groups/${groupKey}/rows`);
          return { rows: await res.json() };
        },
      },
    }),
    new GroupingRowsPlugin(),
  ],
};
```

The `ServerSidePlugin` manages data fetching while GroupingRows handles group
rendering and expand/collapse. Whenever a group is expanded (by the user, `toggle()`,
`expand()`, `expandAll()`, or `defaultExpanded`), GroupingRows automatically
fires a `datasource:fetch-children` query — the ServerSide plugin calls
`getChildRows()` and delivers the results back via `datasource:children`.
Viewport mapping is handled automatically for correct pagination: top-level groups
load in blocks of `pageSize`, unloaded groups render as loading placeholders that
take up scroll space, and each block's definitions are merged at their `startNode`
(loaded rows and expansion survive later blocks; `defaultExpanded: true` opens groups
not shown before, and user-collapsed groups stay collapsed across refetches). A new
ServerSide cache generation — server sort/filter, `refresh()`, `purgeCache()` —
replaces the definitions.

If `getChildRows()` rejects, the group leaves its loading state and `group-load-error`
fires. An in-flight request is aborted (`params.signal`) when new group definitions
arrive (server sort/filter change, `refresh()`, or `setGroups()`), and when
`setGroupRows()` / `clearGroupRows()` replaces or clears that group's rows; collapsing
a group keeps its request. After a server refetch, still-expanded groups whose rows
were loaded (or loading) request them again. An expanded group without rows gets one
automatic attempt per set of group definitions (a failing group is not re-requested
on every render).

### Imperative API (Without ServerSide)

For full control without ServerSidePlugin, use the plugin instance directly:

```typescript
const grouping = grid.getPluginByName('groupingRows');

// Provide groups programmatically
grouping.setGroups([
  // rowCount and aggregates are shown in the header, before and after the rows are loaded
  { key: 'engineering', value: 'Engineering', rowCount: 150, aggregates: { salary: 12750000 } },
  { key: 'sales', value: 'Sales', rowCount: 89 },
]);

// Populate rows for an expanded group
grid.addEventListener('group-expand', async (e) => {
  const { groupKey } = e.detail;
  grouping.setGroupLoading(groupKey, true);
  const rows = await fetchGroupRows(groupKey);
  grouping.setGroupRows(groupKey, rows);
});
```

| Method                          | Description                               |
| ------------------------------- | ----------------------------------------- |
| `setGroups(groups)`             | Replace groups with an external structure |
| `getGroups()`                   | Get the current group definitions         |
| `setGroupRows(key, rows)`       | Populate rows for an expanded group       |
| `setGroupLoading(key, loading)` | Toggle loading indicator for a group      |
| `clearGroupRows(key?)`          | Clear cached rows (specific group or all) |

## Documentation

See the [docs site](https://toolboxjs.com/grid/plugins/grouping-rows/) for live examples.
