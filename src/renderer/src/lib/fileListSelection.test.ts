import { describe, expect, it } from 'vitest';
import {
  findTypeaheadMatchIndex,
  nextNavigationIndex,
  nextTypeaheadBuffer,
  selectRangeBetween,
  selectionAfterInsertToggle,
  selectionAfterKeyNavigation,
  selectionAfterRowClick,
  selectionAfterSpaceToggle,
} from './fileListSelection';

describe('nextNavigationIndex', () => {
  it('returns -1 for an empty list', () => {
    expect(nextNavigationIndex(0, -1, 'ArrowDown')).toBe(-1);
    expect(nextNavigationIndex(0, 0, 'ArrowUp')).toBe(-1);
    expect(nextNavigationIndex(0, 0, 'Home')).toBe(-1);
    expect(nextNavigationIndex(0, 0, 'End')).toBe(-1);
  });

  it('starts at 0 for ArrowDown and last item for ArrowUp when nothing is active', () => {
    expect(nextNavigationIndex(4, -1, 'ArrowDown')).toBe(0);
    expect(nextNavigationIndex(4, -1, 'ArrowUp')).toBe(3);
  });

  it('steps and wraps around at list boundaries by default', () => {
    expect(nextNavigationIndex(4, 1, 'ArrowDown')).toBe(2);
    expect(nextNavigationIndex(4, 3, 'ArrowDown')).toBe(0);
    expect(nextNavigationIndex(4, 2, 'ArrowUp')).toBe(1);
    expect(nextNavigationIndex(4, 0, 'ArrowUp')).toBe(3);
  });

  it('clamps at boundaries when clamp is true', () => {
    expect(nextNavigationIndex(4, 3, 'ArrowDown', { clamp: true })).toBe(3);
    expect(nextNavigationIndex(4, 0, 'ArrowUp', { clamp: true })).toBe(0);
    expect(nextNavigationIndex(4, -1, 'ArrowDown', { clamp: true })).toBe(0);
    expect(nextNavigationIndex(4, -1, 'ArrowUp', { clamp: true })).toBe(3);
  });

  it('jumps to first and last items for Home and End', () => {
    expect(nextNavigationIndex(4, 2, 'Home')).toBe(0);
    expect(nextNavigationIndex(4, 1, 'End')).toBe(3);
  });

  it('steps by pageStep and clamps at ends for PageDown and PageUp', () => {
    expect(nextNavigationIndex(20, 2, 'PageDown', { pageStep: 5 })).toBe(7);
    expect(nextNavigationIndex(20, 17, 'PageDown', { pageStep: 5 })).toBe(19);
    expect(nextNavigationIndex(20, 10, 'PageUp', { pageStep: 5 })).toBe(5);
    expect(nextNavigationIndex(20, 2, 'PageUp', { pageStep: 5 })).toBe(0);
    expect(nextNavigationIndex(20, -1, 'PageDown', { pageStep: 5 })).toBe(0);
    expect(nextNavigationIndex(20, -1, 'PageUp', { pageStep: 5 })).toBe(19);
  });
});

describe('selectRangeBetween', () => {
  const paths = ['/a', '/b', '/c', '/d'];

  it('selects inclusive forward and backward ranges', () => {
    expect([...selectRangeBetween(paths, 1, 3)]).toEqual(['/b', '/c', '/d']);
    expect([...selectRangeBetween(paths, 3, 1)]).toEqual(['/b', '/c', '/d']);
  });

  it('unions with preserveExisting when provided without mutating it', () => {
    const existing = new Set(['/a']);
    const result = selectRangeBetween(paths, 2, 3, existing);
    expect([...result]).toEqual(['/a', '/c', '/d']);
    expect([...existing]).toEqual(['/a']);
  });
});

describe('selectionAfterKeyNavigation', () => {
  const paths = ['/a', '/b', '/c', '/d'];

  it('returns null on empty list or Ctrl+Shift combination', () => {
    expect(selectionAfterKeyNavigation([], -1, 'ArrowDown', null, { shiftKey: false, ctrlKey: false })).toBeNull();
    expect(selectionAfterKeyNavigation(paths, 0, 'ArrowDown', '/a', { shiftKey: true, ctrlKey: true })).toBeNull();
  });

  it('moves focus, anchor, and single selection on plain navigation (wrapping at ends)', () => {
    const res = selectionAfterKeyNavigation(paths, 3, 'ArrowDown', '/d', { shiftKey: false, ctrlKey: false });
    expect(res).toEqual({
      targetIndex: 0,
      focusedPath: '/a',
      anchorPath: '/a',
      selectedPaths: new Set(['/a']),
    });
  });

  it('extends, shrinks, reverses, and clamps range selection on Shift+Arrow', () => {
    // Expand down from /b (1) -> /c (2)
    const step1 = selectionAfterKeyNavigation(paths, 1, 'ArrowDown', '/b', { shiftKey: true, ctrlKey: false })!;
    expect([...step1.selectedPaths!]).toEqual(['/b', '/c']);
    expect(step1.anchorPath).toBe('/b');
    expect(step1.focusedPath).toBe('/c');

    // Expand further -> /d (3)
    const step2 = selectionAfterKeyNavigation(paths, 2, 'ArrowDown', step1.anchorPath, { shiftKey: true, ctrlKey: false })!;
    expect([...step2.selectedPaths!]).toEqual(['/b', '/c', '/d']);

    // Clamps at end (does not wrap)
    const clamped = selectionAfterKeyNavigation(paths, 3, 'ArrowDown', step2.anchorPath, { shiftKey: true, ctrlKey: false })!;
    expect(clamped.targetIndex).toBe(3);
    expect([...clamped.selectedPaths!]).toEqual(['/b', '/c', '/d']);

    // Shrink back up -> /c (2) drops /d
    const shrunk = selectionAfterKeyNavigation(paths, 3, 'ArrowUp', step2.anchorPath, { shiftKey: true, ctrlKey: false })!;
    expect([...shrunk.selectedPaths!]).toEqual(['/b', '/c']);

    // Reverse past anchor -> /a (0)
    const reversed = selectionAfterKeyNavigation(paths, 1, 'ArrowUp', '/b', { shiftKey: true, ctrlKey: false })!;
    expect([...reversed.selectedPaths!]).toEqual(['/a', '/b']);
  });

  it('selects single boundary item when Shift+Arrow is pressed with currentIndex === -1', () => {
    const down = selectionAfterKeyNavigation(paths, -1, 'ArrowDown', null, { shiftKey: true, ctrlKey: false })!;
    expect(down.targetIndex).toBe(0);
    expect([...down.selectedPaths!]).toEqual(['/a']);
    expect(down.anchorPath).toBe('/a');

    const up = selectionAfterKeyNavigation(paths, -1, 'ArrowUp', null, { shiftKey: true, ctrlKey: false })!;
    expect(up.targetIndex).toBe(3);
    expect([...up.selectedPaths!]).toEqual(['/d']);
    expect(up.anchorPath).toBe('/d');
  });

  it('falls back to currentIndex when anchorPath is no longer in the list', () => {
    const res = selectionAfterKeyNavigation(paths, 1, 'ArrowDown', '/deleted', { shiftKey: true, ctrlKey: false })!;
    expect(res.anchorPath).toBe('/b');
    expect([...res.selectedPaths!]).toEqual(['/b', '/c']);
  });

  it('moves only focus (clamped) on Ctrl+Arrow and returns selectedPaths: null', () => {
    const moved = selectionAfterKeyNavigation(paths, 0, 'ArrowDown', '/a', { shiftKey: false, ctrlKey: true })!;
    expect(moved).toEqual({
      targetIndex: 1,
      focusedPath: '/b',
      anchorPath: '/a',
      selectedPaths: null,
    });

    const clamped = selectionAfterKeyNavigation(paths, 3, 'ArrowDown', '/a', { shiftKey: false, ctrlKey: true })!;
    expect(clamped.targetIndex).toBe(3);
    expect(clamped.selectedPaths).toBeNull();
  });
});

describe('selectionAfterSpaceToggle', () => {
  const paths = ['/a', '/b', '/c'];

  it('returns null when no row is focused', () => {
    expect(selectionAfterSpaceToggle(paths, -1, new Set(['/a']))).toBeNull();
  });

  it('adds or removes only the focused row while preserving other selections', () => {
    const added = selectionAfterSpaceToggle(paths, 2, new Set(['/a']))!;
    expect([...added.selectedPaths]).toEqual(['/a', '/c']);
    expect(added.anchorPath).toBe('/c');

    const removed = selectionAfterSpaceToggle(paths, 0, added.selectedPaths)!;
    expect([...removed.selectedPaths]).toEqual(['/c']);
    expect(removed.anchorPath).toBe('/a');

    const emptied = selectionAfterSpaceToggle(paths, 2, removed.selectedPaths)!;
    expect([...emptied.selectedPaths]).toEqual([]);
    expect(emptied.anchorPath).toBe('/c');
  });
});

describe('selectionAfterInsertToggle', () => {
  const paths = ['/a', '/b', '/c'];

  it('returns null on an empty list', () => {
    expect(selectionAfterInsertToggle([], -1, new Set())).toBeNull();
  });

  it('toggles current row without clearing others and advances focus down (clamped at end)', () => {
    const first = selectionAfterInsertToggle(paths, 0, new Set())!;
    expect([...first.selectedPaths]).toEqual(['/a']);
    expect(first.anchorPath).toBe('/a');
    expect(first.focusedPath).toBe('/b');
    expect(first.targetIndex).toBe(1);

    const second = selectionAfterInsertToggle(paths, 2, first.selectedPaths)!;
    expect([...second.selectedPaths]).toEqual(['/a', '/c']);
    expect(second.focusedPath).toBe('/c');
    expect(second.targetIndex).toBe(2);

    const untoggled = selectionAfterInsertToggle(paths, 2, second.selectedPaths)!;
    expect([...untoggled.selectedPaths]).toEqual(['/a']);
  });
});

describe('selectionAfterRowClick', () => {
  const paths = ['/a', '/b', '/c', '/d'];
  const plain = { shiftKey: false, ctrlKey: false, metaKey: false };

  it('selects only the clicked row on a plain click', () => {
    const res = selectionAfterRowClick(paths, 2, new Set(['/a', '/b']), '/a', plain);
    expect([...res.selectedPaths]).toEqual(['/c']);
    expect(res.anchorPath).toBe('/c');
  });

  it('toggles membership on Ctrl+click or Meta+click without mutating the input set', () => {
    const initial = new Set(['/a']);
    const added = selectionAfterRowClick(paths, 2, initial, '/a', { ...plain, ctrlKey: true });
    expect([...added.selectedPaths]).toEqual(['/a', '/c']);
    expect(added.anchorPath).toBe('/c');
    expect([...initial]).toEqual(['/a']);

    const removed = selectionAfterRowClick(paths, 0, added.selectedPaths, '/c', { ...plain, metaKey: true });
    expect([...removed.selectedPaths]).toEqual(['/c']);
    expect(removed.anchorPath).toBe('/a');
  });

  it('replaces selection with inclusive range on Shift+click so shrinking works', () => {
    const expanded = selectionAfterRowClick(paths, 3, new Set(['/b']), '/b', { ...plain, shiftKey: true });
    expect([...expanded.selectedPaths]).toEqual(['/b', '/c', '/d']);
    expect(expanded.anchorPath).toBe('/b');

    const shrunk = selectionAfterRowClick(paths, 2, expanded.selectedPaths, expanded.anchorPath, {
      ...plain,
      shiftKey: true,
    });
    expect([...shrunk.selectedPaths]).toEqual(['/b', '/c']);
    expect(shrunk.anchorPath).toBe('/b');
  });

  it('adds inclusive range to existing selection on Ctrl/Cmd+Shift+click', () => {
    const res = selectionAfterRowClick(paths, 3, new Set(['/a', '/c']), '/c', {
      shiftKey: true,
      ctrlKey: true,
      metaKey: false,
    });
    expect([...res.selectedPaths]).toEqual(['/a', '/c', '/d']);
    expect(res.anchorPath).toBe('/c');
  });

  it('treats Shift+click without a valid anchor in the list as a plain click', () => {
    const res = selectionAfterRowClick(paths, 2, new Set(), null, { ...plain, shiftKey: true });
    expect([...res.selectedPaths]).toEqual(['/c']);
    expect(res.anchorPath).toBe('/c');

    const stale = selectionAfterRowClick(paths, 2, new Set(['/a']), '/missing', { ...plain, shiftKey: true });
    expect([...stale.selectedPaths]).toEqual(['/c']);
    expect(stale.anchorPath).toBe('/c');
  });
});

describe('nextTypeaheadBuffer', () => {
  it('appends characters normally', () => {
    expect(nextTypeaheadBuffer('', 'c', ['config.json'])).toBe('c');
    expect(nextTypeaheadBuffer('c', 'o', ['config.json'])).toBe('co');
  });

  it('keeps single letter for cycling when repeated and no entry starts with doubled letter', () => {
    expect(nextTypeaheadBuffer('a', 'a', ['alpha', 'apricot'])).toBe('a');
  });

  it('keeps doubled letter when an entry starts with it', () => {
    expect(nextTypeaheadBuffer('a', 'a', ['aardvark', 'alpha'])).toBe('aa');
  });
});

describe('findTypeaheadMatchIndex', () => {
  const names = ['alpha.txt', 'apricot.txt', 'beta.txt', 'config.json'];

  it('cycles single-character matches starting after currentIndex', () => {
    expect(findTypeaheadMatchIndex(names, 'a', -1)).toBe(0);
    expect(findTypeaheadMatchIndex(names, 'a', 0)).toBe(1);
    expect(findTypeaheadMatchIndex(names, 'a', 1)).toBe(0);
  });

  it('prefers prefix matches and falls back to substring matches for multi-char queries', () => {
    expect(findTypeaheadMatchIndex(names, 'ap', 0)).toBe(1);
    expect(findTypeaheadMatchIndex(names, 'json', 0)).toBe(3);
    expect(findTypeaheadMatchIndex(names, 'zzz', 0)).toBe(-1);
  });
});
