import React, { useEffect, useRef } from 'react';
import { Shield, Terminal } from 'lucide-react';
import type { LocalShellType } from '@shared/types/ssh';
import { describeIpcError } from '../lib/format';
import { FOCUSABLE_OVERLAY_SELECTOR, isElementVisible, navigateInOverlay, type NavigationDirection } from '../lib/spatialNavigation';

const SHELL_BUTTON_CLASS =
  'border border-border-subtle px-3 py-1 text-xs font-medium text-txt-secondary hover:bg-app-surface-hover transition-colors';

/** A Windows shell button; the shield next to it starts the same shell as administrator (UAC, separate window). */
const WindowsShellButton: React.FC<{
  label: string;
  title?: string;
  shell: 'cmd' | 'powershell' | 'pwsh';
  onOpen: (shellType?: LocalShellType) => void;
}> = ({ label, title, shell, onOpen }) => {
  const [error, setError] = React.useState<string | null>(null);
  const openElevated = (): void => {
    setError(null);
    void window.multissh
      ?.openElevatedShell?.(shell)
      .catch((err: unknown) => setError(describeIpcError(err, 'Could not start the elevated shell')));
  };
  return (
    <span className="inline-flex flex-col items-center">
      <span className="inline-flex">
        <button type="button" onClick={() => onOpen(shell)} title={title} className={`${SHELL_BUTTON_CLASS} rounded-l-lg`}>
          {label}
        </button>
        <button
          type="button"
          onClick={openElevated}
          title={`Open ${label} as administrator (UAC prompt, separate window)`}
          aria-label={`Open ${label} as administrator`}
          className={`${SHELL_BUTTON_CLASS} -ml-px rounded-r-lg px-1.5`}
        >
          <Shield className="h-3.5 w-3.5" />
        </button>
      </span>
      {error && <span role="alert" className="mt-0.5 max-w-48 text-center text-2xs text-red-400">{error}</span>}
    </span>
  );
};

/** Buttons for launching a local shell (no SSH connection) in a pane. */
export const LocalTerminalButtons: React.FC<{
  platform: string;
  onOpen: (shellType?: LocalShellType, wslDistro?: string) => void;
}> = ({ platform, onOpen }) => {
  const [pwshAvailable, setPwshAvailable] = React.useState(false);
  const [wslAvailable, setWslAvailable] = React.useState(false);
  const [wslDistros, setWslDistros] = React.useState<string[]>([]);

  React.useEffect(() => {
    if (platform !== 'win32') return;
    void window.multissh?.detectLocalShells?.().then((res) => {
      setPwshAvailable(Boolean(res?.pwsh));
      setWslAvailable(Boolean(res?.wsl));
      setWslDistros(res?.wslDistros || []);
    });
  }, [platform]);

  if (platform !== 'win32') {
    return (
      <button
        type="button"
        data-testid="open-local-terminal-btn"
        onClick={() => onOpen()}
        className="rounded-lg border border-border-subtle px-3 py-1 text-xs font-medium text-txt-secondary hover:bg-app-surface-hover transition-colors"
      >
        Open Local Terminal
      </button>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5">
      <WindowsShellButton label="Command Prompt" shell="cmd" onOpen={onOpen} />
      <WindowsShellButton label="PowerShell" shell="powershell" onOpen={onOpen} />
      {pwshAvailable && (
        <WindowsShellButton label="PowerShell 7" title="PowerShell 7+ (pwsh.exe)" shell="pwsh" onOpen={onOpen} />
      )}
      {wslAvailable &&
        (wslDistros.length > 1 ? (
          wslDistros.map((distro) => (
            <button
              key={distro}
              type="button"
              onClick={() => onOpen('wsl', distro)}
              title={`Windows Subsystem for Linux (${distro})`}
              className="rounded-lg border border-border-subtle px-3 py-1 text-xs font-medium text-txt-secondary hover:bg-app-surface-hover transition-colors"
            >
              {distro}
            </button>
          ))
        ) : (
          <button
            type="button"
            onClick={() => onOpen('wsl', wslDistros[0])}
            title={
              wslDistros[0]
                ? `Windows Subsystem for Linux (${wslDistros[0]})`
                : 'Windows Subsystem for Linux (wsl.exe)'
            }
            className="rounded-lg border border-border-subtle px-3 py-1 text-xs font-medium text-txt-secondary hover:bg-app-surface-hover transition-colors"
          >
            {wslDistros[0] ? `WSL (${wslDistros[0]})` : 'WSL'}
          </button>
        ))}
    </div>
  );
};

export interface UnconnectedPanePlaceholderProps {
  leafId: string;
  isSole: boolean;
  isActive: boolean;
  platform: string;
  onChangeConnection: (paneId: string) => void;
  onOpenLocalTerminal: (paneId: string, shellType?: LocalShellType, wslDistro?: string) => void;
  onNavigateToTabBar?: () => void;
  /** The connection of the pane this one was split from: offered first, so Enter repeats it. */
  suggestion?: { name: string; onConnect: () => void };
}

export const UnconnectedPanePlaceholder: React.FC<UnconnectedPanePlaceholderProps> = ({
  leafId,
  isSole,
  isActive,
  platform,
  onChangeConnection,
  onOpenLocalTerminal,
  onNavigateToTabBar,
  suggestion,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const primaryButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (isActive) {
      const timer = setTimeout(() => {
        const container = containerRef.current;
        const active = document.activeElement;
        if (active && active !== container && (container?.contains(active) || active.closest('[aria-modal="true"]'))) return;
        primaryButtonRef.current?.focus();
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [isActive]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const dir: NavigationDirection =
        e.key === 'ArrowDown' ? 'down' : e.key === 'ArrowUp' ? 'up' : e.key === 'ArrowLeft' ? 'left' : 'right';

      if (dir === 'up' && isSole && containerRef.current) {
        const candidates = Array.from(
          containerRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_OVERLAY_SELECTOR)
        ).filter(isElementVisible);
        const active = document.activeElement as HTMLElement | null;
        if (active && (candidates[0] === active || active === primaryButtonRef.current) && onNavigateToTabBar) {
          onNavigateToTabBar();
          return;
        }
      }

      if (containerRef.current) {
        navigateInOverlay(containerRef.current, dir);
      }
    } else if (e.key === 'Escape') {
      if (isSole && onNavigateToTabBar) {
        e.preventDefault();
        onNavigateToTabBar();
      }
    }
  };

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      data-testid={`unconnected-pane-${leafId}`}
      onKeyDown={handleKeyDown}
      className={`flex h-full flex-1 flex-col items-center justify-center ${
        isSole ? 'gap-3' : 'gap-2'
      } bg-app text-txt-muted outline-none select-none`}
    >
      <Terminal className={isSole ? 'h-10 w-10 text-txt-muted' : 'h-7 w-7 text-txt-muted'} />
      <p className={isSole ? 'text-sm text-txt-secondary' : 'text-xs text-txt-secondary'}>
        {isSole ? 'No connection selected for this tab' : 'No connection selected'}
      </p>
      {suggestion && (
        <button
          ref={primaryButtonRef}
          type="button"
          data-testid="connect-split-source-btn"
          title={`Connect to ${suggestion.name}`}
          onClick={suggestion.onConnect}
          className="max-w-[90%] truncate rounded-lg bg-sky-600 px-3 py-1 text-xs font-medium text-white hover:bg-sky-500 shadow-sm transition-colors"
        >
          Connect to {suggestion.name}
        </button>
      )}
      <button
        ref={suggestion ? undefined : primaryButtonRef}
        type="button"
        data-testid="select-ssh-connection-btn"
        onClick={() => onChangeConnection(leafId)}
        className={
          suggestion
            ? 'rounded-lg border border-border-subtle px-3 py-1 text-xs font-medium text-txt-secondary hover:bg-app-surface-hover transition-colors'
            : `rounded-lg bg-sky-600 ${
                isSole ? 'px-3.5 py-1.5' : 'px-3 py-1'
              } text-xs font-medium text-white hover:bg-sky-500 shadow-sm transition-colors`
        }
      >
        Select SSH Connection
      </button>
      <LocalTerminalButtons
        platform={platform}
        onOpen={(shellType, wslDistro) => onOpenLocalTerminal(leafId, shellType, wslDistro)}
      />
    </div>
  );
};
