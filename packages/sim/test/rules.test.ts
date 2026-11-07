import { describe, expect, it } from 'vitest';
import {
  AIR_DRAG,
  BALL_RADIUS_MM,
  COUNTDOWN_TICKS,
  DT,
  GRAVITY,
  HIT_COOLDOWN_TICKS,
  LAG_HISTORY_TICKS,
  FLICK_GAIN,
  MATCH_SECONDS,
  MAX_SPEED,
  MAX_UP_SPEED,
  MIN_UP_SPEED,
  POINT_PAUSE_TICKS,
  POINTS_TO_WIN,
  POWER_HIT_SPEED,
  RESTITUTION,
  SERVE_HEIGHT_FRACTION,
  SERVE_HOLD_TICKS,
  SERVE_TOSS_SPEED,
  SHOCK_HEIGHT_MM,
  SHOCK_SPEED,
  TAP_TOWARD_NET_SPEED,
  TAP_UP_SPEED,
  TICK_HZ,
} from '../src/constants.js';
import { buildCourt } from '../src/court.js';
import { clampHit } from '../src/hit.js';
import { createMatch, isWin, rectAt, servePoint, setPaused, sideOf, step } from '../src/match.js';
import type { Intent, SimEvent, SimState, Team } from '../src/types.js';
import { court4, deepClone, flick, rallyState, run, runUntil, slots, tap } from './helpers.js';

const c = court4(); // rects at x = 0, 78, 156, 234 (w 70), netX 152, floorY 132, netTopY 69
const R = BALL_RADIUS_MM;

function hit(s: SimState, pid: string, vx: number, vy: number): { state: SimState; events: SimEvent[] } {
  return step(s, [flick(pid, s.ball, vx, vy, s.tick)]);
}
const types = (ev: SimEvent[]) => ev.map((e) => e.type);
/** vy one tick after it was set to v: one tick of gravity, then drag (approximately; substeps differ slightly). */
const oneTickVy = (v: number) => (v + GRAVITY * DT) * (1 - AIR_DRAG * DT);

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

/** A match that has just finished its countdown: rally phase, Bloop waiting at the serve point. */
function waitingForServe(serving: Team, court = c): SimState {
  const s0 = { ...createMatch(court, { seed: 5 }), serving, ball: servePoint(court, serving) };
  return run(s0, COUNTDOWN_TICKS).state;
}

describe('countdown and serve', () => {
  it('emits 3, 2, 1 then serve; the ball is frozen until the rally starts', () => {
    const s0 = createMatch(c, { seed: 3 });
    const r = run(s0, COUNTDOWN_TICKS);
    const cd = r.events.filter((e) => e.type === 'countdown').map((e) => (e.type === 'countdown' ? e.secondsLeft : 0));
    expect(cd).toEqual([3, 2, 1]);
    expect(r.events.filter((e) => e.type === 'serve')).toEqual([{ type: 'serve', team: s0.serving }]);
    expect(r.state.phase).toBe('rally');
    expect(r.states.every((s) => s.ball.x === s0.ball.x && s.ball.y === s0.ball.y)).toBe(true);
    // the rally starts with Bloop waiting at rest at the serve point for 4 s
    expect(r.state.ball).toEqual(servePoint(c, s0.serving));
    expect(r.state.serveHoldTicks).toBe(SERVE_HOLD_TICKS);
    expect(SERVE_HOLD_TICKS).toBe(4 * TICK_HZ);
    expect(r.states.every((s) => s.mood === 'mischievous')).toBe(true);
    expect(r.state.clockTicks).toBe(s0.clockTicks);
  });

  it('serve hold: Bloop waits at rest with the clock stopped, then is tossed up automatically after 4 s', () => {
    const start = waitingForServe(0);
    const hold = run(start, SERVE_HOLD_TICKS);
    // frozen, clock stopped, mischievous for the whole hold
    for (const s of hold.states) {
      expect(s.ball.x).toBe(start.ball.x);
      expect(s.ball.y).toBe(start.ball.y);
      expect(s.clockTicks).toBe(start.clockTicks);
      expect(s.mood).toBe('mischievous');
    }
    expect(hold.states[SERVE_HOLD_TICKS - 1]!.ball).toEqual(servePoint(c, 0));
    expect(hold.states[SERVE_HOLD_TICKS - 1]!.serveHoldTicks).toBe(1);
    // at 0 the auto toss gives Bloop a soft upward speed
    expect(hold.state.serveHoldTicks).toBe(0);
    expect(hold.state.ball).toEqual({ ...servePoint(c, 0), vx: 0, vy: -SERVE_TOSS_SPEED });
    expect(hold.events).toEqual([]);
    const up = step(hold.state, []).state;
    expect(up.ball.y).toBeLessThan(hold.state.ball.y);
    expect(up.ball.x).toBe(hold.state.ball.x);
    expect(up.clockTicks).toBe(start.clockTicks - 1);
    expect(up.mood).toBe('happy');
  });

  it('a hit by the serving team serves at once (a normal hit, touch 1)', () => {
    const start = waitingForServe(0);
    const later = run(start, 60).state; // 1 s into the hold
    const pid = rectAt(c, later.ball.x)!.playerId;
    const r = step(later, [{ kind: 'tap', playerId: pid, touchX: later.ball.x + 25, touchY: 140, renderTick: later.tick }]);
    expect(r.events).toEqual([expect.objectContaining({ type: 'hit', playerId: pid, team: 0, touch: 1 })]);
    expect(r.state.serveHoldTicks).toBe(0);
    expect(r.state.touches).toEqual({ team: 0, count: 1 });
    expect(r.state.ball.vy).toBeLessThan(0);
    expect(r.state.clockTicks).toBe(start.clockTicks - 1); // the clock starts with the serve
  });

  it('only the serving team can serve: hits by the other team are ignored during the hold', () => {
    const start = waitingForServe(1); // Bloop over p2 (cyan, inner)
    expect(rectAt(c, start.ball.x)!.playerId).toBe('p2');
    for (const pid of ['p0', 'p1']) {
      const r = step(start, [tap(pid, start.ball, start.tick)]);
      expect(r.events).toEqual([]);
      expect(r.state.serveHoldTicks).toBe(SERVE_HOLD_TICKS - 1);
      expect(r.state.ball).toEqual(start.ball);
      expect(r.state.cooldownUntil).toEqual({});
    }
    // a cyan player whose phone is not under Bloop cannot serve either (the ball must be over your phone)
    expect(step(start, [tap('p3', start.ball, start.tick)]).events).toEqual([]);
    expect(step(start, [tap('p2', start.ball, start.tick)]).events[0]).toMatchObject({ type: 'hit', team: 1 });
  });

  it('serves on every layout: 1 v 1, 2 v 1 and 2 v 2 (the serve point is over a serving-team phone)', () => {
    for (const n of [2, 3, 4]) {
      const court = buildCourt(slots(n));
      for (const team of [0, 1] as const) {
        const s = waitingForServe(team, court);
        const owner = rectAt(court, s.ball.x);
        expect(owner?.team).toBe(team);
        const r = step(s, [tap(owner!.playerId, s.ball, s.tick)]);
        expect(r.events[0]).toMatchObject({ type: 'hit', team });
      }
    }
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
    const v0 = MAX_UP_SPEED;
    const s = rallyState(c, { x: 35, y: 60, vx: 0, vy: -v0 });
    const r = run(s, 30);
    // closed-form projectile with linear drag k: y(t) = y0 + vT t + (v0 - vT)(1 - e^(-kt)) / k, vT = g / k
    const t = 30 * DT;
    const k = AIR_DRAG;
    const vT = GRAVITY / k;
    const expected = 60 + vT * t + ((-v0 - vT) * (1 - Math.exp(-k * t))) / k;
    expect(Math.abs(r.state.ball.y - expected)).toBeLessThan(1); // within 1 mm after 0.5 s
    // and drag really matters less than gravity: the drag-free parabola is within 6 mm
    expect(Math.abs(r.state.ball.y - (60 - v0 * t + 0.5 * GRAVITY * t * t))).toBeLessThan(6);
  });

  it('has no ceiling: the ball can fly above the court and falls back', () => {
    const s = rallyState(c, { x: 35, y: 60, vx: 0, vy: -MAX_UP_SPEED });
    const r = run(s, 300);
    expect(Math.min(...r.states.map((st) => st.ball.y))).toBeLessThan(-50);
    expect(r.events.some((e) => e.type === 'floor')).toBe(true);
  });

  it('bounces off the left and right walls with restitution', () => {
    const v = MAX_SPEED;
    const left = run(rallyState(c, { x: 20, y: 30, vx: -v, vy: -200 }), 4);
    expect(left.events.some((e) => e.type === 'wall')).toBe(true);
    expect(left.state.ball.vx).toBeGreaterThan(0);
    expect(left.state.ball.vx).toBeLessThan(v * RESTITUTION);
    expect(left.state.ball.vx).toBeGreaterThan(v * RESTITUTION * 0.97);
    const right = run(rallyState(c, { x: c.width - 20, y: 30, vx: v, vy: -200 }), 4);
    expect(right.events.some((e) => e.type === 'wall' && e.x === c.width)).toBe(true);
    expect(right.state.ball.vx).toBeLessThan(0);
  });

  it('bounces off the side of the net below its top', () => {
    const s = rallyState(c, { x: c.netX - 40, y: 100, vx: MAX_SPEED, vy: -100 });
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
    const s = rallyState(c, { x: c.netX - 30, y: 20, vx: 400, vy: -200 }, { touches: { team: 0, count: 2 } });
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
    expect(pause.state.serveHoldTicks).toBe(SERVE_HOLD_TICKS);
    expect(pause.state.touches).toEqual({ team: null, count: 0 });
    expect(pause.state.lastHitBy).toBeNull();
    // no countdown between points
    expect(pause.events.some((e) => e.type === 'countdown')).toBe(false);
  });

  it('an untouched serve waits, tosses up, then falls onto the serving side', () => {
    const start = waitingForServe(0);
    const r = runUntil(start, (st) => st.phase !== 'rally');
    expect(r.ticks).toBeGreaterThan(SERVE_HOLD_TICKS);
    expect(r.events.find((e) => e.type === 'point')).toMatchObject({ scorer: 1, reason: 'floor' });
    expect(r.state.serving).toBe(0);
  });

  it('on every layout, Bloop touching the floor on one side scores for the other team', () => {
    for (const n of [2, 3, 4]) {
      const court = buildCourt(slots(n));
      for (const rect of court.rects) {
        const x = rect.x + rect.w / 2;
        const r = runUntil(rallyState(court, { x, y: 100, vy: 200 }), (st) => st.phase !== 'rally');
        const landed = sideOf(court, x);
        expect(landed).toBe(rect.team);
        expect(r.events.find((e) => e.type === 'floor')).toMatchObject({ team: rect.team });
        expect(r.events.find((e) => e.type === 'point')).toMatchObject({ scorer: rect.team === 0 ? 1 : 0, reason: 'floor' });
      }
    }
  });
});

describe('hits', () => {
  it('a flick sets the ball velocity to the swipe velocity x FLICK_GAIN (within limits)', () => {
    const s = rallyState(c, { x: 35, y: 60 });
    const r = hit(s, 'p0', 500, -750); // -> (200, -300): inside every clamp
    const h = r.events.find((e) => e.type === 'hit');
    expect(h).toMatchObject({ type: 'hit', playerId: 'p0', team: 0, touch: 1 });
    expect(h && h.type === 'hit' ? h.power : 0).toBeCloseTo(Math.hypot(500 * FLICK_GAIN, 750 * FLICK_GAIN), 9);
    expect(r.state.touches).toEqual({ team: 0, count: 1 });
    expect(r.state.lastHitBy).toBe('p0');
    // velocity was set before physics: one tick of gravity + drag on top
    expect(r.state.ball.vx).toBeCloseTo(500 * FLICK_GAIN * (1 - AIR_DRAG * DT), 1);
    expect(r.state.ball.vy).toBeCloseTo(oneTickVy(-750 * FLICK_GAIN), 1);
  });

  it('clamps to MAX_SPEED, enforces MIN_UP_SPEED and caps the upward speed at MAX_UP_SPEED', () => {
    const cases: Array<[number, number]> = [
      [3000, -3000],
      [800, 500],
      [5000, 0],
      [0, 0],
      [-200, 4000],
      [0, -5000],
    ];
    for (const [vx, vy] of cases) {
      const v = clampHit(vx * FLICK_GAIN, vy * FLICK_GAIN);
      expect(Math.hypot(v.vx, v.vy)).toBeLessThanOrEqual(MAX_SPEED + 1e-9);
      expect(-v.vy).toBeGreaterThanOrEqual(MIN_UP_SPEED - 1e-9);
      expect(-v.vy).toBeLessThanOrEqual(MAX_UP_SPEED + 1e-9);
      const r = hit(rallyState(c, { x: 35, y: 60 }), 'p0', vx, vy);
      const h = r.events.find((e) => e.type === 'hit');
      if (!h || h.type !== 'hit') throw new Error('no hit');
      expect(h.power).toBeCloseTo(Math.hypot(v.vx, v.vy), 9);
    }
    // a downward flick still lifts Bloop at MIN_UP_SPEED, keeping vx
    const down = step(rallyState(c, { x: 35, y: 60 }), [flick('p0', { x: 35, y: 60, vx: 0, vy: 0 }, 800, 500, 0)]);
    const dh = down.events[0];
    expect(dh?.type === 'hit' ? dh.power : 0).toBeCloseTo(Math.hypot(800 * FLICK_GAIN, MIN_UP_SPEED), 9);
    expect(down.state.ball.vy).toBeCloseTo(oneTickVy(-MIN_UP_SPEED), 1);
    // a mostly horizontal power flick reaches MAX_SPEED exactly
    const big = hit(rallyState(c, { x: 35, y: 60 }), 'p0', 5000, -500);
    const hb = big.events[0];
    expect(hb?.type === 'hit' ? hb.power : 0).toBeCloseTo(MAX_SPEED, 6);
    // a straight-up power flick is capped at MAX_UP_SPEED
    expect(clampHit(0, -5000)).toEqual({ vx: 0, vy: -MAX_UP_SPEED });
    const upHit = hit(rallyState(c, { x: 35, y: 60 }), 'p0', 0, -5000);
    expect(upHit.state.ball.vy).toBeCloseTo(oneTickVy(-MAX_UP_SPEED), 1);
  });

  it('a tap bumps Bloop up and toward the net, whatever its velocity was', () => {
    for (const [pid, x, dir] of [['p0', 35, 1], ['p1', 113, 1], ['p2', 191, -1], ['p3', 269, -1]] as const) {
      const s = rallyState(c, { x, y: 60, vx: -400 * dir, vy: 300 });
      const r = step(s, [tap(pid, s.ball, s.tick)]);
      expect(r.events[0]).toMatchObject({ type: 'hit', touch: 1 });
      const h = r.events[0];
      expect(h?.type === 'hit' ? h.power : 0).toBeCloseTo(Math.hypot(TAP_TOWARD_NET_SPEED, TAP_UP_SPEED), 9);
      expect(r.state.ball.vx).toBeCloseTo(dir * TAP_TOWARD_NET_SPEED * (1 - AIR_DRAG * DT), 1);
      expect(r.state.ball.vy).toBeCloseTo(oneTickVy(-TAP_UP_SPEED), 1);
    }
    // a tap is a soft hit: never a power hit
    expect(Math.hypot(TAP_TOWARD_NET_SPEED, TAP_UP_SPEED)).toBeLessThan(POWER_HIT_SPEED);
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

  it('a touch anywhere on your own phone hits while Bloop is over it', () => {
    const s = rallyState(c, { x: 35, y: 60 });
    const touches: Array<[number, number]> = [
      [5, 140], // bottom-left corner, far from Bloop
      [65, 140],
      [5, 2],
      [35, 60], // on Bloop
      [60, 100],
      [-50, 400], // even a touch position outside the screen: position no longer gates
    ];
    for (const [touchX, touchY] of touches) {
      const t: Intent = { kind: 'tap', playerId: 'p0', touchX, touchY, renderTick: s.tick };
      const f: Intent = { kind: 'flick', playerId: 'p0', touchX, touchY, vx: 400, vy: -900, renderTick: s.tick };
      expect(step(s, [t]).events[0]).toMatchObject({ type: 'hit', playerId: 'p0' });
      expect(step(s, [f]).events[0]).toMatchObject({ type: 'hit', playerId: 'p0' });
    }
  });

  it('a touch on your phone does nothing while Bloop is over another phone', () => {
    const s = rallyState(c, { x: 113, y: 60 }); // over p1
    for (const pid of ['p0', 'p2', 'p3']) {
      const t: Intent = { kind: 'tap', playerId: pid, touchX: 113, touchY: 60, renderTick: s.tick };
      const r = step(s, [t]);
      expect(r.events).toEqual([]);
      expect(r.state.touches).toEqual(s.touches);
      expect(r.state.lastHitBy).toBeNull();
    }
    expect(step(s, [tap('p1', s.ball, s.tick)]).events[0]).toMatchObject({ type: 'hit', playerId: 'p1' });
  });

  it('Bloop can be hit up to one radius above the top of the screen, not higher', () => {
    const at = (y: number) => step(rallyState(c, { x: 35, y }), [tap('p0', { x: 35, y, vx: 0, vy: 0 }, 0)]).events;
    expect(at(0)).toHaveLength(1);
    expect(at(-R + 0.01)).toHaveLength(1);
    expect(at(-R)).toHaveLength(1);
    expect(at(-R - 0.01)).toEqual([]);
    expect(at(-40)).toEqual([]);
  });

  it('ignores non-finite input', () => {
    const s = rallyState(c, { x: 35, y: 60 });
    expect(hit(s, 'p0', Number.NaN, -1000).events).toEqual([]);
    expect(step(s, [{ ...tap('p0', s.ball, 0), renderTick: Number.POSITIVE_INFINITY }]).events).toEqual([]);
  });

  it('enforces the 250 ms per-player cooldown', () => {
    let s = hit(rallyState(c, { x: 35, y: 110 }), 'p0', 0, -1200).state;
    s = run(s, HIT_COOLDOWN_TICKS - 2).state; // 14 ticks after the hit
    const early = hit(s, 'p0', 0, -1200);
    expect(early.events.some((e) => e.type === 'hit')).toBe(false);
    const onTime = hit(early.state, 'p0', 0, -1200); // 15 ticks after the hit
    expect(onTime.events.some((e) => e.type === 'hit')).toBe(true);
  });

  it('lag compensation: checks which phone the ball was over when the client saw it, at most LAG_HISTORY_TICKS back', () => {
    // Bloop drifts right from p0 (0..70) over the gap (70..78) onto p1 (78..148).
    let s = rallyState(c, { x: 40, y: 60, vx: 200, vy: -200 });
    const past: SimState[] = [s];
    for (let i = 0; i < 20; i++) {
      s = step(s, []).state;
      past.push(s);
    }
    expect(s.history).toHaveLength(LAG_HISTORY_TICKS);
    const seen = (ticksAgo: number) => past[past.length - 1 - ticksAgo]!.ball;
    const owner = (ticksAgo: number) => rectAt(c, seen(ticksAgo).x)?.playerId ?? 'gap';
    expect(owner(0)).toBe('p1');
    expect(owner(4)).toBe('p1');
    expect(owner(LAG_HISTORY_TICKS)).toBe('gap');
    expect(owner(13)).toBe('p0');
    const hits = (pid: string, renderTick: number) => step(s, [tap(pid, s.ball, renderTick)]).events.some((e) => e.type === 'hit');
    expect(hits('p1', s.tick)).toBe(true);
    expect(hits('p0', s.tick)).toBe(false);
    expect(hits('p1', s.tick - 4)).toBe(true); // honest render tick, the client saw it over p1
    expect(hits('p1', s.tick - LAG_HISTORY_TICKS)).toBe(false); // the client saw it over the gap
    expect(hits('p0', s.tick - 13)).toBe(false); // beyond the window: clamps to 9 ticks back (gap)
    expect(hits('p1', s.tick + 50)).toBe(true); // future render tick clamps to now

    // p0 hits a ball that has just left its phone, judged where the client saw it
    let t = rallyState(c, { x: 40, y: 60, vx: 200, vy: -200 });
    const tp: SimState[] = [t];
    for (let i = 0; i < 10; i++) {
      t = step(t, []).state;
      tp.push(t);
    }
    const ago = (k: number) => tp[tp.length - 1 - k]!.ball;
    expect(rectAt(c, t.ball.x)).toBeNull(); // in the gap now
    expect(rectAt(c, ago(5).x)?.playerId).toBe('p0');
    expect(step(t, [tap('p0', t.ball, t.tick - 5)]).events[0]).toMatchObject({ type: 'hit', playerId: 'p0' });
    expect(step(t, [tap('p0', t.ball, t.tick)]).events).toEqual([]);
    expect(step(t, [tap('p0', t.ball, t.tick - 30)]).events).toHaveLength(1); // clamps to 9 back: still p0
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
        // keep Bloop low over p0 so the next hit is not above the screen
        s = { ...s, ball: { ...s.ball, x: 35, y: 40 }, history: [] };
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

  it('pointsToWin defaults to 7 and can be overridden; win-by-2 and the cap still apply', () => {
    expect(createMatch(c, { seed: 1 }).pointsToWin).toBe(POINTS_TO_WIN);
    expect(createMatch(c, { seed: 1, pointsToWin: 3 }).pointsToWin).toBe(3);
    expect(isWin(3, 1, false, 3)).toBe(true);
    expect(isWin(3, 2, false, 3)).toBe(false);
    expect(isWin(4, 2, false, 3)).toBe(true);
    expect(isWin(11, 10, false, 3)).toBe(true); // POINT_CAP
    // pointsToWin above POINT_CAP: the cap becomes pointsToWin
    expect(isWin(11, 10, false, 15)).toBe(false);
    expect(isWin(15, 14, false, 15)).toBe(true);
    expect(isWin(15, 13, false, 15)).toBe(true);
  });

  it('a match created with pointsToWin 3 ends at 3-1', () => {
    const base = createMatch(c, { seed: 1, pointsToWin: 3 });
    const s = { ...rallyState(c, { x: 200, y: 115, vy: 300 }, { score: [2, 1] }), pointsToWin: base.pointsToWin };
    const r = runUntil(s, (st) => st.phase !== 'rally');
    expect(r.state).toMatchObject({ phase: 'matchEnd', winner: 0, score: [3, 1] });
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
  it('runs only during the rally, not while waiting for the serve', () => {
    const s0 = createMatch(c, { seed: 1 });
    const cd = run(s0, COUNTDOWN_TICKS);
    expect(cd.state.clockTicks).toBe(s0.clockTicks);
    const held = run(cd.state, SERVE_HOLD_TICKS);
    expect(held.state.clockTicks).toBe(s0.clockTicks);
    const r = run(held.state, 10);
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
    const waiting = waitingForServe(1);
    expect(waiting.mood).toBe('mischievous');
    expect(step(waiting, []).state.mood).toBe('mischievous');
    expect(step(rallyState(c, { x: 35, y: 30 }), []).state.mood).toBe('happy');
  });

  it('angry for 0.5 s after a power hit, not after a soft hit', () => {
    const r = hit(rallyState(c, { x: 35, y: 100 }), 'p0', 1200, -900); // clamps to MAX_SPEED
    const h = r.events[0];
    expect(h?.type === 'hit' ? h.power : 0).toBeGreaterThanOrEqual(POWER_HIT_SPEED);
    expect(r.state.mood).toBe('angry');
    const later = run(r.state, 30);
    expect(later.states[29]!.mood).toBe('angry');
    expect(later.states[30]!.mood).toBe('happy');
    const soft = hit(rallyState(c, { x: 35, y: 100 }), 'p0', 0, -750);
    const sh = soft.events[0];
    expect(sh?.type === 'hit' ? sh.power : Infinity).toBeLessThan(POWER_HIT_SPEED);
    expect(soft.state.mood).toBe('happy');
  });

  it('shocked when falling fast near the floor', () => {
    const nearY = c.floorY - R - SHOCK_HEIGHT_MM + 10; // 20 mm above the floor
    const fast = SHOCK_SPEED + 100;
    expect(step(rallyState(c, { x: 35, y: nearY, vy: fast }), []).state.mood).toBe('shocked');
    expect(step(rallyState(c, { x: 35, y: 20, vy: fast }), []).state.mood).toBe('happy'); // too high
    expect(step(rallyState(c, { x: 35, y: nearY, vy: SHOCK_SPEED - 100 }), []).state.mood).toBe('happy'); // too slow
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
