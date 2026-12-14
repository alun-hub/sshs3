import { useCallback } from 'react';
import type { FileEntry } from '@shared/types/storage';
import { describeIpcError } from '../../lib/format';

/** Actions that delegate a selected entry to the OS (external editor or system file manager) and report IPC failures. */
export function useExternalFileActions(providerId: string, setError: (message: string | null) => void) {
  const handleOpenExternal = useCallback(
    async (entry: FileEntry) => {
      try {
        await window.multissh.fileOpenExternal(providerId, entry.path);
      } catch (err) {
        setError(describeIpcError(err, 'Failed to open external editor'));
      }
    },
    [providerId, setError]
  );

  const handleShowInFolder = useCallback(
    async (entry: FileEntry) => {
      try {
        await window.multissh.storageShowInFolder(providerId, entry.path);
      } catch (err) {
        setError(describeIpcError(err, 'Failed to reveal item in file manager'));
      }
    },
    [providerId, setError]
  );

  return { handleOpenExternal, handleShowInFolder };
}
