import { describe, it, expect } from 'vitest';
import {
  plaintextCredentialWarning,
  sshPasswordStorageHint,
} from '../../src/renderer/src/lib/credentialStorageHint';

describe('sshPasswordStorageHint', () => {
  it('returns the admin-only notice when canEditSecret is false', () => {
    const hint = sshPasswordStorageHint({ canEditSecret: false, isTeamVault: true, encryptionAvailable: false });
    expect(hint.isWarning).toBe(false);
    expect(hint.text).toContain('Team Vault admin');
  });

  it('describes Team Vault encryption for Team Vault admins regardless of OS keyring availability', () => {
    const hint = sshPasswordStorageHint({ canEditSecret: true, isTeamVault: true, encryptionAvailable: false });
    expect(hint.isWarning).toBe(false);
    expect(hint.text).toContain('Stored encrypted in the Team Vault.');
    expect(hint.text).not.toContain('Keychain');
    expect(hint.text).not.toContain('plaintext');
  });

  it('warns about plaintext storage for personal profiles when OS keyring is unavailable', () => {
    const hint = sshPasswordStorageHint({ canEditSecret: true, isTeamVault: false, encryptionAvailable: false });
    expect(hint.isWarning).toBe(true);
    expect(hint.text).toContain('Stored in plaintext on disk (no OS keyring available).');
    expect(hint.text).not.toContain('Keychain');
  });

  it('describes OS Keychain/DPAPI encryption for personal profiles when OS keyring is available', () => {
    const hint = sshPasswordStorageHint({ canEditSecret: true, isTeamVault: false, encryptionAvailable: true });
    expect(hint.isWarning).toBe(false);
    expect(hint.text).toContain('Stored encrypted in the OS Keychain/DPAPI.');
  });

  it('makes no encryption claim while the status check is still unknown (null)', () => {
    const hint = sshPasswordStorageHint({ canEditSecret: true, isTeamVault: false, encryptionAvailable: null });
    expect(hint.isWarning).toBe(false);
    expect(hint.text).not.toContain('Keychain');
    expect(hint.text).not.toContain('plaintext');
  });
});

describe('plaintextCredentialWarning', () => {
  it('returns a warning only for editable personal profiles without an OS keyring', () => {
    expect(plaintextCredentialWarning({ canEditSecret: true, isTeamVault: false, encryptionAvailable: false })).toMatch(
      /stored in plaintext on disk/i
    );
    expect(plaintextCredentialWarning({ canEditSecret: true, isTeamVault: false, encryptionAvailable: true })).toBeNull();
    expect(plaintextCredentialWarning({ canEditSecret: true, isTeamVault: false, encryptionAvailable: null })).toBeNull();
    expect(plaintextCredentialWarning({ canEditSecret: true, isTeamVault: true, encryptionAvailable: false })).toBeNull();
    expect(plaintextCredentialWarning({ canEditSecret: false, isTeamVault: true, encryptionAvailable: false })).toBeNull();
  });
});
