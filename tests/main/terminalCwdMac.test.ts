import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockShellCwd, mockHasSsh } = vi.hoisted(() => ({ mockShellCwd: vi.fn(), mockHasSsh: vi.fn() }));
vi.mock('../../src/main/ssh/macProcessInfo', () => ({ macShellCwd: mockShellCwd, macHasSshChild: mockHasSsh }));

import { registerTerminalHandlers, type TerminalHost } from '../../src/main/ipc/terminalHandlers';
import { IPC_CHANNELS } from '../../src/shared/types/ipc';

type Handler = (event: unknown, ...args: unknown[]) => Promise<any>;

/** A local shell session (has getCwd, pid 4242) and a session without a cwd of its own (e.g. Kubernetes). */
function setup() {
  const handlers = new Map<string, Handler>();
  const local = { pid: 4242, getCwd: vi.fn(() => '/from/proc'), hasSshClient: vi.fn(() => true) };
  const sessions: Record<string, unknown> = { local, other: { pid: 99 } };
  const host = {
    registerHandler: (channel: string, handler: Handler) => handlers.set(channel, handler),
    sshPtyManager: {
      getSession: (id: string) => sessions[id],
      getSessionCwd: vi.fn(() => '/from/proc'),
      sessionHasSshClient: vi.fn(() => true),
    },
  } as unknown as TerminalHost;
  registerTerminalHandlers(host);
  return {
    getCwd: handlers.get(IPC_CHANNELS.TERMINAL_GET_CWD)!,
    hasSsh: handlers.get(IPC_CHANNELS.TERMINAL_HAS_SSH_CLIENT)!,
    manager: (host as any).sshPtyManager,
  };
}

describe('terminal cwd and ssh-client lookups', () => {
  const originalPlatform = process.platform;
  beforeEach(() => {
    mockShellCwd.mockReset().mockResolvedValue('/Users/tester/src');
    mockHasSsh.mockReset().mockResolvedValue(false);
  });
  afterEach(() => Object.defineProperty(process, 'platform', { value: originalPlatform }));

  it('asks the system tools on macOS, for local shell sessions only', async () => {
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    const { getCwd, hasSsh, manager } = setup();
    expect(await getCwd({}, 'local')).toBe('/Users/tester/src');
    expect(mockShellCwd).toHaveBeenLastCalledWith(4242);
    expect(await hasSsh({}, 'local')).toBe(false);
    expect(mockHasSsh).toHaveBeenLastCalledWith(4242);

    await getCwd({}, 'other');
    expect(mockShellCwd).toHaveBeenLastCalledWith(null);
    expect(await hasSsh({}, 'missing')).toBe(false);
    expect(manager.getSessionCwd).not.toHaveBeenCalled();
    expect(manager.sessionHasSshClient).not.toHaveBeenCalled();
  });

  it.each(['linux', 'win32'])('keeps %s on the existing synchronous path', async (platform) => {
    Object.defineProperty(process, 'platform', { value: platform });
    const { getCwd, hasSsh, manager } = setup();
    expect(await getCwd({}, 'local')).toBe('/from/proc');
    expect(await hasSsh({}, 'local')).toBe(true);
    expect(manager.getSessionCwd).toHaveBeenCalledWith('local');
    expect(manager.sessionHasSshClient).toHaveBeenCalledWith('local');
    expect(mockShellCwd).not.toHaveBeenCalled();
    expect(mockHasSsh).not.toHaveBeenCalled();
  });
});
