import { GridClasses } from '../../core/constants';
import { isStructuralToggle } from './structural-toggle';

/** The grid refs {@link isEditorKeyTarget} reads (a plugin's `this.grid` satisfies it). */
export interface EditorKeyScope {
  /** The `<tbw-grid>` host. */
  readonly _hostElement: HTMLElement;
  /** Core's cached `.rows` body — not re-queried, so a `.rows` element in shell content can't stand in. */
  readonly _bodyEl?: HTMLElement | null;
}

/**
 * True when a keyboard event originates in a text-entry control — `<input>`, `<select>`,
 * `<textarea>` or a contenteditable element — or in an `<option>`, where browsers dispatch keys of an
 * open native `<select>` popup. Plugin key handlers (e.g. Space to toggle a tree
 * row) must defer to the control so the keystroke is typed rather than swallowed.
 *
 * Reads `composedPath()[0]` so controls inside an editor's open shadow root are recognised;
 * `event.target` is retargeted to the shadow host by the time the grid sees the event.
 * @internal
 */
export function isFormFieldKeyTarget(event: Event): boolean {
  const target = keyTarget(event);
  if (!target) return false;
  // `localName`: unprefixed and lower-case, unlike `tagName` (e.g. `xhtml:input` in XML documents).
  const name = target.localName;
  return (
    name === 'input' ||
    name === 'select' ||
    name === 'textarea' ||
    name === 'option' ||
    !!target.isContentEditable
  );
}

/**
 * True when a keyboard event belongs to a control that owns Space: a form field
 * ({@link isFormFieldKeyTarget}), any element inside one of the grid's cell editors
 * (`.tbw-editor-host`) such as a focusable `div[tabindex]` toggle or combobox (#1038),
 * or a popup an open ARIA trigger in the grid owns ({@link isInsideOpenAriaOverlay}).
 * A keystroke another control in the grid already canceled (e.g. a popup option that
 * closed itself) counts too. Space-toggling plugins must defer to it whatever their order
 * relative to Editing; they pass `this.grid` as `scope`.
 *
 * Walks `composedPath()` (crossing shadow roots) only up to the grid host, so a grid nested
 * inside an outer grid's editor still handles its own keys.
 * @internal
 */
export function isEditorKeyTarget(event: Event, scope: EditorKeyScope): boolean {
  if (isFormFieldKeyTarget(event)) return true;
  const grid = scope._hostElement;
  const path = event.composedPath?.() ?? [];
  const gridIndex = path.indexOf(grid);
  // `nodeType`, not `instanceof Element`: a popup built in a same-origin iframe and moved in keeps its realm.
  const inGrid = (gridIndex === -1 ? path : path.slice(0, gridIndex)).filter(
    (n): n is Element => (n as Node).nodeType === 1,
  );
  if (inGrid.some((el) => el.classList.contains('tbw-editor-host'))) return true;
  // Navigation targets (host, body cells, the grid's own toggles): Space there belongs to the grid,
  // even when an unrelated listener canceled it (e.g. to stop page scroll) or an ARIA panel wraps rows.
  if (isNavigationTarget(path, scope)) return false;
  // Any other control that canceled Space has handled the key (e.g. a sortable header sorting).
  if (event.defaultPrevented) return true;
  // Identity match on the path also finds an option inside a web-component popup's shadow root.
  let panels: Element[] | undefined;
  return inGrid.some((el) => !!el.id && (panels ??= openAriaPanels(grid)).includes(el));
}

/**
 * The grid host, one of its body cells, or a structural toggle the grid rendered in a body cell.
 * Read from the dispatch-time path (`cell → .data-grid-row → _bodyEl`), not live parents: a plugin
 * may re-render the cell before a later plugin's handler runs (ColumnVirtualization, #633). Editors
 * replace their cell's content, so a toggle-classed element in an `.editing` cell is editor popup content.
 */
function isNavigationTarget(path: EventTarget[], scope: EditorKeyScope): boolean {
  const target = path[0];
  if (target === scope._hostElement) return true;
  const bodyIndex = scope._bodyEl ? path.indexOf(scope._bodyEl) : -1;
  // `nodeType`, not `instanceof Element`: the grid's DOM may come from another (same-origin) realm.
  if (bodyIndex < 2 || (target as Node).nodeType !== 1) return false;
  const row = path[bodyIndex - 1] as Element;
  const cell = path[bodyIndex - 2] as Element;
  if (row.nodeType !== 1 || !row.classList.contains(GridClasses.DATA_ROW)) return false;
  if (cell.nodeType !== 1 || !cell.matches(`.${GridClasses.DATA_CELL}[data-col]`)) return false;
  return target === cell || (!cell.classList.contains(GridClasses.EDITING) && isStructuralToggle(target as Element));
}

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
  return openAriaPanels(scopeEl).some((panel) => panel.contains(target));
}

/**
 * {@link isInsideOpenAriaOverlay} for an in-flight event: true when an owned panel is on its
 * dispatch path, i.e. the event came from inside it. Covers a grid in a shadow root (`event.target`
 * is retargeted to its host), a popup web component (focus inside its own shadow root), and popup
 * nodes from another realm (matched by identity, not `instanceof`).
 * @internal
 */
export function isEventInsideOpenAriaOverlay(event: Event, scopeEl: HTMLElement): boolean {
  const path = event.composedPath?.() ?? [];
  return openAriaPanels(scopeEl).some((panel) => path.includes(panel));
}

/**
 * Panels owned by open ARIA triggers (`aria-expanded="true"` + `aria-controls`) inside `scopeEl`.
 * Each id in the `aria-controls` reference list is resolved in `scopeEl`'s shadow root (in-cell
 * popups of a grid mounted in a shadow root) and in the document (portalled panels).
 */
function openAriaPanels(scopeEl: HTMLElement): Element[] {
  const panels: Element[] = [];
  // `nodeType`, not `instanceof ShadowRoot`: a host moved in from a same-origin iframe keeps its realm.
  const root = scopeEl.getRootNode();
  const shadow = root.nodeType === 11 ? (root as ShadowRoot) : null;
  const doc = scopeEl.ownerDocument;
  const triggers = scopeEl.querySelectorAll<HTMLElement>('[aria-expanded="true"][aria-controls]');
  for (let i = 0; i < triggers.length; i++) {
    // ASCII whitespace only: it separates an ID reference list, while e.g. U+00A0 is valid inside an id.
    for (const id of (triggers[i].getAttribute('aria-controls') ?? '').split(/[\t\n\f\r ]+/)) {
      if (!id) continue;
      for (const panel of [shadow?.getElementById(id), doc?.getElementById(id)]) {
        if (panel && !panels.includes(panel)) panels.push(panel);
      }
    }
  }
  return panels;
}

/** `<input>` types without editable text, so they have no native copy / select-all. */
const NON_TEXT_INPUT_TYPES = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'file', 'range', 'color']);

/**
 * True when a keyboard event originates in a control that edits text — a text-like `<input>`,
 * `<textarea>` or a contenteditable element. Text shortcuts (Ctrl/⌘+C, Ctrl/⌘+A) belong to
 * the control there. Unlike {@link isFormFieldKeyTarget}, a focused checkbox (e.g. Selection's
 * row checkbox) or `<select>` does not count, so grid shortcuts keep working from it.
 * @internal
 */
export function isTextEntryKeyTarget(event: Event): boolean {
  const target = keyTarget(event);
  if (!target) return false;
  if (target.localName === 'textarea' || target.isContentEditable) return true;
  return target.localName === 'input' && !NON_TEXT_INPUT_TYPES.has((target as HTMLInputElement).type);
}

/**
 * True when a keyboard event comes from a control inside the grid but outside its header and rows
 * (toolbar input or button, tool panel). Core ignores such keys, but only after plugins have seen
 * them. The host itself is a navigation target. Reads the dispatch-time path and this grid's own rows
 * body, so a grid nested in another grid's row is judged by its own.
 * @internal
 */
export function isOutsideRowsKeyTarget(event: Event, scope: EditorKeyScope): boolean {
  const path = event.composedPath?.() ?? [];
  const body = scope._bodyEl?.closest('.rows-body') ?? scope._bodyEl;
  return !!body && path.length > 0 && path[0] !== scope._hostElement && !path.includes(body);
}

/**
 * True when a control owns the arrow keys pressed in it, alone or with Alt: a form field, or an editor,
 * its popup or a control that canceled the key ({@link isEditorKeyTarget}, which still recognizes a popup
 * that removed itself while handling the key). A checkbox has no arrow-key action, so grid navigation and
 * shortcuts keep working from it. The grid host is never a field, even where it inherits `contenteditable`.
 * @internal
 */
export function isArrowKeyControlTarget(event: Event, scope: EditorKeyScope): boolean {
  if (!isFormFieldKeyTarget(event)) return isEditorKeyTarget(event, scope);
  const target = keyTarget(event) as HTMLInputElement;
  return target !== scope._hostElement && target.type !== 'checkbox';
}

function keyTarget(event: Event): HTMLElement | null {
  const path = event.composedPath?.() ?? [];
  const target = (path.length ? path[0] : event.target) as Node | null;
  // `nodeType`, not `instanceof HTMLElement`: a control from another same-origin realm still counts.
  return target?.nodeType === 1 ? (target as HTMLElement) : null;
}
