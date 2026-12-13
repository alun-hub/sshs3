import React, { useRef } from 'react';
import { AlertCircle, FolderTree, Network, Plug, SlidersHorizontal } from 'lucide-react';
import { nextMenuIndex } from '../../lib/rovingNavigation';
import type { SshProfileSectionDef, SshProfileSectionId } from '../../lib/sshProfileSections';

const SECTION_ICONS: Record<
  SshProfileSectionId,
  React.ComponentType<{ className?: string; 'aria-hidden'?: React.AriaAttributes['aria-hidden'] }>
> = {
  connection: Plug,
  organization: FolderTree,
  network: Network,
  advanced: SlidersHorizontal,
};

interface SshProfileSectionNavProps {
  idPrefix: string;
  sections: readonly SshProfileSectionDef[];
  activeSection: SshProfileSectionId;
  onSelect: (id: SshProfileSectionId) => void;
  problems: Partial<Record<SshProfileSectionId, string>>;
}

/**
 * Vertical `role="tablist"` navigation for the SSH profile form (same WAI-ARIA pattern as
 * `SettingsModal`): Up/Down/Home/End move and activate sections while `Ctrl+Shift+Arrow` stays
 * reserved for the app's spatial navigation.
 */
export const SshProfileSectionNav: React.FC<SshProfileSectionNavProps> = ({
  idPrefix,
  sections,
  activeSection,
  onSelect,
  problems,
}) => {
  const buttonRefs = useRef<Partial<Record<SshProfileSectionId, HTMLButtonElement | null>>>({});

  return (
    <aside className="w-52 shrink-0 border-r border-divider bg-app-surface p-2">
      <div
        role="tablist"
        aria-orientation="vertical"
        aria-label="Profile sections"
        className="flex flex-col gap-1"
      >
        {sections.map((section, idx) => {
          const Icon = SECTION_ICONS[section.id];
          const isActive = activeSection === section.id;
          const problem = problems[section.id];
          const showBadge = Boolean(problem) && !isActive;
          return (
            <button
              key={section.id}
              ref={(el) => {
                buttonRefs.current[section.id] = el;
              }}
              id={`${idPrefix}-tab-${section.id}`}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={`${idPrefix}-panel-${section.id}`}
              tabIndex={isActive ? 0 : -1}
              title={showBadge ? problem : undefined}
              onClick={() => onSelect(section.id)}
              onKeyDown={(e) => {
                if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
                const nextIdx = nextMenuIndex(sections.length, idx, e.key);
                if (nextIdx === null) return;
                e.preventDefault();
                const next = sections[nextIdx];
                onSelect(next.id);
                buttonRefs.current[next.id]?.focus();
              }}
              className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                isActive
                  ? 'bg-sky-500/15 text-sky-400 font-semibold'
                  : 'text-txt-secondary hover:bg-app-surface-hover hover:text-txt-primary'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Icon className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'text-sky-400' : 'text-txt-muted'}`} aria-hidden={true} />
                <span className="leading-snug">{section.label}</span>
              </span>
              {showBadge && (
                <>
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
                  <span className="sr-only"> (needs attention)</span>
                </>
              )}
            </button>
          );
        })}
      </div>
    </aside>
  );
};
