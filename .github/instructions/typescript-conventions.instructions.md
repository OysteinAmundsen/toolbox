---
applyTo: 'libs/**/*.ts'
---

# TypeScript Conventions

## Rule Priority

Apply rules in this order when they conflict. Higher-priority rules override lower-priority ones.

| Priority | Rule                                                 | Section                                 |
| -------- | ---------------------------------------------------- | --------------------------------------- |
| 1        | No `as unknown as` casts (type-safety integrity)     | "No `as unknown as` Casts"              |
| 2        | No `enum` — use `const` objects (bundle size)        | "No `enum` — Use `const` Objects"       |
| 3        | Naming & visibility prefixes (API surface clarity)   | "Naming & Visibility"                   |
| 4        | Region markers in files >200 lines (code navigation) | "Code Organization with Region Markers" |
| 5        | `@since` tags reflect the next release version       | "`@since` Tag Versioning"               |

## `@since` Tag Versioning

Whenever you add a new public type, interface, method, property, exported constant, or event detail, add a `@since` JSDoc tag — never copy a value from a neighboring symbol and never guess.

**Resolve the version deterministically** with the `since-tag` skill's script instead of reasoning about it by hand:

```bash
bun .github/skills/since-tag/resolve-since.mjs <lib> <bump>   # prints e.g. 2.16.0
```

`<lib>` is `grid` | `grid-angular` | `grid-react` | `grid-vue`; `<bump>` is your change's commit type (`feat`/`fix`/`perf`/`refactor`/`breaking`). It returns `max(release-please's staged version, your PR's bump of the last release)`, which is always correct because a PR can only raise the staged tier. See the **`since-tag` skill** for the full algorithm and the bulk back-fill workflow (`build-since-map.ts` / `apply-since-tags.ts`).

When genuinely unsure whether your change is a feat or a fix, ask the user before stamping.

## No `as unknown as` Casts

**Never use `as unknown as T` anywhere in the codebase.** This is a type-safety escape hatch that hides real type problems. When you encounter existing `as unknown as` casts, refactor them to use proper typing instead.

**Common patterns and their fixes:**

| Bad pattern                                  | Proper fix                                                                                           |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `grid as unknown as HTMLElement`             | Use `grid._hostElement` (typed property on `InternalGrid`)                                           |
| `this.grid as unknown as HTMLElement`        | Use `this.gridElement` (typed getter on `BaseGridPlugin`)                                            |
| `value as unknown as TargetType`             | Add a properly typed property/method, or narrow with type guards                                     |
| `config as unknown as ExtendedConfig`        | Use generic parameters or add properly typed overloads                                               |
| `(el as unknown as TbwGrid).effectiveConfig` | Use `'effectiveConfig' in el` narrowing (avoids circular imports in internal helpers like `aria.ts`) |

**Why this matters:**

- `as unknown as` silences **all** type checking — the compiler can't catch real bugs
- It hides structural mismatches that should be fixed at the type level
- It makes refactoring dangerous (rename a property and the cast still compiles)

**When you see `as unknown as` in existing code, refactor immediately if ALL of these hold:**

- The change touches a single file.
- The change is under ~20 lines of diff.
- No public API signature in `libs/grid/src/public.ts` (or any `index.ts` barrel) changes.

**Otherwise** (multi-file refactor, public-API signature change, or >~20 lines): open a follow-up issue and link it from the cast site with a `// TODO(#<issue>): remove as-unknown-as` comment. Do **not** add new `as unknown as` instances in either case.

**Acceptable casts:** `as T` (direct assertion) is fine when TypeScript's inference is genuinely too narrow (e.g., after a type guard, or when the DOM API returns a broader type). The key distinction: `as T` requires structural compatibility; `as unknown as T` bypasses it entirely.

## No `enum` — Use `const` Objects

**Never use TypeScript `enum`.** They emit verbose runtime IIFE code (numeric enums also emit reverse-mapping tables) and resist tree-shaking. Use a `const` object plus a derived type alias instead — same `Foo.MEMBER` call-site syntax, smaller bundle.

```ts
// ❌ Don't
export enum RenderPhase {
  STYLE = 1,
  ROWS = 4,
}

// ✅ Do
export const RenderPhase = {
  STYLE: 1,
  ROWS: 4,
} as const;
export type RenderPhase = (typeof RenderPhase)[keyof typeof RenderPhase];
```

The derived type is the union of literal values (`1 | 4` here), which is stricter than `number`. When converting an existing `enum`, you may need to tighten any `phase: number` parameter types to `phase: RenderPhase`. Numeric literals like `4` remain assignable to the union, so call sites don't need to change.

To audit: `grep -rn "^\s*export\s\+enum" libs apps demos` — should return nothing.

## Code Organization with Region Markers

Use `// #region Name` and `// #endregion` markers to organize code into collapsible sections in VS Code. This improves navigation and maintainability in large files.

**When to add regions:**

- Files over ~200 lines should have logical sections marked with regions
- Group related functionality: imports, types, constants, state, lifecycle, methods, etc.
- Plugin files: separate hooks, state, event handlers, utilities
- Type files: separate interfaces, types, enums, constants

**Preserve region markers during fixes and refactors:**

- Never remove `// #region` / `// #endregion` markers to solve a lint or line-count issue.
- Preserve existing region boundaries and add matching boundaries for newly moved or extracted sections.
- In large plugins, use stable section names (`Internal State`, `Lifecycle`, `Hooks`, `Public API`,
  `Private Methods`, `Column State Hooks`) instead of inventing per-file section names.
- If a new section would push a file over `max-lines`, extract it to a co-located module or helper
  instead of deleting regions.

**Comments guide code readers:**

- Public and exported functions, types, properties and methods should have JSDoc that explains usage,
  parameters and returned behavior.
- Internal and private functions and properties should also have concise comments when they own
  non-obvious state or logic. "It is private" is not a reason to remove guidance.
- Region markers go before the comment block for the next item:
  `// #region Name` → `// #endregion` → `// #region NextName` → `/** ... */` → declaration.
- Do not remove comments to solve lint or bundle-budget issues. Comments do not ship in bundles;
  extract or split code when a large file exceeds `max-lines`.

**Region naming conventions:**

```typescript
// #region Imports
import { ... } from '...';
// #endregion

// #region Types & Interfaces
interface MyConfig { ... }
// #endregion

// #region Private State
#state = {};
// #endregion

// #region Lifecycle Methods
connectedCallback() { ... }
// #endregion

// #region Public API
getData() { ... }
// #endregion
```

**Existing files with regions** (use as reference):

- `grid.ts` - 20 regions (lifecycle, plugin system, rendering, etc.)
- `config-manager.ts` - 13 regions
- `plugin-manager.ts` - 11 regions
- `types.ts` - 25 regions (interfaces, types, events, etc.)
- All internal helpers in `core/internal/` have regions

## Naming & Visibility

| Prefix/Tag             | Meaning                                 | In API Docs? |
| ---------------------- | --------------------------------------- | ------------ |
| `#`                    | ES private field (truly private)        | No           |
| `__`                   | Deeply internal (implementation detail) | No           |
| `_`                    | Protected/plugin-accessible state       | Yes          |
| `@internal Plugin API` | Plugin hook/method                      | Yes          |
| `@internal` (alone)    | Internal, not for plugins               | No           |
| (no prefix)            | Public API                              | Yes          |

## Dead Code Removal

See the `bundle-check` skill for the full dead code removal checklist, tools, and process.
