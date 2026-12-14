import { describe, expect, it, vi } from 'vitest';
import type { FileEntry } from '@shared/types/storage';
import { showInFileManagerLabel } from '../../src/renderer/src/lib/platform';
import {
  buildContextMenuItems,
  type FilePaneContextMenuInput,
} from '../../src/renderer/src/components/FileManager/filePaneContextMenu';

const fileEntry: FileEntry = { name: 'notes.txt', path: '/tmp/notes.txt', size: 12, isDirectory: false };
const folderEntry: FileEntry = { name: 'docs', path: '/tmp/docs', size: 0, isDirectory: true };

function makeInput(overrides: Partial<FilePaneContextMenuInput> = {}): FilePaneContextMenuInput {
  return {
    contextMenuOpen: true,
    selectedEntries: [fileEntry],
    sourceType: 'local',
    currentPath: '/tmp',
    clipboard: null,
    gitIntegrationEnabled: false,
    gitStatus: null,
    supportsChmod: true,
    isBucketEntry: false,
    isS3ObjectEntry: false,
    selectedAreAllFiles: true,
    handleOpen: vi.fn(),
    handleOpenExternal: vi.fn(),
    handleShowInFolder: vi.fn(),
    handleCut: vi.fn(),
    handleCopy: vi.fn(),
    handlePaste: vi.fn(),
    handleRenameStart: vi.fn(),
    handleDownloadTo: vi.fn(),
    handleGitPull: vi.fn(),
    handleDelete: vi.fn(),
    handleNewFolder: vi.fn(),
    handleNewFile: vi.fn(),
    handleCompress: vi.fn(),
    handleExtract: vi.fn(),
    setPatternOpen: vi.fn(),
    handleInvertSelection: vi.fn(),
    load: vi.fn(),
    setSyncModalOpen: vi.fn(),
    setEditorTailMode: vi.fn(),
    setEditorEntry: vi.fn(),
    setChmodOpen: vi.fn(),
    setAddToDotfilesOpen: vi.fn(),
    setTagsOpen: vi.fn(),
    setBucketPolicyOpen: vi.fn(),
    setVersionsOpen: vi.fn(),
    setPresignedOpen: vi.fn(),
    setGitCloneTargetDir: vi.fn(),
    setGitCloneOpen: vi.fn(),
    setPropertiesOpen: vi.fn(),
    setCertificateOpen: vi.fn(),
    setSearchOpen: vi.fn(),
    ...overrides,
  };
}

describe('showInFileManagerLabel', () => {
  it('returns the OS-idiomatic label for Windows, macOS, and Linux', () => {
    expect(showInFileManagerLabel({ isWindows: true, isMac: false })).toBe('Show in Explorer');
    expect(showInFileManagerLabel({ isWindows: false, isMac: true })).toBe('Reveal in Finder');
    expect(showInFileManagerLabel({ isWindows: false, isMac: false })).toBe('Show in File Manager');
  });
});

describe('buildContextMenuItems show-in-folder item', () => {
  it('shows the item with OS-appropriate labels for a single local file or folder and invokes handleShowInFolder', () => {
    const handleShowInFolder = vi.fn();

    const winItem = buildContextMenuItems(
      makeInput({ handleShowInFolder, platform: { isWindows: true, isMac: false } })
    ).find((it) => it.key === 'show-in-folder');
    expect(winItem?.label).toBe('Show in Explorer');
    winItem?.onSelect?.();
    expect(handleShowInFolder).toHaveBeenCalledWith(fileEntry);

    const macItem = buildContextMenuItems(
      makeInput({ selectedEntries: [folderEntry], selectedAreAllFiles: false, handleShowInFolder, platform: { isWindows: false, isMac: true } })
    ).find((it) => it.key === 'show-in-folder');
    expect(macItem?.label).toBe('Reveal in Finder');
    macItem?.onSelect?.();
    expect(handleShowInFolder).toHaveBeenCalledWith(folderEntry);

    const linuxItem = buildContextMenuItems(
      makeInput({ handleShowInFolder, platform: { isWindows: false, isMac: false } })
    ).find((it) => it.key === 'show-in-folder');
    expect(linuxItem?.label).toBe('Show in File Manager');
  });

  it('omits the item for empty space, multi-selection, and non-local sources (SFTP, S3, K8s)', () => {
    expect(buildContextMenuItems(makeInput({ selectedEntries: [] })).find((it) => it.key === 'show-in-folder')).toBeUndefined();
    expect(
      buildContextMenuItems(makeInput({ selectedEntries: [fileEntry, folderEntry] })).find((it) => it.key === 'show-in-folder')
    ).toBeUndefined();
    for (const sourceType of ['sftp', 's3', 'k8s'] as const) {
      expect(
        buildContextMenuItems(makeInput({ sourceType })).find((it) => it.key === 'show-in-folder')
      ).toBeUndefined();
    }
  });
});
