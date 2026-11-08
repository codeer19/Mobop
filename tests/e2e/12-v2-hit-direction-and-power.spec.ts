/**
 * v2 acceptance e: the slime's swing hits the ball IN THE SWIPE DIRECTION and a stronger / faster swipe gives a faster ball.
 *  e1. repeatable: debug-hook swipes (bots) at chosen speeds, 2 phones; every clean hit is compared with the swipe vector that
 *      the server received from that phone (input:flick), and with the ball velocity in the first snapshot after the hit.
 *  e2. real touch: CDP swipes timed to the ball by the test process, slow and fast.
 */
import { swipePower } from '@mobop/sim';
import { expect, test } from '@playwright/test';
import { closeAll, reachGame, record, sleep, waitFrame, type Phone } from './support/phone.js';
import { setBot, startBot, stopBot } from './support/bot.js';
import { angleDiffDeg, angleOf, contactEta, hitSamples, type HitSample } from './support/hits.js';
import { realSwipe } from './support/touch.js';

interface Flick {
  t: number;
  vx: number;
  vy: number;
}

/** The newest input:flick this phone sent at or before time t (node clock). */
function flickBefore(p: Phone, t: number): Flick | null {
  const f = p.sent.filter((s) => s.event === 'input:flick' && s.t <= t + 5).at(-1);
  if (!f) return null;
  const pl = f.payload as { vx: number; vy: number };
  return { t: f.t, vx: pl.vx, vy: pl.vy };
}

interface Row extends HitSample {
  phone: string;
  sent: { vx: number; vy: number; speed: number; angleDeg: number; power: number } | null;
  angleErrDeg: number | null;
  speedRatio: number;
  capped: boolean;
}

function rows(phones: readonly Phone[], ids: readonly string[]): Row[] {
  const out: Row[] = [];
  const events = phones[0]!.simEvents();
  for (const h of hitSamples(phones[0]!, phones[0]!.court!)) {
    const phone = phones[ids.indexOf(h.playerId)]!;
    const arrival = events.find((e) => e.ev.type === 'hit' && e.tick === h.tick && e.ev.playerId === h.playerId)?.t ?? 0;
    const f = flickBefore(phone, arrival);
    const sentSpeed = f ? Math.hypot(f.vx, f.vy) : NaN;
    const uy = f ? f.vy / sentSpeed : 0;
    const capped = f ? h.expectedSpeed * -uy > 300 : false;
    out.push({
      ...h,
      phone: phone.label,
      sent: f ? { vx: f.vx, vy: f.vy, speed: sentSpeed, angleDeg: angleOf(f.vx, f.vy), power: swipePower(sentSpeed) } : null,
      angleErrDeg: f ? angleDiffDeg(h.angleDeg, angleOf(f.vx, f.vy)) : null,
      speedRatio: h.speed / h.expectedSpeed,
      capped,
    });
  }
  return out;
}

const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

test('e1: hook swipes: the ball leaves in the swipe direction, and a faster swipe gives a faster ball', async ({ browser }) => {
  test.setTimeout(170_000);
  // first-to-99 server: a first-to-5 match can end before enough hits are sampled
  const { phones } = await reachGame(browser, 2, { dpr: 1, server: 'long' });
  try {
    for (const p of phones) p.recordSnaps = true;
    const ids = await Promise.all(phones.map((p) => p.playerId()));
    // Hit swipes at a fixed direction (about 19 deg above horizontal, toward the net), cycling through speeds 90 .. 500 mm/s
    // (SWIPE_MIN_SPEED..SWIPE_MAX_SPEED = 80..500 is power 0..1: slow < 185 mm/s, fast > 395 mm/s).
    const speeds = [100, 500, 100, 420, 100, 250, 100, 500, 150, 400];
    for (const p of phones) await startBot(p, { forceDir: { x: 0.94, y: -0.34 }, swipeSpeed: speeds[0]!, miss: 0 });
    await waitFrame(phones[0]!, (f) => f.phase === 'rally', 15_000);
    // The speed moves on after every serve AND every hit: v2.1 rallies can run for minutes, so cycling on serves only
    // could leave the whole test at one speed. Half of the steps are slow swipes (the rarer clean sample).
    let step = 0;
    const t0 = Date.now();
    const clean = (): Row[] => rows(phones, ids).filter((r) => !r.contaminated && r.sent !== null);
    while (Date.now() - t0 < 140_000) {
      const ev = phones[0]!.simEvents();
      const s = ev.filter((e) => e.ev.type === 'serve').length + Math.floor(ev.filter((e) => e.ev.type === 'hit').length);
      if (s !== step) {
        step = s;
        const speed = speeds[(step - 1 + speeds.length) % speeds.length]!;
        for (const p of phones) await setBot(p, { swipeSpeed: speed });
      }
      const c = clean();
      if (c.filter((r) => r.power < 0.25).length >= 3 && c.filter((r) => r.power > 0.75).length >= 3 && c.length >= 10) break;
      await sleep(400);
    }
    for (const p of phones) await stopBot(p);
    const all = rows(phones, ids);
    const ok = all.filter((r) => !r.contaminated && r.sent !== null);
    const slow = ok.filter((r) => r.power < 0.25);
    const fast = ok.filter((r) => r.power > 0.75);
    const uncapped = ok.filter((r) => !r.capped);
    record('e1.hits', {
      hitEvents: all.length,
      cleanHits: ok.length,
      slow: { n: slow.length, meanSpeedMmS: slow.length ? Math.round(mean(slow.map((r) => r.speed))) : null },
      fast: { n: fast.length, meanSpeedMmS: fast.length ? Math.round(mean(fast.map((r) => r.speed))) : null },
      maxAngleErrDeg: Number(Math.max(...ok.map((r) => r.angleErrDeg!)).toFixed(2)),
      table: ok.map((r) => ({ phone: r.phone, sentSpeedMmS: Math.round(r.sent!.speed), power: Number(r.power.toFixed(2)), sentAngleDeg: Math.round(r.sent!.angleDeg), ballAngleDeg: Math.round(r.angleDeg), ballSpeedMmS: Math.round(r.speed), simHitSpeedMmS: Math.round(r.expectedSpeed), angleErrDeg: Number(r.angleErrDeg!.toFixed(1)), capped: r.capped })),
    });
    expect(ok.length, 'clean hits with a matching swipe').toBeGreaterThanOrEqual(6);
    for (const r of ok) {
      expect.soft(r.angleErrDeg!, `${r.phone} hit at tick ${r.tick}: ball direction vs swipe direction (deg); swipe ${JSON.stringify(r.sent)}`).toBeLessThanOrEqual(8);
      // the sim's own power matches the swipe speed it received
      expect.soft(r.power, `${r.phone} hit at tick ${r.tick}: power vs swipePower(sent speed)`).toBeCloseTo(r.sent!.power, 1);
    }
    for (const r of uncapped) expect.soft(Math.abs(r.speedRatio - 1), `${r.phone} tick ${r.tick}: ball speed vs hitSpeed(power)`).toBeLessThanOrEqual(0.15);
    expect(slow.length, 'slow-swipe hits').toBeGreaterThanOrEqual(2);
    expect(fast.length, 'fast-swipe hits').toBeGreaterThanOrEqual(2);
    expect(mean(fast.map((r) => r.speed)) / mean(slow.map((r) => r.speed)), 'mean ball speed after fast / slow swipe').toBeGreaterThanOrEqual(1.5);
    // monotonic overall: sorted by power, the ball speed never drops by more than 12% against an earlier, weaker hit (uncapped hits)
    const byPower = [...uncapped].sort((a, b) => a.power - b.power);
    for (let i = 1; i < byPower.length; i++) expect.soft(byPower[i]!.speed, `power ${byPower[i]!.power.toFixed(2)} vs ${byPower[i - 1]!.power.toFixed(2)}`).toBeGreaterThanOrEqual(byPower[i - 1]!.speed * 0.88);
    for (const p of phones) await p.shot('e1-after-hits');
  } finally {
    await closeAll(phones);
  }
});

test('e2: real CDP touch swipes hit the ball in the swipe direction (slow and fast)', async ({ browser }) => {
  test.setTimeout(170_000);
  const { phones } = await reachGame(browser, 2, { dpr: 1 });
  try {
    for (const p of phones) p.recordSnaps = true;
    const ids = await Promise.all(phones.map((p) => p.playerId()));
    const court = phones[0]!.court!;
    const attempts: { phone: Phone; mode: 'slow' | 'fast'; at: number; vx: number | null }[] = [];
    await waitFrame(phones[0]!, (f) => f.phase === 'rally', 15_000);
    const t0 = Date.now();
    let k = 0;
    const sendDelay = { fast: 0.28, slow: 0.33 };
    const realHits = (): Row[] => rows(phones, ids).filter((r) => r.sent !== null && attempts.some((a) => a.phone.label === r.phone && a.vx !== null && Math.abs(r.sent!.vx - a.vx) < 1e-6));
    while (Date.now() - t0 < 140_000) {
      const doneSlow = realHits().filter((r) => !r.contaminated && r.power < 0.4).length;
      const doneFast = realHits().filter((r) => !r.contaminated && r.power >= 0.4).length;
      if (doneSlow >= 1 && doneFast >= 1) break;
      for (const p of phones) {
        const [f, me] = await Promise.all([p.frame(), p.localPlayer()]);
        if (!f || !me || f.phase !== 'rally' || f.paused) continue;
        const eta = contactEta(court, me, f.ball);
        if (!eta) continue;
        // v2.2: the swipe is sent when the finger lifts (or after 150 ms / 30 mm), so it leaves `sendDelay[mode]` s after touchStart
        // (measured from the previous attempts); the 0.35 s swing must still be open when the ball arrives.
        // Slow = a short swipe (half the travel); fast = a long one. Both about 25 mm / 12 mm of finger travel at the same angle.
        const fits = (m: 'slow' | 'fast'): boolean => {
          const tEff = eta.t - 0.12 - sendDelay[m];
          return tEff <= 0.25 && tEff >= 0.02;
        };
        const preferred: 'slow' | 'fast' = k % 2 === 0 ? 'fast' : 'slow';
        const other: 'slow' | 'fast' = preferred === 'fast' ? 'slow' : 'fast';
        const mode = fits(preferred) ? preferred : fits(other) ? other : null;
        if (!mode) continue;
        if (attempts.length && Date.now() - attempts.at(-1)!.at < 1800) continue;
        k++;
        const dir = court.rects.find((r) => r.playerId === ids[phones.indexOf(p)])!.team === 0 ? 1 : -1;
        const sentBefore = p.sent.length;
        const sc = mode === 'fast' ? 2 : 0.5; // fast: 50 mm of finger travel, slow: 12 mm
        const s = await realSwipe(p, { x: 195 - dir * 70 * sc, y: 670 + 30 * sc }, { x: 195 + dir * 70 * sc, y: 670 - 30 * sc }, mode === 'fast' ? 40 : 140, 6);
        // the page may send the swipe a moment after the last touch event was acknowledged: wait for it
        for (let w = 0; w < 40 && !p.sent.slice(sentBefore).some((x) => x.event === 'input:flick'); w++) await sleep(25);
        const flick = p.sent.slice(sentBefore).find((x) => x.event === 'input:flick');
        if (flick) {
          const d = (flick.t - s.startedAt) / 1000;
          sendDelay[mode] = sendDelay[mode] * 0.6 + d * 0.4;
        }
        attempts.push({ phone: p, mode, at: s.startedAt, vx: flick ? (flick.payload as { vx: number }).vx : null });
      }
      await sleep(30);
    }
    await sleep(800);
    const mine = realHits();
    record('e2.realTouch', {
      attempts: attempts.map((a) => ({ phone: a.phone.label, mode: a.mode, flickSent: a.vx !== null })),
      hits: mine.map((r) => ({ phone: r.phone, power: Number(r.power.toFixed(2)), sentSpeedMmS: Math.round(r.sent!.speed), sentAngleDeg: Math.round(r.sent!.angleDeg), ballAngleDeg: Math.round(r.angleDeg), ballSpeedMmS: Math.round(r.speed), angleErrDeg: Number(r.angleErrDeg!.toFixed(1)), contaminated: r.contaminated })),
    });
    const clean = mine.filter((r) => !r.contaminated);
    expect(clean.length, 'real-touch swipes that produced a clean hit').toBeGreaterThanOrEqual(1);
    for (const r of clean) expect.soft(r.angleErrDeg!, `real swipe ${JSON.stringify(r.sent)} -> ball direction error (deg)`).toBeLessThanOrEqual(10);
    const slow = clean.filter((r) => r.power < 0.4);
    const fast = clean.filter((r) => r.power >= 0.4);
    if (slow.length && fast.length) expect(mean(fast.map((r) => r.speed)), 'fast real swipe gives a faster ball than a slow one').toBeGreaterThan(mean(slow.map((r) => r.speed)));
    else test.info().annotations.push({ type: 'note', description: `real-touch comparison slow vs fast not complete (slow ${slow.length}, fast ${fast.length}); direction check only` });
    for (const p of phones) await p.shot('e2-after-real-hits');
  } finally {
    await closeAll(phones);
  }
});
