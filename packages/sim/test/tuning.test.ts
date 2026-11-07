import { describe, expect, it } from 'vitest';
import { COUNTDOWN_TICKS, DT, SERVE_HOLD_TICKS } from '../src/constants.js';
import { createMatch, servePoint, sideOf, step } from '../src/match.js';
import type { SimState } from '../src/types.js';
import { court4, flick, rallyState, tap } from './helpers.js';

// The sim tsconfig has no DOM/node types on purpose; tests only need console.log.
declare const console: { log(...args: unknown[]): void };

/**
 * Feel targets from gameplay-rules.md and docs/decisions/0004-physics-tuning.md, measured on the
 * 4-phone court of 70 x 150 mm phones with an 8 mm gap. y = 0 is the top edge of the screens.
 * Rects: p0 0..70, p1 78..148 (coral), p2 156..226, p3 234..304 (cyan); netX 152; floorY 132.
 */
const c = court4();
const PHONE_W = 70;

interface Flight {
  seconds: number;
  minY: number;
  maxStepMm: number;
  landedX: number;
  netHits: number;
}

function flight(s0: SimState): Flight {
  let s = s0;
  let minY = s.ball.y;
  let maxStep = 0;
  let ticks = 0;
  let netHits = 0;
  while (s.phase === 'rally' && ticks < 2000) {
    const r = step(s, []);
    const next = r.state;
    netHits += r.events.filter((e) => e.type === 'net').length;
    maxStep = Math.max(maxStep, Math.hypot(next.ball.x - s.ball.x, next.ball.y - s.ball.y));
    minY = Math.min(minY, next.ball.y);
    s = next;
    ticks++;
  }
  return { seconds: ticks * DT, minY, maxStepMm: maxStep, landedX: s.ball.x, netHits };
}

const ownerOf = (x: number) => c.rects.find((r) => x >= r.x && x <= r.x + r.w)!.playerId;

/** Ball at rest at (x, y), hit by the owner of that phone with a swipe of (vx, vy) mm/s. */
function hitFrom(x: number, y: number, vx: number, vy: number): SimState {
  const s = rallyState(c, { x, y });
  const r = step(s, [flick(ownerOf(x), s.ball, vx, vy, s.tick)]);
  expect(r.events.some((e) => e.type === 'hit')).toBe(true);
  return r.state;
}

/** Ball at rest at (x, y), tapped by the owner of that phone (touch far from Bloop, at the bottom). */
function tapFrom(x: number, y: number): SimState {
  const s = rallyState(c, { x, y });
  const r = step(s, [{ ...tap(ownerOf(x), s.ball, s.tick), touchY: 140 }]);
  expect(r.events.some((e) => e.type === 'hit')).toBe(true);
  return r.state;
}

function untouchedServe(team: 0 | 1): Flight {
  let s: SimState = { ...createMatch(c, { seed: 1 }), serving: team, ball: servePoint(c, team) };
  for (let i = 0; i < COUNTDOWN_TICKS + SERVE_HOLD_TICKS; i++) s = step(s, []).state;
  expect(s.phase).toBe('rally');
  expect(s.serveHoldTicks).toBe(0);
  return flight(s);
}

describe('tuning targets (4 phones, 70 x 150 mm, gap 8)', () => {
  // Inner coral phone, a steep swipe toward the net (the net body is 19 mm from the ball centre now
  // that R = 11, so a flat swipe from 20 mm in front of the net clips it: see netClip below).
  const typical = flight(hitFrom(113, 100, 300, -900));
  const outer = flight(hitFrom(35, 100, 500, -900)); // outer coral phone, brisk swipe
  const lob = flight(hitFrom(113, 100, 200, -600)); // soft swipe
  const power = flight(hitFrom(35, 100, 3000, -3000)); // full power
  const netClip = flight(hitFrom(113, 100, 500, -900)); // flat swipe close to the net: reported only
  const tapInner = flight(tapFrom(113, 90)); // a tap on the inner coral phone, lower half of the screen
  const tapInnerHigh = flight(tapFrom(113, 80));
  const tapInnerLow = flight(tapFrom(113, 115));
  const tapInnerCyan = flight(tapFrom(191, 90)); // mirror: inner cyan phone
  const tapOuter = flight(tapFrom(35, 90)); // outer phone
  const serveTap = flight(tapFrom(servePoint(c, 0).x, servePoint(c, 0).y)); // a tap serve from the serve point: reported only
  const serve0 = untouchedServe(0);
  const serve1 = untouchedServe(1);

  it('reports the measurements', () => {
    const fmt = (f: Flight) => ({
      seconds: +f.seconds.toFixed(3),
      apexAboveTopMm: +(-f.minY).toFixed(1),
      maxStepMm: +f.maxStepMm.toFixed(2),
      landedX: +f.landedX.toFixed(1),
      landedSide: sideOf(c, f.landedX) === 0 ? 'coral' : 'cyan',
      netHits: f.netHits,
    });
    console.log(
      'TUNING',
      JSON.stringify(
        {
          typicalHit_113_100_swipe300_m900: fmt(typical),
          outerPhoneHit_35_100_swipe500_m900: fmt(outer),
          softLob_113_100_swipe200_m600: fmt(lob),
          fullPower_35_100_swipe3000_m3000: fmt(power),
          netClip_113_100_swipe500_m900: fmt(netClip),
          tap_113_80: fmt(tapInnerHigh),
          tap_113_90: fmt(tapInner),
          tap_113_115: fmt(tapInnerLow),
          tap_191_90: fmt(tapInnerCyan),
          tap_35_90: fmt(tapOuter),
          serveTap_113_37_5: fmt(serveTap),
          untouchedServeCoral: fmt(serve0),
          untouchedServeCyan: fmt(serve1),
          fortyPercentOfPhoneMm: 0.4 * PHONE_W,
        },
        null,
        2,
      ),
    );
  });

  it('a typical swipe toward the net from y = 100 crosses it and lands in 1.2-1.8 s', () => {
    for (const f of [typical, outer]) {
      expect(sideOf(c, f.landedX)).toBe(1);
      expect(f.seconds).toBeGreaterThanOrEqual(1.2);
      expect(f.seconds).toBeLessThanOrEqual(1.8);
    }
  });

  it('a tap from the lower half of the inner phone arcs over the net onto the other side', () => {
    for (const f of [tapInnerHigh, tapInner, tapInnerLow]) {
      expect(sideOf(c, f.landedX)).toBe(1);
      expect(f.netHits).toBe(0);
      expect(f.seconds).toBeGreaterThanOrEqual(1.2);
      expect(f.seconds).toBeLessThanOrEqual(1.8);
    }
    expect(sideOf(c, tapInnerCyan.landedX)).toBe(0);
    expect(tapInnerCyan.netHits).toBe(0);
    // from the outer phone a tap also clears the net
    expect(sideOf(c, tapOuter.landedX)).toBe(1);
  });

  it('the apex of any clean hit from the lower half is at most 60 mm above the top edge', () => {
    for (const f of [typical, outer, lob, power, tapInnerHigh, tapInner, tapInnerLow, tapOuter]) {
      expect(f.minY).toBeGreaterThanOrEqual(-60);
    }
  });

  it('an untouched serve toss gives at least 1.2 s before it hits the floor', () => {
    expect(serve0.seconds).toBeGreaterThanOrEqual(1.2);
    expect(serve1.seconds).toBeGreaterThanOrEqual(1.2);
  });

  it('per-frame travel stays under 40% of the phone width', () => {
    for (const f of [typical, outer, lob, power, tapInner, tapOuter, serve0, serve1]) {
      expect(f.maxStepMm).toBeLessThanOrEqual(0.4 * PHONE_W);
    }
  });
});
