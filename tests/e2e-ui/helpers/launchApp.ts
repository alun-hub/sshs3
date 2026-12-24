import { test as base, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const electronBinary: string = createRequire(import.meta.url)('electron');
export const E2E_WINDOW_SIZE = { width: 1200, height: 800 };

/** Env vars stripped so host agents, askpass prompts, cloud credentials and cluster configs never leak into tests. */
const STRIPPED_ENV_KEYS = new Set(['SSH_AUTH_SOCK', 'SSH_AGENT_PID', 'SSH_ASKPASS', 'SSH_ASKPASS_REQUIRE', 'KUBECONFIG']);
const STRIPPED_ENV_PREFIXES = ['AWS_'];

/** Throw-away folders for one test: the app's userData, XDG dirs, and a HOME the local file panes start in. */
export interface Sandbox {
  root: string;
  home: string;
  userData: string;
  config: string;
  data: string;
  cache: string;
}

export interface SandboxSeed {
  /** Partial settings.json; SettingsStore merges with DEFAULT_SETTINGS on load. */
  settings?: Record<string, unknown>;
  /** Initial profiles.json ({ ssh: [...], s3: [...], folders?: [...] }). */
  profiles?: Record<string, unknown>;
}

export interface RunningApp {
  app: ElectronApplication;
  page: Page;
  /** URLs the app asked the OS to open. `shell.openExternal` is replaced, so nothing really opens. */
  openedUrls: () => Promise<string[]>;
  /** Renderer pageerrors, console.error messages, and CSP violations collected so far. */
  rendererErrors: () => Promise<string[]>;
  /** Everything the app process wrote to stdout/stderr so far; attached to the report when a test fails. */
  output: () => string;
  close: () => Promise<void>;
}

export function createSandbox(): Sandbox {
  const root = mkdtempSync(path.join(tmpdir(), 'sshs3-e2e-'));
  const home = path.join(root, 'home');
  const userData = path.join(root, 'userData');
  const config = path.join(root, 'config');
  const data = path.join(root, 'data');
  const cache = path.join(root, 'cache');
  for (const dir of [home, userData, config, data, cache]) {
    mkdirSync(dir);
  }
  return { root, home, userData, config, data, cache };
}

/** Writes initial settings/profiles into the sandbox userData directory before launching the app. */
export function seedSandbox(sandbox: Sandbox, seed: SandboxSeed): void {
  if (seed.settings) {
    writeFileSync(path.join(sandbox.userData, 'settings.json'), JSON.stringify(seed.settings, null, 2), 'utf-8');
  }
  if (seed.profiles) {
    writeFileSync(path.join(sandbox.userData, 'profiles.json'), JSON.stringify(seed.profiles, null, 2), 'utf-8');
  }
}

/** Builds an isolated child environment that never leaks host SSH agent, AWS or Kubernetes state. */
export function buildIsolatedEnv(baseEnv: NodeJS.ProcessEnv, sandbox: Sandbox): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(baseEnv)) {
    if (value === undefined) continue;
    if (STRIPPED_ENV_KEYS.has(key)) continue;
    if (STRIPPED_ENV_PREFIXES.some((prefix) => key.startsWith(prefix))) continue;
    env[key] = value;
  }
  env.HOME = sandbox.home;
  env.USERPROFILE = sandbox.home;
  env.XDG_CONFIG_HOME = sandbox.config;
  env.XDG_DATA_HOME = sandbox.data;
  env.XDG_CACHE_HOME = sandbox.cache;
  env.SSHS3_KEYRING_BACKEND = 'basic';
  env.SSHS3_DISABLE_UPDATES = '1';
  return env;
}

function isIgnorableNoise(message: string): boolean {
  return message.includes('GPU process exited') || message.includes('libva error') || message.includes('mesa');
}

/**
 * Starts the built app against a sandbox. Never touches the real profile or keyring: userData, HOME
 * and XDG dirs are redirected, host SSH/AWS/K8s env vars are stripped, the keyring backend is
 * 'basic' (only honoured by unpackaged builds) and update checks are off.
 */
export async function launchApp(
  sandbox: Sandbox,
  options: { extraEnv?: Record<string, string> } = {}
): Promise<RunningApp> {
  const app = await electron.launch({
    executablePath: electronBinary,
    args: ['--no-sandbox', `--user-data-dir=${sandbox.userData}`, REPO_ROOT],
    env: { ...buildIsolatedEnv(process.env, sandbox), ...options.extraEnv },
  });
  let output = '';
  app.process().stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
  app.process().stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));
  await app.evaluate(({ shell }) => {
    const opened: string[] = [];
    (globalThis as { __e2eOpened?: string[] }).__e2eOpened = opened;
    shell.openExternal = async (url: string) => {
      opened.push(url);
    };
  });
  const page = await app.firstWindow();
  const capturedErrors = new Set<string>();
  const recordPageError = (err: Error): void => {
    capturedErrors.add(`pageerror: ${err.stack ?? err.message}`);
  };
  const recordConsoleError = (type: string, text: string): void => {
    if (type === 'error' && !isIgnorableNoise(text)) {
      capturedErrors.add(`console.error: ${text}`);
    }
  };
  page.on('pageerror', recordPageError);
  page.on('console', (msg) => {
    recordConsoleError(msg.type(), msg.text());
  });
  // Read errors emitted before the listeners were attached (e.g. during initial HTML/script load).
  const [bufferedPageErrors, bufferedConsoleMessages] = await Promise.all([
    page.pageErrors({ filter: 'all' }),
    page.consoleMessages({ filter: 'all' }),
  ]);
  for (const err of bufferedPageErrors) {
    recordPageError(err);
  }
  for (const msg of bufferedConsoleMessages) {
    recordConsoleError(msg.type(), msg.text());
  }
  await page.addInitScript(() => {
    const violations: string[] = [];
    (window as unknown as { __e2eCspViolations?: string[] }).__e2eCspViolations = violations;
    window.addEventListener('securitypolicyviolation', (ev) => {
      violations.push(`csp: ${ev.violatedDirective} blocked ${ev.blockedURI || '(inline)'}`);
    });
  });
  // Install the CSP listener on the already-loaded document as well.
  await page.evaluate(() => {
    const w = window as unknown as { __e2eCspViolations?: string[] };
    if (!w.__e2eCspViolations) {
      const violations: string[] = [];
      w.__e2eCspViolations = violations;
      window.addEventListener('securitypolicyviolation', (ev) => {
        violations.push(`csp: ${ev.violatedDirective} blocked ${ev.blockedURI || '(inline)'}`);
      });
    }
  });
  await app.evaluate(
    ({ BrowserWindow }, size) => {
      const win = BrowserWindow.getAllWindows()[0];
      if (win && !win.isDestroyed()) {
        win.setSize(size.width, size.height);
      }
    },
    E2E_WINDOW_SIZE
  );
  await page.getByTestId('landing-view').waitFor();
  // Without an OS keyring the app shows a warning toast that covers the toolbar; dismiss it if it appears.
  const banner = page.getByTestId('credential-encryption-warning-banner');
  await banner
    .getByRole('button', { name: 'Dismiss' })
    .click({ timeout: 3000 })
    .catch(() => undefined);

  const cachedCspViolations = new Set<string>();
  const readCspViolations = async (): Promise<void> => {
    const csp = await page
      .evaluate(() => (window as unknown as { __e2eCspViolations?: string[] }).__e2eCspViolations ?? [])
      .catch(() => []);
    for (const v of csp) {
      cachedCspViolations.add(v);
    }
  };

  const rendererErrors = async (): Promise<string[]> => {
    await readCspViolations();
    return [...capturedErrors, ...cachedCspViolations];
  };

  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    await readCspViolations();
    await app.close();
  };

  return {
    app,
    page,
    openedUrls: () => app.evaluate(() => (globalThis as { __e2eOpened?: string[] }).__e2eOpened ?? []),
    rendererErrors,
    output: () => output,
    close,
  };
}

interface Fixtures {
  sandbox: Sandbox;
  /** Launches the app; every app started this way is closed and the sandbox removed after the test. */
  launch: (sandbox?: Sandbox, options?: { extraEnv?: Record<string, string> }) => Promise<RunningApp>;
}

export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern -- Playwright fixtures take a destructured first argument
  sandbox: async ({}, use) => {
    const sandbox = createSandbox();
    await use(sandbox);
    rmSync(sandbox.root, { recursive: true, force: true });
  },
  launch: async ({ sandbox }, use, testInfo) => {
    const started: RunningApp[] = [];
    await use(async (box = sandbox, options) => {
      const running = await launchApp(box, options);
      started.push(running);
      return running;
    });
    const unexpectedErrors: string[] = [];
    for (const [index, running] of started.entries()) {
      const errors = await running.rendererErrors().catch(() => []);
      for (const err of errors) {
        unexpectedErrors.push(`[app-${index}] ${err}`);
      }
      if (testInfo.status !== testInfo.expectedStatus || errors.length > 0) {
        const screenText = await running.page.locator('body').innerText({ timeout: 2000 }).catch(() => '(page not readable)');
        const rows = await running.page.locator('.xterm-rows').allInnerTexts().catch(() => []);
        await testInfo.attach(`app-${index}-output.txt`, { body: running.output() || '(no output)', contentType: 'text/plain' });
        await testInfo.attach(`app-${index}-page-text.txt`, { body: `${screenText}\n--- xterm rows ---\n${rows.join('\n')}`, contentType: 'text/plain' });
      }
      await running.close().catch(() => undefined);
    }
    if (testInfo.status === testInfo.expectedStatus && unexpectedErrors.length > 0) {
      expect(unexpectedErrors, 'Unexpected renderer errors or CSP violations').toEqual([]);
    }
  },
});

export { expect };
