/**
 * Integration tests: tree keys of rows without an `id` (issue #785).
 *
 * Such rows get a path key when first seen and keep it by row identity, so the key no longer
 * matches the row's index once rows are inserted, sorted or expanded around it. Every lookup
 * must use the kept keys, and no two rendered rows may share one.
 */
import { afterEach, describe, expect, it } from 'vitest';

import '../../index';
import { BaseGridPlugin } from '../../lib/core/plugin/base-plugin';
import { EditingPlugin } from '../../lib/plugins/editing';
import { FilteringPlugin } from '../../lib/plugins/filtering';
import { GroupingRowsPlugin } from '../../lib/plugins/grouping-rows';
import { MultiSortPlugin } from '../../lib/plugins/multi-sort';
import { ServerSidePlugin } from '../../lib/plugins/server-side';
import { TreePlugin, type TreeExpandDetail } from '../../lib/plugins/tree';
import { nextFrame, waitUpgrade } from '../../../test/helpers';

interface Row {
  name: string;
  id?: number;
  children?: (Row | null)[];
}

/** `X` with children `X1` (which has the child `X1x`) and `X2`. */
const node = (name: string): Row => ({
  name,
  children: [{ name: `${name}1`, children: [{ name: `${name}1x` }] }, { name: `${name}2` }],
});
const names = (grid: any) => (grid.rows as Row[]).map((r) => r.name ?? '#').join();
const keys = (tree: TreePlugin) => Object.fromEntries(tree.getFlattenedRows().map((r) => [r.data.name, r.key]));

async function createGrid(rows: Row[], plugins: unknown[] = [], config: Record<string, unknown> = {}) {
  const grid = document.createElement('tbw-grid') as any;
  const tree = new TreePlugin({ animation: false });
  grid.gridConfig = {
    columns: [{ field: 'name', sortable: true }],
    plugins: [tree, ...plugins],
    ...config,
  };
  grid.rows = rows;
  document.body.appendChild(grid);
  await waitUpgrade(grid);
  await nextFrame(2);
  return { grid, tree };
}

describe('Tree path keys of rows without an id (#785)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  describe('expandAll() / expandToKey()', () => {
    const ALL_OPEN = 'A,A1,A1x,A2,B,B1,B1x,B2,C,C1,C1x,C2';

    it('expandAll() opens every node while one is already open', async () => {
      const { grid, tree } = await createGrid([node('A'), node('B'), node('C')]);
      tree.expand('0');
      await nextFrame(2);

      tree.expandAll();
      await nextFrame(2);

      expect(tree.getExpandedKeys().sort()).toEqual(['0', '0-0', '1', '1-0', '2', '2-0']);
      expect(names(grid)).toBe(ALL_OPEN);
    });

    it('expandToKey() finds a node that was never rendered while another one is open', async () => {
      const { grid, tree } = await createGrid([node('A'), node('B'), node('C')]);
      tree.expand('0');
      await nextFrame(2);

      tree.expandToKey('1-0-0');
      await nextFrame(2);

      expect(names(grid)).toBe('A,A1,A2,B,B1,B1x,B2,C');
      expect(tree.getRowByKey('1-0-0')?.name).toBe('B1x');
    });

    it('expandAll() opens every node after a sort changed the root order', async () => {
      const { grid, tree } = await createGrid([node('B'), node('C'), node('A')]);
      grid.sort('name', 'asc');
      await nextFrame(2);

      tree.expandAll();
      await nextFrame(2);

      expect(names(grid)).toBe(ALL_OPEN);
    });

    it('expandAll() opens nodes inside collapsed groups', async () => {
      const grouping = new GroupingRowsPlugin({
        groupOn: (row: Row, { depth }: { depth: number }) => (depth === 0 ? (row.name === 'C' ? 'y' : 'x') : null),
        animation: false,
      } as any);
      const { grid, tree } = await createGrid([node('A'), node('B'), node('C')], [grouping]);
      expect(names(grid)).toBe('#,#');

      tree.expandAll();
      grouping.expandAll();
      await nextFrame(2);

      expect(names(grid)).toBe('#,A,A1,A1x,A2,B,B1,B1x,B2,#,C,C1,C1x,C2');
    });

    it('expandAll() covers a row added by insertRow() and rows assigned but not rendered yet', async () => {
      const { grid, tree } = await createGrid([node('A'), node('B')]);
      await grid.insertRow(0, node('C'), false);
      tree.expandAll();
      await nextFrame(2);
      expect(names(grid)).toBe(ALL_OPEN);

      tree.collapseAll();
      grid.rows = [node('A'), node('B'), node('C')];
      await Promise.resolve();
      tree.expandAll();
      await nextFrame(2);
      expect(names(grid)).toBe(ALL_OPEN);
    });

    it('expandToKey() before the render keeps the keys of partly replaced rows', async () => {
      const [a, b] = [node('A'), node('B')];
      const { grid, tree } = await createGrid([a, b]);
      tree.expand('0');
      await nextFrame(2);

      grid.rows = [{ ...a }, b];
      await Promise.resolve();
      tree.expandToKey('1-0-0');
      await nextFrame(2);

      expect(names(grid)).toBe('A,A1,A2,B,B1,B1x,B2');
    });

    it('expandAll() and expandToKey() use rows assigned in the same task', async () => {
      const { grid, tree } = await createGrid([node('A'), node('B')]);
      grid.rows = [{ ...node('C'), id: 7 }];
      tree.expandAll();
      await nextFrame(2);
      expect(names(grid)).toBe('C,C1,C1x,C2');

      grid.rows = [node('A'), { ...node('D'), id: 8 }];
      tree.expandToKey('8-0-0');
      await nextFrame(2);
      expect(names(grid)).toBe('A,D,D1,D1x,D2');

      grid.rows = [grid.rows[0]];
      tree.collapseAll();
      tree.expandAll();
      expect(tree.getExpandedKeys()).toEqual(['0', '0-0']);
    });

    it('expandAll() and expandToKey() use a displayed child assigned as a root in the same task', async () => {
      const a = node('A');
      const { grid, tree } = await createGrid([a, node('B')]);
      tree.expand('0');
      await nextFrame(2);
      const [child] = a.children as Row[];
      grid.rows = [child];
      tree.expandAll();
      await nextFrame(2);

      expect(names(grid)).toBe('A1,A1x');
    });

    it('expandAll() leaves out a row removed by removeRow()', async () => {
      const { grid, tree } = await createGrid([
        { ...node('A'), id: 1 },
        { ...node('B'), id: 2 },
      ]);
      tree.expand('2');
      await nextFrame(2);
      await grid.removeRow(0, false);
      tree.expandAll();

      expect(tree.getExpandedKeys()).toEqual(['2', '2-0']);
    });

    it.each([false, true])(
      'expandAll() leaves out a row removed from a collapsed group (copies: %s)',
      async (copied) => {
        const grouping = new GroupingRowsPlugin({
          groupOn: (_row: Row, { depth }: { depth: number }) => (depth === 0 ? 'x' : null),
          animation: false,
        } as any);
        const { grid, tree } = await createGrid(
          [
            { ...node('A'), id: 1 },
            { ...node('B'), id: 2 },
          ],
          [grouping],
          copied
            ? {
                sortHandler: (rows: Row[]) => rows.map((row) => ({ ...row })),
                initialSort: { field: 'name', direction: 'asc' },
              }
            : {},
        );
        await grid.applyTransaction({ remove: [{ id: '1' }] }, false);
        tree.expandAll();

        expect(tree.getExpandedKeys()).toEqual(['2', '2-0']);
      },
    );

    it('expandAll() leaves out a removed row that used to be a sort copy, in a tree with ids only', async () => {
      const grouping = new GroupingRowsPlugin({
        groupOn: (_row: Row, { depth }: { depth: number }) => (depth === 0 ? 'x' : null),
        animation: false,
      } as any);
      const parent = (name: string, id: number): Row => ({ name, id, children: [{ name: `${name}1`, id: id * 10 }] });
      const { grid, tree } = await createGrid([parent('A', 1), parent('B', 2)], [grouping], {
        sortHandler: (rows: Row[]) => rows.map((row) => ({ ...row })),
      });
      grid.sort('name', 'asc');
      await nextFrame(2);
      grouping.expandAll();
      await nextFrame(2);
      const copies = (grid.rows as Row[]).filter((row) => row.children);
      expect(copies).toHaveLength(2);
      grid.sort(null);
      grouping.collapseAll();
      grid.rows = copies;
      await nextFrame(2);
      await grid.applyTransaction({ remove: [{ id: '1' }] }, false);
      tree.expandAll();

      expect(tree.getExpandedKeys()).toEqual(['2']);
    });

    it('expandAll() on flat grouped rows does not shift their keys', async () => {
      const flat: Row[] = [{ name: 'A' }, { name: 'B' }];
      const grouping = new GroupingRowsPlugin({ groupOn: () => 'x', defaultExpanded: true, animation: false } as any);
      const { grid, tree } = await createGrid(flat, [grouping]);
      tree.expandAll();
      flat.forEach((row) => (row.children = [{ name: `${row.name}1` }]));
      grid.rows = [...flat];
      await nextFrame(2);

      expect(keys(tree)).toEqual({ A: '0', B: '1' });
    });

    it('expandAll() keys children by source index past an empty slot', async () => {
      const { grid, tree } = await createGrid([{ name: 'A', children: [null, node('B')] }]);
      tree.expandAll();
      await nextFrame(2);

      expect(names(grid)).toBe('A,B,B1,B1x,B2');
      expect(keys(tree)['B']).toBe('0-1');
    });
  });

  describe('unique keys', () => {
    it('toggles only the clicked row after a row is prepended', async () => {
      const old = [node('A'), node('B'), node('C')];
      const { grid, tree } = await createGrid(old);
      grid.rows = [node('D'), ...old];
      await nextFrame(2);

      const { D, ...kept } = keys(tree);
      expect(kept).toEqual({ A: '0', B: '1', C: '2' });
      expect(tree.getRowByKey(D)?.name).toBe('D');

      const events: TreeExpandDetail[] = [];
      grid.addEventListener('tree-expand', (e: CustomEvent<TreeExpandDetail>) => events.push(e.detail));
      grid.querySelector('.tree-toggle').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await nextFrame(2);

      expect(names(grid)).toBe('D,D1,D2,A,B,C');
      expect(events.map((e) => e.row?.['name'])).toEqual(['D']);
    });

    it('starts a prepended row collapsed when its replacement key is still marked expanded', async () => {
      const old = [node('A'), node('B')];
      const { grid, tree } = await createGrid(old);
      tree.expand('0');
      tree.expand('3'); // left over from a row that is gone
      grid.rows = [node('D'), ...old];
      await nextFrame(2);

      expect(names(grid)).toBe('D,A,A1,A2,B');
    });

    it('keeps the subtrees apart when a removed row returns next to the row that took its key', async () => {
      const [a, b, x] = [node('A'), node('B'), node('X')];
      const { grid, tree } = await createGrid([a, b]);
      tree.expand('0');
      await nextFrame(2);
      grid.rows = [x, b];
      await nextFrame(2);
      grid.rows = [x, a, b];
      await nextFrame(2);
      tree.expandAll();
      await nextFrame(2);

      expect(names(grid)).toBe('X,X1,X1x,X2,A,A1,A1x,A2,B,B1,B1x,B2');
      expect(new Set(Object.values(keys(tree))).size).toBe(12);
    });

    it('keeps the keys of many replaced rows when a row is prepended', async () => {
      const { grid, tree } = await createGrid([node('A')]);
      const many = [node('B'), ...Array.from({ length: 1100 }, (_, i): Row => ({ name: `L${i}` }))];
      grid.rows = many;
      await nextFrame(2);
      grid.rows = [node('D'), ...many];
      await nextFrame(2);

      expect(keys(tree)).toMatchObject({ B: '0', L0: '1', L1099: '1100' });
    });

    it('gives a returning row a new key when the row that took its key is still there', async () => {
      const [a, b, x] = [node('A'), node('B'), node('X')];
      const { grid, tree } = await createGrid([a, b]);
      grid.rows = [x, b];
      await nextFrame(2);
      tree.expand('0');
      grid.rows = [a, x, b];
      await nextFrame(2);

      expect(names(grid)).toBe('A,X,X1,X2,B');
    });

    it('does not give a new row the key of a row that moved to another parent', async () => {
      const [a, b] = [node('A'), node('B')];
      const { grid, tree } = await createGrid([a, b]);
      tree.expand('0');
      tree.expand('1');
      await nextFrame(2);
      grid.rows = [node('C'), { ...b, children: [...(b.children ?? []), a] }];
      await nextFrame(2);
      expect(names(grid)).toBe('C,B,B1,B2,A,A1,A2');

      // Between child lists: B1 (`1-0`) moves under A, a new row takes its place.
      const [b1, b2] = b.children as Row[];
      const c = grid.rows[0];
      a.children = [b1];
      grid.rows = [c, { ...b, children: [{ name: 'N', children: [{ name: 'N1' }] }, b2, a] }];
      tree.expand('1-0');
      await nextFrame(2);
      expect(names(grid)).toBe('C,B,N,B2,A,B1,B1x');
    });

    describe('while a nested row is being edited', () => {
      const byName = { columns: [{ field: 'name', editable: true }], getRowId: (row: Row) => row.name };
      const leaf = (name: string, ...children: Row[]): Row => ({ name, children });

      /** Grid with `rows` fully expanded and the row at `index` in edit mode. */
      async function editRow(rows: Row[], index: number) {
        const editing = new EditingPlugin({ editOn: 'dblclick' });
        const { grid, tree } = await createGrid(rows, [editing], byName);
        tree.expandAll();
        await nextFrame(2);
        editing.beginBulkEdit(index);
        await nextFrame(2);
        return { grid, tree, edited: grid.rows[index] };
      }

      it('does not give its key to a new sibling', async () => {
        const { grid, tree, edited } = await editRow([leaf('P', leaf('X'), leaf('Y'))], 2);
        grid.rows = [leaf('P', leaf('Y'), leaf('Z'))];
        await nextFrame(2);

        expect(grid.rows[1]).toBe(edited);
        expect(keys(tree)).toEqual({ P: '0', Y: '0-1', Z: '0-2' });
      });

      it('does not give its key to a new row after it moved to another parent', async () => {
        const { grid, tree, edited } = await editRow([leaf('P', leaf('X', leaf('X1'))), leaf('Q', leaf('Q1'))], 1);
        grid.rows = [leaf('P', leaf('N', leaf('N1'))), leaf('Q', leaf('Q1'), leaf('X', leaf('X1')))];
        await nextFrame(2);

        expect(grid.rows).toContain(edited);
        expect(names(grid)).toBe('P,N,Q,Q1,X,X1');
        expect(keys(tree)['X']).toBe('0-0');
      });

      it.each<[string, (tree: TreePlugin) => void]>([
        ['expandAll()', (tree) => tree.expandAll()],
        ['expandToKey()', (tree) => tree.expandToKey('0-0-0')],
      ])('%s opens the subtree it retains', async (_name, open) => {
        const { grid, tree } = await editRow([leaf('P', leaf('X', leaf('X1')))], 1);
        tree.collapse('0-0');
        await nextFrame(2);
        grid.rows = [leaf('P', { name: 'X' })];
        await nextFrame(2);
        expect(names(grid)).toBe('P,X');

        open(tree);
        await nextFrame(2);
        expect(names(grid)).toBe('P,X,X1');
      });
    });

    it('does not give a new row the key of a row hidden by a filter', async () => {
      const filtering = new FilteringPlugin({ debounceMs: 0 });
      const old = [node('A'), node('B')];
      const { grid, tree } = await createGrid(old, [filtering]);
      tree.expand('0');
      await nextFrame(2);
      filtering.setFilter('name', { type: 'text', operator: 'notEquals', value: 'A' });
      await nextFrame(2);
      grid.rows = [node('D'), ...old];
      await nextFrame(2);
      expect(names(grid)).toBe('D,B');

      filtering.clearAllFilters();
      await nextFrame(2);
      expect(names(grid)).toBe('D,A,A1,A2,B');
    });

    it('moves the expansion of a row whose key becomes the id of a new sibling', async () => {
      const c = node('C');
      const { grid, tree } = await createGrid([c]);
      tree.expand('0');
      await nextFrame(2);
      grid.rows = [c, { ...node('B'), id: 0 }];
      await nextFrame(2);

      expect(names(grid)).toBe('C,C1,C2,B');
      expect(tree.getExpandedKeys()).toEqual(['2']);
    });

    it('does not open a row that gets the index of a removed, expanded row', async () => {
      const [x, a, b] = [node('X'), node('A'), node('B')];
      const { grid, tree } = await createGrid([x, a, b]);
      tree.expand('0');
      await nextFrame(2);
      grid.rows = [a, b];
      await nextFrame(2);
      grid.rows = [a, b, { ...node('D'), id: 1 }]; // A's key
      await nextFrame(2);

      expect(names(grid)).toBe('A,B,D');
    });

    it('leaves the expansion with a sibling that already had it under its id', async () => {
      const [c, b] = [node('C'), { ...node('B'), id: 0 }];
      const { grid, tree } = await createGrid([c]);
      grid.rows = [b];
      await nextFrame(2);
      tree.expand('0');
      grid.rows = [b];
      await nextFrame(2);
      grid.rows = [c, b];
      await nextFrame(2);

      expect(names(grid)).toBe('C,B,B1,B2');
    });

    it('moves the expansion of a row inside a collapsed group', async () => {
      const grouping = new GroupingRowsPlugin({
        groupOn: (_row: Row, { depth }: { depth: number }) => (depth === 0 ? 'x' : null),
        animation: false,
      } as any);
      const c = node('C');
      const { grid, tree } = await createGrid([c], [grouping]);
      tree.expand('0');
      await nextFrame(2);
      grid.rows = [c, { ...node('B'), id: 0 }];
      await nextFrame(2);
      grouping.expandAll();
      await nextFrame(2);

      expect(names(grid)).toBe('#,C,C1,C2,B');
    });

    it.each([false, true])(
      'keeps expansions apart while the id-less row is filtered out (expanded: %s)',
      async (open) => {
        const filtering = new FilteringPlugin({ debounceMs: 0 });
        const [c, b] = [node('C'), { ...node('B'), id: 0 }];
        const { grid, tree } = await createGrid([c], [filtering]);
        if (open) tree.expand('0');
        await nextFrame(2);
        filtering.setFilter('name', { type: 'text', operator: 'notEquals', value: 'C' });
        grid.rows = [c, b];
        await nextFrame(2);
        expect(names(grid)).toBe('B');
        tree.expand('0');
        await nextFrame(2);
        filtering.clearAllFilters();
        await nextFrame(2);

        expect(names(grid)).toBe(open ? 'C,C1,C2,B,B1,B2' : 'C,B,B1,B2');
      },
    );

    it('does not move a child load onto the load of a removed row', async () => {
      const lazy = (name: string, id?: number) =>
        ({ name, children: true, ...(id === undefined ? {} : { id }) }) as any;
      const [c, z] = [lazy('C'), lazy('Z', 2)];
      const { grid, tree } = await createGrid([c, z]);
      const finish = new Map<string, () => void>();
      const signals = new Map<string, AbortSignal>();
      (tree as any).config.loadChildren = ({ row, signal }: { row: Row; signal: AbortSignal }) => {
        signals.set(row.name, signal);
        return new Promise<Row[]>((resolve) => finish.set(row.name, () => resolve([{ name: `${row.name}1` }])));
      };
      tree.expand('0');
      tree.expand('2');
      await nextFrame(2);
      tree.collapse('2');
      grid.rows = [c, { ...node('B'), id: 0 }];
      await nextFrame(2);
      finish.get('C')?.();
      await nextFrame(2);
      expect(names(grid)).toBe('C,C1,B');

      grid.remove();
      await nextFrame(2);
      expect(signals.get('Z')?.aborted).toBe(true);
    });

    it('expandAll() opens an added row whose id is the key of a filtered-out row', async () => {
      const filtering = new FilteringPlugin({ debounceMs: 0 });
      const { grid, tree } = await createGrid([node('C'), { ...node('E'), id: 9 }], [filtering]);
      filtering.setFilter('name', { type: 'text', operator: 'notEquals', value: 'C' });
      await nextFrame(2);
      await grid.insertRow(0, { ...node('B'), id: 0 }, false);
      tree.expandAll();
      await nextFrame(2);

      expect(names(grid)).toBe('E,E1,E1x,E2,B,B1,B1x,B2');
    });

    it('finishes a child load of a row whose key becomes the id of a new sibling', async () => {
      const c = { name: 'C', children: true } as any;
      const { grid, tree } = await createGrid([c]);
      let finish: (rows: Row[]) => void = () => undefined;
      const ended: unknown[] = [];
      grid.addEventListener('tree-load-end', (e: CustomEvent) => ended.push(e.detail.cancelled ?? false));
      (tree as any).config.loadChildren = () => new Promise<Row[]>((resolve) => (finish = resolve));
      tree.expand('0');
      await nextFrame(2);
      grid.rows = [c, { ...node('B'), id: 0 }];
      await nextFrame(2);
      expect(grid.querySelector('.data-grid-row').getAttribute('aria-busy')).toBe('true');
      finish([{ name: 'C1' }]);
      await nextFrame(2);

      expect(names(grid)).toBe('C,C1,B');
      expect(ended).toEqual([false]);
      expect(grid.querySelector('[aria-busy], .tbw-spinner')).toBeNull();
    });

    it('does not give a row the id of a sibling, whichever came first', async () => {
      const [a, b] = [node('A'), { ...node('B'), id: 0 }];
      const together = await createGrid([a, b]);
      expect(keys(together.tree)).toEqual({ A: '2', B: '0' });

      const c = node('C');
      const later = await createGrid([c]);
      expect(keys(later.tree)).toEqual({ C: '0' });
      later.grid.rows = [c, b];
      await nextFrame(2);
      expect(keys(later.tree)).toEqual({ C: '2', B: '0' });
    });
  });

  describe('with a sortHandler that returns copies', () => {
    const sortHandler = (rows: Row[], { direction }: { direction: 1 | -1 }) =>
      rows.map((row) => ({ ...row })).sort((a, b) => a.name.localeCompare(b.name) * direction);
    const sorts: [string, (grid: any) => void][] = [
      ['grid.sort()', (grid) => grid.sort('name', 'asc')],
      ['a header click', (grid) => grid.querySelector('.header-row .cell').click()],
    ];

    it.each(sorts)('toggles nodes after %s', async (_name, sort) => {
      const { grid, tree } = await createGrid([node('B'), node('C'), node('A')], [], { sortHandler });
      sort(grid);
      await nextFrame(2);
      expect(names(grid)).toBe('A,B,C');

      const toggle = async () => {
        grid.querySelector('.tree-toggle').dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextFrame(2);
      };
      await toggle();
      expect(names(grid)).toBe('A,A1,A2,B,C');
      await toggle();
      expect(names(grid)).toBe('A,B,C');
      expect(tree.getExpandedKeys()).toEqual([]);
    });

    it.each(sorts)('expandAll() works before and after %s', async (_name, sort) => {
      const { grid, tree } = await createGrid([node('B'), node('C'), node('A')], [], { sortHandler });
      tree.expandAll();
      await nextFrame(2);
      sort(grid);
      await nextFrame(2);
      expect(names(grid)).toBe('A,A1,A1x,A2,B,B1,B1x,B2,C,C1,C1x,C2');

      tree.collapseAll();
      await nextFrame(2);
      tree.expandAll();
      await nextFrame(2);
      expect(names(grid)).toBe('A,A1,A1x,A2,B,B1,B1x,B2,C,C1,C1x,C2');
    });

    it.each(sorts)('expandAll() opens an uneven tree that was expanded before %s', async (_name, sort) => {
      const flat: Row = { name: 'B', children: [{ name: 'B1' }] };
      const { grid, tree } = await createGrid([flat, node('A')], [], { sortHandler });
      tree.expandAll();
      await nextFrame(2);
      sort(grid);
      await nextFrame(2);
      tree.expandAll();
      await nextFrame(2);

      expect(names(grid)).toBe('A,A1,A1x,A2,B,B1');
    });

    const deepSort: typeof sortHandler = (rows, state) => sortHandler(structuredClone(rows), state);

    it.each([
      ['shallow', sortHandler],
      ['deep', deepSort],
    ])('keeps %s copies expanded and in step with their rows', async (_name, handler) => {
      const [a, b]: Row[] = [node('A'), { name: 'B' }];
      const { grid, tree } = await createGrid([b, a], [new MultiSortPlugin()], { sortHandler: handler });
      tree.expandAll();
      await nextFrame(2);
      grid.querySelector('.header-row .cell').click();
      await nextFrame(2);
      expect(names(grid)).toBe('A,A1,A1x,A2,B');

      // A nested copy toggles, again and again.
      for (const expected of ['A,A1,A2,B', 'A,A1,A1x,A2,B', 'A,A1,A2,B', 'A,A1,A1x,A2,B']) {
        tree.toggle(keys(tree)['A1']);
        await nextFrame(2);
        expect(names(grid)).toBe(expected);
      }

      grid.rows = [node('C'), b, a];
      await nextFrame(2);
      expect(names(grid)).toBe('A,A1,A1x,A2,B,C');

      tree.collapseAll();
      tree.expandAll();
      await nextFrame(2);
      expect(names(grid)).toBe('A,A1,A1x,A2,B,C,C1,C1x,C2');
      expect(new Set(Object.values(keys(tree))).size).toBe(9);
    });

    it.each(sorts)('keeps deep copies in step without MultiSort after %s', async (_name, sort) => {
      const { grid, tree } = await createGrid([{ name: 'B' }, node('A')], [], { sortHandler: deepSort });
      tree.expand('1');
      await nextFrame(2);
      tree.collapse('1');
      sort(grid);
      await nextFrame(2);
      tree.expandAll();
      await nextFrame(2);
      expect(names(grid)).toBe('A,A1,A1x,A2,B');

      for (const expected of ['A,A1,A2,B', 'A,A1,A1x,A2,B', 'A,A1,A2,B']) {
        tree.toggle(keys(tree)['A1']);
        await nextFrame(2);
        expect(names(grid)).toBe(expected);
      }
    });

    it.each(sorts)('toggles id-less children of deep copies with an id after %s', async (_name, sort) => {
      const rows = [
        { ...node('B'), id: 2 },
        { ...node('A'), id: 1 },
      ];
      const { grid, tree } = await createGrid(rows, [], { sortHandler: deepSort });
      tree.expand('1');
      await nextFrame(2);
      sort(grid);
      await nextFrame(2);

      for (const expected of ['A,A1,A1x,A2,B', 'A,A1,A2,B', 'A,A1,A1x,A2,B']) {
        tree.toggle(keys(tree)['A1']);
        await nextFrame(2);
        expect(names(grid)).toBe(expected);
      }
      tree.expandAll();
      await nextFrame(2);
      expect(names(grid)).toBe('A,A1,A1x,A2,B,B1,B1x,B2');
    });

    it.each(sorts)('expandAll() keeps children loaded into a cached copy after %s', async (_name, sort) => {
      const copies = new WeakMap<Row, Row>();
      const cached: typeof sortHandler = (rows, state) => {
        const copyOf = (row: Row) => copies.get(row) ?? (copies.set(row, { ...row }).get(row) as Row);
        return rows.map(copyOf).sort((x, y) => x.name.localeCompare(y.name) * state.direction);
      };
      const lazy = (name: string) => ({ name, children: true }) as any;
      const { grid, tree } = await createGrid([lazy('B'), lazy('A')], [], { sortHandler: cached });
      (tree as any).config.loadChildren = async ({ row }: { row: Row }) => [{ name: `${row.name}1` }];
      sort(grid);
      await nextFrame(2);
      tree.toggle(keys(tree)['A']);
      await nextFrame(2);
      expect(names(grid)).toBe('A,A1,B');
      tree.expandAll();
      await nextFrame(2);
      expect(names(grid)).toBe('A,A1,B');
    });

    it.each([
      ['next to each other', false],
      ['nested in one another', true],
    ])('gives an original and its former copy keys of their own %s', async (_name, nested) => {
      const b = node('B');
      const { grid, tree } = await createGrid([b], [], { sortHandler: deepSort });
      tree.expandAll();
      grid.sort('name', 'asc');
      await nextFrame(2);
      const copy = grid.rows[0] as Row;
      expect(copy).not.toBe(b);
      grid.sort(null);
      grid.rows = nested ? [{ name: 'P', children: [copy] }, b] : [b, copy];
      await nextFrame(2);
      tree.expandAll();
      await nextFrame(2);

      const all = tree.getFlattenedRows().map((row) => row.key);
      expect(all).toHaveLength(nested ? 9 : 8);
      expect(new Set(all).size).toBe(all.length);
    });

    // With another new row, the keys in use are collected before the sort instead of after it.
    it.each([false, true])(
      'does not give a child the key of one loaded into a cached copy (new row: %s)',
      async (added) => {
        const copies = new WeakMap<Row, Row>();
        const cached: typeof sortHandler = (rows, state) => {
          const copyOf = (row: Row) => copies.get(row) ?? (copies.set(row, { ...row }).get(row) as Row);
          return rows.map(copyOf).sort((x, y) => x.name.localeCompare(y.name) * state.direction);
        };
        const [c, e] = [{ name: 'C', children: true } as any, { name: 'E' }];
        const { grid, tree } = await createGrid([c, e], [], { sortHandler: cached });
        (tree as any).config.loadChildren = async () => [{ name: 'C1' }];
        grid.querySelector('.header-row .cell').click();
        await nextFrame(2);
        tree.expand('0');
        await nextFrame(2);
        expect(keys(tree)).toEqual({ C: '0', C1: '0-0', E: '1' });
        const d = { name: 'D', id: 0, children: [{ name: 'D1' }] };
        grid.rows = [c, e, d];
        await nextFrame(2);
        tree.expand('0');
        if (added) grid.rows = [c, { name: 'N' }, e, d];
        await nextFrame(2);

        expect(names(grid)).toBe(added ? 'C,C1,D,D1,E,N' : 'C,C1,D,D1,E');
        expect(new Set(Object.values(keys(tree))).size).toBe(added ? 6 : 5);
      },
    );

    it('keeps the key of a child loaded into a cached copy that is collapsed', async () => {
      const copies = new WeakMap<Row, Row>();
      const cached: typeof sortHandler = (rows, state) => {
        const copyOf = (row: Row) => copies.get(row) ?? (copies.set(row, { ...row }).get(row) as Row);
        return rows.map(copyOf).sort((x, y) => x.name.localeCompare(y.name) * state.direction);
      };
      const c = { name: 'C', children: true } as any;
      const b = { name: 'B', children: [{ name: 'B1' }] };
      const { grid, tree } = await createGrid([c, b], [], { sortHandler: cached });
      (tree as any).config.loadChildren = async () => [{ name: 'C1' }];
      grid.querySelector('.header-row .cell').click();
      await nextFrame(2);
      tree.expand('0');
      tree.expand('1');
      await nextFrame(2);
      tree.collapse('0');
      grid.rows = [c, b, { name: 'D', id: 0, children: [{ name: 'D1' }] }];
      await nextFrame(2);
      tree.expand('0');
      await nextFrame(2);
      tree.expand(keys(tree)['C']);
      await nextFrame(2);

      expect(names(grid)).toBe('B,B1,C,C1,D,D1');
      expect(keys(tree)['C1']).toBe('0-0');
      expect(keys(tree)['D1']).not.toBe('0-0');
    });

    it('keeps the key of a child loaded into a cached copy below a collapsed row', async () => {
      const copies = new WeakMap<Row, Row>();
      const cached: typeof sortHandler = (rows, state) => {
        const copyOf = (row: Row) => copies.get(row) ?? (copies.set(row, { ...row }).get(row) as Row);
        return rows.map(copyOf).sort((x, y) => x.name.localeCompare(y.name) * state.direction);
      };
      const top = { name: 'A', children: [{ name: 'C', children: true }] } as any;
      const { grid, tree } = await createGrid([top], [], { sortHandler: cached });
      (tree as any).config.loadChildren = async () => [{ name: 'C1', children: [{ name: 'C1x' }] }];
      grid.querySelector('.header-row .cell').click();
      await nextFrame(2);
      tree.expandAll();
      await nextFrame(2);
      tree.expand('0-0');
      await nextFrame(2);
      tree.expand('0-0-0');
      await nextFrame(2);
      expect(names(grid)).toBe('A,C,C1,C1x');
      const loaded = grid.rows[1] as Row;

      // Enough new rows to drop the keys of rows that are gone.
      tree.collapse('0');
      grid.rows = [top, ...Array.from({ length: 1100 }, (_, i): Row => ({ name: `Z${i}` }))];
      await nextFrame(2);
      loaded.children = [{ name: 'B', children: [{ name: 'Bx' }] }, ...(loaded.children ?? [])];
      tree.expand('0');
      await nextFrame(2);

      expect(names(grid)).toMatch(/^A,C,B,C1,C1x,Z0,/);
    });

    it('frees the keys of children loaded into a cached copy when the sort is cleared', async () => {
      const copies = new WeakMap<Row, Row>();
      const cached: typeof sortHandler = (rows, state) => {
        const copyOf = (row: Row) => copies.get(row) ?? (copies.set(row, { ...row }).get(row) as Row);
        return rows.map(copyOf).sort((x, y) => x.name.localeCompare(y.name) * state.direction);
      };
      const c = { name: 'C', children: true } as any;
      const { grid, tree } = await createGrid([c], [], { sortHandler: cached });
      (tree as any).config.loadChildren = async () => [{ name: 'C1', children: [{ name: 'C1x' }] }];
      grid.sort('name', 'asc');
      await nextFrame(2);
      tree.expand('0');
      await nextFrame(2);
      tree.expand('0-0');
      await nextFrame(2);
      expect(names(grid)).toBe('C,C1,C1x');

      c.children = [{ name: 'N1', children: [{ name: 'N1x' }] }];
      grid.sort(null);
      await nextFrame(2);
      expect(names(grid)).toBe('C,N1,N1x');
      expect(keys(tree)['N1']).toBe('0-0');
    });

    it('keeps rows apart that a cached copy was paired with while a filter hid them', async () => {
      const copies = new WeakMap<Row, Row>();
      const cached: typeof sortHandler = (rows, state) => {
        const copyOf = (row: Row) => copies.get(row) ?? (copies.set(row, { ...row }).get(row) as Row);
        return rows.map(copyOf).sort((x, y) => x.name.localeCompare(y.name) * state.direction);
      };
      const filtering = new FilteringPlugin({ debounceMs: 0 });
      const rows = [{ name: 'A' }, { name: 'B' }, node('P')];
      const { grid, tree } = await createGrid(rows, [filtering], { sortHandler: cached });
      filtering.setFilter('name', { type: 'text', operator: 'notEquals', value: 'A' });
      grid.sort('name', 'asc');
      await nextFrame(2);
      filtering.clearAllFilters();
      await nextFrame(2);

      expect(names(grid)).toBe('A,B,P');
      expect(new Set(Object.values(keys(tree))).size).toBe(3);
    });

    it.each([
      ['the same rows', false],
      ['cached copies', true],
    ])('frees the keys of loaded children when a row with an id is replaced (%s)', async (_name, copied) => {
      const copies = new WeakMap<Row, Row>();
      const copyOf = (row: Row) => copies.get(row) ?? (copies.set(row, { ...row }).get(row) as Row);
      const handler: typeof sortHandler = (rows, state) =>
        rows.map(copied ? copyOf : (row) => row).sort((x, y) => x.name.localeCompare(y.name) * state.direction);
      const p = { id: 5, name: 'P', children: true } as any;
      const { grid, tree } = await createGrid([p], [], { sortHandler: handler });
      (tree as any).config.loadChildren = async () => [{ name: 'P1', children: [{ name: 'P1x' }] }];
      grid.sort('name', 'asc');
      await nextFrame(2);
      tree.expand('5');
      await nextFrame(2);
      tree.expand('5-0');
      await nextFrame(2);
      expect(names(grid)).toBe('P,P1,P1x');

      grid.rows = [{ id: 5, name: 'P', children: [{ name: 'N1', children: [{ name: 'N1x' }] }] }];
      await nextFrame(2);
      expect(names(grid)).toBe('P,N1,N1x');
      expect(copies.has(p)).toBe(copied); // the old row is still around
    });

    it('keeps the keys of children loaded into a cached copy with an id', async () => {
      const copies = new WeakMap<Row, Row>();
      const copyOf = (row: Row) => copies.get(row) ?? (copies.set(row, { ...row }).get(row) as Row);
      const cached: typeof sortHandler = (rows, state) =>
        rows.map(copyOf).sort((x, y) => x.name.localeCompare(y.name) * state.direction);
      const p = { id: 5, name: 'P', children: true } as any;
      const { grid, tree } = await createGrid([p], [], { sortHandler: cached });
      (tree as any).config.loadChildren = async () => [{ name: 'P1', children: [{ name: 'P1x' }] }];
      grid.querySelector('.header-row .cell').click();
      await nextFrame(2);
      tree.expand('5');
      await nextFrame(2);
      tree.expand('5-0');
      await nextFrame(2);
      const shown = grid.rows[0] as Row;
      shown.children = [{ name: 'N', children: [{ name: 'Nx' }] }, ...(shown.children ?? [])];
      grid.rows = [p, { name: 'Z' }];
      await nextFrame(2);

      expect(names(grid)).toBe('P,N,P1,P1x,Z');
    });

    it('keeps keys below children with ids that were loaded into a cached copy', async () => {
      const copies = new WeakMap<Row, Row>();
      const copyOf = (row: Row) => copies.get(row) ?? (copies.set(row, { ...row }).get(row) as Row);
      const cached: typeof sortHandler = (rows, state) =>
        rows.map(copyOf).sort((x, y) => x.name.localeCompare(y.name) * state.direction);
      const x = { name: 'X', children: [{ name: 'Xx' }] };
      const inner: Row = { id: 6, name: 'Q', children: [x] };
      const p = { id: 5, name: 'P', children: true } as any;
      const { grid, tree } = await createGrid([p], [new MultiSortPlugin()], { sortHandler: cached });
      (tree as any).config.loadChildren = async () => [inner];
      grid.querySelector('.header-row .cell').click();
      await nextFrame(2);
      for (const key of ['5', '6', '6-0']) {
        tree.expand(key);
        await nextFrame(2);
      }
      expect(names(grid)).toBe('P,Q,X,Xx');

      const shown = (grid.rows as Row[]).find((row) => row.name === 'Q') as Row;
      shown.children = inner.children = [{ name: 'W', children: [{ name: 'Wx' }] }, x];
      grid.rows = [p, { name: 'Z' }];
      await nextFrame(2);
      expect(names(grid)).toBe('P,Q,W,X,Xx,Z');
    });

    it('finishes a child load of a cached copy whose row gets a new key', async () => {
      const copies = new WeakMap<Row, Row>();
      const cached: typeof sortHandler = (rows, state) => {
        const copyOf = (row: Row) => copies.get(row) ?? (copies.set(row, { ...row }).get(row) as Row);
        return rows.map(copyOf).sort((x, y) => x.name.localeCompare(y.name) * state.direction);
      };
      const c = { name: 'C', children: true } as any;
      const { grid, tree } = await createGrid([c], [], { sortHandler: cached });
      let finish: (rows: Row[]) => void = () => undefined;
      const ended: unknown[] = [];
      grid.addEventListener('tree-load-end', (e: CustomEvent) => ended.push(e.detail.cancelled ?? false));
      (tree as any).config.loadChildren = () => new Promise<Row[]>((resolve) => (finish = resolve));
      grid.sort('name', 'asc');
      await nextFrame(2);
      tree.expand('0');
      await nextFrame(2);
      grid.rows = [c, { ...node('D'), id: 0 }];
      await nextFrame(2);
      finish([{ name: 'C1' }]);
      await nextFrame(2);

      expect(names(grid)).toBe('C,C1,D');
      expect(ended).toEqual([false]);
    });

    it('treats copies assigned as data like any other row', async () => {
      const { grid, tree } = await createGrid([node('B'), node('A')], [], { sortHandler });
      grid.sort('name', 'asc');
      await nextFrame(2);
      const rows = [...grid.rows] as Row[];
      rows[0].children = [{ name: 'N', children: [{ name: 'N1' }] }];
      grid.rows = rows;
      await nextFrame(2);
      tree.expandAll();
      await nextFrame(2);
      expect(names(grid)).toBe('A,N,N1,B,B1,B1x,B2');
    });

    it('keys copies of rows that were never shown before the sort', async () => {
      const { grid, tree } = await createGrid([node('B'), node('A')], [], {
        sortHandler: deepSort,
        initialSort: { field: 'name', direction: 'desc' },
      });
      tree.expand(keys(tree)['A']);
      await nextFrame(2);
      expect(names(grid)).toBe('B,A,A1,A2');
      grid.sort('name', 'asc');
      await nextFrame(2);
      expect(names(grid)).toBe('A,A1,A2,B');
    });

    it('moves cached copies along when their row gets a new key', async () => {
      const copies = new WeakMap<Row, Row>();
      const cached: typeof sortHandler = (rows, state) => {
        const copyOf = (row: Row) => copies.get(row) ?? (copies.set(row, { ...row }).get(row) as Row);
        return rows.map(copyOf).sort((x, y) => x.name.localeCompare(y.name) * state.direction);
      };
      const c = node('C');
      const { grid, tree } = await createGrid([c], [], { sortHandler: cached });
      grid.querySelector('.header-row .cell').click();
      await nextFrame(2);
      grid.rows = [c, { ...node('D'), id: 0 }];
      await nextFrame(2);

      expect(keys(tree)).toEqual({ C: '2', D: '0' });
    });

    it.each(sorts)('keeps rows apart when only some are copied by %s', async (_name, sort) => {
      const partial: typeof sortHandler = (rows, state) => {
        const copies = sortHandler(rows, state);
        return copies.map((copy) => (copy.name === 'B' ? copy : (rows.find((row) => row.name === copy.name) as Row)));
      };
      const { grid, tree } = await createGrid([node('B'), node('A')], [], { sortHandler: partial });
      tree.expand('0');
      await nextFrame(2);
      sort(grid);
      await nextFrame(2);
      expect(names(grid)).toBe('A,B,B1,B2');

      tree.toggle(keys(tree)['B']);
      await nextFrame(2);
      expect(names(grid)).toBe('A,B');
      tree.toggle(keys(tree)['B']);
      await nextFrame(2);
      expect(names(grid)).toBe('A,B,B1,B2');
      expect(new Set(Object.values(keys(tree))).size).toBe(4);
    });
  });

  it.each([false, true])('does not take parents another plugin creates for copies (sorted: %s)', async (sorted) => {
    class NestByKind extends BaseGridPlugin {
      readonly name = 'nestByKind';
      #parents = new Map<unknown, Row>();
      override processRows(rows: readonly any[]): any[] {
        const parentOf = (kind: unknown) =>
          this.#parents.get(kind) ??
          (this.#parents
            .set(kind, { name: `${kind}`, children: rows.filter((r) => r.kind === kind) })
            .get(kind) as Row);
        return [...new Set(rows.map((row) => row.kind))].map(parentOf);
      }
    }
    const rows = [
      { name: 'a', kind: 'X' },
      { name: 'b', kind: 'Y' },
      { name: 'c', kind: 'X' },
    ];
    const { grid, tree } = await createGrid(rows, [new NestByKind()], {
      sortHandler: (list: Row[]) => [...list],
      ...(sorted ? { initialSort: { field: 'name', direction: 'asc' } } : {}),
    });
    tree.expand('0');
    await nextFrame(2);
    expect(keys(tree)).toEqual({ X: '0', a: '0-0', c: '0-1', Y: '1' });

    tree.expandAll();
    await nextFrame(2);
    expect(names(grid)).toBe('X,a,c,Y,b');
  });

  it('keeps the key of a ServerSide root hidden by a local filter', async () => {
    const roots = ['A', 'B', 'C', 'D', 'E', 'F'].map(node);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const getRows = async ({ startNode, endNode }: { startNode: number; endNode: number }) => {
      if (startNode > 2) await new Promise(() => undefined);
      if (startNode > 0) await gate;
      return { rows: roots.slice(startNode, endNode), totalNodeCount: 6 };
    };
    const filtering = new FilteringPlugin({ debounceMs: 0 });
    const serverSide = new ServerSidePlugin({ pageSize: 2, filterMode: 'local', dataSource: { getRows } } as any);
    const { grid, tree } = await createGrid([], [serverSide, filtering]);
    await nextFrame(2);
    tree.expand('0');
    await nextFrame(2);
    filtering.setFilter('name', { type: 'set', operator: 'notIn', value: ['A', 'B'] });
    await nextFrame(2);
    release();
    await nextFrame(2);
    await nextFrame(2);
    expect(names(grid)).toMatch(/^C,D/);

    filtering.clearAllFilters();
    await nextFrame(2);
    expect(names(grid)).toBe('A,A1,A2,B,C,D,#,#');
  });

  it('keeps nodes expanded when all rows are replaced by new objects', async () => {
    const { grid, tree } = await createGrid([node('A'), node('B')]);
    tree.expand('1');
    await nextFrame(2);
    grid.rows = [node('A'), node('B')];
    await nextFrame(2);

    expect(names(grid)).toBe('A,B,B1,B2');
  });
});
