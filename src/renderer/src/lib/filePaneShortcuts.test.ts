import { describe, expect, it } from 'vitest';
import { matchFilePaneShortcut, type FilePaneShortcutContext } from './filePaneShortcuts';
import type { ShortcutKeyEventLike } from './shortcuts';

const key = (overrides: Partial<ShortcutKeyEventLike>): ShortcutKeyEventLike => ({
  key: '',
  code: '',
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...overrides,
});

const baseCtx = (overrides: Partial<FilePaneShortcutContext> = {}): FilePaneShortcutContext => ({
  mac: false,
  inDialog: false,
  isInput: false,
  supportsHome: true,
  selectedCount: 1,
  canEditSingleFile: true,
  canToggleHidden: true,
  ...overrides,
});

describe('matchFilePaneShortcut', () => {
  it('returns null for every shortcut when inside a dialog', () => {
    const ctx = baseCtx({ inDialog: true });
    expect(matchFilePaneShortcut(key({ key: 'f', code: 'KeyF', ctrlKey: true }), ctx)).toBeNull();
    expect(matchFilePaneShortcut(key({ key: 'F5' }), ctx)).toBeNull();
    expect(matchFilePaneShortcut(key({ key: 'F7' }), ctx)).toBeNull();
  });

  it('allows Ctrl/Cmd+F and F5 even while an input has focus, but suppresses other shortcuts', () => {
    const winInput = baseCtx({ isInput: true, mac: false });
    const macInput = baseCtx({ isInput: true, mac: true });

    expect(matchFilePaneShortcut(key({ key: 'f', code: 'KeyF', ctrlKey: true }), winInput)).toBe('filter');
    expect(matchFilePaneShortcut(key({ key: 'f', code: 'KeyF', metaKey: true }), macInput)).toBe('filter');
    // On macOS Ctrl+F stays free for native cursor forward in inputs
    expect(matchFilePaneShortcut(key({ key: 'f', code: 'KeyF', ctrlKey: true }), macInput)).toBeNull();
    expect(matchFilePaneShortcut(key({ key: 'F5' }), winInput)).toBe('refresh');
    expect(matchFilePaneShortcut(key({ key: 'r', code: 'KeyR', ctrlKey: true }), winInput)).toBeNull();
    expect(matchFilePaneShortcut(key({ key: 'F7' }), winInput)).toBeNull();
  });

  it('matches refresh, properties, newFolder, edit, home, and parent on Windows/Linux', () => {
    const ctx = baseCtx({ mac: false });

    expect(matchFilePaneShortcut(key({ key: 'r', code: 'KeyR', ctrlKey: true }), ctx)).toBe('refresh');
    expect(matchFilePaneShortcut(key({ key: 'r', code: 'KeyR', metaKey: true }), ctx)).toBeNull();
    expect(matchFilePaneShortcut(key({ key: 'Enter', altKey: true }), ctx)).toBe('properties');
    expect(matchFilePaneShortcut(key({ key: 'Enter', altKey: true }), baseCtx({ selectedCount: 0 }))).toBeNull();
    expect(matchFilePaneShortcut(key({ key: 'F7' }), ctx)).toBe('newFolder');
    expect(matchFilePaneShortcut(key({ key: 'N', code: 'KeyN', ctrlKey: true, shiftKey: true }), ctx)).toBe('newFolder');
    expect(matchFilePaneShortcut(key({ key: 'F4' }), ctx)).toBe('edit');
    expect(matchFilePaneShortcut(key({ key: 'F4' }), baseCtx({ canEditSingleFile: false }))).toBeNull();
    expect(matchFilePaneShortcut(key({ key: 'Home', altKey: true }), ctx)).toBe('home');
    expect(matchFilePaneShortcut(key({ key: 'Home', altKey: true }), baseCtx({ supportsHome: false }))).toBeNull();
    expect(matchFilePaneShortcut(key({ key: 'ArrowUp', altKey: true }), ctx)).toBe('parent');
    expect(matchFilePaneShortcut(key({ key: 'ArrowLeft', altKey: true }), ctx)).toBe('back');
    expect(matchFilePaneShortcut(key({ key: 'ArrowRight', altKey: true }), ctx)).toBe('forward');
  });

  it('matches macOS variants without cross-matching Ctrl/Cmd', () => {
    const ctx = baseCtx({ mac: true });

    expect(matchFilePaneShortcut(key({ key: 'r', code: 'KeyR', metaKey: true }), ctx)).toBe('refresh');
    expect(matchFilePaneShortcut(key({ key: 'r', code: 'KeyR', ctrlKey: true }), ctx)).toBeNull();
    expect(matchFilePaneShortcut(key({ key: 'i', code: 'KeyI', metaKey: true }), ctx)).toBe('properties');
    expect(matchFilePaneShortcut(key({ key: 'Enter', altKey: true }), ctx)).toBeNull();
    expect(matchFilePaneShortcut(key({ key: 'N', code: 'KeyN', metaKey: true, shiftKey: true }), ctx)).toBe('newFolder');
    expect(matchFilePaneShortcut(key({ key: 'F7' }), ctx)).toBe('newFolder');
    expect(matchFilePaneShortcut(key({ key: 'F4' }), ctx)).toBe('edit');
    expect(matchFilePaneShortcut(key({ key: 'Home', altKey: true }), ctx)).toBe('home');
    // Cmd+Shift+H must NOT match home (belongs to global showShortcuts on macOS)
    expect(matchFilePaneShortcut(key({ key: 'H', code: 'KeyH', metaKey: true, shiftKey: true }), ctx)).toBeNull();
    expect(matchFilePaneShortcut(key({ key: 'Backspace', metaKey: true }), ctx)).toBe('delete');
    expect(matchFilePaneShortcut(key({ key: 'Backspace', metaKey: true }), baseCtx({ mac: true, selectedCount: 0 }))).toBeNull();
    expect(matchFilePaneShortcut(key({ key: 'ArrowUp', metaKey: true }), ctx)).toBe('parent');
  });

  it('preserves Cmd+H on macOS for Hide App while supporting Ctrl+H and Cmd+Shift+. for hidden files', () => {
    const mac = baseCtx({ mac: true });
    expect(matchFilePaneShortcut(key({ key: 'h', code: 'KeyH', metaKey: true }), mac)).toBeNull();
    expect(matchFilePaneShortcut(key({ key: 'h', code: 'KeyH', ctrlKey: true }), mac)).toBe('toggleHidden');
    expect(matchFilePaneShortcut(key({ key: '>', code: 'Period', metaKey: true, shiftKey: true }), mac)).toBe('toggleHidden');
  });

  it('handles Caps Lock and non-Latin layouts for letter shortcuts including Alt+D and Ctrl+Shift+A', () => {
    const ctx = baseCtx({ mac: false });
    expect(matchFilePaneShortcut(key({ key: 'L', code: 'KeyL', ctrlKey: true }), ctx)).toBe('editPath');
    expect(matchFilePaneShortcut(key({ key: 'D', code: 'KeyD', altKey: true }), ctx)).toBe('editPath');
    expect(matchFilePaneShortcut(key({ key: 'С', code: 'KeyC', ctrlKey: true }), ctx)).toBe('copy');
    expect(matchFilePaneShortcut(key({ key: 'Ч', code: 'KeyX', ctrlKey: true }), ctx)).toBe('cut');
    expect(matchFilePaneShortcut(key({ key: 'М', code: 'KeyV', ctrlKey: true }), ctx)).toBe('paste');
    expect(matchFilePaneShortcut(key({ key: 'Ф', code: 'KeyA', ctrlKey: true, shiftKey: true }), ctx)).toBe('invertSelection');
    expect(matchFilePaneShortcut(key({ key: 'K', code: 'KeyK', ctrlKey: true, shiftKey: true }), ctx)).toBe('searchInFiles');
    expect(matchFilePaneShortcut(key({ key: 'K', code: 'KeyK', metaKey: true, shiftKey: true }), baseCtx({ mac: true }))).toBe('searchInFiles');
  });
});
