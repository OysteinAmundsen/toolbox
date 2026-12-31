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
everything `/qa-pr` covers for that PR. Nothing else (no merge, no push to `main`, and no other issue edits
without separate explicit permission).

Create the todo list first (delivery-workflow Rule 1). Use these items: preflight, select issue, branch,
the seven delivery steps (step 7 becomes "commit + PR" below), `/qa branch`, and the review loop.

## 0. Preflight (stop and ask if any check fails)

- **AI mode.** `/next` is a full-mode workflow: it runs tests, QA, and several review rounds. If
  `.github/instructions/ai-mode.instructions.md` says `saving`, stop and ask before continuing.
- `gh auth status` succeeds.
- **Commit signing is configured.** `git config --get commit.gpgsign` prints `true` and
  `git config --get user.signingkey` is not empty. PRs with unverified commits cannot be merged.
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
With `/next <issue>`, the user has already chosen: skip the urgency evaluation, but not the active-work
checks or the issue-validation gate below.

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
2. If an issue is unavailable (for example `existingRemoteBranches` holds unmerged work), do not implement
   it. For an automatic pick, note the reason and take the next issue in the urgency table; after three
   unavailable picks, stop and report. For an explicit pick, stop and report. An unsafe or unverified
   issue instead follows the gate's stop-and-involve-the-user path; do not silently skip it.
3. Announce the provisional pick and explain that assignment follows validation. Immediately try to
   title the **current chat** `#<n> - <short description>` (≤ ~50 chars, e.g.
   `#723 - Document listeners leak on grid`). Use `get_current_session` to identify the chat and its
   current title. Search for the host's `rename_chat` tool; when offered, call it with
   `{"title":"#<n> - <short description>"}` and omit `chat` to target the current chat. Verify the
   result with `get_current_session`. The host may generate initial titles automatically without
   exposing a tool to change them; do not assume that generation can be invoked on demand.
   If `rename_chat` is unavailable, fails or the rename cannot be verified, report that the title
   could not be set and continue the workflow.
   Never use Computer Use, mouse or keyboard automation to rename a chat. If the provisional pick
   changes, repeat this step for the new pick.
4. Run the **Issue validation gate** below before accepting the issue. This applies equally to explicit
   picks: the issue description is a claim, not proof or an approved design. Do not assign an issue
   that fails the gate.
5. Once the issue passes the gate and active-work conflict check, assign it to the authenticated
   GitHub user before any branch or implementation work. Recheck that it is still unassigned first;
   if it has an assignee, stop and report the conflict. Then run:
   ```bash
   gh api user --jq .login
   gh issue edit <n> --add-assignee "@me"
   gh issue view <n> --json assignees
   ```
   Confirm the authenticated login is present in the returned assignees. If assignment fails or cannot
   be verified, stop and report; do not start implementation work on the issue.
6. Announce the accepted pick in one line with the deciding reason against the runner-up:
   `Picked #<n> — <title> (S1 security, core; ahead of #<m> S2 because …)`.

### Issue validation gate (before assignment or branching)

Collect and record concrete evidence for **all** of the following. Read the relevant knowledge files,
`DECIDED` entries, applicable instructions and existing code before choosing a solution.

1. **Value and scope.** Apply Step 0 Issue Evaluation in `delivery-workflow.instructions.md`: identify
   the real user problem, whether the library should own it, and whether it fits one PR without an
   unresolved design decision. Do not equate an issue's proposed solution with the problem.
2. **Reproduce bugs.** Execute a minimal repro against the relevant current code, recording the setup,
   expected and actual behavior, and result. An issue report, code trace, existing test, or a failed
   attempt alone is not an executed reproduction of the reported bug. If the repro cannot be executed
   or the bug does not reproduce, treat it as unverified, not as permission to implement.
3. **Validate the solution against library direction.** Identify the affected contracts, invariants,
   lifecycle and state ownership; trace callers and downstream consumers, including plugins and
   adapters when relevant. Compare the proposed approach with applicable `DECIDED` entries, public API
   compatibility, the core-vs-plugin boundary, correctness, bundle budgets and hot-path costs. In
   particular, preserve synchronous contracts: do not make a synchronous function asynchronous, defer
   its effects, or change its return timing without proving every affected caller and ordering contract
   remains correct. Prefer a solution that preserves the contract; if none is demonstrably safe, stop.
4. **Acceptance evidence.** State the intended behavior, minimal safe approach, affected contracts and
   regression tests needed to prove both the issue and preservation of existing behavior. If evidence
   is insufficient, the issue contradicts project direction, or no safe approach is established, the
   gate fails. Do not assign, branch, implement, commit, push or open a PR on the strength of assumptions.

**Failed gate → stop and involve the user.** Explain the evidence, what is unsafe or unverified, and
whether rephrasing, repurposing, further investigation or closing appears appropriate. Draft a factual
issue comment and ask the user for explicit permission to post it; `/next` alone does not authorize
comments. If permission is granted, post the approved comment; if declined or posting fails, report that
and stop. Ask the user to decide how to proceed; do not edit or close the issue without separate explicit
authorization. Do not automatically pick another issue or resume implementation while that decision is
unresolved.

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
If the branch base differs from the code used for the gate, repeat the affected reproduction and
contract checks on the new base; if the evidence no longer holds, follow the failed-gate path.

## 3. Implement (full delivery workflow)

Run delivery steps 1–6 exactly as written in `delivery-workflow.instructions.md`:

1. Read the knowledge files.
2. Implement.
3. Write and run the tests.
4. Gate with `bun run check` (see delivery Step 4: code-only changes do not build docs; local tests select changed/related files; Nx caching stays enabled).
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
**Exception: the bundle budget.** If the change does not fit, the cleanup needed to make it fit is part of
the issue. Follow `development-principles.instructions.md` → "Making Room in the Bundle": preserve all existing
functionality, do only what is needed, and list it in the PR. If it still does not fit, stop and ask the user.
If implementation or validation reveals that the repro, architectural assumptions or safe approach
were wrong, stop the workflow and return to the failed-gate path above instead of pushing a speculative fix.

## 4. Local QA

Run `/qa branch`: follow `.github/skills/qa/SKILL.md` with the argument `branch`, base `origin/main`, in fix
mode. If QA changed files, rerun `bun run check`; it selects code, docs, and formatting checks independently. Do not substitute the full CI gate locally. **All applicable local gates must be green before step 5.**
If a failure can't be fixed, stop and report. Never open a PR with red gates.

## 5. Commit, push, open the PR

1. Stage only this task's files: `git add <paths>`, never `git add -A`. Then make sure
   `git status --porcelain` shows nothing unrelated.
2. Make one commit with `git commit -F tmp/next-<n>-commit.txt`. Subject: `type(scope): description (#<n>)`,
   following the Commit Hygiene scope rules. Add a body if the change needs one. End with the
   `Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>` trailer.
3. Push the new branch with a plain push (no force): `git push -u origin <branch>`.
4. Verify the signature: `gh api repos/<owner>/<repo>/commits/<sha> --jq .commit.verification` must report
   `"verified": true` (delivery-workflow → "Signed commits"). Otherwise stop and report; do not open the PR.
5. Write `tmp/next-<n>-pr.md` with these sections:
   - **What / why.**
   - `Closes #<n>`.
   - **Validation**: the concrete commands and their results (tests passed, gates, QA findings fixed).
   - **Bundle cleanup** (only if some was needed): what changed, bytes saved, how behaviour was shown to be preserved.
   - **Out of scope / follow-ups.**
6. Open the PR as ready for review, not a draft:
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
   1. Gate with `bun run check` (only the applicable local code/docs checks).
   2. `git add <paths>`, then `git commit --amend --no-edit`.
   3. `git push --force-with-lease=<branch>:<sha before amend> origin HEAD:<branch>`.
   4. Verify the amended commit's signature as in step 5.4.
9. **Go to 6.**

**Termination.** Quit at step 7 when there are no threads. Also quit when every thread in a round was a
pushback that changed no code: re-reviewing an unchanged commit only re-litigates (same rule as `/qa-pr`).
Do not stop after a fixed number of rounds. Continue repeating the review loop until Copilot has no
unresolved threads. Follow `/qa-pr` for timeout handling and all other termination behavior.

## Final message

- The pick and why: the urgency table (issue, class, decisive modifiers), validation evidence and any
  issue whose priority label looks wrong. Any unavailable issues with their reason.
- Branch and PR URL; any follow-up issues filed.
- One line per review round (threads fixed / pushed back, pushed SHA) and the final review's verdict.
- The delivery self-audit (Rule 3). End with `📦 **Good commit point:** <subject>`, marked as already
  committed and pushed.

## Constraints

- Never merge, close, or approve the PR, and never change its draft state after creating it. Never push to `main`; never use a bare `--force`;
  never rewrite commits below the PR's single tip commit.
- No issue mutations except assigning the accepted, previously unassigned issue to the authenticated
  GitHub user as described in step 1, or actions separately authorized by the user. Filing new bug or
  perf issues is also allowed under the delivery-workflow standing consent.
- Scratch files (`next-*`, `pr*-threads.json`, `pr*-replies.json`) go in `tmp/` (gitignored).
- `gh`/`git` CLI only — never GitKraken MCP tools.
