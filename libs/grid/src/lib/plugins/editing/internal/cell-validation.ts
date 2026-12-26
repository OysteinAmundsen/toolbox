/**
 * Cell Validation Manager
 *
 * Manages invalid-cell state for the Editing Plugin.
 * Extracted from EditingPlugin to reduce the main plugin file size.
 *
 * The manager owns the `Map<rowId, Map<field, message>>` state and exposes
 * read/write methods. DOM synchronization is handled via an injected callback.
 *
 * @internal
 */

/**
 * Callback to project the invalid state onto the DOM: the cells of row `rowId`, or of every row when
 * omitted. Called once per change, however many cells it covers — each call visits a whole row.
 */
export type SyncInvalidRowsFn = (rowId?: string) => void;

/**
 * Manages validation state for grid cells.
 *
 * Tracks which cells are marked invalid and their validation messages.
 * The DOM side-effect (adding/removing `data-invalid` attribute) is delegated
 * to the `syncRows` callback provided at construction time.
 */
export class CellValidationManager {
  /** Invalid cell tracking: Map<rowId, Map<field, message>> */
  readonly #cells = new Map<string, Map<string, string>>();

  /** Row → the last ID it was seen with, and the entries stored under that ID at the time. */
  readonly #lastIds = new WeakMap<object, { id: string; entries: Map<string, string> | undefined }>();

  /** Callback to sync DOM attributes when validation state changes */
  readonly #syncRows: SyncInvalidRowsFn;

  constructor(syncRows: SyncInvalidRowsFn) {
    this.#syncRows = syncRows;
  }

  // #region Write Operations

  /**
   * Mark a cell as invalid with an optional validation message.
   *
   * @param rowId - The row ID (from getRowId)
   * @param field - The field name
   * @param message - Optional validation message (for tooltips or display)
   */
  setInvalid(rowId: string, field: string, message = ''): void {
    let rowInvalids = this.#cells.get(rowId);
    if (!rowInvalids) {
      rowInvalids = new Map();
      this.#cells.set(rowId, rowInvalids);
    }
    rowInvalids.set(field, message);
    this.#syncRows(rowId);
  }

  /**
   * Clear the invalid state for a specific cell.
   *
   * @param rowId - The row ID (from getRowId)
   * @param field - The field name
   */
  clearInvalid(rowId: string, field: string): void {
    const rowInvalids = this.#cells.get(rowId);
    if (rowInvalids) {
      rowInvalids.delete(field);
      if (rowInvalids.size === 0) {
        this.#cells.delete(rowId);
      }
    }
    this.#syncRows(rowId);
  }

  /**
   * Clear all invalid cells for a specific row.
   *
   * @param rowId - The row ID (from getRowId)
   */
  clearRowInvalid(rowId: string): void {
    const rowInvalids = this.#cells.get(rowId);
    if (!rowInvalids) return;
    rowInvalids.clear(); // `#lastIds` can keep the Map alive as long as the row
    this.#cells.delete(rowId);
    this.#syncRows(rowId);
  }

  /**
   * Clear all invalid cell states across all rows.
   */
  clearAllInvalid(): void {
    if (!this.hasAny) return;
    this.#cells.forEach((rowInvalids) => rowInvalids.clear());
    this.#cells.clear();
    this.#syncRows();
  }

  // #endregion

  // #region Row Identity

  /** Store the entries of row ID `from` under `to`, on top of any it has. */
  moveRow(from: string, to: string): void {
    const entries = this.#cells.get(from);
    if (!entries) return;
    this.#cells.delete(from);
    const target = this.#cells.get(to);
    if (target) entries.forEach((message, field) => target.set(field, message));
    else this.#cells.set(to, entries);
    this.#syncRows();
  }

  /** Remember the ID a row's entries are stored under, for when the row loses or changes its ID. */
  rememberId(row: object, id: string): void {
    this.#lastIds.set(row, { id, entries: this.#cells.get(id) });
  }

  /**
   * The remembered ID, as long as the entries it had are still stored. Once they were cleared, the ID
   * says nothing about this row any more: another row may use it and have entries of its own.
   */
  rememberedId(row: object): string | undefined {
    const last = this.#lastIds.get(row);
    return last?.entries && this.#cells.get(last.id) === last.entries ? last.id : undefined;
  }

  // #endregion

  // #region Read Operations

  /** Whether any cell is marked invalid. */
  get hasAny(): boolean {
    return this.#cells.size > 0;
  }

  /**
   * Check if a specific cell is marked as invalid.
   *
   * @param rowId - The row ID (from getRowId)
   * @param field - The field name
   * @returns True if the cell is marked as invalid
   */
  isCellInvalid(rowId: string, field: string): boolean {
    return this.#cells.get(rowId)?.has(field) ?? false;
  }

  /**
   * Get the validation message for an invalid cell.
   *
   * @param rowId - The row ID (from getRowId)
   * @param field - The field name
   * @returns The validation message, or undefined if cell is valid
   */
  getInvalidMessage(rowId: string, field: string): string | undefined {
    return this.#cells.get(rowId)?.get(field);
  }

  /**
   * Check if a row has any invalid cells.
   *
   * @param rowId - The row ID (from getRowId)
   * @returns True if the row has at least one invalid cell
   */
  hasInvalidCells(rowId: string): boolean {
    return this.#cells.has(rowId); // `clearInvalid` drops a row's map with its last field
  }

  /**
   * Get all invalid fields for a row.
   *
   * @param rowId - The row ID (from getRowId)
   * @returns Map of field names to validation messages
   */
  getInvalidFields(rowId: string): Map<string, string> {
    return new Map(this.#cells.get(rowId) ?? []);
  }

  // #endregion
}
