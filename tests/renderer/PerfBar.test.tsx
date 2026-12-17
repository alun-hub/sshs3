// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act, waitFor, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { PerfBar } from '../../src/renderer/src/components/PerfBar';
import { TerminalView } from '../../src/renderer/src/components/TerminalView';
import { computeK8sSample, computeSshSample } from '../../src/renderer/src/lib/perfMetrics';
import type { PerfSshRaw } from '../../src/shared/types/perf';
import type { SSHConnectionConfig } from '../../src/shared/types/ssh';

class MockResizeObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}
global.ResizeObserver = MockResizeObserver as any;
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  })),
});

const raw: PerfSshRaw = {
  t: 1000,
  cpuTotal: 1000,
  cpuIdle: 800,
  cores: 4,
  load: [1, 0.5, 0.25],
  memTotalKb: 1000,
  memAvailKb: 250,
  swapTotalKb: 100,
  swapFreeKb: 50,
  diskUsedPct: 90,
  netRxBytes: 0,
  netTxBytes: 0,
  uptimeSec: 3700,
};
const history = [computeSshSample(null, raw)];

describe('PerfBar', () => {
  afterEach(cleanup);

  it('shows placeholder text until the first sample arrives', () => {
    render(<PerfBar kind="ssh" state={{ history: [], status: 'loading' }} layout="text" items={['cpu']} />);
    expect(screen.getByTestId('perf-bar')).toHaveTextContent('Reading metrics…');
  });

  it('shows the reason when unavailable', () => {
    render(
      <PerfBar kind="k8s" state={{ history: [], status: 'unavailable', reason: 'metrics-server not available' }} layout="text" items={['cpu']} />
    );
    expect(screen.getByTestId('perf-bar')).toHaveTextContent('metrics-server not available');
  });

  it('text layout renders only the selected metrics that apply', () => {
    render(<PerfBar kind="ssh" state={{ history, status: 'ok' }} layout="text" items={['mem', 'load', 'restarts']} />);
    const bar = screen.getByTestId('perf-bar');
    expect(bar).toHaveTextContent('RAM 75%');
    expect(bar).toHaveTextContent('Load 1.0 0.5 0.3');
    expect(bar).not.toHaveTextContent('Restarts');
  });

  it('bars layout draws a fill sized to the percentage', () => {
    const { container } = render(
      <PerfBar kind="ssh" state={{ history, status: 'ok' }} layout="bars" items={['disk']} />
    );
    const fill = container.querySelector('span[style]') as HTMLElement;
    expect(fill.style.width).toBe('90%');
    expect(fill.className).toContain('bg-rose-500');
  });

  it('sparklines layout draws an svg polyline', () => {
    const { container } = render(
      <PerfBar kind="ssh" state={{ history, status: 'ok' }} layout="sparklines" items={['mem']} />
    );
    expect(container.querySelector('svg polyline')).not.toBeNull();
  });
});

describe('TerminalView perf bar', () => {
  const config: SSHConnectionConfig = {
    id: 'ssh-1',
    name: 'Prod',
    host: 'prod.example.com',
    port: 22,
    username: 'admin',
    authType: 'password',
  };
  const perfSshSample = vi.fn();

  beforeEach(() => {
    perfSshSample.mockReset().mockResolvedValue({ ok: true, raw });
    window.multissh = {
      terminalCreate: vi.fn().mockResolvedValue({ sessionId: 'session-123' }),
      terminalWrite: vi.fn().mockResolvedValue(undefined),
      terminalResize: vi.fn().mockResolvedValue(undefined),
      terminalKill: vi.fn().mockResolvedValue(undefined),
      onTerminalData: vi.fn(() => vi.fn()),
      onTerminalExit: vi.fn(() => vi.fn()),
      perfSshSample,
    } as any;
  });
  afterEach(cleanup);

  it('renders no bar and polls nothing when the feature is off', async () => {
    render(<TerminalView config={config} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByTestId('perf-bar')).toBeNull();
    expect(perfSshSample).not.toHaveBeenCalled();
  });

  it('polls the SSH session and renders the bar when enabled', async () => {
    render(<TerminalView config={config} perfMetrics={{ layout: 'text', items: ['mem'], intervalSec: 5 }} />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(perfSshSample).toHaveBeenCalledWith('session-123');
    await waitFor(() => expect(screen.getByTestId('perf-bar')).toHaveTextContent('RAM 75%'));
  });

  it('samples the local machine for local shells, without an SSH session', async () => {
    const perfLocalSample = vi.fn().mockResolvedValue({ ok: true, raw });
    (window.multissh as any).perfLocalSample = perfLocalSample;
    render(<TerminalView local perfMetrics={{ layout: 'text', items: ['mem'] }} />);
    await waitFor(() => expect(screen.getByTestId('perf-bar')).toHaveTextContent('RAM 75%'));
    expect(perfLocalSample).toHaveBeenCalled();
    expect(perfSshSample).not.toHaveBeenCalled();
  });
});

describe('usePerfSamples history', () => {
  afterEach(cleanup);
  it('keeps history when the pane is deactivated and reactivated', async () => {
    const { usePerfSamples } = await import('../../src/renderer/src/lib/usePerfSamples');
    const { renderHook } = await import('@testing-library/react');
    window.multissh = { perfSshSample: vi.fn().mockResolvedValue({ ok: true, raw }) } as any;
    const { result, rerender } = renderHook(({ active }) => usePerfSamples({ sshSessionId: 's1', active }), {
      initialProps: { active: true },
    });
    await waitFor(() => expect(result.current.history.length).toBe(1));
    rerender({ active: false });
    rerender({ active: true });
    expect(result.current.history.length).toBeGreaterThanOrEqual(1);
  });
});

describe('PerfBar interactions', () => {
  afterEach(cleanup);

  it('puts every metric in the hover tooltip, even ones the bar hides', () => {
    render(<PerfBar kind="ssh" state={{ history, status: 'ok' }} layout="text" items={['cpu']} title="prod" />);
    const title = screen.getByTestId('perf-bar').getAttribute('title') ?? '';
    expect(title).toContain('prod');
    expect(title).toContain('RAM 75%');
    expect(title).toContain('Swap 50%');
    expect(screen.getByTestId('perf-bar')).not.toHaveTextContent('Swap');
  });

  it('draws its keyboard focus ring inside the bar, where the tight header row cannot clip it', () => {
    for (const embedded of [true, false]) {
      render(<PerfBar kind="ssh" state={{ history, status: 'ok' }} layout="text" items={['cpu']} embedded={embedded} />);
      expect(screen.getByTestId('perf-bar')).toHaveClass('focus-ring-inset');
      cleanup();
    }
  });

  it('opens the history view on click and closes it with Escape', () => {
    render(<PerfBar kind="ssh" state={{ history, status: 'ok' }} layout="text" items={['cpu']} />);
    expect(screen.queryByTestId('perf-detail')).toBeNull();
    fireEvent.click(screen.getByTestId('perf-bar'));
    expect(screen.getByTestId('perf-detail')).toBeInTheDocument();
    expect(screen.getByTestId('perf-chart-mem')).toBeInTheDocument();
    expect(screen.getByTestId('perf-detail-values')).toHaveTextContent('Swap 50%');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('perf-detail')).toBeNull();
  });

  it('draws per-core bars in graphical layouts', () => {
    const withCores = [
      { ...history[0], corePcts: [10, 90] },
    ];
    const { container } = render(
      <PerfBar kind="ssh" state={{ history: withCores, status: 'ok' }} layout="bars" items={['cores']} />
    );
    expect(container.querySelectorAll('span[style]').length).toBe(2);
  });
});

describe('PerfDetailModal graphics', () => {
  afterEach(cleanup);

  const rich = {
    ...history[0],
    cpuPct: 40,
    iowaitPct: 10,
    stealPct: 0,
    corePcts: [20, 80, 5, 5],
    rxBps: 1000,
    txBps: 500,
    diskReadBps: 0,
    diskWriteBps: 2048,
    cacheBytes: 100 * 1024,
    disks: [
      { mount: '/', usedPct: 9, sizeKb: 1000 },
      { mount: '/boot', usedPct: 71, sizeKb: 500 },
    ],
    procsRunning: 1,
    procsTotal: 176,
    latencyMs: 56.2,
  };

  it('renders donuts, bars, per-core chart and stat tiles for an SSH host', () => {
    render(<PerfBar kind="ssh" state={{ history: [rich], status: 'ok' }} layout="text" items={['cpu']} />);
    fireEvent.click(screen.getByTestId('perf-bar'));
    for (const id of ['cpu', 'ram', 'load', 'disks', 'cores', 'net', 'diskio', 'swap'])
      expect(screen.getByTestId(`perf-card-${id}`)).toBeInTheDocument();
    expect(screen.getByTestId('perf-card-disks')).toHaveTextContent('/boot');
    expect(screen.getByTestId('perf-card-disks')).toHaveTextContent('71%');
    expect(screen.getByTestId('perf-card-cpu')).toHaveTextContent('iowait');
    expect(screen.getByTestId('perf-tile-ping')).toHaveTextContent('56 ms');
    expect(screen.getByTestId('perf-tile-procs')).toHaveTextContent('1/176');
    expect(screen.queryByTestId('perf-card-resources')).toBeNull();
  });

  it('skips cards without data instead of drawing empty ones', () => {
    render(<PerfBar kind="ssh" state={{ history, status: 'ok' }} layout="text" items={['cpu']} />);
    fireEvent.click(screen.getByTestId('perf-bar'));
    expect(screen.queryByTestId('perf-card-cpu')).toBeNull(); // first sample: no CPU delta
    expect(screen.queryByTestId('perf-card-net')).toBeNull();
    expect(screen.getByTestId('perf-card-ram')).toBeInTheDocument();
  });

  it('renders clean byte-rate axis labels when network and disk I/O are idle', () => {
    const idle = {
      ...history[0],
      rxBps: 0,
      txBps: 0,
      diskReadBps: 0,
      diskWriteBps: 0,
    };
    render(<PerfBar kind="ssh" state={{ history: [idle], status: 'ok' }} layout="text" items={['net']} />);
    fireEvent.click(screen.getByTestId('perf-bar'));
    const netChart = screen.getByTestId('perf-chart-net');
    const diskChart = screen.getByTestId('perf-chart-diskio');
    expect(netChart.textContent).not.toContain('undefined');
    expect(diskChart.textContent).not.toContain('undefined');
    expect(netChart).toHaveTextContent('0 B/s');
    expect(netChart).toHaveTextContent('1 B/s');
    expect(netChart).toHaveTextContent('2 B/s');
  });

  it('shows request / limit bars and pod tiles for Kubernetes', () => {
    const pod = computeK8sSample({
      t: 100_000,
      cpuMillicores: 150,
      memBytes: 64 * 1024 * 1024,
      cpuRequestMillicores: 100,
      cpuLimitMillicores: 200,
      memRequestBytes: 32 * 1024 * 1024,
      memLimitBytes: 128 * 1024 * 1024,
      restarts: 2,
      ready: true,
      createdAt: 100_000 - 7200_000,
      nodeName: 'node-1',
      phase: 'Running',
    });
    const { container } = render(<PerfBar kind="k8s" state={{ history: [pod], status: 'ok' }} layout="text" items={['cpu']} />);
    fireEvent.click(screen.getByTestId('perf-bar'));
    void container;
    expect(screen.getByTestId('perf-card-resources')).toHaveTextContent('req 100m');
    expect(screen.getByTestId('perf-card-resources')).toHaveTextContent('lim 200m');
    expect(screen.getByTestId('perf-tile-node')).toHaveTextContent('node-1');
    expect(screen.getByTestId('perf-tile-ready')).toHaveTextContent('yes');
    expect(screen.getByTestId('perf-tile-age')).toHaveTextContent('2h 0m');
    expect(screen.queryByTestId('perf-card-load')).toBeNull();
  });
});

describe('PerfDetailModal full screen, large chart and cursor', () => {
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  // Four samples, two minutes apart, with CPU 10/20/30/40%.
  const series = [0, 1, 2, 3].map((i) => ({ ...history[0], t: 1000 + i * 120_000, cpuPct: 10 * (i + 1), iowaitPct: 0, stealPct: 0 }));
  const openDetail = (): void => {
    render(<PerfBar kind="ssh" state={{ history: series, status: 'ok' }} layout="text" items={['cpu']} />);
    fireEvent.click(screen.getByTestId('perf-bar'));
  };
  const dialog = (): HTMLElement => screen.getByRole('dialog');

  it('toggles full screen with the button and the F key, and remembers the choice', () => {
    openDetail();
    expect(dialog()).not.toHaveAttribute('data-fullscreen');
    fireEvent.click(screen.getByTestId('perf-fullscreen'));
    expect(dialog()).toHaveAttribute('data-fullscreen', 'true');
    fireEvent.keyDown(window, { key: 'Escape' });
    cleanup();

    openDetail();
    expect(dialog()).toHaveAttribute('data-fullscreen', 'true');
    fireEvent.keyDown(dialog(), { key: 'f' });
    expect(dialog()).not.toHaveAttribute('data-fullscreen');
  });

  it('opens a chart large on click, shows the others as thumbnails, and Escape steps back before closing', async () => {
    openDetail();
    fireEvent.click(screen.getByTestId('perf-chart-cpu'));
    expect(screen.getByTestId('perf-focus-view')).toBeInTheDocument();
    expect(screen.getByTestId('perf-thumb-cpu')).toHaveAttribute('aria-current', 'true');
    expect(screen.getByTestId('perf-thumb-mem')).toBeInTheDocument();
    expect(screen.queryByTestId('perf-card-ram')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('perf-chart-cpu')).toHaveFocus());

    fireEvent.click(screen.getByTestId('perf-thumb-mem'));
    expect(screen.getByTestId('perf-thumb-mem')).toHaveAttribute('aria-current', 'true');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('perf-focus-view')).toBeNull();
    expect(screen.getByTestId('perf-detail')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('perf-chart-mem')).toHaveFocus());

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('perf-detail')).toBeNull();
  });

  it('steps a cursor through the samples with the arrow keys and marks it in every chart', () => {
    openDetail();
    fireEvent.click(screen.getByTestId('perf-chart-cpu'));
    const chart = screen.getByTestId('perf-chart-cpu');
    expect(chart).toHaveTextContent('busy 40%');
    fireEvent.keyDown(chart, { key: 'ArrowLeft' }); // starts at the newest sample
    fireEvent.keyDown(chart, { key: 'ArrowLeft' });
    expect(chart).toHaveTextContent('busy 30%');
    expect(screen.getByTestId('perf-cursor-time-cpu')).toHaveTextContent('(−2 min)');
    expect(screen.getByTestId('perf-cursor-mem')).toBeInTheDocument(); // thumbnail marks the same time
    fireEvent.keyDown(chart, { key: 'Home' });
    expect(chart).toHaveTextContent('busy 10%');
    fireEvent.blur(chart);
    expect(screen.queryByTestId('perf-cursor-cpu')).toBeNull();
  });

  it('follows the mouse to the nearest sample in the grid', () => {
    openDetail();
    const chart = screen.getByTestId('perf-chart-cpu');
    const svg = chart.querySelector('svg')!;
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 560, height: 110, right: 560, bottom: 110, x: 0, y: 0, toJSON: () => ({}) });
    // The viewBox is 560 wide with 52 px left and 4 px right padding: x=52 is the window start (15 min ago).
    // The 30% sample is 2 min old, so it sits 13 of the 15 minutes into the window.
    const x = 52 + ((15 - 2 + 0.1) / 15) * (560 - 56);
    fireEvent.mouseMove(svg, { clientX: x });
    expect(chart).toHaveTextContent('busy 30%');
    fireEvent.mouseLeave(svg);
    expect(chart).toHaveTextContent('busy 40%');
  });

  it('hovering a grid chart leaves its caption on one line so the window does not jump', () => {
    openDetail();
    const chart = screen.getByTestId('perf-chart-cpu');
    const caption = chart.querySelector('[data-perf-caption]') as HTMLElement;
    expect(caption.className).toContain('whitespace-nowrap');
    const before = caption.childElementCount;
    const svg = chart.querySelector('svg')!;
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 560, height: 110, right: 560, bottom: 110, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.mouseMove(svg, { clientX: 300 });
    expect(caption.childElementCount).toBe(before);
    // The time is drawn inside the chart instead.
    expect(svg.querySelector('[data-testid="perf-cursor-time-cpu"]')).not.toBeNull();
  });

  it('limits the charts to the chosen time range', () => {
    openDetail();
    expect(screen.getByTestId('perf-chart-cpu')).toHaveTextContent('−10 min');
    fireEvent.click(screen.getByTestId('perf-range-1m'));
    expect(screen.getByTestId('perf-range-1m')).toHaveAttribute('aria-pressed', 'true');
    const chart = screen.getByTestId('perf-chart-cpu');
    expect(chart).toHaveTextContent('−30 s');
    expect(chart.querySelectorAll('polyline')[0].getAttribute('points')!.split(' ')).toHaveLength(1);
  });
});
