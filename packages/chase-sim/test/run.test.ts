import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  COUNTDOWN_TICKS,
  DT,
  MM_PER_METRE,
  SPEED_MAX,
  SPEED_START,
  buildTrack,
  createRun,
  scoreMetres,
  setPaused,
  speedAt,
  speedCapFor,
  step,
  trackSpeedAt,
  type ChaseEvent,
  type ChaseIntent,
  type ChaseState,
} from '../src/index.js';
import { analyseRun, deepFreeze, intent, runTicks, slots, started, track4, withObstacles } from './helpers.js';

const allJump = (s: ChaseState): ChaseIntent[] => s.track.rects.map((r) => ({ kind: 'jump' as const, playerId: r.playerId }));

describe('countdown', () => {
  it('emits countdown 3, 2, 1 one second apart, then go after COUNTDOWN_TICKS; the run starts at phaseTicks 0', () => {
    let s = createRun(track4(), { seed: 1 });
    expect(s.phase).toBe('countdown');
    const seen: { i: number; e: ChaseEvent }[] = [];
    for (let i = 0; i < COUNTDOWN_TICKS; i++) {
      const r = step(s, []);
      for (const e of r.events) seen.push({ i, e });
      s = r.state;
    }
    expect(seen).toEqual([
      { i: 0, e: { type: 'countdown', secondsLeft: 3 } },
      { i: 60, e: { type: 'countdown', secondsLeft: 2 } },
      { i: 120, e: { type: 'countdown', secondsLeft: 1 } },
      { i: COUNTDOWN_TICKS - 1, e: { type: 'go' } },
    ]);
    expect(s.phase).toBe('run');
    expect(s.phaseTicks).toBe(0);
    expect(s.tick).toBe(COUNTDOWN_TICKS);
  });

  it('the ghost does not move during the countdown and intents are ignored', () => {
    const s0 = createRun(track4(), { seed: 1 });
    const { state, events } = runTicks(s0, COUNTDOWN_TICKS - 1, allJump);
    expect(state.ghost).toEqual(s0.ghost);
    expect(state.distance).toBe(0);
    expect(events.every((e) => e.type === 'countdown')).toBe(true);
  });
});

describe('pause', () => {
  it('while paused step returns the same state and no events, intents included', () => {
    const s = setPaused(started(track4()), true);
    const r = step(s, intent(s, 'jump'));
    expect(r.state).toBe(s);
    expect(r.events).toEqual([]);
    const resumed = setPaused(s, false);
    expect(resumed.paused).toBe(false);
    expect(step(resumed, intent(resumed, 'jump')).events.some((e) => e.type === 'jump')).toBe(true);
    expect(setPaused(resumed, false)).toBe(resumed);
  });
});

describe('auto-run and speed ramp', () => {
  it('the ghost runs on its own: distance grows by speed * DT per tick; score is whole metres', () => {
    let s = withObstacles(started(track4()), []);
    for (let i = 0; i < 120; i++) {
      const next = step(s, []).state;
      expect(next.distance - s.distance).toBeCloseTo(s.speed * DT, 9);
      expect(next.ghost.x - s.ghost.x).toBeCloseTo(s.speed * DT, 9);
      s = next;
    }
    expect(scoreMetres(s.distance)).toBe(Math.floor(s.distance / MM_PER_METRE));
    expect(scoreMetres(29.99)).toBe(2);
  });

  it('speed starts at SPEED_START on a standard track, never decreases and stays under the track cap', () => {
    const a = analyseRun(buildTrack(slots([80, 80, 80, 80]), { gapMm: 15 }), 1, 180 * 60);
    const cap = speedCapFor(a.track);
    expect(a.states[0]!.speed).toBe(SPEED_START);
    for (let k = 1; k < a.states.length; k++) {
      const s = a.states[k]!;
      expect(s.speed).toBeGreaterThanOrEqual(a.states[k - 1]!.speed);
      expect(s.speed).toBeLessThanOrEqual(Math.min(SPEED_MAX, cap) + 1e-9);
      expect(s.speed).toBe(trackSpeedAt(a.track, s.distance));
    }
    expect(a.states[a.states.length - 1]!.speed).toBeGreaterThan(0.95 * cap);
    expect(cap).toBeGreaterThan(SPEED_START);
  });

  it('property: trackSpeedAt is monotonic, <= speedAt and <= the cap; speedAt is monotonic and capped', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 55, max: 80 }), { minLength: 1, maxLength: 4 }),
        fc.integer({ min: 0, max: 15 }),
        fc.array(fc.double({ min: 0, max: 60_000, noNaN: true }), { minLength: 2, maxLength: 20 }),
        (widths, gap, ds) => {
          const tr = buildTrack(slots(widths), { gapMm: gap });
          const sorted = [...ds].sort((p, q) => p - q);
          for (let i = 0; i < sorted.length; i++) {
            const d = sorted[i]!;
            const v = trackSpeedAt(tr, d);
            expect(v).toBeLessThanOrEqual(speedAt(d) + 1e-9);
            expect(v).toBeLessThanOrEqual(speedCapFor(tr) + 1e-9);
            expect(speedAt(d)).toBeLessThanOrEqual(SPEED_MAX);
            if (i > 0) {
              expect(v).toBeGreaterThanOrEqual(trackSpeedAt(tr, sorted[i - 1]!) - 1e-9);
              expect(speedAt(d)).toBeGreaterThanOrEqual(speedAt(sorted[i - 1]!));
            }
          }
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe('crash and run end', () => {
  it('exactly one crash and one runEnd; nothing but phaseTicks advances after over', () => {
    const s0 = started(track4());
    let s = withObstacles(s0, [{ id: 1, kind: 'crate', x: s0.ghost.x + 30 }]);
    const events: ChaseEvent[] = [];
    while (s.phase === 'run') {
      const r = step(s, []);
      events.push(...r.events);
      s = r.state;
    }
    const crash = events.filter((e) => e.type === 'crash');
    const end = events.filter((e) => e.type === 'runEnd');
    expect(crash).toEqual([{ type: 'crash', x: s.ghost.x, obstacleId: 1, kind: 'crate', slot: 0 }]);
    expect(end).toEqual([{ type: 'runEnd', distance: s.distance }]);
    expect(s.phase).toBe('over');
    expect(s.crashedInto).toBe(1);
    expect(s.ghost.state).toBe('crash');
    const after = runTicks(s, 120, allJump);
    expect(after.events).toEqual([]);
    expect({ ...after.state, phaseTicks: 0 }).toEqual({ ...s, phaseTicks: 0 });
    expect(after.state.phaseTicks).toBe(s.phaseTicks + 120);
  });
});

describe('purity, independence and determinism', () => {
  it('createRun twice gives independent states with no shared mutable objects', () => {
    const t = track4();
    const a = createRun(t, { seed: 5 });
    const b = createRun(t, { seed: 5 });
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
    expect(a.ghost).not.toBe(b.ghost);
    expect(a.obstacles).not.toBe(b.obstacles);
    a.obstacles.forEach((o, i) => expect(o).not.toBe(b.obstacles[i]));
    // Mutating one (which the sim never does) leaves the other alone.
    a.ghost.x = -1;
    a.obstacles[0]!.x = -1;
    a.obstacles.length = 0;
    expect(b.ghost.x).toBeGreaterThan(0);
    expect(b.obstacles.length).toBeGreaterThan(0);
    expect(b.obstacles[0]!.x).toBeGreaterThan(0);
    expect(createRun(t, { seed: 5 })).toEqual(b);
  });

  it('step never mutates its input (deep-frozen states through countdown, jumps, slides, handoffs, a crash)', () => {
    let s = deepFreeze(createRun(track4(), { seed: 3 }));
    for (let i = 0; i < COUNTDOWN_TICKS + 1500 && s.phase !== 'over'; i++) {
      const intents: ChaseIntent[] = i % 47 === 0 ? intent(s, 'jump') : i % 53 === 0 ? intent(s, 'slide') : [];
      const snapshot = JSON.stringify(s);
      const next = step(s, intents).state;
      expect(JSON.stringify(s)).toBe(snapshot);
      s = deepFreeze(next);
    }
    expect(s.tick).toBeGreaterThan(COUNTDOWN_TICKS);
  });

  it('property: same seed and intents give identical states; other seeds give other obstacles', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2 ** 31 - 1 }),
        fc.array(fc.tuple(fc.integer({ min: 0, max: 900 }), fc.constantFrom('jump' as const, 'slide' as const)), { maxLength: 30 }),
        (seed, plan) => {
          const t = buildTrack(slots([70, 66, 72]), { gapMm: 6 });
          const at = new Map(plan.map(([k, kind]) => [k, kind]));
          const play = (): string[] => {
            let s = createRun(t, { seed });
            const out: string[] = [];
            for (let i = 0; i < COUNTDOWN_TICKS + 900; i++) {
              const kind = at.get(i - COUNTDOWN_TICKS);
              const r = step(s, kind ? intent(s, kind) : []);
              s = r.state;
              out.push(JSON.stringify(r));
            }
            return out;
          };
          expect(play()).toEqual(play());
        },
      ),
      { numRuns: 8 },
    );
    const t = track4();
    expect(createRun(t, { seed: 1 }).obstacles).not.toEqual(createRun(t, { seed: 2 }).obstacles);
  });

  it('rejects a non-finite seed', () => {
    expect(() => createRun(track4(), { seed: Number.NaN })).toThrow();
  });
});
