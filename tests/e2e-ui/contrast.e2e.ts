import { writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { expect, seedSandbox, test } from './helpers/launchApp';
import { formatContrastFailures, runContrastAudit } from './helpers/contrastAudit';

const THEMES = ['dark', 'light', 'breeze'] as const;

for (const theme of THEMES) {
  test(`contrast (WCAG AA): ${theme} theme passes on core views`, async ({ sandbox, launch }) => {
    writeFileSync(path.join(sandbox.home, 'readme.txt'), 'sample content\n', 'utf-8');
    seedSandbox(sandbox, { settings: { theme } });
    const { page } = await launch();
    await expect(page.locator('html')).toHaveClass(theme);

    const landing = await runContrastAudit(page);
    expect(landing.checked).toBeGreaterThan(0);
    expect(landing.failing, formatContrastFailures(`${theme} landing`, landing)).toEqual([]);

    // Audit inside open dialogs so the dimmed page behind the scrim is not flagged as a false positive.
    // Covers General and Git & GitHub tabs (other tabs are tracked separately).
    await page.locator('button[title^="Settings"]').click();
    const settingsDialog = page.getByRole('dialog', { name: 'Settings' });
    await expect(settingsDialog).toBeVisible();
    const settings = await runContrastAudit(page, { scopeSelector: '[role="dialog"]' });
    expect(settings.checked).toBeGreaterThan(0);
    expect(settings.failing, formatContrastFailures(`${theme} settings (General)`, settings)).toEqual([]);

    await settingsDialog.getByRole('tab', { name: 'Git & GitHub' }).click();
    await expect(settingsDialog.getByText(/No public SSH keys found/)).toBeVisible();
    const gitSettings = await runContrastAudit(page, { scopeSelector: '[role="dialog"]' });
    expect(gitSettings.checked).toBeGreaterThan(0);
    expect(gitSettings.failing, formatContrastFailures(`${theme} settings (Git & GitHub)`, gitSettings)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(settingsDialog).toHaveCount(0);

    await page.getByTestId('landing-connections-btn').click();
    const connectionsDialog = page.getByRole('dialog', { name: 'Connection Manager' });
    await expect(connectionsDialog).toBeVisible();
    const connections = await runContrastAudit(page, { scopeSelector: '[role="dialog"]' });
    expect(connections.checked).toBeGreaterThan(0);
    expect(connections.failing, formatContrastFailures(`${theme} connections`, connections)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(connectionsDialog).toHaveCount(0);

    await page.getByTestId('landing-file-manager-btn').click();
    const left = page.getByTestId('file-pane-left');
    await expect(left.getByRole('row', { name: /readme\.txt/ })).toBeVisible();
    const fileManager = await runContrastAudit(page);
    expect(fileManager.checked).toBeGreaterThan(0);
    expect(fileManager.failing, formatContrastFailures(`${theme} fileManager`, fileManager)).toEqual([]);
  });
}
