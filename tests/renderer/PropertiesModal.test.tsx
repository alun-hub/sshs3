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
});
