import { describe, expect, it } from 'vitest';
import { buildGridDOM, buildShellBody, buildShellHeader, cloneGridContent } from './dom-builder';

describe('dom-builder', () => {
  describe('cloneGridContent', () => {
    it('should return a DocumentFragment', () => {
      const fragment = cloneGridContent();
      expect(fragment).toBeInstanceOf(DocumentFragment);
    });

    it('should contain the scroll area structure', () => {
      const fragment = cloneGridContent();
      expect(fragment.querySelector('.tbw-scroll-area')).not.toBeNull();
    });

    it('should contain header and rows elements', () => {
      const fragment = cloneGridContent();
      expect(fragment.querySelector('.header-row')).not.toBeNull();
      expect(fragment.querySelector('.rows')).not.toBeNull();
    });

    it('should contain faux scrollbar elements', () => {
      const fragment = cloneGridContent();
      expect(fragment.querySelector('.faux-vscroll')).not.toBeNull();
      expect(fragment.querySelector('.faux-vscroll-spacer')).not.toBeNull();
    });
  });

  describe('buildGridDOM', () => {
    it('should build a grid root without shell', () => {
      const fragment = buildGridDOM({ hasShell: false });
      const root = fragment.querySelector('.tbw-grid-root');
      expect(root).not.toBeNull();
      expect(root?.classList.contains('has-shell')).toBe(false);
    });

    it('should build a grid root with shell when hasShell is true', () => {
      const shellHeader = document.createElement('div');
      shellHeader.className = 'tbw-shell-header';
      const shellBody = document.createElement('div');
      shellBody.className = 'tbw-shell-body';
      const fragment = buildGridDOM({ hasShell: true, shellHeader, shellBody });
      const root = fragment.querySelector('.tbw-grid-root');
      expect(root?.classList.contains('has-shell')).toBe(true);
    });

    it('should contain grid content wrapper when no shell', () => {
      const fragment = buildGridDOM({ hasShell: false });
      expect(fragment.querySelector('.tbw-grid-content')).not.toBeNull();
    });

    it('should render shell body without header when header is suppressed', () => {
      const shellBody = document.createElement('div');
      shellBody.className = 'tbw-shell-body';
      const fragment = buildGridDOM({ hasShell: true, shellBody });
      const root = fragment.querySelector('.tbw-grid-root');
      expect(root?.classList.contains('has-shell')).toBe(true);
      expect(fragment.querySelector('.tbw-shell-body')).not.toBeNull();
      expect(fragment.querySelector('.tbw-shell-header')).toBeNull();
    });
  });

  describe('buildShellHeader', () => {
    const baseOpts = {
      title: 'Test',
      hasPanels: false,
      isPanelOpen: false,
      toolPanelIcon: '\u2699',
      configButtons: [],
      apiButtons: [],
    };

    it('should create a shell header element', () => {
      const header = buildShellHeader(baseOpts);
      expect(header.className).toBe('tbw-shell-header');
    });

    it('should include title when provided', () => {
      const header = buildShellHeader({ ...baseOpts, title: 'My Grid' });
      expect(header.querySelector('.tbw-shell-title')?.textContent).toBe('My Grid');
    });

    it('should include panel toggle button when hasPanels is true', () => {
      const header = buildShellHeader({ ...baseOpts, hasPanels: true });
      expect(header.querySelector('[data-panel-toggle]')).not.toBeNull();
    });

    it('should mark toggle button as active when panel is open', () => {
      const header = buildShellHeader({ ...baseOpts, hasPanels: true, isPanelOpen: true });
      expect(header.querySelector('[data-panel-toggle]')?.classList.contains('active')).toBe(true);
    });
  });

  describe('buildShellBody', () => {
    const baseOpts = {
      position: 'right' as const,
      isPanelOpen: false,
      expandIcon: '+',
      collapseIcon: '-',
      panels: [],
    };

    it('should create a shell body element', () => {
      const body = buildShellBody(baseOpts);
      expect(body.className).toBe('tbw-shell-body');
    });

    it('should contain grid content', () => {
      const body = buildShellBody(baseOpts);
      expect(body.querySelector('.tbw-grid-content')).not.toBeNull();
    });

    it('should include tool panel when panels are provided', () => {
      const body = buildShellBody({
        ...baseOpts,
        isPanelOpen: true,
        panels: [{ id: 'test', title: 'Test Panel', isExpanded: true }],
      });
      expect(body.querySelector('.tbw-tool-panel')).not.toBeNull();
    });

    it('should position tool panel on left when position is left', () => {
      const body = buildShellBody({
        ...baseOpts,
        position: 'left',
        isPanelOpen: true,
        panels: [{ id: 'test', title: 'Test Panel', isExpanded: true }],
      });
      expect(body.firstElementChild).toBe(body.querySelector('.tbw-tool-panel'));
    });

    it('should position tool panel on right when position is right', () => {
      const body = buildShellBody({
        ...baseOpts,
        isPanelOpen: true,
        panels: [{ id: 'test', title: 'Test Panel', isExpanded: true }],
      });
      expect(body.firstElementChild).toBe(body.querySelector('.tbw-grid-content'));
    });

    it('does not render a close button by default', () => {
      const body = buildShellBody({
        ...baseOpts,
        isPanelOpen: true,
        panels: [{ id: 'test', title: 'Test Panel', isExpanded: true }],
      });
      expect(body.querySelector('[data-panel-close]')).toBeNull();
    });

    it('renders a close (✕) button when showCloseButton is true', () => {
      const body = buildShellBody({
        ...baseOpts,
        isPanelOpen: true,
        showCloseButton: true,
        panels: [{ id: 'test', title: 'Test Panel', isExpanded: true }],
      });
      const closeBtn = body.querySelector('[data-panel-close]') as HTMLButtonElement | null;
      expect(closeBtn).not.toBeNull();
      // Lives inside the tool panel, is a real button with an accessible name.
      expect(closeBtn!.closest('.tbw-tool-panel')).not.toBeNull();
      expect(closeBtn!.tagName).toBe('BUTTON');
      expect(closeBtn!.getAttribute('aria-label')).toBe('Close panel');
      // Exposed as the documented `tool-panel-close` CSS part for ::part() styling.
      expect(closeBtn!.getAttribute('part')).toBe('tool-panel-close');
    });

    it("renders the grid's close icon: the CSS icon, or a closeIcon override (#938)", () => {
      const opts = {
        ...baseOpts,
        isPanelOpen: true,
        showCloseButton: true,
        panels: [{ id: 'test', title: 'Test Panel', isExpanded: true }],
      };
      const cssBtn = buildShellBody(opts).querySelector('[data-panel-close]')!;
      expect(cssBtn.getAttribute('data-icon')).toBe('close');
      expect(cssBtn.innerHTML).toBe('');

      const jsBtn = buildShellBody({ ...opts, closeIcon: '<b>x</b>' }).querySelector('[data-panel-close]')!;
      expect(jsBtn.innerHTML).toBe('<b>x</b>');
    });

    it('inlines the close button onto the accordion header row for a single panel', () => {
      const body = buildShellBody({
        ...baseOpts,
        isPanelOpen: true,
        showCloseButton: true,
        panels: [{ id: 'only', title: 'Only Panel', isExpanded: true }],
      });
      const closeBtn = body.querySelector('[data-panel-close]') as HTMLButtonElement | null;
      expect(closeBtn).not.toBeNull();
      // No dedicated full-width header row; the ✕ shares the accordion header row.
      expect(body.querySelector('.tbw-tool-panel-header')).toBeNull();
      expect(closeBtn!.classList.contains('tbw-tool-panel-close--inline')).toBe(true);
      const headerRow = closeBtn!.closest('.tbw-accordion-header-row');
      expect(headerRow).not.toBeNull();
      expect(headerRow!.querySelector('.tbw-accordion-header')).not.toBeNull();
    });

    it('renders a dedicated close header row when multiple panels exist', () => {
      const body = buildShellBody({
        ...baseOpts,
        isPanelOpen: true,
        showCloseButton: true,
        panels: [
          { id: 'a', title: 'Panel A', isExpanded: true },
          { id: 'b', title: 'Panel B', isExpanded: false },
        ],
      });
      const closeBtn = body.querySelector('[data-panel-close]') as HTMLButtonElement | null;
      expect(closeBtn).not.toBeNull();
      // Multi-panel keeps the slim header row above the accordion; no inline row.
      expect(closeBtn!.closest('.tbw-tool-panel-header')).not.toBeNull();
      expect(closeBtn!.classList.contains('tbw-tool-panel-close--inline')).toBe(false);
      expect(body.querySelector('.tbw-accordion-header-row')).toBeNull();
    });

    it('skips the accordion header for a single title-less panel', () => {
      const body = buildShellBody({
        ...baseOpts,
        isPanelOpen: true,
        panels: [{ id: 'only', isExpanded: true }],
      });
      // Section + content still render; the header button is omitted.
      expect(body.querySelector('[data-section="only"]')).not.toBeNull();
      expect(body.querySelector('.tbw-accordion-content')).not.toBeNull();
      expect(body.querySelector('.tbw-accordion-header')).toBeNull();
    });

    it('still renders the header for a single panel with a title', () => {
      const body = buildShellBody({
        ...baseOpts,
        isPanelOpen: true,
        panels: [{ id: 'only', title: 'Only', isExpanded: true }],
      });
      const title = body.querySelector('.tbw-accordion-title');
      expect(body.querySelector('.tbw-accordion-header')).not.toBeNull();
      expect(title?.textContent).toBe('Only');
    });

    it('renders a title-less header (empty title span) when multiple panels exist', () => {
      const body = buildShellBody({
        ...baseOpts,
        isPanelOpen: true,
        panels: [
          { id: 'a', isExpanded: true },
          { id: 'b', title: 'Panel B', isExpanded: false },
        ],
      });
      const sectionA = body.querySelector('[data-section="a"]') as HTMLElement;
      const header = sectionA.querySelector('.tbw-accordion-header');
      // Header still present so the section can be toggled…
      expect(header).not.toBeNull();
      // …with an empty title span acting as a flex spacer, plus the chevron.
      expect(sectionA.querySelector('.tbw-accordion-title')?.textContent).toBe('');
      expect(sectionA.querySelector('.tbw-accordion-chevron')).not.toBeNull();
    });

    it('renders a standalone close row for a single title-less panel with showCloseButton', () => {
      const body = buildShellBody({
        ...baseOpts,
        isPanelOpen: true,
        showCloseButton: true,
        panels: [{ id: 'only', isExpanded: true }],
      });
      const closeBtn = body.querySelector('[data-panel-close]') as HTMLButtonElement | null;
      expect(closeBtn).not.toBeNull();
      // No header row to inline into, so the ✕ falls back to its own header row.
      expect(closeBtn!.classList.contains('tbw-tool-panel-close--inline')).toBe(false);
      expect(closeBtn!.closest('.tbw-tool-panel-header')).not.toBeNull();
      expect(body.querySelector('.tbw-accordion-header')).toBeNull();
    });
  });
});
