import { describe, expect, it } from 'vitest';
import { BaseGridPlugin } from './base-plugin';

interface DemoConfig {
  items?: () => string[];
  label?: string;
}

class DemoPlugin extends BaseGridPlugin<DemoConfig> {
  readonly name = 'demo';
  get user(): Partial<DemoConfig> {
    return this.userConfig;
  }
}

describe('BaseGridPlugin.refreshUserConfigFrom', () => {
  it('adopts the other instance’s userConfig', () => {
    const a = new DemoPlugin({ label: 'a' });
    const b = new DemoPlugin({ label: 'b', items: () => ['x'] });

    a.refreshUserConfigFrom(b);

    const cfg = a.user;
    expect(cfg.label).toBe('b');
    expect(cfg.items?.()).toEqual(['x']);
  });

  it('drops keys absent from the other instance’s userConfig', () => {
    const a = new DemoPlugin({ label: 'a', items: () => ['x'] });
    const b = new DemoPlugin({ label: 'b' });

    a.refreshUserConfigFrom(b);

    const cfg = a.user;
    expect(cfg.label).toBe('b');
    expect(cfg.items).toBeUndefined();
  });

  it('preserves config when both instances share the SAME userConfig object', () => {
    // A feature factory may store the consumer's config object by reference
    // (e.g. `new ContextMenuPlugin(config)`). When `gridConfig` is a recomputed
    // Angular `computed()` that passes the SAME config object across
    // re-resolutions, the cached and fresh plugin instances share one
    // `userConfig` reference. Refreshing must not wipe it. (#contextMenu)
    const shared: DemoConfig = { label: 'shared', items: () => ['keep'] };
    const cached = new DemoPlugin(shared);
    const fresh = new DemoPlugin(shared);

    cached.refreshUserConfigFrom(fresh);

    const cfg = cached.user;
    expect(cfg.label).toBe('shared');
    expect(cfg.items?.()).toEqual(['keep']);
  });

  it('never writes into the consumer’s config objects (#744)', () => {
    const first: DemoConfig = Object.freeze({ label: 'first' });
    const second: DemoConfig = { label: 'second' };
    const cached = new DemoPlugin(first);

    expect(() => cached.refreshUserConfigFrom(new DemoPlugin(second))).not.toThrow();

    expect(first).toEqual({ label: 'first' });
    expect(cached.user).toEqual({ label: 'second' });
  });
});

describe('BaseGridPlugin.mergeConfigsFrom', () => {
  it('merges into a fresh object without writing into the consumer’s config (#744)', () => {
    const own: DemoConfig = Object.freeze({ label: 'a' });
    const items = () => ['x'];
    const plugin = new DemoPlugin(own);

    expect(() => plugin.mergeConfigsFrom([new DemoPlugin({ items })])).not.toThrow();

    expect(own).toEqual({ label: 'a' });
    expect(plugin.user).toEqual({ label: 'a', items });
  });
});
