// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { Fido2AuthSection } from '../../src/renderer/src/components/ConnectionModal/Fido2AuthSection';

describe('Fido2AuthSection', () => {
  beforeEach(() => {
    window.multissh = {
      fido2ListResidentKeys: vi.fn().mockResolvedValue([]),
      fido2DeleteResidentKey: vi.fn().mockResolvedValue(undefined),
      fido2GenerateKey: vi.fn().mockResolvedValue({
        publicKey: 'sk-ssh-ed25519@openssh.com AAAAC3Nza',
        privateKeyPath: '/home/user/.ssh/id_ed25519_sk',
        publicKeyPath: '/home/user/.ssh/id_ed25519_sk.pub',
      }),
    } as unknown as typeof window.multissh;
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('renders the key file input and Browse button when resident mode is off', () => {
    const update = vi.fn();
    const onBrowseKeyFile = vi.fn();

    render(
      <Fido2AuthSection
        fido2Resident={false}
        privateKeyPath="~/.ssh/my_sk"
        update={update}
        onBrowseKeyFile={onBrowseKeyFile}
      />
    );

    const input = screen.getByPlaceholderText('~/.ssh/id_ed25519_sk') as HTMLInputElement;
    expect(input.value).toBe('~/.ssh/my_sk');

    fireEvent.change(input, { target: { value: '~/.ssh/other_sk' } });
    expect(update).toHaveBeenCalledWith('privateKeyPath', '~/.ssh/other_sk');

    fireEvent.click(screen.getByRole('button', { name: 'Browse for security key file' }));
    expect(onBrowseKeyFile).toHaveBeenCalledTimes(1);
    expect(window.multissh.fido2ListResidentKeys).not.toHaveBeenCalled();
  });

  it('clears privateKeyPath when enabling resident mode', () => {
    const update = vi.fn();
    render(
      <Fido2AuthSection
        fido2Resident={false}
        privateKeyPath="~/.ssh/id_ed25519_sk"
        update={update}
        onBrowseKeyFile={vi.fn()}
      />
    );

    fireEvent.click(screen.getByLabelText(/Use a resident \(discoverable\) credential/i));
    expect(update).toHaveBeenCalledWith('fido2Resident', true);
    expect(update).toHaveBeenCalledWith('privateKeyPath', undefined);
  });

  it('auto-scans resident keys, renders them, and deletes a credential after confirmation', async () => {
    window.multissh.fido2ListResidentKeys = vi.fn().mockResolvedValue([
      {
        credentialId: 'cred-1',
        keyType: 'sk-ssh-ed25519',
        fingerprint: 'SHA256:abc123',
        comment: 'ssh:work',
      },
    ]) as any;

    render(
      <Fido2AuthSection
        fido2Resident={true}
        privateKeyPath={undefined}
        update={vi.fn()}
        onBrowseKeyFile={vi.fn()}
      />
    );

    expect(await screen.findByText(/Found 1 resident credential\(s\):/)).toBeInTheDocument();
    expect(screen.getByText('SHA256:abc123', { exact: false })).toBeInTheDocument();
    expect(window.multissh.fido2ListResidentKeys).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Delete this credential from the security key' }));
    expect(screen.getByText('Delete?')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));

    await waitFor(() => {
      expect(window.multissh.fido2DeleteResidentKey).toHaveBeenCalledWith('cred-1');
    });
    expect(screen.queryByText('SHA256:abc123', { exact: false })).not.toBeInTheDocument();
  });

  it('shows the empty-state CTA when scan finds no resident credentials and opens key generation', async () => {
    render(
      <Fido2AuthSection
        fido2Resident={true}
        privateKeyPath={undefined}
        update={vi.fn()}
        onBrowseKeyFile={vi.fn()}
      />
    );

    const cta = await screen.findByRole('button', { name: /Generate a key now/i });
    fireEvent.click(cta);

    expect(screen.getByRole('button', { name: /^Generate Key$/i })).toBeInTheDocument();
  });

  it('generates a non-resident key, updates privateKeyPath, and shows the public key', async () => {
    const update = vi.fn();
    render(
      <Fido2AuthSection
        fido2Resident={false}
        privateKeyPath=""
        update={update}
        onBrowseKeyFile={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Generate a new key on this security key/i }));
    fireEvent.click(screen.getByLabelText(/Resident \(discoverable\) — no file needed/i));
    fireEvent.click(screen.getByRole('button', { name: /^Generate Key$/i }));

    expect(await screen.findByText(/Key generated at \/home\/user\/\.ssh\/id_ed25519_sk/)).toBeInTheDocument();
    expect(screen.getByText('sk-ssh-ed25519@openssh.com AAAAC3Nza')).toBeInTheDocument();
    expect(update).toHaveBeenCalledWith('fido2Resident', false);
    expect(update).toHaveBeenCalledWith('privateKeyPath', '/home/user/.ssh/id_ed25519_sk');
  });

  it('shows an error message when scanning resident keys fails', async () => {
    window.multissh.fido2ListResidentKeys = vi.fn().mockRejectedValue(new Error('No security key found')) as any;

    render(
      <Fido2AuthSection
        fido2Resident={true}
        privateKeyPath={undefined}
        update={vi.fn()}
        onBrowseKeyFile={vi.fn()}
      />
    );

    expect(await screen.findByText(/No security key found/)).toBeInTheDocument();
  });
});
