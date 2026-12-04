import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = resolve(import.meta.dirname, '..');

export interface GateCommand {
  label: string;
  args: string[];
  input?: string;
}

const isMarkdown = (file: string) => /\.(md|mdx)$/i.test(file);
const isDocs = (file: string) => file.startsWith('apps/docs/');
const isConfig = (file: string) =>
  /(^|\/)(package\.json|project\.json|bun\.lock|nx\.json|tsconfig[^/]*\.json|[^/]*\.config\.[^/]+|(?:test[-.]?)?setup[^/]*\.[cm]?[jt]s)$/.test(
    file,
  );
const needsFullTests = (file: string) => isConfig(file) || /\.css$/i.test(file);

export function planChecks(files: string[], base: string): GateCommand[] {
  const checks: GateCommand[] = [];
  const code = files.filter((file) => !isDocs(file) && !isMarkdown(file));
  const docs = files.filter(isDocs);
  const fullTests = code.some(needsFullTests);
  const affected = ['--stdin', '--exclude=docs', '--parallel=2', '--output-style=stream'];

  if (code.length) {
    const input = code.join('\n');
    checks.push(
      {
        label: 'Lint',
        args: [
          'nx',
          'affected',
          '-t',
          'lint',
          ...affected,
          '--cache',
          '--cache-strategy=content',
          '--cache-location=node_modules/.cache/eslint/',
        ],
        input,
      },
      {
        label: fullTests ? 'Tests' : 'Related tests',
        args: [
          'nx',
          'affected',
          '-t',
          'test',
          ...affected,
          ...(fullTests ? [] : [`--changed=${base}`]),
          '--run',
          '--passWithNoTests',
        ],
        input,
      },
      { label: 'Build', args: ['nx', 'affected', '-t', 'build', ...affected], input },
    );
    const tooling = code.filter(
      (file) =>
        !/^(libs|apps|demos|e2e)\//.test(file) && /\.[cm]?[jt]sx?$/.test(file) && existsSync(resolve(ROOT, file)),
    );
    if (tooling.length) {
      checks.push({
        label: 'Tooling lint',
        args: [
          'nx',
          'exec',
          '--projects=grid',
          '--',
          'bunx',
          'eslint',
          ...tooling.map((file) => join('..', '..', file)),
          '--cache',
          '--cache-strategy=content',
          '--cache-location=node_modules/.cache/eslint/',
        ],
      });
    }
    if (code.some((file) => /^tools\/(?:local-gate(?:\.spec)?|docs-link-audit|docs-api-coverage)\.ts$/.test(file))) {
      checks.push({
        label: 'Local gate tests',
        args: [
          'nx',
          'exec',
          '--projects=grid',
          '--',
          'node',
          '--test',
          join('..', '..', 'tools', 'local-gate.spec.ts'),
        ],
      });
    }
  }
  if (
    code.some((file) =>
      /^libs\/(?:grid-(?:react|vue)\/src\/lib\/feature-prop-keys\.ts|grid-angular\/src\/lib\/directives\/grid\.directive\.ts)$/.test(
        file,
      ),
    )
  ) {
    checks.push({
      label: 'Adapter feature parity',
      args: ['nx', 'test', 'grid-react', 'feature-prop-keys.parity.spec.ts', '--run', '--output-style=stream'],
    });
  }
  if (docs.length) {
    checks.push({
      label: 'Docs API generation',
      args: [
        'nx',
        'run-many',
        '-t',
        'typedoc',
        '--projects=grid,grid-angular,grid-react,grid-vue',
        '--parallel=2',
        '--output-style=stream',
      ],
    });
    checks.push({ label: 'Docs links', args: ['tools/docs-link-audit.ts'] });
    if (docs.some((file) => /\/api(?:\/|-reference)/.test(file))) {
      checks.push({ label: 'Docs API coverage', args: ['tools/docs-api-coverage.ts'] });
    }
    if (docs.some((file) => !isMarkdown(file))) {
      const fullDocsTests = docs.some(needsFullTests);
      checks.push(
        {
          label: fullDocsTests ? 'Docs tests' : 'Docs related tests',
          args: [
            'nx',
            'test',
            'docs',
            ...(fullDocsTests ? [] : [`--changed=${base}`]),
            '--run',
            '--passWithNoTests',
            '--output-style=stream',
          ],
        },
        {
          label: 'Docs lint/build',
          args: ['nx', 'run-many', '-t', 'lint', 'build', '--projects=docs', '--parallel=2', '--output-style=stream'],
        },
      );
    }
  }
  return checks;
}

export function changedFiles(root: string, base: string): string[] {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  return [
    ...new Set([
      ...git('diff', '--name-only', '--no-renames', '-z', base, '--').split('\0'),
      ...git('diff', '--cached', '--name-only', '--no-renames', '-z', '--').split('\0'),
      ...git('diff', '--name-only', '--no-renames', '-z', '--').split('\0'),
      ...git('ls-files', '--others', '--exclude-standard', '-z').split('\0'),
    ]),
  ]
    .filter(Boolean)
    .sort();
}

function main(): void {
  const { values } = parseArgs({
    options: { base: { type: 'string' }, 'dry-run': { type: 'boolean' } },
  });
  const reference = values.base ?? process.env.NX_BASE ?? 'origin/main';
  const base = execFileSync('git', ['merge-base', 'HEAD', reference], { cwd: ROOT, encoding: 'utf8' }).trim();
  const files = changedFiles(ROOT, base);
  const checks = planChecks(files, base);
  const markdown = files.filter((file) => !isDocs(file) && isMarkdown(file) && existsSync(resolve(ROOT, file)));
  if (markdown.length) {
    checks.push({
      label: 'Markdown formatting',
      args: ['x', 'prettier', '--check', '--end-of-line', 'auto', ...markdown],
    });
  }
  console.log(`[local gate] ${files.length} changed files; base ${base}. Full validation stays in CI.`);
  const started = Date.now();
  for (const check of checks) {
    console.log(`\n[local gate] ${check.label}: bun ${check.args.join(' ')}`);
    if (check.input) console.log(`[local gate] Affected input:\n${check.input}`);
    if (values['dry-run']) continue;
    const result = spawnSync('bun', check.args, {
      cwd: ROOT,
      input: check.input,
      stdio: check.input ? ['pipe', 'inherit', 'inherit'] : 'inherit',
    });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      console.error(`[local gate] ${check.label} failed (${result.signal ?? result.status}).`);
      process.exit(result.status ?? 1);
    }
  }
  console.log(
    `\n[local gate] ${values['dry-run'] ? 'Preview' : 'Checks passed'} (${((Date.now() - started) / 1000).toFixed(1)}s).`,
  );
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    main();
  } catch (error) {
    console.error('[local gate]', error);
    process.exitCode = 1;
  }
}
