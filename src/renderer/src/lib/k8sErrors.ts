import { ELECTRON_IPC_PREFIX } from './format';
import type { K8sTerminalExitPayload } from '@shared/types/kubernetes';

/** Known technical failure substrings mapped to actionable, user-facing text. */
export const KNOWN_ERROR_HINTS: Array<{ match: RegExp; hint: string }> = [
  {
    match: /HTTP protocol is not allowed when skipTLSVerify is not set or false/i,
    hint:
      "This cluster's API server uses plain HTTP. Enable \"Skip TLS verification\" for this context, or update your kubeconfig to use an HTTPS endpoint.",
  },
  {
    match: /ECONNREFUSED/,
    hint:
      "Connection refused — the cluster's API server is unreachable at this address. Check that any required port-forward, VPN or proxy is running.",
  },
  {
    match: /ENOTFOUND|EAI_AGAIN/,
    hint: "Host not found — check the cluster's API server address in your kubeconfig.",
  },
  {
    match: /certificate|x509|self[- ]signed/i,
    hint:
      'TLS certificate problem — this app does not trust the certificate presented by the cluster. Check your kubeconfig\'s certificate authority, or enable "Skip TLS verification" if you trust this cluster.',
  },
  {
    match: /\b401\b|unauthorized/i,
    hint: 'Not authorized — your credentials for this context have expired or are invalid. Try logging in again.',
  },
];

/**
 * The k8s client wraps connection failures in a bare `TypeError: fetch failed`
 * with the actual reason (e.g. ECONNREFUSED) nested in `.cause`. Walk the
 * chain, strip Electron's internal IPC error prefix, and map known causes to
 * actionable text instead of showing raw system errors (UX review #12).
 */
export function describeError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const parts: string[] = [err.message];
  let cause: unknown = (err as { cause?: unknown }).cause;
  while (cause instanceof Error) {
    parts.push(cause.message);
    cause = (cause as { cause?: unknown }).cause;
  }
  const raw = parts.join(' — caused by: ').replace(ELECTRON_IPC_PREFIX, '');
  const known = KNOWN_ERROR_HINTS.find((h) => h.match.test(raw));
  return known ? known.hint : raw;
}

const MISSING_SHELL_PATTERNS = [
  /no such file or directory/i,
  /executable file not found/i,
  /not found in \$PATH/i,
  /stat \/bin\/(?:ba|a|z|da)?sh/i,
  /\bexit code 127\b/i,
  /exec failed:.*not found/i,
];

const INITIAL_OUTPUT_SHELL_ERROR_PATTERNS = [
  /OCI runtime exec failed/i,
  /executable file not found/i,
  /not found in \$PATH/i,
  /exec:.*no such file or directory/i,
];

const NON_SHELL_FAILURE_PATTERNS = [
  /\bforbidden\b/i,
  /\bunauthorized\b/i,
  /container\b.*\bnot found/i,
  /pod\b.*\bnot found/i,
  /\bnot running\b/i,
];

export const K8S_NO_SHELL_DEBUG_HINT =
  'Could not start a shell in this container. The image may not contain one (for example a distroless image). Use Debug to attach a debug container with a shell.';

/** Strips C0/C1 control characters (including ESC) so remote API text cannot inject terminal escape sequences. */
function sanitizeTerminalLine(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 0x09 || code === 0x0a || code === 0x0d) {
      out += ' ';
    } else if (code >= 0x20 && code !== 0x7f && (code < 0x80 || code > 0x9f)) {
      out += text[i];
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

export interface K8sExecExitContext {
  receivedOutput: boolean;
  receivedUserInput?: boolean;
  initialOutput?: string;
}

/**
 * Formats the terminal notice shown when a Kubernetes exec session ends.
 * Includes the sanitized Kubernetes API status message when present, and
 * explains the likely shell-less / distroless case with a pointer to Debug.
 */
export function formatK8sExecExitMessage(
  event: K8sTerminalExitPayload,
  ctx: K8sExecExitContext
): string {
  const safeStatus = sanitizeTerminalLine(event.status || 'Unknown') || 'Unknown';
  const lines = [`\x1b[33m[Session terminated: ${safeStatus}]\x1b[0m`];

  if (event.status !== 'Failure') {
    return `\r\n${lines[0]}\r\n`;
  }

  const safeMessage = event.message ? sanitizeTerminalLine(event.message) : '';
  if (safeMessage) {
    lines.push(`\x1b[90m${safeMessage}\x1b[0m`);
  }

  const statusText = `${event.reason ?? ''} ${event.message ?? ''}`;
  const isUnrelatedFailure = NON_SHELL_FAILURE_PATTERNS.some((p) => p.test(statusText));
  const matchesMissingShellStatus = !ctx.receivedUserInput && MISSING_SHELL_PATTERNS.some((p) => p.test(statusText));
  const matchesInitialOutputShellError =
    !ctx.receivedUserInput &&
    Boolean(ctx.initialOutput) &&
    INITIAL_OUTPUT_SHELL_ERROR_PATTERNS.some((p) => p.test(ctx.initialOutput!));

  if (!isUnrelatedFailure && (matchesMissingShellStatus || matchesInitialOutputShellError || !ctx.receivedOutput)) {
    lines.push(`\x1b[36m${K8S_NO_SHELL_DEBUG_HINT}\x1b[0m`);
  }

  return `\r\n${lines.join('\r\n')}\r\n`;
}
