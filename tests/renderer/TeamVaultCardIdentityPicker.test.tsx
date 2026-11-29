// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { TeamVaultCardIdentityPicker } from '../../src/renderer/src/components/SettingsModal/TeamVaultCardIdentityPicker';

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
    expect(screen.getByText('Slot 1 · age identity old')).toBeInTheDocument();

    fireEvent.click(radios[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Use this ID' }));
    await waitFor(() => expect(onPicked).toHaveBeenCalledWith({ recipient: OLD, identityFilePath: '/tmp/id.txt' }));
    expect((window as any).multissh.teamVaultUseCardIdentity).toHaveBeenCalledWith(OLD);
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
