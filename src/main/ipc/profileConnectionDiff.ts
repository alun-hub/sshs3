import type { SSHConnectionConfig } from '../../shared/types/ssh';
import type { S3Config } from '../../shared/types/storage';

/**
 * Profile fields that only affect UI organisation, history, or terminal-only features —
 * never an active SFTP/S3 storage connection. Using a denylist of metadata fields rather
 * than an allowlist of connection fields ensures any newly added connection option still
 * invalidates the cached provider when edited.
 */
const SSH_METADATA_ONLY_KEYS = new Set<string>([
  'name',
  'group',
  'tags',
  'system',
  'lastUsedAt',
  'updatedAt',
  'deletedAt',
  'initialPath',
  'initialLocalPath',
  'tunnels',
  'poolId',
  'dotfilesSyncPolicy',
  'autoReconnect',
  'maxReconnectAttempts',
  'reconnectDelayMs',
  'hasPassword',
  'teamVaultProfileRef',
]);

const S3_METADATA_ONLY_KEYS = new Set<string>([
  'name',
  'group',
  'tags',
  'lastUsedAt',
  'updatedAt',
  'deletedAt',
  'initialPath',
  'hasSecretAccessKey',
  'teamVaultProfileRef',
]);

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) {
        out[key] = canonicalize(v);
      }
    }
    return out;
  }
  return value;
}

function sshConnectionFingerprint(config: SSHConnectionConfig): string {
  const filtered: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    if (SSH_METADATA_ONLY_KEYS.has(key) || value === undefined) continue;
    if (key === 'extraOptions' && value && typeof value === 'object' && Object.keys(value).length === 0) {
      continue;
    }
    filtered[key] = value;
  }
  filtered.port = config.port ?? 22;
  return JSON.stringify(canonicalize(filtered));
}

function s3ConnectionFingerprint(config: S3Config): string {
  const filtered: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    if (S3_METADATA_ONLY_KEYS.has(key) || value === undefined) continue;
    filtered[key] = value;
  }
  filtered.authMode = config.authMode ?? 'static';
  return JSON.stringify(canonicalize(filtered));
}

/** True when saving `next` changes any SSH/SFTP connection setting compared to `prev`. */
export function sshConnectionSettingsChanged(
  prev: SSHConnectionConfig | undefined,
  next: SSHConnectionConfig
): boolean {
  if (!prev) return true;
  return sshConnectionFingerprint(prev) !== sshConnectionFingerprint(next);
}

/** True when saving `next` changes any S3 connection setting compared to `prev`. */
export function s3ConnectionSettingsChanged(
  prev: S3Config | undefined,
  next: S3Config
): boolean {
  if (!prev) return true;
  return s3ConnectionFingerprint(prev) !== s3ConnectionFingerprint(next);
}
