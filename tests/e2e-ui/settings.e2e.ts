import { expect, test } from './helpers/launchApp';

test('settings: a changed theme is still selected after the app restarts', async ({ sandbox, launch }) => {
  const first = await launch();
  await first.page.keyboard.press('Control+,');
  const settings = first.page.getByRole('dialog', { name: 'Settings' });
  // The radio input is visually hidden; the visible target is its label.
  await settings.locator('label', { hasText: 'Light' }).click();
  await expect(settings.getByRole('radio', { name: 'Light' })).toBeChecked();
  await settings.getByRole('button', { name: 'Save Settings' }).click();
  await expect(settings).toHaveCount(0);
  await first.close();

  // Same userData folder, so the second start must read back what the first one saved.
  const second = await launch(sandbox);
  await second.page.keyboard.press('Control+,');
  const reopened = second.page.getByRole('dialog', { name: 'Settings' });
  await expect(reopened.getByRole('radio', { name: 'Light' })).toBeChecked();
  await expect(reopened.getByRole('radio', { name: 'Dark' })).not.toBeChecked();
});
