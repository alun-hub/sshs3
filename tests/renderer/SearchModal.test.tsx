// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { SearchModal } from '../../src/renderer/src/components/FileManager/SearchModal';

describe('SearchModal Component', () => {
  let searchResultCb: ((event: any) => void) | null = null;
  let searchProgressCb: ((event: any) => void) | null = null;
  let searchErrorCb: ((event: any) => void) | null = null;
  let searchDoneCb: ((event: any) => void) | null = null;

  beforeEach(() => {
    searchResultCb = null;
    searchProgressCb = null;
    searchErrorCb = null;
    searchDoneCb = null;

    window.multissh = {
      searchStart: vi.fn().mockResolvedValue({ searchId: 'search-1' }),
      searchCancel: vi.fn().mockResolvedValue(undefined),
      searchPreview: vi.fn().mockResolvedValue({ content: 'test content\nline 2', startLine: 1 }),
      onSearchResult: vi.fn((cb) => {
        searchResultCb = cb;
        return () => {};
      }),
      onSearchProgress: vi.fn((cb) => {
        searchProgressCb = cb;
        return () => {};
      }),
      onSearchError: vi.fn((cb) => {
        searchErrorCb = cb;
        return () => {};
      }),
      onSearchDone: vi.fn((cb) => {
        searchDoneCb = cb;
        return () => {};
      }),
    } as unknown as typeof window.multissh;
  });

  afterEach(() => {
    cleanup();
  });

  it('renders modal with search header and input', () => {
    render(
      <SearchModal
        open={true}
        providerId="local"
        sourceType="local"
        rootPath="/tmp"
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText(/Search in Files/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Search inside files...')).toBeInTheDocument();
  });

  it('toggles maximize and restore view', () => {
    render(
      <SearchModal
        open={true}
        providerId="local"
        sourceType="local"
        rootPath="/tmp"
        onClose={vi.fn()}
      />
    );

    const maxBtn = screen.getByTitle('Maximize');
    expect(maxBtn).toBeInTheDocument();

    fireEvent.click(maxBtn);
    expect(screen.getByTitle('Restore size')).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Restore size'));
    expect(screen.getByTitle('Maximize')).toBeInTheDocument();
  });

  it('allows clearing search query via clear button', () => {
    render(
      <SearchModal
        open={true}
        providerId="local"
        sourceType="local"
        rootPath="/tmp"
        onClose={vi.fn()}
      />
    );

    const input = screen.getByPlaceholderText('Search inside files...');
    fireEvent.change(input, { target: { value: 'some query' } });
    expect(input).toHaveValue('some query');

    const clearBtn = screen.getByTitle('Clear search query');
    expect(clearBtn).toBeInTheDocument();
    fireEvent.click(clearBtn);

    expect(input).toHaveValue('');
  });

  it('renders non-fatal search warnings without truncating and allows expand, copy, dismiss', async () => {
    render(
      <SearchModal
        open={true}
        providerId="local"
        sourceType="local"
        rootPath="/tmp"
        onClose={vi.fn()}
      />
    );

    const input = screen.getByPlaceholderText('Search inside files...');
    fireEvent.change(input, { target: { value: 'root' } });
    const searchBtn = screen.getByRole('button', { name: 'Search' });

    await act(async () => {
      fireEvent.click(searchBtn);
    });

    // Simulate warning event
    act(() => {
      searchErrorCb?.({
        searchId: 'search-1',
        fatal: false,
        path: '/tmp/systemd-private-1234',
        message: 'Permission denied',
      });
    });

    expect(screen.getByText(/1 warning/i)).toBeInTheDocument();

    // Toggle expand
    const warningToggle = screen.getByText(/1 warning/i);
    fireEvent.click(warningToggle);

    // Full message is visible and readable
    expect(screen.getByText('/tmp/systemd-private-1234:')).toBeInTheDocument();
    expect(screen.getByText('Permission denied')).toBeInTheDocument();

    // Copy warnings
    const copyBtn = screen.getByTitle('Copy all warnings to clipboard');
    expect(copyBtn).toBeInTheDocument();

    // Dismiss warnings
    const dismissBtn = screen.getByTitle('Dismiss warning bar');
    fireEvent.click(dismissBtn);

    expect(screen.queryByText(/1 warning/i)).not.toBeInTheDocument();
  });

  it('renders a draggable separator divider with resize capability', () => {
    render(
      <SearchModal
        open={true}
        providerId="local"
        sourceType="local"
        rootPath="/tmp"
        onClose={vi.fn()}
      />
    );

    const separator = screen.getByRole('separator');
    expect(separator).toBeInTheDocument();
    expect(separator).toHaveAttribute('aria-orientation', 'vertical');

    // Trigger mouse down on separator
    fireEvent.mouseDown(separator);
    // Mouse move on window
    fireEvent.mouseMove(window, { clientX: 500 });
    fireEvent.mouseUp(window);
  });

  // M10 (code review 2026-11-03): searchStart resolved after the user had cancelled or closed, and the search kept
  // running in the main process with nobody to stop it.
  describe('a search that was cancelled or closed before it had started', () => {
    function startPending() {
      let resolveStart!: (value: { searchId: string }) => void;
      (window.multissh.searchStart as ReturnType<typeof vi.fn>).mockImplementation(
        () => new Promise((resolve) => (resolveStart = resolve))
      );
      return (id: string) => resolveStart({ searchId: id });
    }
    const submit = (query: string) => {
      const input = screen.getByPlaceholderText('Search inside files...');
      fireEvent.change(input, { target: { value: query } });
      fireEvent.keyDown(input, { key: 'Enter' });
    };

    it('stops the search when Cancel was pressed while it was starting', async () => {
      const finishStart = startPending();
      render(<SearchModal open={true} providerId="local" sourceType="local" rootPath="/tmp" onClose={vi.fn()} />);
      submit('needle');
      fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

      await act(async () => finishStart('late-search'));

      expect(window.multissh.searchCancel).toHaveBeenCalledWith('late-search');
    });

    it('stops the search when the dialog was closed while it was starting', async () => {
      const finishStart = startPending();
      const { unmount } = render(<SearchModal open={true} providerId="local" sourceType="local" rootPath="/tmp" onClose={vi.fn()} />);
      submit('needle');
      await screen.findByRole('button', { name: 'Cancel' });
      unmount();

      await act(async () => finishStart('orphan-search'));

      expect(window.multissh.searchCancel).toHaveBeenCalledWith('orphan-search');
    });

    it('keeps a search that was not cancelled', async () => {
      const finishStart = startPending();
      render(<SearchModal open={true} providerId="local" sourceType="local" rootPath="/tmp" onClose={vi.fn()} />);
      submit('needle');
      await screen.findByRole('button', { name: 'Cancel' });

      await act(async () => finishStart('wanted-search'));

      expect(window.multissh.searchCancel).not.toHaveBeenCalled();
    });

    it('applies results, warnings, progress and done events that arrive before searchStart resolves', async () => {
      const finishStart = startPending();
      const { unmount } = render(
        <SearchModal open={true} providerId="local" sourceType="local" rootPath="/tmp" onClose={vi.fn()} />
      );
      submit('needle');
      await screen.findByRole('button', { name: 'Cancel' });

      act(() => {
        searchResultCb?.({
          searchId: 'fast-1',
          matches: [
            {
              id: 'm1',
              path: '/tmp/hello.txt',
              displayPath: 'hello.txt',
              lineNumber: 3,
              snippet: 'found needle here',
              matchStart: 6,
              matchEnd: 12,
              source: 'local-fs',
            },
          ],
        });
        searchProgressCb?.({
          searchId: 'fast-1',
          scannedCount: 2,
          matchCount: 1,
          currentPath: '/tmp/hello.txt',
        });
        searchErrorCb?.({
          searchId: 'fast-1',
          fatal: false,
          path: '/tmp/locked',
          message: 'Permission denied',
        });
        searchDoneCb?.({
          searchId: 'fast-1',
          matchCount: 1,
          scannedCount: 3,
          cancelled: false,
          truncated: true,
        });
      });

      await act(async () => finishStart('fast-1'));

      expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
      expect(screen.getByText('1 match · 3 scanned')).toBeInTheDocument();
      expect(screen.getByText(/Result limit reached/)).toBeInTheDocument();
      expect(screen.getByText(/1 warning/i)).toBeInTheDocument();

      // Because done was already replayed, unmounting must not send a stale cancel.
      unmount();
      expect(window.multissh.searchCancel).not.toHaveBeenCalled();
    });

    it('replays early results and keeps receiving later events until done arrives', async () => {
      const finishStart = startPending();
      render(<SearchModal open={true} providerId="local" sourceType="local" rootPath="/tmp" onClose={vi.fn()} />);
      submit('needle');
      await screen.findByRole('button', { name: 'Cancel' });

      act(() => {
        searchResultCb?.({
          searchId: 'stream-1',
          matches: [
            {
              id: 'm1',
              path: '/tmp/a.txt',
              displayPath: 'a.txt',
              lineNumber: 1,
              snippet: 'needle 1',
              matchStart: 0,
              matchEnd: 6,
              source: 'local-fs',
            },
          ],
        });
      });

      await act(async () => finishStart('stream-1'));

      expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
      expect(screen.getByText('1 match · 0 scanned')).toBeInTheDocument();

      act(() => {
        searchResultCb?.({
          searchId: 'stream-1',
          matches: [
            {
              id: 'm2',
              path: '/tmp/b.txt',
              displayPath: 'b.txt',
              lineNumber: 2,
              snippet: 'needle 2',
              matchStart: 0,
              matchEnd: 6,
              source: 'local-fs',
            },
          ],
        });
        searchDoneCb?.({
          searchId: 'stream-1',
          matchCount: 2,
          scannedCount: 4,
          cancelled: false,
          truncated: false,
        });
      });

      expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
      expect(screen.getByText('2 matches · 4 scanned')).toBeInTheDocument();
    });

    it('drops early events belonging to an older cancelled search when a newer search resolves', async () => {
      const finishFirst = startPending();
      render(<SearchModal open={true} providerId="local" sourceType="local" rootPath="/tmp" onClose={vi.fn()} />);
      submit('first');
      fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

      const finishSecond = startPending();
      submit('second');
      await screen.findByRole('button', { name: 'Cancel' });

      act(() => {
        // Stray events from the cancelled first search alongside a real early match from the second search.
        searchResultCb?.({
          searchId: 'old-1',
          matches: [
            {
              id: 'stale',
              path: '/tmp/stale.txt',
              displayPath: 'stale.txt',
              lineNumber: 1,
              snippet: 'first',
              matchStart: 0,
              matchEnd: 5,
              source: 'local-fs',
            },
          ],
        });
        searchDoneCb?.({
          searchId: 'old-1',
          matchCount: 1,
          scannedCount: 99,
          cancelled: true,
          truncated: false,
        });
        searchResultCb?.({
          searchId: 'new-2',
          matches: [
            {
              id: 'fresh',
              path: '/tmp/fresh.txt',
              displayPath: 'fresh.txt',
              lineNumber: 1,
              snippet: 'second',
              matchStart: 0,
              matchEnd: 6,
              source: 'local-fs',
            },
          ],
        });
      });

      await act(async () => {
        finishFirst('old-1');
        finishSecond('new-2');
      });

      expect(window.multissh.searchCancel).toHaveBeenCalledWith('old-1');
      expect(window.multissh.searchCancel).not.toHaveBeenCalledWith('new-2');
      // Only the new search's match was kept and the old search's done did not stop the new search.
      expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
      expect(screen.getByText('1 match · 0 scanned')).toBeInTheDocument();
    });

    it('discards buffered early events if the user cancels before searchStart resolves', async () => {
      const finishStart = startPending();
      render(<SearchModal open={true} providerId="local" sourceType="local" rootPath="/tmp" onClose={vi.fn()} />);
      submit('needle');
      await screen.findByRole('button', { name: 'Cancel' });

      act(() => {
        searchResultCb?.({
          searchId: 'cancelled-early',
          matches: [
            {
              id: 'm1',
              path: '/tmp/a.txt',
              displayPath: 'a.txt',
              lineNumber: 1,
              snippet: 'needle',
              matchStart: 0,
              matchEnd: 6,
              source: 'local-fs',
            },
          ],
        });
      });

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      await act(async () => finishStart('cancelled-early'));

      expect(window.multissh.searchCancel).toHaveBeenCalledWith('cancelled-early');
      expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
      expect(screen.getByText('0 matches · 0 scanned')).toBeInTheDocument();
    });
  });
});
