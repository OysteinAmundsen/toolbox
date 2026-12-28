---
domain: grid-plugin-editor-inputs
related: [grid-plugins-editing, grid-sanitize]
---

# Editing Plugin — Native Editor Inputs

> Editing lifecycle → grid-plugins-editing.md · editor markup sanitization → grid-sanitize.md.
>
> Read order for "an editor commits the wrong type": `getInputValue` → `readNativeEditorValue` → `setInputValue` / `wireEditorInputs`.

## Input Values

OWNS: conversion between native editor controls and grid values; initial and external value writes.

- DECIDED (Jul 2026, `getInputValue`): `editors.ts` dispatches by `input.type` to `readNumericValue`/`readDateValue`/`readTextInputValue` and `readTextControlValue` for `<textarea>`/`<select>`. Preserve original value types; nullable empty → `null`, non-nullable empty → `''`/`min`; never simplify to `input.value`. #547: decode built-in nullable "(Blank)" sentinel (`NULLABLE_BLANK_VALUE`, `'__tbw_null__'`) before numeric parsing (`NaN`).
- INVARIANT (#1066): an editor outlives commits and re-renders, so `ctx.value` is only its OPENING value. The built-in text editor tracks `synced`, the text last in sync with the row (open, `onValueChange` push, no-op or accepted commit; NOT a vetoed one, which stays retryable), and skips while it still shows it. Comparing with `ctx.value` drops a value typed back to the original; not comparing lets an untouched stale editor overwrite a newer row value. RULED OUT (PR #1089): a `typed` flag from `input` events — it goes stale after a commit. Tests: `row-edit-draft-move.spec.ts` › "typed back", "blurred untouched".
- INVARIANT (#551): read multi-selects via `readMultiSelectValue`; `input.value` returns only the first option. `optionValues` maps built-in options to typed values; custom options use string matching. A blank sentinel maps to `null` only for nullable columns and when no configured option owns it. Compare multi-select reads with `isSameEditorValue` (set-equal, DOM order ignored); never cache a local last-committed baseline because vetoed commits and in-place updates must remain retryable. `#commitCellValue` remains `===` so custom array editors can commit order-only changes.
- INVARIANT (#555, `setInputValue`): template initial seeds and external pushes (`onValueChange` in template, HTML-string factory, and native-node factory paths; `cell-change` except `source:'user'`, plus grid-mode Escape revert) MUST use `setInputValue`, inverse of `getInputValue`; never `input.value = String(v)`. Stringifying arrays deselects options; `Date.toString()` is invalid for date inputs; nullable `null` needs the blank sentinel. Pass the column so sentinel handling is gated by `column.nullable`; on non-nullable columns, `'__tbw_null__'` may be a configured value (#556).
- INVARIANT (#753): seed date inputs with local calendar days. Built-in `createDateEditor` and native `readNativeEditorValue` use the live value when non-nullish, else the edit-open value as the type/time hint. This preserves externally updated `Date` times and prevents a nullable clear from changing string dates into `Date` objects. Preserve unchanged `Date`/ISO values; `valueAsDate` uses UTC and shifts days.
- INVARIANT: `setInputValue` writes a `Date` only to `input[type=date]`; template initialization skips object values except arrays for `select[multiple]` and `Date` for `input[type=date]`.
- TENSION (happy-dom 21): `select.selectedOptions` caches programmatic writes; read `select.options` and each `.selected` flag. `select.closest('select') !== select` (`isSameNode` is inconsistent), so #427 host-Enter tests dispatch on `.tbw-editor-host`, not the `<select>`.
