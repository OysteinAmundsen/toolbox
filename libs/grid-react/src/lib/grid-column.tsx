import type {
  CellRenderContext,
  ColumnEditorContext,
  ColumnType,
  DataGridElement,
  HeaderCellContext,
  HeaderLabelContext,
} from '@toolbox-web/grid';
import { useCallback, useLayoutEffect, useRef, type ReactNode } from 'react';
import '../jsx.d.ts';
import { serializeColumnOptions, type ColumnOptions } from './column-options';
import {
  registerColumnEditor,
  registerColumnHeaderLabelRenderer,
  registerColumnHeaderRenderer,
  registerColumnRenderer,
} from './react-grid-adapter';

const queuedColumnRefreshes = new WeakSet<Element>();

/**
 * Props for the GridColumn component.
 */
export interface GridColumnProps<TRow = unknown, TValue = unknown> {
  /** Field key in the row object */
  field: keyof TRow & string;
  /** Column header text (defaults to capitalized field) */
  header?: string;
  /** Column data type */
  type?: ColumnType;
  /** Whether the column is editable */
  editable?: boolean;
  /** Whether the column is sortable */
  sortable?: boolean;
  /** Whether the column is resizable */
  resizable?: boolean;
  /** Column width (e.g., "100px", "10%") */
  width?: string | number;
  /** Minimum width for stretch mode */
  minWidth?: number;
  /** Initial column display index */
  order?: number;
  /** Whether the column is hidden */
  hidden?: boolean;
  /** Prevent column from being hidden */
  lockVisible?: boolean;
  /**
   * Select/typeahead options. Serialized onto the element's `options`
   * attribute, so values and labels must not contain `,` or `:` — pass
   * richer option objects through `gridConfig.columns[].options` instead.
   */
  options?: ColumnOptions;
  /**
   * Custom cell renderer (render prop pattern).
   * Receives cell context and returns React node.
   *
   * @example
   * ```tsx
   * <GridColumn field="status">
   *   {(ctx) => <StatusBadge status={ctx.value} />}
   * </GridColumn>
   * ```
   */
  children?: (ctx: CellRenderContext<TRow, TValue>) => ReactNode;
  /**
   * Custom cell editor.
   * Receives editor context with commit/cancel functions.
   *
   * @example
   * ```tsx
   * <GridColumn
   *   field="name"
   *   editable
   *   editor={(ctx) => (
   *     <input
   *       defaultValue={ctx.value}
   *       onBlur={(e) => ctx.commit(e.target.value)}
   *       onKeyDown={(e) => e.key === 'Escape' && ctx.cancel()}
   *     />
   *   )}
   * />
   * ```
   */
  editor?: (ctx: ColumnEditorContext<TRow, TValue>) => ReactNode;
  /**
   * Full header cell renderer. Consumer owns sort icons and filter buttons —
   * use the `renderSortIcon` / `renderFilterButton` helpers on the context to
   * opt in. Resize handles are appended automatically by the grid for
   * resizable columns; do not render one yourself.
   */
  headerRenderer?: (ctx: HeaderCellContext<TRow>) => ReactNode;
  /**
   * Header label renderer. The grid keeps ownership of sort icons, filter
   * buttons, and resize handles; this only replaces the label text.
   */
  headerLabelRenderer?: (ctx: HeaderLabelContext<TRow>) => ReactNode;
}

/**
 * Column configuration component for use with DataGrid.
 *
 * Renders a `<tbw-grid-column>` custom element in the light DOM
 * and registers React renderers/editors with the adapter.
 *
 * ## Basic Usage
 *
 * ```tsx
 * <DataGrid rows={rows}>
 *   <GridColumn field="name" header="Full Name" />
 *   <GridColumn field="age" type="number" sortable />
 * </DataGrid>
 * ```
 *
 * ## Custom Renderer
 *
 * ```tsx
 * <GridColumn field="status">
 *   {(ctx) => (
 *     <span className={`status-${ctx.value}`}>
 *       {ctx.value}
 *     </span>
 *   )}
 * </GridColumn>
 * ```
 *
 * ## Custom Editor
 *
 * ```tsx
 * <GridColumn
 *   field="price"
 *   editable
 *   editor={(ctx) => (
 *     <input
 *       type="number"
 *       defaultValue={ctx.value}
 *       onBlur={(e) => ctx.commit(Number(e.target.value))}
 *       onKeyDown={(e) => {
 *         if (e.key === 'Enter') ctx.commit(Number(e.currentTarget.value));
 *         if (e.key === 'Escape') ctx.cancel();
 *       }}
 *     />
 *   )}
 * />
 * ```
 *
 * @category Component
 */
export function GridColumn<TRow = unknown, TValue = unknown>(props: GridColumnProps<TRow, TValue>): React.ReactElement {
  const {
    field,
    header,
    type,
    editable,
    sortable,
    resizable,
    width,
    minWidth,
    order,
    hidden,
    lockVisible,
    options,
    children,
    editor,
    headerRenderer,
    headerLabelRenderer,
  } = props;

  const serializedOptions = options ? serializeColumnOptions(options) : undefined;

  // Store a direct reference to the DOM element for debugging
  const elementRef = useRef<HTMLElement | null>(null);

  // Use ref callback to register renderer/editor synchronously when element attaches
  // This ensures registration happens before the grid parses light DOM columns
  const refCallback = useCallback(
    (element: HTMLElement | null) => {
      if (!element && elementRef.current) {
        const previous = elementRef.current;
        const grid = previous.closest('tbw-grid, [data-tbw-grid]');
        if (grid && 'requestAfterRender' in grid) {
          (grid as DataGridElement).requestAfterRender();
        }
      }
      elementRef.current = element;

      if (!element) return;

      if (children) {
        registerColumnRenderer(element, children as (ctx: CellRenderContext<unknown, unknown>) => ReactNode);
      }

      if (editor) {
        registerColumnEditor(element, editor as (ctx: ColumnEditorContext<unknown, unknown>) => ReactNode);
      }

      if (headerRenderer) {
        registerColumnHeaderRenderer(element, headerRenderer as (ctx: HeaderCellContext<unknown>) => ReactNode);
      }

      if (headerLabelRenderer) {
        registerColumnHeaderLabelRenderer(
          element,
          headerLabelRenderer as (ctx: HeaderLabelContext<unknown>) => ReactNode,
        );
      }

    },
    [children, editor, headerRenderer, headerLabelRenderer],
  );

  useLayoutEffect(() => {
    const element = elementRef.current;
    if (!element) return;
    if (children)
      registerColumnRenderer(element, children as (ctx: CellRenderContext<unknown, unknown>) => ReactNode);
    if (editor)
      registerColumnEditor(element, editor as (ctx: ColumnEditorContext<unknown, unknown>) => ReactNode);
    if (headerRenderer)
      registerColumnHeaderRenderer(element, headerRenderer as (ctx: HeaderCellContext<unknown>) => ReactNode);
    if (headerLabelRenderer)
      registerColumnHeaderLabelRenderer(
        element,
        headerLabelRenderer as (ctx: HeaderLabelContext<unknown>) => ReactNode,
      );
  }, [children, editor, headerRenderer, headerLabelRenderer]);

  useLayoutEffect(() => {
    const element = elementRef.current;
    if (!element) return;
    const grid = element.closest('tbw-grid, [data-tbw-grid]') as DataGridElement | null;
    if (!grid || typeof grid.refreshColumns !== 'function') return;
    if (queuedColumnRefreshes.has(grid)) return;
    queuedColumnRefreshes.add(grid);
    queueMicrotask(() => {
      queuedColumnRefreshes.delete(grid);
      grid.refreshColumns?.();
    });
  }, [
    field,
    header,
    type,
    editable,
    sortable,
    resizable,
    width,
    minWidth,
    order,
    hidden,
    lockVisible,
    serializedOptions,
  ]);

  // Convert width to string if number
  const widthStr = typeof width === 'number' ? `${width}px` : width;

  // Build attributes object using bracket notation for index signature compatibility
  const attrs: Record<string, unknown> = {
    field,
    ref: refCallback,
  };

  if (header !== undefined) attrs['header'] = header;
  if (type !== undefined) attrs['type'] = type;
  // React 19 removes a custom-element attribute whose value is `false`, which the
  // grid reads as "inherit the default". Serialize so an explicit `false` reaches
  // the element as `attr="false"`. `hidden` stays boolean: React sets it as the
  // native `HTMLElement.hidden` property, where the string "false" is truthy.
  if (editable !== undefined) attrs['editable'] = String(editable);
  if (sortable !== undefined) attrs['sortable'] = String(sortable);
  if (resizable !== undefined) attrs['resizable'] = String(resizable);
  if (widthStr !== undefined) attrs['width'] = widthStr;
  if (minWidth !== undefined) attrs['min-width'] = minWidth;
  if (order !== undefined) attrs['order'] = order;
  if (hidden !== undefined) attrs['hidden'] = hidden;
  if (lockVisible !== undefined) attrs['lock-visible'] = String(lockVisible);

  if (serializedOptions !== undefined) {
    attrs['options'] = serializedOptions;
  }

  return <tbw-grid-column {...attrs} />;
}
