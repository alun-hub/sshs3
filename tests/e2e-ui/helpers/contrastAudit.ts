import type { Page } from '@playwright/test';

export interface ContrastFailure {
  n: number;
  ratio: number;
  sample: string;
  cls: string;
  tag: string;
  large: boolean;
}

export interface ContrastAuditResult {
  checked: number;
  distinct: number;
  failing: ContrastFailure[];
}

/**
 * Checks visible text nodes in the running renderer against WCAG AA (4.5:1 normal, 3:1 large text),
 * mirroring `.claude/skills/run-desktop/contrast-audit.mjs`. Skips `.xterm` (which applies its own
 * `minimumContrastRatio`).
 */
export async function runContrastAudit(
  page: Page,
  options: { min?: number; limit?: number; scopeSelector?: string } = {}
): Promise<ContrastAuditResult> {
  const min = options.min ?? 4.5;
  const limit = options.limit ?? 40;
  const scopeSelector = options.scopeSelector;

  // Wait for any finite CSS transitions/animations (such as theme cross-fades) to finish before sampling colors.
  await page.evaluate(async () => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const pending = document.getAnimations().filter((anim) => {
      const timing = anim.effect?.getComputedTiming();
      return timing?.iterations !== Infinity && anim.playState === 'running';
    });
    await Promise.allSettled(pending.map((anim) => anim.finished));
  });

  return page.evaluate(
    ({ minRatio, maxItems, scope }) => {
      const root = scope ? document.querySelector(scope) : document.body;
      if (!root) return { checked: 0, distinct: 0, failing: [] };

      const cv = document.createElement('canvas');
      cv.width = 1;
      cv.height = 1;
      const cx = cv.getContext('2d', { willReadFrequently: true });
      if (!cx) return { checked: 0, distinct: 0, failing: [] };

      const toRGBA = (css: string): [number, number, number, number] => {
        cx.clearRect(0, 0, 1, 1);
        cx.fillStyle = '#000';
        cx.fillStyle = css;
        cx.fillRect(0, 0, 1, 1);
        const d = cx.getImageData(0, 0, 1, 1).data;
        return [d[0], d[1], d[2], d[3] / 255];
      };
      const over = (
        top: [number, number, number, number],
        bot: [number, number, number, number]
      ): [number, number, number, number] => {
        const a = top[3] + bot[3] * (1 - top[3]);
        if (a === 0) return [0, 0, 0, 0];
        return [
          (top[0] * top[3] + bot[0] * bot[3] * (1 - top[3])) / a,
          (top[1] * top[3] + bot[1] * bot[3] * (1 - top[3])) / a,
          (top[2] * top[3] + bot[2] * bot[3] * (1 - top[3])) / a,
          a,
        ];
      };
      const lum = ([r, g, b]: [number, number, number, number]): number => {
        const f = (v: number): number => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const ratioOf = (a: [number, number, number, number], b: [number, number, number, number]): number => {
        const [hi, lo] = [lum(a), lum(b)].sort((p, q) => q - p);
        return (hi + 0.05) / (lo + 0.05);
      };
      const bgOf = (el: Element): [number, number, number, number] => {
        const layers: Array<[number, number, number, number]> = [];
        for (let n: Element | null = el; n; n = n.parentElement) {
          const c = toRGBA(getComputedStyle(n).backgroundColor);
          if (c[3] > 0) layers.push(c);
          if (c[3] >= 1) break;
        }
        let acc: [number, number, number, number] = [255, 255, 255, 1];
        for (let i = layers.length - 1; i >= 0; i--) acc = over(layers[i], acc);
        return acc;
      };
      const opacityOf = (el: Element): number => {
        let o = 1;
        for (let n: Element | null = el; n; n = n.parentElement) {
          o *= parseFloat(getComputedStyle(n).opacity);
        }
        return o;
      };

      const found = new Map<string, ContrastFailure>();
      let checked = 0;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let t = walker.nextNode(); t; t = walker.nextNode()) {
        const text = (t.textContent ?? '').trim();
        if (!text) continue;
        const el = t.parentElement;
        if (!el || el.closest('.xterm')) continue;
        // Skip disabled controls (exempt from WCAG AA).
        if (el.closest(':disabled, [aria-disabled="true"]')) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none') continue;
        const fg = toRGBA(cs.color);
        const bg = bgOf(el);
        const fgOver = over([fg[0], fg[1], fg[2], fg[3] * opacityOf(el)], bg);
        const ratio = ratioOf(fgOver, bg);
        const size = parseFloat(cs.fontSize);
        const bold = parseInt(cs.fontWeight, 10) >= 700;
        const large = size >= 24 || (bold && size >= 18.66);
        checked++;
        if (ratio < (large ? Math.min(3, minRatio) : minRatio)) {
          const cls = typeof el.className === 'string' ? el.className : '';
          const key = `${cls.slice(0, 90)} | ${cs.color}`;
          const prev = found.get(key);
          if (prev) {
            prev.n++;
            prev.ratio = Math.min(prev.ratio, ratio);
          } else {
            found.set(key, {
              n: 1,
              ratio,
              sample: text.slice(0, 40),
              cls: cls.slice(0, 110),
              tag: el.tagName,
              large,
            });
          }
        }
      }

      const failing = [...found.values()].sort((a, b) => a.ratio - b.ratio).slice(0, maxItems);
      return { checked, distinct: found.size, failing };
    },
    { minRatio: min, maxItems: limit, scope: scopeSelector }
  );
}

export function formatContrastFailures(view: string, result: ContrastAuditResult): string {
  const lines = [`${view}: ${result.checked} text nodes checked, ${result.distinct} failing style(s):`];
  for (const f of result.failing) {
    lines.push(`  ${f.ratio.toFixed(2)}:1  x${f.n}  <${f.tag}> "${f.sample}"  ${f.cls}`);
  }
  return lines.join('\n');
}
