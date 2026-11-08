import { expect, test } from '@playwright/test';
import { closeAll, expectNoPageErrors, reachGame, record, type Phone } from './support/phone.js';
import { resultsAppearances, serverFinalScore, watchResults } from './support/results.js';

/**
 * R6 results flow, online (v2). Nobody swipes: the serve drops onto a still slime, the ball bounces around and lands, so points
 * come on their own and the match ends 'first to N' (the loser's score is not fixed, unlike v1).
 *   - Short server (POINTS_TO_WIN=3): the full flow, quick, so it can be repeated (--repeat-each).
 *   - Production server (first to 5): one match, final score only.
 * QA-2: the score on the results screen must equal the server's final score from the first moment the screen is mounted,
 * on both phones. The MutationObserver log in support/results.ts records every value the screen showed.
 */

async function waitForResults(phones: readonly Phone[], timeout: number): Promise<void> {
  await Promise.all(phones.map((p) => p.page.waitForFunction(() => document.querySelector('[data-testid^="screen-results"]') !== null, null, { timeout, polling: 100 })));
}

/** Asserts that, in the n-th appearance of the results screen, every phone only ever showed the server's final score. */
async function expectFinalScoreShown(phones: readonly Phone[], appearance: number, expectedTarget: number): Promise<string> {
  const server = new Set<string>();
  for (const p of phones) {
    await expect.poll(() => serverFinalScore(p)?.score ?? null, { message: `${p.label} received matchEnd`, timeout: 10_000 }).not.toBeNull();
    server.add(serverFinalScore(p)!.score);
  }
  expect(server.size, 'both phones got the same matchEnd score').toBe(1);
  const final = [...server][0]!;
  const [a, b] = final.split('-').map(Number) as [number, number];
  expect(Math.max(a, b), `winner has ${expectedTarget} points`).toBe(expectedTarget);
  expect(Math.min(a, b), 'loser is below the target').toBeLessThan(expectedTarget);
  for (const p of phones) {
    const apps = await resultsAppearances(p);
    const seen = apps[appearance];
    expect(seen, `${p.label}: results appearance #${appearance + 1} was logged`).toBeTruthy();
    expect(seen, `${p.label}: score values shown on the results screen over time (server final ${final})`).toEqual([final]);
  }
  return final;
}

test('R6 results (short rules, first to 3): win/lose screens, score correct from the first frame, rematch needs everyone, back to lobby clears ready flags', async ({ browser }) => {
  test.setTimeout(150_000);
  const { phones } = await reachGame(browser, 2, { server: 'short' });
  try {
    const [p1, p2] = phones as [Phone, Phone];
    await Promise.all(phones.map(watchResults));

    // ---- match 1: ends without any input ----
    await waitForResults(phones, 60_000);
    const kinds = await Promise.all(phones.map(async (p) => ((await p.tid('screen-results-win').count()) === 1 ? 'win' : 'lose')));
    expect([...kinds].sort(), 'one winner, one loser').toEqual(['lose', 'win']);
    for (const p of phones) await p.shot(`results-short-${(await p.tid('screen-results-win').count()) ? 'win' : 'lose'}`);
    const final1 = await expectFinalScoreShown(phones, 0, 3);
    for (const p of phones) {
      const text = await p.page.locator('[data-testid^="screen-results"]').innerText();
      expect(text).toMatch(/TEAM CORAL/);
      expect(text).toMatch(/TEAM CYAN/);
    }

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
    expect((await p1.frame())?.phase).toBe('countdown');

    // ---- match 2 -> results -> Back to Lobby: the whole room goes, ready flags cleared ----
    await waitForResults(phones, 60_000);
    const final2 = await expectFinalScoreShown(phones, 1, 3);
    await p2.tid('btn-lobby').click();
    for (const p of phones) await p.tid('screen-lobby').waitFor({ timeout: 10_000 });
    for (const p of phones) await expect(p.tid('lobby-count')).toHaveText(/^2 \/ 4 · 0 ready/);
    await p1.shot('results-back-to-lobby');
    await p2.shot('results-back-to-lobby');
    // Seats and teams are kept: both can ready up and start again.
    await p2.tid('btn-ready').click();
    await p1.tid('btn-ready').click();
    await expect(p1.tid('btn-start')).toBeEnabled();
    record('results.short', { match1: final1, match2: final2 });
    expectNoPageErrors(phones);
  } finally {
    await closeAll(phones);
  }
});

test('R6.1 results (production rules, first to 5): the screen shows the server final score, never an earlier one', async ({ browser }) => {
  test.slow();
  test.setTimeout(240_000);
  const { phones } = await reachGame(browser, 2);
  try {
    await Promise.all(phones.map(watchResults));
    await waitForResults(phones, 120_000);
    const final = await expectFinalScoreShown(phones, 0, 5);
    for (const p of phones) await p.shot(`results-prod-${(await p.tid('screen-results-win').count()) ? 'win' : 'lose'}`);
    record('results.prod', { final });
    expectNoPageErrors(phones);
  } finally {
    await closeAll(phones);
  }
});
