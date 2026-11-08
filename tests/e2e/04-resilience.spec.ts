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
    for (const p of [p1, p3]) await expect(p.tid('pause-room-code')).toHaveText(`ROOM CODE · ${code}`);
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
    expect(p2.court as unknown).toEqual(courtBefore);
    await expect(p2.tid('name-pill')).toContainText(p2.label);

    // Everyone resumes: overlay gone, then a 3-2-1 countdown, then the rally. Timings come from the websocket traffic,
    // because the software-rendered pages answer Playwright calls slowly.
    await expect(p1.tid('pause-overlay')).toHaveCount(0, { timeout: 15_000 });
    await expect(p3.tid('pause-overlay')).toHaveCount(0, { timeout: 15_000 });
    const layoutAt = p2.eventsOf('game:layout').find((e) => e.t >= tReopen)?.t ?? NaN;
    const resumeMsg = p1.eventsOf('game:paused').find((e) => e.t >= tReopen && (e.payload as { paused: boolean }).paused === false);
    expect(resumeMsg, 'server announced the resume').toBeTruthy();
    const countdownEvents = () =>
      p1
        .simEvents()
        .filter((e) => e.t >= resumeMsg!.t - 50 && e.ev.type === 'countdown')
        .map((e) => ({ s: e.ev.secondsLeft as number, t: e.t }));
    // The 3-2-1 takes about 2 s after the resume message; wait for all three before judging them.
    await expect.poll(() => countdownEvents().length, { timeout: 6000, message: 'three countdown events' }).toBeGreaterThanOrEqual(3);
    const countdown = countdownEvents();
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

test('R5.2 reopening the app (menu) after a drop rejoins the held seat automatically (QA-1)', async ({ browser }) => {
  test.setTimeout(90_000);
  const { phones, code } = await reachGame(browser, 2);
  try {
    const [p1, p2] = phones as [Phone, Phone];
    await waitFrame(p1, (f) => f.phase === 'rally', 15_000);
    const before = await p2.session();
    await p2.page.close();
    await expect(p1.tid('pause-overlay')).toBeVisible({ timeout: 8000 });
    // QA-1: the pause overlay names the room, so a player without the link can still find it.
    await expect(p1.tid('pause-room-code')).toHaveText(`ROOM CODE · ${code}`);
    await p1.shot('reopen-paused-room-code');

    const tReopen = Date.now();
    const page = await p2.ctx.newPage();
    p2.attach(page);
    // Record whether the menu ever showed "REJOINING…" (it should, briefly).
    await page.addInitScript(() => {
      const w = window as unknown as { __rejoinSeen?: boolean };
      w.__rejoinSeen = false;
      const look = (): void => {
        if (document.body?.textContent?.includes('REJOINING')) w.__rejoinSeen = true;
      };
      new MutationObserver(look).observe(document, { subtree: true, childList: true, characterData: true });
    });
    p2.court = null;
    await p2.goto('/');
    // The seat token is in localStorage; the app takes the player straight back to the match without a tap.
    await p2.tid('screen-game').waitFor({ timeout: 10_000 });
    const backAfterMs = Date.now() - tReopen;
    const rejoinSeen = await page.evaluate(() => (window as unknown as { __rejoinSeen?: boolean }).__rejoinSeen === true);
    const after = await p2.session();
    expect(after?.playerId, 'same slot after the automatic rejoin').toBe(before?.playerId);
    expect(after?.seatToken).toBe(before?.seatToken);
    await expect.poll(() => p2.court !== null, { timeout: 5000, message: 'game:layout re-sent on rejoin' }).toBe(true);
    await expect(p2.tid('name-pill')).toContainText(p2.label);
    await expect(p1.tid('pause-overlay')).toHaveCount(0, { timeout: 15_000 });
    const resumeMsg = p1.eventsOf('game:paused').find((e) => e.t >= tReopen && (e.payload as { paused: boolean }).paused === false);
    expect(resumeMsg, 'server announced the resume').toBeTruthy();
    await expect
      .poll(() => p1.simEvents().filter((e) => e.t >= resumeMsg!.t - 50 && e.ev.type === 'countdown').map((e) => e.ev.secondsLeft), { timeout: 8000 })
      .toEqual([3, 2, 1]);
    await waitFrame(p1, (f) => f.phase === 'rally' && !f.paused, 15_000);
    await p2.shot('reopen-rejoined');
    record('reopenRejoin', { menuToGameMs: backAfterMs, rejoiningLabelSeen: rejoinSeen });
    expectNoPageErrors([p1]);
  } finally {
    await closeAll(phones);
  }
});

test('R5 QA-8 the pause countdown ticks live, also when a second phone drops and when one of them returns', async ({ browser }) => {
  test.setTimeout(120_000);
  const { phones, code } = await reachGame(browser, 3, { dpr: 1 });
  try {
    const [p1, p2, p3] = phones as [Phone, Phone, Phone];
    await waitFrame(p1, (f) => f.phase === 'rally', 15_000);
    const overlay = async (): Promise<{ left: number; text: string }> => {
      const text = await p1.tid('pause-overlay').innerText();
      return { left: await secondsLeftText(p1.page), text };
    };
    const series = async (n: number, everyMs: number): Promise<number[]> => {
      const out: number[] = [];
      for (let i = 0; i < n; i++) {
        out.push((await overlay()).left);
        if (i < n - 1) await sleep(everyMs);
      }
      return out;
    };
    const strictlyDown = (xs: number[]): boolean => xs.every((v, i) => i === 0 || v < xs[i - 1]!);

    await p2.page.close();
    await expect(p1.tid('pause-overlay')).toBeVisible({ timeout: 8000 });
    await expect(p1.tid('pause-overlay')).toContainText(`Waiting for ${p2.label}`);
    const one = await series(3, 1300);
    expect(strictlyDown(one), `countdown with one phone away, sampled every 1.3 s: ${one.join(', ')}`).toBe(true);

    // A second phone drops while the first is still away.
    await p3.page.close();
    await expect(p1.tid('pause-overlay')).toContainText(p3.label, { timeout: 8000 });
    await expect(p1.tid('pause-overlay')).toContainText(p2.label);
    const two = await series(3, 1300);
    expect(strictlyDown(two), `countdown with two phones away, sampled every 1.3 s: ${two.join(', ')}`).toBe(true);
    await p1.shot('pause-two-away');

    // The first phone comes back (menu -> automatic rejoin). The overlay now waits for the other one only, and keeps ticking.
    const page2 = await p2.ctx.newPage();
    p2.attach(page2);
    await p2.goto('/');
    await p2.tid('screen-game').waitFor({ timeout: 15_000 });
    await expect(p1.tid('pause-overlay')).toBeVisible();
    await expect(p1.tid('pause-overlay')).toContainText(`Waiting for ${p3.label}`);
    await expect(p1.tid('pause-overlay')).not.toContainText(p2.label);
    const afterReturn = await series(3, 1300);
    expect(strictlyDown(afterReturn), `countdown after one returned, sampled every 1.3 s: ${afterReturn.join(', ')}`).toBe(true);
    await expect(p1.tid('pause-room-code')).toHaveText(`ROOM CODE · ${code}`);

    // The last one comes back through the link: everything resumes.
    const page3 = await p3.ctx.newPage();
    p3.attach(page3);
    await p3.goto('/');
    await p3.tid('screen-game').waitFor({ timeout: 15_000 });
    await expect(p1.tid('pause-overlay')).toHaveCount(0, { timeout: 15_000 });
    record('pauseCountdown', { oneAway: one, twoAway: two, afterOneReturned: afterReturn });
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

test('R5.3 (short server, HOLD_MS=6000) an unreclaimed seat sends everyone to the lobby after about 6 s; reopening the app afterwards shows the menu, not a stuck "REJOINING…"', async ({ browser }) => {
  test.setTimeout(90_000);
  const { phones } = await reachGame(browser, 3, { server: 'short' });
  try {
    const [p1, p2, p3] = phones as [Phone, Phone, Phone];
    await waitFrame(p1, (f) => f.phase === 'rally', 15_000);
    const tClose = Date.now();
    await p2.page.close();
    await expect(p1.tid('pause-overlay')).toBeVisible({ timeout: 5000 });
    await expect(p1.tid('pause-overlay')).toContainText(/Seat held for [1-6] s/);
    for (const p of [p1, p3]) await p.tid('screen-lobby').waitFor({ timeout: 15_000 });
    const lobbyAfterMs = Date.now() - tClose;
    for (const p of [p1, p3]) await expect(p.tid('lobby-count')).toHaveText(/^2 \/ 4 · 0 ready/);
    expect(lobbyAfterMs).toBeGreaterThanOrEqual(5_500);
    expect(lobbyAfterMs).toBeLessThanOrEqual(12_000);
    await p1.shot('hold-expiry-short-lobby');

    // The dropped phone reopens the app after its seat is gone: the stored session must not trap it.
    const page = await p2.ctx.newPage();
    p2.attach(page);
    await p2.goto('/');
    // The spec does not say where the player should land. Observed: the app re-joins the room (still in the lobby) as a
    // fresh player, because room:join with a stale token succeeds in the lobby (QA-14). Accept menu or lobby, never the
    // match and never a stuck "REJOINING…".
    await expect(p2.page.locator('[data-testid="btn-play"], [data-testid="screen-lobby"]').first()).toBeVisible({ timeout: 10_000 });
    const landedOn = (await p2.tid('screen-lobby').count()) > 0 ? 'lobby' : 'menu';
    if (landedOn === 'menu') {
      await expect(p2.tid('btn-play')).toHaveText(/^PLAY$/);
      await expect(p2.tid('btn-play')).toBeEnabled();
    } else {
      await expect(p2.tid('lobby-count')).toHaveText(/^3 \/ 4 · 0 ready/);
      await expect(p1.tid('lobby-count')).toHaveText(/^3 \/ 4 · 0 ready/);
    }
    await expect(p2.tid('screen-game')).toHaveCount(0);
    await p2.shot(`hold-expiry-short-reopen-${landedOn}`);
    record('holdExpiryShort', { closeToLobbyMs: lobbyAfterMs, holdMs: 6000, reopenedAppLandedOn: landedOn });
  } finally {
    await closeAll(phones);
  }
});
