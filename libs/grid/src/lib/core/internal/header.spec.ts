import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderHeader } from './header';

/**
 * Creates a minimal InternalGrid mock for header tests.
 */
function makeGrid(opts: Partial<any> = {}) {
  const host = document.createElement('div');
  host.innerHTML = '<div class="header-row"></div><div class="rows"></div>';
  const grid: any = {
    _rows: opts.rows || [
      { id: 1, name: 'A' },
      { id: 2, name: 'B' },
    ],
    _columns: opts.columns || [
      { field: 'id', sortable: true },
      { field: 'name', resizable: true },
    ],
    get _visibleColumns() {
      return this._columns.filter((c: any) => !c.hidden);
    },
    _headerRowEl: host.querySelector('.header-row') as HTMLElement,
    _bodyEl: host.querySelector('.rows') as HTMLElement,
    _rowPool: [],
    _sortState: opts._sortState || null,
    effectiveConfig: opts.effectiveConfig || {},
    findHeaderRow: function () {
      return this._headerRowEl;
    },
    _resizeController: {
      start: () => {
        /* empty */
      },
      isResizing: false,
    },
    dispatchEvent: () => {
      /* empty */
    },
    _dispatchHeaderClick: () => false as boolean,
    refreshVirtualWindow: () => {
      /* empty */
    },
  };
  return grid;
}

describe('renderHeader', () => {
  it('creates header cells for each column', () => {
    const g = makeGrid();
    renderHeader(g);
    const cells = g._headerRowEl.querySelectorAll('.cell');
    expect(cells.length).toBe(2);
  });

  it('does not rebuild the header during a resize drag', () => {
    const g = makeGrid();
    renderHeader(g);
    const originalCell = g._headerRowEl.querySelector('.cell');
    g._resizeController.isResizing = true;

    renderHeader(g);

    expect(g._headerRowEl.querySelector('.cell')).toBe(originalCell);
  });

  it('restores focus to the same header field after rebuilding', () => {
    const g = makeGrid();
    document.body.appendChild(g._headerRowEl.parentElement);
    renderHeader(g);
    const nameCell = g._headerRowEl.querySelector('[data-field="name"]') as HTMLElement;
    nameCell.focus();
    expect(document.activeElement).toBe(nameCell);

    renderHeader(g);

    expect(document.activeElement).toBe(g._headerRowEl.querySelector('[data-field="name"]'));
    g._headerRowEl.parentElement.remove();
  });

  it('restores focus to an interactive child of a custom header', () => {
    const g = makeGrid({
      columns: [
        {
          field: 'name',
          sortable: false,
          headerRenderer: () => {
            const button = document.createElement('button');
            button.textContent = 'Open';
            return button;
          },
        },
      ],
    });
    document.body.appendChild(g._headerRowEl.parentElement);
    renderHeader(g);
    const button = g._headerRowEl.querySelector('button') as HTMLButtonElement;
    button.focus();
    expect(document.activeElement).toBe(button);

    renderHeader(g);

    expect(document.activeElement).toBe(g._headerRowEl.querySelector('button'));
    g._headerRowEl.parentElement.remove();
  });

  it('sets columnheader role on each cell', () => {
    const g = makeGrid();
    renderHeader(g);
    const cells = g._headerRowEl.querySelectorAll('.cell');
    cells.forEach((cell: Element) => {
      expect(cell.getAttribute('role')).toBe('columnheader');
    });
  });

  it('sets aria-colindex (1-based) on each cell', () => {
    const g = makeGrid();
    renderHeader(g);
    const cells = g._headerRowEl.querySelectorAll('.cell');
    expect(cells[0].getAttribute('aria-colindex')).toBe('1');
    expect(cells[1].getAttribute('aria-colindex')).toBe('2');
  });

  it('sets data-field attribute on each cell', () => {
    const g = makeGrid();
    renderHeader(g);
    const cells = g._headerRowEl.querySelectorAll('.cell');
    expect(cells[0].getAttribute('data-field')).toBe('id');
    expect(cells[1].getAttribute('data-field')).toBe('name');
  });

  it('sets data-col attribute on each cell', () => {
    const g = makeGrid();
    renderHeader(g);
    const cells = g._headerRowEl.querySelectorAll('.cell');
    expect(cells[0].getAttribute('data-col')).toBe('0');
    expect(cells[1].getAttribute('data-col')).toBe('1');
  });

  it('sets data-type attribute when column has a type', () => {
    const g = makeGrid({
      columns: [
        { field: 'id', type: 'number' },
        { field: 'name' }, // no type
        { field: 'active', type: 'boolean' },
      ],
    });
    renderHeader(g);
    const cells = g._headerRowEl.querySelectorAll('.cell');
    expect(cells[0].getAttribute('data-type')).toBe('number');
    expect(cells[1].getAttribute('data-type')).toBeNull();
    expect(cells[2].getAttribute('data-type')).toBe('boolean');
  });

  it('displays column header text or field name', () => {
    const g = makeGrid({
      columns: [
        { field: 'id', header: 'ID' },
        { field: 'name' }, // no header, should use field
      ],
    });
    renderHeader(g);
    const cells = g._headerRowEl.querySelectorAll('.cell');
    expect(cells[0].textContent).toContain('ID');
    expect(cells[1].textContent).toContain('name');
  });

  it('renders custom header template when provided', () => {
    const tpl = document.createElement('div');
    tpl.innerHTML = '<strong>Custom</strong>';
    const g = makeGrid({
      columns: [{ field: 'id', __headerTemplate: tpl }],
    });
    renderHeader(g);
    const cell = g._headerRowEl.querySelector('.cell');
    expect(cell.querySelector('strong')).toBeTruthy();
    expect(cell.textContent).toContain('Custom');
  });

  describe('sortable columns', () => {
    it('adds sortable class to sortable columns', () => {
      const g = makeGrid({ columns: [{ field: 'id', sortable: true }] });
      renderHeader(g);
      const cell = g._headerRowEl.querySelector('.cell');
      expect(cell.classList.contains('sortable')).toBe(true);
    });

    it('makes sortable cells keyboard focusable', () => {
      const g = makeGrid({ columns: [{ field: 'id', sortable: true }] });
      renderHeader(g);
      const cell = g._headerRowEl.querySelector('.cell');
      expect(cell.tabIndex).toBe(0);
    });

    it('adds sort indicator span', () => {
      const g = makeGrid({ columns: [{ field: 'id', sortable: true }] });
      renderHeader(g);
      const indicator = g._headerRowEl.querySelector('[part="sort-indicator"]');
      expect(indicator).toBeTruthy();
    });

    it('hides the sort indicator from assistive tech', () => {
      // The glyph is decorative — `aria-sort` on the cell carries the state.
      // Left exposed, its CSS `::before` content is folded into the header's
      // name-from-content and announced as "Name ⇅".
      const g = makeGrid({ columns: [{ field: 'id', sortable: true }] });
      renderHeader(g);
      const indicator = g._headerRowEl.querySelector('[part="sort-indicator"]');
      expect(indicator.getAttribute('aria-hidden')).toBe('true');
    });

    it('shows neutral indicator when not sorted', () => {
      const g = makeGrid({ columns: [{ field: 'id', sortable: true }] });
      renderHeader(g);
      const indicator = g._headerRowEl.querySelector('[part="sort-indicator"]');
      expect(indicator.dataset.icon).toBe('sort-none');
    });

    it('shows ascending indicator when sorted asc', () => {
      const g = makeGrid({
        columns: [{ field: 'id', sortable: true }],
        _sortState: { field: 'id', direction: 1 },
      });
      renderHeader(g);
      const indicator = g._headerRowEl.querySelector('[part="sort-indicator"]');
      expect(indicator.dataset.icon).toBe('sort-asc');
    });

    it('shows descending indicator when sorted desc', () => {
      const g = makeGrid({
        columns: [{ field: 'id', sortable: true }],
        _sortState: { field: 'id', direction: -1 },
      });
      renderHeader(g);
      const indicator = g._headerRowEl.querySelector('[part="sort-indicator"]');
      expect(indicator.dataset.icon).toBe('sort-desc');
    });

    it('sets aria-sort=none when not sorted', () => {
      const g = makeGrid({ columns: [{ field: 'id', sortable: true }] });
      renderHeader(g);
      const cell = g._headerRowEl.querySelector('.cell');
      expect(cell.getAttribute('aria-sort')).toBe('none');
    });

    it('sets aria-sort=ascending when sorted asc', () => {
      const g = makeGrid({
        columns: [{ field: 'id', sortable: true }],
        _sortState: { field: 'id', direction: 1 },
      });
      renderHeader(g);
      const cell = g._headerRowEl.querySelector('.cell');
      expect(cell.getAttribute('aria-sort')).toBe('ascending');
    });

    it('sets aria-sort=descending when sorted desc', () => {
      const g = makeGrid({
        columns: [{ field: 'id', sortable: true }],
        _sortState: { field: 'id', direction: -1 },
      });
      renderHeader(g);
      const cell = g._headerRowEl.querySelector('.cell');
      expect(cell.getAttribute('aria-sort')).toBe('descending');
    });

    it('coarse-pointer sort-indicator rule selects the rendered indicator (#921)', () => {
      // happy-dom cannot resolve nested CSS under a media query, so flatten the
      // source rule's selector by hand and match it against the real DOM shape.
      const css = readFileSync(
        resolve(dirname(fileURLToPath(import.meta.url)), '../styles/header.css'),
        'utf8',
      ).replace(/\/\*[\s\S]*?\*\//g, '');
      const stack: string[] = [];
      let prelude = '';
      let coarseSelector = '';
      for (const ch of css) {
        if (ch === '{') {
          stack.push(prelude.trim());
          prelude = '';
          const selectors = stack.filter((p) => !p.startsWith('@'));
          if (stack.includes('@media (pointer: coarse)') && selectors.at(-1)?.includes('sort-indicator')) {
            coarseSelector = selectors.reduce((parent, child) =>
              child.includes('&') ? child.replaceAll('&', parent) : `${parent} ${child}`,
            );
          }
        } else if (ch === '}') {
          stack.pop();
          prelude = '';
        } else if (ch === ';') {
          prelude = '';
        } else {
          prelude += ch;
        }
      }
      expect(coarseSelector).not.toBe('');

      const host = document.createElement('tbw-grid');
      const g = makeGrid({ columns: [{ field: 'id', sortable: true }] });
      const root = document.createElement('div');
      root.className = 'tbw-grid-root';
      root.appendChild(g._headerRowEl);
      host.appendChild(root);
      renderHeader(g);
      const indicator = g._headerRowEl.querySelector('[part~="sort-indicator"]');
      expect(indicator.matches(coarseSelector)).toBe(true);
    });
  });

  describe('grid-wide sortable config', () => {
    it('respects grid-level sortable: false - disables all column sorting', () => {
      const g = makeGrid({
        columns: [{ field: 'id', sortable: true }],
        effectiveConfig: { sortable: false },
      });
      renderHeader(g);
      const cell = g._headerRowEl.querySelector('.cell');
      // Column should NOT have sortable class when grid-wide sortable is false
      expect(cell.classList.contains('sortable')).toBe(false);
    });

    it('respects grid-level sortable: false - no sort indicator', () => {
      const g = makeGrid({
        columns: [{ field: 'id', sortable: true }],
        effectiveConfig: { sortable: false },
      });
      renderHeader(g);
      const indicator = g._headerRowEl.querySelector('[part="sort-indicator"]');
      expect(indicator).toBeFalsy();
    });

    it('respects grid-level sortable: false - no aria-sort attribute', () => {
      const g = makeGrid({
        columns: [{ field: 'id', sortable: true }],
        effectiveConfig: { sortable: false },
      });
      renderHeader(g);
      const cell = g._headerRowEl.querySelector('.cell');
      expect(cell.getAttribute('aria-sort')).toBe(null);
    });

    it('respects grid-level sortable: false - cell is not focusable for sorting', () => {
      const g = makeGrid({
        columns: [{ field: 'id', sortable: true }],
        effectiveConfig: { sortable: false },
      });
      renderHeader(g);
      const cell = g._headerRowEl.querySelector('.cell');
      // Non-sortable cells should not have tabIndex set for sorting
      expect(cell.tabIndex).toBe(-1);
    });

    it('allows sorting when grid-level sortable: true', () => {
      const g = makeGrid({
        columns: [{ field: 'id', sortable: true }],
        effectiveConfig: { sortable: true },
      });
      renderHeader(g);
      const cell = g._headerRowEl.querySelector('.cell');
      expect(cell.classList.contains('sortable')).toBe(true);
    });

    it('allows sorting when grid-level sortable is undefined (defaults to true)', () => {
      const g = makeGrid({
        columns: [{ field: 'id', sortable: true }],
        effectiveConfig: {},
      });
      renderHeader(g);
      const cell = g._headerRowEl.querySelector('.cell');
      expect(cell.classList.contains('sortable')).toBe(true);
    });

    it('column without sortable: true is still not sortable even with grid-level sortable: true', () => {
      const g = makeGrid({
        columns: [{ field: 'id', sortable: false }],
        effectiveConfig: { sortable: true },
      });
      renderHeader(g);
      const cell = g._headerRowEl.querySelector('.cell');
      expect(cell.classList.contains('sortable')).toBe(false);
    });
  });

  describe('resizable columns', () => {
    it('adds resize handle to resizable columns', () => {
      const g = makeGrid({ columns: [{ field: 'name', resizable: true }] });
      renderHeader(g);
      const handle = g._headerRowEl.querySelector('.resize-handle');
      expect(handle).toBeTruthy();
    });

    it('does not retarget a stale handle when its same-field column is hidden', () => {
      const original = { field: 'shared', resizable: true, hidden: false };
      const duplicate = { field: 'shared', resizable: true };
      const g = makeGrid({ columns: [original, duplicate] });
      const start = vi.fn();
      const resetColumn = vi.fn();
      g._resizeController.start = start;
      g._resizeController.resetColumn = resetColumn;
      renderHeader(g);
      const handle = g._headerRowEl.querySelector('.resize-handle')!;

      original.hidden = true;
      handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }));
      handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));

      expect(start).not.toHaveBeenCalled();
      expect(resetColumn).not.toHaveBeenCalled();
    });

    it('uses field fallback for a stale handle after its column object is replaced', () => {
      const original = { field: 'shared', resizable: true };
      const replacement = { field: 'shared', resizable: true };
      const g = makeGrid({ columns: [original] });
      const start = vi.fn();
      const resetColumn = vi.fn();
      g._resizeController.start = start;
      g._resizeController.resetColumn = resetColumn;
      renderHeader(g);
      const handle = g._headerRowEl.querySelector('.resize-handle')!;

      g._columns[0] = replacement;
      handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }));
      handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));

      expect(start).toHaveBeenCalledWith(expect.any(PointerEvent), 0, expect.any(HTMLElement), handle);
      expect(resetColumn).toHaveBeenCalledWith(0);
    });

    // The handle is an interactive control, not decoration: tapping it opens the
    // click-only width popover (WCAG 2.2 SC 2.5.7), so it must carry a name and
    // a role. `tabindex="-1"` keeps it out of the tab order.
    it('resize handle is exposed as a named button outside the tab order', () => {
      const g = makeGrid({ columns: [{ field: 'name', header: 'Name', resizable: true }] });
      renderHeader(g);
      const handle = g._headerRowEl.querySelector('.resize-handle');
      expect(handle.hasAttribute('aria-hidden')).toBe(false);
      expect(handle.getAttribute('role')).toBe('button');
      expect(handle.getAttribute('tabindex')).toBe('-1');
      expect(handle.getAttribute('aria-label')).toBe('Width of column Name');
    });

    // …but a named descendant is exactly what name-from-content picks up, so the
    // cell has to declare its own name or every column announces as
    // "Name ⇅ Width of column Name".
    it('resize handle label does not leak into the column header name', () => {
      const g = makeGrid({ columns: [{ field: 'name', header: 'Name', resizable: true, sortable: true }] });
      renderHeader(g);
      const cell = g._headerRowEl.querySelector('.cell');
      expect(cell.getAttribute('aria-label')).toBe('Name');
    });

    it('falls back to the field when no header text is configured', () => {
      const g = makeGrid({ columns: [{ field: 'name', resizable: true }] });
      renderHeader(g);
      const cell = g._headerRowEl.querySelector('.cell');
      expect(cell.getAttribute('aria-label')).toBe('name');
    });

    it('leaves naming to the consumer when a headerRenderer is supplied', () => {
      const g = makeGrid({
        columns: [{ field: 'name', header: 'Name', resizable: true, headerRenderer: () => 'Custom' }],
      });
      renderHeader(g);
      const cell = g._headerRowEl.querySelector('.cell');
      expect(cell.hasAttribute('aria-label')).toBe(false);
    });

    it('adds resizable class on resizable cells for positioning context', () => {
      const g = makeGrid({ columns: [{ field: 'name', resizable: true }] });
      renderHeader(g);
      const cell = g._headerRowEl.querySelector('.cell') as HTMLElement;
      expect(cell.classList.contains('resizable')).toBe(true);
    });

    it('adds resizable class on all resizable cells (plugin overrides for pinned)', () => {
      // Core always adds resizable class for resize handle positioning
      // PinnedColumnsPlugin will override to position: sticky when it applies offsets
      const g = makeGrid({ columns: [{ field: 'name', resizable: true, pinned: 'left' }] });
      renderHeader(g);
      const cell = g._headerRowEl.querySelector('.cell') as HTMLElement;
      expect(cell.classList.contains('resizable')).toBe(true);
    });

    it('respects grid-level resizable: false - disables all column resizing', () => {
      const g = makeGrid({
        columns: [{ field: 'name', resizable: true }],
        effectiveConfig: { resizable: false },
      });
      renderHeader(g);
      const handle = g._headerRowEl.querySelector('.resize-handle');
      expect(handle).toBeFalsy();
    });

    it('respects grid-level resizable: false - no resizable class', () => {
      const g = makeGrid({
        columns: [{ field: 'name', resizable: true }],
        effectiveConfig: { resizable: false },
      });
      renderHeader(g);
      const cell = g._headerRowEl.querySelector('.cell') as HTMLElement;
      expect(cell.classList.contains('resizable')).toBe(false);
    });

    it('allows resizing when grid-level resizable: true', () => {
      const g = makeGrid({
        columns: [{ field: 'name', resizable: true }],
        effectiveConfig: { resizable: true },
      });
      renderHeader(g);
      const handle = g._headerRowEl.querySelector('.resize-handle');
      expect(handle).toBeTruthy();
    });

    it('allows resizing when grid-level resizable is undefined (defaults to true)', () => {
      const g = makeGrid({
        columns: [{ field: 'name' }], // resizable defaults to true
        effectiveConfig: {},
      });
      renderHeader(g);
      const handle = g._headerRowEl.querySelector('.resize-handle');
      expect(handle).toBeTruthy();
    });

    it('column with resizable: false is still not resizable even with grid-level resizable: true', () => {
      const g = makeGrid({
        columns: [{ field: 'name', resizable: false }],
        effectiveConfig: { resizable: true },
      });
      renderHeader(g);
      const handle = g._headerRowEl.querySelector('.resize-handle');
      expect(handle).toBeFalsy();
    });
  });

  // Note: sticky class application is handled by PinnedColumnsPlugin, tested in pinned-columns.spec.ts

  describe('headerLabelRenderer', () => {
    it('uses headerLabelRenderer output for label content', () => {
      const g = makeGrid({
        columns: [
          {
            field: 'id',
            headerLabelRenderer: (ctx: any) => {
              const span = document.createElement('span');
              span.className = 'custom-label';
              span.textContent = `Custom: ${ctx.value}`;
              return span;
            },
          },
        ],
      });
      renderHeader(g);
      const cell = g._headerRowEl.querySelector('.cell');
      const customLabel = cell.querySelector('.custom-label');
      expect(customLabel).toBeTruthy();
      expect(customLabel.textContent).toBe('Custom: id');
    });

    it('adds sort indicator automatically when sortable', () => {
      const g = makeGrid({
        columns: [
          {
            field: 'id',
            sortable: true,
            headerLabelRenderer: () => 'Custom Label',
          },
        ],
      });
      renderHeader(g);
      const indicator = g._headerRowEl.querySelector('[part="sort-indicator"]');
      expect(indicator).toBeTruthy();
    });

    it('adds resize handle automatically when resizable', () => {
      const g = makeGrid({
        columns: [
          {
            field: 'id',
            resizable: true,
            headerLabelRenderer: () => 'Custom Label',
          },
        ],
      });
      renderHeader(g);
      const handle = g._headerRowEl.querySelector('.resize-handle');
      expect(handle).toBeTruthy();
    });

    it('receives correct context with column and value', () => {
      let receivedCtx: any = null;
      const g = makeGrid({
        columns: [
          {
            field: 'id',
            header: 'ID Column',
            headerLabelRenderer: (ctx: any) => {
              receivedCtx = ctx;
              return 'Test';
            },
          },
        ],
      });
      renderHeader(g);
      expect(receivedCtx).toBeTruthy();
      expect(receivedCtx.value).toBe('ID Column');
      expect(receivedCtx.column.field).toBe('id');
    });

    it('handles string return value with sanitization', () => {
      const g = makeGrid({
        columns: [
          {
            field: 'id',
            headerLabelRenderer: () => '<strong>Bold</strong>',
          },
        ],
      });
      renderHeader(g);
      const cell = g._headerRowEl.querySelector('.cell');
      // Sanitized content should be present
      expect(cell.textContent).toContain('Bold');
    });

    it('handles null return value by using default header', () => {
      const g = makeGrid({
        columns: [
          {
            field: 'id',
            header: 'ID',
            headerLabelRenderer: () => null,
          },
        ],
      });
      renderHeader(g);
      const cell = g._headerRowEl.querySelector('.cell');
      expect(cell.textContent).toContain('ID');
    });
  });

  describe('headerRenderer (full control)', () => {
    it('uses headerRenderer output for entire cell content', () => {
      const g = makeGrid({
        columns: [
          {
            field: 'id',
            headerRenderer: (_ctx: any) => {
              const div = document.createElement('div');
              div.className = 'fully-custom';
              div.textContent = 'Full Control';
              return div;
            },
          },
        ],
      });
      renderHeader(g);
      const cell = g._headerRowEl.querySelector('.cell');
      const custom = cell.querySelector('.fully-custom');
      expect(custom).toBeTruthy();
      expect(custom.textContent).toBe('Full Control');
    });

    it('does not add sort indicator automatically', () => {
      const g = makeGrid({
        columns: [
          {
            field: 'id',
            sortable: true,
            headerRenderer: () => 'No auto icons',
          },
        ],
      });
      renderHeader(g);
      const indicator = g._headerRowEl.querySelector('[part="sort-indicator"]');
      expect(indicator).toBeFalsy();
    });

    it('provides renderSortIcon helper that creates sort indicator', () => {
      const g = makeGrid({
        columns: [
          {
            field: 'id',
            sortable: true,
            headerRenderer: (ctx: any) => {
              const container = document.createElement('div');
              container.textContent = 'Custom ';
              const icon = ctx.renderSortIcon();
              if (icon) container.appendChild(icon);
              return container;
            },
          },
        ],
      });
      renderHeader(g);
      const indicator = g._headerRowEl.querySelector('[part="sort-indicator"]');
      expect(indicator).toBeTruthy();
    });

    it('automatically adds resize handle for resizable columns', () => {
      const g = makeGrid({
        columns: [
          {
            field: 'id',
            resizable: true,
            headerRenderer: () => {
              // User doesn't need to add resize handle - it's automatic
              return 'Custom Header';
            },
          },
        ],
      });
      renderHeader(g);
      const handle = g._headerRowEl.querySelector('.resize-handle');
      expect(handle).toBeTruthy();
    });

    it('still sets up sort handlers when sortable', () => {
      const g = makeGrid({
        columns: [
          {
            field: 'id',
            sortable: true,
            headerRenderer: () => 'Click me',
          },
        ],
      });
      renderHeader(g);
      const cell = g._headerRowEl.querySelector('.cell');
      expect(cell.classList.contains('sortable')).toBe(true);
      expect(cell.tabIndex).toBe(0);
    });

    it('receives context with sortState', () => {
      let receivedCtx: any = null;
      const g = makeGrid({
        columns: [
          {
            field: 'id',
            sortable: true,
            headerRenderer: (ctx: any) => {
              receivedCtx = ctx;
              return 'Test';
            },
          },
        ],
        _sortState: { field: 'id', direction: 1 },
      });
      renderHeader(g);
      expect(receivedCtx).toBeTruthy();
      expect(receivedCtx.sortState).toBe('asc');
    });

    it('receives context with cellEl reference', () => {
      let receivedCtx: any = null;
      const g = makeGrid({
        columns: [
          {
            field: 'id',
            headerRenderer: (ctx: any) => {
              receivedCtx = ctx;
              return 'Test';
            },
          },
        ],
      });
      renderHeader(g);
      expect(receivedCtx.cellEl).toBeTruthy();
      expect(receivedCtx.cellEl.classList.contains('cell')).toBe(true);
    });

    it('renderSortIcon returns null when column is not sortable', () => {
      let sortIcon: any = undefined;
      const g = makeGrid({
        columns: [
          {
            field: 'id',
            sortable: false,
            headerRenderer: (ctx: any) => {
              sortIcon = ctx.renderSortIcon();
              return 'Test';
            },
          },
        ],
      });
      renderHeader(g);
      expect(sortIcon).toBeNull();
    });

    it('takes precedence over headerLabelRenderer', () => {
      const g = makeGrid({
        columns: [
          {
            field: 'id',
            headerRenderer: () => {
              const span = document.createElement('span');
              span.className = 'full-renderer';
              return span;
            },
            headerLabelRenderer: () => {
              const span = document.createElement('span');
              span.className = 'label-renderer';
              return span;
            },
          },
        ],
      });
      renderHeader(g);
      const cell = g._headerRowEl.querySelector('.cell');
      expect(cell.querySelector('.full-renderer')).toBeTruthy();
      expect(cell.querySelector('.label-renderer')).toBeFalsy();
    });
  });

  describe('header row attributes', () => {
    it('sets role=row on header row', () => {
      const g = makeGrid();
      renderHeader(g);
      expect(g._headerRowEl.getAttribute('role')).toBe('row');
    });

    it('sets aria-rowindex=1 on header row', () => {
      const g = makeGrid();
      renderHeader(g);
      expect(g._headerRowEl.getAttribute('aria-rowindex')).toBe('1');
    });
  });
});
