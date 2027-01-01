import { writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { expect, seedSandbox, test } from './helpers/launchApp';

// The bundled fonts are split into files by character range. xterm.js measures a character once and keeps the
// width, so a symbol measured before its file has loaded shifts everything after it on the line.
const SYMBOLS = '▶ ◀ ● ◆ ✓✓✓✓✓✓✓✓✓✓ → ─ █';

for (const family of ['JetBrains Mono', 'Fira Code']) {
  test(`terminal columns stay aligned after symbols in ${family}`, async ({ sandbox, launch }) => {
    seedSandbox(sandbox, { settings: { terminalFontFamily: `${family}, monospace` } });
    // Same number of characters before both end markers, so they must end up in the same column.
    writeFileSync(
      path.join(sandbox.home, 'columns.txt'),
      `${'x'.repeat(SYMBOLS.length)}|plain\n${SYMBOLS}|symbols\n`,
      'utf-8'
    );
    const { page } = await launch();
    await page.getByTestId('landing-new-terminal-btn').click();
    await page.locator('.xterm').click();
    await page.keyboard.type('cat ~/columns.txt');
    await page.keyboard.press('Enter');
    await expect(page.locator('.xterm-rows > div', { hasText: '|symbols' })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);

    const markerX = (text: string): Promise<number> =>
      page.locator('.xterm-rows > div', { hasText: text }).evaluate((row, marker) => {
        let index = (row.textContent ?? '').indexOf(marker);
        const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const length = node.textContent?.length ?? 0;
          if (index < length) {
            const range = document.createRange();
            range.setStart(node, index);
            range.setEnd(node, index + 1);
            return range.getBoundingClientRect().left;
          }
          index -= length;
        }
        throw new Error(`"${marker}" not found in the row`);
      }, text);

    expect(Math.abs((await markerX('|symbols')) - (await markerX('|plain')))).toBeLessThan(2);
  });
}
