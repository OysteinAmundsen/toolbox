/**
 * Backlog plumbing for the `/triage` skill: fetch, drift check and guarded label apply.
 *
 * Usage (from repo root; all output goes to `--dir`, default `tmp/triage`, which is gitignored):
 *   bun .github/skills/triage/scripts/triage.ts fetch [--full]
 *       Checks P1/P2/P3 exist, fetches every open issue (all pages, PRs excluded) and writes
 *       snapshot.json plus bodies-NN.md reading chunks (each ≤18 kB, so `view` never truncates).
 *       Bodies are condensed: code blocks, <sub> footers and proposal/API/alternatives/verification
 *       sections are dropped. Pass --full to keep every section.
 *   bun .github/skills/triage/scripts/triage.ts drift
 *       Re-fetches and compares against snapshot.json (added, closed, updated_at, priority labels).
 *       Exit 1 when anything drifted.
 *   bun .github/skills/triage/scripts/triage.ts apply [--plan tmp/triage/plan.json] [--dry-run]
 *       plan.json: [{ "number": 827, "to": "P1", "reason": "..." }]. Per issue: re-read, stop on any
 *       conflict with the snapshot, edit (adds `to`, removes every other canonical/legacy priority
 *       label), then verify the labels. Exit 2 on conflict, 3 on edit/verify failure.
 *
 * Common flags: --dir <path> (default tmp/triage), --repo owner/name (default: current gh repo).
 * Requires an authenticated `gh`. Never pipe this through `tail`/`head` (see copilot-instructions).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

type Priority = 'P1' | 'P2' | 'P3';
const CANONICAL: readonly string[] = ['P1', 'P2', 'P3'];
const isPriorityLabel = (l: string): boolean => CANONICAL.includes(l) || /^priority: P\d$/.test(l);

interface ApiIssue {
  number: number;
  title: string;
  state: string;
  updated_at: string;
  labels: { name: string }[];
  assignees: { login: string }[];
  comments: number;
  body: string | null;
  pull_request?: unknown;
}

interface SnapshotIssue {
  number: number;
  title: string;
  state: string;
  updatedAt: string;
  labels: string[];
  assignees: string[];
  comments: number;
  body: string;
}

interface PlanEntry {
  number: number;
  to: Priority;
  reason?: string;
}

const argv = process.argv.slice(2);
const command = argv[0];
const flag = (name: string): boolean => argv.includes(name);
const opt = (name: string, fallback: string): string => {
  const i = argv.indexOf(name);
  return i !== -1 && argv[i + 1] ? argv[i + 1] : fallback;
};
const dir = opt('--dir', 'tmp/triage');
const snapshotPath = join(dir, 'snapshot.json');

const gh = (args: string[]): string => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const repo = opt('--repo', '') || gh(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']).trim();

const toSnapshot = (i: ApiIssue): SnapshotIssue => ({
  number: i.number,
  title: i.title,
  state: i.state,
  updatedAt: i.updated_at,
  labels: i.labels.map((l) => l.name),
  assignees: i.assignees.map((a) => a.login),
  comments: i.comments,
  body: i.body ?? '',
});

const priorities = (labels: string[]): string[] => labels.filter(isPriorityLabel).sort();
const others = (labels: string[]): string[] => labels.filter((l) => !isPriorityLabel(l)).sort();
const same = (a: string[], b: string[]): boolean => a.join('\n') === b.join('\n');

function fetchOpenIssues(): SnapshotIssue[] {
  // `--paginate --slurp` yields an array of pages; a failed page makes gh exit non-zero (execFileSync throws).
  const pages: unknown = JSON.parse(
    gh(['api', `repos/${repo}/issues?state=open&per_page=100`, '--paginate', '--slurp']),
  );
  if (!Array.isArray(pages) || !pages.every((p) => Array.isArray(p))) {
    throw new Error('Unexpected paginated response shape');
  }
  return (pages as ApiIssue[][])
    .flat()
    .filter((i) => i.pull_request === undefined)
    .map(toSnapshot);
}

const readIssue = (n: number): SnapshotIssue =>
  toSnapshot(JSON.parse(gh(['api', `repos/${repo}/issues/${n}`])) as ApiIssue);

function loadSnapshot(): SnapshotIssue[] {
  if (!existsSync(snapshotPath)) throw new Error(`${snapshotPath} not found — run \`fetch\` first`);
  return JSON.parse(readFileSync(snapshotPath, 'utf8')) as SnapshotIssue[];
}

const DROP_SECTION =
  /^(proposed (fix|solution)|api design.*|alternatives considered|verification|suggested fix|fix direction|constraints.*|environment)$/i;

function condense(body: string): string {
  const b = body.replace(/```[\s\S]*?```/g, '[code]').replace(/<sub>[\s\S]*?<\/sub>/g, '');
  const [preamble, ...sections] = b.split(/^#{2,3} +/m);
  const kept = sections.filter((s) => !DROP_SECTION.test(s.split('\n', 1)[0].trim())).map((s) => `## ${s}`);
  return [preamble, ...kept]
    .join('\n')
    .replace(/\n\s*\n+/g, '\n')
    .replace(/\n---/g, '')
    .trim();
}

function tally(issues: SnapshotIssue[]): Record<string, number> {
  const t: Record<string, number> = {};
  for (const i of issues) {
    const p = priorities(i.labels);
    const key = p.length === 0 ? 'none' : p.join('+');
    t[key] = (t[key] ?? 0) + 1;
  }
  return t;
}

function cmdFetch(): void {
  const labelList = gh(['label', 'list', '--repo', repo, '--limit', '1000', '--json', 'name', '--jq', '.[].name']);
  const labels = new Set(labelList.split(/\r?\n/));
  const missing = CANONICAL.filter((l) => !labels.has(l));
  if (missing.length) {
    console.error(`Missing labels: ${missing.join(', ')} — stop; do not create labels.`);
    process.exit(1);
  }
  const issues = fetchOpenIssues();
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) if (/^bodies-\d+\.md$/.test(f)) rmSync(join(dir, f));
  writeFileSync(snapshotPath, JSON.stringify(issues, null, 1));

  const full = flag('--full');
  const chunks: string[] = [];
  let current = '';
  for (const i of issues) {
    const body = full ? i.body.replace(/\n\s*\n+/g, '\n') : condense(i.body);
    const entry = `=== #${i.number} [${i.labels.join(',')}] ${i.title}\n${body}\n\n`;
    if (current && Buffer.byteLength(current + entry) > 18_000) {
      chunks.push(current);
      current = '';
    }
    current += entry;
  }
  if (current) chunks.push(current);
  chunks.forEach((c, idx) => writeFileSync(join(dir, `bodies-${String(idx + 1).padStart(2, '0')}.md`), c));

  console.log(`repo ${repo}: ${issues.length} open issues → ${snapshotPath}, ${chunks.length} body chunks in ${dir}`);
  for (const i of issues) {
    console.log(`#${i.number} | ${i.title} | ${i.labels.join(',')} | a:${i.assignees.join(',')} | c:${i.comments}`);
  }
  console.log('priority tally:', JSON.stringify(tally(issues)));
}

function cmdDrift(): void {
  const before = new Map(loadSnapshot().map((i) => [i.number, i]));
  const now = new Map(fetchOpenIssues().map((i) => [i.number, i]));
  const added = [...now.keys()].filter((n) => !before.has(n));
  const closed = [...before.keys()].filter((n) => !now.has(n));
  const changed = [...before.values()].filter((b) => {
    const n = now.get(b.number);
    return n !== undefined && (n.updatedAt !== b.updatedAt || !same(priorities(n.labels), priorities(b.labels)));
  });
  const fmt = (ns: number[]): string => ns.map((n) => `#${n}`).join(' ') || '-';
  console.log(`added: ${fmt(added)}`);
  console.log(`closed: ${fmt(closed)}`);
  console.log(`changed: ${fmt(changed.map((i) => i.number))}`);
  if (added.length || closed.length || changed.length) {
    console.log('Drift detected — reassess the affected issues and re-confirm the plan before applying.');
    process.exit(1);
  }
  console.log('No drift.');
}

function cmdApply(): void {
  const planPath = opt('--plan', join(dir, 'plan.json'));
  const dryRun = flag('--dry-run');
  const plan = JSON.parse(readFileSync(planPath, 'utf8')) as PlanEntry[];
  const snap = new Map(loadSnapshot().map((i) => [i.number, i]));

  for (const p of plan) {
    const s = snap.get(p.number);
    if (!CANONICAL.includes(p.to)) throw new Error(`#${p.number}: invalid target ${String(p.to)}`);
    if (!s) throw new Error(`#${p.number} is not in the snapshot`);
    if (same(priorities(s.labels), [p.to])) throw new Error(`#${p.number} is already ${p.to}; drop it from the plan`);
  }

  const verified: number[] = [];
  const stop = (msg: string, code: number): never => {
    console.error(msg);
    console.error(`Verified before stopping (${verified.length}): ${verified.map((n) => `#${n}`).join(' ') || '-'}`);
    process.exit(code);
  };

  for (const p of plan) {
    const s = snap.get(p.number) as SnapshotIssue;
    const cur = readIssue(p.number);
    if (cur.state !== 'open' || cur.updatedAt !== s.updatedAt || !same(priorities(cur.labels), priorities(s.labels))) {
      stop(
        `CONFLICT #${p.number}: state=${cur.state} updated_at=${cur.updatedAt} (snapshot ${s.updatedAt}) ` +
          `priority=[${priorities(cur.labels).join(', ')}] (snapshot [${priorities(s.labels).join(', ')}])`,
        2,
      );
    }
    const args = ['issue', 'edit', String(p.number), '--repo', repo];
    if (!cur.labels.includes(p.to)) args.push('--add-label', p.to);
    for (const l of priorities(cur.labels).filter((x) => x !== p.to)) args.push('--remove-label', l);
    if (dryRun) {
      console.log(`[dry-run] gh ${args.map((a) => (a.includes(' ') ? `'${a}'` : a)).join(' ')}`);
      continue;
    }
    try {
      gh(args);
    } catch (e) {
      stop(`EDIT FAILED #${p.number}: ${(e as Error).message}`, 3);
    }
    const after = readIssue(p.number);
    if (!same(priorities(after.labels), [p.to]) || !same(others(after.labels), others(cur.labels))) {
      stop(`VERIFY FAILED #${p.number}: labels now [${after.labels.join(', ')}]`, 3);
    }
    verified.push(p.number);
    console.log(`#${p.number}: [${priorities(cur.labels).join(', ') || 'none'}] → ${p.to} ✓`);
  }
  console.log(dryRun ? `Dry run OK: ${plan.length} edits checked.` : `Applied and verified ${verified.length} edits.`);
}

switch (command) {
  case 'fetch':
    cmdFetch();
    break;
  case 'drift':
    cmdDrift();
    break;
  case 'apply':
    cmdApply();
    break;
  default:
    console.error('Usage: triage.ts <fetch|drift|apply> [--dir d] [--repo o/n] [--full] [--plan file] [--dry-run]');
    process.exit(1);
}
