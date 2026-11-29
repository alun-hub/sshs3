import React, { useEffect, useState } from 'react';
import { KeyRound, Loader2 } from 'lucide-react';
import type { TeamVaultCardIdentity } from '@shared/types/teamVault';
import { describeIpcError } from '../../lib/format';
import { defaultCardIdentity } from '../../lib/teamVaultCardIdentity';

export interface PickedCardIdentity {
  recipient: string;
  identityFilePath: string;
  suggestedLabel?: string;
}

/**
 * "Use a Team Vault ID already on this YubiKey": for someone who has one on their card (a new computer, or a team
 * removed from this one), so they keep their membership and no new retired slot is used up. Lists the age identities
 * on the card (no PIN needed) and adopts the chosen one as step 1's result, like "Generate my Team Vault ID".
 */
export interface TeamVaultCardIdentityPickerProps {
  onPicked: (picked: PickedCardIdentity) => void;
  /** While "Generate my Team Vault ID" runs: the two must not race, or a pick could be overwritten by a new slot. */
  disabled?: boolean;
  /** Told when the picker opens or closes, or starts or stops working, so the panel can hold Generate meanwhile. */
  onActiveChange?: (active: boolean) => void;
}

export const TeamVaultCardIdentityPicker: React.FC<TeamVaultCardIdentityPickerProps> = ({
  onPicked,
  disabled = false,
  onActiveChange,
}) => {
  const [identities, setIdentities] = useState<TeamVaultCardIdentity[] | null>(null);
  const [chosen, setChosen] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = busy || identities !== null;

  useEffect(() => {
    onActiveChange?.(active);
  }, [active, onActiveChange]);
  // Picking an ID removes the picker from the panel; it must not leave Generate held.
  useEffect(() => () => onActiveChange?.(false), [onActiveChange]);

  const run = async (action: () => Promise<void>, failure: string) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(describeIpcError(err, failure));
    } finally {
      setBusy(false);
    }
  };

  const load = () =>
    run(async () => {
      const list = await window.multissh.teamVaultListCardIdentities();
      setIdentities(list);
      setChosen(defaultCardIdentity(list));
    }, 'Could not read the YubiKey');

  const use = () =>
    run(async () => {
      onPicked(await window.multissh.teamVaultUseCardIdentity(chosen));
      setIdentities(null);
    }, 'Could not use that Team Vault ID');

  if (!identities) {
    return (
      <div className="space-y-1">
        <button
          type="button"
          onClick={() => void load()}
          disabled={busy || disabled}
          className="flex items-center gap-1.5 rounded-lg border border-border-subtle bg-app-surface px-3 py-1.5 text-xs font-medium text-txt-secondary hover:bg-app-surface-hover disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5 text-sky-400" />}
          Use a Team Vault ID already on this YubiKey
        </button>
        {error && (
          <p role="alert" className="text-xs text-red-400">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-lg border border-border-subtle p-3">
      {identities.length === 0 ? (
        <p className="text-xs text-txt-muted">No Team Vault ID found on the connected YubiKey. Generate one instead.</p>
      ) : (
        <>
          <p className="text-xs text-txt-secondary">
            Pick the ID your team knows you by. Not sure which? Paste your invite in step 2 instead: it names the ID
            it is for.
          </p>
          <div role="radiogroup" aria-label="Team Vault IDs on this YubiKey" className="max-h-48 space-y-1 overflow-y-auto">
            {identities.map((identity) => (
              <label key={identity.recipient} className="flex cursor-pointer items-start gap-2 rounded px-1 py-0.5 text-xs hover:bg-app-surface-hover">
                <input
                  type="radio"
                  name="team-vault-card-identity"
                  checked={chosen === identity.recipient}
                  onChange={() => setChosen(identity.recipient)}
                  className="mt-0.5"
                />
                <span className="min-w-0">
                  <span className="text-txt-primary">
                    YubiKey {identity.serial} · Slot {identity.slot} · {identity.name || 'unnamed'}
                  </span>
                  <span className="block text-txt-muted">{identity.created}</span>
                  <span className="block truncate font-mono text-2xs text-txt-muted" title={identity.recipient}>
                    {identity.recipient}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </>
      )}
      <div className="flex gap-2">
        {identities.length > 0 && (
          <button
            type="button"
            onClick={() => void use()}
            disabled={busy || disabled || !chosen}
            className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-50"
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Use this ID
          </button>
        )}
        <button
          type="button"
          onClick={() => setIdentities(null)}
          disabled={busy}
          className="rounded-lg border border-border-subtle px-3 py-1.5 text-xs text-txt-secondary hover:bg-app-surface-hover"
        >
          Cancel
        </button>
      </div>
      {error && (
          <p role="alert" className="text-xs text-red-400">
            {error}
          </p>
        )}
    </div>
  );
};
