import { useEffect, useRef, type RefObject } from 'react';
import { getTabbables } from './dialogFocus';

/**
 * Restores keyboard focus inside `containerRef` when a profile edit form closes (`editing` goes
 * from true to false) and the previously focused control was unmounted with the form. Leaves focus
 * alone if the user already moved it to another control inside the dialog (such as a protocol tab).
 */
export function useProfileEditFocusReturn(containerRef: RefObject<HTMLElement | null>, editing: boolean): void {
  const wasEditingRef = useRef(editing);

  useEffect(() => {
    const leftEditing = wasEditingRef.current && !editing;
    wasEditingRef.current = editing;
    if (!leftEditing) return;

    const container = containerRef.current;
    if (!container) return;

    const active = document.activeElement;
    if (active && active !== container && container.contains(active)) return;

    const target = container.querySelector<HTMLElement>('[data-autofocus]') ?? getTabbables(container)[0] ?? container;
    target.focus();
  }, [containerRef, editing]);
}
