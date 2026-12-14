// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  COLUMN_WIDTHS_VERSION,
  DEFAULT_FILE_LIST_COLUMNS,
  FILE_LIST_COLUMN_LIMITS,
  clampColumnWidths,
  columnWidthsStorageKey,
  formatFileListGridColumns,
  loadFileListColumnWidths,
  migrateStoredColumnWidths,
  resizeFileListColumn,
  saveFileListColumnWidths,
} from './fileListColumns';

describe('fileListColumns', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('formats grid-template-columns with minmax(120px, 1fr) for Name and pixel widths for the rest', () => {
    expect(formatFileListGridColumns(DEFAULT_FILE_LIST_COLUMNS)).toBe('minmax(120px, 1fr) 72px 78px 128px');
  });

  it('clamps out-of-range and invalid values', () => {
    expect(clampColumnWidths({ size: 10, perms: 999, modified: Number.NaN })).toEqual({
      size: FILE_LIST_COLUMN_LIMITS.size.min,
      perms: FILE_LIST_COLUMN_LIMITS.perms.max,
      modified: DEFAULT_FILE_LIST_COLUMNS.modified,
    });
  });

  it('tracks divider 1:1 when dragging name-size left or right', () => {
    const start = { size: 72, perms: 52, modified: 128 }; // sum 252
    // Drag left by 30px -> Size grows by 30px
    const left = resizeFileListColumn(start, 'name-size', -30, 600);
    expect(left).toEqual({ size: 102, perms: 52, modified: 128 });
    expect(left.size + left.perms + left.modified).toBe(282); // x0 moved -30px

    // Drag right by 40px -> Size shrinks 24px (72->48 min), Perms shrinks 8px (52->44 min), Modified shrinks 8px (128->120)
    const right = resizeFileListColumn(start, 'name-size', 40, 600);
    expect(right).toEqual({ size: 48, perms: 44, modified: 120 });
    expect(right.size + right.perms + right.modified).toBe(212); // x0 moved +40px
  });

  it('tracks divider 1:1 when dragging size-perms left or right', () => {
    const start = { size: 72, perms: 52, modified: 128 };
    // Drag left by 40px -> Perms grows +40 (52->92), Size shrinks down to min 48 (-24), Name absorbs -16
    const left = resizeFileListColumn(start, 'size-perms', -40, 600);
    expect(left).toEqual({ size: 48, perms: 92, modified: 128 });
    expect(left.perms + left.modified).toBe(220); // was 180 -> x1 moved -40px

    // Drag right by 20px -> Size grows +20 (72->92), Perms shrinks -8 to min 44, Modified shrinks -12 (128->116)
    const right = resizeFileListColumn(start, 'size-perms', 20, 600);
    expect(right).toEqual({ size: 92, perms: 44, modified: 116 });
    expect(right.perms + right.modified).toBe(160); // was 180 -> x1 moved +20px
    expect(right.size + right.perms + right.modified).toBe(252); // x0 stayed fixed
  });

  it('tracks divider 1:1 when dragging perms-modified left or right', () => {
    const start = { size: 72, perms: 52, modified: 128 };
    // Drag right by 20px -> Perms grows +20 (52->72), Modified shrinks -20 (128->108)
    const right = resizeFileListColumn(start, 'perms-modified', 20, 600);
    expect(right).toEqual({ size: 72, perms: 72, modified: 108 });

    // Drag left by 30px -> Modified grows +30 (128->158), Perms shrinks -8 (52->44), Size shrinks -22 (72->50)
    const left = resizeFileListColumn(start, 'perms-modified', -30, 600);
    expect(left).toEqual({ size: 50, perms: 44, modified: 158 });
  });

  it('never lets right columns squeeze Name below minName when containerWidth is known', () => {
    // Overhead = 54, minName = 120, default right sum = 278 -> total = 452. With containerWidth = 472, only 20px left for Name shrink.
    const next = resizeFileListColumn(DEFAULT_FILE_LIST_COLUMNS, 'name-size', -100, 472);
    expect(next.size).toBe(92); // 72 + 20
  });

  it('persists and loads widths per scope with schema version and recovers from corrupt JSON', () => {
    const leftWidths = { size: 90, perms: 52, modified: 150 };
    saveFileListColumnWidths(leftWidths, 'left');
    // Saved at current version: narrower perms width is preserved verbatim
    expect(loadFileListColumnWidths('left')).toEqual(leftWidths);
    expect(JSON.parse(window.localStorage.getItem(columnWidthsStorageKey('left')) || '{}')).toEqual({
      ...leftWidths,
      v: COLUMN_WIDTHS_VERSION,
    });
    // Fresh scope returns defaults without polluting localStorage
    expect(loadFileListColumnWidths('right')).toEqual(DEFAULT_FILE_LIST_COLUMNS);
    expect(window.localStorage.getItem(columnWidthsStorageKey('right'))).toBeNull();

    window.localStorage.setItem(columnWidthsStorageKey('right'), '{not-json');
    expect(loadFileListColumnWidths('right')).toEqual(DEFAULT_FILE_LIST_COLUMNS);
  });

  it('migrates unversioned stored widths once to widen narrow perms and preserves wider perms', () => {
    expect(migrateStoredColumnWidths({ size: 80, perms: 52, modified: 120 })).toEqual({
      widths: { size: 80, perms: DEFAULT_FILE_LIST_COLUMNS.perms, modified: 120 },
      migrated: true,
    });
    expect(migrateStoredColumnWidths({ size: 80, perms: 110, modified: 120 })).toEqual({
      widths: { size: 80, perms: 110, modified: 120 },
      migrated: true,
    });
    expect(migrateStoredColumnWidths({ size: 80, perms: 50, modified: 120, v: COLUMN_WIDTHS_VERSION })).toEqual({
      widths: { size: 80, perms: 50, modified: 120 },
      migrated: false,
    });

    // End-to-end localStorage migration writes back v2 so subsequent narrow resizes stick
    window.localStorage.setItem(columnWidthsStorageKey('left'), JSON.stringify({ size: 88, perms: 52, modified: 140 }));
    expect(loadFileListColumnWidths('left')).toEqual({
      size: 88,
      perms: DEFAULT_FILE_LIST_COLUMNS.perms,
      modified: 140,
    });
    expect(JSON.parse(window.localStorage.getItem(columnWidthsStorageKey('left')) || '{}')).toEqual({
      size: 88,
      perms: DEFAULT_FILE_LIST_COLUMNS.perms,
      modified: 140,
      v: COLUMN_WIDTHS_VERSION,
    });
  });
});
