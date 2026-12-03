/**
 * Format a Date as its local calendar day (`YYYY-MM-DD`), the value shape of
 * `<input type="date">`. Local getters match how core renders `Date`s
 * (`toLocaleDateString`); `toISOString()` would give the UTC day instead.
 */
export function formatLocalDate(date: Date): string {
  const y = String(date.getFullYear()).padStart(4, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
