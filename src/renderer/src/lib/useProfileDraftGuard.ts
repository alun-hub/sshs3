import { useCallback, useEffect, useRef } from 'react';
import type { ConfirmOptions } from '../components/ConfirmDialog';

/**
 * Tracks whether the currently open profile form has unsaved edits and asks for confirmation
 * before discarding them when switching protocol tabs or closing the modal. Runs the action
 * synchronously when no unsaved edits exist, and uses a ref so typing never re-renders
 * `ConnectionManagerModalBody`.
 */
export function useProfileDraftGuard(
  editingKey: unknown,
  confirm: (options: ConfirmOptions) => Promise<boolean>
): {
  onDirtyChange: (dirty: boolean) => void;
  runIfCleanOrConfirmed: (action: () => void) => void;
} {
  const dirtyRef = useRef(false);

  useEffect(() => {
    if (!editingKey) dirtyRef.current = false;
  }, [editingKey]);

  const onDirtyChange = useCallback((dirty: boolean) => {
    dirtyRef.current = dirty;
  }, []);

  const runIfCleanOrConfirmed = useCallback(
    (action: () => void): void => {
      if (!editingKey || !dirtyRef.current) {
        action();
        return;
      }
      void confirm({
        title: 'Discard unsaved changes',
        message: 'Discard your unsaved changes to this profile?',
        confirmLabel: 'Discard changes',
        cancelLabel: 'Keep editing',
      }).then((discard) => {
        if (!discard) return;
        dirtyRef.current = false;
        action();
      });
    },
    [editingKey, confirm]
  );

  return { onDirtyChange, runIfCleanOrConfirmed };
}
