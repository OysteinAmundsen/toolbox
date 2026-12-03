/**
 * Helpers shared by the built-in range filter panels (number, date).
 */

import type { FilterModel, FilterPanelParams } from './types';

/**
 * Snapshot a range panel's controls at render and return an Apply guard.
 *
 * The range panels can only represent `between`/`>=`/`<=`/`blank`, so any other
 * active filter (`notBlank`, `notEquals`, exact-instant dates, …) is shown lossily.
 * The guard closes the panel and returns `true` when a filter is active and no
 * control changed, so an unchanged Apply keeps that filter (#930).
 */
export function createUnchangedApplyGuard(
  params: FilterPanelParams,
  currentFilter: FilterModel | undefined,
  controls: HTMLInputElement[],
): () => boolean {
  const snapshot = () => controls.map((c) => (c.type === 'checkbox' ? String(c.checked) : c.value)).join('|');
  const initial = snapshot();
  return () => {
    if (!currentFilter || snapshot() !== initial) return false;
    params.closePanel();
    return true;
  };
}
