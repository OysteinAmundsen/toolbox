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
): void {
  const closeIfOutside = (e: Event) => {
    const target = e.target as Node;
    if (!panel.contains(target) && !getButton().contains(target)) close();
  };
  setTimeout(() => {
    if (signal.aborted) return;
    document.addEventListener('click', closeIfOutside, { signal });
    document.addEventListener('contextmenu', closeIfOutside, { signal, capture: true });
  }, 0);
}
