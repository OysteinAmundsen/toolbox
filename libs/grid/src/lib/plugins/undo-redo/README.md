# Undo/Redo Plugin

Edit history with undo and redo support.

## Installation

```typescript
import { UndoRedoPlugin } from '@toolbox-web/grid/plugins/undo-redo';
```

## Usage

```typescript
import { UndoRedoPlugin } from '@toolbox-web/grid/plugins/undo-redo';
import { EditingPlugin } from '@toolbox-web/grid/plugins/editing';

grid.gridConfig = {
  plugins: [
    new EditingPlugin(), // Required dependency
    new UndoRedoPlugin({
      maxHistorySize: 50,
    }),
  ],
};
```

> **Note:** `UndoRedoPlugin` requires `EditingPlugin` — it tracks cell edit history and will not function without it.

## Configuration

| Option           | Type     | Default | Description                |
| ---------------- | -------- | ------- | -------------------------- |
| `maxHistorySize` | `number` | `100`   | Maximum actions in history |

## Keyboard Shortcuts

| Shortcut                   | Action                  |
| -------------------------- | ----------------------- |
| `Ctrl+Z`                   | Undo last action        |
| `Ctrl+Y` or `Ctrl+Shift+Z` | Redo last undone action |

Shortcuts apply grid history only when focus is on the grid. Inside a text field (an open editor, a filter box) they remain the browser's native undo/redo, and while an edit is open they never rewind committed edits. Commit or cancel the edit first. Programmatic `undo()` / `redo()` are unaffected.

## API Methods

Access via `grid.getPluginByName('undoRedo')`:

```typescript
const history = grid.getPluginByName('undoRedo');

// Undo/redo
history.undo();
history.redo();

// Check availability
const canUndo = history.canUndo();
const canRedo = history.canRedo();

// Clear history
history.clearHistory();

// Record an edit manually. rowIndex = current display index; the row's ID is captured from it
// unless you pass rowId (needed when the row may not be in view)
history.recordEdit(rowIndex, field, oldValue, newValue, rowId);

// Get stacks
const undoStack = history.getUndoStack();
const redoStack = history.getRedoStack();
```

### Compound Actions (Transactions)

When a single user edit triggers cascaded changes to other fields, group them
into one undo step using `beginTransaction()` / `endTransaction()`:

```typescript
grid.addEventListener('cell-commit', (e) => {
  const { row, rowId, rowIndex } = e.detail;
  const undoRedo = grid.getPluginByName('undoRedo');
  undoRedo.beginTransaction();

  // Manually record cascaded side-effects (rowId keeps off-screen rows targeted correctly)
  const oldTotal = row.total;
  undoRedo.recordEdit(rowIndex, 'total', oldTotal, newTotal, rowId);
  grid.updateRow(rowId, { total: newTotal });

  // End after the auto-recorded original edit is captured
  queueMicrotask(() => undoRedo.endTransaction());
});
```

Undoing a compound action reverts **all** grouped edits in reverse order;
redoing replays them in forward order.

## Events

`undo()` / `redo()` behave exactly like the keyboard shortcuts: both paths emit the same events.

### `undo`

Fired when an undo operation is performed (Ctrl+Z or `undo()`).

```typescript
grid.addEventListener('undo', (e) => {
  console.log('Action undone:', e.detail.action);
});
```

### `redo`

Fired when a redo operation is performed (Ctrl+Y or `redo()`).

```typescript
grid.addEventListener('redo', (e) => {
  console.log('Action redone:', e.detail.action);
});
```

### `history-change`

Fired whenever the history changes: an edit is recorded outside a transaction, a non-empty
transaction ends, an undo or redo runs, or `clearHistory()` empties a non-empty history. Use it
to enable/disable toolbar buttons.

```typescript
grid.addEventListener('history-change', (e) => {
  undoButton.disabled = !e.detail.canUndo;
  redoButton.disabled = !e.detail.canRedo;
});
```
