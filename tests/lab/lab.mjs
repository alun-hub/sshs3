#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { CreateBucketCommand, HeadBucketCommand, S3Client } from '@aws-sdk/client-s3';

const LAB_ROOT = path.resolve(import.meta.dirname);
const COMPOSE_FILE = path.join(LAB_ROOT, 'docker-compose.yml');
const DEFAULT_LAB_DIR = path.join(os.tmpdir(), 'sshs3-lab');
const LAB_DIR = path.resolve(process.env.SSHS3_LAB_DIR || DEFAULT_LAB_DIR);
const ENDPOINTS_FILE = path.join(LAB_DIR, 'endpoints.json');
const MARKER_FILE = path.join(LAB_DIR, '.sshs3-lab');
const MOUNT_DIR = path.join(LAB_DIR, 'mount');
const KEY_FILE = path.join(LAB_DIR, 'id_ed25519');
const PUB_FILE = `${KEY_FILE}.pub`;
const MOUNT_FILES = ['id_ed25519.pub', 'ssh_password', 's3.json'];
const SSH_PORT = Number(process.env.SSHS3_LAB_SSH_PORT || '2222');
const S3_PORT = Number(process.env.SSHS3_LAB_S3_PORT || '8333');
const S3_BUCKET = process.env.SSHS3_LAB_BUCKET || 'sshs3-lab';
const S3_REGION = 'us-east-1';

function detectComposeCommand() {
  const docker = spawnSync('docker', ['info'], { stdio: 'ignore' });
  if (docker.status === 0) {
    return { bin: 'docker', prefix: ['compose'] };
  }
  const podmanCompose = spawnSync('podman-compose', ['version'], { stdio: 'ignore' });
  if (podmanCompose.status === 0) {
    return { bin: 'podman-compose', prefix: [] };
  }
  const podmanComposePlugin = spawnSync('podman', ['compose', 'version'], { stdio: 'ignore' });
  if (podmanComposePlugin.status === 0) {
    return { bin: 'podman', prefix: ['compose'] };
  }
  throw new Error('No working container compose runtime found (tried docker compose, podman-compose, podman compose)');
}

function runCompose(compose, args, extraEnv = {}, capture = false) {
  const result = spawnSync(compose.bin, [...compose.prefix, '-f', COMPOSE_FILE, ...args], {
    cwd: LAB_ROOT,
    env: {
      ...process.env,
      SSHS3_LAB_DIR: LAB_DIR,
      SSHS3_LAB_SSH_PORT: String(SSH_PORT),
      SSHS3_LAB_S3_PORT: String(S3_PORT),
      ...extraEnv,
    },
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    const detail = capture ? `\n${result.stderr || result.stdout}` : '';
    throw new Error(`${compose.bin} ${[...compose.prefix, ...args].join(' ')} failed with exit ${result.status}${detail}`);
  }
  return result;
}

function writeSecretFile(filePath, content, mode = 0o600) {
  writeFileSync(filePath, content, { encoding: 'utf8', mode });
  chmodSync(filePath, mode);
}

function assertSafeLabDir() {
  if (!existsSync(LAB_DIR)) {
    mkdirSync(LAB_DIR, { recursive: true, mode: 0o700 });
    writeSecretFile(MARKER_FILE, 'sshs3-lab\n', 0o600);
    return;
  }
  if (existsSync(MARKER_FILE)) return;
  if (readdirSync(LAB_DIR).length === 0) {
    writeSecretFile(MARKER_FILE, 'sshs3-lab\n', 0o600);
    return;
  }
  throw new Error(
    `Refusing to use non-empty directory without ${path.basename(MARKER_FILE)} marker: ${LAB_DIR}`
  );
}

function loadReusableEndpoints() {
  const required = [
    MARKER_FILE,
    ENDPOINTS_FILE,
    KEY_FILE,
    PUB_FILE,
    ...MOUNT_FILES.map((name) => path.join(MOUNT_DIR, name)),
  ];
  if (!required.every((file) => existsSync(file))) return null;
  try {
    const existing = JSON.parse(readFileSync(ENDPOINTS_FILE, 'utf8'));
    if (
      existing?.ssh?.port === SSH_PORT &&
      existing?.s3?.endpoint === `http://127.0.0.1:${S3_PORT}` &&
      existing?.s3?.bucket === S3_BUCKET
    ) {
      return existing;
    }
  } catch {
    return null;
  }
  return null;
}

function generateState() {
  assertSafeLabDir();
  const reusable = loadReusableEndpoints();
  if (reusable) {
    return { endpoints: reusable, regenerated: false };
  }

  // Only non-private container bootstrap files go into mount/ (private key and endpoints.json stay outside).
  mkdirSync(MOUNT_DIR, { recursive: true, mode: 0o755 });
  chmodSync(MOUNT_DIR, 0o755);

  if (!existsSync(KEY_FILE)) {
    const kg = spawnSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', KEY_FILE], { stdio: 'inherit' });
    if (kg.status !== 0) throw new Error('ssh-keygen failed');
    chmodSync(KEY_FILE, 0o600);
    chmodSync(PUB_FILE, 0o644);
  }

  const sshPassword = randomBytes(18).toString('base64url');
  const s3AccessKey = `lab${randomBytes(8).toString('hex')}`;
  const s3SecretKey = randomBytes(24).toString('base64url');

  // Mounted read-only into containers; readable by unprivileged UIDs (including rootless Podman userns).
  writeSecretFile(path.join(MOUNT_DIR, 'id_ed25519.pub'), readFileSync(PUB_FILE, 'utf8'), 0o644);
  writeSecretFile(path.join(MOUNT_DIR, 'ssh_password'), `${sshPassword}\n`, 0o644);
  writeSecretFile(
    path.join(MOUNT_DIR, 's3.json'),
    JSON.stringify(
      {
        identities: [
          {
            name: 'lab',
            credentials: [{ accessKey: s3AccessKey, secretKey: s3SecretKey }],
            actions: ['Admin', 'Read', 'List', 'Tagging', 'Write'],
          },
        ],
      },
      null,
      2
    ),
    0o644
  );

  const endpoints = {
    stateDir: LAB_DIR,
    ssh: {
      host: '127.0.0.1',
      port: SSH_PORT,
      username: 'labuser',
      password: sshPassword,
      privateKeyPath: KEY_FILE,
      publicKeyPath: PUB_FILE,
      seedDir: '/home/labuser/seed',
    },
    s3: {
      endpoint: `http://127.0.0.1:${S3_PORT}`,
      region: S3_REGION,
      accessKeyId: s3AccessKey,
      secretAccessKey: s3SecretKey,
      bucket: S3_BUCKET,
      forcePathStyle: true,
    },
  };
  writeSecretFile(ENDPOINTS_FILE, JSON.stringify(endpoints, null, 2), 0o600);
  return { endpoints, regenerated: true };
}

function cleanLabFiles() {
  if (!existsSync(LAB_DIR) || !existsSync(MARKER_FILE)) return;
  for (const name of MOUNT_FILES) {
    rmSync(path.join(MOUNT_DIR, name), { force: true });
  }
  if (existsSync(MOUNT_DIR) && readdirSync(MOUNT_DIR).length === 0) {
    rmdirSync(MOUNT_DIR);
  }
  for (const file of [KEY_FILE, PUB_FILE, ENDPOINTS_FILE, MARKER_FILE]) {
    rmSync(file, { force: true });
  }
  if (readdirSync(LAB_DIR).length === 0) {
    rmdirSync(LAB_DIR);
  }
}

async function waitForTcp(host, port, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await new Promise((resolve) => {
      let settled = false;
      const sock = net.createConnection({ host, port });
      const done = (value) => {
        if (settled) return;
        settled = true;
        sock.destroy();
        resolve(value);
      };
      sock.setTimeout(2000);
      sock.once('connect', () => done(true));
      sock.once('timeout', () => done(false));
      sock.once('error', () => done(false));
      sock.once('close', () => done(false));
    });
    if (ok) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for TCP ${host}:${port}`);
}

async function waitForSshBanner(host, port, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await new Promise((resolve) => {
      let settled = false;
      const sock = net.createConnection({ host, port });
      const done = (value) => {
        if (settled) return;
        settled = true;
        sock.destroy();
        resolve(value);
      };
      sock.setTimeout(2000);
      sock.once('data', (chunk) => done(chunk.toString('utf8').startsWith('SSH-')));
      sock.once('timeout', () => done(false));
      sock.once('error', () => done(false));
      // Docker's port proxy may accept and immediately close a socket before sshd is listening.
      sock.once('close', () => done(false));
    });
    if (ok) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for SSH banner at ${host}:${port}`);
}

async function waitForHttp(url, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      await fetch(url);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  throw new Error(`Timed out waiting for HTTP ${url}`);
}

async function ensureSeedBucket(s3) {
  const client = new S3Client({
    region: s3.region,
    endpoint: s3.endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: s3.accessKeyId,
      secretAccessKey: s3.secretAccessKey,
    },
  });
  try {
    await client.send(new HeadBucketCommand({ Bucket: s3.bucket }));
  } catch {
    await client.send(new CreateBucketCommand({ Bucket: s3.bucket }));
  } finally {
    client.destroy();
  }
}

async function up() {
  const compose = detectComposeCommand();
  const { endpoints, regenerated } = generateState();
  const upArgs = regenerated ? ['up', '-d', '--build', '--force-recreate'] : ['up', '-d', '--build'];
  console.log(`[lab] Starting stack with ${compose.bin} ${compose.prefix.join(' ')} (state: ${LAB_DIR}, ${regenerated ? 'new state' : 'reusing state'})...`);
  try {
    runCompose(compose, upArgs);
    await waitForTcp(endpoints.ssh.host, endpoints.ssh.port);
    await waitForSshBanner(endpoints.ssh.host, endpoints.ssh.port);
    await waitForHttp(endpoints.s3.endpoint);
    await ensureSeedBucket(endpoints.s3);
  } catch (err) {
    if (process.env.SSHS3_LAB_KEEP !== '1') {
      try {
        down();
      } catch {
        // Keep the original startup error.
      }
    }
    throw err;
  }
  console.log(`[lab] Ready. SSH: ${endpoints.ssh.host}:${endpoints.ssh.port}, S3: ${endpoints.s3.endpoint} (bucket: ${endpoints.s3.bucket})`);
  console.log(`[lab] Endpoints written to: ${ENDPOINTS_FILE}`);
}

function down() {
  const compose = detectComposeCommand();
  console.log(`[lab] Stopping stack and cleaning lab files in ${LAB_DIR}...`);
  runCompose(compose, ['down', '-v', '--remove-orphans']);
  cleanLabFiles();
  console.log('[lab] Stopped.');
}

function rotateHostKey() {
  const compose = detectComposeCommand();
  const res = runCompose(compose, ['exec', '-T', 'ssh-target', '/usr/local/bin/rotate-host-key.sh'], {}, true);
  console.log(`[lab] Rotated ssh-target host key: ${res.stdout.trim()}`);
}

function status() {
  if (!existsSync(ENDPOINTS_FILE)) {
    console.log('[lab] Not running (no endpoints.json).');
    return;
  }
  const endpoints = JSON.parse(readFileSync(ENDPOINTS_FILE, 'utf8'));
  console.log(JSON.stringify({ ssh: `${endpoints.ssh.host}:${endpoints.ssh.port}`, s3: endpoints.s3.endpoint, bucket: endpoints.s3.bucket }, null, 2));
}

async function runTests(extraArgs) {
  try {
    await up();
    const res = spawnSync('npx', ['playwright', 'test', '--config', 'tests/e2e-ui/playwright.config.ts', ...extraArgs], {
      stdio: 'inherit',
      env: {
        ...process.env,
        SSHS3_LAB: '1',
        SSHS3_LAB_ENDPOINTS: ENDPOINTS_FILE,
      },
    });
    if (res.status !== 0) {
      process.exitCode = res.status ?? 1;
    }
  } finally {
    if (process.env.SSHS3_LAB_KEEP !== '1') {
      down();
    } else {
      console.log(`[lab] Keeping stack running (SSHS3_LAB_KEEP=1). Endpoints: ${ENDPOINTS_FILE}`);
    }
  }
}

const [cmd = 'status', ...rest] = process.argv.slice(2);
let commandFinished = false;
// Never allow a silently unresolved promise (e.g. a dropped socket) to exit 0 without running the command.
process.on('beforeExit', () => {
  if (!commandFinished) {
    console.error(`[lab] FAILED: event loop drained before "${cmd}" finished`);
    process.exit(1);
  }
});
Promise.resolve()
  .then(async () => {
    if (cmd === 'up') await up();
    else if (cmd === 'down') down();
    else if (cmd === 'rotate-host-key') rotateHostKey();
    else if (cmd === 'status') status();
    else if (cmd === 'test') await runTests(rest);
    else throw new Error(`Unknown command "${cmd}". Expected: up | down | rotate-host-key | status | test`);
    commandFinished = true;
  })
  .catch((err) => {
    commandFinished = true;
    console.error(`[lab] FAILED: ${err.message}`);
    process.exit(1);
  });
