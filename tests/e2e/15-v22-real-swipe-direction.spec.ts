/**
 * v2.2 swipe control, reproduction of the v2.1 field report "swiping just makes the slime jump, it doesn't go in the swipe direction".
 * Two phones online (1v1, first-to-99 server). REAL CDP touch swipes (support/touch.ts): 20-25 mm on the screen, 50-180 ms, many steps,
 * at 0 / 30 / 45 / 90 degrees, toward the left and the right. Everything is judged from what the SERVER says:
 *   - the `dash` sim event (the slime's velocity right after the swipe) for the launch direction,
 *   - the 30 Hz snapshots (x, y, onGround) for the slide / flight / landing,
 *   - the input:flick the phone sent (what the gesture code measured) for the speed and the direction it recognised.
 * The slime is first moved against the wall opposite to the test direction (debug-hook swipe), so there is room for the slide.
 * A trial runs in the first ~1 s after a serve on the phone of the team that is NOT serving: its slime is untouched by the ball
 * (the serve ball hangs, then drops, on the other side). A trial with a serve, hit or bump inside its window is thrown away and repeated.
 */
import { GROUND_FRICTION, PLAYER_GRAVITY, PLAYER_RADIUS_MM, impulseSpeed, swipePower } from '@mobop/sim';
import { expect, test } from '@playwright/test';
import { closeAll, reachGame, record, sleep, waitFrame, type Court, type Phone } from './support/phone.js';
import { realSwipe, realTap } from './support/touch.js';

const R = PLAYER_RADIUS_MM;

interface Trial {
  name: string;
  /** Degrees above horizontal (0 = along the floor, 90 = straight up). */
  deg: number;
  /** +1: toward the right of the world, -1: toward the left. */
  sx: 1 | -1;
  /** Finger travel on the screen (mm) and duration (ms). */
  lenMm: number;
  ms: number;
  shot?: string;
}

const TRIALS: Trial[] = [
  { name: '0deg right', deg: 0, sx: 1, lenMm: 25, ms: 100 },
  { name: '0deg left', deg: 0, sx: -1, lenMm: 25, ms: 100 },
  { name: '0deg left gentle', deg: 0, sx: -1, lenMm: 20, ms: 180 },
  { name: '0deg right brisk', deg: 0, sx: 1, lenMm: 45, ms: 50 },
  { name: '30deg right', deg: 30, sx: 1, lenMm: 25, ms: 100 },
  { name: '30deg left', deg: 30, sx: -1, lenMm: 25, ms: 100 },
  { name: '45deg right', deg: 45, sx: 1, lenMm: 25, ms: 100, shot: 'v22-diag45-midflight' },
  { name: '45deg left', deg: 45, sx: -1, lenMm: 25, ms: 100 },
  { name: '45deg right brisk', deg: 45, sx: 1, lenMm: 45, ms: 50 },
  { name: '90deg up', deg: 90, sx: 1, lenMm: 25, ms: 100 },
];

interface SnapPlayer {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  onGround: boolean;
}
interface SnapLike {
  tick: number;
  phase: string;
  players: SnapPlayer[];
}

interface Row {
  trial: string;
  phone: string;
  team: number;
  attempts: number;
  flickCount: number;
  dashCount: number;
  sentSpeedMmS: number;
  sentPower: number;
  sentAngleDeg: number;
  dashVx: number;
  dashVy: number;
  dashAngleDeg: number;
  predictedImpulseMmS: number;
  /** What the sim rules predict from the speed the phone sent: rise of the launch (mm), slide of a flat swipe (mm, no wall). */
  predictedRiseMm: number;
  predictedSlideMm: number;
  startX: number;
  dxEndMm: number;
  dxLandMm: number | null;
  maxRiseMm: number;
  airtimeS: number | null;
  settled: boolean;
}

const deg = (rad: number): number => (rad * 180) / Math.PI;
const snapOf = (e: { payload: unknown }): SnapLike => e.payload as SnapLike;

/** Newest snapshot of the phone, or null. */
function lastSnap(p: Phone): SnapLike | null {
  const e = p.snaps.at(-1);
  return e ? snapOf(e) : null;
}

async function waitSettled(p: Phone, idx: number, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  let still = 0;
  while (Date.now() < end) {
    const s = lastSnap(p)?.players[idx];
    if (s && s.onGround && Math.abs(s.vx) < 0.5) still++;
    else still = 0;
    if (still >= 4) return true;
    await sleep(35);
  }
  return false;
}

test('T15: REAL touch swipes at 0/30/45/90 degrees, left and right: the slime goes where the finger goes (server frames)', async ({ browser }) => {
  test.setTimeout(240_000);
  const { phones } = await reachGame(browser, 2, { dpr: 1, server: 'long' });
  try {
    const court = phones[0]!.court as Court;
    for (const p of phones) p.recordSnaps = true;
    const ids = await Promise.all(phones.map((p) => p.playerId()));
    await waitFrame(phones[0]!, (f) => f.phase === 'rally', 20_000);
    const rows: Row[] = [];
    let lastServeTick = -1;

    /** Waits until a serve happened at most ~1 s ago that this test has not used yet. Returns the serving team. */
    const freshServe = async (): Promise<{ team: number; tick: number }> => {
      const deadline = Date.now() + 25_000;
      while (Date.now() < deadline) {
        const sv = phones[0]!.simEvents().filter((e) => e.ev.type === 'serve').at(-1);
        // the newest snapshot must already be past the serve reset (events and snapshots are separate messages)
        if (sv && sv.tick > lastServeTick && Date.now() - sv.t < 900 && (lastSnap(phones[0]!)?.tick ?? 0) > sv.tick + 1) {
          lastServeTick = sv.tick;
          return { team: sv.ev.team as number, tick: sv.tick };
        }
        await sleep(15);
      }
      throw new Error('no fresh serve within 25 s');
    };

    const runTrial = async (tr: Trial, tapOnly = false): Promise<Row | null> => {
      const serve = await freshServe();
      const idx = court.rects.findIndex((r) => r.team !== serve.team);
      const p = phones[idx]!;
      const rect = court.rects[idx]!;
      const me = ids[idx]!;
      const pxPerMm = 390 / rect.w;
      const tick0 = lastSnap(p)?.tick ?? 0;
      const wantsRoom = !tapOnly && Math.cos((tr.deg * Math.PI) / 180) > 0.2;
      if (wantsRoom) {
        // against the wall on the opposite side (hook swipe = same path as a finger, minus the finger)
        await p.swipe(-tr.sx * 500, 0);
        if (!(await waitSettled(p, idx, 2500))) return null;
      }
      const start = lastSnap(p)!.players[idx]!;
      const flicksBefore = p.sent.filter((e) => e.event === 'input:flick').length;
      const dashesBefore = p.simEvents().filter((e) => e.ev.type === 'dash' && e.ev.playerId === me).length;

      const L = tr.lenMm * pxPerMm;
      const a = (tr.deg * Math.PI) / 180;
      const dx = tr.sx * L * Math.cos(a);
      const dy = -L * Math.sin(a);
      const from = { x: 195 - dx / 2, y: 650 - dy / 2 };
      const to = { x: 195 + dx / 2, y: 650 + dy / 2 };
      const t0 = Date.now();
      if (tapOnly) await realTap(p, { x: 195, y: 650 }, 60);
      else await realSwipe(p, from, to, tr.ms, 10);
      if (tr.shot) {
        await sleep(110);
        await p.shot(tr.shot);
      }
      await sleep(tapOnly ? 700 : 1150);
      const tickEnd = lastSnap(p)?.tick ?? tick0;

      // ---- contamination: a serve resets the slimes; a hit or bump on this slime would push it ----
      const evs = phones[0]!.simEvents();
      const dirty = evs.some((e) => e.tick > tick0 && e.tick <= tickEnd && ((e.ev.type === 'serve' && e.tick > serve.tick) || ((e.ev.type === 'hit' || e.ev.type === 'bump') && e.ev.playerId === me)));
      if (dirty) return null;

      const flicks = p.sent.filter((e) => e.event === 'input:flick').slice(flicksBefore);
      const dashes = p.simEvents().filter((e) => e.ev.type === 'dash' && e.ev.playerId === me).slice(dashesBefore);
      if (tapOnly) {
        const moved = p.snaps.map(snapOf).filter((s) => s.tick > tick0 && s.tick <= tickEnd).map((s) => Math.hypot(s.players[idx]!.x - start.x, s.players[idx]!.y - start.y));
        return {
          trial: tr.name, phone: p.label, team: rect.team, attempts: 0, flickCount: flicks.length, dashCount: dashes.length, sentSpeedMmS: NaN, sentPower: NaN, sentAngleDeg: NaN,
          dashVx: 0, dashVy: 0, dashAngleDeg: NaN, predictedImpulseMmS: NaN, predictedRiseMm: NaN, predictedSlideMm: NaN, startX: start.x, dxEndMm: Math.max(0, ...moved), dxLandMm: null, maxRiseMm: 0, airtimeS: null, settled: true,
        };
      }
      if (flicks.length === 0) throw new Error(`${tr.name}: the real swipe sent no input:flick`);
      if (dashes.length === 0) return null;
      const fl = flicks[0]!.payload as { vx: number; vy: number };
      const dash = dashes[0]!;
      const dashTick = dash.tick;
      const series = p.snaps
        .map(snapOf)
        .filter((s) => s.tick >= dashTick - 2 && s.tick <= dashTick + 75)
        .map((s) => ({ tick: s.tick, ...s.players[idx]! }));
      if (series.length < 20) return null;
      const speed = Math.hypot(fl.vx, fl.vy);
      const power = swipePower(speed);
      const dvx = dash.ev.vx as number;
      const dvy = dash.ev.vy as number;
      const floorYSlime = court.floorY - R;
      const maxRise = Math.max(...series.map((s) => floorYSlime - s.y));
      const airborne = series.findIndex((s, i) => i > 0 && !s.onGround);
      const landing = airborne >= 0 ? series.findIndex((s, i) => i > airborne && s.onGround) : -1;
      const lastS = series[series.length - 1]!;
      return {
        trial: tr.name,
        phone: p.label,
        team: rect.team,
        attempts: 0,
        flickCount: flicks.length,
        dashCount: dashes.length,
        sentSpeedMmS: Number(speed.toFixed(1)),
        sentPower: Number(power.toFixed(3)),
        sentAngleDeg: Number(deg(Math.atan2(-fl.vy, tr.sx * fl.vx)).toFixed(1)),
        dashVx: Number(dvx.toFixed(1)),
        dashVy: Number(dvy.toFixed(1)),
        dashAngleDeg: Number(deg(Math.atan2(-dvy, tr.sx * dvx)).toFixed(1)),
        predictedImpulseMmS: Number(impulseSpeed(power).toFixed(1)),
        predictedRiseMm: Number(((Math.min(480, impulseSpeed(power) * Math.sin((tr.deg * Math.PI) / 180))) ** 2 / (2 * PLAYER_GRAVITY)).toFixed(1)),
        predictedSlideMm: Number((impulseSpeed(power) ** 2 / (2 * GROUND_FRICTION)).toFixed(1)),
        startX: Number(start.x.toFixed(2)),
        dxEndMm: Number((tr.sx * (lastS.x - start.x)).toFixed(2)),
        dxLandMm: landing >= 0 ? Number((tr.sx * (series[landing]!.x - start.x)).toFixed(2)) : null,
        maxRiseMm: Number(maxRise.toFixed(2)),
        airtimeS: landing >= 0 ? Number(((series[landing]!.tick - dashTick) / 60).toFixed(2)) : null,
        settled: lastS.onGround && Math.abs(lastS.vx) < 0.5,
      };
    };

    for (const tr of TRIALS) {
      let row: Row | null = null;
      let attempts = 0;
      while (!row && attempts < 5) {
        attempts++;
        row = await runTrial(tr);
      }
      expect(row, `${tr.name}: a clean measurement within 5 attempts`).not.toBeNull();
      row!.attempts = attempts;
      rows.push(row!);
    }
    // a tap
    let tapRow: Row | null = null;
    for (let a = 1; a <= 5 && !tapRow; a++) tapRow = await runTrial({ name: 'tap', deg: 0, sx: 1, lenMm: 0, ms: 0 }, true);
    expect(tapRow, 'tap: a clean measurement').not.toBeNull();

    record('T15.realTouchDirection', {
      note: 'REAL CDP touch swipes online, 2 phones; initial velocity = server dash event; slide / flight from 30 Hz server snapshots; dx signed toward the swipe direction (mm)',
      rows,
      tap: { flickMessages: tapRow!.flickCount, dashEvents: tapRow!.dashCount, maxMovedMm: tapRow!.dxEndMm },
    });
    console.log('T15 table\n' + rows.map((r) => `${r.trial.padEnd(20)} speed ${String(r.sentSpeedMmS).padStart(6)} p ${r.sentPower.toFixed(2)} sent ${String(r.sentAngleDeg).padStart(5)}° dash ${String(r.dashAngleDeg).padStart(5)}° (${r.dashVx},${r.dashVy}) dxEnd ${r.dxEndMm} dxLand ${r.dxLandMm} rise ${r.maxRiseMm} air ${r.airtimeS}s try ${r.attempts}`).join('\n'));

    for (const r of rows) {
      const tr = TRIALS.find((t) => t.name === r.trial)!;
      const tag = `${r.trial} (sent ${r.sentSpeedMmS} mm/s, power ${r.sentPower})`;
      expect.soft(r.flickCount, `${tag}: one touch sends one swipe`).toBe(1);
      // harness sanity: the CDP swipe reached the page at a human speed (the old awaited-per-event swipe arrived at 30-80 mm/s)
      if (!r.trial.includes('gentle')) expect.soft(r.sentSpeedMmS, `${tag}: speed the page measured (mm/s)`).toBeGreaterThanOrEqual(100);
      expect.soft(Math.abs(r.sentAngleDeg - tr.deg), `${tag}: direction the gesture code recognised vs the finger direction (deg)`).toBeLessThanOrEqual(5);
      // the server's launch/push direction = the swipe direction
      expect.soft(Math.abs(r.dashAngleDeg - tr.deg), `${tag}: server dash direction vs finger direction (deg); dash (${r.dashVx}, ${r.dashVy})`).toBeLessThanOrEqual(10);
      expect.soft(Math.hypot(r.dashVx, r.dashVy), `${tag}: launch speed is the impulse (or the capped impulse)`).toBeGreaterThan(0.85 * Math.min(r.predictedImpulseMmS, 480 / Math.max(Math.sin((tr.deg * Math.PI) / 180), 0.0001)));
      if (tr.deg === 0) {
        // a slide along the floor: far enough, in the swipe direction, no height
        expect.soft(r.dxEndMm, `${tag}: slid in the swipe direction (mm); the sim predicts ${r.predictedSlideMm} mm without a wall`).toBeGreaterThanOrEqual(Math.min(30, 0.85 * r.predictedSlideMm));
        expect.soft(r.maxRiseMm, `${tag}: stays on the floor (mm)`).toBeLessThanOrEqual(1);
        expect.soft(r.dxEndMm, `${tag}: never goes backwards`).toBeGreaterThan(0);
      } else if (tr.deg < 90) {
        // up and sideways: the initial velocity points the right way and the slime comes down further along the swipe direction
        expect.soft(r.maxRiseMm, `${tag}: it jumped as high as the sim predicts for the sent speed (mm; predicted ${r.predictedRiseMm})`).toBeGreaterThanOrEqual(0.85 * r.predictedRiseMm);
        expect.soft(r.dxLandMm, `${tag}: it landed (a landing was seen in the window)`).not.toBeNull();
        expect.soft(r.dxLandMm ?? -99, `${tag}: it landed this far along the swipe direction (mm)`).toBeGreaterThanOrEqual(15);
        // the initial vertical speed: sin(deg) of the impulse (the cap only scales the whole vector)
        expect.soft(r.dashVy, `${tag}: launched upward`).toBeLessThan(0);
        expect.soft(r.dashVx * tr.sx, `${tag}: launched toward the swipe direction`).toBeGreaterThan(0);
      } else {
        expect.soft(r.maxRiseMm, `${tag}: straight up jumps as high as the sim predicts (mm; predicted ${r.predictedRiseMm})`).toBeGreaterThanOrEqual(0.85 * r.predictedRiseMm);
        expect.soft(Math.abs(r.dashVx), `${tag}: no sideways launch (mm/s)`).toBeLessThanOrEqual(0.15 * Math.abs(r.dashVy) + 5);
        expect.soft(Math.abs(r.dxEndMm), `${tag}: it comes down where it left (mm)`).toBeLessThanOrEqual(6);
      }
      expect.soft(r.settled, `${tag}: slime settled at the end of the window`).toBe(true);
    }
    // a 45 deg launch really is diagonal, a 30 deg one flatter, a 90 deg one steeper: the three launch angles order correctly
    const ang = (n: string): number => rows.find((r) => r.trial === n)!.dashAngleDeg;
    expect(ang('30deg right')).toBeLessThan(ang('45deg right'));
    expect(ang('45deg right')).toBeLessThan(ang('90deg up'));

    // tap = 0 mm
    expect(tapRow!.flickCount, 'a tap sends no swipe').toBe(0);
    expect(tapRow!.dashCount, 'a tap makes no dash event').toBe(0);
    expect(tapRow!.dxEndMm, 'a tap moves the slime by 0 mm').toBeLessThanOrEqual(0.01);
  } finally {
    await closeAll(phones);
  }
});
