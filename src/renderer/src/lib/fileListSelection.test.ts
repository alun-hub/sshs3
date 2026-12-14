import { describe, expect, it } from 'vitest';
import {
  findTypeaheadMatchIndex,
  nextNavigationIndex,
  nextTypeaheadBuffer,
  selectionAfterRowClick,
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

  it('steps and wraps around at list boundaries', () => {
    expect(nextNavigationIndex(4, 1, 'ArrowDown')).toBe(2);
    expect(nextNavigationIndex(4, 3, 'ArrowDown')).toBe(0);
    expect(nextNavigationIndex(4, 2, 'ArrowUp')).toBe(1);
    expect(nextNavigationIndex(4, 0, 'ArrowUp')).toBe(3);
  });

  it('jumps to first and last items for Home and End', () => {
    expect(nextNavigationIndex(4, 2, 'Home')).toBe(0);
    expect(nextNavigationIndex(4, 1, 'End')).toBe(3);
  });
});

describe('selectionAfterRowClick', () => {
  const paths = ['/a', '/b', '/c', '/d'];
  const plain = { shiftKey: false, ctrlKey: false, metaKey: false };

  it('selects only the clicked row on a plain click', () => {
    const res = selectionAfterRowClick(paths, 2, new Set(['/a', '/b']), 0, plain);
    expect([...res.selectedPaths]).toEqual(['/c']);
    expect(res.lastClickedIndex).toBe(2);
  });

  it('toggles membership on Ctrl+click or Meta+click without mutating the input set', () => {
    const initial = new Set(['/a']);
    const added = selectionAfterRowClick(paths, 2, initial, 0, { ...plain, ctrlKey: true });
    expect([...added.selectedPaths]).toEqual(['/a', '/c']);
    expect(added.lastClickedIndex).toBe(2);
    expect([...initial]).toEqual(['/a']);

    const removed = selectionAfterRowClick(paths, 0, added.selectedPaths, 2, { ...plain, metaKey: true });
    expect([...removed.selectedPaths]).toEqual(['/c']);
    expect(removed.lastClickedIndex).toBe(0);
  });

  it('adds the inclusive range between lastClickedIndex and clicked index on Shift+click', () => {
    const res = selectionAfterRowClick(paths, 3, new Set(['/b']), 1, { ...plain, shiftKey: true });
    expect([...res.selectedPaths].sort()).toEqual(['/b', '/c', '/d']);
    expect(res.lastClickedIndex).toBe(1);
  });

  it('treats Shift+click without an anchor as a plain click', () => {
    const res = selectionAfterRowClick(paths, 2, new Set(), null, { ...plain, shiftKey: true });
    expect([...res.selectedPaths]).toEqual(['/c']);
    expect(res.lastClickedIndex).toBe(2);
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
