import { readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { expect, test } from './helpers/launchApp';

test('file editor: open a local file, edit, save and persist to disk', async ({ sandbox, launch }) => {
  const filePath = path.join(sandbox.home, 'note.txt');
  writeFileSync(filePath, 'initial line\n', 'utf-8');
  const { page } = await launch();

  await page.getByTestId('landing-file-manager-btn').click();
  const left = page.getByTestId('file-pane-left');
  const row = left.getByRole('row', { name: /note\.txt/ });
  await expect(row).toBeVisible();

  await row.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'View / Edit...' }).click();

  const dialog = page.getByRole('dialog', { name: 'Editing note.txt' });
  await expect(dialog).toBeVisible();
  const editor = dialog.locator('.cm-content');
  await expect(editor).toContainText('initial line');

  await editor.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('updated by e2e');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText(/Saved at/)).toBeVisible();
  expect(readFileSync(filePath, 'utf8')).toBe('updated by e2e');

  await dialog.getByRole('button', { name: 'Close editor' }).click();
  await expect(dialog).toHaveCount(0);
});
