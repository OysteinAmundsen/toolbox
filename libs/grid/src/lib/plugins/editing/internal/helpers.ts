/**
 * Pure helper functions for the Editing Plugin.
 *
 * Extracted from EditingPlugin to reduce the main plugin file size.
 * All functions are stateless — they have no `this` access.
 *
 * @internal
 */

import type {
  ColumnConfig,
  ColumnEditorSpec,
  ColumnInternal,
  InternalGrid,
  RowElementInternal,
} from '../../../core/types';
import { parseFieldPath } from '../../../core/internal/value-accessor';
import { getInputValue, isSameEditorValue } from '../editors';
import type { EditingConfig } from '../types';

// #region Constants

/**
 * CSS selector for focusable editor elements inside a cell.
 * Duplicated from core/internal/rows to avoid cross-boundary imports
 * that Vite externalises to `@toolbox-web/grid` during plugin bundling.
 *
 * @internal
 */
export const FOCUSABLE_EDITOR_SELECTOR =
  'input,select,textarea,[contenteditable="true"],[contenteditable=""],[tabindex]:not([tabindex="-1"])';

/**
 * Returns the closest ancestor (or `target` itself) that matches
 * {@link FOCUSABLE_EDITOR_SELECTOR}, or `null` if none exists.
 *
 * Always prefer this over `target.matches(FOCUSABLE_EDITOR_SELECTOR)` —
 * non-focusable editor descendants (e.g. `<option>` inside an open
 * native `<select>` popup; spans inside `contenteditable`) need to be
 * recognised as "inside the editor" but do not themselves match the
 * selector.
 *
 * @internal
 */
export function getEditorAncestor(target: EventTarget | null | undefined): Element | null {
  const el = target as Element | null | undefined;
  return el?.closest?.(FOCUSABLE_EDITOR_SELECTOR) ?? null;
}

// #endregion

// #region Editor Resolution

/**
 * Resolves the editor for a column using the priority chain:
 * 1. Column-level (`column.editor`)
 * 2. Light DOM template (`__editorTemplate` → returns 'template')
 * 3. Grid-level (`gridConfig.typeDefaults[column.type]`)
 * 4. App-level (framework adapter's `getTypeDefault`)
 * 5. Returns undefined (caller uses built-in defaultEditorFor)
 */
export function resolveEditor<TRow>(
  grid: InternalGrid<TRow>,
  col: ColumnInternal<TRow>,
): ColumnEditorSpec<TRow, unknown> | 'template' | undefined {
  // 1. Column-level editor (highest priority)
  if (col.editor) return col.editor;

  // 2. Light DOM template
  const tplHolder = col.__editorTemplate;
  if (tplHolder) return 'template';

  // No type specified - no type defaults to check
  if (!col.type) return undefined;

  // 3. Grid-level typeDefaults (access via effectiveConfig)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const gridTypeDefaults = (grid as any).effectiveConfig?.typeDefaults;
  if (gridTypeDefaults?.[col.type]?.editor) {
    return gridTypeDefaults[col.type].editor as ColumnEditorSpec<TRow, unknown>;
  }

  // 4. App-level registry (via framework adapter)
  const adapter = grid.__frameworkAdapter;
  if (adapter?.getTypeDefault) {
    const appDefault = adapter.getTypeDefault<TRow>(col.type, grid._hostElement);
    if (appDefault?.editor) {
      return appDefault.editor as ColumnEditorSpec<TRow, unknown>;
    }
  }

  // 5. No custom editor - caller uses built-in defaultEditorFor
  return undefined;
}

// #endregion

// #region Property Key Safety

/**
 * Returns true if the given property key is safe to use on a plain object.
 */
export function isSafePropertyKey(key: unknown): key is string {
  if (typeof key !== 'string') return false;
  if (key === '__proto__' || key === 'constructor' || key === 'prototype') return false;
  return true;
}

// #endregion

// #region Row Element State

/**
 * Increment the editing cell count on a row element.
 */
export function incrementEditingCount(rowEl: RowElementInternal): void {
  const count = (rowEl.__editingCellCount ?? 0) + 1;
  rowEl.__editingCellCount = count;
  rowEl.setAttribute('data-has-editing', '');
}

/**
 * Clear all editing state from a row element.
 */
export function clearEditingState(rowEl: RowElementInternal): void {
  rowEl.__editingCellCount = 0;
  rowEl.removeAttribute('data-has-editing');
}

// #endregion

// #region No-op Helpers

/**
 * No-op updateRow function for rows without IDs.
 * Extracted to a named function to satisfy eslint no-empty-function.
 */
export function noopUpdateRow(_changes: unknown): void {
  // Row has no ID - cannot update
}

// #endregion

// #region Editor Input Wiring

export function readNativeEditorValue<T>(
  input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  column: ColumnConfig<T>,
  originalValue: unknown,
  currentValue: unknown,
): unknown {
  const value =
    input instanceof HTMLInputElement && input.type === 'date' && currentValue == null ? originalValue : currentValue;
  return getInputValue(input, column, value);
}

/**
 * Auto-wire blur/change commits for the first native control in an editor host
 * (HTML-string factory editors and `<tbw-grid-column-editor>` templates).
 *
 * `currentValue` reads the row's live value. A re-read that is already equal to
 * it is skipped — `getInputValue` returns a fresh array per call for a
 * `<select multiple>` and `#commitCellValue` compares by reference, so `change`
 * followed by `blur` would otherwise emit two accepted `cell-commit`s for one
 * selection (#551). The comparison is against the ROW, never a cached baseline:
 * a vetoed commit or an external update must stay retryable.
 */
export function wireEditorInputs<T>(
  editorHost: HTMLElement,
  column: ColumnConfig<T>,
  commit: (value: unknown) => void,
  originalValue?: unknown,
  currentValue?: () => unknown,
): void {
  const input = editorHost.querySelector('input,textarea,select') as
    HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
  if (!input) return;

  const commitRead = () => {
    const current = currentValue ? currentValue() : originalValue;
    const next = readNativeEditorValue(input, column, originalValue, current);
    if (currentValue && isSameEditorValue(current, next)) return;
    commit(next);
  };

  input.addEventListener('blur', commitRead);

  if (input instanceof HTMLInputElement && input.type === 'checkbox') {
    input.addEventListener('change', () => commit(input.checked));
  } else if (input instanceof HTMLSelectElement) {
    input.addEventListener('change', commitRead);
  }
}

// #endregion

// #region Edit Guard

type BeforeEditCloseFn = NonNullable<EditingConfig['onBeforeEditClose']>;

/**
 * Enter events the editor host deferred to the editor itself — editor-level
 * `preventDefault()` (#250) or an open ARIA overlay (#251). Marked per event so
 * `EditingPlugin`'s grid-mode Enter handler, which runs later on the same
 * bubble, can tell "the editor owns this Enter" from "the host already
 * committed it" — both reach the plugin with `defaultPrevented === true`.
 */
const enterDeferredToEditor = new WeakSet<Event>();

/** Record that the host keydown handler handed `event` (Enter) to the editor. */
export function markEnterDeferredToEditor(event: KeyboardEvent): void {
  enterDeferredToEditor.add(event);
}

/**
 * Whether Enter belongs to the editor: the host deferred it, or the target
 * declares an open overlay (`aria-expanded="true"` + `aria-controls`). The
 * attribute check repeats the host's so the verdict holds even when the host
 * handler did not see the event (editor focused outside the host).
 */
export function isEnterOwnedByEditor(event: KeyboardEvent): boolean {
  if (enterDeferredToEditor.has(event)) return true;
  const target = event.target as HTMLElement | null;
  return target?.getAttribute?.('aria-expanded') === 'true' && !!target.hasAttribute?.('aria-controls');
}

/** Per-event cache of `onBeforeEditClose` verdicts, keyed by callback (#558). */
const editCloseVerdicts = new WeakMap<Event, Map<BeforeEditCloseFn, boolean>>();

/**
 * Returns `true` when the configured `onBeforeEditClose` callback vetoes
 * the close (i.e. returns `false`).  Use as a one-liner guard:
 *
 * ```ts
 * if (shouldPreventEditClose(config, e)) return;
 * ```
 *
 * The callback is consulted at most once per event (#558): one keystroke
 * reaches several close paths (document capture, editor host, plugin
 * `onKeyDown`) with different DOM state in between, so every path reuses
 * the first verdict instead of re-asking.
 */
export function shouldPreventEditClose(config: EditingConfig, event: MouseEvent | KeyboardEvent): boolean {
  const callback = config.onBeforeEditClose;
  if (!callback) return false;
  let verdicts = editCloseVerdicts.get(event);
  const cached = verdicts?.get(callback);
  if (cached !== undefined) return cached;
  const prevent = callback(event) === false;
  if (!verdicts) editCloseVerdicts.set(event, (verdicts = new Map()));
  verdicts.set(callback, prevent);
  return prevent;
}

// #endregion

// #region ARIA Overlay Detection

/**
 * Returns `true` when `target` is inside an overlay panel that is currently
 * "owned" by an open combobox/listbox/menu inside `scopeEl`.
 *
 * Detection uses the WAI-ARIA pattern: a control with
 * `aria-expanded="true"` and `aria-controls="<id>"` declares ownership of
 * the panel with that id. Used by the editing plugin as a generic fallback
 * so portal-rendered overlays from libraries like Downshift, Material UI,
 * or Headless UI are recognised as part of the active editor without the
 * consumer having to call `registerExternalFocusContainer` (#251).
 *
 * Cheap: only walks elements with `aria-expanded="true"` inside the
 * editor scope (typically zero or one).
 *
 * @internal
 */
export function isInsideOpenAriaOverlay(target: Node | null | undefined, scopeEl: HTMLElement): boolean {
  if (!target) return false;
  const triggers = scopeEl.querySelectorAll<HTMLElement>('[aria-expanded="true"][aria-controls]');
  for (let i = 0; i < triggers.length; i++) {
    const id = triggers[i].getAttribute('aria-controls');
    if (!id) continue;
    const panel = scopeEl.ownerDocument?.getElementById(id);
    if (panel && panel.contains(target as Node)) return true;
  }
  return false;
}

/** Escape keystrokes already claimed by an open ARIA overlay → the scope that claimed them (#558). */
const escapesForOpenOverlay = new WeakMap<Event, HTMLElement>();

/**
 * `true` when the event's composed path (crosses web-component shadow roots)
 * passes through an expanded overlay trigger between its target and `scopeEl`.
 */
function pathHasOpenAriaTrigger(event: Event, scopeEl: HTMLElement): boolean {
  const path = event.composedPath?.() ?? [];
  if (!path.includes(scopeEl)) return false;
  for (const node of path) {
    if (node === scopeEl) return false;
    const el = node as Element;
    if (el.getAttribute?.('aria-expanded') === 'true' && el.hasAttribute('aria-controls')) return true;
  }
  return false;
}

/**
 * Returns `true` when this Escape keystroke belongs to an open ARIA overlay
 * (combobox list, menu, picker) rather than to the row edit — i.e. the
 * keystroke originates from an `aria-expanded="true"` + `aria-controls`
 * control (or a descendant of one) inside `scopeEl`, or from inside the
 * panel such a control owns — whether that panel is portalled to `<body>`
 * or rendered inline beside its trigger. Standard dialog-stack behaviour:
 * the first Escape closes the overlay, the next one cancels the edit (#558).
 *
 * The verdict is remembered per event: the overlay's own handler flips
 * `aria-expanded` to `"false"` while the event is still propagating, so the
 * later (bubble-phase) close paths must not re-read the live DOM. It is
 * shared only with related scopes (the row and its editor host nest); an
 * unrelated grid's row judges the keystroke on its own.
 *
 * @internal
 */
export function isEscapeForOpenOverlay(event: KeyboardEvent, scopeEl: HTMLElement | null | undefined): boolean {
  if (!scopeEl) return false;
  const claimedBy = escapesForOpenOverlay.get(event);
  if (claimedBy && (claimedBy.contains(scopeEl) || scopeEl.contains(claimedBy))) return true;
  const claimed =
    pathHasOpenAriaTrigger(event, scopeEl) || isInsideOpenAriaOverlay(event.target as Node | null, scopeEl);
  if (claimed) escapesForOpenOverlay.set(event, scopeEl);
  return claimed;
}

// #endregion

// #region Row Snapshots

/** One hop of a dotted path at snapshot time: `parent[key]` held `value` (or was absent). */
interface PathLink {
  parent: Record<string, unknown>;
  key: string;
  value: unknown;
  /** Whether `key` existed on `parent` (own or inherited). */
  had: boolean;
  /** Whether `key` was an own property of `parent`. */
  own: boolean;
  /** Whether this hop is the field itself (the path fully resolved). */
  leaf: boolean;
}

interface NestedSnapshot {
  /** Links per dotted field, root first; fields ancestors-first, `*.length` last. */
  fields: Map<string, PathLink[]>;
  /** Snapshot-time slots of every array a path passes through (length edits and writes past the end). */
  arrays: Map<unknown[], unknown[]>;
}

/** Dotted (nested) field captures, keyed by the snapshot they belong to. */
const nestedSnapshots = new WeakMap<object, NestedSnapshot>();

const isUnsafeSegment = (seg: string) => seg === '__proto__' || seg === 'constructor' || seg === 'prototype';
const hasOwn = (obj: object, key: string) => Object.prototype.hasOwnProperty.call(obj, key);
// Ancestors before descendants (a detached ancestor value is then copied, not
// aliased, when a descendant is materialized), and an array `length` after the
// indices it bounds (restoring an index past the original end re-grows the array).
const fieldOrder = (field: string) => (field.endsWith('.length') ? 1000 : 0) + (parseFieldPath(field)?.length ?? 0);

function captureLinks(row: object, path: readonly string[], arrays: Map<unknown[], unknown[]>): PathLink[] {
  const links: PathLink[] = [];
  let cur: unknown = row;
  for (let i = 0; i < path.length; i++) {
    const key = path[i];
    if (cur === null || typeof cur !== 'object' || isUnsafeSegment(key)) break;
    if (i > 0 && Array.isArray(cur) && !arrays.has(cur)) arrays.set(cur, cur.slice());
    const parent = cur as Record<string, unknown>;
    cur = parent[key];
    links.push({ parent, key, value: cur, had: key in parent, own: hasOwn(parent, key), leaf: i === path.length - 1 });
  }
  return links;
}

/**
 * Whether a link no longer holds its snapshot-time state (value, or own-property
 * presence). A throwing getter (a derived field whose source is mid-edit) counts
 * as changed, so callers carry on instead of aborting a rollback.
 */
function linkChanged(l: PathLink): boolean {
  try {
    return hasOwn(l.parent, l.key) !== l.own || (l.had && !Object.is(l.parent[l.key], l.value));
  } catch {
    return true;
  }
}
/** Whether slot `i` differs in presence (hole vs element) or value (`Object.is`, NaN-safe). */
const slotChanged = (arr: unknown[], slots: unknown[], i: number) =>
  i in arr !== i in slots || !Object.is(arr[i], slots[i]);
function arrayChanged(arr: unknown[], slots: unknown[]): boolean {
  try {
    if (arr.length !== slots.length) return true;
    for (let i = 0; i < slots.length; i++) if (slotChanged(arr, slots, i)) return true;
    return false;
  } catch {
    return true; // a throwing index getter — see linkChanged
  }
}

/** Put an array back to its snapshot-time slots, holes included. */
function restoreArray(arr: unknown[], slots: unknown[]): void {
  if (!arrayChanged(arr, slots)) return;
  try {
    arr.length = slots.length;
    for (let i = 0; i < slots.length; i++) {
      if (!slotChanged(arr, slots, i)) continue;
      if (i in slots) arr[i] = slots[i];
      else delete arr[i];
    }
  } catch {
    /* frozen / non-writable array — an edit could not have changed it */
  }
}

/** Whether any captured array or hop changed — container identity included (detach). */
function nestedChanged(nested: NestedSnapshot): boolean {
  for (const [arr, slots] of nested.arrays) if (arrayChanged(arr, slots)) return true;
  for (const links of nested.fields.values()) if (links.some(linkChanged)) return true;
  return false;
}

/**
 * Whether a captured field's value (or presence) differs when read along `row`'s
 * current path. Compares values only, so a getter returning a fresh container
 * object each read does not count as a change.
 */
function fieldValueChanged(row: unknown, links: PathLink[]): boolean {
  let cur = row;
  try {
    for (let i = 0; i < links.length; i++) {
      const l = links[i];
      if (cur === null || typeof cur !== 'object') return true;
      const present = l.key in cur;
      const value = (cur as Record<string, unknown>)[l.key];
      if (i === links.length - 1) return present !== l.had || !Object.is(value, l.value);
      cur = value;
    }
  } catch {
    return true; // a throwing getter — see linkChanged
  }
  return false;
}

/**
 * Snapshot a row before an edit session: a shallow copy, plus every hop along each
 * dotted `field` (parent, key, value, presence). Writes to nested fields
 * (`writeCellField`) mutate the shared containers in place, so the shallow copy
 * alone cannot restore them (#758). Plain fields pay nothing beyond the shallow copy.
 */
export function createRowSnapshot<T>(row: T, fields: readonly string[]): T {
  const snapshot = { ...row };
  const captured = new Map<string, PathLink[]>();
  const arrays = new Map<unknown[], unknown[]>();
  for (const field of [...fields].sort((a, b) => fieldOrder(a) - fieldOrder(b))) {
    const path = parseFieldPath(field);
    // A literal own key containing a dot wins over traversal (readCellField) — already copied.
    if (!path || hasOwn(row as object, field)) continue;
    try {
      captured.set(field, captureLinks(row as object, path, arrays));
    } catch {
      // A throwing getter on the path (often a display-only field rendered via
      // `valueAccessor`) — skip it rather than block the edit from opening.
    }
  }
  if (captured.size) nestedSnapshots.set(snapshot as object, { fields: captured, arrays });
  return snapshot;
}

/**
 * Put a changed hop back in its original parent: drop an own property the edit
 * added (including one shadowing an inherited value), then reassign if needed —
 * through an inherited setter when there is one.
 */
function restoreLink(l: PathLink): void {
  if (!linkChanged(l)) return;
  // A derived getter-only field (e.g. `name.full`) throws on assignment; it is
  // not editable, and matches again once its source fields are restored.
  try {
    if (!l.own && hasOwn(l.parent, l.key)) delete l.parent[l.key];
    if (l.had && ((l.own && !hasOwn(l.parent, l.key)) || !Object.is(l.parent[l.key], l.value))) {
      l.parent[l.key] = l.value;
    }
  } catch {
    /* not writable — nothing an edit could have changed */
  }
}

/**
 * Restore `current` in place from a {@link createRowSnapshot} snapshot. Each
 * changed hop is written back (or a newly added key deleted) inside the objects
 * that held it at snapshot time — never along the current path, which may now
 * lead into a replacement object. Unchanged (frozen, shared) objects are never
 * written. The caller must invalidate the row's accessor cache.
 */
export function restoreRowSnapshot<T>(current: T, snapshot: T): void {
  const target = current as Record<string, unknown>;
  const source = snapshot as Record<string, unknown>;
  for (const key of Object.keys(source)) target[key] = source[key];
  const nested = nestedSnapshots.get(source);
  if (!nested) return;
  // Root hops (index 0) are covered by the shallow restore above (into `current`).
  for (const links of nested.fields.values()) links.slice(1).forEach(restoreLink);
  for (const [arr, slots] of nested.arrays) restoreArray(arr, slots);
}

function defineData(target: object, key: string, value: unknown): void {
  const own = Object.getOwnPropertyDescriptor(target, key);
  // A non-configurable own data property (an array copy's `length`) cannot be
  // redefined; `target` is always one of our copies, so plain assignment is safe.
  if (own && !own.configurable) {
    if (own.writable) (target as Record<string, unknown>)[key] = value;
    return;
  }
  Object.defineProperty(target, key, { value, writable: true, enumerable: true, configurable: true });
}

/** The payload copy of snapshot-time container `value`, created once per container. */
/**
 * The payload copy of snapshot-time container `value`, created once per container.
 * Copies own data properties only — accessors are not evaluated (they may throw
 * mid-edit); captured fields are materialized from their links afterwards.
 */
function copyOf(value: object, copies: Map<unknown, object>): Record<string, unknown> {
  let copy = copies.get(value);
  if (!copy) {
    if (Array.isArray(value)) copy = value.slice();
    else {
      const data: Record<string, unknown> = {};
      for (const key of Object.keys(value)) {
        const desc = Object.getOwnPropertyDescriptor(value, key);
        // defineData, not assignment: an own `__proto__` key (JSON data) must stay data.
        if (desc && 'value' in desc) defineData(data, key, desc.value);
      }
      copy = data;
    }
    copies.set(value, copy);
  }
  return copy as Record<string, unknown>;
}

/** Rebuild one captured path inside the payload `root`, from its snapshot-time hops. */
function rebuildPath(root: Record<string, unknown>, links: PathLink[], copies: Map<unknown, object>) {
  let container = root;
  for (const l of links) {
    const descend = !l.leaf && l.value !== null && typeof l.value === 'object';
    // An object-valued leaf reuses the payload copy another path made of it.
    const value = descend ? copyOf(l.value as object, copies) : (copies.get(l.value) ?? l.value);
    if (l.had) defineData(container, l.key, value);
    else if (hasOwn(container, l.key)) delete container[l.key];
    if (!descend) return;
    container = value as Record<string, unknown>;
  }
}

/**
 * The snapshot as a pre-edit row for event payloads. When any captured hop
 * changed, returns a copy in which every captured path is rebuilt from plain
 * copies of its snapshot-time containers, holding the snapshot-time values as own
 * data properties (absent keys stay absent). The payload neither aliases the
 * edited objects nor writes to the live row (no setter runs).
 */
export function detachRowSnapshot<T>(snapshot: T): T {
  const nested = nestedSnapshots.get(snapshot as object);
  if (!nested || !nestedChanged(nested)) return snapshot;
  const root: Record<string, unknown> = { ...(snapshot as Record<string, unknown>) };
  // Original container → its copy in the payload.
  const copies = new Map<unknown, object>();
  // Traversed arrays are copied from their snapshot-time slots (a later length
  // edit may have dropped elements no column captures).
  for (const [arr, slots] of nested.arrays) copies.set(arr, slots.slice());
  // Allocate every container copy first, so an object-valued leaf on one path
  // reuses the copy a later path descends into (order-independent aliasing).
  for (const links of nested.fields.values()) {
    for (const l of links) {
      if (!l.leaf && l.value !== null && typeof l.value === 'object') copyOf(l.value, copies);
    }
  }
  for (const links of nested.fields.values()) rebuildPath(root, links, copies);
  for (const [arr, slots] of nested.arrays) {
    const copy = copies.get(arr);
    if (copy) (copy as unknown[]).length = slots.length;
  }
  return root as T;
}

// #endregion

// #region Row Comparison

/**
 * Shallow-compare a snapshot against the current row to detect changes.
 * Returns `true` if any own-property value differs between the two objects,
 * or — for a {@link createRowSnapshot} snapshot — any nested field value changed.
 */
export function hasRowChanged<T>(snapshot: T | undefined, current: T): boolean {
  if (!snapshot) return false;
  const snapshotObj = snapshot as Record<string, unknown>;
  const currentObj = current as Record<string, unknown>;
  const allKeys = new Set([...Object.keys(snapshotObj), ...Object.keys(currentObj)]);
  for (const key of allKeys) {
    if (snapshotObj[key] !== currentObj[key]) return true;
  }
  const nested = nestedSnapshots.get(snapshotObj);
  if (!nested) return false;
  for (const [arr, slots] of nested.arrays) if (arrayChanged(arr, slots)) return true;
  for (const links of nested.fields.values()) if (fieldValueChanged(currentObj, links)) return true;
  return false;
}

// #endregion
