// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { ConnectionManagerModal } from '../../src/renderer/src/components/ConnectionModal/ConnectionManagerModal';
import { ConfirmProvider } from '../../src/renderer/src/components/ConfirmDialog';
import type { SSHConnectionConfig } from '../../src/shared/types/ssh';

function setupMultissh(sshProfiles: SSHConnectionConfig[] = [], smartcardLibs: Array<{ name: string; path: string; exists: boolean }> = []) {
  window.multissh = {
    dotfilePoolsGet: vi.fn().mockResolvedValue([]),
    profilesGet: vi.fn().mockResolvedValue({ ssh: sshProfiles, s3: [], folders: [] }),
    smartcardDetect: vi.fn().mockResolvedValue(smartcardLibs),
    settingsGet: vi.fn().mockResolvedValue({}),
    policyGet: vi.fn().mockResolvedValue({ managed: [], features: {}, warnings: [] }),
    getSecurityStatus: vi.fn().mockResolvedValue({ credentialEncryptionAvailable: true, undecryptableSecretCount: 0 }),
    awsSsmCheckTools: vi.fn().mockResolvedValue({ aws: { found: true }, plugin: { found: true, ok: true } }),
    awsSsmListProfiles: vi.fn().mockResolvedValue([]),
    awsSsoStatus: vi.fn().mockResolvedValue({ status: 'missing' }),
    awsSsoListSignIns: vi.fn().mockResolvedValue([]),
    awsSsoListAccountsCached: vi.fn().mockResolvedValue([]),
    awsSsoListRolesCached: vi.fn().mockResolvedValue([]),
    teamVaultList: vi.fn().mockResolvedValue([]),
    teamVaultGetStatus: vi.fn().mockResolvedValue({ exists: false, unlocked: false }),
    teamVaultGetPayload: vi.fn().mockResolvedValue({ ssh: [], s3: [] }),
    onTeamVaultSyncStatus: vi.fn().mockReturnValue(() => {}),
    onTeamVaultChanged: vi.fn().mockReturnValue(() => {}),
  } as unknown as typeof window.multissh;
}

describe('ConnectionManagerModal confirm before discarding profile draft (A2)', () => {
  beforeEach(() => {
    setupMultissh();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('asks before discarding a dirty SSH draft when switching protocol tabs, keeps draft on Keep editing, and switches on Discard changes', async () => {
    render(
      <ConfirmProvider>
        <ConnectionManagerModal open={true} onClose={vi.fn()} />
      </ConfirmProvider>
    );

    fireEvent.click(await screen.findByRole('button', { name: /New Profile/i }));
    const nameInput = await screen.findByLabelText(/Profile Name/i);
    fireEvent.change(nameInput, { target: { value: 'Prod Web' } });

    fireEvent.click(screen.getByRole('tab', { name: /S3 Object Storage/i }));
    await waitFor(() => expect(screen.queryByText('Discard unsaved changes')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(screen.queryByText('Discard unsaved changes')).not.toBeInTheDocument());
    expect(screen.getByLabelText(/Profile Name/i)).toHaveValue('Prod Web');
    expect(screen.getByRole('tab', { name: /SSH \/ SFTP/i })).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(screen.getByRole('tab', { name: /S3 Object Storage/i }));
    await waitFor(() => expect(screen.queryByText('Discard unsaved changes')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));

    await waitFor(() => expect(screen.queryByLabelText(/Profile Name/i)).not.toBeInTheDocument());
    expect(screen.getByRole('tab', { name: /S3 Object Storage/i })).toHaveAttribute('aria-selected', 'true');
  });

  it('switches protocol tabs immediately without prompting when an SSH form is untouched', async () => {
    render(
      <ConfirmProvider>
        <ConnectionManagerModal open={true} startNewProfile={true} onClose={vi.fn()} />
      </ConfirmProvider>
    );

    await screen.findByLabelText(/Profile Name/i);
    fireEvent.click(screen.getByRole('tab', { name: /S3 Object Storage/i }));

    await waitFor(() => expect(screen.queryByLabelText(/Profile Name/i)).not.toBeInTheDocument());
    expect(screen.queryByText('Discard unsaved changes')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /S3 Object Storage/i })).toHaveAttribute('aria-selected', 'true');
  });

  it('asks before discarding a dirty S3 draft and switches immediately when untouched', async () => {
    const { unmount } = render(
      <ConfirmProvider>
        <ConnectionManagerModal open={true} initialTab="s3" startNewProfile={true} onClose={vi.fn()} />
      </ConfirmProvider>
    );

    const nameInput = await screen.findByLabelText(/Profile Name/i);
    fireEvent.change(nameInput, { target: { value: 'Backups' } });

    fireEvent.click(screen.getByRole('tab', { name: /SSH \/ SFTP/i }));
    await waitFor(() => expect(screen.queryByText('Discard unsaved changes')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(screen.queryByText('Discard unsaved changes')).not.toBeInTheDocument());
    expect(screen.getByLabelText(/Profile Name/i)).toHaveValue('Backups');

    fireEvent.click(screen.getByRole('tab', { name: /SSH \/ SFTP/i }));
    await waitFor(() => expect(screen.queryByText('Discard unsaved changes')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    await waitFor(() => expect(screen.queryByLabelText(/Profile Name/i)).not.toBeInTheDocument());
    unmount();

    render(
      <ConfirmProvider>
        <ConnectionManagerModal open={true} initialTab="s3" startNewProfile={true} onClose={vi.fn()} />
      </ConfirmProvider>
    );
    await screen.findByLabelText(/Profile Name/i);
    fireEvent.click(screen.getByRole('tab', { name: /SSH \/ SFTP/i }));
    await waitFor(() => expect(screen.queryByLabelText(/Profile Name/i)).not.toBeInTheDocument());
    expect(screen.queryByText('Discard unsaved changes')).not.toBeInTheDocument();
  });

  it('does not treat automatic pkcs11LibPath fill on an existing smartcard profile as an unsaved edit', async () => {
    setupMultissh(
      [
        {
          id: 'sc-1',
          name: 'Card Host',
          host: 'card.internal',
          port: 22,
          username: 'alice',
          authType: 'smartcard',
        },
      ],
      [{ name: 'p11-kit', path: '/usr/lib64/p11-kit-proxy.so', exists: true }]
    );

    render(
      <ConfirmProvider>
        <ConnectionManagerModal open={true} onClose={vi.fn()} />
      </ConfirmProvider>
    );

    expect(await screen.findByText('Card Host')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit profile' }));

    const pkcsInput = await screen.findByLabelText(/^PKCS#11 Library/i);
    await waitFor(() => expect(pkcsInput).toHaveValue('/usr/lib64/p11-kit-proxy.so'));

    fireEvent.click(screen.getByRole('tab', { name: /S3 Object Storage/i }));
    await waitFor(() => expect(screen.queryByLabelText(/Profile Name/i)).not.toBeInTheDocument());
    expect(screen.queryByText('Discard unsaved changes')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /S3 Object Storage/i })).toHaveAttribute('aria-selected', 'true');
  });

  it('asks before closing the modal via the Close (X) button when a draft is dirty, and closes immediately when untouched', async () => {
    const onCloseDirty = vi.fn();
    const { unmount } = render(
      <ConfirmProvider>
        <ConnectionManagerModal open={true} startNewProfile={true} onClose={onCloseDirty} />
      </ConfirmProvider>
    );

    const nameInput = await screen.findByLabelText(/Profile Name/i);
    fireEvent.change(nameInput, { target: { value: 'Unsaved Host' } });

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByText('Discard unsaved changes')).toBeInTheDocument());
    expect(onCloseDirty).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(screen.queryByText('Discard unsaved changes')).not.toBeInTheDocument());
    expect(onCloseDirty).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/Profile Name/i)).toHaveValue('Unsaved Host');

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByText('Discard unsaved changes')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    await waitFor(() => expect(onCloseDirty).toHaveBeenCalledTimes(1));
    unmount();

    const onCloseClean = vi.fn();
    render(
      <ConfirmProvider>
        <ConnectionManagerModal open={true} startNewProfile={true} onClose={onCloseClean} />
      </ConfirmProvider>
    );
    await screen.findByLabelText(/Profile Name/i);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onCloseClean).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Discard unsaved changes')).not.toBeInTheDocument();
  });
});
