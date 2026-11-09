import { describe, expect, it } from 'vitest';
import type { ChaseSnap } from '@mobop/protocol';
import { ChaseInterpolator, interpolateChase } from '../../src/net/chase-interpolation.js';
import { EVENT_FLUSH_TICKS, INTERP_DELAY_TICKS, MAX_EXTRAPOLATE_TICKS } from '../../src/net/interpolation.js';

const MS_PER_TICK = 1000 / 60;
const syncedClock = { serverTimeAt: (now: number) => now };
/** Client time at which the render tick equals `renderTick`. */
const nowFor = (renderTick: number): number => (renderTick + INTERP_DELAY_TICKS) * MS_PER_TICK;

function snap(tick: number, over: Partial<ChaseSnap> = {}, ghost: Partial<ChaseSnap['ghost']> = {}): ChaseSnap {
  return {
    tick,
    serverTime: tick * MS_PER_TICK,
    phase: 'run',
    phaseTicks: tick,
    paused: false,
    ghost: { x: tick, y: 132, vy: 0, onGround: true, state: 'run', stateTicks: 0, fastFall: false, ...ghost },
    speed: 60,
    distance: tick,
    obstacles: [],
    activeSlot: 0,
    graceSlot: null,
    crashedInto: null,
    best: 0,
    ...over,
  };
}

const make = () => new ChaseInterpolator(syncedClock);

describe('ChaseInterpolator', () => {
  it('returns null before the first snapshot and renders 100 ms behind', () => {
    const it = make();
    expect(it.sample(1000)).toBeNull();
    it.pushSnapshot(snap(100), 0);
    it.pushSnapshot(snap(102), 0);
    expect(it.sample(nowFor(101))?.tick).toBeCloseTo(101, 6);
  });

  it('interpolates the UNWRAPPED ghost x continuously across the loop seam', () => {
    // Track length 156 mm: the ghost passes the end of the loop between these snapshots.
    const it = make();
    it.pushSnapshot(snap(100, {}, { x: 150 }), 0);
    it.pushSnapshot(snap(102, {}, { x: 158 }), 0);
    it.pushSnapshot(snap(104, {}, { x: 166 }), 0);
    const xs: number[] = [];
    for (let t = 100; t <= 104; t += 0.25) xs.push(it.frameAt(t)!.ghost.x);
    expect(xs[0]).toBe(150);
    expect(xs.at(-1)).toBe(166);
    for (let i = 1; i < xs.length; i++) {
      expect(xs[i]! - xs[i - 1]!).toBeCloseTo(1, 6); // 4 mm per tick / 4 samples per tick
    }
    expect(it.frameAt(101)?.ghost.x).toBe(154);
  });

  it('lerps y, vy, speed and distance; discrete ghost fields from the older snapshot; phase/slots/obstacles from the newer', () => {
    const a = snap(100, { speed: 80, distance: 1000, activeSlot: 0 }, { y: 132, vy: -100, onGround: true, state: 'run' });
    const b = snap(
      102,
      { speed: 82, distance: 1002, activeSlot: 1, graceSlot: 0, obstacles: [{ id: 7, kind: 'bat', x: 1100 }], best: 5 },
      { y: 120, vy: -60, onGround: false, state: 'jump', stateTicks: 1 },
    );
    const f = interpolateChase(a, b, 0.5, 101);
    expect(f.ghost).toMatchObject({ y: 126, vy: -80, onGround: true, state: 'run', stateTicks: 0 });
    expect(f.speed).toBe(81);
    expect(f.distance).toBe(1001);
    expect(f).toMatchObject({ activeSlot: 1, graceSlot: 0, best: 5, tick: 101 });
    expect(f.obstacles).toEqual([{ id: 7, kind: 'bat', x: 1100 }]);
  });

  it(`extrapolates a running ghost at its speed for at most ${MAX_EXTRAPOLATE_TICKS} ticks, not when paused or over`, () => {
    const it = make();
    it.pushSnapshot(snap(100, { speed: 60 }, { x: 500 }), 0);
    expect(it.frameAt(101)?.ghost.x).toBeCloseTo(501, 6);
    expect(it.sample(nowFor(200))?.tick).toBe(100 + MAX_EXTRAPOLATE_TICKS);
    expect(it.frameAt(200)?.ghost.x).toBeCloseTo(500 + MAX_EXTRAPOLATE_TICKS, 6);
    const over = make();
    over.pushSnapshot(snap(100, { phase: 'over' }, { x: 500, state: 'crash' }), 0);
    expect(over.frameAt(102)?.ghost.x).toBe(500);
    const paused = make();
    paused.pushSnapshot(snap(100, { paused: true }, { x: 500 }), 0);
    expect(paused.sample(nowFor(500))?.tick).toBe(100);
  });

  it('holds the oldest snapshot before the buffer', () => {
    const it = make();
    it.pushSnapshot(snap(100, {}, { x: 3 }), 0);
    it.pushSnapshot(snap(110), 0);
    expect(it.frameAt(90)?.ghost.x).toBe(3);
  });

  it('releases events at their tick, in order, each exactly once', () => {
    const it = make();
    for (const t of [100, 102, 104]) it.pushSnapshot(snap(t), 0);
    it.pushEvents(103, [{ type: 'land', x: 103 }]);
    it.pushEvents(101, [{ type: 'jump', x: 101 }, { type: 'handoff', from: 0, to: 1 }]);
    expect(it.drainEvents()).toEqual([]);
    it.sample(nowFor(100.5));
    expect(it.drainEvents()).toEqual([]);
    it.sample(nowFor(101));
    expect(it.drainEvents().map((e) => [e.tick, e.event.type])).toEqual([
      [101, 'jump'],
      [101, 'handoff'],
    ]);
    expect(it.drainEvents()).toEqual([]);
    it.sample(nowFor(103));
    expect(it.drainEvents().map((e) => e.event.type)).toEqual(['land']);
    it.sample(nowFor(104));
    expect(it.drainEvents()).toEqual([]);
  });

  it('flushes pending events (once) on a big clock jump', () => {
    let offset = 0;
    const it = new ChaseInterpolator({ serverTimeAt: (now) => now + offset });
    it.pushSnapshot(snap(200), 0);
    it.pushSnapshot(snap(202), 0);
    it.sample(nowFor(201));
    it.pushEvents(202, [{ type: 'go' }]);
    offset = -(EVENT_FLUSH_TICKS + 20) * MS_PER_TICK;
    it.sample(nowFor(201));
    expect(it.drainEvents().map((e) => e.tick)).toEqual([202]);
    expect(it.drainEvents()).toEqual([]);
  });

  it('a new run (tick goes backwards) drops the old run and its undelivered events', () => {
    const it = make();
    it.pushSnapshot(snap(5000), 0);
    it.pushSnapshot(snap(5002), 0);
    it.sample(nowFor(5001));
    it.pushEvents(5002, [{ type: 'crash', x: 1, obstacleId: 3, kind: 'crate', slot: 0 }]);
    it.pushEvents(5002, [{ type: 'runEnd', distance: 5002 }]);
    it.pushEvents(30, [{ type: 'land', x: 1 }]); // stale, would match the new run's tick 30
    it.pushSnapshot(snap(0, { phase: 'countdown' }), 0);
    expect(it.size).toBe(1);
    expect(it.pendingEvents).toBe(0);
    expect(it.drainEvents()).toEqual([]);
    expect(it.latest()?.phase).toBe('countdown');
    for (let t = 2; t <= 60; t += 2) it.pushSnapshot(snap(t), 0);
    it.sample(nowFor(60));
    expect(it.drainEvents()).toEqual([]);
  });

  it('reset() and dropRun() drop undelivered events; reset() also drops the track', () => {
    const it = make();
    const track = { rects: [{ playerId: 'a', x: 0, y: 0, w: 70, h: 150 }], length: 78, height: 150, floorY: 132, gapMm: 8 };
    it.setTrack(track);
    it.pushSnapshot(snap(10), 0);
    it.pushEvents(50, [{ type: 'go' }]);
    it.dropRun();
    expect(it.pendingEvents).toBe(0);
    expect(it.track).toBe(track);
    it.pushSnapshot(snap(10), 0);
    it.pushEvents(50, [{ type: 'go' }]);
    it.reset();
    expect(it.pendingEvents).toBe(0);
    expect(it.size).toBe(0);
    expect(it.track).toBeNull();
    it.pushSnapshot(snap(60), 0);
    it.sample(nowFor(60));
    expect(it.drainEvents()).toEqual([]);
  });

  it('latest() is the newest snapshot with a later crash/runEnd applied', () => {
    const it = make();
    it.pushSnapshot(snap(300, { best: 200 }, { x: 300 }), 0);
    expect(it.latest()).toMatchObject({ tick: 300, phase: 'run', crashedInto: null });
    it.pushEvents(301, [{ type: 'crash', x: 301, obstacleId: 9, kind: 'bat', slot: 1 }, { type: 'runEnd', distance: 301 }]);
    const f = it.latest();
    expect(f).toMatchObject({ phase: 'over', crashedInto: 9, distance: 301, best: 301 });
    expect(f?.ghost.state).toBe('crash');
    it.pushSnapshot(snap(301, { phase: 'over', crashedInto: 9, best: 301 }), 0);
    expect(it.latest()).toMatchObject({ phase: 'over', tick: 301 });
  });
});
