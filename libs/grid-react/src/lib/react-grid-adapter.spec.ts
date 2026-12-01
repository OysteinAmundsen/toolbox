/**
 * Tests for GridAdapter registration and lookup.
 *
 * @vitest-environment happy-dom
 */
import type { CellRenderContext, ColumnEditorContext } from '@toolbox-web/grid';
import { act, Component, createElement } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Side-effect imports: install editor + filter-panel feature bridges on the
// adapter so the `before-edit-close` listener and type-default
// `filterPanelRenderer` wrapping run. Real consumers achieve the same by
// importing the feature subpath in their app.
import '../features/editing';
import '../features/filtering';

// Import the registration functions directly
import {
  getColumnEditor,
  getColumnRenderer,
  getRegisteredFields,
  GridAdapter,
  registerColumnEditor,
  registerColumnRenderer,
} from './react-grid-adapter';

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
});

describe('GridAdapter', () => {
  describe('field-based registry', () => {
    beforeEach(() => {
      // Note: In a real test, we'd need to clear the registries
      // For now, we just verify the registration works
    });

    it('should register renderer and lookup by element', () => {
      const element = document.createElement('tbw-grid-column');
      element.setAttribute('field', 'testField');

      const renderer = () => 'test';
      registerColumnRenderer(element, renderer);

      const retrieved = getColumnRenderer(element);
      expect(retrieved).toBe(renderer);
    });

    it('should register renderer and lookup by field for different element', () => {
      const element1 = document.createElement('tbw-grid-column');
      element1.setAttribute('field', 'statusField');

      const renderer = () => 'status badge';
      registerColumnRenderer(element1, renderer);

      // Create a new element with same field (simulates React re-render)
      const element2 = document.createElement('tbw-grid-column');
      element2.setAttribute('field', 'statusField');

      // Should find via field lookup even though element is different
      const retrieved = getColumnRenderer(element2);
      expect(retrieved).toBe(renderer);
    });

    it('should track registered fields', () => {
      const element = document.createElement('tbw-grid-column');
      element.setAttribute('field', 'myField');

      registerColumnRenderer(element, () => 'test');

      const fields = getRegisteredFields();
      expect(fields).toContain('myField');
    });

    it('should register editor and lookup by element', () => {
      const element = document.createElement('tbw-grid-column');
      element.setAttribute('field', 'editorTestField');

      const editor = () => 'editor';
      registerColumnEditor(element, editor);

      const retrieved = getColumnEditor(element);
      expect(retrieved).toBe(editor);
    });

    it('should register editor and lookup by field for different element', () => {
      const element1 = document.createElement('tbw-grid-column');
      element1.setAttribute('field', 'editorFieldLookup');

      const editor = () => 'my editor';
      registerColumnEditor(element1, editor);

      // Create a new element with same field (simulates React re-render)
      const element2 = document.createElement('tbw-grid-column');
      element2.setAttribute('field', 'editorFieldLookup');

      // Should find via field lookup even though element is different
      const retrieved = getColumnEditor(element2);
      expect(retrieved).toBe(editor);
    });

    it('should return undefined for unregistered element', () => {
      const element = document.createElement('tbw-grid-column');
      element.setAttribute('field', 'unregisteredField');

      expect(getColumnRenderer(element)).toBeUndefined();
      expect(getColumnEditor(element)).toBeUndefined();
    });
  });

  describe('GridAdapter class', () => {
    let adapter: GridAdapter;

    beforeEach(() => {
      adapter = new GridAdapter();
    });

    describe('canHandle', () => {
      it('should return true for registered elements with renderer', () => {
        const element = document.createElement('tbw-grid-column');
        element.setAttribute('field', 'adapterTestField');

        registerColumnRenderer(element, () => 'test');

        expect(adapter.canHandle(element)).toBe(true);
      });

      it('should return true for registered elements with editor', () => {
        const element = document.createElement('tbw-grid-column');
        element.setAttribute('field', 'adapterEditorField');

        registerColumnEditor(element, () => 'editor');

        expect(adapter.canHandle(element)).toBe(true);
      });

      it('should find via field lookup', () => {
        // Register on one element
        const element1 = document.createElement('tbw-grid-column');
        element1.setAttribute('field', 'fieldLookupTest');
        registerColumnRenderer(element1, () => 'test');

        // Check with different element same field
        const element2 = document.createElement('tbw-grid-column');
        element2.setAttribute('field', 'fieldLookupTest');

        expect(adapter.canHandle(element2)).toBe(true);
      });

      it('should return false for unregistered elements', () => {
        const element = document.createElement('tbw-grid-column');
        element.setAttribute('field', 'unknownFieldCanHandle');

        expect(adapter.canHandle(element)).toBe(false);
      });

      it('does not use another grid’s field registration as a fallback', () => {
        const grid1 = document.createElement('div');
        const grid2 = document.createElement('div');
        grid1.setAttribute('data-tbw-grid', '');
        grid2.setAttribute('data-tbw-grid', '');
        const registered = document.createElement('tbw-grid-column');
        const sameGrid = document.createElement('tbw-grid-column');
        const otherGrid = document.createElement('tbw-grid-column');
        for (const column of [registered, sameGrid, otherGrid]) column.setAttribute('field', 'isolatedFallback');
        grid1.append(registered, sameGrid);
        grid2.appendChild(otherGrid);
        registerColumnEditor(registered, () => 'editor');

        expect(adapter.canHandle(sameGrid)).toBe(true);
        expect(adapter.canHandle(otherGrid)).toBe(false);
      });

      it('should return false for elements without field attribute', () => {
        const element = document.createElement('tbw-grid-column');
        // No field attribute

        expect(adapter.canHandle(element)).toBe(false);
      });
    });

    describe('createRenderer', () => {
      it('should return a function that creates React content', () => {
        const element = document.createElement('tbw-grid-column');
        element.setAttribute('field', 'createRendererTest');

        registerColumnRenderer(element, (ctx) => `Value: ${ctx.value}`);

        const renderer = adapter.createRenderer(element);
        expect(typeof renderer).toBe('function');

        // Call the renderer
        const result = renderer({
          row: {},
          value: 'hello',
          field: 'createRendererTest',
          column: {} as any,
        } as CellRenderContext<unknown, string>);

        // Result should be an HTMLElement (container with React content)
        expect(result).toBeTruthy();
        expect(result instanceof HTMLElement).toBe(true);
      });

      it('should return undefined for unregistered element (allows grid default rendering)', () => {
        const element = document.createElement('tbw-grid-column');
        element.setAttribute('field', 'unregisteredRenderer');

        const renderer = adapter.createRenderer(element);

        // Renderer should be undefined/falsy so grid uses default rendering
        // This is important for GridColumn with only an editor (no children)
        expect(renderer).toBeFalsy();
      });

      it('should reuse cached root when cellEl is provided', () => {
        const element = document.createElement('tbw-grid-column');
        element.setAttribute('field', 'cachedRenderTest');

        let renderCount = 0;
        registerColumnRenderer(element, (ctx) => {
          renderCount++;
          return `Rendered: ${ctx.value}`;
        });

        const renderer = adapter.createRenderer(element);

        // Create a mock cell element
        const cellEl = document.createElement('div');
        cellEl.className = 'cell';

        // First render - creates new root
        const result1 = renderer({
          row: {},
          value: 'first',
          field: 'cachedRenderTest',
          column: {} as any,
          cellEl,
          rowIndex: 0,
        } as any);

        expect(result1 instanceof HTMLElement).toBe(true);
        expect(renderCount).toBe(1);

        // Grid attaches the returned container to the cell (production path).
        cellEl.appendChild(result1 as HTMLElement);

        // Second render with same cellEl - should reuse root
        const result2 = renderer({
          row: {},
          value: 'second',
          field: 'cachedRenderTest',
          column: {} as any,
          cellEl,
          rowIndex: 0,
        } as any);

        // Should return same container
        expect(result2).toBe(result1);
        expect(renderCount).toBe(2);
      });

      it('resolves the latest field renderer instead of a captured stale function', () => {
        const oldElement = document.createElement('tbw-grid-column');
        oldElement.setAttribute('field', 'recreatedRenderer');
        let oldRenderCount = 0;
        registerColumnRenderer(oldElement, (ctx) => {
          oldRenderCount++;
          return `old:${ctx.value}`;
        });
        const renderer = adapter.createRenderer(oldElement);

        const replacement = document.createElement('tbw-grid-column');
        replacement.setAttribute('field', 'recreatedRenderer');
        let newRenderCount = 0;
        registerColumnRenderer(replacement, (ctx) => {
          newRenderCount++;
          return `new:${ctx.value}`;
        });
        if (!renderer) throw new Error('Renderer was not created');

        act(() => {
          renderer({
            row: {},
            value: 'value',
            field: 'recreatedRenderer',
            column: { field: 'recreatedRenderer' },
            cellEl: document.createElement('div'),
          });
        });

        expect(oldRenderCount).toBe(0);
        expect(newRenderCount).toBe(1);
      });

      it('resolves the latest field editor instead of a captured stale function', () => {
        const oldElement = document.createElement('tbw-grid-column');
        oldElement.setAttribute('field', 'recreatedEditor');
        registerColumnEditor(oldElement, () => 'old-editor');
        const editor = adapter.createEditor(oldElement);
        if (!editor) throw new Error('Expected recreated editor');

        const replacement = document.createElement('tbw-grid-column');
        replacement.setAttribute('field', 'recreatedEditor');
        registerColumnEditor(replacement, () => 'new-editor');

        let replacementCalled = false;
        registerColumnEditor(replacement, () => {
          replacementCalled = true;
          return 'new-editor';
        });
        const container = editor({
          row: {},
          value: 'value',
          field: 'recreatedEditor',
          column: {} as any,
        } as any);

        expect(container).toBeInstanceOf(HTMLElement);
        expect(replacementCalled).toBe(true);
      });

      it('keeps renderers for the same field isolated between grids', () => {
        const grid1 = document.createElement('div');
        const grid2 = document.createElement('div');
        grid1.setAttribute('data-tbw-grid', '');
        grid2.setAttribute('data-tbw-grid', '');
        const firstColumn = document.createElement('tbw-grid-column');
        const secondColumn = document.createElement('tbw-grid-column');
        firstColumn.setAttribute('field', 'sharedField');
        secondColumn.setAttribute('field', 'sharedField');
        grid1.appendChild(firstColumn);
        grid2.appendChild(secondColumn);
        const firstRenderer = vi.fn(() => 'first');
        const secondRenderer = vi.fn(() => 'second');
        registerColumnRenderer(firstColumn, firstRenderer);
        const renderer = adapter.createRenderer(firstColumn);
        registerColumnRenderer(secondColumn, secondRenderer);
        if (!renderer) throw new Error('Renderer was not created');

        act(() => {
          renderer({
            row: {},
            value: 'value',
            field: 'sharedField',
            column: { field: 'sharedField' },
            cellEl: document.createElement('div'),
          });
        });

        expect(firstRenderer).toHaveBeenCalledOnce();
        expect(secondRenderer).not.toHaveBeenCalled();
      });

      it('resolves a replacement renderer within the original grid', () => {
        const grid = document.createElement('div');
        grid.setAttribute('data-tbw-grid', '');
        const oldColumn = document.createElement('tbw-grid-column');
        oldColumn.setAttribute('field', 'replacedScopedField');
        grid.appendChild(oldColumn);
        const oldRenderer = vi.fn(() => 'old');
        registerColumnRenderer(oldColumn, oldRenderer);
        const renderer = adapter.createRenderer(oldColumn);
        if (!renderer) throw new Error('Renderer was not created');

        const replacement = document.createElement('tbw-grid-column');
        replacement.setAttribute('field', 'replacedScopedField');
        grid.replaceChild(replacement, oldColumn);
        const newRenderer = vi.fn(() => 'new');
        registerColumnRenderer(replacement, newRenderer);

        act(() => {
          renderer({
            row: {},
            value: 'value',
            field: 'replacedScopedField',
            column: { field: 'replacedScopedField' },
            cellEl: document.createElement('div'),
          });
        });

        expect(newRenderer).toHaveBeenCalledOnce();
        expect(oldRenderer).not.toHaveBeenCalled();
      });

      it('evicts stale cache and creates fresh container when cached container was detached (issue #250)', () => {
        const element = document.createElement('tbw-grid-column');
        element.setAttribute('field', 'detachedRendererTest');
        registerColumnRenderer(element, (ctx) => `V: ${ctx.value}`);
        const renderer = adapter.createRenderer(element);

        const cellEl = document.createElement('div');
        cellEl.className = 'cell';
        document.body.appendChild(cellEl);

        const first = renderer({
          row: {},
          value: 'a',
          field: 'detachedRendererTest',
          column: {} as any,
          cellEl,
          rowIndex: 0,
        } as any);
        cellEl.appendChild(first as HTMLElement);

        // Editing pipeline simulates wiping the cell when an editor opens.
        cellEl.innerHTML = '';

        const second = renderer({
          row: {},
          value: 'b',
          field: 'detachedRendererTest',
          column: {} as any,
          cellEl,
          rowIndex: 0,
        } as any);

        // Must create a fresh container — reusing the orphan would let
        // React's still-mounted root throw `removeChild` on the next
        // user-triggered commit.
        expect(second).not.toBe(first);
      });

      it('should create new container when no cellEl in context', () => {
        const element = document.createElement('tbw-grid-column');
        element.setAttribute('field', 'noCellElTest');

        registerColumnRenderer(element, () => 'fallback content');

        const renderer = adapter.createRenderer(element);

        // First render without cellEl
        const result1 = renderer({ row: {}, value: 'a', field: 'noCellElTest', column: {} as any });

        // Second render without cellEl
        const result2 = renderer({ row: {}, value: 'b', field: 'noCellElTest', column: {} as any });

        // Should be different containers (no caching without cellEl)
        expect(result1).not.toBe(result2);
      });
    });

    describe('createEditor', () => {
      it('should create an editor container with React content', () => {
        const element = document.createElement('tbw-grid-column');
        element.setAttribute('field', 'createEditorTest');

        const commitFn = vi.fn();
        const cancelFn = vi.fn();

        registerColumnEditor(element, (ctx) => `Editing: ${ctx.value}`);

        const editorSpec = adapter.createEditor(element);
        expect(typeof editorSpec).toBe('function');
        if (!editorSpec) throw new Error('Expected registered editor');

        const result = editorSpec({
          row: { name: 'test' },
          value: 'initial',
          field: 'createEditorTest',
          column: {} as any,
          commit: commitFn,
          cancel: cancelFn,
        } as ColumnEditorContext<unknown, string>);

        expect(result instanceof HTMLElement).toBe(true);
        expect(result.className).toBe('react-cell-editor');
      });

      it('should return undefined for unregistered editor', () => {
        const element = document.createElement('tbw-grid-column');
        element.setAttribute('field', 'unregisteredEditor');

        const editorSpec = adapter.createEditor(element);

        expect(editorSpec).toBeUndefined();
      });

      it('flushes the focused editor input via native .blur() on before-edit-close', () => {
        // Set up: column inside a tbw-grid host
        const grid = document.createElement('tbw-grid');
        document.body.appendChild(grid);
        const column = document.createElement('tbw-grid-column');
        column.setAttribute('field', 'beforeCloseTest');
        grid.appendChild(column);

        registerColumnEditor(column, (ctx) => `Editing: ${ctx.value}`);

        const editorSpec = adapter.createEditor(column);
        if (!editorSpec) throw new Error('Expected registered editor');
        const container = editorSpec({
          row: { name: 'row' },
          value: 'v',
          field: 'beforeCloseTest',
          column: {} as any,
          commit: vi.fn(),
          cancel: vi.fn(),
        }) as HTMLElement;

        // Simulate the React editor mounting an <input> inside the container
        // (in a real editor this would happen via React render).
        const input = document.createElement('input');
        container.appendChild(input);
        document.body.appendChild(container);
        input.focus();
        expect(document.activeElement).toBe(input);

        // Watch BOTH `blur` (non-bubbling, for direct listeners) and `focusout`
        // (bubbling, what React's event delegation actually listens to). Calling
        // native `.blur()` must dispatch both — that is what makes any editor
        // with `onBlur={commit}` flush before the cell DOM is torn down.
        const blurSpy = vi.fn();
        const focusoutSpy = vi.fn();
        input.addEventListener('blur', blurSpy);
        container.addEventListener('focusout', focusoutSpy);

        // Grid fires the event before tearing down managed editors
        grid.dispatchEvent(new CustomEvent('before-edit-close'));

        expect(blurSpy).toHaveBeenCalledTimes(1);
        expect(focusoutSpy).toHaveBeenCalledTimes(1);
        // Native .blur() also moves focus off the input — the editor DOM is
        // about to be torn down anyway, so this is desirable.
        expect(document.activeElement).not.toBe(input);

        // Cleanup
        document.body.removeChild(container);
        document.body.removeChild(grid);
      });

      it('does not flush when focus is outside the editor container', () => {
        const grid = document.createElement('tbw-grid');
        document.body.appendChild(grid);
        const column = document.createElement('tbw-grid-column');
        column.setAttribute('field', 'beforeCloseOutsideTest');
        grid.appendChild(column);

        registerColumnEditor(column, (ctx) => `Editing: ${ctx.value}`);

        const editorSpec = adapter.createEditor(column);
        if (!editorSpec) throw new Error('Expected registered editor');
        const container = editorSpec({
          row: {},
          value: 'v',
          field: 'beforeCloseOutsideTest',
          column: {} as any,
          commit: vi.fn(),
          cancel: vi.fn(),
        }) as HTMLElement;

        document.body.appendChild(container);

        // Focus an unrelated input
        const other = document.createElement('input');
        document.body.appendChild(other);
        other.focus();

        const blurSpy = vi.fn();
        other.addEventListener('blur', blurSpy);

        grid.dispatchEvent(new CustomEvent('before-edit-close'));

        expect(blurSpy).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(other);

        document.body.removeChild(container);
        document.body.removeChild(other);
        document.body.removeChild(grid);
      });
    });

    describe('createToolPanelRenderer', () => {
      it('should return undefined (tool panels handled via component pattern)', () => {
        const element = document.createElement('tbw-grid-tool-panel');

        const result = adapter.createToolPanelRenderer(element);

        expect(result).toBeUndefined();
      });
    });

    describe('destroy', () => {
      it('should unmount all mounted React roots', () => {
        const element = document.createElement('tbw-grid-column');
        element.setAttribute('field', 'destroyTest');

        registerColumnRenderer(element, () => 'content');

        const renderer = adapter.createRenderer(element);

        // Create some mounted views
        renderer({ row: {}, value: 'a', field: 'destroyTest', column: {} as any });
        renderer({ row: {}, value: 'b', field: 'destroyTest', column: {} as any });

        // Should not throw
        expect(() => adapter.destroy()).not.toThrow();
      });

      it('should handle destroy when no views are mounted', () => {
        expect(() => adapter.destroy()).not.toThrow();
      });
    });

    describe('unmount', () => {
      it('should unmount a specific container', () => {
        const element = document.createElement('tbw-grid-column');
        element.setAttribute('field', 'unmountTest');

        registerColumnRenderer(element, () => 'unmount content');

        const renderer = adapter.createRenderer(element);

        // Create a mounted view
        const container = renderer({
          row: {},
          value: 'test',
          field: 'unmountTest',
          column: {} as any,
        }) as HTMLElement;

        // Should not throw
        expect(() => adapter.unmount(container)).not.toThrow();
      });

      it('should handle unmount for non-tracked container', () => {
        const unknownContainer = document.createElement('div');

        // Should not throw even for unknown container
        expect(() => adapter.unmount(unknownContainer)).not.toThrow();
      });

      it('unmounts a React loading component nested in the cell overlay', () => {
        let didUnmount = false;
        class LoadingComponent extends Component<{ size: string }> {
          override componentWillUnmount(): void {
            didUnmount = true;
          }

          override render() {
            return createElement('span', null, this.props.size);
          }
        }

        const config = adapter.processConfig({
          loadingRenderer: ({ size }: { size: 'large' | 'small' }) => createElement(LoadingComponent, { size }),
        } as any);
        const loadingContent = config.loadingRenderer?.({ size: 'small' });
        expect(loadingContent).toBeInstanceOf(HTMLElement);

        const overlay = document.createElement('div');
        document.body.appendChild(overlay);
        act(() => overlay.appendChild(loadingContent as HTMLElement));
        expect(overlay.querySelector('span')?.textContent).toBe('small');

        act(() => adapter.unmount(overlay));

        expect(didUnmount).toBe(true);
      });
    });

    // #region setTypeDefaults / getTypeDefault

    describe('setTypeDefaults / getTypeDefault', () => {
      it('should return undefined when no type defaults are set', () => {
        expect(adapter.getTypeDefault('country')).toBeUndefined();
      });

      it('should return undefined for unknown type', () => {
        adapter.setTypeDefaults({ country: { renderer: () => null } });
        expect(adapter.getTypeDefault('nonexistent')).toBeUndefined();
      });

      it('should return editorParams from type default', () => {
        adapter.setTypeDefaults({
          status: { editorParams: { options: ['active', 'inactive'] } },
        });

        const td = adapter.getTypeDefault('status');
        expect(td).toBeDefined();
        expect(td!.editorParams).toEqual({ options: ['active', 'inactive'] });
      });

      it('should wrap renderer into DOM-returning function', () => {
        adapter.setTypeDefaults({
          country: { renderer: (ctx) => `Flag: ${ctx.value}` as any },
        });

        const td = adapter.getTypeDefault('country');
        expect(td!.renderer).toBeDefined();

        const result = td!.renderer!({
          value: 'US',
          row: {},
          column: {} as any,
          field: 'country',
        } as any);

        // Should return an HTMLElement container
        expect(result).toBeInstanceOf(HTMLElement);
      });

      it('should wrap editor into DOM-returning function', () => {
        adapter.setTypeDefaults({
          status: {
            editor: (ctx) => `Edit: ${ctx.value}` as any,
          },
        });

        const td = adapter.getTypeDefault('status');
        expect(td!.editor).toBeDefined();

        const result = (td!.editor as (...args: unknown[]) => HTMLElement)({
          value: 'active',
          row: {},
          column: {} as any,
          field: 'status',
          commit: () => {
            /* noop */
          },
          cancel: () => {
            /* noop */
          },
        });

        expect(result).toBeInstanceOf(HTMLElement);
      });

      it('should wrap filterPanelRenderer when provided', () => {
        adapter.setTypeDefaults({
          date: {
            filterPanelRenderer: (params) => `Filter: ${params.field}` as any,
          },
        });

        const td = adapter.getTypeDefault('date');
        expect(td!.filterPanelRenderer).toBeDefined();

        // Call the filter panel renderer
        const container = document.createElement('div');
        td!.filterPanelRenderer!(container, { field: 'date' } as any);

        expect(container.children.length).toBe(1);
      });

      it('should reset type defaults with null', () => {
        adapter.setTypeDefaults({ country: { renderer: () => null as any } });
        expect(adapter.getTypeDefault('country')).toBeDefined();

        adapter.setTypeDefaults(null);
        expect(adapter.getTypeDefault('country')).toBeUndefined();
      });
    });

    // #endregion

    // #region releaseCell

    describe('releaseCell', () => {
      it('should unmount editor roots inside the cell', () => {
        const element = document.createElement('tbw-grid-column');
        element.setAttribute('field', 'releaseCellTest');

        registerColumnEditor(element, () => 'editor content');

        const editorFn = adapter.createEditor(element);
        if (!editorFn) throw new Error('Expected registered editor');
        const editorContainer = editorFn({
          value: 'test',
          row: {},
          column: {} as any,
          field: 'releaseCellTest',
          commit: () => {
            /* noop */
          },
          cancel: () => {
            /* noop */
          },
        } as any);

        // Simulate cell containing the editor
        const cellEl = document.createElement('td');
        cellEl.appendChild(editorContainer);

        // Should not throw
        expect(() => adapter.releaseCell(cellEl)).not.toThrow();
      });

      it('should not throw when cell has no tracked editors', () => {
        const cellEl = document.createElement('td');
        expect(() => adapter.releaseCell(cellEl)).not.toThrow();
      });

      it('also unmounts renderer portals inside the cell (issue #250)', () => {
        // When the editing pipeline calls releaseCell before wiping a cell,
        // any React-managed renderer container in that cell must also be
        // unmounted — otherwise React's fiber tree points at orphan DOM
        // and the next user-triggered commit throws `removeChild`.
        const element = document.createElement('tbw-grid-column');
        element.setAttribute('field', 'rendererReleaseTest');
        registerColumnRenderer(element, (ctx) => `V: ${ctx.value}`);
        const renderer = adapter.createRenderer(element);

        const cellEl = document.createElement('div');
        cellEl.className = 'cell';
        document.body.appendChild(cellEl);

        const container = renderer({
          row: {},
          value: 'a',
          field: 'rendererReleaseTest',
          column: {} as any,
          cellEl,
          rowIndex: 0,
        } as any) as HTMLElement;
        cellEl.appendChild(container);

        // releaseCell should clean up the renderer portal (no throw, and
        // a subsequent renderer call should produce a fresh container).
        expect(() => adapter.releaseCell(cellEl)).not.toThrow();

        cellEl.innerHTML = '';
        const fresh = renderer({
          row: {},
          value: 'b',
          field: 'rendererReleaseTest',
          column: {} as any,
          cellEl,
          rowIndex: 0,
        } as any);
        expect(fresh).not.toBe(container);
      });
    });

    // #endregion
  });
});
