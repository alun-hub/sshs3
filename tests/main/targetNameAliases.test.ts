import { describe, it, expect, vi } from 'vitest';
import { alignTargetPaths } from '../../src/main/dirsync/targetNameAliases';

/** A target that finds exactly the given source spellings. */
const finds = (...names: string[]) => vi.fn(async (relativePath: string) => names.includes(relativePath));
const comparedAs = async (source: string[], target: string[], targetFinds: ReturnType<typeof finds>) =>
  Object.fromEntries(await alignTargetPaths(source, target, targetFinds));

describe('alignTargetPaths', () => {
  it('compares a target entry under the source spelling when the target finds it by that name', async () => {
    expect(await comparedAs(['README.md'], ['Readme.md'], finds('README.md'))).toEqual({ 'Readme.md': 'README.md' });
  });

  it('keeps both names apart on a case-sensitive target', async () => {
    expect(await comparedAs(['README.md'], ['Readme.md'], finds())).toEqual({ 'Readme.md': 'Readme.md' });
  });

  it('takes what lies below an aliased folder along, whether the source has it or not', async () => {
    const result = await comparedAs(
      ['Docs', 'Docs/Sub', 'Docs/Sub/A.txt'],
      ['docs', 'docs/sub', 'docs/sub/a.txt', 'docs/extra.txt'],
      finds('Docs', 'Docs/Sub', 'Docs/Sub/A.txt')
    );

    expect(result).toEqual({
      docs: 'Docs',
      'docs/sub': 'Docs/Sub',
      'docs/sub/a.txt': 'Docs/Sub/A.txt',
      'docs/extra.txt': 'Docs/extra.txt',
    });
  });

  it('works whatever order the target lists parents and children in', async () => {
    const result = await comparedAs(['Docs', 'Docs/a.txt'], ['docs/a.txt', 'docs'], finds('Docs'));

    expect(result).toEqual({ docs: 'Docs', 'docs/a.txt': 'Docs/a.txt' });
  });

  it('asks the target nothing when names match exactly or do not resemble each other', async () => {
    const targetFinds = finds();

    await alignTargetPaths(['a.txt', 'b.txt'], ['a.txt', 'c.txt'], targetFinds);

    expect(targetFinds).not.toHaveBeenCalled();
  });

  it('never aliases to a name the target lists itself', async () => {
    const targetFinds = finds('README.md');

    const result = await comparedAs(['README.md'], ['Readme.md', 'README.md'], targetFinds);

    expect(result).toEqual({ 'Readme.md': 'Readme.md', 'README.md': 'README.md' });
    expect(targetFinds).not.toHaveBeenCalled();
  });

  it('gives a source name to the twin that differs only in case, not to one in another Unicode form', async () => {
    // NTFS keeps both forms side by side, but ignores case.
    const composed = 'å.txt'.normalize('NFC');
    const decomposed = 'å.txt'.normalize('NFD');
    const upper = composed.toUpperCase();

    const result = await comparedAs([upper], [decomposed, composed], finds(upper));

    expect(result).toEqual({ [composed]: upper, [decomposed]: decomposed });
  });

  it('lets a failing check through to the caller', async () => {
    const failing = async () => {
      throw new Error('Connection lost');
    };

    await expect(alignTargetPaths(['A'], ['a'], failing)).rejects.toThrow('Connection lost');
  });
});
