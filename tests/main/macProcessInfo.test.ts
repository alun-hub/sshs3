import { describe, expect, it } from 'vitest';
import { macHasSshChild, macProcessCwd } from '../../src/main/ssh/macProcessInfo';

// Asks the real system tools, so it only runs on macOS.
describe.runIf(process.platform === 'darwin')('macProcessInfo on a real macOS', () => {
  it("reads this process's working directory", async () => {
    expect(await macProcessCwd(process.pid)).toBe(process.cwd());
  });

  it('finds no ssh child of this process, and answers null/false for a process that does not exist', async () => {
    expect(await macHasSshChild(process.pid)).toBe(false);
    expect(await macProcessCwd(999999)).toBeNull();
    expect(await macHasSshChild(999999)).toBe(false);
  });
});

describe.runIf(process.platform === 'darwin')('macShellCwd on a real macOS', () => {
  it("returns the directory of a process without an ssh child, and null without a pid", async () => {
    const { macShellCwd } = await import('../../src/main/ssh/macProcessInfo');
    expect(await macShellCwd(process.pid)).toBe(process.cwd());
    expect(await macShellCwd(null)).toBeNull();
  });
});
