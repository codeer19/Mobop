import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  DRIVE_COOLDOWN_TICKS,
  DT,
  IMPULSE_MAX,
  IMPULSE_MIN,
  MAX_SPEED,
  MAX_TURN_RATE,
  SWIPE_MAX_SPEED,
  SWIPE_MIN_SPEED,
  TICK_HZ,
  applyDrive,
  carTick,
  driveImpulse,
  glideDistance,
  step,
  swipePower,
  type Car,
} from '../src/index.js';
import { drive, started, withCars } from './helpers.js';

function lone(): Car {
  return { ...started(4).cars[0]!, x: 0, y: 0, vx: 0, vy: 0, angle: 0, spin: 0 };
}

/** Glide a lone car after one swipe until it stops. */
function glide(speed: number): { dist: number; seconds: number; xs: number[] } {
  let car = applyDrive(lone(), speed, 0, 0)!.car;
  const xs = [car.x];
  let t = 0;
  while ((car.vx !== 0 || car.vy !== 0) && t < 600) {
    car = carTick(car);
    xs.push(car.x);
    t++;
  }
  return { dist: car.x, seconds: t / TICK_HZ, xs };
}

describe('swipe', () => {
  it('maps swipe speed to power 0..1, clamped', () => {
    expect(swipePower(0)).toBe(0);
    expect(swipePower(SWIPE_MIN_SPEED)).toBe(0);
    expect(swipePower(SWIPE_MAX_SPEED)).toBe(1);
    expect(swipePower(5000)).toBe(1);
    expect(swipePower((SWIPE_MIN_SPEED + SWIPE_MAX_SPEED) / 2)).toBeCloseTo(0.5);
    expect(swipePower(Number.NaN)).toBe(0);
  });

  it('pushes the car in the swipe direction', () => {
    fc.assert(
      fc.property(fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }), fc.double({ min: 10, max: 2000, noNaN: true }), (a, sp) => {
        const imp = driveImpulse(Math.cos(a) * sp, Math.sin(a) * sp)!;
        const size = Math.hypot(imp.ix, imp.iy);
        expect(size).toBeGreaterThanOrEqual(IMPULSE_MIN - 1e-9);
        expect(size).toBeLessThanOrEqual(IMPULSE_MAX + 1e-9);
        expect((imp.ix * Math.cos(a) + imp.iy * Math.sin(a)) / size).toBeCloseTo(1, 9);
      }),
    );
  });

  it('gives a larger impulse for a stronger swipe', () => {
    const sizes = [60, 120, 200, 300, 400, 500, 800].map((v) => driveImpulse(v, 0)!.ix);
    for (let i = 1; i < sizes.length; i++) expect(sizes[i]!).toBeGreaterThanOrEqual(sizes[i - 1]!);
    expect(sizes[1]!).toBeLessThan(sizes[4]!);
    expect(driveImpulse(0, 0)).toBeNull();
    expect(driveImpulse(Number.NaN, 1)).toBeNull();
  });

  it('adds the impulse to the current velocity (momentum)', () => {
    const car = { ...lone(), vx: 100, vy: 0 };
    const r = applyDrive(car, 0, 300, 0)!;
    expect(r.car.vx).toBe(100);
    expect(r.car.vy).toBeCloseTo(driveImpulse(0, 300)!.iy);
  });

  it('caps the speed at MAX_SPEED', () => {
    let car = lone();
    for (let k = 0; k < 5; k++) car = applyDrive(car, 900, 0, k * DRIVE_COOLDOWN_TICKS)!.car;
    expect(Math.hypot(car.vx, car.vy)).toBeCloseTo(MAX_SPEED);
  });

  it('honours the cooldown in step()', () => {
    let s = started(2);
    const r1 = step(s, [drive('p1', 300, 0)]);
    expect(r1.events.filter((e) => e.type === 'drive')).toHaveLength(1);
    s = r1.state;
    const vx = s.cars[0]!.vx;
    for (let k = 1; k < DRIVE_COOLDOWN_TICKS; k++) {
      const r = step(s, [drive('p1', 300, 0)]);
      expect(r.events.some((e) => e.type === 'drive')).toBe(false);
      s = r.state;
    }
    expect(s.cars[0]!.vx).toBeLessThan(vx);
    const r2 = step(s, [drive('p1', 300, 0)]);
    expect(r2.events.filter((e) => e.type === 'drive')).toHaveLength(1);
  });

  it('only moves the car of the intent player; unknown players are ignored', () => {
    const s = started(2);
    const r = step(s, [drive('p2', -300, 0), drive('nobody', 300, 0)]);
    expect(r.state.cars[0]!.vx).toBe(0);
    expect(r.state.cars[1]!.vx).toBeLessThan(0);
    expect(r.events).toEqual([{ type: 'drive', playerId: 'p2', vx: expect.any(Number), vy: 0 }]);
  });
});

describe('friction and glide', () => {
  it('a medium swipe glides 40-70 mm and settles in about a second; a strong one crosses a phone', () => {
    const medium = glide(280);
    expect(medium.dist).toBeGreaterThan(40);
    expect(medium.dist).toBeLessThan(70);
    expect(medium.seconds).toBeGreaterThan(0.5);
    expect(medium.seconds).toBeLessThan(1.2);
    expect(glide(500).dist).toBeGreaterThan(85);
    expect(glide(120).dist).toBeLessThan(25);
  });

  it('settles and never reverses', () => {
    for (const sp of [100, 280, 500]) {
      const g = glide(sp);
      expect(g.seconds).toBeLessThan(2);
      for (let i = 1; i < g.xs.length; i++) expect(g.xs[i]!).toBeGreaterThanOrEqual(g.xs[i - 1]!);
    }
  });

  it('matches the closed-form glide distance', () => {
    for (const v of [80, 160, 260, 360]) {
      let car = { ...lone(), vx: v };
      for (let t = 0; t < 300; t++) car = carTick(car);
      expect(Math.abs(car.x - glideDistance(v))).toBeLessThan(1);
    }
  });
});

describe('facing', () => {
  it('turns toward the velocity smoothly, faster at higher speed', () => {
    const turnAfterOneTick = (v: number): number => carTick({ ...lone(), vx: 0, vy: v, angle: 0 }).angle;
    const fast = turnAfterOneTick(300);
    const slow = turnAfterOneTick(40);
    expect(fast).toBeGreaterThan(0); // toward +y (clockwise on screen)
    expect(fast).toBeLessThanOrEqual(MAX_TURN_RATE * DT + 1e-9);
    expect(slow).toBeGreaterThan(0);
    expect(slow).toBeLessThan(fast);
    let car: Car = { ...lone(), vx: 0, vy: 300, angle: 0 };
    let prev = 0;
    for (let t = 0; t < 30; t++) {
      car = carTick({ ...car, vx: 0, vy: 300 });
      expect(car.angle).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = car.angle;
    }
    expect(car.angle).toBeCloseTo(Math.PI / 2, 6);
  });

  it('keeps its facing when standing still; spin turns it and decays', () => {
    const still = carTick({ ...lone(), angle: 1 });
    expect(still.angle).toBe(1);
    let car: Car = { ...lone(), angle: 0, spin: 6 };
    car = carTick(car);
    expect(car.angle).toBeCloseTo(6 * DT, 1);
    for (let t = 0; t < 240; t++) car = carTick(car);
    expect(Math.abs(car.spin)).toBeLessThan(0.01);
  });

  it('step() moves a lone car exactly like carTick (client prediction)', () => {
    let s = started(4);
    s = withCars(s, [{ vx: 200, vy: -50 }]);
    const predicted = carTick(s.cars[0]!);
    const real = step(s, []).state.cars[0]!;
    expect(real.x).toBe(predicted.x);
    expect(real.y).toBe(predicted.y);
    expect(real.angle).toBe(predicted.angle);
  });
});
