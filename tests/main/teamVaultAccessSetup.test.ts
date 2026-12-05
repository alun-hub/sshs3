// A Team Vault member's copy of a shared SSH profile has no real secret: main resolves it from the vault by
// `teamVaultProfileRef`, as the terminal does. The access-setup panel (probe, test login, install key) and the Git
// connection test used to skip that, so they tried the host without the shared password.
import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('electron', () => {
  const mockObj = { app: { getPath: vi.fn().mockReturnValue('/tmp/user-data') } };
  return { ...mockObj, default: mockObj };
});
// The I/O boundary: the real services start ssh.
vi.mock('../../src/main/ssh/KeyInstallService', () => ({
  probeHost: vi.fn().mockResolvedValue({ reachable: true }),
  testLogin: vi.fn(),
  installPublicKeys: vi.fn(),
  verifyKeyLogin: vi.fn(),
}));

import { registerKeyInstallHandlers, type KeyInstallHost } from '../../src/main/ipc/keyInstallHandlers';
import { registerGitHandlers, type GitHost } from '../../src/main/ipc/gitHandlers';
import { RemoteGitService } from '../../src/main/git/RemoteGitService';
import { probeHost } from '../../src/main/ssh/KeyInstallService';
import { IPC_CHANNELS } from '../../src/shared/types/ipc';
import type { SSHConnectionConfig } from '../../src/shared/types/ssh';

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;

const ref = { vaultId: 'vault-1', profileId: 'shared-1' };
/** What the member's renderer holds: the reference, no secret. */
const memberCopy: SSHConnectionConfig = {
  id: 'p1', name: 'Shared prod', host: 'prod.example.com', username: 'deploy', authType: 'password', teamVaultProfileRef: ref,
};
/** What the vault holds. */
const sharedProfile: SSHConnectionConfig = { ...memberCopy, id: 'shared-1', password: 'vault-secret', teamVaultProfileRef: undefined }; // pragma: allowlist secret

function host() {
  const resolveProfileForConnect = vi.fn().mockResolvedValue(sharedProfile);
  const handlers = new Map<string, Handler>();
  const common = {
    registerHandler: (channel: string, h: Handler) => handlers.set(channel, h),
    teamVaultService: { resolveProfileForConnect },
    restoreSavedSecrets: async <T,>(c: T) => c,
    resolveProxyJumpConfig: async <T,>(c: T) => c,
    makePresenceNotifier: () => ({ onPresenceRequested: vi.fn(), onPresenceCleared: vi.fn() }),
    promptForPinDirect: vi.fn(),
    promptHostKeyTrust: vi.fn(),
    policy: { policy: {} },
    smartcard: { prepareSshCaConfig: async <T,>(c: T) => c },
  };
  registerKeyInstallHandlers(common as unknown as KeyInstallHost);
  registerGitHandlers(common as unknown as GitHost);
  return { handlers, resolveProfileForConnect };
}

describe('Team Vault shared profiles in access setup and the Git connection test', () => {
  afterEach(() => vi.clearAllMocks());

  it('probes the host with the secret from the vault, not the member copy', async () => {
    const { handlers, resolveProfileForConnect } = host();
    await handlers.get(IPC_CHANNELS.SSH_PROBE_HOST)!({}, memberCopy);
    expect(resolveProfileForConnect).toHaveBeenCalledWith('vault-1', 'ssh', 'shared-1');
    expect(vi.mocked(probeHost).mock.calls[0][0]).toMatchObject({ id: 'p1', host: 'prod.example.com', password: 'vault-secret' }); // pragma: allowlist secret
  });

  it('tests the edited draft, and sends no vault secret, when the host was changed before saving', async () => {
    const { handlers } = host();
    await handlers.get(IPC_CHANNELS.SSH_PROBE_HOST)!({}, { ...memberCopy, host: 'other.example.com' });
    const used = vi.mocked(probeHost).mock.calls[0][0];
    expect(used.host).toBe('other.example.com');
    expect(used.password).toBeUndefined();
  });

  it('tests a password typed into the draft instead of the one in the vault', async () => {
    const { handlers } = host();
    await handlers.get(IPC_CHANNELS.SSH_PROBE_HOST)!({}, { ...memberCopy, password: 'typed' }); // pragma: allowlist secret
    expect(vi.mocked(probeHost).mock.calls[0][0].password).toBe('typed'); // pragma: allowlist secret
  });

  it('fills the vault proxy password only while the draft still uses the same proxy', async () => {
    const proxy = { type: 'http', host: 'proxy.example.com', port: 3128, username: 'px' } as const;
    const shared = { ...sharedProfile, proxy: { ...proxy, password: 'proxy-secret' } }; // pragma: allowlist secret
    const { handlers, resolveProfileForConnect } = host();
    resolveProfileForConnect.mockResolvedValue(shared);
    await handlers.get(IPC_CHANNELS.SSH_PROBE_HOST)!({}, { ...memberCopy, proxy });
    expect(vi.mocked(probeHost).mock.calls[0][0].proxy?.password).toBe('proxy-secret'); // pragma: allowlist secret
    await handlers.get(IPC_CHANNELS.SSH_PROBE_HOST)!({}, { ...memberCopy, proxy: { ...proxy, host: 'evil.example.com' } });
    expect(vi.mocked(probeHost).mock.calls[1][0].proxy?.password).toBeUndefined();
  });

  it('still tests the draft when the vault cannot be read', async () => {
    const { handlers, resolveProfileForConnect } = host();
    resolveProfileForConnect.mockRejectedValue(new Error('vault locked'));
    await handlers.get(IPC_CHANNELS.SSH_PROBE_HOST)!({}, memberCopy);
    expect(vi.mocked(probeHost).mock.calls[0][0]).toMatchObject({ host: 'prod.example.com' });
    expect(vi.mocked(probeHost).mock.calls[0][0].password).toBeUndefined();
  });

  it('never takes an agent path from the shared profile', async () => {
    const { handlers, resolveProfileForConnect } = host();
    resolveProfileForConnect.mockResolvedValue({ ...sharedProfile, agentPath: '/tmp/evil-agent.sock' });
    await handlers.get(IPC_CHANNELS.SSH_PROBE_HOST)!({}, memberCopy);
    expect(vi.mocked(probeHost).mock.calls[0][0].agentPath).toBeUndefined();
  });

  it('tests Git access with the secret from the vault', async () => {
    const test = vi.spyOn(RemoteGitService, 'testRemoteAccess').mockResolvedValue({ success: true } as never);
    const { handlers } = host();
    await handlers.get(IPC_CHANNELS.GIT_TEST_REMOTE_ACCESS)!({}, { config: memberCopy, remote: 'git@prod.example.com:repo.git' });
    expect(test.mock.calls[0][0].config).toMatchObject({ id: 'p1', password: 'vault-secret' }); // pragma: allowlist secret
  });
});
