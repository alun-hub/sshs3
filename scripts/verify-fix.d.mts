// Types for scripts/verify-fix.mjs, so TypeScript tests can import it.
export type Verdict = 'pass' | 'fail' | 'inconclusive' | 'flaky';
export type VerdictSv = 'håller' | 'håller inte' | 'inconclusive' | 'flaky';
export type FailureKind = 'assertion' | 'inconclusive' | 'other';
export type RunOutcome = 'assertion_fail' | 'inconclusive' | 'passed';

export interface RefRange {
  base: string;
  head: string;
  isSingleCommit: boolean;
  useMergeBase: boolean;
}

export interface FileChange {
  status: string;
  path: string;
  oldPath?: string;
}

export interface ClassifiedChanges {
  sourceChanges: FileChange[];
  testFiles: string[];
  ignoredFiles: string[];
}

export interface FailureDetail {
  file: string;
  test: string;
  message: string;
}

export interface RunSummary {
  outcome: RunOutcome;
  passedCount: number;
  failedCount: number;
  assertionFailures: FailureDetail[];
  inconclusiveFailures: FailureDetail[];
  otherFailures: FailureDetail[];
}

export interface RunAnalysis extends RunSummary {
  signature: string;
}

export interface MockWarning {
  testFile: string;
  mockedSpecifier: string;
  matchedSourceFile: string;
}

export interface VerifyFixOptions {
  repoRoot?: string;
  timeoutMs?: number;
  installTimeoutMs?: number;
}

export interface VerifyFixResult {
  verdict: Verdict;
  verdictSv: VerdictSv;
  reason: string;
  ref: string;
  base: string | null;
  head: string | null;
  depsMode: 'symlink' | 'npm-ci' | null;
  changedSourceFiles: string[];
  changedTestFiles: string[];
  warnings: MockWarning[];
  redPhase: {
    run1: RunSummary | null;
    run2: RunSummary | null;
  };
  greenPhase: {
    changedTests: RunSummary | null;
    relatedTests: RunSummary | null;
  };
}

export declare function normalizeRepoPath(filePath: string): string;
export declare function parseRefRange(input: string): RefRange;
export declare function parseNameStatusZ(output: Buffer | string): FileChange[];
export declare function isTestFile(filePath: string): boolean;
export declare function isExcludedFromRevert(filePath: string): boolean;
export declare function classifyChanges(changes: FileChange[]): ClassifiedChanges;
export declare function classifyFailureMessage(message: string): FailureKind;
export declare function analyzeVitestReport(report: unknown): RunAnalysis;
export declare function detectMockedSourceModules(
  testFilePath: string,
  testContent: string,
  changedSourcePaths: string[]
): MockWarning[];
export declare function verifyFix(refSpec: string, options?: VerifyFixOptions): VerifyFixResult;
export declare function exitCodeForVerdict(verdict: Verdict): number;
