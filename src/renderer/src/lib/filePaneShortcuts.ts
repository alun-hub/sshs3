import { DEFAULT_SHORTCUTS } from '@shared/types/settings';
import { comboFromKeyboardEvent, matchesLetter, type ShortcutKeyEventLike } from './shortcuts';

export type FilePaneShortcutAction =
  | 'filter'
  | 'refresh'
  | 'parent'
  | 'back'
  | 'forward'
  | 'home'
  | 'properties'
  | 'newFolder'
  | 'edit'
  | 'delete'
  | 'editPath'
  | 'selectPattern'
  | 'invertSelection'
  | 'toggleHidden'
  | 'copy'
  | 'cut'
  | 'paste'
  | 'searchInFiles';

export interface FilePaneShortcutContext {
  mac: boolean;
  inDialog: boolean;
  isInput: boolean;
  supportsHome: boolean;
  selectedCount: number;
  canEditSingleFile: boolean;
  canToggleHidden: boolean;
  shortcuts?: Record<string, string>;
}

/**
 * Matches a pane-level keyboard event to a FilePane action, taking platform differences
 * (Windows/Linux vs macOS), active dialogs, focused text inputs, Caps Lock, and non-Latin layouts into account.
 */
export function matchFilePaneShortcut(
  e: ShortcutKeyEventLike,
  ctx: FilePaneShortcutContext
): FilePaneShortcutAction | null {
  if (ctx.inDialog) return null;

  const isPrimaryMod = ctx.mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  const noMods = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;

  if (matchesLetter(e, 'f') && isPrimaryMod && !e.shiftKey && !e.altKey) {
    return 'filter';
  }

  if (e.key === 'F5' && noMods) {
    return 'refresh';
  }

  if (ctx.isInput) return null;

  if (matchesLetter(e, 'r') && isPrimaryMod && !e.shiftKey && !e.altKey) {
    return 'refresh';
  }

  if (
    e.key === 'ArrowUp' &&
    ((e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) ||
      (ctx.mac && e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey))
  ) {
    return 'parent';
  }

  if (e.key === 'ArrowLeft' && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
    return 'back';
  }

  if (e.key === 'ArrowRight' && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
    return 'forward';
  }

  // Cmd+Shift+H is NOT bound on macOS because useAppKeyboard normalizes Cmd+Shift+H -> Ctrl+Shift+H (showShortcuts).
  if (e.key === 'Home' && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && ctx.supportsHome) {
    return 'home';
  }

  if (
    ctx.selectedCount > 0 &&
    ((!ctx.mac && e.key === 'Enter' && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) ||
      (ctx.mac && matchesLetter(e, 'i') && e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey))
  ) {
    return 'properties';
  }

  if ((e.key === 'F7' && noMods) || (matchesLetter(e, 'n') && isPrimaryMod && e.shiftKey && !e.altKey)) {
    return 'newFolder';
  }

  if (e.key === 'F4' && noMods && ctx.canEditSingleFile) {
    return 'edit';
  }

  if (ctx.mac && e.key === 'Backspace' && e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && ctx.selectedCount > 0) {
    return 'delete';
  }

  // Browser-address-bar convention (§25): edit the path with the whole thing selected.
  if (
    (matchesLetter(e, 'l') && isPrimaryMod && !e.shiftKey && !e.altKey) ||
    (matchesLetter(e, 'd') && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey)
  ) {
    return 'editPath';
  }

  if (matchesLetter(e, 's') && isPrimaryMod && !e.shiftKey && !e.altKey) {
    return 'selectPattern';
  }

  if (matchesLetter(e, 'a') && isPrimaryMod && e.shiftKey && !e.altKey) {
    return 'invertSelection';
  }

  // On macOS ⌘H stays the application menu's Hide sshs3: there ⌃H and Finder's ⌘⇧. toggle hidden files instead.
  if (ctx.canToggleHidden) {
    const macHiddenKey = ctx.mac && e.metaKey && e.shiftKey && !e.altKey && !e.ctrlKey && e.code === 'Period';
    const ctrlHiddenKey = matchesLetter(e, 'h') && e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey;
    if (macHiddenKey || ctrlHiddenKey) {
      return 'toggleHidden';
    }
  }

  if (matchesLetter(e, 'c') && isPrimaryMod && !e.shiftKey && !e.altKey) {
    return 'copy';
  }

  if (matchesLetter(e, 'x') && isPrimaryMod && !e.shiftKey && !e.altKey) {
    return 'cut';
  }

  if (matchesLetter(e, 'v') && isPrimaryMod && !e.shiftKey && !e.altKey) {
    return 'paste';
  }

  const combo = comboFromKeyboardEvent(e, ctx.mac);
  if (combo === null) return null;
  const binding = (ctx.shortcuts || DEFAULT_SHORTCUTS)['searchInFiles'];
  if (binding) {
    const bindingLower = binding.toLowerCase();
    const comboLower = combo.toLowerCase();
    const normalizedLower = ctx.mac ? comboLower.replace(/^cmd\+/, 'ctrl+') : comboLower;
    if (comboLower === bindingLower || normalizedLower === bindingLower) {
      return 'searchInFiles';
    }
  }

  return null;
}
