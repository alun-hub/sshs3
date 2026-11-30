import { describe, it, expect, vi } from 'vitest';
import { Readable } from 'node:stream';
import { assertNotBrokenSymlink, pathExists } from '../../src/main/transfer/targetProbe';
import { transferFile } from '../../src/main/transfer/TransferPipeline';
import type { FileEntry, IStorageProvider } from '../../src/shared/types/storage';

const entry = (extra: Partial<FileEntry> = {}): FileEntry => ({ name: 'a', path: '/dst/a', size: 1, isDirectory: false, ...extra });
const notFound = () => Object.assign(new Error('No such file'), { name: 'SftpError', statusCode: 2 });

/** An SFTP-like provider whose `lstat` and `stat` answer as given. */
function provider(answers: { lstat?: () => Promise<FileEntry>; stat: () => Promise<FileEntry> }) {
  return {
    type: 'sftp',
    stat: vi.fn(answers.stat),
    ...(answers.lstat ? { lstat: vi.fn(answers.lstat) } : {}),
    createWriteStream: vi.fn(),
  } as unknown as IStorageProvider;
}

const link = async () => entry({ isSymlink: true });
const missing = async (): Promise<FileEntry> => {
  throw notFound();
};

describe('pathExists', () => {
  it('counts a name as taken when it is a link that leads nowhere', async () => {
    expect(await pathExists(provider({ lstat: link, stat: missing }), '/dst/a')).toBe(true);
  });

  it('asks with stat where the provider has no lstat', async () => {
    expect(await pathExists(provider({ stat: async () => entry() }), '/dst/a')).toBe(true);
    expect(await pathExists(provider({ stat: missing }), '/dst/a')).toBe(false);
  });
});

describe('assertNotBrokenSymlink', () => {
  it('refuses a link whose target cannot be reached, and says which name it is', async () => {
    await expect(assertNotBrokenSymlink(provider({ lstat: link, stat: missing }), '/dst/a')).rejects.toThrow(
      '"a" is a symbolic link whose target cannot be reached. Rename or delete the link first.'
    );
  });

  it.each([
    ['a link that leads to a file', { lstat: link, stat: async () => entry() }],
    ['an ordinary file', { lstat: async () => entry(), stat: async () => entry() }],
    ['a free name', { lstat: missing, stat: missing }],
    ['a provider without links', { stat: missing }],
  ])('accepts %s', async (_what, answers) => {
    await expect(assertNotBrokenSymlink(provider(answers), '/dst/a')).resolves.toBeUndefined();
  });
});

describe('transferFile to an SFTP server', () => {
  it('never opens a broken link for writing', async () => {
    const source = { type: 'local', createReadStream: vi.fn(async () => Readable.from('x')) } as unknown as IStorageProvider;
    const target = provider({ lstat: link, stat: missing });

    await expect(transferFile({ sourceProvider: source, sourcePath: '/src/a', targetProvider: target, targetPath: '/dst/a' })).rejects.toThrow(
      'symbolic link'
    );
    expect(target.createWriteStream).not.toHaveBeenCalled();
    expect(source.createReadStream).not.toHaveBeenCalled();
  });
});
