import path from 'node:path';
import { describe, it, expect, afterEach } from 'vitest';
import {
  assertOptionalNumber,
  assertStrings,
  assertText,
  describeFido2StartupError,
  isMissingPathError,
  paneTreeHasAuthType,
  parseK8sProfile,
  resolveDirSyncTargetRoot,
  resolveOpenDialogDefaultPath,
  sessionUsesAuthType,
} from '../../src/main/ipc/ipcHelpers';

describe('ipcHelpers', () => {
  describe('paneTreeHasAuthType', () => {
    const tree = {
      type: 'split',
      children: [
        { type: 'leaf', config: { authType: 'password' } },
        { type: 'split', children: [{ type: 'leaf', config: { authType: 'fido2' } }, { type: 'leaf' }] },
      ],
    };

    it('finds an auth type in a nested pane tree', () => {
      expect(paneTreeHasAuthType(tree, 'fido2')).toBe(true);
      expect(paneTreeHasAuthType(tree, 'password')).toBe(true);
    });

    it('returns false when no leaf uses it or the input is not a tree', () => {
      expect(paneTreeHasAuthType(tree, 'smartcard')).toBe(false);
      expect(paneTreeHasAuthType(undefined, 'fido2')).toBe(false);
      expect(paneTreeHasAuthType('x', 'fido2')).toBe(false);
    });
  });

  describe('sessionUsesAuthType', () => {
    const leaf = (authType: string) => ({ paneTree: { type: 'leaf', config: { authType } } });

    it('looks at the main window and at every secondary window', () => {
      const session = { tabs: [leaf('password')], windows: [{ tabs: [leaf('password')] }, { tabs: [leaf('fido2')] }] };
      expect(sessionUsesAuthType(session, 'fido2')).toBe(true);
      expect(sessionUsesAuthType(session, 'password')).toBe(true);
      expect(sessionUsesAuthType(session, 'smartcard')).toBe(false);
    });

    it('copes with sessions that have no tabs or windows', () => {
      expect(sessionUsesAuthType({}, 'fido2')).toBe(false);
      expect(sessionUsesAuthType({ windows: [{}] }, 'fido2')).toBe(false);
      expect(sessionUsesAuthType(null, 'fido2')).toBe(false);
    });
  });

  describe('resolveDirSyncTargetRoot', () => {
    it('nests the source folder name under the target parent', () => {
      expect(resolveDirSyncTargetRoot('/home/me/docs', 'sftp', '/backup')).toBe('/backup/docs');
    });

    it('falls back to the target parent when the source has no base name', () => {
      expect(resolveDirSyncTargetRoot('/', 'sftp', '/backup')).toBe('/backup');
    });
  });

  describe('describeFido2StartupError', () => {
    const RAW = 'Provider "internal" returned failure -1: invalid format';
    const setPlatform = (value: string) => Object.defineProperty(process, 'platform', { value, configurable: true });
    const realPlatform = process.platform;
    afterEach(() => setPlatform(realPlatform));

    it('explains the blocked-PIN case on Linux instead of showing the raw ssh-add message', () => {
      setPlatform('linux');
      const msg = describeFido2StartupError(new Error(RAW));
      expect(msg).not.toBe(RAW);
      expect(msg).toMatch(/unplugged and reconnected/);
    });

    it('does not claim a cause it has not proven on Windows', () => {
      setPlatform('win32');
      const msg = describeFido2StartupError(new Error(RAW));
      expect(msg).not.toBe(RAW);
      expect(msg).toMatch(/Administrator/);
    });

    it('passes any other error message through', () => {
      expect(describeFido2StartupError(new Error('boom'))).toBe('boom');
      expect(describeFido2StartupError('plain')).toBe('plain');
    });
  });

  describe('isMissingPathError', () => {
    it.each([
      ['a local ENOENT', Object.assign(new Error('x'), { code: 'ENOENT' })],
      ['ENOTDIR', Object.assign(new Error('x'), { code: 'ENOTDIR' })],
      ['an S3 NoSuchKey', Object.assign(new Error('x'), { code: 'NoSuchKey' })],
      ['an S3 NotFound name', Object.assign(new Error('x'), { name: 'NotFound' })],
      ['an SFTP no-such-file status', Object.assign(new Error('x'), { name: 'SftpError', statusCode: 2 })],
      ['the S3 provider path message', new Error('Path not found: /a/b')],
      ['the pod provider message', new Error('File or directory not found: /etc/x')],
    ])('treats %s as a missing path', (_name, err) => {
      expect(isMissingPathError(err)).toBe(true);
    });

    it.each([
      ['a lost connection', new Error('Connection lost')],
      ['an SFTP permission status', Object.assign(new Error('x'), { name: 'SftpError', statusCode: 3 })],
      ['a timeout', Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' })],
      ['EACCES', Object.assign(new Error('x'), { code: 'EACCES' })],
      ['a message that merely mentions it', new Error('bucket not found in region')],
      ['a non-error', 'ENOENT'],
      ['null', null],
    ])('does not treat %s as a missing path', (_name, err) => {
      expect(isMissingPathError(err)).toBe(false);
    });
  });
});

describe('parseK8sProfile', () => {
  const valid = { id: 'abc-123', name: ' Prod ', server: 'api.example.com:6443' };

  it('trims, keeps known fields and drops the rest', () => {
    expect(
      parseK8sProfile({ ...valid, namespace: ' team-a ', insecureSkipTlsVerify: true, token: 'sha256~x' })
    ).toEqual({
      id: 'abc-123',
      name: 'Prod',
      server: 'api.example.com:6443',
      namespace: 'team-a',
      insecureSkipTlsVerify: true,
    });
  });

  it('rejects malformed input', () => {
    expect(() => parseK8sProfile(null)).toThrow(/Invalid profile/);
    expect(() => parseK8sProfile({ ...valid, id: 'a/b' })).toThrow(/profile id/);
    expect(() => parseK8sProfile({ ...valid, name: '' })).toThrow(/name is required/);
    expect(() => parseK8sProfile({ ...valid, name: 'n'.repeat(300) })).toThrow(/profile name/);
    expect(() => parseK8sProfile({ ...valid, server: '' })).toThrow(/Server URL/);
    expect(() => parseK8sProfile({ ...valid, namespace: 'a b' })).toThrow(/namespace/);
    expect(() => parseK8sProfile({ ...valid, insecureSkipTlsVerify: 'yes' })).toThrow(/TLS/);
  });
});

describe('server URL rules (saved, synced and shared clusters)', () => {
  const profile = (server: string) => ({ id: 'p1', name: 'Prod', server });

  it('rejects embedded credentials, query strings and fragments', () => {
    // Fake credentials: the test asserts they are rejected.
    expect(() => parseK8sProfile(profile('https://user:secret@api.example.com:6443'))).toThrow(/user name or password/); // pragma: allowlist secret
    expect(() => parseK8sProfile(profile('https://token@api.example.com'))).toThrow(/user name or password/);
    expect(() => parseK8sProfile(profile('https://api.example.com:6443/?token=abc'))).toThrow(/query or fragment/);
    expect(() => parseK8sProfile(profile('https://api.example.com:6443/#frag'))).toThrow(/query or fragment/);
  });

  it('requires https, except plain http to a loopback address', () => {
    expect(() => parseK8sProfile(profile('http://api.example.com:6443'))).toThrow(/must use https/);
    expect(parseK8sProfile(profile('http://127.0.0.1:8001')).server).toBe('http://127.0.0.1:8001');
    expect(parseK8sProfile(profile('http://localhost:8001')).server).toBe('http://localhost:8001');
    expect(parseK8sProfile(profile('http://[::1]:8001')).server).toBe('http://[::1]:8001');
    expect(() => parseK8sProfile(profile('http://127.0.0.1.example.com'))).toThrow(/must use https/);
    expect(parseK8sProfile(profile('api.example.com:6443')).server).toBe('api.example.com:6443');
  });

  it('rejects inputs that parse differently here than in a consumer', () => {
    expect(() => parseK8sProfile(profile('http:/api.example.com'))).toThrow(/Invalid server URL/);
    expect(() => parseK8sProfile(profile('ftp://api.example.com'))).toThrow(/Invalid server URL/);
    expect(() => parseK8sProfile(profile('https:\\\\api.example.com'))).toThrow(/Invalid server URL/);
    expect(parseK8sProfile(profile('HTTPS://api.example.com:6443/')).server).toBe('https://api.example.com:6443');
  });
});

describe('assertStrings', () => {
  it('accepts non-empty strings', () => {
    expect(() => assertStrings({ providerId: 'local', remotePath: 'C:\\x' })).not.toThrow();
  });

  it('names the first argument that is not a non-empty string', () => {
    expect(() => assertStrings({ providerId: 'local', remotePath: 5 })).toThrow('Invalid argument: remotePath');
    expect(() => assertStrings({ providerId: '' })).toThrow('Invalid argument: providerId');
    expect(() => assertStrings({ providerId: undefined })).toThrow('Invalid argument: providerId');
  });
});

describe('assertText', () => {
  it('accepts any string, including an empty one', () => {
    expect(() => assertText('content', '')).not.toThrow();
    expect(() => assertText('content', 'x')).not.toThrow();
  });

  it('rejects everything else', () => {
    for (const bad of [undefined, null, 5, {}, ['a']]) {
      expect(() => assertText('content', bad)).toThrow('Invalid argument: content');
    }
  });
});

describe('assertOptionalNumber', () => {
  it('accepts a missing value and finite numbers', () => {
    for (const ok of [undefined, null, 0, 2048]) expect(() => assertOptionalNumber('maxBytes', ok)).not.toThrow();
  });

  it('rejects anything else, including NaN and Infinity', () => {
    for (const bad of ['5', NaN, Infinity, {}, true]) {
      expect(() => assertOptionalNumber('maxBytes', bad)).toThrow('Invalid argument: maxBytes');
    }
  });
});

describe('resolveOpenDialogDefaultPath', () => {
  describe('on Linux and macOS', () => {
    const p = path.posix;
    const home = '/home/user';
    const sshDir = '/home/user/.ssh';
    const existing = new Set([home, sshDir, '/home/user/.ssh/id_ed25519_sk']);
    const exists = async (x: string) => existing.has(x);
    const resolve = (raw: unknown) => resolveOpenDialogDefaultPath(raw, home, exists, p);

    it('expands ~ and returns an existing folder or file as it is', async () => {
      expect(await resolve('~/.ssh')).toBe(sshDir);
      expect(await resolve('~')).toBe(home);
      expect(await resolve('~/.ssh/id_ed25519_sk')).toBe('/home/user/.ssh/id_ed25519_sk');
      expect(await resolve('/home/user/.ssh/../.ssh/id_ed25519_sk')).toBe('/home/user/.ssh/id_ed25519_sk');
    });

    it('falls back to the folder when the file is gone', async () => {
      expect(await resolve('~/.ssh/deleted_key')).toBe(sshDir);
    });

    it('gives no start path when neither the path nor its folder exists, or the value is not a path', async () => {
      expect(await resolve('~/nowhere/key')).toBeUndefined();
      for (const bad of [undefined, null, 5, {}, '', '   ', 'x'.repeat(5000)]) {
        expect(await resolve(bad)).toBeUndefined();
      }
    });
  });

  describe('on Windows', () => {
    const p = path.win32;
    const home = 'C:\\Users\\user';
    const sshDir = 'C:\\Users\\user\\.ssh';
    const existing = new Set([home, sshDir, 'C:\\Users\\user\\.ssh\\id_ed25519_sk']);
    const exists = async (x: string) => existing.has(x);
    const resolve = (raw: unknown) => resolveOpenDialogDefaultPath(raw, home, exists, p);

    it('expands ~ with either separator', async () => {
      expect(await resolve('~/.ssh')).toBe(sshDir);
      expect(await resolve('~\\.ssh\\id_ed25519_sk')).toBe('C:\\Users\\user\\.ssh\\id_ed25519_sk');
    });

    it('turns forward slashes into backslashes, which the Windows dialog needs', async () => {
      expect(await resolve('C:/Users/user/.ssh/id_ed25519_sk')).toBe('C:\\Users\\user\\.ssh\\id_ed25519_sk');
      expect(await resolve('C:/Users/user/.ssh/gone')).toBe(sshDir);
    });

    it('gives no start path for a path without a drive letter, such as one synced from Linux', async () => {
      const seen: string[] = [];
      const record = async (x: string) => {
        seen.push(x);
        return true;
      };
      for (const bad of ['/home/alun/.ssh/id_ed25519', '\\Users\\user\\.ssh', 'C:relative\\key']) {
        expect(await resolveOpenDialogDefaultPath(bad, home, record, p)).toBeUndefined();
      }
      expect(seen).toEqual([]);
    });
  });

  it('never looks up a network, device or relative path', async () => {
    const seen: string[] = [];
    const record = async (x: string) => {
      seen.push(x);
      return true;
    };
    const bad = ['\\\\attacker\\share\\key', '//attacker/share/key', '\\\\?\\C:\\key', '\\\\.\\pipe\\x', 'id_ed25519', '.ssh/key'];
    for (const api of [path.posix, path.win32]) {
      for (const raw of bad) {
        expect(await resolveOpenDialogDefaultPath(raw, api === path.win32 ? 'C:\\Users\\user' : '/home/user', record, api)).toBeUndefined();
      }
    }
    expect(seen).toEqual([]);
  });
});
