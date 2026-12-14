import React, { useEffect, useRef } from 'react';
import type { FileSortDir as SortDir, FileSortKey as SortKey } from '../../lib/fileSort';
import {
  DEFAULT_FILE_LIST_COLUMNS,
  FILE_LIST_COLUMN_LIMITS,
  FILE_LIST_COLUMN_NUDGE_PX,
  resizeFileListColumn,
  type FileListColumnDivider,
  type FileListColumnWidths,
} from '../../lib/fileListColumns';
import { classNames } from '../../lib/format';
import type { PermissionsColumnMode } from '../../lib/formatPermissions';

interface FileListHeaderProps {
  sortKey: SortKey;
  sortDir: SortDir;
  onToggleSort: (key: SortKey) => void;
  filterText?: string;
  filteredCount: number;
  totalCount: number;
  columnWidths: FileListColumnWidths;
  onColumnWidthsChange: (next: FileListColumnWidths) => void;
  onColumnWidthsCommit: (next: FileListColumnWidths) => void;
  permissionsColumnMode?: PermissionsColumnMode;
}

interface SortHeaderProps {
  label: string;
  sortKeyName: SortKey;
  sortKey: SortKey;
  sortDir: SortDir;
  onToggleSort: (key: SortKey) => void;
  className?: string;
  containerClassName?: string;
  title?: string;
  children?: React.ReactNode;
}

const SortHeader: React.FC<SortHeaderProps> = ({
  label,
  sortKeyName,
  sortKey,
  sortDir,
  onToggleSort,
  className,
  containerClassName,
  title,
  children,
}) => (
  <div
    role="columnheader"
    aria-sort={sortKey === sortKeyName ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
    className={classNames('relative min-w-0', containerClassName)}
  >
    <button
      type="button"
      onClick={() => onToggleSort(sortKeyName)}
      title={title}
      aria-label={title ? `${label} (${title.toLowerCase()})` : undefined}
      className={classNames(
        'flex min-h-6 w-full items-center gap-1 text-left text-2xs font-semibold uppercase tracking-wider text-txt-muted hover:text-txt-primary transition-colors min-w-0',
        className
      )}
    >
      <span className="truncate">{label}</span>
      {sortKey === sortKeyName && (
        <span aria-hidden="true" className="text-sky-400 font-bold shrink-0">
          {sortDir === 'asc' ? '▲' : '▼'}
        </span>
      )}
    </button>
    {children}
  </div>
);

interface ColumnResizeHandleProps {
  divider: FileListColumnDivider;
  label: string;
  valueNow: number;
  valueMin: number;
  valueMax: number;
  widths: FileListColumnWidths;
  headerRowRef: React.RefObject<HTMLDivElement | null>;
  onWidthsChange: (next: FileListColumnWidths) => void;
  onWidthsCommit: (next: FileListColumnWidths) => void;
}

const ColumnResizeHandle: React.FC<ColumnResizeHandleProps> = ({
  divider,
  label,
  valueNow,
  valueMin,
  valueMax,
  widths,
  headerRowRef,
  onWidthsChange,
  onWidthsCommit,
}) => {
  const cleanupDragRef = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanupDragRef.current?.(), []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    cleanupDragRef.current?.();

    const startX = e.clientX;
    const startWidths = widths;
    const containerWidth = headerRowRef.current?.clientWidth ?? 0;
    let latest = startWidths;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // jsdom does not implement setPointerCapture
    }

    const onMove = (ev: PointerEvent) => {
      const next = resizeFileListColumn(startWidths, divider, ev.clientX - startX, containerWidth);
      latest = next;
      onWidthsChange(next);
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (cleanupDragRef.current === cleanup) cleanupDragRef.current = null;
    };

    const onUp = () => {
      cleanup();
      onWidthsCommit(latest);
    };

    cleanupDragRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleReset = (e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const defaults = { ...DEFAULT_FILE_LIST_COLUMNS };
    onWidthsChange(defaults);
    onWidthsCommit(defaults);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation();
      const step = FILE_LIST_COLUMN_NUDGE_PX * (e.shiftKey ? 2 : 1);
      const delta = e.key === 'ArrowRight' ? step : -step;
      const next = resizeFileListColumn(widths, divider, delta, headerRowRef.current?.clientWidth ?? 0);
      onWidthsChange(next);
      onWidthsCommit(next);
    } else if (e.key === 'Enter' || e.key === ' ') {
      handleReset(e);
    }
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={valueNow}
      aria-valuemin={valueMin}
      aria-valuemax={valueMax}
      tabIndex={0}
      title="Drag to resize column (Double-click to reset)"
      onPointerDown={handlePointerDown}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={handleReset}
      onKeyDown={handleKeyDown}
      className="group/colresize absolute -right-2 top-0 bottom-0 z-10 flex w-2 cursor-col-resize touch-none select-none items-center justify-center outline-none"
    >
      <span
        aria-hidden="true"
        className="h-3.5 w-px bg-divider/70 transition-all group-hover/colresize:h-full group-hover/colresize:w-0.5 group-hover/colresize:bg-sky-400 group-focus-visible/colresize:h-full group-focus-visible/colresize:w-0.5 group-focus-visible/colresize:bg-sky-400"
      />
    </div>
  );
};

export const FileListHeader: React.FC<FileListHeaderProps> = ({
  sortKey,
  sortDir,
  onToggleSort,
  filterText,
  filteredCount,
  totalCount,
  columnWidths,
  onColumnWidthsChange,
  onColumnWidthsCommit,
  permissionsColumnMode = 'unix',
}) => {
  const headerRowRef = useRef<HTMLDivElement>(null);
  const isWindowsLocal = permissionsColumnMode === 'windowsLocal';
  const permsColName = isWindowsLocal ? 'Attributes' : 'Permissions';

  return (
    <div
      ref={headerRowRef}
      role="row"
      aria-rowindex={1}
      style={{ gridTemplateColumns: 'var(--file-list-cols)' }}
      className="grid items-center gap-2 border-b border-divider bg-app-surface py-0 pl-3 pr-[18px]"
    >
      <SortHeader
        label="Name"
        sortKeyName="name"
        sortKey={sortKey}
        sortDir={sortDir}
        onToggleSort={onToggleSort}
        containerClassName="flex items-center gap-2"
        className="w-auto"
      >
        {filterText?.trim() && (
          <span className="truncate rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.2 text-2xs font-medium text-sky-400">
            {filteredCount} of {totalCount}
          </span>
        )}
        <ColumnResizeHandle
          divider="name-size"
          label="Resize Name and Size columns"
          valueNow={columnWidths.size}
          valueMin={FILE_LIST_COLUMN_LIMITS.size.min}
          valueMax={FILE_LIST_COLUMN_LIMITS.size.max}
          widths={columnWidths}
          headerRowRef={headerRowRef}
          onWidthsChange={onColumnWidthsChange}
          onWidthsCommit={onColumnWidthsCommit}
        />
      </SortHeader>
      <SortHeader
        label="Size"
        sortKeyName="size"
        sortKey={sortKey}
        sortDir={sortDir}
        onToggleSort={onToggleSort}
        className="justify-end"
      >
        <ColumnResizeHandle
          divider="size-perms"
          label={`Resize Size and ${permsColName} columns`}
          valueNow={columnWidths.perms}
          valueMin={FILE_LIST_COLUMN_LIMITS.perms.min}
          valueMax={FILE_LIST_COLUMN_LIMITS.perms.max}
          widths={columnWidths}
          headerRowRef={headerRowRef}
          onWidthsChange={onColumnWidthsChange}
          onWidthsCommit={onColumnWidthsCommit}
        />
      </SortHeader>
      <SortHeader
        label={isWindowsLocal ? 'Attributes' : 'Perms'}
        title={isWindowsLocal ? undefined : 'Permissions'}
        sortKeyName="permissions"
        sortKey={sortKey}
        sortDir={sortDir}
        onToggleSort={onToggleSort}
      >
        <ColumnResizeHandle
          divider="perms-modified"
          label={`Resize ${permsColName} and Modified columns`}
          valueNow={columnWidths.modified}
          valueMin={FILE_LIST_COLUMN_LIMITS.modified.min}
          valueMax={FILE_LIST_COLUMN_LIMITS.modified.max}
          widths={columnWidths}
          headerRowRef={headerRowRef}
          onWidthsChange={onColumnWidthsChange}
          onWidthsCommit={onColumnWidthsCommit}
        />
      </SortHeader>
      <SortHeader label="Modified" sortKeyName="mtime" sortKey={sortKey} sortDir={sortDir} onToggleSort={onToggleSort} />
    </div>
  );
};
