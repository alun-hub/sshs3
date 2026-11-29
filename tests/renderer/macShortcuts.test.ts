import { describe, it, expect } from 'vitest';
import {
  activeMacExtras,
  MAC_EXTRA_SHORTCUTS,
  macExtraActionFor,
  macShortcutLabel,
} from '../../src/renderer/src/lib/macShortcuts';
import { comboFromKeyboardEvent, formatShortcut, getShortcutLabel } from '../../src/renderer/src/lib/shortcuts';
import { DEFAULT_SHORTCUTS } from '../../src/shared/types/settings';

const key = (k: string, code: string, mods: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey', boolean>>) => ({
  key: k,
  code,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe('macShortcutLabel', () => {
  it("shows a binding's Ctrl as ⌘, in Apple's modifier order", () => {
    expect(macShortcutLabel('Ctrl+Shift+T')).toBe('⇧⌘T');
    expect(macShortcutLabel('Ctrl+Alt+Shift+F')).toBe('⌥⇧⌘F');
    expect(macShortcutLabel('Ctrl+,')).toBe('⌘,');
    expect(macShortcutLabel('Ctrl++')).toBe('⌘+');
    expect(macShortcutLabel('Ctrl+Shift+Left')).toBe('⇧⌘←');
    expect(macShortcutLabel('Cmd+Shift+Enter')).toBe('⇧⌘↩');
  });

  it('keeps Ctrl for Tab, since ⌘Tab belongs to the system, and when ⌘ is there too', () => {
    expect(macShortcutLabel('Ctrl+Tab')).toBe('⌃⇥');
    expect(macShortcutLabel('Ctrl+Shift+Tab')).toBe('⌃⇧⇥');
    expect(macShortcutLabel('Ctrl+Cmd+F')).toBe('⌃⌘F');
  });

  it('keeps Ctrl where the system takes the ⌘ form, so the label names a key that works', () => {
    expect(macShortcutLabel('Ctrl+Space')).toBe('⌃Space');
    expect(macShortcutLabel('Ctrl+Shift+Z')).toBe('⇧⌘Z');
    expect(macShortcutLabel('Ctrl+Shift+H')).toBe('⇧⌘H');
    expect(macShortcutLabel('Ctrl+Alt+Shift+W')).toBe('⌥⇧⌘W');
  });

  it('formats only on a Mac', () => {
    expect(formatShortcut('Ctrl+Shift+T', true)).toBe('⇧⌘T');
    expect(formatShortcut('Ctrl+Shift+T', false)).toBe('Ctrl+Shift+T');
  });
});

describe('Mac extra shortcuts', () => {
  it('belong to real actions and never take a default binding', () => {
    const defaults = new Set(Object.values(DEFAULT_SHORTCUTS).map((k) => k.toLowerCase().replace(/^ctrl\+/, 'cmd+')));
    for (const [actionId, extras] of Object.entries(MAC_EXTRA_SHORTCUTS)) {
      expect(DEFAULT_SHORTCUTS[actionId], actionId).toBeDefined();
      for (const extra of extras) expect(defaults.has(extra.toLowerCase()), extra).toBe(false);
    }
  });

  it('are found by the combo a keypress produces', () => {
    const combo = (e: ReturnType<typeof key>) => comboFromKeyboardEvent(e, true)!;
    expect(macExtraActionFor(combo(key('t', 'KeyT', { metaKey: true })), undefined)).toBe('newTerminal');
    expect(macExtraActionFor(combo(key('w', 'KeyW', { metaKey: true })), undefined)).toBe('closeTab');
    expect(macExtraActionFor(combo(key('ArrowRight', 'ArrowRight', { metaKey: true, altKey: true })), undefined)).toBe('nextTab');
    expect(macExtraActionFor(combo(key('{', 'BracketLeft', { metaKey: true, shiftKey: true })), undefined)).toBe('prevTab');
    expect(macExtraActionFor(combo(key('Enter', 'Enter', { metaKey: true, shiftKey: true })), undefined)).toBe('zoomPane');
    expect(macExtraActionFor(combo(key('t', 'KeyT', { ctrlKey: true })), undefined)).toBeNull();
  });

  it('stop once the user rebinds the action', () => {
    expect(activeMacExtras('closeTab', { closeTab: DEFAULT_SHORTCUTS.closeTab })).toEqual(['Cmd+W']);
    expect(activeMacExtras('closeTab', { closeTab: 'Ctrl+Alt+Q' })).toEqual([]);
    expect(macExtraActionFor('Cmd+W', { closeTab: 'Ctrl+Alt+Q' })).toBeNull();
  });

  it('are what a label shows on a Mac, and only there', () => {
    expect(getShortcutLabel('newTerminal', undefined, true)).toBe('⌘T');
    expect(getShortcutLabel('nextTab', undefined, true)).toBe('⌥⌘→');
    expect(getShortcutLabel('openSettings', undefined, true)).toBe('⌘,');
    expect(getShortcutLabel('newTerminal', { newTerminal: 'Ctrl+Alt+T' }, true)).toBe('⌥⌘T');
    expect(getShortcutLabel('newTerminal', undefined, false)).toBe('Ctrl+Shift+T');
    expect(getShortcutLabel('zoomPane', undefined, true)).toBe('⇧⌘↩');
    expect(getShortcutLabel('zoomPane', { zoomPane: 'Ctrl+Shift+Z' }, true)).toBe('⇧⌘↩');
  });
});

describe('comboFromKeyboardEvent with ⌥ on a Mac', () => {
  it('names the physical key, not the character ⌥ makes of it', () => {
    expect(comboFromKeyboardEvent(key('Ï', 'KeyF', { metaKey: true, altKey: true, shiftKey: true }), true)).toBe(
      'Cmd+Alt+Shift+F'
    );
    expect(comboFromKeyboardEvent(key('ƒ', 'KeyF', { ctrlKey: true, altKey: true }), true)).toBe('Ctrl+Alt+F');
    expect(comboFromKeyboardEvent(key('@', 'Digit2', { metaKey: true, altKey: true }), true)).toBe('Cmd+Alt+2');
  });

  it("keeps a letter ⌥ didn't change, and leaves other platforms alone", () => {
    expect(comboFromKeyboardEvent(key('F', 'KeyF', { ctrlKey: true, altKey: true, shiftKey: true }), true)).toBe(
      'Ctrl+Alt+Shift+F'
    );
    expect(comboFromKeyboardEvent(key('ƒ', 'KeyF', { ctrlKey: true, altKey: true }), false)).toBe('Ctrl+Alt+Ƒ');
  });
});
