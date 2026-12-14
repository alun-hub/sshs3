import { describe, expect, it } from 'vitest';
import { fileEntryKind, fileEntryTooltip, formatFileEntryType } from './fileEntryDisplay';

describe('fileEntryDisplay', () => {
  it('classifies plain files and folders without adding a tooltip', () => {
    expect(fileEntryKind({ isDirectory: false })).toBe('file');
    expect(formatFileEntryType({ isDirectory: false })).toBe('File');
    expect(fileEntryTooltip({ isDirectory: false })).toBeUndefined();

    expect(fileEntryKind({ isDirectory: true })).toBe('dir');
    expect(formatFileEntryType({ isDirectory: true })).toBe('Folder');
    expect(fileEntryTooltip({ isDirectory: true })).toBeUndefined();
  });

  it('classifies file, folder, and special symlinks distinctly with tooltips', () => {
    expect(fileEntryKind({ isDirectory: false, isSymlink: true })).toBe('file-symlink');
    expect(formatFileEntryType({ isDirectory: false, isSymlink: true })).toBe('Symbolic link');
    expect(fileEntryTooltip({ isDirectory: false, isSymlink: true })).toBe('Symbolic link');

    expect(fileEntryKind({ isDirectory: true, isSymlink: true })).toBe('dir-symlink');
    expect(formatFileEntryType({ isDirectory: true, isSymlink: true })).toBe('Symbolic link (Folder)');
    expect(fileEntryTooltip({ isDirectory: true, isSymlink: true })).toBe('Symbolic link (Folder)');

    expect(fileEntryKind({ isDirectory: false, isSymlink: true, isSpecial: true })).toBe('special-symlink');
    expect(formatFileEntryType({ isDirectory: false, isSymlink: true, isSpecial: true })).toBe(
      'Symbolic link (Special file)'
    );
  });

  it('classifies non-symlink special files (FIFOs, sockets, devices)', () => {
    expect(fileEntryKind({ isDirectory: false, isSpecial: true })).toBe('special');
    expect(formatFileEntryType({ isDirectory: false, isSpecial: true })).toBe(
      'Special file (socket, pipe, or device)'
    );
    expect(fileEntryTooltip({ isDirectory: false, isSpecial: true })).toBe(
      'Special file (socket, pipe, or device)'
    );
  });
});
