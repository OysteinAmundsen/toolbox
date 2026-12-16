import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createRowSnapshot,
  detachRowSnapshot,
  hasRowChanged,
  isEscapeForOpenOverlay,
  restoreRowSnapshot,
  shouldPreventEditClose,
} from './helpers';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('row snapshots (#758)', () => {
  const fields = ['address.city', 'address.geo.lat', 'owner.name', 'missing.leaf'];
  class Owner {
    get name() {
      return 'Ada';
    }
  }
  const makeRow = () => ({
    id: 1,
    address: { city: 'Oslo', zip: '0150', geo: { lat: 59.9 } },
    owner: Object.freeze(new Owner()),
  });
  const editNested = (row: ReturnType<typeof makeRow>) => {
    row.address.city = 'Bergen';
    row.address.geo.lat = 60.4;
  };

  it('detects in-place nested changes', () => {
    const row = makeRow();
    const snapshot = createRowSnapshot(row, fields);
    expect(hasRowChanged(snapshot, row)).toBe(false);
    editNested(row);
    expect(hasRowChanged(snapshot, row)).toBe(true);
  });

  it('restores nested values into the original containers, skipping unchanged ones', () => {
    const row = makeRow();
    const { address, owner } = row;
    const snapshot = createRowSnapshot(row, fields);
    editNested(row);
    // `owner` is frozen and getter-backed: writing to it would throw.
    expect(() => restoreRowSnapshot(row, snapshot)).not.toThrow();
    expect(row.address).toBe(address);
    expect(row.address).toEqual({ city: 'Oslo', zip: '0150', geo: { lat: 59.9 } });
    expect(row.owner).toBe(owner);
  });

  it('restores a source field even when a derived getter field is listed first', () => {
    class Name {
      first = 'Ann';
      last = 'Lee';
      get full() {
        return `${this.first} ${this.last}`;
      }
    }
    const row = { id: 1, name: new Name() };
    const snapshot = createRowSnapshot(row, ['name.full', 'name.first']);
    row.name.first = 'Bob';
    expect(() => restoreRowSnapshot(row, snapshot)).not.toThrow();
    expect(row.name.first).toBe('Ann');
    expect(row.name.full).toBe('Ann Lee');
  });

  it.each([
    ['ancestor first', ['address.geo', 'address.geo.lat']],
    ['descendant first', ['address.geo.lat', 'address.geo']],
  ])('restores and detaches overlapping paths (%s)', (_, overlapping) => {
    const row = makeRow();
    const { geo } = row.address;
    const snapshot = createRowSnapshot(row, overlapping);
    row.address.geo.lat = 60.4;
    row.address.geo = { lat: 1 };

    const detached = detachRowSnapshot(snapshot);
    expect(detached.address.geo).not.toBe(geo);
    expect(detached.address.geo.lat).toBe(59.9);

    restoreRowSnapshot(row, snapshot);
    expect(row.address.geo).toBe(geo);
    expect(geo.lat).toBe(59.9);
  });

  it('materializes getter-backed values without touching the live row', () => {
    class Person {
      #home = { city: 'Oslo' };
      state = { name: 'Ann' };
      get home() {
        return this.#home;
      }
      get name() {
        return this.state.name;
      }
      set name(value: string) {
        this.state.name = value;
      }
      get full() {
        return `${this.name} Lee`;
      }
    }
    const row = { id: 1, owner: new Person() };
    const snapshot = createRowSnapshot(row, ['owner.full', 'owner.name', 'owner.home.city']);
    row.owner.name = 'Bob';
    row.owner.home.city = 'Bergen';

    const detached = detachRowSnapshot(snapshot);
    expect(detached.owner).toMatchObject({ name: 'Ann', full: 'Ann Lee', home: { city: 'Oslo' } });
    expect(row.owner.name).toBe('Bob');
    expect(row.owner.home.city).toBe('Bergen');
  });

  it('restores into the original parent, not an aliased replacement', () => {
    const ann = { name: 'Ann' };
    const bob = { name: 'Bob' };
    const shared = { person: ann };
    const row = { id: 1, left: shared, right: { shared } };
    const snapshot = createRowSnapshot(row, ['left.person.name', 'right.shared.person']);
    row.right.shared.person = bob;

    restoreRowSnapshot(row, snapshot);
    expect(shared.person).toBe(ann);
    expect(bob.name).toBe('Bob');
  });

  it('detaches paths behind a getter on the row itself', () => {
    class Row {
      id = 1;
      #address = { city: 'Oslo' };
      get address() {
        return this.#address;
      }
    }
    const row = new Row();
    const snapshot = createRowSnapshot(row, ['address.city']);
    row.address.city = 'Bergen';

    const detached = detachRowSnapshot(snapshot) as { address?: { city: string } };
    expect(detached.address?.city).toBe('Oslo');
    expect(row.address.city).toBe('Bergen');
  });

  it.each([
    ['length first', ['items.length', 'items.1', 'items.1.name']],
    ['length last', ['items.1.name', 'items.1', 'items.length']],
  ])('restores and detaches an array without re-growing it (%s)', (_, arrayFields) => {
    const row: { id: number; items: unknown[] } = { id: 1, items: ['a'] };
    const { items } = row;
    const snapshot = createRowSnapshot(row, arrayFields);
    row.items[1] = { name: 'b' };

    expect(detachRowSnapshot(snapshot).items).toEqual(['a']);
    restoreRowSnapshot(row, snapshot);
    expect(row.items).toBe(items);
    expect(items).toEqual(['a']);
  });

  it('removes a nested key that did not exist before the edit', () => {
    const row: { id: number; address: { city?: string } } = { id: 1, address: {} };
    const snapshot = createRowSnapshot(row, ['address.city']);
    row.address.city = 'Oslo';

    const detached = detachRowSnapshot(snapshot);
    expect('city' in detached.address).toBe(false);
    restoreRowSnapshot(row, snapshot);
    expect(row.address).toEqual({});
    expect('city' in row.address).toBe(false);
    expect(hasRowChanged(snapshot, row)).toBe(false);
  });

  it('restores an array truncated through its length', () => {
    const first = { name: 'a' };
    const row = { id: 1, items: [first] };
    const snapshot = createRowSnapshot(row, ['items.length', 'items.0.name']);
    row.items.length = 0;

    expect(detachRowSnapshot(snapshot).items).toEqual([{ name: 'a' }]);
    restoreRowSnapshot(row, snapshot);
    expect(row.items).toEqual([first]);
    expect(row.items[0]).toBe(first);
  });

  it('detaches the original parent after it was mutated and then replaced', () => {
    const row = { id: 1, address: { city: 'Oslo' } };
    const snapshot = createRowSnapshot(row, ['address.city']);
    row.address.city = 'Bergen';
    row.address = { city: 'Oslo' };

    const detached = detachRowSnapshot(snapshot);
    expect(detached).not.toBe(snapshot);
    expect(detached.address.city).toBe('Oslo');
  });

  it('detaches an intermediate container replaced in place', () => {
    const row = makeRow();
    const snapshot = createRowSnapshot(row, ['address.geo.lat']);
    row.address.geo = { lat: 59.9 };
    row.address.geo.lat = 60.4;

    const detached = detachRowSnapshot(snapshot);
    expect(detached).not.toBe(snapshot);
    expect(detached.address.geo.lat).toBe(59.9);
  });

  it('undoes an implicit array growth without a length column', () => {
    const row: { id: number; items: string[] } = { id: 1, items: ['a'] };
    const { items } = row;
    const snapshot = createRowSnapshot(row, ['items.1']);
    row.items[1] = 'b';

    expect(hasRowChanged(snapshot, row)).toBe(true);
    expect(detachRowSnapshot(snapshot).items).toEqual(['a']);
    restoreRowSnapshot(row, snapshot);
    expect(items).toEqual(['a']);
    expect(items).toHaveLength(1);
  });

  it.each([
    ['name first', ['left.person.name', 'right.shared.person']],
    ['person first', ['right.shared.person', 'left.person.name']],
  ])('detaches shared objects consistently (%s)', (_, sharedFields) => {
    const ann = { name: 'Ann' };
    const shared = { person: ann };
    const row = { id: 1, left: shared, right: { shared } };
    const snapshot = createRowSnapshot(row, sharedFields);
    ann.name = 'Bob';
    shared.person = { name: 'Cy' };

    const detached = detachRowSnapshot(snapshot);
    expect(detached.left.person).toEqual({ name: 'Ann' });
    expect(detached.right.shared.person).toBe(detached.left.person);
    expect(detached.left.person).not.toBe(ann);
  });

  it('detaches a shared object under distinct parents consistently', () => {
    const person = { name: 'Ann' };
    const row = { id: 1, left: { person }, right: { person } };
    const snapshot = createRowSnapshot(row, ['left.person', 'right.person.name']);
    person.name = 'Bob';

    const detached = detachRowSnapshot(snapshot);
    expect(detached.left.person).toEqual({ name: 'Ann' });
    expect(detached.left.person).toBe(detached.right.person);
  });

  it('restores uncaptured elements of an array truncated through its length', () => {
    const row = { id: 1, items: [{ name: 'a' }, { name: 'b' }] };
    const [a, b] = row.items;
    const snapshot = createRowSnapshot(row, ['items.length', 'items.0.name']);
    row.items.length = 0;

    expect(detachRowSnapshot(snapshot).items).toEqual([{ name: 'a' }, { name: 'b' }]);
    restoreRowSnapshot(row, snapshot);
    expect(row.items[0]).toBe(a);
    expect(row.items[1]).toBe(b);
  });

  it('removes an own property that shadowed an inherited value', () => {
    const address: { city: string } = Object.create({ city: 'Oslo' });
    const row = { id: 1, address };
    const snapshot = createRowSnapshot(row, ['address.city']);
    address.city = 'Bergen';

    expect(hasRowChanged(snapshot, row)).toBe(true);
    restoreRowSnapshot(row, snapshot);
    expect(Object.prototype.hasOwnProperty.call(address, 'city')).toBe(false);
    expect(address.city).toBe('Oslo');
    expect(hasRowChanged(snapshot, row)).toBe(false);
  });

  it('treats unchanged NaN values as unchanged and leaves frozen arrays alone', () => {
    const row = { id: 1, items: Object.freeze([NaN]), stats: { ratio: NaN } };
    const snapshot = createRowSnapshot(row, ['items.length', 'stats.ratio']);

    expect(hasRowChanged(snapshot, row)).toBe(false);
    expect(detachRowSnapshot(snapshot)).toBe(snapshot);
    expect(() => restoreRowSnapshot(row, snapshot)).not.toThrow();
  });

  it('restores explicit undefined elements and holes as they were', () => {
    // eslint-disable-next-line no-sparse-arrays
    const row: { id: number; items: unknown[] } = { id: 1, items: [undefined, , 'c'] };
    const { items } = row;
    const snapshot = createRowSnapshot(row, ['items.length']);
    items.length = 0;

    restoreRowSnapshot(row, snapshot);
    expect(items).toHaveLength(3);
    expect(0 in items).toBe(true);
    expect(1 in items).toBe(false);
    expect(items[2]).toBe('c');
  });

  it('does not report a change for a getter that returns a fresh object', () => {
    class Meta {
      get info() {
        return { label: 'x' };
      }
    }
    const row = { id: 1, meta: new Meta() };
    const snapshot = createRowSnapshot(row, ['meta.info.label']);

    expect(hasRowChanged(snapshot, row)).toBe(false);
    expect(() => restoreRowSnapshot(row, snapshot)).not.toThrow();
  });

  it('restores a source field when a derived getter throws mid-edit', () => {
    class Name {
      first: string | null = 'ann';
      get upper() {
        return (this.first as string).toUpperCase();
      }
    }
    const row = { id: 1, name: new Name() };
    const snapshot = createRowSnapshot(row, ['name.upper', 'name.first']);
    row.name.first = null;

    expect(hasRowChanged(snapshot, row)).toBe(true);
    expect(() => detachRowSnapshot(snapshot)).not.toThrow();
    expect(() => restoreRowSnapshot(row, snapshot)).not.toThrow();
    expect(row.name.first).toBe('ann');
  });

  it('detaches a container with a throwing own getter', () => {
    const name = {
      first: 'ann' as string | null,
      get upper() {
        return (this.first as string).toUpperCase();
      },
    };
    const row = { id: 1, name };
    const snapshot = createRowSnapshot(row, ['name.first']);
    name.first = null;

    const detached = detachRowSnapshot(snapshot) as { name: { first: string } };
    expect(detached.name.first).toBe('ann');
  });

  it('skips a field whose path throws, keeping the other captures', () => {
    const row = {
      id: 1,
      stats: {
        get ratio(): number {
          throw new Error('unreadable');
        },
      },
      address: { city: 'Oslo' },
    };
    let snapshot: typeof row | undefined;
    expect(() => (snapshot = createRowSnapshot(row, ['stats.ratio', 'address.city']))).not.toThrow();
    row.address.city = 'Bergen';
    restoreRowSnapshot(row, snapshot as typeof row);
    expect(row.address.city).toBe('Oslo');
  });

  it('survives an array index getter that throws mid-edit', () => {
    const row = { id: 1, name: { first: 'ann' as string | null }, items: [] as string[] };
    Object.defineProperty(row.items, 0, {
      get: () => (row.name.first as string).toUpperCase(),
      enumerable: true,
      configurable: true,
    });
    const snapshot = createRowSnapshot(row, ['items.length', 'name.first']);
    row.name.first = null;

    expect(hasRowChanged(snapshot, row)).toBe(true);
    expect(() => detachRowSnapshot(snapshot)).not.toThrow();
    expect(() => restoreRowSnapshot(row, snapshot)).not.toThrow();
    expect(row.name.first).toBe('ann');
  });

  it('keeps an own __proto__ key as data in a detached copy', () => {
    const address = JSON.parse('{"city":"Oslo","__proto__":{"approved":true}}') as { city: string };
    const row = { id: 1, address };
    const snapshot = createRowSnapshot(row, ['address.city']);
    address.city = 'Bergen';

    const detached = detachRowSnapshot(snapshot).address as Record<string, unknown>;
    expect(detached.city).toBe('Oslo');
    expect(detached.approved).toBeUndefined();
    expect(Object.getOwnPropertyDescriptor(detached, '__proto__')?.value).toEqual({ approved: true });
  });

  it('restores a deleted own property whose value was undefined', () => {
    const row: { id: number; address: { city?: string } } = { id: 1, address: { city: undefined } };
    const snapshot = createRowSnapshot(row, ['address.city']);
    delete row.address.city;

    expect(hasRowChanged(snapshot, row)).toBe(true);
    restoreRowSnapshot(row, snapshot);
    expect(Object.prototype.hasOwnProperty.call(row.address, 'city')).toBe(true);
    expect(row.address.city).toBeUndefined();
  });

  it('detaches array paths alongside an array length column', () => {
    const row = { id: 1, items: [{ name: 'a' }] };
    const snapshot = createRowSnapshot(row, ['items.length', 'items.0.name']);
    row.items[0].name = 'b';
    row.items.push({ name: 'c' });

    const detached = detachRowSnapshot(snapshot);
    expect(detached.items).toEqual([{ name: 'a' }]);
    expect(row.items).toEqual([{ name: 'b' }, { name: 'c' }]);
  });

  it('detaches a pre-edit copy only when a nested value changed', () => {
    const row = makeRow();
    const snapshot = createRowSnapshot(row, fields);
    expect(detachRowSnapshot(snapshot)).toBe(snapshot);

    editNested(row);
    const detached = detachRowSnapshot(snapshot);
    expect(detached.address).toEqual({ city: 'Oslo', zip: '0150', geo: { lat: 59.9 } });
    expect(detached.owner.name).toBe('Ada');
    expect(row.address).toEqual({ city: 'Bergen', zip: '0150', geo: { lat: 60.4 } });
  });
});

describe('shouldPreventEditClose (#558)', () => {
  it('returns false without a callback', () => {
    expect(shouldPreventEditClose({}, new KeyboardEvent('keydown', { key: 'Escape' }))).toBe(false);
  });

  it('consults the callback once per event and reuses the verdict', () => {
    const onBeforeEditClose = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    const event = new KeyboardEvent('keydown', { key: 'Escape' });

    expect(shouldPreventEditClose({ onBeforeEditClose }, event)).toBe(true);
    expect(shouldPreventEditClose({ onBeforeEditClose }, event)).toBe(true);
    expect(onBeforeEditClose).toHaveBeenCalledTimes(1);

    // A new event gets a fresh consultation.
    expect(shouldPreventEditClose({ onBeforeEditClose }, new KeyboardEvent('keydown', { key: 'Escape' }))).toBe(false);
    expect(onBeforeEditClose).toHaveBeenCalledTimes(2);
  });

  it('keeps separate verdicts for different callbacks (nested grids)', () => {
    const event = new KeyboardEvent('keydown', { key: 'Escape' });
    expect(shouldPreventEditClose({ onBeforeEditClose: () => false }, event)).toBe(true);
    expect(shouldPreventEditClose({ onBeforeEditClose: () => true }, event)).toBe(false);
  });
});

describe('isEscapeForOpenOverlay (#558)', () => {
  function setup(triggerAttrs: Record<string, string>, onWrapper = false) {
    const scope = document.createElement('div');
    const wrapper = document.createElement('div');
    const input = document.createElement('input');
    const panel = document.createElement('div');
    panel.id = 'panel';
    const option = document.createElement('div');
    panel.appendChild(option);
    for (const [k, v] of Object.entries(triggerAttrs)) (onWrapper ? wrapper : input).setAttribute(k, v);
    wrapper.appendChild(input);
    scope.appendChild(wrapper);
    document.body.append(scope, panel);
    return { scope, wrapper, input, option };
  }

  function escapeFrom(target: Element, scope: HTMLElement): { claimed: boolean; event: KeyboardEvent } {
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    let claimed = false;
    document.addEventListener('keydown', () => (claimed = isEscapeForOpenOverlay(event, scope)), {
      capture: true,
      once: true,
    });
    target.dispatchEvent(event);
    return { claimed, event };
  }

  it('claims Escape from an expanded control with aria-controls', () => {
    const { scope, input } = setup({ 'aria-expanded': 'true', 'aria-controls': 'panel' });
    expect(escapeFrom(input, scope).claimed).toBe(true);
  });

  it('claims Escape from inside an expanded ancestor (ARIA 1.1 combobox wrapper)', () => {
    const { scope, input } = setup({ 'aria-expanded': 'true', 'aria-controls': 'panel' }, true);
    expect(escapeFrom(input, scope).claimed).toBe(true);
  });

  it('claims Escape from inside the owned panel', () => {
    const { scope, option } = setup({ 'aria-expanded': 'true', 'aria-controls': 'panel' });
    expect(escapeFrom(option, scope).claimed).toBe(true);
  });

  it('claims Escape from an option inside an owned popup web component shadow root', () => {
    const { scope } = setup({ 'aria-expanded': 'true', 'aria-controls': 'panel' });
    const option = document
      .getElementById('panel')!
      .attachShadow({ mode: 'open' })
      .appendChild(document.createElement('div'));
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true });
    let claimed = false;
    document.addEventListener('keydown', () => (claimed = isEscapeForOpenOverlay(event, scope)), { once: true });
    option.dispatchEvent(event);
    expect(claimed).toBe(true);
  });

  it('claims Escape from an owned panel option when the grid is mounted in an open shadow root', () => {
    const root = document.body.appendChild(document.createElement('div')).attachShadow({ mode: 'open' });
    const scope = root.appendChild(document.createElement('div'));
    const trigger = scope.appendChild(document.createElement('input'));
    trigger.setAttribute('aria-expanded', 'true');
    trigger.setAttribute('aria-controls', 'shadow-panel');
    const panel = Object.assign(root.appendChild(document.createElement('div')), { id: 'shadow-panel' });
    const option = panel.appendChild(document.createElement('div'));
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true });
    let claimed = false;
    document.addEventListener(
      'keydown',
      () => {
        // Browsers retarget `event.target` to the shadow host outside the root; happy-dom does not.
        Object.defineProperty(event, 'target', { value: root.host, configurable: true });
        claimed = isEscapeForOpenOverlay(event, scope);
      },
      { once: true },
    );
    option.dispatchEvent(event);
    expect(claimed).toBe(true);
  });

  it('claims Escape from inside an owned panel rendered inline beside its trigger', () => {
    const { scope, wrapper, option } = setup({ 'aria-expanded': 'true', 'aria-controls': 'panel' });
    wrapper.appendChild(option.parentElement as HTMLElement);
    expect(escapeFrom(option, scope).claimed).toBe(true);
  });

  it('does not claim Escape when the overlay is closed or not owned', () => {
    const closed = setup({ 'aria-expanded': 'false', 'aria-controls': 'panel' });
    expect(escapeFrom(closed.input, closed.scope).claimed).toBe(false);
    document.body.innerHTML = '';
    const noControls = setup({ 'aria-expanded': 'true' });
    expect(escapeFrom(noControls.input, noControls.scope).claimed).toBe(false);
  });

  it('ignores expanded triggers outside the scope', () => {
    const { scope, input } = setup({});
    const outer = document.createElement('div');
    outer.setAttribute('aria-expanded', 'true');
    outer.setAttribute('aria-controls', 'panel');
    document.body.appendChild(outer);
    outer.appendChild(scope);
    expect(escapeFrom(input, scope).claimed).toBe(false);
  });

  it('remembers the verdict after the overlay closes', () => {
    const { scope, input } = setup({ 'aria-expanded': 'true', 'aria-controls': 'panel' });
    const { event } = escapeFrom(input, scope);
    input.setAttribute('aria-expanded', 'false');
    expect(isEscapeForOpenOverlay(event, scope)).toBe(true);
  });

  it('shares the verdict with nested scopes but not with an unrelated one (other grid)', () => {
    const { scope, wrapper, input } = setup({ 'aria-expanded': 'true', 'aria-controls': 'panel' });
    const { event } = escapeFrom(input, scope);
    const unrelated = document.createElement('div');
    document.body.appendChild(unrelated);

    expect(isEscapeForOpenOverlay(event, wrapper)).toBe(true);
    expect(isEscapeForOpenOverlay(event, unrelated)).toBe(false);
  });
});
