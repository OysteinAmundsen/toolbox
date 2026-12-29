import { describe, expect, it } from 'vitest';
import {
  collapseAll,
  expandAll,
  expandToKey,
  flattenTree,
  generateRowKey,
  getDescendants,
  getPathToKey,
  rootsInView,
  toggleExpand,
} from './tree-data';
import { countNodes, detectTreeStructure, getMaxDepth, inferChildrenField } from './tree-detect';
import { TreePlugin } from './tree-plugin';
import type { FlattenedTreeRow, TreeConfig, TreeRow } from './types';

describe('tree-data', () => {
  const defaultConfig: TreeConfig = {
    childrenField: 'children',
  };

  describe('generateRowKey', () => {
    it('should use row.id if available', () => {
      const row = { id: 'abc123', name: 'Test' };
      expect(generateRowKey(row, 0, null)).toBe('abc123');
    });

    it('should use numeric id', () => {
      const row = { id: 42, name: 'Test' };
      expect(generateRowKey(row, 0, null)).toBe('42');
    });

    it('should generate key from index when no id', () => {
      const row = { name: 'Test' };
      expect(generateRowKey(row, 0, null)).toBe('0');
      expect(generateRowKey(row, 5, null)).toBe('5');
    });

    it('should include parent key in generated path', () => {
      const row = { name: 'Child' };
      expect(generateRowKey(row, 2, 'parent-0')).toBe('parent-0-2');
      expect(generateRowKey(row, 0, '0-1')).toBe('0-1-0');
    });

    it('should prefer row.id over path generation even with parentKey', () => {
      const row = { id: 'child-id', name: 'Child' };
      expect(generateRowKey(row, 2, 'parent-0')).toBe('child-id');
    });
  });

  describe('flattenTree', () => {
    it('should flatten single level (no children)', () => {
      const rows = [{ name: 'A' }, { name: 'B' }, { name: 'C' }];

      const result = flattenTree(rows, defaultConfig, new Set());

      expect(result).toHaveLength(3);
      expect(result[0].key).toBe('0');
      expect(result[0].depth).toBe(0);
      expect(result[0].hasChildren).toBe(false);
      expect(result[0].isExpanded).toBe(false);
    });

    it('should flatten with collapsed children', () => {
      const rows = [
        {
          name: 'Parent',
          children: [{ name: 'Child 1' }, { name: 'Child 2' }],
        },
      ];

      const result = flattenTree(rows, defaultConfig, new Set());

      expect(result).toHaveLength(1);
      expect(result[0].hasChildren).toBe(true);
      expect(result[0].isExpanded).toBe(false);
    });

    it('should include children when parent is expanded', () => {
      const rows = [
        {
          id: 'parent',
          name: 'Parent',
          children: [{ name: 'Child 1' }, { name: 'Child 2' }],
        },
      ];

      const result = flattenTree(rows, defaultConfig, new Set(['parent']));

      expect(result).toHaveLength(3);
      expect(result[0].key).toBe('parent');
      expect(result[0].isExpanded).toBe(true);
      expect(result[1].depth).toBe(1);
      expect(result[1].parentKey).toBe('parent');
      expect(result[2].depth).toBe(1);
    });

    it('should handle deeply nested trees', () => {
      const rows = [
        {
          id: 'level0',
          children: [
            {
              id: 'level1',
              children: [
                {
                  id: 'level2',
                  children: [{ id: 'level3' }],
                },
              ],
            },
          ],
        },
      ];

      const expandedKeys = new Set(['level0', 'level1', 'level2']);
      const result = flattenTree(rows, defaultConfig, expandedKeys);

      expect(result).toHaveLength(4);
      expect(result[0].depth).toBe(0);
      expect(result[1].depth).toBe(1);
      expect(result[2].depth).toBe(2);
      expect(result[3].depth).toBe(3);
    });

    it('should handle multiple root nodes', () => {
      const rows = [
        { id: 'root1', children: [{ name: 'Child 1' }] },
        { id: 'root2', children: [{ name: 'Child 2' }] },
        { id: 'root3' },
      ];

      const result = flattenTree(rows, defaultConfig, new Set(['root1', 'root2']));

      expect(result).toHaveLength(5);
      expect(result[0].key).toBe('root1');
      expect(result[1].parentKey).toBe('root1');
      expect(result[2].key).toBe('root2');
      expect(result[3].parentKey).toBe('root2');
      expect(result[4].key).toBe('root3');
    });

    it('should handle empty children array', () => {
      const rows = [{ name: 'Node', children: [] }];

      const result = flattenTree(rows, defaultConfig, new Set());

      expect(result).toHaveLength(1);
      expect(result[0].hasChildren).toBe(false);
    });

    it('should use custom children field', () => {
      const rows = [
        {
          id: 'parent',
          items: [{ name: 'Child' }],
        },
      ];

      const config: TreeConfig = { childrenField: 'items' };
      const result = flattenTree(rows, config, new Set(['parent']));

      expect(result).toHaveLength(2);
    });

    it('should populate posInSet/setSize per sibling level (WAI-ARIA Treegrid)', () => {
      const rows = [
        {
          id: 'p1',
          children: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }],
        },
        { id: 'p2' },
      ];

      const result = flattenTree(rows, defaultConfig, new Set(['p1']));

      // Roots: p1 (1/2), p2 (2/2)
      expect(result[0]).toMatchObject({ key: 'p1', posInSet: 1, setSize: 2 });
      expect(result[4]).toMatchObject({ key: 'p2', posInSet: 2, setSize: 2 });
      // Children of p1: 1/3, 2/3, 3/3
      expect(result[1]).toMatchObject({ posInSet: 1, setSize: 3, depth: 1 });
      expect(result[2]).toMatchObject({ posInSet: 2, setSize: 3, depth: 1 });
      expect(result[3]).toMatchObject({ posInSet: 3, setSize: 3, depth: 1 });
    });

    it('should flatten a node wider than the spread argument limit', () => {
      const childCount = 150_000;
      const rows = [
        {
          id: 'root',
          children: Array.from({ length: childCount }, (_, id) => ({ id: `child-${id}` })),
        },
      ];

      const result = flattenTree(rows, defaultConfig, new Set(['root']));

      expect(result).toHaveLength(childCount + 1);
      expect(result[1]).toMatchObject({ key: 'child-0', posInSet: 1, setSize: childCount });
      expect(result[childCount]).toMatchObject({
        key: `child-${childCount - 1}`,
        posInSet: childCount,
        setSize: childCount,
      });
    });
  });

  describe('toggleExpand', () => {
    it('should add key when not present', () => {
      const expanded = new Set(['a', 'b']);
      const result = toggleExpand(expanded, 'c');

      expect(result.has('c')).toBe(true);
      expect(result.size).toBe(3);
    });

    it('should remove key when present', () => {
      const expanded = new Set(['a', 'b', 'c']);
      const result = toggleExpand(expanded, 'b');

      expect(result.has('b')).toBe(false);
      expect(result.size).toBe(2);
    });

    it('should return a new Set (immutable)', () => {
      const expanded = new Set(['a']);
      const result = toggleExpand(expanded, 'b');

      expect(result).not.toBe(expanded);
      expect(expanded.has('b')).toBe(false);
    });
  });

  describe('expandAll', () => {
    it('should return empty set for flat data', () => {
      const rows = [{ name: 'A' }, { name: 'B' }];
      const result = expandAll(rows, defaultConfig);

      expect(result.size).toBe(0);
    });

    it('should expand all parent nodes', () => {
      const rows = [
        {
          id: 'parent1',
          children: [{ name: 'Child 1' }],
        },
        {
          id: 'parent2',
          children: [
            {
              id: 'nested',
              children: [{ name: 'Deep' }],
            },
          ],
        },
      ];

      const result = expandAll(rows, defaultConfig);

      expect(result.size).toBe(3);
      expect(result.has('parent1')).toBe(true);
      expect(result.has('parent2')).toBe(true);
      expect(result.has('nested')).toBe(true);
    });

    it('should not include leaf nodes', () => {
      const rows = [
        {
          id: 'parent',
          children: [{ id: 'leaf' }],
        },
      ];

      const result = expandAll(rows, defaultConfig);

      expect(result.has('parent')).toBe(true);
      expect(result.has('leaf')).toBe(false);
    });
  });

  describe('collapseAll', () => {
    it('should return empty set', () => {
      const result = collapseAll();
      expect(result.size).toBe(0);
    });
  });

  describe('getDescendants', () => {
    it('should return empty array for leaf node', () => {
      const flatRows: FlattenedTreeRow[] = [
        { key: 'leaf', data: {}, depth: 0, hasChildren: false, isExpanded: false, parentKey: null },
      ];

      const result = getDescendants(flatRows, 'leaf');
      expect(result).toHaveLength(0);
    });

    it('should return all children of a node', () => {
      const flatRows: FlattenedTreeRow[] = [
        { key: 'parent', data: {}, depth: 0, hasChildren: true, isExpanded: true, parentKey: null },
        { key: 'child1', data: {}, depth: 1, hasChildren: false, isExpanded: false, parentKey: 'parent' },
        { key: 'child2', data: {}, depth: 1, hasChildren: false, isExpanded: false, parentKey: 'parent' },
        { key: 'sibling', data: {}, depth: 0, hasChildren: false, isExpanded: false, parentKey: null },
      ];

      const result = getDescendants(flatRows, 'parent');

      expect(result).toHaveLength(2);
      expect(result[0].key).toBe('child1');
      expect(result[1].key).toBe('child2');
    });

    it('should return nested descendants', () => {
      const flatRows: FlattenedTreeRow[] = [
        { key: 'root', data: {}, depth: 0, hasChildren: true, isExpanded: true, parentKey: null },
        { key: 'child', data: {}, depth: 1, hasChildren: true, isExpanded: true, parentKey: 'root' },
        { key: 'grandchild', data: {}, depth: 2, hasChildren: false, isExpanded: false, parentKey: 'child' },
      ];

      const result = getDescendants(flatRows, 'root');

      expect(result).toHaveLength(2);
      expect(result[0].key).toBe('child');
      expect(result[1].key).toBe('grandchild');
    });
  });

  describe('getPathToKey', () => {
    it('should return path to root level node', () => {
      const rows = [{ id: 'a' }, { id: 'b' }];
      const result = getPathToKey(rows, 'b', defaultConfig);

      expect(result).toEqual(['b']);
    });

    it('should return path to nested node', () => {
      const rows = [
        {
          id: 'root',
          children: [
            {
              id: 'parent',
              children: [{ id: 'target' }],
            },
          ],
        },
      ];

      const result = getPathToKey(rows, 'target', defaultConfig);

      expect(result).toEqual(['root', 'parent', 'target']);
    });

    it('should return null for non-existent key', () => {
      const rows = [{ id: 'a' }];
      const result = getPathToKey(rows, 'missing', defaultConfig);

      expect(result).toBeNull();
    });
  });

  describe('rootsInView', () => {
    it('drops a displayed root that is gone from the view when a data source owns the roots', () => {
      const child: TreeRow = { name: 'b1' };
      const [a, b]: TreeRow[] = [{ name: 'a' }, { name: 'b', children: [child] }];
      const rebuilt = new WeakMap<object, unknown>([a, b, child].map((row) => [row, true]));
      const keys = { originalOf: (row: TreeRow) => row };
      expect(rootsInView([a, b], [b, child], [], [], rebuilt, keys)).toEqual([b]);
    });

    describe('when a root inside a collapsed group is removed', () => {
      const group: TreeRow = { __isGroupRow: true };
      const rebuilt = new WeakMap<object, unknown>([[group, true]]);
      const keys = { originalOf: (row: TreeRow) => row };

      it.each([
        ['null', null, null],
        ['of another type than that of its copy', 1, '1'],
      ])('drops its copy if its id is %s', (_name, id, copyId) => {
        const [a, b]: TreeRow[] = [{ id }, { id: 2 }];
        const roots: TreeRow[] = [{ id: copyId }, { id: 2 }];
        expect(rootsInView(roots, [group], [b], [a, b], rebuilt, keys)).toEqual([roots[1]]);
      });

      it('drops it when another row has the same id', () => {
        const [a, b]: TreeRow[] = [{ id: null }, { id: null }];
        const roots = rootsInView([a, b], [group], [b], [a, b], rebuilt, keys);
        expect(roots).toHaveLength(1);
        expect(roots[0]).toBe(b);
      });
    });
  });

  describe('expandToKey', () => {
    it('should expand ancestors to make key visible', () => {
      const rows = [
        {
          id: 'root',
          children: [
            {
              id: 'parent',
              children: [{ id: 'target' }],
            },
          ],
        },
      ];

      const result = expandToKey(rows, 'target', defaultConfig, new Set());

      expect(result.has('root')).toBe(true);
      expect(result.has('parent')).toBe(true);
      expect(result.has('target')).toBe(false); // Target itself not expanded
    });

    it('should preserve existing expanded keys', () => {
      const rows = [
        { id: 'other', children: [{ id: 'otherChild' }] },
        { id: 'root', children: [{ id: 'target' }] },
      ];

      const existing = new Set(['other']);
      const result = expandToKey(rows, 'target', defaultConfig, existing);

      expect(result.has('other')).toBe(true);
      expect(result.has('root')).toBe(true);
    });
  });
});

describe('tree-detect', () => {
  describe('detectTreeStructure', () => {
    it('should return false for empty array', () => {
      expect(detectTreeStructure([])).toBe(false);
    });

    it('should return false for flat data', () => {
      const rows = [{ name: 'A' }, { name: 'B' }];
      expect(detectTreeStructure(rows)).toBe(false);
    });

    it('should return false for empty children arrays', () => {
      const rows = [{ name: 'A', children: [] }];
      expect(detectTreeStructure(rows)).toBe(false);
    });

    it('should return true when children exist', () => {
      const rows = [{ name: 'A' }, { name: 'B', children: [{ name: 'Child' }] }];
      expect(detectTreeStructure(rows)).toBe(true);
    });

    it('should use custom children field', () => {
      const rows = [{ name: 'A', items: [{ name: 'Child' }] }];

      expect(detectTreeStructure(rows, 'children')).toBe(false);
      expect(detectTreeStructure(rows, 'items')).toBe(true);
    });

    it('should handle null rows in array', () => {
      const rows = [null, { name: 'A', children: [{ name: 'Child' }] }];
      expect(detectTreeStructure(rows)).toBe(true);
    });
  });

  describe('inferChildrenField', () => {
    it('should return null for empty array', () => {
      expect(inferChildrenField([])).toBeNull();
    });

    it('should return null for flat data', () => {
      const rows = [{ name: 'A', data: 'test' }];
      expect(inferChildrenField(rows)).toBeNull();
    });

    it('should detect "children" field', () => {
      const rows = [{ children: [{ name: 'Child' }] }];
      expect(inferChildrenField(rows)).toBe('children');
    });

    it('should detect "items" field', () => {
      const rows = [{ items: [{ name: 'Item' }] }];
      expect(inferChildrenField(rows)).toBe('items');
    });

    it('should detect "nodes" field', () => {
      const rows = [{ nodes: [{ name: 'Node' }] }];
      expect(inferChildrenField(rows)).toBe('nodes');
    });

    it('should detect "subRows" field', () => {
      const rows = [{ subRows: [{ name: 'SubRow' }] }];
      expect(inferChildrenField(rows)).toBe('subRows');
    });

    it('should detect "nested" field', () => {
      const rows = [{ nested: [{ name: 'Nested' }] }];
      expect(inferChildrenField(rows)).toBe('nested');
    });

    it('should prioritize "children" over other fields', () => {
      const rows = [{ children: [{ name: 'A' }], items: [{ name: 'B' }] }];
      expect(inferChildrenField(rows)).toBe('children');
    });

    it('should skip empty arrays', () => {
      const rows = [{ children: [], items: [{ name: 'Item' }] }];
      expect(inferChildrenField(rows)).toBe('items');
    });

    it('should skip non-object rows', () => {
      const rows = [null, undefined, 'string', { items: [{ name: 'Item' }] }];
      expect(inferChildrenField(rows)).toBe('items');
    });
  });

  describe('getMaxDepth', () => {
    it('should return 0 for empty array', () => {
      expect(getMaxDepth([])).toBe(0);
    });

    it('should return 0 for flat data', () => {
      const rows = [{ name: 'A' }, { name: 'B' }];
      expect(getMaxDepth(rows)).toBe(0);
    });

    it('should return 1 for single level nesting', () => {
      const rows = [{ children: [{ name: 'Child' }] }];
      expect(getMaxDepth(rows)).toBe(1);
    });

    it('should return correct depth for deep nesting', () => {
      const rows = [
        {
          children: [
            {
              children: [
                {
                  children: [{ name: 'Deep' }],
                },
              ],
            },
          ],
        },
      ];
      expect(getMaxDepth(rows)).toBe(3);
    });

    it('should find max across multiple branches', () => {
      const rows = [
        { children: [{ name: 'Shallow' }] },
        {
          children: [
            {
              children: [{ name: 'Deep' }],
            },
          ],
        },
      ];
      expect(getMaxDepth(rows)).toBe(2);
    });
  });

  describe('countNodes', () => {
    it('should return 0 for empty array', () => {
      expect(countNodes([])).toBe(0);
    });

    it('should count flat nodes', () => {
      const rows = [{ name: 'A' }, { name: 'B' }, { name: 'C' }];
      expect(countNodes(rows)).toBe(3);
    });

    it('should count all nodes in tree', () => {
      const rows = [
        {
          name: 'Parent',
          children: [{ name: 'Child 1' }, { name: 'Child 2', children: [{ name: 'Grandchild' }] }],
        },
      ];
      expect(countNodes(rows)).toBe(4);
    });

    it('should handle null rows', () => {
      const rows = [null, { name: 'A' }, null];
      expect(countNodes(rows)).toBe(1);
    });
  });
});

describe('TreePlugin sorting', () => {
  /**
   * Test helper: build a fully-expanded tree with a forced sort state and
   * return the flat ordered list of row names produced by processRows.
   *
   * The plugin no longer exposes a separate `sortTree` step \u2014 sorting is
   * woven into the single-pass flatten walk so that source rows are never
   * cloned (`_rows[i]` stays === user's row reference). These tests assert
   * the resulting flat order at every level instead of a cloned tree shape.
   */
  function processSorted(rows: any[], field: string, direction: 1 | -1): any[] {
    const plugin = new TreePlugin({ defaultExpanded: true });
    const mockGrid = {
      rows: [],
      columns: [],
      gridConfig: {},
      _focusRow: 0,
      _focusCol: 0,
      disconnectSignal: new AbortController().signal,
      requestRender: () => {
        /* noop */
      },
      requestAfterRender: () => {
        /* noop */
      },
      forceLayout: async () => {
        /* noop */
      },
      getPlugin: () => undefined,
      getPluginByName: () => undefined,
      dispatchEvent: () => true,
    };
    plugin.attach(mockGrid as any);
    (plugin as any).sortState = { field, direction };
    return plugin.processRows(rows) as any[];
  }

  describe('processRows with sort', () => {
    // Note: Tree only engages when the input has a tree structure (at least one
    // row with `children`). Pure flat data is delegated to MultiSort, so each
    // root-level test below includes a marker child to trigger the tree path.
    it('should sort root level ascending', () => {
      const rows = [{ name: 'Pictures', children: [{ name: 'a.png' }] }, { name: 'Documents' }, { name: 'readme.md' }];

      const result = processSorted(rows, 'name', 1);

      expect(result.map((r: any) => r.name)).toEqual(['Documents', 'Pictures', 'a.png', 'readme.md']);
    });

    it('should sort root level descending', () => {
      const rows = [{ name: 'Documents' }, { name: 'Pictures', children: [{ name: 'a.png' }] }, { name: 'readme.md' }];

      const result = processSorted(rows, 'name', -1);

      expect(result.map((r: any) => r.name)).toEqual(['readme.md', 'Pictures', 'a.png', 'Documents']);
    });

    it('should sort children within their parent (ASC)', () => {
      const rows = [
        {
          name: 'Documents',
          children: [{ name: 'Resume.pdf' }, { name: 'Cover Letter.docx' }, { name: 'Projects' }],
        },
        { name: 'Pictures' },
        { name: 'readme.md' },
      ];

      const result = processSorted(rows, 'name', 1);

      // Flat order: parent + sorted children, then sorted siblings
      expect(result.map((r: any) => r.name)).toEqual([
        'Documents',
        'Cover Letter.docx',
        'Projects',
        'Resume.pdf',
        'Pictures',
        'readme.md',
      ]);
    });

    it('should sort children within their parent (DESC)', () => {
      const rows = [
        {
          name: 'Documents',
          children: [{ name: 'Resume.pdf' }, { name: 'Cover Letter.docx' }, { name: 'Projects' }],
        },
        { name: 'Pictures' },
        { name: 'readme.md' },
      ];

      const result = processSorted(rows, 'name', -1);

      // Flat order: descending siblings; Documents (last) prints with its sorted children before next sibling
      expect(result.map((r: any) => r.name)).toEqual([
        'readme.md',
        'Pictures',
        'Documents',
        'Resume.pdf',
        'Projects',
        'Cover Letter.docx',
      ]);
    });

    it('should sort deeply nested children', () => {
      const rows = [
        {
          name: 'Root',
          children: [
            {
              name: 'Level1-B',
              children: [{ name: 'Level2-C' }, { name: 'Level2-A' }, { name: 'Level2-B' }],
            },
            { name: 'Level1-A' },
          ],
        },
      ];

      const result = processSorted(rows, 'name', 1);

      expect(result.map((r: any) => r.name)).toEqual([
        'Root',
        'Level1-A',
        'Level1-B',
        'Level2-A',
        'Level2-B',
        'Level2-C',
      ]);
    });

    it('should handle null/undefined values in sort field', () => {
      const rows = [{ name: 'B' }, { name: null }, { name: 'A', children: [{ name: 'a-child' }] }, { name: undefined }];

      const result = processSorted(rows, 'name', 1);

      // Null/undefined come first, then sorted values; A's child follows A.
      expect(result[0].name).toBeNull();
      expect(result[1].name).toBeUndefined();
      expect(result[2].name).toBe('A');
      expect(result[3].name).toBe('a-child');
      expect(result[4].name).toBe('B');
    });

    it('should sort by numeric field', () => {
      const rows = [
        { name: 'Item', size: 100, children: [{ name: 'leaf', size: 10 }] },
        { name: 'Item', size: 50 },
        { name: 'Item', size: 200 },
      ];

      const result = processSorted(rows, 'size', 1);

      expect(result.map((r: any) => r.size)).toEqual([50, 100, 10, 200]);
    });

    it('should preserve source row identity (not clone)', () => {
      const child = { name: 'Child' };
      const parent = { name: 'Parent', children: [child] };
      const rows = [parent];

      const result = processSorted(rows, 'name', 1);

      // INVARIANT: returned rows are the SAME references as the user's source rows.
      // This is the property that makes grid.updateRow(s) survive the next reprocess.
      expect(result[0]).toBe(parent);
      expect(result[1]).toBe(child);
      // Source array & child arrays must not have been mutated
      expect(rows[0]).toBe(parent);
      expect(parent.children[0]).toBe(child);
    });
  });

  describe('processRows honors sortHandler / sortComparator', () => {
    /**
     * Like the top-level processSorted helper but lets the caller customize
     * the mock grid's columns and effectiveConfig (where sortHandler lives).
     */
    function processWithConfig(
      rows: any[],
      field: string,
      direction: 1 | -1,
      opts: { columns?: any[]; sortHandler?: any } = {},
    ): any[] {
      const plugin = new TreePlugin({ defaultExpanded: true });
      const columns = opts.columns ?? [];
      const mockGrid: any = {
        rows: [],
        columns,
        _columns: columns,
        gridConfig: { sortHandler: opts.sortHandler },
        effectiveConfig: { sortHandler: opts.sortHandler },
        _focusRow: 0,
        _focusCol: 0,
        disconnectSignal: new AbortController().signal,
        requestRender: () => undefined,
        requestAfterRender: () => undefined,
        forceLayout: async () => undefined,
        getPlugin: () => undefined,
        getPluginByName: () => undefined,
        dispatchEvent: () => true,
      };
      plugin.attach(mockGrid);
      (plugin as any).sortState = { field, direction };
      return plugin.processRows(rows) as any[];
    }

    it('invokes gridConfig.sortHandler for every level of the tree', () => {
      const rows = [{ name: 'B', children: [{ name: 'b2' }, { name: 'b1' }] }, { name: 'A' }];
      const calls: Array<{ rowsCount: number; field: string; direction: 1 | -1 }> = [];
      const sortHandler = (input: any[], state: { field: string; direction: 1 | -1 }) => {
        calls.push({ rowsCount: input.length, field: state.field, direction: state.direction });
        // Reverse order — distinct from default comparator so we can verify it ran.
        return [...input].reverse();
      };

      const result = processWithConfig(rows, 'name', 1, { sortHandler });

      // Both levels should have triggered the handler (root: 2 rows, children: 2 rows).
      expect(calls.length).toBe(2);
      expect(calls.some((c) => c.rowsCount === 2 && c.field === 'name')).toBe(true);
      // Reverse of [B, A] = [A, B]; reverse of [b2, b1] = [b1, b2]; B's children print after B.
      expect(result.map((r: any) => r.name)).toEqual(['A', 'B', 'b1', 'b2']);
    });

    it('honors per-column sortComparator when no sortHandler is configured', () => {
      // Reverse-natural comparator: forces "Z" before "A" on ASC sorts.
      const reverseCompare = (a: any, b: any) => (a > b ? -1 : a < b ? 1 : 0);
      const columns = [{ field: 'name', sortComparator: reverseCompare }];
      const rows = [{ name: 'A', children: [{ name: 'a-child' }] }, { name: 'M' }, { name: 'Z' }];

      const result = processWithConfig(rows, 'name', 1, { columns });

      // With reverse comparator + ASC direction, root order should be Z, M, A
      // (and A's child still prints after A).
      expect(result.map((r: any) => r.name)).toEqual(['Z', 'M', 'A', 'a-child']);
    });

    it('falls back to builtInSort when sortHandler returns a Promise', () => {
      const rows = [{ name: 'B', children: [{ name: 'b1' }] }, { name: 'A' }];
      const sortHandler = () => Promise.resolve([]);

      const result = processWithConfig(rows, 'name', 1, { sortHandler });

      // Async handler can't be awaited inside processRows — output must still
      // be a sensible synchronous order (built-in default comparator).
      expect(result.map((r: any) => r.name)).toEqual(['A', 'B', 'b1']);
    });
  });
});
