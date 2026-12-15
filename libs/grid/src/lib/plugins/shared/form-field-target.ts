/**
 * True when a keyboard event originates in a text-entry control — `<input>`, `<select>`,
 * `<textarea>` or a contenteditable element. Plugin key handlers (e.g. Space to toggle a tree
 * row) must defer to the control so the keystroke is typed rather than swallowed.
 *
 * Reads `composedPath()[0]` so controls inside an editor's open shadow root are recognised;
 * `event.target` is retargeted to the shadow host by the time the grid sees the event.
 * @internal
 */
export function isFormFieldKeyTarget(event: Event): boolean {
  const target = keyTarget(event);
  if (!target) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || target.isContentEditable;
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
  if (target.tagName === 'TEXTAREA' || target.isContentEditable) return true;
  return target instanceof HTMLInputElement && !NON_TEXT_INPUT_TYPES.has(target.type);
}

function keyTarget(event: Event): HTMLElement | null {
  const path = event.composedPath?.() ?? [];
  const target = path.length ? path[0] : event.target;
  return target instanceof HTMLElement ? target : null;
}
