---
applyTo: 'libs/**/*.ts'
---

# Core Development Principles

Every change must consider these three pillars.

## Priority Hierarchy

When the constraints below conflict, resolve them in this order. A higher-priority concern wins over a lower-priority one.

| Rank  | Concern                      | Why it sits here                                                                                 |
| ----- | ---------------------------- | ------------------------------------------------------------------------------------------------ |
| **1** | Correctness                  | A wrong answer faster, smaller, or cleaner is still wrong. Never trade correctness for anything. |
| **2** | Hot-path runtime performance | Scroll, cell rendering, and virtualization paths gate the library's value proposition.           |
| **3** | Bundle size                  | As small as possible, but never by making the grid wrong or measurably slower.                   |
| **4** | Maintainability              | Default tiebreaker for everything not on a hot path or near a budget ceiling.                    |
| **5** | Developer convenience        | Last. Never justification for shortcuts that hurt 1–4.                                           |

**The hard bundle budgets are a gate, not a rank.** `tools/vite-bundle-budget.mts` fails the build whatever the reason for the growth. When a correct or faster solution does not fit, follow [Making Room in the Bundle](#making-room-in-the-bundle). Never ship the wrong or slower version to save bytes.

**Trade-off rules:**

- **Perceived vs. measured performance** — perceived wins. A user-visible artefact (blank rows during scroll, flicker, late paint, momentum that stutters or feels different per device) reads as "slow" even when a native/compositor path measures faster. Never adopt a faster-measuring approach that can expose one.
- **Performance vs. maintainability** — prefer maintainability **unless** the code is on a documented hot path (scroll, cell render, virtualization, render scheduler tick) **or** the perf gap is measurable and material in a benchmark.
- **Bundle size vs. maintainability** — if a change pushes `index.js` over the 45 kB gzipped soft warning, prefer the smaller implementation; if it would breach 51 kB gzipped, the smaller implementation is mandatory.
- **Performance vs. bundle size** — performance wins when the gain is measurable on a hot path or visible to the user. Without such evidence, the smaller implementation wins. Either way it must fit the hard budget; if it doesn't, make room or find a smaller form (lazy-load, plugin entry point, simpler algorithm).
- **Speed of delivery vs. anything above** — never. "It was faster to write" is not a valid justification.

The sections below detail the constraints feeding into each rank.

## Troubleshooting

When something fails unexpectedly, produces wrong output, or "works but looks wrong" — **check the pitfalls file first** (`grid-pitfalls.instructions.md`). It documents counterintuitive behaviors in the grid's DOM, rendering, and plugin system that are known time-wasters. Also check the relevant instruction files for the area you're working in (CSS, architecture, API) — many conventions exist because of past bugs.

## Minimal Code, Maximum Performance

Write the least code that correctly solves the problem. Avoid over-engineering, unnecessary abstractions, and speculative features.

## Do It Right, Not Easy

Avoid shortcuts and quick hacks. Prefer correct, maintainable solutions even when they take longer **to develop** — a slower implementation that produces a smaller bundle, faster runtime, and clearer code at the call site is the right trade. Do not trade runtime performance, bundle size, or correctness for development speed.

## Maintainability

- **File size limit**: Keep files under ~2000 lines of code (excluding JSDoc/comments)
- **Single responsibility**: Each module/file should have one clear purpose
- **Extract pure functions**: Move logic to `internal/` modules when it doesn't require `this` access
- **Region organization**: Use `// #region` markers for navigation in large files
- **Clear naming**: Function names should describe what they do, not how

## Bundle Size

- **Core budget**: `index.js` must stay ≤170 kB raw and ≤51 kB gzipped (build fails); a warning fires at 45 kB gzipped — treat that as the design target, not the limit
- **Plugin budget**: Each plugin ≤60 kB raw (Editing ≤65 kB, a per-path override in `libs/grid/vite.config.ts`)
- **Adapter budgets**: `grid-react/index.js` ≤50 kB, `grid-vue/index.js` ≤50 kB
- **Enforced automatically**: Vite `bundleBudget` plugin fails the build on violations (see `tools/vite-bundle-budget.mts`)
- **Tree-shakeable**: Features and plugins are separate entry points, not bundled in core
- **No dead code**: Remove unused functions, imports, and types immediately
- **Minimize abstraction overhead**: Prefer inline code over creating classes/wrappers for simple operations
- **Audit before adding**: New features must justify their byte cost

## Making Room in the Bundle

When a change does not fit the hard budget, work through these in order:

1. **Shrink the new code.** Reuse existing helpers, simplify, find a smaller form.
2. **Clean up existing code without changing what it does.** Deduplicate, simplify, remove code that is proven dead, move code that only plugins use out of core.
3. **Ask the maintainer to raise the budget.** Absolute last resort, see below.

**Existing functionality is never the price of new functionality.** Code may be removed or rewritten only when everything it does is preserved: behaviour, public API, accessibility, performance and plugin contracts. Making a built-in feature opt-in also counts as removing it, so that waits for a major version.

- "Looks unused" is not proof. Check callers, string-based and dynamic references, plugins, adapters and public exports (`fallow` and `bundle-check` skills).
- Existing tests must pass unchanged. Never delete or weaken a test to make a removal pass. If the code being cleaned up has no tests, add them first.
- If you cannot show that behaviour is preserved, leave the code alone.

**This cleanup is part of the task, not unrelated work**, even in files the task would not otherwise touch. Do only what is needed to fit, and list it in the commit or PR description with the bytes it saved. Without a space problem, unrelated cleanup still stays out of the change.

**Raising a budget** always needs the maintainer's explicit approval. Stop and ask, with:

- the measured size, the limit, and how many bytes are missing
- what was tried in steps 1 and 2, and what it saved
- suggestions for winning the bytes back later, with estimated savings and risks, or a clear statement that none were found

If the raise is approved, file the workable suggestions as a follow-up issue.

## Bundle Composition (global rule)

The build output must be as small, fast and correct as possible. These rules govern **where** code lives and **how** it is bundled:

- **No shared chunks.** Every entry (`index.js`, each plugin, each feature, each UMD file) is self-contained. Consumers never download an extra "shared" bundle.
- **Code shared by plugins only** lives in `libs/grid/src/lib/plugins/shared/`. It is inlined into each plugin bundle that imports it. Never move plugin-only code into `core/` to share it.
- **Code goes in core only** when core itself uses it, or its byte cost in `index.js` is negligible.
- **No source duplication.** Extract a shared helper instead of copying code between plugins. Duplication in _build output_ (an inlined helper) is acceptable; duplication in the _repo_ is not.
- **Plugins import core freely by relative path.** `tools/vite-core-imports.mts` routes every imported symbol: public API (value exports of `src/index.ts`) comes from `@toolbox-web/grid` (the `TbwGrid` global in UMD), internal helpers are inlined, and literal-only constants (`GridClasses`, …) stay inlined because terser folds them.
- **Module-level state exists once at runtime.** If a plugin needs a function from a core module that holds module-level state (caches, registries, `let` bindings), export that function from `public.ts` (`@internal` when it is not consumer API). Otherwise the plugin carries its own copy of the state. The build fails on violations: `[core-imports] … inlines module state`.

## Performance

- **Hot path awareness**: Scroll handlers, cell rendering, and virtualization are hot paths — optimize aggressively
- **Avoid allocations**: Reuse objects in loops (e.g., `#pooledScrollEvent`)
- **Batch DOM operations**: Use `requestAnimationFrame` via the scheduler, never direct RAF calls
- **Minimize DOM queries**: Cache element references, avoid `querySelector` in hot paths
- **Lazy initialization**: Defer work that isn't needed for first paint
- **Prefer indexed `for` loops on JS arrays in hot paths**: Use `for (let i = 0; i < arr.length; i++)` instead of `Array.forEach()`, `for...of`, `.filter().forEach()` chains on JavaScript arrays. These allocate closures or iterator objects. **Exception: NodeList/HTMLCollection** — `querySelectorAll().forEach()` is native C++ in the browser and is faster than JS-level indexed access via `collection[i]`. Do not replace NodeList `.forEach()` with indexed loops.
- **Keep `.map().join()` for string building**: V8's `.join()` is native C++ that pre-allocates the result. `+=` in a loop creates intermediate strings. Use `.map().join()` for building template strings.
- **Destructure DOM properties to cache layout reads**: `const { scrollTop, scrollHeight } = el` reads each property once. Inline access like `el.scrollTop < el.scrollHeight` may read the same getter multiple times.
- **Prefer `.slice()` over `[...arr]`**: Array spread creates an iterator; `.slice()` is a direct copy.

- **Use `Set` not `Array.includes()` for set-membership lookups** — Convert value arrays to a `Set` once for O(1) `.has()` lookups instead of O(n) `Array.includes()` per row
- **When adding a compiled fast-path, delegate the interpreted version** — Make `matchFoo` delegate to `compileFoo` (i.e. `return compileFoo(filter)(row)`) instead of maintaining parallel logic
- **Avoid literal security-sensitive tokens in source** — Static analysis scanners flag `fetch`, `eval`, `new Function`, `globalThis` regardless of context. Build blocklist regexes at runtime from encoded arrays (see `sanitize.ts`)

**When in doubt:** Smaller is better. Simpler is better. Faster is better. When two of those pull in opposite directions, fall back to the **Priority Hierarchy** at the top of this file: correctness > hot-path performance > bundle size > maintainability > developer convenience.
