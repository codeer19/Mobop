import { describe, expect, it } from 'vitest';
import { BALL_RADIUS_MM, GRAVITY, PLAYER_RADIUS_MM, type Court } from '@mobop/sim';
import type { GameSnap, SnapPlayer } from '@mobop/protocol';
import {
  EVENT_FLUSH_TICKS,
  INTERP_DELAY_TICKS,
  MAX_EXTRAPOLATE_TICKS,
  SnapshotInterpolator,
  clampBallToCourt,
  clampPlayerToCourt,
  interpolatePlayers,
  lerpAngle,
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
    ballAngle: 0,
    players: [],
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

/** 2-phone court: 70 mm phones, 8 mm gap, floor 18 mm from the bottom of a 150 mm court. */
const COURT: Court = {
  rects: [
    { playerId: 'a', team: 0, x: 0, y: 0, w: 70, h: 150 },
    { playerId: 'b', team: 1, x: 78, y: 0, w: 70, h: 150 },
  ],
  width: 148,
  height: 150,
  floorY: 132,
  netX: 74,
  netHalfWidth: 8,
  netTopY: 69,
  gapMm: 8,
};
const R = BALL_RADIUS_MM;

describe('ball clamping to the court (QA-7)', () => {
  it('never extrapolates Bloop below the floor', () => {
    const it = make();
    it.setCourt(COURT);
    // Falling fast just above the floor: 3 ticks of extrapolation would sink it ~ 30 mm.
    it.pushSnapshot(snap(100, { ball: { x: 40, y: COURT.floorY - R - 1, vx: 0, vy: 600 } }), 0);
    const f = it.sample(nowFor(130));
    expect(f?.tick).toBe(100 + MAX_EXTRAPOLATE_TICKS);
    expect(f?.ball.y).toBe(COURT.floorY - R);
    expect(f?.ball.vy).toBeGreaterThan(600); // velocity is not touched
  });

  it('keeps the extrapolated ball inside the outer walls', () => {
    const it = make();
    it.setCourt(COURT);
    it.pushSnapshot(snap(100, { ball: { x: COURT.width - R - 1, y: 60, vx: 500, vy: 0 } }), 0);
    expect(it.frameAt(103)?.ball.x).toBe(COURT.width - R);
    const left = make();
    left.setCourt(COURT);
    left.pushSnapshot(snap(100, { ball: { x: R + 1, y: 60, vx: -500, vy: 0 } }), 0);
    expect(left.frameAt(103)?.ball.x).toBe(R);
  });

  it('clamps interpolated and held frames too, and leaves the open sky alone', () => {
    const it = make();
    it.setCourt(COURT);
    it.pushSnapshot(snap(100, { ball: { x: -5, y: 200, vx: 0, vy: 0 } }), 0);
    it.pushSnapshot(snap(102, { ball: { x: -5, y: 200, vx: 0, vy: 0 } }), 0);
    expect(it.frameAt(101)?.ball).toMatchObject({ x: R, y: COURT.floorY - R });
    expect(it.frameAt(50)?.ball).toMatchObject({ x: R, y: COURT.floorY - R });
    const sky = make();
    sky.setCourt(COURT);
    sky.pushSnapshot(snap(100, { ball: { x: 40, y: -80, vx: 0, vy: -300 } }), 0);
    expect(sky.frameAt(103)?.ball.y).toBeLessThan(-80);
  });

  it('does not clamp without a court; reset() forgets the court', () => {
    const it = make();
    it.setCourt(COURT);
    it.reset();
    it.pushSnapshot(snap(100, { ball: { x: -5, y: 200, vx: 0, vy: 0 } }), 0);
    expect(it.frameAt(100)?.ball).toMatchObject({ x: -5, y: 200 });
  });

  it('clampBallToCourt returns the same object when nothing changes', () => {
    const ball = { x: 40, y: 60, vx: 1, vy: 2 };
    expect(clampBallToCourt(ball, COURT)).toBe(ball);
    expect(clampBallToCourt(ball, null)).toBe(ball);
  });
});

function slime(id: string, over: Partial<SnapPlayer> = {}): SnapPlayer {
  return { id, team: 0, x: 35, y: COURT.floorY - PLAYER_RADIUS_MM, vx: 0, vy: 0, onGround: true, facing: 1, swinging: false, ...over };
}

describe('slimes and ball angle (v2)', () => {
  it('lerps slime position and velocity; onGround, facing and swinging come from the older snapshot', () => {
    const it = make();
    it.pushSnapshot(snap(100, { players: [slime('a', { x: 10, y: 100, vx: 100, vy: -200, onGround: false, facing: 1, swinging: true }), slime('b', { team: 1 })] }), 0);
    it.pushSnapshot(snap(102, { players: [slime('a', { x: 20, y: 90, vx: 300, vy: 0, onGround: true, facing: -1, swinging: false }), slime('b', { team: 1, x: 39 })] }), 0);
    const f = it.sample(nowFor(101.5));
    const a = f?.players.find((p) => p.id === 'a');
    expect(a?.x).toBeCloseTo(17.5, 6);
    expect(a?.y).toBeCloseTo(92.5, 6);
    expect(a?.vx).toBeCloseTo(250, 6);
    expect(a?.vy).toBeCloseTo(-50, 6);
    expect([a?.onGround, a?.facing, a?.swinging]).toEqual([false, 1, true]);
    expect(f?.players.map((p) => [p.id, p.team])).toEqual([
      ['a', 0],
      ['b', 1],
    ]);
    expect(f?.players[1]?.x).toBeCloseTo(38, 6);
  });

  it('holds a slime missing from the newer snapshot and snaps a reset jump instead of sliding', () => {
    const it = make();
    it.pushSnapshot(snap(100, { players: [slime('a', { x: 10 }), slime('b', { x: 100 })] }), 0);
    it.pushSnapshot(snap(102, { players: [slime('b', { x: 60 })] }), 0);
    expect(it.frameAt(100.5)?.players.map((p) => [p.id, p.x])).toEqual([
      ['a', 10],
      ['b', 100],
    ]);
    expect(it.frameAt(100.9)?.players[1]?.x).toBe(100);
    expect(it.frameAt(101.1)?.players[1]?.x).toBe(60);
  });

  it('snaps slimes and the ball angle together with the ball at a serve reset', () => {
    const it = make();
    it.pushSnapshot(snap(100, { phase: 'point', ballAngle: 2, players: [slime('a', { x: 5 })] }), 0);
    it.pushSnapshot(snap(104, { ballAngle: 0, players: [slime('a', { x: 20 })] }), 0);
    it.pushEvents(102, [{ type: 'serve', team: 0 }]);
    expect(it.frameAt(101.5)).toMatchObject({ ballAngle: 2, players: [{ x: 5 }] });
    expect(it.frameAt(102)).toMatchObject({ ballAngle: 0, players: [{ x: 20 }] });
  });

  it('holds slimes and the ball angle while extrapolating the ball', () => {
    const it = make();
    it.pushSnapshot(snap(100, { ball: { x: 40, y: 50, vx: 60, vy: 0 }, ballAngle: 1.25, players: [slime('a', { x: 30, vx: 400 })] }), 0);
    const f = it.frameAt(103);
    expect(f?.ball.x).toBeGreaterThan(40);
    expect(f?.ballAngle).toBe(1.25);
    expect(f?.players[0]?.x).toBe(30);
  });

  it('interpolates the ball angle along the shortest arc', () => {
    const it = make();
    it.pushSnapshot(snap(100, { ballAngle: 3.0 }), 0);
    it.pushSnapshot(snap(102, { ballAngle: -3.0 }), 0); // +0.283 rad across ±π, not −6 rad
    const mid = it.frameAt(101)?.ballAngle ?? NaN;
    expect(mid).toBeCloseTo(3.0 + (2 * Math.PI - 6) / 2, 6);
    expect(lerpAngle(0, 1, 0.25)).toBeCloseTo(0.25, 9);
    expect(lerpAngle(-3, 3, 0.5)).toBeCloseTo(-3 - (2 * Math.PI - 6) / 2, 9);
    expect(lerpAngle(10, 10 + 4 * Math.PI, 0.5)).toBeCloseTo(10, 9); // whole turns are no motion
  });

  it('clamps slimes to the floor surface only (sky and walls untouched)', () => {
    const it = make();
    it.setCourt(COURT);
    it.pushSnapshot(snap(100, { players: [slime('a', { y: 500 }), slime('b', { x: -50, y: -40 })] }), 0);
    const f = it.frameAt(100);
    expect(f?.players[0]?.y).toBe(COURT.floorY - PLAYER_RADIUS_MM);
    expect(f?.players[1]).toMatchObject({ x: -50, y: -40 });
    const p = { id: 'a', team: 0 as const, x: 1, y: 2, vx: 0, vy: 0, onGround: false, facing: 1 as const, swinging: false };
    expect(clampPlayerToCourt(p, COURT)).toBe(p);
    expect(clampPlayerToCourt({ ...p, y: 999 }, null).y).toBe(999);
  });

  it('latest() includes the newest slimes and ball angle, and frames are copies', () => {
    const it = make();
    const s = snap(100, { ballAngle: 0.5, players: [slime('a', { x: 12 })] });
    it.pushSnapshot(s, 0);
    const f = it.latest();
    expect(f?.ballAngle).toBe(0.5);
    expect(f?.players).toEqual([{ ...slime('a', { x: 12 }) }]);
    f!.players[0]!.x = 999;
    expect(s.players[0]?.x).toBe(12);
    expect(it.latest()?.players[0]?.x).toBe(12);
  });

  it('interpolatePlayers with k = 0 and k = 1 returns the endpoints', () => {
    const a = [slime('a', { x: 0, vx: 0 })];
    const b = [slime('a', { x: 10, vx: 100 })];
    expect(interpolatePlayers(a, b, 0)[0]).toMatchObject({ x: 0, vx: 0 });
    expect(interpolatePlayers(a, b, 1)[0]).toMatchObject({ x: 10, vx: 100 });
  });
});

describe('latest() (QA-2)', () => {
  it('returns null before the first snapshot', () => {
    expect(make().latest()).toBeNull();
  });

  it('returns the newest snapshot with no interpolation delay and does not advance the render tick', () => {
    const it = make();
    it.pushSnapshot(snap(100, { score: [1, 0] }), 0);
    it.pushSnapshot(snap(102, { score: [2, 0], ball: { x: 5, y: 6, vx: 0, vy: 0 } }), 0);
    const sampled = it.sample(nowFor(100));
    expect(sampled?.score).toEqual([1, 0]);
    const f = it.latest();
    expect(f?.tick).toBe(102);
    expect(f?.score).toEqual([2, 0]);
    expect(f?.ball).toMatchObject({ x: 5, y: 6 });
    expect(it.renderTick).toBe(sampled?.tick);
  });

  it('applies point and matchEnd events received after the newest snapshot, released or not', () => {
    const it = make();
    it.pushSnapshot(snap(500, { score: [0, 6] }), 0);
    it.pushEvents(501, [{ type: 'point', scorer: 1, reason: 'floor', score: [0, 7] }]);
    it.pushEvents(501, [{ type: 'matchEnd', winner: 1, score: [0, 7] }]);
    const f = it.latest();
    expect(f?.score).toEqual([0, 7]);
    expect(f?.winner).toBe(1);
    expect(f?.phase).toBe('matchEnd');
    // Still pending for the renderer: latest() does not consume events.
    it.sample(nowFor(510));
    expect(it.drainEvents().map((e) => e.event.type)).toEqual(['point', 'matchEnd']);
    expect(it.latest()?.score).toEqual([0, 7]);
  });

  it('uses the newest point event for the score and marks the phase as point', () => {
    const it = make();
    it.pushSnapshot(snap(200, { score: [3, 3] }), 0);
    it.pushEvents(203, [{ type: 'point', scorer: 0, reason: 'floor', score: [4, 3] }]);
    const f = it.latest();
    expect(f?.score).toEqual([4, 3]);
    expect(f?.phase).toBe('point');
    expect(f?.winner).toBeNull();
  });

  it('ignores events the newest snapshot already reflects and events from before a rematch', () => {
    const it = make();
    it.pushSnapshot(snap(300, { score: [5, 3] }), 0);
    it.pushEvents(299, [{ type: 'point', scorer: 0, reason: 'floor', score: [4, 3] }]);
    expect(it.latest()?.score).toEqual([5, 3]);
    it.pushEvents(5000, [{ type: 'matchEnd', winner: 0, score: [7, 3] }]);
    it.pushSnapshot(snap(0, { phase: 'countdown', score: [0, 0] }), 0); // rematch: tick went back
    const f = it.latest();
    expect(f?.score).toEqual([0, 0]);
    expect(f?.phase).toBe('countdown');
    expect(f?.winner).toBeNull();
  });
});

describe('late snapshots during a countdown or point pause (QA-12)', () => {
  it('keeps following the clock through a countdown when newer snapshots are late', () => {
    const it = make();
    it.pushSnapshot(snap(100, { phase: 'countdown', phaseTicks: 180, ball: { x: 40, y: 60, vx: 0, vy: 0 } }), 0);
    // 30 ticks with no new data (busy page): the render tick does not stop at newest + 3.
    const f = it.sample(nowFor(130));
    expect(f?.tick).toBeCloseTo(130, 6);
    expect(f?.phase).toBe('countdown');
    expect(f?.phaseTicks).toBe(150);
    expect(f?.ball).toMatchObject({ x: 40, y: 60 });
  });

  it('stops at the last tick of the countdown until the rally data arrives', () => {
    const it = make();
    it.pushSnapshot(snap(100, { phase: 'countdown', phaseTicks: 20 }), 0);
    const f = it.sample(nowFor(200));
    expect(f?.tick).toBe(119); // 100 + 20 − 1
    expect(f?.phaseTicks).toBe(1);
    expect(f?.phase).toBe('countdown');
  });

  it('also covers the point pause, but not a paused match, matchEnd or a rally', () => {
    const point = make();
    point.pushSnapshot(snap(100, { phase: 'point', phaseTicks: 90 }), 0);
    expect(point.sample(nowFor(140))?.tick).toBeCloseTo(140, 6);

    const rally = make();
    rally.pushSnapshot(snap(100, { phase: 'rally', phaseTicks: 0 }), 0);
    expect(rally.sample(nowFor(140))?.tick).toBe(100 + MAX_EXTRAPOLATE_TICKS);

    const end = make();
    end.pushSnapshot(snap(100, { phase: 'matchEnd', phaseTicks: 0 }), 0);
    expect(end.sample(nowFor(140))?.tick).toBe(100 + MAX_EXTRAPOLATE_TICKS);

    const paused = make();
    paused.pushSnapshot(snap(100, { phase: 'countdown', phaseTicks: 120, paused: true }), 0);
    const p = paused.sample(nowFor(140));
    expect(p?.tick).toBe(100);
    expect(p?.phaseTicks).toBe(120);
  });

  it('advances phaseTicks between snapshots too, never below 1 inside the phase', () => {
    const it = make();
    it.pushSnapshot(snap(100, { phase: 'countdown', phaseTicks: 3 }), 0);
    it.pushSnapshot(snap(102, { phase: 'countdown', phaseTicks: 1 }), 0);
    expect(it.frameAt(101)?.phaseTicks).toBe(2);
    expect(it.frameAt(101.9)?.phaseTicks).toBe(2);
    expect(it.frameAt(102)?.phaseTicks).toBe(1);
    expect(it.frameAt(105)?.phaseTicks).toBe(1);
    expect(it.latest()?.phaseTicks).toBe(1);
  });

  it('when the late data finally arrives: render tick never goes back and every event is released once', () => {
    const it = make();
    it.pushSnapshot(snap(100, { phase: 'countdown', phaseTicks: 60 }), 0);
    const ticks: number[] = [];
    const seen: string[] = [];
    const drain = () => seen.push(...it.drainEvents().map((e) => `${e.tick}:${e.event.type}`));
    for (let r = 100; r <= 150; r += 5) {
      ticks.push(it.sample(nowFor(r))?.tick ?? NaN);
      drain();
    }
    // Backlog flushes: countdown snapshots and events behind the render tick, then the rally start.
    for (let t = 102; t < 160; t += 2) {
      it.pushSnapshot(snap(t, { phase: 'countdown', phaseTicks: 160 - t }), 0);
    }
    it.pushEvents(120, [{ type: 'countdown', secondsLeft: 1 }]);
    it.pushEvents(160, [{ type: 'serve', team: 0 }]);
    it.pushSnapshot(snap(160, { phase: 'rally', phaseTicks: 0 }), 0);
    it.pushSnapshot(snap(162, { phase: 'rally', phaseTicks: 0 }), 0);
    for (let r = 150; r <= 165; r += 1) {
      ticks.push(it.sample(nowFor(r))?.tick ?? NaN);
      drain();
    }
    expect(ticks.every((t, i) => i === 0 || t >= (ticks[i - 1] ?? -Infinity))).toBe(true);
    expect(seen).toEqual(['120:countdown', '160:serve']);
  });
});
