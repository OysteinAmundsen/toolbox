import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { changedFiles, planChecks } from './local-gate.ts';

test('code checks exclude docs and use incremental lint and related tests', () => {
  const file = 'libs/grid/src/lib/core/internal/aggregators.ts';
  const checks = planChecks([file], 'base-sha');
  assert.deepEqual(
    checks.map((check) => check.label),
    ['Lint', 'Related tests', 'Build'],
  );
  for (const check of checks) {
    assert.ok(check.args.includes('--exclude=docs'));
    assert.equal(check.input, file);
    assert.ok(!check.args.includes('--skip-nx-cache'));
  }
  assert.ok(checks[0].args.includes('--cache'));
  assert.ok(checks[0].args.includes('--cache-strategy=content'));
  assert.ok(checks[1].args.includes('--changed=base-sha'));
  assert.ok(checks[1].args.includes('--run'));
  assert.ok(!checks[2].args.some((arg) => arg.startsWith('--changed')));
});

test('prose and agent markdown do not trigger code tests or builds', () => {
  assert.deepEqual(planChecks(['README.md', '.github/knowledge/grid-core.md'], 'base'), []);
  const checks = planChecks(['apps/docs/src/content/docs/grid/core.mdx'], 'base');
  assert.deepEqual(
    checks.map((check) => check.label),
    ['Docs API generation', 'Docs links'],
  );
});

test('mixed changes keep docs files out of the code affected input', () => {
  const code = 'libs/grid-vue/src/lib/TbwGrid.vue';
  const checks = planChecks([code, 'apps/docs/src/content/docs/grid/vue/index.mdx'], 'base');
  assert.deepEqual(
    checks.map((check) => check.label),
    ['Lint', 'Related tests', 'Build', 'Docs API generation', 'Docs links'],
  );
  assert.equal(checks[0].input, code);
});

test('executable docs changes run only docs checks, including related tests', () => {
  const checks = planChecks(['apps/docs/src/components/demos/Basic.astro'], 'base');
  assert.deepEqual(
    checks.map((check) => check.label),
    ['Docs API generation', 'Docs links', 'Docs related tests', 'Docs lint/build'],
  );
  assert.ok(checks[2].args.includes('--changed=base'));
  assert.ok(checks[3].args.includes('--projects=docs'));
});

test('docs audits generate all gitignored API pages first, including prose-only changes', () => {
  const checks = planChecks(['apps/docs/src/content/docs/grid/core.mdx'], 'base');
  const generation = checks[0];
  assert.equal(generation.label, 'Docs API generation');
  assert.ok(generation.args.includes('typedoc'));
  assert.ok(generation.args.includes('--projects=grid,grid-angular,grid-react,grid-vue'));
  assert.equal(checks[1].label, 'Docs links');
  assert.ok(!checks.some((check) => check.args.includes('build')));
});

test('filesystem-based cross-adapter parity runs when any enumerated key source changes', () => {
  for (const file of [
    'libs/grid-react/src/lib/feature-prop-keys.ts',
    'libs/grid-vue/src/lib/feature-prop-keys.ts',
    'libs/grid-angular/src/lib/directives/grid.directive.ts',
  ]) {
    const checks = planChecks([file], 'base');
    const parity = checks.find((check) => check.label === 'Adapter feature parity');
    assert.ok(parity, file);
    assert.deepEqual(parity.args.slice(0, 4), ['nx', 'test', 'grid-react', 'feature-prop-keys.parity.spec.ts']);
    assert.ok(!parity.args.some((arg) => arg.startsWith('--changed')));
    assert.ok(!checks.some((check) => check.label.startsWith('Docs')));
  }
});

test('standalone tooling changes are linted and the local gate tests itself', () => {
  const checks = planChecks(['tools/local-gate.ts'], 'base');
  assert.ok(checks.some((check) => check.label === 'Tooling lint'));
  assert.ok(checks.some((check) => check.label === 'Local gate tests'));
});

test('dependency and config changes run full affected suites rather than trusting import selection', () => {
  for (const file of [
    'bun.lock',
    'package.json',
    'nx.json',
    'libs/grid/vite.config.ts',
    'libs/grid/project.json',
    'libs/grid/test/setup.ts',
  ]) {
    const checks = planChecks([file], 'base');
    const tests = checks.find((check) => check.label === 'Tests');
    assert.ok(tests, file);
    assert.ok(!tests.args.some((arg) => arg.startsWith('--changed')), file);
    assert.ok(
      checks.every((check) => !check.label.startsWith('Docs')),
      file,
    );
  }
});

test('docs configuration changes do not use import-based test selection', () => {
  const checks = planChecks(['apps/docs/vitest.config.ts'], 'base');
  const tests = checks.find((check) => check.label === 'Docs tests');
  assert.ok(tests);
  assert.ok(!tests.args.some((arg) => arg.startsWith('--changed')));
});

test('CSS read by filesystem-based tests selects full suites without pulling docs into code checks', () => {
  for (const file of ['apps/docs/src/styles/plugin-kinds.css', 'libs/grid/src/lib/core/styles/base.css']) {
    const checks = planChecks([file], 'base');
    const tests = checks.find((check) => check.label === (file.startsWith('apps/docs/') ? 'Docs tests' : 'Tests'));
    assert.ok(tests, file);
    assert.ok(!tests.args.some((arg) => arg.startsWith('--changed')), file);
    if (file.startsWith('libs/')) assert.ok(checks.every((check) => !check.label.startsWith('Docs')));
  }
});

test('docs audit CLIs fail for findings and succeed for clean fixtures', () => {
  const root = mkdtempSync(join(tmpdir(), 'toolbox-docs-audits-'));
  const write = (file: string, text: string) => {
    mkdirSync(join(root, file, '..'), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  const run = (script: string) => {
    const result = spawnSync(process.execPath, [join(root, 'tools', script)], { encoding: 'utf8' });
    assert.equal(result.error, undefined);
    return result;
  };
  try {
    mkdirSync(join(root, 'tools'));
    for (const script of ['docs-link-audit.ts', 'docs-api-coverage.ts']) {
      copyFileSync(fileURLToPath(new URL(script, import.meta.url)), join(root, 'tools', script));
    }
    for (const lib of ['grid', 'grid-react', 'grid-vue', 'grid-angular']) {
      write(`libs/${lib}/src/index.ts`, '');
    }
    write('libs/grid/src/public.ts', 'export interface FixtureSymbol {}');
    write('apps/docs/astro.config.mjs', 'export default {};');
    const page = 'apps/docs/src/content/docs/grid/index.mdx';
    write(page, '# Grid\n[Missing](/grid/not-found/)\n');
    const brokenLinks = run('docs-link-audit.ts');
    assert.match(brokenLinks.stdout, /Total issues: 1/);
    assert.equal(brokenLinks.status, 1, brokenLinks.stderr);
    const missingApi = run('docs-api-coverage.ts');
    assert.match(missingApi.stdout, /1 exports without a page/);
    assert.equal(missingApi.status, 1, missingApi.stderr);

    write(page, '# Grid\n## FixtureSymbol\n[Here](/grid/#fixturesymbol)\n');
    for (const script of ['docs-link-audit.ts', 'docs-api-coverage.ts']) {
      const clean = run(script);
      assert.equal(clean.status, 0, `${clean.stdout}\n${clean.stderr}`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('CLI previews checks without running them and rejects invalid arguments and bases', () => {
  const script = fileURLToPath(new URL('./local-gate.ts', import.meta.url));
  const preview = spawnSync(process.execPath, [script, '--base', 'HEAD', '--dry-run'], { encoding: 'utf8' });
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /Preview/);
  for (const args of [['--unknown-option'], ['--base', 'missing-local-gate-base']]) {
    const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /\[local gate\]/);
  }
});

test('changed files include staged, unstaged, deleted and untracked paths without splitting spaces', () => {
  const root = mkdtempSync(join(tmpdir(), 'toolbox-local-gate-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  try {
    git('init', '--quiet');
    writeFileSync(join(root, 'changed.ts'), 'original');
    writeFileSync(join(root, 'deleted.ts'), 'original');
    writeFileSync(join(root, 'staged-then-reverted.ts'), 'original');
    git('add', '.');
    const base = git('write-tree');
    writeFileSync(join(root, 'changed.ts'), 'updated');
    unlinkSync(join(root, 'deleted.ts'));
    writeFileSync(join(root, 'staged.ts'), 'new');
    git('add', 'staged.ts');
    writeFileSync(join(root, 'staged-then-reverted.ts'), 'staged');
    git('add', 'staged-then-reverted.ts');
    writeFileSync(join(root, 'staged-then-reverted.ts'), 'original');
    writeFileSync(join(root, 'untracked file.ts'), 'new');
    assert.deepEqual(changedFiles(root, base), [
      'changed.ts',
      'deleted.ts',
      'staged-then-reverted.ts',
      'staged.ts',
      'untracked file.ts',
    ]);
    assert.throws(() => changedFiles(root, 'missing-base'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
