import { describe, it, expect, afterEach, vi } from 'vitest';

// These tests drive the agent flow with a fake ssh-add first on PATH; which binary the app picks is tested in
// opensshBin.test.ts. Without this, macOS would run Apple's /usr/bin/ssh-add and never see the fake.
vi.mock('../../src/main/ssh/opensshBin', () => ({
  opensshBin: (name: string) => (process.platform === 'win32' ? `${name}.exe` : name),
}));
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  explainMacFido2Failure,
  isMacFido2Unsupported,
  MAC_FIDO2_UNSUPPORTED_MESSAGE,
  macSshAddEnv,
} from '../../src/main/smartcard/macFido2';
import { loadFido2ResidentKeysIntoPrivateAgent } from '../../src/main/smartcard/SmartcardAgentLoader';

describe('FIDO2 with macOS OpenSSH', () => {
  it('makes -K mean resident keys on macOS only', () => {
    expect(macSshAddEnv(['-K'], 'darwin')).toEqual({ APPLE_SSH_ADD_BEHAVIOR: 'openssh' });
    expect(macSshAddEnv(['-s', '/usr/lib/ssh-keychain.dylib'], 'darwin')).toEqual({});
    expect(macSshAddEnv(['-K'], 'linux')).toEqual({});
    expect(macSshAddEnv(['-K'], 'win32')).toEqual({});
  });

  it("recognises Apple's missing FIDO2 support on macOS only", () => {
    const noProvider = 'ssh-add -K exited with code 1: Cannot download keys without provider';
    expect(isMacFido2Unsupported(noProvider, 'darwin')).toBe(true);
    expect(isMacFido2Unsupported('internal security key support not enabled', 'darwin')).toBe(true);
    expect(isMacFido2Unsupported('incorrect passphrase supplied', 'darwin')).toBe(false);
    expect(isMacFido2Unsupported(noProvider, 'linux')).toBe(false);
    expect(isMacFido2Unsupported(noProvider, 'win32')).toBe(false);
  });

  it('replaces only that error, and only on macOS', () => {
    const err = new Error('Cannot download keys without provider');
    expect((explainMacFido2Failure(err, 'darwin') as Error).message).toBe(MAC_FIDO2_UNSUPPORTED_MESSAGE);
    expect(explainMacFido2Failure(err, 'linux')).toBe(err);
    const other = new Error('agent refused operation');
    expect(explainMacFido2Failure(other, 'darwin')).toBe(other);
  });
});

/** Against a real ssh-agent, with a fake ssh-add first on PATH that answers like Apple's. */
describe.runIf(process.platform === 'darwin')('loadFido2ResidentKeysIntoPrivateAgent on macOS', () => {
  const originalPath = process.env.PATH;
  let fakeBinDir: string | undefined;

  afterEach(async () => {
    process.env.PATH = originalPath;
    if (fakeBinDir) await fs.rm(fakeBinDir, { recursive: true, force: true });
    fakeBinDir = undefined;
  });

  it('runs ssh-add -K with APPLE_SSH_ADD_BEHAVIOR=openssh and explains a missing provider at once', async () => {
    fakeBinDir = await fs.mkdtemp(path.join(os.tmpdir(), 'fake-ssh-add-'));
    const calls = path.join(fakeBinDir, 'calls');
    await fs.writeFile(
      path.join(fakeBinDir, 'ssh-add'),
      '#!/bin/sh\n' +
        `if [ "$1" = "-K" ]; then echo "$APPLE_SSH_ADD_BEHAVIOR" >> "${calls}"; ` +
        'echo "Cannot download keys without provider" 1>&2; exit 1; fi\n' +
        'if [ "$1" = "-l" ]; then echo "The agent has no identities."; exit 1; fi\n' +
        'exit 0\n',
      { mode: 0o755 }
    );
    process.env.PATH = `${fakeBinDir}${path.delimiter}${originalPath}`;

    await expect(loadFido2ResidentKeysIntoPrivateAgent(() => '', { retries: 3 })).rejects.toThrow(
      MAC_FIDO2_UNSUPPORTED_MESSAGE
    );
    // One attempt: retrying can't help.
    expect((await fs.readFile(calls, 'utf8')).trim().split('\n')).toEqual(['openssh']);
  });
});
