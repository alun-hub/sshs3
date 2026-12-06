import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  isSamePathOnProvider,
  isSameFileOnProvider,
  isSubPathOnProvider,
  isTargetInsideSourceDirOnProvider,
} from '../../src/main/transfer/transferPaths';

describe('isSamePathOnProvider', () => {
  it('detects the same posix path despite trailing slash, dot segments and doubled slashes', () => {
    expect(isSamePathOnProvider('sftp', '/data/a.txt', '/data/a.txt')).toBe(true);
    expect(isSamePathOnProvider('sftp', '/data/a.txt', '/data//./a.txt')).toBe(true);
    expect(isSamePathOnProvider('sftp', '/data/dir', '/data/dir/')).toBe(true);
    expect(isSamePathOnProvider('s3', 'bucket/key.txt', 'bucket/key.txt')).toBe(true);
  });

  it('treats different names, parents and case on posix providers as different', () => {
    expect(isSamePathOnProvider('sftp', '/data/a.txt', '/data/b.txt')).toBe(false);
    expect(isSamePathOnProvider('sftp', '/data/a.txt', '/other/a.txt')).toBe(false);
    expect(isSamePathOnProvider('s3', 'bucket/Key.txt', 'bucket/key.txt')).toBe(false);
  });

  it('resolves local paths', () => {
    expect(isSamePathOnProvider('local', '/tmp/x/../a.txt', '/tmp/a.txt')).toBe(true);
    expect(isSamePathOnProvider('local', '/tmp/a.txt', '/tmp/b.txt')).toBe(false);
  });
});

// Code review of the unpushed commits: a string comparison cannot see a hard link, a symlink or (on macOS) a differently-cased name.
describe('isSameFileOnProvider', () => {
  async function withTemp(fn: (dir: string) => Promise<void>): Promise<void> {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'samefile-'));
    try {
      await fn(dir);
    } finally {
      await fsp.rm(dir, { recursive: true, force: true });
    }
  }

  it('recognises a hard link to the source as the same file', async () => {
    await withTemp(async (dir) => {
      await fsp.writeFile(path.join(dir, 'a.txt'), 'x');
      await fsp.link(path.join(dir, 'a.txt'), path.join(dir, 'b.txt'));
      expect(isSamePathOnProvider('local', path.join(dir, 'a.txt'), path.join(dir, 'b.txt'))).toBe(false); // the string check misses it
      expect(await isSameFileOnProvider('local', path.join(dir, 'a.txt'), path.join(dir, 'b.txt'))).toBe(true);
    });
  });

  it.skipIf(process.platform === 'win32')('recognises a symlink to the source as the same file', async () => {
    await withTemp(async (dir) => {
      await fsp.writeFile(path.join(dir, 'a.txt'), 'x');
      await fsp.symlink(path.join(dir, 'a.txt'), path.join(dir, 'link.txt'));
      expect(await isSameFileOnProvider('local', path.join(dir, 'a.txt'), path.join(dir, 'link.txt'))).toBe(true);
    });
  });

  it('treats different files, and a target that does not exist yet, as different', async () => {
    await withTemp(async (dir) => {
      await fsp.writeFile(path.join(dir, 'a.txt'), 'x');
      await fsp.writeFile(path.join(dir, 'b.txt'), 'x');
      expect(await isSameFileOnProvider('local', path.join(dir, 'a.txt'), path.join(dir, 'b.txt'))).toBe(false);
      expect(await isSameFileOnProvider('local', path.join(dir, 'a.txt'), path.join(dir, 'new.txt'))).toBe(false);
    });
  });

  // Code review: a provider with a base path resolves relative paths against it, not against the process's cwd.
  it('uses the resolver to find the real files', async () => {
    await withTemp(async (dir) => {
      await fsp.writeFile(path.join(dir, 'a.txt'), 'x');
      await fsp.link(path.join(dir, 'a.txt'), path.join(dir, 'b.txt'));
      const resolve = (p: string): string => path.join(dir, p);
      expect(await isSameFileOnProvider('local', 'a.txt', 'b.txt')).toBe(false); // relative to cwd: nothing there
      expect(await isSameFileOnProvider('local', 'a.txt', 'b.txt', resolve)).toBe(true);
    });
  });

  it('keeps the string rules for remote providers', async () => {
    expect(await isSameFileOnProvider('sftp', '/data/a.txt', '/data//a.txt')).toBe(true);
    expect(await isSameFileOnProvider('s3', 'bucket/Key.txt', 'bucket/key.txt')).toBe(false);
  });
});

describe('isSubPathOnProvider', () => {
  it('detects strict descendants on posix providers (sftp/k8s)', () => {
    expect(isSubPathOnProvider('sftp', '/data/dir', '/data/dir/sub')).toBe(true);
    expect(isSubPathOnProvider('sftp', '/data/dir/', '/data//dir/./sub/dir')).toBe(true);
    expect(isSubPathOnProvider('sftp', '/data/dir', '/data/dir/..hidden')).toBe(true);
    expect(isSubPathOnProvider('sftp', '/', '/data')).toBe(true);
    expect(isSubPathOnProvider('sftp', '', 'sub/dir')).toBe(true);
    expect(isSubPathOnProvider('sftp', '', '..hidden')).toBe(true);
    expect(isSubPathOnProvider('k8s', '/app', '/app/sub/app')).toBe(true);
  });

  it('rejects equal paths, prefix collisions, parents and mixed absolute/relative on posix providers', () => {
    expect(isSubPathOnProvider('sftp', '/data/dir', '/data/dir')).toBe(false);
    expect(isSubPathOnProvider('sftp', '/data/dir', '/data/dir/')).toBe(false);
    expect(isSubPathOnProvider('sftp', '/data/dir', '/data/dir2')).toBe(false);
    expect(isSubPathOnProvider('sftp', '/data/dir', '/data/dir (1)')).toBe(false);
    expect(isSubPathOnProvider('sftp', '/data/dir', '/data/dir/..')).toBe(false);
    expect(isSubPathOnProvider('sftp', '/', '/')).toBe(false);
    expect(isSubPathOnProvider('sftp', '', '/data')).toBe(false);
    expect(isSubPathOnProvider('sftp', '/', 'data')).toBe(false);
    expect(isSubPathOnProvider('sftp', '', '..')).toBe(false);
    expect(isSubPathOnProvider('sftp', '', '../other')).toBe(false);
  });

  it('normalises leading slashes on S3 and avoids bucket/prefix collisions', () => {
    expect(isSubPathOnProvider('s3', 'bucket/dir', 'bucket/dir/sub')).toBe(true);
    expect(isSubPathOnProvider('s3', '/bucket/dir', 'bucket/dir/sub/dir')).toBe(true);
    expect(isSubPathOnProvider('s3', 'bucket', '/bucket/sub')).toBe(true);
    expect(isSubPathOnProvider('s3', '', 'bucket/sub')).toBe(true);
    expect(isSubPathOnProvider('s3', '/', 'bucket/sub')).toBe(true);
    expect(isSubPathOnProvider('s3', 'bucket/dir', 'bucket/dir')).toBe(false);
    expect(isSubPathOnProvider('s3', 'bucket/dir', '/bucket/dir')).toBe(false);
    expect(isSubPathOnProvider('s3', 'bucket/dir', 'bucket/dir2/sub')).toBe(false);
    expect(isSubPathOnProvider('s3', 'bucket', 'bucket2/sub')).toBe(false);
  });

  it('detects strict descendants on local paths without tripping on ..name or prefix collisions', () => {
    expect(isSubPathOnProvider('local', '/tmp/dir', '/tmp/dir/sub/dir')).toBe(true);
    expect(isSubPathOnProvider('local', '/tmp/dir', '/tmp/dir/..foo')).toBe(true);
    expect(isSubPathOnProvider('local', '/tmp/dir', '/tmp/dir')).toBe(false);
    expect(isSubPathOnProvider('local', '/tmp/dir', '/tmp/dir2')).toBe(false);
    expect(isSubPathOnProvider('local', '/tmp/dir', '/tmp/dir (1)')).toBe(false);
    expect(isSubPathOnProvider('local', '/tmp/dir', '/tmp/dir/..')).toBe(false);
  });
});

describe('isTargetInsideSourceDirOnProvider', () => {
  async function withTemp(fn: (dir: string) => Promise<void>): Promise<void> {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'subdir-'));
    try {
      await fn(dir);
    } finally {
      await fsp.rm(dir, { recursive: true, force: true });
    }
  }

  it.skipIf(process.platform === 'win32')(
    'detects a non-existent target below a symlink pointing to the source folder',
    async () => {
      await withTemp(async (dir) => {
        const src = path.join(dir, 'src');
        const link = path.join(dir, 'link');
        await fsp.mkdir(src);
        await fsp.symlink(src, link, 'dir');

        const target = path.join(link, 'new-sub', 'src');
        expect(isSubPathOnProvider('local', src, target)).toBe(false);
        expect(await isTargetInsideSourceDirOnProvider('local', src, target)).toBe(true);
        // The symlink itself is the same folder, not a strict descendant (handled by isSameFileOnProvider).
        expect(await isTargetInsideSourceDirOnProvider('local', src, link)).toBe(false);
      });
    }
  );

  it('does not treat the filesystem root as strictly inside itself', async () => {
    const root = path.parse(process.cwd()).root;
    expect(await isTargetInsideSourceDirOnProvider('local', root, root)).toBe(false);
  });

  it('resolves relative paths against the provider resolver', async () => {
    await withTemp(async (dir) => {
      const src = path.join(dir, 'src');
      await fsp.mkdir(path.join(src, 'sub'), { recursive: true });
      const resolve = (p: string): string => path.resolve(dir, p);

      expect(await isTargetInsideSourceDirOnProvider('local', 'src', path.join('src', 'sub', 'src'), resolve)).toBe(true);
      expect(await isTargetInsideSourceDirOnProvider('local', 'src', 'src (1)', resolve)).toBe(false);
      expect(await isTargetInsideSourceDirOnProvider('local', 'src', 'src', resolve)).toBe(false);
    });
  });

  it('keeps remote providers on the string check', async () => {
    expect(await isTargetInsideSourceDirOnProvider('sftp', '/data/dir', '/data/dir/sub/dir')).toBe(true);
    expect(await isTargetInsideSourceDirOnProvider('sftp', '/data/dir', '/data/dir2/dir')).toBe(false);
  });
});
