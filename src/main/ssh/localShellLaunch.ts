/**
 * How the local shell is started on Linux.
 *
 * node-pty uses `forkpty()`, which does not close file descriptors above stderr, and Electron has dozens open
 * (GPU cache, Dawn Graphite cache, sockets, render nodes). When a command in the shell makes an SELinux domain
 * transition (k3s/kubectl running iptables-restore, say) the kernel checks every inherited fd and logs AVC denials
 * if the target domain cannot reach the Electron cache files. A small `/bin/sh` wrapper therefore closes every fd
 * above 2 before it `exec`s the real shell.
 *
 * The wrapper has to run in whatever `/bin/sh` is. On Debian and Ubuntu that is dash, which only accepts a ONE-digit
 * fd number in a redirection: `exec 142>&-` is parsed as the command "142", which does not exist, and the shell exits
 * with 127 before the user sees a prompt. Any inherited fd numbered 10 or higher (a CI runner leaves 142 and 145
 * open, some terminals and launchers leak them too) therefore killed the local terminal. The wrapper now checks once
 * whether its shell can redirect a two-digit fd and only touches fds 10 and up when it can. Under dash those are left
 * open, which is the state before the wrapper existed; the SELinux log noise this guards against is a Fedora/RHEL
 * matter, where `/bin/sh` is bash and every fd is still closed.
 */

/**
 * POSIX sh statements that close every inherited fd above 2. Also used by the relaunch helper in
 * update/linuxRelaunch.ts, which has the same need and used to have the same bug.
 */
export const CLOSE_INHERITED_FDS_SNIPPET =
  // Can this sh redirect a two-digit fd? dash cannot: it tries to run the command "10", so the probe fails.
  'multi=; ( eval "exec 10>&-" ) 2>/dev/null && multi=1; ' +
  'for fd in $(ls /proc/self/fd 2>/dev/null); do ' +
  'case "$fd" in ""|*[!0-9]*) continue ;; esac; ' +
  '[ "$fd" -gt 2 ] || continue; ' +
  '[ "$fd" -lt 10 ] || [ -n "$multi" ] || continue; ' +
  'eval "exec $fd>&-" 2>/dev/null; ' +
  'done;';

/** POSIX sh. Runs as `sh -c <script> -- <shell> [args...]`. */
export const CLOSE_INHERITED_FDS_SCRIPT = `${CLOSE_INHERITED_FDS_SNIPPET} exec "$@"`;

/** The command line that starts `shell` with `shellArgs` after the inherited fds have been closed. */
export function wrapShellWithFdCleanup(shell: string, shellArgs: readonly string[]): { file: string; args: string[] } {
  return { file: '/bin/sh', args: ['-c', CLOSE_INHERITED_FDS_SCRIPT, '--', shell, ...shellArgs] };
}
