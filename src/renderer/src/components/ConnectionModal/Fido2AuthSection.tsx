import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  FolderOpen,
  KeyRound,
  Loader2,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { FIDO2_KEY_FILE_EXISTS_PREFIX } from '@shared/types/ssh';
import type { Fido2KeyType, Fido2ResidentKey, SSHConnectionConfig } from '@shared/types/ssh';
import { describeIpcError } from '../../lib/format';
import { IS_WINDOWS } from '../../lib/platform';
import { LocalKeyFileSelect } from './LocalKeyFileSelect';

const FIDO2_KEY_TYPES: { value: Fido2KeyType; label: string }[] = [
  { value: 'ed25519-sk', label: 'ED25519-SK (recommended)' },
  { value: 'ecdsa-sk', label: 'ECDSA-SK (older keys / firmware)' },
];

interface Fido2AuthSectionProps {
  fido2Resident: boolean | undefined;
  privateKeyPath: string | undefined;
  update: <K extends keyof SSHConnectionConfig>(key: K, value: SSHConnectionConfig[K]) => void;
  onBrowseKeyFile: () => void;
}

/**
 * FIDO2 / security key authentication section of the SSH profile form: resident credential scan &
 * deletion, non-resident key file picker, and on-device key generation.
 */
export const Fido2AuthSection: React.FC<Fido2AuthSectionProps> = ({
  fido2Resident,
  privateKeyPath,
  update,
  onBrowseKeyFile,
}) => {
  const [fido2ResidentKeys, setFido2ResidentKeys] = useState<Fido2ResidentKey[] | null>(null);
  const [fido2Scanning, setFido2Scanning] = useState(false);
  const [fido2ScanError, setFido2ScanError] = useState<string | null>(null);
  const [fido2GenOpen, setFido2GenOpen] = useState(false);
  const [fido2GenKeyType, setFido2GenKeyType] = useState<Fido2KeyType>('ed25519-sk');
  const [fido2GenResident, setFido2GenResident] = useState(!IS_WINDOWS);
  const [fido2GenVerifyRequired, setFido2GenVerifyRequired] = useState(true);
  const [fido2GenPath, setFido2GenPath] = useState('');
  const [fido2Generating, setFido2Generating] = useState(false);
  const [fido2GenResult, setFido2GenResult] = useState<{ publicKey: string; privateKeyPath: string } | null>(null);
  const [fido2GenError, setFido2GenError] = useState<string | null>(null);
  const hasAutoScannedFido2Ref = useRef(false);
  const fido2GenSectionRef = useRef<HTMLDivElement>(null);
  const [fido2ConfirmDeleteId, setFido2ConfirmDeleteId] = useState<string | null>(null);
  const [fido2DeletingId, setFido2DeletingId] = useState<string | null>(null);
  const [fido2DeleteError, setFido2DeleteError] = useState<string | null>(null);
  const [fido2GenNeedsOverwriteConfirm, setFido2GenNeedsOverwriteConfirm] = useState(false);

  const scanFido2ResidentKeys = async () => {
    setFido2Scanning(true);
    setFido2ScanError(null);
    try {
      const keys = await window.multissh.fido2ListResidentKeys();
      setFido2ResidentKeys(keys);
    } catch (err) {
      setFido2ScanError(describeIpcError(err, 'Failed to read the connected security key'));
    } finally {
      setFido2Scanning(false);
    }
  };

  const deleteFido2ResidentKey = async (credentialId: string) => {
    setFido2DeletingId(credentialId);
    setFido2DeleteError(null);
    try {
      await window.multissh.fido2DeleteResidentKey(credentialId);
      setFido2ResidentKeys((prev) => (prev ? prev.filter((k) => k.credentialId !== credentialId) : prev));
      setFido2ConfirmDeleteId(null);
    } catch (err) {
      setFido2DeleteError(describeIpcError(err, 'Failed to delete the credential'));
    } finally {
      setFido2DeletingId(null);
    }
  };

  const generateFido2Key = async (overwrite = false) => {
    setFido2Generating(true);
    setFido2GenError(null);
    setFido2GenNeedsOverwriteConfirm(false);
    setFido2GenResult(null);
    try {
      const outPath = fido2GenPath.trim() || `~/.ssh/id_${fido2GenKeyType.replace('-sk', '')}_sk`;
      const resident = fido2GenResident && !IS_WINDOWS;
      const result = await window.multissh.fido2GenerateKey({
        outPath,
        keyType: fido2GenKeyType,
        resident,
        verifyRequired: fido2GenVerifyRequired,
        overwrite,
      });
      setFido2GenResult({ publicKey: result.publicKey, privateKeyPath: result.privateKeyPath });
      update('fido2Resident', resident);
      if (!resident) {
        update('privateKeyPath', result.privateKeyPath);
      } else {
        // Confirms the freshly generated resident credential is actually discoverable now,
        // closing the loop for the "scan found nothing -> generate -> did it work?" flow.
        void scanFido2ResidentKeys();
      }
    } catch (err) {
      const message = describeIpcError(err, 'Failed to generate the key');
      // Electron's ipcRenderer.invoke wraps the original thrown message in its own
      // "Error invoking remote method '<channel>': Error: ..." prefix, so the marker is never at
      // the very start of what the renderer actually sees — search for it instead of anchoring.
      const markerIndex = message.indexOf(FIDO2_KEY_FILE_EXISTS_PREFIX);
      if (markerIndex !== -1) {
        // Typically a stale local stub file left over from a resident credential that was since
        // deleted from the device itself (e.g. via the delete button above) — the file on disk
        // isn't the key material for a resident credential, so overwriting it loses nothing real.
        setFido2GenNeedsOverwriteConfirm(true);
        setFido2GenError(message.slice(markerIndex + FIDO2_KEY_FILE_EXISTS_PREFIX.length).trim());
      } else {
        setFido2GenError(message);
      }
    } finally {
      setFido2Generating(false);
    }
  };

  const startFido2Generate = () => {
    setFido2GenOpen(true);
    setTimeout(() => fido2GenSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
  };

  // Auto-scan once when a profile is set to a resident FIDO2 credential, so the user doesn't have
  // to know to click "Scan" themselves — but only once per visit to this auth type, since scanning
  // asks for the device's PIN each time and re-running it on every unrelated re-render would be
  // an annoying, repeated PIN prompt.
  useEffect(() => {
    // Never on Windows: its OpenSSH build can't enumerate resident credentials, so a scan would
    // only ask for the PIN and then fail.
    if (IS_WINDOWS || !fido2Resident) {
      hasAutoScannedFido2Ref.current = false;
      return;
    }
    if (hasAutoScannedFido2Ref.current) return;
    hasAutoScannedFido2Ref.current = true;
    void scanFido2ResidentKeys();
  }, [fido2Resident]);

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-app-surface-subtle p-3">
      <span role="status" aria-live="polite" className="sr-only">
        {fido2Scanning || fido2Generating ? 'Touch your security key…' : ''}
      </span>
      <label className="flex items-center gap-2 cursor-pointer text-txt-primary font-medium">
        <input
          type="checkbox"
          checked={fido2Resident ?? false}
          disabled={IS_WINDOWS && !fido2Resident}
          onChange={(e) => {
            update('fido2Resident', e.target.checked);
            if (e.target.checked) update('privateKeyPath', undefined);
          }}
          className="rounded border-border-subtle bg-app-input text-sky-600 focus:ring-sky-500 disabled:opacity-40"
        />
        <span>Use a resident (discoverable) credential stored on the device</span>
      </label>

      {IS_WINDOWS && (
        <p className="text-xs text-txt-muted">
          {fido2Resident
            ? 'Resident credentials cannot be read back on Windows (its OpenSSH build has no working resident-key support). Untick this and use a key file instead — generate one below.'
            : 'On Windows, use a key file: the key is signed through Windows’ built-in security key support, so you are asked for PIN and touch on each login. Resident credentials are not available here — generate a key file below, or pick an existing one.'}
        </p>
      )}

      {fido2Resident && !IS_WINDOWS ? (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-txt-muted">
            No key file needed — the app loads whatever resident credentials are on the connected
            security key at connect time. It scans automatically below; re-scan any time you swap
            keys or after generating a new one.
          </p>
          <button
            type="button"
            onClick={() => void scanFido2ResidentKeys()}
            disabled={fido2Scanning}
            className="flex w-fit items-center gap-1.5 rounded-lg border border-border-subtle bg-app-surface px-2.5 py-1.5 text-xs text-txt-primary hover:bg-app-surface-hover disabled:opacity-40 transition-colors"
          >
            {fido2Scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            {fido2Scanning ? 'Touch your security key…' : 'Re-scan connected security key'}
          </button>

          {fido2ScanError && (
            <div role="alert" className="flex items-center gap-1.5 text-xs text-red-300">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>{fido2ScanError}</span>
            </div>
          )}
          {fido2ResidentKeys && fido2ResidentKeys.length === 0 && (
            <div className="flex flex-col gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5">
              <p className="text-xs text-amber-200">
                No resident credentials found on this device yet — this is expected the first time
                you use a security key with sshs3. Generate one below to get started.
              </p>
              <button
                type="button"
                onClick={startFido2Generate}
                className="flex w-fit items-center gap-1.5 rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-sky-500 shadow-sm transition-colors"
              >
                <KeyRound className="h-3.5 w-3.5" />
                Generate a key now
              </button>
            </div>
          )}
          {fido2ResidentKeys && fido2ResidentKeys.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="text-xs text-emerald-300">
                Found {fido2ResidentKeys.length} resident credential(s):
              </span>
              {fido2DeleteError && (
                <div role="alert" className="flex items-center gap-1.5 text-xs text-red-300">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{fido2DeleteError}</span>
                </div>
              )}
              {fido2ResidentKeys.map((k) => {
                const id = k.credentialId ?? k.fingerprint;
                const confirming = fido2ConfirmDeleteId === id;
                const deleting = fido2DeletingId === id;
                return (
                  <div
                    key={id}
                    className="flex items-center justify-between gap-2 rounded-md border border-border-subtle bg-app-surface px-2 py-1 text-xs font-mono text-txt-secondary"
                  >
                    <span className="truncate">
                      <span className="text-txt-primary font-semibold">{k.keyType}</span> {k.fingerprint}{' '}
                      <span className="text-txt-muted">({k.comment})</span>
                    </span>

                    {k.credentialId &&
                      (confirming ? (
                        <span className="flex shrink-0 items-center gap-1">
                          <span className="text-amber-300">Delete?</span>
                          <button
                            type="button"
                            onClick={() => void deleteFido2ResidentKey(k.credentialId!)}
                            disabled={deleting}
                            className="rounded px-1.5 py-0.5 text-red-300 hover:bg-red-500/20 disabled:opacity-40 transition-colors"
                          >
                            {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Yes'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setFido2ConfirmDeleteId(null)}
                            disabled={deleting}
                            className="rounded px-1.5 py-0.5 text-txt-secondary hover:bg-app-surface-hover disabled:opacity-40 transition-colors"
                          >
                            No
                          </button>
                        </span>
                      ) : (
                        <button
                          aria-label="Delete this credential from the security key"
                          type="button"
                          onClick={() => {
                            setFido2DeleteError(null);
                            setFido2ConfirmDeleteId(id);
                          }}
                          className="shrink-0 rounded p-1 text-txt-muted hover:bg-red-500/20 hover:text-red-300 transition-colors"
                          title="Delete this credential from the security key"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ))}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <>
          <label className="flex flex-col gap-1 text-txt-secondary">
            Key File (id_ed25519_sk / id_ecdsa_sk)
            <div className="flex gap-1.5">
              <input
                value={privateKeyPath ?? ''}
                onChange={(e) => update('privateKeyPath', e.target.value)}
                autoComplete="off"
                spellCheck={false}
                className="flex-1 rounded-lg border border-border-subtle bg-app-input px-2.5 py-1.5 text-xs text-txt-primary outline-none focus:border-sky-500 font-mono"
                placeholder="~/.ssh/id_ed25519_sk"
              />
              <button
                aria-label="Browse for security key file"
                type="button"
                onClick={onBrowseKeyFile}
                className="rounded-lg border border-border-subtle px-2.5 text-txt-secondary hover:bg-app-surface-hover hover:text-txt-primary transition-colors"
                title="Browse for security key file"
              >
                <FolderOpen className="h-4 w-4" />
              </button>
            </div>
          </label>
          <LocalKeyFileSelect
            kind="fido2"
            value={privateKeyPath}
            onChoose={(p) => update('privateKeyPath', p)}
            refreshKey={fido2GenResult?.privateKeyPath}
          />
          <p className="text-xs text-txt-secondary">
            The file manager (SFTP) uses the system OpenSSH client, so this security key also works for file
            transfers. You may be asked to touch the key and enter its PIN when connecting.
          </p>
        </>
      )}

      <div ref={fido2GenSectionRef} className="rounded-lg border border-border-subtle bg-app-surface/50">
        <button
          type="button"
          aria-expanded={fido2GenOpen}
          onClick={() => setFido2GenOpen((o) => !o)}
          className="flex w-full items-center justify-between p-2 text-xs font-medium text-txt-secondary hover:text-txt-primary transition-colors"
        >
          <span className="flex items-center gap-1.5">
            <KeyRound className="h-3.5 w-3.5" />
            Generate a new key on this security key
          </span>
          {fido2GenOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </button>

        {fido2GenOpen && (
          <div className="border-t border-divider p-2.5 space-y-2.5 text-xs">
            <div className="grid grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1 text-txt-secondary">
                Key Type
                <select
                  value={fido2GenKeyType}
                  onChange={(e) => setFido2GenKeyType(e.target.value as Fido2KeyType)}
                  className="rounded-lg border border-border-subtle bg-app-input px-2 py-1 text-xs text-txt-primary outline-none focus:border-sky-500"
                >
                  {FIDO2_KEY_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-txt-secondary">
                Output Path
                <input
                  value={fido2GenPath}
                  onChange={(e) => setFido2GenPath(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={`~/.ssh/id_${fido2GenKeyType.replace('-sk', '')}_sk`}
                  className="rounded-lg border border-border-subtle bg-app-input px-2 py-1 text-xs text-txt-primary outline-none focus:border-sky-500 font-mono"
                />
              </label>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="flex items-center gap-2 cursor-pointer text-txt-primary">
                <input
                  type="checkbox"
                  checked={fido2GenResident && !IS_WINDOWS}
                  disabled={IS_WINDOWS}
                  onChange={(e) => setFido2GenResident(e.target.checked)}
                  className="rounded border-border-subtle bg-app-input text-sky-600 focus:ring-sky-500 disabled:opacity-40"
                />
                <span>
                  Resident (discoverable) — no file needed to authenticate later
                  {IS_WINDOWS && <span className="text-txt-muted"> (not available on Windows)</span>}
                </span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-txt-primary">
                <input
                  type="checkbox"
                  checked={fido2GenVerifyRequired}
                  onChange={(e) => setFido2GenVerifyRequired(e.target.checked)}
                  className="rounded border-border-subtle bg-app-input text-sky-600 focus:ring-sky-500"
                />
                <span>Require PIN + touch on every use (recommended)</span>
              </label>
            </div>

            <button
              type="button"
              onClick={() => void generateFido2Key()}
              disabled={fido2Generating}
              className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-40 shadow-sm transition-colors"
            >
              {fido2Generating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {fido2Generating ? 'Touch your security key…' : 'Generate Key'}
            </button>

            {fido2GenError && (
              <div role="alert" className="flex flex-col gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-2">
                <div className="flex items-center gap-1.5 text-red-300">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{fido2GenError}</span>
                </div>
                {fido2GenNeedsOverwriteConfirm && (
                  <div className="flex items-center gap-2">
                    <span className="text-txt-muted">
                      If the on-device credential this pointed to was already deleted, the local
                      file is just a stale leftover — overwrite it?
                    </span>
                    <button
                      type="button"
                      onClick={() => void generateFido2Key(true)}
                      disabled={fido2Generating}
                      className="shrink-0 rounded-md border border-red-400/40 px-2 py-1 text-red-300 hover:bg-red-500/20 disabled:opacity-40 transition-colors"
                    >
                      Overwrite
                    </button>
                  </div>
                )}
              </div>
            )}

            {fido2GenResult && (
              <div className="flex flex-col gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2">
                <div className="flex items-center gap-1.5 text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>Key generated at {fido2GenResult.privateKeyPath}</span>
                </div>
                <p className="text-xs text-txt-muted">
                  Copy the public key below into the server's{' '}
                  <code className="font-mono">~/.ssh/authorized_keys</code>:
                </p>
                <div className="flex items-start gap-1.5">
                  <code className="flex-1 overflow-x-auto whitespace-nowrap rounded-md border border-border-subtle bg-app-surface px-2 py-1 font-mono text-2xs text-txt-secondary">
                    {fido2GenResult.publicKey}
                  </code>
                  <button
                    aria-label="Copy public key"
                    type="button"
                    onClick={() => void navigator.clipboard.writeText(fido2GenResult.publicKey)}
                    className="shrink-0 rounded-md border border-border-subtle p-1.5 text-txt-secondary hover:bg-app-surface-hover hover:text-txt-primary transition-colors"
                    title="Copy public key"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
