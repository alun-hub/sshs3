// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { UnconnectedPanePlaceholder } from '../../src/renderer/src/components/UnconnectedPanePlaceholder';

describe('UnconnectedPanePlaceholder Component', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('renders "No connection selected for this tab" on sole pane', () => {
    render(
      <UnconnectedPanePlaceholder
        leafId="leaf-1"
        isSole={true}
        isActive={true}
        platform="linux"
        onChangeConnection={vi.fn()}
        onOpenLocalTerminal={vi.fn()}
        onNavigateToTabBar={vi.fn()}
      />
    );

    expect(screen.getByText('No connection selected for this tab')).toBeInTheDocument();
    expect(screen.getByTestId('select-ssh-connection-btn')).toBeInTheDocument();
    expect(screen.getByTestId('open-local-terminal-btn')).toBeInTheDocument();
  });

  it('auto-focuses the primary Select SSH Connection button when active', () => {
    render(
      <UnconnectedPanePlaceholder
        leafId="leaf-1"
        isSole={true}
        isActive={true}
        platform="linux"
        onChangeConnection={vi.fn()}
        onOpenLocalTerminal={vi.fn()}
        onNavigateToTabBar={vi.fn()}
      />
    );

    act(() => {
      vi.advanceTimersByTime(100);
    });

    const selectBtn = screen.getByTestId('select-ssh-connection-btn');
    expect(document.activeElement).toBe(selectBtn);
  });

  it('does not steal focus if the user already focused another button in the placeholder', () => {
    render(
      <UnconnectedPanePlaceholder
        leafId="leaf-1"
        isSole={true}
        isActive={true}
        platform="linux"
        onChangeConnection={vi.fn()}
        onOpenLocalTerminal={vi.fn()}
        onNavigateToTabBar={vi.fn()}
      />
    );

    const localBtn = screen.getByTestId('open-local-terminal-btn');
    localBtn.focus();

    act(() => {
      vi.advanceTimersByTime(100);
    });

    expect(document.activeElement).toBe(localBtn);
  });

  it('does not steal focus from an open modal dialog', () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    const modalBtn = document.createElement('button');
    dialog.appendChild(modalBtn);
    document.body.appendChild(dialog);
    try {
      render(
        <UnconnectedPanePlaceholder
          leafId="leaf-1"
          isSole={true}
          isActive={true}
          platform="linux"
          onChangeConnection={vi.fn()}
          onOpenLocalTerminal={vi.fn()}
          onNavigateToTabBar={vi.fn()}
        />
      );

      modalBtn.focus();

      act(() => {
        vi.advanceTimersByTime(100);
      });

      expect(document.activeElement).toBe(modalBtn);
    } finally {
      dialog.remove();
    }
  });

  it('calls onNavigateToTabBar on Escape when isSole is true', () => {
    const onNavigateToTabBar = vi.fn();
    const { container } = render(
      <UnconnectedPanePlaceholder
        leafId="leaf-1"
        isSole={true}
        isActive={true}
        platform="linux"
        onChangeConnection={vi.fn()}
        onOpenLocalTerminal={vi.fn()}
        onNavigateToTabBar={onNavigateToTabBar}
      />
    );

    fireEvent.keyDown(container.firstChild as HTMLElement, { key: 'Escape' });
    expect(onNavigateToTabBar).toHaveBeenCalledTimes(1);
  });

  it('calls onNavigateToTabBar on ArrowUp when the primary button is focused', () => {
    const onNavigateToTabBar = vi.fn();
    const { container } = render(
      <UnconnectedPanePlaceholder
        leafId="leaf-1"
        isSole={true}
        isActive={true}
        platform="linux"
        onChangeConnection={vi.fn()}
        onOpenLocalTerminal={vi.fn()}
        onNavigateToTabBar={onNavigateToTabBar}
      />
    );

    const selectBtn = screen.getByTestId('select-ssh-connection-btn');
    selectBtn.focus();

    fireEvent.keyDown(container.firstChild as HTMLElement, { key: 'ArrowUp' });
    expect(onNavigateToTabBar).toHaveBeenCalledTimes(1);
  });

  it('triggers onChangeConnection when Select SSH Connection is clicked', () => {
    const onChangeConnection = vi.fn();
    render(
      <UnconnectedPanePlaceholder
        leafId="leaf-1"
        isSole={true}
        isActive={true}
        platform="linux"
        onChangeConnection={onChangeConnection}
        onOpenLocalTerminal={vi.fn()}
        onNavigateToTabBar={vi.fn()}
      />
    );

    fireEvent.click(screen.getByTestId('select-ssh-connection-btn'));
    expect(onChangeConnection).toHaveBeenCalledWith('leaf-1');
  });

  it('triggers onOpenLocalTerminal when Open Local Terminal is clicked', () => {
    const onOpenLocalTerminal = vi.fn();
    render(
      <UnconnectedPanePlaceholder
        leafId="leaf-1"
        isSole={true}
        isActive={true}
        platform="linux"
        onChangeConnection={vi.fn()}
        onOpenLocalTerminal={onOpenLocalTerminal}
        onNavigateToTabBar={vi.fn()}
      />
    );

    fireEvent.click(screen.getByTestId('open-local-terminal-btn'));
    expect(onOpenLocalTerminal).toHaveBeenCalledWith('leaf-1', undefined, undefined);
  });
});

describe('UnconnectedPanePlaceholder split suggestion', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('offers the suggested connection first, focused, and keeps the connection dialog', () => {
    const onConnect = vi.fn();
    const onChangeConnection = vi.fn();
    render(
      <UnconnectedPanePlaceholder
        leafId="leaf-2"
        isSole={false}
        isActive={true}
        platform="linux"
        onChangeConnection={onChangeConnection}
        onOpenLocalTerminal={vi.fn()}
        suggestion={{ name: 'web-prod', onConnect }}
      />
    );
    act(() => {
      vi.advanceTimersByTime(100);
    });

    const connect = screen.getByRole('button', { name: 'Connect to web-prod' });
    expect(connect).toHaveFocus();
    fireEvent.click(connect);
    expect(onConnect).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('select-ssh-connection-btn'));
    expect(onChangeConnection).toHaveBeenCalledWith('leaf-2');
  });
});
