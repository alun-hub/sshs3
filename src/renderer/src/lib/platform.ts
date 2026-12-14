/**
 * True when the app's renderer is running on Windows. Used to hide or reword features that only work
 * on other platforms — e.g. resident FIDO2 credentials, which Windows' OpenSSH build can't read back
 * (`ssh-add -K` fails there), so FIDO2 profiles use a key file and are never PIN-cached.
 */
export const IS_WINDOWS = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent);

/** True when the app's renderer is running on macOS. */
export const IS_MAC = typeof navigator !== 'undefined' && /Macintosh/i.test(navigator.userAgent);

/**
 * Why SFTP (the dual-pane file manager) can't be used with a profile, or undefined when it can.
 * SFTP runs over the system OpenSSH client (`ssh -s sftp`), so every auth type — including FIDO2
 * security keys — works wherever the terminal does. Kept as a hook for future restrictions.
 */
export function sftpUnavailableReason(_authType: string | undefined): string | undefined {
  return undefined;
}

/** How this platform writes the app's main modifier in front of a key: "⌘F" on a Mac, "Ctrl+F" elsewhere. */
export const MOD_KEY = IS_MAC ? '⌘' : 'Ctrl+';

/** The name of that modifier in running text: "Cmd" on a Mac, "Ctrl" elsewhere. */
export const MOD_NAME = IS_MAC ? 'Cmd' : 'Ctrl';

/** OS-idiomatic context menu label for revealing a local file or folder in the system file manager. */
export function showInFileManagerLabel(
  platform: { isWindows: boolean; isMac: boolean } = { isWindows: IS_WINDOWS, isMac: IS_MAC }
): string {
  if (platform.isWindows) return 'Show in Explorer';
  if (platform.isMac) return 'Reveal in Finder';
  return 'Show in File Manager';
}
