import React, { useEffect, useId, useState } from 'react';
import type { LocalPublicKey } from '@shared/types/ssh';
import { keyFileChoices, sameKeyFile, type KeyFileKind } from '../../lib/keyFileChoices';
import { IS_WINDOWS } from '../../lib/platform';

interface LocalKeyFileSelectProps {
  kind: KeyFileKind;
  /** The key file now in the field; the list shows it as chosen when it is one of the files found. */
  value: string | undefined;
  onChoose: (path: string) => void;
  /** Changing it reads ~/.ssh again, e.g. after a new key was generated there. */
  refreshKey?: string;
}

/**
 * A list of the key files already in ~/.ssh (those with a `.pub` file beside them), so an existing key can be
 * picked without browsing (#212). Shows nothing until keys are found; for a FIDO2 field it explains when
 * ~/.ssh only holds ordinary keys, which cannot be used with a security key.
 */
export const LocalKeyFileSelect: React.FC<LocalKeyFileSelectProps> = ({ kind, value, onChoose, refreshKey }) => {
  const [keys, setKeys] = useState<LocalPublicKey[]>([]);
  const selectId = useId();

  useEffect(() => {
    let cancelled = false;
    const list = window.multissh.listPublicKeys?.({});
    if (!list) return;
    list
      .then((found) => {
        if (!cancelled) setKeys(found);
      })
      .catch(() => {
        // No list: the field and the browse button still work.
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const { choices, otherKinds } = keyFileChoices(keys, kind);

  if (choices.length === 0) {
    if (kind === 'fido2' && otherKinds > 0) {
      return (
        <p className="text-xs text-txt-muted">
          The keys in ~/.ssh are ordinary SSH keys. A security key login needs a key made for the device
          (id_ed25519_sk or id_ecdsa_sk): generate one below.
        </p>
      );
    }
    return null;
  }

  const selected = choices.find((c) => sameKeyFile(value, c.path, IS_WINDOWS))?.path ?? '';

  return (
    <div className="flex flex-col gap-1 text-txt-secondary">
      <label htmlFor={selectId}>Keys found in ~/.ssh</label>
      <select
        id={selectId}
        value={selected}
        onChange={(e) => {
          if (e.target.value) onChoose(e.target.value);
        }}
        className="rounded-lg border border-border-subtle bg-app-input px-2.5 py-1.5 text-xs text-txt-primary outline-none focus:border-sky-500 font-mono"
      >
        <option value="">Choose a key…</option>
        {choices.map((c) => (
          <option key={c.path} value={c.path}>
            {c.label}
          </option>
        ))}
      </select>
    </div>
  );
};
