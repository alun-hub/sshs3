// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { DualPaneExplorer } from '../../src/renderer/src/components/FileManager/DualPaneExplorer';
import { ConfirmProvider } from '../../src/renderer/src/components/ConfirmDialog';
import { FILEMANAGER_FOCUS_SIDE_EVENT } from '../../src/renderer/src/components/FileManager/types';
import type { SSHConnectionConfig } from '../../src/shared/types/ssh';

describe('DualPaneExplorer SFTP default start path', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (window as any).multissh = {
      connectStorage: vi.fn().mockResolvedValue({ id: 's1' }),
      storageList: vi.fn().mockResolvedValue([]),
      getHomeDir: vi.fn().mockResolvedValue('/home/localuser'),
      storageGetHomeDir: vi.fn().mockResolvedValue('/home/user'),
      sessionGet: vi.fn().mockResolvedValue(null),
      sessionSave: vi.fn().mockResolvedValue(undefined),
      profilesGet: vi.fn().mockResolvedValue({ ssh: [], s3: [] }),
      transferGetJobs: vi.fn().mockResolvedValue([]),
      // Without it the pane's listing throws ("gitGetStatus is not a function"), treats the folder as unreadable and
      // falls back to the home directory, so an initialPath only showed for a moment and the test passed by timing.
      gitGetStatus: vi.fn().mockResolvedValue(null),
      onTransferProgress: vi.fn().mockReturnValue(() => {}),
      onSearchResult: vi.fn().mockReturnValue(() => {}),
      onSearchProgress: vi.fn().mockReturnValue(() => {}),
      onSearchError: vi.fn().mockReturnValue(() => {}),
      onSearchDone: vi.fn().mockReturnValue(() => {}),
    };
  });

  it('starts at /home/user (or resolved remote home) by default when initialSSHConfig has no initialPath', async () => {
    const config: SSHConnectionConfig = {
      id: 'test-profile-1',
      name: 'Production Server',
      host: 'prod.example.com',
      port: 22,
      username: 'user',
      authType: 'agent',
    };

    render(
      <ConfirmProvider>
        <DualPaneExplorer initialSSHConfig={config} />
      </ConfirmProvider>
    );

    await waitFor(() => {
      expect((window as any).multissh.connectStorage).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'sftp',
          id: 'sftp-test-profile-1',
        })
      );
      expect((window as any).multissh.storageGetHomeDir).toHaveBeenCalledWith('sftp-test-profile-1');
    });

    // The right pane should have navigated to /home/user, so /home/user segments appear
    await waitFor(() => {
      expect(screen.getAllByText('user').length).toBeGreaterThanOrEqual(1);
    });
  });

  it('only prompts for a remote connection when promptRemote is set', async () => {
    const { unmount } = render(
      <ConfirmProvider>
        <DualPaneExplorer />
      </ConfirmProvider>
    );
    await waitFor(() => expect((window as any).multissh.connectStorage).toHaveBeenCalled());
    expect(screen.queryByText(/SSH \/ SFTP/)).not.toBeInTheDocument();
    unmount();

    render(
      <ConfirmProvider>
        <DualPaneExplorer promptRemote />
      </ConfirmProvider>
    );
    expect(await screen.findByText(/SSH \/ SFTP/)).toBeInTheDocument();
  });

  it('prompts for a remote connection even when the right pane was saved in the session', async () => {
    (window as any).multissh.sessionGet = vi.fn().mockResolvedValue({
      panes: {
        left: { providerId: 'local', sourceType: 'local', label: 'Local Disk', path: '/' },
        right: { providerId: 'local', sourceType: 'local', label: 'Local Disk', path: '/tmp' },
      },
    });
    render(
      <ConfirmProvider>
        <DualPaneExplorer promptRemote />
      </ConfirmProvider>
    );
    expect(await screen.findByText(/SSH \/ SFTP/)).toBeInTheDocument();
  });

  it('connects the right pane to initialS3Config on mount', async () => {
    const s3 = { id: 'bucket-1', name: 'Archive', region: 'eu-north-1', initialPath: '/logs' } as any;

    render(
      <ConfirmProvider>
        <DualPaneExplorer initialS3Config={s3} />
      </ConfirmProvider>
    );

    await waitFor(() => {
      expect((window as any).multissh.connectStorage).toHaveBeenCalledWith(
        expect.objectContaining({ type: 's3', id: 's3-bucket-1', name: 'Archive' })
      );
    });
  });

  it('starts at explicit initialPath when provided in profile', async () => {
    const config: SSHConnectionConfig = {
      id: 'test-profile-2',
      name: 'Web Server',
      host: 'web.example.com',
      port: 22,
      username: 'deploy',
      authType: 'agent',
      initialPath: '/var/www/html',
    };

    render(
      <ConfirmProvider>
        <DualPaneExplorer initialSSHConfig={config} />
      </ConfirmProvider>
    );

    await waitFor(() => {
      expect((window as any).multissh.connectStorage).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'sftp',
          id: 'sftp-test-profile-2',
        })
      );
    });

    await waitFor(() => {
      expect(screen.getByText('html')).toBeInTheDocument();
    });
  });

  it('focus-side event focuses the list inside the pane so arrow keys work', async () => {
    render(
      <ConfirmProvider>
        <DualPaneExplorer />
      </ConfirmProvider>
    );
    const pane = await screen.findByTestId('file-pane-right');
    const list = pane.querySelector<HTMLElement>('[data-file-list="true"]')!;
    expect(list).toBeTruthy();

    act(() => {
      window.dispatchEvent(new CustomEvent(FILEMANAGER_FOCUS_SIDE_EVENT, { detail: 'right' }));
    });
    expect(document.activeElement).toBe(list);
  });

  it('renders a resizable divider between the two file panes (§23)', async () => {
    render(
      <ConfirmProvider>
        <DualPaneExplorer />
      </ConfirmProvider>
    );
    await screen.findByTestId('file-pane-left');

    const divider = screen.getByRole('separator', { name: 'Resize file panes' });
    expect(divider).toBeInTheDocument();
    expect(divider).toHaveAttribute('aria-valuenow', '50');

    fireEvent.doubleClick(divider);
    expect(divider).toHaveAttribute('aria-valuenow', '50');
  });

  it('opens the left local pane at initialLocalPath (with ~ expansion) alongside initialPath on the right (#213)', async () => {
    const config: SSHConnectionConfig = {
      id: 'test-profile-local',
      name: 'Deploy Server',
      host: 'deploy.example.com',
      port: 22,
      username: 'deploy',
      authType: 'agent',
      initialPath: '/var/www/site',
      initialLocalPath: '~/projects/site',
    };

    render(
      <ConfirmProvider>
        <DualPaneExplorer initialSSHConfig={config} />
      </ConfirmProvider>
    );

    await waitFor(() => {
      expect((window as any).multissh.storageList).toHaveBeenCalledWith('local', '/home/localuser/projects/site', true);
      expect((window as any).multissh.storageList).toHaveBeenCalledWith('sftp-test-profile-local', '/var/www/site', true);
    });
  });

  it('updates the opposite local pane to initialLocalPath when connecting via the Connection Manager modal (#213)', async () => {
    const profile: SSHConnectionConfig = {
      id: 'test-profile-modal',
      name: 'WinSCP Migrate',
      host: 'sftp.example.com',
      port: 22,
      username: 'alice',
      authType: 'agent',
      initialPath: '/srv/uploads',
      initialLocalPath: '/home/localuser/uploads',
    };
    (window as any).multissh.profilesGet = vi.fn().mockResolvedValue({ ssh: [profile], s3: [] });

    render(
      <ConfirmProvider>
        <DualPaneExplorer promptRemote />
      </ConfirmProvider>
    );

    const connectBtn = await screen.findByRole('button', { name: 'Connect' });
    fireEvent.click(connectBtn);

    await waitFor(() => {
      expect((window as any).multissh.storageList).toHaveBeenCalledWith('sftp-test-profile-modal', '/srv/uploads', true);
      expect((window as any).multissh.storageList).toHaveBeenCalledWith('local', '/home/localuser/uploads', true);
    });
  });

  it('leaves a non-local opposite pane untouched when connecting an SFTP profile with initialLocalPath (#213)', async () => {
    const profile: SSHConnectionConfig = {
      id: 'test-profile-keep-s3',
      name: 'SFTP Target',
      host: 'sftp.example.com',
      port: 22,
      username: 'alice',
      authType: 'agent',
      initialPath: '/srv/data',
      initialLocalPath: '/home/localuser/ignored',
    };
    const s3 = { id: 'bucket-left', name: 'Left Bucket', region: 'eu-north-1', accessKeyId: 'k', secretAccessKey: 's' };
    (window as any).multissh.profilesGet = vi.fn().mockResolvedValue({ ssh: [profile], s3: [s3] });
    (window as any).multissh.sessionGet = vi.fn().mockResolvedValue({
      panes: {
        left: { providerId: 's3-bucket-left', sourceType: 's3', label: 'Left Bucket', path: '/archive' },
        right: { providerId: 'local', sourceType: 'local', label: 'Local Disk', path: '/home/localuser' },
      },
    });

    render(
      <ConfirmProvider>
        <DualPaneExplorer promptRemote />
      </ConfirmProvider>
    );

    const connectBtn = await screen.findByRole('button', { name: 'Connect' });
    fireEvent.click(connectBtn);

    await waitFor(() => {
      expect((window as any).multissh.storageList).toHaveBeenCalledWith('sftp-test-profile-keep-s3', '/srv/data', true);
    });
    expect((window as any).multissh.storageList).not.toHaveBeenCalledWith('local', '/home/localuser/ignored', expect.anything());
  });

  it('ignores initialLocalPath on Team Vault profiles (never lists a UNC share written by another member)', async () => {
    const teamProfile: SSHConnectionConfig = {
      id: 'team-profile-1',
      name: 'Shared Prod',
      host: 'prod.example.com',
      port: 22,
      username: 'deploy',
      authType: 'agent',
      initialPath: '/srv/app',
      initialLocalPath: '\\\\evil\\share',
      teamVaultProfileRef: { vaultId: 'vault-1', profileId: 'team-profile-1' },
    };

    render(
      <ConfirmProvider>
        <DualPaneExplorer initialSSHConfig={teamProfile} />
      </ConfirmProvider>
    );

    await waitFor(() => {
      expect((window as any).multissh.storageList).toHaveBeenCalledWith('sftp-team-profile-1', '/srv/app', true);
      expect((window as any).multissh.storageList).toHaveBeenCalledWith('local', '/home/localuser', true);
    });
    expect((window as any).multissh.storageList).not.toHaveBeenCalledWith('local', '\\\\evil\\share', expect.anything());
  });

  it('focuses the right pane file list when opened with initialSSHConfig so ArrowDown and Enter work immediately', async () => {
    const config: SSHConnectionConfig = {
      id: 'sftp-focus-1',
      name: 'App Server',
      host: 'app.example.com',
      port: 22,
      username: 'deploy',
      authType: 'agent',
      initialPath: '/srv',
    };
    (window as any).multissh.storageList = vi.fn().mockImplementation((providerId: string, dirPath: string) => {
      if (providerId === 'sftp-sftp-focus-1' && dirPath === '/srv') {
        return Promise.resolve([
          { name: 'releases', path: '/srv/releases', isDirectory: true, size: 0 },
        ]);
      }
      return Promise.resolve([]);
    });

    render(
      <ConfirmProvider>
        <DualPaneExplorer initialSSHConfig={config} />
      </ConfirmProvider>
    );

    const rightPane = await screen.findByTestId('file-pane-right');
    await waitFor(() => {
      expect((window as any).multissh.storageList).toHaveBeenCalledWith('sftp-sftp-focus-1', '/srv', true);
    });

    const rightList = rightPane.querySelector<HTMLElement>('[data-file-list="true"]');
    expect(rightList).not.toBeNull();
    await waitFor(() => {
      expect(rightPane.contains(document.activeElement)).toBe(true);
    });

    // Keyboard-first flow: ArrowDown selects the first folder and Enter opens it without needing Ctrl+Shift+Down.
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' });

    await waitFor(() => {
      expect((window as any).multissh.storageList).toHaveBeenCalledWith('sftp-sftp-focus-1', '/srv/releases', true);
    });
  });

  it('focuses the right pane file list when opened with initialS3Config', async () => {
    const s3 = { id: 'bucket-focus-1', name: 'Archive', region: 'eu-north-1', initialPath: '/logs' } as any;
    render(
      <ConfirmProvider>
        <DualPaneExplorer initialS3Config={s3} />
      </ConfirmProvider>
    );

    const rightPane = await screen.findByTestId('file-pane-right');
    await waitFor(() => {
      expect(rightPane.contains(document.activeElement)).toBe(true);
    });
  });

  it('does not steal focus when mounted inside a hidden (inactive) tab', async () => {
    const s3 = { id: 'bucket-hidden-1', name: 'Background', region: 'eu-north-1', initialPath: '/logs' } as any;
    const externalBtn = document.createElement('button');
    externalBtn.textContent = 'External';
    document.body.appendChild(externalBtn);
    externalBtn.focus();
    const focusSpy = vi.spyOn(HTMLElement.prototype, 'focus');
    try {
      const { unmount } = render(
        <div style={{ display: 'none' }}>
          <ConfirmProvider>
            <DualPaneExplorer initialS3Config={s3} />
          </ConfirmProvider>
        </div>
      );

      // Wait until the hidden explorer has finished initializing, connecting S3, and listing its pane.
      await waitFor(() => {
        expect((window as any).multissh.storageList).toHaveBeenCalledWith('s3-bucket-hidden-1', '/logs', true);
      });
      // Let post-connect requestAnimationFrame callbacks run before asserting focus was never requested.
      await act(async () => {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      });
      expect(focusSpy).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(externalBtn);
      unmount();
    } finally {
      focusSpy.mockRestore();
      externalBtn.remove();
    }
  });
});
