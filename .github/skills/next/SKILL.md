---
name: next
description: Autonomous issue-to-PR loop. Picks the most urgent open GitHub issue (security → data integrity → broken path → leaks → degraded, weighed by blast radius and evidence) or the one given, creates a topic branch from up-to-date main, implements the change through the full delivery workflow, runs `/qa branch`, commits, pushes, opens a PR, then runs the `/qa-pr` Copilot-review loop (request review → wait → fix/reply/resolve → amend → force-with-lease push → repeat) until Copilot has nothing left to comment on. Use when asked to "take the next issue" or `/next`. Never merges, closes or approves the PR.
argument-hint: '[issue number]'
disable-model-invocation: true
---

# Next: issue → branch → implement → QA → PR → Copilot review loop

Invoke as `/next` (urgency-ranked pick) or `/next <issue>` (the text after `/next` is an issue number to use
instead of the urgency pick). One issue per invocation.

**Consent.** Invoking `/next` is the user's standing consent for exactly the remote writes listed in
`delivery-workflow.instructions.md` → "Standing consent: `/next`": assigning the accepted, unassigned issue
to the authenticated GitHub user; a plain push of the new topic branch; `gh pr create` for it; and then
everything `/qa-pr` covers for that PR. Nothing else (no merge, no push to `main`, and no other issue edits).

Create the todo list first (delivery-workflow Rule 1). Use these items: preflight, select issue, branch,
the seven delivery steps (step 7 becomes "commit + PR" below), `/qa branch`, and the review loop.

## 0. Preflight (stop and ask if any check fails)

- **AI mode.** `/next` is a full-mode workflow: it runs tests, QA, and several review rounds. If
  `.github/instructions/ai-mode.instructions.md` says `saving`, stop and ask before continuing.
- `gh auth status` succeeds.
- `git status --porcelain` is **empty**. Never stash, discard, or carry over the user's uncommitted work.
- **Fresh worktree → install first.** A new git worktree has no `node_modules`, so `bun nx …` fails with
  `command not found: nx`. If `node_modules` is missing, run `bun install --frozen-lockfile` (several minutes)
  before any Nx command. The lockfile is unchanged, so this is not a dependency change. Don't run `bunx tsc`
  before installing: it fetches an unrelated TypeScript version.
- **Nx Cloud hang.** If an Nx run prints `NX Nx Cloud Error … Cannot find module './lib/daemon/process-run-end'`,
  the run hangs without a final summary. Stop it, then rerun the same command with `NX_NO_CLOUD=true` and
  `NX_DAEMON=false` set (PowerShell: `$env:NX_NO_CLOUD='true'; $env:NX_DAEMON='false'`). The local cache still
  replays the tasks that already finished.

## 1. Select the most urgent issue

Never take the first issue in a list. Build the shortlist, then **judge urgency** before picking.
With `/next <issue>`, the user has already chosen: skip the urgency evaluation and go to step 1.4 below.

```bash
bun .github/skills/next/pick-issue.mjs                  # urgency shortlist (JSON)
bun .github/skills/next/pick-issue.mjs <issue>          # explicit choice; exclusions become "warnings"
bun .github/skills/next/pick-issue.mjs --list           # every open issue, pre-sorted, signals + skip reasons
bun .github/skills/next/pick-issue.mjs --skip 723,708   # exclude issues already rejected this run
bun .github/skills/next/pick-issue.mjs --limit 30       # widen the shortlist (default 20)
```

**What the script does.** It filters out issues that cannot be picked. These are issues labelled
`question` / `needs discussion` / `wontfix` / `duplicate` / `invalid` / `Idea`, or whose audit footer says
they need a design decision. It also filters out issues that are assigned to someone else, future-major
(`v4: …`), `Blocked by` / `Depends on` an open issue, or already claimed by an open PR.

For each remaining issue it computes objective `signals`:

- `security`, `regression`: keyword flags.
- `dependents`: open issues this one unblocks.
- `external`: reported by someone other than the maintainer.
- `engagement`: reactions + comments.
- `blast`: `core` / `adapter` / `plugin`.
- `confidence`: the audit footer's confidence.

The shortlist is every eligible issue in the best priority tier (`P1` → `P3` → unlabelled), pre-sorted on
those signals. It also includes any lower-tier issue flagged `security` or `regression`. Each entry carries
the issue's `summary` and `actual` excerpts, a suggested `branch`, and any `existingRemoteBranches`. If
`eligibleInTier` is larger than `shortlistedInTier`, rerun with a bigger `--limit`. The two fields compare
only the selected-tier entries; lower-tier security/regression additions do not affect the truncation check.

The pre-sort is only a starting order. Keyword flags have false positives, so confirm every flag
against the excerpt.

### Check active assigned work before selecting

Before deciding which issue to take:

1. Run `git worktree list --porcelain`. For every non-current worktree, inspect its branch and run
   `git -C "<worktree-path>" status --short --branch`; treat identifiable, in-flight issue work as
   unavailable. If a worktree's status cannot be read, use the assignee review below to identify active
   work rather than assuming it is idle.
2. Run `bun .github/skills/next/pick-issue.mjs --list` to see all open issues returned by the picker,
   including issues it marks as ineligible. Also run
   `gh issue list --state open --assignee '*' --limit 1000 --json number,title,assignees` to enumerate
   open assigned issues, including issues beyond the picker's 300-issue list limit.
3. For **every** issue returned by the assigned-issue query, run `gh issue view <n> --comments` and read
   its description and comments. Treat these issues as active work, including issues assigned to the
   authenticated GitHub user.
4. Exclude every assigned issue from selection, even if the picker marks one assigned to the current
   user as eligible. Compare the remaining contenders with the active assigned issues and in-flight
   worktrees; skip any contender that overlaps or could conflict with that work, and continue down the
   urgency ranking. If a possible conflict cannot be ruled out, stop and report it rather than assume
   the work is independent.

The assigned-issue review is required for both automatic and explicit issue selection. An explicitly
requested issue that has any assignee or conflicts with active assigned work must not be taken; report
the blocker instead.

### Urgency evaluation

1. **Classify every shortlisted issue** from its title, `summary` and `actual`. Most urgent first:

   | Class                     | Meaning                                                                                                                                                                               |
   | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | **S1 Security**           | Script execution, injection or data exposure reachable through a documented path.                                                                                                     |
   | **S2 Data integrity**     | User data silently wrong, lost or written to the wrong place: the wrong row edited, rows dropped, values corrupted on commit, paste or export.                                        |
   | **S3 Broken path**        | Documented or default usage throws, does nothing or cannot be completed, with no reasonable workaround. Includes WCAG A/AA blockers such as a keyboard trap or an inoperable control. |
   | **S4 Resource growth**    | Leaks, unbounded growth, or state bleeding between grid instances in long-lived apps.                                                                                                 |
   | **S5 Degraded**           | Wrong but visible and recoverable, has a workaround, needs a niche config combination, or is cosmetic.                                                                                |
   | **S6 No wrong behaviour** | Performance, refactoring, DX.                                                                                                                                                         |

2. **Apply modifiers** within a class. Together they may move an issue by at most one class:
   - **Blast radius.** The default path in core, or every user of an adapter, ranks above an opt-in
     plugin. A common config ranks above a niche combination.
   - **Evidence.** These raise urgency: an `external` reporter, `engagement`, or a regression in a
     released version. These lower it: `confidence` `medium` or below, or a repro that was "trace only"
     or "happy-dom only".
   - **Unblocks.** `dependents` > 0 raises urgency.
   - **Fit.** At equal urgency, prefer the issue that cleanly fits one PR.
3. **Respect the maintainer's tier.** Pick from the best priority tier. A lower-tier issue from the
   shortlist may jump the tier only if it is confirmed **S1**, or **S2** with an executed repro. If an
   issue's label looks clearly wrong, say so in the final message. Never relabel it.
4. **Open only the contenders.** Run `gh issue view <n>` for the top two or three before deciding.
   Don't open every shortlisted issue.
5. **Record the ranking.** Keep a compact ranking table (issue, class, decisive modifiers) for the
   final message. Rejections in the next steps fall through to the next row of this table.
   Only rerun the script with `--skip` when the table runs out.

### Then

1. Read the whole pick: `gh issue view <n> --comments`.
2. Run the **Step 0 Issue Evaluation** (`delivery-workflow.instructions.md`). Also check that the issue
   fits one PR and needs no unresolved design decision.
   - **State-surface gate.** If the fix needs new long-lived state that must stay consistent across async
     boundaries or re-entrant calls (request tokens, caches, replay/pending flags, held events), first
     look for a narrower contract: apply the result only where the caller can wait, document the rest as
     unsupported, or delegate to an existing plugin (e.g. ServerSidePlugin for server-owned ordering).
     Implement the narrow contract and write its boundary into the PR body (see `/qa-pr` → "Contract
     boundary"). An issue's "Proposed fix" is a suggestion, not a spec (#743).
3. **Rejected** (fails Step 0, needs a decision, too big, or `existingRemoteBranches` holds unmerged work)
   → do not implement. Note the reason and take the next issue in the urgency table. After three
   rejections, stop and report. Do **not** comment on the issue (outside consent). Put the suggested
   pushback comment in the final message instead.
4. Once the issue passes the evaluation and active-work conflict check, assign it to the authenticated
   GitHub user before any branch or implementation work:
   ```bash
   gh issue edit <n> --add-assignee "$(gh api user --jq .login)"
   gh issue view <n> --json assignees
   ```
   Confirm the assignee is present. If assignment fails or cannot be verified, stop and report; do not
   start work on the issue.
5. Announce the pick in one line with the deciding reason against the runner-up:
   `Picked #<n> — <title> (S1 security, core; ahead of #<m> S2 because …)`.
6. **Title the chat** `#<n> <short description>` (≤ ~50 chars, e.g. `#723 Document listeners leak on grid`).
   Skills can't set titles themselves. Call the host's chat-rename tool if it has one (e.g.
   `rename_chat`, found via tool search; pass the current chat's link from `get_current_session` if the
   tool needs it). If no such tool exists, skip this silently. It is cosmetic and never blocks the run.

## 2. Branch from an up-to-date `main`

```bash
git switch main
git pull --ff-only
git switch -c <branch>      # from the picker, e.g. fix/723-document-listeners-leak-on-grid
```

`--ff-only` keeps local `main` from ever gaining a merge commit. If `git switch main` refuses because
`main` is checked out in another worktree, leave that worktree untouched and instead run:

```bash
git fetch origin main
git switch -c <branch> origin/main
```

Stop and ask on any other switch failure, a failed fetch, pull, or branch creation, or an existing
local `<branch>`. The branch shape `<type>/<issue>-<slug>` matches repo history (e.g.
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
Keep repeating the review loop until Copilot has no unresolved threads, up to the `/qa-pr` **round cap of
20**; apply its **divergence check** from round 3 (stop and report rather than keep patching a design the
reviewer keeps breaking). Follow `/qa-pr` for timeout handling and all other termination behavior.

## Final message

- The pick and why: the urgency table (issue, class, decisive modifiers) and any issue whose priority
  label looks wrong. Any skipped issues with their reason and suggested pushback comment.
- Branch and PR URL; any follow-up issues filed.
- One line per review round (threads fixed / pushed back, pushed SHA) and the final review's verdict.
- The delivery self-audit (Rule 3). End with `📦 **Good commit point:** <subject>`, marked as already
  committed and pushed.

## Constraints

- Never merge, close, or approve the PR, and never change its draft state after creating it. Never push to `main`; never use a bare `--force`;
  never rewrite commits below the PR's single tip commit.
- No issue mutations except assigning the accepted, previously unassigned issue to the authenticated
  GitHub user as described in step 1. All other issue mutations (labels, comments, closing) are forbidden.
  The only other exception is filing new bug or perf issues under the delivery-workflow standing consent.
- Scratch files (`next-*`, `pr*-threads.json`, `pr*-replies.json`) go in `tmp/` (gitignored).
- `gh`/`git` CLI only — never GitKraken MCP tools.
