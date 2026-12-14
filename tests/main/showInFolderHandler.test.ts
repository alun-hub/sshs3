import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { showItemInFolder } = vi.hoisted(() => ({ showItemInFolder: vi.fn() }));

vi.mock('electron', () => ({
  app: { getVersion: () => '1.0.0', getPath: () => '/tmp' },
  dialog: {},
  shell: { showItemInFolder },
}));

import { IPC_CHANNELS } from '../../src/shared/types/ipc';
import { registerStorageHandlers, type StorageHost } from '../../src/main/ipc/storageHandlers';
import { LocalStorageProvider } from '../../src/main/storage/LocalStorageProvider';

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;

describe('STORAGE_SHOW_IN_FOLDER IPC handler', () => {
  const handlers = new Map<string, Handler>();
  const providers = new Map<string, unknown>();
  let tmpDir: string;

  beforeEach(async () => {
    handlers.clear();
    providers.clear();
    showItemInFolder.mockReset();
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sshs3-show-in-folder-'));
    registerStorageHandlers({
      registerHandler: (channel: string, h: Handler) => handlers.set(channel, h),
      storageRegistry: { get: (id: string) => providers.get(id) },
    } as unknown as StorageHost);
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  const invoke = (...args: unknown[]) => handlers.get(IPC_CHANNELS.STORAGE_SHOW_IN_FOLDER)!({}, ...args);

  it('reveals an existing local file and folder via electron.shell.showItemInFolder', async () => {
    const filePath = path.join(tmpDir, 'notes.txt');
    const dirPath = path.join(tmpDir, 'sub');
    await fs.writeFile(filePath, 'hello');
    await fs.mkdir(dirPath);

    providers.set('local', new LocalStorageProvider({ basePath: tmpDir }));

    await invoke('local', 'notes.txt');
    expect(showItemInFolder).toHaveBeenCalledWith(filePath);

    await invoke('local', dirPath);
    expect(showItemInFolder).toHaveBeenCalledWith(dirPath);
    expect(showItemInFolder).toHaveBeenCalledTimes(2);
  });

  it.skipIf(process.platform === 'win32')(
    'reveals a broken local symlink (uses lstat rather than stat)',
    async () => {
      const linkPath = path.join(tmpDir, 'dangling-link');
      await fs.symlink(path.join(tmpDir, 'does-not-exist'), linkPath);

      providers.set('local', new LocalStorageProvider({ basePath: tmpDir }));

      await invoke('local', linkPath);
      expect(showItemInFolder).toHaveBeenCalledWith(linkPath);
    }
  );

  it('rejects a missing path without calling showItemInFolder', async () => {
    providers.set('local', new LocalStorageProvider({ basePath: tmpDir }));

    await expect(invoke('local', path.join(tmpDir, 'missing.txt'))).rejects.toThrow();
    expect(showItemInFolder).not.toHaveBeenCalled();
  });

  it('rejects a path escaping a sandboxed LocalStorageProvider basePath', async () => {
    providers.set('local', new LocalStorageProvider({ basePath: tmpDir }));

    await expect(invoke('local', path.join(tmpDir, '..', 'escape.txt'))).rejects.toThrow(
      'outside the allowed base directory'
    );
    expect(showItemInFolder).not.toHaveBeenCalled();
  });

  it('rejects non-local providers, unknown providers, and invalid arguments', async () => {
    providers.set('sftp-1', { id: 'sftp-1', type: 'sftp', resolvePath: (p: string) => p });
    providers.set('s3-1', { id: 's3-1', type: 's3' });

    await expect(invoke('sftp-1', '/etc/hosts')).rejects.toThrow('does not support showing items');
    await expect(invoke('s3-1', '/bucket/file')).rejects.toThrow('does not support showing items');
    await expect(invoke('unknown', '/tmp')).rejects.toThrow('Storage provider not found');
    await expect(invoke('', '/tmp')).rejects.toThrow('Invalid argument: providerId');
    await expect(invoke('local', 123)).rejects.toThrow('Invalid argument: remotePath');
    expect(showItemInFolder).not.toHaveBeenCalled();
  });
});
