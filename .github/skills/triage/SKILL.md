---
name: triage
description: Use when asked to triage, prioritize, or reprioritize all open GitHub issues, especially when the backlog or its relative urgency has changed.
disable-model-invocation: true
---

# Triage open issues

Invoke `/triage` to reassess the entire open backlog. Priority expresses **what to work on next in the
current backlog**, not a permanent severity classification. Reconsider existing labels on every run.

**Helper script:** [`scripts/triage.ts`](scripts/triage.ts) implements the mechanical parts of steps 1
and 4 (fetch, drift check, guarded apply). It writes to `tmp/triage/` (gitignored) and needs only an
authenticated `gh`. The judgement in steps 2 and 3 stays with you.

## 1. Gather the backlog

Confirm the target repository with `gh repo view --json nameWithOwner` and authenticate with
`gh auth status`. List the repository labels with `gh label list --limit 1000`; ensure `P1`, `P2`,
and `P3` exist. If a label is missing, stop and report it; do not create labels.

Retrieve every page, including issue bodies and labels:

```bash
gh api 'repos/{owner}/{repo}/issues?state=open&per_page=100' --paginate --slurp
```

The result is an array of pages. Flatten the pages and exclude objects with a `pull_request` property:
the REST issues endpoint includes pull requests. Save the full snapshot in the session workspace if
needed for batching; do not truncate to a fixed issue count. If retrieval fails or any page is missing,
stop without changing labels. Read every issue's title, body, and labels; inspect comments or linked
issues when needed to resolve impact, evidence, status, or dependencies. Do not treat `/next`'s picker
as the complete backlog: it has a fixed limit and excludes issues from selection.

```bash
bun .github/skills/triage/scripts/triage.ts fetch   # add --full to keep every body section
```

This checks the three labels, then fetches every page and excludes PRs. It writes `snapshot.json` and
prints one line per issue with a priority tally. It also writes the bodies to `bodies-NN.md` chunks
(≤18 kB each, so `view` never truncates); read every chunk. Condensed mode drops code blocks, footers and
proposal/API/alternatives/verification sections, which is enough to judge impact. Re-read with `--full`
or `gh issue view` when the evidence is in a dropped section.

## 2. Evaluate and compare

Classify every open issue, including assigned, blocked, discussion, and already-labelled issues. Keep
an assessment per issue with its number, old priority labels, proposed priority, and brief reason.
Assess the evidence, not just keywords or existing labels. Compare all issues before assigning tiers:

| Factor   | Considerations                                                                                                                                     |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Impact   | Confirmed security exposure, data loss/corruption, broken functionality or accessibility, then degraded behavior and cosmetic or maintenance work. |
| Reach    | Default paths, affected users and versions, frequency, available workarounds, and whether a regression is released.                                |
| Evidence | Reproduction, severity and confidence; an unverified security keyword alone is not proof. Note uncertainty rather than inventing facts.            |
| Timing   | Open dependencies, blockers, urgency, and work already underway affect what can usefully be tackled next.                                          |

- **P1:** the most urgent issues in the current backlog; address first.
- **P2:** important work below the current P1 group.
- **P3:** lower-urgency work relative to the rest.

There are **no caps, quotas, or required counts** for any tier. Empty tiers are valid; group similarly
urgent issues together rather than splitting ties artificially. When only formerly P3 issues remain,
promote the most important remaining work where appropriate. When a more severe issue arrives,
recompare the whole backlog and demote earlier P1/P2 issues if their relative urgency warrants it;
do not automatically demote an independently critical issue. A confirmed serious security flaw
normally outranks cosmetic work. Never use P0 or any label outside P1/P2/P3.

Treat `priority: P1`, `priority: P2`, and `priority: P3` as legacy priority labels. The target state
is exactly one canonical `P1`, `P2`, or `P3` label per open issue, with no legacy priority labels;
keep all unrelated labels unchanged. If evidence is insufficient, make the best supported assessment
and flag uncertainty in the report.

## 3. Preview and obtain consent

Present the full proposed change list, including each issue's old and new priority and a concise
reason; include initial and proposed tier counts, unchanged count, and uncertain assessments. Do not
expose sensitive security details in the report. Write the changes to `tmp/triage/plan.json` as
`[{ "number": 827, "to": "P1", "reason": "…" }]` (changed issues only; no-op entries are rejected).
Ask for explicit approval to update **those issue labels** before any GitHub mutation. If approval is declined or not provided, stop with the proposal;
invoking `/triage` alone does not authorize remote writes.

## 4. Apply and verify

After approval, re-fetch the open backlog and compare issue numbers, `updated_at`, state, and priority
labels with the assessed snapshot. If issues were added, closed, or changed, reassess affected issues
and the relative ranking, present the revised plan, and obtain approval again. If this check fails,
stop without applying changes.

For each approved change, re-read the issue immediately before editing. If it is closed or differs
from the checked snapshot, stop and report the conflict rather than overwriting another person's work.
Use `gh issue edit <number> --add-label P2 --remove-label P1` with the actual desired and obsolete
labels; omit flags that are not needed and remove every conflicting canonical or legacy priority
label. Never remove unrelated labels. Verify the resulting labels after each edit.

```bash
bun .github/skills/triage/scripts/triage.ts drift                # exit 1 = reassess + re-approve
bun .github/skills/triage/scripts/triage.ts apply --dry-run      # optional: preview gh commands
bun .github/skills/triage/scripts/triage.ts apply                # exit 2 = conflict, 3 = edit/verify failed
```

`apply` performs the per-issue re-read, conflict stop, edit and label verification described above.
It prints the verified issues before any stop. A run of 36 edits takes a few minutes, so start it in
the background.

If an edit or verification fails, stop and report the issue, error, and which changes were already
verified; do not claim success or blindly retry. On success, report counts, the changes and reasons,
and any uncertainty. Do not comment, assign, close, or otherwise modify issues.
