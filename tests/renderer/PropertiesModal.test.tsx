// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { PropertiesModal } from '../../src/renderer/src/components/FileManager/PropertiesModal';
import type { FileEntry } from '../../src/shared/types/storage';

describe('PropertiesModal permissions and attributes display', () => {
  beforeEach(() => {
    window.multissh = {
      ...(window.multissh || {}),
      storageStat: vi.fn(),
    } as any;
  });

  afterEach(() => {
    cleanup();
  });

  it('shows symbolic and octal permissions together in unix mode', async () => {
    const file: FileEntry = {
      name: 'config.yml',
      path: '/etc/config.yml',
      size: 256,
      isDirectory: false,
      permissions: '644',
      mtime: '2026-12-14 10:00',
    };
    (window.multissh.storageStat as ReturnType<typeof vi.fn>).mockResolvedValue(file);

    render(
      <PropertiesModal
        open={true}
        providerId="sftp-1"
        sourceType="sftp"
        entries={[file]}
        onClose={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Permissions')).toBeInTheDocument();
      expect(screen.getByText('rw-r--r-- (0644)')).toBeInTheDocument();
    });
  });

  it('shows Attributes with Read-only or Normal in windowsLocal mode', async () => {
    const normalFile: FileEntry = {
      name: 'notes.txt',
      path: 'C:\\notes.txt',
      size: 64,
      isDirectory: false,
      permissions: '',
      mtime: '2026-12-14 10:00',
    };
    const readOnlyFile: FileEntry = { ...normalFile, name: 'locked.txt', permissions: 'Read-only' };
    (window.multissh.storageStat as ReturnType<typeof vi.fn>).mockResolvedValueOnce(normalFile);

    const { rerender } = render(
      <PropertiesModal
        open={true}
        providerId="local"
        sourceType="local"
        permissionsColumnMode="windowsLocal"
        entries={[normalFile]}
        onClose={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Attributes')).toBeInTheDocument();
      expect(screen.getByText('Normal')).toBeInTheDocument();
    });

    (window.multissh.storageStat as ReturnType<typeof vi.fn>).mockResolvedValueOnce(readOnlyFile);
    rerender(
      <PropertiesModal
        open={true}
        providerId="local"
        sourceType="local"
        permissionsColumnMode="windowsLocal"
        entries={[readOnlyFile]}
        onClose={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Read-only')).toBeInTheDocument();
    });
  });

  it('shows Symbolic link and Special file types even when storageStat follows a symlink', async () => {
    const symlinkEntry: FileEntry = {
      name: 'resolv.conf',
      path: '/etc/resolv.conf',
      size: 926,
      isDirectory: false,
      isSymlink: true,
      permissions: '644',
      mtime: '2026-12-14 12:42',
    };
    // Simulate LocalStorageProvider.stat() following the symlink (omitting isSymlink)
    (window.multissh.storageStat as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ...symlinkEntry,
      isSymlink: undefined,
    });

    const { rerender } = render(
      <PropertiesModal
        open={true}
        providerId="local"
        sourceType="local"
        entries={[symlinkEntry]}
        onClose={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Symbolic link')).toBeInTheDocument();
    });

    const socketEntry: FileEntry = {
      name: 'docker.sock',
      path: '/var/run/docker.sock',
      size: 0,
      isDirectory: false,
      isSpecial: true,
      permissions: '660',
    };
    (window.multissh.storageStat as ReturnType<typeof vi.fn>).mockResolvedValueOnce(socketEntry);

    rerender(
      <PropertiesModal
        open={true}
        providerId="local"
        sourceType="local"
        entries={[socketEntry]}
        onClose={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Special file (socket, pipe, or device)')).toBeInTheDocument();
    });
  });
});
