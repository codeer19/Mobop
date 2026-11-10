/**
 * Bumper Bash sim lab. Run: npx tsx packages/bash-sim/scripts/lab.ts
 * Prints glide distance and settle time per swipe, collision outcomes, and noisy 2-4 bot matches.
 * Everything is measured through the public sim API (applyDrive, carTick, step).
 */
import {
  CAR_RADIUS_MM,
  SUBSTEPS,
  TICK_HZ,
  applyDrive,
  carTick,
  driveImpulse,
  swipePower,
  type BashState,
  type Car,
} from '../src/index.js';
import { botMatch, runTicks, started, withCars } from '../test/helpers.js';

declare const console: { log(...args: unknown[]): void };

const f = (n: number, d = 1): string => n.toFixed(d);
const deg = (vx: number, vy: number): string => `${f((Math.atan2(vy, vx) * 180) / Math.PI, 0)}°`;

console.log(`substeps per tick: ${SUBSTEPS}`);
console.log('\n== Glide (lone car, one swipe) ==');
console.log('swipe            speed  power  impulse  glide mm  settle s');
const base = started(4).cars[0]!;
for (const [name, speed] of [
  ['gentle 120', 120],
  ['medium 280', 280],
  ['brisk 400', 400],
  ['strong 500+', 600],
] as const) {
  const imp = driveImpulse(speed, 0)!;
  let car: Car = applyDrive({ ...base, x: 0, y: 0 }, speed, 0, 0)!.car;
  let t = 0;
  while (Math.hypot(car.vx, car.vy) > 0 && t < 600) {
    car = carTick(car);
    t++;
  }
  console.log(
    `${name.padEnd(16)} ${String(speed).padStart(5)}  ${f(swipePower(speed), 2).padStart(5)}  ${f(imp.ix, 0).padStart(7)}  ${f(car.x).padStart(8)}  ${f(t / TICK_HZ, 2).padStart(8)}`,
  );
}
{
  let car: Car = { ...base, x: 0, y: 0 };
  for (let k = 0; k < 3; k++) car = applyDrive(car, 600, 0, k * 6)!.car;
  console.log(`3 strong swipes stack to ${f(Math.hypot(car.vx, car.vy), 0)} mm/s (cap)`);
}

console.log('\n== Collisions (A = red, B = blue; 4-phone arena, centre) ==');
console.log('case       speed  A after (speed dir)   B after (speed dir)   bump  spinA spinB');
function collide(kind: string, v: number): void {
  let s: BashState = started(4);
  const cx = 152;
  const cy = 83;
  const R = CAR_RADIUS_MM;
  const patch: Record<string, [Partial<Car>, Partial<Car>]> = {
    'head-on': [{ x: cx - 3 * R, y: cy, vx: v, vy: 0 }, { x: cx + 3 * R, y: cy, vx: -v, vy: 0 }],
    side: [{ x: cx - 3 * R, y: cy, vx: v, vy: 0 }, { x: cx, y: cy, vx: 0, vy: 0, angle: -Math.PI / 2 }],
    rear: [{ x: cx - 3 * R, y: cy, vx: v, vy: 0 }, { x: cx, y: cy, vx: v / 3, vy: 0, angle: 0 }],
    glancing: [{ x: cx - 3 * R, y: cy, vx: v, vy: 0 }, { x: cx, y: cy + 1.4 * R, vx: 0, vy: 0 }],
  };
  const [pa, pb] = patch[kind]!;
  s = withCars(s, [pa, pb, { x: 30, y: 40 }, { x: 280, y: 40 }]);
  // Run until the first bump, then one more tick: speeds right after the contact.
  let r = runTicks(s, 1);
  let all = [...r.events];
  for (let t = 0; t < 40 && !all.some((e) => e.type === 'bump'); t++) {
    r = runTicks(r.state, 1);
    all = all.concat(r.events);
  }
  r = runTicks(r.state, 1);
  const a = r.state.cars[0]!;
  const b = r.state.cars[1]!;
  const bump = all.find((e) => e.type === 'bump');
  console.log(
    `${kind.padEnd(10)} ${String(v).padStart(5)}  ${f(Math.hypot(a.vx, a.vy), 0).padStart(6)} ${deg(a.vx, a.vy).padStart(6)}         ${f(Math.hypot(b.vx, b.vy), 0).padStart(6)} ${deg(b.vx, b.vy).padStart(6)}        ${bump && bump.type === 'bump' ? f(bump.impulse, 0).padStart(4) : '   -'}  ${f(a.spin, 1).padStart(5)} ${f(b.spin, 1).padStart(5)}`,
  );
}
for (const kind of ['head-on', 'side', 'rear', 'glancing']) for (const v of [120, 240, 360]) collide(kind, v);

console.log('\n== Noisy bot matches (20 seeds per size) ==');
for (const n of [2, 3, 4]) {
  const lens: number[] = [];
  let kos = 0;
  let credited = 0;
  let overtime = 0;
  let draws = 0;
  const wins = new Map<string, number>();
  for (let seed = 1; seed <= 20; seed++) {
    const m = botMatch(n, seed);
    lens.push(m.ticks / TICK_HZ);
    for (const e of m.events) {
      if (e.type === 'ko') {
        kos++;
        if (e.by) credited++;
      }
      if (e.type === 'overtime') overtime++;
    }
    const w = m.state.winner;
    if (w === null) draws++;
    else wins.set(w, (wins.get(w) ?? 0) + 1);
    if (seed === 1) {
      console.log(`  ${n} cars seed 1: ${f(m.ticks / TICK_HZ)} s, winner ${w}, ranking ${m.state.ranking.join(' > ')}`);
      for (const e of m.events) {
        if (e.type === 'ko') console.log(`    ko ${e.playerId} by ${e.by ?? '-'} (lives left ${e.livesLeft})`);
        if (e.type === 'out' || e.type === 'overtime') console.log(`    ${JSON.stringify(e)}`);
      }
    }
  }
  lens.sort((a, b) => a - b);
  const mean = lens.reduce((a, b) => a + b, 0) / lens.length;
  console.log(
    `${n} cars: length mean ${f(mean)} s, median ${f(lens[10]!)} s, min ${f(lens[0]!)} s, max ${f(lens[19]!)} s; KOs/match ${f(kos / 20)} (${f((100 * credited) / Math.max(1, kos), 0)}% credited); overtime ${overtime}/20; draws ${draws}; wins ${[...wins].map(([k, v]) => `${k}:${v}`).join(' ')}`,
  );
}
