/**
 * Canonicalizes a profile config for dirty comparison: strips `undefined` properties (so absent
 * keys match explicit `undefined`), drops the transient `id` (since `emptyConfig()` generates a
 * fresh UUID), and sorts object keys recursively so property insertion order never causes false
 * positives.
 */
function canonicalize(value: unknown, isRoot = false): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalize(item));
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      if (isRoot && key === 'id') continue;
      const entry = (value as Record<string, unknown>)[key];
      if (entry === undefined) continue;
      out[key] = canonicalize(entry);
    }
    return out;
  }
  return value;
}

/**
 * True when `current` differs from `baseline` in any persisted field (ignoring `id` and absent vs
 * `undefined` keys). Preserves `''` vs `undefined` so switching fields like SSM `awsProfile` from
 * unset (`undefined`) to empty string (`''`) counts as an edit.
 */
export function isProfileDraftDirty<T extends { id?: string }>(baseline: T, current: T): boolean {
  return JSON.stringify(canonicalize(baseline, true)) !== JSON.stringify(canonicalize(current, true));
}
