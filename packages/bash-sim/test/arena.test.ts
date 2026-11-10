import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  LINE_CORNER_RADIUS_MM,
  LINE_INSET_BOTTOM_MM,
  LINE_INSET_SIDE_MM,
  LINE_INSET_TOP_MM,
  OVERTIME_MIN_SCALE,
  buildArena,
  insideLine,
  overtimeScale,
  scaledLine,
} from '../src/index.js';
import { slots } from './helpers.js';

describe('buildArena', () => {
  it.each([1, 2, 3, 4])('lays out %i phones left to right with the art insets', (n) => {
    const a = buildArena(slots(Array.from({ length: n }, () => 70)), { gapMm: 8 });
    expect(a.rects).toHaveLength(n);
    a.rects.forEach((r, i) => {
      expect(r.x).toBe(i * 78);
      expect(r.y).toBe(0);
      expect(r.w).toBe(70);
      expect(r.h).toBe(150);
      expect(r.playerId).toBe(`p${i + 1}`);
    });
    expect(a.width).toBe(n * 70 + (n - 1) * 8);
    expect(a.height).toBe(150);
    expect(a.gapMm).toBe(8);
    expect(a.line).toEqual({
      x0: LINE_INSET_SIDE_MM,
      y0: LINE_INSET_TOP_MM,
      x1: a.width - LINE_INSET_SIDE_MM,
      y1: 150 - LINE_INSET_BOTTOM_MM,
      r: LINE_CORNER_RADIUS_MM,
    });
  });

  it('matches the art sizes (2 phones: about 130 x 116 mm line, 148 x 150 world)', () => {
    const a = buildArena(slots([70, 70]), { gapMm: 8 });
    expect(a.width).toBe(148);
    expect(a.line.x1 - a.line.x0).toBe(130);
    expect(a.line.y1 - a.line.y0).toBe(116);
  });

  it('uses mixed widths, the shortest height and the default gap', () => {
    const a = buildArena([
      { playerId: 'a', widthMm: 60, heightMm: 160 },
      { playerId: 'b', widthMm: 80, heightMm: 140 },
    ]);
    expect(a.rects.map((r) => r.x)).toEqual([0, 68]);
    expect(a.height).toBe(140);
    expect(a.width).toBe(148);
  });

  it('clamps the corner radius on a narrow solo phone', () => {
    const a = buildArena(slots([50]));
    expect(a.line.x1 - a.line.x0).toBe(32);
    expect(a.line.r).toBe(16);
  });

  it('throws on 0 or 5 phones, bad sizes, bad gap and a too-small arena', () => {
    expect(() => buildArena([])).toThrow();
    expect(() => buildArena(slots([70, 70, 70, 70, 70]))).toThrow();
    expect(() => buildArena(slots([0, 70]))).toThrow();
    expect(() => buildArena(slots([70, Number.NaN]))).toThrow();
    expect(() => buildArena(slots([70], -5))).toThrow();
    expect(() => buildArena(slots([70]), { gapMm: -1 })).toThrow();
    expect(() => buildArena(slots([30]))).toThrow();
    expect(() => buildArena(slots([70], 50))).toThrow();
  });
});

describe('insideLine', () => {
  const line = { x0: 0, y0: 0, x1: 100, y1: 60, r: 20 };
  it('is true inside and on the straight edges, false outside', () => {
    expect(insideLine(line, 50, 30)).toBe(true);
    expect(insideLine(line, 0, 30)).toBe(true);
    expect(insideLine(line, 100, 30)).toBe(true);
    expect(insideLine(line, 50, 0)).toBe(true);
    expect(insideLine(line, 50, 60)).toBe(true);
    expect(insideLine(line, -0.01, 30)).toBe(false);
    expect(insideLine(line, 50, 60.01)).toBe(false);
  });
  it('cuts the corners with the radius', () => {
    expect(insideLine(line, 1, 1)).toBe(false); // the square corner is outside
    const d = 20 - 20 / Math.SQRT2; // the arc at 45 degrees
    expect(insideLine(line, d + 0.01, d + 0.01)).toBe(true);
    expect(insideLine(line, d - 0.01, d - 0.01)).toBe(false);
    expect(insideLine(line, 100 - d + 0.01, 60 - d + 0.01)).toBe(false);
    expect(insideLine(line, 100 - d - 0.01, 60 - d - 0.01)).toBe(true);
  });
  it('agrees with the distance-to-core definition (property)', () => {
    fc.assert(
      fc.property(fc.double({ min: -20, max: 120, noNaN: true }), fc.double({ min: -20, max: 80, noNaN: true }), (x, y) => {
        const cx = Math.min(Math.max(x, 20), 80);
        const cy = Math.min(Math.max(y, 20), 40);
        const expected = Math.hypot(x - cx, y - cy) <= 20;
        expect(insideLine(line, x, y)).toBe(expected);
      }),
    );
  });
});

describe('overtime line', () => {
  it('shrinks steadily to the minimum scale, keeping the centre and a valid radius', () => {
    expect(overtimeScale(0)).toBe(1);
    expect(overtimeScale(60)).toBeLessThan(1);
    for (let t = 0; t < 3000; t += 30) expect(overtimeScale(t + 30)).toBeLessThanOrEqual(overtimeScale(t));
    expect(overtimeScale(1e6)).toBe(OVERTIME_MIN_SCALE);
    const start = buildArena(slots([70, 70, 70, 70])).line;
    const small = scaledLine(start, OVERTIME_MIN_SCALE);
    expect((small.x0 + small.x1) / 2).toBeCloseTo((start.x0 + start.x1) / 2);
    expect((small.y0 + small.y1) / 2).toBeCloseTo((start.y0 + start.y1) / 2);
    expect(small.x1 - small.x0).toBeCloseTo((start.x1 - start.x0) * OVERTIME_MIN_SCALE);
    expect(small.r).toBeLessThanOrEqual((small.y1 - small.y0) / 2);
  });
});
