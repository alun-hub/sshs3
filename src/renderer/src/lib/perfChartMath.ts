import { PERF_HISTORY_MS, type PerfSample } from '@shared/types/perf';
import type { PerfChartDef } from './perfMetrics';

/** Time windows the detail view can show. The longest equals what the history keeps. */
export const PERF_RANGES: ReadonlyArray<{ id: string; label: string; ms: number }> = [
  { id: '1m', label: '1 min', ms: 60_000 },
  { id: '5m', label: '5 min', ms: 5 * 60_000 },
  { id: '15m', label: '15 min', ms: PERF_HISTORY_MS },
];

/** Samples inside the window ending at `now`, oldest first. */
export function samplesInRange(history: PerfSample[], now: number, rangeMs: number): PerfSample[] {
  const start = now - rangeMs;
  return history.filter((s) => s.t >= start && s.t <= now);
}

/** Top of the y axis: fixed 100 for percentages, otherwise 10% headroom above the highest value. */
export function chartMax(def: PerfChartDef, samples: PerfSample[]): number | null {
  const values = def.series.flatMap((s) => samples.map(s.get)).filter((v): v is number => v !== null);
  if (values.length === 0) return null;
  if (def.unit === 'pct') return 100;
  return Math.max(Math.max(...values) * 1.1, def.unit === 'load' ? 1 : 2);
}

/** Index of the sample whose time is closest to `t` (samples sorted by time), or -1 when empty. */
export function nearestSampleIndex(samples: PerfSample[], t: number): number {
  if (samples.length === 0) return -1;
  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && t - samples[lo - 1].t <= samples[lo].t - t) return lo - 1;
  return lo;
}

/**
 * Moves a keyboard cursor through the samples. With no cursor yet, any step starts at the newest
 * sample; `'start'`/`'end'` jump to the ends. Returns the new sample time, or null when there are none.
 */
export function stepCursor(samples: PerfSample[], cursorT: number | null, step: number | 'start' | 'end'): number | null {
  if (samples.length === 0) return null;
  if (step === 'start') return samples[0].t;
  if (step === 'end' || cursorT === null) return samples[samples.length - 1].t;
  const i = nearestSampleIndex(samples, cursorT);
  return samples[Math.min(samples.length - 1, Math.max(0, i + step))].t;
}

const TICK_STEPS_MS = [5_000, 15_000, 30_000, 60_000, 2 * 60_000, 5 * 60_000, 10 * 60_000];

/** Offsets (ms before now, as negative numbers, oldest first, ending with 0) for the x-axis labels. */
export function timeTicks(rangeMs: number): number[] {
  const step = TICK_STEPS_MS.find((s) => rangeMs / s <= 5) ?? TICK_STEPS_MS[TICK_STEPS_MS.length - 1];
  const ticks: number[] = [];
  for (let off = -Math.floor(rangeMs / step) * step; off <= 0; off += step) ticks.push(off);
  return ticks;
}

/** "now", "−30 s", "−5 min" or "−2:15" for an offset in ms (zero or negative). */
export function formatOffset(offsetMs: number): string {
  const sec = Math.round(Math.abs(offsetMs) / 1000);
  if (sec === 0) return 'now';
  if (sec < 60) return `−${sec} s`;
  const min = Math.floor(sec / 60);
  const rest = sec % 60;
  return rest === 0 ? `−${min} min` : `−${min}:${String(rest).padStart(2, '0')}`;
}

/** Maps a pointer x (CSS px within the rendered svg) to a time in the visible window. */
export function pointerToTime(
  pointerX: number,
  renderedWidth: number,
  view: { width: number; padLeft: number; padRight: number },
  now: number,
  rangeMs: number
): number | null {
  if (renderedWidth <= 0) return null;
  const vx = (pointerX / renderedWidth) * view.width;
  const plot = view.width - view.padLeft - view.padRight;
  const frac = Math.min(1, Math.max(0, (vx - view.padLeft) / plot));
  return now - rangeMs + frac * rangeMs;
}
