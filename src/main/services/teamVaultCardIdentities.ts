import crypto from 'node:crypto';
import type { TeamVaultCardIdentity } from '../../shared/types/teamVault';

/** A card identity with its identity stanza, the text `age -i <file>` takes. Never leaves the main process. */
export interface CardIdentityWithStanza extends TeamVaultCardIdentity {
  stanza: string;
}

const IDENTITY_LINE = /^AGE-PLUGIN-YUBIKEY-\S+$/;

/**
 * Reads the output of `age-plugin-yubikey --identity`: per slot a `#` comment block (serial and slot, name, creation
 * time, PIN and touch policy, recipient) followed by the `AGE-PLUGIN-YUBIKEY-…` identity line. The identity line is
 * only a reference to the key on the card, not a secret. Blocks without a recipient, serial or slot are skipped.
 */
export function parseCardIdentities(text: string): CardIdentityWithStanza[] {
  const identities: CardIdentityWithStanza[] = [];
  let comments: string[] = [];
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (line.startsWith('#')) {
      comments.push(line);
    } else if (IDENTITY_LINE.test(line)) {
      // Each field is read only from the comment line that names it, so a slot name that contains "Recipient: …"
      // cannot stand in for the real recipient line.
      const field = (re: RegExp): string => comments.map((c) => re.exec(c)?.[1]?.trim()).find(Boolean) ?? '';
      const serialSlot = comments.map((c) => /^#\s*Serial:\s*(\d+),\s*Slot:\s*(\d+)\s*$/.exec(c)).find(Boolean);
      const recipient = field(/^#\s*Recipient:\s*(age1yubikey1[0-9a-z]+)\s*$/);
      // Without the serial and slot line the output is not the shape this reads; skip rather than guess.
      if (recipient && serialSlot) {
        identities.push({
          serial: serialSlot[1],
          slot: Number(serialSlot[2]),
          name: field(/^#\s*Name:\s*(.+)$/),
          created: field(/^#\s*Created:\s*(.+)$/),
          recipient,
          stanza: [...comments, line].join('\n') + '\n',
        });
      }
      comments = [];
    } else if (line !== '') {
      // Anything else (a status line, an uncommented "Recipient:" line) ends a block.
      comments = [];
    }
  }
  return identities;
}

/** The public part of a card identity, for the renderer. */
export function publicCardIdentity({ stanza: _stanza, ...identity }: CardIdentityWithStanza): TeamVaultCardIdentity {
  return identity;
}

const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'; // pragma: allowlist secret (the bech32 alphabet)

/**
 * The tag age-plugin-yubikey writes into every stanza it makes for `recipient` (`-> piv-p256 <tag> <epk>`): the
 * first 4 bytes of SHA-256 over the card key's compressed public key, base64 without padding. The recipient is that
 * key in bech32, so the tag is known without the card or a PIN. Returns null for anything that is not a well-formed
 * YubiKey recipient.
 */
export function pivRecipientTag(recipient: string): string | null {
  const match = /^age1yubikey1([qpzry9x8gf2tvdw0s3jn54khce6mua7l]+)$/.exec(recipient);
  if (!match || match[1].length <= 6) return null;
  // Drop the 6-character checksum, then regroup the 5-bit values into bytes.
  const values = [...match[1].slice(0, -6)].map((c) => BECH32_CHARSET.indexOf(c));
  const bytes: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const value of values) {
    acc = ((acc << 5) | value) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((acc >> bits) & 0xff);
    }
  }
  if (bytes.length !== 33) return null; // a compressed P-256 point
  return crypto.createHash('sha256').update(Buffer.from(bytes)).digest().subarray(0, 4).toString('base64').replace(/=+$/, '');
}

/**
 * The tags of the `piv-p256` stanzas in an ASCII-armored age file: whom it is encrypted to, by YubiKey key. Reads
 * only the plaintext header (up to its `---` MAC line), so nothing is decrypted.
 */
export function pivTagsInArmoredAge(armored: string): string[] {
  // Tolerates a paste quoted by a chat or mail client ("> " before each line), like the invite reader does.
  const dequoted = armored.replace(/^[ \t>]+/gm, '');
  const body = /-----BEGIN AGE ENCRYPTED FILE-----([\s\S]*?)-----END AGE ENCRYPTED FILE-----/.exec(dequoted)?.[1];
  if (!body) return [];
  const binary = Buffer.from(body.replace(/\s+/g, ''), 'base64');
  const headerEnd = binary.indexOf('\n---');
  const header = binary.subarray(0, headerEnd === -1 ? binary.length : headerEnd).toString('latin1');
  return header
    .split('\n')
    .map((line) => /^-> piv-p256 (\S+)/.exec(line)?.[1])
    .filter((tag): tag is string => Boolean(tag));
}

/** The card identity an age file is encrypted to, if any of `identities` is among its recipients. */
export function identityForArmoredAge<T extends TeamVaultCardIdentity>(armored: string, identities: T[]): T | undefined {
  const tags = new Set(pivTagsInArmoredAge(armored));
  return identities.find((identity) => {
    const tag = pivRecipientTag(identity.recipient);
    return tag !== null && tags.has(tag);
  });
}

/** The recipient id an invite names in its first line ("sshs3 Team Vault invite for <id>"), to prefill step 1. */
export function inviteRecipientId(inviteText: string): string | undefined {
  const id = /^[ \t>]*sshs3 Team Vault invite for (.+)$/m.exec(inviteText)?.[1]?.trim();
  return id && id.length <= 200 ? id : undefined;
}
