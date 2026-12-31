# Contributing to Toolbox Web

Thank you for your interest in contributing! This document provides guidelines for contributing to the project.

## Development Setup

### Prerequisites

- [Bun](https://bun.sh/) (latest version)
- Node.js 18+ (for some tooling compatibility)
- Git

### Getting Started

```bash
# Clone the repository
git clone https://github.com/OysteinAmundsen/toolbox.git
cd toolbox

# Install dependencies
bun install

# Start docs site for development
bun start

# Run tests
bun run test
```

## Project Structure

```
libs/
  grid/           # @toolbox-web/grid - Data grid component
  grid-angular/   # @toolbox-web/grid-angular - Angular adapter
  grid-react/     # @toolbox-web/grid-react - React adapter
  grid-vue/       # @toolbox-web/grid-vue - Vue 3 adapter
  themes/         # Shared CSS themes
demos/
  employee-management/   # Full-featured demo applications
    shared/              # Shared types and data generators
    vanilla/             # Pure TypeScript/Vite demo
    angular/             # Angular 21 demo
    react/               # React 19 demo
    vue/                 # Vue 3 demo
apps/
  docs/           # Astro/Starlight documentation site
```

## Commit Convention

We use [Conventional Commits](https://www.conventionalcommits.org/). This enables automatic changelog generation.

### Format

```
<type>(<scope>): <description>

[optional body]

[optional footer]
```

### Types

| Type       | Description                                             |
| ---------- | ------------------------------------------------------- |
| `feat`     | New feature                                             |
| `fix`      | Bug fix                                                 |
| `docs`     | Documentation only                                      |
| `style`    | Code style (formatting, semicolons, etc.)               |
| `refactor` | Code change that neither fixes a bug nor adds a feature |
| `perf`     | Performance improvement                                 |
| `test`     | Adding or updating tests                                |
| `chore`    | Maintenance tasks                                       |
| `ci`       | CI/CD changes                                           |

### Scopes

- `grid` - Core grid changes outside plugins
- `<plugin-name>` - Changes to a grid plugin (use its directory name)
- `grid-angular` - Changes to @toolbox-web/grid-angular
- `grid-react` - Changes to @toolbox-web/grid-react
- `grid-vue` - Changes to @toolbox-web/grid-vue

Omit the scope for documentation, themes, demos, tooling, and other changes outside the grid and adapters. Documentation-only commits use `docs:` with no scope. For changes spanning multiple scoped areas, join the scopes with `/` rather than `,`.

### Examples

```bash
feat(grid): add column auto-sizing on double-click
fix(selection): selection persists after data refresh
docs: update TreePlugin README with examples
test(grid): add integration tests for row grouping
chore: update dependencies
```

## Signed Commits

**Every commit in a pull request must be signed and show as "Verified" on GitHub.** `main` only accepts verified signatures, so a PR with unsigned commits is blocked. This applies to commits made by AI agents and other tools too.

### Set up signing

If you already use an SSH key with GitHub, you can sign with the same key:

```bash
git config --global gpg.format ssh
git config --global user.signingkey ~/.ssh/id_ed25519.pub
git config --global commit.gpgsign true
```

Then add the public key to your GitHub account a second time, with the key type **Signing Key**. A key added only for authentication does not verify commits. Your commit email must also be a verified email on your account. GPG keys work as well; see [GitHub's guide to commit signature verification](https://docs.github.com/en/authentication/managing-commit-signature-verification).

### Check your commits

Push your branch and check the result on GitHub **before opening the PR**. Each commit should have a "Verified" badge, or you can ask the API:

```bash
gh api repos/<your-account>/toolbox/commits/<sha> --jq .commit.verification
```

`verified` must be `true`; `reason` explains why it is not. Do not rely on `git log --format=%G?`: it prints `N` for valid SSH signatures unless you have configured an allowed signers file.

### Fix unsigned commits

Re-sign every commit on your branch, then update the PR:

```bash
git rebase --force-rebase --gpg-sign main
git push --force-with-lease
```

## Pull Request Process

For quick local validation, run `bun run check`. It includes staged, unstaged,
untracked, deleted, and committed branch changes since the merge base with
`origin/main` (`--base <ref>` overrides it; `--dry-run` previews the commands).
Code changes use incremental lint, changed/related tests, and Nx-cached affected
builds. Docs checks run only when docs files change. Dependency or configuration
changes, including CSS read by filesystem-based tests, run full affected test
suites; CI retains full validation for every PR.
Builds are project-level, not changed-file-only.
Docs checks generate the gitignored TypeDoc pages before auditing links, without
building the docs site for prose-only edits. Changes to adapter feature-key
registries also run the cross-adapter parity spec, which reads sources as text.

If Nx is slow before tasks start, inspect `bun nx daemon`. A stale disabled
daemon can be recovered with `bun nx reset --onlyDaemon`; the next Nx command
restarts it without clearing task caches. Avoid a full cache reset when
investigating slow warm runs.

1. **Fork & Branch**: Create a feature branch from `main`

   ```bash
   git checkout -b feat/my-feature
   ```

2. **Make Changes**: Follow existing code patterns and conventions

3. **Validate locally**: Run the change-scoped checks

   ```bash
   bun run check
   ```

4. **Review**: Check the diff; CI runs the full validation suites

5. **Commit**: Use conventional commit format and [sign every commit](#signed-commits)

6. **Push & PR**: Check that your commits are verified on GitHub, then open a pull request against `main`

### Before Proposing a Feature

- Check whether the public API already supports the behavior or makes it straightforward for consumers to implement. Explain what new capability the proposal adds.
- Preserve documented behavior and defaults for existing consumers. When a change must break compatibility, explain the impact and migration path; prefer a deprecation period for existing shortcuts or APIs.
- Prefer an opt-in plugin for specialized interactions over expanding core or changing behavior for every consumer. Avoid parallel state models or new modes when existing ones can serve the use case.
- Account for bundle size and hot-path costs. Do not raise enforced budgets solely to accommodate a feature; discuss tooling or budget changes separately with maintainers.
- Keep independently useful bug fixes in focused PRs rather than bundling them with a larger feature or breaking change.

### Knowledge Files

Do not add or change files in `.github/knowledge/`. Only maintainers update them, including their `DECIDED` entries. If your change makes one outdated or involves a design decision, describe that in the PR instead.

### Using AI Agents

You are responsible for what your agent submits, and the rules in this guide apply to it. In particular, make sure that it:

- signs its commits, and does not open a PR until they are verified
- leaves `.github/knowledge/` alone, even where other instructions in this repository tell agents to update it

## Code Guidelines

### TypeScript

- Use strict TypeScript (`strict: true`)
- Prefer explicit types over `any`
- Use ES private fields (`#privateField`) for internal state

### Testing

- **Unit tests**: Co-locate with source files (`feature.ts` → `feature.spec.ts`)
- **Integration tests**: Place in `src/__tests__/integration/`
- Aim for meaningful coverage, not 100%
- Coverage thresholds are enforced per project in CI — run `bun nx test <project> --coverage` to check locally

### Benchmarks

- **Microbenchmarks**: Co-locate with source files (`feature.ts` → `feature.bench.ts`) using Vitest's `bench()` API.
- Run locally with `bun nx bench grid`.
- CI runs benchmarks on every PR and on every push to `main`/`next`. Each push to `main`/`next` caches its results as the new baseline; PRs compare against the most recent cached baseline using `tools/compare-benches.ts` (CI-overlap gated, ±25% threshold).
- Benches present on only one side (added or removed in a PR) are reported as informational and never fail the build. Only confirmed regressions on benches that exist on both sides count.
- The job is currently **soft-warn** (does not fail CI). When we have enough data to calibrate the noise floor, add `--fail-on-regression` to the CI step.

### Components

- Use Light DOM with CSS nesting for style scoping
- Expose theming via CSS custom properties
- Follow the plugin pattern for optional features

### Documentation

- Update README when adding features
- Add JSDoc comments for public APIs
- Include code examples in documentation

## Plugin Development

When creating a new plugin:

1. Create directory: `libs/grid/src/lib/plugins/<plugin-name>/`
2. Required files:
   - `index.ts` - Barrel exports
   - `<PluginName>Plugin.ts` - Plugin class
   - `types.ts` - TypeScript interfaces
   - `README.md` - Plugin documentation
   - `*.spec.ts` - Tests

3. Extend `BaseGridPlugin`:

   ```typescript
   export class MyPlugin extends BaseGridPlugin<MyConfig> {
     readonly name = 'myPlugin';
     override readonly styles = styles; // CSS imported via Vite
     // ...
   }
   ```

4. Export from plugin's `index.ts`

## Release Process

This project uses [Release Please](https://github.com/googleapis/release-please) for automated releases.

### How It Works

1. **Develop & Merge PRs** - Use conventional commit messages (`feat:`, `fix:`, etc.)
2. **Release PR Created Automatically** - After merging, Release Please creates/updates a "Release PR" that:
   - Bumps version based on commit types
   - Updates CHANGELOG.md
3. **Merge the Release PR** - When ready to release, merge the Release PR
4. **Automatic Release** - This triggers:
   - Git tag creation (e.g., `v0.2.0`)
   - GitHub Release with changelog
   - npm publish

### Version Bumps

| Commit Type                    | Version Bump  | Example                           |
| ------------------------------ | ------------- | --------------------------------- |
| `fix:`                         | Patch (0.0.X) | `fix(grid): correct scroll issue` |
| `feat:`                        | Minor (0.X.0) | `feat(grid): add row pinning`     |
| `feat!:` or `BREAKING CHANGE:` | Major (X.0.0) | `feat!: remove deprecated API`    |

Commits like `chore:`, `docs:`, `test:`, `refactor:` don't trigger releases.

### Workflow Summary

```
feature-branch → PR → merge to main
                        ↓
              Release Please creates Release PR
                        ↓
              Merge Release PR when ready
                        ↓
              Tag + GitHub Release + npm publish
```

## Questions?

- Open an [issue](https://github.com/OysteinAmundsen/toolbox/issues) for bugs or feature requests
- Check existing issues before creating new ones

## License

By contributing, you agree that your contributions will be licensed under the MIT License.
