import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEFAULT_GAP_MM, FLOOR_HEIGHT_MM, buildTrack, controlSlotAt, slotAt, wrapX } from '../src/index.js';
import { slots } from './helpers.js';

describe('buildTrack', () => {
  it('lays phones out left to right with the gap, loop length includes the last gap', () => {
    const t = buildTrack(slots([70, 65, 72, 80]), { gapMm: 8 });
    expect(t.rects.map((r) => r.x)).toEqual([0, 78, 151, 231]);
    expect(t.rects.map((r) => r.playerId)).toEqual(['p1', 'p2', 'p3', 'p4']);
    expect(t.length).toBe(70 + 65 + 72 + 80 + 4 * 8);
    expect(t.gapMm).toBe(8);
    expect(t.rects.every((r) => r.y === 0 && r.h === 150)).toBe(true);
  });

  it('uses the shortest phone height and puts the floor FLOOR_HEIGHT_MM above the bottom', () => {
    const t = buildTrack([
      { playerId: 'a', widthMm: 70, heightMm: 152 },
      { playerId: 'b', widthMm: 70, heightMm: 140 },
    ]);
    expect(t.height).toBe(140);
    expect(t.floorY).toBe(140 - FLOOR_HEIGHT_MM);
    expect(t.rects.every((r) => r.h === 140)).toBe(true);
  });

  it('defaults the gap to DEFAULT_GAP_MM and allows one phone (solo practice)', () => {
    const t = buildTrack(slots([70]));
    expect(t.gapMm).toBe(DEFAULT_GAP_MM);
    expect(t.length).toBe(70 + DEFAULT_GAP_MM);
  });

  it('rejects 0 or more than 4 phones and invalid sizes', () => {
    expect(() => buildTrack([])).toThrow();
    expect(() => buildTrack(slots([70, 70, 70, 70, 70]))).toThrow();
    expect(() => buildTrack(slots([Number.NaN]))).toThrow();
    expect(() => buildTrack(slots([70, 0]))).toThrow();
    expect(() => buildTrack(slots([70, -5]))).toThrow();
    expect(() => buildTrack(slots([70]), { gapMm: -1 })).toThrow();
    expect(() => buildTrack(slots([70]), { gapMm: Number.POSITIVE_INFINITY })).toThrow();
    expect(() => buildTrack([{ playerId: 'a', widthMm: 70, heightMm: Number.NaN }])).toThrow();
  });
});

describe('wrapX and slotAt', () => {
  const t = buildTrack(slots([70, 70, 70]), { gapMm: 10 }); // rects 0..70, 80..150, 160..230; length 240

  it('wraps unwrapped x into [0, length)', () => {
    expect(wrapX(t, 0)).toBe(0);
    expect(wrapX(t, 239)).toBe(239);
    expect(wrapX(t, 240)).toBe(0);
    expect(wrapX(t, 245)).toBe(5);
    expect(wrapX(t, -5)).toBe(235);
    expect(wrapX(t, 240 * 1000 + 81)).toBeCloseTo(81, 6);
  });

  it('returns the rect under x, the next rect in a gap, and rect 0 in the gap after the last phone', () => {
    expect(slotAt(t, 0)).toBe(0);
    expect(slotAt(t, 69.9)).toBe(0);
    expect(slotAt(t, 75)).toBe(1); // gap 70..80
    expect(slotAt(t, 80)).toBe(1);
    expect(slotAt(t, 155)).toBe(2);
    expect(slotAt(t, 229)).toBe(2);
    expect(slotAt(t, 235)).toBe(0); // loop gap 230..240
  });

  it('control changes at the middle of each gap, including the loop gap', () => {
    expect(controlSlotAt(t, 74.9)).toBe(0);
    expect(controlSlotAt(t, 75)).toBe(1);
    expect(controlSlotAt(t, 154.9)).toBe(1);
    expect(controlSlotAt(t, 155)).toBe(2);
    expect(controlSlotAt(t, 234.9)).toBe(2);
    expect(controlSlotAt(t, 235)).toBe(0);
    expect(controlSlotAt(t, 240 + 76)).toBe(1);
  });

  it('property: wrapX is in [0, length) and slotAt is a valid index; inside a rect it is that rect', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 55, max: 80 }), { minLength: 1, maxLength: 4 }),
        fc.integer({ min: 0, max: 15 }),
        fc.double({ min: -1e6, max: 1e6, noNaN: true }),
        (widths, gap, x) => {
          const tr = buildTrack(slots(widths), { gapMm: gap });
          const w = wrapX(tr, x);
          expect(w).toBeGreaterThanOrEqual(0);
          expect(w).toBeLessThan(tr.length);
          const i = slotAt(tr, w);
          const r = tr.rects[i]!;
          const inRect = w >= r.x && w < r.x + r.w;
          if (!inRect) {
            // in the gap before rect i (for i = 0: the loop gap after the last phone)
            if (i === 0) {
              const last = tr.rects[tr.rects.length - 1]!;
              expect(w).toBeGreaterThanOrEqual(last.x + last.w);
            } else {
              const prev = tr.rects[i - 1]!;
              expect(w).toBeGreaterThanOrEqual(prev.x + prev.w);
              expect(w).toBeLessThan(r.x);
            }
          }
          expect(controlSlotAt(tr, x)).toBeLessThan(tr.rects.length);
        },
      ),
    );
  });
});
