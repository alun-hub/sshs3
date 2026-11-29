import { XServerManager } from '../x11/XServerManager';
import { IPC_CHANNELS } from '../../shared/types/ipc';
import { isSsmShellProfile } from '../../shared/ssm';
import { assertSsmSignedIn } from './ssmPreflight';
import { resolveSshConfigForConnect } from './sshConfigResolve';
import type { SSHConnectionConfig, PtyOptions } from '../../shared/types/ssh';
import type { IpcBridge } from '../IpcBridge';
import type { SmartcardCoordinator } from '../smartcard/SmartcardCoordinator';
import { macHasSshChild, macShellCwd } from '../ssh/macProcessInfo';

/** The process of a local shell session (the only kind with a cwd of its own), for the macOS lookups. */
function localShellPid(bridge: Pick<IpcBridge, 'sshPtyManager'>, sessionId: string): number | null {
  const session = bridge.sshPtyManager.getSession(sessionId);
  return session && 'getCwd' in session && session.pid ? session.pid : null;
}

/** The part of IpcBridge this handler group may use. */
export type TerminalHost = Pick<
  IpcBridge,
  | 'assignSession'
  | 'awsSsoAuthService'
  | 'policy'
  | 'k8sTerminalManager'
  | 'scrollback'
  | 'registerHandler'
  | 'resolveProxyJumpConfig'
  | 'restoreSavedSecrets'
  | 'runDotfilesSyncCheck'
  | 'settingsStore'
  | 'sshPtyManager'
  | 'teamVaultService'
> & {
  smartcard: Pick<
    SmartcardCoordinator,
    'awaitStartupUnlock' | 'prepareFido2Config' | 'prepareSmartcardConfig' | 'prepareSshCaConfig' | 'resolveLocalShellAgentSocket'
  >;
};

export function registerTerminalHandlers(bridge: TerminalHost): void {
  bridge.registerHandler(
    IPC_CHANNELS.TERMINAL_CREATE,
    async (
      event,
      options: { config?: SSHConnectionConfig; local?: boolean; ptyOptions?: PtyOptions }
    ) => {
      if (!options || (!options.config && !options.local)) {
        throw new Error('Connection config is required to create terminal');
      }

      // A startup unlock error does not block the session; it proceeds and prompts if needed.
      await bridge.smartcard.awaitStartupUnlock();

      let config = options.config;
      if (!options.local && config) {
        // Real secrets are resolved server-side: a member's copy of a shared config has them stripped
        // (TeamVaultService.getPayloadForRenderer), so never trust `config.password`/`passphrase` here.
        config = await resolveSshConfigForConnect(bridge, config);
        await assertSsmSignedIn(bridge.awsSsoAuthService, config.ssm, bridge.policy.policy);
        config = await bridge.resolveProxyJumpConfig(config);
        // A Session Manager shell never runs ssh. The smartcard, FIDO2 and SSH CA preparation (a PIN or touch prompt, a key
        // file that waits for its YubiKey, an agent) and the X server belong to SSH connections, and a profile that was
        // switched to a shell still carries its old authType and X11 setting.
        const runsSsh = !isSsmShellProfile(config);
        if (runsSsh) {
          config = await bridge.smartcard.prepareSmartcardConfig(config);
          config = await bridge.smartcard.prepareFido2Config(config);
          config = await bridge.smartcard.prepareSshCaConfig(config);
        }

        if (runsSsh && config.x11Forwarding && process.platform === 'win32') {
          try {
            const settings = await bridge.settingsStore.getSettings();
            if (settings.x11ServerMode !== 'manual') {
              await XServerManager.ensureRunning({
                customPath: settings.x11ServerPath,
                customArgs: settings.x11ServerArgs,
                display: config.x11Display,
              });
            }
          } catch {
            // Ignore failure to launch X server; SSH will still connect
          }
        }
      }

      let ptyOptions = options.ptyOptions;
      if (options.local) {
        const settings = await bridge.settingsStore.getSettings().catch(() => null);
        const agentMode = settings?.localTerminalAgentMode ?? 'auto';
        if (agentMode === 'auto' || agentMode === 'app-managed') {
          const globalAgentSocket = await bridge.smartcard.resolveLocalShellAgentSocket(settings?.smartcardAuthMode);
          if (globalAgentSocket) {
            ptyOptions = { ...ptyOptions, env: { SSH_AUTH_SOCK: globalAgentSocket, ...ptyOptions?.env } };
          }
        }
      }

      const session = options.local
        ? await bridge.sshPtyManager.createShellSession(ptyOptions)
        : await bridge.sshPtyManager.createSession(config!, ptyOptions);

      bridge.assignSession(event?.sender, session.sessionId);

      if (!options.local && config && !isSsmShellProfile(config)) {
        // Fire-and-forget: never let the dotfiles check delay or fail the
        // terminal session itself, and give the PTY a moment to become
        // interactive before a second connection competes for the network.
        const resolvedConfig = config;
        const sessionId = session.sessionId;
        setTimeout(() => {
          void bridge.runDotfilesSyncCheck(sessionId, resolvedConfig).catch(() => {});
        }, 1500);
      }

      return { sessionId: session.sessionId };
    }
  );

  // A terminal that moved to this window claims its running session. Ownership changes in the same
  // step the output so far is read, so every later chunk reaches this window and none is lost or
  // shown twice (the renderer queues what arrives while it waits for this reply).
  bridge.registerHandler(
    IPC_CHANNELS.TERMINAL_ATTACH,
    async (event, sessionId: unknown, kind: unknown): Promise<{ scrollback: string }> => {
      if (typeof sessionId !== 'string' || !sessionId || (kind !== 'ssh' && kind !== 'k8s')) {
        throw new Error('Invalid terminal session');
      }
      const exists =
        kind === 'ssh' ? !!bridge.sshPtyManager.getSession(sessionId) : !!bridge.k8sTerminalManager.getSession(sessionId);
      if (!exists) throw new Error('The terminal session has ended');
      bridge.assignSession(event?.sender, sessionId);
      return { scrollback: bridge.scrollback.get(sessionId) };
    }
  );

  bridge.registerHandler(
    IPC_CHANNELS.TERMINAL_WRITE,
    async (_event, sessionId: string, data: string) => {
      bridge.sshPtyManager.write(sessionId, data);
    }
  );

  bridge.registerHandler(
    IPC_CHANNELS.TERMINAL_RESIZE,
    async (_event, sessionId: string, cols: number, rows: number) => {
      bridge.sshPtyManager.resize(sessionId, cols, rows);
    }
  );

  bridge.registerHandler(
    IPC_CHANNELS.TERMINAL_KILL,
    async (_event, sessionId: string) => {
      bridge.sshPtyManager.kill(sessionId);
    }
  );

  bridge.registerHandler(
    IPC_CHANNELS.TERMINAL_RECONNECT,
    async (_event, sessionId: string) => {
      const session = bridge.sshPtyManager.getSession(sessionId);
      if (session && session.reconnect) {
        return await session.reconnect();
      }
      return false;
    }
  );

  bridge.registerHandler(
    IPC_CHANNELS.TERMINAL_GET_CWD,
    async (_event, sessionId: string): Promise<string | null> => {
      if (typeof sessionId !== 'string') return null;
      // macOS has no /proc: ask lsof/pgrep there, asynchronously (see macProcessInfo).
      if (process.platform === 'darwin') return macShellCwd(localShellPid(bridge, sessionId));
      return bridge.sshPtyManager.getSessionCwd(sessionId);
    }
  );

  bridge.registerHandler(
    IPC_CHANNELS.TERMINAL_HAS_SSH_CLIENT,
    async (_event, sessionId: string): Promise<boolean> => {
      if (typeof sessionId !== 'string') return false;
      if (process.platform === 'darwin') {
        const pid = localShellPid(bridge, sessionId);
        return pid ? macHasSshChild(pid) : false;
      }
      return bridge.sshPtyManager.sessionHasSshClient(sessionId);
    }
  );
}
