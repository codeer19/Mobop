import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  EDGE_MARGIN_MM,
  OBSTACLES,
  TICK_HZ,
  buildTrack,
  checkPlacement,
  entryZoneMm,
  minSpacingMm,
  obstacleHitbox,
  runStartX,
  trackSpeedAt,
  type Obstacle,
  type Track,
} from '../src/index.js';
import { planNext } from '../src/generator.js';
import { analyseRun, playBot, ruleViolations, slots } from './helpers.js';

const layout = fc.record({
  widths: fc.array(fc.integer({ min: 55, max: 80 }), { minLength: 1, maxLength: 4 }),
  gap: fc.integer({ min: 0, max: 15 }),
  seed: fc.integer({ min: 0, max: 2 ** 31 - 1 }),
});

/** The generator's obstacle sequence (independent of when step() commits them). */
function sequence(track: Track, seed: number, n: number): Obstacle[] {
  const out: Obstacle[] = [];
  let spawnedTo = runStartX(track);
  let rng = seed >>> 0;
  let id = 1;
  for (let i = 0; i < n; i++) {
    const p = planNext(track, spawnedTo, rng, id);
    out.push(...p.obstacles);
    spawnedTo = p.spawnedTo;
    rng = p.rng;
    id = p.nextId;
  }
  return out;
}

/** The phone rect (unwrapped) that contains the whole box, or null when any part is outside every phone. */
function phoneContaining(track: Track, x0: number, x1: number): { left: number; w: number } | null {
  const loop = Math.floor(x0 / track.length) * track.length;
  for (const base of [loop - track.length, loop, loop + track.length]) {
    for (const r of track.rects) {
      if (x0 >= base + r.x && x1 <= base + r.x + r.w) return { left: base + r.x, w: r.w };
    }
  }
  return null;
}

describe('obstacle generator: placement properties', () => {
  it('property: never in a gap or the edge margin, never in the entry-safe zone; spacing, ids and unlocks hold', () => {
    fc.assert(
      fc.property(layout, ({ widths, gap, seed }) => {
        const tr = buildTrack(slots(widths), { gapMm: gap });
        const startX = runStartX(tr);
        const list = sequence(tr, seed, 100);
        let prev: Obstacle | null = null;
        for (const o of list) {
          const hb = obstacleHitbox(o, tr);
          const ph = phoneContaining(tr, hb.x0, hb.x1);
          expect(ph, `#${o.id} ${o.kind} at ${o.x} sits in a gap`).not.toBeNull();
          expect(hb.x0).toBeGreaterThanOrEqual(ph!.left + EDGE_MARGIN_MM - 1e-9);
          expect(hb.x1).toBeLessThanOrEqual(ph!.left + ph!.w - EDGE_MARGIN_MM + 1e-9);
          const d = o.x - startX;
          expect(hb.x0).toBeGreaterThanOrEqual(ph!.left + entryZoneMm(trackSpeedAt(tr, d), ph!.w) - 1e-9);
          expect(OBSTACLES[o.kind].unlockMm).toBeLessThanOrEqual(d);
          if (prev) {
            expect(o.id).toBeGreaterThan(prev.id);
            expect(hb.x0 - obstacleHitbox(prev, tr).x1).toBeGreaterThanOrEqual(minSpacingMm(d, tr) - 1e-9);
          }
          expect(checkPlacement(tr, o, prev)).toBeNull();
          prev = o;
        }
      }),
      { numRuns: 40 },
    );
  }, 30_000);

  it('the same inputs always plan the same obstacle (pure)', () => {
    const tr = buildTrack(slots([70, 70, 70]), { gapMm: 8 });
    expect(sequence(tr, 9, 40)).toEqual(sequence(buildTrack(slots([70, 70, 70]), { gapMm: 8 }), 9, 40));
  });

  it('variety on 4 x 70 mm: every phone gets obstacles, overheads by 40 s, pairs later, no kind above 2x its share', () => {
    const tr = buildTrack(slots([70, 70, 70, 70]), { gapMm: 8 });
    const a = analyseRun(tr, 7, 300 * TICK_HZ + 400);
    const phones = tr.rects.map(() => 0);
    const startX = runStartX(tr);
    for (const x of a.list) {
      const hb = obstacleHitbox(x.o, tr);
      const ph = phoneContaining(tr, hb.x0, hb.x1)!;
      phones[tr.rects.findIndex((r) => Math.abs(((ph.left % tr.length) + tr.length) % tr.length - r.x) < 1e-6)]!++;
    }
    expect(Math.min(...phones)).toBeGreaterThan(a.list.length / 8);
    const firstOverhead = a.list.find((x) => !OBSTACLES[x.o.kind].ground)!;
    expect(firstOverhead.l / TICK_HZ).toBeLessThan(40);
    expect(a.list.filter((x) => x.o.id % 2 === 0).length).toBeGreaterThan(5);
    const late = a.list.filter((x) => x.o.x - startX >= 6_000);
    const counts = new Map<string, number>();
    for (const x of late) counts.set(x.o.kind, (counts.get(x.o.kind) ?? 0) + 1);
    expect(counts.size).toBe(10);
    for (const n of counts.values()) expect(n).toBeLessThanOrEqual((2 * late.length) / 10);
  });
});

describe('obstacle generator: fairness through the real step()', () => {
  it('property: action windows, handoff lead, visibility and chaining hold; earliest, latest and random-delay bots survive 5 minutes', () => {
    fc.assert(
      fc.property(layout, ({ widths, gap, seed }) => {
        const tr = buildTrack(slots(widths), { gapMm: gap });
        const a = analyseRun(tr, seed, 300 * TICK_HZ + 400);
        expect(a.list.length).toBeGreaterThan(80);
        expect(ruleViolations(a)).toEqual([]);
        for (const mode of ['earliest', 'latest', 'random'] as const) {
          const r = playBot(a, seed, mode, seed ^ 0x5bd1);
          expect(r.state.phase, `${mode} bot crashed on ${widths.join('/')} gap ${gap} seed ${seed}`).not.toBe('over');
          expect(r.state.phaseTicks).toBeGreaterThanOrEqual(300 * TICK_HZ);
          expect(r.actions.length).toBe(a.list.length);
        }
      }),
      { numRuns: 10 },
    );
  }, 60_000);
});
