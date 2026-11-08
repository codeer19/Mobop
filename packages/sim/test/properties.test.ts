import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  AIR_BOOSTS,
  BALL_RADIUS_MM,
  COUNTDOWN_TICKS,
  MAX_SUBSTEP_MM,
  PLAYER_MAX_SPEED,
  PLAYER_RADIUS_MM,
  TICK_HZ,
} from '../src/constants.js';
import { buildCourt } from '../src/court.js';
import { createMatch, setPaused, sideOf, step } from '../src/match.js';
import { slimeXRange } from '../src/physics.js';
import type { Court, DeviceSlot, Intent, SimEvent, SimState, Team } from '../src/types.js';
import { coralCount, deepClone } from './helpers.js';

// The sim tsconfig has no DOM/node types on purpose; tests only need console.log.
declare const console: { log(...args: unknown[]): void };

interface Action {
  act: number; // 0..3: how many players act this tick (0 most often)
  player: number;
  kind: 'flick' | 'tap';
  vx: number;
  vy: number;
  pause: number; // 0 = none, 1 = pause, 2 = resume
}

const actionArb: fc.Arbitrary<Action> = fc.record({
  act: fc.constantFrom(0, 0, 0, 0, 1, 1, 2, 3),
  player: fc.integer({ min: 0, max: 3 }),
  kind: fc.constantFrom('flick' as const, 'flick' as const, 'flick' as const, 'tap' as const),
  vx: fc.double({ min: -4000, max: 4000, noNaN: true }),
  vy: fc.double({ min: -4000, max: 2500, noNaN: true }),
  // rare pauses (about once per 800 ticks); a pause lasts ~20 ticks (resume on an idle match is a no-op)
  pause: fc.integer({ min: 0, max: 799 }).map((v) => (v === 0 ? 1 : v <= 40 ? 2 : 0)),
});

const courtArb: fc.Arbitrary<Court> = fc
  .record({
    n: fc.integer({ min: 2, max: 4 }),
    gap: fc.double({ min: 0, max: 15, noNaN: true }),
    w: fc.array(fc.double({ min: 55, max: 85, noNaN: true }), { minLength: 4, maxLength: 4 }),
    h: fc.array(fc.double({ min: 120, max: 175, noNaN: true }), { minLength: 4, maxLength: 4 }),
  })
  .map(({ n, gap, w, h }) => {
    const coral = coralCount(n);
    const slots: DeviceSlot[] = Array.from({ length: n }, (_, i) => ({
      playerId: `p${i}`,
      team: (i < coral ? 0 : 1) as Team,
      widthMm: w[i]!,
      heightMm: h[i]!,
    }));
    return buildCourt(slots, { gapMm: gap });
  });

/**
 * Intents for one tick. To get many real ball contacts, acting players swipe toward the ball half of
 * the time (direction from the slime to the ball, random speed), otherwise in a random direction.
 */
function intentsFor(s: SimState, a: Action): Intent[] {
  const out: Intent[] = [];
  const n = s.players.length;
  // the first actor is the slime nearest to the ball, the others are picked by the generator
  let nearest = 0;
  s.players.forEach((p, i) => {
    const q = s.players[nearest]!;
    if (Math.hypot(p.x - s.ball.x, p.y - s.ball.y) < Math.hypot(q.x - s.ball.x, q.y - s.ball.y)) nearest = i;
  });
  for (let k = 0; k < a.act; k++) {
    const p = s.players[k === 0 ? nearest : (a.player + k) % n]!;
    const base = { playerId: p.id, touchX: p.x, touchY: p.y, renderTick: s.tick };
    if (a.kind === 'tap') {
      out.push({ kind: 'tap', ...base });
    } else if (k % 2 === 0) {
      const dx = s.ball.x - p.x;
      const dy = s.ball.y - p.y;
      const l = Math.hypot(dx, dy) || 1;
      const sp = Math.hypot(a.vx, a.vy);
      out.push({ kind: 'flick', ...base, vx: (dx / l) * sp, vy: (dy / l) * sp });
    } else {
      out.push({ kind: 'flick', ...base, vx: a.vx, vy: a.vy });
    }
  }
  return out;
}

interface Trace {
  states: SimState[];
  events: SimEvent[][];
}

/** Plays from the end of the first countdown; actions drive swipes and occasional pauses. */
function play(court: Court, seed: number, actions: readonly Action[], pointsToWin = 50): Trace {
  let s = createMatch(court, { seed, pointsToWin });
  for (let i = 0; i < COUNTDOWN_TICKS; i++) s = step(s, []).state;
  const states: SimState[] = [s];
  const events: SimEvent[][] = [];
  for (const a of actions) {
    if (a.pause === 1) s = setPaused(s, true);
    else if (a.pause === 2) s = setPaused(s, false);
    const r = step(s, intentsFor(s, a));
    s = r.state;
    states.push(s);
    events.push(r.events);
  }
  return { states, events };
}

/** True for consecutive states joined by one real physics tick of a rally (no pause, reset or resume). */
function physicsTick(p: SimState, q: SimState): boolean {
  return q.tick === p.tick + 1 && p.phase === 'rally' && q.phase !== 'countdown' && !(p.paused || q.paused);
}

const actionsArb = fc.array(actionArb, { minLength: 600, maxLength: 1200 });
// endOnFailure: shrinking 1000-tick traces is very slow; the reported seed/path replays a failure.
const cfg = { numRuns: 40, endOnFailure: true };

describe('properties', () => {
  it('is deterministic: same seed and same intents give identical states and events', () => {
    fc.assert(
      fc.property(courtArb, fc.integer(), actionsArb, (court, seed, actions) => {
        expect(play(court, seed, actions)).toEqual(play(court, seed, actions));
      }),
      { numRuns: 30 },
    );
  });

  it('is pure: step never mutates its input state', () => {
    fc.assert(
      fc.property(courtArb, fc.integer(), actionsArb, (court, seed, actions) => {
        let s = createMatch(court, { seed });
        for (let i = 0; i < COUNTDOWN_TICKS + actions.length; i++) {
          const a = actions[i - COUNTDOWN_TICKS];
          const intents = a ? intentsFor(s, a) : [];
          const before = deepClone(s);
          const next = step(s, intents).state;
          expect(s).toEqual(before);
          s = next;
        }
      }),
      { numRuns: 20 },
    );
  });

  it('score never decreases, rises by at most 1 per tick, and only after the ball touched the floor', () => {
    let points = 0;
    fc.assert(
      fc.property(courtArb, fc.integer(), actionsArb, (court, seed, actions) => {
        // lazier players (act on every 10th tick at most) so that many rallies end in a point
        const lazy = actions.map((a, i) => (i % 10 === 0 ? a : { ...a, act: 0 }));
        const { states, events } = play(court, seed, lazy, 50);
        for (let i = 1; i < states.length; i++) {
          const p = states[i - 1]!.score;
          const q = states[i]!.score;
          const ev = events[i - 1]!;
          expect(q[0]).toBeGreaterThanOrEqual(p[0]);
          expect(q[1]).toBeGreaterThanOrEqual(p[1]);
          const d = q[0] + q[1] - p[0] - p[1];
          expect(d).toBeLessThanOrEqual(1);
          const floors = ev.filter((e) => e.type === 'floor');
          const pts = ev.filter((e) => e.type === 'point');
          expect(pts.length).toBe(d);
          expect(floors.length).toBe(d);
          if (d === 1) {
            points++;
            const f = floors[0]!;
            const pt = pts[0]!;
            if (f.type === 'floor' && pt.type === 'point') {
              expect(pt.scorer).toBe(f.team === 0 ? 1 : 0);
              expect(f.team).toBe(sideOf(court, f.x));
              expect(states[i]!.serving).toBe(f.team);
            }
          }
        }
      }),
      cfg,
    );
    // the generated players still keep the ball up well, so this only proves that points really happen
    expect(points).toBeGreaterThan(8);
  });

  it('the ball never passes through the net below its top and never enters the net body', () => {
    fc.assert(
      fc.property(courtArb, fc.integer(), actionsArb, (court, seed, actions) => {
        const { states } = play(court, seed, actions);
        const rr = court.netHalfWidth + BALL_RADIUS_MM;
        for (let i = 1; i < states.length; i++) {
          const p = states[i - 1]!;
          const q = states[i]!;
          if (!physicsTick(p, q)) continue;
          if (p.ball.x < court.netX !== q.ball.x < court.netX) {
            const t = (court.netX - p.ball.x) / (q.ball.x - p.ball.x);
            const yAt = p.ball.y + t * (q.ball.y - p.ball.y);
            expect(yAt).toBeLessThan(court.netTopY);
          }
          const qy = Math.min(court.floorY, Math.max(court.netTopY, q.ball.y));
          const d = Math.hypot(q.ball.x - court.netX, q.ball.y - qy);
          expect(d).toBeGreaterThanOrEqual(rr - 1e-6);
        }
      }),
      cfg,
    );
  });

  it('the ball never tunnels through a (dashing) slime and never stays inside one', () => {
    const rr = PLAYER_RADIUS_MM + BALL_RADIUS_MM;
    let contacts = 0;
    fc.assert(
      fc.property(courtArb, fc.integer(), actionsArb, (court, seed, actions) => {
        const { states, events } = play(court, seed, actions);
        for (let i = 1; i < states.length; i++) {
          const p = states[i - 1]!;
          const q = states[i]!;
          contacts += events[i - 1]!.filter((e) => e.type === 'hit' || e.type === 'bump').length;
          if (!physicsTick(p, q) || q.phase !== 'rally') continue;
          for (let k = 0; k < q.players.length; k++) {
            const a = q.players[k]!;
            const d = Math.hypot(q.ball.x - a.x, q.ball.y - a.y);
            // at most one substep of relative motion can remain as overlap at the end of a tick
            expect(d).toBeGreaterThanOrEqual(rr - MAX_SUBSTEP_MM - 1e-6);
          }
        }
      }),
      cfg,
    );
    // coverage check only: the property above must have seen many real contacts (smaller v2.1 slimes touch less often)
    expect(contacts).toBeGreaterThan(120);
  });

  it('slimes stay on their team side, inside the screen and above the floor, and never exceed the speed cap from a swipe', () => {
    fc.assert(
      fc.property(courtArb, fc.integer(), actionsArb, (court, seed, actions) => {
        const { states, events } = play(court, seed, actions);
        for (const s of states) {
          s.players.forEach((p) => {
            const { lo, hi } = slimeXRange(court, p.team);
            expect(p.x).toBeGreaterThanOrEqual(lo - 1e-9);
            expect(p.x).toBeLessThanOrEqual(hi + 1e-9);
            expect(p.y).toBeGreaterThanOrEqual(PLAYER_RADIUS_MM - 1e-9);
            expect(p.y).toBeLessThanOrEqual(court.floorY - PLAYER_RADIUS_MM + 1e-9);
            expect(sideOf(court, p.x)).toBe(p.team);
            expect(p.airBoostsLeft).toBeGreaterThanOrEqual(0);
            expect(p.airBoostsLeft).toBeLessThanOrEqual(AIR_BOOSTS);
          });
        }
        for (const ev of events) {
          for (const e of ev) {
            if (e.type === 'dash') expect(Math.hypot(e.vx, e.vy)).toBeLessThanOrEqual(PLAYER_MAX_SPEED + 1e-9);
          }
        }
      }),
      cfg,
    );
  }, 30_000); // ~3 s alone; hit the 5 s default once when run in parallel with other suites

  it('T6: a slime never crosses the net plane, at any height, under random swipes', () => {
    // every slime swipes hard toward the net from random heights; the ball is held far away
    const swipeArb = fc.array(
      fc.record({ vx: fc.double({ min: -3000, max: 3000, noNaN: true }), vy: fc.double({ min: -3000, max: 3000, noNaN: true }), every: fc.integer({ min: 1, max: 12 }) }),
      { minLength: 20, maxLength: 60 },
    );
    fc.assert(
      fc.property(courtArb, swipeArb, (court, swipes) => {
        let s: SimState = { ...createMatch(court, { seed: 1 }), phase: 'rally', phaseTicks: 0, serveHoldTicks: 1e9, ball: { x: 0, y: -5000, vx: 0, vy: 0 } };
        let t = 0;
        for (const w of swipes) {
          for (let k = 0; k < w.every; k++, t++) {
            const intents: Intent[] =
              k === 0
                ? s.players.map((p) => ({ kind: 'flick', playerId: p.id, touchX: 0, touchY: 0, vx: (p.team === 0 ? 1 : -1) * Math.abs(w.vx), vy: w.vy, renderTick: s.tick }))
                : [];
            const prev = s;
            s = step(s, intents).state;
            s.players.forEach((p, i) => {
              const before = prev.players[i]!;
              expect(sideOf(court, p.x)).toBe(p.team);
              expect(sideOf(court, before.x)).toBe(p.team);
              expect(Math.abs(p.x - court.netX)).toBeGreaterThanOrEqual(court.netHalfWidth + PLAYER_RADIUS_MM - 1e-9);
            });
          }
        }
      }),
      { numRuns: 60 },
    );
  });

  it('one swipe hits at most once: a hit always consumes the swing', () => {
    let hits = 0;
    fc.assert(
      fc.property(courtArb, fc.integer(), actionsArb, (court, seed, actions) => {
        const { states, events } = play(court, seed, actions);
        for (let i = 0; i < events.length; i++) {
          const byPlayer = new Map<string, number>();
          for (const e of events[i]!) {
            if (e.type !== 'hit') continue;
            hits++;
            expect(e.power).toBeGreaterThanOrEqual(0);
            expect(e.power).toBeLessThanOrEqual(1);
            byPlayer.set(e.playerId, (byPlayer.get(e.playerId) ?? 0) + 1);
          }
          for (const [id, n] of byPlayer) {
            expect(n).toBe(1);
            expect(states[i + 1]!.players.find((p) => p.id === id)!.swingUntil).toBe(0);
          }
        }
      }),
      cfg,
    );
    expect(hits).toBeGreaterThan(100);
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
          if (!physicsTick(p, q)) continue;
          const d = Math.hypot(q.ball.x - p.ball.x, q.ball.y - p.ball.y);
          if (d > 0) moving++;
          maxStep = Math.max(maxStep, d);
          expect(d).toBeLessThanOrEqual(limit);
        }
      }),
      cfg,
    );
    expect(moving).toBeGreaterThan(1000);
    console.log('MAX_BALL_MM_PER_TICK', maxStep.toFixed(3), 'limit', limit, 'at', TICK_HZ, 'Hz');
  });

  it('while the serve ball hangs it does not move', () => {
    fc.assert(
      fc.property(courtArb, fc.integer(), actionsArb, (court, seed, actions) => {
        const { states } = play(court, seed, actions);
        for (let i = 1; i < states.length; i++) {
          const p = states[i - 1]!;
          const q = states[i]!;
          if (!physicsTick(p, q) || p.serveHoldTicks === 0) continue;
          if (q.serveHoldTicks > 0) {
            expect(q.serveHoldTicks).toBe(p.serveHoldTicks - 1);
            expect(q.ball).toEqual(p.ball);
          }
        }
      }),
      cfg,
    );
  });

  it('mood is always happy and goldenPoint always false', () => {
    fc.assert(
      fc.property(courtArb, fc.integer(), actionsArb, (court, seed, actions) => {
        for (const s of play(court, seed, actions, 3).states) {
          expect(s.mood).toBe('happy');
          expect(s.goldenPoint).toBe(false);
        }
      }),
      { numRuns: 20 },
    );
  });
});
