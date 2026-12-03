import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ClipboardCopy, ClipboardPaste, History, TextSelect } from 'lucide-react';

export type TerminalMenuAction = 'copy' | 'paste' | 'selectAll' | 'history';

export interface TerminalContextMenuProps {
  /** Screen position the menu opens at (viewport coordinates). */
  x: number;
  y: number;
  hasSelection: boolean;
  /** The clipboard history exists only while "copy on select" is on. */
  historyEnabled: boolean;
  isMac: boolean;
  onAction: (action: TerminalMenuAction) => void;
  onClose: () => void;
}

const itemClass =
  'flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left text-xs text-txt-primary hover:bg-app-surface-hover focus:bg-app-surface-hover focus:outline-none transition-colors disabled:cursor-not-allowed disabled:opacity-50';

/** Right-click menu of a terminal: copy, paste, select all and, with "copy on select", the clipboard history. */
export const TerminalContextMenu: React.FC<TerminalContextMenuProps> = ({ x, y, hasSelection, historyEnabled, isMac, onAction, onClose }) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: x, top: y });

  // Keep the menu inside the window.
  useLayoutEffect(() => {
    const rect = menuRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPosition({
      left: Math.max(4, Math.min(x, window.innerWidth - rect.width - 4)),
      top: Math.max(4, Math.min(y, window.innerHeight - rect.height - 4)),
    });
  }, [x, y]);

  useEffect(() => {
    menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }, []);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [onClose]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    // Like a native menu: Tab leaves it, so it cannot stay open over the terminal with the focus somewhere else.
    if (e.key === 'Tab') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
    if (items.length === 0) return;
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'ArrowDown' ? (index + 1) % items.length : index <= 0 ? items.length - 1 : index - 1;
    items[next].focus();
  };

  const item = (action: TerminalMenuAction, label: string, icon: React.ReactNode, hint?: string, disabled = false) => (
    <button role="menuitem" type="button" disabled={disabled} data-testid={`terminal-menu-${action}`} onClick={() => onAction(action)} className={itemClass}>
      <span className="flex items-center gap-2">
        {icon}
        {label}
      </span>
      {hint && <span className="text-txt-muted">{hint}</span>}
    </button>
  );
  const icon = 'h-3.5 w-3.5 text-txt-muted';
  const mod = isMac ? '⇧⌘' : 'Ctrl+Shift+';

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label="Terminal actions"
      data-testid="terminal-context-menu"
      onKeyDown={onKeyDown}
      style={{ position: 'fixed', left: position.left, top: position.top }}
      className="z-50 min-w-[210px] whitespace-nowrap rounded-xl border border-border-subtle bg-app-card p-1 shadow-2xl"
    >
      {item('copy', 'Copy', <ClipboardCopy className={icon} />, `${mod}C`, !hasSelection)}
      {item('paste', 'Paste', <ClipboardPaste className={icon} />, `${mod}V`)}
      {item('selectAll', 'Select all', <TextSelect className={icon} />)}
      {historyEnabled && item('history', 'Clipboard history…', <History className={icon} />)}
    </div>
  );
};
