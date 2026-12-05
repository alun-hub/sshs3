import { test as base, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const electronBinary: string = createRequire(import.meta.url)('electron');

/** Throw-away folders for one test: the app's userData, and a HOME the local file panes start in. */
export interface Sandbox {
  root: string;
  home: string;
  userData: string;
}

export interface RunningApp {
  app: ElectronApplication;
  page: Page;
  /** URLs the app asked the OS to open. `shell.openExternal` is replaced, so nothing really opens. */
  openedUrls: () => Promise<string[]>;
  /** Everything the app process wrote to stdout/stderr so far; attached to the report when a test fails. */
  output: () => string;
  close: () => Promise<void>;
}

export function createSandbox(): Sandbox {
  const root = mkdtempSync(path.join(tmpdir(), 'sshs3-e2e-'));
  const home = path.join(root, 'home');
  const userData = path.join(root, 'userData');
  mkdirSync(home);
  mkdirSync(userData);
  return { root, home, userData };
}

/**
 * Starts the built app against a sandbox. Never touches the real profile or keyring: userData and HOME are
 * redirected, the keyring backend is 'basic' (only honoured by unpackaged builds) and update checks are off.
 */
export async function launchApp(sandbox: Sandbox): Promise<RunningApp> {
  const app = await electron.launch({
    executablePath: electronBinary,
    args: ['--no-sandbox', `--user-data-dir=${sandbox.userData}`, REPO_ROOT],
    env: {
      ...process.env,
      HOME: sandbox.home,
      USERPROFILE: sandbox.home,
      SSHS3_KEYRING_BACKEND: 'basic',
      SSHS3_DISABLE_UPDATES: '1',
      // The local terminal runs $SHELL; a runner's own value can point at nothing, which ends the session with 127.
      ...(process.platform === 'win32' ? {} : { SHELL: '/bin/bash' }),
    },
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
  await page.getByTestId('landing-view').waitFor();
  // Without an OS keyring the app shows a warning toast that covers the toolbar; dismiss it if it appears.
  const banner = page.getByTestId('credential-encryption-warning-banner');
  await banner
    .getByRole('button', { name: 'Dismiss' })
    .click({ timeout: 3000 })
    .catch(() => undefined);
  return {
    app,
    page,
    openedUrls: () => app.evaluate(() => (globalThis as { __e2eOpened?: string[] }).__e2eOpened ?? []),
    output: () => output,
    close: () => app.close(),
  };
}

interface Fixtures {
  sandbox: Sandbox;
  /** Launches the app; every app started this way is closed and the sandbox removed after the test. */
  launch: (sandbox?: Sandbox) => Promise<RunningApp>;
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
    await use(async (box = sandbox) => {
      const running = await launchApp(box);
      started.push(running);
      return running;
    });
    for (const [index, running] of started.entries()) {
      if (testInfo.status !== testInfo.expectedStatus) {
        const screenText = await running.page.locator('body').innerText({ timeout: 2000 }).catch(() => '(page not readable)');
        const rows = await running.page.locator('.xterm-rows').allInnerTexts().catch(() => []);
        await testInfo.attach(`app-${index}-output.txt`, { body: running.output() || '(no output)', contentType: 'text/plain' });
        await testInfo.attach(`app-${index}-page-text.txt`, { body: `${screenText}\n--- xterm rows ---\n${rows.join('\n')}`, contentType: 'text/plain' });
      }
      await running.close().catch(() => undefined);
    }
  },
});

export { expect } from '@playwright/test';
