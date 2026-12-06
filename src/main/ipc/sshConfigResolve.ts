import type { SSHConnectionConfig } from '../../shared/types/ssh';
import type { IpcBridge } from '../IpcBridge';

/** What `resolveSshConfigForConnect` needs from the bridge. */
export type SshConfigResolveHost = Pick<IpcBridge, 'restoreSavedSecrets' | 'teamVaultService'>;

/**
 * Turns the connection config the renderer sent into the one main actually connects with: a Team Vault
 * shared profile is looked up by its reference, and a saved password or key passphrase is restored.
 * The renderer's own copy may have had both stripped (a Team Vault member never receives the real
 * secrets, and the secrets of saved profiles never leave main), so a connection has to be resolved here
 * rather than trusting `config.password`. Used by the terminal, tunnel and Git handlers. The key-installation handlers test an edit form's
 * draft and use `resolveSshDraft` below; the file manager (`storageHandlers`) has its own Team Vault lookup.
 */
export async function resolveSshConfigForConnect(
  bridge: SshConfigResolveHost,
  config: SSHConnectionConfig
): Promise<SSHConnectionConfig> {
  let resolved = config;
  if (resolved.teamVaultProfileRef) {
    const shared = await bridge.teamVaultService.resolveProfileForConnect(
      resolved.teamVaultProfileRef.vaultId,
      'ssh',
      resolved.teamVaultProfileRef.profileId
    );
    resolved = { ...(shared as SSHConnectionConfig), id: resolved.id };
  }
  return bridge.restoreSavedSecrets(resolved);
}

/** The fields that decide where a login goes. A vault secret is only handed to a draft that still has the same ones. */
function loginTarget(config: SSHConnectionConfig): string {
  const { password: _proxyPassword, hasPassword: _proxyHasPassword, ...proxy } = config.proxy ?? ({} as NonNullable<SSHConnectionConfig['proxy']>);
  return JSON.stringify([
    config.host,
    config.port ?? 22,
    config.username,
    config.authType,
    config.privateKeyPath ?? null,
    config.proxyJump ?? null,
    config.proxyJumpProfileId ?? null,
    config.proxy ? proxy : null,
    config.ssm ?? null,
  ]);
}

/**
 * The config to try for an edit form's draft (probe, test login, install key). Unlike `resolveSshConfigForConnect`, the
 * draft's own fields always win: it may hold edits that are not saved yet. A Team Vault member's copy has no real
 * secret, so the missing ones are filled in from the vault, but only while the draft still points at the same host,
 * user, login method and proxy as the saved profile; an edited target never receives the vault's secret. A vault that
 * cannot be read leaves the draft as it is.
 */
export async function resolveSshDraft(bridge: SshConfigResolveHost, draft: SSHConnectionConfig): Promise<SSHConnectionConfig> {
  let config = draft;
  const ref = draft.teamVaultProfileRef;
  if (ref) {
    const shared = (await bridge.teamVaultService
      .resolveProfileForConnect(ref.vaultId, 'ssh', ref.profileId)
      .catch(() => null)) as SSHConnectionConfig | null;
    if (shared && loginTarget(shared) === loginTarget(draft)) {
      config = {
        ...draft,
        password: draft.password || shared.password,
        passphrase: draft.passphrase || shared.passphrase,
        ...(draft.proxy ? { proxy: { ...draft.proxy, password: draft.proxy.password || shared.proxy?.password } } : {}),
      };
    }
  }
  return bridge.restoreSavedSecrets(config);
}
