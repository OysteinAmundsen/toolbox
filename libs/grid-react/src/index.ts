/**
 * @packageDocumentation
 * @toolbox-web/grid-react - React adapter for @toolbox-web/grid.
 *
 * React adapter library providing:
 * - DataGrid component wrapper with full React props
 * - Declarative feature props for plugin configuration (selection, editing, filtering, etc.)
 * * - Event handler props with automatic cleanup
 * - Custom cell renderer support via render props
 * - Custom cell editor support with commit/cancel handling
 * - Master-detail panel support with GridDetailPanel
 * - Custom tool panels with GridToolPanel
 * - Type-level default renderers/editors via GridTypeProvider
 * - TypeScript generics for row type safety
 * - Ref-based access to underlying grid element
 */

// JSX types for custom elements
import './jsx.d.ts';

// Main components
export type { ColumnOptions } from './lib/column-options';
export { DataGrid } from './lib/data-grid';
export type { DataGridProps, DataGridRef } from './lib/data-grid';
export { GridColumn } from './lib/grid-column';
export type { GridColumnProps } from './lib/grid-column';
export { GridDetailPanel, type DetailPanelContext, type GridDetailPanelProps } from './lib/grid-detail-panel';
export { GridHeaderContent, type GridHeaderContentProps } from './lib/grid-header-content';
export {
  GridResponsiveCard,
  type GridResponsiveCardProps,
  type ResponsiveCardContext,
} from './lib/grid-responsive-card';
export { GridToolButtons, type GridToolButtonsProps } from './lib/grid-tool-button';
export { GridToolPanel, type GridToolPanelProps, type ToolPanelContext } from './lib/grid-tool-panel';
export { GridToolbarContent, type GridToolbarContentProps } from './lib/grid-toolbar-content';
export { GridType } from './lib/grid-type';
export type { GridTypeProps } from './lib/grid-type';

// Feature props types for declarative plugin configuration
export type {
  AllFeatureProps,
  // Canonical (unprefixed) adapter-widened config types. Same names as the
  // core types from `@toolbox-web/grid` — these accept React renderers in
  // addition to the vanilla `HTMLElement`-returning ones.
  ColumnGroupDefinition,
  FeatureProps,
  FilterConfig,
  GroupingColumnsConfig,
  GroupingRowsConfig,
  MasterDetailConfig,
  PanelRender,
  PanelSlot,
  PinnedRowSlot,
  PinnedRowsConfig,
  ResponsivePluginConfig,
  ZonedPanelRender,
} from './lib/feature-props';

// Column shorthand type & helpers (for typing column arrays with shorthand syntax)
export {
  applyColumnDefaults,
  hasColumnShorthands,
  normalizeColumns,
  parseColumnShorthand,
} from './lib/column-shorthand';
export type { ColumnShorthand } from './lib/column-shorthand';

// Event handler props types
export type { EventHandler, EventProps } from './lib/event-props';

// Type registry for application-wide type defaults
export {
  GridTypeProvider,
  useGridTypeDefaults,
  useTypeDefault,
  type GridTypeProviderProps,
  type TypeDefault,
  type TypeDefaultsMap,
} from './lib/grid-type-registry';

// Icon registry for application-wide icon overrides
export { GridIconProvider, useGridIcons, type GridIconProviderProps } from './lib/grid-icon-registry';

// Combined provider for type defaults and icons
export { GridProvider, type GridProviderProps } from './lib/grid-provider';

// Configuration types
export type { ColumnConfig, GridConfig } from './lib/react-column-config';

// Field-key types for nested dotted-path columns (issue #438)
export type { ColumnFieldKey, NestedPaths } from '@toolbox-web/grid';

// Feature registry for tree-shakeable plugin registration
export {
  clearFeatureRegistry,
  createPluginFromFeature,
  getFeatureFactory,
  getRegisteredFeatures,
  isFeatureRegistered,
  registerFeature,
} from './lib/feature-registry';
export type { FeatureName, PluginFactory } from './lib/feature-registry';

// Hooks
export { useGrid, type UseGridReturn } from './lib/use-grid';
export { useGridOverlay, type UseGridOverlayOptions } from './lib/use-grid-overlay';
export type { GridTarget } from './lib/grid-element-context';

// React adapter (for advanced manual registration - most users don't need this)
export { GridAdapter } from './lib/react-grid-adapter';

// Cross-adapter registry surface (gh #356 §8). Each adapter ships only the
// registries its shell actually invokes — same export names exist on
// `@toolbox-web/grid-vue` and `@toolbox-web/grid-angular` where applicable.
// Asserted by `react-grid-adapter.registry-parity.spec.ts`.
export {
  registerChildFeatureDetector,
  registerEditorMountHook,
  registerFeaturePropKey,
  registerPostMountRefresh,
} from './lib/react-grid-adapter';
export type { ChildFeatureDetector, EditorMountHook, PostMountRefreshHook } from './lib/react-grid-adapter';

// Context types
export type { GridCellContext, GridDetailContext, GridEditorContext, GridToolPanelContext } from './lib/context-types';
