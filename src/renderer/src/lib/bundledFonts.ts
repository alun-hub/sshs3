/** Font families shipped with the app and imported in `main.tsx`. */
const BUNDLED_FONT_FAMILIES = new Set(['JetBrains Mono', 'Fira Code']);

/** The fonts are local files, so this is only reached if loading hangs. */
const LOAD_TIMEOUT_MS = 2000;

/**
 * Loads every file of the bundled fonts. Each family is split into files by character range, and the browser
 * fetches a file only when one of its characters is drawn. xterm.js measures a character the first time it is
 * shown and keeps that width, so without this a symbol gets the width of the fallback font and shifts the rest
 * of its line. Never rejects, and gives up waiting after `timeoutMs`, so it cannot keep the app from starting.
 */
export async function loadBundledFonts(fonts: Iterable<FontFace>, timeoutMs = LOAD_TIMEOUT_MS): Promise<void> {
  const bundled = [...fonts].filter((font) => BUNDLED_FONT_FAMILIES.has(font.family.replace(/["']/g, '')));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, timeoutMs);
  });
  await Promise.race([Promise.allSettled(bundled.map((font) => font.load())), timeout]);
  clearTimeout(timer);
}
