import { afterEach, describe, expect, it } from 'vitest';

import { withDispatchPath } from '../../../../test/helpers';

import {
  isEditorKeyTarget,
  isEventInsideOpenAriaOverlay,
  isFormFieldKeyTarget,
  isInsideOpenAriaOverlay,
  isTextEntryKeyTarget,
} from './form-field-target';

/**
 * Runs `fn` while `nodes` fail `instanceof` against DOM classes, like nodes built in a
 * same-origin iframe and moved into this document (happy-dom rebinds their prototype on adoption).
 */
function foreignRealm<R>(nodes: Node[], fn: () => R): R {
  const ctors = [Node, Element, HTMLElement, HTMLInputElement, ShadowRoot];
  for (const ctor of ctors) {
    Object.defineProperty(ctor, Symbol.hasInstance, {
      configurable: true,
      value: (v: unknown) => !nodes.includes(v as Node) && Function.prototype[Symbol.hasInstance].call(ctor, v),
    });
  }
  try {
    return fn();
  } finally {
    for (const ctor of ctors) Reflect.deleteProperty(ctor, Symbol.hasInstance);
  }
}

/** Dispatches a keydown from `el` and evaluates the helper while the event is in flight. */
function checkFrom(el: Element): boolean {
  let result: boolean | undefined;
  const listener = (e: Event) => (result = isFormFieldKeyTarget(e));
  document.body.addEventListener('keydown', listener);
  el.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, composed: true }));
  document.body.removeEventListener('keydown', listener);
  return result!;
}

describe('isFormFieldKeyTarget', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it.each(['input', 'select', 'textarea'])('is true for <%s>', (tag) => {
    const el = document.body.appendChild(document.createElement(tag));
    expect(checkFrom(el)).toBe(true);
  });

  it('is true for an <option> of a select', () => {
    const select = document.body.appendChild(document.createElement('select'));
    expect(checkFrom(select.appendChild(document.createElement('option')))).toBe(true);
  });

  it('is true for a contenteditable element', () => {
    const el = document.body.appendChild(document.createElement('div'));
    el.contentEditable = 'true';
    expect(checkFrom(el)).toBe(true);
  });

  it('is false for a non-editable element', () => {
    const el = document.body.appendChild(document.createElement('div'));
    el.tabIndex = 0;
    expect(checkFrom(el)).toBe(false);
  });

  it('sees an input inside an open shadow root (event.target is retargeted to the host)', () => {
    const host = document.body.appendChild(document.createElement('div'));
    const input = host.attachShadow({ mode: 'open' }).appendChild(document.createElement('input'));
    expect(checkFrom(input)).toBe(true);
  });

  it('is true for a form field from another (same-origin) realm', () => {
    const el = document.body.appendChild(document.createElement('input'));
    expect(foreignRealm([el], () => checkFrom(el))).toBe(true);
  });

  it('reads the local name of a prefixed HTML input, and is strictly false for SVG', () => {
    const prefixed = document.body.appendChild(document.createElementNS('http://www.w3.org/1999/xhtml', 'xhtml:input'));
    const svg = document.body.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
    expect(checkFrom(prefixed)).toBe(true);
    expect(checkFrom(svg)).toBe(false);
  });

  it('is false for an event with no target', () => {
    expect(isFormFieldKeyTarget(new KeyboardEvent('keydown', { key: ' ' }))).toBe(false);
  });
});

describe('isEditorKeyTarget', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  /**
   * Evaluates the helper on `grid` itself while the event is in flight, like a plugin `onKeyDown`.
   * `body` stands in for core's cached `_bodyEl` (default: the grid's direct `.rows` child);
   * `pinPath` fixes `composedPath()` at dispatch like a browser ({@link withDispatchPath}).
   */
  function editorFrom(
    el: Element,
    grid: HTMLElement,
    canceled = false,
    body = grid.querySelector<HTMLElement>(':scope > .rows'),
    pinPath = false,
  ): boolean {
    let result: boolean | undefined;
    if (canceled) el.addEventListener('keydown', (e) => e.preventDefault(), { once: true });
    const listener = (e: Event) => (result = isEditorKeyTarget(e, { _hostElement: grid, _bodyEl: body }));
    grid.addEventListener('keydown', listener);
    const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, composed: true, cancelable: true });
    el.dispatchEvent(pinPath ? withDispatchPath(event, el) : event);
    grid.removeEventListener('keydown', listener);
    return result!;
  }

  function gridWithEditorHost() {
    const grid = document.body.appendChild(document.createElement('div'));
    const host = grid.appendChild(document.createElement('div'));
    host.className = 'tbw-editor-host';
    return { grid, host };
  }

  it('is true for a non-form-field element inside an editor host', () => {
    const { grid, host } = gridWithEditorHost();
    const toggle = Object.assign(host.appendChild(document.createElement('div')), { tabIndex: 0 });
    expect(editorFrom(toggle, grid)).toBe(true);
  });

  it('sees an element inside an editor shadow root', () => {
    const { grid, host } = gridWithEditorHost();
    const inner = host.appendChild(document.createElement('div')).attachShadow({ mode: 'open' });
    expect(editorFrom(inner.appendChild(document.createElement('div')), grid)).toBe(true);
  });

  it('is false outside an editor host and still true for form fields', () => {
    const grid = document.body.appendChild(document.createElement('div'));
    expect(editorFrom(grid.appendChild(document.createElement('div')), grid)).toBe(false);
    expect(editorFrom(grid.appendChild(document.createElement('input')), grid)).toBe(true);
  });

  it('is true for an option in a popup an open ARIA trigger in the grid owns', () => {
    const { grid, host } = gridWithEditorHost();
    const trigger = host.appendChild(document.createElement('div'));
    const popup = Object.assign(grid.appendChild(document.createElement('div')), { id: 'tbw-owned-popup' });
    const option = popup.appendChild(document.createElement('button'));
    trigger.setAttribute('aria-controls', popup.id);
    expect(editorFrom(option, grid)).toBe(false);
    trigger.setAttribute('aria-expanded', 'true');
    expect(editorFrom(option, grid)).toBe(true);
    expect(foreignRealm([popup, option], () => editorFrom(option, grid))).toBe(true);
  });

  /** Open trigger in the editor host owning `popup` (appended to `grid`), plus an option inside its shadow root. */
  function shadowPopupOption(grid: HTMLElement, host: Element, id: string) {
    const trigger = host.appendChild(document.createElement('div'));
    trigger.setAttribute('aria-expanded', 'true');
    trigger.setAttribute('aria-controls', id);
    const popup = Object.assign(grid.appendChild(document.createElement('div')), { id });
    return popup.attachShadow({ mode: 'open' }).appendChild(document.createElement('button'));
  }

  it('is true for an option inside the shadow root of an owned popup', () => {
    const { grid, host } = gridWithEditorHost();
    expect(editorFrom(shadowPopupOption(grid, host, 'tbw-shadow-popup'), grid)).toBe(true);
  });

  it('finds an owned in-grid popup when the grid is mounted in a shadow root', () => {
    const root = document.body.appendChild(document.createElement('div')).attachShadow({ mode: 'open' });
    const grid = root.appendChild(document.createElement('div'));
    const host = Object.assign(grid.appendChild(document.createElement('div')), { className: 'tbw-editor-host' });
    const option = shadowPopupOption(grid, host, 'tbw-rooted-popup');
    expect(editorFrom(option, grid)).toBe(true);
    expect(foreignRealm([root], () => editorFrom(option, grid))).toBe(true);
  });

  /** `<div class="${cls}">` appended to `parent`. */
  function div(parent: Element, cls: string): HTMLElement {
    return Object.assign(parent.appendChild(document.createElement('div')), { className: cls });
  }

  /** A `.cell[data-col]` in `parent`; by default a body cell in the grid's own `.rows > .data-grid-row`. */
  function cellIn(grid: HTMLElement, parent?: Element): HTMLElement {
    const host = parent ?? div(grid.querySelector('.rows') ?? div(grid, 'rows'), 'data-grid-row');
    const cell = Object.assign(div(host, 'cell'), { tabIndex: 0 });
    cell.dataset.col = '0';
    return cell;
  }

  it('is true for a keystroke a control already canceled, but not one canceled on the host or a cell', () => {
    const grid = document.body.appendChild(document.createElement('div'));
    const control = Object.assign(grid.appendChild(document.createElement('div')), { tabIndex: 0 });
    const cell = cellIn(grid);
    const cellLikeButton = Object.assign(grid.appendChild(document.createElement('button')), { className: 'cell' });
    const cellShapedOption = cellIn(grid, grid.appendChild(document.createElement('div')));
    const fakeRowOption = cellIn(grid, div(div(grid, 'popup'), 'data-grid-row'));
    const sortableHeader = cellIn(grid, div(grid, 'header-row'));
    expect(editorFrom(control, grid)).toBe(false);
    expect(editorFrom(control, grid, true)).toBe(true);
    expect(editorFrom(cellLikeButton, grid, true)).toBe(true);
    expect(editorFrom(cellShapedOption, grid, true)).toBe(true);
    expect(editorFrom(fakeRowOption, grid, true)).toBe(true);
    expect(editorFrom(sortableHeader, grid, true)).toBe(true);
    expect(editorFrom(cell, grid, true)).toBe(false);
    expect(editorFrom(grid, grid, true)).toBe(false);
  });

  it('leaves Space on a navigation cell or structural toggle to the grid even when an open ARIA panel wraps the rows', () => {
    const grid = document.body.appendChild(document.createElement('div'));
    const disclosure = grid.appendChild(document.createElement('button'));
    const rows = Object.assign(div(grid, 'rows'), { id: 'tbw-rows' });
    const cell = cellIn(grid);
    const expander = Object.assign(cell.appendChild(document.createElement('span')), {
      className: 'master-detail-toggle',
      tabIndex: 0,
    });
    const pivotToggle = Object.assign(cell.appendChild(document.createElement('button')), {
      className: 'pivot-toggle',
    });
    disclosure.setAttribute('aria-expanded', 'true');
    disclosure.setAttribute('aria-controls', rows.id);
    expect(editorFrom(cell, grid)).toBe(false);
    expect(editorFrom(expander, grid)).toBe(false);
    expect(editorFrom(expander, grid, true)).toBe(false);
    expect(editorFrom(pivotToggle, grid, true)).toBe(false);
    expect(editorFrom(rows.appendChild(document.createElement('button')), grid)).toBe(true);
  });

  it('still treats a body cell re-rendered away mid-dispatch as a navigation target (#633)', () => {
    const grid = document.body.appendChild(document.createElement('div'));
    const cell = cellIn(grid);
    cell.addEventListener('keydown', () => cell.remove());
    // Pin the path: browsers fix composedPath() at dispatch (DOM spec); happy-dom rebuilds it from live parents.
    expect(editorFrom(cell, grid, true, undefined, true)).toBe(false);
  });

  it('treats a toggle-classed popup option in an editing cell as editor content', () => {
    const grid = document.body.appendChild(document.createElement('div'));
    const cell = cellIn(grid);
    cell.classList.add('editing');
    const option = Object.assign(div(cell, 'popup').appendChild(document.createElement('button')), {
      className: 'tree-toggle',
    });
    expect(editorFrom(option, grid, true)).toBe(true);
    cell.classList.remove('editing');
    expect(editorFrom(option, grid, true)).toBe(false);
  });

  it('keeps a foreign-realm body cell a navigation target when Space was canceled on it', () => {
    const grid = document.body.appendChild(document.createElement('div'));
    const cell = cellIn(grid);
    expect(foreignRealm([cell, cell.parentNode!], () => editorFrom(cell, grid, true))).toBe(false);
  });

  it('matches body cells against the cached body, not an earlier unrelated .rows element', () => {
    const grid = document.body.appendChild(document.createElement('div'));
    div(div(grid, 'toolbar'), 'rows');
    const body = div(grid, 'rows');
    const cell = cellIn(grid, div(body, 'data-grid-row'));
    expect(editorFrom(cell, grid, true, body)).toBe(false);
  });

  it('treats a cell-shaped control inside an editor host as part of the editor', () => {
    const { grid, host } = gridWithEditorHost();
    expect(editorFrom(cellIn(grid, div(div(host, 'rows'), 'data-grid-row')), grid)).toBe(true);
  });

  it('stops at the grid, so a grid nested in an outer editor keeps its keys', () => {
    const { grid: outer, host } = gridWithEditorHost();
    const nested = host.appendChild(document.createElement('div'));
    const row = nested.appendChild(document.createElement('div'));
    expect(editorFrom(row, nested)).toBe(false);
    expect(editorFrom(row, outer)).toBe(true);
  });
});

describe('isInsideOpenAriaOverlay', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  /** Open trigger inside `scope` controlling `ids`; returns a target inside a new document panel with id `panelId`. */
  function ownedTarget(scope: HTMLElement, ids: string, panelId: string): Element {
    const trigger = scope.appendChild(document.createElement('div'));
    trigger.setAttribute('aria-expanded', 'true');
    trigger.setAttribute('aria-controls', ids);
    const panel = Object.assign(document.body.appendChild(document.createElement('div')), { id: panelId });
    return panel.appendChild(document.createElement('button'));
  }

  it('resolves every id in an aria-controls reference list', () => {
    const scope = document.body.appendChild(document.createElement('div'));
    expect(isInsideOpenAriaOverlay(ownedTarget(scope, 'tbw-a  tbw-b', 'tbw-b'), scope)).toBe(true);
  });

  it('keeps a non-breaking space as part of an id', () => {
    const scope = document.body.appendChild(document.createElement('div'));
    expect(isInsideOpenAriaOverlay(ownedTarget(scope, 'city\u00a0options', 'city\u00a0options'), scope)).toBe(true);
  });

  it('finds a portalled document panel even when the scope shadow root reuses its id', () => {
    const root = document.body.appendChild(document.createElement('div')).attachShadow({ mode: 'open' });
    const scope = root.appendChild(document.createElement('div'));
    root.appendChild(Object.assign(document.createElement('div'), { id: 'tbw-dup' }));
    expect(isInsideOpenAriaOverlay(ownedTarget(scope, 'tbw-dup', 'tbw-dup'), scope)).toBe(true);
  });

  it('matches an in-flight event from a foreign-realm option in an owned panel', () => {
    const scope = document.body.appendChild(document.createElement('div'));
    const option = ownedTarget(scope, 'tbw-foreign', 'tbw-foreign');
    let inside: boolean | undefined;
    document.addEventListener(
      'keydown',
      (e) => (inside = foreignRealm([option, option.parentNode!], () => isEventInsideOpenAriaOverlay(e, scope))),
      { once: true },
    );
    option.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
    expect(inside).toBe(true);
  });
});

describe('isTextEntryKeyTarget', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  function textEntryFrom(el: Element): boolean {
    let result: boolean | undefined;
    const listener = (e: Event) => (result = isTextEntryKeyTarget(e));
    document.body.addEventListener('keydown', listener);
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true, composed: true }));
    document.body.removeEventListener('keydown', listener);
    return result!;
  }

  function input(type: string): HTMLInputElement {
    const el = document.body.appendChild(document.createElement('input'));
    el.type = type;
    return el;
  }

  it.each(['text', 'number', 'search', 'email', 'date'])('is true for <input type="%s">', (type) => {
    expect(textEntryFrom(input(type))).toBe(true);
  });

  it.each(['checkbox', 'radio', 'button', 'range'])('is false for <input type="%s">', (type) => {
    expect(textEntryFrom(input(type))).toBe(false);
  });

  it('is true for <textarea> and contenteditable, false for <select>', () => {
    const editable = document.body.appendChild(document.createElement('div'));
    editable.contentEditable = 'true';
    expect(textEntryFrom(document.body.appendChild(document.createElement('textarea')))).toBe(true);
    expect(textEntryFrom(editable)).toBe(true);
    expect(textEntryFrom(document.body.appendChild(document.createElement('select')))).toBe(false);
  });

  it('is true for a text input from another (same-origin) realm', () => {
    const el = input('text');
    expect(foreignRealm([el], () => textEntryFrom(el))).toBe(true);
  });

  it('sees a text input inside an open shadow root', () => {
    const host = document.body.appendChild(document.createElement('div'));
    const el = host.attachShadow({ mode: 'open' }).appendChild(document.createElement('input'));
    expect(textEntryFrom(el)).toBe(true);
  });
});
