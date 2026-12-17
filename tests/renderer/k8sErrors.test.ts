import { describe, it, expect } from 'vitest';
import { describeError, formatK8sExecExitMessage, K8S_NO_SHELL_DEBUG_HINT } from '../../src/renderer/src/lib/k8sErrors';

describe('k8sErrors describeError', () => {
  it('maps ECONNREFUSED to user-friendly message', () => {
    const err = new Error('connect ECONNREFUSED 127.0.0.1:6443');
    expect(describeError(err)).toContain('Connection refused');
  });

  it('maps ENOTFOUND to user-friendly message', () => {
    const err = new Error('getaddrinfo ENOTFOUND k8s.example.com');
    expect(describeError(err)).toContain('Host not found');
  });

  it('maps 401 unauthorized to user-friendly message', () => {
    const err = new Error('HTTP 401 Unauthorized');
    expect(describeError(err)).toContain('Not authorized');
  });

  it('maps self-signed certificate error to user-friendly message', () => {
    const err = new Error('unable to verify the first certificate (self-signed)');
    expect(describeError(err)).toContain('TLS certificate problem');
  });

  it('walks error cause chain', () => {
    const inner = new Error('connect ECONNREFUSED');
    const outer = new TypeError('fetch failed');
    (outer as any).cause = inner;
    expect(describeError(outer)).toContain('Connection refused');
  });

  it('strips Electron remote method prefix', () => {
    const err = new Error("Error invoking remote method 'k8s:list-pods': namespace not found");
    expect(describeError(err)).toBe('namespace not found');
  });

  it('handles non-error objects gracefully', () => {
    expect(describeError('unexpected string error')).toBe('unexpected string error');
  });
});

describe('formatK8sExecExitMessage', () => {
  it('explains shell-less containers and points to Debug on immediate Failure with no output', () => {
    const out = formatK8sExecExitMessage({ status: 'Failure' }, { receivedOutput: false });
    expect(out).toContain('[Session terminated: Failure]');
    expect(out).toContain(K8S_NO_SHELL_DEBUG_HINT);
  });

  it('includes the API status message and Debug hint when the shell executable is missing', () => {
    const out = formatK8sExecExitMessage(
      {
        status: 'Failure',
        reason: 'InternalError',
        message: 'OCI runtime exec failed: exec: "/bin/sh": stat /bin/sh: no such file or directory',
      },
      { receivedOutput: true, receivedUserInput: false }
    );
    expect(out).toContain('stat /bin/sh: no such file or directory');
    expect(out).toContain(K8S_NO_SHELL_DEBUG_HINT);
  });

  it('detects OCI runtime exec failure printed on initial output before any user input', () => {
    const out = formatK8sExecExitMessage(
      { status: 'Failure' },
      {
        receivedOutput: true,
        receivedUserInput: false,
        initialOutput: 'OCI runtime exec failed: exec failed: executable file not found in $PATH',
      }
    );
    expect(out).toContain(K8S_NO_SHELL_DEBUG_HINT);
  });

  it('does not show the distroless hint after a normal shell session exits non-zero', () => {
    const out = formatK8sExecExitMessage(
      { status: 'Failure', reason: 'NonZeroExitCode', message: 'command terminated with exit code 1' },
      { receivedOutput: true, receivedUserInput: true }
    );
    expect(out).toContain('command terminated with exit code 1');
    expect(out).not.toContain(K8S_NO_SHELL_DEBUG_HINT);
  });

  it('does not show the distroless hint when an interactive shell exits with code 127', () => {
    const out = formatK8sExecExitMessage(
      { status: 'Failure', reason: 'NonZeroExitCode', message: 'command terminated with exit code 127' },
      { receivedOutput: true, receivedUserInput: true }
    );
    expect(out).toContain('command terminated with exit code 127');
    expect(out).not.toContain(K8S_NO_SHELL_DEBUG_HINT);
  });

  it('does not show the distroless hint for RBAC or container-not-found failures', () => {
    const out = formatK8sExecExitMessage(
      { status: 'Failure', reason: 'Forbidden', message: 'pods "web" is forbidden' },
      { receivedOutput: false }
    );
    expect(out).toContain('pods "web" is forbidden');
    expect(out).not.toContain(K8S_NO_SHELL_DEBUG_HINT);
  });

  it('strips escape sequences from remote Kubernetes API status messages', () => {
    const out = formatK8sExecExitMessage(
      { status: 'Failure', message: '\x1b]52;c;evil\x07stat /bin/sh: no such file or directory' },
      { receivedOutput: false }
    );
    expect(out).not.toContain('\x1b]52');
    expect(out).toContain('stat /bin/sh: no such file or directory');
  });

  it('prints only the standard termination notice on Success', () => {
    const out = formatK8sExecExitMessage({ status: 'Success' }, { receivedOutput: false });
    expect(out).toBe('\r\n\x1b[33m[Session terminated: Success]\x1b[0m\r\n');
  });
});
