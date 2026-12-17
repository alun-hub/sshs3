import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { PERF_HISTORY_MS } from '@shared/types/perf';

export const PERF_FULLSCREEN_STORAGE_KEY = 'perf.detailFullscreen';

function readFullscreen(): boolean {
  try {
    return window.localStorage.getItem(PERF_FULLSCREEN_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * View state of the performance detail dialog: full screen (remembered between openings), which chart
 * is opened large, the visible time range and the shared cursor that all charts mark.
 *
 * `back()` leaves the large chart and returns focus to the grid chart it was opened from, so Escape
 * first steps back and only closes the dialog from the grid.
 */
export function usePerfDetailView(dialogRef: RefObject<HTMLElement | null>) {
  const [fullscreen, setFullscreen] = useState(readFullscreen);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [rangeMs, setRangeMs] = useState(PERF_HISTORY_MS);
  const [cursorT, setCursorT] = useState<number | null>(null);
  const returnTo = useRef<string | null>(null);

  const toggleFullscreen = useCallback(() => {
    setFullscreen((on) => {
      try {
        window.localStorage.setItem(PERF_FULLSCREEN_STORAGE_KEY, on ? '0' : '1');
      } catch {
        // Storage unavailable: the choice just isn't remembered.
      }
      return !on;
    });
  }, []);

  const open = useCallback((id: string) => {
    returnTo.current = id;
    setFocusedId(id);
  }, []);

  const back = useCallback(() => {
    setFocusedId(null);
    setCursorT(null);
  }, []);

  // Move keyboard focus with the view: into the large chart when one opens, back to its grid tile after.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const target = focusedId
      ? dialog.querySelector<HTMLElement>('[data-perf-focus-chart]')
      : returnTo.current
        ? dialog.querySelector<HTMLElement>(`[data-perf-open="${returnTo.current}"]`)
        : null;
    target?.focus();
  }, [focusedId, dialogRef]);

  return { fullscreen, toggleFullscreen, focusedId, open, back, rangeMs, setRangeMs, cursorT, setCursorT };
}
