export interface FileListColumnWidths {
  size: number;
  perms: number;
  modified: number;
}

/**
 * The three vertical dividers separating the four file-list columns:
 * - `'name-size'` sits between Name (`1fr`) and Size
 * - `'size-perms'` sits between Size and Perms
 * - `'perms-modified'` sits between Perms and Modified
 */
export type FileListColumnDivider = 'name-size' | 'size-perms' | 'perms-modified';

export const DEFAULT_FILE_LIST_COLUMNS: Readonly<FileListColumnWidths> = {
  size: 72,
  perms: 78,
  modified: 128,
};

/** Schema version stored alongside saved widths; bumped when defaults widen (v2 widens Perms for symbolic rwxr-xr-x). */
export const COLUMN_WIDTHS_VERSION = 2;

export const FILE_LIST_COLUMN_LIMITS = {
  minName: 120,
  size: { min: 48, max: 200 },
  perms: { min: 44, max: 180 },
  modified: { min: 76, max: 260 },
} as const;

/** Padding (12px + 18px) + three 8px grid gaps inside the header row. */
const HEADER_CHROME_PX = 54;

export const FILE_LIST_COLUMN_NUDGE_PX = 12;

function clampInt(value: number, min: number, max: number): number {
  return Math.round(Math.min(max, Math.max(min, value)));
}

/** Clamps arbitrary widths into valid integer pixel bounds. */
export function clampColumnWidths(widths: Partial<FileListColumnWidths> | null | undefined): FileListColumnWidths {
  const size = typeof widths?.size === 'number' && Number.isFinite(widths.size) ? widths.size : DEFAULT_FILE_LIST_COLUMNS.size;
  const perms = typeof widths?.perms === 'number' && Number.isFinite(widths.perms) ? widths.perms : DEFAULT_FILE_LIST_COLUMNS.perms;
  const modified = typeof widths?.modified === 'number' && Number.isFinite(widths.modified) ? widths.modified : DEFAULT_FILE_LIST_COLUMNS.modified;
  return {
    size: clampInt(size, FILE_LIST_COLUMN_LIMITS.size.min, FILE_LIST_COLUMN_LIMITS.size.max),
    perms: clampInt(perms, FILE_LIST_COLUMN_LIMITS.perms.min, FILE_LIST_COLUMN_LIMITS.perms.max),
    modified: clampInt(modified, FILE_LIST_COLUMN_LIMITS.modified.min, FILE_LIST_COLUMN_LIMITS.modified.max),
  };
}

/** Builds the CSS `grid-template-columns` value shared by the header row and virtualized file rows. */
export function formatFileListGridColumns(widths: FileListColumnWidths): string {
  return `minmax(${FILE_LIST_COLUMN_LIMITS.minName}px, 1fr) ${widths.size}px ${widths.perms}px ${widths.modified}px`;
}

/**
 * Applies a horizontal drag delta (`deltaPx > 0` moves the divider right, `deltaPx < 0` moves it left)
 * to one of the three column dividers. Keeps 1:1 cursor tracking with the moved divider while respecting
 * per-column `[min, max]` limits and keeping Name at least `minName` px wide when `containerWidth > 0`.
 */
export function resizeFileListColumn(
  current: FileListColumnWidths,
  divider: FileListColumnDivider,
  deltaPx: number,
  containerWidth = 0
): FileListColumnWidths {
  const dx = Math.round(deltaPx);
  if (dx === 0 || !Number.isFinite(dx)) return current;

  const { size: limSize, perms: limPerms, modified: limMod, minName } = FILE_LIST_COLUMN_LIMITS;
  let { size, perms, modified } = current;
  const availNameShrink =
    containerWidth > 0 ? Math.max(0, Math.floor(containerWidth - HEADER_CHROME_PX - minName - (size + perms + modified))) : Infinity;

  if (divider === 'name-size') {
    if (dx > 0) {
      // Moving divider right: Name grows, columns to the right shrink (Size first, then Perms, then Modified).
      let rem = dx;
      const takeSize = Math.min(rem, size - limSize.min);
      size -= takeSize;
      rem -= takeSize;
      const takePerms = Math.min(rem, perms - limPerms.min);
      perms -= takePerms;
      rem -= takePerms;
      const takeMod = Math.min(rem, modified - limMod.min);
      modified -= takeMod;
    } else {
      // Moving divider left: Size grows, Name shrinks.
      const grow = Math.min(-dx, limSize.max - size, availNameShrink);
      size += grow;
    }
  } else if (divider === 'size-perms') {
    if (dx > 0) {
      // Moving divider right: Size grows, Perms (then Modified) shrinks; Name stays fixed.
      const maxGrow = Math.min(dx, limSize.max - size, (perms - limPerms.min) + (modified - limMod.min));
      size += maxGrow;
      const takePerms = Math.min(maxGrow, perms - limPerms.min);
      perms -= takePerms;
      modified -= maxGrow - takePerms;
    } else {
      // Moving divider left: Perms grows, Size shrinks first, then Name absorbs the rest.
      const maxGrow = Math.min(-dx, limPerms.max - perms, (size - limSize.min) + availNameShrink);
      perms += maxGrow;
      const takeSize = Math.min(maxGrow, size - limSize.min);
      size -= takeSize;
    }
  } else {
    // 'perms-modified'
    if (dx > 0) {
      // Moving divider right: Perms grows, Modified shrinks; Name and Size stay fixed.
      const maxGrow = Math.min(dx, limPerms.max - perms, modified - limMod.min);
      perms += maxGrow;
      modified -= maxGrow;
    } else {
      // Moving divider left: Modified grows, Perms shrinks first, then Size, then Name absorbs the rest.
      const maxGrow = Math.min(
        -dx,
        limMod.max - modified,
        (perms - limPerms.min) + (size - limSize.min) + availNameShrink
      );
      modified += maxGrow;
      let rem = maxGrow;
      const takePerms = Math.min(rem, perms - limPerms.min);
      perms -= takePerms;
      rem -= takePerms;
      const takeSize = Math.min(rem, size - limSize.min);
      size -= takeSize;
    }
  }

  return { size, perms, modified };
}

export function columnWidthsStorageKey(scope?: string): string {
  return scope ? `fileList.columnWidths.${scope}` : 'fileList.columnWidths';
}

/**
 * Migrates a parsed `localStorage` column-width payload to the current schema version.
 * Unversioned payloads (v1) get their `perms` column widened once to fit symbolic `rwxr-xr-x`;
 * versioned payloads are respected verbatim so users can still narrow the column afterwards.
 */
export function migrateStoredColumnWidths(parsed: unknown): { widths: FileListColumnWidths; migrated: boolean } {
  const obj = parsed && typeof parsed === 'object' ? (parsed as Partial<FileListColumnWidths> & { v?: unknown }) : null;
  const clamped = clampColumnWidths(obj);
  const version = typeof obj?.v === 'number' && Number.isFinite(obj.v) ? obj.v : 1;
  if (version >= COLUMN_WIDTHS_VERSION) {
    return { widths: clamped, migrated: false };
  }
  return {
    widths: {
      ...clamped,
      perms: Math.max(clamped.perms, DEFAULT_FILE_LIST_COLUMNS.perms),
    },
    migrated: true,
  };
}

export function loadFileListColumnWidths(scope?: string): FileListColumnWidths {
  try {
    const raw = window.localStorage.getItem(columnWidthsStorageKey(scope));
    if (!raw) return { ...DEFAULT_FILE_LIST_COLUMNS };
    const { widths, migrated } = migrateStoredColumnWidths(JSON.parse(raw));
    if (migrated) {
      saveFileListColumnWidths(widths, scope);
    }
    return widths;
  } catch {
    return { ...DEFAULT_FILE_LIST_COLUMNS };
  }
}

export function saveFileListColumnWidths(widths: FileListColumnWidths, scope?: string): void {
  try {
    window.localStorage.setItem(
      columnWidthsStorageKey(scope),
      JSON.stringify({ ...widths, v: COLUMN_WIDTHS_VERSION })
    );
  } catch {
    // Ignore storage quota or disabled-storage errors.
  }
}
