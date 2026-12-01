# `/next` Unlimited Copilot Review Loop

## Goal

Align `/next` Copilot review behavior exactly with `/qa-pr`:

- Do not stop after a fixed number of review rounds.
- Continue requesting reviews and handling threads until Copilot has no unresolved comments.
- Preserve `/qa-pr` timeout, pushback-only, gate, amend, and force-with-lease behavior.

## Scope

Update only `.github/skills/next/SKILL.md`.

No scripts, tests, or runtime code are required.

## Required behavior

Replace the `/next` review-loop section's `Hard cap: 5 rounds` rule with the `/qa-pr`
review-loop contract:

- Request and wait for Copilot review of the current tip.
- On `TIMEOUT`, run the wait once more without `--request`, then stop and report.
- Fetch unresolved threads.
- Quit when there are no unresolved threads or the review only contains a summary/no inline threads.
- Triage all threads with the `/qa-pr` valid / partially valid / wrong rules.
- Fix valid changes and reply/resolve every thread.
- If code changed, pass the affected gates, amend only the tip, force-with-lease push, and
  request another review.
- Quit after a round in which every thread is a no-code pushback.
- Re-review indefinitely until one of the `/qa-pr` termination conditions is reached.

## Explicitly unchanged

- `/next` issue selection and branch rules.
- `/next` implementation, QA, commit, and PR rules.
- `/qa-pr` script names and remote-write constraints.
- No merge, close, approval, or draft-state changes.
