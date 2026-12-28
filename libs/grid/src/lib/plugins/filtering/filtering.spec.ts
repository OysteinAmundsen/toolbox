import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BLANK_FILTER_VALUE,
  compileFilters,
  computeFilterCacheKey,
  filterRows,
  getUniqueValues,
  getUniqueValuesBatch,
  matchesFilter,
  normalizeValuesHandlerResult,
  toFilterDateTime,
} from './filter-model';
import { FilteringPlugin } from './filtering-plugin';
import type { FilterModel, FilterPanelParams } from './types';
import type { ColumnConfig } from '../../core/types';

describe('filter-model', () => {
  // Sample data for testing
  const sampleRows = [
    { id: 1, name: 'Alice', age: 30, active: true, city: 'New York' },
    { id: 2, name: 'Bob', age: 25, active: false, city: 'Los Angeles' },
    { id: 3, name: 'Charlie', age: 35, active: true, city: 'Chicago' },
    { id: 4, name: 'Diana', age: 28, active: false, city: 'New York' },
    { id: 5, name: 'Eve', age: 40, active: true, city: 'Boston' },
    { id: 6, name: '', age: 22, active: true, city: null },
    { id: 7, name: null, age: null, active: null, city: 'Miami' },
  ];

  describe('matchesFilter - Text operators', () => {
    describe('contains', () => {
      it('should match when value contains filter text', () => {
        const filter: FilterModel = {
          field: 'name',
          type: 'text',
          operator: 'contains',
          value: 'lic',
        };
        expect(matchesFilter(sampleRows[0], filter)).toBe(true); // Alice
        expect(matchesFilter(sampleRows[1], filter)).toBe(false); // Bob
      });

      it('should be case insensitive by default', () => {
        const filter: FilterModel = {
          field: 'name',
          type: 'text',
          operator: 'contains',
          value: 'ALICE',
        };
        expect(matchesFilter(sampleRows[0], filter)).toBe(true);
      });

      it('should be case sensitive when specified', () => {
        const filter: FilterModel = {
          field: 'name',
          type: 'text',
          operator: 'contains',
          value: 'ALICE',
        };
        expect(matchesFilter(sampleRows[0], filter, true)).toBe(false);
      });
    });

    describe('notContains', () => {
      it('should match when value does not contain filter text', () => {
        const filter: FilterModel = {
          field: 'name',
          type: 'text',
          operator: 'notContains',
          value: 'lic',
        };
        expect(matchesFilter(sampleRows[0], filter)).toBe(false); // Alice
        expect(matchesFilter(sampleRows[1], filter)).toBe(true); // Bob
      });
    });

    describe('equals', () => {
      it('should match exact string equality', () => {
        const filter: FilterModel = {
          field: 'name',
          type: 'text',
          operator: 'equals',
          value: 'Alice',
        };
        expect(matchesFilter(sampleRows[0], filter)).toBe(true);
        expect(matchesFilter(sampleRows[1], filter)).toBe(false);
      });

      it('should be case insensitive by default', () => {
        const filter: FilterModel = {
          field: 'name',
          type: 'text',
          operator: 'equals',
          value: 'alice',
        };
        expect(matchesFilter(sampleRows[0], filter)).toBe(true);
      });

      it('should be case sensitive when specified', () => {
        const filter: FilterModel = {
          field: 'name',
          type: 'text',
          operator: 'equals',
          value: 'alice',
        };
        expect(matchesFilter(sampleRows[0], filter, true)).toBe(false);
      });
    });

    describe('notEquals', () => {
      it('should match when value is not equal', () => {
        const filter: FilterModel = {
          field: 'name',
          type: 'text',
          operator: 'notEquals',
          value: 'Alice',
        };
        expect(matchesFilter(sampleRows[0], filter)).toBe(false);
        expect(matchesFilter(sampleRows[1], filter)).toBe(true);
      });
    });

    describe('startsWith', () => {
      it('should match when value starts with filter text', () => {
        const filter: FilterModel = {
          field: 'name',
          type: 'text',
          operator: 'startsWith',
          value: 'Al',
        };
        expect(matchesFilter(sampleRows[0], filter)).toBe(true); // Alice
        expect(matchesFilter(sampleRows[1], filter)).toBe(false); // Bob
      });

      it('should be case insensitive by default', () => {
        const filter: FilterModel = {
          field: 'name',
          type: 'text',
          operator: 'startsWith',
          value: 'al',
        };
        expect(matchesFilter(sampleRows[0], filter)).toBe(true);
      });
    });

    describe('endsWith', () => {
      it('should match when value ends with filter text', () => {
        const filter: FilterModel = {
          field: 'name',
          type: 'text',
          operator: 'endsWith',
          value: 'ice',
        };
        expect(matchesFilter(sampleRows[0], filter)).toBe(true); // Alice
        expect(matchesFilter(sampleRows[1], filter)).toBe(false); // Bob
      });

      it('should be case insensitive by default', () => {
        const filter: FilterModel = {
          field: 'name',
          type: 'text',
          operator: 'endsWith',
          value: 'ICE',
        };
        expect(matchesFilter(sampleRows[0], filter)).toBe(true);
      });
    });

    describe('blank', () => {
      it('should match null values', () => {
        const filter: FilterModel = {
          field: 'name',
          type: 'text',
          operator: 'blank',
          value: null,
        };
        expect(matchesFilter(sampleRows[6], filter)).toBe(true); // null name
      });

      it('should match empty string values', () => {
        const filter: FilterModel = {
          field: 'name',
          type: 'text',
          operator: 'blank',
          value: null,
        };
        expect(matchesFilter(sampleRows[5], filter)).toBe(true); // empty name
      });

      it('should not match non-empty values', () => {
        const filter: FilterModel = {
          field: 'name',
          type: 'text',
          operator: 'blank',
          value: null,
        };
        expect(matchesFilter(sampleRows[0], filter)).toBe(false); // Alice
      });
    });

    describe('notBlank', () => {
      it('should not match null values', () => {
        const filter: FilterModel = {
          field: 'name',
          type: 'text',
          operator: 'notBlank',
          value: null,
        };
        expect(matchesFilter(sampleRows[6], filter)).toBe(false); // null name
      });

      it('should not match empty string values', () => {
        const filter: FilterModel = {
          field: 'name',
          type: 'text',
          operator: 'notBlank',
          value: null,
        };
        expect(matchesFilter(sampleRows[5], filter)).toBe(false); // empty name
      });

      it('should match non-empty values', () => {
        const filter: FilterModel = {
          field: 'name',
          type: 'text',
          operator: 'notBlank',
          value: null,
        };
        expect(matchesFilter(sampleRows[0], filter)).toBe(true); // Alice
      });
    });
  });

  describe('matchesFilter - Number operators', () => {
    describe('lessThan', () => {
      it('should match when value is less than filter value', () => {
        const filter: FilterModel = {
          field: 'age',
          type: 'number',
          operator: 'lessThan',
          value: 30,
        };
        expect(matchesFilter(sampleRows[1], filter)).toBe(true); // 25
        expect(matchesFilter(sampleRows[0], filter)).toBe(false); // 30
        expect(matchesFilter(sampleRows[2], filter)).toBe(false); // 35
      });
    });

    describe('lessThanOrEqual', () => {
      it('should match when value is less than or equal', () => {
        const filter: FilterModel = {
          field: 'age',
          type: 'number',
          operator: 'lessThanOrEqual',
          value: 30,
        };
        expect(matchesFilter(sampleRows[1], filter)).toBe(true); // 25
        expect(matchesFilter(sampleRows[0], filter)).toBe(true); // 30
        expect(matchesFilter(sampleRows[2], filter)).toBe(false); // 35
      });
    });

    describe('greaterThan', () => {
      it('should match when value is greater than filter value', () => {
        const filter: FilterModel = {
          field: 'age',
          type: 'number',
          operator: 'greaterThan',
          value: 30,
        };
        expect(matchesFilter(sampleRows[2], filter)).toBe(true); // 35
        expect(matchesFilter(sampleRows[0], filter)).toBe(false); // 30
        expect(matchesFilter(sampleRows[1], filter)).toBe(false); // 25
      });
    });

    describe('greaterThanOrEqual', () => {
      it('should match when value is greater than or equal', () => {
        const filter: FilterModel = {
          field: 'age',
          type: 'number',
          operator: 'greaterThanOrEqual',
          value: 30,
        };
        expect(matchesFilter(sampleRows[2], filter)).toBe(true); // 35
        expect(matchesFilter(sampleRows[0], filter)).toBe(true); // 30
        expect(matchesFilter(sampleRows[1], filter)).toBe(false); // 25
      });
    });

    describe('between', () => {
      it('should match when value is between min and max (inclusive)', () => {
        const filter: FilterModel = {
          field: 'age',
          type: 'number',
          operator: 'between',
          value: 25,
          valueTo: 35,
        };
        expect(matchesFilter(sampleRows[0], filter)).toBe(true); // 30
        expect(matchesFilter(sampleRows[1], filter)).toBe(true); // 25
        expect(matchesFilter(sampleRows[2], filter)).toBe(true); // 35
        expect(matchesFilter(sampleRows[4], filter)).toBe(false); // 40
      });

      it('should include boundary values', () => {
        const filter: FilterModel = {
          field: 'age',
          type: 'number',
          operator: 'between',
          value: 25,
          valueTo: 25,
        };
        expect(matchesFilter(sampleRows[1], filter)).toBe(true); // exactly 25
      });
    });

    describe('null handling', () => {
      it('should not match null values for number operators', () => {
        const filter: FilterModel = {
          field: 'age',
          type: 'number',
          operator: 'greaterThan',
          value: 0,
        };
        expect(matchesFilter(sampleRows[6], filter)).toBe(false); // null age
      });

      it('should not match null values for "between" when lo is 0', () => {
        // Regression: `null >= 0` is truthy in JS, so the fast path used to leak null
        // values through the `between` filter when the min bound was 0.
        const filter: FilterModel = {
          field: 'age',
          type: 'number',
          operator: 'between',
          value: 0,
          valueTo: 100,
        };
        expect(matchesFilter(sampleRows[6], filter)).toBe(false); // null age
      });

      it('should not match undefined / empty / NaN values for "between"', () => {
        const filter: FilterModel = {
          field: 'qty',
          type: 'number',
          operator: 'between',
          value: 0,
          valueTo: 10,
        };
        expect(matchesFilter({ qty: undefined } as Record<string, unknown>, filter)).toBe(false);
        expect(matchesFilter({ qty: '' } as Record<string, unknown>, filter)).toBe(false);
        expect(matchesFilter({ qty: NaN } as Record<string, unknown>, filter)).toBe(false);
        expect(matchesFilter({ qty: 5 } as Record<string, unknown>, filter)).toBe(true);
      });

      it('should not match null values for "greaterThanOrEqual" when threshold is 0', () => {
        const filter: FilterModel = {
          field: 'age',
          type: 'number',
          operator: 'greaterThanOrEqual',
          value: 0,
        };
        expect(matchesFilter(sampleRows[6], filter)).toBe(false); // null age
      });
    });

    describe('blank operator for numbers', () => {
      it('should match NaN as blank', () => {
        const filter: FilterModel = {
          field: 'qty',
          type: 'number',
          operator: 'blank',
          value: '',
        };
        expect(matchesFilter({ qty: NaN } as Record<string, unknown>, filter)).toBe(true);
      });

      it('should not match valid numbers (including 0) as blank', () => {
        const filter: FilterModel = {
          field: 'qty',
          type: 'number',
          operator: 'blank',
          value: '',
        };
        expect(matchesFilter({ qty: 0 } as Record<string, unknown>, filter)).toBe(false);
        expect(matchesFilter({ qty: 42 } as Record<string, unknown>, filter)).toBe(false);
      });

      it('"notBlank" should not match NaN', () => {
        const filter: FilterModel = {
          field: 'qty',
          type: 'number',
          operator: 'notBlank',
          value: '',
        };
        expect(matchesFilter({ qty: NaN } as Record<string, unknown>, filter)).toBe(false);
        expect(matchesFilter({ qty: 0 } as Record<string, unknown>, filter)).toBe(true);
      });
    });
  });

  // #762: date-panel bounds are `YYYY-MM-DD` strings and must select whole local days.
  describe.each(['Europe/Oslo', 'America/New_York'])('matchesFilter - Date day bounds (%s)', (tz) => {
    let previousTz: string | undefined;
    beforeEach(() => {
      previousTz = process.env.TZ;
      process.env.TZ = tz;
    });
    afterEach(() => {
      if (previousTz === undefined) delete process.env.TZ;
      else process.env.TZ = previousTz;
    });

    const days = (rows: { id: number }[], filter: Omit<FilterModel, 'field' | 'type'>) =>
      filterRows(rows, [{ field: 'when', type: 'date', ...filter } as FilterModel]).map((r) => r.id);

    const localRows = () => [
      { id: 10, when: new Date(2024, 0, 10) },
      { id: 15, when: new Date(2024, 0, 15) },
      { id: 20, when: new Date(2024, 0, 20) },
    ];

    it('selects local-midnight Dates by calendar day', () => {
      expect(days(localRows(), { operator: 'greaterThanOrEqual', value: '2024-01-15' })).toEqual([15, 20]);
      expect(days(localRows(), { operator: 'lessThanOrEqual', value: '2024-01-15' })).toEqual([10, 15]);
      expect(days(localRows(), { operator: 'between', value: '2024-01-15', valueTo: '2024-01-15' })).toEqual([15]);
      expect(days(localRows(), { operator: 'greaterThan', value: '2024-01-15' })).toEqual([20]);
      expect(days(localRows(), { operator: 'lessThan', value: '2024-01-15' })).toEqual([10]);
    });

    it('includes every time of day on the upper-bound day', () => {
      const rows = [
        { id: 1, when: new Date(2024, 0, 15, 0, 0) },
        { id: 2, when: new Date(2024, 0, 15, 9, 30) },
        { id: 3, when: new Date(2024, 0, 15, 23, 59, 59, 999).toISOString() },
        { id: 4, when: new Date(2024, 0, 16, 0, 0) },
      ];
      expect(days(rows, { operator: 'lessThanOrEqual', value: '2024-01-15' })).toEqual([1, 2, 3]);
      expect(days(rows, { operator: 'between', value: '2024-01-15', valueTo: '2024-01-15' })).toEqual([1, 2, 3]);
    });

    it('treats date-only cell strings as the same calendar day', () => {
      const rows = [
        { id: 14, when: '2024-01-14' },
        { id: 15, when: '2024-01-15' },
        { id: 16, when: '2024-01-16' },
      ];
      expect(days(rows, { operator: 'between', value: '2024-01-15', valueTo: '2024-01-15' })).toEqual([15]);
      expect(days(rows, { operator: 'greaterThanOrEqual', value: '2024-01-15' })).toEqual([15, 16]);
    });

    it('keeps exact-instant bounds for epoch-ms thresholds', () => {
      const at = new Date(2024, 0, 15, 9, 30).getTime();
      const rows = [
        { id: 1, when: new Date(at) },
        { id: 2, when: new Date(at + 1) },
      ];
      expect(days(rows, { operator: 'between', value: at, valueTo: at })).toEqual([1]);
    });
  });

  it('keeps a skipped local day distinct from its neighbours (Pacific/Apia 2011-12-30)', () => {
    const previousTz = process.env.TZ;
    process.env.TZ = 'Pacific/Apia';
    try {
      const rows = [
        { id: 29, when: '2011-12-29' },
        { id: 30, when: '2011-12-30' },
        { id: 31, when: '2011-12-31' },
      ];
      const ids = (filter: Omit<FilterModel, 'field' | 'type'>) =>
        filterRows(rows, [{ field: 'when', type: 'date', ...filter } as FilterModel]).map((r) => r.id);
      for (const day of ['2011-12-29', '2011-12-30', '2011-12-31']) {
        expect(ids({ operator: 'between', value: day, valueTo: day })).toEqual([Number(day.slice(8))]);
        // Quick filter "Show only" stores the cell's exact instant.
        const at = toFilterDateTime(day);
        expect(ids({ operator: 'between', value: at, valueTo: at })).toEqual([Number(day.slice(8))]);
      }
      expect(ids({ operator: 'lessThan', value: '2011-12-31' })).toEqual([29, 30]);
      expect(ids({ operator: 'greaterThan', value: '2011-12-29' })).toEqual([30, 31]);
    } finally {
      if (previousTz === undefined) delete process.env.TZ;
      else process.env.TZ = previousTz;
    }
  });

  describe('matchesFilter - Set operators', () => {
    describe('in', () => {
      it('should match when value is in the set', () => {
        const filter: FilterModel = {
          field: 'city',
          type: 'set',
          operator: 'in',
          value: ['New York', 'Boston'],
        };
        expect(matchesFilter(sampleRows[0], filter)).toBe(true); // New York
        expect(matchesFilter(sampleRows[4], filter)).toBe(true); // Boston
        expect(matchesFilter(sampleRows[1], filter)).toBe(false); // Los Angeles
      });

      it('should handle empty set', () => {
        const filter: FilterModel = {
          field: 'city',
          type: 'set',
          operator: 'in',
          value: [],
        };
        expect(matchesFilter(sampleRows[0], filter)).toBe(false);
      });

      it('should handle single value set', () => {
        const filter: FilterModel = {
          field: 'city',
          type: 'set',
          operator: 'in',
          value: ['Chicago'],
        };
        expect(matchesFilter(sampleRows[2], filter)).toBe(true);
        expect(matchesFilter(sampleRows[0], filter)).toBe(false);
      });

      it('should include blank rows when (Blank) IS in the included set', () => {
        const filter: FilterModel = {
          field: 'city',
          type: 'set',
          operator: 'in',
          value: [BLANK_FILTER_VALUE],
        };
        // null/undefined/empty string → blank → passes
        expect(matchesFilter({ city: null }, filter)).toBe(true);
        expect(matchesFilter({ city: undefined }, filter)).toBe(true);
        expect(matchesFilter({ city: '' }, filter)).toBe(true);
        // Non-blank values are excluded
        expect(matchesFilter({ city: 'Chicago' }, filter)).toBe(false);
      });

      it('should exclude blank rows when (Blank) is NOT in the included set', () => {
        const filter: FilterModel = {
          field: 'city',
          type: 'set',
          operator: 'in',
          value: ['Chicago'],
        };
        expect(matchesFilter({ city: null }, filter)).toBe(false);
        expect(matchesFilter({ city: '' }, filter)).toBe(false);
      });
    });

    describe('notIn', () => {
      it('should match when value is not in the set', () => {
        const filter: FilterModel = {
          field: 'city',
          type: 'set',
          operator: 'notIn',
          value: ['New York', 'Boston'],
        };
        expect(matchesFilter(sampleRows[0], filter)).toBe(false); // New York
        expect(matchesFilter(sampleRows[4], filter)).toBe(false); // Boston
        expect(matchesFilter(sampleRows[1], filter)).toBe(true); // Los Angeles
      });

      it('should handle empty set (all match)', () => {
        const filter: FilterModel = {
          field: 'city',
          type: 'set',
          operator: 'notIn',
          value: [],
        };
        expect(matchesFilter(sampleRows[0], filter)).toBe(true);
      });

      it('should pass blank rows when (Blank) is NOT in the excluded set', () => {
        const filter: FilterModel = {
          field: 'city',
          type: 'set',
          operator: 'notIn',
          value: ['New York', 'Los Angeles', 'Boston'],
        };
        // (Blank) is not in the excluded list, so blank rows pass
        expect(matchesFilter({ city: null }, filter)).toBe(true);
        expect(matchesFilter({ city: undefined }, filter)).toBe(true);
        expect(matchesFilter({ city: '' }, filter)).toBe(true);
        expect(matchesFilter({}, filter)).toBe(true);
      });

      it('should exclude blank rows when (Blank) IS in the excluded set', () => {
        const filter: FilterModel = {
          field: 'city',
          type: 'set',
          operator: 'notIn',
          value: ['New York', BLANK_FILTER_VALUE],
        };
        expect(matchesFilter({ city: null }, filter)).toBe(false);
        expect(matchesFilter({ city: undefined }, filter)).toBe(false);
        expect(matchesFilter({ city: '' }, filter)).toBe(false);
        expect(matchesFilter({}, filter)).toBe(false);
        // Non-blank, non-excluded values still pass
        expect(matchesFilter({ city: 'Chicago' }, filter)).toBe(true);
      });
    });
  });

  describe('matchesFilter - Edge cases', () => {
    it('should handle special characters in text', () => {
      const rowWithSpecial = { text: 'Hello [World]! (test)' };
      const filter: FilterModel = {
        field: 'text',
        type: 'text',
        operator: 'contains',
        value: '[World]',
      };
      expect(matchesFilter(rowWithSpecial, filter)).toBe(true);
    });

    it('should handle unicode characters', () => {
      const rowWithUnicode = { name: '日本語テスト' };
      const filter: FilterModel = {
        field: 'name',
        type: 'text',
        operator: 'contains',
        value: '語',
      };
      expect(matchesFilter(rowWithUnicode, filter)).toBe(true);
    });

    it('should handle numeric strings', () => {
      const row = { value: '123' };
      const filter: FilterModel = {
        field: 'value',
        type: 'number',
        operator: 'greaterThan',
        value: 100,
      };
      expect(matchesFilter(row, filter)).toBe(true);
    });

    it('should handle boolean values as numbers', () => {
      const filter: FilterModel = {
        field: 'active',
        type: 'number',
        operator: 'equals',
        value: 'true',
      };
      // Boolean true becomes "true" string, which doesn't equal string "true" directly
      // This test shows the behavior
      expect(matchesFilter(sampleRows[0], filter)).toBe(true);
    });
  });

  describe('matchesFilter with filterValue extractor', () => {
    const arrayRows = [
      { id: 1, sellers: [{ name: 'Apple' }, { name: 'Google' }] },
      { id: 2, sellers: [{ name: 'Google' }, { name: 'Meta' }] },
      { id: 3, sellers: [{ name: 'Apple' }] },
      { id: 4, sellers: null },
      { id: 5, sellers: [] },
    ];
    const extractor = (value: unknown) => (value as { name: string }[] | null)?.map((s) => s.name) ?? [];

    it('should match "in" when ANY extracted value is in the included set', () => {
      const filter: FilterModel = { field: 'sellers', type: 'set', operator: 'in', value: ['Apple'] };
      expect(matchesFilter(arrayRows[0] as Record<string, unknown>, filter, false, extractor)).toBe(true);
      expect(matchesFilter(arrayRows[1] as Record<string, unknown>, filter, false, extractor)).toBe(false);
      expect(matchesFilter(arrayRows[2] as Record<string, unknown>, filter, false, extractor)).toBe(true);
    });

    it('should fail "in" for null/empty cell values when (Blank) is not included', () => {
      const filter: FilterModel = { field: 'sellers', type: 'set', operator: 'in', value: ['Apple'] };
      expect(matchesFilter(arrayRows[3] as Record<string, unknown>, filter, false, extractor)).toBe(false);
      expect(matchesFilter(arrayRows[4] as Record<string, unknown>, filter, false, extractor)).toBe(false);
    });

    it('should pass "in" for null/empty cell values when (Blank) IS included', () => {
      const filter: FilterModel = {
        field: 'sellers',
        type: 'set',
        operator: 'in',
        value: ['Apple', BLANK_FILTER_VALUE],
      };
      // null sellers → blank → passes because (Blank) is in the included set
      expect(matchesFilter(arrayRows[3] as Record<string, unknown>, filter, false, extractor)).toBe(true);
      // empty array sellers → blank → same
      expect(matchesFilter(arrayRows[4] as Record<string, unknown>, filter, false, extractor)).toBe(true);
    });

    it('should match "notIn" — hide row if ANY extracted value is excluded', () => {
      const filter: FilterModel = { field: 'sellers', type: 'set', operator: 'notIn', value: ['Google'] };
      // Row 0: [Apple, Google] → Google is excluded → hidden
      expect(matchesFilter(arrayRows[0] as Record<string, unknown>, filter, false, extractor)).toBe(false);
      // Row 2: [Apple] → no excluded values → passes
      expect(matchesFilter(arrayRows[2] as Record<string, unknown>, filter, false, extractor)).toBe(true);
    });

    it('should exclude "notIn" for null/empty cell values when (Blank) is excluded', () => {
      const filter: FilterModel = {
        field: 'sellers',
        type: 'set',
        operator: 'notIn',
        value: ['Apple', BLANK_FILTER_VALUE],
      };
      expect(matchesFilter(arrayRows[3] as Record<string, unknown>, filter, false, extractor)).toBe(false);
      expect(matchesFilter(arrayRows[4] as Record<string, unknown>, filter, false, extractor)).toBe(false);
    });

    it('should include "notIn" for null/empty cell values when (Blank) is NOT excluded', () => {
      const filter: FilterModel = { field: 'sellers', type: 'set', operator: 'notIn', value: ['Apple'] };
      // (Blank) is not in the excluded set, so blank rows pass
      expect(matchesFilter(arrayRows[3] as Record<string, unknown>, filter, false, extractor)).toBe(true);
      expect(matchesFilter(arrayRows[4] as Record<string, unknown>, filter, false, extractor)).toBe(true);
    });

    it('should handle single-value (non-array) extractor return', () => {
      const singleExtractor = (value: unknown) => (value as { name: string } | null)?.name;
      const row = { id: 1, seller: { name: 'Apple' } };
      const filter: FilterModel = { field: 'seller', type: 'set', operator: 'in', value: ['Apple'] };
      expect(matchesFilter(row as Record<string, unknown>, filter, false, singleExtractor)).toBe(true);
    });

    it('should use extractor for text operators when provided', () => {
      // "contains" should use the extractor so virtual columns work correctly
      const textExtractor = (_value: unknown, row: Record<string, unknown>) =>
        ((row.sellers as { name: string }[] | null) ?? []).map((s) => s.name).join(', ');
      const filter: FilterModel = { field: 'sellers', type: 'text', operator: 'contains', value: 'Apple' };
      expect(matchesFilter(arrayRows[0] as Record<string, unknown>, filter, false, textExtractor)).toBe(true);
      expect(matchesFilter(arrayRows[1] as Record<string, unknown>, filter, false, textExtractor)).toBe(false);
    });

    it('should use extractor for numeric operators (virtual columns)', () => {
      // Simulates a virtual column like "qty-BBL" where the field doesn't exist on the row
      const rows = [
        { id: 1, items: [{ qty: 10 }, { qty: 20 }] },
        { id: 2, items: [{ qty: 5 }] },
        { id: 3, items: [] },
      ];
      const qtyExtractor = (_value: unknown, row: Record<string, unknown>) => {
        const items = row.items as { qty: number }[];
        return items.reduce((sum, i) => sum + i.qty, 0) || '';
      };

      // between: should match row 1 (30) but not row 2 (5) or row 3 ('')
      const betweenFilter: FilterModel = {
        field: 'totalQty',
        type: 'number',
        operator: 'between',
        value: 20,
        valueTo: 50,
      };
      expect(matchesFilter(rows[0] as Record<string, unknown>, betweenFilter, false, qtyExtractor)).toBe(true);
      expect(matchesFilter(rows[1] as Record<string, unknown>, betweenFilter, false, qtyExtractor)).toBe(false);
      expect(matchesFilter(rows[2] as Record<string, unknown>, betweenFilter, false, qtyExtractor)).toBe(false);

      // greaterThan: should match row 1 (30) but not row 2 (5)
      const gtFilter: FilterModel = { field: 'totalQty', type: 'number', operator: 'greaterThan', value: 10 };
      expect(matchesFilter(rows[0] as Record<string, unknown>, gtFilter, false, qtyExtractor)).toBe(true);
      expect(matchesFilter(rows[1] as Record<string, unknown>, gtFilter, false, qtyExtractor)).toBe(false);
    });

    it('should use extractor for blank/notBlank operators', () => {
      const rows = [
        { id: 1, items: [{ qty: 10 }] },
        { id: 2, items: [] },
      ];
      const qtyExtractor = (_value: unknown, row: Record<string, unknown>) => {
        const items = row.items as { qty: number }[];
        return items.reduce((sum, i) => sum + i.qty, 0) || '';
      };

      const blankFilter: FilterModel = { field: 'totalQty', type: 'number', operator: 'blank', value: '' };
      expect(matchesFilter(rows[0] as Record<string, unknown>, blankFilter, false, qtyExtractor)).toBe(false);
      expect(matchesFilter(rows[1] as Record<string, unknown>, blankFilter, false, qtyExtractor)).toBe(true);

      const notBlankFilter: FilterModel = { field: 'totalQty', type: 'number', operator: 'notBlank', value: '' };
      expect(matchesFilter(rows[0] as Record<string, unknown>, notBlankFilter, false, qtyExtractor)).toBe(true);
      expect(matchesFilter(rows[1] as Record<string, unknown>, notBlankFilter, false, qtyExtractor)).toBe(false);
    });
  });

  describe('compileFilters', () => {
    it('combines filters with AND logic into one predicate', () => {
      const match = compileFilters([
        { field: 'age', type: 'number', operator: 'greaterThan', value: 26 },
        { field: 'city', type: 'text', operator: 'equals', value: 'new york' },
      ]);
      expect(sampleRows.filter(match).map((r) => r.name)).toEqual(['Alice', 'Diana']);
    });

    it('honours caseSensitive and per-field extractors', () => {
      expect(
        compileFilters([{ field: 'name', type: 'text', operator: 'equals', value: 'alice' }], true)(sampleRows[0]),
      ).toBe(false);
      const extractors = new Map([['name', (_v: unknown, row: Record<string, unknown>) => `x${row.name}`]]);
      const match = compileFilters(
        [{ field: 'name', type: 'text', operator: 'equals', value: 'xBob' }],
        false,
        extractors,
      );
      expect(sampleRows.filter(match).map((r) => r.name)).toEqual(['Bob']);
    });
  });

  describe('filterRows', () => {
    it('should return all rows when no filters applied', () => {
      const result = filterRows(sampleRows, []);
      expect(result.length).toBe(sampleRows.length);
    });

    it('should apply single filter', () => {
      const filters: FilterModel[] = [{ field: 'age', type: 'number', operator: 'greaterThan', value: 30 }];
      const result = filterRows(sampleRows, filters);
      expect(result.length).toBe(2); // Charlie (35) and Eve (40)
    });

    it('should apply multiple filters with AND logic', () => {
      const filters: FilterModel[] = [
        { field: 'age', type: 'number', operator: 'greaterThanOrEqual', value: 25 },
        { field: 'active', type: 'text', operator: 'equals', value: 'true' },
      ];
      const result = filterRows(sampleRows, filters);
      // Alice (30, true), Charlie (35, true), Eve (40, true)
      expect(result.length).toBe(3);
    });

    it('should combine text and number filters', () => {
      const filters: FilterModel[] = [
        { field: 'name', type: 'text', operator: 'contains', value: 'ia' },
        { field: 'age', type: 'number', operator: 'lessThan', value: 30 },
      ];
      const result = filterRows(sampleRows, filters);
      // Diana (28) - has 'ia' and age < 30
      expect(result.length).toBe(1);
      expect(result[0].name).toBe('Diana');
    });

    it('should return empty array when no rows match', () => {
      const filters: FilterModel[] = [{ field: 'age', type: 'number', operator: 'greaterThan', value: 100 }];
      const result = filterRows(sampleRows, filters);
      expect(result.length).toBe(0);
    });

    it('should pass rows matched by keep through every filter, in order', () => {
      const placeholder: Record<string, unknown> = { __loading: true, __index: 1 };
      const rows: Record<string, unknown>[] = [sampleRows[0], placeholder, sampleRows[2]];
      const single: FilterModel[] = [{ field: 'name', type: 'text', operator: 'equals', value: 'Alice' }];
      const multi: FilterModel[] = [...single, { field: 'age', type: 'number', operator: 'greaterThan', value: 1 }];
      const keep = (row: Record<string, unknown>) => row.__loading === true;

      expect(filterRows(rows, single, false, undefined, keep)).toEqual([sampleRows[0], placeholder]);
      expect(filterRows(rows, multi, false, undefined, keep)).toEqual([sampleRows[0], placeholder]);
      expect(filterRows(rows, single)).toEqual([sampleRows[0]]);
    });

    it('should preserve row references', () => {
      const filters: FilterModel[] = [{ field: 'name', type: 'text', operator: 'equals', value: 'Alice' }];
      const result = filterRows(sampleRows, filters);
      expect(result[0]).toBe(sampleRows[0]);
    });

    it('should use filterValues map for array-valued columns', () => {
      const rows = [
        { id: 1, tags: [{ label: 'A' }, { label: 'B' }] },
        { id: 2, tags: [{ label: 'C' }] },
        { id: 3, tags: [{ label: 'A' }, { label: 'C' }] },
      ];
      const extractor = (value: unknown) => (value as { label: string }[] | null)?.map((t) => t.label) ?? [];
      const filterValues = new Map([['tags', extractor]]);
      const filters: FilterModel[] = [{ field: 'tags', type: 'set', operator: 'in', value: ['A'] }];
      const result = filterRows(rows, filters, false, filterValues);
      expect(result).toHaveLength(2);
      expect(result.map((r) => r.id)).toEqual([1, 3]);
    });

    it('should combine filterValues with regular filters', () => {
      const rows = [
        { id: 1, name: 'Alice', tags: [{ label: 'A' }] },
        { id: 2, name: 'Bob', tags: [{ label: 'A' }, { label: 'B' }] },
        { id: 3, name: 'Charlie', tags: [{ label: 'B' }] },
      ];
      const filterValues = new Map([
        ['tags', (value: unknown) => (value as { label: string }[])?.map((t) => t.label) ?? []],
      ]);
      const filters: FilterModel[] = [
        { field: 'tags', type: 'set', operator: 'in', value: ['A'] },
        { field: 'name', type: 'text', operator: 'contains', value: 'ob' },
      ];
      const result = filterRows(rows, filters, false, filterValues);
      expect(result).toHaveLength(1);
      expect(result[0].name).toBe('Bob');
    });

    it('should use filterValues for numeric operators on virtual columns', () => {
      const rows = [
        { id: 1, movements: [{ qty: 100 }, { qty: 200 }] },
        { id: 2, movements: [{ qty: 50 }] },
        { id: 3, movements: [] },
      ];
      const qtyExtractor = (_value: unknown, row: Record<string, unknown>) => {
        const movements = row.movements as { qty: number }[];
        return movements.reduce((sum, m) => sum + m.qty, 0) || '';
      };
      const filterValues = new Map([['totalQty', qtyExtractor]]);
      const filters: FilterModel[] = [
        { field: 'totalQty', type: 'number', operator: 'between', value: 100, valueTo: 500 },
      ];
      const result = filterRows(rows, filters, false, filterValues);
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe(1); // 300 is between 100 and 500
    });
  });

  describe('computeFilterCacheKey', () => {
    it('should generate consistent key for same filters', () => {
      const filters: FilterModel[] = [{ field: 'name', type: 'text', operator: 'contains', value: 'test' }];
      const key1 = computeFilterCacheKey(filters);
      const key2 = computeFilterCacheKey(filters);
      expect(key1).toBe(key2);
    });

    it('should generate different keys for different filters', () => {
      const filters1: FilterModel[] = [{ field: 'name', type: 'text', operator: 'contains', value: 'test' }];
      const filters2: FilterModel[] = [{ field: 'name', type: 'text', operator: 'contains', value: 'other' }];
      expect(computeFilterCacheKey(filters1)).not.toBe(computeFilterCacheKey(filters2));
    });

    it('should generate different keys for different operators', () => {
      const filters1: FilterModel[] = [{ field: 'name', type: 'text', operator: 'contains', value: 'test' }];
      const filters2: FilterModel[] = [{ field: 'name', type: 'text', operator: 'equals', value: 'test' }];
      expect(computeFilterCacheKey(filters1)).not.toBe(computeFilterCacheKey(filters2));
    });

    it('should include valueTo for between operator', () => {
      const filters1: FilterModel[] = [{ field: 'age', type: 'number', operator: 'between', value: 10, valueTo: 20 }];
      const filters2: FilterModel[] = [{ field: 'age', type: 'number', operator: 'between', value: 10, valueTo: 30 }];
      expect(computeFilterCacheKey(filters1)).not.toBe(computeFilterCacheKey(filters2));
    });

    it('should handle empty filter array', () => {
      const key = computeFilterCacheKey([]);
      expect(key).toBe('[]');
    });

    it('should handle multiple filters in consistent order', () => {
      const filters: FilterModel[] = [
        { field: 'a', type: 'text', operator: 'contains', value: '1' },
        { field: 'b', type: 'text', operator: 'contains', value: '2' },
      ];
      const key = computeFilterCacheKey(filters);
      expect(key).toContain('"field":"a"');
      expect(key).toContain('"field":"b"');
    });
  });

  describe('getUniqueValues', () => {
    it('should extract unique values from field', () => {
      const values = getUniqueValues(sampleRows, 'city');
      // Should include all non-null cities
      expect(values).toContain('New York');
      expect(values).toContain('Los Angeles');
      expect(values).toContain('Chicago');
      expect(values).toContain('Boston');
      expect(values).toContain('Miami');
    });

    it('should represent null/undefined/empty-string values as (Blank) sentinel', () => {
      const values = getUniqueValues(sampleRows, 'city');
      expect(values).not.toContain(null);
      expect(values).not.toContain(undefined);
      // Row 6 has city: null → should produce a (Blank) entry
      expect(values).toContain(BLANK_FILTER_VALUE);
    });

    it('should return sorted values (strings)', () => {
      const values = getUniqueValues(sampleRows, 'city') as string[];
      const sorted = [...values].sort((a, b) => a.localeCompare(b));
      expect(values).toEqual(sorted);
    });

    it('should return sorted values (numbers)', () => {
      const values = getUniqueValues(sampleRows, 'age');
      // Numeric values are present
      expect(values).toContain(22);
      expect(values).toContain(25);
      expect(values).toContain(28);
      expect(values).toContain(30);
      expect(values).toContain(35);
      expect(values).toContain(40);
      // Row 7 has age: null → (Blank) sentinel
      expect(values).toContain(BLANK_FILTER_VALUE);
    });

    it('should handle duplicates', () => {
      const values = getUniqueValues(sampleRows, 'city');
      const nyCount = values.filter((v) => v === 'New York').length;
      expect(nyCount).toBe(1); // Alice and Diana both have 'New York'
    });

    it('should handle boolean values', () => {
      const values = getUniqueValues(sampleRows, 'active');
      expect(values).toContain(true);
      expect(values).toContain(false);
      // Row 7 has active: null → (Blank) sentinel
      expect(values).toContain(BLANK_FILTER_VALUE);
    });

    it('should return (Blank) only for non-existent field', () => {
      const values = getUniqueValues(sampleRows, 'nonExistent');
      // Every row has undefined for this field → all blank
      expect(values).toEqual([BLANK_FILTER_VALUE]);
    });

    it('should handle empty rows array', () => {
      const values = getUniqueValues([], 'any');
      expect(values).toEqual([]);
    });

    it('should treat empty strings as blank', () => {
      const rows = [
        { id: 1, status: 'active' },
        { id: 2, status: '' },
        { id: 3, status: 'inactive' },
        { id: 4, status: null },
      ];
      const values = getUniqueValues(rows, 'status');
      expect(values).toContain('active');
      expect(values).toContain('inactive');
      expect(values).toContain(BLANK_FILTER_VALUE);
      expect(values).not.toContain('');
      expect(values).not.toContain(null);
      expect(values).toHaveLength(3);
    });

    it('should include (Blank) sentinel when filterValue extractor yields empty results', () => {
      const rows = [
        { id: 1, sellers: [{ name: 'Apple' }, { name: 'Google' }] },
        { id: 2, sellers: [{ name: 'Google' }, { name: 'Meta' }] },
        { id: 3, sellers: null },
      ];
      const extractor = (value: unknown) => (value as { name: string }[] | null)?.map((s) => s.name) ?? [];
      const values = getUniqueValues(rows, 'sellers', extractor);
      expect(values).toContain(BLANK_FILTER_VALUE);
      expect(values).toEqual(expect.arrayContaining(['Apple', 'Google', 'Meta', BLANK_FILTER_VALUE]));
      expect(values).toHaveLength(4);
    });

    it('should flatten array values when filterValue extractor is provided', () => {
      const rows = [
        { id: 1, sellers: [{ name: 'Apple' }, { name: 'Google' }] },
        { id: 2, sellers: [{ name: 'Google' }, { name: 'Meta' }] },
      ];
      const extractor = (value: unknown) => (value as { name: string }[] | null)?.map((s) => s.name) ?? [];
      const values = getUniqueValues(rows, 'sellers', extractor);
      expect(values).toEqual(['Apple', 'Google', 'Meta']);
    });

    it('should deduplicate flattened values from filterValue extractor', () => {
      const rows = [
        { id: 1, tags: ['a', 'b'] },
        { id: 2, tags: ['b', 'c'] },
      ];
      const extractor = (value: unknown) => value as string[];
      const values = getUniqueValues(rows, 'tags', extractor);
      expect(values).toEqual(['a', 'b', 'c']);
    });

    it('should handle single-value (non-array) return from filterValue extractor', () => {
      const rows = [
        { id: 1, seller: { name: 'Apple' } },
        { id: 2, seller: { name: 'Google' } },
        { id: 3, seller: { name: 'Apple' } },
      ];
      const extractor = (value: unknown) => (value as { name: string })?.name;
      const values = getUniqueValues(rows, 'seller', extractor);
      expect(values).toEqual(['Apple', 'Google']);
    });

    it('should skip null extracted values from filterValue extractor', () => {
      const rows = [
        { id: 1, data: [1, null, 2] },
        { id: 2, data: null },
      ];
      const extractor = (value: unknown) => value as unknown[] | null;
      const values = getUniqueValues(rows, 'data', extractor);
      // null row → extractor returns null → hasBlank, plus [1, null, 2] → null skipped
      expect(values).toContain(BLANK_FILTER_VALUE);
      expect(values).toContain(1);
      expect(values).toContain(2);
      expect(values).toHaveLength(3);
    });

    // #548: the filter panel formats each value with the row it came from.
    it('records the first row each value was seen in', () => {
      const rows = [
        { id: 1, city: 'NYC' },
        { id: 2, city: 'LA' },
        { id: 3, city: 'NYC' },
        { id: 4, city: null },
      ];
      const rowsByValue = new Map<unknown, (typeof rows)[number]>();
      getUniqueValues(rows, 'city', undefined, rowsByValue);
      expect(rowsByValue.get('NYC')).toBe(rows[0]);
      expect(rowsByValue.get('LA')).toBe(rows[1]);
      expect(rowsByValue.has(BLANK_FILTER_VALUE)).toBe(false);
    });

    it('records rows for values produced by a filterValue extractor', () => {
      const rows = [
        { id: 1, tags: ['a', 'b'] },
        { id: 2, tags: ['b', 'c'] },
        { id: 3, tags: 'd' },
      ];
      const rowsByValue = new Map<unknown, (typeof rows)[number]>();
      getUniqueValues(rows, 'tags', (value) => value, rowsByValue);
      expect(rowsByValue.get('b')).toBe(rows[0]);
      expect(rowsByValue.get('c')).toBe(rows[1]);
      expect(rowsByValue.get('d')).toBe(rows[2]);
    });
  });

  describe('normalizeValuesHandlerResult', () => {
    it('returns plain values untouched and no labels', () => {
      expect(normalizeValuesHandlerResult(['a', 1, 0, false], true)).toEqual({
        values: ['a', 1, 0, false],
        labels: undefined,
      });
    });

    it('unwraps { value, label } options into values and a label map', () => {
      const { values, labels } = normalizeValuesHandlerResult(
        [{ value: 'd1', label: 'Engineering' }, 'plain', { value: 'd2', label: 'Sales' }],
        true,
      );
      expect(values).toEqual(['d1', 'plain', 'd2']);
      expect(labels).toEqual(
        new Map<unknown, string>([
          ['d1', 'Engineering'],
          ['d2', 'Sales'],
        ]),
      );
    });

    it('treats objects without a string label as plain values', () => {
      const obj = { value: 1, label: 2 };
      const date = new Date(0);
      expect(normalizeValuesHandlerResult([obj, date], true)).toEqual({ values: [obj, date], labels: undefined });
    });

    // PR #553: blanks must use the sentinel the set predicate matches blank cells against.
    it('maps null, undefined and empty-string values onto BLANK_FILTER_VALUE, keeping the first label', () => {
      const { values, labels } = normalizeValuesHandlerResult(
        ['Oslo', { value: null, label: 'Unassigned' }, undefined, { value: '', label: 'Empty' }],
        true,
      );
      expect(values).toEqual(['Oslo', BLANK_FILTER_VALUE]);
      expect(labels).toEqual(new Map([[BLANK_FILTER_VALUE, 'Unassigned']]));
    });

    it('keeps an empty string as a real value when the column has an extractor', () => {
      const { values } = normalizeValuesHandlerResult([null, ''], false);
      expect(values).toEqual([BLANK_FILTER_VALUE, '']);
    });
  });

  describe('getUniqueValuesBatch', () => {
    it('should extract unique values for multiple fields in a single pass', () => {
      const rows = [
        { id: 1, city: 'NYC', dept: 'Eng' },
        { id: 2, city: 'LA', dept: 'Sales' },
        { id: 3, city: 'NYC', dept: 'Sales' },
      ];
      const result = getUniqueValuesBatch(rows, [{ field: 'city' }, { field: 'dept' }]);
      expect(result.get('city')).toEqual(['LA', 'NYC']);
      expect(result.get('dept')).toEqual(['Eng', 'Sales']);
    });

    it('should handle filterValue extractors in batch', () => {
      const rows = [
        { id: 1, tags: [{ label: 'A' }, { label: 'B' }] },
        { id: 2, tags: [{ label: 'B' }, { label: 'C' }] },
        { id: 3, tags: null },
      ];
      const extractor = (value: unknown) => (value as { label: string }[] | null)?.map((t) => t.label) ?? [];
      const result = getUniqueValuesBatch(rows, [{ field: 'tags', filterValue: extractor }]);
      const values = result.get('tags')!;
      expect(values).toContain('A');
      expect(values).toContain('B');
      expect(values).toContain('C');
      expect(values).toContain(BLANK_FILTER_VALUE);
      expect(values).toHaveLength(4);
    });

    it('should produce same results as individual getUniqueValues calls', () => {
      const rows = [
        { id: 1, name: 'Alice', city: 'NYC' },
        { id: 2, name: 'Bob', city: null },
        { id: 3, name: 'Alice', city: 'LA' },
      ];
      const batch = getUniqueValuesBatch(rows, [{ field: 'name' }, { field: 'city' }]);
      expect(batch.get('name')).toEqual(getUniqueValues(rows, 'name'));
      expect(batch.get('city')).toEqual(getUniqueValues(rows, 'city'));
    });
  });

  describe('Performance', () => {
    it('should filter 10K rows in under 10ms', () => {
      // Generate 10K rows
      const largeData = Array.from({ length: 10000 }, (_, i) => ({
        id: i,
        name: `User ${i}`,
        age: 20 + (i % 50),
        city: ['New York', 'LA', 'Chicago', 'Boston', 'Miami'][i % 5],
      }));

      const filters: FilterModel[] = [
        { field: 'age', type: 'number', operator: 'greaterThan', value: 40 },
        { field: 'name', type: 'text', operator: 'contains', value: '5' },
      ];

      const start = performance.now();
      const result = filterRows(largeData, filters);
      const elapsed = performance.now() - start;

      expect(elapsed).toBeLessThan(50); // Allow some slack for CI / slower systems
      expect(result.length).toBeGreaterThan(0);
    });

    it('should efficiently filter with set operator on large dataset', () => {
      const largeData = Array.from({ length: 10000 }, (_, i) => ({
        id: i,
        city: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'][i % 10],
      }));

      const filters: FilterModel[] = [
        {
          field: 'city',
          type: 'set',
          operator: 'in',
          value: ['A', 'B', 'C'],
        },
      ];

      const start = performance.now();
      const result = filterRows(largeData, filters);
      const elapsed = performance.now() - start;

      expect(elapsed).toBeLessThan(50); // Allow some slack for CI / slower systems
      expect(result.length).toBe(3000); // 30% of 10K
    });
  });
});

describe('FilterConfig async handlers', () => {
  describe('FilterHandler type', () => {
    it('should accept sync filter handler', () => {
      // Type check: sync handler returns array directly
      const syncHandler = (filters: FilterModel[], rows: unknown[]): unknown[] => {
        if (filters.length === 0) return rows;
        // Simulate filtering
        return rows.filter(() => true);
      };

      const result = syncHandler([], [{ id: 1 }, { id: 2 }]);
      expect(Array.isArray(result)).toBe(true);
      expect(result).toHaveLength(2);
    });

    it('should accept async filter handler', async () => {
      // Type check: async handler returns Promise
      const asyncHandler = async (filters: FilterModel[], rows: unknown[]): Promise<unknown[]> => {
        // Simulate server delay
        await new Promise((r) => setTimeout(r, 10));
        if (filters.length === 0) return rows;
        return rows.slice(0, 1); // Simulated filtered result
      };

      const result = await asyncHandler(
        [{ field: 'name', type: 'text', operator: 'contains', value: 'A' }],
        [{ id: 1 }, { id: 2 }],
      );
      expect(Array.isArray(result)).toBe(true);
      expect(result).toHaveLength(1);
    });
  });

  describe('FilterValuesHandler type', () => {
    it('should accept async values handler', async () => {
      // Type check: values handler returns Promise of unique values
      const valuesHandler = async (field: string): Promise<unknown[]> => {
        await new Promise((r) => setTimeout(r, 10));
        if (field === 'department') {
          return ['Engineering', 'Marketing', 'Sales'];
        }
        return [];
      };

      const result = await valuesHandler('department');
      expect(result).toEqual(['Engineering', 'Marketing', 'Sales']);
    });
  });
});

// #region FilteringPlugin class tests

describe('FilteringPlugin class', () => {
  function createGridMock(rows: Record<string, unknown>[] = [], columns: any[] = []) {
    const gridEl = document.createElement('tbw-grid');
    const container = document.createElement('div');
    gridEl.appendChild(container);
    document.body.appendChild(gridEl);

    return {
      rows,
      sourceRows: rows,
      _columns: columns,
      _visibleColumns: columns,
      _focusRow: 0,
      _focusCol: 0,
      effectiveConfig: { filterable: true },
      gridConfig: {},
      getPlugin: () => undefined,
      query: () => [],
      queryPlugins: () => [],
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => true),
      requestRender: vi.fn(),
      registerStyles: vi.fn(),
      unregisterStyles: vi.fn(),
      children: [container],
      querySelectorAll: gridEl.querySelectorAll.bind(gridEl),
      querySelector: gridEl.querySelector.bind(gridEl),
      clientWidth: 800,
      classList: gridEl.classList,
      ownerDocument: document,
      tagName: 'TBW-GRID',
      closest: () => null,
      style: gridEl.style,
      _hostElement: gridEl,
      // Clean up when done
      _cleanup: () => gridEl.remove(),
    };
  }

  /** A grid mock that has the `name` and `age` columns: column state restores filters of existing columns only (#766). */
  function createRestoreGridMock(rows?: Record<string, unknown>[]) {
    const grid = createGridMock(rows);
    Object.assign(grid.effectiveConfig, { columns: [{ field: 'name' }, { field: 'age' }] });
    return grid;
  }

  it('should have correct plugin name', () => {
    const plugin = new FilteringPlugin();
    expect(plugin.name).toBe('filtering');
  });

  it('should have default config values', () => {
    const plugin = new FilteringPlugin();
    const grid = createGridMock();
    plugin.attach(grid as any);

    // Plugin is instantiated with defaults
    expect(plugin.getFilters()).toEqual([]);
    grid._cleanup();
  });

  it('should set and get a filter', () => {
    const plugin = new FilteringPlugin();
    const grid = createGridMock();
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'Alice' });
    const filter = plugin.getFilter('name');
    expect(filter).toBeDefined();
    expect(filter?.field).toBe('name');
    expect(filter?.operator).toBe('contains');
    expect(filter?.value).toBe('Alice');
    grid._cleanup();
  });

  it('ignores superseded async filterHandler responses', async () => {
    let resolveFirst!: (rows: unknown[]) => void;
    let resolveSecond!: (rows: unknown[]) => void;
    const filterHandler = vi
      .fn<(_: unknown[], __: unknown[]) => Promise<unknown[]>>()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve;
          }),
      );
    const plugin = new FilteringPlugin({ filterHandler });
    const grid = createGridMock();
    plugin.attach(grid as any);

    plugin.clearAllFilters();
    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'Carol' });

    resolveSecond([{ id: 2, name: 'Carol' }]);
    await Promise.resolve();
    expect(grid.rows).toEqual([{ id: 2, name: 'Carol' }]);

    resolveFirst([{ id: 1, name: 'Alice' }]);
    await Promise.resolve();
    expect(grid.rows).toEqual([{ id: 2, name: 'Carol' }]);
    grid._cleanup();
  });

  it('clears aria-busy when an async filterHandler rejects', async () => {
    const plugin = new FilteringPlugin({ filterHandler: () => Promise.reject(new Error('unavailable')) });
    const grid = createGridMock();
    plugin.attach(grid as any);

    plugin.clearAllFilters();
    expect(grid._hostElement.hasAttribute('aria-busy')).toBe(true);
    await Promise.resolve();

    expect(grid._hostElement.hasAttribute('aria-busy')).toBe(false);
    grid._cleanup();
  });

  it('discards a pending filterHandler result after source rows change', async () => {
    let resolveHandler!: (rows: unknown[]) => void;
    const originalRows = [{ id: 1, name: 'Alice' }];
    const replacementRows = [{ id: 2, name: 'Dave' }];
    const plugin = new FilteringPlugin({
      filterHandler: () =>
        new Promise((resolve) => {
          resolveHandler = resolve;
        }),
    });
    const grid = createGridMock(originalRows);
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'A' });
    expect(grid._hostElement.hasAttribute('aria-busy')).toBe(true);

    grid.rows = replacementRows;
    grid.sourceRows = replacementRows;
    resolveHandler([originalRows[0]]);
    await Promise.resolve();

    expect(grid.rows).toBe(replacementRows);
    expect(grid._hostElement.hasAttribute('aria-busy')).toBe(false);
    grid._cleanup();
  });

  it('discards a pending filterHandler result after filters are cleared', async () => {
    let resolveHandler!: (rows: unknown[]) => void;
    let callCount = 0;
    const plugin = new FilteringPlugin({
      filterHandler: () =>
        ++callCount === 1
          ? new Promise((resolve) => {
              resolveHandler = resolve;
            })
          : [],
    });
    const grid = createGridMock([{ id: 1, name: 'Alice' }]);
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'A' });
    plugin.setFilterModel([]);

    resolveHandler([{ id: 1, name: 'Alice' }]);
    await Promise.resolve();

    expect(callCount).toBe(2);
    expect(grid.rows).toEqual([]);
    expect(grid._hostElement.hasAttribute('aria-busy')).toBe(false);
    grid._cleanup();
  });

  it('discards a pending filterHandler result after column-state restoration', async () => {
    const resolveHandlers: Array<(rows: unknown[]) => void> = [];
    const originalRows = [{ id: 1, name: 'Alice' }];
    const filterHandler = vi.fn<(_: FilterModel[], __: unknown[]) => Promise<unknown[]>>(
      () =>
        new Promise<unknown[]>((resolve) => {
          resolveHandlers.push(resolve);
        }),
    );
    const plugin = new FilteringPlugin({
      trackColumnState: true,
      filterHandler,
    });
    const grid = createRestoreGridMock(originalRows);
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'A' });
    plugin.applyColumnState('name', {
      field: 'name',
      order: 1,
      visible: true,
      filter: { type: 'text', operator: 'contains', value: 'Carol' },
    });
    plugin.onColumnStateOrderApplied();

    expect(filterHandler).toHaveBeenCalledTimes(2);
    expect(filterHandler.mock.calls[1][0]).toEqual([
      { field: 'name', type: 'text', operator: 'contains', value: 'Carol' },
    ]);

    resolveHandlers[0]([{ id: 3, name: 'stale' }]);
    await Promise.resolve();
    expect(grid.rows).toBe(originalRows);

    resolveHandlers[1]([{ id: 2, name: 'Carol' }]);
    await Promise.resolve();

    expect(grid.rows).toEqual([{ id: 2, name: 'Carol' }]);
    expect(grid._hostElement.hasAttribute('aria-busy')).toBe(false);
    grid._cleanup();
  });

  describe('context-menu slot (#922)', () => {
    type Item = { id: string; label: string; subMenu?: Item[]; action: () => void };
    const columns = [{ field: 'name' }, { field: 'age' }];
    const menuFor = (plugin: FilteringPlugin, field: string) =>
      plugin.handleQuery({
        type: 'getContextMenuItems',
        context: { isHeader: true, column: { field }, field },
      }) as Item[] | undefined;

    it('contributes nothing while no filter is active', () => {
      const plugin = new FilteringPlugin();
      const grid = createGridMock([], columns);
      plugin.attach(grid as any);

      expect(menuFor(plugin, 'name')).toBeUndefined();
      grid._cleanup();
    });

    it('renders a lone applicable clear action inline', () => {
      const plugin = new FilteringPlugin();
      const grid = createGridMock([], columns);
      plugin.attach(grid as any);
      plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'A' });

      // This column holds the only filter → "clear all" would be identical, so only "Clear Filter".
      expect(menuFor(plugin, 'name')?.map((i) => i.id)).toEqual(['filtering/clear-column-filter']);
      // Another column is filtered → only "Clear All Filters" applies here.
      expect(menuFor(plugin, 'age')?.map((i) => i.id)).toEqual(['filtering/clear-all-filters']);
      grid._cleanup();
    });

    it('nests both clear actions under one Clear Filters slot when both apply', () => {
      const plugin = new FilteringPlugin();
      const grid = createGridMock([], columns);
      plugin.attach(grid as any);
      plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'A' });
      plugin.setFilter('age', { type: 'number', operator: 'greaterThan', value: 30 });

      const items = menuFor(plugin, 'name') as Item[];
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ id: 'filtering/clear-filters', label: 'Clear Filters' });
      expect(items[0].subMenu?.map((i) => i.id)).toEqual([
        'filtering/clear-column-filter',
        'filtering/clear-all-filters',
      ]);

      items[0].subMenu?.[0].action();
      expect(plugin.isFieldFiltered('name')).toBe(false);
      expect(plugin.isFieldFiltered('age')).toBe(true);
      grid._cleanup();
    });
  });

  describe('type-level filterPanelRenderer (#953)', () => {
    const tagCol = { field: 'tags', type: 'tag' };
    const openPanel = (grid: ReturnType<typeof createGridMock>, plugin: FilteringPlugin) => {
      const button = document.createElement('button');
      grid._hostElement.appendChild(button);
      plugin['toggleFilterPanel']('tags', tagCol as any, button);
      return document.body.querySelector(':scope > .tbw-filter-panel') as HTMLElement;
    };
    const renderInto = (text: string) =>
      vi.fn((panel: HTMLElement) => {
        panel.append(Object.assign(document.createElement('div'), { className: 'custom', textContent: text }));
      });

    it('falls back to the framework adapter type default, passing the owning grid', () => {
      const plugin = new FilteringPlugin();
      const grid = createGridMock([{ tags: 'a' }], [tagCol]);
      const adapterRenderer = renderInto('adapter');
      const getTypeDefault = vi.fn(() => ({ filterPanelRenderer: adapterRenderer }));
      Object.assign(grid, { __frameworkAdapter: { getTypeDefault } });
      plugin.attach(grid as any);

      const panel = openPanel(grid, plugin);
      expect(getTypeDefault).toHaveBeenCalledWith('tag', grid._hostElement);
      expect(adapterRenderer).toHaveBeenCalledWith(panel, expect.objectContaining({ field: 'tags' }));
      expect(panel.querySelector('.custom')?.textContent).toBe('adapter');

      plugin['closeFilterPanel']();
      grid._cleanup();
    });

    it('prefers the gridConfig type default over the adapter one', () => {
      const plugin = new FilteringPlugin();
      const grid = createGridMock([{ tags: 'a' }], [tagCol]);
      const gridRenderer = renderInto('grid');
      const adapterRenderer = renderInto('adapter');
      Object.assign(grid.effectiveConfig, { typeDefaults: { tag: { filterPanelRenderer: gridRenderer } } });
      Object.assign(grid, { __frameworkAdapter: { getTypeDefault: () => ({ filterPanelRenderer: adapterRenderer }) } });
      plugin.attach(grid as any);

      const panel = openPanel(grid, plugin);
      expect(panel.querySelector('.custom')?.textContent).toBe('grid');
      expect(adapterRenderer).not.toHaveBeenCalled();

      plugin['closeFilterPanel']();
      grid._cleanup();
    });
  });

  describe('context-menu slots (#919)', () => {
    type Item = {
      id: string;
      label: string;
      title?: string;
      separator?: boolean;
      subMenu?: Item[];
      subPanel?: (container: HTMLElement, ctx: { close(): void; back(): void }) => void | (() => void);
      action: () => void;
    };
    const rows = [{ name: 'Acme' }, { name: 'Beta' }, { name: '' }];
    const nameCol = { field: 'name' };
    const headerMenu = (plugin: FilteringPlugin, column: Record<string, unknown> = nameCol) =>
      plugin.handleQuery({
        type: 'getContextMenuItems',
        context: { isHeader: true, column, field: column.field, rowIndex: -1, row: null },
      }) as Item[] | undefined;
    const cellMenu = (
      plugin: FilteringPlugin,
      row: Record<string, unknown>,
      column: Record<string, unknown> = nameCol,
    ) =>
      plugin.handleQuery({
        type: 'getContextMenuItems',
        context: { isHeader: false, column, field: column.field, rowIndex: 0, row, value: row[column.field as string] },
      }) as Item[] | undefined;
    const setup = (config: ConstructorParameters<typeof FilteringPlugin>[0] = { showInContextMenu: true }) => {
      const plugin = new FilteringPlugin(config);
      const grid = createGridMock(rows, [nameCol]);
      plugin.attach(grid as any);
      return { plugin, grid };
    };
    const childIds = (items: Item[] | undefined) => items?.[0].subMenu?.map((i) => (i.separator ? '---' : i.id));

    it('contributes nothing to cells by default, and no header panel slot', () => {
      const { plugin, grid } = setup({});
      expect(cellMenu(plugin, rows[0])).toBeUndefined();
      plugin.setFilter('name', { type: 'set', operator: 'notIn', value: ['Beta'] });
      expect(headerMenu(plugin)?.map((i) => i.id)).toEqual(['filtering/clear-column-filter']);
      grid._cleanup();
    });

    it('honours per-target options', () => {
      const { plugin, grid } = setup({ showInContextMenu: { cells: true } });
      expect(headerMenu(plugin)).toBeUndefined();
      expect(cellMenu(plugin, rows[0])?.map((i) => i.id)).toEqual(['filtering/quick-filter']);
      grid._cleanup();
    });

    it('skips non-filterable and utility columns, header or cell', () => {
      const { plugin, grid } = setup();
      for (const column of [
        { field: 'name', filterable: false },
        { field: '__select', utility: true },
      ]) {
        expect(headerMenu(plugin, column)).toBeUndefined();
        expect(cellMenu(plugin, rows[0], column)).toBeUndefined();
      }
      grid._cleanup();
    });

    it("uses the grid's filter icon, like the header button (#934)", () => {
      const { plugin, grid } = setup();
      const icons = () =>
        [headerMenu(plugin)![0], cellMenu(plugin, rows[0])![0]].map((i) => (i as { icon?: string }).icon);
      expect(icons()).toEqual(['<span data-icon="filter"></span>', '<span data-icon="filter"></span>']);

      Object.assign(grid.gridConfig, { icons: { filter: '<span class="material-icons">filter_alt</span>' } });
      expect(icons()).toEqual(Array(2).fill('<span class="material-icons">filter_alt</span>'));

      const el = document.createElement('i');
      el.className = 'my-filter';
      Object.assign(grid.gridConfig, { icons: { filter: el } });
      expect(icons()).toEqual(Array(2).fill('<i class="my-filter"></i>'));
      grid._cleanup();
    });

    it("gives the clear actions the grid's close icon (#938)", () => {
      const { plugin, grid } = setup({});
      plugin.setFilter('name', { type: 'set', operator: 'notIn', value: ['Beta'] });
      const clearIcon = () => (headerMenu(plugin)![0] as { icon?: string }).icon;
      expect(clearIcon()).toBe('<span data-icon="close"></span>');

      Object.assign(grid.gridConfig, { icons: { close: '<b>x</b>' } });
      expect(clearIcon()).toBe('<b>x</b>');
      grid._cleanup();
    });

    describe('header: Filters ▸ panel flyout', () => {
      it('is the only filtering item, replacing the clear actions', () => {
        const { plugin, grid } = setup();
        plugin.setFilter('name', { type: 'set', operator: 'notIn', value: ['Beta'] });
        const items = headerMenu(plugin) as Item[];
        expect(items).toHaveLength(1);
        expect(items[0]).toMatchObject({ id: 'filtering/open-filter-panel', label: 'Filters' });
        expect(typeof items[0].subPanel).toBe('function');
        grid._cleanup();
      });

      it('renders the same panel as the header filter button', () => {
        const { plugin, grid } = setup();
        const container = document.createElement('div');
        document.body.appendChild(container);
        const cleanup = headerMenu(plugin)![0].subPanel!(container, { close: vi.fn(), back: vi.fn() });
        const flyoutPanel = container.querySelector('.tbw-filter-panel.tbw-filter-panel-flyout') as HTMLElement;
        expect(flyoutPanel).not.toBeNull();
        expect(flyoutPanel.hasAttribute('popover')).toBe(false);
        const flyoutShape = [...flyoutPanel.children].map((c) => c.className);
        (cleanup as () => void)();
        expect(container.children).toHaveLength(0);

        const headerRow = document.createElement('div');
        headerRow.className = 'header-row';
        const button = document.createElement('button');
        headerRow.appendChild(button);
        document.body.appendChild(headerRow);
        plugin['toggleFilterPanel']('name', nameCol as any, button);
        const headerPanel = document.body.querySelector(':scope > .tbw-filter-panel') as HTMLElement;
        expect([...headerPanel.children].map((c) => c.className)).toEqual(flyoutShape);
        expect(flyoutShape.length).toBeGreaterThan(0);

        plugin['closeFilterPanel']();
        headerRow.remove();
        container.remove();
        grid._cleanup();
      });

      it('applying closes the menu; the flyout cleanup does not re-close it', () => {
        const { plugin, grid } = setup();
        const container = document.createElement('div');
        document.body.appendChild(container);
        const close = vi.fn();
        const cleanup = headerMenu(plugin)![0].subPanel!(container, { close, back: vi.fn() }) as () => void;

        const apply = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Apply')!;
        apply.click();
        expect(close).toHaveBeenCalledTimes(1);
        expect(container.querySelector('.tbw-filter-panel')).toBeNull();
        cleanup();
        expect(close).toHaveBeenCalledTimes(1);

        // A flyout closed by ContextMenu (pointer left / Escape) never closes the menu.
        const close2 = vi.fn();
        const cleanup2 = headerMenu(plugin)![0].subPanel!(container, { close: close2, back: vi.fn() }) as () => void;
        cleanup2();
        expect(close2).not.toHaveBeenCalled();
        expect(plugin['panelElement']).toBeNull();
        container.remove();
        grid._cleanup();
      });

      it('closes the menu when a custom renderer dismisses the panel synchronously (PR #927)', () => {
        const { plugin, grid } = setup({
          showInContextMenu: true,
          filterPanelRenderer: (panel, params) => {
            panel.append(document.createElement('div'));
            params.closePanel();
          },
        });
        const container = document.createElement('div');
        const close = vi.fn();
        headerMenu(plugin)![0].subPanel!(container, { close, back: vi.fn() });
        expect(close).toHaveBeenCalledTimes(1);
        expect(plugin['panelFlyoutClose']).toBeNull();
        grid._cleanup();
      });

      it('opening the header button panel replaces a flyout panel and closes its menu', () => {
        const { plugin, grid } = setup();
        const container = document.createElement('div');
        document.body.appendChild(container);
        const close = vi.fn();
        headerMenu(plugin)![0].subPanel!(container, { close, back: vi.fn() });

        const button = document.createElement('button');
        document.body.appendChild(button);
        plugin['toggleFilterPanel']('name', nameCol as any, button);
        expect(close).toHaveBeenCalledTimes(1);
        expect(container.querySelector('.tbw-filter-panel')).toBeNull();
        expect(document.body.querySelector(':scope > .tbw-filter-panel')).not.toBeNull();

        plugin['closeFilterPanel']();
        button.remove();
        container.remove();
        grid._cleanup();
      });
    });

    describe('cells: Filter ▸ quick filter', () => {
      it('offers show only / exclude for the cell value, plus applicable clear actions', () => {
        const { plugin, grid } = setup();
        let items = cellMenu(plugin, rows[0]) as Item[];
        expect(items[0]).toMatchObject({ id: 'filtering/quick-filter', label: 'Filter' });
        expect(items[0].subMenu?.map((i) => i.label)).toEqual(['Show only "Acme"', 'Exclude "Acme"']);

        plugin.setFilter('name', { type: 'set', operator: 'notIn', value: ['Beta'] });
        expect(childIds(cellMenu(plugin, rows[0]))).toEqual([
          'filtering/show-only',
          'filtering/exclude',
          '---',
          'filtering/clear-column-filter',
        ]);
        plugin.setFilter('other', { type: 'text', operator: 'contains', value: 'x' });
        items = cellMenu(plugin, rows[0]) as Item[];
        expect(childIds(items)?.slice(3)).toEqual(['filtering/clear-column-filter', 'filtering/clear-all-filters']);
        expect(items[0].subMenu?.[3].label).toBe('Clear Column Filter');
        grid._cleanup();
      });

      it('set column: show only replaces the filter with `in`, exclude composes like unticking', () => {
        const { plugin, grid } = setup();
        plugin.setFilter('name', { type: 'set', operator: 'notIn', value: ['Beta'] });
        cellMenu(plugin, rows[0])![0].subMenu![1].action();
        expect(plugin.getFilter('name')).toMatchObject({ type: 'set', operator: 'notIn', value: ['Beta', 'Acme'] });

        cellMenu(plugin, rows[0])![0].subMenu![0].action();
        expect(plugin.getFilter('name')).toMatchObject({ type: 'set', operator: 'in', value: ['Acme'] });

        // Exclude on an `in` filter keeps `in` (the panel round-trip preserves the operator).
        plugin.setFilter('name', { type: 'set', operator: 'in', value: ['Acme', 'Beta'] });
        cellMenu(plugin, rows[1])![0].subMenu![1].action();
        expect(plugin.getFilter('name')).toMatchObject({ operator: 'in', value: ['Acme'] });
        grid._cleanup();
      });

      it('set column: a blank cell filters on the blank sentinel', () => {
        const { plugin, grid } = setup();
        const sub = cellMenu(plugin, rows[2])![0].subMenu!;
        expect(sub[0].label).toBe(`Show only "${BLANK_FILTER_VALUE}"`);
        sub[1].action();
        expect(plugin.getFilter('name')).toMatchObject({ operator: 'notIn', value: [BLANK_FILTER_VALUE] });
        grid._cleanup();
      });

      it('number/date column: show only is a one-value range, exclude is notEquals, blank uses blank operators', () => {
        const { plugin, grid } = setup();
        const age = { field: 'age', type: 'number' };
        const sub = cellMenu(plugin, { age: 42 }, age)![0].subMenu!;
        sub[0].action();
        expect(plugin.getFilter('age')).toMatchObject({ type: 'number', operator: 'between', value: 42, valueTo: 42 });
        sub[1].action();
        expect(plugin.getFilter('age')).toMatchObject({ type: 'number', operator: 'notEquals', value: 42 });

        const blank = cellMenu(plugin, { age: null }, age)![0].subMenu!;
        blank[0].action();
        expect(plugin.getFilter('age')).toMatchObject({ operator: 'blank' });
        blank[1].action();
        expect(plugin.getFilter('age')).toMatchObject({ operator: 'notBlank' });

        const date = new Date(2026, 0, 15);
        cellMenu(plugin, { hired: date }, { field: 'hired', type: 'date' })![0].subMenu![0].action();
        expect(plugin.getFilter('hired')).toMatchObject({ operator: 'between', value: date.getTime() });

        // filterType wins over type: a numeric column shown as a set filter uses set semantics.
        cellMenu(plugin, { age: 42 }, { ...age, filterType: 'set' })![0].subMenu![0].action();
        expect(plugin.getFilter('age')).toMatchObject({ type: 'set', operator: 'in', value: [42] });
        grid._cleanup();
      });

      it('labels with the formatted value, truncating long text into the title', () => {
        const { plugin, grid } = setup();
        const long = 'A very long company name that does not fit';
        const column = { field: 'name', format: (v: unknown) => `<${v}>` };
        const [showOnly] = cellMenu(plugin, { name: long }, column)![0].subMenu!;
        expect(showOnly.title).toBe(`<${long}>`);
        expect(showOnly.label).toBe(`Show only "${`<${long}>`.slice(0, 23)}…"`);
        showOnly.action();
        expect(plugin.getFilter('name')?.value).toEqual([long]);

        const [short] = cellMenu(plugin, { name: 'Acme' }, column)![0].subMenu!;
        expect(short).toMatchObject({ label: 'Show only "<Acme>"', title: undefined });
        grid._cleanup();
      });

      it('localizes labels with the value interpolated', () => {
        const { plugin, grid } = setup();
        (grid.effectiveConfig as Record<string, unknown>).locale = {
          'filter.cellMenuLabel': 'Filtrer',
          'filter.showOnly': 'Vis bare «{value}»',
        };
        const items = cellMenu(plugin, rows[0])!;
        expect(items[0].label).toBe('Filtrer');
        expect(items[0].subMenu?.[0].label).toBe('Vis bare «Acme»');
        grid._cleanup();
      });

      it('multi-valued cells get only the clear actions', () => {
        const { plugin, grid } = setup();
        const tags = { field: 'tags', filterValue: (v: unknown) => v };
        expect(cellMenu(plugin, { tags: ['a', 'b'] }, tags)).toBeUndefined();
        plugin.setFilter('tags', { type: 'set', operator: 'in', value: ['a'] });
        expect(childIds(cellMenu(plugin, { tags: ['a', 'b'] }, tags))).toEqual(['filtering/clear-column-filter']);
        grid._cleanup();
      });

      it('skips group and loading rows', () => {
        const { plugin, grid } = setup();
        expect(cellMenu(plugin, { __isGroupRow: true, name: 'Acme' })).toBeUndefined();
        expect(cellMenu(plugin, { __loading: true })).toBeUndefined();
        grid._cleanup();
      });

      it('exclude edits an `in` list directly, keeping values outside the loaded rows (PR #927)', () => {
        const { plugin, grid } = setup();
        plugin.setFilter('name', { type: 'set', operator: 'in', value: ['Acme', 'Remote Co', null] });
        cellMenu(plugin, rows[0])![0].subMenu![1].action();
        expect(plugin.getFilter('name')).toMatchObject({ operator: 'in', value: ['Remote Co', null] });
        grid._cleanup();
      });

      it('number columns treat extracted NaN and empty strings as blank (PR #927)', () => {
        const { plugin, grid } = setup();
        for (const extracted of [NaN, '']) {
          const column = { field: 'age', type: 'number', filterValue: () => extracted };
          cellMenu(plugin, { age: 1 }, column)![0].subMenu![0].action();
          expect(plugin.getFilter('age')).toMatchObject({ operator: 'blank' });
        }
        grid._cleanup();
      });

      it('a date exclusion still matches after a JSON column-state round-trip (PR #927)', () => {
        const { plugin, grid } = setup();
        const date = new Date(2026, 0, 15);
        const column = { field: 'hired', type: 'date' };
        cellMenu(plugin, { hired: date }, column)![0].subMenu![1].action();
        const restored = JSON.parse(JSON.stringify(plugin.getFilter('hired'))) as FilterModel;
        const data = [{ hired: new Date(date.getTime()) }, { hired: new Date(2026, 0, 16) }];
        expect(filterRows(data, [restored])).toEqual([data[1]]);
        grid._cleanup();
      });

      it('an async valuesHandler panel keeps a quick `in` filter on unchanged Apply (PR #927)', async () => {
        const valuesHandler = vi.fn(async () => ['Acme', 'Beta', 'Gamma']);
        const { plugin, grid } = setup({ showInContextMenu: true, valuesHandler });
        cellMenu(plugin, rows[0])![0].subMenu![0].action();
        const container = document.createElement('div');
        document.body.appendChild(container);
        headerMenu(plugin)![0].subPanel!(container, { close: vi.fn(), back: vi.fn() });
        await vi.waitFor(() => expect(container.querySelector('.tbw-filter-loading')).toBeNull());
        [...container.querySelectorAll('button')].find((b) => b.textContent === 'Apply')!.click();
        expect(plugin.getFilter('name')).toMatchObject({ operator: 'in', value: ['Acme'] });
        container.remove();
        grid._cleanup();
      });

      it('set columns with a valueAccessor keep the quick filter when the panel reopens (PR #927)', () => {
        const { plugin, grid } = setup();
        const column = { field: 'company', valueAccessor: ({ row }: { row: any }) => row.info.n };
        const data = [{ info: { n: 'X' } }, { info: { n: 'Y' } }];
        grid.rows = data;
        grid.sourceRows = data;
        (grid.effectiveConfig as Record<string, unknown>).columns = [column];
        cellMenu(plugin, data[0], column)![0].subMenu![0].action();
        expect(plugin.getUniqueValues('company')).toEqual(['X', 'Y']);
        expect([...plugin['excludedValues'].get('company')!]).toEqual(['Y']);
        grid._cleanup();
      });

      it('exclude removes NaN from an `in` list (SameValueZero, PR #927)', () => {
        const { plugin, grid } = setup();
        const column = { field: 'score', filterType: 'set' };
        cellMenu(plugin, { score: NaN }, column)![0].subMenu![0].action();
        expect(plugin.getFilter('score')?.value).toEqual([NaN]);
        cellMenu(plugin, { score: NaN }, column)![0].subMenu![1].action();
        expect(plugin.getFilter('score')?.value).toEqual([]);
        grid._cleanup();
      });

      it('date columns store ISO datetime-string bounds as epoch ms (PR #927)', () => {
        const { plugin, grid } = setup();
        const iso = '2026-01-15T12:00:00Z';
        const column = { field: 'hired', type: 'date' };
        cellMenu(plugin, { hired: iso }, column)![0].subMenu![0].action();
        expect(plugin.getFilter('hired')).toMatchObject({ value: Date.parse(iso), valueTo: Date.parse(iso) });
        // The generated range keeps the clicked row — numeric strings stay numeric, like `toNumeric`.
        // A date-only cell must resolve to the same (local-midnight) instant as the predicate (#762).
        const previousTz = process.env.TZ;
        process.env.TZ = 'America/New_York';
        try {
          for (const hired of [iso, '0', '2026-01-15']) {
            cellMenu(plugin, { hired }, column)![0].subMenu![0].action();
            expect(filterRows([{ hired }], [plugin.getFilter('hired')!])).toEqual([{ hired }]);
          }
        } finally {
          if (previousTz === undefined) delete process.env.TZ;
          else process.env.TZ = previousTz;
        }
        grid._cleanup();
      });

      it('passes replacement rows through and keeps the async row count current', async () => {
        let resolveHandler!: (rows: unknown[]) => void;
        const filterHandler = vi.fn(
          () =>
            new Promise<unknown[]>((resolve) => {
              resolveHandler = resolve;
            }),
        );
        const { plugin, grid } = setup({ showInContextMenu: true, filterHandler });

        cellMenu(plugin, rows[0])![0].subMenu![0].action();
        expect(filterHandler).toHaveBeenCalledOnce();
        resolveHandler([{ id: 1, name: 'Acme' }]);
        await Promise.resolve();

        const replacementRows = [
          { id: 2, name: 'Dave' },
          { id: 3, name: 'Erin' },
          { id: 4, name: 'Frank' },
        ];
        grid.rows = replacementRows;
        grid.sourceRows = replacementRows;
        Reflect.set(plugin, 'cachedResult', [{ id: 1, name: 'Acme' }]);

        expect(plugin.processRows(replacementRows)).toBe(replacementRows);
        expect(plugin.getFilteredRowCount()).toBe(3);
        grid._cleanup();
      });

      it('routes through filterHandler like the panel', () => {
        const filterHandler = vi.fn(() => [rows[0]]);
        const { plugin, grid } = setup({ showInContextMenu: true, filterHandler });
        cellMenu(plugin, rows[0])![0].subMenu![0].action();
        expect(filterHandler).toHaveBeenCalledWith(
          [{ field: 'name', type: 'set', operator: 'in', value: ['Acme'] }],
          rows,
        );
        grid._cleanup();
      });
    });
  });

  it('should remove a filter when passing null', () => {
    const plugin = new FilteringPlugin();
    const grid = createGridMock();
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'Alice' });
    expect(plugin.isFieldFiltered('name')).toBe(true);

    plugin.setFilter('name', null);
    expect(plugin.isFieldFiltered('name')).toBe(false);
    expect(plugin.getFilter('name')).toBeUndefined();
    grid._cleanup();
  });

  it('should return all active filters via getFilters', () => {
    const plugin = new FilteringPlugin();
    const grid = createGridMock();
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'A' });
    plugin.setFilter('age', { type: 'number', operator: 'greaterThan', value: 25 });

    const filters = plugin.getFilters();
    expect(filters).toHaveLength(2);
    expect(filters.map((f) => f.field).sort()).toEqual(['age', 'name']);
    grid._cleanup();
  });

  it('getFilterModel should be alias for getFilters', () => {
    const plugin = new FilteringPlugin();
    const grid = createGridMock();
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'test' });
    expect(plugin.getFilterModel()).toEqual(plugin.getFilters());
    grid._cleanup();
  });

  it('should set filters from array via setFilterModel', () => {
    const plugin = new FilteringPlugin();
    const grid = createGridMock();
    plugin.attach(grid as any);

    const filters: FilterModel[] = [
      { field: 'name', type: 'text', operator: 'contains', value: 'A' },
      { field: 'city', type: 'text', operator: 'equals', value: 'NYC' },
    ];
    plugin.setFilterModel(filters);

    expect(plugin.getFilters()).toHaveLength(2);
    expect(plugin.isFieldFiltered('name')).toBe(true);
    expect(plugin.isFieldFiltered('city')).toBe(true);
    grid._cleanup();
  });

  it('setFilterModel should replace existing filters', () => {
    const plugin = new FilteringPlugin();
    const grid = createGridMock();
    plugin.attach(grid as any);

    plugin.setFilter('old', { type: 'text', operator: 'contains', value: 'x' });
    plugin.setFilterModel([{ field: 'new', type: 'text', operator: 'contains', value: 'y' }]);

    expect(plugin.isFieldFiltered('old')).toBe(false);
    expect(plugin.isFieldFiltered('new')).toBe(true);
    grid._cleanup();
  });

  it('should clear all filters', () => {
    const plugin = new FilteringPlugin();
    const grid = createGridMock();
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'A' });
    plugin.setFilter('age', { type: 'number', operator: 'greaterThan', value: 25 });
    expect(plugin.getFilters()).toHaveLength(2);

    plugin.clearAllFilters();
    expect(plugin.getFilters()).toHaveLength(0);
    grid._cleanup();
  });

  it('should clear a specific field filter', () => {
    const plugin = new FilteringPlugin();
    const grid = createGridMock();
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'A' });
    plugin.setFilter('age', { type: 'number', operator: 'greaterThan', value: 25 });

    plugin.clearFieldFilter('name');
    expect(plugin.isFieldFiltered('name')).toBe(false);
    expect(plugin.isFieldFiltered('age')).toBe(true);
    grid._cleanup();
  });

  it('isFieldFiltered should return correct boolean', () => {
    const plugin = new FilteringPlugin();
    const grid = createGridMock();
    plugin.attach(grid as any);

    expect(plugin.isFieldFiltered('name')).toBe(false);
    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'A' });
    expect(plugin.isFieldFiltered('name')).toBe(true);
    grid._cleanup();
  });

  it('should emit filter-change event on setFilter', () => {
    const plugin = new FilteringPlugin();
    const grid = createGridMock();
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'A' });

    expect(grid.dispatchEvent).toHaveBeenCalled();
    const event = grid.dispatchEvent.mock.calls[0][0] as CustomEvent;
    expect(event.type).toBe('filter-change');
    expect(event.detail.filters).toHaveLength(1);
    grid._cleanup();
  });

  it('should request render after setFilter', () => {
    const plugin = new FilteringPlugin();
    const grid = createGridMock();
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'A' });
    expect(grid.requestRender).toHaveBeenCalled();
    grid._cleanup();
  });

  it('processRows should filter rows when filters are active', () => {
    const plugin = new FilteringPlugin();
    const rows = [
      { name: 'Alice', age: 30 },
      { name: 'Bob', age: 25 },
      { name: 'Charlie', age: 35 },
    ];
    const grid = createGridMock(rows);
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'li' });

    const result = plugin.processRows(rows);
    expect(result).toHaveLength(2); // Alice & Charlie
  });

  it('processRows should return all rows when no filters', () => {
    const plugin = new FilteringPlugin();
    const rows = [{ name: 'Alice' }, { name: 'Bob' }];
    const grid = createGridMock(rows);
    plugin.attach(grid as any);

    const result = plugin.processRows(rows);
    expect(result).toHaveLength(2);
  });

  it('processRows should use cache on subsequent calls', () => {
    const plugin = new FilteringPlugin();
    const rows = [
      { name: 'Alice', age: 30 },
      { name: 'Bob', age: 25 },
    ];
    const grid = createGridMock(rows);
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'Ali' });
    const result1 = plugin.processRows(rows);
    const result2 = plugin.processRows(rows);

    // Should return the same cached reference
    expect(result1).toBe(result2);
    grid._cleanup();
  });

  it('processRows should invalidate cache when filter changes', () => {
    const plugin = new FilteringPlugin();
    const rows = [
      { name: 'Alice', age: 30 },
      { name: 'Bob', age: 25 },
    ];
    const grid = createGridMock(rows);
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'Ali' });
    const result1 = plugin.processRows(rows);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'Bo' });
    const result2 = plugin.processRows(rows);

    expect(result1).not.toBe(result2);
    expect(result1).toHaveLength(1);
    expect(result2).toHaveLength(1);
    grid._cleanup();
  });

  it('getActiveFilters should be alias for getFilters', () => {
    const plugin = new FilteringPlugin();
    const grid = createGridMock();
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'X' });
    expect(plugin.getActiveFilters()).toEqual(plugin.getFilters());
    grid._cleanup();
  });

  it('getFilteredRowCount returns row count from cache', () => {
    const plugin = new FilteringPlugin();
    const rows = [{ name: 'Alice' }, { name: 'Bob' }, { name: 'Charlie' }];
    const grid = createGridMock(rows);
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'li' });
    plugin.processRows(rows);
    expect(plugin.getFilteredRowCount()).toBe(2); // Alice & Charlie
    grid._cleanup();
  });

  it('should clean up state on detach', () => {
    const plugin = new FilteringPlugin();
    const grid = createGridMock();
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'A' });
    expect(plugin.getFilters()).toHaveLength(1);

    plugin.detach();
    expect(plugin.getFilters()).toHaveLength(0);
    grid._cleanup();
  });

  it('getUniqueValues should return unique values from source rows', () => {
    const rows = [{ city: 'New York' }, { city: 'Boston' }, { city: 'New York' }, { city: 'Chicago' }];
    const plugin = new FilteringPlugin();
    const grid = createGridMock(rows);
    plugin.attach(grid as any);

    const values = plugin.getUniqueValues('city');
    expect(values).toHaveLength(3);
    expect(values).toContain('New York');
    expect(values).toContain('Boston');
    expect(values).toContain('Chicago');
    grid._cleanup();
  });

  it('getPanelValueRows cascades local set-filter values from the other active filters', () => {
    const rows = [
      { country: 'Norway', grade: 'A' },
      { country: 'Norway', grade: 'B' },
      { country: 'Sweden', grade: 'C' },
    ];
    const columns = [{ field: 'country', filterable: true }, { field: 'grade', filterable: true }];
    const plugin = new FilteringPlugin({ valuesMode: 'cascading' });
    const grid = createGridMock(rows, columns);
    plugin.attach(grid as any);
    plugin.setFilter('country', { type: 'set', operator: 'in', value: ['Norway'] });

    const panelRows = plugin['getPanelValueRows']('grade');

    expect(panelRows).toEqual([rows[0], rows[1]]);
    grid._cleanup();
  });

  it('getFilterPanelValues returns a fresh cascading snapshot and preserves getUniqueValues semantics', async () => {
    const rows = [
      { country: 'Norway', grade: ['A', 'B'] },
      { country: 'Norway', grade: ['B'] },
      { country: 'Sweden', grade: ['C'] },
    ];
    const columns = [
      { field: 'country', filterable: true },
      { field: 'grade', filterable: true, filterValue: (value: unknown) => value as string[] },
    ];
    const plugin = new FilteringPlugin({ valuesMode: 'cascading' });
    const grid = createGridMock(rows, columns);
    Object.assign(grid.effectiveConfig, { columns });
    plugin.attach(grid as any);
    plugin.setFilter('country', { type: 'set', operator: 'in', value: ['Norway'] });
    plugin.setFilter('grade', { type: 'set', operator: 'in', value: ['C'] });

    expect(await plugin.getFilterPanelValues('grade')).toEqual(['A', 'B']);
    expect(plugin.getUniqueValues('grade')).toEqual(['A', 'B', 'C']);

    plugin.setFilter('country', { type: 'set', operator: 'in', value: ['Sweden'] });
    expect(await plugin.getFilterPanelValues('grade')).toEqual(['C']);
    grid._cleanup();
  });

  it('getFilterPanelValues passes other filters to valuesHandler and normalizes its values', async () => {
    const rows = [
      { country: 'Norway', grade: 'A' },
      { country: 'Sweden', grade: 'B' },
    ];
    const columns = [{ field: 'country', filterable: true }, { field: 'grade', filterable: true }];
    const valuesHandler = vi.fn(async () => [{ value: 'A', label: 'Alpha' }, { value: null, label: 'Blank' }]);
    const plugin = new FilteringPlugin({ valuesMode: 'cascading', valuesHandler });
    const grid = createGridMock(rows, columns);
    Object.assign(grid.effectiveConfig, { columns });
    plugin.attach(grid as any);
    plugin.setFilter('country', { type: 'set', operator: 'in', value: ['Norway'] });
    plugin.setFilter('grade', { type: 'set', operator: 'in', value: ['B'] });

    await expect(plugin.getFilterPanelValues('grade')).resolves.toEqual(['A', BLANK_FILTER_VALUE]);
    expect(valuesHandler).toHaveBeenCalledWith(
      'grade',
      columns[1],
      { filters: [expect.objectContaining({ field: 'country', operator: 'in' })] },
    );
    grid._cleanup();
  });

  it('getFilterPanelValues propagates valuesHandler failures', async () => {
    const columns = [{ field: 'grade', filterable: true }];
    const plugin = new FilteringPlugin({
      valuesHandler: async () => {
        throw new Error('values unavailable');
      },
    });
    const grid = createGridMock([{ grade: 'A' }], columns);
    Object.assign(grid.effectiveConfig, { columns });
    plugin.attach(grid as any);

    await expect(plugin.getFilterPanelValues('grade')).rejects.toThrow('values unavailable');
    grid._cleanup();
  });

  it('getFilterPanelValues rejects fields without a configured column', async () => {
    const columns = [{ field: 'grade', filterable: true }];
    const plugin = new FilteringPlugin();
    const grid = createGridMock([{ grade: 'A' }], columns);
    Object.assign(grid.effectiveConfig, { columns });
    plugin.attach(grid as any);

    await expect(plugin.getFilterPanelValues('missing')).rejects.toThrow(
      "Cannot get filter panel values for unknown field 'missing'",
    );
    grid._cleanup();
  });

  it('keeps all-mode panel values unchanged and the default processRows hot path unchanged', () => {
    const rows = [
      { country: 'Norway', grade: 'A' },
      { country: 'Norway', grade: 'B' },
      { country: 'Sweden', grade: 'C' },
    ];
    const columns = [{ field: 'country', filterable: true }, { field: 'grade', filterable: true }];
    const plugin = new FilteringPlugin();
    const grid = createGridMock(rows, columns);
    plugin.attach(grid as any);
    plugin.setFilter('country', { type: 'set', operator: 'in', value: ['Norway'] });

    expect(plugin['getPanelValueRows']('grade')).toEqual(rows);
    expect(plugin.processRows(rows)).toEqual([rows[0], rows[1]]);
    grid._cleanup();
  });

  it('merges cascading in/notIn selections so hidden values survive a panel reapply', () => {
    const rows = [
      { country: 'Norway', grade: 'A' },
      { country: 'Norway', grade: 'B' },
      { country: 'Sweden', grade: 'C' },
    ];
    const columns = [{ field: 'country', filterable: true }, { field: 'grade', filterable: true }];
    const plugin = new FilteringPlugin({ valuesMode: 'cascading' });
    const grid = createGridMock(rows, columns);
    plugin.attach(grid as any);
    plugin.setFilter('country', { type: 'set', operator: 'in', value: ['Norway'] });
    plugin.setFilter('grade', { type: 'set', operator: 'in', value: ['C', 'A'] });

    plugin['applySetFilter']('grade', ['B'], undefined, ['A', 'B']);
    expect(plugin.getFilter('grade')).toMatchObject({ operator: 'in', value: ['C', 'A'] });

    plugin.setFilter('grade', { type: 'set', operator: 'notIn', value: ['C'] });
    plugin['applySetFilter']('grade', ['B'], undefined, ['A', 'B']);
    expect(plugin.getFilter('grade')).toMatchObject({ operator: 'notIn', value: ['C', 'B'] });
    grid._cleanup();
  });

  describe('first cascading apply on an unfiltered column (#1030)', () => {
    const rows = [
      { grade: 'S', country: 'PL' },
      { grade: 'S', country: 'DE' },
      { grade: 'G', country: 'UK' },
    ];
    const columns = [{ field: 'grade', filterable: true }, { field: 'country', filterable: true }];

    it('stores in of the checked visible values so values hidden by other filters stay excluded', () => {
      const plugin = new FilteringPlugin({ valuesMode: 'cascading' });
      const grid = createGridMock(rows, columns);
      plugin.attach(grid as any);
      plugin.setFilter('grade', { type: 'set', operator: 'in', value: ['S'] });

      plugin['applySetFilter']('country', ['DE'], undefined, ['PL', 'DE']);
      expect(plugin.getFilter('country')).toMatchObject({ type: 'set', operator: 'in', value: ['PL'] });

      plugin.setFilter('grade', { type: 'set', operator: 'in', value: ['S', 'G'] });
      expect(plugin.processRows(rows)).toEqual([rows[0]]);
      grid._cleanup();
    });

    it('leaves the column unfiltered when nothing is unchecked', () => {
      const plugin = new FilteringPlugin({ valuesMode: 'cascading' });
      const grid = createGridMock(rows, columns);
      plugin.attach(grid as any);
      plugin.setFilter('grade', { type: 'set', operator: 'in', value: ['S'] });

      plugin['applySetFilter']('country', [], undefined, ['PL', 'DE']);
      expect(plugin.getFilter('country')).toBeUndefined();
      grid._cleanup();
    });

    it('keeps notIn when no other filter narrowed the panel values', () => {
      const plugin = new FilteringPlugin({ valuesMode: 'cascading' });
      const grid = createGridMock(rows, columns);
      plugin.attach(grid as any);

      plugin['applySetFilter']('country', ['DE'], undefined, ['PL', 'DE', 'UK']);
      expect(plugin.getFilter('country')).toMatchObject({ operator: 'notIn', value: ['DE'] });
      grid._cleanup();
    });

    it('keeps notIn when a custom filterHandler prevents a local cascade', () => {
      const plugin = new FilteringPlugin({ valuesMode: 'cascading', filterHandler: (r) => r as any });
      const grid = createGridMock(rows, columns);
      plugin.attach(grid as any);
      plugin.setFilter('grade', { type: 'set', operator: 'in', value: ['S'] });

      plugin['applySetFilter']('country', ['DE'], undefined, ['PL', 'DE', 'UK']);
      expect(plugin.getFilter('country')).toMatchObject({ operator: 'notIn', value: ['DE'] });
      grid._cleanup();
    });

    it('stores in for a scalar filterValue extractor', () => {
      const scalarColumns = [
        { field: 'grade', filterable: true },
        { field: 'country', filterable: true, filterValue: (v: unknown) => v },
      ];
      const plugin = new FilteringPlugin({ valuesMode: 'cascading' });
      const grid = createGridMock(rows, scalarColumns);
      grid.effectiveConfig = { filterable: true, columns: scalarColumns } as any;
      plugin.attach(grid as any);
      plugin.setFilter('grade', { type: 'set', operator: 'in', value: ['S'] });

      plugin['applySetFilter']('country', ['DE'], undefined, ['PL', 'DE']);
      expect(plugin.getFilter('country')).toMatchObject({ operator: 'in', value: ['PL'] });
      grid._cleanup();
    });

    it.each([
      ['source rows', false],
      ['ServerSide local mode, multi-value cell hidden by the other filter', true],
    ])('keeps notIn for multi-value filterValue columns (%s)', (_label, serverSideLocal) => {
      const tagRows = [
        { grade: 'S', tags: ['A'] },
        { grade: 'S', tags: ['X'] },
        { grade: 'G', tags: ['A', 'X'] },
      ];
      const tagColumns = [
        { field: 'grade', filterable: true },
        { field: 'tags', filterable: true, filterValue: (v: unknown) => v as unknown[] },
      ];
      const plugin = new FilteringPlugin({ valuesMode: 'cascading' });
      const grid = createGridMock(tagRows, tagColumns);
      grid.effectiveConfig = { filterable: true, columns: tagColumns } as any;
      if (serverSideLocal) {
        // ServerSide owns the data: grid.rows is the filtered view, sourceRows is empty.
        Object.assign(grid, {
          sourceRows: [],
          rows: tagRows.slice(0, 2),
          query: (type: string) => (type === 'datasource:filter-mode' ? ['local'] : []),
        });
      }
      plugin.attach(grid as any);
      plugin.setFilter('grade', { type: 'set', operator: 'in', value: ['S'] });
      plugin.processRows(tagRows);

      plugin['applySetFilter']('tags', ['X'], undefined, ['A', 'X']);
      expect(plugin.getFilter('tags')).toMatchObject({ operator: 'notIn', value: ['X'] });
      plugin.setFilter('grade', { type: 'set', operator: 'in', value: ['S', 'G'] });
      expect(plugin.processRows(tagRows)).toEqual([tagRows[0]]);
      grid._cleanup();
    });

    it('uses the cascade status captured with the panel values when another filter clears before Apply', () => {
      let params: FilterPanelParams | undefined;
      const plugin = new FilteringPlugin({
        valuesMode: 'cascading',
        filterPanelRenderer: (_panel, p) => {
          params = p;
        },
      });
      const grid = createGridMock(rows, columns);
      plugin.attach(grid as any);
      plugin.setFilter('grade', { type: 'set', operator: 'in', value: ['S'] });
      const button = document.createElement('button');
      grid._hostElement.appendChild(button);

      plugin['openPanel']('country', columns[1] as any, button);
      expect(params?.uniqueValues).toEqual(['DE', 'PL']);
      plugin.clearFieldFilter('grade');
      params!.applySetFilter(['DE']);

      expect(plugin.getFilter('country')).toMatchObject({ operator: 'in', value: ['PL'] });
      expect(plugin.processRows(rows)).toEqual([rows[0]]);
      grid._cleanup();
    });

    it('keeps notIn in default all mode', () => {
      const plugin = new FilteringPlugin();
      const grid = createGridMock(rows, columns);
      plugin.attach(grid as any);
      plugin.setFilter('grade', { type: 'set', operator: 'in', value: ['S'] });

      plugin['applySetFilter']('country', ['DE'], undefined, ['PL', 'DE', 'UK']);
      expect(plugin.getFilter('country')).toMatchObject({ operator: 'notIn', value: ['DE'] });
      grid._cleanup();
    });
  });

  it('preserves hidden boolean inclusion selections when merging cascading filters', () => {
    const rows = [
      { country: 'Norway', active: true },
      { country: 'Sweden', active: false },
    ];
    const columns = [{ field: 'country', filterable: true }, { field: 'active', filterable: true }];
    const plugin = new FilteringPlugin({ valuesMode: 'cascading' });
    const grid = createGridMock(rows, columns);
    plugin.attach(grid as any);
    plugin.setFilter('country', { type: 'set', operator: 'in', value: ['Norway'] });
    plugin.setFilter('active', { type: 'boolean', operator: 'in', value: [true, false] });

    plugin['applySetFilter']('active', [true], undefined, [true]);

    expect(plugin.getFilter('active')).toMatchObject({ type: 'boolean', operator: 'in', value: [false] });
    grid._cleanup();
  });

  it('preserves an empty cascading in inclusion instead of clearing the filter', () => {
    const rows = [
      { country: 'Norway', grade: 'A' },
      { country: 'Norway', grade: 'B' },
    ];
    const columns = [{ field: 'country', filterable: true }, { field: 'grade', filterable: true }];
    const plugin = new FilteringPlugin({ valuesMode: 'cascading' });
    const grid = createGridMock(rows, columns);
    plugin.attach(grid as any);
    plugin.setFilter('country', { type: 'set', operator: 'in', value: ['Norway'] });
    plugin.setFilter('grade', { type: 'set', operator: 'in', value: ['A', 'B'] });

    plugin['applySetFilter']('grade', ['A', 'B'], undefined, ['A', 'B']);

    expect(plugin.getFilter('grade')).toMatchObject({ operator: 'in', value: [] });
    grid._cleanup();
  });

  it('Select All clears an existing in filter in default all mode', () => {
    const rows = [
      { country: 'Norway', grade: 'A' },
      { country: 'Norway', grade: 'B' },
    ];
    const columns = [{ field: 'country', filterable: true }, { field: 'grade', filterable: true }];
    const plugin = new FilteringPlugin();
    const grid = createGridMock(rows, columns);
    plugin.attach(grid as any);
    plugin.setFilter('grade', { type: 'set', operator: 'in', value: ['A'] });

    plugin['applySetFilter']('grade', [], undefined, ['A', 'B']);

    expect(plugin.getFilter('grade')).toBeUndefined();
    grid._cleanup();
  });

  it('keeps full cascading notIn exclusions in panel state', () => {
    const rows = [
      { country: 'Norway', grade: 'A' },
      { country: 'Norway', grade: 'B' },
      { country: 'Sweden', grade: 'C' },
    ];
    const columns = [{ field: 'country', filterable: true }, { field: 'grade', filterable: true }];
    const plugin = new FilteringPlugin({ valuesMode: 'cascading' });
    const grid = createGridMock(rows, columns);
    plugin.attach(grid as any);
    plugin.setFilter('country', { type: 'set', operator: 'in', value: ['Norway'] });
    plugin.setFilter('grade', { type: 'set', operator: 'notIn', value: ['C'] });

    const visibleExcluded = plugin['resolveExcludedValues']('grade', ['A', 'B']);

    expect([...visibleExcluded]).toEqual([]);
    const fullExclusions = plugin['excludedValues'].get('grade');
    expect(fullExclusions ? [...fullExclusions] : []).toEqual(['C']);
    grid._cleanup();
  });

  it('opens, applies, and reopens a cascading set-filter panel without losing hidden selections', () => {
    const rows = [
      { country: 'Norway', grade: 'A' },
      { country: 'Norway', grade: 'B' },
      { country: 'Sweden', grade: 'C' },
    ];
    const countryColumn = { field: 'country', filterable: true };
    const gradeColumn = { field: 'grade', filterable: true };
    const plugin = new FilteringPlugin({ valuesMode: 'cascading' });
    const grid = createGridMock(rows, [countryColumn, gradeColumn]);
    plugin.attach(grid as any);
    plugin.setFilter('country', { type: 'set', operator: 'in', value: ['Norway'] });
    plugin.setFilter('grade', { type: 'set', operator: 'notIn', value: ['C'] });

    const openGradePanel = () => {
      const button = document.createElement('button');
      grid._hostElement.appendChild(button);
      plugin['openPanel']('grade', gradeColumn, button);
      const panel = plugin['panelElement'];
      if (!panel) throw new Error('Grade filter panel did not open');
      return panel;
    };
    const getCheckbox = (panel: HTMLElement, value: string) =>
      panel.querySelector<HTMLInputElement>(`.tbw-filter-checkbox[data-value="${value}"]`);

    let panel = openGradePanel();
    expect(getCheckbox(panel, 'A')?.checked).toBe(true);
    expect(getCheckbox(panel, 'B')?.checked).toBe(true);
    expect(getCheckbox(panel, 'C')).toBeNull();

    const gradeB = getCheckbox(panel, 'B');
    if (gradeB) {
      gradeB.checked = false;
      gradeB.dispatchEvent(new Event('change', { bubbles: true }));
    }
    panel.querySelector<HTMLButtonElement>('.tbw-filter-apply-btn')?.click();
    expect(plugin.getFilter('grade')).toMatchObject({ operator: 'notIn', value: ['C', 'B'] });

    plugin.setFilter('country', { type: 'set', operator: 'in', value: ['Sweden'] });
    panel = openGradePanel();
    expect(getCheckbox(panel, 'C')?.checked).toBe(false);

    plugin.clearFieldFilter('country');
    panel = openGradePanel();
    expect(getCheckbox(panel, 'A')?.checked).toBe(true);
    expect(getCheckbox(panel, 'B')?.checked).toBe(false);
    expect(getCheckbox(panel, 'C')?.checked).toBe(false);

    plugin['closeFilterPanel']();
    grid._cleanup();
  });

  it('uses cascading number and date bounds in built-in panels', () => {
    const rows = [
      { country: 'Norway', score: 20, joined: '2026-01-02' },
      { country: 'Norway', score: 30, joined: '2026-01-03' },
      { country: 'Sweden', score: 100, joined: '2026-12-20' },
    ];
    const countryColumn = { field: 'country', filterable: true };
    const scoreColumn: ColumnConfig = { field: 'score', filterable: true, filterType: 'number' };
    const joinedColumn: ColumnConfig = { field: 'joined', filterable: true, filterType: 'date' };
    const plugin = new FilteringPlugin({ valuesMode: 'cascading' });
    const grid = createGridMock(rows, [countryColumn, scoreColumn, joinedColumn]);
    plugin.attach(grid as any);
    plugin.setFilter('country', { type: 'set', operator: 'in', value: ['Norway'] });

    const button = document.createElement('button');
    grid._hostElement.appendChild(button);
    plugin['openPanel']('score', scoreColumn, button);
    const scorePanel = plugin['panelElement'];
    const scoreInputs = scorePanel
      ? [...scorePanel.querySelectorAll<HTMLInputElement>('.tbw-filter-range-input')]
      : [];
    expect(scoreInputs.map((input) => input.value)).toEqual(['20', '30']);
    scorePanel?.querySelector<HTMLButtonElement>('.tbw-filter-apply-btn')?.click();
    expect(plugin.getFilter('score')).toBeUndefined();
    plugin['closeFilterPanel']();

    plugin['openPanel']('joined', joinedColumn, button);
    const datePanel = plugin['panelElement'];
    const dateInputs = datePanel
      ? [...datePanel.querySelectorAll<HTMLInputElement>('.tbw-filter-date-input')]
      : [];
    expect(dateInputs.map((input) => input.value)).toEqual(['2026-01-02', '2026-01-03']);
    datePanel?.querySelector<HTMLButtonElement>('.tbw-filter-apply-btn')?.click();
    expect(plugin.getFilter('joined')).toBeUndefined();
    plugin['closeFilterPanel']();
    grid._cleanup();
  });

  it('passes other active filters to the async valuesHandler in cascading mode', async () => {
    const rows = [
      { country: 'Norway', grade: 'A' },
      { country: 'Norway', grade: 'B' },
      { country: 'Sweden', grade: 'C' },
    ];
    const columns = [{ field: 'country', filterable: true }, { field: 'grade', filterable: true }];
    const valuesHandler = vi.fn(async () => ['A', 'B']);
    const plugin = new FilteringPlugin({ valuesMode: 'cascading', valuesHandler });
    const grid = createGridMock(rows, columns);
    plugin.attach(grid as any);
    plugin.setFilter('country', { type: 'set', operator: 'in', value: ['Norway'] });
    const button = document.createElement('button');
    grid._hostElement.appendChild(button);

    plugin['openPanel']('grade', columns[1] as any, button);
    await vi.waitFor(() => expect(valuesHandler).toHaveBeenCalled());

    expect(valuesHandler).toHaveBeenCalledWith(
      'grade',
      columns[1],
      {
        filters: [expect.objectContaining({ field: 'country', operator: 'in' })],
      },
    );
    plugin['closeFilterPanel']();
    grid._cleanup();
  });

  it('getUniqueValues should fall back to processed rows when sourceRows is empty (ServerSide regression)', () => {
    // ServerSidePlugin owns the data: sourceRows (`#rows`) is empty, processed `rows`
    // contains the plugin's managedNodes (loaded blocks + `__loading` placeholders).
    // getUniqueValues should fall back to processed rows minus placeholders so users
    // see filter options for whatever has actually loaded.
    const processed = [
      { city: 'New York' },
      { city: 'Boston' },
      { city: 'New York' },
      { __loading: true, __index: 3 } as Record<string, unknown>,
      { __loading: true, __index: 4 } as Record<string, unknown>,
    ];
    const plugin = new FilteringPlugin();
    const grid = createGridMock([]); // sourceRows is empty
    grid.rows = processed; // _rows / processed view contains loaded blocks + placeholders
    plugin.attach(grid as any);

    const values = plugin.getUniqueValues('city');
    expect(values).toHaveLength(2);
    expect(values).toContain('New York');
    expect(values).toContain('Boston');
    grid._cleanup();
  });

  // #region Silent filter option tests

  it('setFilter with { silent: true } should not emit filter-change', () => {
    const plugin = new FilteringPlugin();
    const grid = createGridMock();
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'A' }, { silent: true });

    // Should NOT have dispatched a filter-change event
    const filterChangeEvents = (grid.dispatchEvent.mock.calls as [CustomEvent][]).filter(
      ([e]) => e.type === 'filter-change',
    );
    expect(filterChangeEvents).toHaveLength(0);

    // But filter should still be applied
    expect(plugin.getFilters()).toHaveLength(1);
    expect(plugin.isFieldFiltered('name')).toBe(true);
    // And render should still be requested
    expect(grid.requestRender).toHaveBeenCalled();
    grid._cleanup();
  });

  it('setFilter without silent option still emits filter-change', () => {
    const plugin = new FilteringPlugin();
    const grid = createGridMock();
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'A' });

    const filterChangeEvents = (grid.dispatchEvent.mock.calls as [CustomEvent][]).filter(
      ([e]) => e.type === 'filter-change',
    );
    expect(filterChangeEvents).toHaveLength(1);
    grid._cleanup();
  });

  it('setFilterModel with { silent: true } should not emit filter-change', () => {
    const plugin = new FilteringPlugin();
    const grid = createGridMock();
    plugin.attach(grid as any);

    plugin.setFilterModel([{ field: 'name', type: 'text', operator: 'contains', value: 'A' }], { silent: true });

    const filterChangeEvents = (grid.dispatchEvent.mock.calls as [CustomEvent][]).filter(
      ([e]) => e.type === 'filter-change',
    );
    expect(filterChangeEvents).toHaveLength(0);

    // Filters should still be applied
    expect(plugin.getFilters()).toHaveLength(1);
    expect(grid.requestRender).toHaveBeenCalled();
    grid._cleanup();
  });

  it('setFilterModel without silent option still emits filter-change', () => {
    const plugin = new FilteringPlugin();
    const grid = createGridMock();
    plugin.attach(grid as any);

    plugin.setFilterModel([{ field: 'name', type: 'text', operator: 'contains', value: 'A' }]);

    const filterChangeEvents = (grid.dispatchEvent.mock.calls as [CustomEvent][]).filter(
      ([e]) => e.type === 'filter-change',
    );
    expect(filterChangeEvents).toHaveLength(1);
    grid._cleanup();
  });

  it('clearAllFilters with { silent: true } should not emit filter-change', () => {
    const plugin = new FilteringPlugin();
    const grid = createGridMock();
    plugin.attach(grid as any);

    // First set a filter (this emits)
    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'A' });
    grid.dispatchEvent.mockClear();

    // Now clear with silent
    plugin.clearAllFilters({ silent: true });

    const filterChangeEvents = (grid.dispatchEvent.mock.calls as [CustomEvent][]).filter(
      ([e]) => e.type === 'filter-change',
    );
    expect(filterChangeEvents).toHaveLength(0);

    // Filters should be cleared
    expect(plugin.getFilters()).toHaveLength(0);
    expect(grid.requestRender).toHaveBeenCalled();
    grid._cleanup();
  });

  it('clearFieldFilter with { silent: true } should not emit filter-change', () => {
    const plugin = new FilteringPlugin();
    const grid = createGridMock();
    plugin.attach(grid as any);

    // Set two filters
    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'A' });
    plugin.setFilter('age', { type: 'number', operator: 'greaterThan', value: 30 });
    grid.dispatchEvent.mockClear();

    // Clear one silently
    plugin.clearFieldFilter('name', { silent: true });

    const filterChangeEvents = (grid.dispatchEvent.mock.calls as [CustomEvent][]).filter(
      ([e]) => e.type === 'filter-change',
    );
    expect(filterChangeEvents).toHaveLength(0);

    // Only the 'age' filter should remain
    expect(plugin.getFilters()).toHaveLength(1);
    expect(plugin.isFieldFiltered('name')).toBe(false);
    expect(plugin.isFieldFiltered('age')).toBe(true);
    grid._cleanup();
  });

  // #region trackColumnState

  it('getColumnState returns undefined when trackColumnState is false (default)', () => {
    const plugin = new FilteringPlugin();
    const grid = createGridMock();
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'Alice' });
    expect(plugin.getColumnState('name')).toBeUndefined();
    grid._cleanup();
  });

  it('getColumnState returns filter state when trackColumnState is true', () => {
    const plugin = new FilteringPlugin({ trackColumnState: true });
    const grid = createGridMock();
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'Alice' });
    const state = plugin.getColumnState('name');
    expect(state).toBeDefined();
    expect(state?.filter).toEqual({
      type: 'text',
      operator: 'contains',
      value: 'Alice',
      valueTo: undefined,
    });
    grid._cleanup();
  });

  it('getColumnState returns undefined for unfiltered column even with trackColumnState', () => {
    const plugin = new FilteringPlugin({ trackColumnState: true });
    const grid = createGridMock();
    plugin.attach(grid as any);

    expect(plugin.getColumnState('name')).toBeUndefined();
    grid._cleanup();
  });

  it('applyColumnState is a no-op when trackColumnState is false', () => {
    const plugin = new FilteringPlugin();
    const grid = createGridMock();
    plugin.attach(grid as any);

    plugin.applyColumnState('name', {
      field: 'name',
      order: 0,
      visible: true,
      filter: { type: 'text', operator: 'contains', value: 'Alice' },
    });
    expect(plugin.getFilter('name')).toBeUndefined();
    grid._cleanup();
  });

  it('applyColumnState restores filter when trackColumnState is true', () => {
    const plugin = new FilteringPlugin({ trackColumnState: true });
    const grid = createRestoreGridMock();
    plugin.attach(grid as any);

    plugin.applyColumnState('name', {
      field: 'name',
      order: 0,
      visible: true,
      filter: { type: 'text', operator: 'contains', value: 'Alice' },
    });
    const filter = plugin.getFilter('name');
    expect(filter).toBeDefined();
    expect(filter?.field).toBe('name');
    expect(filter?.operator).toBe('contains');
    expect(filter?.value).toBe('Alice');
    grid._cleanup();
  });

  describe('column-state restore notification (#647)', () => {
    const nameState = (value?: unknown) => ({
      field: 'name',
      order: 0,
      visible: true,
      ...(value === undefined ? {} : { filter: { type: 'set' as const, operator: 'in', value } }),
    });

    function setup() {
      const plugin = new FilteringPlugin({ trackColumnState: true });
      const grid = createRestoreGridMock();
      const emitPluginEvent = vi.fn();
      (grid as any)._pluginManager = { emitPluginEvent, subscribe: vi.fn(), unsubscribeAll: vi.fn() };
      (grid as any).requestStateChange = vi.fn();
      plugin.attach(grid as any);
      return { plugin, grid, emitPluginEvent };
    }

    function seedInitialFilter(plugin: FilteringPlugin, clearNotifications: () => void) {
      plugin.applyColumnState('name', nameState(['A']));
      plugin.onColumnStateOrderApplied();
      clearNotifications();
    }

    it('emits one plugin-bus filter-change after a restore that changed the model', () => {
      const { plugin, grid, emitPluginEvent } = setup();

      plugin.applyColumnState('name', nameState(['A']));
      plugin.applyColumnState('age', { field: 'age', order: 1, visible: true });
      expect(emitPluginEvent).not.toHaveBeenCalled();
      plugin.onColumnStateOrderApplied();

      expect(emitPluginEvent).toHaveBeenCalledTimes(1);
      expect(emitPluginEvent).toHaveBeenCalledWith('filter-change', {
        filters: [expect.objectContaining({ field: 'name', value: ['A'] })],
        source: 'column-state',
      });
      // A restore is not a user edit: no public event and no state-change request.
      expect(grid.dispatchEvent).not.toHaveBeenCalled();
      expect((grid as any).requestStateChange).not.toHaveBeenCalled();
      grid._cleanup();
    });

    it('runs filterHandler without duplicating the synchronous restore notification', async () => {
      let resolveHandler!: (rows: unknown[]) => void;
      const filterHandler = vi.fn<(_: FilterModel[], __: unknown[]) => Promise<unknown[]>>(
        () =>
          new Promise<unknown[]>((resolve) => {
            resolveHandler = resolve;
          }),
      );
      const plugin = new FilteringPlugin({ trackColumnState: true, filterHandler });
      const grid = createRestoreGridMock([{ id: 1, name: 'Alice' }]);
      const emitPluginEvent = vi.fn();
      (grid as any)._pluginManager = { emitPluginEvent, subscribe: vi.fn(), unsubscribeAll: vi.fn() };
      (grid as any).requestStateChange = vi.fn();
      plugin.attach(grid as any);
      const publicFilterChange = vi.fn();
      grid._hostElement.addEventListener('filter-change', publicFilterChange);

      plugin.applyColumnState('name', nameState(['A']));
      plugin.onColumnStateOrderApplied();

      expect(filterHandler).toHaveBeenCalledOnce();
      expect(emitPluginEvent).toHaveBeenCalledTimes(1);
      expect(emitPluginEvent).toHaveBeenCalledWith('filter-change', {
        filters: [expect.objectContaining({ field: 'name', value: ['A'] })],
        source: 'column-state',
      });
      expect(publicFilterChange).not.toHaveBeenCalled();
      expect((grid as any).requestStateChange).not.toHaveBeenCalled();

      resolveHandler([{ id: 2, name: 'filtered' }]);
      await Promise.resolve();

      expect(grid.rows).toEqual([{ id: 2, name: 'filtered' }]);
      expect(emitPluginEvent).toHaveBeenCalledTimes(2);
      expect(emitPluginEvent).toHaveBeenNthCalledWith(2, 'filter-result-commit', {});

      plugin.applyColumnState('name', nameState(['A']));
      plugin.onColumnStateOrderApplied();
      expect(filterHandler).toHaveBeenCalledOnce();
      expect(emitPluginEvent).toHaveBeenCalledTimes(2);

      plugin.applyColumnState('name', nameState());
      plugin.onColumnStateOrderApplied();
      expect(filterHandler).toHaveBeenCalledTimes(2);
      expect(filterHandler.mock.calls[1][0]).toEqual([]);
      expect(emitPluginEvent).toHaveBeenCalledTimes(3);
      resolveHandler([{ id: 1, name: 'Alice' }]);
      await Promise.resolve();
      expect(grid.rows).toEqual([{ id: 1, name: 'Alice' }]);
      expect(emitPluginEvent).toHaveBeenCalledTimes(4);
      expect(emitPluginEvent).toHaveBeenNthCalledWith(4, 'filter-result-commit', {});
      grid._cleanup();
    });

    it('stays silent when the restored filter equals the current one', () => {
      const { plugin, grid, emitPluginEvent } = setup();
      seedInitialFilter(plugin, () => emitPluginEvent.mockClear());

      plugin.applyColumnState('name', nameState(['A']));
      plugin.applyColumnState('age', { field: 'age', order: 1, visible: true });
      plugin.onColumnStateOrderApplied();

      expect(emitPluginEvent).not.toHaveBeenCalled();
      grid._cleanup();
    });

    it('copies filter arrays from applied column state', () => {
      const { plugin, grid } = setup();
      const values = ['A'];

      plugin.applyColumnState('name', nameState(values));
      values[0] = 'B';

      expect(plugin.getFilter('name')?.value).toEqual(['A']);
      grid._cleanup();
    });

    it('copies Date values at both column-state boundaries', () => {
      const { plugin, grid, emitPluginEvent } = setup();
      const dateState = (value: Date) => ({
        field: 'age',
        order: 1,
        visible: true,
        filter: { type: 'date' as const, operator: 'greaterThan' as const, value },
      });
      const sourceDate = new Date(Date.UTC(2025, 0, 1));
      const activeDate = new Date(sourceDate);

      plugin.applyColumnState('age', dateState(sourceDate));
      plugin.onColumnStateOrderApplied();
      sourceDate.setTime(0);

      expect(plugin.getFilter('age')?.value).toEqual(activeDate);

      const snapshot = plugin.getColumnState('age');
      const snapshotDate = snapshot?.filter?.value;
      if (!(snapshotDate instanceof Date)) throw new Error('Expected a Date filter value');

      emitPluginEvent.mockClear();
      plugin.applyColumnState('age', dateState(snapshotDate));
      plugin.onColumnStateOrderApplied();
      expect(emitPluginEvent).not.toHaveBeenCalled();

      snapshotDate.setTime(Date.UTC(2025, 0, 2));
      expect(plugin.getFilter('age')?.value).toEqual(activeDate);

      plugin.applyColumnState('age', dateState(snapshotDate));
      plugin.onColumnStateOrderApplied();
      const restoredDate = new Date(snapshotDate);
      snapshotDate.setTime(Date.UTC(2025, 0, 3));

      expect(plugin.getFilter('age')?.value).toEqual(restoredDate);
      expect(emitPluginEvent).toHaveBeenCalledTimes(1);
      grid._cleanup();
    });

    it('emits when reapplying a mutated column-state snapshot', () => {
      const { plugin, grid, emitPluginEvent } = setup();
      seedInitialFilter(plugin, () => emitPluginEvent.mockClear());

      const snapshot = plugin.getColumnState('name');
      const values = snapshot?.filter?.value;
      if (!Array.isArray(values)) throw new Error('Expected a set-filter value array');
      values[0] = 'B';

      plugin.applyColumnState('name', { ...nameState(), ...snapshot });
      plugin.onColumnStateOrderApplied();

      expect(plugin.getFilter('name')?.value).toEqual(['B']);
      expect(emitPluginEvent).toHaveBeenCalledWith('filter-change', {
        filters: [expect.objectContaining({ field: 'name', value: ['B'] })],
        source: 'column-state',
      });
      grid._cleanup();
    });

    it('compares set-filter values by membership rather than order', () => {
      const { plugin, grid, emitPluginEvent } = setup();
      const first = { id: 1 };
      const second = { id: 2 };

      plugin.applyColumnState('name', nameState([first, second]));
      plugin.onColumnStateOrderApplied();
      emitPluginEvent.mockClear();

      plugin.applyColumnState('name', nameState([second, first]));
      plugin.onColumnStateOrderApplied();

      expect(emitPluginEvent).not.toHaveBeenCalled();
      grid._cleanup();
    });

    it('treats distinct object references as changed set-filter state', () => {
      const { plugin, grid, emitPluginEvent } = setup();
      const first = { id: 1 };
      const second = { id: 1 };

      plugin.applyColumnState('name', nameState([first]));
      plugin.onColumnStateOrderApplied();
      emitPluginEvent.mockClear();

      plugin.applyColumnState('name', nameState([second]));
      plugin.onColumnStateOrderApplied();

      const values = plugin.getFilter('name')?.value;
      if (!Array.isArray(values)) throw new Error('Expected a set-filter value array');
      expect(values[0]).toBe(second);
      expect(emitPluginEvent).toHaveBeenCalledTimes(1);
      grid._cleanup();
    });

    it('treats Infinity and null as distinct restored numeric thresholds', () => {
      const { plugin, grid, emitPluginEvent } = setup();
      const numberState = (value: unknown) => ({
        field: 'age',
        order: 0,
        visible: true,
        filter: { type: 'number' as const, operator: 'greaterThan' as const, value },
      });

      plugin.applyColumnState('age', numberState(Infinity));
      plugin.onColumnStateOrderApplied();
      emitPluginEvent.mockClear();

      plugin.applyColumnState('age', numberState(null));
      plugin.onColumnStateOrderApplied();

      expect(plugin.getFilter('age')?.value).toBeNull();
      expect(emitPluginEvent).toHaveBeenCalledTimes(1);
      grid._cleanup();
    });

    it('compares BigInt filter values without JSON serialization', () => {
      const { plugin, grid, emitPluginEvent } = setup();
      const textState = (value: bigint) => ({
        field: 'name',
        order: 0,
        visible: true,
        filter: { type: 'text' as const, operator: 'contains' as const, value },
      });

      plugin.applyColumnState('name', textState(BigInt(1)));
      plugin.onColumnStateOrderApplied();
      emitPluginEvent.mockClear();

      expect(() => plugin.applyColumnState('name', textState(BigInt(2)))).not.toThrow();
      plugin.onColumnStateOrderApplied();

      expect(plugin.getFilter('name')?.value).toBe(BigInt(2));
      expect(emitPluginEvent).toHaveBeenCalledTimes(1);
      grid._cleanup();
    });

    it('emits when a restore removes an active filter', () => {
      const { plugin, grid, emitPluginEvent } = setup();
      seedInitialFilter(plugin, () => emitPluginEvent.mockClear());

      plugin.applyColumnState('name', nameState());
      plugin.onColumnStateOrderApplied();

      expect(plugin.getFilter('name')).toBeUndefined();
      expect(emitPluginEvent).toHaveBeenCalledWith('filter-change', { filters: [], source: 'column-state' });
      grid._cleanup();
    });
  });

  it('setFilter calls requestStateChange when trackColumnState is true', () => {
    const plugin = new FilteringPlugin({ trackColumnState: true });
    const grid = createGridMock();
    (grid as any).requestStateChange = vi.fn();
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'Alice' });
    expect((grid as any).requestStateChange).toHaveBeenCalled();
    grid._cleanup();
  });

  it('setFilter does not call requestStateChange when trackColumnState is false', () => {
    const plugin = new FilteringPlugin();
    const grid = createGridMock();
    (grid as any).requestStateChange = vi.fn();
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'Alice' });
    expect((grid as any).requestStateChange).not.toHaveBeenCalled();
    grid._cleanup();
  });

  it('setFilter with { silent: true } does not call requestStateChange even with trackColumnState', () => {
    const plugin = new FilteringPlugin({ trackColumnState: true });
    const grid = createGridMock();
    (grid as any).requestStateChange = vi.fn();
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'Alice' }, { silent: true });
    expect((grid as any).requestStateChange).not.toHaveBeenCalled();
    grid._cleanup();
  });

  it('setFilterModel calls requestStateChange when trackColumnState is true', () => {
    const plugin = new FilteringPlugin({ trackColumnState: true });
    const grid = createGridMock();
    (grid as any).requestStateChange = vi.fn();
    plugin.attach(grid as any);

    plugin.setFilterModel([{ field: 'name', type: 'text', operator: 'contains', value: 'A' }]);
    expect((grid as any).requestStateChange).toHaveBeenCalled();
    grid._cleanup();
  });

  it('clearAllFilters calls requestStateChange when trackColumnState is true', () => {
    const plugin = new FilteringPlugin({ trackColumnState: true });
    const grid = createGridMock();
    (grid as any).requestStateChange = vi.fn();
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'A' });
    (grid as any).requestStateChange.mockClear();

    plugin.clearAllFilters();
    expect((grid as any).requestStateChange).toHaveBeenCalled();
    grid._cleanup();
  });

  it('clearFieldFilter calls requestStateChange when trackColumnState is true', () => {
    const plugin = new FilteringPlugin({ trackColumnState: true });
    const grid = createGridMock();
    (grid as any).requestStateChange = vi.fn();
    plugin.attach(grid as any);

    plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'A' });
    (grid as any).requestStateChange.mockClear();

    plugin.clearFieldFilter('name');
    expect((grid as any).requestStateChange).toHaveBeenCalled();
    grid._cleanup();
  });

  it('processRows should recompute excludedValues for in filters when data changes (regression: stale panel state)', () => {
    const initialRows = [{ grade: 'Gudrun Blend' }, { grade: 'Mariner Blend' }];
    const plugin = new FilteringPlugin();
    const grid = createGridMock(initialRows);
    plugin.attach(grid as any);

    // Set an `in` filter for two grades
    plugin.setFilter('grade', { type: 'set', operator: 'in', value: ['Gudrun Blend', 'Mariner Blend'] });
    plugin.processRows(initialRows);

    // excludedValues should be empty (no extra unique values)
    const excludedBefore = (plugin as any).excludedValues.get('grade') as Set<unknown>;
    expect(excludedBefore?.size ?? 0).toBe(0);

    // Data changes — a new grade appears in the dataset
    const newRows = [{ grade: 'Gudrun Blend' }, { grade: 'Mariner Blend' }, { grade: 'Skarv' }];
    (grid as any).sourceRows = newRows;
    (grid as any).rows = newRows;

    const result = plugin.processRows(newRows);

    // The `in` filter should still only pass the two selected grades
    expect(result).toHaveLength(2);
    expect(result.map((r: any) => r.grade).sort()).toEqual(['Gudrun Blend', 'Mariner Blend']);

    // excludedValues must now include 'Skarv' so the filter panel shows it unchecked
    const excludedAfter = (plugin as any).excludedValues.get('grade') as Set<unknown>;
    expect(excludedAfter).toBeDefined();
    expect(excludedAfter.has('Skarv')).toBe(true);
    expect(excludedAfter.has('Gudrun Blend')).toBe(false);
    expect(excludedAfter.has('Mariner Blend')).toBe(false);
    grid._cleanup();
  });

  it('processRows should drop disappeared values from excludedValues when data shrinks', () => {
    const initialRows = [{ grade: 'Gudrun Blend' }, { grade: 'Mariner Blend' }, { grade: 'Skarv' }];
    const plugin = new FilteringPlugin();
    const grid = createGridMock(initialRows);
    plugin.attach(grid as any);

    // Select only two of three — 'Skarv' should be excluded
    plugin.setFilter('grade', { type: 'set', operator: 'in', value: ['Gudrun Blend', 'Mariner Blend'] });
    plugin.processRows(initialRows);

    const excludedBefore = (plugin as any).excludedValues.get('grade') as Set<unknown>;
    expect(excludedBefore.has('Skarv')).toBe(true);

    // Data changes — 'Skarv' disappears from the dataset entirely
    const newRows = [{ grade: 'Gudrun Blend' }, { grade: 'Mariner Blend' }];
    (grid as any).sourceRows = newRows;
    (grid as any).rows = newRows;

    plugin.processRows(newRows);

    // excludedValues should no longer contain 'Skarv'
    const excludedAfter = (plugin as any).excludedValues.get('grade') as Set<unknown>;
    expect(excludedAfter?.has('Skarv') ?? false).toBe(false);
    expect(excludedAfter?.size ?? 0).toBe(0);
    grid._cleanup();
  });

  it('processRows should recompute excludedValues for multiple in filters on different fields', () => {
    const initialRows = [
      { grade: 'Gudrun Blend', region: 'North Sea' },
      { grade: 'Mariner Blend', region: 'North Sea' },
    ];
    const plugin = new FilteringPlugin();
    const grid = createGridMock(initialRows);
    plugin.attach(grid as any);

    plugin.setFilter('grade', { type: 'set', operator: 'in', value: ['Gudrun Blend', 'Mariner Blend'] });
    plugin.setFilter('region', { type: 'set', operator: 'in', value: ['North Sea'] });
    plugin.processRows(initialRows);

    // New data adds a grade and a region
    const newRows = [
      { grade: 'Gudrun Blend', region: 'North Sea' },
      { grade: 'Mariner Blend', region: 'North Sea' },
      { grade: 'Skarv', region: 'Norwegian Sea' },
    ];
    (grid as any).sourceRows = newRows;
    (grid as any).rows = newRows;

    const result = plugin.processRows(newRows);

    // Only rows matching both filters should pass
    expect(result).toHaveLength(2);

    // Both fields should have updated excludedValues
    const gradeExcluded = (plugin as any).excludedValues.get('grade') as Set<unknown>;
    expect(gradeExcluded.has('Skarv')).toBe(true);

    const regionExcluded = (plugin as any).excludedValues.get('region') as Set<unknown>;
    expect(regionExcluded.has('Norwegian Sea')).toBe(true);
    expect(regionExcluded.has('North Sea')).toBe(false);
    grid._cleanup();
  });

  it('processRows should not mutate notIn excludedValues when data changes', () => {
    const initialRows = [{ grade: 'Gudrun Blend' }, { grade: 'Mariner Blend' }, { grade: 'Skarv' }];
    const plugin = new FilteringPlugin();
    const grid = createGridMock(initialRows);
    plugin.attach(grid as any);

    // notIn filter: exclude 'Skarv' (only Gudrun and Mariner pass)
    plugin.setFilter('grade', { type: 'set', operator: 'notIn', value: ['Skarv'] });
    plugin.processRows(initialRows);

    const excludedBefore = (plugin as any).excludedValues.get('grade') as Set<unknown>;
    expect(excludedBefore).toBeDefined();
    expect(excludedBefore.has('Skarv')).toBe(true);
    expect(excludedBefore.size).toBe(1);

    // Data changes — a new grade appears
    const newRows = [
      { grade: 'Gudrun Blend' },
      { grade: 'Mariner Blend' },
      { grade: 'Skarv' },
      { grade: 'Johan Sverdrup' },
    ];
    (grid as any).sourceRows = newRows;
    (grid as any).rows = newRows;

    const result = plugin.processRows(newRows);

    // notIn should still only exclude 'Skarv', passing 3 rows
    expect(result).toHaveLength(3);
    expect(result.map((r: any) => r.grade).sort()).toEqual(['Gudrun Blend', 'Johan Sverdrup', 'Mariner Blend']);

    // excludedValues should be unchanged — still only 'Skarv'
    const excludedAfter = (plugin as any).excludedValues.get('grade') as Set<unknown>;
    expect(excludedAfter.size).toBe(1);
    expect(excludedAfter.has('Skarv')).toBe(true);
    expect(excludedAfter.has('Johan Sverdrup')).toBe(false);
    grid._cleanup();
  });

  // #endregion

  // #region Stale Filter Detection (#166)

  describe('getStaleFilters', () => {
    it('should detect stale notIn filter when all values are excluded', () => {
      const rows = [{ status: 'Active' }, { status: 'Pending' }];
      const plugin = new FilteringPlugin();
      const grid = createGridMock(rows);
      plugin.attach(grid as any);

      // Exclude all values → stale
      plugin.setFilter('status', { type: 'set', operator: 'notIn', value: ['Active', 'Pending'] });
      expect(plugin.getStaleFilters()).toHaveLength(1);
      expect(plugin.getStaleFilters()[0].field).toBe('status');
      grid._cleanup();
    });

    it('should not flag notIn filter as stale when some values remain selected', () => {
      const rows = [{ status: 'Active' }, { status: 'Pending' }];
      const plugin = new FilteringPlugin();
      const grid = createGridMock(rows);
      plugin.attach(grid as any);

      plugin.setFilter('status', { type: 'set', operator: 'notIn', value: ['Pending'] });
      expect(plugin.getStaleFilters()).toHaveLength(0);
      grid._cleanup();
    });

    it('should detect stale in filter when no included values exist in data', () => {
      const rows = [{ status: 'Active' }, { status: 'Pending' }];
      const plugin = new FilteringPlugin();
      const grid = createGridMock(rows);
      plugin.attach(grid as any);

      plugin.setFilter('status', { type: 'set', operator: 'in', value: ['Archived', 'Deleted'] });
      expect(plugin.getStaleFilters()).toHaveLength(1);
      grid._cleanup();
    });

    it('should not flag in filter as stale when some values exist', () => {
      const rows = [{ status: 'Active' }, { status: 'Pending' }];
      const plugin = new FilteringPlugin();
      const grid = createGridMock(rows);
      plugin.attach(grid as any);

      plugin.setFilter('status', { type: 'set', operator: 'in', value: ['Active', 'Archived'] });
      expect(plugin.getStaleFilters()).toHaveLength(0);
      grid._cleanup();
    });

    it('should ignore non-set filters', () => {
      const rows = [{ name: 'Alice' }];
      const plugin = new FilteringPlugin();
      const grid = createGridMock(rows);
      plugin.attach(grid as any);

      plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'xyz' });
      expect(plugin.getStaleFilters()).toHaveLength(0);
      grid._cleanup();
    });
  });

  // #endregion

  // #region Blank Filter Toggle Helpers (#169)

  describe('getBlankMode', () => {
    it('should return all when no filter', () => {
      const plugin = new FilteringPlugin();
      const grid = createGridMock();
      plugin.attach(grid as any);

      expect(plugin.getBlankMode('field')).toBe('all');
      grid._cleanup();
    });

    it('should return blanksOnly for blank operator', () => {
      const plugin = new FilteringPlugin();
      const grid = createGridMock();
      plugin.attach(grid as any);

      plugin.setFilter('field', { type: 'text', operator: 'blank', value: '' });
      expect(plugin.getBlankMode('field')).toBe('blanksOnly');
      grid._cleanup();
    });

    it('should return nonBlanksOnly for notBlank operator', () => {
      const plugin = new FilteringPlugin();
      const grid = createGridMock();
      plugin.attach(grid as any);

      plugin.setFilter('field', { type: 'text', operator: 'notBlank', value: '' });
      expect(plugin.getBlankMode('field')).toBe('nonBlanksOnly');
      grid._cleanup();
    });
  });

  describe('toggleBlankFilter', () => {
    it('should set blank operator for blanksOnly mode', () => {
      const plugin = new FilteringPlugin();
      const grid = createGridMock();
      plugin.attach(grid as any);

      plugin.toggleBlankFilter('field', 'blanksOnly');
      const filter = plugin.getFilter('field');
      expect(filter?.operator).toBe('blank');
      grid._cleanup();
    });

    it('should set notBlank operator for nonBlanksOnly mode', () => {
      const plugin = new FilteringPlugin();
      const grid = createGridMock();
      plugin.attach(grid as any);

      plugin.toggleBlankFilter('field', 'nonBlanksOnly');
      const filter = plugin.getFilter('field');
      expect(filter?.operator).toBe('notBlank');
      grid._cleanup();
    });

    it('should clear filter for all mode', () => {
      const plugin = new FilteringPlugin();
      const grid = createGridMock();
      plugin.attach(grid as any);

      plugin.toggleBlankFilter('field', 'blanksOnly');
      expect(plugin.isFieldFiltered('field')).toBe(true);

      plugin.toggleBlankFilter('field', 'all');
      expect(plugin.isFieldFiltered('field')).toBe(false);
      grid._cleanup();
    });

    it('should stash active range filter and restore on all', () => {
      const rows = [{ price: 10 }, { price: 50 }, { price: null }];
      const plugin = new FilteringPlugin();
      const grid = createGridMock(rows);
      plugin.attach(grid as any);

      // Set a range filter first
      plugin.setFilter('price', { type: 'number', operator: 'between', value: 10, valueTo: 50 });
      expect(plugin.getFilter('price')?.operator).toBe('between');

      // Switch to blanksOnly — should stash the range
      plugin.toggleBlankFilter('price', 'blanksOnly');
      expect(plugin.getFilter('price')?.operator).toBe('blank');

      // Switch back to all — should restore the stashed range
      plugin.toggleBlankFilter('price', 'all');
      const restored = plugin.getFilter('price');
      expect(restored?.operator).toBe('between');
      expect(restored?.value).toBe(10);
      expect(restored?.valueTo).toBe(50);
      grid._cleanup();
    });

    it('should preserve stash when toggling between blank modes', () => {
      const plugin = new FilteringPlugin();
      const grid = createGridMock();
      plugin.attach(grid as any);

      // Set a text filter then switch to blanksOnly
      plugin.setFilter('name', { type: 'text', operator: 'contains', value: 'xyz' });
      plugin.toggleBlankFilter('name', 'blanksOnly');

      // Toggle to nonBlanksOnly — stash should be preserved
      plugin.toggleBlankFilter('name', 'nonBlanksOnly');
      expect(plugin.getFilter('name')?.operator).toBe('notBlank');

      // Restore
      plugin.toggleBlankFilter('name', 'all');
      expect(plugin.getFilter('name')?.operator).toBe('contains');
      expect(plugin.getFilter('name')?.value).toBe('xyz');
      grid._cleanup();
    });
  });

  // #endregion

  // #region Panel close handler cleanup
  describe('setupPanelCloseHandler cleanup on detach', () => {
    it('keeps the filter panel styled and in the same shadow root as its trigger (#857)', async () => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const root = host.attachShadow({ mode: 'open' });
      const button = document.createElement('button');
      root.appendChild(button);
      const plugin = new FilteringPlugin();
      const grid = createGridMock([{ name: 'A' }], [{ field: 'name', header: 'Name' }]);
      plugin.attach(grid as any);
      (plugin as any).toggleFilterPanel('name', { field: 'name', header: 'Name' }, button);
      const panel = root.querySelector('.tbw-filter-panel') as HTMLElement;
      expect(panel).not.toBeNull();
      expect(button.getAttribute('aria-controls')).toBe(panel.id);
      expect(panel.getRootNode()).toBe(root);
      expect(root.querySelector('#tbw-filter-panel-styles')).not.toBeNull();
      await new Promise((resolve) => setTimeout(resolve, 0));
      const input = document.createElement('input');
      panel.appendChild(input);
      input.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
      expect(panel.isConnected).toBe(true);
      input.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true }));
      expect(panel.isConnected).toBe(true);
      plugin.detach();
      host.remove();
      grid._cleanup();
    });

    it('mounts in document.body when the trigger root is nested in a closed shadow root (#857)', async () => {
      const outer = document.body.appendChild(document.createElement('div'));
      const closedRoot = outer.attachShadow({ mode: 'closed' });
      const inner = closedRoot.appendChild(document.createElement('div'));
      const button = inner.attachShadow({ mode: 'open' }).appendChild(document.createElement('button'));
      const plugin = new FilteringPlugin();
      const grid = createGridMock([{ name: 'A' }], [{ field: 'name', header: 'Name' }]);
      plugin.attach(grid as any);
      (plugin as any).toggleFilterPanel('name', { field: 'name', header: 'Name' }, button);
      const panel = document.body.querySelector(':scope > .tbw-filter-panel') as HTMLElement;
      expect(panel).not.toBeNull();
      await new Promise((resolve) => setTimeout(resolve, 0));
      panel
        .querySelector('input[type="checkbox"]')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
      expect(panel.isConnected).toBe(true);
      plugin.detach();
      outer.remove();
      grid._cleanup();
    });

    it('moves focus into async values in a shadow-root filter panel', async () => {
      let resolveValues!: (values: unknown[]) => void;
      const plugin = new FilteringPlugin({
        valuesHandler: () =>
          new Promise((resolve) => {
            resolveValues = resolve;
          }),
      });
      const host = document.createElement('div');
      document.body.appendChild(host);
      const root = host.attachShadow({ mode: 'open' });
      const button = root.appendChild(document.createElement('button'));
      const grid = createGridMock([{ name: 'A' }], [{ field: 'name', header: 'Name' }]);
      plugin.attach(grid as any);
      button.focus();
      (plugin as any).toggleFilterPanel('name', { field: 'name', header: 'Name' }, button);
      const panel = root.querySelector('.tbw-filter-panel') as HTMLElement;
      expect(root.activeElement).toBe(panel);

      resolveValues(['A']);
      await Promise.resolve();
      await Promise.resolve();

      const firstControl = panel.querySelector<HTMLElement>('input, select, button');
      expect(firstControl).not.toBeNull();
      expect(root.activeElement).toBe(firstControl);
      plugin.detach();
      host.remove();
      grid._cleanup();
    });

    it('keeps a closed-shadow-root filter panel in the document root', async () => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const hostRoot = host.attachShadow({ mode: 'closed' });
      const button = hostRoot.appendChild(document.createElement('button'));
      const plugin = new FilteringPlugin();
      const grid = createGridMock([{ name: 'A' }], [{ field: 'name', header: 'Name' }]);
      plugin.attach(grid as any);
      (plugin as any).toggleFilterPanel('name', { field: 'name', header: 'Name' }, button);
      const panel = document.body.querySelector(':scope > .tbw-filter-panel') as HTMLElement;
      expect(panel).not.toBeNull();
      expect(panel.getRootNode()).toBe(document);
      await new Promise((resolve) => setTimeout(resolve, 0));
      const input = panel.appendChild(document.createElement('input'));
      input.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
      expect(panel.isConnected).toBe(true);
      input.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true }));
      expect(panel.isConnected).toBe(true);
      plugin.detach();
      host.remove();
      grid._cleanup();
    });

    it('does not close the filter panel when Escape was handled by a custom control (#857)', () => {
      const plugin = new FilteringPlugin();
      const grid = createGridMock([{ name: 'A' }], [{ field: 'name', header: 'Name' }]);
      plugin.attach(grid as any);
      const button = document.createElement('button');
      document.body.appendChild(button);
      (plugin as any).toggleFilterPanel('name', { field: 'name', header: 'Name' }, button);
      const panel = document.body.querySelector(':scope > .tbw-filter-panel') as HTMLElement;
      const customControl = panel.appendChild(document.createElement('input'));
      customControl.addEventListener('keydown', (event) => event.preventDefault());
      customControl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      expect(document.body.querySelector(':scope > .tbw-filter-panel')).not.toBeNull();
      grid._cleanup();
    });

    it('does not restore trigger focus when an outside press focuses another control (#857)', () => {
      vi.useFakeTimers();
      const plugin = new FilteringPlugin();
      const grid = createGridMock([{ name: 'A' }], [{ field: 'name', header: 'Name' }]);
      plugin.attach(grid as any);
      const button = document.createElement('button');
      const outside = document.createElement('button');
      document.body.append(button, outside);
      (plugin as any).toggleFilterPanel('name', { field: 'name', header: 'Name' }, button);
      vi.advanceTimersByTime(1);
      outside.focus();
      document.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(document.activeElement).toBe(outside);
      grid._cleanup();
      vi.useRealTimers();
    });

    it('focuses and dismisses an async loading panel without stealing focus after resolution (#857)', async () => {
      let resolveValues!: (values: unknown[]) => void;
      const plugin = new FilteringPlugin({
        valuesHandler: () =>
          new Promise((resolve) => {
            resolveValues = resolve;
          }),
      });
      const grid = createGridMock([{ name: 'A' }], [{ field: 'name', header: 'Name' }]);
      plugin.attach(grid as any);
      const button = document.createElement('button');
      document.body.appendChild(button);
      button.focus();
      (plugin as any).toggleFilterPanel('name', { field: 'name', header: 'Name' }, button);
      const panel = document.body.querySelector(':scope > .tbw-filter-panel') as HTMLElement;
      expect(document.activeElement).toBe(panel);
      const outside = document.createElement('button');
      document.body.appendChild(outside);
      outside.focus();
      resolveValues(['A']);
      await Promise.resolve();
      await Promise.resolve();
      expect(document.activeElement).toBe(outside);
      expect(document.body.querySelector(':scope > .tbw-filter-panel')).not.toBeNull();
      grid._cleanup();
    });

    it('moves focus into and out of the header filter panel and exposes its open state (#857)', () => {
      const plugin = new FilteringPlugin();
      const grid = createGridMock([{ name: 'A' }], [{ field: 'name', header: 'Name' }]);
      plugin.attach(grid as any);

      const button = document.createElement('button');
      document.body.appendChild(button);
      button.focus();
      (plugin as any).toggleFilterPanel('name', { field: 'name', header: 'Name' }, button);

      const panel = document.body.querySelector(':scope > .tbw-filter-panel') as HTMLElement;
      expect(panel).not.toBeNull();
      expect(button.getAttribute('aria-expanded')).toBe('true');
      expect(button.getAttribute('aria-controls')).toBe(panel.id);

      const firstControl = panel.querySelector<HTMLElement>('input, select, button');
      expect(firstControl).not.toBeNull();
      expect(document.activeElement).toBe(firstControl);

      panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(document.body.querySelector(':scope > .tbw-filter-panel')).toBeNull();
      expect(document.activeElement).toBe(button);
      expect(button.getAttribute('aria-expanded')).toBe('false');

      (plugin as any).toggleFilterPanel('name', { field: 'name', header: 'Name' }, button);
      const reopened = document.body.querySelector(':scope > .tbw-filter-panel') as HTMLElement;
      const apply = [...reopened.querySelectorAll('button')].find((item) => item.textContent === 'Apply');
      expect(apply).toBeDefined();
      apply!.click();
      expect(document.activeElement).toBe(button);

      button.remove();
      grid._cleanup();
    });

    const openCustomPanel = (renderer: (container: HTMLElement) => void) => {
      const plugin = new FilteringPlugin({ filterPanelRenderer: renderer });
      const grid = createGridMock([{ name: 'A' }], [{ field: 'name', header: 'Name' }]);
      plugin.attach(grid as any);
      const button = document.body.appendChild(document.createElement('button'));
      button.focus();
      (plugin as any).toggleFilterPanel('name', { field: 'name', header: 'Name' }, button);
      const panel = document.body.querySelector(':scope > .tbw-filter-panel') as HTMLElement;
      return { plugin, grid, button, panel };
    };

    it('skips disabled and unfocusable candidates when opening a custom panel (#857)', () => {
      const { grid, button } = openCustomPanel((container) => {
        const disabled = container.appendChild(document.createElement('button'));
        disabled.disabled = true;
        disabled.tabIndex = 0;
        const hidden = container.appendChild(document.createElement('input'));
        hidden.hidden = true;
        hidden.focus = () => undefined; // a hidden control refuses focus in a real browser
        container.appendChild(document.createElement('input')).id = 'visible';
      });
      expect(document.activeElement?.id).toBe('visible');
      button.remove();
      grid._cleanup();
    });

    it('moves focus to controls an adapter mounts after the panel opens (#857)', async () => {
      const { grid, button, panel } = openCustomPanel((container) => {
        const wrapper = container.appendChild(document.createElement('div')); // adapters mount into a wrapper later
        requestAnimationFrame(() => (wrapper.appendChild(document.createElement('input')).id = 'late'));
      });
      expect(document.activeElement).toBe(panel);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(document.activeElement?.id).toBe('late');
      button.remove();
      grid._cleanup();
    });

    it('does not pull focus back into a late-mounted panel after focus moved elsewhere (#857)', async () => {
      const outside = document.body.appendChild(document.createElement('input'));
      const { grid, button } = openCustomPanel((container) => {
        const wrapper = container.appendChild(document.createElement('div'));
        queueMicrotask(() => wrapper.appendChild(document.createElement('input')));
      });
      outside.focus();
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(document.activeElement).toBe(outside);
      button.remove();
      outside.remove();
      grid._cleanup();
    });

    it('anchors the header panel with CSS anchor positioning when supported (#857)', () => {
      const supports = vi.spyOn(CSS, 'supports').mockReturnValue(true);
      const { plugin, grid, button, panel } = openCustomPanel(() => undefined);
      expect((plugin as any).panelAnchorElement).toBe(button);
      // No fixed JS coordinates: the stylesheet's anchor() rules track scrolling.
      expect(panel.style.top).toBe('');
      expect(panel.style.left).toBe('');
      supports.mockRestore();
      button.remove();
      grid._cleanup();
    });

    it('unmounts an open filter panel through the adapter on detach (#813)', () => {
      const plugin = new FilteringPlugin();
      const grid = createGridMock([{ name: 'A' }], [{ field: 'name', header: 'Name' }]);
      const unmount = vi.fn();
      Object.assign(grid, { __frameworkAdapter: { unmount } });
      plugin.attach(grid as any);
      const panel = document.body.appendChild(document.createElement('div'));
      (plugin as any).panelElement = panel;

      plugin.detach();

      expect(unmount).toHaveBeenCalledWith(panel);
      expect(panel.isConnected).toBe(false);
      grid._cleanup();
    });
    it('should not leak document click listeners when detach is called before setTimeout fires', () => {
      vi.useFakeTimers();
      const plugin = new FilteringPlugin();
      const grid = createGridMock([{ name: 'A' }], [{ field: 'name', header: 'Name' }]);
      plugin.attach(grid as any);

      // Open a header filter panel (its outside-press listeners attach on the next tick).
      // Spy first: the listener binds closeFilterPanel when the panel opens.
      const closeSpy = vi.spyOn(plugin as any, 'closeFilterPanel');
      const button = document.createElement('button');
      document.body.appendChild(button);
      (plugin as any).toggleFilterPanel('name', { field: 'name' }, button);
      const panel = document.body.querySelector(':scope > .tbw-filter-panel') as HTMLElement;
      expect(panel).not.toBeNull();

      // Detach BEFORE the setTimeout fires — this is the race condition
      plugin.detach();
      const callsAfterDetach = closeSpy.mock.calls.length;

      // Now let the setTimeout fire
      vi.advanceTimersByTime(1);

      // Simulate a click on document — should NOT throw or call closeFilterPanel
      document.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(closeSpy).toHaveBeenCalledTimes(callsAfterDetach);

      button.remove();
      panel.remove();
      grid._cleanup();
      vi.useRealTimers();
    });
  });

  // #endregion

  // #endregion
});

// #endregion
