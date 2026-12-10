import { isFocused } from '../shared/focus-state';
import { el } from './filter-panel-shared';

let panelIdCounter = 0;

export function createFilterPanel(close?: () => void): HTMLDivElement {
  const panel = el('div', 'tbw-filter-panel');
  panel.id = `tbw-filter-panel-${++panelIdCounter}`;
  panel.addEventListener('keydown', (event) => {
    if (!close || event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  });
  return panel;
}

export function setFilterPanelTriggerOpen(button: HTMLElement, panel: HTMLElement): void {
  button.classList.add('active');
  button.setAttribute('aria-expanded', 'true');
  button.setAttribute('aria-controls', panel.id);
}

export function setFilterPanelTriggerClosed(button: HTMLElement): void {
  button.setAttribute('aria-expanded', 'false');
  button.removeAttribute('aria-controls');
}

/**
 * Return focus to a header trigger after its panel closes. `.active` keeps the
 * trigger visible in hover-only themes while focused; it is dropped on blur
 * unless the panel reopened or the column is still filtered. `onLeave` runs when
 * focus intentionally leaves a still-connected trigger — a header rebuild that
 * removes the trigger is not a departure (checked after a microtask, since some
 * engines fire `focusout` before the removal completes).
 */
export function focusClosedFilterTrigger(button: HTMLElement, onLeave: () => void): void {
  button.classList.add('active');
  button.focus();
  button.addEventListener(
    'focusout',
    () => {
      const filtered = button.closest('[part~="header-cell"]')?.classList.contains('filtered');
      if (button.getAttribute('aria-expanded') !== 'true' && !filtered) button.classList.remove('active');
      queueMicrotask(() => button.isConnected && onLeave());
    },
    { once: true },
  );
}

const FOCUSABLE = 'input:not([type="hidden"]), select, textarea, button, [tabindex]:not([tabindex="-1"])';

/** Focus the first panel control that actually accepts focus (disabled/hidden ones refuse it). */
function focusFirstControl(panel: HTMLElement): boolean {
  for (const control of panel.querySelectorAll<HTMLElement>(FOCUSABLE)) {
    control.focus();
    if (isFocused(control)) return true;
  }
  return false;
}

/**
 * Move focus into a freshly opened header panel, falling back to the panel itself. Framework
 * adapters (React portals, Vue teleports) mount custom controls a microtask later, so retry —
 * but only while the fallback panel still owns focus, preserving any later focus choice.
 */
export function focusFirstFilterPanelControl(panel: HTMLElement): void {
  if (!panel.isConnected || focusFirstControl(panel)) return;
  panel.tabIndex = -1;
  panel.focus();
  const retry = (): boolean => isFocused(panel) && !focusFirstControl(panel);
  queueMicrotask(() => retry() && requestAnimationFrame(retry));
}

/**
 * Place a header panel below the header row, right-aligned to `button`. CSS anchor positioning
 * (FilteringPlugin.css) keeps it attached while the page or grid scrolls; browsers without it get
 * fixed JS coordinates, as do closed-shadow-root triggers (tree-scoped `anchor-name` cannot reach a
 * panel mounted in `document.body`). Returns the element carrying `anchor-name`, for cleanup.
 */
export function positionFilterPanel(panel: HTMLElement, button: HTMLElement): HTMLElement {
  const headerRect = ((button.closest('.header-row') as HTMLElement | null) ?? button).getBoundingClientRect();
  const buttonRect = button.getBoundingClientRect();
  if (CSS.supports('anchor-name', '--test') && button.getRootNode() === panel.getRootNode()) {
    button.style.setProperty('anchor-name', '--tbw-filter-anchor');
    // The CSS anchors to the button; offset the block axis so the panel sits below the header row.
    panel.style.marginTop = `${headerRect.bottom - buttonRect.bottom + 4}px`;
    requestAnimationFrame(() => {
      if (panel.getBoundingClientRect().top < button.getBoundingClientRect().top) {
        panel.classList.add('tbw-filter-panel-above');
      }
    });
    return button;
  }
  panel.style.position = 'fixed';
  panel.style.top = `${headerRect.bottom + 4}px`;
  panel.style.left = `${buttonRect.right}px`;
  requestAnimationFrame(() => {
    const panelRect = panel.getBoundingClientRect();
    const left = buttonRect.right - panelRect.width;
    panel.style.left = left < 8 ? `${buttonRect.left}px` : `${left}px`;
    if (panelRect.bottom > window.innerHeight - 8) {
      panel.style.top = `${headerRect.top - panelRect.height - 4}px`;
      panel.classList.add('tbw-filter-panel-above');
    }
  });
  return button;
}

/** Every shadow root from `root` up to the document is open, so document listeners can see into it. */
const openToDocument = (root: Node): boolean =>
  !(root instanceof ShadowRoot) || (root.mode === 'open' && openToDocument(root.host.getRootNode()));

/**
 * Mount a header panel beside its trigger (same tree, so `aria-controls` and CSS anchors resolve)
 * when the trigger lives in a shadow root that is open all the way up; otherwise in `document.body`,
 * because the document-level outside-press listeners cannot see through a closed boundary.
 */
export function appendFilterPanel(host: HTMLElement, panel: HTMLElement, styles: string): void {
  const root = host.getRootNode();
  if (root instanceof ShadowRoot && openToDocument(root)) {
    ensureFilterPanelStyles(root, styles);
    root.appendChild(panel);
  } else document.body.appendChild(panel);
}

/** Inject the panel stylesheet once into `document.head` or an open shadow root. */
export function ensureFilterPanelStyles(root: Document | ShadowRoot, styles: string): void {
  if (root.querySelector('#tbw-filter-panel-styles')) return;
  const style = el('style', '', styles);
  style.id = 'tbw-filter-panel-styles';
  ('head' in root ? root.head : root).appendChild(style);
}
