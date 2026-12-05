import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, it, expect, afterEach } from 'vitest';
import {
  analyzeVitestReport,
  classifyChanges,
  classifyFailureMessage,
  detectMockedSourceModules,
  exitCodeForVerdict,
  isExcludedFromRevert,
  isTestFile,
  parseNameStatusZ,
  parseRefRange,
  verifyFix,
} from '../../scripts/verify-fix.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
const REPO_LOCK = fs.readFileSync(path.join(REPO_ROOT, 'package-lock.json'));
const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function git(args: string[], cwd: string): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.invalid',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.invalid',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function createFixtureRepo(initialFiles: Record<string, string>): {
  dir: string;
  commit: (files: Record<string, string | null>, message: string, renames?: Array<[string, string]>) => string;
} {
  const dir = makeTempDir('verify-fix-repo-');
  git(['init', '-b', 'main'], dir);

  // Share the workspace's node_modules via identical package-lock.json so integration tests
  // exercise the real worktree + vitest path without network access.
  fs.writeFileSync(path.join(dir, 'package-lock.json'), REPO_LOCK);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'fixture', type: 'module' }));
  fs.symlinkSync(
    path.join(REPO_ROOT, 'node_modules'),
    path.join(dir, 'node_modules'),
    process.platform === 'win32' ? 'junction' : 'dir'
  );
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules\n');

  const writeFiles = (files: Record<string, string | null>) => {
    for (const [rel, content] of Object.entries(files)) {
      const full = path.join(dir, rel);
      if (content === null) {
        fs.rmSync(full, { force: true });
      } else {
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, content);
      }
    }
  };

  writeFiles(initialFiles);
  git(['add', '-A'], dir);
  git(['commit', '-m', 'initial'], dir);

  const commit = (
    files: Record<string, string | null>,
    message: string,
    renames: Array<[string, string]> = []
  ): string => {
    for (const [oldRel, newRel] of renames) {
      fs.mkdirSync(path.dirname(path.join(dir, newRel)), { recursive: true });
      git(['mv', oldRel, newRel], dir);
    }
    writeFiles(files);
    git(['add', '-A'], dir);
    git(['commit', '-m', message], dir);
    return git(['rev-parse', 'HEAD'], dir);
  };

  return { dir, commit };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    const nm = path.join(dir, 'node_modules');
    try {
      if (fs.lstatSync(nm).isSymbolicLink()) fs.unlinkSync(nm);
    } catch {
      // Ignore
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('verify-fix pure helpers', () => {
  it('parses single commits, two-dot ranges, and three-dot ranges', () => {
    expect(parseRefRange('abc1234')).toEqual({
      base: 'abc1234~1',
      head: 'abc1234',
      isSingleCommit: true,
      useMergeBase: false,
    });
    expect(parseRefRange('origin/master..HEAD')).toEqual({
      base: 'origin/master',
      head: 'HEAD',
      isSingleCommit: false,
      useMergeBase: false,
    });
    expect(parseRefRange('main...feature')).toEqual({
      base: 'main',
      head: 'feature',
      isSingleCommit: false,
      useMergeBase: true,
    });
    expect(() => parseRefRange('')).toThrow();
    expect(() => parseRefRange('--exec=evil')).toThrow();
    expect(() => parseRefRange('main..-bad')).toThrow();
  });

  it('parses NUL-delimited git diff --name-status -M -z output including renames and spaces', () => {
    const raw =
      'M\0src/main/foo.ts\0' +
      'A\0src/main/new file.ts\0' +
      'D\0src/main/old.ts\0' +
      'R092\0src/main/before.ts\0src/main/after.ts\0' +
      'C100\0src/main/a.ts\0src/main/b.ts\0' +
      'T\0src/main/link.ts\0';

    expect(parseNameStatusZ(raw)).toEqual([
      { status: 'M', path: 'src/main/foo.ts' },
      { status: 'A', path: 'src/main/new file.ts' },
      { status: 'D', path: 'src/main/old.ts' },
      { status: 'R', oldPath: 'src/main/before.ts', path: 'src/main/after.ts' },
      { status: 'C', oldPath: 'src/main/a.ts', path: 'src/main/b.ts' },
      { status: 'M', path: 'src/main/link.ts' },
    ]);
  });

  it('excludes tests/**, docs/**, *.md, and colocated test files from source revert', () => {
    expect(isTestFile('tests/main/foo.test.ts')).toBe(true);
    expect(isTestFile('src/renderer/src/lib/bar.test.tsx')).toBe(true);
    expect(isTestFile('src/main/foo.ts')).toBe(false);

    expect(isExcludedFromRevert('tests/helpers/mock.ts')).toBe(true);
    expect(isExcludedFromRevert('docs/user-guide/ssh.md')).toBe(true);
    expect(isExcludedFromRevert('CHANGELOG.md')).toBe(true);
    expect(isExcludedFromRevert('src/main/update/UpdateService.test.ts')).toBe(true);
    expect(isExcludedFromRevert('src/main/update/UpdateService.ts')).toBe(false);

    const classified = classifyChanges([
      { status: 'M', path: 'src/main/a.ts' },
      { status: 'A', path: 'tests/main/a.test.ts' },
      { status: 'M', path: 'src/main/b.test.ts' },
      { status: 'D', path: 'tests/main/deleted.test.ts' },
      { status: 'M', path: 'docs/audit/FIXES.md' },
      { status: 'R', oldPath: 'src/main/old.ts', path: 'src/main/renamed.ts' },
      { status: 'R', oldPath: 'src/main/moved.ts', path: 'docs/moved.md' },
    ]);

    expect(classified.sourceChanges).toEqual([
      { status: 'M', path: 'src/main/a.ts' },
      { status: 'R', oldPath: 'src/main/old.ts', path: 'src/main/renamed.ts' },
      { status: 'D', path: 'src/main/moved.ts' },
    ]);
    expect(classified.testFiles).toEqual(['src/main/b.test.ts', 'tests/main/a.test.ts']);
  });

  it('classifies assertion failures vs import/TypeError/ReferenceError inconclusive failures', () => {
    expect(classifyFailureMessage('AssertionError: expected 1 to be 2')).toBe('assertion');
    expect(classifyFailureMessage('AssertionError [ERR_ASSERTION]: strictEqual failed')).toBe('assertion');
    expect(classifyFailureMessage('Error: expect(received).toBeInTheDocument()')).toBe('assertion');
    expect(classifyFailureMessage('Error: promise resolved "ok" instead of rejecting')).toBe('assertion');
    expect(classifyFailureMessage('TestingLibraryElementError: Unable to find an element')).toBe('assertion');

    expect(classifyFailureMessage('TypeError: foo is not a function')).toBe('inconclusive');
    expect(classifyFailureMessage('ReferenceError: bar is not defined')).toBe('inconclusive');
    expect(classifyFailureMessage("Cannot find module './newHelper' imported from /tmp/a.test.ts")).toBe('inconclusive');
    expect(classifyFailureMessage("SyntaxError: The requested module './x' does not provide an export named 'foo'")).toBe('inconclusive');
    expect(classifyFailureMessage('Error: Test timed out in 5000ms')).toBe('other');
  });

  it('analyzes Vitest JSON reports and gives assertion_fail priority when at least one assertion failed', () => {
    const mixed = analyzeVitestReport({
      success: false,
      testResults: [
        {
          name: '/repo/tests/main/newMod.test.ts',
          status: 'failed',
          message: "Cannot find module '../../src/main/newMod'",
          assertionResults: [],
        },
        {
          name: '/repo/tests/main/existing.test.ts',
          status: 'failed',
          message: '',
          assertionResults: [
            {
              fullName: 'existing catches the bug',
              status: 'failed',
              failureMessages: ['AssertionError: expected false to be true'],
            },
          ],
        },
      ],
    });
    expect(mixed.outcome).toBe('assertion_fail');
    expect(mixed.assertionFailures).toHaveLength(1);
    expect(mixed.inconclusiveFailures).toHaveLength(1);

    const onlyImport = analyzeVitestReport({
      success: false,
      testResults: [
        {
          name: '/repo/tests/main/newMod.test.ts',
          status: 'failed',
          message: "Cannot find module '../../src/main/newMod'",
          assertionResults: [],
        },
      ],
    });
    expect(onlyImport.outcome).toBe('inconclusive');

    const passed = analyzeVitestReport({
      success: true,
      testResults: [
        {
          name: '/repo/tests/main/a.test.ts',
          status: 'passed',
          message: '',
          assertionResults: [{ fullName: 'a works', status: 'passed', failureMessages: [] }],
        },
      ],
    });
    expect(passed.outcome).toBe('passed');
    expect(exitCodeForVerdict('pass')).toBe(0);
    expect(exitCodeForVerdict('fail')).toBe(1);
    expect(exitCodeForVerdict('inconclusive')).toBe(2);
    expect(exitCodeForVerdict('flaky')).toBe(3);
  });

  it('warns when a test mocks a changed source module and ignores comments and external packages', () => {
    const content = `
      // vi.mock('../../src/main/commentedOut', () => ({}));
      /* vi.doMock('../../src/main/alsoCommented', () => ({})); */
      vi.mock('electron', () => ({}));
      vi.mock('../../src/main/ssh/helper', () => ({ fn: vi.fn() }));
      vi.doMock(import('@/lib/format'), () => ({}));
      vi.mock('@shared/types/ipc', () => ({}));
    `;
    const warnings = detectMockedSourceModules('tests/main/helper.test.ts', content, [
      'src/main/ssh/helper.ts',
      'src/main/commentedOut.ts',
      'src/main/alsoCommented.ts',
      'src/renderer/src/lib/format.ts',
      'src/shared/types/ipc.ts',
      'src/main/untouchedByMock.ts',
    ]);
    expect(warnings).toEqual([
      {
        testFile: 'tests/main/helper.test.ts',
        mockedSpecifier: '../../src/main/ssh/helper',
        matchedSourceFile: 'src/main/ssh/helper.ts',
      },
      {
        testFile: 'tests/main/helper.test.ts',
        mockedSpecifier: '@/lib/format',
        matchedSourceFile: 'src/renderer/src/lib/format.ts',
      },
      {
        testFile: 'tests/main/helper.test.ts',
        mockedSpecifier: '@shared/types/ipc',
        matchedSourceFile: 'src/shared/types/ipc.ts',
      },
    ]);
  });
});

describe('verifyFix end-to-end against temporary git repos', { timeout: 60_000 }, () => {
  it('passes when the changed test fails with AssertionError before the fix and passes with it', () => {
    const { dir, commit } = createFixtureRepo({
      'src/calc.ts': 'export function add(a: number, b: number) { return a - b; }\n',
      'tests/calc.test.ts':
        "import { it, expect } from 'vitest';\nimport { add } from '../src/calc';\nit('smoke', () => { expect(typeof add).toBe('function'); });\n",
    });

    const fixSha = commit(
      {
        'src/calc.ts': 'export function add(a: number, b: number) { return a + b; }\n',
        'tests/calc.test.ts':
          "import { it, expect } from 'vitest';\nimport { add } from '../src/calc';\nit('adds', () => { expect(add(2, 3)).toBe(5); });\n",
      },
      'fix: add actually adds'
    );

    const result = verifyFix(fixSha, { repoRoot: dir });
    expect(result.verdict).toBe('pass');
    expect(result.verdictSv).toBe('håller');
    expect(result.depsMode).toBe('symlink');
    expect(result.redPhase.run1?.outcome).toBe('assertion_fail');
    expect(result.greenPhase.changedTests?.outcome).toBe('passed');
    expect(result.greenPhase.relatedTests?.outcome).toBe('passed');
    expect(result.warnings).toEqual([]);
  });

  it('supports a base..head range covering separate red-test and fix commits', () => {
    const { dir, commit } = createFixtureRepo({
      'src/calc.ts': 'export function double(n: number) { return n; }\n',
      'tests/calc.test.ts':
        "import { it, expect } from 'vitest';\nimport { double } from '../src/calc';\nit('exists', () => { expect(double(0)).toBe(0); });\n",
    });
    const baseSha = git(['rev-parse', 'HEAD'], dir);

    commit(
      {
        'tests/calc.test.ts':
          "import { it, expect } from 'vitest';\nimport { double } from '../src/calc';\nit('doubles', () => { expect(double(4)).toBe(8); });\n",
      },
      'test: failing test for double'
    );
    const headSha = commit(
      {
        'src/calc.ts': 'export function double(n: number) { return n * 2; }\n',
      },
      'fix: multiply by 2'
    );

    const result = verifyFix(`${baseSha}..${headSha}`, { repoRoot: dir });
    expect(result.verdict).toBe('pass');
  });

  it('fails when a fix changes source files without changing any test', () => {
    const { dir, commit } = createFixtureRepo({
      'src/calc.ts': 'export const x = 1;\n',
    });
    const fixSha = commit({ 'src/calc.ts': 'export const x = 2;\n', 'docs/note.md': 'updated\n' }, 'fix: no test');

    const result = verifyFix(fixSha, { repoRoot: dir });
    expect(result.verdict).toBe('fail');
    expect(result.reason).toBe('no_tests_changed');
  });

  it('fails when the changed test still passes without the fix', () => {
    const { dir, commit } = createFixtureRepo({
      'src/calc.ts': 'export function id(n: number) { return n; }\n',
      'tests/calc.test.ts':
        "import { it, expect } from 'vitest';\nimport { id } from '../src/calc';\nit('zero', () => { expect(id(0)).toBe(0); });\n",
    });
    const fixSha = commit(
      {
        'src/calc.ts': 'export function id(n: number) { return Number(n); }\n',
        'tests/calc.test.ts':
          "import { it, expect } from 'vitest';\nimport { id } from '../src/calc';\nit('passes both ways', () => { expect(id(3)).toBe(3); });\n",
      },
      'fix: weak test'
    );

    const result = verifyFix(fixSha, { repoRoot: dir });
    expect(result.verdict).toBe('fail');
    expect(result.reason).toBe('tests_passed_without_fix');
  });

  it('returns inconclusive when a fix introduces a new module (A) that the test imports directly', () => {
    const { dir, commit } = createFixtureRepo({
      'src/index.ts': 'export const ok = true;\n',
    });
    const fixSha = commit(
      {
        'src/newHelper.ts': 'export function greet() { return "hi"; }\n',
        'tests/newHelper.test.ts':
          "import { it, expect } from 'vitest';\nimport { greet } from '../src/newHelper';\nit('greets', () => { expect(greet()).toBe('hi'); });\n",
      },
      'fix: add new helper module'
    );

    const result = verifyFix(fixSha, { repoRoot: dir });
    expect(result.verdict).toBe('inconclusive');
    expect(result.redPhase.run1?.outcome).toBe('inconclusive');
  });

  it('returns inconclusive when a test calls a newly exported function that raises TypeError before the fix', () => {
    const { dir, commit } = createFixtureRepo({
      'src/util.ts': 'export function existing() { return 1; }\n',
    });
    const fixSha = commit(
      {
        'src/util.ts': 'export function existing() { return 1; }\nexport function brandNew() { return 2; }\n',
        'tests/util.test.ts':
          "import { it, expect } from 'vitest';\nimport * as util from '../src/util';\nit('calls brandNew', () => { expect((util as any).brandNew()).toBe(2); });\n",
      },
      'fix: add brandNew export'
    );

    const result = verifyFix(fixSha, { repoRoot: dir });
    expect(result.verdict).toBe('inconclusive');
    expect(result.redPhase.run1?.inconclusiveFailures[0]?.message).toMatch(/TypeError/);
  });

  it('handles deleted (D) and renamed (R) source files cleanly across red and green phases', () => {
    const { dir, commit } = createFixtureRepo({
      'src/entry.ts': "import { val } from './oldName';\nimport { legacy } from './dead';\nexport function run() { return val() + legacy(); }\n",
      'src/oldName.ts': 'export function val() { return 1; }\n',
      'src/dead.ts': 'export function legacy() { return 10; }\n',
      'tests/entry.test.ts':
        "import { it, expect } from 'vitest';\nimport { run } from '../src/entry';\nit('runs', () => { expect(typeof run()).toBe('number'); });\n",
    });

    const fixSha = commit(
      {
        'src/entry.ts': "import { val } from './newName';\nexport function run() { return val(); }\n",
        'src/newName.ts': 'export function val() { return 42; }\n',
        'src/dead.ts': null,
        'tests/entry.test.ts':
          "import { it, expect } from 'vitest';\nimport { run } from '../src/entry';\nit('returns 42', () => { expect(run()).toBe(42); });\n",
      },
      'fix: rename module and drop dead helper',
      [['src/oldName.ts', 'src/newName.ts']]
    );

    const result = verifyFix(fixSha, { repoRoot: dir });
    expect(result.verdict).toBe('pass');
  });

  it('detects flaky tests when the two red-phase runs produce different outcomes', () => {
    const markerFile = path.join(makeTempDir('verify-fix-flaky-'), 'toggle.txt');
    const { dir, commit } = createFixtureRepo({
      'src/calc.ts': 'export function v() { return 1; }\n',
    });

    const fixSha = commit(
      {
        'src/calc.ts': 'export function v() { return 2; }\n',
        'tests/flaky.test.ts': `
          import fs from 'node:fs';
          import { it, expect } from 'vitest';
          import { v } from '../src/calc';
          it('flips between runs', () => {
            const marker = ${JSON.stringify(markerFile)};
            const firstRun = !fs.existsSync(marker);
            fs.writeFileSync(marker, 'seen');
            expect(firstRun ? v() : 2).toBe(2);
          });
        `,
      },
      'fix: flaky test'
    );

    const result = verifyFix(fixSha, { repoRoot: dir });
    expect(result.verdict).toBe('flaky');
    expect(result.verdictSv).toBe('flaky');
  });

  it('emits a warning when the test mocks the modified source module', () => {
    const { dir, commit } = createFixtureRepo({
      'src/dep.ts': 'export function getVal() { return 1; }\n',
      'src/useDep.ts': "import { getVal } from './dep';\nexport function read() { return getVal(); }\n",
    });

    const fixSha = commit(
      {
        'src/dep.ts': 'export function getVal() { return 2; }\n',
        'tests/useDep.test.ts': `
          import { it, expect, vi } from 'vitest';
          vi.mock('../src/dep', () => ({ getVal: () => 2 }));
          import { read } from '../src/useDep';
          it('reads mocked', () => { expect(read()).toBe(2); });
        `,
      },
      'fix: test mocks changed module'
    );

    const result = verifyFix(fixSha, { repoRoot: dir });
    expect(result.verdict).toBe('fail');
    expect(result.reason).toBe('tests_passed_without_fix');
    expect(result.warnings).toEqual([
      {
        testFile: 'tests/useDep.test.ts',
        mockedSpecifier: '../src/dep',
        matchedSourceFile: 'src/dep.ts',
      },
    ]);
  });

  it('returns inconclusive for docs-only commits and invalid refs', () => {
    const { dir, commit } = createFixtureRepo({ 'README.md': 'hello\n' });
    const docsSha = commit({ 'README.md': 'updated\n' }, 'docs: update readme');

    const docsRes = verifyFix(docsSha, { repoRoot: dir });
    expect(docsRes.verdict).toBe('inconclusive');
    expect(docsRes.reason).toBe('no_source_files_changed');

    const badRes = verifyFix('deadbeefdeadbeef', { repoRoot: dir });
    expect(badRes.verdict).toBe('inconclusive');
    expect(badRes.reason).toMatch(/^invalid_ref:/);
  });

  it('returns inconclusive, not fail, when a related test already could not be loaded before the fix', () => {
    const { dir, commit } = createFixtureRepo({
      'src/calc.ts': 'export function id(n: number) { return n; }\n',
      'tests/calc.test.ts':
        "import { it, expect } from 'vitest';\nimport { id } from '../src/calc';\nit('smoke', () => { expect(typeof id).toBe('function'); });\n",
      // Broken before the fix and untouched by it: `await` outside an async function.
      'tests/broken.test.ts':
        "import { it, expect } from 'vitest';\nimport { id } from '../src/calc';\nit('broken', () => { const v = await Promise.resolve(id(1)); expect(v).toBe(1); });\n",
    });

    const fixSha = commit(
      {
        'src/calc.ts': 'export function id(n: number) { return n + 1; }\n',
        'tests/calc.test.ts':
          "import { it, expect } from 'vitest';\nimport { id } from '../src/calc';\nit('adds one', () => { expect(id(1)).toBe(2); });\n",
      },
      'fix: id adds one'
    );

    const result = verifyFix(fixSha, { repoRoot: dir });
    expect(result.redPhase.run1?.outcome).toBe('assertion_fail');
    expect(result.greenPhase.changedTests?.outcome).toBe('passed');
    expect(result.greenPhase.relatedTests?.outcome).toBe('inconclusive');
    expect(result.verdict).toBe('inconclusive');
    expect(result.reason).toMatch(/^related_tests_not_runnable: /);
  });

  it('still fails when a related test that loads fine breaks with an assertion after the fix', () => {
    const { dir, commit } = createFixtureRepo({
      'src/calc.ts': 'export function id(n: number) { return n; }\n',
      'tests/calc.test.ts':
        "import { it, expect } from 'vitest';\nimport { id } from '../src/calc';\nit('smoke', () => { expect(typeof id).toBe('function'); });\n",
      'tests/guard.test.ts':
        "import { it, expect } from 'vitest';\nimport { id } from '../src/calc';\nit('keeps 5', () => { expect(id(5)).toBe(5); });\n",
    });

    const fixSha = commit(
      {
        'src/calc.ts': 'export function id(n: number) { return n + 1; }\n',
        'tests/calc.test.ts':
          "import { it, expect } from 'vitest';\nimport { id } from '../src/calc';\nit('adds one', () => { expect(id(1)).toBe(2); });\n",
      },
      'fix: id adds one'
    );

    const result = verifyFix(fixSha, { repoRoot: dir });
    expect(result.greenPhase.relatedTests?.outcome).toBe('assertion_fail');
    expect(result.verdict).toBe('fail');
    expect(result.reason).toBe('related_tests_failed_with_fix');
  });
});
