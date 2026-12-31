# Copilot Instructions for Toolbox Web

## Project Overview

**Nx monorepo** for building **framework-agnostic component libraries** using **pure TypeScript web components** (custom elements with `tbw-` prefix). Components work natively in vanilla JS, React, Vue, Angular without wrappers.

**Toolchain:** Bun (package manager/runtime) · Nx (task orchestration) · Vite (build) · Vitest (test) · Astro/Starlight (docs)

**Flagship library:** `@toolbox-web/grid` (`<tbw-grid>`)

### Monorepo Structure

| Path                         | Description                                                      |
| ---------------------------- | ---------------------------------------------------------------- |
| `libs/grid/`                 | Core grid component with features, plugins, and internal modules |
| `libs/grid-angular/`         | Angular adapter (`@toolbox-web/grid-angular`)                    |
| `libs/grid-react/`           | React adapter (`@toolbox-web/grid-react`)                        |
| `libs/grid-vue/`             | Vue adapter (`@toolbox-web/grid-vue`)                            |
| `libs/themes/`               | Shared CSS theme system                                          |
| `apps/docs/`                 | Astro/Starlight documentation site (https://toolboxjs.com)       |
| `demos/employee-management/` | Demo apps: `vanilla/`, `angular/`, `react/`, `vue/`, `shared/`   |

## Knowledge Base Architecture

This project's AI knowledge is organized in four tiers to minimize context window usage:

1. **This file** (always loaded) — Project overview, navigation hub, core constraints
2. **Instruction files** (auto-loaded by file path) — Conventions and rules for specific file types (prescriptive: _how to work_)
3. **Skill files** (loaded on demand) — Multi-step workflows and procedures (procedural: _how to do X_)
4. **Knowledge files** (loaded on demand at task start) — Living mental model of the system (descriptive: _how it works and why_)

> **Knowledge files — read before editing, write after learning:**
>
> - **Read gate:** Before editing any file under `libs/grid/**`, `libs/grid-{angular,react,vue}/**`, or making a non-trivial change anywhere else, you MUST first read the knowledge files that cover the affected domain (see the "Knowledge Reference" section below). This rebuilds the mental model — state ownership, invariants, design rationale — so you can spot when a proposed change contradicts an earlier `DECIDED` entry and push back rather than silently regress it. Trivial edits (typos, comments, formatting) are exempt.
> - **Write gate:** During or after any task, if you discover a new invariant, state-ownership fact, data-flow edge, design decision, or tension that is not already in a knowledge file, you MUST add it to the correct file in `.github/knowledge/` using the structured notation (`OWNS / READS FROM / WRITES TO / INVARIANT / FLOW / TENSION / DECIDED`). These files are your externalized mental model — if you don't write it down, the next session will rediscover it from scratch.
> - **Maintainers only:** The write gate applies only when you work for the repository maintainer. Contributors must not change `.github/knowledge/` in a PR (`CONTRIBUTING.md` → "Knowledge Files"), so an agent working for a contributor describes the finding in the PR instead. When reviewing a contributor's PR, never ask for knowledge-file changes; report the outdated entry to the maintainer.
> - **Knowledge vs. memory — do not confuse them:** Anything that is true _about this repository_ (architecture facts, design decisions, gotchas, build/test recipes, release plans, deprecation inventories) belongs in `.github/knowledge/*.md` (or, for prescriptive rules, `.github/instructions/*.md`) so it is **committable, reviewable, and shared with every contributor and future agent session**. The `/memories/repo/` scope is for **agent-private, machine-local scratch only** — e.g. notes about an in-flight investigation that the user has not yet decided to formalize. If the fact would help a human contributor or another agent on a different machine, it goes in the knowledge base, not in repo memory. When in doubt, choose the knowledge base.
> - **Rule of thumb:** If the user ever argues for a change that contradicts a `DECIDED` entry, cite the entry and ask them to justify overriding it before implementing. Past decisions have context; don't silently reverse them.

> **Knowledge file style:** Knowledge files are an _agent_ tool — dense, scannable, structured
> markers (`OWNS:` / `INVARIANT:` / `DECIDED:` …), never changelog prose. Soft budget **≤25 kB**
> (`wc -c`), hard ceiling 30 kB. The full style rules — `DECIDED` formatting, compress-don't-append,
> table vs. bullet byte costs, orientation headers, when to split — live in
> `.github/skills/retrospective/knowledge-style.md`. Read it before writing to any `.github/knowledge/*.md` file.

> **Continuous improvement:** After significant tasks, use the `retrospective` skill to capture lessons learned and update the knowledge base. See the "Scoped Instructions", "Knowledge Reference", and "Skills Reference" sections below.

### Scoped Instructions

Auto-applied from `.github/instructions/` when working on matching files:

| Instruction file         | Applies to                         | Content                                                                 |
| ------------------------ | ---------------------------------- | ----------------------------------------------------------------------- |
| `development-principles` | `libs/**/*.ts`                     | Three pillars + troubleshooting: check pitfalls when stuck              |
| `delivery-workflow`      | `**`                               | 7-step delivery checklist, commit hygiene, Git safety, feature workflow |
| `nx-workflow`            | `{libs,apps,demos,e2e}/**`         | Nx commands, path mappings, Vite build, CI                              |
| `grid-architecture`      | `libs/grid/src/**`                 | Config precedence, render scheduler, virtualization, plugin DOM access  |
| `grid-api`               | `libs/grid/**`                     | API stability, features vs plugins, plugin conventions, usage reference |
| `grid-pitfalls`          | `libs/grid/**`                     | Counterintuitive DOM/render/plugin gotchas (check when debugging)       |
| `typescript-conventions` | `libs/**/*.ts`                     | No `as unknown as`, region markers, naming/visibility                   |
| `css-conventions`        | `**/*.css`                         | Color guidelines, `light-dark()`, hover/sticky rules                    |
| `testing-patterns`       | `**/*.spec.ts`                     | Test co-location, `waitUpgrade()`, DOM cleanup                          |
| `e2e-testing`            | `{e2e,apps/docs-e2e}/**`           | Playwright patterns, docs demo e2e, cross-framework e2e, utilities      |
| `e2e-promo`              | `apps/docs-e2e/tests/promo/**`     | Promo scene authoring rules, overlay API, plugin selector traps         |
| `docs-site`              | `apps/docs/**`                     | Astro/Starlight docs, key components                                    |
| `framework-adapters`     | `libs/grid-{angular,react,vue}/**` | Adapter conventions, key files                                          |

### Knowledge Reference

Loaded on demand from `.github/knowledge/` — read relevant files before starting work to rebuild the mental model:

| Knowledge file               | Domain                      | Content                                                                                                                     |
| ---------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `grid-core`                  | Grid internals              | Config-manager, column groups, grid.ts lifecycle, DOM structure, state ownership                                            |
| `grid-render-pipeline`       | Render pipeline             | Render-scheduler, virtualization, rows hot path, `core/internal/` module index                                              |
| `grid-sanitize`              | Sanitize & templates        | HTML sanitizer invariants, URL-scheme normalisation, `{{ }}` escaping, editor-markup scrub, `keepMarkupWhenEmpty`           |
| `grid-data-pipeline`         | Data pipeline               | value-accessor & field paths, row-manager & transactions, sort hot path, aggregators                                        |
| `grid-input`                 | Input & pointer             | Pointer modality, pointer-drag capture/promotion, touch scroll + momentum, coarse long-press priority (#302)                |
| `grid-plugins`               | Plugin system               | Plugin manager, lifecycle, hooks, inter-plugin communication, scroll dispatch                                               |
| `grid-plugin-contracts`      | Plugin contracts            | Locale, event registry, plugin manifest/dependencies, hook priority, plugin compatibility                                   |
| `grid-plugins-catalog-data`  | Plugin catalog (data)       | Row-identity rule, virtualized/grouped columns, sorting, filtering, pinned rows, clipboard/export/print                     |
| `grid-plugin-pinned-columns` | Pinned Columns plugin       | Pin lifecycle, sticky offsets, pin/unpin snapshots, runtime `order` and Pivot interactions                                  |
| `grid-plugin-pivot`          | Pivot plugin                | Column regeneration + runtime-state carry, source restore, pinned pivot cells, utility-column omission, value keys          |
| `grid-plugin-server-side`    | ServerSide plugin           | Block cache, placeholders, `discardCache`/`fetchBlock`, viewport fill, AbortSignal + child-fetch contract, `data-src`       |
| `grid-plugins-hierarchy`     | Row hierarchy plugins       | HierarchyPlugin contributor contract, Tree, GroupingRows, treegrid ARIA, Tree + GroupingRows composition                    |
| `grid-plugins-catalog-ui`    | Plugin catalog (UI)         | Filtering panels, MasterDetail, reordering & drag-drop, Responsive, Tooltip, StickyRows                                     |
| `grid-plugin-selection`      | Selection & ContextMenu     | Selection modes, keyboard/touch selection, context-menu selection sync (#541), menu contribution `order` bands              |
| `grid-plugin-responsive`     | Responsive plugin           | Breakpoints, card layout, view transitions & morph, column fades/`hiddenColumns`, card height                               |
| `grid-plugins-editing`       | Editing                     | Editor injection, commit/cancel flow, keyboard guards, dirty tracking                                                       |
| `grid-plugin-undo-redo`      | UndoRedo                    | History stack, row identity, reconciliation, transaction semantics                                                          |
| `grid-plugin-editor-inputs`  | Editing editor inputs       | Native input value types, nullable handling, template/factory wiring, date and multi-select behavior                        |
| `grid-plugins-shell`         | Shell plugin                | v3 opt-in model, HARD RULE #370, tool panels, header/toolbar content, dropdown mode                                         |
| `grid-features`              | Feature registry            | Feature vs plugin distinction, registry pattern, feature catalog, opt-out validation                                        |
| `a11y`                       | Accessibility (WCAG 2.2 AA) | Role tree & `presentation` promotion, `A11yMessages` naming, surface-vs-text colour tokens, landmarks, SC 2.5.8, test gates |
| `adapters`                   | Framework adapters (shared) | Shared adapter conformance, shell-content wrappers, bridge registries, three-way parity                                     |
| `adapters-react`             | React adapter               | Portal manager, overlay editors, feature-prop coverage assertion                                                            |
| `adapters-vue`               | Vue adapter                 | Teleport manager, overlay editors, typed slots                                                                              |
| `adapters-angular`           | Angular adapter             | `mountComponentRenderer`, per-feature directives, ng-packagr secondary entries                                              |
| `build-and-deploy`           | Build, CI, tooling          | Vite config, bundle budgets, Nx/tsconfig, dependency clusters, CI pipeline, workspace tooling                               |
| `bench-regression`           | Benchmark regression        | Vitest measurements, CI comparison, uncertainty bounds                                                                      |
| `demos-layout`               | Demo applications           | Route shells, shared fixtures, cross-framework parity, demo CSS aliases                                                     |
| `release-versioning`         | Release & versioning        | release-please branch model, `Release-As` recipes, peer-dep cascade, dist-tags, `@since`, v3 cleanup plan                   |
| `docs-agent-endpoints`       | Agent doc endpoints         | llms.txt / llms-full.txt / per-framework variants, MDX→markdown transform, docs `outDir`                                    |
| `build-css`                  | Styling & CSS               | CSS layers, custom properties, partials, themes, style injection, icon ownership                                            |
| `data-flow-traces`           | End-to-end operation maps   | First render, property change, sort, scroll, edit, tree expand, config merge                                                |

> **Schema:** Each entry uses structured notation — OWNS, READS FROM, WRITES TO, INVARIANT, FLOW, TENSION, DECIDED — optimized for fast scanning and mental model reconstruction.

### Skills Reference

Loaded on demand from `.github/skills/` for task-specific workflows:

| Skill                 | When to use                                                                                         |
| --------------------- | --------------------------------------------------------------------------------------------------- |
| `new-plugin`          | Adding a grid plugin with hooks, styles, tests, demos                                               |
| `bundle-check`        | After code changes that may affect bundle size                                                      |
| `lint-baseline`       | After a refactor — diff lint warnings against the pre-change baseline                               |
| `test-coverage`       | Writing tests, improving coverage for a file                                                        |
| `new-adapter-feature` | Ensuring feature parity across framework adapters                                                   |
| `new-adapter`         | Scaffolding a new framework adapter from scratch                                                    |
| `release-prep`        | Preparing a library version for release                                                             |
| `astro-demo`          | Adding demos or documentation for features                                                          |
| `bench`               | Benchmarking as local regression testing; writing `.bench.ts`; `/bench [tag] [report-only]`         |
| `perf-fix`            | `/perf-fix` (manual only) — fix one bench regression end-to-end: profile → patch → re-bench         |
| `debug-perf`          | Profiling, hot path analysis, render scheduler issues                                               |
| `debug-browser`       | DOM inspection, screenshots, console, script eval                                                   |
| `run-e2e`             | Running e2e suites, demo servers, updating baselines                                                |
| `docs-update`         | After any feature, fix, or refactor                                                                 |
| `since-tag`           | Resolving `@since` JSDoc versions for new public API                                                |
| `qa-pr`               | `/qa-pr <PR>` — remote QA: fix review comments, reply + resolve, amend + push + re-review loop      |
| `qa`                  | `/qa` (manual only) — local QA: review (incl. adversarial plugin-interaction probes) + fix          |
| `next`                | `/next [issue]` (manual only) — most urgent issue → branch → implement → `/qa` → PR → review loop   |
| `triage`              | `/triage` (manual only) — reassess open issue priorities and approve label changes                  |
| `fallow`              | Codebase intelligence: health score, complexity, dead code, duplication, PR audit via `bunx fallow` |
| `qa-apply-findings`   | Shared findings execution core for `qa` and `qa-pr` (not user-invocable)                            |
| `retrospective`       | Post-task lessons learned; update instructions & skills                                             |
| `ai-mode`             | `/ai-mode [setup \| saving \| full]` (manual only) — toggle the token-budget flag                   |

## AI Usage Mode (token budget)

A project-scoped token-budget flag (`full` | `saving`) governs how aggressively I spend tokens/credits. The **single source of truth** — both the active flag and the full behavioral rules (including the saving-mode handoff/deferral list) — is `.github/instructions/ai-mode.instructions.md`, auto-loaded every session via `applyTo: '**'`. Toggle it with the `/ai-mode saving` / `/ai-mode full` skill; install it on a new project with `/ai-mode setup`. The flag never overrides safety/consent rules. See `delivery-workflow.instructions.md` → "Saving mode" for how it interacts with the delivery checklist.

## Core Constraints

Constraints fall into three categories. Read the category summary first; the bullets below give the full rules.

| Category               | Where it bites                                    | Key rules (full text below)                                                                                                                                                                              |
| ---------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Workflow & safety**  | Git, delivery checklist, completion gate          | No remote pushes without consent; mandatory 7-step delivery; todo-list precondition; self-audit before final message                                                                                     |
| **Technical limits**   | Bundle size, TypeScript strictness, Nx            | `index.js` ≤170 kB raw / ≤51 kB gz; strict TS; always use Nx                                                                                                                                             |
| **Environment quirks** | Code style, web components, terminal, Git tooling | ESLint+Prettier; `tbw-` prefix custom elements; do not pipe Nx commands through `tail`/`head`/`2>&1` on Windows / Git Bash; use the `gh`/`git` CLI for all Git & GitHub work — never GitKraken MCP tools |

- **Never push or merge to a remote without explicit per-request user consent.** Local commits are fine; `git push`, `gh pr create`, `gh pr merge`, force-pushes, tag pushes, and any GitHub-mutating tool call are **forbidden** unless the user asked for that exact action in the current turn. The standing exceptions are `/qa-pr <PR>` (amend the PR's tip commit, SHA-pinned `--force-with-lease` push to its head branch, re-request the Copilot reviewer) and `/next` (pull `main`, commit + push one new topic branch, `gh pr create` for it, then the `/qa-pr` loop). Never commit directly to `main` — switch to a topic branch first. See the "Git Safety Rules" section in `delivery-workflow.instructions.md` for the full list and recovery procedure if you slip.
- **Delivery workflow is mandatory:** Every change — no matter how small — must follow the 7-step delivery checklist in `delivery-workflow.instructions.md`: read knowledge → implement → test → build/lint → docs → retrospective + knowledge update → commit suggestion. Do not consider work complete until all steps are finished. No exceptions.
  - **Hard precondition:** Before calling any file-editing or code-running tool, you MUST first call `manage_todo_list` (or any other `todo` equivalent) with the seven delivery steps. Read-only exploration does not require the list; the moment you intend to modify the workspace, it does.
  - **Completion gate:** Do not output "done", "complete", or a wrap-up summary until every todo is marked completed. A step may be marked completed with "N/A" only in the specific cases listed in `delivery-workflow.instructions.md` — state the reason explicitly; never silently skip.
  - **Self-audit:** Before the final message, state in one concrete sentence what was done for each completed step (e.g. "Read `grid-plugins.md`; ran `bun nx test grid` — 3225 passed; added `DECIDED` entry for pinned-rows count derivation"). End with `📦 **Good commit point:** type(scope): ...`.
- **Bundle budget:** `index.js` ≤170 kB raw and ≤51 kB gzipped (build fails) with a soft warning at 45 kB gzipped; plugins ≤60 kB raw each (Editing ≤65 kB); adapters: react ≤50 kB / vue ≤50 kB — enforced by `tools/vite-bundle-budget.mts`. Keep core lean: any feature that can ship as a plugin without hurting performance MUST be a plugin.
- **Bundle composition (global rule):** never emit a shared chunk consumers must download separately; code shared only by plugins lives in `plugins/shared/` and is inlined per plugin; code lives in core only if core uses it or its cost is negligible; no source duplication in the repo; module-level state must exist once at runtime. Full rules in `development-principles.instructions.md` → "Bundle Composition"; enforced by `tools/vite-core-imports.mts`.
- **Always use Nx:** `bun nx <target> <project>`, never invoke Vitest/Vite/ESLint directly
- **Local gate:** `bun run check` selects code checks (incremental lint, related tests, cached affected builds) and docs checks independently. Code-only changes never build docs locally; full affected validation stays in CI. Details: `delivery-workflow.instructions.md` Step 4.
- **Git & GitHub tooling — `gh`/`git` CLI only, never GitKraken:** The user has **no GitKraken license**, so the GitKraken MCP tools (`mcp_gitkraken_cli_*`) and the GitLens MCP tools are **off-limits** — do not call them for any operation (status, log, diff, blame, branch, commit, push, PR/issue create, comment, review, worktree, etc.). Use the `gh` CLI for all GitHub operations (issues, PRs, releases, reviews) and the `git` CLI for all local repository operations. The VS Code `github-pull-request_*` read tools remain fine for read-only PR/issue lookups. Remote-mutating actions still require explicit per-request consent (see Git Safety Rules in `delivery-workflow.instructions.md`).
- **Strict TypeScript:** `strict: true`, no implicit any
- **Code style:** ESLint flat config + Prettier defaults
- **Web components:** All libraries use standard custom elements, `tbw-` prefix
- **Terminal command shape (Windows / Git Bash):** Do **not** pipe long-running or Nx commands through `| tail -n …`, `| head -n …`, or redirect with `2>&1` in this workspace. On the user's setup these constructs frequently cause the terminal integration to hang indefinitely (the command never returns control). Run the command plainly and let the tool's automatic output truncation handle large output. If you must filter, prefer `grep`/`awk` without an `2>&1` redirect, or write to a file with `> out.log` and read it with `read_file`. Note that Nx and `tsc` output is **ANSI-colored**, so anchored greps against a captured log silently match nothing — strip codes first (`sed 's/\x1b\[[0-9;]*m//g'`) or run `bunx tsc --pretty false` for plain text.

## Common Pitfalls

1. **Don't import from `internal/` in public API** — Keep `src/public.ts` as the only external export
2. **TypeScript paths** — Use workspace paths (`@toolbox-web/*`) not relative paths between libs
3. **Nx target names** — Use inferred targets from plugins (e.g., `test`, `build`, `lint`)
4. **Bun vs Node** — This repo uses Bun; some Node-specific patterns may not work
5. **Don't append `| tail`, `| head`, or `2>&1`** to terminal commands — they hang the terminal session on this machine. Run commands plainly.

Grid-specific gotchas (DOM, rendering, plugin system) are in `grid-pitfalls.instructions.md` (auto-applied when editing grid files). **Check pitfalls first when something fails unexpectedly.**

## Dev Server Ports (canonical)

Single source of truth — skills should reference this table rather than hardcoding ports.

| Port | App                         | Serve command               |
| ---- | --------------------------- | --------------------------- |
| 4000 | vanilla demo                | `bun nx serve demo-vanilla` |
| 4100 | vue demo                    | `bun nx serve demo-vue`     |
| 4200 | angular demo                | `bun nx serve demo-angular` |
| 4300 | react demo                  | `bun nx serve demo-react`   |
| 4400 | docs site (Astro/Starlight) | `bun nx serve docs`         |
| 4450 | docs-e2e                    | (Playwright-managed)        |

Next free port for a new adapter demo: **4500**.

## External Dependencies

Nx v22.4.x · Vite v7.3.x · Vitest v4.x · Bun · Astro v5.18.x · Starlight v0.37.x · happy-dom · Prettier v3.8.x

## Key Files Reference

| File                                                  | Purpose                                                       |
| ----------------------------------------------------- | ------------------------------------------------------------- |
| `libs/grid/src/public.ts`                             | Public API surface                                            |
| `libs/grid/src/lib/core/types.ts`                     | Grid configuration types                                      |
| `libs/grid/src/lib/core/grid.ts`                      | Main component implementation                                 |
| `libs/grid/src/lib/core/styles/`                      | Modular CSS layers (`tbw-base` → `tbw-plugins` → `tbw-theme`) |
| `libs/grid/src/lib/core/internal/render-scheduler.ts` | Centralized render orchestration                              |
| `libs/grid/src/lib/core/internal/config-manager.ts`   | Configuration management                                      |
| `libs/grid/src/lib/features/`                         | Feature registry and modules                                  |
| `libs/grid/src/lib/core/plugin/`                      | Plugin system (registry, hooks, state)                        |
| `libs/grid/src/lib/plugins/`                          | Individual plugin implementations                             |
| `libs/grid/vite.config.ts`                            | Vite build with plugin bundling                               |
| `apps/docs/src/content/docs/grid/`                    | Astro MDX documentation                                       |
| `apps/docs/src/components/demos/`                     | Interactive demo components                                   |
| `tsconfig.base.json`                                  | Workspace-wide TypeScript paths                               |
| `nx.json`                                             | Nx workspace config                                           |
