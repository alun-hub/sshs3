/** Where key files normally live; the open dialog starts here when the field is empty or its path is gone. */
export const SSH_KEY_DIR = '~/.ssh';

/**
 * Open-dialog options for a key file field: start at the key already in the field, else in ~/.ssh, and
 * show hidden files so ~/.ssh stays visible when the user goes up a folder (#212).
 */
export function keyFileDialogOptions(
  title: string,
  current: string | undefined
): { title: string; defaultPath: string; fallbackPath: string; showHiddenFiles: true } {
  return { title, defaultPath: current?.trim() || SSH_KEY_DIR, fallbackPath: SSH_KEY_DIR, showHiddenFiles: true };
}
