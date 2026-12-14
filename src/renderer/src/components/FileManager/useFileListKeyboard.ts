import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { FileEntry } from '@shared/types/storage';
import {
  findTypeaheadMatchIndex,
  nextTypeaheadBuffer,
  selectionAfterInsertToggle,
  selectionAfterKeyNavigation,
  selectionAfterRowClick,
  selectionAfterSpaceToggle,
  type FileListNavKey,
} from '../../lib/fileListSelection';
import { matchesLetter } from '../../lib/shortcuts';
import { IS_MAC } from '../../lib/platform';

export interface UseFileListKeyboardOptions {
  sorted: FileEntry[];
  selectedPaths: Set<string>;
  onSelectionChange: (paths: Set<string>) => void;
  activePath: string | null;
  focusedPath: string | null;
  setFocusedPath: React.Dispatch<React.SetStateAction<string | null>>;
  renamingPath?: string | null;
  containerRef: React.RefObject<HTMLDivElement | null>;
  scrollToIndex: (index: number) => void;
  rowHeight?: number;
  isMac?: boolean;
  onOpen: (entry: FileEntry) => void;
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
  onDeleteSelected?: () => void;
}

export interface UseFileListKeyboardResult {
  typeaheadText: string;
  typeaheadMatch: boolean;
  suppressNextClickRef: React.MutableRefObject<boolean>;
  setAnchorPath: React.Dispatch<React.SetStateAction<string | null>>;
  handleRowClick: (entry: FileEntry, index: number, e: React.MouseEvent) => void;
  handleContainerKeyDown: (e: React.KeyboardEvent) => void;
}

/**
 * Owns keyboard navigation, typeahead search, and row-click selection for `FileList`.
 */
export function useFileListKeyboard({
  sorted,
  selectedPaths,
  onSelectionChange,
  activePath,
  focusedPath,
  setFocusedPath,
  renamingPath,
  containerRef,
  scrollToIndex,
  rowHeight = 26,
  isMac = IS_MAC,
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
}: UseFileListKeyboardOptions): UseFileListKeyboardResult {
  const [anchorPath, setAnchorPath] = useState<string | null>(null);
  const [typeaheadText, setTypeaheadText] = useState('');
  const [typeaheadMatch, setTypeaheadMatch] = useState(true);
  const typeaheadBufferRef = useRef('');
  const typeaheadTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const suppressNextClickRef = useRef(false);

  useEffect(() => {
    return () => {
      if (typeaheadTimeoutRef.current) {
        clearTimeout(typeaheadTimeoutRef.current);
      }
    };
  }, []);

  const clearTypeahead = useCallback(() => {
    if (typeaheadTimeoutRef.current) {
      clearTimeout(typeaheadTimeoutRef.current);
      typeaheadTimeoutRef.current = null;
    }
    typeaheadBufferRef.current = '';
    setTypeaheadText('');
    setTypeaheadMatch(true);
  }, []);

  const handleRowClick = useCallback(
    (entry: FileEntry, index: number, e: React.MouseEvent) => {
      if (suppressNextClickRef.current) {
        suppressNextClickRef.current = false;
        return;
      }
      clearTypeahead();
      setFocusedPath(entry.path);
      const result = selectionAfterRowClick(
        sorted.map((item) => item.path),
        index,
        selectedPaths,
        anchorPath,
        { shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey }
      );
      if (result.anchorPath !== anchorPath) {
        setAnchorPath(result.anchorPath);
      }
      onSelectionChange(result.selectedPaths);
    },
    [anchorPath, selectedPaths, sorted, onSelectionChange, clearTypeahead, setFocusedPath]
  );

  const searchAndSelect = useCallback(
    (query: string, currentIndex: number) => {
      if (!query || sorted.length === 0) return;
      const targetIndex = findTypeaheadMatchIndex(
        sorted.map((item) => item.name),
        query,
        currentIndex
      );

      if (targetIndex !== -1) {
        setTypeaheadMatch(true);
        const match = sorted[targetIndex];
        setFocusedPath(match.path);
        setAnchorPath(match.path);
        onSelectionChange(new Set([match.path]));
        scrollToIndex(targetIndex);
      } else {
        setTypeaheadMatch(false);
      }
    },
    [sorted, onSelectionChange, scrollToIndex, setFocusedPath]
  );

  const handleContainerKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (renamingPath) return;

      // Never intercept Ctrl+Shift+Arrow (or Cmd+Shift+Arrow): owned by global spatial navigation.
      if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      ) {
        return;
      }

      const isPrimaryMod = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;

      if (matchesLetter(e, 'a') && isPrimaryMod && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        onSelectionChange(new Set(sorted.map((item) => item.path)));
        return;
      }

      if (
        ((e.key === 'Delete' && !e.ctrlKey && !e.metaKey && !e.altKey) ||
          (isMac && e.key === 'Backspace' && e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey)) &&
        selectedPaths.size > 0
      ) {
        e.preventDefault();
        e.stopPropagation();
        onDeleteSelected?.();
        return;
      }

      // Up one level; checked before the empty-list return so an empty folder can still be left. While typeahead is
      // active Backspace edits the search text instead (handled below).
      if (
        (e.key === 'Backspace' && !typeaheadBufferRef.current && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) ||
        (e.key === 'ArrowUp' && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) ||
        (isMac && e.key === 'ArrowUp' && e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey)
      ) {
        e.preventDefault();
        e.stopPropagation();
        clearTypeahead();
        onNavigateParent?.();
        return;
      }

      if (sorted.length === 0) return;

      const activeIndex = activePath ? sorted.findIndex((item) => item.path === activePath) : -1;
      const firstSelectedIndex = sorted.findIndex((item) => selectedPaths.has(item.path));
      const currentIndex = activeIndex !== -1 ? activeIndex : firstSelectedIndex;
      if (matchesLetter(e, 'c') && isPrimaryMod && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        onCopySelected?.();
        return;
      }

      if (matchesLetter(e, 'x') && isPrimaryMod && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        onCutSelected?.();
        return;
      }

      if (matchesLetter(e, 'v') && isPrimaryMod && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        onPaste?.();
        return;
      }

      if (e.key === 'ArrowLeft' && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        onNavigateBack?.();
        return;
      }

      if (e.key === 'ArrowRight' && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        onNavigateForward?.();
        return;
      }

      if (e.key === 'F2' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        clearTypeahead();
        if (selectedPaths.size === 1) {
          onRenameStart?.();
        }
        return;
      }

      if (e.key === 'F5' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        clearTypeahead();
        onRefresh?.();
        return;
      }

      if (e.key === ' ' && !typeaheadBufferRef.current && !e.altKey && !e.metaKey) {
        e.preventDefault();
        const toggled = selectionAfterSpaceToggle(
          sorted.map((item) => item.path),
          activeIndex,
          selectedPaths
        );
        if (toggled) {
          setFocusedPath(toggled.anchorPath);
          setAnchorPath(toggled.anchorPath);
          onSelectionChange(toggled.selectedPaths);
        }
        return;
      }

      if (e.key === 'Insert' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        clearTypeahead();
        const res = selectionAfterInsertToggle(
          sorted.map((item) => item.path),
          activeIndex,
          selectedPaths
        );
        if (res) {
          setFocusedPath(res.focusedPath);
          setAnchorPath(res.anchorPath);
          onSelectionChange(res.selectedPaths);
          scrollToIndex(res.targetIndex);
        }
        return;
      }

      if (isMac && e.key === 'ArrowDown' && e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        clearTypeahead();
        const selected =
          (activePath && sorted.find((it) => it.path === activePath)) ||
          (selectedPaths.size === 1 ? sorted.find((it) => selectedPaths.has(it.path)) : undefined);
        if (selected) onOpen(selected);
        return;
      }

      if (
        e.key === 'ArrowDown' ||
        e.key === 'ArrowUp' ||
        e.key === 'Home' ||
        e.key === 'End' ||
        e.key === 'PageDown' ||
        e.key === 'PageUp'
      ) {
        if (e.altKey || e.metaKey || (e.ctrlKey && e.shiftKey)) return;
        e.preventDefault();
        clearTypeahead();
        const navKey: FileListNavKey = e.key;
        const pageStep = Math.max(1, Math.floor((containerRef.current?.clientHeight ?? 0) / rowHeight) - 1);
        // Ctrl+Arrow (focus-only) checks `e.ctrlKey` only — not `e.metaKey` — so macOS Cmd+Arrow stays free.
        const nav = selectionAfterKeyNavigation(
          sorted.map((item) => item.path),
          currentIndex,
          navKey,
          anchorPath,
          { shiftKey: e.shiftKey, ctrlKey: e.ctrlKey && !e.metaKey },
          pageStep
        );
        if (!nav) return;
        setFocusedPath(nav.focusedPath);
        if (nav.anchorPath !== anchorPath) {
          setAnchorPath(nav.anchorPath);
        }
        if (nav.selectedPaths !== null) {
          onSelectionChange(nav.selectedPaths);
        }
        scrollToIndex(nav.targetIndex);
        return;
      }

      if (e.key === 'Enter' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        clearTypeahead();
        const selected =
          (activePath && sorted.find((it) => it.path === activePath)) ||
          (selectedPaths.size === 1 ? sorted.find((it) => selectedPaths.has(it.path)) : undefined);
        if (selected) onOpen(selected);
        return;
      }

      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
        e.preventDefault();
        e.stopPropagation();
        clearTypeahead();
        const selected =
          (activePath && sorted.find((it) => it.path === activePath)) ||
          (selectedPaths.size === 1 ? sorted.find((it) => selectedPaths.has(it.path)) : undefined);
        if (selected && onEntryContextMenu) {
          const escaped =
            typeof CSS !== 'undefined' && CSS.escape
              ? CSS.escape(selected.path)
              : selected.path.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
          const el = containerRef.current?.querySelector<HTMLElement>(`[data-entry-path="${escaped}"]`);
          const rect = el?.getBoundingClientRect();
          const fakeEvent = {
            preventDefault: () => {},
            stopPropagation: () => {},
            clientX: rect ? rect.left + 50 : 200,
            clientY: rect ? rect.top + rect.height / 2 : 200,
          } as unknown as React.MouseEvent;
          onEntryContextMenu(selected, fakeEvent);
        } else if (onPaneContextMenu) {
          const rect = containerRef.current?.getBoundingClientRect();
          const fakeEvent = {
            preventDefault: () => {},
            stopPropagation: () => {},
            clientX: rect ? rect.left + 50 : 200,
            clientY: rect ? rect.top + 50 : 200,
          } as unknown as React.MouseEvent;
          onPaneContextMenu(fakeEvent);
        }
        return;
      }

      if (e.key === 'Escape') {
        if (typeaheadBufferRef.current) {
          e.preventDefault();
          clearTypeahead();
          return;
        }
        if (selectedPaths.size > 0 || focusedPath) {
          e.preventDefault();
          setFocusedPath(null);
          setAnchorPath(null);
          onSelectionChange(new Set());
          return;
        }
        return;
      }

      if (e.key === 'Backspace') {
        if (typeaheadBufferRef.current) {
          e.preventDefault();
          const next = typeaheadBufferRef.current.slice(0, -1);
          typeaheadBufferRef.current = next;
          setTypeaheadText(next);
          if (typeaheadTimeoutRef.current) {
            clearTimeout(typeaheadTimeoutRef.current);
          }
          if (next) {
            typeaheadTimeoutRef.current = setTimeout(() => {
              clearTypeahead();
            }, 1000);
            searchAndSelect(next, currentIndex);
          } else {
            clearTypeahead();
          }
        }
        return;
      }

      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();

        const next = nextTypeaheadBuffer(
          typeaheadBufferRef.current,
          e.key,
          sorted.map((item) => item.name)
        );

        typeaheadBufferRef.current = next;
        setTypeaheadText(next);

        if (typeaheadTimeoutRef.current) {
          clearTimeout(typeaheadTimeoutRef.current);
        }
        typeaheadTimeoutRef.current = setTimeout(() => {
          clearTypeahead();
        }, 1000);

        searchAndSelect(next, currentIndex);
      }
    },
    [
      sorted,
      onSelectionChange,
      renamingPath,
      selectedPaths,
      anchorPath,
      onOpen,
      scrollToIndex,
      clearTypeahead,
      searchAndSelect,
      activePath,
      onDeleteSelected,
      onRenameStart,
      onRefresh,
      onNavigateParent,
      onNavigateBack,
      onNavigateForward,
      onCopySelected,
      onCutSelected,
      onPaste,
      focusedPath,
      setFocusedPath,
      containerRef,
      rowHeight,
      isMac,
      onEntryContextMenu,
      onPaneContextMenu,
    ]
  );

  return {
    typeaheadText,
    typeaheadMatch,
    suppressNextClickRef,
    setAnchorPath,
    handleRowClick,
    handleContainerKeyDown,
  };
}
