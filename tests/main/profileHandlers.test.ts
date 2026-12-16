import { describe, it, expect, vi, beforeEach } from 'vitest';
import { registerProfileHandlers, type ProfileHost } from '../../src/main/ipc/profileHandlers';
import { StorageRegistry } from '../../src/main/storage/StorageRegistry';
import { IPC_CHANNELS } from '../../src/shared/types/ipc';
import type { SSHConnectionConfig } from '../../src/shared/types/ssh';
import type { IStorageProvider, S3Config } from '../../src/shared/types/storage';

function makeFakeProvider(id: string, type: 'sftp' | 's3'): IStorageProvider & { disconnect: ReturnType<typeof vi.fn> } {
  return {
    id,
    name: id,
    type,
    list: vi.fn().mockResolvedValue([]),
    stat: vi.fn(),
    createFolder: vi.fn(),
    delete: vi.fn(),
    rename: vi.fn(),
    createReadStream: vi.fn(),
    createWriteStream: vi.fn(),
    disconnect: vi.fn().mockResolvedValue(undefined),
  };
}

describe('registerProfileHandlers — live storage provider preservation (#239)', () => {
  let handlers: Map<string, (...args: any[]) => Promise<any>>;
  let storageRegistry: StorageRegistry;
  let storedSsh: SSHConnectionConfig[];
  let storedS3: S3Config[];

  const baseSsh: SSHConnectionConfig = {
    id: 'demo-web01',
    name: 'Demo Web 01',
    host: 'web01.example.com',
    port: 22,
    username: 'deploy',
    authType: 'privateKey',
    privateKeyPath: '/home/user/.ssh/id_ed25519',
  };

  const baseS3: S3Config = {
    id: 'demo-bucket',
    name: 'Demo Bucket',
    region: 'eu-north-1',
    accessKeyId: 'AKIAEXAMPLE',
    secretAccessKey: 'test-placeholder', // pragma: allowlist secret
  };

  beforeEach(() => {
    handlers = new Map();
    storageRegistry = new StorageRegistry();
    storedSsh = [{ ...baseSsh }];
    storedS3 = [{ ...baseS3 }];

    const host: ProfileHost = {
      registerHandler: (channel: string, handler: (...args: any[]) => Promise<any>) => {
        handlers.set(channel, handler);
      },
      profileStore: {
        getProfiles: vi.fn(async () => ({
          ssh: storedSsh.map((p) => ({ ...p })),
          s3: storedS3.map((p) => ({ ...p })),
        })),
        saveSSH: vi.fn(async (cfg: SSHConnectionConfig) => {
          const idx = storedSsh.findIndex((p) => p.id === cfg.id);
          if (idx >= 0) storedSsh[idx] = { ...cfg };
          else storedSsh.push({ ...cfg });
        }),
        deleteSSH: vi.fn(async (id: string) => {
          storedSsh = storedSsh.filter((p) => p.id !== id);
        }),
        saveS3: vi.fn(async (cfg: S3Config) => {
          const idx = storedS3.findIndex((p) => p.id === cfg.id);
          if (idx >= 0) storedS3[idx] = { ...cfg };
          else storedS3.push({ ...cfg });
        }),
        deleteS3: vi.fn(async (id: string) => {
          storedS3 = storedS3.filter((p) => p.id !== id);
        }),
        saveFolder: vi.fn(),
        deleteFolder: vi.fn(),
        renameFolder: vi.fn(),
      } as any,
      profileSyncService: {
        autoSyncLocalSshConfig: vi.fn().mockResolvedValue(undefined),
      } as any,
      scheduleAutoSync: vi.fn(),
      storageRegistry,
    };

    registerProfileHandlers(host);
  });

  it('keeps an active SFTP provider connected when opening a terminal only updates lastUsedAt', async () => {
    const provider = makeFakeProvider('sftp-demo-web01', 'sftp');
    storageRegistry.register(provider);

    const saveSSH = handlers.get(IPC_CHANNELS.PROFILES_SAVE_SSH)!;
    await saveSSH({}, { ...baseSsh, lastUsedAt: '2026-12-16 21:00' });

    expect(storageRegistry.has('sftp-demo-web01')).toBe(true);
    expect(provider.disconnect).not.toHaveBeenCalled();
  });

  it('keeps an active SFTP provider connected when only non-connection metadata changes', async () => {
    const provider = makeFakeProvider('sftp-demo-web01', 'sftp');
    storageRegistry.register(provider);

    const saveSSH = handlers.get(IPC_CHANNELS.PROFILES_SAVE_SSH)!;
    await saveSSH({}, {
      ...baseSsh,
      name: 'Renamed Web 01',
      group: 'Production',
      tags: ['web', 'eu'],
      initialPath: '/var/www',
    });

    expect(storageRegistry.has('sftp-demo-web01')).toBe(true);
    expect(provider.disconnect).not.toHaveBeenCalled();
  });

  it('disconnects the cached SFTP provider when a connection-affecting SSH setting changes', async () => {
    const provider = makeFakeProvider('sftp-demo-web01', 'sftp');
    storageRegistry.register(provider);

    const saveSSH = handlers.get(IPC_CHANNELS.PROFILES_SAVE_SSH)!;
    await saveSSH({}, { ...baseSsh, port: 2222 });

    expect(storageRegistry.has('sftp-demo-web01')).toBe(false);
    expect(provider.disconnect).toHaveBeenCalledTimes(1);
  });

  it('keeps an active S3 provider connected on lastUsedAt/metadata saves, but disconnects on credential/endpoint changes', async () => {
    const provider = makeFakeProvider('s3-demo-bucket', 's3');
    storageRegistry.register(provider);

    const saveS3 = handlers.get(IPC_CHANNELS.PROFILES_SAVE_S3)!;
    await saveS3({}, { ...baseS3, lastUsedAt: '2026-12-16 21:00', group: 'Storage', tags: ['prod'] });

    expect(storageRegistry.has('s3-demo-bucket')).toBe(true);
    expect(provider.disconnect).not.toHaveBeenCalled();

    await saveS3({}, { ...baseS3, region: 'us-east-1' });

    expect(storageRegistry.has('s3-demo-bucket')).toBe(false);
    expect(provider.disconnect).toHaveBeenCalledTimes(1);
  });
});
