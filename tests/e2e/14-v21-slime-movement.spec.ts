/**
 * v2.1 slime movement (gameplay-rules.md "Control: swipe", docs/decisions/0006):
 *  T6  a slime driven hard toward the net never crosses the net plane (full-height wall), on every phone, every sampled frame;
 *  T7  in 2v2 the outer Coral slime glides from its own phone onto its teammate's phone and is drawn there;
 *  T12 all phones agree on every slime's position at the same sim tick; a real tap moves the slime by 0 mm;
 *      all slimes have the same radius on screen (one constant).
 * Every phone is its own browser context; the production-rules server with first-to-99 (port 3919) keeps matches from ending.
 * Inputs: the debug-hook swipe (same path as a finger) and real CDP touch swipes / taps (support/touch.ts).
 */
import { GROUND_FRICTION, IMPULSE_MAX, IMPULSE_MIN, PLAYER_RADIUS_MM, SWIPE_MAX_SPEED, SWIPE_MIN_SPEED } from '@mobop/sim';
import { expect, test, type Page } from '@playwright/test';
import { QA_DIR, closeAll, reachGame, record, sleep, waitFrame, type Court, type Phone } from './support/phone.js';
import { startFrames, stopFrames, type FrameRec } from './support/frames.js';
import { worldToScreen } from './support/rally.js';
import { realSwipe, realTap } from './support/touch.js';

const R = PLAYER_RADIUS_MM;

/** Real finger path across the phone, CSS px at 390x844: dir +1 toward the right edge, -1 toward the left; `lift` adds an upward part. */
function fingerPath(dir: 1 | -1, lift: number): { from: { x: number; y: number }; to: { x: number; y: number } } {
  const from = { x: dir === 1 ? 60 : 330, y: 650 };
  return { from, to: { x: dir === 1 ? 330 : 60, y: 650 - lift } };
}

test('T6: slimes driven hard into the net never cross the net plane (full-height wall), on every phone', async ({ browser }) => {
  test.setTimeout(150_000);
  const { phones } = await reachGame(browser, 4, { dpr: 1, server: 'long' });
  try {
    const court = phones[0]!.court as Court;
    await waitFrame(phones[0]!, (f) => f.phase === 'rally', 20_000);
    await Promise.all(phones.map(startFrames));
    const until = Date.now() + 9_000;
    // Hook swipes cycle through: strong push along the floor, a near-vertical jump, a diagonal jump. The outer players also use
    // real finger swipes (a fast one, 50 ms), as many as the touch path allows.
    // (all above SWIPE_MAX_SPEED = 500 mm/s: power 1)
    const HOOK: [number, number][] = [[550, 0], [170, -520], [520, -320]];
    let realSwipes = 0;
    await Promise.all(
      phones.map(async (p, i) => {
        const dir: 1 | -1 = court.rects[i]!.team === 0 ? 1 : -1;
        let k = 0;
        while (Date.now() < until) {
          k++;
          if ((i === 0 || i === 3) && k % 3 === 0) {
            const path = fingerPath(dir, k % 2 === 0 ? 0 : 230);
            await realSwipe(p, path.from, path.to, 50, 4);
            realSwipes++;
          } else {
            const [vx, vy] = HOOK[k % HOOK.length]!;
            await p.swipe(dir * vx, vy);
          }
          await sleep(110);
        }
      }),
    );
    const recs: FrameRec[][] = await Promise.all(phones.map(stopFrames));

    const hi = [court.netX - court.netHalfWidth - R, court.netX + court.netHalfWidth + R];
    const worst = court.rects.map(() => ({ maxReach: -Infinity, samples: 0, violations: 0, worstOver: 0, atWallInAir: 0, atWallAboveNetTop: 0 }));
    let drawnViolations = 0;
    let drawnSamples = 0;
    let drawnMaxOver = 0;
    recs.forEach((rec, phoneIdx) => {
      for (const s of rec) {
        s.slimes.forEach((sl, i) => {
          const team = court.rects[i]!.team;
          // distance the slime's edge is past the net plane (positive = crossed)
          const over = team === 0 ? sl.x + R - court.netX : court.netX - (sl.x - R);
          const w = worst[i]!;
          w.samples++;
          w.worstOver = Math.max(w.worstOver, over);
          if (over > 1e-6) w.violations++;
          w.maxReach = Math.max(w.maxReach, team === 0 ? sl.x : court.width - sl.x);
          const atWall = Math.abs(sl.x - hi[team]!) < 1.5;
          if (atWall && sl.y < court.floorY - R - 15) w.atWallInAir++;
          if (atWall && sl.y + R < court.netTopY) w.atWallAboveNetTop++;
        });
        if (s.drawn) {
          drawnSamples++;
          const team = court.rects[phoneIdx]!.team;
          const over = team === 0 ? s.drawn.x + R - court.netX : court.netX - (s.drawn.x - R);
          drawnMaxOver = Math.max(drawnMaxOver, over);
          if (over > 1e-6) drawnViolations++;
        }
      }
    });
    record('T6.netWall', {
      realTouchSwipes: realSwipes,
      netX: court.netX,
      netHalfWidth: court.netHalfWidth,
      slimeWallX: { coral: hi[0], cyan: hi[1] },
      perSlime: worst.map((w, i) => ({
        slot: i + 1,
        team: court.rects[i]!.team,
        samplesAllPhones: w.samples,
        framesCrossingNetPlane: w.violations,
        maxMmPastNetPlane: Number(w.worstOver.toFixed(4)),
        framesInAirAtWall: w.atWallInAir,
        framesAboveNetTopAtWall: w.atWallAboveNetTop,
      })),
      drawnLocalSamples: drawnSamples,
      drawnLocalMaxMmPastNetPlane: Number(drawnMaxOver.toFixed(4)),
    });
    expect(realSwipes, 'real finger swipes were sent').toBeGreaterThanOrEqual(4);
    worst.forEach((w, i) => {
      const tag = `slime ${i + 1} (${court.rects[i]!.team === 0 ? 'coral' : 'cyan'})`;
      // sampling-density precondition, not a product rule: 4 software-rendered pages give 9-12 rows/s each, i.e. 350-430 rows here
      expect(w.samples, `${tag}: frames recorded (all phones)`).toBeGreaterThan(250);
      expect(w.violations, `${tag}: frames with the slime past the net plane (max ${w.worstOver.toFixed(3)} mm)`).toBe(0);
      expect(w.atWallInAir, `${tag}: it really was pressed against the wall in the air`).toBeGreaterThan(0);
    });
    expect(
      worst.reduce((s, w) => s + w.atWallAboveNetTop, 0),
      'some slime was against the wall ABOVE the net top (the wall is full height)',
    ).toBeGreaterThan(0);
    expect(drawnSamples, 'locally drawn (predicted) slime samples').toBeGreaterThan(200);
    expect(drawnViolations, `drawn (predicted) local slime past the net plane (max ${drawnMaxOver.toFixed(3)} mm)`).toBe(0);
  } finally {
    await closeAll(phones);
  }
});

/** Share of pixels inside a disk (CSS px) that differ clearly between two PNG screenshots. */
async function diffShare(page: Page, a: Buffer, b: Buffer, cx: number, cy: number, r: number): Promise<number> {
  return page.evaluate(
    async ([da, db, x0, y0, rr]) => {
      const load = async (data: string): Promise<ImageData> => {
        const img = new Image();
        img.src = `data:image/png;base64,${data}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const g = c.getContext('2d', { willReadFrequently: true })!;
        g.drawImage(img, 0, 0);
        return g.getImageData(0, 0, c.width, c.height);
      };
      const A = await load(da as string);
      const B = await load(db as string);
      let n = 0;
      let d = 0;
      for (let y = Math.max(0, Math.floor((y0 as number) - (rr as number))); y < Math.min(A.height, Math.ceil((y0 as number) + (rr as number))); y++) {
        for (let x = Math.max(0, Math.floor((x0 as number) - (rr as number))); x < Math.min(A.width, Math.ceil((x0 as number) + (rr as number))); x++) {
          if ((x - (x0 as number)) ** 2 + (y - (y0 as number)) ** 2 > (rr as number) ** 2) continue;
          const i = (y * A.width + x) * 4;
          n++;
          const delta = Math.abs(A.data[i]! - B.data[i]!) + Math.abs(A.data[i + 1]! - B.data[i + 1]!) + Math.abs(A.data[i + 2]! - B.data[i + 2]!);
          if (delta > 90) d++;
        }
      }
      return n ? d / n : 0;
    },
    [a.toString('base64'), b.toString('base64'), cx, cy, r] as const,
  );
}

test('T7: 2v2: the outer Coral slime glides onto its teammate\'s phone and is drawn there', async ({ browser }) => {
  test.setTimeout(150_000);
  const { phones } = await reachGame(browser, 4, { dpr: 1, server: 'long' });
  try {
    const court = phones[0]!.court as Court;
    expect(court.rects.map((r) => r.team)).toEqual([0, 0, 1, 1]);
    const [outer, inner] = phones as [Phone, Phone, Phone, Phone];
    const rect1 = court.rects[0]!;
    const rect2 = court.rects[1]!;
    await waitFrame(outer, (f) => f.phase === 'rally', 20_000);

    // before: the outer slime stands on its own phone; phone 2 shows no second slime near the target spot
    const before = await outer.localPlayer();
    expect(before!.x, 'outer slime starts inside its own phone').toBeGreaterThanOrEqual(rect1.x);
    expect(before!.x).toBeLessThanOrEqual(rect1.x + rect1.w);
    const startOn2 = await inner.frame();
    const target = rect2.x + 12; // ~90 mm in world x: clear of the inner slime at the middle of phone 2 (> 2R apart)
    const control = await inner.page.screenshot();
    // a glide of (target - x0) mm: v = sqrt(2 F d); impulse = v; swipe speed for that power (v2.2 mapping, from @mobop/sim)
    const d = target - before!.x;
    const v = Math.sqrt(2 * GROUND_FRICTION * d);
    expect(v, 'the needed glide speed is inside the impulse range').toBeGreaterThanOrEqual(IMPULSE_MIN);
    expect(v).toBeLessThanOrEqual(IMPULSE_MAX);
    const swipeSpeed = SWIPE_MIN_SPEED + ((v - IMPULSE_MIN) / (IMPULSE_MAX - IMPULSE_MIN)) * (SWIPE_MAX_SPEED - SWIPE_MIN_SPEED);
    await outer.swipe(swipeSpeed, 0);

    // wait until it has settled on the floor
    let settled = 0;
    let last = -1;
    const deadline = Date.now() + 8000;
    let me = before!;
    while (Date.now() < deadline) {
      const m = await inner.frame();
      const s = m?.players[0];
      if (s) {
        me = { ...me, x: s.x, y: s.y, vx: s.vx, vy: s.vy, onGround: s.onGround };
        if (s.onGround && Math.abs(s.vx) < 0.5 && Math.abs(s.x - last) < 0.05) settled++;
        else settled = 0;
        last = s.x;
        if (settled >= 8) break;
      }
      await sleep(40);
    }
    expect(settled, 'the glide came to rest').toBeGreaterThanOrEqual(8);

    // positions as seen by every phone
    const frames = await Promise.all(phones.map((p) => p.frame()));
    const xs = frames.map((f) => f!.players[0]!.x);
    const drawn = await outer.page.evaluate(() => (window as unknown as { __mobop: { drawnLocal(): { x: number; y: number } | null } }).__mobop.drawnLocal());
    const shot = await inner.page.screenshot();
    const f2 = await inner.frame();
    const at = worldToScreen(rect2, 390, 844, f2!.players[0]!.x, f2!.players[0]!.y);
    const rPx = R * (390 / rect2.w);
    const pos = await diffShare(inner.page, control, shot, at.x, at.y, rPx * 1.1);
    // control: a patch of floor on the right of the screen, where nothing moves (the sky has the drifting cloud and the ball)
    const sky = await diffShare(inner.page, control, shot, 300, 792, rPx * 0.6);
    const ownScreenX = worldToScreen(rect1, 390, 844, f2!.players[0]!.x, f2!.players[0]!.y).x;
    const ball = f2!.ball;
    await inner.page.screenshot({ path: `${QA_DIR}T7-teammate-phone2.png` });
    record('T7.outerOntoTeammate', {
      outerStartX: before!.x,
      target,
      rect1: { x: rect1.x, w: rect1.w },
      rect2: { x: rect2.x, w: rect2.w },
      settledXOnEachPhone: xs.map((x) => Number(x.toFixed(2))),
      drawnLocalOnOuterPhone: drawn,
      screenPosOnPhone2Px: { x: Number(at.x.toFixed(1)), y: Number(at.y.toFixed(1)), radius: Number(rPx.toFixed(1)) },
      screenXOnOuterOwnPhonePx: Number(ownScreenX.toFixed(1)),
      pixelsChangedAtSlimeOnPhone2: Number(pos.toFixed(3)),
      pixelsChangedInFloorControl: Number(sky.toFixed(3)),
      ballAtScreenshot: ball,
      innerStartFrame: startOn2?.players[1]?.x,
    });
    for (const [k, x] of xs.entries()) {
      expect(x, `phone ${k + 1} sees the outer slime inside the teammate's rect`).toBeGreaterThan(rect2.x + R - 0.01);
      expect(x).toBeLessThan(rect2.x + rect2.w - R + 0.01);
    }
    expect(Math.max(...xs) - Math.min(...xs), 'phones agree on where it stopped (mm)').toBeLessThan(0.5);
    expect(drawn, 'the outer phone draws its slime (prediction)').not.toBeNull();
    expect(Math.abs(drawn!.x - xs[0]!), 'predicted and server position agree after settling (mm)').toBeLessThan(1);
    expect(ownScreenX, 'on its own phone it is now off screen (right of the right edge)').toBeGreaterThan(390);
    expect(at.x, 'on the teammate\'s phone it is on screen').toBeGreaterThan(rPx);
    expect(at.x).toBeLessThan(390 - rPx);
    // The ball may be near the spot (it drops after the serve hold); only judge the pixels when it is not.
    const ballNear = Math.hypot(ball.x - f2!.players[0]!.x, ball.y - f2!.players[0]!.y) < 30;
    if (!ballNear) {
      expect(pos, 'share of pixels at the slime\'s spot on the teammate phone that changed from the control shot').toBeGreaterThan(0.4);
      expect(sky, 'floor control region unchanged').toBeLessThan(0.05);
    }
  } finally {
    await closeAll(phones);
  }
});

test('T12: all phones agree on each slime\'s position at the same tick; a real tap moves the slime by 0 mm; equal slime size', async ({ browser }) => {
  test.setTimeout(170_000);
  const { phones } = await reachGame(browser, 4, { dpr: 1, server: 'long' });
  try {
    const court = phones[0]!.court as Court;
    await waitFrame(phones[0]!, (f) => f.phase === 'rally', 20_000);
    const ids = await Promise.all(phones.map((p) => p.playerId()));

    // ---- tap = 0 mm ----
    const tapper = phones[2]!;
    await sleep(200);
    await Promise.all(phones.map(startFrames));
    await sleep(300);
    const tapStart = Date.now();
    const sentBefore = tapper.sent.filter((e) => e.event === 'input:flick').length;
    await realTap(tapper, { x: 195, y: 650 });
    await realTap(tapper, { x: 120, y: 700 }, 80);
    await sleep(900);
    const tapRecs = await Promise.all(phones.map(stopFrames));
    const tapped = tapRecs.map((rec) => rec.filter((s) => s.phase === 'rally' || s.phase === 'countdown').map((s) => s.slimes[2]!));
    const moved = tapped.map((xs) => Math.max(...xs.map((s) => Math.hypot(s.x - xs[0]!.x, s.y - xs[0]!.y))));
    const drawnTap = tapRecs[2]!.filter((s) => s.drawn);
    const drawnMoved = drawnTap.length ? Math.max(...drawnTap.map((s) => Math.hypot(s.drawn!.x - drawnTap[0]!.drawn!.x, s.drawn!.y - drawnTap[0]!.drawn!.y))) : NaN;
    const flicksAfterTap = tapper.sent.filter((e) => e.event === 'input:flick' && e.t >= tapStart).length;
    const dashAfterTap = phones[0]!.simEvents().filter((e) => e.ev.type === 'dash' && e.ev.playerId === ids[2] && e.t >= tapStart).length;
    record('T12.tap', {
      framesPerPhone: tapRecs.map((r) => r.length),
      slimeMovedMmOnEachPhone: moved.map((m) => Number(m.toFixed(4))),
      drawnLocalMovedMm: Number(drawnMoved.toFixed(4)),
      flickMessagesAfterTap: flicksAfterTap,
      dashEventsAfterTap: dashAfterTap,
      sentBefore,
    });
    for (const [k, m] of moved.entries()) expect(m, `phone ${k + 1} saw the tapped slime move (mm)`).toBeLessThanOrEqual(0.01);
    expect(drawnMoved, 'the tapped phone drew its slime moving (mm)').toBeLessThanOrEqual(0.01);
    expect(flicksAfterTap, 'a tap sends no swipe').toBe(0);
    expect(dashAfterTap, 'a tap makes no dash').toBe(0);

    // ---- all phones agree, tick by tick, while everybody swipes about (hook swipes, some real finger swipes) ----
    for (const p of phones) {
      p.snaps.length = 0;
      p.recordSnaps = true;
    }
    await Promise.all(phones.map(startFrames));
    const until = Date.now() + 8_000;
    await Promise.all(
      phones.map(async (p, i) => {
        const team = court.rects[i]!.team;
        let k = i * 3;
        while (Date.now() < until) {
          k++;
          const dir = team === 0 ? (k % 3 === 0 ? 1 : -1) : k % 3 === 0 ? -1 : 1;
          if (i === 1 && k % 4 === 0) await realSwipe(p, fingerPath(dir as 1 | -1, k % 8 === 0 ? 200 : 0).from, fingerPath(dir as 1 | -1, k % 8 === 0 ? 200 : 0).to, 60, 4);
          else await p.swipe(dir * (100 + ((k * 67) % 400)), -((k * 97) % 330)); // speeds ~100..560 mm/s: power 0 .. 1
          await sleep(140 + ((k * 37) % 120));
        }
      }),
    );
    const recs = await Promise.all(phones.map(stopFrames));
    for (const p of phones) p.recordSnaps = false;
    const events = phones[0]!.simEvents();

    // (1) The server's snapshots, as every phone received them, per tick: tick -> [x, y] of each slime.
    const tables = phones.map((p) => {
      const m = new Map<number, [number, number][]>();
      for (const e of p.snaps) {
        const sn = e.payload as { tick: number; players: { x: number; y: number }[] };
        m.set(sn.tick, sn.players.map((q) => [q.x, q.y]));
      }
      return m;
    });
    let sharedTicks = 0;
    let snapMaxDiff = 0;
    for (const [tick, ps] of tables[0]!) {
      const others = tables.slice(1).map((t) => t.get(tick));
      if (others.some((o) => !o)) continue;
      sharedTicks++;
      for (const o of others) ps.forEach((q, i) => (snapMaxDiff = Math.max(snapMaxDiff, Math.hypot(q[0] - o![i]![0], q[1] - o![i]![1]))));
    }

    // (2) What each phone RENDERED at a fractional tick must be the lerp of the two snapshots around it (position is continuous
    // across swipes and landings: only the velocity has kinks, so there is nothing to exclude near events). Resets (> 30 mm) snap.
    const serveTicks = events.filter((e) => e.ev.type === 'serve').map((e) => e.tick);
    let compared = 0;
    let held = 0;
    let heldMax = 0;
    let renderMaxDiff = 0;
    let worst: Record<string, unknown> | null = null;
    const perPhoneMax = [0, 0, 0, 0];
    recs.forEach((rec, pi) => {
      const table = tables[pi]!;
      const ticks = [...table.keys()].sort((x, y) => x - y);
      for (const s of rec) {
        if (s.phase !== 'rally' || s.paused) continue;
        // the snapshots on each side of the sample's fractional tick
        const hiIdx = ticks.findIndex((t) => t >= s.tick);
        if (hiIdx <= 0) continue;
        const loTick = ticks[hiIdx - 1]!;
        const hiTick = ticks[hiIdx]!;
        if (hiTick - loTick > 2) continue; // a missing snapshot: the renderer may hold or extrapolate there
        // a serve resets every slime to its start spot: the renderer snaps there instead of sliding (client interpolation.ts)
        if (serveTicks.some((st) => st > loTick && st <= hiTick)) continue;
        const lo = table.get(loTick)!;
        const hi = table.get(hiTick)!;
        const k = (s.tick - loTick) / (hiTick - loTick);
        for (let i = 0; i < court.rects.length; i++) {
          const q0 = lo[i]!;
          const q1 = hi[i]!;
          if (Math.hypot(q1[0] - q0[0], q1[1] - q0[1]) > 30) continue;
          const diff = Math.hypot(s.slimes[i]!.x - (q0[0] + (q1[0] - q0[0]) * k), s.slimes[i]!.y - (q0[1] + (q1[1] - q0[1]) * k));
          // The renderer holds the slimes at the newest snapshot it HAD when the next one is late (the ball is extrapolated, the slimes are not):
          // a late snapshot shows up as a sample equal to an older snapshot. Counted apart; see the report.
          if (diff > 1e-3 && [loTick, loTick - 2, loTick - 4].some((tt) => { const h = table.get(tt)?.[i]; return h !== undefined && Math.hypot(h[0] - s.slimes[i]!.x, h[1] - s.slimes[i]!.y) < 1e-6; })) {
            held++;
            heldMax = Math.max(heldMax, diff);
            continue;
          }
          compared++;
          perPhoneMax[pi] = Math.max(perPhoneMax[pi]!, diff);
          if (diff > renderMaxDiff) {
            renderMaxDiff = diff;
            worst = { phone: pi + 1, slime: i + 1, tick: Number(s.tick.toFixed(2)), diff: Number(diff.toFixed(3)), sample: [s.slimes[i]!.x, s.slimes[i]!.y], lo: [loTick, ...q0], hi: [hiTick, ...q1], nearby: [...table.keys()].filter((t) => Math.abs(t - s.tick) < 8).sort((x, y) => x - y).map((t) => [t, ...table.get(t)![i]!]) };
          }
        }
      }
    });    // one radius for all slimes: the sim has one constant and every phone draws at the same mm-to-px scale
    const scales = court.rects.map((r) => 390 / r.w);
    record('T12.agreement', {
      framesRecordedPerPhone: recs.map((r) => r.length),
      snapshotTicksOnAllPhones: sharedTicks,
      snapshotMaxDiffBetweenPhonesMm: snapMaxDiff,
      renderedSamplesCompared: compared,
      heldAtOlderSnapshotSamples: held,
      heldMaxMmBehind: Number(heldMax.toFixed(2)),
      renderedVsSnapshotMaxMmPerPhone: perPhoneMax.map((m) => Number(m.toFixed(3))),
      worst,
      dashEvents: events.filter((e) => e.ev.type === 'dash').length,
      slimeRadiusMm: R,
      slimeRadiusPxOnEachPhone: scales.map((s) => Number((R * s).toFixed(2))),
    });
    expect(sharedTicks, 'snapshot ticks received by all four phones').toBeGreaterThan(100);
    expect(snapMaxDiff, 'all phones received identical slime positions for the same tick (mm)').toBeLessThan(1e-6);
    expect(compared, 'rendered slime samples compared with the snapshots').toBeGreaterThan(200);
    expect(renderMaxDiff, `a phone drew a slime away from where the snapshots put it at that tick, when it was not holding an older snapshot (mm); worst ${JSON.stringify(worst)}`).toBeLessThanOrEqual(0.05);
    expect(events.filter((e) => e.ev.type === 'dash').length, 'swipes made dashes').toBeGreaterThan(10);
    // every slime moved (a sanity check that the comparison is not between motionless slimes)
    for (let i = 0; i < court.rects.length; i++) {
      const xs = recs[0]!.map((s) => s.slimes[i]!.x);
      expect(Math.max(...xs) - Math.min(...xs), `slime ${i + 1} travelled (mm)`).toBeGreaterThan(10);
    }
  } finally {
    await closeAll(phones);
  }
});
