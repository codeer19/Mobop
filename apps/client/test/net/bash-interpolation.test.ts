import { describe, expect, it } from 'vitest';
import type { BashSnap, SnapCar } from '@mobop/protocol';
import { BashInterpolator, interpolateBash, lerpAngle, shortestArc } from '../../src/net/bash-interpolation.js';
import { EVENT_FLUSH_TICKS, INTERP_DELAY_TICKS, MAX_EXTRAPOLATE_TICKS } from '../../src/net/interpolation.js';

const MS_PER_TICK = 1000 / 60;
const syncedClock = { serverTimeAt: (now: number) => now };
/** Client time at which the render tick equals `renderTick`. */
const nowFor = (renderTick: number): number => (renderTick + INTERP_DELAY_TICKS) * MS_PER_TICK;
const LINE = { x0: 6, y0: 26, x1: 142, y1: 144, r: 18 };

function car(over: Partial<SnapCar> = {}): SnapCar {
  return {
    playerId: 'p1',
    colour: 'red',
    slot: 0,
    x: 30,
    y: 80,
    vx: 0,
    vy: 0,
    angle: 0,
    spin: 0,
    state: 'drive',
    stateTicks: 0,
    lives: 2,
    protected: false,
    kos: 0,
    ...over,
  };
}

function snap(tick: number, cars: SnapCar[] = [car({ x: tick })], over: Partial<BashSnap> = {}): BashSnap {
  return {
    tick,
    serverTime: tick * MS_PER_TICK,
    phase: 'battle',
    phaseTicks: tick,
    paused: false,
    line: LINE,
    clockTicks: 5400 - tick,
    cars,
    winner: null,
    ranking: [],
    ...over,
  };
}

const make = () => new BashInterpolator(syncedClock);

describe('angles', () => {
  it('shortestArc wraps to (-π, π]', () => {
    expect(shortestArc(0, 1)).toBeCloseTo(1, 9);
    expect(shortestArc(3, -3)).toBeCloseTo(2 * Math.PI - 6, 9);
    expect(shortestArc(-3, 3)).toBeCloseTo(6 - 2 * Math.PI, 9);
    expect(shortestArc(0, 7)).toBeCloseTo(7 - 2 * Math.PI, 9);
    expect(shortestArc(0, Math.PI)).toBeCloseTo(Math.PI, 9);
  });

  it('lerpAngle goes the short way across ±π', () => {
    // 170° → -170°: through 180°, not back through 0°.
    const a = (170 * Math.PI) / 180;
    const b = (-170 * Math.PI) / 180;
    const mid = lerpAngle(a, b, 0.5);
    expect(Math.cos(mid)).toBeCloseTo(-1, 9);
    expect(Math.abs(mid - a)).toBeCloseTo((10 * Math.PI) / 180, 9);
  });
});

describe('BashInterpolator', () => {
  it('returns null before the first snapshot and renders 100 ms behind', () => {
    const it = make();
    expect(it.sample(1000)).toBeNull();
    expect(it.latest()).toBeNull();
    it.pushSnapshot(snap(100), 0);
    it.pushSnapshot(snap(102), 0);
    const f = it.sample(nowFor(101));
    expect(f?.tick).toBeCloseTo(101, 6);
    expect(f?.cars[0]?.x).toBeCloseTo(101, 6);
  });

  it('lerps position, velocity and spin; angle along the shortest arc; discrete car fields from the older snapshot', () => {
    const a = snap(100, [car({ x: 10, y: 20, vx: 100, vy: -50, angle: 3.0, spin: 2, stateTicks: 10, lives: 2, protected: true, kos: 0 })]);
    const b = snap(
      102,
      [car({ x: 14, y: 24, vx: 200, vy: 50, angle: -3.0, spin: 0, stateTicks: 12, lives: 1, protected: false, kos: 1 })],
      { clockTicks: 1000, line: { ...LINE, x0: 20 }, phase: 'overtime', phaseTicks: 0 },
    );
    const f = interpolateBash(a, b, 0.5, 101);
    const c = f.cars[0]!;
    expect([c.x, c.y, c.vx, c.vy, c.spin]).toEqual([12, 22, 150, 0, 1]);
    expect(Math.cos(c.angle)).toBeCloseTo(-1, 9); // halfway between 3.0 and -3.0 the short way = π
    expect(c.stateTicks).toBe(11);
    expect([c.lives, c.protected, c.kos]).toEqual([2, true, 0]);
    // Newer snapshot: line, clock, phase.
    expect(f.line.x0).toBe(20);
    expect(f.clockTicks).toBe(1000);
    expect(f.phase).toBe('overtime');
    expect(f.phaseTicks).toBe(0);
    expect(f.tick).toBe(101);
  });

  it('a car whose state changes snaps to the newer snapshot instead of sliding (respawn)', () => {
    const it = make();
    it.pushSnapshot(snap(100, [car({ x: 140, y: 60, state: 'respawning', stateTicks: 40 })]), 0);
    it.pushSnapshot(snap(102, [car({ x: 35, y: 85, state: 'drive', stateTicks: 0, protected: true })]), 0);
    const f = it.frameAt(100.5)!;
    expect(f.cars[0]).toMatchObject({ x: 35, y: 85, state: 'drive', protected: true });
    // drive → falling also shows the newer car as is.
    const g = interpolateBash(
      snap(10, [car({ x: 5, state: 'drive' })]),
      snap(12, [car({ x: 3, state: 'falling' })]),
      0.25,
      10.5,
    );
    expect(g.cars[0]).toMatchObject({ x: 3, state: 'falling' });
  });

  it('interpolates each car by playerId (order-independent) and keeps every car', () => {
    const a = snap(0, [car({ playerId: 'p1', x: 0 }), car({ playerId: 'p2', slot: 1, colour: 'blue', x: 100 })]);
    const b = snap(2, [car({ playerId: 'p1', x: 2 }), car({ playerId: 'p2', slot: 1, colour: 'blue', x: 98 })]);
    const f = interpolateBash({ ...a, cars: [...a.cars].reverse() }, b, 0.5, 1);
    expect(f.cars.map((c) => [c.playerId, c.colour, c.x])).toEqual([
      ['p1', 'red', 1],
      ['p2', 'blue', 99],
    ]);
  });

  it('extrapolates driving cars at most MAX_EXTRAPOLATE_TICKS past the newest snapshot, not falling ones', () => {
    const it = make();
    it.pushSnapshot(snap(100, [car({ x: 10, vx: 60, spin: 6 }), car({ playerId: 'p2', x: 50, vx: 60, state: 'falling' })]), 0);
    const f = it.frameAt(110)!;
    expect(f.cars[0]?.x).toBeCloseTo(10 + MAX_EXTRAPOLATE_TICKS, 6);
    expect(f.cars[0]?.angle).toBeCloseTo((6 * MAX_EXTRAPOLATE_TICKS) / 60, 6);
    expect(f.cars[1]?.x).toBe(50);
    // Not in countdown / over / paused.
    for (const over of [{ phase: 'countdown' as const }, { phase: 'over' as const }, { paused: true }]) {
      const j = make();
      j.pushSnapshot(snap(100, [car({ x: 10, vx: 60 })], over), 0);
      expect(j.frameAt(102)?.cars[0]?.x).toBe(10);
    }
  });

  it('releases events once, in tick order, when the render tick reaches them', () => {
    const it = make();
    it.pushSnapshot(snap(100), 0);
    it.pushSnapshot(snap(110), 0);
    it.pushEvents(104, [{ type: 'bump', a: 'p1', b: 'p2', x: 1, y: 2, impulse: 300 }]);
    it.pushEvents(102, [{ type: 'drive', playerId: 'p1', vx: 1, vy: 0 }]);
    it.sample(nowFor(101));
    expect(it.drainEvents()).toEqual([]);
    it.sample(nowFor(103));
    expect(it.drainEvents().map((e) => e.event.type)).toEqual(['drive']);
    it.sample(nowFor(105));
    expect(it.drainEvents().map((e) => [e.tick, e.event.type])).toEqual([[104, 'bump']]);
    expect(it.drainEvents()).toEqual([]);
    expect(it.pendingEvents).toBe(0);
  });

  it('a clock jump of more than EVENT_FLUSH_TICKS releases pending events at once', () => {
    const it = make();
    it.pushSnapshot(snap(100), 0);
    it.sample(nowFor(100));
    it.pushEvents(500, [{ type: 'go' }]);
    it.pushSnapshot(snap(100 + EVENT_FLUSH_TICKS * 3), 0);
    it.sample(nowFor(100 + EVENT_FLUSH_TICKS * 2));
    expect(it.drainEvents().map((e) => e.event.type)).toEqual(['go']);
  });

  it('latest() is the newest snapshot with later ko/out/matchEnd applied', () => {
    const it = make();
    it.pushSnapshot(snap(200, [car({ playerId: 'p1', lives: 2 }), car({ playerId: 'p2', slot: 1, lives: 1 })]), 0);
    it.pushEvents(199, [{ type: 'ko', playerId: 'p1', by: 'p2', x: 1, y: 1, livesLeft: 0 }]); // older: ignored
    it.pushEvents(201, [{ type: 'ko', playerId: 'p2', by: 'p1', x: 1, y: 1, livesLeft: 0 }]);
    it.pushEvents(201, [
      { type: 'out', playerId: 'p2', place: 2 },
      { type: 'matchEnd', winner: 'p1', ranking: ['p1', 'p2'] },
    ]);
    const l = it.latest()!;
    expect(l.tick).toBe(200);
    expect(l.phase).toBe('over');
    expect(l.winner).toBe('p1');
    expect(l.ranking).toEqual(['p1', 'p2']);
    expect(l.cars.map((c) => [c.playerId, c.lives, c.state])).toEqual([
      ['p1', 2, 'drive'],
      ['p2', 0, 'out'],
    ]);
  });

  it('a snapshot whose tick goes backwards (rematch) drops the old match and its events', () => {
    const it = make();
    it.pushSnapshot(snap(5000), 0);
    it.pushEvents(5001, [{ type: 'matchEnd', winner: 'p1', ranking: ['p1'] }]);
    it.pushSnapshot(snap(0, undefined, { phase: 'countdown' }), 0);
    expect(it.size).toBe(1);
    expect(it.pendingEvents).toBe(0);
    expect(it.latest()?.phase).toBe('countdown');
    expect(it.latest()?.winner).toBeNull();
  });

  it('reset() drops everything including the arena; dropMatch() keeps the arena', () => {
    const it = make();
    const arena = { rects: [{ playerId: 'p1', x: 0, y: 0, w: 70, h: 150 }], width: 70, height: 150, gapMm: 8, line: LINE };
    it.setArena(arena);
    it.pushSnapshot(snap(10), 0);
    it.pushEvents(11, [{ type: 'go' }]);
    it.sample(nowFor(10));
    it.dropMatch();
    expect(it.arena).toBe(arena);
    expect([it.size, it.pendingEvents, it.renderTick]).toEqual([0, 0, null]);
    expect(it.sample(nowFor(10))).toBeNull();
    it.pushSnapshot(snap(10), 0);
    it.reset();
    expect(it.arena).toBeNull();
    expect(it.size).toBe(0);
  });

  it('a paused match renders the newest snapshot with no delay and never runs backwards', () => {
    const it = make();
    it.pushSnapshot(snap(100), 0);
    it.pushSnapshot(snap(102, undefined, { paused: true }), 0);
    const f = it.sample(nowFor(500))!;
    expect(f.tick).toBe(102);
    expect(f.paused).toBe(true);
    const g = it.sample(nowFor(0))!;
    expect(g.tick).toBeGreaterThanOrEqual(f.tick - EVENT_FLUSH_TICKS);
  });
});
