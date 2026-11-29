/**
 * Keyboard shortcuts on macOS.
 *
 * The stored bindings are the same on every platform ("Ctrl+Shift+T"). On a Mac the app also accepts ⌘ wherever a
 * binding says Ctrl (see useAppKeyboard), because there Ctrl belongs to the terminal and ⌘ to the app. On top of that,
 * a Mac user expects the keys of Terminal.app, iTerm2 and Safari (⌘T, ⌘W, ⌘D …): those are the extra bindings below.
 * They only apply while the action still has its default binding, and never to keys the user bound themselves.
 */
import { DEFAULT_SHORTCUTS } from '@shared/types/settings';

/**
 * The extra Mac keys of each action, the first one being the one labels show. Each is free on a Mac: Electron's menus
 * use ⌘Q/H/M/Z/X/C/V/A and ⌘⇧Z, the system ⌘Tab, ⌘` and ⌘Space.
 */
export const MAC_EXTRA_SHORTCUTS: Readonly<Record<string, readonly string[]>> = {
  newTerminal: ['Cmd+T'],
  closeTab: ['Cmd+W'],
  newWindow: ['Cmd+N'],
  // ⌥⌘←/→ as in Safari and Chrome, on every keyboard layout; ⌘⇧[ and ⌘⇧] as in Terminal.app, where the layout has them.
  nextTab: ['Cmd+Alt+Right', 'Cmd+Shift+]'],
  prevTab: ['Cmd+Alt+Left', 'Cmd+Shift+['],
  splitVertical: ['Cmd+D'],
  // ⌘⇧Z is Redo in the Edit menu, which takes the keys before the page sees them; ⌘⇧↩ is iTerm2's key for this.
  zoomPane: ['Cmd+Shift+Enter'],
  terminalSearch: ['Cmd+F'],
};

function isDefaultBinding(actionId: string, shortcuts: Record<string, string> | undefined): boolean {
  const binding = shortcuts?.[actionId];
  return !binding || binding === DEFAULT_SHORTCUTS[actionId];
}

/** The extra Mac keys that are live for an action: none once the user has rebound it. */
export function activeMacExtras(actionId: string, shortcuts: Record<string, string> | undefined): readonly string[] {
  return isDefaultBinding(actionId, shortcuts) ? (MAC_EXTRA_SHORTCUTS[actionId] ?? []) : [];
}

/** The action whose extra Mac key `combo` (from comboFromKeyboardEvent) is, or null. */
export function macExtraActionFor(combo: string, shortcuts: Record<string, string> | undefined): string | null {
  const wanted = combo.toLowerCase();
  for (const actionId of Object.keys(MAC_EXTRA_SHORTCUTS)) {
    if (activeMacExtras(actionId, shortcuts).some((keys) => keys.toLowerCase() === wanted)) return actionId;
  }
  return null;
}

const MAC_KEY_SYMBOLS: Record<string, string> = {
  Up: '↑',
  Down: '↓',
  Left: '←',
  Right: '→',
  Enter: '↩',
  Tab: '⇥',
  Escape: '⎋',
  Backspace: '⌫',
  Delete: '⌦',
  Space: 'Space',
};

/**
 * ⌘ combos that never reach the page on a Mac: the application menu's (applicationMenu.ts: Edit, Hide, Quit,
 * Minimize) and the system's ⌘Tab. A binding on their Ctrl form only works with Ctrl there.
 */
const MAC_TAKEN_CMD_COMBOS = new Set([
  'cmd+z',
  'cmd+shift+z',
  'cmd+x',
  'cmd+c',
  'cmd+v',
  'cmd+a',
  'cmd+alt+shift+v',
  'cmd+h',
  'cmd+alt+h',
  'cmd+q',
  'cmd+m',
  'cmd+tab',
  'cmd+shift+tab',
]);

/**
 * A combo as a Mac shows it: "Ctrl+Shift+T" → "⇧⌘T", in Apple's modifier order ⌃⌥⇧⌘. A binding's Ctrl is shown as ⌘,
 * since ⌘ is what a Mac user presses for it, except where the menu or the system takes the ⌘ form (⇧⌘Z is Redo,
 * ⌘Tab switches apps): there it stays ⌃, the key that works.
 */
export function macShortcutLabel(keys: string): string {
  // The key is the last part; it may itself be "+" ("Ctrl++").
  const plusKey = keys.endsWith('++');
  const parts = (plusKey ? keys.slice(0, -2) : keys).split('+').filter(Boolean);
  const key = plusKey ? '+' : (parts.pop() ?? '');
  const mods = new Set(parts.map((p) => p.toLowerCase()));
  const cmdForm = ['cmd', ...['alt', 'shift'].filter((m) => mods.has(m)), key.toLowerCase()].join('+');
  if (mods.has('ctrl') && !mods.has('cmd') && !MAC_TAKEN_CMD_COMBOS.has(cmdForm)) {
    mods.delete('ctrl');
    mods.add('cmd');
  }
  const symbols = [
    mods.has('ctrl') ? '⌃' : '',
    mods.has('alt') ? '⌥' : '',
    mods.has('shift') ? '⇧' : '',
    mods.has('cmd') ? '⌘' : '',
  ].join('');
  return symbols + (MAC_KEY_SYMBOLS[key] ?? key);
}
