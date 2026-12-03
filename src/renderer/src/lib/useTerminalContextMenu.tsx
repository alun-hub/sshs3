import React, { useCallback, useRef, useState } from 'react';
import type { Terminal } from '@xterm/xterm';
import { TerminalContextMenu, type TerminalMenuAction } from '../components/TerminalContextMenu';
import { IS_MAC } from './platform';

/**
 * State and element of a terminal's right-click menu. `actionsRef` is filled by the terminal's setup effect, which owns
 * the copy and paste helpers; `open` and `actionsRef` are stable, so that effect does not have to re-run.
 */
export function useTerminalContextMenu(termRef: React.RefObject<Terminal | null>, historyEnabled: boolean) {
  const [menu, setMenu] = useState<{ x: number; y: number; hasSelection: boolean } | null>(null);
  const actionsRef = useRef<(action: TerminalMenuAction) => void>(() => {});
  const open = useCallback((x: number, y: number, hasSelection: boolean) => setMenu({ x, y, hasSelection }), []);
  const close = useCallback(() => {
    setMenu(null);
    termRef.current?.focus();
  }, [termRef]);
  const element = menu && (
    <TerminalContextMenu
      {...menu}
      historyEnabled={historyEnabled}
      isMac={IS_MAC}
      onAction={(action) => {
        setMenu(null);
        if (action !== 'history') termRef.current?.focus();
        actionsRef.current(action);
      }}
      onClose={close}
    />
  );
  return { element, open, actionsRef };
}
