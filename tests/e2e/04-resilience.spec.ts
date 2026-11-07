import { expect, test, type Page } from '@playwright/test';
import { closeAll, expectNoPageErrors, reachGame, record, sleep, waitFrame, type Court, type Phone } from './support/phone.js';

/** R5: a dropped phone pauses the match, its seat is held for 30 s, and reclaiming it resumes play after a 3-2-1 countdown. */

async function secondsLeftText(page: Page): Promise<number> {
  const t = await page.getByTestId('pause-overlay').innerText();
  const m = /Seat held for (\d+) s/.exec(t);
  if (!m) throw new Error(`no seat countdown in pause overlay: ${t}`);
  return Number(m[1]);
}

test('R5.1/R5.2 a phone drops mid-match: others pause, rejoining with the seat token restores the slot and resumes after 3-2-1', async ({ browser }) => {
  test.setTimeout(120_000);
  const { phones, code } = await reachGame(browser, 3, { dpr: 1 });
  try {
    const [p1, p2, p3] = phones as [Phone, Phone, Phone];
    await waitFrame(p1, (f) => f.phase === 'rally', 15_000);
    const before = await p2.session();
    const courtBefore = p2.court;
    const scoreBefore = (await p1.frame())!.score;

    // The phone vanishes (tab closed). Others must pause and name the missing player.
    const tClose = Date.now();
    await p2.page.close();
    for (const p of [p1, p3]) {
      await expect(p.tid('pause-overlay')).toBeVisible({ timeout: 8000 });
      await expect(p.tid('pause-overlay')).toContainText('PAUSED');
      await expect(p.tid('pause-overlay')).toContainText(`Waiting for ${p2.label}`);
    }
    const pauseAfterMs = Date.now() - tClose;
    const left0 = await secondsLeftText(p1.page);
    expect(left0).toBeGreaterThan(20);
    expect(left0).toBeLessThanOrEqual(30);
    await p1.shot('reconnect-paused');
    await p3.shot('reconnect-paused');

    // The world is frozen while paused.
    const a = (await p1.frame())!;
    await sleep(600);
    const b = (await p1.frame())!;
    expect(a.paused).toBe(true);
    expect(b.ball).toEqual(a.ball);

    // The seat timer counts down.
    await sleep(2500);
    const left1 = await secondsLeftText(p1.page);
    expect(left1).toBeLessThan(left0);

    // The phone comes back: a fresh page in the same browser context (same localStorage seat token), via the room link.
    p2.court = null;
    const tReopen = Date.now();
    const page = await p2.ctx.newPage();
    p2.attach(page);
    await p2.startJoinByLink(code);
    await p2.tid('screen-game').waitFor({ timeout: 30_000 });
    const after = await p2.session();
    expect(after?.playerId, 'same player id (same slot)').toBe(before?.playerId);
    expect(after?.seatToken).toBe(before?.seatToken);
    await expect.poll(() => p2.court !== null, { timeout: 5000, message: 'game:layout re-sent on rejoin' }).toBe(true);
    expect(p2.court as Court).toEqual(courtBefore);
    await expect(p2.tid('name-pill')).toContainText(p2.label);

    // Everyone resumes: overlay gone, then a 3-2-1 countdown, then the rally. Timings come from the websocket traffic,
    // because the software-rendered pages answer Playwright calls slowly.
    await expect(p1.tid('pause-overlay')).toHaveCount(0, { timeout: 15_000 });
    await expect(p3.tid('pause-overlay')).toHaveCount(0, { timeout: 15_000 });
    const layoutAt = p2.eventsOf('game:layout').find((e) => e.t >= tReopen)?.t ?? NaN;
    const resumeMsg = p1.eventsOf('game:paused').find((e) => e.t >= tReopen && (e.payload as { paused: boolean }).paused === false);
    expect(resumeMsg, 'server announced the resume').toBeTruthy();
    const countdown = p1
      .simEvents()
      .filter((e) => e.t >= resumeMsg!.t - 50 && e.ev.type === 'countdown')
      .map((e) => ({ s: e.ev.secondsLeft as number, t: e.t }));
    expect(countdown.slice(0, 3).map((c) => c.s), '3-2-1 after the resume').toEqual([3, 2, 1]);
    const spacing = [countdown[1]!.t - countdown[0]!.t, countdown[2]!.t - countdown[1]!.t];
    for (const s of spacing) {
      expect(s).toBeGreaterThan(800);
      expect(s).toBeLessThan(1300);
    }
    await expect.poll(() => p1.simEvents().find((e) => e.t >= resumeMsg!.t && e.ev.type === 'serve')?.t ?? 0, { timeout: 8000 }).toBeGreaterThan(0);
    await p1.shot('reconnect-resumed');
    await p2.shot('reconnect-resumed');
    const pointsWhilePaused = p1.simEvents().filter((e) => e.t > tClose + 300 && e.t < resumeMsg!.t && e.ev.type === 'point');
    expect(pointsWhilePaused, 'no point is awarded while the match is paused').toHaveLength(0);
    expect(scoreBefore).toBeTruthy();

    record('reconnect', {
      pauseShownAfterCloseMs: pauseAfterMs,
      seatReclaimedToLayoutMs: Math.round(layoutAt - tReopen),
      seatReclaimedToResumeMessageMs: Math.round(resumeMsg!.t - tReopen),
      countdownSpacingMs: spacing,
      secondsLeftWhenPaused: left0,
    });    expectNoPageErrors([p1, p3]);
  } finally {
    await closeAll(phones);
  }
});

test('R5.2 reopening the app (menu) after a drop rejoins the held seat automatically', async ({ browser }) => {
  test.setTimeout(90_000);
  const { phones } = await reachGame(browser, 2);
  try {
    const [p1, p2] = phones as [Phone, Phone];
    await waitFrame(p1, (f) => f.phase === 'rally', 15_000);
    await p2.page.close();
    await expect(p1.tid('pause-overlay')).toBeVisible({ timeout: 8000 });
    const page = await p2.ctx.newPage();
    p2.attach(page);
    await p2.goto('/');
    // The seat token is in localStorage; the app should take the player straight back to the match.
    const back = await p2.tid('screen-game').waitFor({ timeout: 8000 }).then(() => true, () => false);
    if (!back) await p2.shot('reopen-no-auto-rejoin');
    expect(back, 'the reopened app shows the game screen without any tap').toBe(true);
  } finally {
    await closeAll(phones);
  }
});

test('R5.2 a network blip (socket drops, app stays open) reconnects with the seat token and resumes', async ({ browser }) => {
  test.setTimeout(90_000);
  const { phones } = await reachGame(browser, 2);
  try {
    const [p1, p2] = phones as [Phone, Phone];
    await waitFrame(p1, (f) => f.phase === 'rally', 15_000);
    const idBefore = (await p2.session())?.playerId;
    const tOff = Date.now();
    await p2.ctx.setOffline(true);
    await expect(p1.tid('pause-overlay')).toBeVisible({ timeout: 15_000 });
    const pausedAfterMs = Date.now() - tOff;
    await sleep(1500);
    await p2.ctx.setOffline(false);
    const tOn = Date.now();
    await expect(p1.tid('pause-overlay')).toHaveCount(0, { timeout: 20_000 });
    const resumedAfterMs = Date.now() - tOn;
    expect((await p2.session())?.playerId).toBe(idBefore);
    await waitFrame(p1, (f) => f.phase === 'rally', 10_000);
    record('networkBlip', { pausedAfterOfflineMs: pausedAfterMs, resumedAfterOnlineMs: resumedAfterMs });
  } finally {
    await p2Online(phones);
    await closeAll(phones);
  }
});

async function p2Online(phones: readonly Phone[]): Promise<void> {
  for (const p of phones) await p.ctx.setOffline(false).catch(() => undefined);
}

test('R5.3 a seat that is not reclaimed within the 30 s hold sends everyone back to the lobby', async ({ browser }) => {
  test.slow();
  test.setTimeout(120_000);
  const { phones } = await reachGame(browser, 3);
  try {
    const [p1, p2, p3] = phones as [Phone, Phone, Phone];
    await waitFrame(p1, (f) => f.phase === 'rally', 15_000);
    const tClose = Date.now();
    await p2.page.close();
    await expect(p1.tid('pause-overlay')).toBeVisible({ timeout: 8000 });
    // Still paused (not in the lobby) at about 25 s.
    await sleep(25_000 - (Date.now() - tClose));
    await expect(p1.tid('pause-overlay')).toBeVisible();
    await expect(p1.tid('screen-lobby')).toHaveCount(0);
    await p1.shot('hold-expiry-at-25s');
    // After 30 s (+ ticker slack) both remaining phones are in the lobby with ready cleared and Leo's seat gone.
    for (const p of [p1, p3]) await p.tid('screen-lobby').waitFor({ timeout: 15_000 });
    const lobbyAfterMs = Date.now() - tClose;
    for (const p of [p1, p3]) await expect(p.tid('lobby-count')).toHaveText(/^2 \/ 4 · 0 ready/);
    await p1.shot('hold-expiry-lobby');
    await p3.shot('hold-expiry-lobby');
    record('holdExpiry', { closeToLobbyMs: lobbyAfterMs });
    expect(lobbyAfterMs).toBeGreaterThanOrEqual(29_000);
    expect(lobbyAfterMs).toBeLessThanOrEqual(36_000);
  } finally {
    await closeAll(phones);
  }
});
