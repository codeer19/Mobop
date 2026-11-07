import { describe, expect, it } from 'vitest';
import {
  BALL_RADIUS_MM,
  COUNTDOWN_TICKS,
  DT,
  GRAVITY,
  HIT_COOLDOWN_TICKS,
  HIT_RADIUS_FACTOR,
  LAG_HISTORY_TICKS,
  MATCH_SECONDS,
  MAX_SPEED,
  MIN_UP_SPEED,
  POINT_PAUSE_TICKS,
  RESTITUTION,
  SERVE_HEIGHT_FRACTION,
  TAP_KEEP_VX,
  TAP_UP_SPEED,
  TICK_HZ,
} from '../src/constants.js';
import { buildCourt } from '../src/court.js';
import { createMatch, isWin, servePoint, setPaused, step } from '../src/match.js';
import type { SimEvent, SimState } from '../src/types.js';
import { court4, deepClone, flick, rallyState, run, runUntil, slots, tap } from './helpers.js';

const c = court4(); // rects at x = 0, 78, 156, 234 (w 70), netX 152, floorY 132, netTopY 69
const R = BALL_RADIUS_MM;

function hit(s: SimState, pid: string, vx: number, vy: number): { state: SimState; events: SimEvent[] } {
  return step(s, [flick(pid, s.ball, vx, vy, s.tick)]);
}
const types = (ev: SimEvent[]) => ev.map((e) => e.type);

describe('createMatch', () => {
  it('starts 0-0 in a 3 s countdown with a full clock and the ball parked at the serve point', () => {
    const s = createMatch(c, { seed: 42 });
    expect(s.score).toEqual([0, 0]);
    expect(s.phase).toBe('countdown');
    expect(s.phaseTicks).toBe(COUNTDOWN_TICKS);
    expect(s.clockTicks).toBe(MATCH_SECONDS * TICK_HZ);
    expect(s.ball).toEqual(servePoint(c, s.serving));
    expect(s.touches).toEqual({ team: null, count: 0 });
    expect(s.winner).toBeNull();
    expect(createMatch(c, { seed: 7, matchSeconds: 60 }).clockTicks).toBe(3600);
  });

  it('picks the serving team from the seed, deterministically', () => {
    const teams = new Set<number>();
    for (let seed = 0; seed < 40; seed++) {
      const a = createMatch(c, { seed });
      expect(createMatch(c, { seed }).serving).toBe(a.serving);
      teams.add(a.serving);
    }
    expect(teams.size).toBe(2);
  });
});

describe('serve placement', () => {
  it('parks the ball at rest at SERVE_HEIGHT_FRACTION x height', () => {
    const b = servePoint(c, 1);
    expect(b.y).toBeCloseTo(SERVE_HEIGHT_FRACTION * 150, 9);
    expect(b.vx).toBe(0);
    expect(b.vy).toBe(0);
  });
  it('uses the middle of the half when it lies over a phone of that team (1 v 1)', () => {
    const c2 = buildCourt(slots(2));
    expect(servePoint(c2, 0).x).toBe(37);
    expect(servePoint(c2, 1).x).toBe(111);
  });
  it('moves to the nearest phone centre when the half-middle is in a gap (2 v 2, 2 v 1)', () => {
    // coral half middle = 76, in the 70..78 gap -> centre of p1 (113, nearer the net)
    expect(servePoint(c, 0).x).toBe(113);
    expect(servePoint(c, 1).x).toBe(191); // cyan half middle 228 is in the 226..234 gap -> centre of p2
    const c3 = buildCourt(slots(3));
    expect(servePoint(c3, 0).x).toBe(113);
    expect(servePoint(c3, 1).x).toBe(189);
  });
});

describe('countdown and serve', () => {
  it('emits 3, 2, 1 then serve; the ball is frozen until the rally starts', () => {
    const s0 = createMatch(c, { seed: 3 });
    const r = run(s0, COUNTDOWN_TICKS);
    const cd = r.events.filter((e) => e.type === 'countdown').map((e) => (e.type === 'countdown' ? e.secondsLeft : 0));
    expect(cd).toEqual([3, 2, 1]);
    expect(r.events.filter((e) => e.type === 'serve')).toEqual([{ type: 'serve', team: s0.serving }]);
    expect(r.state.phase).toBe('rally');
    expect(r.state.ball).toEqual(s0.ball);
    expect(r.states.slice(0, -1).every((s) => s.mood === 'mischievous')).toBe(true);
    expect(r.state.clockTicks).toBe(s0.clockTicks);
  });

  it('ignores hits during the countdown', () => {
    const s0 = createMatch(c, { seed: 3 });
    const owner = c.rects.find((rc) => s0.ball.x >= rc.x && s0.ball.x <= rc.x + rc.w)!;
    const r = hit(s0, owner.playerId, 0, -1500);
    expect(r.events.some((e) => e.type === 'hit')).toBe(false);
    expect(r.state.ball).toEqual(s0.ball);
  });
});

describe('physics', () => {
  it('follows a gravity arc (vy grows by about GRAVITY x DT per tick)', () => {
    const drop = run(rallyState(c, { x: 35, y: 10, vx: 0, vy: 0 }), 5);
    const dv = drop.state.ball.vy / 5;
    expect(dv).toBeGreaterThan(GRAVITY * DT * 0.99);
    expect(dv).toBeLessThanOrEqual(GRAVITY * DT);
    const s = rallyState(c, { x: 35, y: 60, vx: 0, vy: -1000 });
    const r = run(s, 10);
    // position integrates velocity: y(t) ~ y0 + v0 t + g t^2 / 2 (drag makes it slightly less extreme)
    const t = 10 * DT;
    expect(r.state.ball.y).toBeCloseTo(60 - 1000 * t + 0.5 * GRAVITY * t * t, -1);
  });

  it('has no ceiling: the ball can fly above the court and falls back', () => {
    const s = rallyState(c, { x: 35, y: 60, vx: 0, vy: -2000 });
    const r = run(s, 200);
    expect(Math.min(...r.states.map((st) => st.ball.y))).toBeLessThan(-500);
    expect(r.events.some((e) => e.type === 'floor')).toBe(true);
  });

  it('bounces off the left and right walls with restitution', () => {
    const left = run(rallyState(c, { x: 20, y: 30, vx: -1000, vy: -500 }), 4);
    expect(left.events.some((e) => e.type === 'wall')).toBe(true);
    expect(left.state.ball.vx).toBeGreaterThan(0);
    expect(left.state.ball.vx).toBeLessThan(1000 * RESTITUTION);
    expect(left.state.ball.vx).toBeGreaterThan(1000 * RESTITUTION * 0.97);
    const right = run(rallyState(c, { x: c.width - 20, y: 30, vx: 1000, vy: -500 }), 4);
    expect(right.events.some((e) => e.type === 'wall' && e.x === c.width)).toBe(true);
    expect(right.state.ball.vx).toBeLessThan(0);
  });

  it('bounces off the side of the net below its top', () => {
    const s = rallyState(c, { x: c.netX - 40, y: 100, vx: 1500, vy: -200 });
    const r = run(s, 6);
    expect(r.events.some((e) => e.type === 'net')).toBe(true);
    expect(r.events.some((e) => e.type === 'cross')).toBe(false);
    expect(r.state.ball.vx).toBeLessThan(0);
    for (const st of r.states) expect(st.ball.x).toBeLessThanOrEqual(c.netX - c.netHalfWidth - R + 1e-9);
  });

  it('deflects off the round net cap toward the side the ball hits', () => {
    const s = rallyState(c, { x: c.netX - 4, y: 20, vx: 0, vy: 0 });
    const r = runUntil(s, (st) => st.phase !== 'rally');
    expect(r.events.some((e) => e.type === 'net')).toBe(true);
    expect(r.events.find((e) => e.type === 'floor')).toMatchObject({ team: 0 });
  });

  it('cannot balance forever on top of the net', () => {
    const s = rallyState(c, { x: c.netX, y: 20, vx: 0, vy: 0 });
    const r = runUntil(s, (st) => st.phase !== 'rally', 600);
    expect(r.ticks).toBeGreaterThan(0);
  });

  it('a ball crossing the net emits cross and resets possession', () => {
    const s = rallyState(c, { x: c.netX - 30, y: 20, vx: 1200, vy: -300 }, { touches: { team: 0, count: 2 } });
    const r = runUntil(s, (_st, ev) => ev.some((e) => e.type === 'cross'));
    expect(r.ticks).toBeGreaterThan(0);
    expect(r.events.filter((e) => e.type === 'cross')).toEqual([{ type: 'cross', toTeam: 1 }]);
    expect(r.state.touches).toEqual({ team: null, count: 0 });
  });
});

describe('floor and points', () => {
  it('a floor touch scores for the other side: floor then point, then a pause, then the loser serves', () => {
    const s = rallyState(c, { x: 200, y: 110, vx: 0, vy: 300 });
    const r = runUntil(s, (st) => st.phase !== 'rally');
    const ev = r.events.filter((e) => e.type === 'floor' || e.type === 'point');
    expect(ev).toEqual([
      { type: 'floor', x: 200, team: 1 },
      { type: 'point', scorer: 0, reason: 'floor', score: [1, 0] },
    ]);
    expect(r.state.phase).toBe('point');
    expect(r.state.phaseTicks).toBe(POINT_PAUSE_TICKS);
    expect(r.state.serving).toBe(1);
    expect(r.state.ball.y).toBe(c.floorY - R);
    const pause = run(r.state, POINT_PAUSE_TICKS);
    expect(pause.events).toEqual([{ type: 'serve', team: 1 }]);
    expect(pause.state.phase).toBe('rally');
    expect(pause.state.ball).toEqual(servePoint(c, 1));
    expect(pause.state.touches).toEqual({ team: null, count: 0 });
  });

  it('an untouched serve drops onto the serving side', () => {
    const s0 = { ...createMatch(c, { seed: 5 }), serving: 0 as const, ball: servePoint(c, 0) };
    const r = runUntil(run(s0, COUNTDOWN_TICKS).state, (st) => st.phase !== 'rally');
    expect(r.events.find((e) => e.type === 'point')).toMatchObject({ scorer: 1, reason: 'floor' });
    expect(r.state.serving).toBe(0);
  });
});

describe('hits', () => {
  it('a flick sets the ball velocity to the swipe velocity (within limits)', () => {
    const s = rallyState(c, { x: 35, y: 60 });
    const r = hit(s, 'p0', 500, -1000);
    const h = r.events.find((e) => e.type === 'hit');
    expect(h).toMatchObject({ type: 'hit', playerId: 'p0', team: 0, touch: 1 });
    expect(h && h.type === 'hit' ? h.power : 0).toBeCloseTo(Math.sqrt(500 ** 2 + 1000 ** 2), 9);
    expect(r.state.touches).toEqual({ team: 0, count: 1 });
    expect(r.state.lastHitBy).toBe('p0');
    // velocity was set before physics: one tick of gravity + drag on top
    expect(r.state.ball.vx).toBeCloseTo(500, -1);
    expect(r.state.ball.vy).toBeCloseTo(-1000 + GRAVITY * DT, -1);
  });

  it('clamps to MAX_SPEED and enforces MIN_UP_SPEED', () => {
    const cases: Array<[number, number]> = [
      [3000, -3000],
      [800, 500],
      [5000, 0],
      [0, 0],
      [-200, 4000],
    ];
    for (const [vx, vy] of cases) {
      const r = hit(rallyState(c, { x: 35, y: 60 }), 'p0', vx, vy);
      const h = r.events.find((e) => e.type === 'hit');
      if (!h || h.type !== 'hit') throw new Error('no hit');
      expect(h.power).toBeLessThanOrEqual(MAX_SPEED + 1e-9);
    }
    const down = step(rallyState(c, { x: 35, y: 60 }), [flick('p0', { x: 35, y: 60, vx: 0, vy: 0 }, 800, 500, 0)]);
    const dh = down.events[0];
    expect(dh?.type === 'hit' ? dh.power : 0).toBeCloseTo(Math.sqrt(800 ** 2 + MIN_UP_SPEED ** 2), 9);
    expect(down.state.ball.vy).toBeCloseTo(-MIN_UP_SPEED + GRAVITY * DT, -1);
    const big = hit(rallyState(c, { x: 35, y: 60 }), 'p0', 3000, -3000);
    const hb = big.events[0];
    expect(hb?.type === 'hit' ? hb.power : 0).toBeCloseTo(MAX_SPEED, 6);
  });

  it('a tap gives a soft vertical bump and keeps 30% of vx', () => {
    const s = rallyState(c, { x: 35, y: 60, vx: 400, vy: 900 });
    const r = step(s, [tap('p0', s.ball, s.tick)]);
    expect(r.events[0]).toMatchObject({ type: 'hit', touch: 1 });
    expect(r.state.ball.vx).toBeCloseTo(400 * TAP_KEEP_VX, -1);
    expect(r.state.ball.vy).toBeCloseTo(-TAP_UP_SPEED + GRAVITY * DT, -1);
  });

  it('ignores hits from a phone that is not under the ball, and while the ball is in a gap', () => {
    const s = rallyState(c, { x: 35, y: 60 });
    expect(hit(s, 'p1', 0, -1000).events).toEqual([]);
    expect(hit(s, 'p2', 0, -1000).events).toEqual([]);
    expect(hit(s, 'nobody', 0, -1000).events).toEqual([]);
    const gap = rallyState(c, { x: 74, y: 60 });
    expect(hit(gap, 'p0', 0, -1000).events).toEqual([]);
    expect(hit(gap, 'p1', 0, -1000).events).toEqual([]);
  });

  it('ignores touches farther than 1.6 R from the ball', () => {
    const reach = HIT_RADIUS_FACTOR * R;
    const s = rallyState(c, { x: 35, y: 60 });
    const at = (dx: number, dy: number) =>
      step(s, [{ kind: 'flick', playerId: 'p0', touchX: 35 + dx, touchY: 60 + dy, vx: 0, vy: -1000, renderTick: 0 }]);
    expect(at(reach - 0.1, 0).events).toHaveLength(1);
    expect(at(0, -(reach - 0.1)).events).toHaveLength(1);
    expect(at(reach + 0.1, 0).events).toEqual([]);
    expect(at(reach * 0.8, reach * 0.8).events).toEqual([]);
  });

  it('ignores non-finite input', () => {
    const s = rallyState(c, { x: 35, y: 60 });
    expect(hit(s, 'p0', Number.NaN, -1000).events).toEqual([]);
    expect(step(s, [{ ...tap('p0', s.ball, 0), renderTick: Number.POSITIVE_INFINITY }]).events).toEqual([]);
  });

  it('enforces the 250 ms per-player cooldown', () => {
    let s = hit(rallyState(c, { x: 35, y: 60 }), 'p0', 0, -1200).state;
    s = run(s, HIT_COOLDOWN_TICKS - 2).state; // 14 ticks after the hit
    const early = hit(s, 'p0', 0, -1200);
    expect(early.events.some((e) => e.type === 'hit')).toBe(false);
    const onTime = hit(early.state, 'p0', 0, -1200); // 15 ticks after the hit
    expect(onTime.events.some((e) => e.type === 'hit')).toBe(true);
  });

  it('lag compensation: checks the ball where the client saw it, at most LAG_HISTORY_TICKS back', () => {
    let s = rallyState(c, { x: 35, y: 60, vx: 0, vy: -1500 });
    const past: SimState[] = [s];
    for (let i = 0; i < 20; i++) {
      s = step(s, []).state;
      past.push(s);
    }
    expect(s.history).toHaveLength(LAG_HISTORY_TICKS);
    const seen = (ticksAgo: number) => past[past.length - 1 - ticksAgo]!.ball;
    const at = (ticksAgo: number, renderTick: number) =>
      step(s, [flick('p0', seen(ticksAgo), 0, -1000, renderTick)]).events.some((e) => e.type === 'hit');
    expect(at(5, s.tick - 5)).toBe(true); // touch where the ball was 5 ticks ago, honest render tick
    expect(at(5, s.tick)).toBe(false); // same touch checked against the current ball: too far
    expect(at(LAG_HISTORY_TICKS, s.tick - LAG_HISTORY_TICKS)).toBe(true);
    expect(at(LAG_HISTORY_TICKS, s.tick - 30)).toBe(true); // older render tick clamps to the window
    expect(at(15, s.tick - 15)).toBe(false); // beyond the window
    expect(at(0, s.tick + 50)).toBe(true); // future render tick clamps to now
  });
});

describe('touch counting', () => {
  it('counts touches per possession and faults on the 4th', () => {
    let s = rallyState(c, { x: 35, y: 40 });
    const counts: number[] = [];
    let last: SimEvent[] = [];
    for (let i = 0; i < 4; i++) {
      const r = hit(s, 'p0', 0, -900);
      last = r.events;
      const h = r.events.find((e) => e.type === 'hit');
      counts.push(h && h.type === 'hit' ? h.touch : -1);
      s = r.state;
      if (i < 3) {
        expect(s.touches).toEqual({ team: 0, count: i + 1 });
        s = run(s, HIT_COOLDOWN_TICKS - 1).state;
      }
    }
    expect(counts).toEqual([1, 2, 3, 4]);
    expect(types(last)).toEqual(['hit', 'point']);
    expect(last[1]).toEqual({ type: 'point', scorer: 1, reason: 'fault', score: [0, 1] });
    expect(s.phase).toBe('point');
    expect(s.serving).toBe(0);
    expect(s.mood).toBe('excited');
  });

  it('a teammate touch adds to the count; the other team touching restarts it at 1', () => {
    const s = rallyState(c, { x: 100, y: 40 }, { touches: { team: 0, count: 1 } });
    expect(hit(s, 'p1', 0, -900).state.touches).toEqual({ team: 0, count: 2 });
    const cy = rallyState(c, { x: 200, y: 40 }, { touches: { team: 0, count: 3 } });
    expect(hit(cy, 'p2', 0, -900).state.touches).toEqual({ team: 1, count: 1 });
  });
});

describe('scoring', () => {
  it('first to 7, win by 2, hard cap at 11', () => {
    expect(isWin(7, 5, false)).toBe(true);
    expect(isWin(7, 6, false)).toBe(false);
    expect(isWin(8, 6, false)).toBe(true);
    expect(isWin(10, 9, false)).toBe(false);
    expect(isWin(11, 10, false)).toBe(true);
    expect(isWin(6, 0, false)).toBe(false);
    expect(isWin(1, 0, true)).toBe(true);
  });

  const landOnCyan = (score: [number, number]) =>
    runUntil(rallyState(c, { x: 200, y: 115, vy: 500 }, { score }), (st) => st.phase !== 'rally');

  it('ends the match at 7-5', () => {
    const r = landOnCyan([6, 5]);
    expect(r.state.phase).toBe('matchEnd');
    expect(r.state.winner).toBe(0);
    expect(r.events.slice(-2).map((e) => e.type)).toEqual(['point', 'matchEnd']);
    expect(r.events.at(-1)).toEqual({ type: 'matchEnd', winner: 0, score: [7, 5] });
  });

  it('continues at 7-6 and ends at 11-10', () => {
    expect(landOnCyan([6, 6]).state.phase).toBe('point');
    expect(landOnCyan([10, 10]).state).toMatchObject({ phase: 'matchEnd', winner: 0, score: [11, 10] });
  });

  it('matchEnd is final: step is a no-op with no events', () => {
    const end = landOnCyan([6, 5]).state;
    const r = step(end, [tap('p2', end.ball, end.tick)]);
    expect(r.events).toEqual([]);
    expect(r.state).toEqual(end);
    expect(r.state.tick).toBe(end.tick);
  });
});

describe('match clock', () => {
  it('runs only during the rally', () => {
    const s0 = createMatch(c, { seed: 1 });
    const cd = run(s0, COUNTDOWN_TICKS);
    expect(cd.state.clockTicks).toBe(s0.clockTicks);
    const r = run(cd.state, 10);
    expect(r.state.clockTicks).toBe(s0.clockTicks - 10);
    const pt = landOnFloor(rallyState(c, { x: 200, y: 115, vy: 500 }));
    const pause = run(pt, 20);
    expect(pause.state.clockTicks).toBe(pt.clockTicks);
  });

  it('at 0 the leader wins immediately', () => {
    const s = rallyState(c, { x: 35, y: 30 }, { clockTicks: 1, score: [2, 3] });
    const r = step(s, []);
    expect(r.state.phase).toBe('matchEnd');
    expect(r.state.winner).toBe(1);
    expect(r.events).toContainEqual({ type: 'matchEnd', winner: 1, score: [2, 3] });
  });

  it('at 0 with a tie, golden point turns on and the next point wins', () => {
    const s = rallyState(c, { x: 200, y: 30 }, { clockTicks: 1, score: [3, 3] });
    const r = step(s, []);
    expect(r.events).toContainEqual({ type: 'goldenPoint' });
    expect(r.state.goldenPoint).toBe(true);
    expect(r.state.phase).toBe('rally');
    expect(r.state.clockTicks).toBe(0);
    const end = runUntil(r.state, (st) => st.phase !== 'rally');
    expect(end.state).toMatchObject({ phase: 'matchEnd', winner: 0, score: [4, 3] });
    expect(end.events.filter((e) => e.type === 'goldenPoint')).toHaveLength(0);
  });
});

function landOnFloor(s: SimState): SimState {
  return runUntil(s, (st) => st.phase !== 'rally').state;
}

describe('pause and resume', () => {
  it('a paused step is a no-op with no events', () => {
    const s = setPaused(rallyState(c, { x: 35, y: 30, vx: 300 }), true);
    expect(s.paused).toBe(true);
    const r = step(s, [tap('p0', s.ball, s.tick)]);
    expect(r.events).toEqual([]);
    expect(r.state).toEqual(s);
  });

  it('resuming starts a 3 s countdown and then re-serves the interrupted rally', () => {
    const live = rallyState(c, { x: 35, y: 30, vx: 300 }, { serving: 1, touches: { team: 0, count: 2 }, score: [2, 1] });
    const resumed = setPaused(setPaused(live, true), false);
    expect(resumed).toMatchObject({ paused: false, phase: 'countdown', phaseTicks: COUNTDOWN_TICKS, score: [2, 1] });
    expect(resumed.ball).toEqual(servePoint(c, 1));
    expect(resumed.touches).toEqual({ team: null, count: 0 });
    const r = run(resumed, COUNTDOWN_TICKS);
    expect(r.events.map((e) => e.type)).toEqual(['countdown', 'countdown', 'countdown', 'serve']);
    expect(r.state.phase).toBe('rally');
  });

  it('setPaused does not mutate its input and ignores a repeated value', () => {
    const s = rallyState(c, { x: 35, y: 30 });
    const snap = deepClone(s);
    const p = setPaused(s, true);
    expect(s).toEqual(snap);
    expect(setPaused(p, true)).toEqual(p);
    expect(setPaused(s, false)).toEqual(s);
  });
});

describe('moods', () => {
  it('mischievous while waiting to serve, happy in an idle rally', () => {
    expect(createMatch(c, { seed: 1 }).mood).toBe('mischievous');
    expect(step(rallyState(c, { x: 35, y: 30 }), []).state.mood).toBe('happy');
  });

  it('angry for 0.5 s after a power hit, not after a soft hit', () => {
    const r = hit(rallyState(c, { x: 35, y: 100 }), 'p0', 0, -2000);
    expect(r.state.mood).toBe('angry');
    const later = run(r.state, 30);
    expect(later.states[29]!.mood).toBe('angry');
    expect(later.states[30]!.mood).toBe('happy');
    expect(hit(rallyState(c, { x: 35, y: 100 }), 'p0', 0, -1000).state.mood).toBe('happy');
  });

  it('shocked when falling fast near the floor', () => {
    const r = step(rallyState(c, { x: 35, y: 80, vy: 1500 }), []);
    expect(r.state.mood).toBe('shocked');
    expect(step(rallyState(c, { x: 35, y: 20, vy: 1500 }), []).state.mood).toBe('happy');
    expect(step(rallyState(c, { x: 35, y: 80, vy: 800 }), []).state.mood).toBe('happy');
  });

  it('sad right after a floor point, then excited for the rest of the pause', () => {
    const pt = landOnFloor(rallyState(c, { x: 200, y: 115, vy: 500 }));
    expect(pt.mood).toBe('sad');
    const pause = run(pt, POINT_PAUSE_TICKS - 1);
    expect(pause.states[10]!.mood).toBe('sad');
    expect(pause.states[40]!.mood).toBe('excited');
    expect(pause.state.mood).toBe('excited');
  });
});
