// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { TeamVaultCardIdentityPicker } from '../../src/renderer/src/components/SettingsModal/TeamVaultCardIdentityPicker';
import { defaultCardIdentity } from '../../src/renderer/src/lib/teamVaultCardIdentity';

const OLD = `age1yubikey1${'a'.repeat(58)}`;
const NEW = `age1yubikey1${'b'.repeat(58)}`;

describe('TeamVaultCardIdentityPicker', () => {
  beforeEach(() => {
    (window as any).multissh = {
      teamVaultListCardIdentities: vi.fn().mockResolvedValue([
        { serial: '1', slot: 1, name: 'age identity old', created: 'Fri, 09 Oct 2026', recipient: OLD },
        { serial: '1', slot: 2, name: 'age identity new', created: 'Fri, 20 Nov 2026', recipient: NEW },
      ]),
      teamVaultUseCardIdentity: vi.fn(async (recipient: string) => ({ recipient, identityFilePath: '/tmp/id.txt' })),
    };
  });

  it('lists the IDs on the card, preselects the newest and hands the chosen one back', async () => {
    const onPicked = vi.fn();
    render(<TeamVaultCardIdentityPicker onPicked={onPicked} />);
    fireEvent.click(screen.getByRole('button', { name: /already on this YubiKey/i }));

    const radios = await screen.findAllByRole('radio');
    expect(radios).toHaveLength(2);
    expect(radios[1]).toBeChecked();
    expect(screen.getByText('YubiKey 1 · Slot 1 · age identity old')).toBeInTheDocument();

    fireEvent.click(radios[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Use this ID' }));
    await waitFor(() => expect(onPicked).toHaveBeenCalledWith({ recipient: OLD, identityFilePath: '/tmp/id.txt' }));
    expect((window as any).multissh.teamVaultUseCardIdentity).toHaveBeenCalledWith(OLD);
  });

  it('preselects the newest ID of a single card, and nothing when several cards are connected', () => {
    const id = (serial: string, created: string, recipient: string) => ({ serial, slot: 1, name: '', created, recipient });
    expect(defaultCardIdentity([id('1', 'Fri, 20 Nov 2026 15:00:00 +0000', NEW), id('1', 'Fri, 09 Oct 2026 13:00:00 +0000', OLD)])).toBe(NEW);
    expect(defaultCardIdentity([id('1', 'Fri, 09 Oct 2026', OLD), id('2', 'Fri, 20 Nov 2026', NEW)])).toBe('');
    expect(defaultCardIdentity([])).toBe('');
  });

  it('cannot be cancelled while a pick is being saved, and reports when it is active', async () => {
    let finish: (v: unknown) => void = () => {};
    (window as any).multissh.teamVaultUseCardIdentity = vi.fn(() => new Promise((resolve) => (finish = resolve)));
    const onActiveChange = vi.fn();
    const onPicked = vi.fn();
    const { unmount } = render(<TeamVaultCardIdentityPicker onPicked={onPicked} onActiveChange={onActiveChange} />);
    fireEvent.click(screen.getByRole('button', { name: /already on this YubiKey/i }));
    await screen.findAllByRole('radio');
    expect(onActiveChange).toHaveBeenLastCalledWith(true);

    fireEvent.click(screen.getByRole('button', { name: 'Use this ID' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled());
    finish({ recipient: NEW, identityFilePath: '/tmp/id.txt' });
    await waitFor(() => expect(onPicked).toHaveBeenCalled());
    unmount();
    expect(onActiveChange).toHaveBeenLastCalledWith(false);
  });

  it('stays unavailable while a new ID is being generated', () => {
    render(<TeamVaultCardIdentityPicker onPicked={vi.fn()} disabled />);
    expect(screen.getByRole('button', { name: /already on this YubiKey/i })).toBeDisabled();
  });

  it('says so when the card has none, and shows why reading it failed', async () => {
    (window as any).multissh.teamVaultListCardIdentities.mockResolvedValueOnce([]);
    render(<TeamVaultCardIdentityPicker onPicked={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /already on this YubiKey/i }));
    expect(await screen.findByText(/No Team Vault ID found/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    (window as any).multissh.teamVaultListCardIdentities.mockRejectedValueOnce(new Error('No YubiKey detected'));
    fireEvent.click(screen.getByRole('button', { name: /already on this YubiKey/i }));
    expect(await screen.findByText(/No YubiKey detected/)).toBeInTheDocument();
  });
});
