import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Cloud, Folder, Plus, Search, Server, Terminal } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { SftpButton } from './SftpButton';
import { Shortcut } from './ui/Shortcut';
import { parseAdHocTarget } from './ConnectionModal/connectionGrouping';
import { TagChips } from './ui/TagChips';
import { Highlighted } from './ui/Highlighted';
import { searchLandingProfiles, type LandingMatch } from '../lib/landingSearch';
import { formatRelativeTime } from '../lib/relativeTime';
import { profileTarget } from '../lib/ssmProfile';
import type { SSHConnectionConfig } from '@shared/types/ssh';
import type { TabType } from './TabBar';
import { FOCUSABLE_OVERLAY_SELECTOR, isElementVisible, navigateInOverlay, type NavigationDirection } from '../lib/spatialNavigation';

export interface LandingViewProps {
  recentSSH: SSHConnectionConfig[];
  /** Every saved SSH profile; typing in the quick-connect box searches these. */
  allSSH?: SSHConnectionConfig[];
  onConnectRecentSSH: (profile: SSHConnectionConfig) => void;
  onConnectSFTP: (profile: SSHConnectionConfig) => void;
  onQuickStartTerminal: () => void;
  onNewTab: (type: TabType) => void;
  onOpenProfiles: () => void;
  onNewProfile: () => void;
  onOpenSyncBootstrap: () => void;
  onNavigateToTabBar: () => void;
  /** Connects to a typed "user@host[:port]" target directly, without saving it as a profile —
   * distinct from `onConnectRecentSSH`, which persists the profile's updated `lastUsedAt`. */
  onQuickConnectSSH: (config: SSHConnectionConfig) => void;
  shortcuts?: Record<string, string>;
}

const MAX_SEARCH_RESULTS = 8;
const NO_PROFILES: SSHConnectionConfig[] = [];

const RESULTS_ID = 'landing-search-results';
const resultId = (profileId: string) => `landing-result-${profileId}`;

export const LandingView: React.FC<LandingViewProps> = ({
  recentSSH,
  allSSH = NO_PROFILES,
  onConnectRecentSSH,
  onConnectSFTP,
  onQuickStartTerminal,
  onNewTab,
  onOpenProfiles,
  onNewProfile,
  onOpenSyncBootstrap,
  onNavigateToTabBar,
  onQuickConnectSSH,
  shortcuts,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [quickConnect, setQuickConnect] = useState('');
  const quickConnectTarget = parseAdHocTarget(quickConnect);
  const [activeIndex, setActiveIndex] = useState(0);
  const searching = quickConnect.trim().length > 0;
  // Same fuzzy search as the global search palette (Ctrl+Shift+G): several words, #tags, ranked.
  // Memoized so moving the selection with the arrows does not repeat the search.
  const profileMatches = useMemo(
    () => (quickConnect.trim() ? searchLandingProfiles(allSSH, quickConnect, MAX_SEARCH_RESULTS) : []),
    [allSSH, quickConnect]
  );
  const listedProfiles: LandingMatch[] = searching
    ? profileMatches
    : recentSSH.map((profile) => ({ profile, titleIndices: [] }));
  const selectedIndex = Math.min(activeIndex, Math.max(profileMatches.length - 1, 0));
  // "user@host" stays an ad-hoc connect; any other text connects to the selected match (the best one by default).
  const quickConnectProfile = !quickConnectTarget && profileMatches.length > 0 ? profileMatches[selectedIndex].profile : null;
  // The selection only means something while Enter would connect to it; a typed user@host wins over the matches.
  const selectionActive = searching && quickConnectProfile !== null;

  const buildQuickConnectConfig = (): SSHConnectionConfig | null => {
    if (!quickConnectTarget) return null;
    return {
      id: crypto.randomUUID(),
      name: quickConnectTarget.username ? `${quickConnectTarget.username}@${quickConnectTarget.host}` : quickConnectTarget.host,
      host: quickConnectTarget.host,
      port: quickConnectTarget.port,
      username: quickConnectTarget.username || '',
      authType: 'password',
    };
  };

  // Auto-focus the first actionable element on mount so keyboard navigation is immediately active,
  // unless focus has already moved inside this view or into an open modal dialog.
  useEffect(() => {
    const timer = setTimeout(() => {
      const container = containerRef.current;
      if (!container) return;
      const active = document.activeElement;
      if (active && active !== container && (container.contains(active) || active.closest('[aria-modal="true"]'))) return;
      const firstBtn = container.querySelector<HTMLElement>(FOCUSABLE_OVERLAY_SELECTOR);
      firstBtn?.focus();
    }, 50);
    return () => clearTimeout(timer);
  }, []);

  const connectSftpToQuickTarget = () => {
    const config = buildQuickConnectConfig();
    const target = config ?? quickConnectProfile;
    if (!target) return;
    onConnectSFTP(target);
    setQuickConnect('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // On a Mac ⌘⇧ and an arrow key selects text in the field.
    if (e.target instanceof HTMLInputElement && e.metaKey && e.shiftKey && e.key.startsWith('Arrow')) return;
    if (e.target instanceof HTMLInputElement && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      // Left/Right move the caret inside the text; only at the very start/end do they navigate on to the buttons.
      const input = e.target;
      const atEdge =
        e.key === 'ArrowLeft'
          ? input.selectionStart === 0 && input.selectionEnd === 0
          : input.selectionStart === input.value.length && input.selectionEnd === input.value.length;
      if (!atEdge) return;
    }
    if (e.target instanceof HTMLInputElement && searching) {
      // In the search box the arrows pick among the matches; Shift+Enter opens SFTP instead of a terminal.
      if (e.key === 'ArrowDown' && selectionActive && selectedIndex < profileMatches.length - 1) {
        e.preventDefault();
        setActiveIndex(selectedIndex + 1);
        return;
      }
      if (e.key === 'ArrowUp' && selectionActive && selectedIndex > 0) {
        e.preventDefault();
        setActiveIndex(selectedIndex - 1);
        return;
      }
      if (e.key === 'Enter' && e.shiftKey) {
        e.preventDefault();
        connectSftpToQuickTarget();
        return;
      }
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const dir: NavigationDirection =
        e.key === 'ArrowDown' ? 'down' : e.key === 'ArrowUp' ? 'up' : e.key === 'ArrowLeft' ? 'left' : 'right';

      if (dir === 'up' && containerRef.current) {
        const candidates = Array.from(
          containerRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_OVERLAY_SELECTOR)
        ).filter(isElementVisible);
        const active = document.activeElement as HTMLElement | null;

        // Jumping up from anywhere in the first visual row (the quick-connect form, or — once
        // past it — the first Recent Connections row) moves to TabBar instead of doing nothing.
        const rowKeyOf = (el: HTMLElement | null) => el?.closest('.quick-connect-row') ?? el?.closest('.recent-card') ?? el;
        if (active && candidates.length > 0 && onNavigateToTabBar && rowKeyOf(active) === rowKeyOf(candidates[0])) {
          onNavigateToTabBar();
          return;
        }
      }

      if (containerRef.current) {
        navigateInOverlay(containerRef.current, dir);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onNavigateToTabBar();
    }
  };

  return (
    <div
      ref={containerRef}
      data-testid="landing-view"
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      className="flex flex-1 flex-col items-center justify-center p-6 text-txt-secondary animate-in fade-in duration-200 outline-none"
    >
      <div className="w-full max-w-2xl flex flex-col items-center text-center space-y-6">
        {/* Brand Header */}
        <div className="flex flex-col items-center space-y-3">
          <BrandLogo className={recentSSH.length > 0 ? 'h-20 w-auto' : 'h-32 w-auto'} />
          <h1
            className={
              recentSSH.length > 0
                ? 'text-base font-bold tracking-tight'
                : 'text-3xl font-extrabold tracking-tight'
            }
          >
            <span className="text-txt-primary">ssh</span>
            <span className="text-brand-s3">S3</span>
          </h1>
          {recentSSH.length === 0 && (
            <p className="text-xs text-txt-muted max-w-md">
              Multi-session SSH & SFTP client with dual-pane file management, Kubernetes support and cloud sync.
            </p>
          )}
        </div>

        {/* Quick Connect */}
        <form
          className="quick-connect-row flex w-full items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const config = buildQuickConnectConfig();
            if (config) {
              onQuickConnectSSH(config);
              setQuickConnect('');
            } else if (quickConnectProfile) {
              onConnectRecentSSH(quickConnectProfile);
              setQuickConnect('');
            }
          }}
        >
          <input
            type="text"
            role="combobox"
            aria-label="Quick connect or search saved profiles"
            data-global-shortcuts="true"
            aria-autocomplete="list"
            aria-expanded={selectionActive}
            aria-controls={selectionActive ? RESULTS_ID : undefined}
            aria-activedescendant={selectionActive ? resultId(profileMatches[selectedIndex].profile.id) : undefined}
            value={quickConnect}
            onChange={(e) => {
              setQuickConnect(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Type user@host to connect, or search saved profiles (words, #tag)..."
            className="w-full rounded-lg border border-border-subtle bg-app-input px-3 py-2 text-xs text-txt-primary outline-none focus:border-sky-500 placeholder-txt-muted"
          />
          <button
            type="submit"
            data-testid="quick-connect-btn"
            disabled={!quickConnectTarget && !quickConnectProfile}
            className="shrink-0 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-500 shadow-sm transition-colors disabled:opacity-40"
          >
            Connect
          </button>
          <SftpButton
            authType="password"
            disabled={!quickConnectTarget && !quickConnectProfile}
            onOpen={connectSftpToQuickTarget}
          />
        </form>

        {/* Recent Connections */}
        {(listedProfiles.length > 0 || searching) && (
          <div className="w-full rounded-lg border border-border-subtle bg-app-surface-subtle p-2.5 text-left">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-sky-400">
              {searching ? <Search className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
              <span>{searching ? 'Matching Profiles' : 'Recent Connections'}</span>
            </div>
            <div
              className="flex flex-col gap-1.5"
              id={RESULTS_ID}
              role={searching && profileMatches.length > 0 ? 'listbox' : undefined}
              aria-label={searching ? 'Matching profiles' : undefined}
            >
              {searching && listedProfiles.length === 0 && (
                <div className="px-1 py-1 text-xs text-txt-muted">No saved profile matches "{quickConnect.trim()}".</div>
              )}
              {listedProfiles.map(({ profile, titleIndices }, index) => (
                <div
                  key={profile.id}
                  id={resultId(profile.id)}
                  role={searching ? 'option' : undefined}
                  aria-selected={searching ? selectionActive && index === selectedIndex : undefined}
                  onMouseMove={searching && index !== selectedIndex ? () => setActiveIndex(index) : undefined}
                  className={`recent-card flex items-center justify-between gap-2 rounded-lg border bg-app-card px-3 py-1.5 transition-colors ${
                    selectionActive && index === selectedIndex
                      ? 'border-sky-500/60 ring-1 ring-sky-500/40'
                      : 'border-border-subtle hover:border-border-strong'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-txt-primary" title={profile.name}>
                      <Highlighted text={profile.name} indices={titleIndices} />
                    </div>
                    <div className="truncate text-xs text-txt-muted" title={profileTarget(profile, '')}>
                      {profileTarget(profile, '')}
                      {!searching && profile.lastUsedAt && <span> · {formatRelativeTime(profile.lastUsedAt)}</span>}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <TagChips tags={profile.tags ?? []} max={2} />
                    <button
                      type="button"
                      data-testid={`recent-connect-${profile.id}`}
                      onClick={() => onConnectRecentSSH(profile)}
                      className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500 shadow-sm transition-colors"
                    >
                      Connect
                    </button>
                    <SftpButton authType={profile.authType} ssm={profile.ssm} onOpen={() => onConnectSFTP(profile)} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Action Cards */}
        {recentSSH.length > 0 ? (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(122px,1fr))] gap-2 w-full text-left">
            <button
              type="button"
              data-testid="landing-new-terminal-btn"
              onClick={onQuickStartTerminal}
              className="flex items-center gap-2 rounded-lg border border-border-subtle bg-app-card px-2 py-2 hover:border-sky-500/40 hover:bg-app-surface-hover transition-all"
            >
              <Terminal className="h-4 w-4 text-sky-400 shrink-0" />
              <span className="truncate text-xs font-medium text-txt-primary">New Terminal</span>
            </button>
            <button
              type="button"
              data-testid="landing-file-manager-btn"
              onClick={() => onNewTab('filemanager')}
              className="flex items-center gap-2 rounded-lg border border-border-subtle bg-app-card px-2 py-2 hover:border-amber-500/40 hover:bg-app-surface-hover transition-all"
            >
              <Folder className="h-4 w-4 text-amber-400 shrink-0" />
              <span className="truncate text-xs font-medium text-txt-primary">File Manager</span>
            </button>
            <button
              type="button"
              data-testid="landing-connections-btn"
              onClick={onOpenProfiles}
              className="flex items-center gap-2 rounded-lg border border-border-subtle bg-app-card px-2 py-2 hover:border-emerald-500/40 hover:bg-app-surface-hover transition-all"
            >
              <Server className="h-4 w-4 text-emerald-400 shrink-0" />
              <span className="truncate text-xs font-medium text-txt-primary">Connections</span>
            </button>
            <button
              type="button"
              data-testid="landing-cloud-sync-btn"
              onClick={onOpenSyncBootstrap}
              className="flex items-center gap-2 rounded-lg border border-border-subtle bg-app-card px-2 py-2 hover:border-purple-500/40 hover:bg-app-surface-hover transition-all"
            >
              <Cloud className="h-4 w-4 text-purple-400 shrink-0" />
              <span className="truncate text-xs font-medium text-txt-primary">Cloud Sync</span>
            </button>
            <button
              type="button"
              data-testid="landing-new-profile-btn"
              onClick={onNewProfile}
              className="flex items-center gap-2 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2 py-2 hover:bg-sky-500/20 transition-all"
            >
              <Plus className="h-4 w-4 text-sky-400 shrink-0" />
              <span className="truncate text-xs font-medium text-txt-primary">New Profile</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full text-left">
            <button
              type="button"
              data-testid="landing-new-terminal-btn"
              onClick={onQuickStartTerminal}
              className="group flex flex-col justify-between rounded-xl border border-border-subtle bg-app-card p-4 hover:border-sky-500/40 hover:bg-app-surface-hover transition-all shadow-sm"
            >
              <div className="flex items-start justify-between w-full">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400 group-hover:bg-sky-500/25 group-hover:scale-105 transition-all">
                  <Terminal className="h-5 w-5" />
                </div>
                <Shortcut id="newTerminal" shortcuts={shortcuts} />
              </div>
              <div className="mt-3">
                <div className="text-xs font-semibold text-txt-primary group-hover:text-sky-400 transition-colors">
                  Open New Terminal
                </div>
                <div className="text-xs text-txt-muted mt-0.5">
                  Launch a local shell — pick a saved connection or type user@host for SSH
                </div>
              </div>
            </button>

            <button
              type="button"
              data-testid="landing-file-manager-btn"
              onClick={() => onNewTab('filemanager')}
              className="group flex flex-col justify-between rounded-xl border border-border-subtle bg-app-card p-4 hover:border-amber-500/40 hover:bg-app-surface-hover transition-all shadow-sm"
            >
              <div className="flex items-start justify-between w-full">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400 group-hover:bg-amber-500/25 group-hover:scale-105 transition-all">
                  <Folder className="h-5 w-5" />
                </div>
                <Shortcut id="newFileManager" shortcuts={shortcuts} />
              </div>
              <div className="mt-3">
                <div className="text-xs font-semibold text-txt-primary group-hover:text-amber-400 transition-colors">
                  New File Manager
                </div>
                <div className="text-xs text-txt-muted mt-0.5">
                  Dual-pane explorer for SFTP, S3 and local drives
                </div>
              </div>
            </button>

            <button
              type="button"
              data-testid="landing-connections-btn"
              onClick={onOpenProfiles}
              className="group flex flex-col justify-between rounded-xl border border-border-subtle bg-app-card p-4 hover:border-emerald-500/40 hover:bg-app-surface-hover transition-all shadow-sm"
            >
              <div className="flex items-start justify-between w-full">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400 group-hover:bg-emerald-500/25 group-hover:scale-105 transition-all">
                  <Server className="h-5 w-5" />
                </div>
                <Shortcut id="openProfiles" shortcuts={shortcuts} />
              </div>
              <div className="mt-3">
                <div className="text-xs font-semibold text-txt-primary group-hover:text-emerald-400 transition-colors">
                  Saved Connections
                </div>
                <div className="text-xs text-txt-muted mt-0.5">
                  Manage profiles, SSH keys and credentials
                </div>
              </div>
            </button>

            <button
              type="button"
              data-testid="landing-cloud-sync-btn"
              onClick={onOpenSyncBootstrap}
              className="group flex flex-col justify-between rounded-xl border border-border-subtle bg-app-card p-4 hover:border-purple-500/40 hover:bg-app-surface-hover transition-all shadow-sm"
            >
              <div className="flex items-start justify-between w-full">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-purple-500/15 text-purple-400 group-hover:bg-purple-500/25 group-hover:scale-105 transition-all">
                  <Cloud className="h-5 w-5" />
                </div>
              </div>
              <div className="mt-3">
                <div className="text-xs font-semibold text-txt-primary group-hover:text-purple-400 transition-colors">
                  Encrypted Cloud Sync
                </div>
                <div className="text-xs text-txt-muted mt-0.5">
                  Sync connection profiles and dotfiles across your devices
                </div>
              </div>
            </button>

            <button
              type="button"
              data-testid="landing-new-profile-btn"
              onClick={onNewProfile}
              className="sm:col-span-2 flex items-center justify-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-2.5 text-xs font-semibold text-txt-primary hover:bg-sky-500/20 transition-all"
            >
              <Plus className="h-4 w-4 text-sky-400" />
              New Profile
            </button>
          </div>
        )}

        {/* Keyboard hints footer */}
        <div className="pt-4 text-2xs text-txt-muted flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
          <span><Shortcut id="nextTab" shortcuts={shortcuts} variant="plain" /> Cycle tabs</span>
          <span><Shortcut id="closeTab" shortcuts={shortcuts} variant="plain" /> Close tab</span>
          <span><Shortcut id="openSettings" shortcuts={shortcuts} variant="plain" /> Settings</span>
        </div>
      </div>
    </div>
  );
};
