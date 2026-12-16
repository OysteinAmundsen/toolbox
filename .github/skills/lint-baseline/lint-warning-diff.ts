/**
 * Compare a project's ESLint warnings against the pre-change baseline.
 *
 * `bun nx lint` exits 0 as long as there are no *errors*, so a refactor can
 * silently add warnings (dead imports, new `any`) and still look green. This
 * lints the current tree, lints `HEAD` in a temporary detached worktree, and
 * reports the delta.
 *
 * The baseline never uses `git stash`: the stash stack is shared by every
 * worktree of the repo, so restoring "our" entry races with other sessions
 * (#1031). The user's working tree is never modified.
 *
 * Usage:
 *   bun .github/skills/lint-baseline/lint-warning-diff.ts <project> [<project> ...]
 */
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdtempSync, realpathSync, rmdirSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// eslint-disable-next-line no-control-regex -- stripping real ANSI escape codes from Nx output
const ANSI = /\x1b\[[0-9;]*m/g;

/** ESLint stylish output: a bare file path, then indented `line:col rule` rows. */
const FILE_LINE = /^(?:[A-Za-z]:\\|\/).*$/;
const STREAM_PREFIX = /^([\w@.-]+): /;
const WARNING_LINE = /^\s+\d+:\d+\s+warning\s+(.*?)\s{2,}([\w@/-]+)\s*$/;
/** Rule ID optional: parse errors (`12:1  error  Parsing error: '}' expected`) carry none. */
const ERROR_LINE = /^\s+\d+:\d+\s+error\s+(.*?)(?:\s{2,}([\w@/-]+))?\s*$/;

type Counts = Map<string, number>;

/** Lint errors seen by the last `parse()` call — a warnings-only diff would otherwise report them as green. */
let errors: string[] = [];

function git(...args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

function lint(projects: string[], cwd: string): string {
  try {
    // `stream` — Nx's default (condensed) style drops the ESLint report of a task
    // that exits 0, so warnings-only runs would parse as zero warnings.
    return execFileSync(
      'bun',
      ['nx', 'run-many', '-t', 'lint', `--projects=${projects.join(',')}`, '--skip-nx-cache', '--output-style=stream'],
      // No daemon: the baseline worktree is a separate workspace root and would spawn its own.
      { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, NX_DAEMON: 'false' } },
    );
  } catch (err) {
    // Non-zero exit means lint *errors* exist; the output is still parseable.
    const e = err as { stdout?: string; stderr?: string };
    return `${e.stdout ?? ''}${e.stderr ?? ''}`;
  }
}

/** Forward slashes, and case-folded on Windows, so paths from both trees compare equal. */
function normalizePath(path: string): string {
  const slashed = path.replace(/\\/g, '/');
  return process.platform === 'win32' ? slashed.toLowerCase() : slashed;
}

/**
 * Key on root-relative file + rule + message rather than line:col — line numbers
 * drift as code moves, which would report every shifted warning as a false change,
 * and the two passes run in different worktree roots.
 *
 * Stream output prefixes every line with `<project>: ` and parallel lint tasks
 * interleave, so the "current file" is tracked PER PROJECT — a single cursor
 * would attribute project A's warning to project B's file header that landed
 * in between, and different interleavings would show up as false diffs.
 */
function parse(output: string, root: string): Counts {
  const rootPrefix = `${normalizePath(root).replace(/\/$/, '')}/`;
  const counts: Counts = new Map();
  const currentFile = new Map<string, string>();
  errors = [];
  for (const raw of output.replace(ANSI, '').split(/\r?\n/)) {
    const trimmed = raw.trimEnd();
    const prefix = STREAM_PREFIX.exec(trimmed);
    const project = prefix?.[1] ?? '';
    const line = prefix ? trimmed.slice(prefix[0].length) : trimmed;
    if (FILE_LINE.test(line)) {
      const file = line.replace(/\\/g, '/');
      currentFile.set(project, normalizePath(file).startsWith(rootPrefix) ? file.slice(rootPrefix.length) : file);
      continue;
    }
    const file = currentFile.get(project);
    const error = ERROR_LINE.exec(line);
    if (error && file) errors.push(`  ${file}\n    ${error[2] ?? '(no rule)'} — ${error[1]}`);
    const match = WARNING_LINE.exec(line);
    if (!match || !file) continue;
    const key = `${file}\u0000${match[2]}\u0000${match[1]}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function total(counts: Counts): number {
  let sum = 0;
  for (const n of counts.values()) sum += n;
  return sum;
}

function report(before: Counts, after: Counts): number {
  const keys = new Set([...before.keys(), ...after.keys()]);
  const added: string[] = [];
  const removed: string[] = [];

  for (const key of keys) {
    const delta = (after.get(key) ?? 0) - (before.get(key) ?? 0);
    if (delta === 0) continue;
    const [file, rule, message] = key.split('\u0000');
    const short = file.replace(/^.*?\/(libs|apps|demos|tools|e2e)\//, '$1/');
    const entry = `  ${short}\n    ${Math.abs(delta)}× ${rule} — ${message}`;
    (delta > 0 ? added : removed).push(entry);
  }

  console.log(`\nbaseline: ${total(before)} warnings → current: ${total(after)} warnings\n`);
  if (added.length) console.log(`NEW (${added.length}):\n${added.join('\n')}\n`);
  if (removed.length) console.log(`FIXED (${removed.length}):\n${removed.join('\n')}\n`);
  if (!added.length && !removed.length) console.log('No warning changes.\n');
  return added.length;
}

const projects = process.argv.slice(2).filter((a) => !a.startsWith('-'));
if (projects.length === 0) {
  console.error('Usage: bun .github/skills/lint-baseline/lint-warning-diff.ts <project> [<project> ...]');
  process.exit(2);
}

if (git('status', '--porcelain').length === 0) {
  console.error('Working tree is clean — nothing to compare against the baseline.');
  process.exit(0);
}

const root = git('rev-parse', '--show-toplevel');

console.log(`Linting current tree (${projects.join(', ')})…`);
const after = parse(lint(projects, root), root);
const currentErrors = errors;

function isLink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

/** Unlink without following: a recursive delete through the link would wipe the real `node_modules`. */
function removeLink(path: string): void {
  try {
    unlinkSync(path);
  } catch {
    if (isLink(path)) rmdirSync(path);
  }
}

// Canonical path: ESLint reports real paths, and the OS temp dir can be a symlink
// (macOS `/var` → `/private/var`) or an 8.3 short name on Windows.
const tempDir = realpathSync.native(mkdtempSync(join(tmpdir(), 'lint-baseline-')));
const baseline = join(tempDir, 'wt');
const nodeModules = join(baseline, 'node_modules');
git('-C', root, 'worktree', 'add', '--detach', '--quiet', baseline, 'HEAD');

let before: Counts;
try {
  // 'junction' needs no admin rights on Windows; other platforms ignore the type.
  symlinkSync(join(root, 'node_modules'), nodeModules, 'junction');
  console.log('Linting baseline (HEAD, temporary worktree)…');
  before = parse(lint(projects, baseline), baseline);
} finally {
  removeLink(nodeModules);
  if (isLink(nodeModules) || existsSync(nodeModules)) {
    console.error(
      `\n!! Could not unlink ${nodeModules}. Remove that link, then run: git worktree remove --force ${baseline}\n`,
    );
    process.exit(1);
  }
  try {
    git('-C', root, 'worktree', 'remove', '--force', baseline);
    rmdirSync(tempDir);
  } catch {
    console.error(`\n!! Could not remove the baseline worktree. Run: git worktree remove --force ${baseline}\n`);
  }
}

const added = report(before, after);
if (currentErrors.length)
  console.log(`LINT ERRORS in the current tree (${currentErrors.length}):\n${currentErrors.join('\n')}\n`);
process.exit(added > 0 || currentErrors.length > 0 ? 1 : 0);
