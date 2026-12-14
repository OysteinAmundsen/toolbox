# Angular Feature Plugin Stability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep Angular feature plugin instances stable across unrelated `gridConfig` and core-input updates so plugin state is not reset unnecessarily.

**Architecture:** Memoize the Angular feature-plugin array in a `computed` that depends on the existing per-feature claim signals. The config effect continues merging that stable array with manual plugins and `gridConfig.plugins`. Vue's computed cache preserves plugin identity across unrelated props. React memoizes feature props, but replacing `gridConfig` invalidates `mergedFeatureProps` and recreates feature plugins; this separate regression is tracked in #1027.

**Tech Stack:** TypeScript, Angular signals, Nx, Vitest with happy-dom, GitHub CLI.

---

## Files and responsibilities

- `libs/grid-angular/src/lib/directives/grid.directive.ts` — memoize the result of `createFeaturePlugins()` and consume it from the existing config effect.
- `libs/grid-angular/src/lib/directives/grid-feature-toggle.spec.ts` — reproduce plugin recreation on unrelated updates and protect expected feature-input changes.
- `docs/superpowers/specs/2026-12-14-angular-feature-plugin-stability-design.md` — approved design and acceptance criteria.

## Task 1: Reproduce the issue before accepting it

**Files:**

- Modify: `libs/grid-angular/src/lib/directives/grid-feature-toggle.spec.ts`

- [ ] **Step 1: Add a regression test with signal-backed inputs**

Use the existing test harness (`state.effects`, mocked Angular `effect`, and per-grid feature claims). Import `signal` from `@angular/core`, register a filtering claim that returns `filteringConfig()`, and override the directive's `gridConfig` and `sortable` inputs with getters backed by signals. After the first effect run, save the filtering plugin instance; change `gridConfig` and `sortable`, run the effect again, and assert that the grid config changed but `grid.getPluginByName('filtering')` is still the saved instance.

The essential test setup and assertions are:

```ts
const filteringConfig = signal({ debounceMs: 50 });
const gridConfig = signal({ rowHeight: 40 });
const sortable = signal(false);
registerFeatureClaim(grid, 'filtering', () => filteringConfig());

Object.defineProperty(directive, 'gridConfig', { value: () => gridConfig() });
Object.defineProperty(directive, 'sortable', { value: () => sortable() });
directive.ngOnInit();
state.effects[0]();
await vi.waitFor(() => expect(grid.getPluginByName('filtering')).toBeDefined());
const initialPlugin = grid.getPluginByName('filtering');
initialPlugin?.setFilter('name', { type: 'text', operator: 'contains', value: 'Alice' }, { silent: true });
expect(initialPlugin?.getFilter('name')).toBeDefined();

gridConfig.set({ rowHeight: 48 });
sortable.set(true);
state.effects[0]();
await vi.waitFor(() => expect(grid.gridConfig?.rowHeight).toBe(48));
expect(grid.getPluginByName('filtering')?.getFilter('name')).toMatchObject({ value: 'Alice' });
expect(grid.getPluginByName('filtering')).toBe(initialPlugin);

filteringConfig.set({ debounceMs: 100 });
state.effects[0]();
await vi.waitFor(() => expect(grid.getPluginByName('filtering')).not.toBe(initialPlugin));
```

- [ ] **Step 2: Run the focused adapter test target and confirm reproduction**

Run: `bun nx test grid-angular`

Expected before the fix: the new test fails because the filtering plugin instance changes after unrelated config/core-input updates. If it does not fail for that reason, stop and re-evaluate the issue rather than assigning or implementing it.

## Task 2: Accept the issue and create the topic branch

**Files:** No source files.

- [ ] **Step 1: Complete the issue validation gate**

Record the observed plugin identities and config values. Confirm the current effect calls `createFeaturePlugins()` after reading `gridConfig`, `plugins`, and core overrides; confirm the core compares plugin identities; verify Vue's computed cache and React's separate `gridConfig` invalidation tracked in #1027.

- [ ] **Step 2: Assign #816 and verify the assignment**

Run:

```powershell
gh issue edit 816 --add-assignee "$(gh api user --jq .login)"
gh issue view 816 --json assignees
```

Expected: `OysteinAmundsen` appears in the assignee list. Do not branch if assignment fails or cannot be verified.

- [ ] **Step 3: Create the issue branch from current origin/main**

The `main` branch is checked out in another worktree, so leave it untouched. Run:

```powershell
git fetch origin main
git switch -c fix/816-changing-gridconfig-or-a-core-input origin/main
```

If Git cannot switch cleanly, stop rather than stashing or discarding work. If this branch's base differs from the code used for the reproduction, rerun the reproduction and architecture checks on the new base before implementation.

## Task 3: Memoize Angular feature plugins

**Files:**

- Modify: `libs/grid-angular/src/lib/directives/grid.directive.ts`
- Test: `libs/grid-angular/src/lib/directives/grid-feature-toggle.spec.ts`

- [ ] **Step 1: Add the computed feature-plugin cache**

Import `computed` from `@angular/core` and add a `Grid` field:

```ts
private readonly featurePlugins = computed(() => this.createFeaturePlugins());
```

In the existing config effect, replace the direct `this.createFeaturePlugins()` call with `this.featurePlugins()`. Keep the manual-plugin guard, merged plugin order, and config preprocessor path unchanged.

- [ ] **Step 2: Cover feature input changes**

Use signal-backed feature claims in the existing toggle tests, matching the production directive getters that read Angular `input()` signals. Extend the regression test to change the filtering config signal and verify that the filtering plugin is recreated with the new config. Keep the unrelated-input assertion proving the plugin instance and active filter are stable when only `gridConfig` and a core input change.

- [ ] **Step 3: Run the focused adapter test target**

Run: `bun nx test grid-angular`

Expected: the Angular grid feature-toggle tests pass, including stable identity for unrelated changes and replacement when the feature config itself changes.

## Task 4: Validate, document, and review the change

**Files:** Any paths reported by checks or direct documentation requirements.

- [ ] **Step 1: Run `bun run check`**

Expected: all selected local code, docs, and formatting gates pass. Keep Nx caching enabled; do not substitute a full affected CI run.

- [ ] **Step 2: Check user-facing documentation**

Use the repository docs-update checklist. No public API or configuration syntax changes are planned; update user documentation only if the existing adapter documentation promises or needs to explain this state-preserving behavior.

- [ ] **Step 3: Complete the retrospective**

Apply the retrospective workflow. Record a repository invariant only if the work establishes a new durable lifecycle or state-ownership fact; otherwise state that no new knowledge or reusable procedure emerged.

## Task 5: Run branch QA and publish the issue PR

**Files:** Only the implementation, tests, and directly related design/plan documents.

- [ ] **Step 1: Run `/qa branch` against `origin/main` in fix mode**

If QA changes files, rerun `bun run check`. Do not continue to commit or PR with a failing applicable gate.

- [ ] **Step 2: Stage only task files and commit once**

Verify no unrelated files are staged. Create the issue commit with subject `fix(grid-angular): preserve feature plugins on unrelated updates (#816)` and include the required Copilot co-author trailer.

- [ ] **Step 3: Push the new branch and open a ready-for-review PR**

Push only the topic branch and create a PR against `main` with `Closes #816`, concrete validation results, and out-of-scope notes. Do not merge or alter the PR's draft state.

- [ ] **Step 4: Complete the Copilot review loop**

Request and wait for Copilot review, fetch all unresolved threads, fix valid findings, reply to and resolve every thread, and repeat until no unresolved inline threads remain. After code changes, pass `bun run check`, amend only the tip commit, and push with the branch-specific `--force-with-lease` specified by `/next`.
