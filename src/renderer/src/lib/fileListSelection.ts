export type FileListNavKey = 'ArrowDown' | 'ArrowUp' | 'Home' | 'End';

export interface RowClickModifiers {
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

export interface RowClickSelectionResult {
  selectedPaths: Set<string>;
  lastClickedIndex: number | null;
}

/**
 * Computes the next row index for keyboard list navigation.
 * ArrowDown and ArrowUp wrap around at the ends; returns -1 for an empty list.
 */
export function nextNavigationIndex(count: number, currentIndex: number, key: FileListNavKey): number {
  if (count <= 0) return -1;
  switch (key) {
    case 'ArrowDown':
      if (currentIndex === -1) return 0;
      return currentIndex < count - 1 ? currentIndex + 1 : 0;
    case 'ArrowUp':
      if (currentIndex === -1) return count - 1;
      return currentIndex > 0 ? currentIndex - 1 : count - 1;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
  }
}

/**
 * Computes the updated selection set and anchor index for a click on row `index`.
 */
export function selectionAfterRowClick(
  paths: readonly string[],
  index: number,
  selectedPaths: ReadonlySet<string>,
  lastClickedIndex: number | null,
  modifiers: RowClickModifiers
): RowClickSelectionResult {
  const clickedPath = paths[index];
  if (modifiers.shiftKey && lastClickedIndex !== null) {
    const start = Math.min(lastClickedIndex, index);
    const end = Math.max(lastClickedIndex, index);
    const range = new Set(selectedPaths);
    for (let i = start; i <= end; i++) {
      range.add(paths[i]);
    }
    return { selectedPaths: range, lastClickedIndex };
  }
  if (modifiers.ctrlKey || modifiers.metaKey) {
    const next = new Set(selectedPaths);
    if (next.has(clickedPath)) next.delete(clickedPath);
    else next.add(clickedPath);
    return { selectedPaths: next, lastClickedIndex: index };
  }
  return { selectedPaths: new Set([clickedPath]), lastClickedIndex: index };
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
