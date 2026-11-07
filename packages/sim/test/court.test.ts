import { describe, expect, it } from 'vitest';
import { DEFAULT_GAP_MM, FLOOR_HEIGHT_MM, NET_HEIGHT_FRACTION, NET_OVERLAP_MM } from '../src/constants.js';
import { buildCourt } from '../src/court.js';
import { rectAt, sideOf } from '../src/match.js';
import { slots } from './helpers.js';

describe('buildCourt', () => {
  it('lays out 2 phones (1 v 1) with the net in the middle of the centre gap', () => {
    const c = buildCourt(slots(2));
    expect(c.rects.map((r) => [r.x, r.y, r.w, r.h])).toEqual([
      [0, 0, 70, 150],
      [78, 0, 70, 150],
    ]);
    expect(c.width).toBe(148);
    expect(c.netX).toBe(74);
    expect(c.gapMm).toBe(DEFAULT_GAP_MM);
    expect(c.netHalfWidth).toBe(DEFAULT_GAP_MM / 2 + NET_OVERLAP_MM);
    expect(c.floorY).toBe(150 - FLOOR_HEIGHT_MM);
    expect(c.netTopY).toBeCloseTo(c.floorY - NET_HEIGHT_FRACTION * 150, 9);
  });

  it('lays out 3 phones (1 v 2: Coral x1, Cyan x2) with the net between the 1st and 2nd phone', () => {
    const c = buildCourt(slots(3));
    expect(c.rects.map((r) => r.team)).toEqual([0, 1, 1]);
    expect(c.rects.map((r) => r.x)).toEqual([0, 78, 156]);
    expect(c.netX).toBe(74);
    expect(c.width).toBe(226);
  });

  it('lays out 4 phones (2 v 2: Coral x2, Cyan x2) with the net in the centre gap', () => {
    const c = buildCourt(slots(4));
    expect(c.rects.map((r) => r.team)).toEqual([0, 0, 1, 1]);
    expect(c.rects.map((r) => r.x)).toEqual([0, 78, 156, 234]);
    expect(c.netX).toBe(152);
    expect(c.width).toBe(304);
  });

  it('lays out 4 phones (2 v 2) using x_i = sum(w_j + gap) with a custom gap', () => {
    const c = buildCourt(
      [
        { playerId: 'a', team: 0, widthMm: 70, heightMm: 150 },
        { playerId: 'b', team: 0, widthMm: 65, heightMm: 140 },
        { playerId: 'c', team: 1, widthMm: 72, heightMm: 160 },
        { playerId: 'd', team: 1, widthMm: 68, heightMm: 155 },
      ],
      { gapMm: 10 },
    );
    expect(c.rects.map((r) => r.x)).toEqual([0, 80, 155, 237]);
    expect(c.width).toBe(305);
    expect(c.height).toBe(140);
    expect(c.rects.every((r) => r.h === 140 && r.y === 0)).toBe(true);
    expect(c.floorY).toBe(140 - FLOOR_HEIGHT_MM);
    expect(c.netX).toBe((145 + 155) / 2);
    expect(c.netHalfWidth).toBe(9);
  });

  it('rejects empty slots, wrong team order, a missing team and duplicates', () => {
    expect(() => buildCourt([])).toThrow();
    const [a, b] = slots(2) as [ReturnType<typeof slots>[number], ReturnType<typeof slots>[number]];
    expect(() => buildCourt([b, a])).toThrow();
    expect(() => buildCourt([a, { ...a, playerId: 'x' }])).toThrow();
    expect(() => buildCourt([b, { ...b, playerId: 'x' }])).toThrow();
    expect(() => buildCourt([a, { ...b, playerId: a.playerId }])).toThrow();
    expect(() => buildCourt([a, b], { gapMm: -1 })).toThrow();
    expect(() => buildCourt([a, { ...b, widthMm: 0 }])).toThrow();
  });
});

describe('sideOf / rectAt', () => {
  const c = buildCourt(slots(4));
  it('sideOf splits at netX', () => {
    expect(sideOf(c, 0)).toBe(0);
    expect(sideOf(c, c.netX - 0.001)).toBe(0);
    expect(sideOf(c, c.netX)).toBe(1);
    expect(sideOf(c, c.width)).toBe(1);
  });
  it('rectAt returns the phone under x, or null in a gap', () => {
    expect(rectAt(c, 10)?.playerId).toBe('p0');
    expect(rectAt(c, 74)).toBeNull();
    expect(rectAt(c, 100)?.playerId).toBe('p1');
    expect(rectAt(c, c.netX)).toBeNull();
    expect(rectAt(c, 300)?.playerId).toBe('p3');
  });
});
