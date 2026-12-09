/**
 * Outside-press dismissal for the header filter panel.
 */

/**
 * Call `close` on any press outside `panel` and the button returned by `getButton` (read at event
 * time: a header re-render can swap the button). Listeners attach on the next tick so the click that
 * opened the panel doesn't close it, and are removed when `signal` aborts.
 *
 * A right-click fires `contextmenu`, never `click` (#952). That listener captures so the panel
 * closes before a context menu opens (and re-renders the header), even if its handler stops propagation.
 */
export function closeOnOutsidePress(
  panel: HTMLElement,
  getButton: () => HTMLElement,
  close: () => void,
  signal: AbortSignal,
): () => void {
  let cleaned = false;
  const closeIfOutside = (e: Event) => {
    const path = e.composedPath();
    const button = getButton();
    if (!path.includes(panel) && !path.includes(button)) close();
  };
  const removeListeners = () => {
    cleaned = true;
    document.removeEventListener('click', closeIfOutside);
    document.removeEventListener('contextmenu', closeIfOutside, true);
  };
  signal.addEventListener('abort', removeListeners, { once: true });
  setTimeout(() => {
    if (cleaned || signal.aborted) return;
    document.addEventListener('click', closeIfOutside);
    document.addEventListener('contextmenu', closeIfOutside, true);
  }, 0);
  return removeListeners;
}
