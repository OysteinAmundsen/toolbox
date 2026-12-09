let panelIdCounter = 0;

export function createFilterPanel(close?: () => void): HTMLDivElement {
  const panel = document.createElement('div');
  panel.className = 'tbw-filter-panel';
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

export function focusFirstFilterPanelControl(panel: HTMLElement): void {
  if (!panel.isConnected) return;
  const control = panel.querySelector<HTMLElement>(
    'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
  );
  if (control) control.focus();
  else {
    panel.tabIndex = -1;
    panel.focus();
  }
}

export function positionFilterPanel(panel: HTMLElement, button: HTMLElement): HTMLElement {
  const anchor = (button.closest('.header-row') as HTMLElement | null) ?? button;
  const headerRect = anchor.getBoundingClientRect();
  const buttonRect = button.getBoundingClientRect();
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
  return anchor;
}
