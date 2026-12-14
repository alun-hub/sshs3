import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { makeNameMatcher } from '../../lib/nameFilter';
import { sortFileEntries, type FileSortDir as SortDir, type FileSortKey as SortKey } from '../../lib/fileSort';
import {
  formatFileListGridColumns,
  loadFileListColumnWidths,
  saveFileListColumnWidths,
  type FileListColumnWidths,
} from '../../lib/fileListColumns';
import { FileListHeader } from './FileListHeader';
import { useFileListKeyboard } from './useFileListKeyboard';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  File,
  FileArchive,
  FileCode,
  FileImage,
  FileSymlink,
  FileText,
  Folder,
  FolderSymlink,
  GitBranch,
  Loader2,
  Plug,
  Search,
} from 'lucide-react';
import type { FileEntry } from '@shared/types/storage';
import type { FilePermissionsFormat } from '@shared/types/settings';
import { classNames, formatBytes } from '../../lib/format';
import { formatPermissionsCell, type PermissionsColumnMode } from '../../lib/formatPermissions';
import { fileEntryKind, fileEntryTooltip } from '../../lib/fileEntryDisplay';


interface FileListProps {
  entries: FileEntry[];
  loading: boolean;
  selectedPaths: Set<string>;
  onSelectionChange: (paths: Set<string>) => void;
  /** Moves the keyboard focus (what Enter and the arrow keys act on) to `path`; a new `id` re-applies the same path. */
  focusRequest?: { path: string; id: number } | null;
  onOpen: (entry: FileEntry) => void;
  /** Return true when the drag was handed to the OS (default prevented): the click that follows then must not change the selection. */
  onDraggableStart?: (entry: FileEntry, e: React.DragEvent) => boolean | void;
  onDraggableEnd?: () => void;
  isDropTarget?: (entry: FileEntry) => boolean;
  onEntryDrop?: (entry: FileEntry, e: React.DragEvent) => void;
  onEntryDragOver?: (entry: FileEntry, e: React.DragEvent) => void;
  onEntryDragLeave?: (entry: FileEntry) => void;
  onPaneDrop?: (e: React.DragEvent) => void;
  dragOverPath?: string | null;
  renamingPath?: string | null;
  onRenameCommit?: (entry: FileEntry, newName: string) => void;
  onRenameCancel?: () => void;
  filterText?: string;
  onEntryContextMenu?: (entry: FileEntry, e: React.MouseEvent) => void;
  onPaneContextMenu?: (e: React.MouseEvent) => void;
  onRenameStart?: () => void;
  onRefresh?: () => void;
  onNavigateParent?: () => void;
  onNavigateBack?: () => void;
  onNavigateForward?: () => void;
  onCopySelected?: () => void;
  onCutSelected?: () => void;
  onPaste?: () => void;
  cutPaths?: Set<string>;
  /** Invoked when the user presses Delete/Backspace with a selection and no rename/typeahead in progress. */
  onDeleteSelected?: () => void;
  /** Optional persistence scope for column widths (e.g. 'left' / 'right'). */
  columnStorageKey?: string;
  /** How POSIX permissions are displayed in the Perms column ('symbolic' or 'octal'). Default 'symbolic'. */
  permissionsFormat?: FilePermissionsFormat;
  /** Column mode: 'unix' (Perms) or 'windowsLocal' (Attributes on local Windows panes). Default 'unix'. */
  permissionsColumnMode?: PermissionsColumnMode;
  /** Override platform macOS detection (for OS-independent unit/UI tests). */
  isMac?: boolean;
}

function iconForEntry(entry: FileEntry) {
  if (entry.name === '.git') return GitBranch;
  if (entry.isSymlink) return entry.isDirectory ? FolderSymlink : FileSymlink;
  if (entry.isSpecial) return Plug;
  if (entry.isDirectory) return Folder;
  const ext = entry.name.split('.').pop()?.toLowerCase() ?? '';
  if (['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp'].includes(ext)) return FileImage;
  if (['zip', 'tar', 'gz', 'tgz', 'rar', '7z'].includes(ext)) return FileArchive;
  if (['ts', 'tsx', 'js', 'jsx', 'json', 'py', 'go', 'rs', 'c', 'cpp', 'sh', 'yml', 'yaml'].includes(ext)) return FileCode;
  if (['txt', 'md', 'log', 'csv'].includes(ext)) return FileText;
  return File;
}

// Dense desktop row height (was 33px); fits ~25% more entries per pane.
const FILE_ROW_HEIGHT = 26;

export const FileList: React.FC<FileListProps> = ({
  entries,
  loading,
  selectedPaths,
  onSelectionChange,
  focusRequest,
  onOpen,
  onDraggableStart,
  isDropTarget,
  onEntryDrop,
  onEntryDragOver,
  onEntryDragLeave,
  onPaneDrop,
  onDraggableEnd,
  dragOverPath,
  renamingPath,
  onRenameCommit,
  onRenameCancel,
  filterText,
  onEntryContextMenu,
  onPaneContextMenu,
  onRenameStart,
  onRefresh,
  onNavigateParent,
  onNavigateBack,
  onNavigateForward,
  onCopySelected,
  onCutSelected,
  onPaste,
  cutPaths,
  onDeleteSelected,
  columnStorageKey,
  permissionsFormat = 'symbolic',
  permissionsColumnMode = 'unix',
  isMac,
}) => {
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [columnWidths, setColumnWidths] = useState<FileListColumnWidths>(() => loadFileListColumnWidths(columnStorageKey));
  const handleColumnWidthsCommit = useCallback(
    (next: FileListColumnWidths) => saveFileListColumnWidths(next, columnStorageKey),
    [columnStorageKey]
  );
  const [focusedPath, setFocusedPath] = useState<string | null>(null);

  const activePath = focusedPath ?? (selectedPaths.size === 1 ? Array.from(selectedPaths)[0] : null);

  const filtered = useMemo(() => {
    if (!(filterText ?? '').trim()) return entries;
    const matches = makeNameMatcher(filterText ?? '');
    // Recursive-filter hits carry a relative path as name; match on the file's own name.
    return entries.filter((e) => matches(e.name.slice(e.name.lastIndexOf('/') + 1)));
  }, [entries, filterText]);

  const sorted = useMemo(() => sortFileEntries(filtered, sortKey, sortDir), [filtered, sortKey, sortDir]);

  const toggleSort = useCallback(
    (key: SortKey) => {
      if (sortKey === key) {
        setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
      } else {
        setSortKey(key);
        setSortDir('asc');
      }
    },
    [sortKey]
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const autoScrollRafId = useRef<number | null>(null);
  const scrollSpeedRef = useRef<number>(0);

  const stopAutoScroll = useCallback(() => {
    scrollSpeedRef.current = 0;
    if (autoScrollRafId.current !== null) {
      cancelAnimationFrame(autoScrollRafId.current);
      autoScrollRafId.current = null;
    }
  }, []);

  const updateAutoScroll = useCallback(
    (clientY: number) => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const topDist = clientY - rect.top;
      const bottomDist = rect.bottom - clientY;
      const EDGE_THRESHOLD = 50;

      if (topDist >= 0 && topDist < EDGE_THRESHOLD) {
        const intensity = (EDGE_THRESHOLD - topDist) / EDGE_THRESHOLD;
        scrollSpeedRef.current = -Math.round(3 + intensity * 15);
      } else if (bottomDist >= 0 && bottomDist < EDGE_THRESHOLD) {
        const intensity = (EDGE_THRESHOLD - bottomDist) / EDGE_THRESHOLD;
        scrollSpeedRef.current = Math.round(3 + intensity * 15);
      } else {
        scrollSpeedRef.current = 0;
      }

      if (scrollSpeedRef.current !== 0) {
        if (autoScrollRafId.current === null) {
          const step = () => {
            if (scrollSpeedRef.current !== 0 && containerRef.current) {
              containerRef.current.scrollTop += scrollSpeedRef.current;
              autoScrollRafId.current = requestAnimationFrame(step);
            } else {
              autoScrollRafId.current = null;
            }
          };
          autoScrollRafId.current = requestAnimationFrame(step);
        }
      } else {
        stopAutoScroll();
      }
    },
    [stopAutoScroll]
  );

  const springLoadedTimerRef = useRef<NodeJS.Timeout | null>(null);
  const springLoadedTargetRef = useRef<string | null>(null);

  const clearSpringLoadedTimer = useCallback(() => {
    if (springLoadedTimerRef.current) {
      clearTimeout(springLoadedTimerRef.current);
      springLoadedTimerRef.current = null;
    }
    springLoadedTargetRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      stopAutoScroll();
      clearSpringLoadedTimer();
    };
  }, [stopAutoScroll, clearSpringLoadedTimer]);

  const focusElement = useCallback((path: string, force = false) => {
    const container = containerRef.current;
    if (!container) return;
    if (!force) {
      const active = document.activeElement as HTMLElement | null;
      // Never steal focus from elements outside this list (filter bar, sort headers, modals, other pane)
      // or from an inline rename input inside the list.
      if (active && active !== document.body && !container.contains(active)) return;
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) {
        return;
      }
    }
    const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(path) : path.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const el = container.querySelector<HTMLElement>(`[data-entry-path="${escaped}"]`);
    if (el) {
      el.focus({ preventScroll: true });
    }
  }, []);

  // Arrow navigation focuses individual rows; when the directory changes those rows are replaced
  // and the browser drops focus to <body>. Remember that the list owned focus and hand it back.
  const focusWithinRef = useRef(false);
  const handleFocusCapture = useCallback(() => {
    focusWithinRef.current = true;
  }, []);
  const handleBlurCapture = useCallback((e: React.FocusEvent) => {
    if (e.relatedTarget) {
      focusWithinRef.current = containerRef.current?.contains(e.relatedTarget as Node) ?? false;
      return;
    }
    // No new focus target: either the user clicked away (row still mounted) or the row is being removed.
    const target = e.target as HTMLElement;
    setTimeout(() => {
      if (target.isConnected) focusWithinRef.current = false;
    }, 0);
  }, []);
  useEffect(() => {
    const active = document.activeElement;
    if (focusWithinRef.current && (!active || active === document.body)) {
      containerRef.current?.focus({ preventScroll: true });
    }
  }, [entries, loading]);

  const rowVirtualizer = useVirtualizer({
    count: sorted.length,
    getScrollElement: () => containerRef.current,
    estimateSize: () => FILE_ROW_HEIGHT,
    overscan: 10,
    observeElementRect: (instance, cb) => {
      const element = instance.scrollElement;
      if (!element) return;
      const rect = element.getBoundingClientRect();
      const height = rect.height || 600;
      const width = rect.width || 800;
      cb({ width: Math.round(width), height: Math.round(height) });
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver((entries) => {
        const entry = entries[0];
        const h = entry?.contentRect?.height || element.getBoundingClientRect().height || 600;
        const w = entry?.contentRect?.width || element.getBoundingClientRect().width || 800;
        cb({ width: Math.round(w), height: Math.round(h) });
      });
      observer.observe(element);
      return () => observer.disconnect();
    },
  });

  useEffect(() => {
    if (!activePath) return;
    const idx = sorted.findIndex((e) => e.path === activePath);
    if (idx >= 0) {
      rowVirtualizer.scrollToIndex(idx, { align: 'auto' });
    }
    focusElement(activePath);
    const timer = setTimeout(() => focusElement(activePath), 40);
    return () => clearTimeout(timer);
  }, [activePath, focusElement, sorted, rowVirtualizer]);

  const scrollToIndex = useCallback(
    (index: number) => rowVirtualizer.scrollToIndex(index, { align: 'auto' }),
    [rowVirtualizer]
  );

  const {
    typeaheadText,
    typeaheadMatch,
    suppressNextClickRef,
    setAnchorPath,
    handleRowClick,
    handleContainerKeyDown,
  } = useFileListKeyboard({
    sorted,
    selectedPaths,
    onSelectionChange,
    activePath,
    focusedPath,
    setFocusedPath,
    renamingPath,
    containerRef,
    scrollToIndex,
    rowHeight: FILE_ROW_HEIGHT,
    isMac,
    onOpen,
    onEntryContextMenu,
    onPaneContextMenu,
    onRenameStart,
    onRefresh,
    onNavigateParent,
    onNavigateBack,
    onNavigateForward,
    onCopySelected,
    onCutSelected,
    onPaste,
    onDeleteSelected,
  });

  const sortedRef = useRef(sorted);
  sortedRef.current = sorted;

  useEffect(() => {
    if (!focusRequest) return;
    setFocusedPath(focusRequest.path);
    setAnchorPath(focusRequest.path);
    const idx = sortedRef.current.findIndex((e) => e.path === focusRequest.path);
    if (idx >= 0) {
      scrollToIndex(idx);
    }
    focusElement(focusRequest.path, true);
    const timer = setTimeout(() => focusElement(focusRequest.path, true), 40);
    return () => clearTimeout(timer);
  }, [focusRequest, setAnchorPath, focusElement, scrollToIndex]);

  return (
    <div
      role="grid"
      aria-label="Files"
      aria-multiselectable="true"
      aria-rowcount={sorted.length + 1}
      style={{ '--file-list-cols': formatFileListGridColumns(columnWidths) } as React.CSSProperties}
      className="relative flex h-full flex-col overflow-hidden bg-app-card"
    >
      <FileListHeader
        sortKey={sortKey}
        sortDir={sortDir}
        onToggleSort={toggleSort}
        filterText={filterText}
        filteredCount={sorted.length}
        totalCount={entries.length}
        columnWidths={columnWidths}
        onColumnWidthsChange={setColumnWidths}
        onColumnWidthsCommit={handleColumnWidthsCommit}
        permissionsColumnMode={permissionsColumnMode}
      />
      <div
        ref={containerRef}
        tabIndex={0}
        role="rowgroup"
        data-file-list="true"
        onFocusCapture={handleFocusCapture}
        onBlurCapture={handleBlurCapture}
        className="flex-1 overflow-y-auto [scrollbar-gutter:stable] outline-none focus:ring-1 focus:ring-inset focus:ring-sky-500/40"
        onMouseDown={() => containerRef.current?.focus({ preventScroll: true })}
        onKeyDown={handleContainerKeyDown}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          updateAutoScroll(e.clientY);
        }}
        onDragEnter={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          updateAutoScroll(e.clientY);
        }}
        onDragLeave={() => {
          stopAutoScroll();
          clearSpringLoadedTimer();
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          stopAutoScroll();
          clearSpringLoadedTimer();
          onEntryDragLeave?.(entries[0]);
          onPaneDrop?.(e);
        }}
        onClick={(e) => {
          if (e.currentTarget === e.target) {
            setFocusedPath(null);
            setAnchorPath(null);
            onSelectionChange(new Set());
          }
        }}
        onContextMenu={(e) => {
          if (e.currentTarget === e.target) {
            e.preventDefault();
            setFocusedPath(null);
            setAnchorPath(null);
            onSelectionChange(new Set());
            onPaneContextMenu?.(e);
          }
        }}
      >
        {loading && (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-txt-muted">
            <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
            Loading files...
          </div>
        )}
        {!loading && sorted.length === 0 && (
          <div className="py-8 text-center text-sm text-txt-muted">
            {filterText?.trim() ? `No files match "${filterText.trim()}"` : 'Folder is empty'}
          </div>
        )}
        {!loading && sorted.length > 0 && (
          <div
            style={{
              height: `${rowVirtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const entry = sorted[virtualRow.index];
              const index = virtualRow.index;
              const Icon = iconForEntry(entry);
              const entryKind = fileEntryKind(entry);
              const entryTooltip = fileEntryTooltip(entry);
              const selected = selectedPaths.has(entry.path);
              const isFocused = activePath === entry.path;
              const isDropHover = dragOverPath === entry.path;
              const renaming = renamingPath === entry.path;
              const permCell = formatPermissionsCell(entry.permissions, permissionsFormat, permissionsColumnMode);
              return (
                <div
                  key={entry.path}
                  role="row"
                  aria-rowindex={index + 2}
                  tabIndex={-1}
                  data-entry-path={entry.path}
                  data-entry-kind={entryKind}
                  aria-selected={selected}
                  data-focused={isFocused ? 'true' : undefined}
                  draggable
                  onMouseDown={() => {
                    suppressNextClickRef.current = false;
                  }}
                  onFocus={() => setFocusedPath(entry.path)}
                  onDragStart={(e) => {
                    if (onDraggableStart?.(entry, e) === true) suppressNextClickRef.current = true;
                  }}
                  onDragEnd={() => {
                    stopAutoScroll();
                    clearSpringLoadedTimer();
                    onDraggableEnd?.();
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                    updateAutoScroll(e.clientY);
                    if (isDropTarget?.(entry)) {
                      onEntryDragOver?.(entry, e);
                      if (entry.isDirectory) {
                        if (springLoadedTargetRef.current !== entry.path) {
                          clearSpringLoadedTimer();
                          springLoadedTargetRef.current = entry.path;
                          springLoadedTimerRef.current = setTimeout(() => {
                            clearSpringLoadedTimer();
                            onOpen(entry);
                          }, 900);
                        }
                      } else {
                        clearSpringLoadedTimer();
                      }
                    } else if (dragOverPath) {
                      clearSpringLoadedTimer();
                      onEntryDragLeave?.(entry);
                    }
                  }}
                  onDragEnter={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                    updateAutoScroll(e.clientY);
                    if (isDropTarget?.(entry)) {
                      onEntryDragOver?.(entry, e);
                    }
                  }}
                  onDragLeave={(e) => {
                    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                    clearSpringLoadedTimer();
                    onEntryDragLeave?.(entry);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    stopAutoScroll();
                    clearSpringLoadedTimer();
                    if (isDropTarget?.(entry)) {
                      onEntryDrop?.(entry, e);
                    } else {
                      onPaneDrop?.(e);
                    }
                  }}
                  onClick={(e) => handleRowClick(entry, index, e)}
                  onDoubleClick={() => onOpen(entry)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setFocusedPath(entry.path);
                    if (!selectedPaths.has(entry.path)) {
                      const next = new Set<string>();
                      next.add(entry.path);
                      setAnchorPath(entry.path);
                      onSelectionChange(next);
                    }
                    onEntryContextMenu?.(entry, e);
                  }}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: `${virtualRow.size}px`,
                    transform: `translateY(${virtualRow.start}px)`,
                    gridTemplateColumns: 'var(--file-list-cols)',
                  }}
                  className={classNames(
                    'grid cursor-default items-center gap-2 border-b border-divider/60 px-3 text-sm select-none transition-colors outline-none',
                    selected
                      ? isFocused
                        ? 'bg-sky-500/25 ring-1 ring-inset ring-sky-400 text-txt-primary font-medium [&>span]:text-txt-secondary'
                        : 'bg-sky-500/15 text-txt-primary font-medium [&>span]:text-txt-secondary'
                      : isFocused
                        ? 'ring-1 ring-inset ring-sky-400 text-txt-primary hover:bg-app-surface-hover'
                        : 'text-txt-primary hover:bg-app-surface-hover',
                    isDropHover && 'ring-1 ring-inset ring-sky-400 bg-sky-500/20 animate-pulse',
                    cutPaths?.has(entry.path) && 'opacity-40'
                  )}
                >
                  <div
                    role="gridcell"
                    title={entryTooltip}
                    className={classNames(
                      'self-stretch flex min-w-0 items-center gap-2',
                      !entryTooltip && 'pointer-events-none'
                    )}
                  >
                    <Icon
                      className={classNames(
                        'h-4 w-4 shrink-0',
                        entry.isSymlink
                          ? 'text-sky-400'
                          : entry.isSpecial
                            ? 'text-purple-400'
                            : entry.isDirectory
                              ? 'text-amber-400'
                              : 'text-txt-muted'
                      )}
                    />
                    {renaming ? (
                      <input
                        autoFocus
                        defaultValue={entry.name}
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') onRenameCommit?.(entry, (e.target as HTMLInputElement).value);
                          if (e.key === 'Escape') onRenameCancel?.();
                        }}
                        onBlur={(e) => onRenameCommit?.(entry, e.target.value)}
                        className="pointer-events-auto w-full rounded-md border border-sky-500 bg-app-input px-1.5 py-0.5 text-sm text-txt-primary outline-none"
                      />
                    ) : (
                      <>
                        <span
                          className={classNames(
                            'truncate',
                            entry.isSymlink && 'italic pr-0.5',
                            !entry.isSymlink && entry.isSpecial && 'text-txt-secondary'
                          )}
                        >
                          {entry.name}
                        </span>
                        {entryTooltip && <span className="sr-only">, {entryTooltip}</span>}
                      </>
                    )}
                  </div>
                  <span role="gridcell" className="pointer-events-none truncate text-right text-xs tabular-nums text-txt-muted">{entry.isDirectory ? '' : formatBytes(entry.size)}</span>
                  <span
                    role="gridcell"
                    title={permCell.title}
                    className="self-stretch flex min-w-0 items-center font-mono text-xs text-txt-muted"
                  >
                    <span className="truncate">{permCell.text}</span>
                  </span>
                  <span role="gridcell" className="pointer-events-none truncate text-xs tabular-nums text-txt-muted">{entry.mtime ?? ''}</span>
                </div>
              );
            })}
          </div>
        )}

        {/* Neutral drop zone below the list to safely drop into the current directory */}
        <div
          data-testid="neutral-drop-zone"
          className="min-h-[80px] w-full flex items-center justify-center text-xs text-txt-muted transition-colors cursor-default"
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            updateAutoScroll(e.clientY);
          }}
          onDragEnter={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            stopAutoScroll();
            onPaneDrop?.(e);
          }}
          onClick={(e) => {
            if (e.currentTarget === e.target) {
              setFocusedPath(null);
              setAnchorPath(null);
              onSelectionChange(new Set());
            }
          }}
          onContextMenu={(e) => {
            if (e.currentTarget === e.target) {
              e.preventDefault();
              setFocusedPath(null);
              setAnchorPath(null);
              onSelectionChange(new Set());
              onPaneContextMenu?.(e);
            }
          }}
        />
      </div>

      {typeaheadText && (
        <div
          data-testid="typeahead-badge"
          className="pointer-events-none absolute bottom-4 right-4 z-20 flex items-center gap-2 rounded-lg border border-sky-500/40 bg-app-surface/95 px-3 py-1.5 text-xs text-txt-primary shadow-xl transition-all"
        >
          <Search className="h-3.5 w-3.5 text-sky-400 shrink-0" />
          <span className="text-txt-muted text-xs">Search:</span>
          <span className={classNames('font-mono font-bold', typeaheadMatch ? 'text-sky-400' : 'text-amber-400')}>
            {typeaheadText}
          </span>
          {!typeaheadMatch && (
            <span className="text-2xs text-amber-400/80">
              (no match)
            </span>
          )}
        </div>
      )}
    </div>
  );
};

export default FileList;
