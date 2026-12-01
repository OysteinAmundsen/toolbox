#!/usr/bin/env node
//
// Build the urgency shortlist the `/next` skill evaluates before picking an issue.
//
// The script does not decide. It filters out ineligible issues, computes objective urgency signals and
// pre-sorts the candidates. The agent then reads the shortlist and picks the most urgent one with the
// rubric in SKILL.md ("Urgency evaluation").
//
// Signals per issue:
//   priority     P1 / "priority: P1" … P3 label (4 = unlabelled)
//   security     title/Summary or Description mentions XSS, injection, sanitizer, javascript: URLs, …
//   regression   title/Summary or Description/Actual says it regressed or used to work
//   dependents   open issues whose body says "Blocked by #N" / "Depends on #N" for this issue
//   external     reported by someone other than the repo owner, the gh user or a bot
//   engagement   positive reactions + comments
//   blast        core / adapter / plugin, from the title scope (or the Core label)
//   confidence   from an audit footer ("Audit assessment: fix / P1 / high"); null when absent
//
// Pre-sort (best first): priority, security, regression, external, dependents, engagement,
// kind (bug → perf → feature → other), blast (core → adapter → plugin), confidence, oldest.
//
// Shortlist: the eligible issues of the best priority tier (capped by --limit), plus eligible
// security/regression issues from lower tiers, which the rubric may promote.
//
// Excluded (each candidate's reasons are shown with --list):
//   - labels: question, needs discussion, wontfix, duplicate, invalid, Idea
//   - an audit footer saying the issue needs a design decision
//   - assigned to someone other than the authenticated `gh` user
//   - future-major work (title starts with `v4:` etc.) — staged breaking changes
//   - "Blocked by #N" / "Depends on #N" in the body while #N is still open
//   - an open PR already closes it (`Closes/Fixes/Resolves #N`, `(#N)` in title, or N in the branch name)
//
// Usage:
//   bun .github/skills/next/pick-issue.mjs [<issue>] [--list] [--limit 20] [--skip 12,34] [--repo owner/name]
//     (no issue)   print the shortlist as JSON
//     <issue>      use this issue (explicit choice): exclusions become warnings; fails only if closed
//     --list       print every open issue, pre-sorted, with signals and exclusion reasons
//     --limit N    shortlist size for the best tier (default 20)
//     --skip a,b   exclude these numbers (e.g. issues rejected by the Step 0 evaluation)
//
// Exit 0 = JSON printed. Exit 1 = nothing eligible / issue closed. Exit 2 = bad arguments.
// Requires: gh (authenticated), git. No jq needed.
import { execFileSync } from 'node:child_process';

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const gh = (args) => run('gh', args);

const USAGE = 'Usage: pick-issue.mjs [<issue>] [--list] [--limit 20] [--skip 12,34] [--repo owner/name]';
const VALUE_FLAGS = ['--skip', '--repo', '--limit'];
const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const flagValueIndexes = new Set();
for (let i = 0; i < argv.length; i++) {
  if (VALUE_FLAGS.includes(argv[i]) && i + 1 < argv.length) flagValueIndexes.add(i + 1);
}
const explicitIndex = argv.findIndex((a, i) => /^#?\d+$/.test(a) && !flagValueIndexes.has(i));
const explicit = explicitIndex >= 0 ? argv[explicitIndex].replace('#', '') : undefined;
const unknown = argv.filter((a) => a.startsWith('--') && ![...VALUE_FLAGS, '--list'].includes(a));
const limit = Number(flag('--limit') ?? 20);
if (unknown.length || !Number.isInteger(limit) || limit < 1) {
  console.error(USAGE);
  process.exit(2);
}
const repo =
  flag('--repo') ?? process.env.GH_REPO ?? JSON.parse(gh(['repo', 'view', '--json', 'nameWithOwner'])).nameWithOwner;
const owner = repo.split('/')[0];
const skip = new Set((flag('--skip') ?? '').split(',').filter(Boolean).map(Number));
const me = gh(['api', 'user', '--jq', '.login']).trim();

const EXCLUDED_LABELS = new Set(['question', 'needs discussion', 'wontfix', 'duplicate', 'invalid', 'Idea']);
const FIELDS = 'number,title,labels,assignees,body,url,state,author,reactionGroups,comments';
const NEGATIVE_REACTIONS = new Set(['THUMBS_DOWN', 'CONFUSED']);
const SECURITY_RE =
  /\bxss\b|\bsecurity\b|\bvulnerab|\binjection\b|javascript:|prototype[- ]pollution|\bcsp\b|\bsanitiz|\bunescaped\b/i;
const REGRESSION_RE = /\bregress(?:ion|ed|es)?\b|\bused to work\b|\bworked (?:in|before)\b|\bbroke (?:in|since)\b/i;
const DEPENDS_RE = /\b(?:blocked by|depends on)\s+#(\d+)/gi;
const CONFIDENCE_RANK = { high: 0, 'medium-high': 1, medium: 2, 'low-medium': 3, low: 4 };

const issues = JSON.parse(gh(['issue', 'list', '--repo', repo, '--state', 'open', '--limit', '300', '--json', FIELDS]));
const openNumbers = new Set(issues.map((i) => i.number));

// Open issues that are blocked by each issue: fixing it unblocks them.
const dependents = new Map();
for (const issue of issues) {
  for (const m of `${issue.body ?? ''}`.matchAll(DEPENDS_RE)) {
    const n = Number(m[1]);
    dependents.set(n, (dependents.get(n) ?? 0) + 1);
  }
}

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

function blastOf(title, labels) {
  const scope = /^\w+\(([^)]*)\)/.exec(title)?.[1] ?? '';
  const parts = scope.split('/');
  if (labels.includes('Core') || parts.includes('grid')) return 'core';
  if (parts.some((p) => /^grid-(?:angular|react|vue)$/.test(p))) return 'adapter';
  return scope ? 'plugin' : 'unknown';
}

/** Text of a `## Heading` section, whitespace-collapsed and optionally truncated. */
function section(body, heading, max = 400) {
  const chunk = `\n${body ?? ''}`.split(/\n## /).find((s) => s.toLowerCase().startsWith(heading));
  if (!chunk) return null;
  const text = chunk
    .slice(chunk.indexOf('\n') + 1)
    .split(/\n---/)[0]
    .replace(/\s+/g, ' ')
    .trim();
  return max != null && text.length > max ? `${text.slice(0, max)}…` : text;
}

function auditOf(body) {
  const line = /Audit assessment:[^\n<]*/.exec(body ?? '')?.[0];
  if (!line) return { confidence: null, needsDecision: false };
  const confidence = /\/\s*P\d[^/]*\/\s*([a-z]+(?:-[a-z]+)?)/i.exec(line)?.[1]?.toLowerCase() ?? null;
  return { confidence, needsDecision: /design decision/i.test(line) };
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
  const summaryFull = section(issue.body, 'summary', null) ?? section(issue.body, 'description', null);
  const actualFull = section(issue.body, 'actual', null);
  const summary = section(issue.body, 'summary') ?? section(issue.body, 'description');
  const actual = section(issue.body, 'actual');
  const audit = auditOf(issue.body);
  const author = issue.author?.login ?? '';
  const signals = {
    security: SECURITY_RE.test(`${issue.title}\n${summaryFull ?? ''}`),
    regression: REGRESSION_RE.test(`${issue.title}\n${summaryFull ?? ''}\n${actualFull ?? ''}`),
    dependents: dependents.get(issue.number) ?? 0,
    external: !!author && !issue.author?.is_bot && author !== owner && author !== me,
    engagement:
      (issue.reactionGroups ?? [])
        .filter((g) => !NEGATIVE_REACTIONS.has(g.content))
        .reduce((sum, g) => sum + (g.users?.totalCount ?? 0), 0) + (issue.comments?.length ?? 0),
    blast: blastOf(issue.title, labels),
    confidence: audit.confidence,
  };

  const reasons = [];
  const bad = labels.filter((l) => EXCLUDED_LABELS.has(l));
  if (bad.length) reasons.push(`label: ${bad.join(', ')}`);
  if (audit.needsDecision) reasons.push('audit: needs a design decision');
  const assignees = issue.assignees.map((a) => a.login);
  if (assignees.length && !assignees.includes(me)) reasons.push(`assigned to ${assignees.join(', ')}`);
  if (/^v\d+\s*:/i.test(issue.title)) reasons.push('future major version (breaking) work');
  for (const m of `${issue.body ?? ''}`.matchAll(DEPENDS_RE)) {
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
    signals,
    summary,
    actual,
    branch: branchFor(issue, labels),
    existingRemoteBranches: remoteBranches.filter((b) => issueRef.test(b.replace(/^origin\//, ''))),
    reasons,
  };
}

const BLAST_RANK = { core: 0, adapter: 1, unknown: 1, plugin: 2 };
const flagRank = (b) => (b ? 0 : 1);
const confidenceRank = (c) => (c == null ? 1 : (CONFIDENCE_RANK[c] ?? 2));

function compare(a, b) {
  const s = a.signals;
  const t = b.signals;
  return (
    a.priority - b.priority ||
    flagRank(s.security) - flagRank(t.security) ||
    flagRank(s.regression) - flagRank(t.regression) ||
    flagRank(s.external) - flagRank(t.external) ||
    t.dependents - s.dependents ||
    t.engagement - s.engagement ||
    a.kindRank - b.kindRank ||
    BLAST_RANK[s.blast] - BLAST_RANK[t.blast] ||
    confidenceRank(s.confidence) - confidenceRank(t.confidence) ||
    a.number - b.number
  );
}

const publicView = ({ kindRank: _kindRank, reasons: _reasons, ...rest }) => rest;

function signalTags({ security, regression, dependents: deps, external, engagement, blast, confidence }) {
  return [
    security && 'SECURITY',
    regression && 'regression',
    deps && `unblocks ${deps}`,
    external && 'external',
    engagement && `+${engagement}`,
    blast,
    confidence && `conf:${confidence}`,
  ]
    .filter(Boolean)
    .join(' ');
}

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

const ranked = issues.map(evaluate).sort(compare);

if (argv.includes('--list')) {
  for (const c of ranked) {
    const status = c.reasons.length ? `SKIP (${c.reasons.join('; ')})` : 'eligible';
    const p = c.priority === 4 ? 'P-' : `P${c.priority}`;
    console.log(`#${c.number}\t${p}\t${c.kind}\t[${signalTags(c.signals)}]\t${status}\t${c.title}`);
  }
  process.exit(ranked.some((c) => !c.reasons.length) ? 0 : 1);
}

const eligible = ranked.filter((c) => !c.reasons.length);
if (!eligible.length) {
  console.error('No eligible open issue. Run with --list to see why each one was skipped.');
  process.exit(1);
}
const tier = eligible[0].priority;
const inTier = eligible.filter((c) => c.priority === tier);
const promotable = eligible.filter((c) => c.priority > tier && (c.signals.security || c.signals.regression));
const shortlistedInTier = inTier.slice(0, limit).length;
console.log(
  JSON.stringify(
    {
      tier: tier === 4 ? 'unprioritised' : `P${tier}`,
      eligibleInTier: inTier.length,
      shortlistedInTier,
      shortlist: [...inTier.slice(0, limit), ...promotable].map(publicView),
    },
    null,
    2,
  ),
);
