import { describe, it, expect } from 'vitest';
import type { LocalPublicKey } from '@shared/types/ssh';
import { keyFileChoices, sameKeyFile } from './keyFileChoices';

const key = (over: Partial<LocalPublicKey>): LocalPublicKey => ({
  id: over.fingerprint ?? 'SHA256:x',
  line: 'ssh-ed25519 AAAA',
  type: 'ssh-ed25519',
  fingerprint: 'SHA256:x',
  comment: '',
  source: 'file',
  label: 'id_ed25519.pub',
  ...over,
});

describe('keyFileChoices', () => {
  const keys = [
    key({ type: 'ssh-ed25519', privateKeyPath: 'C:\\Users\\user\\.ssh\\id_ed25519', comment: 'user@pc' }), // pragma: allowlist secret -- a file path, not a key
    key({ type: 'sk-ssh-ed25519@openssh.com', privateKeyPath: '/home/u/.ssh/id_ed25519_sk' }),
    key({ type: 'sk-ecdsa-sha2-nistp256@openssh.com', privateKeyPath: '/home/u/.ssh/id_ecdsa_sk' }),
    key({ type: 'ssh-rsa', privateKeyPath: undefined }),
    key({ type: 'sk-ssh-ed25519@openssh.com', source: 'agent', privateKeyPath: undefined }),
  ];

  it('offers only security-key files for a FIDO2 field, sorted by name', () => {
    const { choices, otherKinds } = keyFileChoices(keys, 'fido2');
    expect(choices.map((c) => c.path)).toEqual(['/home/u/.ssh/id_ecdsa_sk', '/home/u/.ssh/id_ed25519_sk']);
    expect(choices[1].label).toBe('id_ed25519_sk (sk-ssh-ed25519@openssh.com)');
    expect(otherKinds).toBe(1);
  });

  it('offers only ordinary key files for a private key field, with Windows paths named by file', () => {
    const { choices, otherKinds } = keyFileChoices(keys, 'privateKey');
    expect(choices).toEqual([{ path: 'C:\\Users\\user\\.ssh\\id_ed25519', label: 'id_ed25519 (ssh-ed25519) · user@pc' }]);
    expect(otherKinds).toBe(2);
  });

  it('keeps a key file that is also loaded in an agent, which marks it fido2 (#216 review)', () => {
    const inAgent = key({ type: 'sk-ssh-ed25519@openssh.com', source: 'fido2', privateKeyPath: '/home/u/.ssh/id_ed25519_sk' });
    expect(keyFileChoices([inAgent], 'fido2').choices.map((c) => c.path)).toEqual(['/home/u/.ssh/id_ed25519_sk']);
  });

  it('skips keys without a private key file, agent keys and duplicates', () => {
    const dup = key({ type: 'ssh-ed25519', privateKeyPath: '/k/a', fingerprint: 'SHA256:a' });
    expect(keyFileChoices([dup, { ...dup }], 'privateKey').choices).toHaveLength(1);
    expect(keyFileChoices([keys[3], keys[4]], 'fido2')).toEqual({ choices: [], otherKinds: 0 });
  });
});

describe('sameKeyFile', () => {
  it('matches the same path, a ~ path under the home folder, and either separator', () => {
    expect(sameKeyFile('/home/u/.ssh/id_ed25519_sk', '/home/u/.ssh/id_ed25519_sk', false)).toBe(true);
    expect(sameKeyFile('~/.ssh/id_ed25519_sk', '/home/u/.ssh/id_ed25519_sk', false)).toBe(true);
    expect(sameKeyFile('~\\.ssh\\id_ed25519_sk', 'C:\\Users\\u\\.ssh\\id_ed25519_sk', true)).toBe(true);
    expect(sameKeyFile('C:/Users/U/.ssh/ID_ED25519_SK', 'C:\\Users\\u\\.ssh\\id_ed25519_sk', true)).toBe(true);
  });

  it('does not match another file, another case outside Windows, or an empty field', () => {
    expect(sameKeyFile('~/.ssh/id_ed25519', '/home/u/.ssh/id_ed25519_sk', false)).toBe(false);
    expect(sameKeyFile('~/.ssh/ID_ED25519_SK', '/home/u/.ssh/id_ed25519_sk', false)).toBe(false);
    expect(sameKeyFile('', '/home/u/.ssh/id_ed25519_sk', false)).toBe(false);
    expect(sameKeyFile(undefined, '/home/u/.ssh/id_ed25519_sk', false)).toBe(false);
  });
});
