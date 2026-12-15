# Context Menu Plugin

Configurable right-click context menus for cells and headers.

## Installation

```typescript
import { ContextMenuPlugin } from '@toolbox-web/grid/plugins/context-menu';
```

## Usage

```typescript
import { ContextMenuPlugin } from '@toolbox-web/grid/plugins/context-menu';

grid.gridConfig = {
  plugins: [
    new ContextMenuPlugin({
      items: [
        { id: 'copy', name: 'Copy', icon: '📋', action: (params) => console.log('Copy', params) },
        { id: 'sep1', name: '', separator: true },
        { id: 'delete', name: 'Delete Row', action: (params) => deleteRow(params.rowIndex) },
      ],
    }),
  ],
};
```

## Configuration

| Option             | Type                                                                      | Description                                                                       |
| ------------------ | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `items`            | `ContextMenuItem[] \| ((params: ContextMenuParams) => ContextMenuItem[])` | Menu items — static array or dynamic function                                     |
| `pluginItemLayout` | `'nested' \| 'flat'`                                                      | `'nested'` (default): one slot per plugin, flyouts. `'flat'`: every action inline |

When `items` is omitted, the menu includes Copy when `ClipboardPlugin` is loaded and Export CSV when `ExportPlugin` is loaded. Supplying `items` replaces these defaults.

## Menu Item Options

| Option      | Type                             | Description                                                               |
| ----------- | -------------------------------- | ------------------------------------------------------------------------- |
| `id`        | `string`                         | Unique identifier                                                         |
| `name`      | `string`                         | Display label                                                             |
| `icon`      | `string`                         | Icon (emoji or HTML)                                                      |
| `shortcut`  | `string \| string[]`             | Keyboard shortcut hint                                                    |
| `disabled`  | `boolean \| (params) => boolean` | Disable item                                                              |
| `hidden`    | `boolean \| (params) => boolean` | Hide item                                                                 |
| `separator` | `boolean`                        | Render as separator line                                                  |
| `label`     | `string`                         | With `separator: true`, render a group header (divider with inline label) |
| `subMenu`   | `ContextMenuItem[]`              | Nested submenu (list flyout)                                              |
| `subPanel`  | `(container, ctx) => cleanup?`   | Rich flyout content, e.g. a small form (see below)                        |
| `action`    | `(params) => void`               | Click handler (not called for items with `subMenu`/`subPanel`)            |
| `cssClass`  | `string`                         | Optional CSS class                                                        |
| `title`     | `string`                         | Tooltip (`title` attribute), e.g. the full text of a truncated label      |

## Rich Flyouts (`subPanel`)

```typescript
{
  id: 'rename',
  name: 'Rename column',
  subPanel: (container, ctx) => {
    const input = document.createElement('input');
    input.addEventListener('change', () => { rename(input.value); ctx.close(); });
    container.appendChild(input);
    return () => input.remove(); // runs once when the flyout closes
  },
}
```

`ctx.close()` closes the whole menu, `ctx.back()` only the flyout. Clicks and scrolls inside the flyout never close
the menu, and it stays open while focus is inside it.

## Plugin Contributions

Other plugins (Filtering, Visibility, Pinned Columns, Reorder Columns, Selection) add items through the
`getContextMenuItems` query. **Each plugin gets one top-level slot per menu**; further actions are nested in that
item's `subMenu` or `subPanel` (e.g. `Pin Column ▸ Pin Left · Pin Right · Unpin Column`). Plugin items are ordered by
their `order` band and render as one block after your own `items`. A plugin returning more than one top-level item
logs a development warning (`TBW026`). Set `pluginItemLayout: 'flat'` to list every plugin action directly in the
menu instead, with a divider between plugin groups (`subPanel` items still open as a flyout).

## Context Parameters

The `params` object passed to callbacks:

```typescript
interface ContextMenuParams {
  row: unknown; // Row data (null for headers)
  rowIndex: number; // Row index (-1 for headers)
  column: unknown; // Column config
  columnIndex: number;
  field: string;
  value: unknown;
  isHeader: boolean;
  event: MouseEvent;
  selectedRows: number[]; // Currently selected row indices (requires SelectionPlugin)
}
```

### Selection Sync Behavior

When the `SelectionPlugin` is active, opening the menu syncs the selection to the
target cell and reports it in `params.selectedRows`. Every invocation syncs the
same way — right-click, touch long-press, `Shift+F10`, the ContextMenu key, or a
synthesised `contextmenu`:

- **Row mode, on a selected row** → preserves existing multi-selection
- **Row mode, on an unselected row** → selects only that row
- **Range mode, inside a range** → range preserved; `selectedRows` lists every row it covers
- **Range mode, outside every range** → range collapses to that cell; `selectedRows` is `[rowIndex]`
- **Cell mode** → the cell selection moves to that cell; `selectedRows` is `[rowIndex]`
- **Mixed modes (`[..., 'column']`), inside a selected column** → column selection preserved; `selectedRows` is `[rowIndex]`
- **No SelectionPlugin loaded** → `selectedRows` contains just the target row index
- **Header** → `selectedRows` is `[]`

## Accessibility

- [SC 2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html) — `Shift+F10` and the
  dedicated ContextMenu key open the menu at the focused cell with focus on the first item, and sync the
  selection exactly as a right-click on that cell does (see [Selection Sync Behavior](#selection-sync-behavior)).
  Arrow keys navigate, `Enter`/`Space` activate, `→` opens a submenu or flyout and `←` closes it, `Escape` closes
  the innermost flyout and then the menu. Closing the menu while it holds focus returns focus to the element
  focused when it opened (normally the grid). Automatic — no configuration.
- [WAI-ARIA Menu pattern](https://www.w3.org/WAI/ARIA/apg/patterns/menubar/) — the popup is `role="menu"`; items are
  `role="menuitem"` (`tabindex="-1"`), dividers `role="separator"`, group headers `role="separator"` with
  `aria-label` set to their label, disabled items `aria-disabled="true"` (skipped by
  the arrow keys). Items that open a flyout carry `aria-haspopup` (`menu` or `dialog`) and `aria-expanded`; a
  `subPanel` flyout is a `role="dialog"` named by its item. Clicking outside or scrolling the page closes the menu.

## Group Headers

Give a separator a `label` to render it as a group header — a divider with the label inline:

```typescript
new ContextMenuPlugin({
  items: (params) => [
    { id: 'cell', name: '', separator: true, label: 'Cell' },
    { id: 'copy', name: 'Copy value', action: (p) => copy(p.value) },
    { id: 'row', name: '', separator: true, label: 'Row' },
    { id: 'edit', name: 'Edit row', action: (p) => edit(p.row) },
    { id: 'rows', name: '', separator: true, label: `${params.selectedRows.length} selected rows` },
    {
      id: 'delete',
      name: 'Delete selected',
      hidden: (p) => p.selectedRows.length < 2,
      action: (p) => remove(p.selectedRows),
    },
  ],
});
```

Headers are not focusable and are skipped by the arrow keys. A header whose items are all hidden is dropped
automatically; a header may lead the menu, and a plain separator directly before a header is absorbed by it.
Works in `subMenu` too.

## Dynamic Menu Example

```typescript
new ContextMenuPlugin({
  items: (params) => {
    const items = [{ id: 'copy', name: 'Copy Cell', action: () => copyCell(params) }];

    if (!params.isHeader) {
      items.push({ id: 'edit', name: 'Edit', action: () => editCell(params) });
    }

    return items;
  },
});
```

## CSS Variables

| Variable                               | Description              |
| -------------------------------------- | ------------------------ |
| `--tbw-context-menu-bg`                | Menu background          |
| `--tbw-context-menu-hover`             | Hover background         |
| `--tbw-context-menu-border`            | Menu border              |
| `--tbw-context-menu-group-header-fg`   | Group header label color |
| `--tbw-context-menu-group-header-size` | Group header label size  |
