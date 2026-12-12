import React from 'react';
import type { SSHConnectionConfig } from '@shared/types/ssh';

interface SshProxySectionProps {
  proxy: SSHConnectionConfig['proxy'];
  canEditSecret: boolean;
  plaintextWarning: string | null;
  proxyPasswordWarningId: string;
  onChange: (proxy: SSHConnectionConfig['proxy']) => void;
}

/** Outgoing HTTP / SOCKS proxy settings for an SSH profile (hidden when SSM is enabled). */
export const SshProxySection: React.FC<SshProxySectionProps> = ({
  proxy,
  canEditSecret,
  plaintextWarning,
  proxyPasswordWarningId,
  onChange,
}) => (
  <div className="rounded-lg border border-border-subtle bg-app-surface-subtle p-2.5">
    <label className="flex items-center gap-2 text-txt-secondary font-medium cursor-pointer">
      <input
        type="checkbox"
        checked={Boolean(proxy)}
        onChange={(e) => {
          if (e.target.checked) {
            onChange({ type: 'socks5', host: '127.0.0.1', port: 1080 });
          } else {
            onChange(undefined);
          }
        }}
        className="rounded border-border-subtle bg-app-input text-sky-600 focus:ring-sky-500"
      />
      <span>Enable Outgoing Proxy (HTTP / SOCKS)</span>
    </label>

    {proxy && (
      <div className="mt-2.5 grid grid-cols-2 gap-2.5 pt-2 border-t border-divider">
        <label className="flex flex-col gap-1 text-txt-secondary">
          Proxy Type
          <select
            value={proxy.type}
            onChange={(e) => onChange({ ...proxy, type: e.target.value as 'http' | 'socks4' | 'socks5' })}
            className="rounded-lg border border-border-subtle bg-app-input px-2 py-1 text-xs text-txt-primary outline-none focus:border-sky-500"
          >
            <option value="socks5">SOCKS5</option>
            <option value="socks4">SOCKS4</option>
            <option value="http">HTTP</option>
          </select>
        </label>

        <div className="grid grid-cols-[1fr_70px] gap-2">
          <label className="flex flex-col gap-1 text-txt-secondary">
            Proxy Host
            <input
              autoComplete="off"
              spellCheck={false}
              value={proxy.host}
              onChange={(e) => onChange({ ...proxy, host: e.target.value })}
              className="rounded-lg border border-border-subtle bg-app-input px-2 py-1 text-xs text-txt-primary outline-none focus:border-sky-500"
              placeholder="127.0.0.1"
            />
          </label>
          <label className="flex flex-col gap-1 text-txt-secondary">
            Port
            <input
              type="number"
              value={proxy.port}
              onChange={(e) => onChange({ ...proxy, port: Number(e.target.value) || 1080 })}
              className="rounded-lg border border-border-subtle bg-app-input px-2 py-1 text-xs text-txt-primary outline-none focus:border-sky-500 text-center"
            />
          </label>
        </div>

        <label className="flex flex-col gap-1 text-txt-secondary">
          Proxy Username (optional)
          <input
            autoComplete="off"
            spellCheck={false}
            value={proxy.username ?? ''}
            onChange={(e) => onChange({ ...proxy, username: e.target.value })}
            className="rounded-lg border border-border-subtle bg-app-input px-2 py-1 text-xs text-txt-primary outline-none focus:border-sky-500"
          />
        </label>

        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-1 text-txt-secondary">
            Proxy Password (optional)
            <input
              type="password"
              value={proxy.password ?? ''}
              onChange={(e) => onChange({ ...proxy, password: e.target.value })}
              disabled={!canEditSecret}
              aria-describedby={plaintextWarning ? proxyPasswordWarningId : undefined}
              placeholder={!canEditSecret ? '•••• (admin only)' : undefined}
              className="rounded-lg border border-border-subtle bg-app-input px-2 py-1 text-xs text-txt-primary outline-none focus:border-sky-500 disabled:cursor-not-allowed disabled:opacity-60"
            />
          </label>
          {plaintextWarning && (
            <p id={proxyPasswordWarningId} className="text-xs text-amber-300">
              {plaintextWarning}
            </p>
          )}
        </div>
      </div>
    )}
  </div>
);
