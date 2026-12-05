import { describe, it, expect, vi } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const { rendererCalls } = vi.hoisted(() => ({
  rendererCalls: {
    invoke: [] as string[],
    on: [] as Array<{ channel: string; listener: unknown }>,
    removed: [] as Array<{ channel: string; listener: unknown }>,
  },
}));

vi.mock('electron', () => {
  const mockObj = {
    ipcRenderer: {
      invoke: (channel: string) => {
        rendererCalls.invoke.push(channel);
        return Promise.resolve(undefined);
      },
      on: (channel: string, listener: unknown) => void rendererCalls.on.push({ channel, listener }),
      removeListener: (channel: string, listener: unknown) =>
        void rendererCalls.removed.push({ channel, listener }),
    },
    contextBridge: { exposeInMainWorld: vi.fn() },
    webUtils: { getPathForFile: vi.fn().mockReturnValue('') },
    ipcMain: { handle: vi.fn(), removeHandler: vi.fn() },
    app: { getPath: vi.fn().mockReturnValue('/tmp/user-data-unused') },
    safeStorage: {
      isEncryptionAvailable: vi.fn().mockReturnValue(false),
      encryptString: vi.fn(),
      decryptString: vi.fn(),
    },
    shell: { openPath: vi.fn().mockResolvedValue('') },
  };
  return { ...mockObj, default: mockObj };
});

import { IpcBridge } from '../../src/main/IpcBridge';
import { api as preloadApi } from '../../src/preload/index';
import { IPC_CHANNELS } from '../../src/shared/types/ipc';

// Contract between the three places that must agree about a channel: the declaration (IPC_CHANNELS, which
// includes the AWS scan channels), the renderer API in src/preload, and the main process. Every channel is
// either an invoke channel (preload calls ipcRenderer.invoke, IpcBridge registers a handler) or a push
// channel (preload subscribes with ipcRenderer.on and returns an unsubscribe, main sends it). A channel that
// is declared but wired to nothing, wired on one side only, or wired in the wrong direction fails here.
// The preload side is observed by calling every method of the real preload API against a recording
// ipcRenderer; the handler side is observed through the real IpcBridge.register().

function registeredHandlers(): Set<string> {
  const registered = new Set<string>();
  const ipcMain = { handle: (channel: string) => void registered.add(channel), removeHandler: vi.fn() };
  const bridge = new IpcBridge({
    ipcMain: ipcMain as any,
    // Never read the developer's real sync config when register() looks up auto-sync.
    syncConfigStore: { getConfig: vi.fn().mockResolvedValue({}) } as any,
    profileSyncService: {
      syncAgentBlockToLocalSshConfig: vi.fn().mockResolvedValue(undefined),
      autoSyncLocalSshConfig: vi.fn(),
    } as any,
  });
  bridge.register();
  return registered;
}

/** An argument that survives property access and calls, for methods that destructure their input. */
function permissiveArg(): any {
  const target = function () {};
  const proxy: any = new Proxy(target, {
    get: (_t, prop) => (prop === Symbol.toPrimitive ? () => '' : proxy),
    apply: () => proxy,
  });
  return proxy;
}

type Probe = { invoked: string[]; subscribed: string[]; unsubscribeOk: boolean };

async function probe(fn: (...args: any[]) => unknown): Promise<Probe> {
  for (const makeArgs of [() => [], () => Array.from({ length: 8 }, permissiveArg)]) {
    rendererCalls.invoke.length = 0;
    rendererCalls.on.length = 0;
    rendererCalls.removed.length = 0;
    let result: unknown;
    try {
      result = fn(...makeArgs());
      await Promise.resolve(result).catch(() => undefined);
    } catch {
      // A method that rejects its dummy input still reveals the channel it would have used, if any.
    }
    await Promise.resolve();
    const subscribed = rendererCalls.on.map((c) => c.channel);
    let unsubscribeOk = true;
    if (subscribed.length > 0) {
      unsubscribeOk = typeof result === 'function';
      if (unsubscribeOk) (result as () => void)();
      // Unsubscribe must remove exactly the listener that was added, on the same channel.
      for (const added of rendererCalls.on) {
        unsubscribeOk &&= rendererCalls.removed.some(
          (r) => r.channel === added.channel && r.listener === added.listener
        );
      }
    }
    const invoked = [...rendererCalls.invoke];
    if (invoked.length > 0 || subscribed.length > 0) return { invoked, subscribed, unsubscribeOk };
  }
  return { invoked: [], subscribed: [], unsubscribeOk: true };
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry) && !/\.test\.tsx?$|\.d\.ts$/.test(entry) ? [path] : [];
  });
}

// Channels deliberately used in both directions under one name: the renderer can query the current value
// (invoke) and is also pushed every change (send). Electron routes the two separately, so this is sound.
// Each one must still have a handler and be sent from main. Adding a name here needs a reason.
const DUAL_USE_CHANNELS = new Set<string>([
  IPC_CHANNELS.PROFILE_SYNC_STATUS, // query: profileSyncStatus(); push: onProfileSyncStatus() after each sync
]);

const declared = new Set<string>(Object.values(IPC_CHANNELS));
const handlers = registeredHandlers();

const invokeChannels = new Set<string>();
const pushChannels = new Set<string>();
const badUnsubscribe: string[] = [];
const bothDirections: string[] = [];

await (async () => {
  for (const [name, member] of Object.entries(preloadApi)) {
    if (typeof member !== 'function') continue;
    const result = await probe(member as (...args: any[]) => unknown);
    result.invoked.forEach((c) => invokeChannels.add(c));
    result.subscribed.forEach((c) => pushChannels.add(c));
    if (!result.unsubscribeOk) badUnsubscribe.push(name);
    if (result.invoked.length > 0 && result.subscribed.length > 0) bothDirections.push(name);
  }
})();

const mainSource = sourceFiles(join(__dirname, '../../src/main')).map((f) => readFileSync(f, 'utf8')).join('\n');
const keyOf = (channel: string): string =>
  Object.entries(IPC_CHANNELS).find(([, value]) => value === channel)?.[0] ?? channel;

describe('IPC channel contract (declaration, preload, main)', () => {
  it('observes a substantial preload surface (guards against the probe silently finding nothing)', () => {
    expect(invokeChannels.size).toBeGreaterThan(150);
    expect(pushChannels.size).toBeGreaterThan(20);
  });

  it('only uses channels that are declared in IPC_CHANNELS', () => {
    const stray = [...invokeChannels, ...pushChannels].filter((c) => !declared.has(c));
    expect(stray).toEqual([]);
  });

  it('declares no channel that the preload API does not expose (an unused channel)', () => {
    const unused = [...declared].filter((c) => !invokeChannels.has(c) && !pushChannels.has(c));
    expect(unused.map(keyOf)).toEqual([]);
  });

  it('no preload method both invokes and subscribes', () => {
    expect(bothDirections).toEqual([]);
  });

  it('no channel is both an invoke channel and a push channel, except the listed dual-use ones', () => {
    const both = [...invokeChannels].filter((c) => pushChannels.has(c));
    expect(both.filter((c) => !DUAL_USE_CHANNELS.has(c)).map(keyOf)).toEqual([]);
    // The exception list must not go stale: every entry really is used in both directions.
    expect([...DUAL_USE_CHANNELS].filter((c) => !both.includes(c)).map(keyOf)).toEqual([]);
  });

  describe('invoke channels', () => {
    it('every invoke channel exposed by preload has a registered handler', () => {
      expect([...invokeChannels].filter((c) => !handlers.has(c)).map(keyOf)).toEqual([]);
    });

    it('every registered handler is reachable from the preload API', () => {
      expect([...handlers].filter((c) => !invokeChannels.has(c)).map(keyOf)).toEqual([]);
    });
  });

  describe('push channels', () => {
    it('no push channel has an invoke handler registered, except the listed dual-use ones', () => {
      expect([...pushChannels].filter((c) => handlers.has(c) && !DUAL_USE_CHANNELS.has(c)).map(keyOf)).toEqual([]);
    });

    it('every subscription returns an unsubscribe that removes the same listener', () => {
      expect(badUnsubscribe).toEqual([]);
    });

    it('every push channel is sent from the main process', () => {
      const unsent = [...pushChannels].filter((c) => {
        const key = keyOf(c);
        return !new RegExp(`(IPC_CHANNELS|AWS_SCAN_CHANNELS)\\.${key}\\b`).test(mainSource);
      });
      expect(unsent.map(keyOf)).toEqual([]);
    });
  });
});
