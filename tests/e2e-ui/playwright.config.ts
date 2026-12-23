import { defineConfig } from '@playwright/test';

// End-to-end tests that drive the built app (dist-electron + dist) through Playwright's Electron support.
// Run `npm run build` first; `npm run test:e2e` then runs this config. Linux CI wraps it in xvfb-run.
export default defineConfig({
  testDir: '.',
  testMatch: '**/*.e2e.ts',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: '../../playwright-report' }]] : 'list',
  outputDir: '../../test-results',
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
