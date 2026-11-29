import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { LocalPublicKey, PublicKeySource } from '../../shared/types/ssh';
import { parsePublicKeyLines } from './PublicKeyUtils';
import { opensshBin } from './opensshBin';

const execFileAsync = promisify(execFile);

const MAX_PUB_FILES = 100;
const MAX_PUB_BYTES = 16 * 1024;

function toLocalKey(
  p: ReturnType<typeof parsePublicKeyLines>[number],
  source: PublicKeySource,
  label: string,
  privateKeyPath?: string
): LocalPublicKey {
  return {
    id: p.fingerprint,
    line: p.line,
    type: p.type,
    fingerprint: p.fingerprint,
    comment: p.comment,
    source,
    label,
    privateKeyPath,
  };
}

/** `~/.ssh/*.pub` samt `<privateKeyPath>.pub` för en profils nyckelfil. Ogiltiga filer hoppas över. */
export async function listFilePublicKeys(extraPrivateKeyPath?: string): Promise<LocalPublicKey[]> {
  const sshDir = path.join(os.homedir(), '.ssh');
  const pubFiles = new Set<string>();
  try {
    const names = await fs.readdir(sshDir);
    for (const name of names.filter((n) => n.endsWith('.pub')).slice(0, MAX_PUB_FILES)) {
      pubFiles.add(path.join(sshDir, name));
    }
  } catch {
    // ingen ~/.ssh
  }
  if (extraPrivateKeyPath?.trim()) pubFiles.add(`${extraPrivateKeyPath.trim()}.pub`);

  const keys: LocalPublicKey[] = [];
  for (const file of pubFiles) {
    try {
      const stat = await fs.stat(file);
      if (!stat.isFile() || stat.size > MAX_PUB_BYTES) continue;
      const parsed = parsePublicKeyLines(await fs.readFile(file, 'utf-8'));
      // En .pub-fil innehåller normalt en nyckel; privat nyckel antas ligga bredvid utan .pub.
      for (const p of parsed.slice(0, 1)) {
        const priv = file.slice(0, -'.pub'.length);
        const hasPriv = await fs
          .stat(priv)
          .then((s) => s.isFile())
          .catch(() => false);
        keys.push(toLocalKey(p, 'file', path.basename(file), hasPriv ? priv : undefined));
      }
    } catch {
      // oläsbar fil
    }
  }
  return keys;
}

/**
 * Apple's PKCS#11 module (/usr/lib/ssh-keychain.dylib) ends each key's label with a control character
 * (`… (Jane Doe)\x01`). parsePublicKeyLine only accepts printable comments, so such a key would be dropped
 * altogether. On macOS the agent's own listing is therefore cleaned of control characters before it is parsed; the
 * check itself stays as strict as before for every other source (files, pasted keys, GitHub/GitLab).
 */
export function cleanAgentListing(stdout: string, platform: NodeJS.Platform = process.platform): string {
  if (platform !== 'darwin') return stdout;
  // eslint-disable-next-line no-control-regex -- removing control characters is the point
  return stdout.split('\n').map((line) => line.replace(/[\x00-\x1f\x7f]/g, '')).join('\n');
}

/** Publika nycklar som en ssh-agent håller (`ssh-add -L`). Tom lista om agenten saknas eller är tom. */
export async function listAgentPublicKeys(
  source: PublicKeySource,
  label: string,
  socketPath?: string
): Promise<LocalPublicKey[]> {
  const env = { ...process.env } as Record<string, string>;
  if (socketPath) env.SSH_AUTH_SOCK = socketPath;
  if (!env.SSH_AUTH_SOCK) return [];
  const bin = opensshBin('ssh-add');
  const { stdout } = await execFileAsync(bin, ['-L'], { env, timeout: 15000 }).catch(() => ({ stdout: '' }));
  return parsePublicKeyLines(cleanAgentListing(stdout)).map((p) => toLocalKey(p, source, p.comment || label));
}

/** Vilken källa som får "äga" en nyckel som hittas på flera ställen: maskinvaran först, agenten sist. */
const SOURCE_PRIORITY: Record<PublicKeySource, number> = {
  smartcard: 4,
  fido2: 4,
  file: 3,
  agent: 2,
  manual: 1,
  github: 1,
  gitlab: 1,
  'git-custom': 1,
};

/**
 * Slår ihop listor och tar bort dubbletter på fingeravtryck. Samma nyckel ligger ofta både i skrivbordets
 * agent, som fil och på kortet; då behålls källan med högst prioritet (kort/FIDO2 > fil > agent), men
 * sökvägen till en privat nyckelfil bevaras från den förekomst som har en.
 */
export function dedupeKeys(...lists: LocalPublicKey[][]): LocalPublicKey[] {
  const seen = new Map<string, LocalPublicKey>();
  for (const k of lists.flat()) {
    const existing = seen.get(k.fingerprint);
    if (!existing) {
      seen.set(k.fingerprint, { ...k });
      continue;
    }
    const privateKeyPath = existing.privateKeyPath ?? k.privateKeyPath;
    if (SOURCE_PRIORITY[k.source] > SOURCE_PRIORITY[existing.source]) {
      seen.set(k.fingerprint, { ...k, privateKeyPath });
    } else {
      existing.privateKeyPath = privateKeyPath;
    }
  }
  return [...seen.values()];
}
