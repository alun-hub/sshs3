import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const OPTIONS = { timeout: 3000, maxBuffer: 256 * 1024 };

/**
 * What a local shell is doing, on macOS. Linux reads this from /proc (see InternalSSHPtySession), which macOS lacks, and
 * the default zsh prompt there shows only the last path component (`sshs3 %`), so the prompt can't stand in for it.
 * Both helpers ask the system tools instead; each call takes some 20 ms, so they are async and never block the main
 * process. Any failure means "unknown": null and false.
 */

/** The working directory of process `pid` (`lsof -Fn` prints `p<pid>`, `fcwd`, `n<path>`), or null. */
export async function macProcessCwd(pid: number): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('/usr/sbin/lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'], OPTIONS);
    const line = stdout.split('\n').find((l) => l.startsWith('n/'));
    return line ? line.slice(1) : null;
  } catch {
    return null;
  }
}

/**
 * Whether process `pid` has a child named exactly `ssh`: an interactive login to another host. `ssh-add`, `ssh-agent`
 * and `sshfs` don't count. pgrep exits 1 when nothing matches.
 */
export async function macHasSshChild(pid: number): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync('/usr/bin/pgrep', ['-P', String(pid), '-x', 'ssh'], OPTIONS);
    return stdout.trim().length > 0;
  } catch {
    return false;
  }
}

/** A local shell's directory, or null while it runs ssh (its local directory then says nothing about the remote one). */
export async function macShellCwd(pid: number | null): Promise<string | null> {
  if (!pid || (await macHasSshChild(pid))) return null;
  return macProcessCwd(pid);
}
