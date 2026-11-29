import { describe, it, expect } from 'vitest';
import { parseCardIdentities, publicCardIdentity } from '../../src/main/services/teamVaultCardIdentities';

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
