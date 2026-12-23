import { writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { expect, test } from './helpers/launchApp';

test('keyboard: Escape closes modals and restores focus to the trigger', async ({ launch }) => {
  const { page } = await launch();

  // List view of Connection Manager closes on Escape and restores focus to the trigger.
  const connectionsBtn = page.getByTestId('landing-connections-btn');
  await connectionsBtn.focus();
  await page.keyboard.press('Enter');
  const connDialog = page.getByRole('dialog', { name: 'Connection Manager' });
  await expect(connDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(connDialog).toHaveCount(0);
  await expect(connectionsBtn).toBeFocused();

  // Edit form intentionally ignores Escape so an accidental press cannot discard a draft.
  const newProfileBtn = page.getByTestId('landing-new-profile-btn');
  await newProfileBtn.focus();
  await page.keyboard.press('Enter');
  await expect(connDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(connDialog).toBeVisible();
  await connDialog.getByRole('button', { name: 'Close' }).click();
  await expect(connDialog).toHaveCount(0);

  const settingsBtn = page.locator('button[title^="Settings"]');
  await settingsBtn.focus();
  await page.keyboard.press('Enter');
  const settingsDialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(settingsDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(settingsDialog).toHaveCount(0);
  await expect(settingsBtn).toBeFocused();
});

test('keyboard: file manager filter keeps focus and Ctrl+Shift+Arrows switches panes', async ({ sandbox, launch }) => {
  writeFileSync(path.join(sandbox.home, 'alpha.txt'), 'a');
  writeFileSync(path.join(sandbox.home, 'beta.txt'), 'b');
  const { page } = await launch();

  await page.getByTestId('landing-file-manager-btn').click();
  const left = page.getByTestId('file-pane-left');
  const right = page.getByTestId('file-pane-right');
  const leftList = left.locator('[data-file-list="true"]');
  const rightList = right.locator('[data-file-list="true"]');

  await expect(left.getByRole('row', { name: /alpha\.txt/ })).toBeVisible();
  await expect(leftList).toBeFocused();

  // Ctrl+F opens the filter bar and typing must not lose focus to the file list.
  await page.keyboard.press('Control+f');
  const filterInput = left.getByPlaceholder('Filter files in current folder... (Esc to close)');
  await expect(filterInput).toBeFocused();
  await page.keyboard.type('alpha');
  await expect(left.getByRole('row', { name: /alpha\.txt/ })).toBeVisible();
  await expect(left.getByRole('row', { name: /beta\.txt/ })).toHaveCount(0);
  await expect(filterInput).toBeFocused();

  // Escape clears the filter first, then closes the filter bar.
  await page.keyboard.press('Escape');
  await expect(filterInput).toHaveValue('');
  await expect(left.getByRole('row', { name: /beta\.txt/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(filterInput).toHaveCount(0);

  // Ctrl+Shift+Arrow switches focus between left and right panes.
  await leftList.focus();
  await page.keyboard.press('Control+Shift+ArrowRight');
  await expect(rightList).toBeFocused();
  await page.keyboard.press('Control+Shift+ArrowLeft');
  await expect(leftList).toBeFocused();
});
