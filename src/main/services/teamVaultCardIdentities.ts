import type { TeamVaultCardIdentity } from '../../shared/types/teamVault';

/** A card identity with its identity stanza, the text `age -i <file>` takes. Never leaves the main process. */
export interface CardIdentityWithStanza extends TeamVaultCardIdentity {
  stanza: string;
}

const IDENTITY_LINE = /^AGE-PLUGIN-YUBIKEY-\S+$/;

/**
 * Reads the output of `age-plugin-yubikey --identity`: per slot a `#` comment block (serial and slot, name, creation
 * time, PIN and touch policy, recipient) followed by the `AGE-PLUGIN-YUBIKEY-…` identity line. The identity line is
 * only a reference to the key on the card, not a secret. Blocks without a recipient are skipped.
 */
export function parseCardIdentities(text: string): CardIdentityWithStanza[] {
  const identities: CardIdentityWithStanza[] = [];
  let comments: string[] = [];
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (line.startsWith('#')) {
      comments.push(line);
    } else if (IDENTITY_LINE.test(line)) {
      const field = (re: RegExp): string => comments.map((c) => re.exec(c)?.[1]?.trim()).find(Boolean) ?? '';
      const serialSlot = comments.map((c) => /Serial:\s*(\d+),\s*Slot:\s*(\d+)/.exec(c)).find(Boolean);
      const recipient = field(/Recipient:\s*(age1yubikey1[0-9a-z]+)/);
      if (recipient) {
        identities.push({
          serial: serialSlot?.[1] ?? '',
          slot: serialSlot ? Number(serialSlot[2]) : 0,
          name: field(/Name:\s*(.+)$/),
          created: field(/Created:\s*(.+)$/),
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
