/**
 * v2 acceptance a, b, c: the volleyball is its own sprite; the slimes are separate objects; a slime on the floor never scores.
 * Every phone is its own browser context with its own websocket.
 */
import { BALL_RADIUS_MM, PLAYER_RADIUS_MM } from '@mobop/sim';
import { expect, test } from '@playwright/test';
import path from 'node:path';
import { QA_DIR, closeAll, reachGame, record, sleep, waitFrame, type Frame, type Phone } from './support/phone.js';
import { startBot, stopBot } from './support/bot.js';
import { checkScoring } from './support/invariants.js';
import { diskStats, worldToScreen } from './support/rally.js';

test('a: a distinct volleyball sprite is drawn (cream / yellow / purple / ink), not lime Bloop', async ({ browser }) => {
  test.setTimeout(90_000);
  const { phones } = await reachGame(browser, 2, { dpr: 2 });
  try {
    const court = phones[0]!.court!;
    // During the countdown the ball is parked at the serve point: still, on the serving team's phone.
    await waitFrame(phones[0]!, (f) => f.phase === 'countdown' || f.phase === 'rally', 15_000);
    const ids = await Promise.all(phones.map((p) => p.playerId()));
    let best: { phone: Phone; stats: Awaited<ReturnType<typeof diskStats>>; at: { x: number; y: number }; rPx: number; frames: [Frame, Frame]; file: string } | null = null;
    for (let attempt = 0; attempt < 6 && !best; attempt++) {
      for (const p of phones) {
        const rect = court.rects.find((r) => r.playerId === ids[phones.indexOf(p)])!;
        const f0 = await p.frame();
        if (!f0 || f0.phase === 'point' || f0.phase === 'matchEnd') continue;
        const png = await p.page.screenshot();
        const f1 = await p.frame();
        if (!f1 || f1.ball.x < rect.x || f1.ball.x > rect.x + rect.w) continue;
        // keep only shots where the ball was still (countdown or serve hold): position known to < 0.5 mm
        if (Math.hypot(f1.ball.x - f0.ball.x, f1.ball.y - f0.ball.y) > 0.5) continue;
        const scale = 390 / rect.w;
        const at = worldToScreen(rect, 390, 844, f1.ball.x, f1.ball.y);
        const rPx = BALL_RADIUS_MM * scale;
        const stats = await diskStats(p.page, png, at.x, at.y, rPx * 0.85, 2);
        const file = path.join(QA_DIR, `a-volleyball-phone${p.index}.png`);
        await p.page.screenshot({ path: file });
        await p.page.screenshot({ path: path.join(QA_DIR, `a-volleyball-crop-phone${p.index}.png`), clip: { x: Math.max(0, at.x - 70), y: Math.max(0, at.y - 70), width: 140, height: 140 } });
        best = { phone: p, stats, at, rPx, frames: [f0, f1], file };
        break;
      }
      if (!best) await sleep(150);
    }
    expect(best, 'a screenshot taken while the parked ball was on a phone').not.toBeNull();
    const { stats } = best!;
    const share = (k: 'lime' | 'cream' | 'yellow' | 'purple' | 'ink'): number => stats[k] / stats.total;
    record('a.volleyball', {
      phone: best!.phone.label,
      ballScreenCssPx: { x: Number(best!.at.x.toFixed(1)), y: Number(best!.at.y.toFixed(1)), radius: Number(best!.rPx.toFixed(1)) },
      diskPixels: stats,
      shares: { lime: Number(share('lime').toFixed(3)), cream: Number(share('cream').toFixed(3)), yellow: Number(share('yellow').toFixed(3)), purple: Number(share('purple').toFixed(3)), ink: Number(share('ink').toFixed(3)) },
      screenshot: path.relative(QA_DIR, best!.file),
    });
    expect(stats.total, 'pixels examined').toBeGreaterThan(500);
    expect(share('lime'), 'lime (Bloop) share inside the ball disk').toBeLessThan(0.02);
    expect(share('cream'), 'volleyball cream panels').toBeGreaterThan(0.2);
    expect(share('yellow'), 'volleyball sunny stripe').toBeGreaterThan(0.05);
    expect(share('cream') + share('yellow') + share('purple') + share('ink'), 'share of the disk in volleyball colours').toBeGreaterThan(0.6);
  } finally {
    await closeAll(phones);
  }
});

test('b: players and ball are separate objects (4 phones): one slime per phone, independent of frame.ball', async ({ browser }) => {
  test.setTimeout(90_000);
  const { phones } = await reachGame(browser, 4, { dpr: 1 });
  try {
    const court = phones[0]!.court!;
    const ids = await Promise.all(phones.map((p) => p.playerId()));
    const idOfSlot = court.rects.map((r) => r.playerId);
    const phoneOf = (id: string): Phone => phones[ids.indexOf(id)]!;
    const frames = async (): Promise<Frame[]> => (await Promise.all(phones.map((p) => p.frame()))).filter((f): f is Frame => f !== null);

    // Start spots: every slime stands on the floor at the centre of its own phone; the ball is not one of them.
    await waitFrame(phones[0]!, (f) => f.phase === 'countdown' || f.phase === 'rally', 15_000);
    const f0 = await frames();
    expect(f0).toHaveLength(4);
    for (const f of f0) {
      expect(f.players, 'one entry per phone').toHaveLength(4);
      expect(f.players.map((p) => p.id)).toEqual(idOfSlot);
      f.players.forEach((p, i) => {
        const r = court.rects[i]!;
        expect(p.team, `slime ${i} team`).toBe(r.team);
        expect(p.x, `slime ${i} inside its own phone`).toBeGreaterThanOrEqual(r.x + PLAYER_RADIUS_MM - 0.01);
        expect(p.x).toBeLessThanOrEqual(r.x + r.w - PLAYER_RADIUS_MM + 0.01);
        expect(p.y + PLAYER_RADIUS_MM, `slime ${i} stands on the floor`).toBeCloseTo(court.floorY, 0);
        expect(Math.hypot(p.x - f.ball.x, p.y - f.ball.y), `slime ${i} is not the ball`).toBeGreaterThan(PLAYER_RADIUS_MM);
      });
    }

    // In the serve hold the ball hangs still. A swipe on one phone moves exactly that phone's slime, on every phone's screen.
    await waitFrame(phones[0]!, (f) => f.phase === 'rally', 15_000);
    const before = await frames();
    const ball0 = before[0]!.ball;
    for (const f of before) expect(f.ball.vx === 0 && f.ball.vy === 0, 'ball hangs in the serve hold').toBe(true);
    // pick a slime that is not under the ball
    const mover = idOfSlot.find((id) => Math.abs(before[0]!.players.find((p) => p.id === id)!.x - ball0.x) > 25)!;
    await phoneOf(mover).swipe(-300, 0); // power 0.52 (v2.2 range 80..500 mm/s): a ~100 mm glide
    await sleep(500);
    const after = await frames();
    const stillHeld = after.every((f) => f.ball.vx === 0 && f.ball.vy === 0 && f.phase === 'rally');
    const moves = idOfSlot.map((id) => {
      const dxs = after.map((f, k) => f.players.find((p) => p.id === id)!.x - before[k]!.players.find((p) => p.id === id)!.x);
      return { id, dxs };
    });
    record('b.players', {
      moverPhone: phoneOf(mover).label,
      ballBefore: ball0,
      ballAfterOnEachPhone: after.map((f) => f.ball),
      ballStillInHold: stillHeld,
      slimeDxOnEachPhone: moves.map((m) => ({ phone: phoneOf(m.id).label, dxs: m.dxs.map((d) => Number(d.toFixed(2))) })),
    });
    if (stillHeld) {
      for (const f of after) {
        expect(f.ball.x, 'ball did not move when a slime moved').toBeCloseTo(ball0.x, 3);
        expect(f.ball.y).toBeCloseTo(ball0.y, 3);
      }
    }
    for (const m of moves) {
      for (const dx of m.dxs) {
        if (m.id === mover) expect(dx, 'the swiped slime moved left on every phone').toBeLessThan(-3);
        else expect(Math.abs(dx), 'other slimes did not move').toBeLessThan(0.5);
      }
    }
    // All four phones agree on every slime's position (same sim state).
    for (const id of idOfSlot) {
      const xs = after.map((f) => f.players.find((p) => p.id === id)!.x);
      expect(Math.max(...xs) - Math.min(...xs), `phones agree about slime ${id.slice(0, 4)} (mm)`).toBeLessThan(2);
    }
    for (const p of phones) await p.shot('b-players');
  } finally {
    await closeAll(phones);
  }
});

test('c: a slime touching the floor never scores (hop spam while the ball is in the air; point only after a ball-floor event)', async ({ browser }) => {
  test.setTimeout(120_000);
  const { phones } = await reachGame(browser, 2, { dpr: 1 });
  try {
    const [p1, p2] = phones as [Phone, Phone];
    // c1: from the first countdown frame until the ball is released, all slimes rest on the floor, the ball is in the air, the score stays 0-0.
    const tStart = Date.now();
    const rest: { t: number; score: string; slimesOnGround: boolean; ballInAir: boolean; ballStill: boolean; phase: string }[] = [];
    let releasedAt: number | null = null;
    while (Date.now() - tStart < 15_000) {
      const fs = await Promise.all(phones.map((p) => p.frame()));
      const f = fs[0];
      if (f) {
        const court = p1.court!;
        const s = {
          t: Date.now(),
          score: f.score.join('-'),
          slimesOnGround: f.players.every((p) => p.onGround && Math.abs(p.y + PLAYER_RADIUS_MM - court.floorY) < 0.5),
          ballInAir: f.ball.y + BALL_RADIUS_MM < court.floorY - 10,
          ballStill: f.ball.vx === 0 && f.ball.vy === 0,
          phase: f.phase,
        };
        rest.push(s);
        if ((f.phase === 'rally' && !s.ballStill) || f.phase === 'point') {
          releasedAt = s.t;
          break;
        }
      }
      await sleep(50);
    }
    const parked = rest.filter((s) => s.ballStill && (s.phase === 'countdown' || s.phase === 'rally'));
    const firstParked = parked[0]?.t ?? Date.now();
    const parkedSeconds = ((releasedAt ?? Date.now()) - firstParked) / 1000;
    record('c1.parkedBall', {
      parkedSeconds: Number(parkedSeconds.toFixed(2)),
      samples: rest.length,
      allSlimesOnFloor: rest.filter((s) => s.ballStill).every((s) => s.slimesOnGround),
      scoreValues: [...new Set(rest.map((s) => s.score))],
      note: 'the product holds a still ball in the air for 3 s countdown + 1.5 s serve hold only; longer holds do not exist (see report)',
    });
    expect(rest.filter((s) => s.ballStill).every((s) => s.slimesOnGround && s.ballInAir), 'slimes on the floor, ball in the air, whole time').toBe(true);
    expect([...new Set(rest.map((s) => s.score))], 'score unchanged while the ball is parked').toEqual(['0-0']);
    expect(parkedSeconds, 'seconds the ball was parked in the air with all slimes on the floor').toBeGreaterThanOrEqual(3.5);

    // c2: both players hop on the floor again and again (small up-swipes) until the first ball landing and the point pause are over.
    // Hop while drifting toward the outer wall, away from the serve spot, so the slimes don't juggle the ball forever
    // (hopping straight up under it keeps it in the air, which is legitimate play, not what this test measures).
    const hopper = async (p: Phone): Promise<void> => {
      const away = p === p1 ? -1 : 1;
      while (!stopHop) {
        // v2.1: a swipe in the air is an air boost/steer, not a hop, so hop again only once the slime has landed.
        const grounded = await p.page
          .evaluate(() => (window as unknown as { __mobop?: { localPlayer(): { onGround: boolean } | null } }).__mobop?.localPlayer()?.onGround ?? false)
          .catch(() => false);
        if (grounded) {
          // v2.2: ~100 mm/s at ~70 deg up = power 0.05, impulse 218 mm/s: a launch of ~205 mm/s up (~19 mm high, 0.37 s) and ~75 mm/s sideways
          await p.swipe(away * 35, -95).catch(() => undefined);
          await sleep(230);
        } else {
          await sleep(30);
        }
      }
    };
    let stopHop = false;
    const hoppers = [hopper(p1), hopper(p2)];
    const t0 = Date.now();
    while (Date.now() - t0 < 60_000 && !(p1.simEvents().some((e) => e.ev.type === 'floor') && p1.simEvents().some((e) => e.ev.type === 'serve' && e.t > (p1.simEvents().find((x) => x.ev.type === 'floor')?.t ?? Infinity)))) await sleep(200);
    stopHop = true;
    await Promise.all(hoppers);
    const ev = p1.simEvents();
    const firstFloorTick = ev.find((e) => e.ev.type === 'floor')?.tick ?? Infinity;
    // every slime landing during the hop window (before and after the first ball landing)
    void firstFloorTick;
    const landsBefore = ev.filter((e) => e.ev.type === 'land');
    const landsByPlayer = new Map<string, number>();
    for (const l of landsBefore) landsByPlayer.set(l.ev.playerId as string, (landsByPlayer.get(l.ev.playerId as string) ?? 0) + 1);
    const rep = checkScoring(ev, p1.court!);
    const scoreAtFirstFloor = ev.find((e) => e.ev.type === 'point')?.ev.score;
    record('c2.hopSpam', {
      slimeLandingsBeforeFirstBallLanding: landsBefore.length,
      landingsPerSlime: [...landsByPlayer.values()],
      pointEvents: rep.points,
      floorEvents: rep.floors,
      scoreAfterFirstLanding: scoreAtFirstFloor,
      scoring: rep,
    });
    expect(landsBefore.length, 'slime floor landings during the hop window').toBeGreaterThanOrEqual(6);
    expect(rep.pointsWithoutFloor, 'every point has a ball-floor event on the same tick').toBe(0);
    expect(rep.floorsWithoutPoint).toBe(0);
    expect(rep.wrongScorer).toBe(0);
    expect(rep.wrongSide).toBe(0);
    expect(rep.doublePoints).toBe(0);
    expect(rep.badScoreSteps).toBe(0);
    expect(scoreAtFirstFloor, 'first point is exactly 1-0 or 0-1 despite many slime landings').toBeTruthy();
    const total = (scoreAtFirstFloor as [number, number]).reduce((a, b) => a + b, 0);
    expect(total).toBe(1);
    for (const p of phones) await p.shot('c-after-hops');
  } finally {
    await closeAll(phones);
  }
});

test('c3: the bots keep the ball in the air for a long rally while their slimes land again and again; no point until the ball hits the floor', async ({ browser }) => {
  test.setTimeout(150_000);
  const { phones } = await reachGame(browser, 2, { dpr: 1 });
  try {
    for (const p of phones) await startBot(p, { miss: 0 });
    const t0 = Date.now();
    const rallies = (): { seconds: number; swipes: number }[] => {
      const ev = phones[0]!.simEvents();
      const out: { seconds: number; swipes: number }[] = [];
      let start: number | null = null;
      for (const e of ev) {
        if (e.ev.type === 'serve') start = e.tick;
        else if (e.ev.type === 'floor' && start !== null) {
          out.push({ seconds: (e.tick - start) / 60, swipes: ev.filter((x) => x.ev.type === 'hit' && x.tick > start! && x.tick < e.tick).length });
          start = null;
        }
      }
      return out;
    };
    while (Date.now() - t0 < 100_000 && !rallies().some((r) => r.seconds >= 7)) await sleep(500);
    for (const p of phones) await stopBot(p);
    const ev = phones[0]!.simEvents();
    const rep = checkScoring(ev, phones[0]!.court!);
    const longest = rallies().reduce((a, b) => (b.seconds > a.seconds ? b : a), { seconds: 0, swipes: 0 });
    // within the longest rally: slime landings (floor touches by slimes) and score steady
    record('c3.longRally', { rallies: rallies().map((r) => ({ seconds: Number(r.seconds.toFixed(1)), hits: r.swipes })), longestSeconds: Number(longest.seconds.toFixed(1)), longestHits: longest.swipes, slimeLandEvents: ev.filter((e) => e.ev.type === 'land').length, scoring: rep });
    expect(longest.seconds, 'longest rally with the ball in the air (s), includes the 1.5 s serve hold').toBeGreaterThanOrEqual(5);
    expect(rep.pointsWithoutFloor).toBe(0);
    expect(rep.floorsWithoutPoint).toBe(0);
    expect(rep.wrongScorer).toBe(0);
    expect(rep.badScoreSteps).toBe(0);
    expect(ev.filter((e) => e.ev.type === 'land').length, 'slimes did land on the floor during play').toBeGreaterThan(0);
    for (const p of phones) await p.shot('c3-long-rally');
  } finally {
    await closeAll(phones);
  }
});
