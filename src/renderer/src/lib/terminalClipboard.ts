import { isCopyShortcut } from './selectionCopy';

type KeyLike = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>;

/** Ctrl+Shift+C (Cmd+Shift+C on macOS) and Ctrl+Insert copy the selection. Plain Ctrl+C stays the shell's interrupt. */
export function isTerminalCopyKey(e: KeyLike): boolean {
  return isCopyShortcut(e) || (e.ctrlKey && !e.shiftKey && !e.altKey && (e.key === 'Insert' || e.code === 'Insert'));
}

/** Writes the selection to the system clipboard. Resolves to false when there is nothing to copy or access is denied. */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (!text || !navigator.clipboard?.writeText) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Pastes the system clipboard, falling back to the most recent encrypted history entry when the clipboard is
 * empty or access is denied.
 */
export function pasteFromClipboard(
  paste: (text: string) => void,
  recentHistoryText: () => Promise<string | undefined>
): void {
  const fallbackToHistory = (): void => {
    recentHistoryText()
      .then((text) => {
        if (text) paste(text);
      })
      .catch(() => {});
  };
  if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
    fallbackToHistory();
    return;
  }
  navigator.clipboard
    .readText()
    .then((text) => (text ? paste(text) : fallbackToHistory()))
    .catch(fallbackToHistory);
}
