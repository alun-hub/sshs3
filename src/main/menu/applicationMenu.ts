import type { MenuItemConstructorOptions } from 'electron';

/**
 * The application menu, or null for none. Windows and Linux have no menu bar. macOS needs one: without it Cmd+Q, Cmd+H
 * and the clipboard shortcuts do nothing. There is deliberately no File or View menu, so keys such as Cmd+W and the
 * zoom keys stay with the app's own shortcuts.
 */
export function applicationMenuTemplate(platform: NodeJS.Platform): MenuItemConstructorOptions[] | null {
  if (platform !== 'darwin') return null;
  return [
    { role: 'appMenu' },
    { role: 'editMenu' },
    // The standard Window menu plus Enter Full Screen (⌃⌘F), which a Mac app has in its View or Window menu.
    {
      role: 'windowMenu',
      submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'togglefullscreen' }, { type: 'separator' }, { role: 'front' }],
    },
  ];
}
