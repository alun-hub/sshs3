// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { SSHProfileForm } from '../../src/renderer/src/components/ConnectionModal/SSHProfileForm';
import { S3ProfileForm } from '../../src/renderer/src/components/ConnectionModal/S3ProfileForm';
import { ConnectionManagerModal } from '../../src/renderer/src/components/ConnectionModal/ConnectionManagerModal';
import { ConfirmProvider } from '../../src/renderer/src/components/ConfirmDialog';
import type { SSHConnectionConfig } from '../../src/shared/types/ssh';
import type { S3Config } from '../../src/shared/types/storage';

function mockMultissh(credentialEncryptionAvailable: boolean) {
  window.multissh = {
    dotfilePoolsGet: vi.fn().mockResolvedValue([]),
    profilesGet: vi.fn().mockResolvedValue({ ssh: [], s3: [], folders: [] }),
    smartcardDetect: vi.fn().mockResolvedValue([]),
    settingsGet: vi.fn().mockResolvedValue({}),
    policyGet: vi.fn().mockResolvedValue({ managed: [], features: {}, warnings: [] }),
    getSecurityStatus: vi.fn().mockResolvedValue({
      credentialEncryptionAvailable,
      undecryptableSecretCount: 0,
    }),
    teamVaultList: vi.fn().mockResolvedValue([]),
    teamVaultGetStatus: vi.fn().mockResolvedValue({ exists: false, unlocked: false }),
    teamVaultGetPayload: vi.fn().mockResolvedValue({ ssh: [], s3: [] }),
    onTeamVaultSyncStatus: vi.fn().mockReturnValue(() => {}),
    onTeamVaultChanged: vi.fn().mockReturnValue(() => {}),
  } as unknown as typeof window.multissh;
}

describe('Credential storage hints in profile forms', () => {
  beforeEach(() => {
    mockMultissh(true);
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('SSHProfileForm warns that passwords are stored in plaintext when OS keyring encryption is unavailable, and exposes the hint via aria-describedby', async () => {
    mockMultissh(false);

    render(<SSHProfileForm onSave={vi.fn()} onCancel={vi.fn()} />);

    const passwordInput = screen.getByLabelText(/^Password$/i);
    await waitFor(() => {
      expect(passwordInput).toHaveAccessibleDescription(/stored in plaintext on disk/i);
    });
    expect(screen.queryByText(/Stored encrypted in the OS Keychain\/DPAPI/i)).not.toBeInTheDocument();
  });

  it('SSHProfileForm describes OS Keychain/DPAPI encryption when OS keyring encryption is available', async () => {
    mockMultissh(true);

    render(<SSHProfileForm onSave={vi.fn()} onCancel={vi.fn()} />);

    const passwordInput = screen.getByLabelText(/^Password$/i);
    await waitFor(() => {
      expect(passwordInput).toHaveAccessibleDescription(/Stored encrypted in the OS Keychain\/DPAPI/i);
    });
    expect(screen.queryByText(/plaintext on disk/i)).not.toBeInTheDocument();
  });

  it('ConnectionManagerModal tells Team Vault admins that secrets are encrypted in the Team Vault even when no OS keyring is available', async () => {
    mockMultissh(false);
    const unlockedVault = {
      exists: true,
      vaultId: 'vault-acme',
      vaultName: 'Acme Infra Team',
      unlocked: true,
      filePath: '/tmp/vault.age',
      members: [{ recipientId: 'alice@piv:abc', role: 'admin', addedAt: '2026-01-01T00:00:00Z' }],
      adminCount: 1,
      selfRecipientId: 'alice@piv:abc',
      selfIdentityFilePath: '/tmp/alice-identity.txt',
      selfRole: 'admin',
    };
    window.multissh.teamVaultList = vi.fn().mockResolvedValue([unlockedVault]) as any;
    window.multissh.teamVaultGetStatus = vi.fn().mockResolvedValue(unlockedVault) as any;
    window.multissh.teamVaultGetPayload = vi.fn().mockResolvedValue({ ssh: [], s3: [] }) as any;

    render(
      <ConfirmProvider>
        <ConnectionManagerModal open={true} onClose={vi.fn()} />
      </ConfirmProvider>
    );

    const teamTab = await screen.findByRole('button', { name: 'Acme Infra Team' });
    fireEvent.click(teamTab);

    const addBtn = await screen.findByRole('button', { name: /New Profile/i });
    fireEvent.click(addBtn);

    const passwordInput = await screen.findByLabelText(/^Password$/i);
    await waitFor(() => {
      expect(passwordInput).toHaveAccessibleDescription(/Stored encrypted in the Team Vault/i);
    });
    expect(screen.queryByText(/OS Keychain\/DPAPI/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/plaintext on disk/i)).not.toBeInTheDocument();
  });

  it('SSHProfileForm shows a plaintext warning on passphrase and proxy password only when encryption is unavailable', async () => {
    mockMultissh(false);
    const initial: SSHConnectionConfig = {
      id: 'ssh-1',
      name: 'Key Host',
      host: 'host.example.com',
      port: 22,
      username: 'deploy',
      authType: 'privateKey',
      proxy: { type: 'socks5', host: '127.0.0.1', port: 1080 },
    };

    render(<SSHProfileForm initial={initial} onSave={vi.fn()} onCancel={vi.fn()} />);

    const passphraseInput = screen.getByLabelText(/^Passphrase \(optional\)$/i);
    const proxyPasswordInput = screen.getByLabelText(/^Proxy Password \(optional\)$/i);

    await waitFor(() => {
      expect(passphraseInput).toHaveAccessibleDescription(/stored in plaintext on disk/i);
      expect(proxyPasswordInput).toHaveAccessibleDescription(/stored in plaintext on disk/i);
    });
  });

  it('SSHProfileForm omits the extra plaintext warning on passphrase and proxy password when encryption is available', async () => {
    mockMultissh(true);
    const initial: SSHConnectionConfig = {
      id: 'ssh-2',
      name: 'Key Host',
      host: 'host.example.com',
      port: 22,
      username: 'deploy',
      authType: 'privateKey',
      proxy: { type: 'socks5', host: '127.0.0.1', port: 1080 },
    };

    render(<SSHProfileForm initial={initial} onSave={vi.fn()} onCancel={vi.fn()} />);

    await waitFor(() => {
      expect(window.multissh.getSecurityStatus).toHaveBeenCalled();
    });
    expect(screen.queryByText(/plaintext on disk/i)).not.toBeInTheDocument();
  });

  it('S3ProfileForm shows a plaintext warning on static credentials and proxy password when encryption is unavailable, and omits it when available', async () => {
    mockMultissh(false);
    const initial: S3Config = {
      id: 's3-1',
      name: 'Backup',
      region: 'us-east-1',
      authMode: 'static',
      accessKeyId: 'AKIAEXAMPLE',
      secretAccessKey: '',
      proxy: { enabled: true, type: 'http', host: 'proxy.internal', port: 8080 },
    };

    const { unmount } = render(<S3ProfileForm initial={initial} onSave={vi.fn()} onCancel={vi.fn()} />);

    const secretInput = screen.getByLabelText(/^Secret Access Key$/i);
    const proxyPasswordInput = screen.getByLabelText(/^Password \(optional\)$/i);

    await waitFor(() => {
      expect(secretInput).toHaveAccessibleDescription(/stored in plaintext on disk/i);
      expect(proxyPasswordInput).toHaveAccessibleDescription(/stored in plaintext on disk/i);
    });

    unmount();
    mockMultissh(true);
    render(<S3ProfileForm initial={initial} onSave={vi.fn()} onCancel={vi.fn()} />);

    await waitFor(() => {
      expect(window.multissh.getSecurityStatus).toHaveBeenCalled();
    });
    expect(screen.queryByText(/plaintext on disk/i)).not.toBeInTheDocument();
  });
});
