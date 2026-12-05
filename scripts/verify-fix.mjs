#!/usr/bin/env node
// Verifies that a bug-fix commit or range (<base>..<head>) includes a test that fails with an
// assertion error before the fix and passes (along with `vitest related`) once the fix is applied.
//
//   node scripts/verify-fix.mjs <commit | base..head | base...head>
//
// Outputs a JSON report on stdout. Exit codes:
//   0 = pass ("håller")
//   1 = fail ("håller inte")
//   2 = inconclusive (or invalid usage)
//   3 = flaky
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const TEST_FILE_RE = /(?:^|\/)[^/]+\.(?:test|spec)\.[cm]?[jt]sx?$/;
const SOURCE_EXT_RE = /\.(?:[cm]?[jt]sx?)$/;
const VERDICT_SV = {
  pass: 'håller',
  fail: 'håller inte',
  inconclusive: 'inconclusive',
  flaky: 'flaky',
};

const EXIT_CODE = {
  pass: 0,
  fail: 1,
  inconclusive: 2,
  flaky: 3,
};

/** Normalizes a repo-relative path to POSIX forward slashes without leading `./`. */
export function normalizeRepoPath(filePath) {
  return String(filePath).replace(/\\/g, '/').replace(/^\.\//, '');
}

/**
 * Parses a git ref argument: a single commit (`<sha>` -> `<sha>~1..<sha>`),
 * a two-dot range (`<base>..<head>`), or a three-dot range (`<base>...<head>`).
 */
export function parseRefRange(input) {
  const trimmed = String(input ?? '').trim();
  if (!trimmed) throw new Error('Missing commit or range argument');
  if (trimmed.startsWith('-')) throw new Error(`Invalid ref (must not start with "-"): ${trimmed}`);

  const tripleIdx = trimmed.indexOf('...');
  if (tripleIdx !== -1) {
    const base = trimmed.slice(0, tripleIdx).trim();
    const head = trimmed.slice(tripleIdx + 3).trim();
    if (!base || !head || base.startsWith('-') || head.startsWith('-')) {
      throw new Error(`Invalid range: ${trimmed}`);
    }
    return { base, head, isSingleCommit: false, useMergeBase: true };
  }

  const doubleIdx = trimmed.indexOf('..');
  if (doubleIdx !== -1) {
    const base = trimmed.slice(0, doubleIdx).trim();
    const head = trimmed.slice(doubleIdx + 2).trim();
    if (!base || !head || base.startsWith('-') || head.startsWith('-')) {
      throw new Error(`Invalid range: ${trimmed}`);
    }
    return { base, head, isSingleCommit: false, useMergeBase: false };
  }

  return { base: `${trimmed}~1`, head: trimmed, isSingleCommit: true, useMergeBase: false };
}

/**
 * Parses the NUL-delimited output of `git diff --name-status -M -z <base> <head>`.
 * Handles M, A, D, T, R<score>, and C<score>.
 */
export function parseNameStatusZ(output) {
  const text = Buffer.isBuffer(output) ? output.toString('utf8') : String(output ?? '');
  if (!text) return [];
  const tokens = text.split('\0');
  const changes = [];
  let i = 0;
  while (i < tokens.length) {
    const rawStatus = tokens[i++];
    if (!rawStatus) break;
    const code = rawStatus[0];
    if (code === 'R' || code === 'C') {
      const oldPath = tokens[i++];
      const newPath = tokens[i++];
      if (oldPath !== undefined && newPath !== undefined) {
        changes.push({
          status: code,
          oldPath: normalizeRepoPath(oldPath),
          path: normalizeRepoPath(newPath),
        });
      }
    } else {
      const filePath = tokens[i++];
      if (filePath !== undefined) {
        const status = code === 'T' ? 'M' : code;
        changes.push({ status, path: normalizeRepoPath(filePath) });
      }
    }
  }
  return changes;
}

/** True for test files Vitest runs (under `tests/` or colocated under `src/`). */
export function isTestFile(filePath) {
  const norm = normalizeRepoPath(filePath);
  return TEST_FILE_RE.test(norm);
}

/**
 * True for paths that must NOT be reverted to `<base>` during the red-test phase:
 * `tests/**`, `docs/**`, `*.md`, and colocated test files (`*.test.*`, `*.spec.*`).
 */
export function isExcludedFromRevert(filePath) {
  const norm = normalizeRepoPath(filePath);
  if (norm.startsWith('tests/')) return true;
  if (norm.startsWith('docs/')) return true;
  if (/\.md$/i.test(norm)) return true;
  if (isTestFile(norm)) return true;
  return false;
}

/**
 * Splits diff entries into source changes to revert/restore, changed test files to run,
 * and ignored non-source files (docs, markdown, test helpers/fixtures).
 */
export function classifyChanges(changes) {
  const sourceChanges = [];
  const testFileSet = new Set();
  const ignoredFiles = [];

  for (const change of changes) {
    if (change.status === 'R') {
      const oldExcluded = isExcludedFromRevert(change.oldPath);
      const newExcluded = isExcludedFromRevert(change.path);
      if (!oldExcluded && !newExcluded) {
        sourceChanges.push(change);
      } else {
        // Rename crossing the source/excluded boundary: handle each side according to its kind.
        if (!oldExcluded) sourceChanges.push({ status: 'D', path: change.oldPath });
        if (!newExcluded) sourceChanges.push({ status: 'A', path: change.path });
      }
      if (isTestFile(change.path)) testFileSet.add(change.path);
      else if (newExcluded) ignoredFiles.push(change.path);
      continue;
    }

    if (change.status === 'C') {
      if (!isExcludedFromRevert(change.path)) {
        sourceChanges.push({ status: 'A', path: change.path });
      } else if (isTestFile(change.path)) {
        testFileSet.add(change.path);
      } else {
        ignoredFiles.push(change.path);
      }
      continue;
    }

    if (isExcludedFromRevert(change.path)) {
      if (isTestFile(change.path) && change.status !== 'D') {
        testFileSet.add(change.path);
      } else {
        ignoredFiles.push(change.path);
      }
    } else {
      sourceChanges.push(change);
    }
  }

  return {
    sourceChanges,
    testFiles: [...testFileSet].sort(),
    ignoredFiles: [...new Set(ignoredFiles)].sort(),
  };
}

/**
 * Classifies a Vitest failure message into:
 * - 'assertion': AssertionError, jest-dom `Error: expect(...)`, or TestingLibraryElementError
 * - 'inconclusive': import/module/transform errors, TypeError, ReferenceError, SyntaxError
 * - 'other': any other thrown runtime error (e.g. ENOENT, timeout)
 */
export function classifyFailureMessage(message) {
  const text = String(message ?? '').trim();
  if (!text) return 'other';

  const firstLine = text.split('\n')[0].trim();

  // Check import/module/transform errors and JS structural errors first so a wrapped message
  // caused by a missing export or module isn't misread as an assertion failure.
  if (
    /^(?:TypeError|ReferenceError|SyntaxError)\b/.test(firstLine) ||
    /(?:Cannot find module|Failed to resolve import|ERR_MODULE_NOT_FOUND|does not provide an export named|Failed to load url|Transform failed|Parse failure)/i.test(text)
  ) {
    return 'inconclusive';
  }

  if (
    /^AssertionError\b/.test(firstLine) ||
    /AssertionError\s*\[ERR_ASSERTION\]/.test(firstLine) ||
    /^Error:\s*expect\(/.test(firstLine) ||
    /^Error:\s*promise (?:resolved|rejected)\b/.test(firstLine) ||
    /^TestingLibraryElementError:/.test(firstLine)
  ) {
    return 'assertion';
  }

  return 'other';
}

function summarizeMessage(message) {
  return String(message ?? '').trim().split('\n')[0].slice(0, 240);
}

/**
 * Analyzes a Vitest JSON report (`--reporter=json`) into counts, classified failures,
 * an overall outcome (`assertion_fail` | `inconclusive` | `passed`), and a stability signature
 * used to detect flakiness across two runs.
 */
export function analyzeVitestReport(report) {
  const assertionFailures = [];
  const inconclusiveFailures = [];
  const otherFailures = [];
  let passedCount = 0;
  let failedCount = 0;

  const suites = Array.isArray(report?.testResults) ? report.testResults : [];
  for (const suite of suites) {
    const file = normalizeRepoPath(suite?.name ?? '');
    const assertions = Array.isArray(suite?.assertionResults) ? suite.assertionResults : [];
    let suiteHadFailedAssertion = false;

    for (const item of assertions) {
      if (item.status === 'passed') {
        passedCount++;
      } else if (item.status === 'failed') {
        failedCount++;
        suiteHadFailedAssertion = true;
        const messages = Array.isArray(item.failureMessages) ? item.failureMessages : [];
        const testName = item.fullName || item.title || '<unnamed>';
        const kinds = messages.map(classifyFailureMessage);
        if (kinds.includes('assertion')) {
          const msg = messages[kinds.indexOf('assertion')];
          assertionFailures.push({ file, test: testName, message: summarizeMessage(msg) });
        } else if (kinds.includes('inconclusive')) {
          const msg = messages[kinds.indexOf('inconclusive')];
          inconclusiveFailures.push({ file, test: testName, message: summarizeMessage(msg) });
        } else {
          otherFailures.push({ file, test: testName, message: summarizeMessage(messages[0] ?? 'Test failed') });
        }
      }
    }

    if (suite?.status === 'failed' && !suiteHadFailedAssertion) {
      const msg = summarizeMessage(suite.message || 'Test suite failed to load');
      const kind = classifyFailureMessage(suite.message || '');
      if (kind === 'assertion') {
        assertionFailures.push({ file, test: '<suite>', message: msg });
      } else {
        inconclusiveFailures.push({ file, test: '<suite>', message: msg });
      }
    }
  }

  let outcome;
  if (assertionFailures.length > 0) {
    outcome = 'assertion_fail';
  } else if (inconclusiveFailures.length > 0 || otherFailures.length > 0 || !report?.success) {
    outcome = 'inconclusive';
  } else {
    outcome = 'passed';
  }

  // Signature captures outcome + sorted (relative basename/test/kind) for cross-run comparison.
  const entries = [
    ...assertionFailures.map((f) => `A:${path.basename(f.file)}::${f.test}`),
    ...inconclusiveFailures.map((f) => `I:${path.basename(f.file)}::${f.test}`),
    ...otherFailures.map((f) => `O:${path.basename(f.file)}::${f.test}`),
  ].sort();

  const signature = `${outcome}|p=${passedCount}|f=${failedCount}|${entries.join('||')}`;

  return {
    outcome,
    passedCount,
    failedCount,
    assertionFailures,
    inconclusiveFailures,
    otherFailures,
    signature,
  };
}

/** Strips JS/TS line and block comments while preserving string/template literals. */
function stripJsComments(source) {
  let out = '';
  let i = 0;
  const n = source.length;
  while (i < n) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '\'' || ch === '"' || ch === '`') {
      const quote = ch;
      out += ch;
      i++;
      while (i < n) {
        const c = source[i];
        out += c;
        if (c === '\\' && i + 1 < n) {
          out += source[i + 1];
          i += 2;
          continue;
        }
        i++;
        if (c === quote) break;
      }
      continue;
    }
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < n && source[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function canonicalModuleKey(repoRelativePath) {
  return normalizeRepoPath(repoRelativePath)
    .replace(SOURCE_EXT_RE, '')
    .replace(/\/index$/, '');
}

function resolveMockSpecifier(testFilePath, specifier) {
  const normSpec = normalizeRepoPath(specifier);
  if (normSpec.startsWith('./') || normSpec.startsWith('../')) {
    const testDir = path.posix.dirname(normalizeRepoPath(testFilePath));
    return path.posix.normalize(path.posix.join(testDir, normSpec));
  }
  if (normSpec.startsWith('@/')) {
    return `src/renderer/src/${normSpec.slice(2)}`;
  }
  if (normSpec.startsWith('@shared/')) {
    return `src/shared/${normSpec.slice(8)}`;
  }
  return null;
}

/**
 * Scans a test file for `vi.mock(...)` / `vi.doMock(...)` calls targeting any of the
 * changed source modules. Returns warnings (does not fail verification by itself).
 */
export function detectMockedSourceModules(testFilePath, testContent, changedSourcePaths) {
  const changedByKey = new Map();
  for (const srcPath of changedSourcePaths) {
    changedByKey.set(canonicalModuleKey(srcPath), normalizeRepoPath(srcPath));
  }
  if (changedByKey.size === 0) return [];

  const cleaned = stripJsComments(String(testContent ?? ''));
  const mockRe = /\bvi\.(?:do)?[Mm]ock\s*\(\s*(?:import\s*\(\s*)?(['"`])([^'"`]+)\1/g;
  const warnings = [];
  const seen = new Set();

  for (const match of cleaned.matchAll(mockRe)) {
    const specifier = match[2];
    const resolved = resolveMockSpecifier(testFilePath, specifier);
    if (!resolved) continue;
    const key = canonicalModuleKey(resolved);
    const matchedSourceFile = changedByKey.get(key);
    if (matchedSourceFile) {
      const dedupeKey = `${testFilePath}::${specifier}::${matchedSourceFile}`;
      if (!seen.has(dedupeKey)) {
        seen.add(dedupeKey);
        warnings.push({
          testFile: normalizeRepoPath(testFilePath),
          mockedSpecifier: specifier,
          matchedSourceFile,
        });
      }
    }
  }
  return warnings;
}

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function gitBuffer(args, cwd) {
  return execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
}

function resolveBaseAndHead(refSpec, repoRoot) {
  const parsed = parseRefRange(refSpec);
  const head = git(['rev-parse', '--verify', `${parsed.head}^{commit}`], repoRoot);
  const rawBase = git(['rev-parse', '--verify', `${parsed.base}^{commit}`], repoRoot);
  const base = parsed.useMergeBase ? git(['merge-base', rawBase, head], repoRoot) : rawBase;
  return { base, head };
}

function filesAreIdentical(fileA, fileB) {
  if (!fs.existsSync(fileA) || !fs.existsSync(fileB)) return false;
  const bufA = fs.readFileSync(fileA);
  const bufB = fs.readFileSync(fileB);
  return Buffer.compare(bufA, bufB) === 0;
}

const NATIVE_ADDON_PACKAGES = ['node-pty', 'pkcs11js', 'win-ca'];

function readPackageVersion(pkgDir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
    return typeof pkg?.version === 'string' ? pkg.version : null;
  } catch {
    return null;
  }
}

/**
 * When `npm ci --ignore-scripts` runs, native addons (e.g. node-pty) do not compile their
 * `build/` artifacts. Reuse prebuilt `build/` folders from the workspace's own `node_modules`
 * whenever the installed package name and exact version match — without running any scripts.
 */
function copyMatchingNativeBuilds(repoNodeModules, wtNodeModules, worktreeDir) {
  const candidates = new Set(NATIVE_ADDON_PACKAGES);
  try {
    const wtPkg = JSON.parse(fs.readFileSync(path.join(worktreeDir, 'package.json'), 'utf8'));
    for (const key of Object.keys(wtPkg?.allowScripts ?? {})) {
      const at = key.lastIndexOf('@');
      if (at > 0) candidates.add(key.slice(0, at));
    }
  } catch {
    // Ignore missing/invalid package.json
  }

  for (const pkgName of candidates) {
    const srcPkg = path.join(repoNodeModules, pkgName);
    const dstPkg = path.join(wtNodeModules, pkgName);
    const srcBuild = path.join(srcPkg, 'build');
    const dstBuild = path.join(dstPkg, 'build');
    if (!fs.existsSync(srcBuild) || fs.existsSync(dstBuild)) continue;
    const srcVer = readPackageVersion(srcPkg);
    const dstVer = readPackageVersion(dstPkg);
    if (srcVer && srcVer === dstVer) {
      try {
        fs.cpSync(srcBuild, dstBuild, { recursive: true });
      } catch {
        // Non-fatal: tests that do not load this addon still run.
      }
    }
  }
}

function isNativeAddonLoadFailureOnly(analysis) {
  return (
    analysis.assertionFailures.length === 0 &&
    analysis.otherFailures.length === 0 &&
    analysis.inconclusiveFailures.length > 0 &&
    analysis.inconclusiveFailures.every((f) => /Failed to load native module/i.test(f.message))
  );
}

function setupDependencies(repoRoot, worktreeDir, timeoutMs) {
  const repoLock = path.join(repoRoot, 'package-lock.json');
  const wtLock = path.join(worktreeDir, 'package-lock.json');
  const repoNodeModules = path.join(repoRoot, 'node_modules');
  const wtNodeModules = path.join(worktreeDir, 'node_modules');

  if (fs.existsSync(repoNodeModules) && filesAreIdentical(repoLock, wtLock)) {
    try {
      const target = fs.realpathSync(repoNodeModules);
      const linkType = process.platform === 'win32' ? 'junction' : 'dir';
      fs.symlinkSync(target, wtNodeModules, linkType);
      return { ok: true, mode: 'symlink' };
    } catch {
      // Fall through to npm ci --ignore-scripts if symlinking fails (e.g. OS permissions).
    }
  }

  const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const res = spawnSync(npmBin, ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], {
    cwd: worktreeDir,
    encoding: 'utf8',
    timeout: timeoutMs,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (res.error || res.status !== 0) {
    const detail = res.error?.message || summarizeMessage(res.stderr || res.stdout || `exit ${res.status}`);
    return { ok: false, mode: 'npm-ci', error: detail };
  }
  copyMatchingNativeBuilds(repoNodeModules, wtNodeModules, worktreeDir);
  return { ok: true, mode: 'npm-ci' };
}

function revertSourceChangesToBase(worktreeDir, base, sourceChanges) {
  const restoredForCleanup = [];
  for (const change of sourceChanges) {
    if (change.status === 'M') {
      execFileSync('git', ['restore', '--source', base, '--worktree', '--', change.path], {
        cwd: worktreeDir,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } else if (change.status === 'A') {
      fs.rmSync(path.join(worktreeDir, change.path), { force: true });
    } else if (change.status === 'D') {
      execFileSync('git', ['restore', '--source', base, '--worktree', '--', change.path], {
        cwd: worktreeDir,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      restoredForCleanup.push(change.path);
    } else if (change.status === 'R') {
      // R is D (restore oldPath from base) + A (remove new path).
      execFileSync('git', ['restore', '--source', base, '--worktree', '--', change.oldPath], {
        cwd: worktreeDir,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      restoredForCleanup.push(change.oldPath);
      fs.rmSync(path.join(worktreeDir, change.path), { force: true });
    }
  }
  return restoredForCleanup;
}

function restoreSourceChangesToHead(worktreeDir, restoredForCleanup) {
  for (const relPath of restoredForCleanup) {
    fs.rmSync(path.join(worktreeDir, relPath), { force: true });
  }
  execFileSync('git', ['checkout', '--force', 'HEAD', '--', '.'], {
    cwd: worktreeDir,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function runVitestJson(worktreeDir, args, reportFile, timeoutMs) {
  const vitestEntry = path.join(worktreeDir, 'node_modules', 'vitest', 'vitest.mjs');
  if (!fs.existsSync(vitestEntry)) {
    return { ok: false, error: 'vitest binary not found in worktree node_modules' };
  }
  fs.rmSync(reportFile, { force: true });
  const res = spawnSync(
    process.execPath,
    [vitestEntry, ...args, '--reporter=json', `--outputFile=${reportFile}`],
    {
      cwd: worktreeDir,
      encoding: 'utf8',
      timeout: timeoutMs,
      env: { ...process.env, CI: '1', NO_COLOR: '1', FORCE_COLOR: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  if (res.error) {
    return { ok: false, error: res.error.code === 'ETIMEDOUT' ? 'vitest_timeout' : res.error.message };
  }
  if (!fs.existsSync(reportFile)) {
    const detail = summarizeMessage(res.stderr || res.stdout || `vitest exited with ${res.status} without JSON report`);
    return { ok: false, error: detail };
  }
  try {
    const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
    return { ok: true, report, exitCode: res.status };
  } catch (err) {
    return { ok: false, error: `Failed to parse vitest JSON report: ${err instanceof Error ? err.message : String(err)}` };
  }
}

function makeSummary(analysis) {
  return {
    outcome: analysis.outcome,
    passedCount: analysis.passedCount,
    failedCount: analysis.failedCount,
    assertionFailures: analysis.assertionFailures,
    inconclusiveFailures: analysis.inconclusiveFailures,
    otherFailures: analysis.otherFailures,
  };
}

function cleanupWorktree(repoRoot, worktreeDir, scratchDir) {
  if (worktreeDir) {
    const wtNodeModules = path.join(worktreeDir, 'node_modules');
    try {
      if (fs.lstatSync(wtNodeModules).isSymbolicLink()) {
        fs.unlinkSync(wtNodeModules);
      }
    } catch {
      // Ignore if absent
    }
    try {
      execFileSync('git', ['worktree', 'remove', '--force', worktreeDir], {
        cwd: repoRoot,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch {
      // Fall back to direct removal + prune below.
    }
    fs.rmSync(worktreeDir, { recursive: true, force: true });
    try {
      execFileSync('git', ['worktree', 'prune'], {
        cwd: repoRoot,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch {
      // Ignore
    }
  }
  if (scratchDir) {
    fs.rmSync(scratchDir, { recursive: true, force: true });
  }
}

function buildResult(partial) {
  return {
    verdict: partial.verdict,
    verdictSv: VERDICT_SV[partial.verdict],
    reason: partial.reason,
    ref: partial.ref,
    base: partial.base ?? null,
    head: partial.head ?? null,
    depsMode: partial.depsMode ?? null,
    changedSourceFiles: partial.changedSourceFiles ?? [],
    changedTestFiles: partial.changedTestFiles ?? [],
    warnings: partial.warnings ?? [],
    redPhase: partial.redPhase ?? { run1: null, run2: null },
    greenPhase: partial.greenPhase ?? { changedTests: null, relatedTests: null },
  };
}

/**
 * Runs the full verify-fix workflow against a git commit or range in `options.repoRoot`.
 */
export function verifyFix(refSpec, options = {}) {
  const repoRoot = path.resolve(options.repoRoot ?? process.cwd());
  const timeoutMs = options.timeoutMs ?? 180_000;
  const installTimeoutMs = options.installTimeoutMs ?? 300_000;

  let base;
  let head;
  try {
    ({ base, head } = resolveBaseAndHead(refSpec, repoRoot));
  } catch (err) {
    return buildResult({
      verdict: 'inconclusive',
      reason: `invalid_ref: ${err instanceof Error ? err.message : String(err)}`,
      ref: refSpec,
    });
  }

  let changes;
  try {
    const rawDiff = gitBuffer(['diff', '--name-status', '-M', '-z', base, head], repoRoot);
    changes = parseNameStatusZ(rawDiff);
  } catch (err) {
    return buildResult({
      verdict: 'inconclusive',
      reason: `git_diff_failed: ${err instanceof Error ? err.message : String(err)}`,
      ref: refSpec,
      base,
      head,
    });
  }

  const { sourceChanges, testFiles } = classifyChanges(changes);
  const changedSourceFiles = [
    ...new Set(
      sourceChanges.flatMap((c) => (c.status === 'R' ? [c.oldPath, c.path] : [c.path]))
    ),
  ].sort();

  if (sourceChanges.length === 0) {
    return buildResult({
      verdict: 'inconclusive',
      reason: 'no_source_files_changed',
      ref: refSpec,
      base,
      head,
      changedSourceFiles,
      changedTestFiles: testFiles,
    });
  }

  if (testFiles.length === 0) {
    return buildResult({
      verdict: 'fail',
      reason: 'no_tests_changed',
      ref: refSpec,
      base,
      head,
      changedSourceFiles,
      changedTestFiles: testFiles,
    });
  }

  const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sshs3-verify-fix-'));
  const worktreeDir = path.join(scratchDir, 'wt');
  const warnings = [];

  try {
    try {
      execFileSync('git', ['worktree', 'add', '--detach', worktreeDir, head], {
        cwd: repoRoot,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      return buildResult({
        verdict: 'inconclusive',
        reason: `worktree_create_failed: ${err instanceof Error ? err.message : String(err)}`,
        ref: refSpec,
        base,
        head,
        changedSourceFiles,
        changedTestFiles: testFiles,
      });
    }

    // Warn when any changed test mocks a source module touched by the fix.
    for (const testFile of testFiles) {
      const fullTestPath = path.join(worktreeDir, testFile);
      if (fs.existsSync(fullTestPath)) {
        const content = fs.readFileSync(fullTestPath, 'utf8');
        warnings.push(...detectMockedSourceModules(testFile, content, changedSourceFiles));
      }
    }

    const deps = setupDependencies(repoRoot, worktreeDir, installTimeoutMs);
    const depsMode = deps.mode;
    if (!deps.ok) {
      return buildResult({
        verdict: 'inconclusive',
        reason: `deps_install_failed: ${deps.error}`,
        ref: refSpec,
        base,
        head,
        depsMode,
        changedSourceFiles,
        changedTestFiles: testFiles,
        warnings,
      });
    }

    // --- Red-test phase: revert only source files to <base> ---
    let restoredForCleanup;
    try {
      restoredForCleanup = revertSourceChangesToBase(worktreeDir, base, sourceChanges);
    } catch (err) {
      return buildResult({
        verdict: 'inconclusive',
        reason: `revert_source_failed: ${err instanceof Error ? err.message : String(err)}`,
        ref: refSpec,
        base,
        head,
        depsMode,
        changedSourceFiles,
        changedTestFiles: testFiles,
        warnings,
      });
    }

    const redRun1Raw = runVitestJson(
      worktreeDir,
      ['run', ...testFiles],
      path.join(scratchDir, 'red-1.json'),
      timeoutMs
    );
    if (!redRun1Raw.ok) {
      return buildResult({
        verdict: 'inconclusive',
        reason: `red_run1_error: ${redRun1Raw.error}`,
        ref: refSpec,
        base,
        head,
        depsMode,
        changedSourceFiles,
        changedTestFiles: testFiles,
        warnings,
      });
    }
    const red1 = analyzeVitestReport(redRun1Raw.report);

    const redRun2Raw = runVitestJson(
      worktreeDir,
      ['run', ...testFiles],
      path.join(scratchDir, 'red-2.json'),
      timeoutMs
    );
    if (!redRun2Raw.ok) {
      return buildResult({
        verdict: 'inconclusive',
        reason: `red_run2_error: ${redRun2Raw.error}`,
        ref: refSpec,
        base,
        head,
        depsMode,
        changedSourceFiles,
        changedTestFiles: testFiles,
        warnings,
        redPhase: { run1: makeSummary(red1), run2: null },
      });
    }
    const red2 = analyzeVitestReport(redRun2Raw.report);

    const redPhase = { run1: makeSummary(red1), run2: makeSummary(red2) };

    if (red1.signature !== red2.signature) {
      return buildResult({
        verdict: 'flaky',
        reason: `red_runs_differ (${red1.outcome} vs ${red2.outcome})`,
        ref: refSpec,
        base,
        head,
        depsMode,
        changedSourceFiles,
        changedTestFiles: testFiles,
        warnings,
        redPhase,
      });
    }

    if (red1.outcome === 'passed') {
      return buildResult({
        verdict: 'fail',
        reason: 'tests_passed_without_fix',
        ref: refSpec,
        base,
        head,
        depsMode,
        changedSourceFiles,
        changedTestFiles: testFiles,
        warnings,
        redPhase,
      });
    }

    if (red1.outcome === 'inconclusive') {
      const sample =
        red1.inconclusiveFailures[0]?.message ||
        red1.otherFailures[0]?.message ||
        'non_assertion_failure_without_fix';
      return buildResult({
        verdict: 'inconclusive',
        reason: `red_phase_inconclusive: ${sample}`,
        ref: refSpec,
        base,
        head,
        depsMode,
        changedSourceFiles,
        changedTestFiles: testFiles,
        warnings,
        redPhase,
      });
    }

    // --- Green-test phase: restore source files to <head> and run changed + related tests ---
    try {
      restoreSourceChangesToHead(worktreeDir, restoredForCleanup);
    } catch (err) {
      return buildResult({
        verdict: 'inconclusive',
        reason: `restore_head_failed: ${err instanceof Error ? err.message : String(err)}`,
        ref: refSpec,
        base,
        head,
        depsMode,
        changedSourceFiles,
        changedTestFiles: testFiles,
        warnings,
        redPhase,
      });
    }

    const greenChangedRaw = runVitestJson(
      worktreeDir,
      ['run', ...testFiles],
      path.join(scratchDir, 'green-changed.json'),
      timeoutMs
    );
    if (!greenChangedRaw.ok) {
      return buildResult({
        verdict: 'inconclusive',
        reason: `green_changed_error: ${greenChangedRaw.error}`,
        ref: refSpec,
        base,
        head,
        depsMode,
        changedSourceFiles,
        changedTestFiles: testFiles,
        warnings,
        redPhase,
      });
    }
    const greenChanged = analyzeVitestReport(greenChangedRaw.report);
    if (greenChanged.outcome !== 'passed') {
      const nativeOnly = isNativeAddonLoadFailureOnly(greenChanged);
      return buildResult({
        verdict: nativeOnly ? 'inconclusive' : 'fail',
        reason: nativeOnly
          ? `green_changed_native_module_error: ${greenChanged.inconclusiveFailures[0].message}`
          : 'tests_failed_with_fix',
        ref: refSpec,
        base,
        head,
        depsMode,
        changedSourceFiles,
        changedTestFiles: testFiles,
        warnings,
        redPhase,
        greenPhase: { changedTests: makeSummary(greenChanged), relatedTests: null },
      });
    }

    const sourceFilesAtHead = sourceChanges
      .filter((c) => c.status !== 'D')
      .map((c) => c.path);

    let greenRelatedSummary = null;
    if (sourceFilesAtHead.length > 0) {
      const greenRelatedRaw = runVitestJson(
        worktreeDir,
        ['related', '--run', '--passWithNoTests', ...sourceFilesAtHead],
        path.join(scratchDir, 'green-related.json'),
        timeoutMs
      );
      if (!greenRelatedRaw.ok) {
        return buildResult({
          verdict: 'inconclusive',
          reason: `green_related_error: ${greenRelatedRaw.error}`,
          ref: refSpec,
          base,
          head,
          depsMode,
          changedSourceFiles,
          changedTestFiles: testFiles,
          warnings,
          redPhase,
          greenPhase: { changedTests: makeSummary(greenChanged), relatedTests: null },
        });
      }
      const greenRelated = analyzeVitestReport(greenRelatedRaw.report);
      greenRelatedSummary = makeSummary(greenRelated);
      if (greenRelated.outcome !== 'passed') {
        // Only an assertion failure shows that the fix broke something. A related test that cannot be loaded
        // (import or transform error, native module, timeout) may have been broken before the fix, so it is
        // reported as inconclusive instead of being held against the fix.
        const brokeByAssertion = greenRelated.outcome === 'assertion_fail';
        const sample =
          greenRelated.inconclusiveFailures[0]?.message ||
          greenRelated.otherFailures[0]?.message ||
          'non_assertion_failure';
        return buildResult({
          verdict: brokeByAssertion ? 'fail' : 'inconclusive',
          reason: brokeByAssertion ? 'related_tests_failed_with_fix' : `related_tests_not_runnable: ${sample}`,
          ref: refSpec,
          base,
          head,
          depsMode,
          changedSourceFiles,
          changedTestFiles: testFiles,
          warnings,
          redPhase,
          greenPhase: { changedTests: makeSummary(greenChanged), relatedTests: greenRelatedSummary },
        });
      }
    }

    return buildResult({
      verdict: 'pass',
      reason: 'verified',
      ref: refSpec,
      base,
      head,
      depsMode,
      changedSourceFiles,
      changedTestFiles: testFiles,
      warnings,
      redPhase,
      greenPhase: { changedTests: makeSummary(greenChanged), relatedTests: greenRelatedSummary },
    });
  } finally {
    cleanupWorktree(repoRoot, worktreeDir, scratchDir);
  }
}

export function exitCodeForVerdict(verdict) {
  return EXIT_CODE[verdict] ?? 2;
}

function main(args) {
  const refSpec = args[0];
  if (!refSpec || refSpec === '-h' || refSpec === '--help') {
    process.stderr.write('Usage: node scripts/verify-fix.mjs <commit | base..head | base...head>\n');
    process.exit(2);
  }
  const result = verifyFix(refSpec);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exit(exitCodeForVerdict(result.verdict));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2));
}
