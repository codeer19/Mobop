import type { Phone } from './phone.js';

export type HudLog = { __hud?: { score: { t: number; text: string }[]; banner: { t: number; text: string }[] } };

/** Records (epoch ms) every change of the two HUD score pills and the first appearance of each POINT banner. */
export async function watchHud(p: Phone): Promise<void> {
  await p.page.evaluate(() => {
    const w = window as unknown as HudLog;
    const log = { score: [] as { t: number; text: string }[], banner: [] as { t: number; text: string }[] };
    w.__hud = log;
    let last = '';
    let bannerSeen = false;
    const read = (): void => {
      const c = document.querySelector('[data-testid="score-coral"]')?.textContent?.match(/\d+/)?.[0] ?? '?';
      const y = document.querySelector('[data-testid="score-cyan"]')?.textContent?.match(/\d+/)?.[0] ?? '?';
      const text = `${c}-${y}`;
      if (text !== last) {
        last = text;
        log.score.push({ t: Date.now(), text });
      }
      const m = document.body.textContent?.match(/POINT (CORAL|CYAN)!/);
      if (m && !bannerSeen) {
        bannerSeen = true;
        log.banner.push({ t: Date.now(), text: m[0] });
      }
      if (!m) bannerSeen = false;
    };
    new MutationObserver(read).observe(document.body, { subtree: true, childList: true, characterData: true });
    read();
  });
}

export async function hudLog(p: Phone): Promise<NonNullable<HudLog['__hud']>> {
  return p.page.evaluate(() => (window as unknown as HudLog).__hud!);
}
