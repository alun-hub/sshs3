import type { FileEntry } from '@shared/types/storage';

export type FileEntryKind = 'dir-symlink' | 'special-symlink' | 'file-symlink' | 'special' | 'dir' | 'file';

type EntryFlags = Pick<FileEntry, 'isDirectory' | 'isSymlink' | 'isSpecial'>;

/** Classifies a FileEntry for icon, styling, tooltip, and Properties display. */
export function fileEntryKind(entry: EntryFlags): FileEntryKind {
  if (entry.isSymlink) {
    if (entry.isDirectory) return 'dir-symlink';
    if (entry.isSpecial) return 'special-symlink';
    return 'file-symlink';
  }
  if (entry.isSpecial) return 'special';
  if (entry.isDirectory) return 'dir';
  return 'file';
}

/** Human-readable entry type for the Properties modal. */
export function formatFileEntryType(entry: EntryFlags): string {
  switch (fileEntryKind(entry)) {
    case 'dir-symlink':
      return 'Symbolic link (Folder)';
    case 'special-symlink':
      return 'Symbolic link (Special file)';
    case 'file-symlink':
      return 'Symbolic link';
    case 'special':
      return 'Special file (socket, pipe, or device)';
    case 'dir':
      return 'Folder';
    case 'file':
      return 'File';
  }
}

/** Hover tooltip for non-ordinary entries (symlinks and special files); undefined for plain files and folders. */
export function fileEntryTooltip(entry: EntryFlags): string | undefined {
  const kind = fileEntryKind(entry);
  if (kind === 'dir' || kind === 'file') return undefined;
  return formatFileEntryType(entry);
}
