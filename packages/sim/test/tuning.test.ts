import { describe, expect, it } from 'vitest';
import { BALL_RADIUS_MM, DT, PLAYER_RADIUS_MM, SERVE_HOLD_TICKS } from '../src/constants.js';
import { buildCourt } from '../src/court.js';
import { applySwipe } from '../src/hit.js';
import { createMatch, servePoint, sideOf, step } from '../src/match.js';
import { slimeSubstep } from '../src/physics.js';
import type { SimEvent, SimState } from '../src/types.js';
import { court4, rallyState, swipe, withPlayer } from './helpers.js';

// The sim tsconfig has no DOM/node types on purpose; tests only need console.log.
declare const console: { log(...args: unknown[]): void };

/**
 * Feel targets (gameplay-rules.md v2, decision 0004), measured on 4 phones of 70 x 150 mm, gap 8.
 * y = 0 is the top edge of the screens. Rects: p0 0..70, p1 78..148 (coral), p2 156..226, p3 234..304
 * (cyan); netX 152, netTopY 69, floorY 132. Mid height = 75.
 */
const c = court4();
const PHONE_W = 70;
const RR = PLAYER_RADIUS_MM + BALL_RADIUS_MM;
const MID = c.height / 2;

interface Flight {
  hit: boolean;
  seconds: number;
  minY: number;
  maxStepMm: number;
  landedX: number;
  netHits: number;
  wallHits: number;
}

/**
 * Free flight until the ball lands: no defenders. The players array is cut after the hitter
 * (players[i] belongs to rects[i]), and coral teammates left of it are parked at the outer wall.
 */
function flight(s0: SimState, hitter: string, hit: boolean): Flight {
  const keep = Math.max(0, s0.players.findIndex((p) => p.id === hitter)) + 1;
  let s: SimState = {
    ...s0,
    players: s0.players.slice(0, hitter ? keep : 0).map((p, i) => (p.id === hitter ? p : { ...p, x: c.rects[i]!.x + PLAYER_RADIUS_MM })),
  };
  let minY = s.ball.y;
  let maxStep = 0;
  let ticks = 0;
  let netHits = 0;
  let wallHits = 0;
  while (s.phase === 'rally' && ticks < 2000) {
    const r = step(s, []);
    netHits += r.events.filter((e) => e.type === 'net').length;
    wallHits += r.events.filter((e) => e.type === 'wall').length;
    maxStep = Math.max(maxStep, Math.hypot(r.state.ball.x - s.ball.x, r.state.ball.y - s.ball.y));
    minY = Math.min(minY, r.state.ball.y);
    s = r.state;
    ticks++;
  }
  return { hit, seconds: ticks * DT, minY, maxStepMm: maxStep, landedX: s.ball.x, netHits, wallHits };
}

/**
 * Slime p1 (inner coral phone) in the air at (sx, sy); the ball at rest just touching it in the swipe
 * direction; p1 swipes with (vx, vy) mm/s. The slime dashes into the ball and its swing hits it.
 */
function swipeHit(sx: number, sy: number, vx: number, vy: number): Flight {
  const l = Math.hypot(vx, vy);
  const bx = sx + (vx / l) * (RR - 0.5);
  const by = sy + (vy / l) * (RR - 0.5);
  let s = withPlayer(rallyState(c, { x: bx, y: by }), 'p1', { x: sx, y: sy, onGround: false });
  const r = step(s, [swipe('p1', vx, vy)]);
  s = r.state;
  const f = flight(s, 'p1', r.events.some((e) => e.type === 'hit'));
  return { ...f, seconds: f.seconds + DT };
}

/** Ball centre at mid height: the slime sits below-left of it by the contact distance. */
const medium = swipeHit(113 - RR * Math.SQRT1_2, MID + RR * Math.SQRT1_2, 175, -175); // |v| 247 -> power 0.40 (HIT_CARRY adds the slime's own air-steer velocity)
const mediumFromOuterEdge = swipeHit(95 - RR * Math.SQRT1_2, MID + RR * Math.SQRT1_2, 175, -175);
const gentleUp = swipeHit(113, MID + RR, 0, -126); // power 0.11
const gentleUpFromFloor = swipeHit(113, c.floorY - PLAYER_RADIUS_MM, 13, -126);
const strongest = swipeHit(113, MID + RR, 0, -5000); // full power straight up from mid height
const strongestFromTop = swipeHit(113, PLAYER_RADIUS_MM, 0, -5000); // slime jumped to the top edge
const smash = swipeHit(100, 40, 1500, 1500); // full-power diagonal down from high on the inner coral phone
const flatDrive = swipeHit(100, 40, 5000, 0); // full power, horizontal, high on the screen

function untouchedServe(team: 0 | 1): Flight {
  let s: SimState = { ...createMatch(c, { seed: 1 }), serving: team };
  s = { ...s, phase: 'rally', phaseTicks: 0, serveHoldTicks: SERVE_HOLD_TICKS, ball: servePoint(c, team) };
  let ticks = 0;
  while (s.serveHoldTicks > 0) {
    s = step(s, []).state;
    ticks++;
  }
  const f = flight(s, '', false);
  return { ...f, seconds: f.seconds + ticks * DT };
}
const serve0 = untouchedServe(0);
const serve1 = untouchedServe(1);

// ---------------------------------------------------------------- slime movement (v2.1)
const GROUND_Y = c.floorY - PLAYER_RADIUS_MM;

function stillRally(): SimState {
  return rallyState(c, { x: 35, y: -400 }, { serveHoldTicks: 1e9 });
}

/** One swipe by p0 (outer coral phone, x = 35); stats until it is back on the ground and at rest. */
function slimeMove(vx: number, vy: number): { airtime: number; apexAboveFloorMm: number; minY: number; glideMm: number; settleS: number } {
  let s = step(stillRally(), [swipe('p0', vx, vy)]).state;
  let ticks = 1;
  let air = 0;
  let minY = s.players[0]!.y;
  while (ticks < 600) {
    const p = s.players[0]!;
    if (!p.onGround) air = ticks;
    if (p.onGround && p.vx === 0 && ticks > 1) break;
    s = step(s, []).state;
    minY = Math.min(minY, s.players[0]!.y);
    ticks++;
  }
  return {
    airtime: +((air + (air > 0 ? 1 : 0)) * DT).toFixed(3),
    apexAboveFloorMm: +(GROUND_Y - minY).toFixed(1),
    minY: +minY.toFixed(1),
    glideMm: +(s.players[0]!.x - 35).toFixed(1),
    settleS: +(ticks * DT).toFixed(3),
  };
}

/** Seconds for p0 to travel one phone width (70 mm) with a strong swipe every `every` ticks (0 = one swipe). */
function crossPhone(every: number): number {
  let s = stillRally();
  for (let t = 0; t < 600; t++) {
    const intents = t === 0 || (every > 0 && t % every === 0) ? [swipe('p0', 1000, 0)] : [];
    s = step(s, intents).state;
    if (s.players[0]!.x - 35 >= PHONE_W) return +((t + 1) * DT).toFixed(3);
  }
  return Infinity;
}

const fullJump = slimeMove(0, -1000);
const weakJump = slimeMove(0, -200);
const diagJump = slimeMove(700, -700);
const weakPush = slimeMove(103, 0); // power 0.05
const mediumPush = slimeMove(265, 0); // power 0.44
const strongPush = slimeMove(500, 0); // power 1

describe('slime movement tuning (v2.2)', () => {
  it('reports the measurements', () => {
    console.log(
      'SLIME_TUNING',
      JSON.stringify(
        {
          radiusMm: PLAYER_RADIUS_MM,
          fullJump_0_m1000: fullJump,
          weakJump_0_m200: weakJump,
          diagonalJump_700_m700: diagJump,
          weakPush_103: weakPush,
          mediumPush_265: mediumPush,
          strongPush_500: strongPush,
          crossPhoneOneSwipeS: crossPhone(0),
          crossPhoneSwipeEvery80msS: crossPhone(5),
        },
        null,
        2,
      ),
    );
  });

  it('a full jump stays up 0.8-1.0 s and its apex stays on the screen', () => {
    expect(fullJump.airtime).toBeGreaterThanOrEqual(0.8);
    expect(fullJump.airtime).toBeLessThanOrEqual(1.0);
    expect(fullJump.minY).toBeGreaterThan(PLAYER_RADIUS_MM);
  });

  it('pushes glide and settle: weak < medium < strong, a full-power push settles within ~0.7 s', () => {
    expect(weakPush.glideMm).toBeGreaterThan(2);
    expect(weakPush.glideMm).toBeLessThan(mediumPush.glideMm);
    expect(mediumPush.glideMm).toBeLessThan(strongPush.glideMm);
    expect(strongPush.settleS).toBeLessThan(0.75);
    expect(crossPhone(5)).toBeLessThan(0.4);
  });
});

describe('tuning targets (4 phones, 70 x 150 mm, gap 8)', () => {
  it('reports the measurements', () => {
    const fmt = (f: Flight) => ({
      hit: f.hit,
      seconds: +f.seconds.toFixed(3),
      apexAboveTopMm: +(-f.minY).toFixed(1),
      maxStepMm: +f.maxStepMm.toFixed(2),
      landedX: +f.landedX.toFixed(1),
      landedSide: sideOf(c, f.landedX) === 0 ? 'coral' : 'cyan',
      netHits: f.netHits,
      wallHits: f.wallHits,
    });
    console.log(
      'TUNING',
      JSON.stringify(
        {
          mediumDiagonal_p1_mid_325_m325: fmt(medium),
          mediumDiagonal_p1_outerEdge: fmt(mediumFromOuterEdge),
          gentleUp_p1_mid_0_m200: fmt(gentleUp),
          gentleUp_p1_floor_20_m200: fmt(gentleUpFromFloor),
          strongestUp_p1_mid: fmt(strongest),
          strongestUp_p1_topEdge: fmt(strongestFromTop),
          smashDown_p1: fmt(smash),
          flatDrive_p1_y40: fmt(flatDrive),
          untouchedServeCoral: fmt(serve0),
          untouchedServeCyan: fmt(serve1),
          fortyPercentOfPhoneMm: 0.4 * PHONE_W,
        },
        null,
        2,
      ),
    );
  });

  it('every scripted swipe really hits the ball', () => {
    for (const f of [medium, mediumFromOuterEdge, gentleUp, gentleUpFromFloor, strongest, strongestFromTop, smash, flatDrive]) {
      expect(f.hit).toBe(true);
    }
  });

  it('a medium diagonal swipe from the inner coral phone at mid height clears the net and lands on cyan in 1.0-2.0 s', () => {
    for (const f of [medium, mediumFromOuterEdge]) {
      expect(sideOf(c, f.landedX)).toBe(1);
      expect(f.seconds).toBeGreaterThanOrEqual(1.0);
      expect(f.seconds).toBeLessThanOrEqual(2.0);
    }
  });

  it('a gentle swipe up keeps the ball on your side', () => {
    // (it may fall back onto the hitter's own head and bump around, but it stays on coral)
    for (const f of [gentleUp, gentleUpFromFloor]) expect(sideOf(c, f.landedX)).toBe(0);
  });

  it('the apex of the strongest hit is at most 60 mm above the top edge', () => {
    for (const f of [strongest, strongestFromTop, medium, flatDrive]) expect(f.minY).toBeGreaterThanOrEqual(-60);
  });

  it('an untouched serve hangs 1.5 s and then falls onto the serving side', () => {
    expect(sideOf(c, serve0.landedX)).toBe(0);
    expect(sideOf(c, serve1.landedX)).toBe(1);
    expect(serve0.seconds).toBeGreaterThan(1.5);
  });

  it('per-frame travel stays under 40% of the phone width (28 mm)', () => {
    for (const f of [medium, gentleUp, strongest, strongestFromTop, smash, flatDrive, serve0, serve1]) {
      expect(f.maxStepMm).toBeLessThanOrEqual(0.4 * PHONE_W);
    }
  });
});

// ---------------------------------------------------------------- v2.2 swipe direction targets
/**
 * User feedback after v2.1 on real phones: "if I swipe them they move in that direction". The client
 * now sends the average finger speed of the whole swipe; these are the speeds of typical swipes:
 * gentle 20 mm / 150 ms = 133 mm/s, brisk 30 mm / 80 ms = 375 mm/s. A wide coral side (6 phones) so
 * the free travel is measured without the net wall.
 */
describe('swipe direction targets (v2.2)', () => {
  const wide = buildCourt([
    { playerId: 'a', team: 0, widthMm: 70, heightMm: 150 },
    { playerId: 'b', team: 0, widthMm: 70, heightMm: 150 },
    { playerId: 'c', team: 0, widthMm: 70, heightMm: 150 },
    { playerId: 'd', team: 0, widthMm: 70, heightMm: 150 },
    { playerId: 'e', team: 0, widthMm: 70, heightMm: 150 },
    { playerId: 'f', team: 0, widthMm: 70, heightMm: 150 },
    { playerId: 'g', team: 1, widthMm: 70, heightMm: 150 },
  ]);
  const X0 = 20;
  const GENTLE = 133;
  const BRISK = 375;
  function move(speed: number, deg: number) {
    const a = (deg * Math.PI) / 180;
    const p = { id: 'a', team: 0 as const, x: X0, y: wide.floorY - PLAYER_RADIUS_MM, vx: 0, vy: 0, onGround: true, airBoostsLeft: 1, facing: 1 as -1 | 1 };
    applySwipe(p, Math.cos(a) * speed, -Math.sin(a) * speed);
    const launchDeg = (Math.atan2(-p.vy, p.vx) * 180) / Math.PI;
    let height = 0;
    let settle = -1;
    const ev: SimEvent[] = [];
    for (let t = 0; t < 240; t++) {
      for (let k = 0; k < 4; k++) {
        slimeSubstep(wide, p, DT / 4, ev);
        height = Math.max(height, wide.floorY - PLAYER_RADIUS_MM - p.y);
      }
      if (settle < 0 && p.onGround && p.vx === 0) settle = (t + 1) * DT;
    }
    return { dx: p.x - X0, height, settle, launchDeg };
  }

  it('a gentle horizontal swipe slides at least half a phone (35 mm), flat', () => {
    const m = move(GENTLE, 0);
    expect(m.dx).toBeGreaterThanOrEqual(35);
    expect(m.height).toBe(0);
  });

  it('a brisk horizontal swipe slides onto the next phone (>= 100 mm) and settles within ~0.65 s', () => {
    const m = move(BRISK, 0);
    expect(m.dx).toBeGreaterThanOrEqual(100);
    expect(m.settle).toBeGreaterThan(0);
    expect(m.settle).toBeLessThanOrEqual(0.65);
  });

  it('a straight-up swipe jumps 20 mm (gentle) to ~100 mm (brisk) with no sideways movement', () => {
    const g = move(GENTLE, 90);
    const b = move(BRISK, 90);
    expect(g.height).toBeGreaterThanOrEqual(20);
    expect(g.height).toBeLessThan(40);
    expect(b.height).toBeGreaterThanOrEqual(80);
    expect(b.height).toBeLessThanOrEqual(wide.floorY - 2 * PLAYER_RADIUS_MM);
    expect(Math.abs(g.dx)).toBeLessThan(1e-9);
    expect(Math.abs(b.dx)).toBeLessThan(1e-9);
  });

  it('a 45 deg swipe launches within 5 deg of 45 and lands clearly sideways', () => {
    for (const v of [GENTLE, BRISK]) {
      const m = move(v, 45);
      expect(Math.abs(m.launchDeg - 45)).toBeLessThan(5);
      expect(m.dx).toBeGreaterThan(35);
      expect(m.height).toBeGreaterThan(10);
    }
  });

  it('every angle launches along the swipe; a stronger swipe always moves farther in the same direction', () => {
    for (const deg of [0, 15, 30, 45, 60, 75]) {
      let prev = -1;
      // up to just below SWIPE_MAX_SPEED (faster swipes all have power 1)
      for (let v = 80; v <= 480; v += 40) {
        const m = move(v, deg);
        if (deg > 10) expect(Math.abs(m.launchDeg - deg)).toBeLessThan(5);
        // steep launches reach the vertical cap (scaled as a whole), then the distance stays equal
        if (deg <= 60) expect(m.dx).toBeGreaterThan(prev);
        else expect(m.dx).toBeGreaterThanOrEqual(prev - 1e-9);
        prev = m.dx;
      }
    }
    for (let v = 80, prev = -1; v <= 520; v += 40) {
      const h = move(v, 90).height;
      // impulses above PLAYER_JUMP_MAX_SPEED (swipes faster than ~407 mm/s) all jump the full height
      if (v <= 400) expect(h).toBeGreaterThan(prev);
      else expect(h).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = h;
    }
  });
});
