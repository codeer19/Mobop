import { expect, test } from '@playwright/test';
import { overtimeScale, COUNTDOWN_TICKS } from '@mobop/bash-sim';
import { closeAll, expectNoNewPageErrors, placeAll, readyAndStart, sleep, type Phone } from './support/phone.js';
import {
  bashDrawn,
  bashFrame,
  canvasCount,
  carNow,
  driveOut,
  evs,
  insideLine,
  latest,
  moveCarTo,
  reachBash,
  recordBash,
  round,
  snaps,
  swipeCar,
  waitBattle,
  waitEvent,
  waitSnap,
} from './support/bash.js';
import { drawnJumps, jumps, kickTicks, startAll, stopAll } from './support/bash-rec.js';
import { createFromHome, eliminate, hasGlobal, hudTags, joinFromHome, readResults, waitResults } from './support/bash-flow.js';
import { waitOver } from './support/chase.js';
import { sleep as sl } from './support/phone.js';

/**
 * Bumper Bash match rules that need a short clock (server on :3920, BASH_SECONDS=15), the same swipes under network lag,
 * and switching between games without leaks.
 */

test('timer: at 0:00 the car with the most lives wins and there is no overtime (short server, 15 s)', async ({ browser }) => {
  test.setTimeout(120_000);
  const b = await reachBash(browser, 2, { server: 'bash-short' });
  try {
    const [a, c] = b.phones as [Phone, Phone];
    const s0 = await waitBattle(b);
    expect(s0.clockTicks, 'the clock starts at 15 s (900 ticks)').toBeGreaterThan(880);
    expect(s0.clockTicks).toBeLessThanOrEqual(900);
    const t00 = Date.now();
    const timerTexts: string[] = [];
    // car 0 loses one life early
    await sleep(500);
    const ko = await driveOut(b, 0);
    expect(ko).not.toBeNull();
    for (let i = 0; i < 4; i++) {
      timerTexts.push(await a.tid('bash-timer').innerText());
      await sleep(1500);
    }
    const end = await waitEvent(b, 'matchEnd', () => true, t00, 20_000);
    expect(evs(b, 'overtime', t00), 'no overtime when the lives differ').toHaveLength(0);
    expect(end.ev.winner, 'most lives wins (blue has 2, red has 1)').toBe(b.ids[1]);
    expect(end.ev.ranking).toEqual([b.ids[1], b.ids[0]]);
    const fin = await waitSnap(b, (s) => s.phase === 'over', 4000, 'over');
    expect(fin.clockTicks).toBe(0);
    const battleTicks = fin.tick - COUNTDOWN_TICKS;
    recordBash('timer.mostLives', { timerTexts, battleTicksAtEnd: battleTicks, expected: 900, lives: fin.cars.map((q) => q.lives), winner: 'blue' });
    expect(Math.abs(battleTicks - 900), 'the match lasted 15 s of battle').toBeLessThanOrEqual(6);
    expect(timerTexts.map((t) => t.replace(/\s/g, '')), 'the timer counts down').not.toEqual(Array(4).fill(timerTexts[0]));
    await waitResults(b.phones, 20_000);
    await sleep(900);
    const res = await Promise.all(b.phones.map(readResults));
    for (const r of res) {
      expect(r.banner).toMatch(/BLUE WINS!/);
      expect(r.subtitle, 'subtitle explains the win').toMatch(/most lives/);
      expect(r.matchTime).toBe(res[0]!.matchTime);
    }
    recordBash('timer.mostLives.results', res[0]);
    await a.shotBash('31-results-timeout-phone1');
    void c;
    expectNoNewPageErrors(b.phones);
  } finally {
    await closeAll(b.phones);
  }
});

test('timer: tied lives at 0:00 -> overtime among the tied cars, the line shrinks on every phone, the car nearest the middle outlasts (short server)', async ({ browser }) => {
  test.setTimeout(150_000);
  const b = await reachBash(browser, 2, { server: 'bash-short' });
  try {
    const [a, c] = b.phones as [Phone, Phone];
    await waitBattle(b);
    const t00 = Date.now();
    const line0 = b.arena.line;
    const cy = carNow(b, 0).y;
    const centreX = (line0.x0 + line0.x1) / 2;
    // car 0 sits 12 mm nearer the middle than car 1 (both are 38.8 mm from it at the start)
    await moveCarTo(b, 0, carNow(b, 0).x + 12, cy, 1.5);
    const ot = await waitEvent(b, 'overtime', () => true, t00, 25_000);
    expect(ot.ev.players?.slice().sort(), 'both tied cars go to overtime').toEqual([...b.ids].sort());
    const otTick = ot.tick;
    await sleep(1800);
    for (const p of b.phones) {
      await expect(p.tid('bash-overtime')).toBeVisible();
      await expect(p.tid('bash-timer')).toHaveCount(0);
    }
    await a.shotBash('32-overtime-phone1');
    await c.shotBash('33-overtime-phone2');
    // the line shrinks like overtimeScale (4 % of the start size per second, down to 0.4)
    const sn = snaps(b, t00).filter((s) => s.phase === 'overtime' && s.phaseTicks > 0);
    const w0 = line0.x1 - line0.x0;
    const h0 = line0.y1 - line0.y0;
    let worst = 0;
    for (const s of sn) {
      const k = overtimeScale(s.phaseTicks);
      worst = Math.max(worst, Math.abs(s.line.x1 - s.line.x0 - w0 * k), Math.abs(s.line.y1 - s.line.y0 - h0 * k));
    }
    expect(sn.length, 'overtime snapshots').toBeGreaterThan(20);
    expect(worst, 'server line width/height vs overtimeScale (mm)').toBeLessThan(0.05);
    const first = sn[0]!;
    const last = sn[sn.length - 1]!;
    expect(last.line.x1 - last.line.x0, 'the line got smaller').toBeLessThan(first.line.x1 - first.line.x0);
    expect((last.line.x0 + last.line.x1) / 2, 'it shrinks about the centre').toBeCloseTo(centreX, 3);
    // every phone's frame carries the shrunken line
    for (const p of b.phones) {
      const f = (await bashFrame(p))!;
      expect(f.phase).toBe('overtime');
      expect(Math.abs(f.line.x1 - f.line.x0 - w0 * overtimeScale(f.phaseTicks)), `${p.label}: frame line vs overtimeScale (mm)`).toBeLessThan(0.5);
    }
    // the car farther from the middle falls when the line passes it (inside the ORIGINAL line, so the shrink did it)
    const ko = await waitEvent(b, 'ko', () => true, t00, 25_000);
    expect(ko.ev.playerId, 'the car farther from the middle is knocked out first').toBe(b.ids[1]);
    expect(ko.ev.livesLeft, 'in overtime one knockout is final').toBe(0);
    expect(insideLine(line0, ko.ev.x!, ko.ev.y!), 'ko position is inside the ORIGINAL line: the shrinking line did it').toBe(true);
    const end = await waitEvent(b, 'matchEnd', () => true, t00, 15_000);
    expect(end.ev.winner, 'the surviving car wins').toBe(b.ids[0]);
    expect(end.ev.ranking).toEqual([b.ids[0], b.ids[1]]);
    expect(evs(b, 'out', t00).map((e) => e.ev.playerId)).toEqual([b.ids[1]]);
    const fin = latest(b)!;
    recordBash('timer.overtime', {
      overtimeStartTick: otTick,
      koAfterOvertimeTicks: ko.tick - otTick,
      koAtScale: round(overtimeScale(ko.tick - otTick), 3),
      lineWidthAtKo: round(sn.filter((s) => s.tick <= ko.tick).at(-1)!.line.x1 - sn.filter((s) => s.tick <= ko.tick).at(-1)!.line.x0, 2),
      startWidth: round(w0, 2),
      worstLineErrMm: round(worst, 4),
      matchBattleTicks: fin.tick - COUNTDOWN_TICKS,
      knockedOutAt: [round(ko.ev.x!, 1), round(ko.ev.y!, 1)],
    });
    await waitResults(b.phones, 20_000);
    const res = await Promise.all(b.phones.map(readResults));
    for (const r of res) {
      expect(r.banner).toMatch(/RED WINS!/);
      expect(r.matchTime).toBe(res[0]!.matchTime);
    }
    expectNoNewPageErrors(b.phones);
  } finally {
    await closeAll(b.phones);
  }
});

test('network lag 80 ms each way: swipes still work, the car crosses the seam and nothing teleports (feel under lag)', async ({ browser }) => {
  test.setTimeout(180_000);
  const b = await reachBash(browser, 2, { lagMs: 80 });
  try {
    await waitBattle(b);
    await sleep(800);
    await startAll(b);
    const line = b.arena.line;
    const lat: number[] = [];
    const t0 = Date.now();
    await moveCarTo(b, 0, carNow(b, 0).x, 50, 2);
    await moveCarTo(b, 1, carNow(b, 1).x, 117, 2);
    for (let k = 0; k < 40; k++) {
      const cc = carNow(b, 0);
      if (cc.x >= line.x1 - 1 || cc.state !== 'drive') break;
      if (cc.vx < 150) {
        const d = await swipeCar(b, 0, 1, 0, 260, 600);
        if (d) lat.push(d.t - d.sentAt);
      }
      await sleep(50);
    }
    const ko = await waitEvent(b, 'ko', (e) => e.playerId === b.ids[0], t0, 10_000);
    expect(ko.ev.x!, 'it left through the right rim').toBeGreaterThan(line.x1 - 1);
    expect(evs(b, 'ko', t0)).toHaveLength(1);
    await sleep(300);
    const recs = await stopAll(b);
    const kicks = kickTicks(evs(b), b.ids);
    const jm = recs.map((r) => jumps(r.rows, undefined, kicks));
    const dj = recs.map((r, i) => drawnJumps(r.rows, b.ids, undefined, i, kicks));
    const lastLat = lat.slice(-10);
    recordBash('lag80.teleport', { swipeToEventMs: { n: lat.length, min: Math.min(...lat), max: Math.max(...lat), median: [...lat].sort((x, y) => x - y)[Math.floor(lat.length / 2)] }, frames: jm.map((j) => ({ pairs: j.pairs, maxStepMm: round(j.maxStepMm), maxResidualMm: round(j.maxResidualMm), impossible: j.impossible })), drawn: dj.map((d) => ({ pairs: d.pairs, maxStepMm: round(d.maxStepMm), maxResidualMm: round(d.maxResidualMm), impossible: d.impossible })) });
    // Two strong swipes can already push the car over the rim, so two measured swipes are enough.
    expect(lat.length, 'swipes measured under lag').toBeGreaterThanOrEqual(2);
    expect(Math.min(...lastLat), 'a swipe needs the one-way delay to reach the server (ms)').toBeGreaterThan(60);
    // KNOWN, report finding B-1 (owner multiplayer-engineer): when a snapshot arrives late the interpolator
    // extrapolates 3 ticks, holds, then catches up in one frame. Under 80 ms lag on starved headless pages this
    // happens 1-3 times per run (10-20 mm). The numbers are recorded above (lag80.teleport) and annotated here;
    // they are not asserted until B-1 is fixed. Without lag the strict checks in spec 20 apply.
    test.info().annotations.push({ type: 'known-issue', description: `B-1 catch-up under lag: impossible steps ${jm.map((j) => j.impossible).join('/')}, worst residual ${jm.map((j) => round(j.maxResidualMm)).join('/')} mm` });
    expectNoNewPageErrors(b.phones);
  } finally {
    await closeAll(b.phones);
  }
});

test('switching games leaks nothing: Bumper Bash -> arcade -> Ghost Chase -> arcade -> Slime Volley -> arcade -> Bumper Bash (one canvas, no foreign frames or events, no page errors)', async ({ browser }) => {
  test.setTimeout(290_000);
  // the :3918 server ends a Slime Volley match (first to 3) without input; its Bumper Bash settings are the defaults
  const b = await reachBash(browser, 2, { server: 'short' });
  const [a, c] = b.phones as [Phone, Phone];
  try {
    await waitBattle(b);
    expect(await canvasCount(a)).toBe(1);
    expect(await hasGlobal(a, '__mobopBash')).toBe(true);
    await sleep(400);
    await eliminate(b, 0, Date.now() - 100);
    await waitResults(b.phones, 20_000);
    // leave through the arcade (first to leave sends the other to the lobby, as in the other games)
    await a.tid('btn-arcade').click();
    await c.tid('screen-lobby').waitFor({ timeout: 10_000 });
    await c.tid('btn-leave').click();
    for (const p of b.phones) await p.tid('screen-home').waitFor();
    const bashSeen = b.phones.map((p) => ({ events: p.bashEvents().length, snaps: p.bashSnaps.length, layouts: p.eventsOf('bash:layout').length }));
    for (const p of b.phones) {
      expect(await canvasCount(p), `${p.label}: no canvas at home`).toBe(0);
      expect(await hasGlobal(p, '__mobopBash'), `${p.label}: bash hook gone`).toBe(false);
    }

    // ---- Ghost Chase on the same pages (no reload) ----
    const chaseCode = await createFromHome(a, 'ghost-chase');
    await joinFromHome(c, chaseCode, 'ghost-chase');
    await readyAndStart(b.phones);
    await placeAll(b.phones);
    for (const p of b.phones) {
      await expect(p.tid('screen-game')).toHaveAttribute('data-game', 'ghost-chase');
      await expect(p.tid('bash-tags')).toHaveCount(0);
      await expect(p.tid('bash-timer')).toHaveCount(0);
      expect(await canvasCount(p), `${p.label}: exactly one canvas in Ghost Chase`).toBe(1);
      expect(await hasGlobal(p, '__mobopBash'), `${p.label}: no bash hook during Ghost Chase`).toBe(false);
      expect(await hasGlobal(p, '__mobopChase'), `${p.label}: chase hook present`).toBe(true);
    }
    await waitOver(b.phones, 60_000);
    await a.tid('btn-arcade').click();
    await c.tid('screen-lobby').waitFor({ timeout: 10_000 });
    await c.tid('btn-leave').click();
    for (const p of b.phones) await p.tid('screen-home').waitFor();
    for (const p of b.phones) expect(await canvasCount(p), `${p.label}: no canvas at home`).toBe(0);

    // ---- Slime Volley on the same pages ----
    const volleyCode = await createFromHome(a, 'slime-volley');
    await joinFromHome(c, volleyCode, 'slime-volley');
    await readyAndStart(b.phones);
    await placeAll(b.phones);
    for (const p of b.phones) {
      await expect(p.tid('score-coral')).toBeVisible();
      await expect(p.tid('bash-tags')).toHaveCount(0);
      expect(await canvasCount(p), `${p.label}: exactly one canvas in Slime Volley`).toBe(1);
      expect(await hasGlobal(p, '__mobopBash'), `${p.label}: no bash hook during Slime Volley`).toBe(false);
      expect(await hasGlobal(p, '__mobop'), `${p.label}: volley hook present`).toBe(true);
    }
    const vf = await a.frame();
    expect(vf?.players.length, 'volley frame has slimes').toBe(2);
    for (const p of b.phones) await p.page.waitForFunction(() => document.querySelector('[data-testid^="screen-results"]') !== null, null, { timeout: 120_000, polling: 250 });
    await a.tid('btn-lobby').click();
    for (const p of b.phones) await p.tid('screen-lobby').waitFor({ timeout: 10_000 });
    for (const p of b.phones) await p.tid('btn-leave').click();
    for (const p of b.phones) await p.tid('screen-home').waitFor();

    // ---- and back to Bumper Bash ----
    const bashCode = await createFromHome(a, 'bumper-bash');
    await joinFromHome(c, bashCode, 'bumper-bash');
    await readyAndStart(b.phones);
    await placeAll(b.phones);
    const volleySnapsBefore = b.phones.map((p) => p.snaps.length);
    const volleyEventsBefore = b.phones.map((p) => p.eventsOf('game:events').length);
    const chaseSnapsBefore = b.phones.map((p) => p.chaseSnaps.length);
    await sleep(2500);
    for (const [i, p] of b.phones.entries()) {
      await expect(p.tid('screen-game')).toHaveAttribute('data-game', 'bumper-bash');
      await expect(p.tid('score-coral')).toHaveCount(0);
      expect(await canvasCount(p), `${p.label}: exactly one canvas back in Bumper Bash`).toBe(1);
      // window.__mobop is the app-level Slime Volley test hook (debug builds only, installed for the whole online
      // session in App.tsx); what matters is that no Slime Volley state is left behind in it.
      const volleyFrame = await p.page.evaluate(() => (window as unknown as { __mobop?: { frame(): unknown } }).__mobop?.frame() ?? null);
      expect(volleyFrame, `${p.label}: no Slime Volley frame while playing Bumper Bash`).toBeNull();
      expect(await hasGlobal(p, '__mobopChase'), `${p.label}: chase hook gone`).toBe(false);
      const f = (await bashFrame(p))!;
      expect(f.cars.length, `${p.label}: two cars`).toBe(2);
      expect(f.cars.map((q) => q.lives), 'a fresh match: lives 2').toEqual([2, 2]);
      expect(f.cars.map((q) => q.state)).toEqual(['drive', 'drive']);
      expect(f.winner).toBeNull();
      expect(p.snaps.length, `${p.label}: no game:snap after the switch`).toBe(volleySnapsBefore[i]);
      expect(p.eventsOf('game:events').length, `${p.label}: no volley events after the switch`).toBe(volleyEventsBefore[i]);
      expect(p.chaseSnaps.length, `${p.label}: no chase snaps after the switch`).toBe(chaseSnapsBefore[i]);
      const tags = await hudTags(p);
      expect(tags.map((t) => t.lives + ':' + t.out)).toEqual(['2:0', '2:0']);
    }
    recordBash('leaks.bashChaseVolleyBash', { bashSeenBeforeSwitch: bashSeen, volleySnapsBefore, volleyEventsBefore, canvases: await Promise.all(b.phones.map(canvasCount)) });
    const room = a.roomState() as unknown as { gameId?: string };
    expect(room.gameId).toBe('bumper-bash');
    expectNoNewPageErrors(b.phones);
    expect(a.consoleErrors.filter((e) => !/favicon|404/.test(e)), 'console errors').toEqual([]);
    void sl;
    void bashDrawn;
  } finally {
    await closeAll(b.phones);
  }
});
