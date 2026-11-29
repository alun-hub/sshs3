import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import {
  identityForArmoredAge,
  inviteRecipientId,
  parseCardIdentities,
  pivRecipientTag,
  pivTagsInArmoredAge,
  publicCardIdentity,
} from '../../src/main/services/teamVaultCardIdentities';

const R1 = `age1yubikey1${'q'.repeat(58)}`;
const R2 = `age1yubikey1${'z'.repeat(58)}`;

// The shape `age-plugin-yubikey --identity` prints (v0.5.0), with an uncommented status line before each block.
const OUTPUT = `Recipient: ${R1}
#       Serial: 12345678, Slot: 1
#         Name: sshs3-pin-test
#      Created: Fri, 09 Oct 2026 13:01:15 +0000
#   PIN policy: Once   (A PIN is required once per session, if set)
# Touch policy: Always (A physical touch is required for every decryption)
#    Recipient: ${R1}
AGE-PLUGIN-YUBIKEY-1ABCDEFQRSTUV

Recipient: ${R2}
#       Serial: 12345678, Slot: 20
#         Name: age identity 1af01861
#      Created: Fri, 20 Nov 2026 15:02:02 +0000
#   PIN policy: Once   (A PIN is required once per session, if set)
# Touch policy: Always (A physical touch is required for every decryption)
#    Recipient: ${R2}
AGE-PLUGIN-YUBIKEY-1XYZXYZXYZXYZ

Generated identities for 20 slots. If you intended to select a slot, use --slot.
`;

describe('parseCardIdentities', () => {
  it('reads every slot with its public facts and its stanza', () => {
    const ids = parseCardIdentities(OUTPUT);
    expect(ids.map(publicCardIdentity)).toEqual([
      { serial: '12345678', slot: 1, name: 'sshs3-pin-test', created: 'Fri, 09 Oct 2026 13:01:15 +0000', recipient: R1 },
      { serial: '12345678', slot: 20, name: 'age identity 1af01861', created: 'Fri, 20 Nov 2026 15:02:02 +0000', recipient: R2 },
    ]);
  });

  it('keeps exactly the comment block and identity line as the stanza, which age -i accepts', () => {
    const [first] = parseCardIdentities(OUTPUT);
    expect(first.stanza.split('\n')).toEqual([
      '#       Serial: 12345678, Slot: 1',
      '#         Name: sshs3-pin-test',
      '#      Created: Fri, 09 Oct 2026 13:01:15 +0000',
      '#   PIN policy: Once   (A PIN is required once per session, if set)',
      '# Touch policy: Always (A physical touch is required for every decryption)',
      `#    Recipient: ${R1}`,
      'AGE-PLUGIN-YUBIKEY-1ABCDEFQRSTUV',
      '',
    ]);
  });

  it('skips a block without a recipient and finds nothing in unrelated text', () => {
    expect(parseCardIdentities('#       Serial: 1, Slot: 3\nAGE-PLUGIN-YUBIKEY-1NORECIPIENT\n')).toEqual([]);
    expect(parseCardIdentities('No YubiKeys detected\n')).toEqual([]);
  });

  it('skips a block without its serial and slot line instead of showing "Slot 0"', () => {
    expect(parseCardIdentities(`#    Recipient: ${R1}\nAGE-PLUGIN-YUBIKEY-1NOSLOT\n`)).toEqual([]);
  });

  it('reads the recipient from its own line, not from a slot name that contains one', () => {
    const tricky = [
      '#       Serial: 1, Slot: 4',
      `#         Name: Recipient: ${R2}`,
      `#    Recipient: ${R1}`,
      'AGE-PLUGIN-YUBIKEY-1TRICKY',
    ].join('\n');
    const [identity] = parseCardIdentities(tricky);
    expect(identity.recipient).toBe(R1);
    expect(identity.name).toBe(`Recipient: ${R2}`);
  });

  it('never hands the stanza to the renderer', () => {
    expect(Object.keys(publicCardIdentity(parseCardIdentities(OUTPUT)[0]))).not.toContain('stanza');
  });
});

/** A YubiKey recipient for `key` (33 bytes), bech32 without a real checksum: the tag ignores the checksum. */
function recipientFor(key: Buffer): string {
  const CH = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'; // pragma: allowlist secret (the bech32 alphabet)
  let acc = 0;
  let bits = 0;
  let out = '';
  for (const byte of key) {
    acc = (acc << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += CH[(acc >> bits) & 31];
    }
  }
  if (bits > 0) out += CH[(acc << (5 - bits)) & 31];
  return `age1yubikey1${out}qqqqqq`;
}

const tagOf = (key: Buffer) => crypto.createHash('sha256').update(key).digest().subarray(0, 4).toString('base64').replace(/=+$/, '');

function armoredAgeFor(tags: string[], quote = ''): string {
  const header = ['age-encryption.org/v1', ...tags.map((t) => `-> piv-p256 ${t} AAAAepk`), 'stanzabody', '--- macmac'].join('\n');
  const body = Buffer.concat([Buffer.from(header + '\n'), Buffer.from([0, 1, 2, 3])]).toString('base64').match(/.{1,64}/g)!;
  return ['-----BEGIN AGE ENCRYPTED FILE-----', ...body, '-----END AGE ENCRYPTED FILE-----'].map((l) => quote + l).join('\n');
}

describe('matching an invite to an ID on the card', () => {
  const keyA = Buffer.concat([Buffer.from([2]), crypto.createHash('sha256').update('a').digest()]);
  const keyB = Buffer.concat([Buffer.from([3]), crypto.createHash('sha256').update('b').digest()]);
  const card = [keyA, keyB].map((key, i) => ({ serial: '1', slot: i + 1, name: '', created: '', recipient: recipientFor(key) }));

  it("computes age-plugin-yubikey's stanza tag from a recipient", () => {
    expect(pivRecipientTag(card[0].recipient)).toBe(tagOf(keyA));
    expect(pivRecipientTag('age1yubikey1tooshort')).toBeNull();
    expect(pivRecipientTag('age1notyubikey')).toBeNull();
  });

  it('reads the piv-p256 tags from the header only, also when the paste is quoted', () => {
    expect(pivTagsInArmoredAge(armoredAgeFor([tagOf(keyB)]))).toEqual([tagOf(keyB)]);
    expect(pivTagsInArmoredAge(`sshs3 Team Vault invite for bob\n${armoredAgeFor([tagOf(keyB)], '> ')}`)).toEqual([tagOf(keyB)]);
    expect(pivTagsInArmoredAge('not an age file')).toEqual([]);
  });

  it('finds the ID an invite is for, and none when it is for another card', () => {
    expect(identityForArmoredAge(armoredAgeFor([tagOf(keyB)]), card)?.slot).toBe(2);
    const otherKey = Buffer.concat([Buffer.from([2]), crypto.createHash('sha256').update('c').digest()]);
    expect(identityForArmoredAge(armoredAgeFor([tagOf(otherKey)]), card)).toBeUndefined();
  });

  it("takes the recipient id from the invite's first line", () => {
    expect(inviteRecipientId('sshs3 Team Vault invite for alice@corp\n-----BEGIN')).toBe('alice@corp');
    expect(inviteRecipientId('> sshs3 Team Vault invite for bob\n')).toBe('bob');
    expect(inviteRecipientId('no header')).toBeUndefined();
  });
});
