import { expect, test } from './helpers/launchApp';

test('connection manager: create, edit and delete an SSH profile', async ({ launch }) => {
  const { page } = await launch();
  await page.getByTestId('landing-new-profile-btn').click();
  const dialog = page.getByRole('dialog', { name: 'Connection Manager' });

  await dialog.getByLabel('Profile Name').fill('e2e-server');
  await dialog.getByLabel('Hostname / IP').fill('127.0.0.1');
  await dialog.getByLabel('Username').fill('tester');
  await dialog.getByRole('button', { name: 'Save Profile' }).click();
  await expect(dialog.getByText('tester@127.0.0.1:22')).toBeVisible();

  await dialog.getByRole('button', { name: 'Edit profile' }).click();
  await dialog.getByLabel('Profile Name').fill('e2e-renamed');
  await dialog.getByLabel('Hostname / IP').fill('10.0.0.5');
  await dialog.getByRole('button', { name: 'Save Profile' }).click();
  await expect(dialog.getByText('e2e-renamed')).toBeVisible();
  await expect(dialog.getByText('tester@10.0.0.5:22')).toBeVisible();
  await expect(dialog.getByText('e2e-server')).toHaveCount(0);

  await dialog.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: /Delete/ }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(dialog.getByText('e2e-renamed')).toHaveCount(0);
});
