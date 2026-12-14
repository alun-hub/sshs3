import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { FileEntry } from '@shared/types/storage';
import {
  findTypeaheadMatchIndex,
  nextNavigationIndex,
  nextTypeaheadBuffer,
  selectionAfterRowClick,
} from '../../lib/fileListSelection';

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
  setLastClickedIndex: React.Dispatch<React.SetStateAction<number | null>>;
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
  const [lastClickedIndex, setLastClickedIndex] = useState<number | null>(null);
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
        lastClickedIndex,
        { shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey }
      );
      if (result.lastClickedIndex !== lastClickedIndex) {
        setLastClickedIndex(result.lastClickedIndex);
      }
      onSelectionChange(result.selectedPaths);
    },
    [lastClickedIndex, selectedPaths, sorted, onSelectionChange, clearTypeahead, setFocusedPath]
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
        setLastClickedIndex(targetIndex);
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
      if (e.key === 'a' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        e.stopPropagation();
        onSelectionChange(new Set(sorted.map((item) => item.path)));
        return;
      }

      if (e.key === 'Delete' && selectedPaths.size > 0) {
        e.preventDefault();
        e.stopPropagation();
        onDeleteSelected?.();
        return;
      }

      // Up one level; checked before the empty-list return so an empty folder can still be left. While typeahead is
      // active Backspace edits the search text instead (handled below).
      if (e.key === 'Backspace' && !typeaheadBufferRef.current && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        onNavigateParent?.();
        return;
      }

      if (sorted.length === 0) return;

      const activeIndex = activePath ? sorted.findIndex((item) => item.path === activePath) : -1;
      const firstSelectedIndex = sorted.findIndex((item) => selectedPaths.has(item.path));
      const currentIndex = activeIndex !== -1 ? activeIndex : firstSelectedIndex;
      if (e.key === 'c' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        e.stopPropagation();
        onCopySelected?.();
        return;
      }

      if (e.key === 'x' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        e.stopPropagation();
        onCutSelected?.();
        return;
      }

      if (e.key === 'v' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        e.stopPropagation();
        onPaste?.();
        return;
      }

      if (e.key === 'ArrowLeft' && e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        onNavigateBack?.();
        return;
      }

      if (e.key === 'ArrowRight' && e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        onNavigateForward?.();
        return;
      }

      if (e.key === 'F2') {
        e.preventDefault();
        clearTypeahead();
        if (selectedPaths.size === 1) {
          onRenameStart?.();
        }
        return;
      }

      if (e.key === 'F5') {
        e.preventDefault();
        clearTypeahead();
        onRefresh?.();
        return;
      }

      let matchIndex = -1;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        clearTypeahead();
        matchIndex = nextNavigationIndex(sorted.length, currentIndex, 'ArrowDown');
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        clearTypeahead();
        if (e.altKey) {
          onNavigateParent?.();
          return;
        }
        matchIndex = nextNavigationIndex(sorted.length, currentIndex, 'ArrowUp');
      } else if (e.key === 'Home') {
        e.preventDefault();
        clearTypeahead();
        matchIndex = nextNavigationIndex(sorted.length, currentIndex, 'Home');
      } else if (e.key === 'End') {
        e.preventDefault();
        clearTypeahead();
        matchIndex = nextNavigationIndex(sorted.length, currentIndex, 'End');
      } else if (e.key === 'Enter') {
        e.preventDefault();
        clearTypeahead();
        const selected =
          (activePath && sorted.find((it) => it.path === activePath)) ||
          (selectedPaths.size === 1 ? sorted.find((it) => selectedPaths.has(it.path)) : undefined);
        if (selected) onOpen(selected);
        return;
      } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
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
      } else if (e.key === 'Escape') {
        if (typeaheadBufferRef.current) {
          e.preventDefault();
          clearTypeahead();
          return;
        }
        if (selectedPaths.size > 0 || focusedPath) {
          e.preventDefault();
          setFocusedPath(null);
          onSelectionChange(new Set());
          return;
        }
      } else if (e.key === 'Backspace') {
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
          return;
        }
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === ' ' && !typeaheadBufferRef.current) {
          return;
        }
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
        return;
      }

      if (matchIndex === -1) return;

      const match = sorted[matchIndex];
      setFocusedPath(match.path);
      setLastClickedIndex(matchIndex);
      const next = new Set<string>();
      next.add(match.path);
      onSelectionChange(next);
      scrollToIndex(matchIndex);
    },
    [
      sorted,
      onSelectionChange,
      renamingPath,
      selectedPaths,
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
      onEntryContextMenu,
      onPaneContextMenu,
    ]
  );

  return {
    typeaheadText,
    typeaheadMatch,
    suppressNextClickRef,
    setLastClickedIndex,
    handleRowClick,
    handleContainerKeyDown,
  };
}
