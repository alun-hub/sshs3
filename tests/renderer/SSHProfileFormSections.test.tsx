// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { SSHProfileForm } from '../../src/renderer/src/components/ConnectionModal/SSHProfileForm';
import { AwsEnabledContext } from '../../src/renderer/src/lib/awsEnabled';
import type { SSHConnectionConfig } from '../../src/shared/types/ssh';

describe('SSHProfileForm vertical section layout (PR 6)', () => {
  beforeEach(() => {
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
      listPublicKeys: vi.fn().mockResolvedValue([]),
      sshProbeHost: vi.fn().mockResolvedValue({ reachable: true, hostKey: 'trusted', methods: ['publickey'] }),
      sshTestLogin: vi.fn().mockResolvedValue({ success: true }),
    } as unknown as typeof window.multissh;
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('exposes a vertical Profile sections tablist with roving Up/Down/Home/End keyboard navigation', () => {
    render(<SSHProfileForm onSave={vi.fn()} onCancel={vi.fn()} />);

    const tablist = screen.getByRole('tablist', { name: 'Profile sections' });
    expect(tablist).toHaveAttribute('aria-orientation', 'vertical');

    const connTab = screen.getByRole('tab', { name: /Connection/i });
    const orgTab = screen.getByRole('tab', { name: /Organization & Session/i });
    const netTab = screen.getByRole('tab', { name: /Network/i });
    const advTab = screen.getByRole('tab', { name: /Advanced/i });

    expect(connTab).toHaveAttribute('aria-selected', 'true');
    expect(connTab).toHaveAttribute('tabindex', '0');
    expect(orgTab).toHaveAttribute('tabindex', '-1');

    connTab.focus();
    fireEvent.keyDown(connTab, { key: 'ArrowDown' });
    expect(orgTab).toHaveAttribute('aria-selected', 'true');
    expect(orgTab).toHaveFocus();

    fireEvent.keyDown(orgTab, { key: 'End' });
    expect(advTab).toHaveAttribute('aria-selected', 'true');
    expect(advTab).toHaveFocus();

    fireEvent.keyDown(advTab, { key: 'ArrowUp' });
    expect(netTab).toHaveAttribute('aria-selected', 'true');
    expect(netTab).toHaveFocus();

    fireEvent.keyDown(netTab, { key: 'Home' });
    expect(connTab).toHaveAttribute('aria-selected', 'true');
    expect(connTab).toHaveFocus();
  });

  it('keeps AccessSetupPanel compact until a test runs and preserves state and Set up access across section switches', async () => {
    render(<SSHProfileForm onSave={vi.fn()} onCancel={vi.fn()} />);

    // Compact initially: 5-step checklist is collapsed, action buttons are visible
    expect(screen.getByRole('button', { name: 'Test connection' })).toBeInTheDocument();
    expect(screen.queryByTestId('access-step-reach')).not.toBeInTheDocument();

    // Fill key-based profile, switch to Network, click Save Profile -> Set up access jumps back to Connection & opens InstallKeyModal
    fireEvent.change(screen.getByLabelText(/Profile Name/i), { target: { value: 'Web' } });
    fireEvent.change(screen.getByLabelText(/Hostname \/ IP/i), { target: { value: 'web.internal' } });
    fireEvent.change(screen.getByLabelText(/Username/i), { target: { value: 'deploy' } });
    fireEvent.change(screen.getByLabelText(/Authentication/i), { target: { value: 'agent' } });

    fireEvent.click(screen.getByRole('tab', { name: /Network/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Profile' }));
    expect(await screen.findByTestId('save-reminder-dialog')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Set up access' }));
    expect(await screen.findByTestId('install-key-modal')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Connection/i })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    // Run Test connection -> expands checklist and keeps Login verified after switching sections
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    await waitFor(() => expect(screen.getByTestId('access-step-verified')).toHaveAttribute('data-status', 'ok'));

    fireEvent.click(screen.getByRole('tab', { name: /Organization & Session/i }));
    expect(screen.getByText('Login verified')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Connection/i }));
    expect(screen.getByTestId('access-step-verified')).toHaveAttribute('data-status', 'ok');
  });

  it('marks another section with an error and lets the footer jump directly to it', () => {
    const badSsm: SSHConnectionConfig = {
      id: 'ssm-err',
      name: 'EC2',
      host: 'i-0123456789abcdef0',
      port: 22,
      username: 'ec2-user',
      authType: 'password',
      ssm: { enabled: true, sso: { startUrl: 'https://d-1.awsapps.com/start', region: 'eu-north-1' } },
    };

    render(
      <AwsEnabledContext.Provider value={true}>
        <SSHProfileForm initial={badSsm} onSave={vi.fn()} onCancel={vi.fn()} />
      </AwsEnabledContext.Provider>
    );

    const netTab = screen.getByRole('tab', { name: /Network/i });
    expect(netTab).toHaveTextContent(/needs attention/i);

    const jumpBtn = screen.getByRole('button', { name: 'Go to Network' });
    fireEvent.click(jumpBtn);
    expect(netTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('button', { name: 'Go to Network' })).not.toBeInTheDocument();
  });

  it('hides Advanced for ssmShell profiles and links Connection to Network via Configure SSM', () => {
    const ssmShell: SSHConnectionConfig = {
      id: 'ssm-shell',
      name: 'App Shell',
      host: 'i-0123456789abcdef0',
      port: 22,
      username: '',
      authType: 'password',
      ssm: { enabled: true, mode: 'shell', region: 'eu-north-1' },
    };

    render(
      <AwsEnabledContext.Provider value={true}>
        <SSHProfileForm initial={ssmShell} onSave={vi.fn()} onCancel={vi.fn()} />
      </AwsEnabledContext.Provider>
    );

    expect(screen.queryByRole('tab', { name: /Advanced/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Configure SSM' }));
    expect(screen.getByRole('tab', { name: /Network/i })).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps the footer hint aligned with the active or target jump section when both Connection and Network have problems', () => {
    const bothBroken: SSHConnectionConfig = {
      id: 'ssm-both',
      name: '',
      host: 'i-0123456789abcdef0',
      port: 22,
      username: 'ec2-user',
      authType: 'password',
      ssm: { enabled: true, sso: { startUrl: 'https://d-1.awsapps.com/start', region: 'eu-north-1' } },
    };

    render(
      <AwsEnabledContext.Provider value={true}>
        <SSHProfileForm initial={bothBroken} onSave={vi.fn()} onCancel={vi.fn()} />
      </AwsEnabledContext.Provider>
    );

    // On Connection: show Connection's own missing field, not Network's SSM region error.
    expect(screen.getByText('Enter profile name')).toBeInTheDocument();
    expect(screen.getByText(/Choose the AWS region of the instance/i)).not.toBeVisible();
    expect(screen.queryByRole('button', { name: /^Go to /i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save Profile' })).toHaveAttribute('title', 'Enter profile name');

    // On Organization & Session: Go to Connection must pair with Connection's error, not Network's.
    fireEvent.click(screen.getByRole('tab', { name: /Organization & Session/i }));
    expect(screen.getByText('Enter profile name')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Go to Connection' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save Profile' })).toHaveAttribute('title', 'Enter profile name');

    // On Network: show Network's SSM error.
    fireEvent.click(screen.getByRole('tab', { name: /Network/i }));
    expect(screen.getByRole('button', { name: 'Save Profile' })).toHaveAttribute(
      'title',
      'Choose the AWS region of the instance'
    );
    expect(screen.queryByRole('button', { name: /^Go to /i })).not.toBeInTheDocument();
  });

  it('does not let native validation on the hidden Advanced panel silently block Save Profile', () => {
    const onSave = vi.fn();
    const imported: SSHConnectionConfig = {
      id: 'imported-keepalive',
      name: 'Imported Host',
      host: 'prod.internal',
      port: 22,
      username: 'deploy',
      authType: 'password',
      serverAliveInterval: 7200,
    };

    render(<SSHProfileForm initial={imported} onSave={onSave} onCancel={vi.fn()} />);

    const saveBtn = screen.getByRole('button', { name: 'Save Profile' });
    expect(saveBtn).toBeEnabled();
    fireEvent.click(saveBtn);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ id: 'imported-keepalive', serverAliveInterval: 7200 }));
  });

  it('focuses Username (not a valid instance ID Hostname) when jumping to Connection while Network also has an SSM problem', async () => {
    const missingUserWithSsmErr: SSHConnectionConfig = {
      id: 'ssm-missing-user',
      name: 'EC2',
      host: 'i-0123456789abcdef0',
      port: 22,
      username: '',
      authType: 'password',
      ssm: { enabled: true, sso: { startUrl: 'https://d-1.awsapps.com/start', region: 'eu-north-1' } },
    };

    render(
      <AwsEnabledContext.Provider value={true}>
        <SSHProfileForm initial={missingUserWithSsmErr} onSave={vi.fn()} onCancel={vi.fn()} />
      </AwsEnabledContext.Provider>
    );

    fireEvent.click(screen.getByRole('tab', { name: /Organization & Session/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Go to Connection' }));

    await waitFor(() => expect(screen.getByLabelText(/Username/i)).toHaveFocus());
  });
});
