// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createElement } from 'react';
import { cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';

vi.mock('../../src/renderer/src/lib/platform', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/renderer/src/lib/platform')>()),
  IS_MAC: true,
}));

import { LandingView } from '../../src/renderer/src/components/LandingView';
import { useAppKeyboard, type AppKeyboardContext } from '../../src/renderer/src/lib/useAppKeyboard';
import { DEFAULT_SETTINGS } from '../../src/shared/types/settings';

function setup(shortcuts: Record<string, string> = {}) {
  const ctx = {
    tabs: [
      { id: 'a', type: 'terminal', title: 'A' },
      { id: 'b', type: 'terminal', title: 'B' },
    ],
    activeTabId: 'a',
    tabBarFocused: false,
    anyTopLevelModalOpen: false,
    settings: { ...DEFAULT_SETTINGS, shortcuts: { ...DEFAULT_SETTINGS.shortcuts, ...shortcuts } },
    setActiveTabId: vi.fn(),
    setTabBarFocused: vi.fn(),
    setSettings: vi.fn(),
    setProfilesModalOpen: vi.fn(),
    setSettingsModalOpen: vi.fn(),
    setGlobalSearchOpen: vi.fn(),
    openTopLevelModal: vi.fn((open: () => void) => open()),
    handleNewTab: vi.fn(),
    handleCloseTab: vi.fn(),
    handleMoveTabToNewWindow: vi.fn(),
    handleSplitPane: vi.fn(),
    handleClosePane: vi.fn(),
    handleToggleZoom: vi.fn(),
    handleSelectPane: vi.fn(),
    handleOpenPaneSftp: vi.fn(),
    openShortcutsHelp: vi.fn(),
    focusActiveTabContent: vi.fn(),
  } as unknown as AppKeyboardContext;
  renderHook(() => useAppKeyboard(ctx));
  return ctx;
}

function press(init: KeyboardEventInit, target: EventTarget = document.body): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
}

describe('app shortcuts on macOS', () => {
  afterEach(() => {
    cleanup();
    document.body.innerHTML = '';
  });

  it('starts app-wide actions from a text field only when the field allows it', () => {
    const ctx = setup();
    const plain = document.body.appendChild(document.createElement('input'));
    const marked = document.body.appendChild(document.createElement('input'));
    marked.dataset.globalShortcuts = 'true';

    press({ key: 't', code: 'KeyT', metaKey: true }, plain);
    expect(ctx.handleNewTab).not.toHaveBeenCalled();
    press({ key: 't', code: 'KeyT', metaKey: true }, marked);
    expect(ctx.handleNewTab).toHaveBeenCalledWith('terminal');
    // Acts on the tab, not app-wide.
    press({ key: 'w', code: 'KeyW', metaKey: true }, marked);
    expect(ctx.handleCloseTab).not.toHaveBeenCalled();
  });

  it("answers to a Mac's own keys", () => {
    const ctx = setup();
    press({ key: 'w', code: 'KeyW', metaKey: true });
    expect(ctx.handleCloseTab).toHaveBeenCalledWith('a');
    press({ key: 'ArrowRight', code: 'ArrowRight', metaKey: true, altKey: true });
    expect(ctx.setActiveTabId).toHaveBeenCalledWith('b');
    press({ key: 'd', code: 'KeyD', metaKey: true });
    expect(ctx.handleSplitPane).toHaveBeenCalledWith('a', 'row');
  });

  it('still answers to the bindings, with ⌘ or Ctrl, and to ⌥ combos by their physical key', () => {
    const ctx = setup();
    press({ key: 'T', code: 'KeyT', metaKey: true, shiftKey: true });
    press({ key: 'T', code: 'KeyT', ctrlKey: true, shiftKey: true });
    expect(ctx.handleNewTab).toHaveBeenCalledTimes(2);
    press({ key: 'Ï', code: 'KeyF', metaKey: true, altKey: true, shiftKey: true });
    expect(ctx.handleNewTab).toHaveBeenLastCalledWith('filemanager', { remote: true });
  });

  it('leaves a Mac key to the action the user bound it to', () => {
    const ctx = setup({ openSettings: 'Cmd+W' });
    press({ key: 'w', code: 'KeyW', metaKey: true });
    expect(ctx.handleCloseTab).not.toHaveBeenCalled();
    expect(ctx.setSettingsModalOpen).toHaveBeenCalledWith(true);
  });

  it('drops the Mac keys of an action the user rebound', () => {
    const ctx = setup({ closeTab: 'Ctrl+Alt+Q' });
    const e = press({ key: 'w', code: 'KeyW', metaKey: true });
    expect(ctx.handleCloseTab).not.toHaveBeenCalled();
    expect(e.defaultPrevented).toBe(false);
  });

  it.each(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'])(
    'leaves ⌘⇧%s to the quick connect field, where it selects text, but navigates with Ctrl',
    (key) => {
      const ctx = setup();
      ctx.tabs = [];
      const onNavigateToTabBar = vi.fn();
      const noop = vi.fn();
      render(
        createElement(LandingView, {
          recentSSH: [],
          onConnectRecentSSH: noop,
          onConnectSFTP: noop,
          onQuickConnectSSH: noop,
          onQuickStartTerminal: noop,
          onNewTab: noop,
          onOpenProfiles: noop,
          onNewProfile: noop,
          onOpenSyncBootstrap: noop,
          onNavigateToTabBar,
        })
      );
      const input = screen.getByRole<HTMLInputElement>('combobox', { name: 'Quick connect or search saved profiles' });
      fireEvent.change(input, { target: { value: 'alun@host' } });
      input.focus();
      input.setSelectionRange(9, 9);

      expect(press({ key, code: key, metaKey: true, shiftKey: true }, input).defaultPrevented).toBe(false);
      expect(ctx.setTabBarFocused).not.toHaveBeenCalled();
      expect(onNavigateToTabBar).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(input);

      expect(press({ key, code: key, ctrlKey: true, shiftKey: true }, input).defaultPrevented).toBe(true);
    }
  );

  it('leaves ⌘⇧←/→ to a text field, where it selects to the start or end of the line', () => {
    setup();
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    const e = press({ key: 'ArrowLeft', code: 'ArrowLeft', metaKey: true, shiftKey: true }, input);
    expect(e.defaultPrevented).toBe(false);
  });

  it('leaves nextPane/prevPane free in File Manager tabs while keeping them active in terminal tabs outside xterm', () => {
    // Terminal tab with 2 split panes and focus on document.body (e.g. TabBar) still switches pane
    const termCtx = setup();
    (termCtx.tabs[0] as any).paneTree = {
      type: 'split',
      orientation: 'row',
      children: [
        { type: 'leaf', id: 'p1' },
        { type: 'leaf', id: 'p2' },
      ],
    };
    (termCtx.tabs[0] as any).activePaneId = 'p1';
    const termEvent = press({ key: 'N', code: 'KeyN', ctrlKey: true, shiftKey: true });
    expect(termEvent.defaultPrevented).toBe(true);
    expect(termCtx.handleSelectPane).toHaveBeenCalledWith('a', 'p2');
    cleanup();

    // File Manager tab lets Ctrl+Shift+N, Cmd+Shift+N, and macOS File Manager shortcuts through untouched
    const fmCtx = setup();
    (fmCtx.tabs[0] as any).type = 'filemanager';
    for (const init of [
      { key: 'N', code: 'KeyN', ctrlKey: true, shiftKey: true },
      { key: 'N', code: 'KeyN', metaKey: true, shiftKey: true },
      { key: 'r', code: 'KeyR', metaKey: true },
      { key: 'i', code: 'KeyI', metaKey: true },
      { key: 'Backspace', code: 'Backspace', metaKey: true },
      { key: 'ArrowUp', code: 'ArrowUp', metaKey: true },
      { key: 'ArrowDown', code: 'ArrowDown', metaKey: true },
    ]) {
      const ev = press(init);
      expect(ev.defaultPrevented).toBe(false);
    }
    expect(fmCtx.handleSelectPane).not.toHaveBeenCalled();
  });
});
