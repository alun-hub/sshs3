// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { SSHProfileForm } from '../../src/renderer/src/components/ConnectionModal/SSHProfileForm';
import type { LocalPublicKey, SSHConnectionConfig } from '../../src/shared/types/ssh';

const fileKey = (type: string, privateKeyPath: string): LocalPublicKey => ({
  id: `SHA256:${privateKeyPath}`,
  line: `${type} AAAA`,
  type,
  fingerprint: `SHA256:${privateKeyPath}`,
  comment: '',
  source: 'file',
  label: `${privateKeyPath}.pub`,
  privateKeyPath,
});

const base: SSHConnectionConfig = {
  id: 'p1',
  name: 'Host',
  host: 'host.example.com',
  port: 22,
  username: 'admin',
  authType: 'fido2',
  fido2Resident: false,
};

describe('key file list from ~/.ssh (#212)', () => {
  beforeEach(() => {
    window.multissh = {
      dotfilePoolsGet: vi.fn().mockResolvedValue([]),
      profilesGet: vi.fn().mockResolvedValue({ ssh: [], s3: [] }),
      smartcardDetect: vi.fn().mockResolvedValue([]),
      fido2ListResidentKeys: vi.fn().mockResolvedValue([]),
      listPublicKeys: vi.fn().mockResolvedValue([
        fileKey('ssh-ed25519', '/home/u/.ssh/id_ed25519'),
        fileKey('sk-ssh-ed25519@openssh.com', '/home/u/.ssh/id_ed25519_sk'),
      ]),
    } as unknown as typeof window.multissh;
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('lets a FIDO2 key file be picked from the list, and lists only security keys', async () => {
    const onSave = vi.fn();
    render(<SSHProfileForm initial={base} onSave={onSave} onCancel={vi.fn()} />);

    const list = await screen.findByLabelText('Keys found in ~/.ssh');
    const options = Array.from((list as HTMLSelectElement).options).map((o) => o.value);
    expect(options).toEqual(['', '/home/u/.ssh/id_ed25519_sk']);

    fireEvent.change(list, { target: { value: '/home/u/.ssh/id_ed25519_sk' } });
    expect(screen.getByPlaceholderText('~/.ssh/id_ed25519_sk')).toHaveValue('/home/u/.ssh/id_ed25519_sk');
    expect(list).toHaveValue('/home/u/.ssh/id_ed25519_sk');

    fireEvent.click(screen.getByRole('button', { name: /Save Profile/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0].privateKeyPath).toBe('/home/u/.ssh/id_ed25519_sk');
  });

  it('lets an ordinary private key be picked from the list', async () => {
    render(<SSHProfileForm initial={{ ...base, authType: 'privateKey' }} onSave={vi.fn()} onCancel={vi.fn()} />);
    const list = await screen.findByLabelText('Keys found in ~/.ssh');
    fireEvent.change(list, { target: { value: '/home/u/.ssh/id_ed25519' } });
    expect(screen.getByPlaceholderText('~/.ssh/id_ed25519')).toHaveValue('/home/u/.ssh/id_ed25519');
  });

  it('explains when ~/.ssh only holds ordinary keys for a FIDO2 login', async () => {
    window.multissh.listPublicKeys = vi.fn().mockResolvedValue([fileKey('ssh-ed25519', '/home/u/.ssh/id_ed25519')]) as any;
    render(<SSHProfileForm initial={base} onSave={vi.fn()} onCancel={vi.fn()} />);
    expect(await screen.findByText(/The keys in ~\/\.ssh are ordinary SSH keys/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Keys found in ~/.ssh')).not.toBeInTheDocument();
  });

  it('shows a key written as ~/.ssh/… as the chosen one in the list', async () => {
    render(<SSHProfileForm initial={{ ...base, privateKeyPath: '~/.ssh/id_ed25519_sk' }} onSave={vi.fn()} onCancel={vi.fn()} />);
    expect(await screen.findByLabelText('Keys found in ~/.ssh')).toHaveValue('/home/u/.ssh/id_ed25519_sk');
  });

  it('reads ~/.ssh again after a key is generated, so the new key replaces the hint', async () => {
    const generated = '/home/u/.ssh/id_ed25519_sk';
    window.multissh.listPublicKeys = vi
      .fn()
      .mockResolvedValueOnce([fileKey('ssh-ed25519', '/home/u/.ssh/id_ed25519')])
      .mockResolvedValue([fileKey('ssh-ed25519', '/home/u/.ssh/id_ed25519'), fileKey('sk-ssh-ed25519@openssh.com', generated)]) as any;
    window.multissh.fido2GenerateKey = vi.fn().mockResolvedValue({
      publicKey: 'sk-ssh-ed25519@openssh.com AAAA',
      privateKeyPath: generated,
      publicKeyPath: `${generated}.pub`,
    }) as any;
    render(<SSHProfileForm initial={base} onSave={vi.fn()} onCancel={vi.fn()} />);
    expect(await screen.findByText(/ordinary SSH keys/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Generate a new key on this security key/i }));
    const resident = screen.getByLabelText(/Resident \(discoverable\) — no file needed/i) as HTMLInputElement;
    if (resident.checked) fireEvent.click(resident);
    fireEvent.click(screen.getByRole('button', { name: /^Generate Key$/i }));

    expect(await screen.findByLabelText('Keys found in ~/.ssh')).toHaveValue(generated);
    expect(screen.queryByText(/ordinary SSH keys/)).not.toBeInTheDocument();
  });

  it('shows no list when ~/.ssh has no key files', async () => {
    window.multissh.listPublicKeys = vi.fn().mockResolvedValue([]) as any;
    render(<SSHProfileForm initial={base} onSave={vi.fn()} onCancel={vi.fn()} />);
    await waitFor(() => expect(window.multissh.listPublicKeys).toHaveBeenCalled());
    expect(screen.queryByLabelText('Keys found in ~/.ssh')).not.toBeInTheDocument();
    expect(screen.queryByText(/ordinary SSH keys/)).not.toBeInTheDocument();
  });
});
