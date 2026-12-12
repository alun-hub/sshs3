export interface CredentialStorageHintOptions {
  canEditSecret: boolean;
  isTeamVault: boolean;
  /** `null` while the OS keyring check is still in flight or unavailable. */
  encryptionAvailable: boolean | null;
}

export interface StorageHint {
  text: string;
  isWarning: boolean;
}

const SSH_LOGIN_HINT_PREFIX = 'Required for SFTP in File Manager and enables automatic login in the terminal.';
const SSH_LOGIN_HINT_SUFFIX = "If left blank, you'll be prompted for the password when connecting.";

/**
 * Helper text for the SSH profile Password field. Distinguishes read-only Team Vault members,
 * Team Vault admins (whose secrets live inside the AES-256-GCM vault payload, not OS safeStorage),
 * and personal profiles with or without an available OS keyring.
 */
export function sshPasswordStorageHint({
  canEditSecret,
  isTeamVault,
  encryptionAvailable,
}: CredentialStorageHintOptions): StorageHint {
  if (!canEditSecret) {
    return {
      text: 'Only a Team Vault admin can see or change this password. You can still connect using it.',
      isWarning: false,
    };
  }
  if (isTeamVault) {
    return {
      text: `${SSH_LOGIN_HINT_PREFIX} Stored encrypted in the Team Vault. ${SSH_LOGIN_HINT_SUFFIX}`,
      isWarning: false,
    };
  }
  if (encryptionAvailable === false) {
    return {
      text: `${SSH_LOGIN_HINT_PREFIX} Stored in plaintext on disk (no OS keyring available). ${SSH_LOGIN_HINT_SUFFIX}`,
      isWarning: true,
    };
  }
  if (encryptionAvailable === true) {
    return {
      text: `${SSH_LOGIN_HINT_PREFIX} Stored encrypted in the OS Keychain/DPAPI. ${SSH_LOGIN_HINT_SUFFIX}`,
      isWarning: false,
    };
  }
  return {
    text: `${SSH_LOGIN_HINT_PREFIX} ${SSH_LOGIN_HINT_SUFFIX}`,
    isWarning: false,
  };
}

/**
 * Short warning shown on sibling secret fields (SSH passphrase, proxy passwords, S3 static
 * credentials) only when a personal profile will actually write saved secrets in plaintext.
 */
export function plaintextCredentialWarning({
  canEditSecret,
  isTeamVault,
  encryptionAvailable,
}: CredentialStorageHintOptions): string | null {
  if (!canEditSecret || isTeamVault || encryptionAvailable !== false) return null;
  return 'No OS keyring available — saved secrets are stored in plaintext on disk.';
}
