// @vitest-environment jsdom
import { useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { FilesSettingsSection } from '../../src/renderer/src/components/SettingsModal/FilesSettingsSection';
import type { SettingsForm } from '../../src/renderer/src/components/SettingsModal/useSettingsForm';
import type { FilePermissionsFormat } from '../../src/shared/types/settings';

describe('FilesSettingsSection Permissions Display Format', () => {
  afterEach(() => {
    cleanup();
  });

  const Harness = ({ initial = 'symbolic' as FilePermissionsFormat }) => {
    const [filePermissionsFormat, setFilePermissionsFormat] = useState<FilePermissionsFormat>(initial);
    const form = {
      defaultConflictPolicy: 'ask',
      setDefaultConflictPolicy: vi.fn(),
      showHiddenFiles: false,
      setShowHiddenFiles: vi.fn(),
      filePermissionsFormat,
      setFilePermissionsFormat,
      verifyTransferIntegrity: true,
      setVerifyTransferIntegrity: vi.fn(),
      shareFoldersAcrossTypes: false,
      setShareFoldersAcrossTypes: vi.fn(),
      confirmBeforeDelete: true,
      setConfirmBeforeDelete: vi.fn(),
      dotfilesPoolEnabled: false,
      setDotfilesPoolEnabled: vi.fn(),
      setPoolManagerOpen: vi.fn(),
    } as unknown as SettingsForm;

    return <FilesSettingsSection form={form} />;
  };

  it('defaults to Symbolic and lets the user switch between Symbolic and Octal', () => {
    render(<Harness />);

    const symbolicRadio = screen.getByRole('radio', { name: /Symbolic \(rwxr-xr-x\)/i });
    const octalRadio = screen.getByRole('radio', { name: /Octal \(755\)/i });

    expect(symbolicRadio).toBeChecked();
    expect(octalRadio).not.toBeChecked();
    expect(screen.getByText(/Applies to SFTP, Kubernetes and local files on Linux and macOS/i)).toBeInTheDocument();

    fireEvent.click(octalRadio);
    expect(octalRadio).toBeChecked();
    expect(symbolicRadio).not.toBeChecked();

    fireEvent.click(symbolicRadio);
    expect(symbolicRadio).toBeChecked();
  });
});
