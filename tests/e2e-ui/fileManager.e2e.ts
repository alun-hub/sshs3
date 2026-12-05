import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { expect, test } from './helpers/launchApp';

test('file manager: create, rename, copy between panes and delete on local disk', async ({ sandbox, launch }) => {
  writeFileSync(path.join(sandbox.home, 'notes.txt'), 'hello');
  mkdirSync(path.join(sandbox.home, 'dest'));
  const { page } = await launch();

  await page.getByTestId('landing-file-manager-btn').click();
  const left = page.getByTestId('file-pane-left');
  const right = page.getByTestId('file-pane-right');
  await expect(left.getByRole('row', { name: /notes\.txt/ })).toBeVisible();

  // Create a folder.
  await left.getByRole('button', { name: 'New Folder' }).click();
  await page.getByPlaceholder('New folder name').fill('made-by-e2e');
  await page.keyboard.press('Enter');
  await expect(left.getByRole('row', { name: /made-by-e2e/ })).toBeVisible();
  expect(existsSync(path.join(sandbox.home, 'made-by-e2e'))).toBe(true);

  // Rename it with F2.
  await left.getByRole('row', { name: /made-by-e2e/ }).click();
  await page.keyboard.press('F2');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('renamed-by-e2e');
  await page.keyboard.press('Enter');
  await expect(left.getByRole('row', { name: /renamed-by-e2e/ })).toBeVisible();
  expect(existsSync(path.join(sandbox.home, 'renamed-by-e2e'))).toBe(true);
  expect(existsSync(path.join(sandbox.home, 'made-by-e2e'))).toBe(false);

  // Copy notes.txt from the left pane into dest/ shown in the right pane.
  await right.getByRole('row', { name: /dest/ }).dblclick();
  await expect(right.getByRole('row', { name: /notes\.txt/ })).toHaveCount(0);
  await left.getByRole('row', { name: /notes\.txt/ }).click();
  await page.keyboard.press('Control+c');
  await right.getByRole('grid').click({ position: { x: 20, y: 150 } });
  await page.keyboard.press('Control+v');
  await expect(right.getByRole('row', { name: /notes\.txt/ })).toBeVisible();
  expect(readFileSync(path.join(sandbox.home, 'dest', 'notes.txt'), 'utf8')).toBe('hello');
  expect(existsSync(path.join(sandbox.home, 'notes.txt'))).toBe(true);

  // Delete the copy with the Delete key and confirm.
  await right.getByRole('row', { name: /notes\.txt/ }).click();
  await page.keyboard.press('Delete');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(right.getByRole('row', { name: /notes\.txt/ })).toHaveCount(0);
  expect(existsSync(path.join(sandbox.home, 'dest', 'notes.txt'))).toBe(false);
});
