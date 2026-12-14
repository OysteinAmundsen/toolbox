# Editing dirty rows hidden by filtering

## Problem

With dirty tracking enabled, dirty status queries and row-scoped dirty actions resolve through the processed row view. A row hidden by an active filter can therefore disappear from unsaved-change checks and cannot be reverted or marked pristine, even though its source row and baseline still exist. The `changedRows` getter also omits filtered-out modified rows, leaving `changed-rows-reset` with an incomplete row payload.

## Design

Treat dirty state as source-data state, independent of the filtered processed view. Use `_getSourceRowEntry(rowId)` for individual dirty queries and actions that need a row by ID: `isDirty`, `markAsDirty`, `markAsPristine`, `markAsNew`, and `revertRow`. For bulk queries/actions (`dirty`, `changedRows`, `getDirtyRows`, `dirtyRowIds`, `markAllPristine`, and `revertAll`), use the visible-row fast path and lazily index source rows once, avoiding an O(n²) scan when many tracked rows are hidden.

Do not change public `getRow()` semantics. Preserve existing mutation, event, and render flows; leave the revert event's processed-view `rowIndex` lookup unchanged, so a hidden row's optional index remains absent until the view is rebuilt.

## Validation

Add an integration regression using editing and filtering: make a row dirty, filter it out, and assert the dirty aggregate, ID list, and row list still include it. Verify row-scoped mark/revert operations, `markAllPristine`, `changedRows`, and the `changed-rows-reset` payload work while it is hidden, then confirm the source data, dirty queries, and filtered view agree afterward. Existing visible-row dirty tracking and `revertAll` coverage must remain green.

## Scope and compatibility

No public API, event shape, lifecycle timing, or render contract changes. Dirty queries/actions, `changedRows`, and the reset event's row payload now include source rows omitted from the processed view; visible-row resolution retains the fast path.
