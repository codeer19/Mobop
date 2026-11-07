import { describe, expect, it } from 'vitest';
import { BALL_RADIUS_MM, DT, PLAYER_RADIUS_MM, SERVE_HOLD_TICKS } from '../src/constants.js';
import { createMatch, servePoint, sideOf, step } from '../src/match.js';
import type { SimState } from '../src/types.js';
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
const medium = swipeHit(113 - RR * Math.SQRT1_2, MID + RR * Math.SQRT1_2, 590, -590); // |v| 834 -> power 0.51
const mediumFromOuterEdge = swipeHit(95 - RR * Math.SQRT1_2, MID + RR * Math.SQRT1_2, 590, -590);
const gentleUp = swipeHit(113, MID + RR, 0, -300); // power 0.11
const gentleUpFromFloor = swipeHit(113, c.floorY - PLAYER_RADIUS_MM, 30, -300);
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
          mediumDiagonal_p1_mid_590_m590: fmt(medium),
          mediumDiagonal_p1_outerEdge: fmt(mediumFromOuterEdge),
          gentleUp_p1_mid_0_m300: fmt(gentleUp),
          gentleUp_p1_floor_30_m300: fmt(gentleUpFromFloor),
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
