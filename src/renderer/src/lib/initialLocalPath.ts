import type { SSHConnectionConfig } from '@shared/types/ssh';

/**
 * Resolves a profile's `initialLocalPath` for the local file-manager pane.
 * Returns `undefined` when empty/whitespace. Expands a leading `~`, `~/`, or `~\`
 * using `homeDir`, preserving the home directory's path separator so Windows paths stay clean.
 */
export function resolveInitialLocalPath(raw: string | undefined, homeDir?: string): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  if (!homeDir) return trimmed;
  if (trimmed === '~') return homeDir;
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    const sep = homeDir.includes('\\') ? '\\' : '/';
    const base = homeDir.replace(/[\\/]+$/, '');
    const rest = trimmed.slice(2).replace(/[\\/]+/g, sep);
    return rest ? `${base}${sep}${rest}` : base || sep;
  }
  return trimmed;
}

/**
 * Returns the resolved `initialLocalPath` for an SSH profile, or `undefined` when the profile
 * comes from a Team Vault (`teamVaultProfileRef` is set). Local folders are machine-specific, and
 * accepting a path written by another vault member would let a Team Vault admin point a Windows
 * member's local pane at a UNC share (`\\host\share`), leaking NetNTLMv2 credentials on connect.
 */
export function profileInitialLocalPath(
  config: Pick<SSHConnectionConfig, 'initialLocalPath' | 'teamVaultProfileRef'> | undefined,
  homeDir?: string
): string | undefined {
  if (!config || config.teamVaultProfileRef) return undefined;
  return resolveInitialLocalPath(config.initialLocalPath, homeDir);
}
