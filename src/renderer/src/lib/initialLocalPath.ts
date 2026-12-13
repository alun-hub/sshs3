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
