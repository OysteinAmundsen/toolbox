import type { FlattenedTreeRow } from './types';

/** Write a tree row's expansion and lazy-loading state to its row element. */
export function syncTreeRowState(rowEl: Element, treeRow: FlattenedTreeRow, isLoading: boolean): void {
  // Set aria-expanded on parent rows for screen readers. MUST clear it
  // on leaf rows: virtualization recycles row DOM elements, so a leaf
  // row reusing a previously-expanded parent's element would otherwise
  // inherit a stale `aria-expanded="true"` (issue #282). The matching
  // `.tbw-row-expanded` class is the public hook for theming expanded
  // rows — devs should style against the class, not the ARIA attribute.
  if (treeRow.hasChildren) {
    rowEl.setAttribute('aria-expanded', String(treeRow.isExpanded));
  } else if (rowEl.hasAttribute('aria-expanded')) {
    rowEl.removeAttribute('aria-expanded');
  }
  rowEl.classList.toggle('tbw-row-expanded', treeRow.hasChildren && treeRow.isExpanded);

  // Announce in-flight lazy child loading. MUST clear on the negative
  // branch — virtualization recycles row elements, so a row reusing a
  // previously-loading element would inherit a stale `aria-busy`. A row in
  // the CORE row-loading state (`.tbw-row-loading`: a ServerSide placeholder,
  // or `grid.setRowLoading()`) owns its own `aria-busy` — leave it alone.
  if (isLoading) {
    rowEl.setAttribute('aria-busy', 'true');
  } else if (rowEl.hasAttribute('aria-busy') && !rowEl.classList.contains('tbw-row-loading')) {
    rowEl.removeAttribute('aria-busy');
  }
}
