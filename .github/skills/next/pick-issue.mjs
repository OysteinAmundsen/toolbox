#!/usr/bin/env node
//
// Pick the next open GitHub issue for the `/next` skill to implement.
//
// Ranking (best first): priority label (P1 / "priority: P1" … P3, unlabelled last),
// then kind (bug/fix → perf → enhancement/feat → other), then oldest issue number.
//
// Excluded from automatic picks (each candidate's reasons are shown with --list):
//   - labels: question, needs discussion, wontfix, duplicate, invalid, Idea
//   - assigned to someone other than the authenticated `gh` user
//   - future-major work (title starts with `v4:` etc.) — staged breaking changes
//   - "Blocked by #N" / "Depends on #N" in the body while #N is still open
//   - an open PR already closes it (`Closes/Fixes/Resolves #N`, `(#N)` in title, or N in the branch name)
//
// Usage:
//   bun .github/skills/next/pick-issue.mjs [<issue>] [--list] [--skip 12,34] [--repo owner/name]
//     <issue>      use this issue (explicit choice): exclusions become warnings; fails only if closed
//     --list       print every open issue, ranked, with its exclusion reasons
//     --skip a,b   exclude these numbers (e.g. issues rejected by the Step 0 evaluation)
//
// Exit 0 = pick printed as JSON. Exit 1 = nothing eligible / issue closed. Exit 2 = bad arguments.
// Requires: gh (authenticated), git. No jq needed.
import { execFileSync } from 'node:child_process';

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const gh = (args) => run('gh', args);

const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const flagValues = new Set([flag('--skip'), flag('--repo')].filter(Boolean));
const explicit = argv.find((a) => /^#?\d+$/.test(a) && !flagValues.has(a))?.replace('#', '');
const unknown = argv.filter((a) => a.startsWith('--') && !['--list', '--skip', '--repo'].includes(a));
if (unknown.length) {
  console.error('Usage: pick-issue.mjs [<issue>] [--list] [--skip 12,34] [--repo owner/name]');
  process.exit(2);
}
const repo =
  flag('--repo') ?? process.env.GH_REPO ?? JSON.parse(gh(['repo', 'view', '--json', 'nameWithOwner'])).nameWithOwner;
const skip = new Set((flag('--skip') ?? '').split(',').filter(Boolean).map(Number));
const me = gh(['api', 'user', '--jq', '.login']).trim();

const EXCLUDED_LABELS = new Set(['question', 'needs discussion', 'wontfix', 'duplicate', 'invalid', 'Idea']);
const FIELDS = 'number,title,labels,assignees,body,url,state';

const issues = JSON.parse(gh(['issue', 'list', '--repo', repo, '--state', 'open', '--limit', '300', '--json', FIELDS]));
const openNumbers = new Set(issues.map((i) => i.number));

// Issues an open PR already claims.
const claimed = new Map();
for (const pr of JSON.parse(
  gh(['pr', 'list', '--repo', repo, '--state', 'open', '--limit', '200', '--json', 'number,title,body,headRefName']),
)) {
  const refs = [
    ...`${pr.body ?? ''}`.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)/gi),
    ...pr.title.matchAll(/\(#(\d+)\)/g),
    ...pr.headRefName.matchAll(/(?:^|[/-])(\d+)(?=-|$)/g),
  ];
  for (const m of refs) claimed.set(Number(m[1]), pr.number);
}

// Remote branches that already mention an issue number (possible in-flight work; reported, not excluded).
const remoteBranches = run('git', ['branch', '-r', '--format=%(refname:short)'])
  .split('\n')
  .map((b) => b.trim())
  .filter(Boolean);

const labelsOf = (issue) => issue.labels.map((l) => l.name);

function priorityOf(labels) {
  let best = 4;
  for (const l of labels) {
    const m = /^(?:priority: )?P([123])$/.exec(l);
    if (m) best = Math.min(best, Number(m[1]));
  }
  return best;
}

function kindOf(title, labels) {
  if (labels.includes('bug') || /^fix\b/i.test(title)) return 0;
  if (/^perf\b/i.test(title)) return 1;
  if (labels.includes('enhancement') || /^feat\b/i.test(title)) return 2;
  return 3;
}

const TYPES = new Set(['fix', 'feat', 'perf', 'refactor', 'docs', 'test', 'chore', 'build', 'ci', 'style']);

function branchFor(issue, labels) {
  const m = /^(\w+)(?:\([^)]*\))?!?:\s*(.*)$/.exec(issue.title);
  const prefixed = m && TYPES.has(m[1].toLowerCase());
  const type = prefixed
    ? m[1].toLowerCase()
    : labels.includes('bug')
      ? 'fix'
      : labels.includes('documentation')
        ? 'docs'
        : 'feat';
  const words = (prefixed ? m[2] : issue.title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ');
  let slug = '';
  for (const w of words) {
    if (slug && slug.length + w.length + 1 > 40) break;
    slug = slug ? `${slug}-${w}` : w;
  }
  return `${type}/${issue.number}-${slug}`;
}

function evaluate(issue) {
  const labels = labelsOf(issue);
  const kindRank = kindOf(issue.title, labels);
  const reasons = [];
  const bad = labels.filter((l) => EXCLUDED_LABELS.has(l));
  if (bad.length) reasons.push(`label: ${bad.join(', ')}`);
  const assignees = issue.assignees.map((a) => a.login);
  if (assignees.length && !assignees.includes(me)) reasons.push(`assigned to ${assignees.join(', ')}`);
  if (/^v\d+\s*:/i.test(issue.title)) reasons.push('future major version (breaking) work');
  for (const m of `${issue.body ?? ''}`.matchAll(/\b(?:blocked by|depends on)\s+#(\d+)/gi)) {
    if (openNumbers.has(Number(m[1]))) reasons.push(`blocked by open #${m[1]}`);
  }
  if (claimed.has(issue.number)) reasons.push(`open PR #${claimed.get(issue.number)} already addresses it`);
  if (skip.has(issue.number)) reasons.push('skipped (--skip)');
  const issueRef = new RegExp(`(?:^|[/-])${issue.number}(?=-|$)`);
  return {
    number: issue.number,
    title: issue.title,
    url: issue.url,
    labels,
    priority: priorityOf(labels),
    kind: ['bug', 'perf', 'feature', 'other'][kindRank],
    kindRank,
    branch: branchFor(issue, labels),
    existingRemoteBranches: remoteBranches.filter((b) => issueRef.test(b.replace(/^origin\//, ''))),
    reasons,
  };
}

const publicView = ({ kindRank: _kindRank, reasons: _reasons, ...rest }) => rest;

if (explicit) {
  const issue = JSON.parse(gh(['issue', 'view', explicit, '--repo', repo, '--json', FIELDS]));
  if (issue.state !== 'OPEN') {
    console.error(`#${explicit} is ${issue.state.toLowerCase()}.`);
    process.exit(1);
  }
  const evaluated = evaluate(issue);
  console.log(JSON.stringify({ ...publicView(evaluated), warnings: evaluated.reasons }, null, 2));
  process.exit(0);
}

const ranked = issues
  .map(evaluate)
  .sort((a, b) => a.priority - b.priority || a.kindRank - b.kindRank || a.number - b.number);

if (argv.includes('--list')) {
  for (const c of ranked) {
    const status = c.reasons.length ? `SKIP (${c.reasons.join('; ')})` : 'eligible';
    console.log(`#${c.number}\tP${c.priority === 4 ? '-' : c.priority}\t${c.kind}\t${status}\t${c.title}`);
  }
  process.exit(ranked.some((c) => !c.reasons.length) ? 0 : 1);
}

const pick = ranked.find((c) => !c.reasons.length);
if (!pick) {
  console.error('No eligible open issue. Run with --list to see why each one was skipped.');
  process.exit(1);
}
console.log(JSON.stringify(publicView(pick), null, 2));
