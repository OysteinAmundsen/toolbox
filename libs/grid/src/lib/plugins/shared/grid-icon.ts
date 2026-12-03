import { toIconAttr } from '../../core/plugin/base-plugin';
import type { GridIcons } from '../../core/types';

/**
 * Markup for a grid icon placed in plugin-built content (context-menu items, tool-panel icons,
 * panel buttons): the `gridConfig.icons[key]` override, else an empty `data-icon` host that the
 * owning plugin's CSS binds to `--tbw-icon-<key>[-mask]` (#938). Never hard-code a glyph.
 */
export function gridIconHTML(icons: GridIcons | undefined, key: keyof GridIcons): string {
  const icon = icons?.[key];
  if (icon instanceof HTMLElement) return icon.outerHTML;
  return icon || `<span data-icon="${toIconAttr(key)}"></span>`;
}
