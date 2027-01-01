import { describe, expect, it, vi } from 'vitest';
import {
  bindSlotOwners,
  collectFeatureCallbacks,
  updateFeatureCallbackSlots,
  wrapFeatureCallback,
  type FeatureCallbackSlot,
} from './feature-callback-slots';

function wrap(feature: string, value: unknown) {
  const paths: string[][] = [];
  const callbacks: Array<[string[], number | string]> = [];
  collectFeatureCallbacks(value, paths, callbacks);
  const slots: FeatureCallbackSlot[] = [];
  let config = value;
  for (const path of paths) config = wrapFeatureCallback(config, feature, path, slots);
  bindSlotOwners(slots, config, value);
  return { config, slots, callbacks };
}

describe('feature callback slots (#824)', () => {
  it('keeps callback identity out of the key for plain configuration objects', () => {
    const first = wrap('custom', { groupOn: () => 'a', nested: [{ render: () => 'b' }] });
    const second = wrap('custom', { groupOn: () => 'c', nested: [{ render: () => 'd' }] });
    expect(first.callbacks).toEqual(second.callbacks);
  });

  it('keeps identity tokens for callbacks inside class instances and leaves them unwrapped', () => {
    class Source {
      getRows = () => [];
    }
    const source = new Source();
    const { config, slots, callbacks } = wrap('custom', { dataSource: source });
    expect(slots).toHaveLength(0);
    expect((config as { dataSource: Source }).dataSource).toBe(source);
    expect(typeof callbacks[0][1]).toBe('number');
  });

  it('keeps the callback arity on the wrapper and in the key', () => {
    const imperative = (_container: HTMLElement, _params: unknown) => undefined;
    const { config, callbacks } = wrap('custom', { filterPanelRenderer: imperative });
    expect((config as { filterPanelRenderer: typeof imperative }).filterPanelRenderer.length).toBe(2);
    expect(callbacks).not.toEqual(wrap('custom', { filterPanelRenderer: (_params: unknown) => undefined }).callbacks);
  });

  it('does not copy or wrap React element and memo objects', () => {
    const memo = { $$typeof: Symbol.for('react.memo'), type: () => null };
    const { config, slots } = wrap('custom', { panel: memo });
    expect(slots).toHaveLength(0);
    expect((config as { panel: typeof memo }).panel).toBe(memo);
  });

  it('runs copied getters against the consumer object', () => {
    const modes = new WeakMap<object, string>();
    const selection = {
      get mode() {
        return modes.get(this);
      },
      isSelectable: () => true,
    };
    modes.set(selection, 'row');
    const { config } = wrap('custom', { selection });
    expect((config as { selection: typeof selection }).selection.mode).toBe('row');
  });

  it('keeps getters on the copied receiver live', () => {
    let token = 'first';
    const dataSource = {
      get token() {
        return token;
      },
      getRows(this: { token: string }) {
        return this.token;
      },
    };
    const { config } = wrap('custom', { dataSource });
    token = 'refreshed';
    expect((config as { dataSource: typeof dataSource }).dataSource.getRows()).toBe('refreshed');
  });

  it('calls method-style callbacks with the consumer object as receiver, not the copy', () => {
    const first = {
      calls: 0,
      getRows(this: { calls: number }) {
        this.calls++;
      },
      getChildRows(this: { calls: number }) {
        this.calls++;
      },
    };
    const { config, slots } = wrap('custom', { dataSource: first });
    const wrapped = (config as { dataSource: typeof first }).dataSource;
    expect(wrapped).not.toBe(first);
    wrapped.getRows();
    wrapped.getChildRows();
    expect(first.calls).toBe(2);

    const second = { ...first, calls: 0 };
    updateFeatureCallbackSlots(slots, { custom: { dataSource: second } });
    wrapped.getRows();
    wrapped.getChildRows();
    expect(second.calls).toBe(2);
    expect(first.calls).toBe(2);
  });

  it('forwards the receiver of method-style callbacks to the latest callback', () => {
    const dataSource = {
      prefix: 'first',
      getRows(this: { prefix: string }) {
        return this.prefix;
      },
    };
    const { config, slots } = wrap('custom', { dataSource });
    const wrapped = (config as { dataSource: typeof dataSource }).dataSource;
    expect(wrapped.getRows()).toBe('first');

    const next = {
      dataSource: {
        prefix: 'first',
        getRows(this: { prefix: string }) {
          return `${this.prefix}!`;
        },
      },
    };
    expect(updateFeatureCallbackSlots(slots, { custom: next })).toBe('rows');
    expect(wrapped.getRows()).toBe('first!');
  });

  it('reports no work when callback identities are unchanged', () => {
    const groupOn = vi.fn();
    const { slots } = wrap('custom', { groupOn });
    expect(updateFeatureCallbackSlots(slots, { custom: { groupOn } })).toBe('none');
  });
});
