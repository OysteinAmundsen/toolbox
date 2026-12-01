import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  childFeatureRecordsEqual,
  clearChildFeatureDetectors,
  detectChildFeatures,
  registerChildFeatureDetector,
} from './child-feature-detector';

interface TestFeatures {
  alpha?: boolean;
  beta?: { value: number };
}

function MarkerAlpha() {
  return null;
}
MarkerAlpha.displayName = 'MarkerAlpha';

function MarkerBeta(_props: { value?: number }) {
  return null;
}
MarkerBeta.displayName = 'MarkerBeta';

describe('child-feature-detector (react)', () => {
  afterEach(() => {
    clearChildFeatureDetectors();
  });

  it('returns empty object when no detectors are registered', () => {
    const detected = detectChildFeatures<TestFeatures>(createElement(MarkerAlpha));
    expect(detected).toEqual({});
  });

  it('invokes the detector matching a child displayName and merges the result', () => {
    registerChildFeatureDetector<TestFeatures>('MarkerAlpha', () => ({ alpha: true }));
    registerChildFeatureDetector<TestFeatures>('MarkerBeta', (el) => ({
      beta: { value: (el.props as { value?: number }).value ?? 0 },
    }));

    const detected = detectChildFeatures<TestFeatures>([
      createElement(MarkerAlpha),
      createElement(MarkerBeta, { value: 7 }),
    ]);

    expect(detected).toEqual({ alpha: true, beta: { value: 7 } });
  });

  it('ignores children whose displayName has no registered detector', () => {
    registerChildFeatureDetector<TestFeatures>('MarkerAlpha', () => ({ alpha: true }));

    const detected = detectChildFeatures<TestFeatures>([createElement(MarkerAlpha), createElement(MarkerBeta)]);

    expect(detected).toEqual({ alpha: true });
  });

  it('replaces an existing detector when re-registering the same name (HMR)', () => {
    registerChildFeatureDetector<TestFeatures>('MarkerAlpha', () => ({ alpha: false }));
    registerChildFeatureDetector<TestFeatures>('MarkerAlpha', () => ({ alpha: true }));

    const detected = detectChildFeatures<TestFeatures>(createElement(MarkerAlpha));

    expect(detected).toEqual({ alpha: true });
  });

  it('skips non-element children (strings, numbers, null)', () => {
    registerChildFeatureDetector<TestFeatures>('MarkerAlpha', () => ({ alpha: true }));

    const detected = detectChildFeatures<TestFeatures>(['plain text', 42, null, undefined, createElement(MarkerAlpha)]);

    expect(detected).toEqual({ alpha: true });
  });

  it('clearChildFeatureDetectors removes all detectors', () => {
    registerChildFeatureDetector<TestFeatures>('MarkerAlpha', () => ({ alpha: true }));

    clearChildFeatureDetectors();
    const detected = detectChildFeatures<TestFeatures>(createElement(MarkerAlpha));

    expect(detected).toEqual({});
  });

  it('preserves an empty detector result across separate calls', () => {
    const first = detectChildFeatures<TestFeatures>(createElement(MarkerAlpha));
    const second = detectChildFeatures<TestFeatures>(createElement(MarkerBeta));

    expect(childFeatureRecordsEqual(first, second)).toBe(true);
  });

  it('detects changed nested feature values', () => {
    registerChildFeatureDetector<TestFeatures>('MarkerBeta', (el) => ({
      beta: { value: (el.props as { value?: number }).value ?? 0 },
    }));

    const first = detectChildFeatures<TestFeatures>(createElement(MarkerBeta, { value: 1 }));
    const second = detectChildFeatures<TestFeatures>(createElement(MarkerBeta, { value: 2 }));

    expect(childFeatureRecordsEqual(first, second)).toBe(false);
  });

  it('distinguishes callback changes in detected feature options', () => {
    const first = () => 'first';
    const second = () => 'second';

    expect(childFeatureRecordsEqual({ feature: { callbacks: [first] } }, { feature: { callbacks: [first] } })).toBe(
      true,
    );
    expect(childFeatureRecordsEqual({ feature: { callbacks: [first] } }, { feature: { callbacks: [second] } })).toBe(
      false,
    );
  });

  it('does not equate distinct opaque feature options', () => {
    expect(childFeatureRecordsEqual({ feature: new Map([['value', 1]]) }, { feature: new Map([['value', 2]]) })).toBe(
      false,
    );
    expect(childFeatureRecordsEqual({ feature: { value: undefined } }, { feature: {} })).toBe(false);
  });

  it('handles cyclic values and treats unreadable options as changed', () => {
    const first: { self?: object } = {};
    const second: { self?: object } = {};
    first.self = first;
    second.self = second;
    expect(childFeatureRecordsEqual({ feature: first }, { feature: second })).toBe(true);

    const unreadable = new Proxy(
      {},
      {
        ownKeys: () => {
          throw new Error('unreadable');
        },
      },
    );
    expect(childFeatureRecordsEqual({ feature: unreadable }, { feature: {} })).toBe(false);
  });
});
