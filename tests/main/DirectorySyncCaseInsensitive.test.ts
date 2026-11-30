import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { apply, computeDiff } from '../../src/main/dirsync/DirectorySyncService';
import { LocalStorageProvider } from '../../src/main/storage/LocalStorageProvider';

// Directory sync against a disk that ignores case, as macOS (APFS, by default) and Windows (NTFS) do: "README.md" and
// "Readme.md" are there one file. The sync and the copy are the real ones; only the name lookup of the disk is imitated,
// so the same thing is tested on Linux.

const fold = (name: string): string => name.normalize('NFC').toLowerCase();

/** A local provider that finds a name under `root` in any case and in either Unicode normalization form. */
class CaseInsensitiveProvider extends LocalStorageProvider {
  constructor(private readonly root: string) {
    super('insensitive');
  }

  override resolvePath(remotePath: string): string {
    const resolved = super.resolvePath(remotePath);
    if (!resolved.startsWith(this.root + path.sep)) return resolved;
    let current = this.root;
    for (const part of path.relative(this.root, resolved).split(path.sep)) {
      const names = fs.existsSync(current) && fs.statSync(current).isDirectory() ? fs.readdirSync(current) : [];
      const existing = names.includes(part) ? part : names.find((n) => fold(n) === fold(part));
      current = path.join(current, existing ?? part);
    }
    return current;
  }
}

let tmp: string;
let sourceDir: string;
let targetDir: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sshs3-dirsync-case-'));
  sourceDir = path.join(tmp, 'source');
  targetDir = path.join(tmp, 'target');
  fs.mkdirSync(sourceDir);
  fs.mkdirSync(targetDir);
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

function write(root: string, relativePath: string, content: string): void {
  const full = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

/** Every file below `root` with its content, as the disk spells the names. */
function filesIn(root: string, prefix = ''): Record<string, string> {
  const found: Record<string, string> = {};
  for (const entry of fs.readdirSync(path.join(root, prefix), { withFileTypes: true })) {
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) Object.assign(found, filesIn(root, relativePath));
    else found[relativePath] = fs.readFileSync(path.join(root, relativePath), 'utf8');
  }
  return found;
}

/** Compares and then mirrors, with "delete extraneous" on and everything included. */
async function mirror(target: LocalStorageProvider = new CaseInsensitiveProvider(targetDir)) {
  const source = new LocalStorageProvider('source');
  const diff = await computeDiff(source, sourceDir, target, targetDir);
  const result = await apply(diff.entries, source, target, targetDir, { deleteExtraneous: true });
  return { diff, result };
}

describe('directory sync onto a case-insensitive target', () => {
  it('keeps a file whose name differs only in case from the source', async () => {
    write(sourceDir, 'README.md', 'new content from the source');
    write(targetDir, 'Readme.md', 'old');

    const { result } = await mirror();

    expect(filesIn(targetDir)).toEqual({ 'Readme.md': 'new content from the source' });
    expect(result).toMatchObject({ copied: 1, deleted: 0, failed: 0 });
  });

  it('keeps the files of a folder whose name differs only in case, and still deletes what is extraneous in it', async () => {
    write(sourceDir, 'Docs/a.txt', 'new content from the source');
    write(targetDir, 'docs/a.txt', 'old');
    write(targetDir, 'docs/extraneous.txt', 'only here');

    const { result } = await mirror();

    expect(filesIn(targetDir)).toEqual({ 'docs/a.txt': 'new content from the source' });
    expect(result).toMatchObject({ copied: 1, deleted: 1, failed: 0 });
  });

  it('keeps a file whose name differs only in Unicode normalization (as macOS treats it)', async () => {
    write(sourceDir, 'räkning.txt'.normalize('NFC'), 'new content from the source');
    write(targetDir, 'räkning.txt'.normalize('NFD'), 'old');

    const { result } = await mirror();

    expect(Object.values(filesIn(targetDir))).toEqual(['new content from the source']);
    expect(result).toMatchObject({ deleted: 0, failed: 0 });
  });

  it('shows such a pair as one changed file in the preview, with nothing to delete', async () => {
    write(sourceDir, 'README.md', 'new content from the source');
    write(targetDir, 'Readme.md', 'old');

    const { diff } = await mirror();

    expect(diff.entries.map((e) => [e.status, e.relativePath])).toEqual([['changed', 'README.md']]);
    expect(diff.entries[0].targetEntry?.path).toBe(path.join(targetDir, 'Readme.md'));
    expect(diff.counts).toMatchObject({ new: 0, changed: 1, onlyTarget: 0 });
  });

  it('treats a source file against a target folder in another case as a conflict, and deletes nothing in it', async () => {
    write(sourceDir, 'notes', 'a file here');
    write(targetDir, 'Notes/keep.txt', 'keep');

    const { diff, result } = await mirror();

    expect(diff.entries.map((e) => [e.status, e.relativePath])).toEqual([['conflict', 'notes']]);
    expect(filesIn(targetDir)).toEqual({ 'Notes/keep.txt': 'keep' });
    expect(result).toMatchObject({ copied: 0, deleted: 0, failed: 0 });
  });

  it('stops the comparison when it cannot tell whether two spellings are one file', async () => {
    write(sourceDir, 'README.md', 'new content from the source');
    write(targetDir, 'Readme.md', 'old');
    const target = new CaseInsensitiveProvider(targetDir);
    target.lstat = async () => {
      throw Object.assign(new Error('Permission denied'), { code: 'EACCES' });
    };

    await expect(computeDiff(new LocalStorageProvider('source'), sourceDir, target, targetDir)).rejects.toThrow('Permission denied');
  });

  it.skipIf(process.platform === 'win32')('keeps a target folder that the source has as a symlink in another case', async () => {
    fs.symlinkSync(tmp, path.join(sourceDir, 'Link'));
    write(targetDir, 'link/keep.txt', 'keep');

    const { result } = await mirror();

    expect(filesIn(targetDir)).toEqual({ 'link/keep.txt': 'keep' });
    expect(result.deleted).toBe(0);
  });

  it.skipIf(process.platform === 'win32')('does not write through a target symlink that the source names in another case', async () => {
    const outside = path.join(tmp, 'outside');
    fs.mkdirSync(outside);
    fs.symlinkSync(outside, path.join(targetDir, 'link'));
    write(sourceDir, 'Link/a.txt', 'from the source');

    await mirror();

    expect(fs.readdirSync(outside)).toEqual([]);
  });

  it.skipIf(process.platform === 'win32')('does not write through a broken target symlink that the source names in another case', async () => {
    const outsideFile = path.join(tmp, 'new-file.txt');
    fs.symlinkSync(outsideFile, path.join(targetDir, 'link'));
    write(sourceDir, 'Link', 'from the source');

    const { diff } = await mirror();

    expect(fs.existsSync(outsideFile)).toBe(false);
    expect(fs.readlinkSync(path.join(targetDir, 'link'))).toBe(outsideFile);
    expect(diff.entries).toEqual([]);
  });

  it.skipIf(process.platform === 'win32')('compares and leaves alone a looping target symlink that the source names in another case', async () => {
    fs.symlinkSync('link', path.join(targetDir, 'link'));
    write(sourceDir, 'Link', 'from the source');

    const { diff, result } = await mirror();

    expect(diff.entries).toEqual([]);
    expect(diff.skippedSymlinks.target).toEqual(['link']);
    expect(result).toMatchObject({ copied: 0, deleted: 0, failed: 0 });
    expect(fs.readlinkSync(path.join(targetDir, 'link'))).toBe('link');
  });
});

describe('directory sync onto this machine’s own disk', () => {
  // Real file system behaviour, so on the Windows CI runner this runs against a really case-insensitive disk.
  it('ends with exactly one copy of the source file when the names differ only in case', async () => {
    write(sourceDir, 'README.md', 'new content from the source');
    write(targetDir, 'Readme.md', 'old');

    await mirror(new LocalStorageProvider('target'));

    expect(Object.values(filesIn(targetDir))).toEqual(['new content from the source']);
  });
});
