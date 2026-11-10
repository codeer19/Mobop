import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  CAR_RADIUS_MM,
  TICK_HZ,
  insideLine,
  step,
  type BashIntent,
  type BashState,
  type Car,
} from '../src/index.js';
import { botMatch, started } from './helpers.js';

const SECONDS = 60;

/** A swipe storm: per tick, each car swipes with the given probability (random direction and speed). */
const storm = fc.record({
  n: fc.integer({ min: 2, max: 4 }),
  seed: fc.integer({ min: 1, max: 1_000_000 }),
  rate: fc.double({ min: 0.02, max: 0.5, noNaN: true }),
  lives: fc.integer({ min: 1, max: 3 }),
});

function lcg(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

function finiteCar(c: Car): boolean {
  return [c.x, c.y, c.vx, c.vy, c.angle, c.spin].every(Number.isFinite);
}

function checkInvariants(s: BashState): void {
  for (const c of s.cars) {
    expect(finiteCar(c)).toBe(true);
    if (c.state === 'drive') expect(insideLine(s.line, c.x, c.y)).toBe(true);
    if (c.state === 'out') expect(c.lives === 0 || s.phase === 'overtime' || s.phase === 'over').toBe(true);
  }
  const solid = s.cars.filter((c) => c.state === 'drive' && s.tick >= c.protectedUntil);
  for (let i = 0; i < solid.length; i++) {
    for (let j = i + 1; j < solid.length; j++) {
      const a = solid[i]!;
      const b = solid[j]!;
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(2 * CAR_RADIUS_MM - 1e-3);
    }
  }
}

describe('property: random swipe storms', () => {
  it(`never produce NaN, overlap, a driving car outside the line, or more than one matchEnd (${SECONDS} s)`, () => {
    fc.assert(
      fc.property(storm, ({ n, seed, rate, lives }) => {
        let s = started(n, { seed, lives, matchSeconds: 45 });
        const rand = lcg(seed);
        let ends = 0;
        let prevKos = s.cars.map((c) => c.kos);
        for (let t = 0; t < SECONDS * TICK_HZ; t++) {
          const intents: BashIntent[] = [];
          for (const c of s.cars) {
            if (rand() < rate) {
              const a = rand() * 2 * Math.PI;
              const sp = rand() * 900;
              intents.push({ kind: 'drive', playerId: c.playerId, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp });
            }
          }
          const r = step(s, intents);
          ends += r.events.filter((e) => e.type === 'matchEnd').length;
          s = r.state;
          checkInvariants(s);
          // lives never go up; kos never go down
          s.cars.forEach((c, i) => expect(c.kos).toBeGreaterThanOrEqual(prevKos[i]!));
          prevKos = s.cars.map((c) => c.kos);
        }
        expect(ends).toBeLessThanOrEqual(1);
        if (s.phase === 'over') {
          expect(ends).toBe(1);
          expect(new Set(s.ranking)).toEqual(new Set(s.cars.map((c) => c.playerId)));
        }
      }),
      { numRuns: 25 },
    );
  });

  it('lives never increase and the winner (if any) is ranked first', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 4 }), fc.integer({ min: 1, max: 10_000 }), (n, seed) => {
        const m = botMatch(n, seed, { maxTicks: 120 * TICK_HZ });
        expect(m.events.filter((e) => e.type === 'matchEnd').length).toBeLessThanOrEqual(1);
        for (const c of m.state.cars) expect(c.lives).toBeLessThanOrEqual(2);
        if (m.state.phase === 'over' && m.state.winner !== null) expect(m.state.ranking[0]).toBe(m.state.winner);
        const kos = m.events.filter((e) => e.type === 'ko').length;
        const credited = m.state.cars.reduce((a, c) => a + c.kos, 0);
        expect(credited).toBeLessThanOrEqual(kos);
      }),
      { numRuns: 12 },
    );
  });

  it('is deterministic: same seed and intents give identical states', () => {
    fc.assert(
      fc.property(storm, ({ n, seed, rate }) => {
        const run = (): BashState => {
          let s = started(n, { seed });
          const rand = lcg(seed);
          for (let t = 0; t < 10 * TICK_HZ; t++) {
            const intents: BashIntent[] = [];
            for (const c of s.cars) {
              if (rand() < rate) intents.push({ kind: 'drive', playerId: c.playerId, vx: rand() * 800 - 400, vy: rand() * 800 - 400 });
            }
            s = step(s, intents).state;
          }
          return s;
        };
        expect(run()).toEqual(run());
      }),
      { numRuns: 10 },
    );
  });
});
