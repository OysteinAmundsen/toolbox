# Editing dirty rows hidden by filtering

## Problem

With dirty tracking enabled, `EditingPlugin.isDirty(rowId)` and `revertRow(rowId)` currently resolve through the processed row view. A row hidden by an active filter is therefore reported pristine and cannot be reverted, even though its source row and baseline still exist.

## Design

Use the existing synchronous `_getSourceRowEntry(rowId)` resolver in only `isDirty` and `revertRow`. It returns visible rows through the existing fast lookup and falls back to the full source rows when the active filter hides the row. This matches the established row-update and `revertAll` behavior without changing public `getRow()` semantics or adding a new resolver.

Keep the existing successful-revert flow: mutate the current row in place, emit the existing dirty/revert notifications, and request a render so filtering can include the restored row again. Leave the revert event's processed-view `rowIndex` lookup unchanged; for a hidden row that optional index remains absent until the view is rebuilt.

## Validation

Add an integration regression using the editing and filtering features: filter to active rows, toggle a row inactive so it becomes hidden and dirty, assert `isDirty(rowId)` is true, call `revertRow(rowId)`, then verify the source value is restored, the row returns to the view, and `isDirty(rowId)` is false. Existing visible-row dirty tracking and `revertAll` coverage must remain green.

## Scope and compatibility

No public API, event shape, lifecycle timing, or render contract changes. The behavior change is limited to dirty-tracking queries/actions for source rows omitted from the processed view; visible-row resolution retains the fast path.
