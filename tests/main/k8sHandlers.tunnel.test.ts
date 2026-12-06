import { describe, it, expect, vi } from 'vitest';

vi.mock('electron', () => ({ shell: { openExternal: vi.fn() } }));

import { registerK8sHandlers } from '../../src/main/ipc/k8sHandlers';
import { IPC_CHANNELS } from '../../src/shared/types/ipc';
import type { SSHConnectionConfig, SSHTunnelConfig } from '../../src/shared/types/ssh';

type Handler = (event: unknown, ...args: unknown[]) => Promise<any>;

const tunnel: SSHTunnelConfig = { id: 't1', type: 'local', localPort: 8080, remoteHost: 'db', remotePort: 5432 } as SSHTunnelConfig;

function setup() {
  const handlers = new Map<string, Handler>();
  let tunnelCount = 0;
  const startTunnel = vi.fn(async (config: SSHConnectionConfig) => ({ id: `tun-${++tunnelCount}`, connectionId: config.id }));
  const bridge = {
    registerHandler: (channel: string, handler: Handler) => handlers.set(channel, handler),
    broadcast: vi.fn(),
    k8sDiscoveryService: { reload: vi.fn() },
    // Stand-ins that mark what each step did, so the order and the result are visible in the config.
    restoreSavedSecrets: vi.fn(async (c: SSHConnectionConfig) =>
      c.authType === 'password' && !c.password ? { ...c, password: 'saved-pw' } : c // pragma: allowlist secret
    ),
    resolveProxyJumpConfig: vi.fn(async (c: SSHConnectionConfig) => ({ ...c, proxyJump: 'resolved-jump' })),
    teamVaultService: {
      resolveProfileForConnect: vi.fn(async () => ({
        id: 'shared-profile',
        name: 'Shared',
        host: 'shared.example.com',
        username: 'deploy',
        authType: 'password',
        password: 'team-pw', // pragma: allowlist secret
      })),
    },
    smartcard: {
      prepareSmartcardConfig: vi.fn(async (c: SSHConnectionConfig) => c),
      prepareFido2Config: vi.fn(async (c: SSHConnectionConfig) => c),
      prepareSshCaConfig: vi.fn(async (c: SSHConnectionConfig) => c),
      cleanupSmartcardSessionAgent: vi.fn(async () => undefined),
    },
    sshTunnelManager: { startTunnel, stopTunnel: vi.fn(async () => true) },
    promptForPinDirect: vi.fn(),
  };
  registerK8sHandlers(bridge as never, { openShiftWebLogin: {} as never });
  return {
    handler: handlers.get(IPC_CHANNELS.SSH_TUNNEL_START)!,
    stop: handlers.get(IPC_CHANNELS.SSH_TUNNEL_STOP)!,
    bridge,
    startTunnel,
  };
}

describe('SSH_TUNNEL_START handler', () => {
  it('restores the saved password that never left main before starting the tunnel', async () => {
    const { handler, startTunnel } = setup();
    const config = { id: 'p1', name: 'Prod', host: 'h', username: 'u', authType: 'password' } as SSHConnectionConfig;

    await handler({}, config, tunnel);

    const started = startTunnel.mock.calls[0][0];
    expect(started.password).toBe('saved-pw'); // pragma: allowlist secret
    expect(started.proxyJump).toBe('resolved-jump'); // the existing steps still run on the restored config
  });

  it('resolves a Team Vault profile reference server-side and keeps the connection id', async () => {
    const { handler, bridge, startTunnel } = setup();
    const config = {
      id: 'conn-1',
      name: 'Shared',
      host: 'ignored',
      username: 'ignored',
      authType: 'password',
      teamVaultProfileRef: { vaultId: 'v1', profileId: 'shared-profile' },
    } as SSHConnectionConfig;

    await handler({}, config, tunnel);

    expect(bridge.teamVaultService.resolveProfileForConnect).toHaveBeenCalledWith('v1', 'ssh', 'shared-profile');
    const started = startTunnel.mock.calls[0][0];
    expect(started).toMatchObject({ id: 'conn-1', host: 'shared.example.com', password: 'team-pw' }); // pragma: allowlist secret
  });

  describe('the smartcard / security-key agent a tunnel loads', () => {
    const card = { id: 'p1', name: 'Prod', host: 'h', username: 'u', authType: 'smartcard', pkcs11LibPath: '/lib/p11.so' } as SSHConnectionConfig;

    it('is removed when the tunnel is stopped, under the id it was loaded with', async () => {
      const { handler, stop, bridge } = setup();
      const active = await handler({}, card, tunnel);
      const loadedUnder = vi.mocked(bridge.smartcard.prepareSmartcardConfig).mock.calls[0][0].id;
      expect(bridge.smartcard.cleanupSmartcardSessionAgent).not.toHaveBeenCalled();

      await stop({}, active.id);

      expect(bridge.smartcard.cleanupSmartcardSessionAgent).toHaveBeenCalledWith(loadedUnder);
    });

    it('has been removed when SSH_TUNNEL_STOP resolves, so an edit that restarts the tunnel does not race it', async () => {
      const { handler, stop, bridge } = setup();
      const active = await handler({}, card, tunnel);
      let released = false;
      vi.mocked(bridge.smartcard.cleanupSmartcardSessionAgent).mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        released = true;
      });

      await stop({}, active.id);

      expect(released).toBe(true);
    });

    it('has been removed before a failed start reports its error', async () => {
      const { handler, bridge, startTunnel } = setup();
      let released = false;
      vi.mocked(bridge.smartcard.cleanupSmartcardSessionAgent).mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        released = true;
      });
      startTunnel.mockRejectedValueOnce(new Error('bind failed'));

      await expect(handler({}, card, tunnel)).rejects.toThrow('bind failed');

      expect(released).toBe(true);
    });

    it('is removed when a later preparation step fails after the agent was loaded', async () => {
      const { handler, bridge } = setup();
      vi.mocked(bridge.smartcard.prepareSshCaConfig).mockRejectedValueOnce(new Error('CA session missing'));
      await expect(handler({}, card, tunnel)).rejects.toThrow('CA session missing');
      const loadedUnder = vi.mocked(bridge.smartcard.prepareSmartcardConfig).mock.calls[0][0].id;
      expect(bridge.smartcard.cleanupSmartcardSessionAgent).toHaveBeenCalledWith(loadedUnder);
    });

    it('loads a security key under the same id as a card', async () => {
      const { handler, bridge } = setup();
      await handler({}, { ...card, authType: 'fido2', fido2Resident: true } as SSHConnectionConfig, tunnel);
      const cardId = vi.mocked(bridge.smartcard.prepareSmartcardConfig).mock.calls[0][0].id;
      expect(vi.mocked(bridge.smartcard.prepareFido2Config).mock.calls[0][0].id).toBe(cardId);
    });

    it('is not shared with another tunnel or terminal of the same profile', async () => {
      const { handler, stop, bridge } = setup();
      const first = await handler({}, card, tunnel);
      await handler({}, card, tunnel);
      const [one, two] = vi.mocked(bridge.smartcard.prepareSmartcardConfig).mock.calls.map(([c]) => c.id);
      expect(one).not.toBe(two);
      expect(one).not.toBe(card.id);

      await stop({}, first.id);

      expect(bridge.smartcard.cleanupSmartcardSessionAgent).toHaveBeenCalledTimes(1);
      expect(bridge.smartcard.cleanupSmartcardSessionAgent).toHaveBeenCalledWith(one);
    });

    it('is removed when the tunnel fails to start', async () => {
      const { handler, bridge, startTunnel } = setup();
      startTunnel.mockRejectedValueOnce(new Error('bind failed'));
      await expect(handler({}, card, tunnel)).rejects.toThrow('bind failed');
      const loadedUnder = vi.mocked(bridge.smartcard.prepareSmartcardConfig).mock.calls[0][0].id;
      expect(bridge.smartcard.cleanupSmartcardSessionAgent).toHaveBeenCalledWith(loadedUnder);
    });

    it('does not change the connection id the tunnel is listed under', async () => {
      const { handler, startTunnel } = setup();
      await handler({}, card, tunnel);
      expect(startTunnel.mock.calls[0][0].id).toBe('p1');
    });
  });
});
