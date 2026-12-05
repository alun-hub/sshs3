// A file-manager pane connects lazily, so a wrong password only shows up on the first listing. The provider is kept
// under the profile's id, and a second connect with the corrected password must replace it instead of reusing the
// connection that still holds the wrong one.
import { describe, it, expect, vi } from 'vitest';

vi.mock('electron', () => {
  const mockObj = { app: { getPath: vi.fn().mockReturnValue('/tmp/user-data') } };
  return { ...mockObj, default: mockObj };
});

import { registerStorageHandlers, type StorageHost } from '../../src/main/ipc/storageHandlers';
import { StorageRegistry } from '../../src/main/storage/StorageRegistry';
import { SFTPStorageProvider } from '../../src/main/storage/SFTPStorageProvider';
import { IPC_CHANNELS, type StorageConnectConfig } from '../../src/shared/types/ipc';
import { toSftpConfig } from '../../src/shared/toSftpConfig';
import { terminalStorageConnectConfig } from '../../src/renderer/src/lib/terminalStorage';
import type { SSHConnectionConfig } from '../../src/shared/types/ssh';

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;

const profile: SSHConnectionConfig = { id: 'p1', name: 'Prod', host: 'prod.example.com', username: 'alun', authType: 'password' };

function fileManager() {
  const handlers = new Map<string, Handler>();
  const registry = new StorageRegistry();
  const cleanupSmartcardSessionAgent = vi.fn().mockResolvedValue(undefined);
  const prepared = vi.fn();
  registerStorageHandlers({
    registerHandler: (channel: string, h: Handler) => handlers.set(channel, h),
    storageRegistry: registry,
    smartcard: {
      awaitStartupUnlock: async () => undefined,
      cleanupSmartcardSessionAgent,
      prepareFido2SftpConfig: async <T,>(c: T) => c,
      prepareSftpSmartcardConfig: async <T,>(c: T) => {
        prepared();
        return c;
      },
      prepareSftpSshCaConfig: async <T,>(c: T) => c,
    },
    sshPtyManager: { getSession: () => undefined },
    resolveProxyJumpConfig: async <T,>(c: T) => c,
    policy: { policy: {} },
  } as unknown as StorageHost);
  const connect = (password: string) =>
    handlers.get(IPC_CHANNELS.STORAGE_CONNECT)!({}, {
      id: `sftp-${profile.id}`,
      name: profile.name,
      type: 'sftp',
      sftpConfig: toSftpConfig(profile, { password }),
    } satisfies StorageConnectConfig);
  const connectRaw = (config: StorageConnectConfig) => handlers.get(IPC_CHANNELS.STORAGE_CONNECT)!({}, config);
  const provider = () => registry.get(`sftp-${profile.id}`) as SFTPStorageProvider;
  return { connect, connectRaw, registry, provider, cleanupSmartcardSessionAgent, prepared };
}

describe('STORAGE_CONNECT with a changed connection config', () => {
  it('replaces the provider that holds a wrong password when the corrected one is sent', async () => {
    const { connect, provider, cleanupSmartcardSessionAgent } = fileManager();
    await connect('wrong');
    await connect('right');
    expect(provider().getConnectionConfig().password).toBe('right');
    // The old connection's per-session smartcard agent goes with it, as on an explicit disconnect.
    expect(cleanupSmartcardSessionAgent).toHaveBeenCalledWith('sftp-p1');
  });

  it('keeps the same provider when the same config is sent again (a second pane on the same server)', async () => {
    const { connect, provider } = fileManager();
    await connect('secret');
    const first = provider();
    await connect('secret');
    expect(provider()).toBe(first);
  });

  it('does not tear down a pane that has a password when a terminal asks for the same host without one', async () => {
    // The terminal (path hover, drop upload) connects the same `sftp-<id>` from the whole profile, which carries no
    // secret and has other fields than the pane's mapped config; neither may count as a change.
    const { connect, connectRaw, provider } = fileManager();
    await connect('secret');
    const first = provider();
    await connectRaw(terminalStorageConnectConfig({ config: profile, sessionId: 'term-1' })!);
    expect(provider()).toBe(first);
    expect(provider().getConnectionConfig().password).toBe('secret');
  });

  it('keeps a Kubernetes provider when the pane and the terminal describe the same pod differently', async () => {
    const { connectRaw, registry } = fileManager();
    const target = { contextName: 'ctx', namespace: 'ns', podName: 'web', containerName: 'app' };
    const fromTerminal = terminalStorageConnectConfig({ k8sTarget: target })!;
    await connectRaw(fromTerminal);
    const first = registry.get(fromTerminal.id);
    await connectRaw({
      ...fromTerminal,
      name: 'web (app)',
      k8sConfig: { ...fromTerminal.k8sConfig!, name: 'web (app)', initialPath: '/srv' },
    });
    expect(registry.get(fromTerminal.id)).toBe(first);
  });

  it('has removed the old smartcard session agent before the new connection is prepared', async () => {
    const { connect, cleanupSmartcardSessionAgent, prepared } = fileManager();
    let released = false;
    cleanupSmartcardSessionAgent.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      released = true;
    });
    await connect('wrong');
    let releasedWhenPrepared: boolean | undefined;
    prepared.mockImplementation(() => {
      releasedWhenPrepared = released;
    });
    await connect('right');
    expect(releasedWhenPrepared).toBe(true);
  });
});
