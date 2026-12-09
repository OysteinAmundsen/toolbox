/** Whether a row is synthesized by a plugin rather than supplied as consumer data. */
export function isSyntheticRow(row: unknown): boolean {
  if (typeof row !== 'object' || row === null) return false;

  return (
    ('__isGroupRow' in row && row.__isGroupRow === true) ||
    ('__loading' in row && row.__loading === true) ||
    ('__pivotIsGrandTotal' in row && row.__pivotIsGrandTotal === true) ||
    ('__pivotRowKey' in row && row.__pivotRowKey !== undefined)
  );
}
