import React, { useRef } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Maximize2, Minimize2, X } from 'lucide-react';
import type { PerfSample } from '@shared/types/perf';
import { useEscapeToClose } from '../lib/useModalDismiss';
import { useDialogFocus } from '../lib/useDialogFocus';
import { usePerfDetailView } from '../lib/usePerfDetailView';
import { PERF_RANGES, chartMax, samplesInRange } from '../lib/perfChartMath';
import {
  chartDefs,
  cpuSplit,
  formatBytes1,
  formatPct,
  formatUptime,
  levelColor,
  ramSplit,
  seriesPeak,
  tooltipText,
} from '../lib/perfMetrics';
import { CoreChart, Donut, DualBars, HBars, PerfCard, StatTile, type HBarRow } from './PerfGraphics';
import { PerfChart } from './PerfChart';

/** The "right now" section: donuts, bars and tiles instead of a wall of text. */
const NowCards: React.FC<{ kind: 'ssh' | 'k8s'; history: PerfSample[]; latest: PerfSample }> = ({
  kind,
  history,
  latest,
}) => {
  const cpu = cpuSplit(latest);
  const ram = ramSplit(latest);
  const tiles: Array<{ id: string; label: string; value: string }> = [];
  const add = (id: string, label: string, value: string | null): void => {
    if (value !== null) tiles.push({ id, label, value });
  };
  if (kind === 'ssh') {
    add('uptime', 'Uptime', latest.uptimeSec === null ? null : formatUptime(latest.uptimeSec));
    add('ping', 'Ping', latest.latencyMs === null ? null : `${Math.round(latest.latencyMs)} ms`);
    add('procs', 'Procs run/total', latest.procsRunning === null ? null : `${latest.procsRunning}/${latest.procsTotal}`);
    add('cores', 'Cores', latest.cores === null ? null : String(latest.cores));
  } else {
    add('phase', 'Phase', latest.phase);
    add('ready', 'Ready', latest.ready === null ? null : latest.ready ? 'yes' : 'no');
    add('restarts', 'Restarts', latest.restarts === null ? null : String(latest.restarts));
    add('age', 'Age', latest.ageSec === null ? null : formatUptime(latest.ageSec));
    add('node', 'Node', latest.nodeName);
  }

  const resRows: HBarRow[] = [];
  if (kind === 'k8s') {
    const scale = (usage: number | null, req: number | null, lim: number | null): number =>
      Math.max(usage ?? 0, req ?? 0, lim ?? 0) || 1;
    const cpuScale = scale(latest.cpuMillicores, latest.cpuRequestMillicores, latest.cpuLimitMillicores);
    if (latest.cpuMillicores !== null) {
      resRows.push({
        label: 'CPU',
        pct: (100 * latest.cpuMillicores) / cpuScale,
        right: `${Math.round(latest.cpuMillicores)}m · req ${latest.cpuRequestMillicores ?? '–'}m · lim ${latest.cpuLimitMillicores ?? '–'}m`,
        color: levelColor(latest.cpuPct),
        marks: [
          ...(latest.cpuRequestMillicores !== null ? [{ pct: (100 * latest.cpuRequestMillicores) / cpuScale, label: 'request' }] : []),
          ...(latest.cpuLimitMillicores !== null ? [{ pct: (100 * latest.cpuLimitMillicores) / cpuScale, label: 'limit' }] : []),
        ],
      });
    }
    const memScale = scale(latest.memUsedBytes, latest.memRequestBytes, latest.memLimitBytes);
    if (latest.memUsedBytes !== null) {
      resRows.push({
        label: 'RAM',
        pct: (100 * latest.memUsedBytes) / memScale,
        right: `${formatBytes1(latest.memUsedBytes)} · req ${latest.memRequestBytes === null ? '–' : formatBytes1(latest.memRequestBytes)} · lim ${latest.memLimitBytes === null ? '–' : formatBytes1(latest.memLimitBytes)}`,
        color: levelColor(latest.memPct),
        marks: [
          ...(latest.memRequestBytes !== null ? [{ pct: (100 * latest.memRequestBytes) / memScale, label: 'request' }] : []),
          ...(latest.memLimitBytes !== null ? [{ pct: (100 * latest.memLimitBytes) / memScale, label: 'limit' }] : []),
        ],
      });
    }
  }

  const loadScale = latest.load && latest.cores ? Math.max(latest.cores * 1.5, ...latest.load) : 1;
  return (
    <div className="grid grid-cols-1 gap-3 md:col-span-2 md:grid-cols-2" data-testid="perf-now">
      {cpu && (
        <PerfCard title="CPU time" testId="perf-card-cpu">
          <Donut segments={cpu} center={formatPct(latest.cpuPct)} sub="busy" label="CPU time split" />
        </PerfCard>
      )}
      {ram && (
        <PerfCard title="Memory" testId="perf-card-ram">
          <Donut
            segments={ram}
            center={formatPct(latest.memPct)}
            sub={latest.memTotalBytes === null ? undefined : `of ${formatBytes1(latest.memTotalBytes)}`}
            format={formatBytes1}
            label="Memory split"
          />
        </PerfCard>
      )}
      {kind === 'ssh' && latest.load && latest.cores && (
        <PerfCard title={`Load average (${latest.cores} cores)`} testId="perf-card-load">
          <HBars
            rows={['1 min', '5 min', '15 min'].map((label, i) => ({
              label,
              pct: (100 * latest.load![i]) / loadScale,
              right: latest.load![i].toFixed(1),
              color: levelColor((100 * latest.load![i]) / latest.cores!),
              marks: [{ pct: (100 * latest.cores!) / loadScale, label: 'all cores busy' }],
            }))}
          />
        </PerfCard>
      )}
      {latest.disks && latest.disks.length > 0 && (
        <PerfCard title="Disks" testId="perf-card-disks">
          <HBars
            rows={latest.disks.map((d) => ({
              label: d.mount,
              pct: d.usedPct,
              right: `${d.usedPct}% of ${formatBytes1(d.sizeKb * 1024)}`,
            }))}
          />
        </PerfCard>
      )}
      {latest.corePcts && latest.corePcts.length > 1 && (
        <PerfCard title="CPU per core" testId="perf-card-cores">
          <CoreChart pcts={latest.corePcts} />
        </PerfCard>
      )}
      {latest.rxBps !== null && latest.txBps !== null && (
        <PerfCard title="Network" testId="perf-card-net">
          <DualBars
            a={{ label: '↓ receive', value: latest.rxBps, color: '#38bdf8' }}
            b={{ label: '↑ send', value: latest.txBps, color: '#f59e0b' }}
            peak={Math.max(seriesPeak(history, (s) => s.rxBps), seriesPeak(history, (s) => s.txBps))}
          />
        </PerfCard>
      )}
      {latest.diskReadBps !== null && latest.diskWriteBps !== null && (
        <PerfCard title="Disk I/O" testId="perf-card-diskio">
          <DualBars
            a={{ label: 'read', value: latest.diskReadBps, color: '#34d399' }}
            b={{ label: 'write', value: latest.diskWriteBps, color: '#f472b6' }}
            peak={Math.max(seriesPeak(history, (s) => s.diskReadBps), seriesPeak(history, (s) => s.diskWriteBps))}
          />
        </PerfCard>
      )}
      {latest.swapPct !== null && (
        <PerfCard title="Swap" testId="perf-card-swap">
          <Donut
            segments={[
              { label: 'used', value: latest.swapPct, color: levelColor(latest.swapPct) },
              { label: 'free', value: 100 - latest.swapPct, color: '#334155' },
            ]}
            center={formatPct(latest.swapPct)}
            label="Swap usage"
          />
        </PerfCard>
      )}
      {resRows.length > 0 && (
        <PerfCard title="Resources (usage vs request / limit)" testId="perf-card-resources">
          <HBars rows={resRows} />
          <p className="text-2xs text-txt-muted">The vertical ticks mark request and limit.</p>
        </PerfCard>
      )}
      {tiles.length > 0 && (
        <div className="grid grid-cols-2 gap-2 md:col-span-2 md:grid-cols-4" data-testid="perf-card-tiles">
          {tiles.map((t) => (
            <StatTile key={t.id} label={t.label} value={t.value} testId={`perf-tile-${t.id}`} />
          ))}
        </div>
      )}
    </div>
  );
};

export interface PerfDetailModalProps {
  kind: 'ssh' | 'k8s';
  history: PerfSample[];
  title?: string;
  onClose: () => void;
}

/**
 * Larger view of the performance history (up to the last 15 minutes) plus every current value.
 * Optionally full screen; a chart opens large on click or Enter, with the others as thumbnails beside it.
 */
export const PerfDetailModal: React.FC<PerfDetailModalProps> = ({ kind, history, title, onClose }) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, true);
  const view = usePerfDetailView(dialogRef);
  // Escape first leaves the large chart, then closes.
  useEscapeToClose(view.focusedId ? view.back : onClose, true);
  const latest = history[history.length - 1];
  const now = latest?.t ?? 0;
  const spanMin = history.length > 1 ? Math.round((now - history[0].t) / 60000) : 0;
  const samples = samplesInRange(history, now, view.rangeMs);
  const defs = chartDefs(kind).filter((d) => chartMax(d, samples) !== null);
  const focused = defs.find((d) => d.id === view.focusedId) ?? null;
  const chartProps = { samples, now, rangeMs: view.rangeMs, cursorT: view.cursorT, onCursor: view.setCursorT };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      view.toggleFullscreen();
    }
  };

  return createPortal(
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-black/60 ${view.fullscreen ? '' : 'p-4'}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      data-testid="perf-detail"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Performance history"
        onKeyDown={onKeyDown}
        data-fullscreen={view.fullscreen ? 'true' : undefined}
        className={`flex w-full flex-col border border-border-subtle bg-app-surface shadow-2xl ${
          view.fullscreen ? 'h-full' : 'max-h-[90vh] max-w-3xl rounded-xl'
        }`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-divider px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-txt-primary">Performance{title ? ` · ${title}` : ''}</h2>
            <p className="text-xs text-txt-muted">
              {history.length} samples{spanMin > 0 ? ` over the last ${spanMin} min` : ''} (kept up to 15 min while this tab is active)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div role="group" aria-label="Time range" className="flex rounded-md border border-border-subtle text-xs">
              {PERF_RANGES.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  aria-pressed={view.rangeMs === r.ms}
                  onClick={() => view.setRangeMs(r.ms)}
                  data-testid={`perf-range-${r.id}`}
                  className={`px-2 py-1 first:rounded-l-md last:rounded-r-md ${
                    view.rangeMs === r.ms ? 'bg-accent text-white' : 'text-txt-muted hover:bg-app-surface-hover hover:text-txt-primary'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={view.toggleFullscreen}
              aria-label={view.fullscreen ? 'Exit full screen (F)' : 'Full screen (F)'}
              title={view.fullscreen ? 'Exit full screen (F)' : 'Full screen (F)'}
              aria-pressed={view.fullscreen}
              data-testid="perf-fullscreen"
              className="rounded-md p-1 text-txt-muted hover:bg-app-surface-hover hover:text-txt-primary"
            >
              {view.fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              data-autofocus
              className="rounded-md p-1 text-txt-muted hover:bg-app-surface-hover hover:text-txt-primary"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        {focused ? (
          <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4" data-testid="perf-focus-view">
            <button
              type="button"
              onClick={view.back}
              className="flex items-center gap-1 self-start rounded-md px-2 py-1 text-xs text-txt-muted hover:bg-app-surface-hover hover:text-txt-primary"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> All charts (Esc)
            </button>
            <PerfChart def={focused} size="focus" {...chartProps} />
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7" data-testid="perf-thumbs">
              {defs.map((d) => (
                <PerfChart key={d.id} def={d} size="thumb" current={d.id === focused.id} onOpen={() => view.open(d.id)} {...chartProps} />
              ))}
            </div>
          </div>
        ) : (
          <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 md:grid-cols-2">
            {latest ? (
              defs.map((d) => <PerfChart key={d.id} def={d} size="grid" onOpen={() => view.open(d.id)} {...chartProps} />)
            ) : (
              <p className="text-xs text-txt-muted">No samples yet.</p>
            )}
            {latest && <NowCards kind={kind} history={history} latest={latest} />}
            {latest && (
              <details className="md:col-span-2 text-xs text-txt-secondary">
                <summary className="cursor-pointer select-none">All values as text</summary>
                <pre
                  className="mt-2 whitespace-pre-wrap rounded-md bg-app-input p-3 text-2xs leading-5"
                  data-testid="perf-detail-values"
                >
                  {tooltipText(kind, latest).replace(/\nClick for history$/, '')}
                </pre>
              </details>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
