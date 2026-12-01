import { DestroyRef, Directive, effect, ElementRef, inject, input, OnDestroy, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, FormArray, FormGroup } from '@angular/forms';
import type { DataGridElement as GridElement } from '@toolbox-web/grid';
import { Subscription } from 'rxjs';
import { debounceTime, startWith } from 'rxjs/operators';

/**
 * Interface for EditingPlugin validation methods.
 * We use a minimal interface to avoid importing the full EditingPlugin class.
 */
interface EditingPluginValidation {
  setInvalid(rowId: string, field: string, message?: string): void;
  clearInvalid(rowId: string, field: string): void;
  clearRowInvalid(rowId: string): void;
}

/**
 * Interface for EditingPlugin config to check mode.
 */
interface EditingPluginConfig {
  config?: { mode?: 'row' | 'grid' };
}

/**
 * Context provided to the grid containing form-related information.
 * This can be accessed by other directives to get form controls.
 * @since 0.5.0
 */
export interface FormArrayContext {
  /** Get the row data at a specific index */
  getRow<T = unknown>(rowIndex: number): T | null;
  /** Update a field value at a specific row */
  updateField(rowIndex: number, field: string, value: unknown): void;
  /** Get the current form value (all rows) */
  getValue<T = unknown>(): T[];
  /**
   * Get the FormControl for a specific cell.
   * Only available when using FormArray with FormGroup rows.
   *
   * @param rowIndex - The row index
   * @param field - The field name
   * @returns The AbstractControl for the cell, or undefined if not available
   */
  getControl(rowIndex: number, field: string): AbstractControl | undefined;
  /**
   * Whether the grid is backed by a FormArray of FormGroups.
   * When true, `getControl()` will return cell-level controls.
   */
  hasFormGroups: boolean;
  /**
   * Get the FormGroup for a specific row.
   * Only available when using FormArray with FormGroup rows.
   *
   * @param rowIndex - The row index
   * @returns The FormGroup for the row, or undefined if not available
   */
  getRowFormGroup(rowIndex: number): FormGroup | undefined;
  /**
   * Check if a row is valid (all controls in the FormGroup are valid).
   * Returns true if not using FormArray or if the row doesn't exist.
   *
   * @param rowIndex - The row index
   * @returns true if the row is valid, false if any control is invalid
   */
  isRowValid(rowIndex: number): boolean;
  /**
   * Check if a row has been touched (any control in the FormGroup is touched).
   * Returns false if not using FormArray or if the row doesn't exist.
   *
   * @param rowIndex - The row index
   * @returns true if any control in the row is touched
   */
  isRowTouched(rowIndex: number): boolean;
  /**
   * Check if a row is dirty (any control in the FormGroup is dirty).
   * Returns false if not using FormArray or if the row doesn't exist.
   *
   * @param rowIndex - The row index
   * @returns true if any control in the row is dirty
   */
  isRowDirty(rowIndex: number): boolean;
  /**
   * Get validation errors for a specific row.
   * Aggregates errors from all controls in the FormGroup.
   *
   * @param rowIndex - The row index
   * @returns Object with field names as keys and their errors, or null if no errors
   */
  getRowErrors(rowIndex: number): Record<string, unknown> | null;
}

// Symbol for storing form context on the grid element
const FORM_ARRAY_CONTEXT = Symbol('formArrayContext');
interface FormArraySourceRows {
  rows: unknown[];
  rowControls: WeakMap<object, AbstractControl>;
  rowIds: WeakMap<object, string>;
  controlIndices: Map<AbstractControl, number>;
  idControls: Map<string, AbstractControl | null>;
}

// Keep row-to-control identity across snapshots; indices and ID matches are rebuilt per snapshot.
const formArraySourceRows = new WeakMap<HTMLElement, FormArraySourceRows>();

export function getFormArrayRowIndex(gridElement: HTMLElement, row: unknown): number {
  const sourceRows = formArraySourceRows.get(gridElement);
  if (!sourceRows) return -1;
  if (row !== null && typeof row === 'object') {
    const rowControl = sourceRows.rowControls.get(row);
    const controlIndex = rowControl ? sourceRows.controlIndices.get(rowControl) : undefined;
    if (controlIndex !== undefined) return controlIndex;

    const rowId = sourceRows.rowIds.get(row);
    const idControl = rowId ? sourceRows.idControls.get(rowId) : undefined;
    return idControl ? (sourceRows.controlIndices.get(idControl) ?? -1) : -1;
  }
  return sourceRows.rows.indexOf(row);
}

function setFormArraySourceRows(grid: GridElement, formArray: FormArray, rows: unknown[]): void {
  const previous = formArraySourceRows.get(grid);
  const rowControls = previous?.rowControls ?? new WeakMap<object, AbstractControl>();
  const rowIds = previous?.rowIds ?? new WeakMap<object, string>();
  const controlIndices = new Map<AbstractControl, number>();
  const idControls = new Map<string, AbstractControl | null>();

  for (let sourceIndex = 0; sourceIndex < formArray.length; sourceIndex++) {
    const rowControl = formArray.at(sourceIndex);
    controlIndices.set(rowControl, sourceIndex);
    const row = rows[sourceIndex];
    if (row === null || typeof row !== 'object') continue;

    rowControls.set(row, rowControl);
    const hasConfiguredRowId = grid.effectiveConfig?.getRowId !== undefined;
    const hasFallbackRowId = ('id' in row && row.id != null) || ('_id' in row && row._id != null);
    if (!hasConfiguredRowId && !hasFallbackRowId) continue;

    const rowId = grid.getRowId?.(row);
    if (!rowId) continue;

    rowIds.set(row, rowId);
    idControls.set(rowId, idControls.has(rowId) ? null : rowControl);
  }

  formArraySourceRows.set(grid, { rows, rowControls, rowIds, controlIndices, idControls });
}

export function getFormArrayControlForRow(
  gridElement: HTMLElement,
  row: unknown,
  field: string,
): AbstractControl | undefined {
  const rowIndex = getFormArrayRowIndex(gridElement, row);
  return rowIndex >= 0 ? getFormArrayContext(gridElement)?.getControl(rowIndex, field) : undefined;
}

/**
 * Gets the FormArrayContext from a grid element, if present.
 * @internal
 * @since 0.5.0
 */
export function getFormArrayContext(gridElement: HTMLElement): FormArrayContext | undefined {
  return (gridElement as unknown as Record<symbol, FormArrayContext>)[FORM_ARRAY_CONTEXT];
}

/**
 * Directive that binds a FormArray directly to the grid.
 *
 * This is the recommended way to integrate tbw-grid with Angular Reactive Forms.
 * Use a FormArray of FormGroups for row-level validation and cell-level control access.
 *
 * ## Usage
 *
 * ```typescript
 * import { Component, inject } from '@angular/core';
 * import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
 * import { Grid, GridFormArray } from '@toolbox-web/grid-angular/features/editing';
 *
 * @Component({
 *   imports: [Grid, GridFormArray, ReactiveFormsModule],
 *   template: \`
 *     <form [formGroup]="form">
 *       <tbw-grid [formArray]="form.controls.rows" [columns]="columns" />
 *     </form>
 *   \`
 * })
 * export class MyComponent {
 *   private fb = inject(FormBuilder);
 *
 *   form = this.fb.group({
 *     rows: this.fb.array([
 *       this.fb.group({ name: 'Alice', age: 30 }),
 *       this.fb.group({ name: 'Bob', age: 25 }),
 *     ])
 *   });
 *
 *   columns = [
 *     { field: 'name', header: 'Name', editable: true },
 *     { field: 'age', header: 'Age', editable: true }
 *   ];
 * }
 * ```
 *
 * ## How It Works
 *
 * - **FormArray → Grid**: The grid displays the FormArray's value as rows
 * - **Grid → FormArray**: When a cell is edited, the corresponding FormControl is updated
 * - FormArrayContext is available for accessing cell-level controls
 *
 * ## Features
 *
 * - Works naturally with FormArray inside a FormGroup
 * - Provides cell-level FormControl access for validation
 * - Supports row-level validation state aggregation
 * - Automatically syncs FormArray changes to the grid
 *
 * @example
 * ```html
 * <form [formGroup]="form">
 *   <tbw-grid [formArray]="form.controls.rows" [columns]="columns" />
 * </form>
 * ```
 *
 * @category Directive
 *
 * @since 0.5.0
 */
@Directive({
  selector: 'tbw-grid[formArray]',
})
export class GridFormArray implements OnInit, OnDestroy {
  private readonly destroyRef = inject(DestroyRef);
  private elementRef = inject(ElementRef<GridElement>);
  private cellCommitUnsub: (() => void) | null = null;
  private cellCancelUnsub: (() => void) | null = null;
  private rowCommitUnsub: (() => void) | null = null;
  private touchListener: ((e: Event) => void) | null = null;
  private valueChangesSubscription: Subscription | null = null;
  private statusChangesSubscriptions: Subscription[] = [];

  /**
   * The FormArray to bind to the grid.
   */
  readonly formArray = input.required<FormArray>();

  /**
   * Whether to automatically sync Angular validation state to grid's visual invalid styling.
   *
   * When enabled:
   * - After a cell commit, if the FormControl is invalid, the cell is marked with `setInvalid()`
   * - When a FormControl becomes valid, `clearInvalid()` is called
   * - On `row-commit`, if the row's FormGroup has invalid controls, the commit is prevented
   * - In grid mode: validation state is synced on initial render and updated reactively
   *
   * @default true
   */
  readonly syncValidation = input<boolean>(true);

  /**
   * Effect that sets up valueChanges subscription when FormArray changes.
   * This handles both initial binding and when the FormArray reference changes.
   */
  private syncFormArrayToGrid = effect(() => {
    const formArray = this.formArray();
    const grid = this.elementRef.nativeElement;
    if (!grid || !formArray) return;

    // Unsubscribe from previous FormArray if any
    this.valueChangesSubscription?.unsubscribe();

    // Subscribe to valueChanges to sync grid rows when FormArray content changes.
    // Use startWith to immediately sync the current value.
    // Note: We use getRawValue() to include disabled controls.
    //
    // In grid mode, editors bind directly to FormControls, so every keystroke
    // fires valueChanges. We skip the sync when an editor input is focused to
    // prevent destroying/recreating editors mid-edit (which orphans overlays
    // like mat-autocomplete/mat-select panels and causes focus loss).
    this.valueChangesSubscription = formArray.valueChanges
      .pipe(startWith(formArray.getRawValue()), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        const rows = formArray.getRawValue();
        setFormArraySourceRows(grid, formArray, rows);

        // Skip sync while an editor is actively focused in the grid.
        // The FormArray already has the latest values via its own controls;
        // re-setting grid.rows would create new object references and trigger
        // an unnecessary render cycle.
        if (this.#isEditorFocused(grid)) return;

        grid.rows = rows;
      });
  });

  ngOnInit(): void {
    const grid = this.elementRef.nativeElement;
    if (!grid) return;

    if (!formArraySourceRows.has(grid)) {
      const formArray = this.formArray();
      const rows = formArray.getRawValue();
      setFormArraySourceRows(grid, formArray, rows);
      grid.rows = rows;
    }

    // Store the form context on the grid element for other directives to access
    this.#storeFormContext(grid);

    // Intercept cell-commit events to update the FormArray
    this.cellCommitUnsub = grid.on(
      'cell-commit',
      (detail: {
        rowIndex: number;
        row?: unknown;
        field: string;
        value: unknown;
        oldValue: unknown;
        rowId: string;
      }) => {
        this.#handleCellCommit(detail);
      },
    );

    // Intercept cell-cancel events to revert FormControls (grid mode Escape)
    this.cellCancelUnsub = grid.on(
      'cell-cancel',
      (detail: { rowIndex: number; field: string; previousValue: unknown }) => {
        this.#handleCellCancel(detail);
      },
    );

    // Intercept row-commit events to prevent if FormGroup is invalid
    this.rowCommitUnsub = grid.on(
      'row-commit',
      (detail: { rowIndex: number; row?: unknown; rowId?: string; changed: boolean }, event: CustomEvent) => {
        if (!this.syncValidation()) return;
        this.#handleRowCommit(event, detail);
      },
    );

    // Mark FormArray as touched on first interaction
    this.touchListener = () => {
      this.formArray().markAsTouched();
      // Remove after first touch
      if (this.touchListener) {
        grid.removeEventListener('click', this.touchListener);
        this.touchListener = null;
      }
    };
    grid.addEventListener('click', this.touchListener);

    // If in grid mode with syncValidation, set up reactive validation
    // Wait for grid to be ready so we can detect the editing mode
    grid.ready?.().then(() => {
      if (this.syncValidation() && this.#isGridMode()) {
        this.#setupReactiveValidation();
        // Sync initial validation state for all existing controls
        this.#syncAllValidationState();
      }
    });
  }

  ngOnDestroy(): void {
    const grid = this.elementRef.nativeElement;
    if (!grid) return;

    this.cellCommitUnsub?.();
    this.cellCancelUnsub?.();
    this.rowCommitUnsub?.();
    if (this.touchListener) {
      grid.removeEventListener('click', this.touchListener);
    }
    if (this.valueChangesSubscription) {
      this.valueChangesSubscription.unsubscribe();
    }
    // Clean up status change subscriptions (grid mode)
    this.statusChangesSubscriptions.forEach((sub) => sub.unsubscribe());
    this.statusChangesSubscriptions = [];

    this.#clearFormContext(grid);
  }

  /**
   * Checks if the EditingPlugin is in 'grid' mode.
   */
  #isGridMode(): boolean {
    const grid = this.elementRef.nativeElement;
    if (!grid) return false;

    const editingPlugin = grid.getPluginByName?.('editing') as
      (EditingPluginValidation & EditingPluginConfig) | undefined;

    return editingPlugin?.config?.mode === 'grid';
  }

  /**
   * Checks if a focusable editor element inside the grid currently has focus.
   * Used to skip valueChanges → grid.rows sync while a user is actively editing,
   * preventing editor destruction (which orphans overlay panels like autocomplete/select).
   */
  #isEditorFocused(grid: GridElement): boolean {
    if (!this.#isGridMode()) return false;
    const active = document.activeElement;
    if (!active) return false;
    // Check if the focused element is inside the grid
    return grid.contains(active) && active.closest('.editing') != null;
  }

  /**
   * Sets up reactive validation syncing for grid mode.
   * Subscribes to statusChanges on all FormControls to update validation state in real-time.
   */
  #setupReactiveValidation(): void {
    const formArray = this.formArray();
    const grid = this.elementRef.nativeElement;
    if (!grid) return;

    // Clean up any existing subscriptions
    this.statusChangesSubscriptions.forEach((sub) => sub.unsubscribe());
    this.statusChangesSubscriptions = [];

    // Subscribe to each FormGroup's statusChanges
    for (let rowIndex = 0; rowIndex < formArray.length; rowIndex++) {
      const rowFormGroup = this.#getRowFormGroup(rowIndex);
      if (!rowFormGroup) continue;

      // Get the row ID for this row
      const rowId = this.#getRowId(grid, rowIndex);
      if (!rowId) continue;

      // Subscribe to status changes for each control in the FormGroup
      Object.keys(rowFormGroup.controls).forEach((field) => {
        const control = rowFormGroup.get(field);
        if (!control) return;

        const sub = control.statusChanges.pipe(debounceTime(50), takeUntilDestroyed(this.destroyRef)).subscribe(() => {
          this.#syncControlValidationToGrid(rowId, field, control);
        });

        this.statusChangesSubscriptions.push(sub);
      });
    }
  }

  /**
   * Syncs validation state for all controls in the FormArray.
   * Called once on init in grid mode to show pre-existing validation errors.
   */
  #syncAllValidationState(): void {
    const formArray = this.formArray();
    const grid = this.elementRef.nativeElement;
    if (!grid) return;

    for (let rowIndex = 0; rowIndex < formArray.length; rowIndex++) {
      const rowFormGroup = this.#getRowFormGroup(rowIndex);
      if (!rowFormGroup) continue;

      const rowId = this.#getRowId(grid, rowIndex);
      if (!rowId) continue;

      Object.keys(rowFormGroup.controls).forEach((field) => {
        const control = rowFormGroup.get(field);
        if (control) {
          this.#syncControlValidationToGrid(rowId, field, control);
        }
      });
    }
  }

  /** Gets the row ID for a FormArray source index using the grid's getRowId method. */
  #getRowId(grid: GridElement, rowIndex: number): string | undefined {
    try {
      const row = formArraySourceRows.get(grid)?.rows[rowIndex];
      if (!row) return undefined;
      return grid.getRowId?.(row);
    } catch {
      return undefined;
    }
  }

  /**
   * Checks if the FormArray contains FormGroups.
   */
  #isFormArrayOfFormGroups(): boolean {
    const formArray = this.formArray();
    if (formArray.length === 0) return false;
    return formArray.at(0) instanceof FormGroup;
  }

  /**
   * Gets the FormGroup at a specific row index.
   */
  #getRowFormGroup(rowIndex: number): FormGroup | undefined {
    const formArray = this.formArray();
    const rowControl = formArray.at(rowIndex);
    return rowControl instanceof FormGroup ? rowControl : undefined;
  }

  #getRowFormGroupForGridRow(rowIndex: number, row?: unknown): FormGroup | undefined {
    const grid = this.elementRef.nativeElement;
    if (!grid) return undefined;
    const targetRow = row !== undefined ? row : grid.rows?.[rowIndex];
    if (targetRow === undefined) return undefined;
    const formArrayIndex = getFormArrayRowIndex(grid, targetRow);
    return formArrayIndex >= 0 ? this.#getRowFormGroup(formArrayIndex) : undefined;
  }

  /**
   * Stores the FormArrayContext on the grid element.
   */
  #storeFormContext(grid: GridElement): void {
    const getRowFormGroup = (rowIndex: number) => this.#getRowFormGroup(rowIndex);
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;

    const context: FormArrayContext = {
      getRow: <T>(rowIndex: number): T | null => {
        const formArray = this.formArray();
        const rowControl = formArray.at(rowIndex);
        return rowControl ? (rowControl.value as T) : null;
      },
      updateField: (rowIndex: number, field: string, value: unknown) => {
        const rowFormGroup = getRowFormGroup(rowIndex);
        if (rowFormGroup) {
          const control = rowFormGroup.get(field);
          if (control) {
            control.setValue(value);
            control.markAsDirty();
          }
        }
      },
      getValue: <T>(): T[] => {
        return this.formArray().getRawValue() as T[];
      },
      get hasFormGroups() {
        return self.#isFormArrayOfFormGroups();
      },
      getControl: (rowIndex: number, field: string): AbstractControl | undefined => {
        const rowFormGroup = getRowFormGroup(rowIndex);
        if (!rowFormGroup) return undefined;
        return rowFormGroup.get(field) ?? undefined;
      },
      getRowFormGroup,
      isRowValid: (rowIndex: number): boolean => {
        const rowFormGroup = getRowFormGroup(rowIndex);
        if (!rowFormGroup) return true;
        return rowFormGroup.valid;
      },
      isRowTouched: (rowIndex: number): boolean => {
        const rowFormGroup = getRowFormGroup(rowIndex);
        if (!rowFormGroup) return false;
        return rowFormGroup.touched;
      },
      isRowDirty: (rowIndex: number): boolean => {
        const rowFormGroup = getRowFormGroup(rowIndex);
        if (!rowFormGroup) return false;
        return rowFormGroup.dirty;
      },
      getRowErrors: (rowIndex: number): Record<string, unknown> | null => {
        const rowFormGroup = getRowFormGroup(rowIndex);
        if (!rowFormGroup) return null;

        const errors: Record<string, unknown> = {};
        let hasErrors = false;

        Object.keys(rowFormGroup.controls).forEach((field) => {
          const control = rowFormGroup.get(field);
          if (control?.errors) {
            errors[field] = control.errors;
            hasErrors = true;
          }
        });

        if (rowFormGroup.errors) {
          errors['_group'] = rowFormGroup.errors;
          hasErrors = true;
        }

        return hasErrors ? errors : null;
      },
    };
    (grid as unknown as Record<symbol, FormArrayContext>)[FORM_ARRAY_CONTEXT] = context;
  }

  /**
   * Clears the FormArrayContext from the grid element.
   */
  #clearFormContext(grid: GridElement): void {
    delete (grid as unknown as Record<symbol, FormArrayContext>)[FORM_ARRAY_CONTEXT];
    formArraySourceRows.delete(grid);
  }

  /**
   * Handles cell-commit events by updating the FormControl in the FormGroup.
   */
  #handleCellCommit(detail: { rowIndex: number; row?: unknown; field: string; value: unknown; rowId: string }): void {
    const { rowIndex, field, value, rowId } = detail;

    const rowFormGroup = this.#getRowFormGroupForGridRow(rowIndex, detail.row);
    if (rowFormGroup) {
      const control = rowFormGroup.get(field);
      if (control) {
        control.setValue(value);
        control.markAsDirty();
        control.markAsTouched();

        // Sync Angular validation state to grid's visual invalid styling
        if (this.syncValidation() && rowId) {
          this.#syncControlValidationToGrid(rowId, field, control);
        }
      }
    }
  }

  /**
   * Handles row-commit events - prevents commit if FormGroup has invalid controls.
   */
  #handleRowCommit(event: Event, detail: { rowIndex: number; row?: unknown }): void {
    const rowFormGroup = this.#getRowFormGroupForGridRow(detail.rowIndex, detail.row);

    if (rowFormGroup && rowFormGroup.invalid) {
      // Prevent row commit if the FormGroup is invalid
      event.preventDefault();
    }
  }

  /**
   * Handles cell-cancel events (grid mode Escape) — reverts the FormControl
   * to the value it had before the edit session began.
   */
  #handleCellCancel(detail: { rowIndex: number; field: string; previousValue: unknown }): void {
    const { rowIndex, field, previousValue } = detail;
    const rowFormGroup = this.#getRowFormGroupForGridRow(rowIndex);

    if (rowFormGroup) {
      const control = rowFormGroup.get(field);
      if (control) {
        control.setValue(previousValue, { emitEvent: false });
        control.markAsPristine();
      }
    }
  }

  /**
   * Syncs a FormControl's validation state to the grid's visual invalid styling.
   */
  #syncControlValidationToGrid(rowId: string, field: string, control: AbstractControl): void {
    const grid = this.elementRef.nativeElement;
    if (!grid) return;

    // Get EditingPlugin via getPluginByName
    const editingPlugin = grid.getPluginByName?.('editing') as EditingPluginValidation | undefined;

    if (!editingPlugin) return;

    if (control.invalid) {
      // Get first error message to display
      const errorMessage = this.#getFirstErrorMessage(control);
      editingPlugin.setInvalid(rowId, field, errorMessage);
    } else {
      editingPlugin.clearInvalid(rowId, field);
    }
  }

  /**
   * Gets a human-readable error message from the first validation error.
   */
  #getFirstErrorMessage(control: AbstractControl): string {
    const errors = control.errors;
    if (!errors) return '';

    const firstKey = Object.keys(errors)[0];
    const error = errors[firstKey];

    // Common Angular validators
    switch (firstKey) {
      case 'required':
        return 'This field is required';
      case 'minlength':
        return `Minimum length is ${error.requiredLength}`;
      case 'maxlength':
        return `Maximum length is ${error.requiredLength}`;
      case 'min':
        return `Minimum value is ${error.min}`;
      case 'max':
        return `Maximum value is ${error.max}`;
      case 'email':
        return 'Invalid email address';
      case 'pattern':
        return 'Invalid format';
      default:
        // Custom validators may provide a message property
        return typeof error === 'string' ? error : (error?.message ?? `Validation error: ${firstKey}`);
    }
  }
}
