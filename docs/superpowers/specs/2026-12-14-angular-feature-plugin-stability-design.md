# Angular Feature Plugin Stability

## Goal

Keep Angular feature plugin instances stable when unrelated `gridConfig` or core
inputs change. This lets the core grid's plugin identity check skip detach and
reattach work, preserving plugin-owned runtime state.

## Scope

Update the Angular grid directive and its focused feature-toggle tests for #816.
Do not change public APIs or plugin configuration semantics.

Vue memoizes feature plugins independently from unrelated props and tests that
plugin identity survives unrelated renders. React memoizes feature props, but
replacing `gridConfig` invalidates `mergedFeatureProps` and recreates feature
plugins; this separate regression is tracked in #1027. This design remains
scoped to the Angular fix in #816.

## Design

Memoize the Angular feature-plugin array with an Angular `computed` that reads
the feature-claim input signals through the existing `createFeaturePlugins()`
path. The existing config effect consumes that cached array while continuing to
track `gridConfig`, manual plugins, and core overrides separately.

An unrelated config/core-input change therefore re-applies the merged config
with the same feature plugin objects. A feature-claim input change invalidates
the computed and rebuilds the feature plugin array through the existing
registry and preprocessing path. Manual `plugins` continues to override feature
claims, and plugin ordering and config merging remain unchanged.

## Validation

- Reproduce #816 in the Angular directive harness by changing `gridConfig` and
  a core input while a feature is enabled; observe whether the feature plugin
  identity changes.
- Add regression coverage proving unrelated config/core-input updates preserve
  the feature plugin instance and feature state.
- Verify changing a feature claim still replaces its plugin.
- Run the repository's affected checks and `/qa branch` before publishing.

## Out of scope

- Changing core plugin lifecycle or detach behavior.
- Per-feature instance caching beyond the feature-array computed.
- Adapter code changes for React or Vue. Vue's computed cache covers unrelated
  prop changes; React's `gridConfig` invalidation is tracked separately in #1027.
- Public API or documentation changes.
