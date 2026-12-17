import { describe, it, expect } from 'vitest';
import type { PerfSample } from '../../src/shared/types/perf';
import {
  chartMax,
  formatOffset,
  nearestSampleIndex,
  pointerToTime,
  samplesInRange,
  stepCursor,
  timeTicks,
} from '../../src/renderer/src/lib/perfChartMath';
import type { PerfChartDef } from '../../src/renderer/src/lib/perfMetrics';

const s = (t: number, cpuPct: number | null = 10): PerfSample => ({ t, cpuPct, load: null }) as unknown as PerfSample;
const pctDef: PerfChartDef = { id: 'cpu', title: 'CPU', unit: 'pct', series: [{ name: 'busy', color: '#fff', get: (x) => x.cpuPct }] };

describe('perfChartMath', () => {
  it('samplesInRange keeps only the window ending at now', () => {
    const h = [s(0), s(30_000), s(60_000), s(90_000)];
    expect(samplesInRange(h, 90_000, 60_000).map((x) => x.t)).toEqual([30_000, 60_000, 90_000]);
  });

  it('chartMax is 100 for percentages and adds headroom otherwise, null without data', () => {
    expect(chartMax(pctDef, [s(0, 5)])).toBe(100);
    const bytes: PerfChartDef = { ...pctDef, unit: 'bytesPerSec' };
    expect(chartMax(bytes, [s(0, 1000)])).toBeCloseTo(1100);
    expect(chartMax(bytes, [s(0, 0)])).toBe(2);
    expect(chartMax({ ...pctDef, unit: 'load' }, [s(0, 0.1)])).toBe(1);
    expect(chartMax(pctDef, [s(0, null)])).toBeNull();
  });

  it('nearestSampleIndex picks the closest sample', () => {
    const h = [s(0), s(10), s(20)];
    expect(nearestSampleIndex(h, -5)).toBe(0);
    expect(nearestSampleIndex(h, 4)).toBe(0);
    expect(nearestSampleIndex(h, 6)).toBe(1);
    expect(nearestSampleIndex(h, 100)).toBe(2);
    expect(nearestSampleIndex([], 1)).toBe(-1);
  });

  it('stepCursor starts at the newest sample and clamps at the ends', () => {
    const h = [s(0), s(10), s(20)];
    expect(stepCursor(h, null, -1)).toBe(20);
    expect(stepCursor(h, 20, -1)).toBe(10);
    expect(stepCursor(h, 0, -1)).toBe(0);
    expect(stepCursor(h, 20, 1)).toBe(20);
    expect(stepCursor(h, 10, 'start')).toBe(0);
    expect(stepCursor(h, 0, 'end')).toBe(20);
    expect(stepCursor([], null, 1)).toBeNull();
  });

  it('timeTicks gives at most a handful of labels ending at now', () => {
    expect(timeTicks(15 * 60_000)).toEqual([-15, -10, -5, 0].map((m) => m * 60_000));
    expect(timeTicks(5 * 60_000)).toEqual([-5, -4, -3, -2, -1, 0].map((m) => m * 60_000));
    expect(timeTicks(60_000)).toEqual([-60_000, -45_000, -30_000, -15_000, 0]);
  });

  it('formatOffset', () => {
    expect(formatOffset(0)).toBe('now');
    expect(formatOffset(-30_000)).toBe('−30 s');
    expect(formatOffset(-5 * 60_000)).toBe('−5 min');
    expect(formatOffset(-135_000)).toBe('−2:15');
  });

  it('pointerToTime maps rendered pixels through the viewBox padding and clamps', () => {
    const view = { width: 100, padLeft: 10, padRight: 10 };
    expect(pointerToTime(100, 200, view, 1000, 800)).toBe(600); // middle of the plot
    expect(pointerToTime(0, 200, view, 1000, 800)).toBe(200);
    expect(pointerToTime(200, 200, view, 1000, 800)).toBe(1000);
    expect(pointerToTime(10, 0, view, 1000, 800)).toBeNull();
  });
});
