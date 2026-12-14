export type FileListNavKey = 'ArrowDown' | 'ArrowUp' | 'Home' | 'End' | 'PageDown' | 'PageUp';

export interface RowClickModifiers {
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

export interface RowClickSelectionResult {
  selectedPaths: Set<string>;
  anchorPath: string | null;
}

export interface KeyNavModifiers {
  shiftKey: boolean;
  ctrlKey: boolean;
}

export interface KeyNavSelectionResult {
  targetIndex: number;
  focusedPath: string;
  anchorPath: string | null;
  /** `null` when only focus moves (Ctrl+Arrow) and the selection must stay untouched. */
  selectedPaths: Set<string> | null;
}

export interface SpaceToggleResult {
  selectedPaths: Set<string>;
  anchorPath: string;
}

export interface InsertToggleResult {
  selectedPaths: Set<string>;
  focusedPath: string;
  anchorPath: string;
  targetIndex: number;
}

/**
 * Computes the next row index for keyboard list navigation.
 * Plain ArrowDown/ArrowUp wrap at the ends; pass `clamp: true` (for Shift/Ctrl navigation) to stop at boundaries.
 * PageDown/PageUp always clamp and advance by `pageStep` (default 1).
 * Returns -1 for an empty list.
 */
export function nextNavigationIndex(
  count: number,
  currentIndex: number,
  key: FileListNavKey,
  options?: { clamp?: boolean; pageStep?: number }
): number {
  if (count <= 0) return -1;
  const clamp = options?.clamp ?? false;
  const step = Math.max(1, options?.pageStep ?? 1);
  switch (key) {
    case 'ArrowDown':
      if (currentIndex === -1) return 0;
      if (clamp) return Math.min(count - 1, currentIndex + 1);
      return currentIndex < count - 1 ? currentIndex + 1 : 0;
    case 'ArrowUp':
      if (currentIndex === -1) return count - 1;
      if (clamp) return Math.max(0, currentIndex - 1);
      return currentIndex > 0 ? currentIndex - 1 : count - 1;
    case 'PageDown':
      if (currentIndex === -1) return 0;
      return Math.min(count - 1, currentIndex + step);
    case 'PageUp':
      if (currentIndex === -1) return count - 1;
      return Math.max(0, currentIndex - step);
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
  }
}

/**
 * Builds the inclusive path set between `anchorIndex` and `targetIndex`.
 * When `preserveExisting` is given (Ctrl/Cmd+Shift+Click), adds the range to that set instead of replacing it.
 */
export function selectRangeBetween(
  paths: readonly string[],
  anchorIndex: number,
  targetIndex: number,
  preserveExisting?: ReadonlySet<string>
): Set<string> {
  const start = Math.min(anchorIndex, targetIndex);
  const end = Math.max(anchorIndex, targetIndex);
  const next = preserveExisting ? new Set(preserveExisting) : new Set<string>();
  for (let i = start; i <= end; i++) {
    if (i >= 0 && i < paths.length) {
      next.add(paths[i]);
    }
  }
  return next;
}

/**
 * Computes focus, anchor, and selection changes for ArrowUp/ArrowDown/Home/End keys.
 * Returns `null` when the list is empty or when both Ctrl and Shift are held (reserved for global spatial navigation).
 */
export function selectionAfterKeyNavigation(
  paths: readonly string[],
  currentIndex: number,
  key: FileListNavKey,
  anchorPath: string | null,
  modifiers: KeyNavModifiers,
  pageStep?: number
): KeyNavSelectionResult | null {
  if (paths.length === 0) return null;
  if (modifiers.ctrlKey && modifiers.shiftKey) return null;

  if (modifiers.ctrlKey) {
    const targetIndex = nextNavigationIndex(paths.length, currentIndex, key, { clamp: true, pageStep });
    return {
      targetIndex,
      focusedPath: paths[targetIndex],
      anchorPath,
      selectedPaths: null,
    };
  }

  if (modifiers.shiftKey) {
    if (currentIndex === -1) {
      const targetIndex = key === 'ArrowUp' || key === 'End' || key === 'PageUp' ? paths.length - 1 : 0;
      const targetPath = paths[targetIndex];
      return {
        targetIndex,
        focusedPath: targetPath,
        anchorPath: targetPath,
        selectedPaths: new Set([targetPath]),
      };
    }

    const targetIndex = nextNavigationIndex(paths.length, currentIndex, key, { clamp: true, pageStep });
    const resolvedAnchorIndex = anchorPath !== null ? paths.indexOf(anchorPath) : -1;
    const anchorIndex = resolvedAnchorIndex !== -1 ? resolvedAnchorIndex : currentIndex;
    return {
      targetIndex,
      focusedPath: paths[targetIndex],
      anchorPath: paths[anchorIndex],
      selectedPaths: selectRangeBetween(paths, anchorIndex, targetIndex),
    };
  }

  const targetIndex = nextNavigationIndex(paths.length, currentIndex, key, { clamp: false, pageStep });
  const targetPath = paths[targetIndex];
  return {
    targetIndex,
    focusedPath: targetPath,
    anchorPath: targetPath,
    selectedPaths: new Set([targetPath]),
  };
}

/**
 * Toggles the focused row in `selectedPaths` (leaving other selected rows untouched) and updates the anchor.
 * Returns `null` when no row is focused.
 */
export function selectionAfterSpaceToggle(
  paths: readonly string[],
  currentIndex: number,
  selectedPaths: ReadonlySet<string>
): SpaceToggleResult | null {
  if (currentIndex < 0 || currentIndex >= paths.length) return null;
  const targetPath = paths[currentIndex];
  const next = new Set(selectedPaths);
  if (next.has(targetPath)) next.delete(targetPath);
  else next.add(targetPath);
  return { selectedPaths: next, anchorPath: targetPath };
}

/**
 * Classic MC/Total Commander Insert behavior: toggles the active row (defaulting to row 0 if none focused)
 * without clearing other selected rows, and advances focus one row down (clamped at the end).
 */
export function selectionAfterInsertToggle(
  paths: readonly string[],
  currentIndex: number,
  selectedPaths: ReadonlySet<string>
): InsertToggleResult | null {
  if (paths.length === 0) return null;
  const idx = currentIndex >= 0 && currentIndex < paths.length ? currentIndex : 0;
  const targetPath = paths[idx];
  const next = new Set(selectedPaths);
  if (next.has(targetPath)) next.delete(targetPath);
  else next.add(targetPath);
  const nextFocusIndex = Math.min(paths.length - 1, idx + 1);
  return {
    selectedPaths: next,
    focusedPath: paths[nextFocusIndex],
    anchorPath: targetPath,
    targetIndex: nextFocusIndex,
  };
}

/**
 * Computes the updated selection set and path anchor for a click on row `index`.
 */
export function selectionAfterRowClick(
  paths: readonly string[],
  index: number,
  selectedPaths: ReadonlySet<string>,
  anchorPath: string | null,
  modifiers: RowClickModifiers
): RowClickSelectionResult {
  const clickedPath = paths[index];
  const anchorIndex = anchorPath !== null ? paths.indexOf(anchorPath) : -1;

  if (modifiers.shiftKey && anchorIndex !== -1) {
    const additive = modifiers.ctrlKey || modifiers.metaKey;
    return {
      selectedPaths: selectRangeBetween(paths, anchorIndex, index, additive ? selectedPaths : undefined),
      anchorPath,
    };
  }
  if (modifiers.ctrlKey || modifiers.metaKey) {
    const next = new Set(selectedPaths);
    if (next.has(clickedPath)) next.delete(clickedPath);
    else next.add(clickedPath);
    return { selectedPaths: next, anchorPath: clickedPath };
  }
  return { selectedPaths: new Set([clickedPath]), anchorPath: clickedPath };
}

/**
 * Computes the next typeahead search buffer after typing `char`.
 * Repeating a single letter cycles matches unless an entry actually starts with the doubled prefix.
 */
export function nextTypeaheadBuffer(prev: string, char: string, names: readonly string[]): string {
  if (prev.length === 1 && prev.toLowerCase() === char.toLowerCase()) {
    const doubled = prev + char;
    const hasDouble = names.some((name) => name.toLowerCase().startsWith(doubled.toLowerCase()));
    const hasSingle = names.some((name) => name.toLowerCase().startsWith(char.toLowerCase()));
    if (hasDouble) return doubled;
    if (hasSingle) return prev;
    return doubled;
  }
  return prev + char;
}

/**
 * Finds the matching row index for a typeahead query.
 * Single-character queries cycle from `currentIndex + 1` wrapping around;
 * multi-character queries prefer a prefix match and fall back to a substring match.
 */
export function findTypeaheadMatchIndex(names: readonly string[], query: string, currentIndex: number): number {
  if (!query || names.length === 0) return -1;
  const q = query.toLowerCase();

  if (q.length === 1) {
    for (let i = 1; i <= names.length; i++) {
      const idx = (currentIndex + i) % names.length;
      if (names[idx].toLowerCase().startsWith(q)) {
        return idx;
      }
    }
    return -1;
  }

  const prefixIdx = names.findIndex((name) => name.toLowerCase().startsWith(q));
  if (prefixIdx !== -1) return prefixIdx;
  return names.findIndex((name) => name.toLowerCase().includes(q));
}
