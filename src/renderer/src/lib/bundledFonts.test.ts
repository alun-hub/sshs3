import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadBundledFonts } from './bundledFonts';

function fakeFont(family: string, load: () => Promise<unknown> = () => Promise.resolve()): FontFace {
  return { family, load: vi.fn(load) } as unknown as FontFace;
}

describe('loadBundledFonts', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('loads every file of the bundled families, quoted or not, and leaves other fonts alone', async () => {
    const bundled = [fakeFont('"JetBrains Mono"'), fakeFont('JetBrains Mono'), fakeFont("'Fira Code'")];
    const other = fakeFont('Some Other Font');
    await loadBundledFonts([...bundled, other]);
    for (const font of bundled) expect(font.load).toHaveBeenCalledOnce();
    expect(other.load).not.toHaveBeenCalled();
  });

  it('waits until the files have loaded', async () => {
    let finishLoading: () => void = () => {};
    const done = vi.fn();
    const promise = loadBundledFonts([
      fakeFont('Fira Code', () => new Promise<void>((resolve) => (finishLoading = resolve))),
    ]).then(done);
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    finishLoading();
    await promise;
    expect(done).toHaveBeenCalledOnce();
  });

  it('does not reject when a file fails to load', async () => {
    await expect(
      loadBundledFonts([fakeFont('Fira Code', () => Promise.reject(new Error('broken file')))])
    ).resolves.toBeUndefined();
  });

  it('stops waiting after the timeout', async () => {
    vi.useFakeTimers();
    const done = vi.fn();
    void loadBundledFonts([fakeFont('Fira Code', () => new Promise(() => {}))], 500).then(done);
    await vi.advanceTimersByTimeAsync(499);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalledOnce();
  });
});
