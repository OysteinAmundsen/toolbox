/**
 * Print Plugin (Class-based)
 *
 * Provides print layout functionality for tbw-grid.
 * Temporarily disables virtualization to render all rows and uses
 * @media print CSS for print-optimized styling.
 */

import { PRINT_FAILED, PRINT_IN_PROGRESS, PRINT_NO_GRID, errorDiagnostic } from '../../core/internal/diagnostics';
import { BaseGridPlugin, type GridElement } from '../../core/plugin/base-plugin';
import type { ToolbarContentDefinition } from '../shell/types';
import { printGridIsolated } from './print-isolated';
import styles from './print.css?inline';
import type { PrintCompleteDetail, PrintConfig, PrintParams, PrintStartDetail } from './types';

/**
 * Extended grid interface for PrintPlugin internal access.
 * Includes registerToolbarContent which is available on the grid class
 * but not exposed in the standard plugin API.
 */
interface PrintGridRef extends GridElement {
  registerToolbarContent?(content: ToolbarContentDefinition): void;
  unregisterToolbarContent?(contentId: string): void;
}

/** Default configuration */
const DEFAULT_CONFIG: Required<PrintConfig> = {
  button: false,
  orientation: 'landscape',
  warnThreshold: 500,
  maxRows: 0,
  includeTitle: true,
  includeTimestamp: true,
  title: '',
  isolate: false,
};

/**
 * Print Plugin for tbw-grid
 *
 * Enables printing the full grid content by temporarily disabling virtualization
 * and applying print-optimized styles. Handles large datasets gracefully with
 * configurable row limits.
 *
 * ## Installation
 *
 * ```ts
 * import { PrintPlugin } from '@toolbox-web/grid/plugins/print';
 * ```
 *
 * ## Events
 *
 * | Event | Detail | Description |
 * |-------|--------|-------------|
 * | `print-start` | {@link PrintStartDetail} | Fired when print begins |
 * | `print-complete` | {@link PrintCompleteDetail} | Fired when print completes |
 *
 * @example Basic Print
 * ```ts
 * import { queryGrid } from '@toolbox-web/grid';
 * import { PrintPlugin } from '@toolbox-web/grid/plugins/print';
 *
 * const grid = queryGrid('tbw-grid');
 * grid.gridConfig = {
 *   plugins: [new PrintPlugin()],
 * };
 *
 * // Trigger print
 * const printPlugin = grid.getPluginByName('print');
 * await printPlugin.print();
 * ```
 *
 * @example With Toolbar Button
 * ```ts
 * grid.gridConfig = {
 *   plugins: [new PrintPlugin({ button: true, orientation: 'landscape' })],
 * };
 * ```
 *
 * @see {@link PrintConfig} for all configuration options
 * @since 1.4.0
 */
export class PrintPlugin extends BaseGridPlugin<PrintConfig> {
  /** @internal */
  readonly name = 'print';

  /** @internal */
  override readonly version = '1.0.0';

  /** CSS styles for print mode */
  override readonly styles = styles;

  /** Current print state */
  #printing = false;

  /** Saved column visibility state */
  #savedHiddenColumns: Map<string, boolean> | null = null;

  /** Saved virtualization state */
  #savedVirtualization: { bypassThreshold: number } | null = null;

  /** Print header element */
  #printHeader: HTMLElement | null = null;

  /** Print footer element */
  #printFooter: HTMLElement | null = null;

  /** Applied scale factor (legacy, used for cleanup) */
  #appliedScale: number | null = null;

  /**
   * Get the grid typed as PrintGridRef for internal access.
   */
  get #internalGrid(): PrintGridRef {
    return this.grid;
  }

  /**
   * Check if print is currently in progress
   */
  isPrinting(): boolean {
    return this.#printing;
  }

  /**
   * Trigger the browser print dialog
   *
   * This method:
   * 1. Validates row count against maxRows limit
   * 2. Disables virtualization to render all rows
   * 3. Applies print-specific CSS classes
   * 4. Opens the browser print dialog (or isolated window if `isolate: true`)
   * 5. Restores normal state after printing
   *
   * @param params - Optional parameters to override config for this print
   * @param params.isolate - If true, prints in an isolated window containing only the grid
   * @returns Promise that resolves when print dialog closes
   */
  async print(params?: PrintParams): Promise<void> {
    if (this.#printing) {
      this.warn(PRINT_IN_PROGRESS, 'Print already in progress');
      return;
    }

    const grid = this.gridElement;
    if (!grid) {
      this.warn(PRINT_NO_GRID, 'Grid not available');
      return;
    }

    const config = { ...DEFAULT_CONFIG, ...this.config, ...params };
    const rows = this.rows;
    const originalRowCount = rows.length;
    let rowCount = originalRowCount;
    let limitApplied = false;
    // Row counts are whole numbers; `maxRows` may not be
    const rowLimit = config.maxRows > 0 ? Math.trunc(config.maxRows) : Infinity;

    // Check if we should warn about large datasets
    if (config.warnThreshold > 0 && originalRowCount > config.warnThreshold) {
      const limitInfo =
        rowLimit < Infinity ? `\n\nNote: Output will be limited to ${rowLimit.toLocaleString()} rows.` : '';
      const proceed = confirm(
        `This grid has ${originalRowCount.toLocaleString()} rows. ` +
          `Printing large datasets may cause performance issues or browser slowdowns.${limitInfo}\n\n` +
          `Click OK to continue, or Cancel to abort.`,
      );
      if (!proceed) {
        return;
      }
    }

    // Apply hard row limit if configured
    if (originalRowCount > rowLimit) {
      rowCount = rowLimit;
      limitApplied = true;
    }

    this.#printing = true;

    // Track timing for duration reporting
    const startTime = performance.now();

    // Emit print-start event
    this.emit<PrintStartDetail>('print-start', {
      rowCount,
      limitApplied,
      originalRowCount,
    });

    try {
      // Save current virtualization state
      const internalGrid = this.#internalGrid;
      this.#savedVirtualization = {
        bypassThreshold: internalGrid._virtualization?.bypassThreshold ?? 24,
      };

      // Hide columns marked with printHidden
      this.#hidePrintColumns();

      // Add print header if configured
      if (config.includeTitle || config.includeTimestamp) {
        this.#addPrintHeader(config);
      }

      // Render every printed row in the DOM instead of just the visible window
      await this.#disableVirtualization(rowLimit);

      // Wait for next frame to ensure DOM is updated
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await new Promise((resolve) => requestAnimationFrame(resolve));

      // Add orientation class for @page rules
      grid.classList.add(`print-${config.orientation}`);

      // Wait for next frame to ensure DOM is updated
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await new Promise((resolve) => requestAnimationFrame(resolve));

      // Trigger browser print dialog (isolated or inline)
      if (config.isolate) {
        await this.#printInIsolatedWindow(config);
      } else {
        await this.#triggerPrint();
      }

      // Emit print-complete event
      this.emit<PrintCompleteDetail>('print-complete', {
        success: true,
        rowCount,
        duration: Math.round(performance.now() - startTime),
      });
    } catch (error) {
      errorDiagnostic(PRINT_FAILED, `Print failed: ${error}`, this.gridElement?.id, this.name);
      this.emit<PrintCompleteDetail>('print-complete', {
        success: false,
        rowCount: 0,
        duration: Math.round(performance.now() - startTime),
      });
    } finally {
      // Restore normal state
      this.#cleanup();
      this.#printing = false;
    }
  }

  /**
   * Add print header with title and timestamp
   */
  #addPrintHeader(config: Required<PrintConfig>): void {
    const grid = this.gridElement;
    if (!grid) return;

    // Create print header
    this.#printHeader = document.createElement('div');
    this.#printHeader.className = 'tbw-print-header';

    // Title
    if (config.includeTitle) {
      const title = config.title || this.grid.effectiveConfig?.shell?.header?.title || 'Grid Data';
      const titleEl = document.createElement('div');
      titleEl.className = 'tbw-print-header-title';
      titleEl.textContent = title;
      this.#printHeader.appendChild(titleEl);
    }

    // Timestamp
    if (config.includeTimestamp) {
      const timestampEl = document.createElement('div');
      timestampEl.className = 'tbw-print-header-timestamp';
      timestampEl.textContent = `Printed: ${new Date().toLocaleString()}`;
      this.#printHeader.appendChild(timestampEl);
    }

    // Insert at the beginning of the grid
    grid.insertBefore(this.#printHeader, grid.firstChild);

    // Create print footer
    this.#printFooter = document.createElement('div');
    this.#printFooter.className = 'tbw-print-footer';
    this.#printFooter.textContent = `Page generated from ${window.location.hostname}`;
    grid.appendChild(this.#printFooter);
  }

  /**
   * Disable virtualization to render all rows, up to the first `rowLimit`.
   * The limit caps the rendered window, never the rows: sort, filters, grouping, selection
   * and an open edit all keep working on the full view.
   */
  async #disableVirtualization(rowLimit: number): Promise<void> {
    const internalGrid = this.#internalGrid;
    if (!internalGrid._virtualization) return;

    // Infinity, not the current row count: rows may still arrive while the dialog is open
    internalGrid._virtualization.bypassThreshold = Infinity;
    internalGrid._virtualization.limitRows = (totalRows) => {
      const end = Math.min(totalRows, rowLimit);
      this.#keepDrafts(end);
      return end;
    };

    // Force a full refresh to re-render with virtualization disabled
    internalGrid.refreshVirtualWindow(true);

    // Wait for render to complete
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  /**
   * Blur the focused editor if one of `rows` holds it. Editors commit on blur, but not every browser
   * blurs an element that is removed, so its draft would be lost.
   */
  #commitFocusedEditor(rows: HTMLElement[]): void {
    // Read from the grid's own root: it reports an editor inside a shadow root as its host, which `contains` matches.
    let active = (this.gridElement.getRootNode() as Document | ShadowRoot).activeElement;
    if (!rows.some((row) => row.contains(active))) return;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    (active as HTMLElement).blur();
  }

  /**
   * Runs before each print render, so an open editor does not lose its draft when its row leaves the
   * first `end` rows, or when a sort brings it back in.
   *
   * Row mode: a row past `end` is parked — out of the pool, but still in the DOM and hidden in print, so
   * the draft and focus survive untouched. Grid mode has an editor in every row, so commit the focused
   * one if its row element is about to show another row.
   */
  #keepDrafts(end: number): void {
    const { _rowPool, _rows, _virtualization, _isGridEditMode } = this.#internalGrid;
    if (_isGridEditMode) {
      this.#commitFocusedEditor(_rowPool.filter((row, i) => i >= end || row.__rowDataRef !== _rows[i]));
      return;
    }

    const isEditing = (row: HTMLElement) => row.hasAttribute('data-has-editing');
    // Its edit was closed: it is a surplus row like any other, and another row may be edited now
    if (_virtualization.parkedRow && !isEditing(_virtualization.parkedRow)) this.#unparkEditRow();
    const parked = _virtualization.parkedRow;
    const row = parked ?? _rowPool.find(isEditing);
    if (!row) return;
    const index = _rows.indexOf(row.__rowDataRef);
    // -1: the row was removed, so let the render release it like any other surplus row
    if (parked && index < end) {
      this.#unparkEditRow();
    } else if (!parked && index >= end) {
      _rowPool.splice(_rowPool.indexOf(row), 1);
      row.setAttribute('data-print-hide', '');
      _virtualization.parkedRow = row;
    }
  }

  /**
   * Return the parked row to the end of the pool; the next render moves it to its own slot.
   * The pool must stay in DOM order, and moving the row itself would blur its editor, so the others move.
   */
  #unparkEditRow(): void {
    const { _rowPool, _virtualization } = this.#internalGrid;
    const row = _virtualization.parkedRow;
    if (!row) return;
    _virtualization.parkedRow = undefined;
    row.removeAttribute('data-print-hide');
    for (const other of _rowPool) row.before(other);
    _rowPool.push(row);
  }

  /**
   * Trigger the browser print dialog
   */
  async #triggerPrint(): Promise<void> {
    return new Promise((resolve) => {
      // Listen for afterprint event
      const onAfterPrint = () => {
        window.removeEventListener('afterprint', onAfterPrint);
        resolve();
      };
      window.addEventListener('afterprint', onAfterPrint);

      // Trigger print
      window.print();

      // Fallback timeout in case afterprint doesn't fire (some browsers)
      setTimeout(() => {
        // Guard against test environment teardown where window may be undefined
        if (typeof window !== 'undefined') {
          window.removeEventListener('afterprint', onAfterPrint);
        }
        resolve();
      }, 1000);
    });
  }

  /**
   * Print in isolation by hiding all other page content.
   * This excludes navigation, sidebars, etc. while keeping the grid in place.
   */
  async #printInIsolatedWindow(config: Required<PrintConfig>): Promise<void> {
    const grid = this.gridElement;
    if (!grid) return;

    await printGridIsolated(grid, {
      orientation: config.orientation,
    });
  }

  /**
   * Hide columns marked with printHidden: true OR utility: true.
   *
   * Utility (system) columns — selection checkbox, expander, drag handle, custom
   * action menus, etc. — are excluded from print by default. Set `printHidden: false`
   * explicitly on a utility column if you need it to appear in the printout.
   */
  #hidePrintColumns(): void {
    const columns = this.columns;
    if (!columns) return;

    // Save current hidden state and hide print columns
    this.#savedHiddenColumns = new Map();

    for (const col of columns) {
      if (!col.field) continue;
      // Default: hide if printHidden === true OR utility === true.
      // Allow explicit opt-in for utility columns via `printHidden: false`.
      const shouldHide = col.printHidden === true || (col.utility === true && col.printHidden !== false);
      if (!shouldHide) continue;
      // Save current visibility state (true = visible, false = hidden)
      this.#savedHiddenColumns.set(col.field, !col.hidden);
      // Hiding rebuilds the body, which drops every mounted editor
      if (!col.hidden) this.#commitFocusedEditor(this.#internalGrid._rowPool);
      // Hide the column for printing
      this.grid.setColumnVisible(col.field, false);
    }
  }

  /**
   * Restore columns that were hidden for printing
   */
  #restorePrintColumns(): void {
    if (!this.#savedHiddenColumns) return;

    for (const [field, wasVisible] of this.#savedHiddenColumns) {
      // Restore original visibility
      this.grid.setColumnVisible(field, wasVisible);
    }

    this.#savedHiddenColumns = null;
  }

  /**
   * Cleanup after printing
   */
  #cleanup(): void {
    const grid = this.gridElement;
    if (!grid) return;

    // Restore columns that were hidden for printing
    this.#restorePrintColumns();

    // Remove orientation classes (both original and possibly switched)
    grid.classList.remove('print-portrait', 'print-landscape');

    // Remove scaling transform if applied (legacy)
    if (this.#appliedScale !== null) {
      grid.style.transform = '';
      grid.style.transformOrigin = '';
      grid.style.width = '';
      this.#appliedScale = null;
    }

    // Remove print header/footer
    if (this.#printHeader) {
      this.#printHeader.remove();
      this.#printHeader = null;
    }
    if (this.#printFooter) {
      this.#printFooter.remove();
      this.#printFooter = null;
    }

    // Restore virtualization
    const internalGrid = this.#internalGrid;
    if (this.#savedVirtualization && internalGrid._virtualization) {
      internalGrid._virtualization.bypassThreshold = this.#savedVirtualization.bypassThreshold;
      internalGrid._virtualization.limitRows = undefined;
      this.#unparkEditRow();
      internalGrid.refreshVirtualWindow(true);
      this.#savedVirtualization = null;
    }
  }

  /**
   * Register toolbar button if configured
   * @internal
   */
  override afterRender(): void {
    // Register toolbar on first render when button is enabled
    if (this.config?.button && !this.#toolbarRegistered) {
      this.#registerToolbarButton();
      this.#toolbarRegistered = true;
    }
  }

  /** Track if toolbar button is registered */
  #toolbarRegistered = false;

  /**
   * Register print button in toolbar
   */
  #registerToolbarButton(): void {
    const grid = this.#internalGrid;

    // Register toolbar content
    grid.registerToolbarContent?.({
      id: 'print-button',
      order: 900, // High order to appear at the end
      render: (container: HTMLElement) => {
        const button = document.createElement('button');
        button.className = 'tbw-toolbar-btn tbw-print-btn';
        button.title = this.t('print.buttonTitle', 'Print grid');
        button.type = 'button';

        // Use print icon
        this.setIcon(button, 'print');

        button.addEventListener(
          'click',
          () => {
            this.print();
          },
          { signal: this.disconnectSignal },
        );

        container.appendChild(button);
      },
    });
  }
}
