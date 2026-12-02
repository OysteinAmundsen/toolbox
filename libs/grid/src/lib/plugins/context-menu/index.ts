/**
 * Context Menu Plugin Entry Point
 * Re-exports plugin class and types for tree-shakeable imports.
 *
 * @module Plugins/Context Menu
 */
export { ContextMenuPlugin } from './context-menu-plugin';
export type {
  ContextMenuConfig,
  ContextMenuItem,
  ContextMenuOpenDetail,
  ContextMenuParams,
  ContextMenuSubPanelContext,
  ContextMenuSubPanelRenderer,
  HeaderContextMenuItem,
} from './types';

