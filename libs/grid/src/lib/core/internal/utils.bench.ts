import { bench, describe } from 'vitest';
import { formatDateValue } from './utils';

describe('formatDateValue', () => {
  const date = new Date('2024-01-15T12:00:00Z');

  bench('date-only string', () => {
    formatDateValue('2024-01-15');
  });

  bench('Date object', () => {
    formatDateValue(date);
  });
});
