import { describe, expect, it, vi } from 'vitest';
import { TreeKeys, type KeyScope } from './tree-keys';
import type { TreeRow } from './types';

function scopeOf(source: TreeRow[], roots: TreeRow[], extra: Partial<KeyScope> = {}): KeyScope {
  return {
    roots,
    source,
    config: {},
    handlerSorted: true,
    expanded: new Set(),
    loads: new Map(),
    substitute: () => undefined,
    ...extra,
  };
}

/** Key `roots` as one rebuild does; `source` holds all assigned rows. */
function rebuild(keys: TreeKeys, source: TreeRow[], roots = source, extra: Partial<KeyScope> = {}): string[] {
  keys.begin(scopeOf(source, roots, extra));
  const nodes = roots.map((row) => ({ row }));
  keys.assignNodes(nodes, null, null);
  keys.end();
  return roots.map((row) => keys.of(row));
}

/** Key the children shown for `parent`, a copy of the root `data`. */
function rebuildChildren(keys: TreeKeys, data: TreeRow, parent: TreeRow, children: TreeRow[]) {
  keys.begin(scopeOf([data], [parent]));
  const nodes = children.map((row) => ({ row }));
  keys.assignNodes(nodes, keys.of(parent), parent);
  keys.end();
  return (row: TreeRow) => keys.of(row);
}

describe('TreeKeys: copies made by a sortHandler', () => {
  it('matches a shallow copy by its children array when the handler changed its values', () => {
    const [a, b] = [
      { name: 'a', children: [{ name: 'a1' }] },
      { name: 'b', children: [{ name: 'b1' }] },
    ];
    expect(
      rebuild(
        new TreeKeys(),
        [a, b],
        [
          { ...b, name: 'B' },
          { ...a, name: 'A' },
        ],
      ),
    ).toEqual(['1', '0']);
  });

  it('matches a deep copy by its content, using each original once', () => {
    const [a, b, twin] = [{ name: 'a' }, { name: 'b', children: [{ name: 'x' }] }, { name: 'b', children: [] }];
    const copies = [{ ...b }, structuredClone(b), structuredClone(a)];
    expect(rebuild(new TreeKeys(), [a, b, twin], copies)).toEqual(['1', '2', '0']);
  });

  it('tells deep copies with equal values apart by what is below them', () => {
    const folder = (child: string): TreeRow => {
      const row: TreeRow = { name: 'folder', children: [{ name: child }] };
      row['self'] = row; // cycles must not break the comparison
      return row;
    };
    const rows = [folder('a'), folder('b')];
    expect(rebuild(new TreeKeys(), rows, structuredClone(rows).reverse())).toEqual(['1', '0']);
  });

  it('pairs deep copies with equal values in order when their children changed too', () => {
    const rows = [{ name: 'x' }, { name: 'folder', children: [{ name: 'a' }] }, { name: 'folder', children: [] }];
    const changed = { name: 'folder', children: [{ name: 'new' }] };
    expect(rebuild(new TreeKeys(), rows, [changed, { name: 'y' }, structuredClone(rows[2])])).toEqual(['1', '0', '2']);
  });

  it('tells shallow copies apart when their rows use the same children array', () => {
    const children = [{ name: 'x' }];
    const [a, b] = [
      { name: 'a', children },
      { name: 'b', children },
    ];
    expect(rebuild(new TreeKeys(), [a, b], [{ ...b }, { ...a }])).toEqual(['1', '0']);
  });

  it('handles very wide lists', () => {
    const keys = new TreeKeys();
    const rows = Array.from({ length: 200_000 }, (_, id): TreeRow => ({ id }));
    keys.begin(scopeOf(rows, rows));
    expect(() => {
      keys.assignSorted(
        rows,
        rows.map((row) => ({ ...row })),
        null,
      );
    }).not.toThrow();
    keys.end();
  });

  it.each([
    ['few', {}],
    ['many alike', { x: 1, y: 2, z: 3 }],
  ])('matches copies built with their fields in another order (%s)', (_name, alike) => {
    const person = (first: string, last: string): TreeRow => ({ ...alike, first, last, children: [{ name: 'c' }] });
    const rows = [person('A', 'B'), person('B', 'A')];
    const copies = rows.map(({ first, last, ...rest }) => ({ last, ...structuredClone(rest), first }));
    expect(rebuild(new TreeKeys(), rows, copies)).toEqual(['0', '1']);
    expect(rebuild(new TreeKeys(), rows, copies.reverse())).toEqual(['1', '0']);
  });

  it.each<[string, (name: string) => unknown]>([
    ['a Set', (name) => new Set([name])],
    ['a Map', (name) => new Map([['key', name]])],
    ['a Date', (name) => new Date(name.charCodeAt(0))],
    ['nested objects', (name) => ({ deep: [{ name }] })],
    ['a RegExp', (name) => new RegExp(name)],
    ['the flags of a RegExp', (name) => new RegExp('x', name === 'a' ? 'g' : 'i')],
  ])('tells deep copies apart by %s below them', (_name, valueOf) => {
    const folder = (name: string): TreeRow => ({ name: 'folder', children: [{ tags: valueOf(name) }] });
    const rows = [folder('a'), folder('b')];
    expect(rebuild(new TreeKeys(), rows, structuredClone(rows).reverse())).toEqual(['1', '0']);
  });

  it('tells deep copies apart by the kind of collection below them', () => {
    const folder = (tags: unknown): TreeRow => ({ name: 'folder', children: [{ tags }] });
    const kinds = [new Set(['a']), ['a'], { item: 'a' }, new Set(), [], {}, new Map()];
    const rows = kinds.map(folder);
    expect(rebuild(new TreeKeys(), rows, structuredClone(rows).reverse())).toEqual(['6', '5', '4', '3', '2', '1', '0']);
  });

  it('tells copies apart by objects that keep their value to themselves', () => {
    const folder = (name: string): TreeRow => ({
      name: 'folder',
      children: [{ url: new URL(`https://${name}.test`) }],
    });
    const rows = [folder('a'), folder('b')];
    const copies = [folder('b'), folder('a')];
    expect(rebuild(new TreeKeys(), rows, copies)).toEqual(['1', '0']);
  });

  it('compares objects that have no string form', () => {
    const folder = (): TreeRow => ({ name: 'folder', children: [{ empty: Object.create(null) }] });
    expect(rebuild(new TreeKeys(), [folder(), folder()], [folder(), folder()])).toEqual(['0', '1']);
  });

  it('stops comparing after a limited number of values', () => {
    let reads = 0;
    const folder = (count: number): TreeRow => ({
      name: 'folder',
      children: Array.from({ length: count }, () => ({
        get name() {
          reads += 1;
          return 'x';
        },
      })),
    });
    rebuild(new TreeKeys(), [folder(5000), folder(5000)], [folder(5000), folder(5000)]);
    expect(reads).toBeLessThan(4 * 500);
  });

  it('stops comparing after a limited number of references to the same object', () => {
    let reads = 0;
    const shared = {};
    const folder = (): TreeRow => {
      const list = Array.from({ length: 5000 }, () => shared);
      const counted = new Proxy(list, {
        get(target, field, receiver) {
          if (typeof field === 'string' && field !== 'length') reads += 1;
          return Reflect.get(target, field, receiver);
        },
      });
      return { name: 'folder', children: [{ list: counted }] };
    };
    rebuild(new TreeKeys(), [folder(), folder()], [folder(), folder()]);
    expect(reads).toBeGreaterThan(0);
    expect(reads).toBeLessThan(5 * 500);
  });

  it('does not compare whole trees when rows link to their parent', () => {
    let reads = 0;
    const siblings = (count: number): TreeRow[] => {
      const parent: TreeRow = { name: 'root', children: [] };
      const rows = Array.from({ length: count }, (_, i): TreeRow => {
        const row: TreeRow = { name: 'folder', parent, children: [{ name: `c${i}` }] };
        Object.defineProperty(row, 'probe', { enumerable: true, get: () => ((reads += 1), 'x') });
        return row;
      });
      parent['children'] = rows;
      return rows;
    };
    const readsFor = (count: number): number => {
      const rows = siblings(count);
      const copies = siblings(count).reverse();
      reads = 0;
      expect(rebuild(new TreeKeys(), rows, copies)[0]).toBe(String(count - 1));
      return reads / count;
    };
    expect(readsFor(400)).toBeLessThan(readsFor(50) + 1);
  });

  it('keys rows the handler did not copy by their source index', () => {
    const [a, b] = [{ name: 'a' }, { name: 'b' }];
    expect(rebuild(new TreeKeys(), [a, b], [{ ...b }, a])).toEqual(['1', '0']);
  });

  it('gives unrecognisable copies the remaining keys in order', () => {
    const parent = (name: string): TreeRow => ({ name, children: [{ name: `${name}1` }] });
    const rows = [parent('a'), parent('b')];
    expect(rebuild(new TreeKeys(), rows, [parent('B!'), parent('a')])).toEqual(['1', '0']);
  });

  it('gives childless copies the remaining keys in order, whatever they contain', () => {
    const rows = [{ name: 'a' }, { name: 'b', children: [{ name: 'b1' }] }, { name: 'c' }];
    expect(rebuild(new TreeKeys(), rows, structuredClone(rows).reverse())).toEqual(['0', '1', '2']);
  });

  it('does not give a new copy the key of a copy the handler returned again', () => {
    const keys = new TreeKeys();
    const rows = [{ name: 'a' }, { name: 'a' }];
    const kept = { name: 'a' };
    rebuild(keys, rows, [kept, { name: 'a' }]);
    expect(rebuild(keys, rows, [{ name: 'a' }, kept])).toEqual(['1', '0']);
  });

  it('matches against a copy that was assigned as data, not against its former original', () => {
    const keys = new TreeKeys();
    const old = { name: 'a', children: [{ name: 'a1' }, { name: 'a2' }] };
    const data: TreeRow = structuredClone(old);
    rebuild(keys, [old], [data]);
    data.children = [
      { name: 'n1', children: [{ name: 'x' }] },
      { name: 'n2', children: [{ name: 'y' }] },
    ];
    const copy = structuredClone(data);
    rebuild(keys, [data], [copy]);

    const childrenOf = (row: TreeRow) => row['children'] as TreeRow[];
    const reversed = [...childrenOf(copy)].reverse();
    const key = rebuildChildren(keys, data, copy, reversed);
    expect(reversed.map(key)).toEqual([...childrenOf(data)].reverse().map(key));
  });
});

describe('TreeKeys: copies the handler returns again', () => {
  it('keeps copies apart that got the same key while the other one was hidden', () => {
    const keys = new TreeKeys();
    const [a, b] = [{ name: 'a' }, { name: 'b' }];
    const [copyOfA, copyOfB] = [{ ...a }, { ...b }];
    expect(rebuild(keys, [a, b], [copyOfA])).toEqual(['0']);
    expect(rebuild(keys, [a, b], [copyOfB])).toEqual(['0']);
    expect(rebuild(keys, [a, b], [copyOfA, copyOfB])).toEqual(['0', '1']);
  });

  it('gives a copy a key of its own when the handler returns more rows than it got', () => {
    const keys = new TreeKeys();
    const [a, b] = [{ name: 'a' }, { name: 'b' }];
    const [copyOfA, copyOfB] = [{ ...a }, { ...b }];
    rebuild(keys, [a, b], [copyOfA]);
    rebuild(keys, [a, b], [copyOfB]);
    expect(new Set(rebuild(keys, [a], [copyOfA, copyOfB])).size).toBe(2);
  });

  it('gives a copy another key when an id took the one it shares with a removed row', () => {
    const keys = new TreeKeys();
    const [a, b] = [{ name: 'a' }, { name: 'b' }];
    const copyOfB = { ...b };
    // Childless rows pair up in order, so the only displayed copy gets the key of `a`.
    expect(rebuild(keys, [a, b], [copyOfB])).toEqual(['0']);

    const rows: TreeRow[] = [b, { name: 'c', id: 0 }];
    keys.begin(scopeOf(rows, rows));
    keys.assignNodes(
      rows.map((row) => ({ row })),
      null,
      null,
    );
    keys.assignSorted(rows, [copyOfB, { ...rows[1] }], null);
    keys.end();
    expect(keys.of(copyOfB)).toBe(keys.of(b));
    expect(keys.of(b)).not.toBe('0');
  });
});

describe('TreeKeys: one traversal', () => {
  it('does not take a new parent for a copy of a row nested below it', () => {
    const keys = new TreeKeys();
    const rows = [{ name: 'a' }, { name: 'b' }];
    expect(rebuild(keys, rows)).toEqual(['0', '1']);
    expect(rebuild(keys, rows, [{ name: 'p', children: rows }])).toEqual(['2']);
  });

  it('frees the path key of a row that got an id', () => {
    const keys = new TreeKeys();
    const row: TreeRow = { name: 'a' };
    expect(rebuild(keys, [row])).toEqual(['0']);
    row.id = 7;
    expect(rebuild(keys, [{ name: 'new' }, row])[0]).toBe('0');
  });

  it('reserves the key of a row that lost its id', () => {
    const keys = new TreeKeys();
    const [a, b]: TreeRow[] = [
      { name: 'a', id: 0 },
      { name: 'b', id: 1 },
    ];
    [a, b].forEach((row, i) => keys.resolve(row, i, null));
    delete a.id;
    expect(rebuild(keys, [{ name: 'd' }, a, b])).toEqual(['3', '0', '1']);
  });

  it('reserves the key of a row further down that lost its id', () => {
    const keys = new TreeKeys();
    const a: TreeRow = { name: 'a', id: 0 };
    const p: TreeRow = { name: 'p', id: 'p', children: [a] };
    keys.resolve(p, 0, null);
    keys.resolve(a, 0, 'p');
    delete a.id;
    expect(rebuild(keys, [{ name: 'd' }, p])).toEqual(['2', 'p']);
    rebuildChildren(keys, p, p, [a]);
    expect(keys.of(a)).toBe('0');
  });

  it('visits nested loaded rows once', () => {
    const keys = new TreeKeys();
    let reads = 0;
    let deepest: TreeRow | undefined;
    const rows: TreeRow[] = [];
    for (let id = 199; id >= 0; id--) {
      const children = deepest ? [deepest] : [{ name: 'leaf' }];
      deepest = Object.defineProperty({ id } as TreeRow, 'children', {
        enumerable: true,
        get: () => ((reads += 1), children),
      });
      rows.unshift(deepest);
    }
    const [root] = rows;
    rows.forEach((row) => {
      keys.resolve(row, 0, null);
      keys.loaded(row);
    });
    rows.forEach((row) => {
      keys.begin(scopeOf([root], [root]));
      keys.assignNodes(
        (row['children'] as TreeRow[]).map((child) => ({ row: child })),
        String(row.id),
        row,
      );
      keys.end();
    });
    reads = 0;
    rebuild(keys, [root, { name: 'new' }], [{ name: 'other' }, root]);
    expect(reads).toBeLessThan(10 * rows.length);
  });

  it('gives a row that lost its id another key when that is the path key of a sibling', () => {
    const keys = new TreeKeys();
    const [c, a]: TreeRow[] = [{ name: 'c' }, { name: 'a', id: 0 }];
    expect(rebuild(keys, [c])).toEqual(['0']);
    keys.resolve(a, 0, null);
    delete a.id;
    expect(rebuild(keys, [c, a])).toEqual(['0', '1']);
  });

  it('gives a row that lost its id another key when a sibling has that id now', () => {
    const keys = new TreeKeys();
    const a: TreeRow = { name: 'a', id: 0 };
    keys.resolve(a, 0, null);
    delete a.id;
    const [key] = rebuild(keys, [a, { name: 'b', id: 0 }]);
    expect(key).not.toBe('0');
  });

  it.each([
    ['childless rows', undefined],
    ['parents', [{ name: 'x' }]],
  ])('does not take a new parent that looks like the row below it for its copy (%s)', (_name, children) => {
    const keys = new TreeKeys();
    const [a, b]: TreeRow[] = ['a', 'b'].map((name) => ({ name, ...(children && { children: [...children] }) }));
    expect(rebuild(keys, [a, b])).toEqual(['0', '1']);
    expect(rebuild(keys, [a, b], [{ name: 'a', children: [a] }, b])).toEqual(['2', '1']);
    expect(keys.of(a)).toBe('0');
  });

  it('survives very deep trees', () => {
    const keys = new TreeKeys();
    let root: TreeRow = { name: 'leaf' };
    for (let i = 0; i < 50_000; i++) root = { name: 'n', children: [root] };
    rebuild(keys, [root]);
    expect(rebuild(keys, [{ name: 'new' }, root])).toEqual(['2', '0']);
  });

  it('survives rows that contain themselves', () => {
    const keys = new TreeKeys();
    const loop: TreeRow = { name: 'loop' };
    loop['children'] = [loop];
    rebuild(keys, [loop]);
    expect(rebuild(keys, [{ name: 'new' }, loop])).toEqual(['2', '0']);
  });

  it('keeps keys of children that only a sort copy has when old keys are dropped', () => {
    const keys = new TreeKeys();
    const [row, child] = [{ name: 'c' }, { name: 'c1' }];
    const copy: TreeRow = { ...row, children: [child] };
    rebuild(keys, [row], [copy]);
    keys.loaded(copy);
    rebuildChildren(keys, row, copy, [child]);
    expect(keys.of(child)).toBe('0-0');

    // Enough new rows to drop the keys of rows that are gone.
    const rows = [row, ...Array.from({ length: 1100 }, (_, i) => ({ name: `n${i}` }))];
    const copies = [copy, ...rows.slice(1)];
    keys.begin(scopeOf(rows, rows));
    keys.assignNodes(
      rows.map((r) => ({ row: r })),
      null,
      null,
    );
    keys.assignSorted(rows, copies, null);
    keys.end();
    rebuildChildren(keys, row, copy, [{ name: 'new' }, child]);
    expect(keys.of(child)).toBe('0-0');
  });

  describe('children loaded into a sort copy', () => {
    function loadIntoCopy(row: TreeRow) {
      const keys = new TreeKeys();
      const earlier = { ...row };
      rebuild(keys, [row], [earlier]);
      const child = { name: 'c1' };
      const copy: TreeRow = { ...row, children: [child] };
      rebuild(keys, [row], [copy]);
      keys.loaded(copy);
      expect(rebuildChildren(keys, row, copy, [child])(child)).toBe('0-0');
      return { keys, earlier };
    }

    it('free their keys when another copy of the row becomes the data', () => {
      const { keys, earlier } = loadIntoCopy({ name: 'c' });
      expect(rebuild(keys, [earlier])).toEqual(['0']);
      const reloaded = { name: 'c1' };
      expect(rebuildChildren(keys, earlier, earlier, [reloaded])(reloaded)).toBe('0-0');
    });

    it('keep their keys when a move replaces the row by a copy', () => {
      const row = { name: 'c' };
      const { keys } = loadIntoCopy(row);
      const replacement = { ...row };
      keys.copy(row, replacement);
      const added = { name: 'new' };
      expect(rebuildChildren(keys, replacement, replacement, [added])(added)).toBe('0-1');
    });
  });

  it('asks for replaced rows once', () => {
    const substitute = vi.fn(() => undefined);
    const rows = [{ name: 'a', children: [{ name: 'a1' }] }, { name: 'b' }];
    const keys = new TreeKeys();
    keys.begin(scopeOf(rows, rows, { substitute }));
    keys.assignNodes(
      rows.map((row) => ({ row })),
      null,
      null,
    );
    keys.assignSlots([null, { name: 'x' }], '0', rows[0]);
    keys.assignSlots([null, { name: 'y' }], '1', rows[1]);
    keys.end();
    expect(substitute).toHaveBeenCalledTimes(1);
  });
});

describe('TreeKeys: ServerSide placeholders', () => {
  it('does not take a placeholder for a copy of a hidden row', () => {
    const keys = new TreeKeys();
    const [hidden, shown] = [{ name: 'a' }, { name: 'b' }];
    rebuild(keys, [hidden, shown]);
    expect(rebuild(keys, [hidden, shown], [shown, { __loading: true }])).toEqual(['1', '2']);
  });

  it('leaves the expansion of an id with its row when a placeholder had that key', () => {
    const keys = new TreeKeys();
    const placeholder = { __loading: true };
    rebuild(keys, [], [placeholder]);
    const expanded = new Set(['0']);
    rebuild(keys, [], [placeholder, { id: 0 }], { expanded });
    expect([...expanded]).toEqual(['0']);
  });
});
