import { isEventInsideOpenAriaOverlay } from '../../shared/form-field-target';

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
  const claimed = pathHasOpenAriaTrigger(event, scopeEl) || isEventInsideOpenAriaOverlay(event, scopeEl);
  if (claimed) escapesForOpenOverlay.set(event, scopeEl);
  return claimed;
}
