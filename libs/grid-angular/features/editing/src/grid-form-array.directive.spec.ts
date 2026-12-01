/**
 * Tests for `GridFormArray` directive — exercises the real directive class
 * by mocking Angular's DI primitives. Complements
 * `grid-form-array.directive.spec.ts` (which tests behaviour through a shadow
 * implementation and therefore doesn't lift coverage on the real class).
 *
 * @vitest-environment happy-dom
 */
import '@angular/compiler';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Subject } from 'rxjs';
import { FormArray, FormControl, FormGroup, type AbstractControl } from '@angular/forms';

// --- Mock Angular DI primitives --------------------------------------------
// Capture the most-recently-installed `inject` resolver so each test can swap
// it. `effect` is stubbed to a no-op (we exercise the post-init behaviour
// directly via event dispatch). `input.required` / `input` return signal-like
// getters whose value can be set per-test through the second argument.
let mockInjectResolver: (token: unknown) => unknown = () => undefined;
let mockEffectCallback: (() => void) | undefined;

vi.mock('@angular/core', async () => {
  const actual = await vi.importActual<typeof import('@angular/core')>('@angular/core');
  function inputFn(initial?: unknown): { (): unknown } & { __setValue: (v: unknown) => void } {
    let value: unknown = initial;
    const fn = (() => value) as { (): unknown } & { __setValue: (v: unknown) => void };
    fn.__setValue = (v: unknown) => {
      value = v;
    };
    return fn;
  }
  const input = Object.assign(inputFn, {
    required: () => inputFn(),
  });
  return {
    ...actual,
    inject: (token: unknown) => mockInjectResolver(token),
    effect: (callback: () => void) => {
      mockEffectCallback = callback;
      return { destroy: () => undefined };
    },
    input,
  };
});

vi.mock('@angular/core/rxjs-interop', async () => {
  const actual = await vi.importActual<typeof import('@angular/core/rxjs-interop')>('@angular/core/rxjs-interop');
  return {
    ...actual,
    // Identity: tests destroy subscriptions manually
    takeUntilDestroyed:
      () =>
      <T>(source: T) =>
        source,
  };
});

// Import after mocks
import { DestroyRef, ElementRef } from '@angular/core';
import { GridFormArray, getFormArrayContext, getFormArrayControlForRow } from './grid-form-array.directive';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface MockGrid extends HTMLElement {
  rows: unknown[];
  on: ReturnType<typeof vi.fn>;
  ready: ReturnType<typeof vi.fn>;
  getRowId: (row: { id?: string }) => string | undefined;
  effectiveConfig: { getRowId?: (row: { id?: string }) => string | undefined };
  getPluginByName: ReturnType<typeof vi.fn>;
}

function createMockGrid(initialRows: unknown[] = []): MockGrid {
  const grid = document.createElement('tbw-grid') as unknown as MockGrid;
  grid.rows = initialRows;
  grid.on = vi.fn(() => () => undefined);
  grid.ready = vi.fn(() => Promise.resolve());
  grid.getRowId = (row) => row?.id;
  grid.effectiveConfig = {};
  grid.getPluginByName = vi.fn(() => undefined);
  return grid;
}

interface BuiltDirective {
  directive: GridFormArray;
  grid: MockGrid;
  formArray: FormArray;
  setFormArray: (fa: FormArray) => void;
  setSyncValidation: (v: boolean) => void;
  runSyncEffect: () => void;
}

function buildDirective(formArray: FormArray, syncValidation = true): BuiltDirective {
  const grid = createMockGrid(formArray.getRawValue());
  const elementRef = { nativeElement: grid as unknown as HTMLElement } as ElementRef<HTMLElement>;
  const destroyRef = { onDestroy: () => () => undefined } as unknown as DestroyRef;

  mockInjectResolver = (token: unknown) => {
    if (token === DestroyRef) return destroyRef;
    if (token === ElementRef) return elementRef;
    return undefined;
  };

  const directive = new GridFormArray();
  const runSyncEffect = mockEffectCallback;
  if (!runSyncEffect) throw new Error('GridFormArray sync effect was not captured');
  // The mocked `input.required` / `input` return a getter bound via `__setValue`
  (directive.formArray as unknown as { __setValue: (v: FormArray) => void }).__setValue(formArray);
  (directive.syncValidation as unknown as { __setValue: (v: boolean) => void }).__setValue(syncValidation);

  return {
    directive,
    grid,
    formArray,
    setFormArray: (fa) => (directive.formArray as unknown as { __setValue: (v: FormArray) => void }).__setValue(fa),
    setSyncValidation: (v) =>
      (directive.syncValidation as unknown as { __setValue: (v: boolean) => void }).__setValue(v),
    runSyncEffect,
  };
}

interface CapturedHandlers {
  cellCommit?: (detail: unknown) => void;
  cellCancel?: (detail: unknown) => void;
  rowCommit?: (detail: unknown, event: Event) => void;
}

function captureGridOnHandlers(grid: MockGrid): CapturedHandlers {
  const captured: CapturedHandlers = {};
  grid.on.mockImplementation((eventName: string, handler: (...args: unknown[]) => void) => {
    if (eventName === 'cell-commit') captured.cellCommit = handler as never;
    if (eventName === 'cell-cancel') captured.cellCancel = handler as never;
    if (eventName === 'row-commit') captured.rowCommit = handler as never;
    return () => undefined;
  });
  return captured;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('GridFormArray (real directive)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  describe('lifecycle', () => {
    it('ngOnInit registers cell-commit / cell-cancel / row-commit listeners', () => {
      const fa = new FormArray([
        new FormGroup({ name: new FormControl('Alice') }),
        new FormGroup({ name: new FormControl('Bob') }),
      ]);
      const built = buildDirective(fa);
      const captured = captureGridOnHandlers(built.grid);

      built.directive.ngOnInit();

      expect(built.grid.on).toHaveBeenCalledWith('cell-commit', expect.any(Function));
      expect(built.grid.on).toHaveBeenCalledWith('cell-cancel', expect.any(Function));
      expect(built.grid.on).toHaveBeenCalledWith('row-commit', expect.any(Function));
      expect(captured.cellCommit).toBeDefined();
    });

    it('ngOnInit installs a one-shot click listener that marks the FormArray touched', () => {
      const fa = new FormArray([new FormGroup({ name: new FormControl('Alice') })]);
      const built = buildDirective(fa);
      const markTouchedSpy = vi.spyOn(fa, 'markAsTouched');

      built.directive.ngOnInit();
      built.grid.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      // Subsequent click should not re-trigger (one-shot)
      built.grid.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(markTouchedSpy).toHaveBeenCalledTimes(1);
    });

    it('ngOnInit stores a FormArrayContext on the grid element', () => {
      const fa = new FormArray([new FormGroup({ name: new FormControl('A') })]);
      const built = buildDirective(fa);
      built.directive.ngOnInit();
      const ctx = getFormArrayContext(built.grid);
      expect(ctx).toBeDefined();
      expect(ctx?.hasFormGroups).toBe(true);
    });

    it('ngOnDestroy clears the FormArrayContext from the grid element', () => {
      const fa = new FormArray([new FormGroup({ name: new FormControl('A') })]);
      const built = buildDirective(fa);
      built.directive.ngOnInit();
      built.directive.ngOnDestroy();
      expect(getFormArrayContext(built.grid)).toBeUndefined();
    });

    it('ngOnDestroy is safe even when the grid is missing', () => {
      const fa = new FormArray<AbstractControl>([]);
      const built = buildDirective(fa);
      // Replace the elementRef to simulate a missing grid
      (built.directive as unknown as { elementRef: ElementRef<HTMLElement | null> }).elementRef = {
        nativeElement: null,
      } as ElementRef<HTMLElement | null>;
      expect(() => built.directive.ngOnDestroy()).not.toThrow();
    });
  });

  describe('FormArrayContext', () => {
    function setup() {
      const fa = new FormArray([
        new FormGroup({ name: new FormControl('Alice'), age: new FormControl(30) }),
        new FormGroup({ name: new FormControl('Bob'), age: new FormControl(25) }),
      ]);
      const built = buildDirective(fa);
      built.directive.ngOnInit();
      return { ctx: getFormArrayContext(built.grid)!, formArray: fa, built };
    }

    it('getRow returns the value at the given index', () => {
      const { ctx } = setup();
      expect(ctx.getRow(0)).toEqual({ name: 'Alice', age: 30 });
      expect(ctx.getRow(99)).toBeNull();
    });

    it('updateField writes to the matching FormControl and marks it dirty', () => {
      const { ctx, formArray } = setup();
      ctx.updateField(0, 'name', 'Alicia');
      const ctrl = (formArray.at(0) as FormGroup).get('name')!;
      expect(ctrl.value).toBe('Alicia');
      expect(ctrl.dirty).toBe(true);
    });

    it('updateField is a no-op for unknown rows or fields', () => {
      const { ctx } = setup();
      expect(() => ctx.updateField(99, 'name', 'X')).not.toThrow();
      expect(() => ctx.updateField(0, 'unknown', 'X')).not.toThrow();
    });

    it('getValue returns the raw FormArray value', () => {
      const { ctx } = setup();
      expect(ctx.getValue()).toEqual([
        { name: 'Alice', age: 30 },
        { name: 'Bob', age: 25 },
      ]);
    });

    it('getControl returns the matching FormControl, or undefined', () => {
      const { ctx, formArray } = setup();
      expect(ctx.getControl(0, 'name')).toBe((formArray.at(0) as FormGroup).get('name'));
      expect(ctx.getControl(0, 'unknown')).toBeUndefined();
      expect(ctx.getControl(99, 'name')).toBeUndefined();
    });

    it('resolves a displayed row to its source FormControl', () => {
      const { built, formArray } = setup();
      built.grid.rows = [built.grid.rows[1], built.grid.rows[0]];

      expect(getFormArrayControlForRow(built.grid, built.grid.rows[0], 'name')).toBe(
        (formArray.at(1) as FormGroup).get('name'),
      );
    });

    it('getRowFormGroup returns the FormGroup at the row index', () => {
      const { ctx, formArray } = setup();
      expect(ctx.getRowFormGroup(0)).toBe(formArray.at(0));
      expect(ctx.getRowFormGroup(99)).toBeUndefined();
    });

    it('isRowValid returns true for valid rows and unknown indices', () => {
      const { ctx } = setup();
      expect(ctx.isRowValid(0)).toBe(true);
      expect(ctx.isRowValid(99)).toBe(true);
    });

    it('isRowTouched returns false for fresh rows', () => {
      const { ctx, formArray } = setup();
      expect(ctx.isRowTouched(0)).toBe(false);
      (formArray.at(0) as FormGroup).markAsTouched();
      expect(ctx.isRowTouched(0)).toBe(true);
      expect(ctx.isRowTouched(99)).toBe(false);
    });

    it('isRowDirty mirrors FormGroup dirty state', () => {
      const { ctx, formArray } = setup();
      expect(ctx.isRowDirty(0)).toBe(false);
      (formArray.at(0) as FormGroup).markAsDirty();
      expect(ctx.isRowDirty(0)).toBe(true);
      expect(ctx.isRowDirty(99)).toBe(false);
    });

    it('getRowErrors aggregates control errors and group-level errors', () => {
      const fa = new FormArray([
        new FormGroup({
          name: new FormControl('', { nonNullable: true, validators: () => ({ required: true }) }),
        }),
      ]);
      const built = buildDirective(fa);
      built.directive.ngOnInit();
      const ctx = getFormArrayContext(built.grid)!;
      const errors = ctx.getRowErrors(0);
      expect(errors).toEqual({ name: { required: true } });
    });

    it('getRowErrors returns null when there are no errors', () => {
      const { ctx } = setup();
      expect(ctx.getRowErrors(0)).toBeNull();
    });

    it('getRowErrors returns null for unknown rows', () => {
      const { ctx } = setup();
      expect(ctx.getRowErrors(99)).toBeNull();
    });
  });

  describe('cell-commit handling', () => {
    it('updates the FormControl, marks dirty + touched', () => {
      const fa = new FormArray([new FormGroup({ name: new FormControl('Alice') })]);
      const built = buildDirective(fa);
      const captured = captureGridOnHandlers(built.grid);
      built.directive.ngOnInit();

      captured.cellCommit!({ rowIndex: 0, field: 'name', value: 'Alicia', oldValue: 'Alice', rowId: 'r-0' });

      const ctrl = (fa.at(0) as FormGroup).get('name')!;
      expect(ctrl.value).toBe('Alicia');
      expect(ctrl.dirty).toBe(true);
      expect(ctrl.touched).toBe(true);
    });

    it('updates the source FormGroup when display rows are reordered', () => {
      const fa = new FormArray([
        new FormGroup({ name: new FormControl('Alice') }),
        new FormGroup({ name: new FormControl('Bob') }),
      ]);
      const built = buildDirective(fa);
      const captured = captureGridOnHandlers(built.grid);
      built.directive.ngOnInit();
      built.grid.rows = [built.grid.rows[1], built.grid.rows[0]];

      captured.cellCommit!({ rowIndex: 0, field: 'name', value: 'Bobby', oldValue: 'Bob', rowId: 'r-bob' });

      expect((fa.at(0) as FormGroup).get('name')?.value).toBe('Alice');
      expect((fa.at(1) as FormGroup).get('name')?.value).toBe('Bobby');
    });

    it('updates the source FormGroup when a generated row shifts display indices', () => {
      const fa = new FormArray([
        new FormGroup({ name: new FormControl('Alice') }),
        new FormGroup({ name: new FormControl('Bob') }),
      ]);
      const built = buildDirective(fa);
      const captured = captureGridOnHandlers(built.grid);
      built.directive.ngOnInit();
      built.grid.rows = [{ group: 'A' }, ...built.grid.rows];

      captured.cellCommit!({ rowIndex: 1, field: 'name', value: 'Alicia', oldValue: 'Alice', rowId: 'r-alice' });

      expect((fa.at(0) as FormGroup).get('name')?.value).toBe('Alicia');
      expect((fa.at(1) as FormGroup).get('name')?.value).toBe('Bob');
    });

    it('syncs invalid state to EditingPlugin via setInvalid when the control is invalid', () => {
      const fa = new FormArray([
        new FormGroup({
          name: new FormControl('', { validators: () => ({ required: true }) }),
        }),
      ]);
      const built = buildDirective(fa);
      const setInvalid = vi.fn();
      const clearInvalid = vi.fn();
      built.grid.getPluginByName.mockReturnValue({
        setInvalid,
        clearInvalid,
        clearRowInvalid: vi.fn(),
      });
      const captured = captureGridOnHandlers(built.grid);
      built.directive.ngOnInit();

      captured.cellCommit!({ rowIndex: 0, field: 'name', value: '', oldValue: '', rowId: 'row-1' });

      expect(setInvalid).toHaveBeenCalledWith('row-1', 'name', 'This field is required');
    });

    it('syncs valid state via clearInvalid when the control is valid', () => {
      const fa = new FormArray([new FormGroup({ name: new FormControl('Alice') })]);
      const built = buildDirective(fa);
      const setInvalid = vi.fn();
      const clearInvalid = vi.fn();
      built.grid.getPluginByName.mockReturnValue({ setInvalid, clearInvalid, clearRowInvalid: vi.fn() });
      const captured = captureGridOnHandlers(built.grid);
      built.directive.ngOnInit();

      captured.cellCommit!({ rowIndex: 0, field: 'name', value: 'Alicia', oldValue: 'Alice', rowId: 'row-1' });

      expect(clearInvalid).toHaveBeenCalledWith('row-1', 'name');
    });

    it('skips validation sync when syncValidation is false', () => {
      const fa = new FormArray([
        new FormGroup({
          name: new FormControl('', { validators: () => ({ required: true }) }),
        }),
      ]);
      const built = buildDirective(fa, false);
      const setInvalid = vi.fn();
      built.grid.getPluginByName.mockReturnValue({ setInvalid, clearInvalid: vi.fn(), clearRowInvalid: vi.fn() });
      const captured = captureGridOnHandlers(built.grid);
      built.directive.ngOnInit();

      captured.cellCommit!({ rowIndex: 0, field: 'name', value: '', oldValue: '', rowId: 'row-1' });
      expect(setInvalid).not.toHaveBeenCalled();
    });

    it('is a no-op for unknown rows / fields', () => {
      const fa = new FormArray([new FormGroup({ name: new FormControl('Alice') })]);
      const built = buildDirective(fa);
      const captured = captureGridOnHandlers(built.grid);
      built.directive.ngOnInit();
      expect(() =>
        captured.cellCommit!({ rowIndex: 99, field: 'name', value: 'x', oldValue: 'y', rowId: 'r' }),
      ).not.toThrow();
      expect(() =>
        captured.cellCommit!({ rowIndex: 0, field: 'unknown', value: 'x', oldValue: 'y', rowId: 'r' }),
      ).not.toThrow();
    });
  });

  describe('cell-cancel handling', () => {
    it('reverts the FormControl to the previous value and marks pristine', () => {
      const fa = new FormArray([new FormGroup({ name: new FormControl('Alice') })]);
      const ctrl = (fa.at(0) as FormGroup).get('name')!;
      ctrl.markAsDirty();
      const built = buildDirective(fa);
      const captured = captureGridOnHandlers(built.grid);
      built.directive.ngOnInit();

      captured.cellCancel!({ rowIndex: 0, field: 'name', previousValue: 'Original' });

      expect(ctrl.value).toBe('Original');
      expect(ctrl.pristine).toBe(true);
    });

    it('reverts the source FormControl when display rows are reordered', () => {
      const fa = new FormArray([
        new FormGroup({ name: new FormControl('Alice') }),
        new FormGroup({ name: new FormControl('Edited Bob') }),
      ]);
      const built = buildDirective(fa);
      const captured = captureGridOnHandlers(built.grid);
      built.directive.ngOnInit();
      built.grid.rows = [built.grid.rows[1], built.grid.rows[0]];

      captured.cellCancel!({ rowIndex: 0, field: 'name', previousValue: 'Bob' });

      expect((fa.at(0) as FormGroup).get('name')?.value).toBe('Alice');
      expect((fa.at(1) as FormGroup).get('name')?.value).toBe('Bob');
    });

    it('is a no-op for unknown rows / fields', () => {
      const fa = new FormArray([new FormGroup({ name: new FormControl('Alice') })]);
      const built = buildDirective(fa);
      const captured = captureGridOnHandlers(built.grid);
      built.directive.ngOnInit();
      expect(() => captured.cellCancel!({ rowIndex: 99, field: 'name', previousValue: 'X' })).not.toThrow();
      expect(() => captured.cellCancel!({ rowIndex: 0, field: 'unknown', previousValue: 'X' })).not.toThrow();
    });
  });

  describe('row-commit handling', () => {
    it('keeps row identity across sequential row-mode cell commits', () => {
      const fa = new FormArray([
        new FormGroup({
          name: new FormControl('Alice'),
          city: new FormControl('Paris'),
          age: new FormControl(30),
        }),
        new FormGroup({
          name: new FormControl('', { validators: () => ({ required: true }) }),
          city: new FormControl('London'),
          age: new FormControl(25),
        }),
      ]);
      const built = buildDirective(fa);
      const captured = captureGridOnHandlers(built.grid);
      built.grid.getPluginByName.mockReturnValue({
        config: { mode: 'row' },
        setInvalid: vi.fn(),
        clearInvalid: vi.fn(),
        clearRowInvalid: vi.fn(),
      });
      built.directive.ngOnInit();
      built.runSyncEffect();

      const displayedRows = [built.grid.rows[1], built.grid.rows[0]];
      built.grid.rows = displayedRows;

      captured.cellCommit!({ rowIndex: 0, field: 'city', value: 'Berlin', oldValue: 'London', rowId: 'r-bob' });
      built.grid.rows = displayedRows;
      captured.cellCommit!({ rowIndex: 0, field: 'age', value: 26, oldValue: 25, rowId: 'r-bob' });
      built.grid.rows = displayedRows;

      expect((fa.at(1) as FormGroup).get('city')?.value).toBe('Berlin');
      expect((fa.at(1) as FormGroup).get('age')?.value).toBe(26);

      const event = new CustomEvent('row-commit', { cancelable: true });
      const preventSpy = vi.spyOn(event, 'preventDefault');
      captured.rowCommit!({ rowIndex: 0, rowId: 'r-bob', changed: true }, event);
      expect(preventSpy).toHaveBeenCalled();
    });

    it.each(['inserted', 'removed'] as const)(
      'keeps the active FormGroup identity when rows are %s above it',
      (change) => {
        const fa = new FormArray([
          new FormGroup({ id: new FormControl('alice'), age: new FormControl(30) }),
          new FormGroup({ id: new FormControl('bob'), age: new FormControl(25) }),
          new FormGroup({ id: new FormControl('carol'), age: new FormControl(35) }),
        ]);
        const activeGroup = fa.at(1) as FormGroup;
        const built = buildDirective(fa);
        const captured = captureGridOnHandlers(built.grid);
        built.grid.getPluginByName.mockReturnValue({
          config: { mode: 'row' },
          setInvalid: vi.fn(),
          clearInvalid: vi.fn(),
          clearRowInvalid: vi.fn(),
        });
        built.directive.ngOnInit();
        built.runSyncEffect();

        const removedRow = built.grid.rows[0];
        const activeRow = built.grid.rows[1];
        if (change === 'inserted') {
          fa.insert(0, new FormGroup({ id: new FormControl('new'), age: new FormControl(5) }));
        } else {
          fa.removeAt(0);
          expect(getFormArrayControlForRow(built.grid, removedRow, 'age')).toBeUndefined();
        }
        built.grid.rows = [activeRow];

        captured.cellCommit!({ rowIndex: 0, field: 'age', value: 26, oldValue: 25, rowId: 'bob' });

        expect(activeGroup.get('age')?.value).toBe(26);
      },
    );

    it('surfaces errors from the grid row ID callback', () => {
      const fa = new FormArray([new FormGroup({ id: new FormControl('alice'), age: new FormControl(30) })]);
      const built = buildDirective(fa);
      built.grid.getRowId = () => {
        throw new Error('row ID failed');
      };
      built.grid.effectiveConfig.getRowId = built.grid.getRowId;

      vi.useFakeTimers();
      try {
        built.runSyncEffect();

        expect(() => vi.runOnlyPendingTimers()).toThrow('row ID failed');
      } finally {
        vi.useRealTimers();
      }
    });

    it('skips row ID lookup when no ID source is configured', () => {
      const fa = new FormArray([new FormGroup({ name: new FormControl('Alice') })]);
      const built = buildDirective(fa);
      built.grid.getRowId = () => {
        throw new Error('Cannot determine row ID');
      };

      vi.useFakeTimers();
      try {
        expect(() => built.directive.ngOnInit()).not.toThrow();
        built.runSyncEffect();

        expect(() => vi.runOnlyPendingTimers()).not.toThrow();
        expect(getFormArrayControlForRow(built.grid, built.grid.rows[0], 'name')).toBe(
          (fa.at(0) as FormGroup).get('name'),
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it('updates filtered-out rows from the cell-commit row identity', () => {
      const fa = new FormArray([
        new FormGroup({ id: new FormControl('alice'), age: new FormControl(30) }),
        new FormGroup({ id: new FormControl('bob'), age: new FormControl(25) }),
      ]);
      const built = buildDirective(fa);
      const captured = captureGridOnHandlers(built.grid);
      built.directive.ngOnInit();
      built.runSyncEffect();

      const filteredRow = built.grid.rows[1];
      built.grid.rows = [built.grid.rows[0]];

      captured.cellCommit!({
        rowIndex: -1,
        row: filteredRow,
        field: 'age',
        value: 26,
        oldValue: 25,
        rowId: 'bob',
      });

      expect((fa.at(1) as FormGroup).get('age')?.value).toBe(26);
    });

    it('retains the active row mapping across snapshots before row processing', async () => {
      const fa = new FormArray([
        new FormGroup({ id: new FormControl('alice'), age: new FormControl(30) }),
        new FormGroup({ id: new FormControl('bob'), age: new FormControl(25) }),
        new FormGroup({ id: new FormControl('carol'), age: new FormControl(35) }),
      ]);
      const activeGroup = fa.at(1) as FormGroup;
      const built = buildDirective(fa);
      const captured = captureGridOnHandlers(built.grid);
      built.grid.getPluginByName.mockReturnValue({
        config: { mode: 'row' },
        setInvalid: vi.fn(),
        clearInvalid: vi.fn(),
        clearRowInvalid: vi.fn(),
      });
      built.directive.ngOnInit();
      built.runSyncEffect();

      const activeRow = built.grid.rows[1];
      (fa.at(0) as FormGroup).get('age')?.setValue(31);
      await Promise.resolve();
      (fa.at(2) as FormGroup).get('age')?.setValue(36);
      built.grid.rows = [activeRow];

      captured.cellCommit!({ rowIndex: 0, field: 'age', value: 26, oldValue: 25, rowId: 'bob' });

      expect(activeGroup.get('age')?.value).toBe(26);
    });

    it('retains row mappings without stable IDs across value snapshots', () => {
      const fa = new FormArray([
        new FormGroup({ name: new FormControl('Alice') }),
        new FormGroup({ name: new FormControl('Bob') }),
      ]);
      const built = buildDirective(fa);
      built.directive.ngOnInit();
      built.runSyncEffect();

      const displayedRow = built.grid.rows[1];
      (fa.at(0) as FormGroup).get('name')?.setValue('Alicia');
      (fa.at(0) as FormGroup).get('name')?.setValue('Ally');

      expect(getFormArrayControlForRow(built.grid, displayedRow, 'name')).toBe((fa.at(1) as FormGroup).get('name'));
    });

    it('rebinds the active row to a replacement FormGroup with the same ID', () => {
      const fa = new FormArray([
        new FormGroup({ id: new FormControl('alice'), age: new FormControl(30) }),
        new FormGroup({ id: new FormControl('bob'), age: new FormControl(25) }),
      ]);
      const built = buildDirective(fa);
      const captured = captureGridOnHandlers(built.grid);
      built.grid.getPluginByName.mockReturnValue({
        config: { mode: 'row' },
        setInvalid: vi.fn(),
        clearInvalid: vi.fn(),
        clearRowInvalid: vi.fn(),
      });
      built.directive.ngOnInit();
      built.runSyncEffect();

      const activeRow = built.grid.rows[1];
      const replacement = new FormArray([
        new FormGroup({ id: new FormControl('alice'), age: new FormControl(30) }),
        new FormGroup({ id: new FormControl('bob'), age: new FormControl(25) }),
      ]);
      built.setFormArray(replacement);
      built.runSyncEffect();
      built.grid.rows = [activeRow];

      captured.cellCommit!({ rowIndex: 0, field: 'age', value: 26, oldValue: 25, rowId: 'bob' });

      expect((replacement.at(1) as FormGroup).get('age')?.value).toBe(26);
    });

    it('refreshes control indices during a focused grid-mode edit', () => {
      const fa = new FormArray([
        new FormGroup({ id: new FormControl('alice'), age: new FormControl(30) }),
        new FormGroup({ id: new FormControl('bob'), age: new FormControl(25) }),
        new FormGroup({ id: new FormControl('carol'), age: new FormControl(35) }),
      ]);
      const activeGroup = fa.at(1) as FormGroup;
      const built = buildDirective(fa);
      const captured = captureGridOnHandlers(built.grid);
      built.grid.getPluginByName.mockReturnValue({
        config: { mode: 'grid' },
        setInvalid: vi.fn(),
        clearInvalid: vi.fn(),
        clearRowInvalid: vi.fn(),
      });
      built.directive.ngOnInit();
      built.runSyncEffect();

      const displayedRows = built.grid.rows;
      const editorCell = document.createElement('div');
      editorCell.className = 'editing';
      const editor = document.createElement('input');
      editorCell.appendChild(editor);
      built.grid.appendChild(editorCell);
      document.body.appendChild(built.grid);
      editor.focus();

      fa.removeAt(0);

      expect(built.grid.rows).toBe(displayedRows);
      captured.cellCommit!({ rowIndex: 1, field: 'age', value: 26, oldValue: 25, rowId: 'bob' });

      expect(activeGroup.get('age')?.value).toBe(26);
    });

    it('syncs initial grid-mode validation with source-row ids after display sorting', async () => {
      const fa = new FormArray([
        new FormGroup({ id: new FormControl('alice'), name: new FormControl('Alice') }),
        new FormGroup({
          id: new FormControl('bob'),
          name: new FormControl('', { validators: () => ({ required: true }) }),
        }),
      ]);
      const built = buildDirective(fa);
      const setInvalid = vi.fn();
      built.grid.getPluginByName.mockReturnValue({
        config: { mode: 'grid' },
        setInvalid,
        clearInvalid: vi.fn(),
        clearRowInvalid: vi.fn(),
      });
      built.directive.ngOnInit();
      built.grid.rows = [built.grid.rows[1], built.grid.rows[0]];
      await Promise.resolve();

      expect(setInvalid).toHaveBeenCalledWith('bob', 'name', 'This field is required');
      expect(setInvalid).not.toHaveBeenCalledWith('alice', 'name', expect.any(String));
    });

    it('preventDefault is called when the FormGroup is invalid', () => {
      const fa = new FormArray([
        new FormGroup({
          name: new FormControl('', { validators: () => ({ required: true }) }),
        }),
      ]);
      const built = buildDirective(fa);
      const captured = captureGridOnHandlers(built.grid);
      built.directive.ngOnInit();

      const event = new CustomEvent('row-commit', { cancelable: true });
      const preventSpy = vi.spyOn(event, 'preventDefault');
      captured.rowCommit!({ rowIndex: 0, rowId: 'r1', changed: true }, event);
      expect(preventSpy).toHaveBeenCalled();
    });

    it('validates the source FormGroup when display rows are reordered', () => {
      const fa = new FormArray([
        new FormGroup({ name: new FormControl('Alice') }),
        new FormGroup({ name: new FormControl('', { validators: () => ({ required: true }) }) }),
      ]);
      const built = buildDirective(fa);
      const captured = captureGridOnHandlers(built.grid);
      built.directive.ngOnInit();
      built.grid.rows = [built.grid.rows[1], built.grid.rows[0]];

      const event = new CustomEvent('row-commit', { cancelable: true });
      const preventSpy = vi.spyOn(event, 'preventDefault');
      captured.rowCommit!({ rowIndex: 0, rowId: 'r-bob', changed: true }, event);

      expect(preventSpy).toHaveBeenCalled();
    });

    it('validates the committed row identity while a reordered snapshot is pending', () => {
      const fa = new FormArray([
        new FormGroup({ name: new FormControl('Alice') }),
        new FormGroup({ name: new FormControl('', { validators: () => ({ required: true }) }) }),
      ]);
      const built = buildDirective(fa);
      const captured = captureGridOnHandlers(built.grid);
      built.directive.ngOnInit();
      built.runSyncEffect();

      const sourceRows = built.grid.rows;
      const invalidDisplayRow = sourceRows[1];
      built.grid.rows = [invalidDisplayRow, sourceRows[0]];
      (fa.at(0) as FormGroup).get('name')?.setValue('Updated Alice');

      const event = new CustomEvent('row-commit', { cancelable: true });
      const preventSpy = vi.spyOn(event, 'preventDefault');
      captured.rowCommit!({ rowIndex: 0, row: invalidDisplayRow, rowId: 'invalid-row', changed: true }, event);

      expect(built.grid.rows[0]).not.toBe(invalidDisplayRow);
      expect(preventSpy).toHaveBeenCalled();
    });

    it('preventDefault is NOT called when the FormGroup is valid', () => {
      const fa = new FormArray([new FormGroup({ name: new FormControl('Alice') })]);
      const built = buildDirective(fa);
      const captured = captureGridOnHandlers(built.grid);
      built.directive.ngOnInit();

      const event = new CustomEvent('row-commit', { cancelable: true });
      const preventSpy = vi.spyOn(event, 'preventDefault');
      captured.rowCommit!({ rowIndex: 0, rowId: 'r1', changed: true }, event);
      expect(preventSpy).not.toHaveBeenCalled();
    });

    it('does nothing when syncValidation is false', () => {
      const fa = new FormArray([
        new FormGroup({
          name: new FormControl('', { validators: () => ({ required: true }) }),
        }),
      ]);
      const built = buildDirective(fa, false);
      const captured = captureGridOnHandlers(built.grid);
      built.directive.ngOnInit();

      const event = new CustomEvent('row-commit', { cancelable: true });
      const preventSpy = vi.spyOn(event, 'preventDefault');
      captured.rowCommit!({ rowIndex: 0, rowId: 'r1', changed: true }, event);
      expect(preventSpy).not.toHaveBeenCalled();
    });
  });

  describe('error message formatting', () => {
    function emit(fa: FormArray) {
      const built = buildDirective(fa);
      const setInvalid = vi.fn();
      built.grid.getPluginByName.mockReturnValue({ setInvalid, clearInvalid: vi.fn(), clearRowInvalid: vi.fn() });
      const captured = captureGridOnHandlers(built.grid);
      built.directive.ngOnInit();
      captured.cellCommit!({ rowIndex: 0, field: 'f', value: '', oldValue: '', rowId: 'r' });
      return setInvalid;
    }

    it.each([
      ['required', { required: true }, 'This field is required'],
      ['minlength', { minlength: { requiredLength: 3 } }, 'Minimum length is 3'],
      ['maxlength', { maxlength: { requiredLength: 10 } }, 'Maximum length is 10'],
      ['min', { min: { min: 1 } }, 'Minimum value is 1'],
      ['max', { max: { max: 99 } }, 'Maximum value is 99'],
      ['email', { email: true }, 'Invalid email address'],
      ['pattern', { pattern: 'abc' }, 'Invalid format'],
    ])('formats %s validator errors', (_name, errors, expected) => {
      const fa = new FormArray([new FormGroup({ f: new FormControl('', { validators: () => errors }) })]);
      const setInvalid = emit(fa);
      expect(setInvalid).toHaveBeenCalledWith('r', 'f', expected);
    });

    it('uses a string error value verbatim', () => {
      const fa = new FormArray([
        new FormGroup({ f: new FormControl('', { validators: () => ({ custom: 'Custom error text' }) }) }),
      ]);
      const setInvalid = emit(fa);
      expect(setInvalid).toHaveBeenCalledWith('r', 'f', 'Custom error text');
    });

    it('uses an object.message error value', () => {
      const fa = new FormArray([
        new FormGroup({
          f: new FormControl('', { validators: () => ({ custom: { message: 'Bad thing' } }) }),
        }),
      ]);
      const setInvalid = emit(fa);
      expect(setInvalid).toHaveBeenCalledWith('r', 'f', 'Bad thing');
    });

    it('falls back to a generic message for unknown error shapes', () => {
      const fa = new FormArray([
        new FormGroup({ f: new FormControl('', { validators: () => ({ custom: { other: 'thing' } }) }) }),
      ]);
      const setInvalid = emit(fa);
      expect(setInvalid).toHaveBeenCalledWith('r', 'f', 'Validation error: custom');
    });
  });

  describe('FormArray of plain FormControls (no FormGroups)', () => {
    it('hasFormGroups is false', () => {
      const fa = new FormArray([new FormControl('A'), new FormControl('B')]);
      const built = buildDirective(fa);
      built.directive.ngOnInit();
      const ctx = getFormArrayContext(built.grid)!;
      expect(ctx.hasFormGroups).toBe(false);
      expect(ctx.getControl(0, 'name')).toBeUndefined();
      expect(ctx.getRowFormGroup(0)).toBeUndefined();
      expect(ctx.isRowValid(0)).toBe(true);
      expect(ctx.isRowTouched(0)).toBe(false);
      expect(ctx.isRowDirty(0)).toBe(false);
      expect(ctx.getRowErrors(0)).toBeNull();
    });

    it('hasFormGroups is false for an empty FormArray', () => {
      const built = buildDirective(new FormArray<AbstractControl>([]));
      built.directive.ngOnInit();
      expect(getFormArrayContext(built.grid)!.hasFormGroups).toBe(false);
    });
  });

  // Touch-up to silence the unused import warning while keeping the import for
  // type completeness.
  void Subject;
});
