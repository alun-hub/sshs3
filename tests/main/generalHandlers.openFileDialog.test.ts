import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const showOpenDialog = vi.fn();
vi.mock('electron', () => ({
  app: { getVersion: () => '1.0.0', getPath: () => '/tmp' },
  dialog: { showOpenDialog: (...args: unknown[]) => showOpenDialog(...args) },
  shell: {},
}));

import { IPC_CHANNELS } from '../../src/shared/types/ipc';
import { registerGeneralHandlers, type GeneralHost } from '../../src/main/ipc/generalHandlers';

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;

describe('DIALOG_OPEN_FILE (#212)', () => {
  const handlers = new Map<string, Handler>();
  let dir: string;
  let keyFile: string;

  beforeEach(async () => {
    handlers.clear();
    showOpenDialog.mockReset().mockResolvedValue({ canceled: false, filePaths: ['/picked'] });
    registerGeneralHandlers({
      registerHandler: (channel: string, h: Handler) => handlers.set(channel, h),
    } as unknown as GeneralHost);
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sshs3-dialog-'));
    keyFile = path.join(dir, 'id_ed25519_sk');
    await fs.writeFile(keyFile, 'x');
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  const open = (options?: unknown) => handlers.get(IPC_CHANNELS.DIALOG_OPEN_FILE)!({}, options);
  const lastOptions = () => showOpenDialog.mock.calls.at(-1)![0] as { defaultPath?: string; properties: string[] };

  it('starts at an existing key file and returns the chosen file', async () => {
    expect(await open({ defaultPath: keyFile })).toBe('/picked');
    expect(lastOptions().defaultPath).toBe(keyFile);
    expect(lastOptions().properties).toEqual(['openFile']);
  });

  it('uses the fallback folder when neither the key nor its folder exists', async () => {
    await open({ defaultPath: path.join(dir, 'gone', 'key'), fallbackPath: dir, showHiddenFiles: true });
    expect(lastOptions().defaultPath).toBe(dir);
    expect(lastOptions().properties).toEqual(['openFile', 'showHiddenFiles']);
  });

  it('lets the system choose when no path is given or none exists', async () => {
    await open({ title: 'Choose File' });
    expect(lastOptions().defaultPath).toBeUndefined();
    await open({ defaultPath: path.join(dir, 'a', 'b'), fallbackPath: path.join(dir, 'c', 'd'), showHiddenFiles: 'yes' });
    expect(lastOptions().defaultPath).toBeUndefined();
    expect(lastOptions().properties).toEqual(['openFile']);
  });

  it('returns null when the dialog is cancelled', async () => {
    showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });
    expect(await open()).toBeNull();
  });
});

describe('DIALOG_OPEN_FOLDER (#213)', () => {
  const handlers = new Map<string, Handler>();
  let dir: string;

  beforeEach(async () => {
    handlers.clear();
    showOpenDialog.mockReset().mockResolvedValue({ canceled: false, filePaths: ['/picked-dir'] });
    registerGeneralHandlers({
      registerHandler: (channel: string, h: Handler) => handlers.set(channel, h),
    } as unknown as GeneralHost);
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sshs3-folder-dialog-'));
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  const openFolder = (options?: unknown) => handlers.get(IPC_CHANNELS.DIALOG_OPEN_FOLDER)!({}, options);
  const lastOptions = () => showOpenDialog.mock.calls.at(-1)![0] as { defaultPath?: string; properties: string[] };

  it('starts at an existing defaultPath and returns the chosen folder', async () => {
    expect(await openFolder({ title: 'Choose Default Local Folder', defaultPath: dir })).toBe('/picked-dir');
    expect(lastOptions().defaultPath).toBe(dir);
    expect(lastOptions().properties).toEqual(['openDirectory', 'createDirectory']);
  });

  it('falls back to the parent folder when the configured leaf no longer exists', async () => {
    await openFolder({ defaultPath: path.join(dir, 'removed-sub') });
    expect(lastOptions().defaultPath).toBe(dir);
  });

  it('ignores missing or network paths and returns null on cancel', async () => {
    await openFolder({ defaultPath: '\\\\server\\share\\folder' });
    expect(lastOptions().defaultPath).toBeUndefined();

    showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });
    expect(await openFolder({ defaultPath: dir })).toBeNull();
  });
});
