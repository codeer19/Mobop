import { describe, expect, it } from 'vitest';
import { makeCamera, screenToWorld, worldToScreen } from '../../src/game/camera.js';
import {
  EARLY_SWIPE_MM,
  EARLY_SWIPE_MS,
  LONG_DRAG_MS,
  MIN_GESTURE_MS,
  SWIPE_MIN_MM,
  SwipeTracker,
  earlyFlick,
  gestureToIntent,
  swipeStartTime,
  type PointerSample,
} from '../../src/game/gesture.js';

const rect = { x: 78, y: 0, w: 70, h: 150 };

describe('camera', () => {
  it('scales uniformly by canvas width / rect width', () => {
    const cam = makeCamera(rect, 700, 1500);
    expect(cam.scale).toBe(10);
    expect(cam.viewW).toBe(70);
    expect(cam.viewH).toBe(150);
    expect(cam.viewY).toBe(0);
  });

  it('keeps the court bottom on the canvas bottom and letterboxes extra height at the top as sky', () => {
    const cam = makeCamera(rect, 700, 1700); // 170 mm visible, court is 150 mm
    expect(cam.viewY).toBe(-20);
    expect(worldToScreen(cam, rect.x, rect.h).y).toBeCloseTo(1700);
    expect(worldToScreen(cam, rect.x, 0).y).toBeCloseTo(200);
  });

  it('round-trips world <-> screen', () => {
    const cam = makeCamera(rect, 1170, 2532);
    const p = worldToScreen(cam, 100.5, 42.25);
    const w = screenToWorld(cam, p.x, p.y);
    expect(w.x).toBeCloseTo(100.5, 9);
    expect(w.y).toBeCloseTo(42.25, 9);
    expect(screenToWorld(cam, 0, 0).x).toBe(rect.x);
  });
});

/** A straight swipe from (x0, y0) to (x1, y1) canvas px over `ms`, sampled every 16 ms. */
function line(x0: number, y0: number, x1: number, y1: number, ms: number, t0 = 0): PointerSample[] {
  const n = Math.max(1, Math.round(ms / 16));
  return Array.from({ length: n + 1 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / n, y: y0 + ((y1 - y0) * i) / n, t: t0 + (ms * i) / n }));
}

describe('swipe recognition (mm-based, no taps)', () => {
  const cam = makeCamera(rect, 700, 1500); // 10 canvas px per mm

  it('a touch that travels less than 4 mm sends nothing (taps do nothing)', () => {
    expect(SWIPE_MIN_MM).toBe(4);
    expect(gestureToIntent([{ x: 100, y: 200, t: 0 }], cam)).toBeNull();
    expect(gestureToIntent(line(100, 200, 100 + 39, 200, 80), cam)).toBeNull(); // 3.9 mm
    expect(gestureToIntent(line(100, 200, 100, 200, 500), cam)).toBeNull(); // a long press
  });

  it('a 4 mm swipe is a swipe; velocity = displacement / duration in world mm/s', () => {
    const g = gestureToIntent(line(100, 200, 140, 200, 100), cam);
    expect(g?.kind).toBe('flick');
    expect(g!.vx).toBeCloseTo(40);
    expect(g!.vy).toBeCloseTo(0);
    // 20 mm right, 10 mm up in 0.1 s
    const d = gestureToIntent(line(100, 200, 300, 100, 100, 1000), cam)!;
    expect(d.touchX).toBeCloseTo(88);
    expect(d.touchY).toBeCloseTo(20);
    expect(d.vx).toBeCloseTo(200);
    expect(d.vy).toBeCloseTo(-100);
  });

  it('uses the same physical thresholds on every screen size and pixel density', () => {
    for (const [w, h] of [
      [360, 780],
      [1080, 2340],
      [1440, 3200],
    ] as const) {
      const c = makeCamera(rect, w, h);
      const pxPerMm = c.scale;
      expect(gestureToIntent(line(0, 0, 3.9 * pxPerMm, 0, 60), c)).toBeNull();
      const g = gestureToIntent(line(0, 0, 0, -10 * pxPerMm, 100), c)!;
      expect(g.vy).toBeCloseTo(-100, 6); // 10 mm in 0.1 s, whatever the px density
    }
  });

  it('never divides by a near-zero duration: the minimum duration is 25 ms', () => {
    expect(MIN_GESTURE_MS).toBe(25);
    const g = gestureToIntent([{ x: 0, y: 0, t: 0 }, { x: 0, y: -100, t: 1 }], cam)!;
    expect(g.vy).toBeCloseTo(-10 / (MIN_GESTURE_MS / 1000)); // 10 mm / 40 ms
  });

  it('measures the whole swipe: no early send in its first 30 mm / 150 ms', () => {
    expect(EARLY_SWIPE_MM).toBe(30);
    expect(EARLY_SWIPE_MS).toBe(150);
    // 6 mm in 40 ms (the old early send) and 29.9 mm in 100 ms: still being measured
    expect(earlyFlick(line(0, 0, 0, -60, 40), cam)).toBeNull();
    expect(earlyFlick(line(0, 0, 0, -299, 100), cam)).toBeNull();
    // 30 mm travelled: sent, at the average speed so far
    const far = earlyFlick(line(0, 0, 0, -300, 96), cam)!;
    expect(far.vy).toBeCloseTo(-30 / 0.096);
    // a slow swipe: sent 150 ms after it travelled 4 mm (bounded latency)
    const slow = line(0, 0, 0, -200, 400); // 5 mm per 100 ms; 4 mm reached at t = 80 ms
    const at = (ms: number) => slow.filter((s) => s.t <= ms);
    expect(swipeStartTime(slow, cam)).toBeCloseTo(80, 0);
    expect(earlyFlick(at(220), cam)).toBeNull();
    const g = earlyFlick(at(240), cam)!;
    expect(g.vy).toBeCloseTo(-50, 0); // 12 mm / 0.24 s
  });

  it('direction and speed are the average from touchdown, not the slow start of the finger', () => {
    // minimum-jerk finger: slow start, fast middle, slow end; 30 mm in 80 ms at 30 deg
    const L = 30;
    const T = 80;
    const a = Math.PI / 6;
    const pts: PointerSample[] = [];
    for (let t = 0; t <= T; t += 1000 / 120) {
      const k = t / T;
      const s = L * (10 * k ** 3 - 15 * k ** 4 + 6 * k ** 5) * 10;
      pts.push({ x: Math.cos(a) * s, y: -Math.sin(a) * s, t });
    }
    pts.push({ x: Math.cos(a) * L * 10, y: -Math.sin(a) * L * 10, t: T });
    const tr = new SwipeTracker();
    tr.down(pts[0]!);
    for (const p of pts.slice(1, -1)) expect(tr.move(p, cam)).toBeNull();
    const g = tr.up(pts[pts.length - 1]!, cam)!;
    expect(Math.hypot(g.vx, g.vy)).toBeCloseTo(L / (T / 1000), 0); // 375 mm/s
    expect((Math.atan2(-g.vy, g.vx) * 180) / Math.PI).toBeCloseTo(30, 6);
  });

  it('a long slow drag (> 600 ms) uses only the last 150 ms of motion', () => {
    // hold still 700 ms, then a quick 20 mm swipe in 100 ms
    const samples: PointerSample[] = [{ x: 0, y: 0, t: 0 }, ...line(0, 0, 200, 0, 96, 704)];
    const g = gestureToIntent(samples, cam)!;
    expect(samples[samples.length - 1]!.t).toBeGreaterThan(LONG_DRAG_MS);
    expect(g.vx).toBeGreaterThan(130); // ~20 mm / 0.15 s, not 20 mm / 0.8 s
    // a slow continuous drag: 10 mm over 800 ms -> velocity from its last 150 ms only
    const slow = gestureToIntent(line(0, 0, 100, 0, 800), cam)!;
    expect(slow.vx).toBeCloseTo(12.5, 0);
  });

  it('SwipeTracker sends one swipe per touch: early on move, or on release', () => {
    const tr = new SwipeTracker();
    const pts = line(0, 0, 0, -400, 160); // 40 mm: sent early at 30 mm
    tr.down(pts[0]!);
    const sent = pts.slice(1).map((p) => tr.move(p, cam)).filter((g) => g !== null);
    expect(sent).toHaveLength(1);
    expect(tr.up(pts[pts.length - 1]!, cam)).toBeNull();
    // a tap: nothing on move, nothing on release
    tr.down({ x: 5, y: 5, t: 1000 });
    expect(tr.move({ x: 7, y: 6, t: 1050 }, cam)).toBeNull();
    expect(tr.up({ x: 7, y: 6, t: 1100 }, cam)).toBeNull();
    // a short quick flick that ends before the early send: sent on release
    tr.down({ x: 0, y: 0, t: 2000 });
    expect(tr.move({ x: 50, y: 0, t: 2016 }, cam)).toBeNull();
    const g = tr.up({ x: 90, y: 0, t: 2030 }, cam)!;
    expect(g.vx).toBeCloseTo(9 / 0.03);
    // a 20 mm / 150 ms swipe: not sent on any move, sent on release at its average speed
    const gentle = line(0, 0, 200, 0, 150, 3000);
    tr.down(gentle[0]!);
    for (const p of gentle.slice(1, -1)) expect(tr.move(p, cam)).toBeNull();
    expect(tr.up(gentle[gentle.length - 1]!, cam)!.vx).toBeCloseTo(20 / 0.15);
  });
});
