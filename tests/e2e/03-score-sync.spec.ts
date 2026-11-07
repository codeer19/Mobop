import { expect, test } from '@playwright/test';
import { closeAll, expectNoPageErrors, reachGame, record, type Phone } from './support/phone.js';

/** R4.3: after a point, every phone updates its score within 150 ms and plays the score effect. */
const SYNC_MS = 150;

type HudLog = { __hud?: { score: { t: number; text: string }[]; banner: { t: number; text: string }[] } };

/** Records (epoch ms) every change of the two HUD score pills and the first appearance of the POINT banner. */
async function watchHud(p: Phone): Promise<void> {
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

for (const n of [2, 4]) {
  test(`${n} phones: a point shows the same score on every phone within ${SYNC_MS} ms, with the POINT banner`, async ({ browser }) => {
    test.setTimeout(120_000);
    // 4 software-rendered 2x canvases are too slow to catch the banner in a screenshot, so that case runs at 1x.
    const { phones } = await reachGame(browser, n, { dpr: n === 2 ? 2 : 1 });
    try {
      await Promise.all(phones.map(watchHud));
      // Nobody touches Bloop: the serving team drops it on its own floor, which is a point for the other team.
      await expect
        .poll(async () => (await Promise.all(phones.map((p) => p.page.evaluate(() => (window as unknown as HudLog).__hud!.score.length)))).every((len) => len >= 2), {
          timeout: 30_000,
          intervals: [100],
        })
        .toBe(true);

      const logs = await Promise.all(phones.map((p) => p.page.evaluate(() => (window as unknown as HudLog).__hud!)));
      const firstChange = logs.map((l) => l.score[1]!);
      const texts = new Set(firstChange.map((c) => c.text));
      expect(texts.size, `all phones show the same score: ${[...texts].join(' / ')}`).toBe(1);
      expect(['1-0', '0-1']).toContain([...texts][0]);

      const times = firstChange.map((c) => c.t);
      const skew = Math.max(...times) - Math.min(...times);

      // Message receipt -> HUD text, per phone (the client renders ~100 ms behind on purpose).
      const pointArrival = phones.map((p) => p.simEvents().find((e) => e.ev.type === 'point')?.t ?? NaN);
      const receiptToHud = phones.map((_, i) => times[i]! - pointArrival[i]!);

      // POINT banner on every phone, naming the scoring team.
      const scorer = [...texts][0] === '1-0' ? 'CORAL' : 'CYAN';
      await expect.poll(async () => (await Promise.all(phones.map((p) => p.page.evaluate(() => (window as unknown as HudLog).__hud!.banner.length)))).every((len) => len >= 1), { timeout: 5000, intervals: [100] }).toBe(true);
      const banners = await Promise.all(phones.map((p) => p.page.evaluate(() => (window as unknown as HudLog).__hud!.banner[0]!)));
      for (const b of banners) expect(b.text).toBe(`POINT ${scorer}!`);
      const bannerSkew = Math.max(...banners.map((b) => b.t)) - Math.min(...banners.map((b) => b.t));

      for (const p of phones) await p.shot(`n${n}-point-banner`);

      record(`scoreSync.n${n}`, {
        scoreSkewMs: skew,
        bannerSkewMs: bannerSkew,
        eventReceiptToHudMs: receiptToHud.map((v) => Math.round(v)),
        scorer,
      });
      expect(skew, 'HUD score skew between phones (ms)').toBeLessThanOrEqual(SYNC_MS);
      expectNoPageErrors(phones);
    } finally {
      await closeAll(phones);
    }
  });
}
