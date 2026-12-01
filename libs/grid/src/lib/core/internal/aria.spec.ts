/**
 * ARIA Accessibility Helpers Tests
 *
 * @vitest-environment happy-dom
 */

import { beforeEach, describe, expect, it } from 'vitest';
import type { GridConfig } from '../types';
import {
  announce,
  announceDataLoaded,
  createAriaState,
  getA11yMessage,
  getEffectiveAriaLabel,
  updateAriaCounts,
  updateAriaLabels,
  type AriaState,
} from './aria';

describe('ARIA Helpers', () => {
  // #region createAriaState

  describe('createAriaState', () => {
    it('should create initial state with -1 counts', () => {
      const state = createAriaState();
      expect(state.rowCount).toBe(-1);
      expect(state.colCount).toBe(-1);
    });

    it('should create initial state with undefined labels', () => {
      const state = createAriaState();
      expect(state.ariaLabel).toBeUndefined();
      expect(state.ariaLabelledBy).toBeUndefined();
      expect(state.ariaDescribedBy).toBeUndefined();
      expect(state.ariaRoleDescription).toBeUndefined();
    });
  });

  // #endregion

  // #region updateAriaCounts

  describe('updateAriaCounts', () => {
    let state: AriaState;
    let rowsBodyEl: HTMLElement;
    let bodyEl: HTMLElement;

    beforeEach(() => {
      state = createAriaState();
      rowsBodyEl = document.createElement('div');
      bodyEl = document.createElement('div');
    });

    it('should update aria-rowcount and aria-colcount', () => {
      const updated = updateAriaCounts(state, rowsBodyEl, bodyEl, 100, 5, 0);

      expect(updated).toBe(true);
      expect(rowsBodyEl.getAttribute('aria-rowcount')).toBe('100');
      expect(rowsBodyEl.getAttribute('aria-colcount')).toBe('5');
    });

    it('should cache values and skip redundant updates', () => {
      updateAriaCounts(state, rowsBodyEl, bodyEl, 100, 5, 0);
      const updated = updateAriaCounts(state, rowsBodyEl, bodyEl, 100, 5, 0);

      expect(updated).toBe(false);
      expect(state.rowCount).toBe(100);
      expect(state.colCount).toBe(5);
    });

    it('should update when row count changes', () => {
      updateAriaCounts(state, rowsBodyEl, bodyEl, 100, 5, 0);
      const updated = updateAriaCounts(state, rowsBodyEl, bodyEl, 150, 5, 0);

      expect(updated).toBe(true);
      expect(rowsBodyEl.getAttribute('aria-rowcount')).toBe('150');
      expect(state.rowCount).toBe(150);
    });

    it('should update when column count changes', () => {
      updateAriaCounts(state, rowsBodyEl, bodyEl, 100, 5, 0);
      const updated = updateAriaCounts(state, rowsBodyEl, bodyEl, 100, 10, 0);

      expect(updated).toBe(true);
      expect(rowsBodyEl.getAttribute('aria-colcount')).toBe('10');
      expect(state.colCount).toBe(10);
    });

    it('should set role="rowgroup" when rows exist', () => {
      updateAriaCounts(state, rowsBodyEl, bodyEl, 10, 5, 0);

      expect(bodyEl.getAttribute('role')).toBe('rowgroup');
    });

    it('should remove role when row count becomes 0', () => {
      updateAriaCounts(state, rowsBodyEl, bodyEl, 10, 5, 0);
      updateAriaCounts(state, rowsBodyEl, bodyEl, 0, 5, 0);

      expect(bodyEl.getAttribute('role')).toBeNull();
    });

    it('should handle null rowsBodyEl', () => {
      const updated = updateAriaCounts(state, null, bodyEl, 100, 5, 0);

      expect(updated).toBe(true);
      expect(state.rowCount).toBe(100);
    });

    it('should handle null bodyEl', () => {
      const updated = updateAriaCounts(state, rowsBodyEl, null, 100, 5, 0);

      expect(updated).toBe(true);
      expect(rowsBodyEl.getAttribute('aria-rowcount')).toBe('100');
    });

    describe('header row offset (#586)', () => {
      it('should add header rows to aria-rowcount', () => {
        updateAriaCounts(state, rowsBodyEl, bodyEl, 3, 5, 1);

        expect(rowsBodyEl.getAttribute('aria-rowcount')).toBe('4');
        expect(state.rowCount).toBe(3);
        expect(state.headerRowCount).toBe(1);
      });

      it('should rewrite aria-rowcount when only the header row count changes', () => {
        updateAriaCounts(state, rowsBodyEl, bodyEl, 3, 5, 1);
        const updated = updateAriaCounts(state, rowsBodyEl, bodyEl, 3, 5, 2);

        expect(updated).toBe(true);
        expect(rowsBodyEl.getAttribute('aria-rowcount')).toBe('5');
      });

      it('should skip when data, column and header counts are unchanged', () => {
        updateAriaCounts(state, rowsBodyEl, bodyEl, 3, 5, 2);
        const updated = updateAriaCounts(state, rowsBodyEl, bodyEl, 3, 5, 2);

        expect(updated).toBe(false);
      });

      it('should base role="rowgroup" on the data row count, not the total', () => {
        updateAriaCounts(state, rowsBodyEl, bodyEl, 0, 5, 1);

        expect(rowsBodyEl.getAttribute('aria-rowcount')).toBe('1');
        expect(bodyEl.getAttribute('role')).toBeNull();
      });
    });
  });

  // #endregion

  // #region getEffectiveAriaLabel

  describe('getEffectiveAriaLabel', () => {
    it('should return explicit gridAriaLabel when set', () => {
      const config: GridConfig = { gridAriaLabel: 'Employees Table' };

      const label = getEffectiveAriaLabel(config);

      expect(label).toBe('Employees Table');
    });

    it('should return shell header title when no explicit label', () => {
      const config: GridConfig = { shell: { header: { title: 'Shell Title' } } };

      const label = getEffectiveAriaLabel(config);

      expect(label).toBe('Shell Title');
    });

    it('should return light DOM title (folded into shell config) when no config title', () => {
      // The shell plugin folds a light-DOM <tbw-grid-header title> into
      // config.shell.header.title via its processConfig hook, so by the time
      // aria reads the merged effective config the title is already present.
      const config: GridConfig = { shell: { header: { title: 'Light DOM Title' } } };

      const label = getEffectiveAriaLabel(config);

      expect(label).toBe('Light DOM Title');
    });

    it('should prioritize explicit label over shell title', () => {
      const config: GridConfig = {
        gridAriaLabel: 'Explicit Label',
        shell: { header: { title: 'Shell Title' } },
      };

      const label = getEffectiveAriaLabel(config);

      expect(label).toBe('Explicit Label');
    });

    it('should return undefined when no label source exists', () => {
      const config: GridConfig = {};

      const label = getEffectiveAriaLabel(config);

      expect(label).toBeUndefined();
    });
  });

  // #endregion

  // #region updateAriaLabels

  describe('updateAriaLabels', () => {
    let state: AriaState;
    let rowsBodyEl: HTMLElement;

    beforeEach(() => {
      state = createAriaState();
      rowsBodyEl = document.createElement('div');
    });

    it('should set aria-label from config', () => {
      const config: GridConfig = { gridAriaLabel: 'Employees' };

      const updated = updateAriaLabels(state, rowsBodyEl, config);

      expect(updated).toBe(true);
      expect(rowsBodyEl.getAttribute('aria-label')).toBe('Employees');
    });

    it('should set aria-describedby from config', () => {
      const config: GridConfig = { gridAriaDescribedBy: 'grid-description' };

      const updated = updateAriaLabels(state, rowsBodyEl, config);

      expect(updated).toBe(true);
      expect(rowsBodyEl.getAttribute('aria-describedby')).toBe('grid-description');
    });

    it('should cache and skip redundant label updates', () => {
      const config: GridConfig = { gridAriaLabel: 'Employees' };

      updateAriaLabels(state, rowsBodyEl, config);
      const updated = updateAriaLabels(state, rowsBodyEl, config);

      expect(updated).toBe(false);
      expect(state.ariaLabel).toBe('Employees');
    });

    it('should remove aria-label when label becomes undefined', () => {
      const configWithLabel: GridConfig = { gridAriaLabel: 'Employees' };
      const configWithoutLabel: GridConfig = {};

      updateAriaLabels(state, rowsBodyEl, configWithLabel);
      expect(rowsBodyEl.getAttribute('aria-label')).toBe('Employees');

      updateAriaLabels(state, rowsBodyEl, configWithoutLabel);
      expect(rowsBodyEl.getAttribute('aria-label')).toBeNull();
    });

    it('should remove aria-describedby when describedby becomes undefined', () => {
      const configWith: GridConfig = { gridAriaDescribedBy: 'description' };
      const configWithout: GridConfig = {};

      updateAriaLabels(state, rowsBodyEl, configWith);
      expect(rowsBodyEl.getAttribute('aria-describedby')).toBe('description');

      updateAriaLabels(state, rowsBodyEl, configWithout);
      expect(rowsBodyEl.getAttribute('aria-describedby')).toBeNull();
    });

    it('should return false when rowsBodyEl is null', () => {
      const config: GridConfig = { gridAriaLabel: 'Employees' };

      const updated = updateAriaLabels(state, null, config);

      expect(updated).toBe(false);
    });

    it('should handle both label and describedby changing', () => {
      const config: GridConfig = {
        gridAriaLabel: 'Employees',
        gridAriaDescribedBy: 'description',
      };

      const updated = updateAriaLabels(state, rowsBodyEl, config);

      expect(updated).toBe(true);
      expect(rowsBodyEl.getAttribute('aria-label')).toBe('Employees');
      expect(rowsBodyEl.getAttribute('aria-describedby')).toBe('description');
    });

    it('should set aria-labelledby from config', () => {
      const config: GridConfig = { gridAriaLabelledBy: 'grid-heading' };

      const updated = updateAriaLabels(state, rowsBodyEl, config);

      expect(updated).toBe(true);
      expect(rowsBodyEl.getAttribute('aria-labelledby')).toBe('grid-heading');
    });

    it('should suppress aria-label when aria-labelledby is set (precedence)', () => {
      const config: GridConfig = {
        gridAriaLabel: 'Employees',
        gridAriaLabelledBy: 'grid-heading',
      };

      updateAriaLabels(state, rowsBodyEl, config);

      expect(rowsBodyEl.getAttribute('aria-labelledby')).toBe('grid-heading');
      expect(rowsBodyEl.getAttribute('aria-label')).toBeNull();
    });

    it('should restore aria-label when aria-labelledby is later removed', () => {
      const withBoth: GridConfig = {
        gridAriaLabel: 'Employees',
        gridAriaLabelledBy: 'grid-heading',
      };
      const labelOnly: GridConfig = { gridAriaLabel: 'Employees' };

      updateAriaLabels(state, rowsBodyEl, withBoth);
      expect(rowsBodyEl.getAttribute('aria-label')).toBeNull();

      updateAriaLabels(state, rowsBodyEl, labelOnly);
      expect(rowsBodyEl.hasAttribute('aria-labelledby')).toBe(false);
      expect(rowsBodyEl.getAttribute('aria-label')).toBe('Employees');
    });

    it('should remove aria-labelledby when value becomes undefined', () => {
      const withLabelledBy: GridConfig = { gridAriaLabelledBy: 'grid-heading' };

      updateAriaLabels(state, rowsBodyEl, withLabelledBy);
      expect(rowsBodyEl.getAttribute('aria-labelledby')).toBe('grid-heading');

      updateAriaLabels(state, rowsBodyEl, {});
      expect(rowsBodyEl.hasAttribute('aria-labelledby')).toBe(false);
    });

    it('should cache and skip redundant aria-labelledby updates', () => {
      const config: GridConfig = { gridAriaLabelledBy: 'grid-heading' };

      updateAriaLabels(state, rowsBodyEl, config);
      const updated = updateAriaLabels(state, rowsBodyEl, config);

      expect(updated).toBe(false);
      expect(state.ariaLabelledBy).toBe('grid-heading');
    });

    it('should set aria-roledescription from config', () => {
      const config: GridConfig = { gridAriaRoleDescription: 'Employee table' };

      const updated = updateAriaLabels(state, rowsBodyEl, config);

      expect(updated).toBe(true);
      expect(rowsBodyEl.getAttribute('aria-roledescription')).toBe('Employee table');
    });

    it('should remove aria-roledescription when value becomes undefined', () => {
      const withRole: GridConfig = { gridAriaRoleDescription: 'Employee table' };

      updateAriaLabels(state, rowsBodyEl, withRole);
      expect(rowsBodyEl.getAttribute('aria-roledescription')).toBe('Employee table');

      updateAriaLabels(state, rowsBodyEl, {});
      expect(rowsBodyEl.hasAttribute('aria-roledescription')).toBe(false);
    });

    it('should cache and skip redundant aria-roledescription updates', () => {
      const config: GridConfig = { gridAriaRoleDescription: 'Employee table' };

      updateAriaLabels(state, rowsBodyEl, config);
      const updated = updateAriaLabels(state, rowsBodyEl, config);

      expect(updated).toBe(false);
      expect(state.ariaRoleDescription).toBe('Employee table');
    });

    it('should not set aria-roledescription when not configured', () => {
      const config: GridConfig = { gridAriaLabel: 'Employees' };

      updateAriaLabels(state, rowsBodyEl, config);

      expect(rowsBodyEl.hasAttribute('aria-roledescription')).toBe(false);
    });
  });

  // #endregion

  // #region announce

  describe('announce', () => {
    let gridEl: HTMLElement;
    let srOnly: HTMLElement;

    beforeEach(() => {
      gridEl = document.createElement('div');
      srOnly = document.createElement('div');
      srOnly.className = 'tbw-sr-only';
      srOnly.setAttribute('aria-live', 'polite');
      gridEl.appendChild(srOnly);
    });

    it('should set textContent on aria-live region after rAF', async () => {
      announce(gridEl, 'Sorted by name, ascending');

      // Before rAF, textContent is cleared
      expect(srOnly.textContent).toBe('');

      // After rAF, message is set
      await new Promise((r) => requestAnimationFrame(r));
      expect(srOnly.textContent).toBe('Sorted by name, ascending');
    });

    it('should do nothing when no .tbw-sr-only element exists', () => {
      const emptyGrid = document.createElement('div');
      // Should not throw
      announce(emptyGrid, 'Test message');
    });

    it('should skip a .tbw-sr-only label that precedes the live region (#745)', async () => {
      const label = document.createElement('span');
      label.className = 'tbw-sr-only';
      label.textContent = 'Select all rows';
      gridEl.prepend(label);

      announce(gridEl, 'Sorted by name, ascending');
      await new Promise((r) => requestAnimationFrame(r));

      expect(label.textContent).toBe('Select all rows');
      expect(srOnly.textContent).toBe('Sorted by name, ascending');
    });

    it("should skip a nested child grid's live region that precedes its own (#745)", async () => {
      const host = document.createElement('tbw-grid');
      const child = document.createElement('tbw-grid');
      const childRegion = document.createElement('div');
      childRegion.className = 'tbw-sr-only';
      childRegion.setAttribute('aria-live', 'polite');
      child.appendChild(childRegion);
      host.append(child, srOnly);

      announce(host, 'Parent message');
      await new Promise((r) => requestAnimationFrame(r));

      expect(childRegion.textContent).toBe('');
      expect(srOnly.textContent).toBe('Parent message');
    });

    it('should skip announcement when a11y.announcements is false', async () => {
      // Simulate effectiveConfig on grid element
      Object.defineProperty(gridEl, 'effectiveConfig', {
        value: { a11y: { announcements: false } },
        configurable: true,
      });

      announce(gridEl, 'Should not appear');
      await new Promise((r) => requestAnimationFrame(r));
      // textContent should remain empty since announce() returns early
      expect(srOnly.textContent).toBe('');
    });

    it('should announce when a11y.announcements is true', async () => {
      Object.defineProperty(gridEl, 'effectiveConfig', {
        value: { a11y: { announcements: true } },
        configurable: true,
      });

      announce(gridEl, 'Should appear');
      await new Promise((r) => requestAnimationFrame(r));
      expect(srOnly.textContent).toBe('Should appear');
    });

    it('should announce when a11y config is not set', async () => {
      Object.defineProperty(gridEl, 'effectiveConfig', {
        value: {},
        configurable: true,
      });

      announce(gridEl, 'Default behavior');
      await new Promise((r) => requestAnimationFrame(r));
      expect(srOnly.textContent).toBe('Default behavior');
    });
  });

  // #endregion

  // #region getA11yMessage

  describe('getA11yMessage', () => {
    let gridEl: HTMLElement;

    beforeEach(() => {
      gridEl = document.createElement('div');
    });

    it('should return default message when no config overrides', () => {
      const msg = getA11yMessage(gridEl, 'sortApplied', 'Name', 'ascending');
      expect(msg).toBe('Sorted by Name, ascending');
    });

    it('should return custom message when override provided', () => {
      Object.defineProperty(gridEl, 'effectiveConfig', {
        value: {
          a11y: {
            messages: {
              sortApplied: (col: string, dir: string) => `Trié par ${col}, ${dir}`,
            },
          },
        },
        configurable: true,
      });

      const msg = getA11yMessage(gridEl, 'sortApplied', 'Nom', 'ascendant');
      expect(msg).toBe('Trié par Nom, ascendant');
    });

    it('should fall back to default for non-overridden messages', () => {
      Object.defineProperty(gridEl, 'effectiveConfig', {
        value: {
          a11y: {
            messages: {
              sortApplied: (col: string) => `Custom sort: ${col}`,
            },
          },
        },
        configurable: true,
      });

      // sortCleared is not overridden — should use default
      const msg = getA11yMessage(gridEl, 'sortCleared');
      expect(msg).toBe('Sort cleared');
    });

    it('should handle all default message types', () => {
      expect(getA11yMessage(gridEl, 'sortApplied', 'Name', 'ascending')).toBe('Sorted by Name, ascending');
      expect(getA11yMessage(gridEl, 'sortCleared')).toBe('Sort cleared');
      expect(getA11yMessage(gridEl, 'filterApplied', 'Status')).toBe('Filter applied on Status');
      expect(getA11yMessage(gridEl, 'filterCleared', 'Status')).toBe('Filter cleared from Status');
      expect(getA11yMessage(gridEl, 'allFiltersCleared')).toBe('All filters cleared');
      expect(getA11yMessage(gridEl, 'groupExpanded', 'Engineering', 5)).toBe('Group Engineering expanded, 5 rows');
      expect(getA11yMessage(gridEl, 'groupCollapsed', 'Engineering')).toBe('Group Engineering collapsed');
      expect(getA11yMessage(gridEl, 'selectionChanged', 3)).toBe('3 rows selected');
      expect(getA11yMessage(gridEl, 'rangeSpanSelected', 'row', 1)).toBe('Row selected');
      expect(getA11yMessage(gridEl, 'rangeSpanSelected', 'column', 2)).toBe('2 columns selected');
      expect(getA11yMessage(gridEl, 'editingStarted', 0)).toBe('Editing row 1');
      expect(getA11yMessage(gridEl, 'editingCommitted', 0)).toBe('Row 1 saved');
      expect(getA11yMessage(gridEl, 'dataLoaded', 100)).toBe('100 rows loaded');
    });
  });

  // #endregion

  // #region announceDataLoaded

  describe('announceDataLoaded', () => {
    let gridEl: HTMLElement;
    let srOnly: HTMLElement;
    let state: AriaState;

    beforeEach(() => {
      gridEl = document.createElement('div');
      srOnly = document.createElement('div');
      srOnly.className = 'tbw-sr-only';
      srOnly.setAttribute('aria-live', 'polite');
      gridEl.appendChild(srOnly);
      state = createAriaState();
    });

    it('should announce when source row count changes', async () => {
      announceDataLoaded(gridEl, state, 42);
      await new Promise((r) => requestAnimationFrame(r));
      expect(srOnly.textContent).toBe('42 rows loaded');
      expect(state.lastAnnouncedSourceCount).toBe(42);
    });

    it('should not announce when source row count is unchanged', async () => {
      announceDataLoaded(gridEl, state, 42);
      await new Promise((r) => requestAnimationFrame(r));
      srOnly.textContent = ''; // reset between calls

      announceDataLoaded(gridEl, state, 42);
      await new Promise((r) => requestAnimationFrame(r));
      expect(srOnly.textContent).toBe('');
    });

    it('should announce again when source row count changes back', async () => {
      announceDataLoaded(gridEl, state, 10);
      await new Promise((r) => requestAnimationFrame(r));

      announceDataLoaded(gridEl, state, 20);
      await new Promise((r) => requestAnimationFrame(r));
      expect(srOnly.textContent).toBe('20 rows loaded');
    });

    it('should suppress the initial empty-grid mount (count 0 from -1)', async () => {
      announceDataLoaded(gridEl, state, 0);
      await new Promise((r) => requestAnimationFrame(r));
      expect(srOnly.textContent).toBe('');
      // But state IS updated, so a later 0 is still treated as no-change
      expect(state.lastAnnouncedSourceCount).toBe(0);
    });

    it('should announce when data is cleared to empty after a real load', async () => {
      // First load — non-empty result set
      announceDataLoaded(gridEl, state, 42);
      await new Promise((r) => requestAnimationFrame(r));
      srOnly.textContent = '';

      // Reload with empty result — should still announce, not stay silent
      announceDataLoaded(gridEl, state, 0);
      await new Promise((r) => requestAnimationFrame(r));
      expect(srOnly.textContent).toBe('0 rows loaded');
    });

    it('should respect a11y.announcements=false', async () => {
      Object.defineProperty(gridEl, 'effectiveConfig', {
        value: { a11y: { announcements: false } },
        configurable: true,
      });
      announceDataLoaded(gridEl, state, 99);
      await new Promise((r) => requestAnimationFrame(r));
      expect(srOnly.textContent).toBe('');
    });
  });

  // #endregion
});
