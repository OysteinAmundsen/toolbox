import { describe, expect, it } from 'vitest';
import {
  bindSlotOwners,
  updateFeatureCallbackSlots,
  wrapFeatureCallback,
  type FeatureCallbackSlot,
} from './feature-callback-slots';

describe('feature callback slots (#824)', () => {
  it('runs copied getters against the consumer object', () => {
    const modes = new WeakMap<object, string>();
    const selection = {
      get mode() {
        return modes.get(this);
      },
      isSelectable: () => true,
    };
    modes.set(selection, 'row');
    const wrapped = wrapFeatureCallback({ selection }, ['selection', 'isSelectable'], []);
    expect((wrapped as { selection: typeof selection }).selection.mode).toBe('row');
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
    const features = { serverSide: { dataSource: first } };
    const slots: FeatureCallbackSlot[] = [];
    let wrapped: unknown = features;
    for (const method of ['getRows', 'getChildRows'])
      wrapped = wrapFeatureCallback(wrapped, ['serverSide', 'dataSource', method], slots);
    bindSlotOwners(slots, wrapped, features);
    const source = (wrapped as typeof features).serverSide.dataSource;
    expect(source).not.toBe(first);
    source.getRows();
    source.getChildRows();
    expect(first.calls).toBe(2);

    const second = { ...first, calls: 0 };
    expect(updateFeatureCallbackSlots(slots, { serverSide: { dataSource: second } })).toBe(false);
    source.getRows();
    source.getChildRows();
    expect(second.calls).toBe(2);
    expect(first.calls).toBe(2);
  });
});
