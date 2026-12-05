import { describe, it, expect } from 'vitest';
import {
  CLOSE_INHERITED_FDS_SCRIPT,
  CLOSE_INHERITED_FDS_SNIPPET,
  wrapShellWithFdCleanup,
} from '../../src/main/ssh/localShellLaunch';

describe('localShellLaunch', () => {
  it('starts the shell through /bin/sh with the user shell and its arguments after "--"', () => {
    expect(wrapShellWithFdCleanup('/usr/bin/zsh', ['-l'])).toEqual({
      file: '/bin/sh',
      args: ['-c', CLOSE_INHERITED_FDS_SCRIPT, '--', '/usr/bin/zsh', '-l'],
    });
  });

  it('never splices the shell path into the script text, so a path with quotes or $() stays data', () => {
    const evil = "/bin/zsh'; touch /tmp/pwned; '$(id)";
    const { args } = wrapShellWithFdCleanup(evil, []);
    expect(args[1]).not.toContain('pwned');
    expect(args.slice(3)).toEqual([evil]);
  });

  it('ends with exec "$@" and keeps the fd-closing statements on one line', () => {
    expect(CLOSE_INHERITED_FDS_SCRIPT.endsWith(' exec "$@"')).toBe(true);
    expect(CLOSE_INHERITED_FDS_SNIPPET).not.toContain('\n');
    expect(CLOSE_INHERITED_FDS_SNIPPET).toContain('/proc/self/fd');
  });
});
