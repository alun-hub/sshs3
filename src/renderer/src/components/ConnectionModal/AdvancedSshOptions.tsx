import React, { useEffect, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight } from 'lucide-react';
import type { SSHConnectionConfig } from '@shared/types/ssh';

interface AdvancedSshOptionsProps {
  config: Pick<
    SSHConnectionConfig,
    'forwardAgent' | 'compression' | 'x11Forwarding' | 'x11Display' | 'serverAliveInterval' | 'ciphers' | 'kexAlgorithms' | 'macs'
  >;
  update: <K extends keyof SSHConnectionConfig>(key: K, value: SSHConnectionConfig[K]) => void;
  /** When false, renders the fields expanded directly (used inside the dedicated Advanced section). */
  collapsible?: boolean;
}

/**
 * "Advanced SSH Options" section of the SSH profile form: agent forwarding,
 * compression, X11 forwarding with local display detection, ServerAliveInterval, and custom
 * ciphers / KEX / MACs.
 */
export const AdvancedSshOptions: React.FC<AdvancedSshOptionsProps> = ({ config, update, collapsible = true }) => {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [x11ServerStatus, setX11ServerStatus] = useState<{ running: boolean; display: string; platform?: string } | null>(null);

  useEffect(() => {
    if (!config.x11Forwarding) {
      setX11ServerStatus(null);
      return;
    }
    let active = true;
    void window.multissh?.checkX11Server?.(config.x11Display).then((res) => {
      if (active) {
        setX11ServerStatus(res);
      }
    });
    return () => {
      active = false;
    };
  }, [config.x11Forwarding, config.x11Display]);

  const showContent = !collapsible || advancedOpen;

  return (
    <div className="rounded-lg border border-border-subtle bg-app-surface-subtle">
      {collapsible && (
        <button
          type="button"
          aria-expanded={advancedOpen}
          onClick={() => setAdvancedOpen((o) => !o)}
          className="flex w-full items-center justify-between p-2.5 text-xs font-medium text-txt-secondary hover:bg-app-surface-hover hover:text-txt-primary transition-colors"
        >
          <span>Advanced SSH Options (Agent Forwarding, Compression, KeepAlive, Ciphers, KEX, MACs)</span>
          {advancedOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </button>
      )}

      {showContent && (
        <div className={`${collapsible ? 'border-t border-divider ' : ''}p-3 space-y-3 text-xs`}>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-txt-primary">
              <input
                type="checkbox"
                checked={config.forwardAgent ?? false}
                onChange={(e) => update('forwardAgent', e.target.checked)}
                className="rounded border-border-subtle bg-app-input text-sky-600 focus:ring-sky-500"
              />
              <span>Forward SSH Agent (-A)</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-txt-primary">
              <input
                type="checkbox"
                checked={config.compression ?? false}
                onChange={(e) => update('compression', e.target.checked)}
                className="rounded border-border-subtle bg-app-input text-sky-600 focus:ring-sky-500"
              />
              <span>Enable Compression</span>
            </label>

            {config.forwardAgent && (
              <div className="col-span-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-2xs text-amber-300 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" />
                <div>
                  <span className="font-semibold block">Security Advisory: SSH Agent Forwarding</span>
                  Agent forwarding allows anyone with root/administrator access on the remote server to access your local SSH keys while the session is active. Only enable this on servers you completely trust.
                </div>
              </div>
            )}

            <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-txt-primary col-span-2">
              <input
                type="checkbox"
                checked={config.x11Forwarding ?? false}
                onChange={(e) => update('x11Forwarding', e.target.checked)}
                className="rounded border-border-subtle bg-app-input text-sky-600 focus:ring-sky-500"
              />
              <span>Forward X11 GUI (-Y)</span>
            </label>
          </div>

          {config.x11Forwarding && (
            <div className="rounded-lg border border-border-subtle bg-app-surface/50 p-2.5 space-y-2">
              <label className="flex flex-col gap-1 text-txt-secondary">
                <span>X11 Display Location (default: 127.0.0.1:0.0 or :0)</span>
                <input
                  value={config.x11Display ?? ''}
                  onChange={(e) => update('x11Display', e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  className="rounded-lg border border-border-subtle bg-app-input px-2.5 py-1 text-xs text-txt-primary outline-none focus:border-sky-500 font-mono"
                  placeholder="127.0.0.1:0.0"
                />
              </label>
              {x11ServerStatus && (
                <div className="flex items-center gap-1.5 text-xs">
                  {x11ServerStatus.running ? (
                    <span className="text-emerald-400">
                      ✓ Local X11 server detected on {x11ServerStatus.display}
                    </span>
                  ) : (
                    <span className="text-amber-400">
                      {x11ServerStatus.platform === 'linux'
                        ? `⚠ No local X11 server listening on ${x11ServerStatus.display}. Ensure an X11 or Xwayland session is active.`
                        : x11ServerStatus.platform === 'darwin'
                          ? `⚠ No local X11 server found on ${x11ServerStatus.display}. Install XQuartz (xquartz.org), then log out and back in once.`
                          : `⚠ No local X11 server listening on ${x11ServerStatus.display}. Start an X server (e.g. VcXsrv, Xming, or WSLg) on Windows.`}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-txt-secondary">
              ServerAliveInterval (sec)
              <input
                type="number"
                min={0}
                max={3600}
                value={config.serverAliveInterval ?? 60}
                onChange={(e) => update('serverAliveInterval', parseInt(e.target.value, 10) || 0)}
                className="rounded-lg border border-border-subtle bg-app-input px-2.5 py-1 text-xs text-txt-primary outline-none focus:border-sky-500 font-mono"
              />
            </label>
          </div>

          <div className="space-y-2">
            <label className="flex flex-col gap-1 text-txt-secondary">
              Custom Ciphers (comma-separated, empty = defaults)
              <input
                value={config.ciphers ?? ''}
                onChange={(e) => update('ciphers', e.target.value)}
                autoComplete="off"
                spellCheck={false}
                className="rounded-lg border border-border-subtle bg-app-input px-2.5 py-1 text-xs text-txt-primary outline-none focus:border-sky-500 font-mono"
                placeholder="chacha20-poly1305@openssh.com,aes128-gcm@openssh.com"
              />
            </label>

            <label className="flex flex-col gap-1 text-txt-secondary">
              Custom KEX Algorithms (comma-separated, empty = defaults)
              <input
                value={config.kexAlgorithms ?? ''}
                onChange={(e) => update('kexAlgorithms', e.target.value)}
                autoComplete="off"
                spellCheck={false}
                className="rounded-lg border border-border-subtle bg-app-input px-2.5 py-1 text-xs text-txt-primary outline-none focus:border-sky-500 font-mono"
                placeholder="curve25519-sha256,ecdh-sha2-nistp256"
              />
            </label>

            <label className="flex flex-col gap-1 text-txt-secondary">
              Custom MACs (comma-separated, empty = defaults)
              <input
                value={config.macs ?? ''}
                onChange={(e) => update('macs', e.target.value)}
                autoComplete="off"
                spellCheck={false}
                placeholder="e.g. hmac-sha2-256,hmac-sha1"
                className="rounded-lg border border-border-subtle bg-app-input px-2 py-1 text-xs text-txt-primary outline-none focus:border-sky-500 font-mono"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
};
