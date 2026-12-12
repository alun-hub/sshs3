import { isSsmShellProfile } from '@shared/ssm';
import { hostIsValid, trimProfileFields, usernameOk, withSsm } from '../../lib/ssmProfile';
import { isProfileDraftDirty } from '../../lib/profileDraftDirty';
import { sshMissingFieldsHint } from '../../lib/profileValidationHint';
import { SshSsmFields } from './SshSsmFields';
import { JumpHostField } from './JumpHostField';
import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, FolderOpen, Loader2 } from 'lucide-react';
import type { SSHAuthType, SSHConnectionConfig, DetectedSmartcardLib } from '@shared/types/ssh';
import type { DotfilePool } from '@shared/types/dotfiles';
import { AccessSetupPanel, type AccessState } from '../SSH/AccessSetupPanel';
import { pickDefaultPkcs11Lib, pkcs11PlaceholderPath } from '../../lib/smartcard';
import { plaintextCredentialWarning, sshPasswordStorageHint } from '../../lib/credentialStorageHint';
import { useCredentialEncryptionAvailable } from '../../lib/useCredentialEncryptionAvailable';
import { useEscapeToClose } from '../../lib/useModalDismiss';
import { useDialogFocus } from '../../lib/useDialogFocus';
import { ProfileOrganizationFields } from './ProfileOrganizationFields';
import { SystemMembershipFields } from './SystemMembershipFields';
import { Fido2AuthSection } from './Fido2AuthSection';
import { AdvancedSshOptions } from './AdvancedSshOptions';

interface SSHProfileFormProps {
  initial?: SSHConnectionConfig;
  onSave: (config: SSHConnectionConfig) => void;
  onCancel: () => void;
  /** Master switch from Settings > Files & Storage. When off, the dotfiles pool field is hidden entirely. */
  dotfilesPoolEnabled?: boolean;
  /** Existing folder paths to suggest in the Group/Folder field, via a `<datalist>` — passed for
   * a Team Vault profile, whose folder tree can be arbitrarily deep (`"Acme Infra/Cluster A"`),
   * so autocomplete matters more than for a personal profile's flat, usually-short list. */
  folderSuggestions?: string[];
  /** Tags already used on other profiles, offered while typing in the Tags field. */
  tagSuggestions?: string[];
  /** Names of the systems that exist, offered while typing in the System field. */
  systemSuggestions?: string[];
  /** false for a Team Vault member (not admin): the password/passphrase/proxy-password fields
   * are shown disabled with a placeholder instead of the real value — TeamVaultService enforces
   * the same rule server-side regardless of this prop, this only drives the UI. Defaults to true
   * (personal profiles, and Team Vault admins, can always edit their own secrets). */
  canEditSecret?: boolean;
  /** true when editing a Team Vault profile (encrypted in the vault payload rather than OS safeStorage). */
  isTeamVault?: boolean;
  /** Called when the form transitions between clean and unsaved-edits states. */
  onDirtyChange?: (dirty: boolean) => void;
}

const AUTH_TYPES: { value: SSHAuthType; label: string }[] = [
  { value: 'password', label: 'Password' },
  { value: 'privateKey', label: 'SSH Key' },
  { value: 'agent', label: 'SSH Agent' },
  { value: 'smartcard', label: 'Smartcard (PKCS#11)' },
  { value: 'fido2', label: 'FIDO2 / Security Key' },
];

function emptyConfig(): SSHConnectionConfig {
  return {
    id: crypto.randomUUID(),
    name: '',
    host: '',
    port: 22,
    username: '',
    authType: 'password',
  };
}

export const SSHProfileForm: React.FC<SSHProfileFormProps> = ({
  initial,
  onSave,
  onCancel,
  dotfilesPoolEnabled = false,
  folderSuggestions,
  tagSuggestions,
  systemSuggestions,
  canEditSecret = true,
  isTeamVault = false,
  onDirtyChange,
}) => {
  const hintBaseId = useId();
  const passwordHintId = `${hintBaseId}-password-hint`;
  const passphraseWarningId = `${hintBaseId}-passphrase-warning`;
  const proxyPasswordWarningId = `${hintBaseId}-proxy-password-warning`;
  const encryptionAvailable = useCredentialEncryptionAvailable(canEditSecret && !isTeamVault);
  const passwordHint = sshPasswordStorageHint({ canEditSecret, isTeamVault, encryptionAvailable });
  const plaintextWarning = plaintextCredentialWarning({ canEditSecret, isTeamVault, encryptionAvailable });
  const [config, setConfig] = useState<SSHConnectionConfig>(() => initial ?? emptyConfig());
  const baselineRef = useRef<SSHConnectionConfig>(config);
  useEffect(() => {
    onDirtyChange?.(isProfileDraftDirty(baselineRef.current, config));
  }, [config, onDirtyChange]);
  useEffect(() => () => { onDirtyChange?.(false); }, [onDirtyChange]);
  const [smartcardLibs, setSmartcardLibs] = useState<DetectedSmartcardLib[]>([]);
  const [detecting, setDetecting] = useState(false);
  const [accessState, setAccessState] = useState<AccessState>('unknown');
  const [saveReminderOpen, setSaveReminderOpen] = useState(false);
  // Escape backs out of the reminder and returns to the form without saving.
  useEscapeToClose(() => setSaveReminderOpen(false), saveReminderOpen);
  const reminderDialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(reminderDialogRef, saveReminderOpen);
  const nameInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    nameInputRef.current?.focus();
  }, []);
  const [openInstallSignal, setOpenInstallSignal] = useState(0);
  const [dotfilePools, setDotfilePools] = useState<DotfilePool[]>([]);
  const [allProfiles, setAllProfiles] = useState<SSHConnectionConfig[]>([]);
  const [proxyJumpMode, setProxyJumpMode] = useState<'none' | 'profile' | 'custom'>(() =>
    initial?.proxyJumpProfileId ? 'profile' : initial?.proxyJump ? 'custom' : 'none'
  );

  useEffect(() => {
    let mounted = true;
    void window.multissh
      .profilesGet()
      .then(({ ssh }) => {
        if (mounted) setAllProfiles(ssh);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!dotfilesPoolEnabled) return;
    let mounted = true;
    void window.multissh
      .dotfilePoolsGet()
      .then((pools) => {
        if (mounted) setDotfilePools(pools);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [dotfilesPoolEnabled]);

  useEffect(() => {
    if (config.authType !== 'smartcard') return;
    let mounted = true;
    setDetecting(true);
    void window.multissh
      .smartcardDetect()
      .then((libs) => {
        if (!mounted) return;
        const found = libs.filter((l) => l.exists);
        setSmartcardLibs(found);
        // A smartcard profile with no library yet starts on p11-kit (or the first module found),
        // never on an empty field or a vendor module that is not installed.
        const fallback = pickDefaultPkcs11Lib(found);
        if (fallback) {
          // Adopt auto-filled library into the baseline when this profile opened on smartcard with no path yet,
          // so switching tabs without manual edits does not falsely prompt about unsaved changes.
          if (baselineRef.current.authType === 'smartcard' && !baselineRef.current.pkcs11LibPath?.trim()) {
            baselineRef.current = { ...baselineRef.current, pkcs11LibPath: fallback };
          }
          setConfig((prev) =>
            prev.authType === 'smartcard' && !prev.pkcs11LibPath?.trim() ? { ...prev, pkcs11LibPath: fallback } : prev
          );
        }
      })
      .finally(() => {
        if (mounted) setDetecting(false);
      });
    return () => {
      mounted = false;
    };
  }, [config.authType]);

  const update = <K extends keyof SSHConnectionConfig>(key: K, value: SSHConnectionConfig[K]) => {
    setConfig((prev) => ({ ...prev, [key]: value }));
  };

  const browseFor = async (key: 'privateKeyPath' | 'pkcs11LibPath' | 'agentPath') => {
    const path = await window.multissh.dialogOpenFile({ title: 'Choose File' });
    if (path) update(key, path);
  };

  const isValid = config.name.trim() && hostIsValid(config) && usernameOk(config);
  const sshMissingHint = sshMissingFieldsHint(config);

  // A saved result no longer applies once anything the chain depends on changes.
  const accessResetKey = [
    config.host,
    config.port ?? 22,
    config.username,
    config.authType,
    config.privateKeyPath ?? '',
    config.pkcs11LibPath ?? '',
    config.fido2Resident ? 1 : 0,
    config.proxyJump ?? '',
    config.proxyJumpProfileId ?? '',
    config.password?.length ?? 0,
  ].join('|');

  // A Session Manager shell has no SSH connection: the SSH-only fields below are hidden for it.
  const ssmShell = isSsmShellProfile(config);
  // Soft reminder only: a brand-new key-based profile that was never verified on the host. Never blocks saving.
  const needsAccessReminder =
    !initial && !ssmShell && config.authType !== 'password' && (accessState === 'unknown' || accessState === 'failed');

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!isValid) return;
        if (needsAccessReminder) setSaveReminderOpen(true);
        else onSave(trimProfileFields(config));
      }}
      className="flex h-full min-h-0 flex-col text-xs text-txt-secondary"
    >
      {/* Scrollable field area is a separate flex child from the footer below
          (UX review #11 bugfix) so a `sticky` footer can never render on top
          of fields revealed by expanding a collapsible section — the footer
          now always has its own permanent, non-overlapping space. */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 pb-6 flex flex-col gap-3.5">
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 text-txt-secondary">
          <span>Profile Name<span className="text-red-400" aria-hidden="true"> *</span></span>
          <input
            ref={nameInputRef}
            data-autofocus
            required
            autoComplete="off"
            spellCheck={false}
            value={config.name}
            onChange={(e) => update('name', e.target.value)}
            className="rounded-lg border border-border-subtle bg-app-input px-2.5 py-1.5 text-sm text-txt-primary outline-none focus:border-sky-500 placeholder-txt-muted"
            placeholder="e.g. Production Server"
          />
        </label>
        <ProfileOrganizationFields
          group={config.group}
          tags={config.tags}
          onGroupChange={(group) => update('group', group)}
          onTagsChange={(tags) => update('tags', tags)}
          groupPlaceholder="e.g. Production or Web Servers"
          folderSuggestions={folderSuggestions}
          tagSuggestions={tagSuggestions}
          // Only while it is in one: clearing the System field frees the folder in the same save.
          groupFollowsSystem={!!initial?.system && !!config.system}
        />
        <div className="col-span-2">
          <SystemMembershipFields
            system={config.system}
            tunnels={config.tunnels}
            onChange={(system) => update('system', system)}
            suggestions={systemSuggestions}
          />
        </div>
      </div>

      <div className={ssmShell ? 'grid grid-cols-1 gap-2.5' : 'grid grid-cols-[1fr_80px_1fr] gap-2.5'}>
        <label className="flex flex-col gap-1 text-txt-secondary">
          <span>Hostname / IP<span className="text-red-400" aria-hidden="true"> *</span></span>
          <input
            required
            autoComplete="off"
            spellCheck={false}
            value={config.host}
            onChange={(e) => update('host', e.target.value)}
            className="rounded-lg border border-border-subtle bg-app-input px-2.5 py-1.5 text-sm text-txt-primary outline-none focus:border-sky-500 placeholder-txt-muted"
            placeholder="host.example.com"
          />
        </label>
        {!ssmShell && (
          <>
            <label className="flex flex-col gap-1 text-txt-secondary">
              Port
              <input
                type="number"
                value={config.port ?? 22}
                onChange={(e) => update('port', Number(e.target.value) || 22)}
                className="rounded-lg border border-border-subtle bg-app-input px-2.5 py-1.5 text-sm text-txt-primary outline-none focus:border-sky-500 text-center"
              />
            </label>
            <label className="flex flex-col gap-1 text-txt-secondary">
              <span>Username<span className="text-red-400" aria-hidden="true"> *</span></span>
              <input
                required
                autoComplete="off"
                spellCheck={false}
                value={config.username}
                onChange={(e) => update('username', e.target.value)}
                className="rounded-lg border border-border-subtle bg-app-input px-2.5 py-1.5 text-sm text-txt-primary outline-none focus:border-sky-500 placeholder-txt-muted"
                placeholder="root or deploy"
              />
            </label>
          </>
        )}
      </div>

      {!ssmShell && (
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-txt-secondary">
            Initial SFTP Path (optional)
            <input
              autoComplete="off"
              spellCheck={false}
              value={config.initialPath ?? ''}
              onChange={(e) => update('initialPath', e.target.value)}
              className="rounded-lg border border-border-subtle bg-app-input px-2.5 py-1.5 text-sm text-txt-primary outline-none focus:border-sky-500 placeholder-txt-muted"
              placeholder="e.g. /var/www or /home/user"
            />
          </label>
          {/* A jump host or outgoing proxy cannot be combined with SSM. */}
          {!config.ssm?.enabled && <JumpHostField config={config} profiles={allProfiles} mode={proxyJumpMode} onMode={setProxyJumpMode} update={update} />}
        </div>
      )}

      {!ssmShell && (
        <>
          <label className="flex flex-col gap-1 text-txt-secondary">
            Authentication
            <select
              value={config.authType}
              onChange={(e) => update('authType', e.target.value as SSHAuthType)}
              className="rounded-lg border border-border-subtle bg-app-input px-2.5 py-1.5 text-sm text-txt-primary outline-none focus:border-sky-500"
            >
              {AUTH_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>

          {config.authType === 'password' && (
            <div className="flex flex-col gap-1">
              <label className="flex flex-col gap-1 text-txt-secondary">
                Password
                <input
                  type="password"
                  value={config.password ?? ''}
                  onChange={(e) => update('password', e.target.value)}
                  disabled={!canEditSecret}
                  aria-describedby={passwordHintId}
                  placeholder={!canEditSecret ? (config.hasPassword ? '•••• (admin only)' : 'No password set (admin only)') : undefined}
                  className="rounded-lg border border-border-subtle bg-app-input px-2.5 py-1.5 text-sm text-txt-primary outline-none focus:border-sky-500 disabled:cursor-not-allowed disabled:opacity-60"
                />
              </label>
              <p id={passwordHintId} className={`text-xs ${passwordHint.isWarning ? 'text-amber-300' : 'text-txt-muted'}`}>
                {passwordHint.text}
              </p>
            </div>
          )}

          {config.authType === 'privateKey' && (
            <>
              <label className="flex flex-col gap-1 text-txt-secondary">
                Private Key
                <div className="flex gap-1.5">
                  <input
                    autoComplete="off"
                    spellCheck={false}
                    value={config.privateKeyPath ?? ''}
                    onChange={(e) => update('privateKeyPath', e.target.value)}
                    className="flex-1 rounded-lg border border-border-subtle bg-app-input px-2.5 py-1.5 text-sm text-txt-primary outline-none focus:border-sky-500 placeholder-txt-muted font-mono"
                    placeholder="~/.ssh/id_ed25519"
                  />
                  <button
                    aria-label="Browse for private key"
                    type="button"
                    onClick={() => void browseFor('privateKeyPath')}
                    className="rounded-lg border border-border-subtle px-2.5 text-txt-secondary hover:bg-app-surface-hover hover:text-txt-primary transition-colors"
                    title="Browse for private key"
                  >
                    <FolderOpen className="h-4 w-4" />
                  </button>
                </div>
              </label>
              <div className="flex flex-col gap-1">
                <label className="flex flex-col gap-1 text-txt-secondary">
                  Passphrase (optional)
                  <input
                    type="password"
                    value={config.passphrase ?? ''}
                    onChange={(e) => update('passphrase', e.target.value)}
                    disabled={!canEditSecret}
                    aria-describedby={plaintextWarning ? passphraseWarningId : undefined}
                    placeholder={!canEditSecret ? '•••• (admin only)' : undefined}
                    className="rounded-lg border border-border-subtle bg-app-input px-2.5 py-1.5 text-sm text-txt-primary outline-none focus:border-sky-500 disabled:cursor-not-allowed disabled:opacity-60"
                  />
                </label>
                {plaintextWarning && (
                  <p id={passphraseWarningId} className="text-xs text-amber-300">
                    {plaintextWarning}
                  </p>
                )}
              </div>
            </>
          )}

          {config.authType === 'agent' && (
            <div className="flex flex-col gap-2">
              <label className="flex items-center gap-2 text-txt-secondary text-sm cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={config.useSshCa ?? false}
                  onChange={(e) => update('useSshCa', e.target.checked)}
                  className="rounded border-border-subtle bg-app-input text-sky-500 focus:ring-sky-500/20"
                />
                <span>Use active SSH Certificate Authority session</span>
              </label>
              {!config.useSshCa && (
                <label className="flex flex-col gap-1 text-txt-secondary">
                  Agent Socket (optional, empty = SSH_AUTH_SOCK)
                  <div className="flex gap-1.5">
                    <input
                      autoComplete="off"
                      spellCheck={false}
                      value={config.agentPath ?? ''}
                      onChange={(e) => update('agentPath', e.target.value)}
                      className="flex-1 rounded-lg border border-border-subtle bg-app-input px-2.5 py-1.5 text-sm text-txt-primary outline-none focus:border-sky-500 placeholder-txt-muted font-mono"
                      placeholder="/tmp/ssh-agent.sock"
                    />
                    <button
                      aria-label="Browse for agent socket"
                      type="button"
                      onClick={() => void browseFor('agentPath')}
                      className="rounded-lg border border-border-subtle px-2.5 text-txt-secondary hover:bg-app-surface-hover hover:text-txt-primary transition-colors"
                      title="Browse for agent socket"
                    >
                      <FolderOpen className="h-4 w-4" />
                    </button>
                  </div>
                </label>
              )}
            </div>
          )}

          {config.authType === 'smartcard' && (
            <div className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-app-surface-subtle p-3">
              <label className="flex flex-col gap-1 text-txt-secondary">
                PKCS#11 Library (.so / .dll)
                <div className="flex gap-1.5">
                  <input
                    autoComplete="off"
                    spellCheck={false}
                    value={config.pkcs11LibPath ?? ''}
                    onChange={(e) => update('pkcs11LibPath', e.target.value)}
                    className="flex-1 rounded-lg border border-border-subtle bg-app-input px-2.5 py-1.5 text-xs text-txt-primary outline-none focus:border-sky-500 font-mono"
                    placeholder={pkcs11PlaceholderPath(pickDefaultPkcs11Lib(smartcardLibs))}
                  />
                  <button
                    aria-label="Browse for PKCS#11 library"
                    type="button"
                    onClick={() => void browseFor('pkcs11LibPath')}
                    className="rounded-lg border border-border-subtle px-2.5 text-txt-secondary hover:bg-app-surface-hover hover:text-txt-primary transition-colors"
                    title="Browse for PKCS#11 library"
                  >
                    <FolderOpen className="h-4 w-4" />
                  </button>
                </div>
              </label>

              {detecting ? (
                <div className="flex items-center gap-2 py-1 text-txt-muted">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Scanning for PKCS#11 libraries…
                </div>
              ) : smartcardLibs.length > 0 ? (
                <div className="flex flex-col gap-1">
                  <span className="text-xs text-txt-muted">Detected modules on system:</span>
                  <div className="flex flex-wrap gap-1.5">
                    {smartcardLibs.map((lib) => {
                      const selected = config.pkcs11LibPath === lib.path;
                      return (
                        <button
                          key={lib.path}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => update('pkcs11LibPath', lib.path)}
                          className={
                            'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-left text-xs transition-colors ' +
                            (selected
                              ? 'border-sky-500 bg-sky-500/15 text-sky-300 font-medium'
                              : 'border-border-subtle bg-app-surface text-txt-secondary hover:bg-app-surface-hover')
                          }
                        >
                          {selected && <Check className="h-3 w-3 shrink-0" aria-hidden="true" />}
                          <span className="font-semibold">{lib.name}</span>
                          <span className="ml-1 text-2xs text-txt-muted font-mono">{lib.path}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <span className="text-xs text-txt-muted">
                  No PKCS#11 libraries were detected automatically. Enter the path or browse for it.
                </span>
              )}

              <p className="text-xs text-txt-muted pt-1">
                PIN caching behavior is set globally under Settings &gt; Security &amp; Smartcard.
              </p>
            </div>
          )}

          {config.authType === 'fido2' && (
            <Fido2AuthSection
              fido2Resident={config.fido2Resident}
              privateKeyPath={config.privateKeyPath}
              update={update}
              onBrowseKeyFile={() => void browseFor('privateKeyPath')}
            />
          )}

        </>
      )}

      <SshSsmFields ssm={config.ssm} host={config.host} onChange={(ssm, extra) => setConfig((prev) => withSsm(prev, ssm, extra))} />

      {/* Outgoing Proxy Settings (not combinable with SSM) */}
      {!config.ssm?.enabled && (
        <div className="rounded-lg border border-border-subtle bg-app-surface-subtle p-2.5">
          <label className="flex items-center gap-2 text-txt-secondary font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(config.proxy)}
              onChange={(e) => {
                if (e.target.checked) {
                  update('proxy', { type: 'socks5', host: '127.0.0.1', port: 1080 });
                } else {
                  update('proxy', undefined);
                }
              }}
              className="rounded border-border-subtle bg-app-input text-sky-600 focus:ring-sky-500"
            />
            <span>Enable Outgoing Proxy (HTTP / SOCKS)</span>
          </label>

          {config.proxy && (
            <div className="mt-2.5 grid grid-cols-2 gap-2.5 pt-2 border-t border-divider">
              <label className="flex flex-col gap-1 text-txt-secondary">
                Proxy Type
                <select
                  value={config.proxy.type}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      proxy: { ...prev.proxy!, type: e.target.value as any },
                    }))
                  }
                  className="rounded-lg border border-border-subtle bg-app-input px-2 py-1 text-xs text-txt-primary outline-none focus:border-sky-500"
                >
                  <option value="socks5">SOCKS5</option>
                  <option value="socks4">SOCKS4</option>
                  <option value="http">HTTP</option>
                </select>
              </label>

              <div className="grid grid-cols-[1fr_70px] gap-2">
                <label className="flex flex-col gap-1 text-txt-secondary">
                  Proxy Host
                  <input
                    autoComplete="off"
                    spellCheck={false}
                    value={config.proxy.host}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        proxy: { ...prev.proxy!, host: e.target.value },
                      }))
                    }
                    className="rounded-lg border border-border-subtle bg-app-input px-2 py-1 text-xs text-txt-primary outline-none focus:border-sky-500"
                    placeholder="127.0.0.1"
                  />
                </label>
                <label className="flex flex-col gap-1 text-txt-secondary">
                  Port
                  <input
                    type="number"
                    value={config.proxy.port}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        proxy: { ...prev.proxy!, port: Number(e.target.value) || 1080 },
                      }))
                    }
                    className="rounded-lg border border-border-subtle bg-app-input px-2 py-1 text-xs text-txt-primary outline-none focus:border-sky-500 text-center"
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1 text-txt-secondary">
                Proxy Username (optional)
                <input
                  autoComplete="off"
                  spellCheck={false}
                  value={config.proxy.username ?? ''}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      proxy: { ...prev.proxy!, username: e.target.value },
                    }))
                  }
                  className="rounded-lg border border-border-subtle bg-app-input px-2 py-1 text-xs text-txt-primary outline-none focus:border-sky-500"
                />
              </label>

              <div className="flex flex-col gap-1">
                <label className="flex flex-col gap-1 text-txt-secondary">
                  Proxy Password (optional)
                  <input
                    type="password"
                    value={config.proxy.password ?? ''}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        proxy: { ...prev.proxy!, password: e.target.value },
                      }))
                    }
                    disabled={!canEditSecret}
                    aria-describedby={plaintextWarning ? proxyPasswordWarningId : undefined}
                    placeholder={!canEditSecret ? '•••• (admin only)' : undefined}
                    className="rounded-lg border border-border-subtle bg-app-input px-2 py-1 text-xs text-txt-primary outline-none focus:border-sky-500 disabled:cursor-not-allowed disabled:opacity-60"
                  />
                </label>
                {plaintextWarning && (
                  <p id={proxyPasswordWarningId} className="text-xs text-amber-300">
                    {plaintextWarning}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Dotfiles Pool (opt-in, hidden unless enabled in Settings) */}
      {dotfilesPoolEnabled && !ssmShell && (
        <div className="rounded-lg border border-border-subtle bg-app-surface-subtle p-2.5 space-y-2.5">
          <label className="flex flex-col gap-1 text-txt-secondary">
            Dotfiles Pool (optional)
            <select
              value={config.poolId ?? ''}
              onChange={(e) => {
                const poolId = e.target.value || undefined;
                update('poolId', poolId);
                if (!poolId) update('dotfilesSyncPolicy', undefined);
                else if (!config.dotfilesSyncPolicy) update('dotfilesSyncPolicy', 'ask');
              }}
              className="rounded-lg border border-border-subtle bg-app-input px-2.5 py-1.5 text-sm text-txt-primary outline-none focus:border-sky-500"
            >
              <option value="">Not assigned — no sync</option>
              {dotfilePools.map((pool) => (
                <option key={pool.id} value={pool.id}>
                  {pool.name} ({pool.files.length} file{pool.files.length === 1 ? '' : 's'})
                </option>
              ))}
            </select>
          </label>

          {config.poolId && (
            <label className="flex flex-col gap-1 text-txt-secondary">
              Sync Policy
              <select
                value={config.dotfilesSyncPolicy ?? 'ask'}
                onChange={(e) => update('dotfilesSyncPolicy', e.target.value as 'ask' | 'always')}
                className="rounded-lg border border-border-subtle bg-app-input px-2.5 py-1.5 text-sm text-txt-primary outline-none focus:border-sky-500"
              >
                <option value="ask">Ask before updating (shows a diff banner on connect)</option>
                <option value="always">Always update silently on connect</option>
              </select>
            </label>
          )}
        </div>
      )}

      {/* Advanced SSH Options */}
      {!ssmShell && <AdvancedSshOptions config={config} update={update} />}

      {!ssmShell && (
        <AccessSetupPanel
          config={config}
          resetKey={accessResetKey}
          onStateChange={setAccessState}
          openInstallSignal={openInstallSignal}
        />
      )}

      </div>

      <div className="shrink-0 flex items-center justify-between gap-2 border-t border-divider bg-app-card px-4 py-3">
        <div className="min-w-0 text-xs text-txt-muted">
          {sshMissingHint ? (
            <span className="block truncate">{sshMissingHint}</span>
          ) : accessState === 'verified' ? (
            <span className="text-emerald-300">Login verified</span>
          ) : accessState === 'installed' ? (
            <span className="text-emerald-300">Key installed</span>
          ) : null}
        </div>

        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-border-subtle px-3.5 py-1.5 text-xs font-medium text-txt-secondary hover:bg-app-surface-hover hover:text-txt-primary transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!isValid}
            title={sshMissingHint ?? undefined}
            className="rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-40 shadow-sm transition-colors"
          >
            Save Profile
          </button>
        </div>
      </div>
      {saveReminderOpen && (
        <div
          ref={reminderDialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="save-reminder-title"
          data-testid="save-reminder-dialog"
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/65 p-4"
        >
          <div className="w-full max-w-sm space-y-3 rounded-xl border border-border-subtle bg-app-card p-5 shadow-2xl">
            <h2 id="save-reminder-title" className="text-sm font-semibold text-txt-primary">
              Not verified on the host yet
            </h2>
            <p className="text-xs text-txt-secondary">
              This profile uses key-based login, and nothing has confirmed that the host accepts it. You can install your
              key now, or save the profile and do it later from the profile list.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setSaveReminderOpen(false);
                  onSave(trimProfileFields(config));
                }}
                className="rounded-lg border border-border-subtle px-3 py-1.5 text-xs text-txt-secondary hover:bg-app-surface-hover hover:text-txt-primary"
              >
                Save anyway
              </button>
              <button
                type="button"
                onClick={() => {
                  setSaveReminderOpen(false);
                  setOpenInstallSignal((n) => n + 1);
                }}
                className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-500"
              >
                Set up access
              </button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
};

export default SSHProfileForm;
