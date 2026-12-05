import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildLinuxRelaunchScript } from './linuxRelaunch';

// The relaunch helper is run for real here, with no mock: only the fallback branch (no systemd-run, no desktop-file
// launcher) closes inherited fds before it starts the app, and that is the branch under test.
const findShell = (candidates: string[]) => candidates.find((c) => fs.existsSync(c));
const dash = findShell(['/usr/bin/dash', '/bin/dash']);
const bash = findShell(['/bin/bash', '/usr/bin/bash']);
const onLinux = process.platform === 'linux';

function runFallbackRelaunch(shell: string, openUpTo: number) {
  // `ls` is the only external command the fallback needs; a PATH holding just it hides systemd-run, gtk-launch and gio.
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'relaunch-bin-'));
  const opened: number[] = [];
  try {
    fs.symlinkSync(fs.realpathSync('/bin/ls'), path.join(bin, 'ls'));
    for (let fd = 3; fd <= openUpTo; fd++) opened.push(fs.openSync('/dev/null', 'r'));
    // A pid that is not running, so the wait loop ends at once; one argument, so only the fallback branch is left.
    const script = buildLinuxRelaunchScript({ pid: 2 ** 22 + 1, execPath: '/bin/echo', appImagePath: '', args: ['relaunched'] });
    return spawnSync(shell, ['-c', script], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe', ...opened],
      env: { PATH: bin },
      timeout: 10_000,
    });
  } finally {
    for (const fd of opened) fs.closeSync(fd);
    fs.rmSync(bin, { recursive: true, force: true });
  }
}

describe('linux relaunch helper and inherited file descriptors', () => {
  it.skipIf(!onLinux || !dash)('relaunches under dash when an inherited fd is numbered 10 or higher', () => {
    const res = runFallbackRelaunch(dash!, 12);
    expect(res.stdout.trim()).toBe('relaunched');
    expect(res.status).toBe(0);
  });

  it.skipIf(!onLinux || !bash)('relaunches under bash with two-digit fds inherited', () => {
    const res = runFallbackRelaunch(bash!, 12);
    expect(res.stdout.trim()).toBe('relaunched');
    expect(res.status).toBe(0);
  });
});
