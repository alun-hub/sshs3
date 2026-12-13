import type { LocalPublicKey } from '@shared/types/ssh';

/** Which key field the choices are for: a FIDO2 security key file (`sk-` keys) or an ordinary private key. */
export type KeyFileKind = 'fido2' | 'privateKey';

export interface KeyFileChoice {
  /** The private key file, as the profile stores it. */
  path: string;
  /** What the list shows: file name, key type and comment. */
  label: string;
}

export interface KeyFileChoices {
  choices: KeyFileChoice[];
  /** Key files found in ~/.ssh that do not fit this field (e.g. ordinary keys when a FIDO2 key is wanted). */
  otherKinds: number;
}

function fileName(p: string): string {
  const parts = p.split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

/**
 * The key files the profile form can offer from `listPublicKeys`: only keys with a private key file beside
 * their `.pub` file, split by whether they are security-key (`sk-`) keys. The source is not checked: when the
 * same key is also loaded in an agent, `dedupeKeys` marks it `fido2`/`smartcard` but keeps the file path.
 * One entry per file, sorted by name.
 */
export function keyFileChoices(keys: readonly LocalPublicKey[], kind: KeyFileKind): KeyFileChoices {
  const byPath = new Map<string, KeyFileChoice>();
  let otherKinds = 0;
  for (const k of keys) {
    if (!k.privateKeyPath) continue;
    const isSk = k.type.startsWith('sk-');
    if (isSk !== (kind === 'fido2')) {
      otherKinds++;
      continue;
    }
    if (byPath.has(k.privateKeyPath)) continue;
    const comment = k.comment ? ` · ${k.comment}` : '';
    byPath.set(k.privateKeyPath, { path: k.privateKeyPath, label: `${fileName(k.privateKeyPath)} (${k.type})${comment}` });
  }
  const choices = [...byPath.values()].sort((a, b) => a.label.localeCompare(b.label));
  return { choices, otherKinds };
}

function normalizeKeyPath(p: string, caseInsensitive: boolean): string {
  const slashes = p.trim().replace(/\\/g, '/');
  return caseInsensitive ? slashes.toLowerCase() : slashes;
}

/**
 * Whether the key field names this listed file. The field may hold `~/.ssh/…` or use `/` on Windows, while the
 * list has the absolute path from main; Windows paths are compared without regard to case.
 */
export function sameKeyFile(fieldValue: string | undefined, filePath: string, caseInsensitive: boolean): boolean {
  if (!fieldValue?.trim()) return false;
  const value = normalizeKeyPath(fieldValue, caseInsensitive);
  const file = normalizeKeyPath(filePath, caseInsensitive);
  if (value === file) return true;
  return value.startsWith('~/') && file.endsWith(value.slice(1));
}
