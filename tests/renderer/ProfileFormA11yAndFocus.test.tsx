// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { SSHProfileForm } from '../../src/renderer/src/components/ConnectionModal/SSHProfileForm';
import { AdvancedSshOptions } from '../../src/renderer/src/components/ConnectionModal/AdvancedSshOptions';
import { S3ProfileForm } from '../../src/renderer/src/components/ConnectionModal/S3ProfileForm';
import { ConnectionManagerModal } from '../../src/renderer/src/components/ConnectionModal/ConnectionManagerModal';
import { ConfirmProvider } from '../../src/renderer/src/components/ConfirmDialog';
import { AwsEnabledContext } from '../../src/renderer/src/lib/awsEnabled';
import type { SSHConnectionConfig } from '../../src/shared/types/ssh';

function setupMultissh() {
  window.multissh = {
    dotfilePoolsGet: vi.fn().mockResolvedValue([]),
    profilesGet: vi.fn().mockResolvedValue({ ssh: [], s3: [], folders: [] }),
    smartcardDetect: vi.fn().mockResolvedValue([]),
    settingsGet: vi.fn().mockResolvedValue({}),
    policyGet: vi.fn().mockResolvedValue({ managed: [], features: {}, warnings: [] }),
    getSecurityStatus: vi.fn().mockResolvedValue({ credentialEncryptionAvailable: true, undecryptableSecretCount: 0 }),
    awsSsmCheckTools: vi.fn().mockResolvedValue({ aws: { found: true }, plugin: { found: true, ok: true } }),
    awsSsmListProfiles: vi.fn().mockResolvedValue([]),
    awsSsoStatus: vi.fn().mockResolvedValue({ status: 'missing' }),
    awsSsoListSignIns: vi.fn().mockResolvedValue([]),
    awsSsoListAccountsCached: vi.fn().mockResolvedValue([]),
    awsSsoListRolesCached: vi.fn().mockResolvedValue([]),
    fido2ListResidentKeys: vi.fn().mockResolvedValue([]),
    fido2GenerateKey: vi.fn().mockResolvedValue({ publicKey: 'sk-ssh-ed25519 AAAA', privateKeyPath: '~/.ssh/id_ed25519_sk' }),
    fido2DeleteResidentKey: vi.fn().mockResolvedValue(undefined),
    testS3Connection: vi.fn().mockResolvedValue({ success: true }),
    teamVaultList: vi.fn().mockResolvedValue([]),
    teamVaultGetStatus: vi.fn().mockResolvedValue({ exists: false, unlocked: false }),
    teamVaultGetPayload: vi.fn().mockResolvedValue({ ssh: [], s3: [] }),
    onTeamVaultSyncStatus: vi.fn().mockReturnValue(() => {}),
    onTeamVaultChanged: vi.fn().mockReturnValue(() => {}),
  } as unknown as typeof window.multissh;
}

describe('Profile form accessibility and focus (B1–B10)', () => {
  beforeEach(() => {
    setupMultissh();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('B10: focuses Profile Name when opening New Profile directly or from Connection Manager, and restores focus on Cancel', async () => {
    const { unmount } = render(
      <ConfirmProvider>
        <ConnectionManagerModal open={true} startNewProfile={true} onClose={vi.fn()} />
      </ConfirmProvider>
    );

    const directNameInput = await screen.findByLabelText(/Profile Name/i);
    await waitFor(() => expect(directNameInput).toHaveFocus());
    unmount();

    render(
      <ConfirmProvider>
        <ConnectionManagerModal open={true} onClose={vi.fn()} />
      </ConfirmProvider>
    );

    const newBtn = await screen.findByRole('button', { name: /New Profile/i });
    fireEvent.click(newBtn);

    const modalNameInput = await screen.findByLabelText(/Profile Name/i);
    await waitFor(() => expect(modalNameInput).toHaveFocus());

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const searchInput = await screen.findByLabelText('Search profiles');
    await waitFor(() => expect(searchInput).toHaveFocus());
  });

  it('B10: focuses Profile Name when opening a new S3 profile directly', async () => {
    render(
      <ConfirmProvider>
        <ConnectionManagerModal open={true} initialTab="s3" startNewProfile={true} onClose={vi.fn()} />
      </ConfirmProvider>
    );

    const nameInput = await screen.findByLabelText(/Profile Name/i);
    await waitFor(() => expect(nameInput).toHaveFocus());
  });

  it('B1 & B2: toggles aria-expanded on collapsible Advanced SSH Options and Generate a new key buttons', () => {
    const { unmount } = render(<AdvancedSshOptions config={{}} update={vi.fn()} />);
    const advBtn = screen.getByRole('button', { name: /Advanced SSH Options/i });
    expect(advBtn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(advBtn);
    expect(advBtn).toHaveAttribute('aria-expanded', 'true');
    unmount();

    render(
      <SSHProfileForm
        initial={{ id: 'f1', name: 'Fido', host: 'h', port: 22, username: 'u', authType: 'fido2' }}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    const genBtn = screen.getByRole('button', { name: /Generate a new key on this security key/i });
    expect(genBtn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(genBtn);
    expect(genBtn).toHaveAttribute('aria-expanded', 'true');
  });

  it('B3: exposes aria-pressed on PKCS#11 detected module buttons and uses a radiogroup SegmentedChoice for S3 auth mode', async () => {
    window.multissh.smartcardDetect = vi.fn().mockResolvedValue([
      { name: 'p11-kit', path: '/usr/lib64/p11-kit-proxy.so', exists: true },
      { name: 'OpenSC', path: '/usr/lib64/opensc-pkcs11.so', exists: true },
    ]) as any;

    const { unmount } = render(
      <SSHProfileForm
        initial={{ id: 'sc1', name: 'Card', host: 'h', port: 22, username: 'u', authType: 'smartcard', pkcs11LibPath: '/usr/lib64/p11-kit-proxy.so' }}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    const p11Btn = await screen.findByRole('button', { name: /p11-kit/i });
    const openScBtn = screen.getByRole('button', { name: /OpenSC/i });
    expect(p11Btn).toHaveAttribute('aria-pressed', 'true');
    expect(openScBtn).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(openScBtn);
    expect(p11Btn).toHaveAttribute('aria-pressed', 'false');
    expect(openScBtn).toHaveAttribute('aria-pressed', 'true');
    unmount();

    render(
      <AwsEnabledContext.Provider value={true}>
        <S3ProfileForm onSave={vi.fn()} onCancel={vi.fn()} />
      </AwsEnabledContext.Provider>
    );

    const group = screen.getByRole('radiogroup', { name: /Authentication/i });
    expect(group).toBeInTheDocument();
    const accessKeysRadio = screen.getByRole('radio', { name: 'Access Keys' });
    const awsSsoRadio = screen.getByRole('radio', { name: 'AWS SSO' });
    expect(accessKeysRadio).toBeChecked();
    expect(awsSsoRadio).not.toBeChecked();

    fireEvent.click(awsSsoRadio);
    expect(awsSsoRadio).toBeChecked();
    expect(accessKeysRadio).not.toBeChecked();
  });

  it('B4: sets autoComplete="off" and spellCheck={false} on technical text inputs in SSH, children, and S3 forms', () => {
    const { unmount } = render(
      <AwsEnabledContext.Provider value={true}>
        <SSHProfileForm
          initial={{
            id: 'a1',
            name: 'App',
            host: 'app.internal',
            port: 22,
            username: 'deploy',
            authType: 'password',
            proxyJump: 'bastion.internal',
            system: { name: 'shop' },
          }}
          onSave={vi.fn()}
          onCancel={vi.fn()}
        />
      </AwsEnabledContext.Provider>
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Advanced' }));

    const sshInputs = [
      screen.getByLabelText(/Profile Name/i),
      screen.getByLabelText(/Group \/ Folder/i),
      screen.getByLabelText(/Tags/i),
      screen.getByLabelText(/System \(optional\)/i),
      screen.getByLabelText(/Start directory/i),
      screen.getByLabelText(/Hostname \/ IP/i),
      screen.getByLabelText(/Username/i),
      screen.getByLabelText(/Initial SFTP Path/i),
      screen.getByPlaceholderText(/bastion\.example\.com/i),
      screen.getByLabelText(/Custom Ciphers/i),
      screen.getByLabelText(/Custom KEX Algorithms/i),
      screen.getByLabelText(/Custom MACs/i),
    ];

    for (const input of sshInputs) {
      expect(input).toHaveAttribute('autocomplete', 'off');
      expect(input).toHaveAttribute('spellcheck', 'false');
    }

    unmount();
    render(<S3ProfileForm onSave={vi.fn()} onCancel={vi.fn()} />);

    const s3Inputs = [
      screen.getByLabelText(/Profile Name/i),
      screen.getByLabelText(/Region/i),
      screen.getByLabelText(/Endpoint URL/i),
      screen.getByLabelText(/Initial Path/i),
      screen.getByLabelText(/Access Key ID/i),
    ];

    for (const input of s3Inputs) {
      expect(input).toHaveAttribute('autocomplete', 'off');
      expect(input).toHaveAttribute('spellcheck', 'false');
    }
  });

  it('B5, B6 & B8: announces FIDO2 status in a live region with ellipsis and marks FIDO2 errors with role="alert"', async () => {
    let rejectScan!: (err: Error) => void;
    window.multissh.fido2ListResidentKeys = vi.fn().mockImplementation(
      () => new Promise((_, reject) => { rejectScan = reject; })
    ) as any;

    render(
      <SSHProfileForm
        initial={{ id: 'f2', name: 'Key', host: 'h', port: 22, username: 'u', authType: 'fido2', fido2Resident: true }}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('Touch your security key…');

    rejectScan(new Error('Device busy'));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Device busy/);
  });

  it('B7: shows visible missing-fields hint next to disabled Save Profile (ssmShell-aware) and in S3ProfileForm', () => {
    const { unmount } = render(<SSHProfileForm onSave={vi.fn()} onCancel={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Save Profile' })).toBeDisabled();
    expect(screen.getByText(/Enter profile name, hostname and username/i)).toBeInTheDocument();
    unmount();

    const ssmShellConfig: SSHConnectionConfig = {
      id: 'ssm-1',
      name: '',
      host: 'i-0123456789abcdef0',
      port: 22,
      username: '',
      authType: 'password',
      ssm: { enabled: true, mode: 'shell', region: 'eu-north-1' },
    };
    const { unmount: unmountSsm } = render(
      <AwsEnabledContext.Provider value={true}>
        <SSHProfileForm initial={ssmShellConfig} onSave={vi.fn()} onCancel={vi.fn()} />
      </AwsEnabledContext.Provider>
    );

    expect(screen.getByRole('button', { name: 'Save Profile' })).toBeDisabled();
    expect(screen.getByText(/Enter profile name/i)).toBeInTheDocument();
    expect(screen.queryByText(/username/i)).not.toBeInTheDocument();
    unmountSsm();

    render(<S3ProfileForm onSave={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Save Profile' })).toBeDisabled();
    expect(screen.getByText(/Enter profile name, access key ID and secret access key/i)).toBeInTheDocument();
  });

  it('B8 & B9: uses ellipsis in loading text and gives each Browse button a distinct target name', async () => {
    window.multissh.smartcardDetect = vi.fn().mockImplementation(() => new Promise(() => {})) as any;

    const { unmount } = render(
      <SSHProfileForm
        initial={{ id: 'b1', name: 'P', host: 'h', port: 22, username: 'u', authType: 'privateKey' }}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    expect(screen.getByRole('button', { name: 'Browse for private key' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Authentication/i), { target: { value: 'agent' } });
    expect(screen.getByRole('button', { name: 'Browse for agent socket' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Authentication/i), { target: { value: 'smartcard' } });
    expect(screen.getByRole('button', { name: 'Browse for PKCS#11 library' })).toBeInTheDocument();
    expect(await screen.findByText('Scanning for PKCS#11 libraries…')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Authentication/i), { target: { value: 'fido2' } });
    expect(screen.getByRole('button', { name: 'Browse for security key file' })).toBeInTheDocument();
    unmount();

    let resolveTest!: (v: { success: boolean }) => void;
    window.multissh.testS3Connection = vi.fn().mockImplementation(
      () => new Promise((resolve) => { resolveTest = resolve; })
    ) as any;

    render(
      <S3ProfileForm
        initial={{
          id: 's3-b',
          name: 'Bucket',
          region: 'us-east-1',
          authMode: 'static',
          accessKeyId: 'AKIA',
          secretAccessKey: 'dummy-value', // pragma: allowlist secret
          rejectUnauthorized: false,
        }}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    expect(screen.getByRole('button', { name: 'Browse for CA certificate' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Test Connection' }));
    expect(screen.getByRole('button', { name: 'Testing…' })).toBeInTheDocument();
    resolveTest({ success: true });
  });
});
