import { expect, test } from './helpers/launchApp';

test('local terminal: takes input and a Ctrl+clicked link is opened', async ({ launch }) => {
  const { page, openedUrls } = await launch();
  await page.getByTestId('landing-new-terminal-btn').click();
  const terminal = page.locator('.xterm');
  await terminal.click();

  // The shell echoes the typed command and then prints its output, so the text shows up in two rows.
  await page.keyboard.type('echo https://example.com/e2e-link');
  await page.keyboard.press('Enter');
  const outputRow = page.locator('.xterm-rows > div', { hasText: /^https:\/\/example\.com\/e2e-link$/ });
  await expect(outputRow).toBeVisible();

  // Plain click does nothing; Ctrl+click on the output row opens the URL through the main process.
  const box = await outputRow.boundingBox();
  if (!box) throw new Error('terminal output row has no bounding box');
  const point = { x: box.x + 60, y: box.y + box.height / 2 };
  await page.mouse.click(point.x, point.y);
  expect(await openedUrls()).toEqual([]);

  await page.keyboard.down('Control');
  await page.mouse.move(point.x, point.y);
  await page.mouse.click(point.x, point.y);
  await page.keyboard.up('Control');
  await expect.poll(openedUrls).toEqual(['https://example.com/e2e-link']);
});
