/**
 * FIDO2 security keys with macOS's own OpenSSH (/usr/bin/ssh-add).
 *
 * Apple's ssh-add reads `-K` as its old "store the passphrase in the keychain" flag unless APPLE_SSH_ADD_BEHAVIOR is
 * `openssh` (see ssh-add(1) on macOS). Even with that set, Apple builds OpenSSH without libfido2, so loading security
 * keys fails: "Cannot download keys without provider", or "internal security key support not enabled" with
 * SSH_SK_PROVIDER=internal. A user whose PATH puts another OpenSSH first (one with FIDO2 built in) is unaffected: the
 * variable means nothing to it.
 */

const UNSUPPORTED_OUTPUT = /without provider|security key support not enabled/i;

export const MAC_FIDO2_UNSUPPORTED_MESSAGE =
  "macOS's built-in OpenSSH cannot use FIDO2 security keys. Use the key's PIV (smartcard) mode instead.";

/** Extra environment for an `ssh-add` run: on macOS, make `-K` mean "load resident keys" as everywhere else. */
export function macSshAddEnv(addArgs: readonly string[], platform: NodeJS.Platform = process.platform): NodeJS.ProcessEnv {
  return platform === 'darwin' && addArgs[0] === '-K' ? { APPLE_SSH_ADD_BEHAVIOR: 'openssh' } : {};
}

/** Whether a failed ssh-add's message says this OpenSSH has no FIDO2 support (only ever on macOS). */
export function isMacFido2Unsupported(message: string, platform: NodeJS.Platform = process.platform): boolean {
  return platform === 'darwin' && UNSUPPORTED_OUTPUT.test(message);
}

/** The error to show for a failed ssh-add: a plain explanation in place of OpenSSH's on macOS, otherwise `err` as-is. */
export function explainMacFido2Failure(err: unknown, platform: NodeJS.Platform = process.platform): unknown {
  return err instanceof Error && isMacFido2Unsupported(err.message, platform)
    ? new Error(MAC_FIDO2_UNSUPPORTED_MESSAGE)
    : err;
}
