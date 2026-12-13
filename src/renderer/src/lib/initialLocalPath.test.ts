import { describe, expect, it } from 'vitest';
import { profileInitialLocalPath, resolveInitialLocalPath } from './initialLocalPath';

describe('resolveInitialLocalPath', () => {
  it('returns undefined for empty or whitespace-only values', () => {
    expect(resolveInitialLocalPath(undefined, '/home/alun')).toBeUndefined();
    expect(resolveInitialLocalPath('', '/home/alun')).toBeUndefined();
    expect(resolveInitialLocalPath('   ', '/home/alun')).toBeUndefined();
  });

  it('trims and preserves absolute POSIX and Windows paths', () => {
    expect(resolveInitialLocalPath('  /srv/deploy  ', '/home/alun')).toBe('/srv/deploy');
    expect(resolveInitialLocalPath('C:\\Users\\Usti\\Site', 'C:\\Users\\Usti')).toBe('C:\\Users\\Usti\\Site');
  });

  it('expands ~ and ~/ against a POSIX home directory', () => {
    expect(resolveInitialLocalPath('~', '/home/alun')).toBe('/home/alun');
    expect(resolveInitialLocalPath('~/projects/site', '/home/alun')).toBe('/home/alun/projects/site');
    expect(resolveInitialLocalPath('~/projects/site', '/home/alun/')).toBe('/home/alun/projects/site');
  });

  it('expands ~/ and ~\\ against a Windows home directory using backslashes', () => {
    expect(resolveInitialLocalPath('~', 'C:\\Users\\Usti')).toBe('C:\\Users\\Usti');
    expect(resolveInitialLocalPath('~/Documents/Site', 'C:\\Users\\Usti')).toBe('C:\\Users\\Usti\\Documents\\Site');
    expect(resolveInitialLocalPath('~\\Documents\\Site', 'C:\\Users\\Usti\\')).toBe('C:\\Users\\Usti\\Documents\\Site');
  });

  it('returns trimmed input untouched when homeDir is not available', () => {
    expect(resolveInitialLocalPath('~/projects')).toBe('~/projects');
  });
});

describe('profileInitialLocalPath', () => {
  it('ignores initialLocalPath for Team Vault profiles (prevents cross-member UNC/NTLM leaks)', () => {
    expect(
      profileInitialLocalPath(
        { initialLocalPath: '\\\\evil\\share', teamVaultProfileRef: { vaultId: 'v1', profileId: 'p1' } },
        'C:\\Users\\alice'
      )
    ).toBeUndefined();
  });

  it('keeps personal profile paths including a user-configured UNC share', () => {
    expect(
      profileInitialLocalPath({ initialLocalPath: '\\\\nas\\projects' }, 'C:\\Users\\alice')
    ).toBe('\\\\nas\\projects');
  });
});
