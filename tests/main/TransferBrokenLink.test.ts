import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerTransferHandlers, type TransferHost } from '../../src/main/ipc/transferHandlers';
import { TransferQueue } from '../../src/main/transfer/TransferQueue';
import { LocalStorageProvider } from '../../src/main/storage/LocalStorageProvider';
import { IPC_CHANNELS, type TransferConflictResolution } from '../../src/shared/types/ipc';

// Copying onto a symbolic link that leads nowhere. Opening such a name for writing creates the file wherever the link
// points, outside the folder the user copied into, so the copy is refused (as `cp` does). Real files, the real queue
// and the real IPC handler; only the window that answers the conflict question is stood in for.

let tmp: string;
let sourceDir: string;
let targetDir: string;
let outsideDir: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sshs3-broken-link-'));
  [sourceDir, targetDir, outsideDir] = ['source', 'target', 'outside'].map((name) => path.join(tmp, name));
  for (const dir of [sourceDir, targetDir, outsideDir]) fs.mkdirSync(dir);
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

const inSource = (...parts: string[]) => path.join(sourceDir, ...parts);
const inTarget = (...parts: string[]) => path.join(targetDir, ...parts);
const read = (file: string) => fs.readFileSync(file, 'utf8');

/** A link at `linkPath` to a file that does not exist, outside the target folder. */
function brokenLink(linkPath: string): string {
  const pointsTo = path.join(outsideDir, 'created.txt');
  fs.symlinkSync(pointsTo, linkPath);
  return pointsTo;
}

/** Asks for a copy of a source entry into the target folder, as the file manager does, and waits for the job. */
async function copy(name: string, answer: TransferConflictResolution) {
  const providers = new Map([
    ['source', new LocalStorageProvider('source')],
    ['target', new LocalStorageProvider('target')],
  ]);
  const queue = new TransferQueue();
  const handlers = new Map<string, (...args: any[]) => Promise<any>>();
  const promptTransferConflict = vi.fn().mockResolvedValue({ resolution: answer, applyToAll: false });
  registerTransferHandlers({
    registerHandler: (channel: string, handler: (...args: any[]) => Promise<any>) => handlers.set(channel, handler),
    storageRegistry: { get: (id: string) => providers.get(id) },
    settingsStore: { getSettings: async () => ({}) },
    transferQueue: queue,
    promptTransferConflict,
  } as unknown as TransferHost);

  const added = await handlers.get(IPC_CHANNELS.TRANSFER_ADD)!({}, {
    sourceProviderId: 'source',
    sourcePath: inSource(name),
    targetProviderId: 'target',
    targetPath: targetDir,
  });
  const job = added.jobId ? await queue.waitForJob(added.jobId) : undefined;
  return { added, job, promptTransferConflict };
}

// Creating a symlink needs extra rights on Windows.
describe.skipIf(process.platform === 'win32')('copying a file onto a broken symlink', () => {
  beforeEach(() => {
    fs.writeFileSync(inSource('report.txt'), 'from the source');
  });

  it('asks what to do, as for any name that is taken', async () => {
    brokenLink(inTarget('report.txt'));

    const { added, promptTransferConflict } = await copy('report.txt', 'skip');

    expect(promptTransferConflict).toHaveBeenCalledWith(expect.objectContaining({ targetPath: inTarget('report.txt') }));
    expect(added).toMatchObject({ jobId: null, skipped: true });
  });

  it('refuses to overwrite it: nothing is written through the link, and the link stays', async () => {
    const pointsTo = brokenLink(inTarget('report.txt'));

    const { job } = await copy('report.txt', 'overwrite');

    expect(fs.existsSync(pointsTo)).toBe(false);
    expect(fs.readlinkSync(inTarget('report.txt'))).toBe(pointsTo);
    expect(job?.progress.status).toBe('failed');
    expect(job?.error).toContain('symbolic link');
  });

  it('does not offer the name of a broken link as the new name', async () => {
    fs.writeFileSync(inTarget('report.txt'), 'already here');
    const pointsTo = brokenLink(inTarget('report (1).txt'));

    const { added } = await copy('report.txt', 'rename');

    expect(added.targetPath).toBe(inTarget('report (2).txt'));
    expect(read(inTarget('report (2).txt'))).toBe('from the source');
    expect(fs.existsSync(pointsTo)).toBe(false);
  });

  it('fails only that file in a folder copy', async () => {
    fs.mkdirSync(inSource('folder'));
    fs.writeFileSync(inSource('folder', 'linked.txt'), 'linked');
    fs.writeFileSync(inSource('folder', 'plain.txt'), 'plain');
    fs.mkdirSync(inTarget('folder'));
    const pointsTo = brokenLink(inTarget('folder', 'linked.txt'));

    const { job } = await copy('folder', 'overwrite');

    expect(fs.existsSync(pointsTo)).toBe(false);
    expect(read(inTarget('folder', 'plain.txt'))).toBe('plain');
    expect(job?.progress.status).toBe('failed');
    expect(job?.error).toContain('1 of 2 file(s) failed to transfer: linked.txt');
  });

  it('still writes through a link that leads to a file, when the user chooses to overwrite it', async () => {
    const existing = path.join(outsideDir, 'existing.txt');
    fs.writeFileSync(existing, 'old');
    fs.symlinkSync(existing, inTarget('report.txt'));

    const { job } = await copy('report.txt', 'overwrite');

    expect(job?.progress.status).toBe('completed');
    expect(read(existing)).toBe('from the source');
  });
});
