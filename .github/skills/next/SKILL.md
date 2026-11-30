---
name: next
description: Autonomous issue-to-PR loop. Picks the next open GitHub issue (or the one given), switches to an up-to-date `main`, creates a topic branch, implements the change through the full delivery workflow, runs `/qa branch`, commits, pushes, opens a PR, then runs the `/qa-pr` Copilot-review loop (request review → wait → fix/reply/resolve → amend → force-with-lease push → repeat) until Copilot has nothing left to comment on. Use when asked to "take the next issue" or `/next`. Never merges, closes or approves the PR.
argument-hint: '[issue number]'
disable-model-invocation: true
---

# Next: issue → branch → implement → QA → PR → Copilot review loop

Invoke as `/next` (auto-pick) or `/next <issue>` (the text after `/next` is an issue number to use instead
of the auto-pick). One issue per invocation.

**Consent.** Invoking `/next` is the user's standing consent for exactly the remote writes listed in
`delivery-workflow.instructions.md` → "Standing consent: `/next`": a plain push of the new topic branch,
`gh pr create` for it, and then everything `/qa-pr` covers for that PR. Nothing else (no merge, no push to
`main`, no issue edits).

Create the todo list first (delivery-workflow Rule 1). Use these items: preflight, select issue, branch,
the seven delivery steps (step 7 becomes "commit + PR" below), `/qa branch`, and the review loop.

## 0. Preflight (stop and ask if any check fails)

- **AI mode.** `/next` is a full-mode workflow: it runs tests, QA, and several review rounds. If
  `.github/instructions/ai-mode.instructions.md` says `saving`, stop and ask before continuing.
- `gh auth status` succeeds.
- `git status --porcelain` is **empty**. Never stash, discard, or carry over the user's uncommitted work.

## 1. Select the issue

```bash
bun .github/skills/next/pick-issue.mjs                  # top-ranked eligible issue (JSON)
bun .github/skills/next/pick-issue.mjs <issue>          # explicit choice; exclusions become "warnings"
bun .github/skills/next/pick-issue.mjs --list           # every open issue, ranked, with skip reasons
bun .github/skills/next/pick-issue.mjs --skip 723,708   # exclude issues already rejected this run
```

Ranking: priority label (`P1` / `priority: P1` → P3 → none), then bug → perf → feature → other, then
oldest. Auto-pick skips issues that are labelled `question` / `needs discussion` / `wontfix` / `duplicate`
/ `invalid` / `Idea`, assigned to someone else, future-major (`v4: …`), `Blocked by` / `Depends on` an
open issue, or already claimed by an open PR. The JSON includes a suggested `branch` and any
`existingRemoteBranches` for the issue.

Then:

1. Read the whole issue: `gh issue view <n> --comments`.
2. Run the **Step 0 Issue Evaluation** (`delivery-workflow.instructions.md`). Also check that it fits
   one PR and needs no unresolved design decision.
3. **Rejected** (fails Step 0, needs a decision, too big, or `existingRemoteBranches` holds unmerged work)
   → do not implement. Note the reason and rerun with `--skip <all rejected so far>`. After three
   rejections, stop and report. Do **not** comment on the issue (outside consent). Put the suggested
   pushback comment in the final message instead.
4. Announce the pick in one line: `Picked #<n> — <title> (<why>)`.

## 2. Branch from an up-to-date `main`

```bash
git switch main
git pull --ff-only
git switch -c <branch>      # from the picker, e.g. fix/723-document-listeners-leak-on-grid
```

`--ff-only` keeps local `main` from ever gaining a merge commit. If it refuses, or `<branch>` already
exists locally, stop and ask. The branch shape `<type>/<issue>-<slug>` matches repo history (e.g.
`fix/686-vue-feature-props`).

## 3. Implement (full delivery workflow)

Run delivery steps 1–6 exactly as written in `delivery-workflow.instructions.md`:

1. Read the knowledge files.
2. Implement.
3. Write and run the tests.
4. Gate with `bun nx affected -t lint test build`.
5. Update the docs (`docs-update` skill).
6. Do the retrospective.

Pull in the domain skills when they apply:

- `bundle-check` when core changes.
- `bench` for perf issues.
- `new-adapter-feature` when an adapter changes.
- `since-tag` for new public API.
- `lint-baseline` for multi-file refactors.

Implement the whole issue, but only the issue. File any bug you find outside its scope as a new
issue (standing consent in delivery-workflow); do not widen the PR.

## 4. Local QA

Run `/qa branch`: follow `.github/skills/qa/SKILL.md` with the argument `branch`, base `origin/main`, in fix
mode. If QA changed code, rerun `bun nx affected -t lint test build`. **All gates must be green before step 5.**
If a failure can't be fixed, stop and report. Never open a PR with red gates.

## 5. Commit, push, open the PR

1. Stage only this task's files: `git add <paths>`, never `git add -A`. Then make sure
   `git status --porcelain` shows nothing unrelated.
2. Make one commit with `git commit -F tmp/next-<n>-commit.txt`. Subject: `type(scope): description (#<n>)`,
   following the Commit Hygiene scope rules. Add a body if the change needs one. End with the
   `Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>` trailer.
3. Push the new branch with a plain push (no force): `git push -u origin <branch>`.
4. Write `tmp/next-<n>-pr.md` with these sections:
   - **What / why.**
   - `Closes #<n>`.
   - **Validation**: the concrete commands and their results (tests passed, gates, QA findings fixed).
   - **Out of scope / follow-ups.**
5. Open the PR as ready for review, not a draft:
   `gh pr create --base main --head <branch> --title "<commit subject>" --body-file tmp/next-<n>-pr.md`.
   Take the PR number from the printed URL.

## 6–9. Copilot review loop

This is `/qa-pr <pr>` step 4, "Review loop". Follow that file for the triage rules, decision priorities,
preflight (`HEAD` == `headRefOid`), and script details. Each round:

6. **Request + wait:** `bun .github/skills/qa-pr/wait-copilot-review.mjs <pr> --request`. It can take up
   to 25 minutes, so run it as a long-running command and wait for it to exit; don't poll by hand. On
   `TIMEOUT`, run it once more without `--request`, then stop and report.
7. **Read:** `bun .github/skills/qa-pr/fetch-threads.mjs <pr>`.
   - **No unresolved threads → quit.** The loop is done. A review with only a summary body and no inline
     threads counts as "no comments".
   - Otherwise triage per `/qa-pr` steps 2–3 (valid / partially valid / wrong, plus the adversarial
     self-review of each fix). Fix what's valid. Reply to and resolve **every** thread with
     `reply-resolve.mjs`.
8. **Amend + push**, only if the round changed code:
   1. Gate with `bun nx affected -t lint test build`.
   2. `git add <paths>`, then `git commit --amend --no-edit`.
   3. `git push --force-with-lease=<branch>:<sha before amend> origin HEAD:<branch>`.
9. **Go to 6.**

**Termination.** Quit at step 7 when there are no threads. Also quit when every thread in a round was a
pushback that changed no code: re-reviewing an unchanged commit only re-litigates (same rule as `/qa-pr`).
**Hard cap: 5 rounds.** After that, stop and report the threads still open.

## Final message

- The pick and why; any skipped issues with their reason and suggested pushback comment.
- Branch and PR URL; any follow-up issues filed.
- One line per review round (threads fixed / pushed back, pushed SHA) and the final review's verdict.
- The delivery self-audit (Rule 3). End with `📦 **Good commit point:** <subject>`, marked as already
  committed and pushed.

## Constraints

- Never merge, close, or approve the PR, and never change its draft state after creating it. Never push to `main`; never use a bare `--force`;
  never rewrite commits below the PR's single tip commit.
- No issue mutations (labels, assignees, comments, closing). The only exception is filing new bug or perf
  issues under the delivery-workflow standing consent.
- Scratch files (`next-*`, `pr*-threads.json`, `pr*-replies.json`) go in `tmp/` (gitignored).
- `gh`/`git` CLI only — never GitKraken MCP tools.
