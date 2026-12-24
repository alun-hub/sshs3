import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import * as path from 'node:path';
import { test as base, expect, type Sandbox } from './launchApp';

export interface LabSshEndpoint {
  host: string;
  port: number;
  username: string;
  password: string;
  privateKeyPath: string;
  publicKeyPath: string;
  seedDir: string;
  /** Regenerates the container's Ed25519 host key and reloads sshd for host-key-change tests. */
  rotateHostKey: () => void;
}

export interface LabS3Endpoint {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  forcePathStyle: boolean;
}

export interface LabEndpoints {
  stateDir: string;
  ssh: LabSshEndpoint;
  s3: LabS3Endpoint;
}

const LAB_SCRIPT = path.resolve(import.meta.dirname, '../../lab/lab.mjs');
const DEFAULT_ENDPOINTS_FILE = path.join(os.tmpdir(), 'sshs3-lab', 'endpoints.json');

interface RawEndpoints {
  stateDir: string;
  ssh: Omit<LabSshEndpoint, 'rotateHostKey'>;
  s3: LabS3Endpoint;
}

function loadLabEndpoints(): LabEndpoints {
  const endpointsPath = process.env.SSHS3_LAB_ENDPOINTS || DEFAULT_ENDPOINTS_FILE;
  if (!existsSync(endpointsPath)) {
    throw new Error(`Lab endpoints file not found at ${endpointsPath}. Start the lab with "npm run lab:up" or "npm run test:lab".`);
  }
  const raw = JSON.parse(readFileSync(endpointsPath, 'utf-8')) as RawEndpoints;
  return {
    stateDir: raw.stateDir,
    ssh: {
      ...raw.ssh,
      rotateHostKey: () => {
        const res = spawnSync(process.execPath, [LAB_SCRIPT, 'rotate-host-key'], {
          env: { ...process.env, SSHS3_LAB_DIR: raw.stateDir },
          encoding: 'utf-8',
        });
        if (res.status !== 0) {
          throw new Error(`rotate-host-key failed: ${res.stderr || res.stdout}`);
        }
      },
    },
    s3: raw.s3,
  };
}

/**
 * Creates a sandboxed `ssh` wrapper in `sandbox.root/bin` so OpenSSH uses the sandbox's `known_hosts`
 * and ignores the host user's real `~/.ssh/known_hosts` and `~/.ssh/config` (OpenSSH ignores `$HOME`
 * and reads `pw_dir` from `/etc/passwd` otherwise).
 */
export function installIsolatedSshEnv(sandbox: Sandbox): Record<string, string> {
  const sshDir = path.join(sandbox.home, '.ssh');
  const binDir = path.join(sandbox.root, 'bin');
  const knownHosts = path.join(sshDir, 'known_hosts');
  const sshWrapper = path.join(binDir, 'ssh');
  mkdirSync(sshDir, { recursive: true, mode: 0o700 });
  mkdirSync(binDir, { recursive: true, mode: 0o700 });
  // Locate the real ssh binary outside binDir.
  const which = spawnSync('which', ['ssh'], { encoding: 'utf-8' });
  const realSsh = which.stdout.trim() || '/usr/bin/ssh';
  writeFileSync(
    sshWrapper,
    `#!/bin/sh
for arg in "$@"; do
  if [ "$arg" = "-V" ]; then exec "${realSsh}" "$@"; fi
done
exec "${realSsh}" -F /dev/null -o "UserKnownHostsFile=${knownHosts}" -o "GlobalKnownHostsFile=/dev/null" "$@"
`,
    { encoding: 'utf-8', mode: 0o755 }
  );
  chmodSync(sshWrapper, 0o755);
  return { PATH: `${binDir}${path.delimiter}${process.env.PATH ?? ''}` };
}

/**
 * Opt-in fixture for real endpoint tests against `tests/lab/docker-compose.yml`.
 * Skips cleanly when `SSHS3_LAB !== '1'` so regular `npm run test:e2e` stays fast and dependency-free.
 */
export const test = base.extend<{ lab: LabEndpoints }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright fixtures take a destructured first argument
  lab: async ({}, use, testInfo) => {
    if (process.env.SSHS3_LAB !== '1') {
      testInfo.skip(true, 'Set SSHS3_LAB=1 (or run npm run test:lab) to run endpoint lab tests');
    }
    await use(loadLabEndpoints());
  },
});

export { expect };
