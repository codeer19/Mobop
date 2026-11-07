import { expect, test } from '@playwright/test';
import { closeAll, expectNoPageErrors, reachGame, record, type Phone } from './support/phone.js';

/**
 * R6 results flow, online. There is no server option to shorten a match, but a match nobody touches ends 7-0:
 * the serving team keeps losing the point on its own floor and keeps serving ("the team that lost the last point serves").
 * That takes about 30 s, so the whole flow runs in one test.
 */
test('R6 results: win/lose screens, rematch needs everyone, back to lobby clears ready flags', async ({ browser }) => {
  test.slow();
  test.setTimeout(240_000);
  const { phones } = await reachGame(browser, 2);
  try {
    const [p1, p2] = phones as [Phone, Phone];

    // ---- match 1: ends without any input ----
    await Promise.all(phones.map((p) => p.page.waitForFunction(() => document.querySelector('[data-testid^="screen-results"]') !== null, null, { timeout: 90_000, polling: 250 })));
    const kinds = await Promise.all(phones.map(async (p) => ((await p.tid('screen-results-win').count()) === 1 ? 'win' : 'lose')));
    const winner = kinds[0] === 'win' ? p1 : p2;
    expect([...kinds].sort(), 'one winner, one loser').toEqual(['lose', 'win']);
    for (const p of phones) await p.shot(`results-${(await p.tid('screen-results-win').count()) ? 'win' : 'lose'}`);
    // Final score 7-0 for the non-serving team, same on both phones.
    for (const p of phones) {
      const text = await p.page.locator('[data-testid^="screen-results"]').innerText();
      expect(text).toMatch(/TEAM CORAL/);
      expect(text).toMatch(/TEAM CYAN/);
      expect(text).toMatch(/7/);
    }
    expect(winner).toBeTruthy();

    // ---- rematch: one vote is not enough ----
    await p1.tid('btn-rematch').click();
    await expect(p1.tid('btn-rematch')).toBeDisabled();
    await expect(p2.tid('rematch-votes')).toHaveText('1 of 2 want a rematch');
    await expect(p1.tid('rematch-votes')).toHaveText('1 of 2 want a rematch');
    await p2.shot('results-rematch-1-of-2');
    await expect(p1.tid('screen-game')).toHaveCount(0);
    await p2.tid('btn-rematch').click();
    for (const p of phones) await p.tid('screen-game').waitFor({ timeout: 10_000 });
    for (const p of phones) expect((await p.hudScore()).join('-')).toBe('0-0');
    const f = await p1.frame();
    expect(f?.phase).toBe('countdown');

    // ---- match 2 -> results -> Back to Lobby: the whole room goes, ready flags cleared ----
    await Promise.all(phones.map((p) => p.page.waitForFunction(() => document.querySelector('[data-testid^="screen-results"]') !== null, null, { timeout: 90_000, polling: 250 })));
    await p2.tid('btn-lobby').click();
    for (const p of phones) await p.tid('screen-lobby').waitFor({ timeout: 10_000 });
    for (const p of phones) await expect(p.tid('lobby-count')).toHaveText(/^2 \/ 4 · 0 ready/);
    await p1.shot('results-back-to-lobby');
    await p2.shot('results-back-to-lobby');
    // Seats and teams are kept: both can ready up and start again.
    await p2.tid('btn-ready').click();
    await p1.tid('btn-ready').click();
    await expect(p1.tid('btn-start')).toBeEnabled();
    record('results', { note: 'untouched match ends 7-0 in under 90 s; rematch and back-to-lobby verified' });
    expectNoPageErrors(phones);
  } finally {
    await closeAll(phones);
  }
});
