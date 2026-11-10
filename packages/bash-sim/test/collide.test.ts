import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  CAR_RADIUS_MM,
  MAX_SPEED,
  resolveContact,
  separate,
  type BashEvent,
  type BashState,
  type Car,
  type Motion,
} from '../src/index.js';
import { drive, runTicks, started, withCars } from './helpers.js';

const R = CAR_RADIUS_MM;
const CX = 152;
const CY = 83;

/** 4-phone arena: cars 0 and 1 as given, cars 2 and 3 parked in far corners. */
function duel(a: Partial<Car>, b: Partial<Car>): BashState {
  return withCars(started(4), [a, b, { x: 40, y: 50 }, { x: 264, y: 50 }]);
}

/** Run until the first bump plus one tick; returns the cars right after the contact and the bump. */
function hit(s: BashState): { a: Car; b: Car; bump: Extract<BashEvent, { type: 'bump' }> | undefined; events: BashEvent[] } {
  let r = runTicks(s, 1);
  let events = [...r.events];
  for (let t = 0; t < 60 && !events.some((e) => e.type === 'bump'); t++) {
    r = runTicks(r.state, 1);
    events = events.concat(r.events);
  }
  r = runTicks(r.state, 1);
  events = events.concat(r.events);
  const bump = events.find((e): e is Extract<BashEvent, { type: 'bump' }> => e.type === 'bump');
  return { a: r.state.cars[0]!, b: r.state.cars[1]!, bump, events };
}

describe('car-car collisions', () => {
  it('head-on: both bounce back', () => {
    const { a, b, bump } = hit(duel({ x: CX - 3 * R, y: CY, vx: 240 }, { x: CX + 3 * R, y: CY, vx: -240 }));
    expect(bump).toBeDefined();
    expect(a.vx).toBeLessThan(-100);
    expect(b.vx).toBeGreaterThan(100);
    expect(a.vx).toBeCloseTo(-b.vx, 6);
  });

  it('side hit: the struck car is pushed sideways (along the hit), the hitter almost stops', () => {
    const { a, b } = hit(duel({ x: CX - 3 * R, y: CY, vx: 240 }, { x: CX, y: CY, angle: -Math.PI / 2 }));
    expect(b.vx).toBeGreaterThan(150);
    expect(Math.abs(b.vy)).toBeLessThan(1e-6);
    expect(Math.abs(a.vx)).toBeLessThan(30);
  });

  it('rear hit: the front car is propelled forward', () => {
    const { a, b } = hit(duel({ x: CX - 3 * R, y: CY, vx: 300 }, { x: CX, y: CY, vx: 80 }));
    expect(b.vx).toBeGreaterThan(200);
    expect(a.vx).toBeLessThan(b.vx);
    expect(a.vx).toBeGreaterThan(0);
  });

  it('glancing hit: both deflect and spin', () => {
    const { a, b } = hit(duel({ x: CX - 3 * R, y: CY, vx: 300 }, { x: CX, y: CY + 1.4 * R }));
    expect(b.vy).toBeGreaterThan(50); // pushed away from the hitter's line (down)
    expect(a.vy).toBeLessThan(-30); // hitter deflected up
    expect(a.vx).toBeGreaterThan(50); // hitter keeps going
    expect(Math.abs(a.spin)).toBeGreaterThan(1);
    expect(Math.abs(b.spin)).toBeGreaterThan(1);
  });

  it('higher closing speed gives a larger knockback and a larger bump impulse', () => {
    const out = [120, 240, 360].map((v) => hit(duel({ x: CX - 3 * R, y: CY, vx: v }, { x: CX, y: CY })));
    for (let i = 1; i < out.length; i++) {
      expect(out[i]!.b.vx).toBeGreaterThan(out[i - 1]!.b.vx);
      expect(out[i]!.bump!.impulse).toBeGreaterThan(out[i - 1]!.bump!.impulse);
    }
  });

  it('records lastHitBy / lastHitTick on both cars', () => {
    const s = duel({ x: CX - 3 * R, y: CY, vx: 240 }, { x: CX, y: CY });
    const r = runTicks(s, 20);
    expect(r.state.cars[0]!.lastHitBy).toBe('p2');
    expect(r.state.cars[1]!.lastHitBy).toBe('p1');
    expect(r.state.cars[1]!.lastHitTick).toBeGreaterThanOrEqual(s.tick);
  });

  it('emits exactly one bump per contact', () => {
    const r = runTicks(duel({ x: CX - 3 * R, y: CY, vx: 200 }, { x: CX, y: CY }), 120);
    expect(r.events.filter((e) => e.type === 'bump')).toHaveLength(1);
    // A slow push into a car that is already touching: still one bump.
    const touching = duel({ x: CX - 2 * R, y: CY, vx: 30 }, { x: CX, y: CY });
    const r2 = runTicks(touching, 120);
    expect(r2.events.filter((e) => e.type === 'bump').length).toBeLessThanOrEqual(1);
  });

  it('a new hit while still touching is a new bump', () => {
    let s = duel({ x: CX - 3 * R, y: CY, vx: 200 }, { x: CX, y: CY });
    const r1 = runTicks(s, 120);
    s = withCars(r1.state, [{ x: r1.state.cars[1]!.x - 2 * R - 0.1, y: r1.state.cars[1]!.y, vx: 0, vy: 0 }]);
    const r2 = runTicks(s, 30, (_st, i) => (i === 0 ? [drive('p1', 500, 0)] : []));
    expect(r2.events.filter((e) => e.type === 'bump')).toHaveLength(1);
  });

  it('never tunnels at max speed (head-on and into a parked car)', () => {
    let s = duel({ x: CX - 50, y: CY, vx: MAX_SPEED }, { x: CX + 50, y: CY, vx: -MAX_SPEED });
    for (let t = 0; t < 30; t++) {
      s = runTicks(s, 1).state;
      expect(s.cars[1]!.x - s.cars[0]!.x).toBeGreaterThan(2 * R - 1e-3);
    }
    s = duel({ x: CX - 60, y: CY, vx: MAX_SPEED }, { x: CX, y: CY });
    for (let t = 0; t < 30; t++) {
      s = runTicks(s, 1).state;
      expect(s.cars[1]!.x - s.cars[0]!.x).toBeGreaterThan(2 * R - 1e-3);
    }
  });
});

const motion = (x: number, y: number, vx: number, vy: number): Motion => ({ x, y, vx, vy, angle: 0, spin: 0 });
const vel = fc.double({ min: -MAX_SPEED, max: MAX_SPEED, noNaN: true });

describe('contact impulse (resolveContact)', () => {
  it('conserves momentum and never adds kinetic energy (equal masses)', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
        fc.double({ min: 0.5, max: 2 * R, noNaN: true }),
        vel,
        vel,
        vel,
        vel,
        (ang, d, ax, ay, bx, by) => {
          const a = motion(0, 0, ax, ay);
          const b = motion(Math.cos(ang) * d, Math.sin(ang) * d, bx, by);
          const ke0 = ax * ax + ay * ay + bx * bx + by * by;
          resolveContact(a, b);
          expect(a.vx + b.vx).toBeCloseTo(ax + bx, 6);
          expect(a.vy + b.vy).toBeCloseTo(ay + by, 6);
          const ke1 = a.vx * a.vx + a.vy * a.vy + b.vx * b.vx + b.vy * b.vy;
          expect(ke1).toBeLessThanOrEqual(ke0 + 1e-6);
          // after the impulse the cars no longer close in
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          expect(((a.vx - b.vx) * dx + (a.vy - b.vy) * dy) / Math.hypot(dx, dy)).toBeLessThanOrEqual(1e-6);
        },
      ),
    );
  });

  it('does nothing for separating or distant cars', () => {
    const a = motion(0, 0, -100, 0);
    const b = motion(10, 0, 100, 0);
    expect(resolveContact(a, b).jn).toBe(0);
    expect(a.vx).toBe(-100);
    const c = motion(0, 0, 100, 0);
    const d = motion(30, 0, -100, 0);
    expect(resolveContact(c, d).jn).toBe(0);
  });

  it('separate() splits the overlap evenly', () => {
    const a = motion(0, 0, 0, 0);
    const b = motion(10, 0, 0, 0);
    separate(a, b);
    expect(b.x - a.x).toBeGreaterThanOrEqual(2 * R);
    expect(a.x).toBeCloseTo(-2, 5);
    expect(b.x).toBeCloseTo(12, 5);
  });
});
