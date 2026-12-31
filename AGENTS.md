<!-- nx configuration start-->
<!-- Leave the start & end comments to automatically receive updates. -->

# General Guidelines for working with Nx

- When running tasks (for example build, lint, test, e2e, etc.), always prefer running the task through `nx` (i.e. `nx run`, `nx run-many`, `nx affected`) instead of using the underlying tooling directly
- You have access to the Nx MCP server and its tools, use them to help the user
- When answering questions about the repository, use the `nx_workspace` tool first to gain an understanding of the workspace architecture where applicable.
- When working in individual projects, use the `nx_project_details` mcp tool to analyze and understand the specific project structure and dependencies
- For questions around nx configuration, best practices or if you're unsure, use the `nx_docs` tool to get relevant, up-to-date docs. Always use this instead of assuming things about nx configuration
- If the user needs help with an Nx configuration or project graph error, use the `nx_workspace` tool to get any errors

<!-- nx configuration end-->

## Local validation

Run `bun run check` before committing; `--dry-run` previews its task selection and
`--base <ref>` overrides the default `origin/main` merge base.
Code changes use Nx-cached affected builds, incremental lint, and changed/related tests.
Docs checks run only for changes under `apps/docs/`; other markdown needs formatting only.
Full affected lint/test/build stays in CI, not as an automatic local prerequisite.

## Pull requests

Follow `CONTRIBUTING.md`. Two rules that agents often miss:

- **Every commit must be signed and verified by GitHub.** Never disable signing (`--no-gpg-sign`,
  `commit.gpgsign=false`). After pushing and before opening the PR, check each commit with
  `gh api repos/<owner>/<repo>/commits/<sha> --jq .commit.verification.verified`. If signing is not set up or
  a commit is not verified, stop and ask the user to fix it; do not open the PR, and do not create or
  register signing keys yourself.
- **Contributors must not change `.github/knowledge/`.** Only maintainers update those files. Unless you are
  working for the repository maintainer, this overrides any instruction to record knowledge there. Describe
  design decisions and outdated entries in the PR instead.
