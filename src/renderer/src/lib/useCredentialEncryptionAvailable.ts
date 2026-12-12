import { useEffect, useState } from 'react';

/**
 * Queries `window.multissh.getSecurityStatus()` for whether OS keyring encryption (`safeStorage`)
 * is available on this machine. Returns `null` while loading, when `enabled` is false (e.g. Team
 * Vault profiles, which do not use OS safeStorage), or if the check is unavailable.
 */
export function useCredentialEncryptionAvailable(enabled = true): boolean | null {
  const [available, setAvailable] = useState<boolean | null>(null);

  useEffect(() => {
    if (!enabled) {
      setAvailable(null);
      return;
    }
    let cancelled = false;
    void window.multissh
      ?.getSecurityStatus?.()
      .then((status) => {
        if (!cancelled && status) {
          setAvailable(status.credentialEncryptionAvailable);
        }
      })
      .catch(() => {
        // Fail silently to unknown (`null`) rather than making an unverified claim.
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return available;
}
