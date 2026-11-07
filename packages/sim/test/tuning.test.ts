import { describe, expect, it } from 'vitest';
import { COUNTDOWN_TICKS, DT } from '../src/constants.js';
import { createMatch, servePoint, step } from '../src/match.js';
import type { SimState } from '../src/types.js';
import { court4, flick, rallyState } from './helpers.js';

// The sim tsconfig has no DOM/node types on purpose; tests only need console.log.
declare const console: { log(...args: unknown[]): void };

/**
 * Feel targets from gameplay-rules.md and docs/decisions/0004-physics-tuning.md, measured on the
 * 4-phone court of 70 x 150 mm phones with an 8 mm gap. y = 0 is the top edge of the screens.
 */
const c = court4();
const PHONE_W = 70;

interface Flight {
  seconds: number;
  minY: number;
  maxStepMm: number;
  landedX: number;
}

function flight(s0: SimState): Flight {
  let s = s0;
  let minY = s.ball.y;
  let maxStep = 0;
  let ticks = 0;
  while (s.phase === 'rally' && ticks < 2000) {
    const next = step(s, []).state;
    maxStep = Math.max(maxStep, Math.hypot(next.ball.x - s.ball.x, next.ball.y - s.ball.y));
    minY = Math.min(minY, next.ball.y);
    s = next;
    ticks++;
  }
  return { seconds: ticks * DT, minY, maxStepMm: maxStep, landedX: s.ball.x };
}

/** Ball at rest at (x, y), hit by the owner of that phone with a swipe of (vx, vy) mm/s. */
function hitFrom(x: number, y: number, vx: number, vy: number): SimState {
  const s = rallyState(c, { x, y });
  const pid = c.rects.find((r) => x >= r.x && x <= r.x + r.w)!.playerId;
  const r = step(s, [flick(pid, s.ball, vx, vy, s.tick)]);
  expect(r.events.some((e) => e.type === 'hit')).toBe(true);
  return r.state;
}

function untouchedServe(team: 0 | 1): Flight {
  let s: SimState = { ...createMatch(c, { seed: 1 }), serving: team, ball: servePoint(c, team) };
  for (let i = 0; i < COUNTDOWN_TICKS; i++) s = step(s, []).state;
  expect(s.phase).toBe('rally');
  return flight(s);
}

describe('tuning targets (4 phones, 70 x 150 mm, gap 8)', () => {
  const typical = flight(hitFrom(113, 100, 500, -900)); // inner coral phone, a brisk swipe toward the net
  const outer = flight(hitFrom(35, 100, 500, -900)); // outer coral phone
  const lob = flight(hitFrom(113, 100, 200, -600)); // soft swipe
  const power = flight(hitFrom(35, 100, 3000, -3000)); // full power
  const serve0 = untouchedServe(0);
  const serve1 = untouchedServe(1);

  it('reports the measurements', () => {
    const fmt = (f: Flight) => ({
      seconds: +f.seconds.toFixed(3),
      apexAboveTopMm: +(-f.minY).toFixed(1),
      maxStepMm: +f.maxStepMm.toFixed(2),
      landedX: +f.landedX.toFixed(1),
    });
    console.log(
      'TUNING',
      JSON.stringify(
        {
          typicalHit_113_100_swipe500_m900: fmt(typical),
          outerPhoneHit_35_100_swipe500_m900: fmt(outer),
          softLob_113_100_swipe200_m600: fmt(lob),
          fullPower_35_100_swipe3000_m3000: fmt(power),
          untouchedServeCoral: fmt(serve0),
          untouchedServeCyan: fmt(serve1),
          fortyPercentOfPhoneMm: 0.4 * PHONE_W,
        },
        null,
        2,
      ),
    );
  });

  it('a typical hit from y = 100 lands in 1.2-1.8 s', () => {
    for (const f of [typical, outer]) {
      expect(f.seconds).toBeGreaterThanOrEqual(1.2);
      expect(f.seconds).toBeLessThanOrEqual(1.8);
    }
  });

  it('the apex of any hit from y = 100 is at most 60 mm above the top edge', () => {
    for (const f of [typical, outer, lob, power]) expect(f.minY).toBeGreaterThanOrEqual(-60);
  });

  it('an untouched serve toss gives at least 1.2 s before it hits the floor', () => {
    expect(serve0.seconds).toBeGreaterThanOrEqual(1.2);
    expect(serve1.seconds).toBeGreaterThanOrEqual(1.2);
  });

  it('per-frame travel stays under 40% of the phone width', () => {
    for (const f of [typical, outer, lob, power, serve0, serve1]) {
      expect(f.maxStepMm).toBeLessThanOrEqual(0.4 * PHONE_W);
    }
  });
});
