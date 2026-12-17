import React from 'react';
import type { PerfSample } from '@shared/types/perf';
import { formatChartValue, type PerfChartDef } from '../lib/perfMetrics';
import { chartMax, formatOffset, nearestSampleIndex, pointerToTime, stepCursor, timeTicks } from '../lib/perfChartMath';
import { formatDateTime } from '../lib/dateFormat';

export type PerfChartSize = 'grid' | 'focus' | 'thumb';

const GEOMETRY: Record<PerfChartSize, { w: number; h: number; padL: number; padB: number; font: number }> = {
  grid: { w: 560, h: 110, padL: 52, padB: 14, font: 9 },
  focus: { w: 960, h: 320, padL: 64, padB: 18, font: 11 },
  thumb: { w: 240, h: 56, padL: 4, padB: 4, font: 0 },
};
const PAD_R = 4;

export interface PerfChartProps {
  def: PerfChartDef;
  /** Samples inside the visible window, oldest first. */
  samples: PerfSample[];
  now: number;
  rangeMs: number;
  size: PerfChartSize;
  /** Time of the sample every chart marks (mouse or keyboard), or null. */
  cursorT: number | null;
  onCursor: (t: number | null) => void;
  /** Grid and thumbnail charts are buttons that open the chart large. */
  onOpen?: () => void;
  current?: boolean;
}

/** One time-series chart of the performance detail view. Draws nothing when the window has no data. */
export const PerfChart: React.FC<PerfChartProps> = ({ def, samples, now, rangeMs, size, cursorT, onCursor, onOpen, current }) => {
  const g = GEOMETRY[size];
  const max = chartMax(def, samples);
  const x = (t: number): number => g.padL + ((t - (now - rangeMs)) / rangeMs) * (g.w - g.padL - PAD_R);
  const y = (v: number): number => 4 + (1 - v / (max ?? 1)) * (g.h - g.padB - 8);

  if (max === null) return null;

  // Cheap enough to redraw on every cursor move: at most a few hundred points per series.
  const lines = def.series.flatMap((s) => {
    // Break the line at gaps (null samples) instead of bridging them.
    const segments: string[][] = [[]];
    for (const p of samples) {
      const v = s.get(p);
      if (v === null) {
        if (segments[segments.length - 1].length) segments.push([]);
      } else {
        segments[segments.length - 1].push(`${x(p.t).toFixed(1)},${y(v).toFixed(1)}`);
      }
    }
    return segments.filter((seg) => seg.length > 0).map((seg, i) => ({ key: `${s.name}-${i}`, color: s.color, points: seg.join(' ') }));
  });

  const cursorIdx = cursorT === null ? -1 : nearestSampleIndex(samples, cursorT);
  const cursor = cursorIdx >= 0 && Math.abs(samples[cursorIdx].t - (cursorT ?? 0)) < 1 ? samples[cursorIdx] : null;
  const shown = cursor ?? samples[samples.length - 1];

  const onMouseMove = (e: React.MouseEvent<SVGSVGElement>): void => {
    const rect = e.currentTarget.getBoundingClientRect();
    const t = pointerToTime(e.clientX - rect.left, rect.width, { width: g.w, padLeft: g.padL, padRight: PAD_R }, now, rangeMs);
    if (t === null) return;
    const i = nearestSampleIndex(samples, t);
    if (i >= 0) onCursor(samples[i].t);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    const steps: Record<string, number | 'start' | 'end'> = { ArrowLeft: -1, ArrowRight: 1, PageUp: -10, PageDown: 10, Home: 'start', End: 'end' };
    const step = steps[e.key];
    if (step === undefined) return;
    e.preventDefault();
    onCursor(stepCursor(samples, cursorT, step));
  };

  const svg = (
    <svg
      viewBox={`0 0 ${g.w} ${g.h}`}
      className="w-full rounded-md bg-app-input"
      role="img"
      aria-label={`${def.title} history`}
      onMouseMove={onMouseMove}
      onMouseLeave={() => onCursor(null)}
    >
      {size !== 'thumb' && (
        <>
          {[0, 0.5, 1].map((f) => (
            <g key={f}>
              <line x1={g.padL} x2={g.w - PAD_R} y1={y(max * f)} y2={y(max * f)} stroke="currentColor" opacity={0.12} />
              <text x={g.padL - 4} y={y(max * f) + 3} textAnchor="end" fontSize={g.font} fill="currentColor" opacity={0.6}>
                {formatChartValue(def.unit, max * f)}
              </text>
            </g>
          ))}
          {timeTicks(rangeMs).map((off, i, all) => (
            <text
              key={off}
              x={x(now + off)}
              y={g.h - 2}
              textAnchor={i === 0 ? 'start' : i === all.length - 1 ? 'end' : 'middle'}
              fontSize={g.font}
              fill="currentColor"
              opacity={0.6}
            >
              {formatOffset(off)}
            </text>
          ))}
        </>
      )}
      {lines.map((l) => (
        <polyline key={l.key} points={l.points} fill="none" stroke={l.color} strokeWidth={size === 'thumb' ? 1 : 1.5} strokeLinejoin="round" />
      ))}
      {cursor && (
        <g data-testid={`perf-cursor-${def.id}`} pointerEvents="none">
          <line x1={x(cursor.t)} x2={x(cursor.t)} y1={4} y2={g.h - g.padB - 4} stroke="currentColor" opacity={0.5} />
          {def.series.map((s) => {
            const v = s.get(cursor);
            return v === null ? null : <circle key={s.name} cx={x(cursor.t)} cy={y(v)} r={size === 'thumb' ? 2 : 3} fill={s.color} />;
          })}
          {size === 'grid' && (
            // In the grid the time goes inside the chart: added to the caption it would wrap the
            // narrow caption onto a second line and make the whole dialog jump while hovering.
            <text
              data-testid={`perf-cursor-time-${def.id}`}
              x={x(cursor.t) + (x(cursor.t) > g.w / 2 ? -4 : 4)}
              y={12}
              textAnchor={x(cursor.t) > g.w / 2 ? 'end' : 'start'}
              fontSize={g.font}
              fill="currentColor"
              opacity={0.8}
            >
              {formatDateTime(cursor.t)} ({formatOffset(cursor.t - now)})
            </text>
          )}
        </g>
      )}
    </svg>
  );

  if (size === 'thumb') {
    return (
      <button
        type="button"
        onClick={onOpen}
        aria-current={current ? 'true' : undefined}
        data-testid={`perf-thumb-${def.id}`}
        className={`w-full space-y-1 rounded-md p-1 text-left text-2xs text-txt-muted hover:bg-app-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${current ? 'ring-1 ring-accent' : ''}`}
      >
        <span className="block font-medium text-txt-primary">{def.title}</span>
        {svg}
      </button>
    );
  }

  const caption = (
    <span
      data-perf-caption
      className="flex items-baseline gap-x-3 overflow-hidden whitespace-nowrap text-xs tabular-nums text-txt-primary"
      aria-live={size === 'focus' ? 'polite' : undefined}
    >
      <span className="font-medium">{def.title}</span>
      {def.series.map((s) => {
        const v = s.get(shown);
        return (
          <span key={s.name} className="text-txt-muted">
            <span style={{ color: s.color }}>●</span> {s.name} {v === null ? '–' : formatChartValue(def.unit, v)}
          </span>
        );
      })}
      {cursor && size === 'focus' && (
        <span className="text-txt-muted" data-testid={`perf-cursor-time-${def.id}`}>
          at {formatDateTime(cursor.t)} ({formatOffset(cursor.t - now)})
        </span>
      )}
    </span>
  );

  if (size === 'grid') {
    return (
      <button
        type="button"
        onClick={onOpen}
        data-perf-open={def.id}
        data-testid={`perf-chart-${def.id}`}
        aria-label={`${def.title}: open large`}
        className="block w-full space-y-1 rounded-md text-left hover:bg-app-surface-hover/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        {caption}
        {svg}
      </button>
    );
  }

  return (
    <div
      tabIndex={0}
      role="group"
      data-perf-focus-chart
      data-testid={`perf-chart-${def.id}`}
      aria-label={`${def.title} chart. Left and right arrows step through the samples.`}
      onKeyDown={onKeyDown}
      onBlur={() => onCursor(null)}
      className="space-y-1 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
    >
      {caption}
      {svg}
    </div>
  );
};
