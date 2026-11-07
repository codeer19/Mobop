import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  BALL_RADIUS_MM,
  COUNTDOWN_TICKS,
  MAX_SPEED,
  MAX_TOUCHES,
  MAX_UP_SPEED,
  MIN_UP_SPEED,
  TICK_HZ,
} from '../src/constants.js';
import { buildCourt } from '../src/court.js';
import { clampHit } from '../src/hit.js';

// The sim tsconfig has no DOM/node types on purpose; tests only need console.log.
declare const console: { log(...args: unknown[]): void };
import { createMatch, rectAt, setPaused, step } from '../src/match.js';
import type { Court, DeviceSlot, Intent, SimEvent, SimState, Team } from '../src/types.js';
import { deepClone } from './helpers.js';

interface Action {
  act: boolean;
  owner: boolean; // true: the player whose phone is under the ball; false: a random player
  player: number;
  kind: 'flick' | 'tap';
  ox: number;
  oy: number;
  vx: number;
  vy: number;
  lag: number;
  pause: number; // 0 = none, 1 = pause, 2 = resume
}

const actionArb: fc.Arbitrary<Action> = fc.record({
  act: fc.boolean(),
  owner: fc.boolean(),
  player: fc.integer({ min: 0, max: 3 }),
  kind: fc.constantFrom('flick' as const, 'flick' as const, 'tap' as const),
  ox: fc.double({ min: -16, max: 16, noNaN: true }),
  oy: fc.double({ min: -16, max: 16, noNaN: true }),
  vx: fc.double({ min: -3500, max: 3500, noNaN: true }),
  vy: fc.double({ min: -3500, max: 1500, noNaN: true }),
  lag: fc.integer({ min: 0, max: 14 }),
  pause: fc.constantFrom(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2),
});

const courtArb: fc.Arbitrary<Court> = fc
  .record({
    n: fc.integer({ min: 2, max: 4 }),
    gap: fc.double({ min: 0, max: 15, noNaN: true }),
    w: fc.array(fc.double({ min: 55, max: 85, noNaN: true }), { minLength: 4, maxLength: 4 }),
    h: fc.array(fc.double({ min: 120, max: 175, noNaN: true }), { minLength: 4, maxLength: 4 }),
  })
  .map(({ n, gap, w, h }) => {
    const coral = n === 3 ? 2 : Math.floor(n / 2);
    const slots: DeviceSlot[] = Array.from({ length: n }, (_, i) => ({
      playerId: `p${i}`,
      team: (i < coral ? 0 : 1) as Team,
      widthMm: w[i]!,
      heightMm: h[i]!,
    }));
    return buildCourt(slots, { gapMm: gap });
  });

function intentFor(s: SimState, a: Action): Intent[] {
  if (!a.act || s.phase !== 'rally') return [];
  const rects = s.court.rects;
  const pid = a.owner ? (rectAt(s.court, s.ball.x)?.playerId ?? 'p0') : rects[a.player % rects.length]!.playerId;
  const base = { playerId: pid, touchX: s.ball.x + a.ox, touchY: s.ball.y + a.oy, renderTick: s.tick - a.lag };
  return a.kind === 'tap' ? [{ kind: 'tap', ...base }] : [{ kind: 'flick', ...base, vx: a.vx, vy: a.vy }];
}

interface Trace {
  states: SimState[];
  events: SimEvent[][];
}

/** Plays the match from the end of the first countdown; actions drive hits and occasional pauses. */
function play(court: Court, seed: number, actions: readonly Action[]): Trace {
  let s = createMatch(court, { seed });
  for (let i = 0; i < COUNTDOWN_TICKS; i++) s = step(s, []).state;
  const states: SimState[] = [s];
  const events: SimEvent[][] = [];
  for (const a of actions) {
    if (a.pause === 1) s = setPaused(s, true);
    else if (a.pause === 2) s = setPaused(s, false);
    const r = step(s, intentFor(s, a));
    s = r.state;
    states.push(s);
    events.push(r.events);
  }
  return { states, events };
}

const actionsArb = fc.array(actionArb, { minLength: 150, maxLength: 400 });
const cfg = { numRuns: 60 };

describe('properties', () => {
  it('is deterministic: same seed and same intents give identical states and events', () => {
    fc.assert(
      fc.property(courtArb, fc.integer(), actionsArb, (court, seed, actions) => {
        const a = play(court, seed, actions);
        const b = play(court, seed, actions);
        expect(b).toEqual(a);
      }),
      cfg,
    );
  });

  it('is pure: step never mutates its input state', () => {
    fc.assert(
      fc.property(courtArb, fc.integer(), actionsArb, (court, seed, actions) => {
        let s = createMatch(court, { seed });
        for (let i = 0; i < COUNTDOWN_TICKS + actions.length; i++) {
          const a = actions[i - COUNTDOWN_TICKS];
          const intents = a ? intentFor(s, a) : [];
          const before = deepClone(s);
          const next = step(s, intents).state;
          expect(s).toEqual(before);
          s = next;
        }
      }),
      { numRuns: 25 },
    );
  });

  it('score never decreases and rises by at most 1 per tick', () => {
    fc.assert(
      fc.property(courtArb, fc.integer(), actionsArb, (court, seed, actions) => {
        const { states } = play(court, seed, actions);
        for (let i = 1; i < states.length; i++) {
          const p = states[i - 1]!.score;
          const q = states[i]!.score;
          expect(q[0]).toBeGreaterThanOrEqual(p[0]);
          expect(q[1]).toBeGreaterThanOrEqual(p[1]);
          expect(q[0] + q[1] - p[0] - p[1]).toBeLessThanOrEqual(1);
        }
      }),
      cfg,
    );
  });

  it('the ball never passes through the net below its top and never enters the net body', () => {
    fc.assert(
      fc.property(courtArb, fc.integer(), actionsArb, (court, seed, actions) => {
        const { states } = play(court, seed, actions);
        const rr = court.netHalfWidth + BALL_RADIUS_MM;
        for (let i = 1; i < states.length; i++) {
          const p = states[i - 1]!;
          const q = states[i]!;
          // only consecutive physics ticks (a resume re-parks the ball at the serve point)
          if (p.phase !== 'rally' || q.phase === 'countdown') continue;
          if (p.ball.x < court.netX !== q.ball.x < court.netX) {
            const t = (court.netX - p.ball.x) / (q.ball.x - p.ball.x);
            const yAt = p.ball.y + t * (q.ball.y - p.ball.y);
            expect(yAt).toBeLessThan(court.netTopY);
          }
          const qy = Math.min(court.floorY, Math.max(court.netTopY, q.ball.y));
          const d = Math.sqrt((q.ball.x - court.netX) ** 2 + (q.ball.y - qy) ** 2);
          expect(d).toBeGreaterThanOrEqual(rr - 1e-6);
        }
      }),
      cfg,
    );
  });

  it('touches.count <= 3 whenever the ball crosses the net', () => {
    fc.assert(
      fc.property(courtArb, fc.integer(), actionsArb, (court, seed, actions) => {
        const { states, events } = play(court, seed, actions);
        for (let i = 0; i < events.length; i++) {
          const before = states[i]!;
          let count = before.touches.count;
          for (const e of events[i]!) {
            if (e.type === 'hit') count = e.touch;
            if (e.type === 'cross') {
              expect(count).toBeLessThanOrEqual(MAX_TOUCHES);
              count = 0;
            }
          }
          if (events[i]!.some((e) => e.type === 'cross')) expect(states[i + 1]!.touches.count).toBe(0);
        }
      }),
      cfg,
    );
  });

  it('speed after any hit is at most MAX_SPEED', () => {
    let hits = 0;
    fc.assert(
      fc.property(courtArb, fc.integer(), actionsArb, (court, seed, actions) => {
        const { events } = play(court, seed, actions);
        for (const e of events.flat()) {
          if (e.type === 'hit') {
            hits++;
            expect(e.power).toBeLessThanOrEqual(MAX_SPEED + 1e-9);
          }
        }
      }),
      cfg,
    );
    expect(hits).toBeGreaterThan(50); // the generator really produces hits
  });

  it('readability: the ball never moves more than 40% of a 70 mm phone (28 mm) in one tick', () => {
    const limit = 0.4 * 70;
    let maxStep = 0;
    let moving = 0;
    fc.assert(
      fc.property(courtArb, fc.integer(), actionsArb, (court, seed, actions) => {
        const { states } = play(court, seed, actions);
        for (let i = 1; i < states.length; i++) {
          const p = states[i - 1]!;
          const q = states[i]!;
          // physics ticks only: serve re-parking (point -> rally, resume -> countdown) is not motion
          if (p.phase !== 'rally' || q.phase === 'countdown') continue;
          const d = Math.hypot(q.ball.x - p.ball.x, q.ball.y - p.ball.y);
          if (d > 0) moving++;
          maxStep = Math.max(maxStep, d);
          expect(d).toBeLessThanOrEqual(limit);
        }
      }),
      cfg,
    );
    expect(moving).toBeGreaterThan(1000);
    // stronger than the rule: bounded by the hit cap plus a little gravity
    expect(maxStep).toBeLessThanOrEqual((MAX_SPEED * 1.1) / TICK_HZ);
    console.log('MAX_MM_PER_TICK', maxStep.toFixed(3));
  });

  it('a touch hits exactly when Bloop is over the toucher\'s phone (whatever the touch position)', () => {
    let tried = 0;
    fc.assert(
      fc.property(courtArb, fc.integer(), actionsArb, (court, seed, actions) => {
        let s = createMatch(court, { seed });
        for (let i = 0; i < COUNTDOWN_TICKS; i++) s = step(s, []).state;
        for (const a of actions) {
          if (s.phase !== 'rally') {
            s = step(s, []).state;
            continue;
          }
          const rect = court.rects[a.player % court.rects.length]!;
          const ready = s.cooldownUntil[rect.playerId] === undefined || s.tick >= s.cooldownUntil[rect.playerId]!;
          const over = s.ball.x >= rect.x && s.ball.x <= rect.x + rect.w && s.ball.y >= -BALL_RADIUS_MM;
          const allowedTeam = s.serveHoldTicks === 0 || rect.team === s.serving;
          // touch anywhere on (or off) the hitter's screen
          const touch = { touchX: rect.x + (a.ox + 16) * (rect.w / 32), touchY: (a.oy + 16) * 5 };
          const intent: Intent = a.kind === 'tap'
            ? { kind: 'tap', playerId: rect.playerId, ...touch, renderTick: s.tick }
            : { kind: 'flick', playerId: rect.playerId, ...touch, vx: a.vx, vy: a.vy, renderTick: s.tick };
          const r = step(s, a.act ? [intent] : []);
          if (a.act) {
            tried++;
            expect(r.events.some((e) => e.type === 'hit')).toBe(ready && over && allowedTeam);
          }
          s = r.state;
        }
      }),
      { numRuns: 40 },
    );
    expect(tried).toBeGreaterThan(1000);
  });

  it('while waiting for the serve Bloop does not move and the clock does not run', () => {
    fc.assert(
      fc.property(courtArb, fc.integer(), actionsArb, (court, seed, actions) => {
        const { states } = play(court, seed, actions);
        for (let i = 1; i < states.length; i++) {
          const p = states[i - 1]!;
          const q = states[i]!;
          // only real ticks (a paused step is a no-op; a resume re-parks the ball for a countdown)
          if (q.tick !== p.tick + 1 || p.phase !== 'rally' || p.serveHoldTicks === 0) continue;
          if (q.phase === 'countdown') continue;
          if (q.serveHoldTicks > 0) {
            expect(q.serveHoldTicks).toBe(p.serveHoldTicks - 1);
            expect(q.ball.x).toBe(p.ball.x);
            expect(q.ball.y).toBe(p.ball.y);
            expect(q.clockTicks).toBe(p.clockTicks);
          }
        }
      }),
      cfg,
    );
  });

  it('clampHit: speed <= MAX_SPEED and MIN_UP_SPEED <= upward speed <= MAX_UP_SPEED for any input', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -1e6, max: 1e6, noNaN: true }),
        fc.double({ min: -1e6, max: 1e6, noNaN: true }),
        (vx, vy) => {
          const v = clampHit(vx, vy);
          expect(Math.hypot(v.vx, v.vy)).toBeLessThanOrEqual(MAX_SPEED + 1e-9);
          expect(-v.vy).toBeGreaterThanOrEqual(MIN_UP_SPEED - 1e-9);
          expect(-v.vy).toBeLessThanOrEqual(MAX_UP_SPEED + 1e-9);
          expect(Number.isFinite(v.vx)).toBe(true);
        },
      ),
      { numRuns: 2000 },
    );
  });
});
