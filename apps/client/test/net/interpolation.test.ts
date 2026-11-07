import { describe, expect, it } from 'vitest';
import { GRAVITY } from '@mobop/sim';
import type { GameSnap } from '@mobop/protocol';
import {
  EVENT_FLUSH_TICKS,
  INTERP_DELAY_TICKS,
  MAX_EXTRAPOLATE_TICKS,
  SnapshotInterpolator,
} from '../../src/net/interpolation.js';

const MS_PER_TICK = 1000 / 60;

/** Server and client clocks agree (offset 0); server time is tick × 16.67 ms. */
const syncedClock = { serverTimeAt: (now: number) => now };

function snap(tick: number, over: Partial<GameSnap> = {}): GameSnap {
  return {
    tick,
    serverTime: tick * MS_PER_TICK,
    phase: 'rally',
    phaseTicks: 0,
    paused: false,
    ball: { x: 0, y: 50, vx: 0, vy: 0 },
    score: [0, 0],
    serving: 0,
    touches: { team: null, count: 0 },
    clockTicks: 10_000,
    goldenPoint: false,
    winner: null,
    mood: 'happy',
    ...over,
  };
}

/** Client time at which the render tick equals `renderTick`. */
const nowFor = (renderTick: number): number => (renderTick + INTERP_DELAY_TICKS) * MS_PER_TICK;

function make(): SnapshotInterpolator {
  return new SnapshotInterpolator(syncedClock);
}

describe('SnapshotInterpolator', () => {
  it('returns null before the first snapshot', () => {
    expect(make().sample(1000)).toBeNull();
  });

  it('renders 6 ticks (100 ms) behind the estimated server tick', () => {
    const it = make();
    it.pushSnapshot(snap(100), 0);
    it.pushSnapshot(snap(102), 0);
    expect(it.estimateServerTick(nowFor(101))).toBeCloseTo(107, 6);
    expect(it.sample(nowFor(101))?.tick).toBeCloseTo(101, 6);
  });

  it('interpolates ball position and velocity between snapshots; discrete fields come from the older one', () => {
    const it = make();
    it.pushSnapshot(snap(100, { ball: { x: 0, y: 40, vx: 100, vy: -60 }, score: [1, 0], mood: 'happy' }), 0);
    it.pushSnapshot(snap(102, { ball: { x: 10, y: 50, vx: 200, vy: 60 }, score: [2, 0], mood: 'angry' }), 0);
    const f = it.sample(nowFor(101.5));
    expect(f?.ball.x).toBeCloseTo(7.5, 6);
    expect(f?.ball.y).toBeCloseTo(47.5, 6);
    expect(f?.ball.vx).toBeCloseTo(175, 6);
    expect(f?.ball.vy).toBeCloseTo(30, 6);
    expect(f?.score).toEqual([1, 0]);
    expect(f?.mood).toBe('happy');
  });

  it('holds the oldest snapshot when the render tick is before the buffer', () => {
    const it = make();
    it.pushSnapshot(snap(100, { ball: { x: 3, y: 4, vx: 0, vy: 0 } }), 0);
    it.pushSnapshot(snap(110), 0);
    const f = it.frameAt(90);
    expect(f?.ball).toMatchObject({ x: 3, y: 4 });
  });

  it(`extrapolates at most ${MAX_EXTRAPOLATE_TICKS} ticks past the newest snapshot, then holds`, () => {
    const it = make();
    it.pushSnapshot(snap(100, { ball: { x: 0, y: 50, vx: 60, vy: -120 } }), 0);
    const one = it.frameAt(101);
    expect(one?.ball.x).toBeCloseTo(1, 6);
    const dt = MAX_EXTRAPOLATE_TICKS / 60;
    const capped = it.sample(nowFor(130));
    expect(capped?.tick).toBe(100 + MAX_EXTRAPOLATE_TICKS);
    expect(capped?.ball.x).toBeCloseTo(60 * dt, 6);
    expect(capped?.ball.y).toBeCloseTo(50 - 120 * dt + 0.5 * GRAVITY * dt * dt, 6);
    expect(it.frameAt(200)?.ball.x).toBeCloseTo(60 * dt, 6);
  });

  it('does not extrapolate outside a running rally', () => {
    const it = make();
    it.pushSnapshot(snap(100, { phase: 'point', ball: { x: 0, y: 50, vx: 60, vy: 0 } }), 0);
    expect(it.frameAt(103)?.ball.x).toBe(0);
  });

  it('snaps across a serve reset instead of sliding the ball', () => {
    const it = make();
    it.pushSnapshot(snap(100, { phase: 'point', ball: { x: 0, y: 130, vx: 0, vy: 0 } }), 0);
    it.pushSnapshot(snap(104, { ball: { x: 20, y: 120, vx: 0, vy: -250 } }), 0);
    it.pushEvents(102, [{ type: 'serve', team: 1 }]);
    expect(it.frameAt(101)?.ball).toMatchObject({ x: 0, y: 130 });
    expect(it.frameAt(101.99)?.ball).toMatchObject({ x: 0, y: 130 });
    expect(it.frameAt(102)?.ball).toMatchObject({ x: 20, y: 120 });
    expect(it.frameAt(103)?.ball).toMatchObject({ x: 20, y: 120 });
  });

  it('snaps when the ball jumps more than 30 mm between snapshots', () => {
    const it = make();
    it.pushSnapshot(snap(100, { ball: { x: 0, y: 50, vx: 0, vy: 0 } }), 0);
    it.pushSnapshot(snap(102, { ball: { x: 100, y: 50, vx: 0, vy: 0 } }), 0);
    expect(it.frameAt(100.9)?.ball.x).toBe(0);
    expect(it.frameAt(101.1)?.ball.x).toBe(100);
  });

  it('releases events when the render tick reaches their tick, in tick order, each exactly once', () => {
    const it = make();
    it.pushSnapshot(snap(100), 0);
    it.pushSnapshot(snap(102), 0);
    it.pushSnapshot(snap(104), 0);
    it.pushEvents(103, [{ type: 'wall', x: 1, y: 1 }]);
    it.pushEvents(101, [{ type: 'net', x: 2, y: 2 }, { type: 'cross', toTeam: 1 }]);

    expect(it.drainEvents()).toEqual([]); // nothing sampled yet
    it.sample(nowFor(100.5));
    expect(it.drainEvents()).toEqual([]);
    it.sample(nowFor(101));
    expect(it.drainEvents().map((e) => [e.tick, e.event.type])).toEqual([
      [101, 'net'],
      [101, 'cross'],
    ]);
    expect(it.drainEvents()).toEqual([]);
    it.sample(nowFor(102.9));
    expect(it.drainEvents()).toEqual([]);
    it.sample(nowFor(103));
    expect(it.drainEvents().map((e) => e.event.type)).toEqual(['wall']);
    it.sample(nowFor(104));
    it.sample(nowFor(104));
    expect(it.drainEvents()).toEqual([]);
  });

  it('delivers late events (already behind the render tick) on the next drain', () => {
    const it = make();
    it.pushSnapshot(snap(100), 0);
    it.pushSnapshot(snap(102), 0);
    it.sample(nowFor(102));
    it.pushEvents(99, [{ type: 'wall', x: 0, y: 0 }]);
    expect(it.drainEvents()).toHaveLength(1);
    expect(it.drainEvents()).toHaveLength(0);
  });

  it('keeps the render tick monotonic under small clock jitter', () => {
    const it = make();
    it.pushSnapshot(snap(100), 0);
    it.pushSnapshot(snap(102), 0);
    it.sample(nowFor(101.5));
    expect(it.sample(nowFor(101.2))?.tick).toBeCloseTo(101.5, 6);
  });

  it('flushes pending events on a big backwards time jump', () => {
    let offset = 0;
    const it = new SnapshotInterpolator({ serverTimeAt: (now) => now + offset });
    it.pushSnapshot(snap(200), 0);
    it.pushSnapshot(snap(202), 0);
    it.sample(nowFor(201));
    it.pushEvents(202, [{ type: 'wall', x: 0, y: 0 }]);
    offset = -(EVENT_FLUSH_TICKS + 20) * MS_PER_TICK; // clock re-sync moves render time back by > 1 s
    it.sample(nowFor(201));
    expect(it.drainEvents().map((e) => e.tick)).toEqual([202]);
    expect(it.drainEvents()).toEqual([]);
  });

  it('starts over when the tick goes backwards (rematch) and still delivers queued events once', () => {
    const it = make();
    it.pushSnapshot(snap(5000), 0);
    it.pushSnapshot(snap(5002), 0);
    it.sample(nowFor(5001));
    it.pushEvents(5002, [{ type: 'matchEnd', winner: 0, score: [7, 3] }]);
    it.pushSnapshot(snap(0, { phase: 'countdown' }), 0);
    expect(it.size).toBe(1);
    expect(it.drainEvents().map((e) => e.event.type)).toEqual(['matchEnd']);
    const f = it.sample(nowFor(0));
    expect(f?.tick).toBe(0);
    expect(f?.phase).toBe('countdown');
    expect(it.drainEvents()).toEqual([]);
  });

  it('shows the latest snapshot with no delay while paused', () => {
    const it = make();
    it.pushSnapshot(snap(300), 0);
    it.pushSnapshot(snap(302, { paused: true, ball: { x: 9, y: 9, vx: 0, vy: 0 } }), 0);
    const f = it.sample(nowFor(500));
    expect(f?.tick).toBe(302);
    expect(f?.paused).toBe(true);
    expect(f?.ball.x).toBe(9);
  });

  it('replaces a snapshot with the same tick (paused stream)', () => {
    const it = make();
    it.pushSnapshot(snap(300, { paused: true }), 0);
    it.pushSnapshot(snap(300, { paused: true, serverTime: 6000 }), 0);
    expect(it.size).toBe(1);
  });

  it('falls back to snapshot arrival time before the clock is synced', () => {
    const it = new SnapshotInterpolator();
    it.pushSnapshot(snap(100), 1000);
    // 100 ms after arrival: server tick ≈ 106, render ≈ 100.
    expect(it.renderTickAt(1100)).toBeCloseTo(100, 6);
  });

  it('prunes snapshots the render tick has passed', () => {
    const it = make();
    for (let t = 100; t <= 120; t += 2) it.pushSnapshot(snap(t), 0);
    it.sample(nowFor(115));
    expect(it.size).toBe(4); // 114, 116, 118, 120
  });
});
