import { describe, expect, it } from 'vitest';
import { BALL_RADIUS_MM, HIT_RADIUS_FACTOR } from '@mobop/sim';
import { makeCamera, screenToWorld, worldToScreen } from '../../src/game/camera.js';
import {
  EARLY_FLICK_PX,
  FLICK_MAX_MS,
  anchorTouchToBall,
  earlyFlick,
  gestureToIntent,
  withinHitRadius,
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

describe('gesture -> intent', () => {
  const cam = makeCamera(rect, 700, 1500); // 10 canvas px per mm

  it('a touch that travels less than 12 CSS px is a tap at the pointerdown position', () => {
    const g = gestureToIntent({ x: 100, y: 200, t: 0 }, { x: 105, y: 206, t: 500 }, cam, 1);
    expect(g).toEqual({ kind: 'tap', touchX: 88, touchY: 20 });
  });

  it('a quick swipe is a flick with velocity = displacement / duration in mm/s', () => {
    // 200 canvas px right, 100 px up in 100 ms = 20 mm right, 10 mm up in 0.1 s
    const g = gestureToIntent({ x: 100, y: 200, t: 1000 }, { x: 300, y: 100, t: 1100 }, cam, 1);
    expect(g?.kind).toBe('flick');
    if (g?.kind !== 'flick') return;
    expect(g.touchX).toBeCloseTo(88);
    expect(g.touchY).toBeCloseTo(20);
    expect(g.vx).toBeCloseTo(200);
    expect(g.vy).toBeCloseTo(-100);
  });

  it('measures travel in CSS px when the canvas is rendered at devicePixelRatio', () => {
    // 20 canvas px at dpr 3 is under 7 CSS px: still a tap
    expect(gestureToIntent({ x: 0, y: 0, t: 0 }, { x: 20, y: 0, t: 50 }, cam, 3)?.kind).toBe('tap');
    expect(gestureToIntent({ x: 0, y: 0, t: 0 }, { x: 40, y: 0, t: 50 }, cam, 3)?.kind).toBe('flick');
  });

  it('ignores slow drags (longer than 350 ms)', () => {
    expect(gestureToIntent({ x: 0, y: 0, t: 0 }, { x: 0, y: -300, t: FLICK_MAX_MS + 1 }, cam, 1)).toBeNull();
  });

  it('sends a flick early once the swipe is clearly a flick', () => {
    expect(earlyFlick({ x: 0, y: 0, t: 0 }, { x: 0, y: -(EARLY_FLICK_PX - 1), t: 20 }, cam, 1)).toBeNull();
    expect(earlyFlick({ x: 0, y: 0, t: 0 }, { x: 0, y: -EARLY_FLICK_PX, t: 20 }, cam, 1)?.kind).toBe('flick');
    expect(earlyFlick({ x: 0, y: 0, t: 0 }, { x: 0, y: -14, t: 80 }, cam, 1)?.kind).toBe('flick');
  });

  it('never divides by a near-zero duration', () => {
    const g = gestureToIntent({ x: 0, y: 0, t: 0 }, { x: 0, y: -100, t: 0 }, cam, 1);
    expect(g?.kind === 'flick' && Number.isFinite(g.vy)).toBe(true);
  });
});

describe('touch helpers', () => {
  it('uses the sim hit radius (1.6 R)', () => {
    const reach = HIT_RADIUS_FACTOR * BALL_RADIUS_MM;
    expect(withinHitRadius(reach - 0.01, 0, { x: 0, y: 0 })).toBe(true);
    expect(withinHitRadius(reach + 0.01, 0, { x: 0, y: 0 })).toBe(false);
  });

  it('keeps the touch offset relative to the ball when the ball moved before sending', () => {
    expect(anchorTouchToBall({ x: 10, y: 20 }, { x: 12, y: 18 }, { x: 15, y: 10 })).toEqual({ x: 13, y: 12 });
  });
});
