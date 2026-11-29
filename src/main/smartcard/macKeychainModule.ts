import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * Apple's PKCS#11 bridge to CryptoTokenKit, part of macOS. It reaches every card macOS itself can read (PIV cards such
 * as YubiKeys through the built-in pivtoken driver, plus any vendor CryptoTokenKit driver), so no OpenSC is needed.
 *
 * Only Apple's own OpenSSH may use it: `ssh-agent`/`ssh-pkcs11-helper` load it fine, but its `C_GetFunctionList`
 * answers `CKR_FUNCTION_NOT_SUPPORTED` to any other caller, pkcs11js included. Certificates are therefore read through
 * the keychain with `security` instead of the PKCS#11 worker.
 */
export const MAC_KEYCHAIN_PKCS11 = '/usr/lib/ssh-keychain.dylib';

const SECURITY = '/usr/bin/security';
const EXEC_OPTIONS = { timeout: 15000, maxBuffer: 4 * 1024 * 1024 };

export function isMacKeychainModule(pkcs11LibPath: string, platform: NodeJS.Platform = process.platform): boolean {
  return platform === 'darwin' && pkcs11LibPath === MAC_KEYCHAIN_PKCS11;
}

/** The DER of every certificate block in a PEM file, base64-encoded (public key blocks are skipped). */
export function certificatesFromPem(pem: string): string[] {
  const blocks = pem.matchAll(/-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/g);
  return [...blocks].map((m) => m[1].replace(/\s+/g, '')).filter((b64) => b64.length > 0);
}

/**
 * Reads the certificates of every inserted smartcard from the keychain (`security export-smartcard`), without a PIN,
 * and returns each one's DER, base64-encoded, matching what certWorker.cjs reports. `security` can only export to a
 * directory, so it writes into a private temporary one that is removed afterwards.
 */
export async function readCertsViaKeychain(): Promise<string[]> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sshs3-smartcard-'));
  try {
    await execFileAsync(SECURITY, ['export-smartcard', '-e', dir], EXEC_OPTIONS);
    const certs: string[] = [];
    for (const name of await readdir(dir)) {
      if (!name.endsWith('.pem')) continue;
      certs.push(...certificatesFromPem(await readFile(path.join(dir, name), 'utf8')));
    }
    return [...new Set(certs)];
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Whether macOS sees a smartcard (`security list-smartcards` prints one token id per line, like `com.apple.pivtoken:…`). */
export async function isKeychainTokenPresent(): Promise<boolean> {
  const { stdout } = await execFileAsync(SECURITY, ['list-smartcards'], EXEC_OPTIONS);
  return stdout.split('\n').some((line) => /^\S+:\S+$/.test(line.trim()));
}
