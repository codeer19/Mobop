/** One test (or more) per rule in .kiro/steering/gameplay-rules.md (v2). */
import { describe, expect, it } from 'vitest';
import {
  AIR_BOOST_FACTOR,
  AIR_BOOSTS,
  APEX_MAX_ABOVE_TOP_MM,
  BALL_RADIUS_MM,
  COUNTDOWN_TICKS,
  DT,
  HIT_CARRY,
  HIT_MIN_SPEED,
  IMPULSE_MAX,
  IMPULSE_MIN,
  JUMP_MIN_ANGLE,
  MATCH_SECONDS,
  MAX_SPEED,
  MAX_UP_SPEED,
  PLAYER_JUMP_MAX_SPEED,
  PLAYER_JUMP_MIN_SPEED,
  PLAYER_MAX_SPEED,
  PLAYER_MAX_VX,
  PLAYER_RADIUS_MM,
  POINT_PAUSE_TICKS,
  POINTS_TO_WIN,
  SERVE_HEIGHT_FRACTION,
  SERVE_HOLD_TICKS,
  SWING_TICKS,
  SWIPE_COOLDOWN_TICKS,
  SWIPE_MAX_SPEED,
  SWIPE_MIN_SPEED,
  TICK_HZ,
} from '../src/constants.js';
import { buildCourt } from '../src/court.js';
import { hitSpeed, impulseSpeed, swipePower } from '../src/hit.js';
import { createMatch, servePoint, setPaused, sideOf, step } from '../src/match.js';
import { capBallVelocity, maxUpSpeedAt, slimeXRange } from '../src/physics.js';
import type { SimEvent, SimState, Team } from '../src/types.js';
import { count, court4, player, rallyState, run, runUntil, slots, swipe, tap, withPlayer } from './helpers.js';

const c = court4();
const RR = PLAYER_RADIUS_MM + BALL_RADIUS_MM;
const GROUND_Y = c.floorY - PLAYER_RADIUS_MM;

/** Ball parked far above everything (no slime can reach it in a few ticks), no serve hold. */
function quiet(over: Partial<SimState> = {}): SimState {
  return rallyState(c, { x: 35, y: -400 }, over);
}

/** Velocity right after the swipe (the 'dash' event is pushed before the tick's physics). */
function dashOf(ev: readonly SimEvent[]): { vx: number; vy: number } {
  const d = ev.find((e) => e.type === 'dash');
  if (!d || d.type !== 'dash') throw new Error('no dash event');
  return d;
}

/** Like quiet(), but the ball hangs up there (serve hold) so long runs are not interrupted by a point. */
function still(): SimState {
  return rallyState(c, { x: 35, y: -400 }, { serveHoldTicks: 1e9 });
}

describe('board: one slime per phone', () => {
  it.each([
    [2, [0, 1]],
    [3, [0, 1, 1]],
    [4, [0, 0, 1, 1]],
  ] as const)('%i players -> teams %j, slimes start centred on their own phone, on the floor, facing the net', (n, teams) => {
    const court = buildCourt(slots(n));
    const s = createMatch(court, { seed: 3 });
    expect(s.players.map((p) => p.team)).toEqual(teams);
    s.players.forEach((p, i) => {
      const r = court.rects[i]!;
      expect(p.id).toBe(r.playerId);
      expect(p.x).toBe(r.x + r.w / 2);
      expect(p.y).toBe(court.floorY - PLAYER_RADIUS_MM);
      expect(p.onGround).toBe(true);
      expect(p.facing).toBe(p.team === 0 ? 1 : -1);
      expect(p.swingUntil).toBe(0);
    });
  });

  it('a slime stays on its TEAM side (net plane and outer edges are walls), inside the screen and above the floor', () => {
    const dirs: [number, number][] = [
      [3000, 0],
      [-3000, 0],
      [3000, -3000],
      [-3000, -3000],
      [0, -3000],
      [0, 3000],
    ];
    let s = still();
    for (let t = 0; t < 600; t++) {
      const d = dirs[Math.floor(t / 9) % dirs.length]!;
      const r = step(s, s.players.map((p) => swipe(p.id, d[0], d[1])));
      s = r.state;
      s.players.forEach((p) => {
        const { lo, hi } = slimeXRange(c, p.team);
        expect(p.x).toBeGreaterThanOrEqual(lo - 1e-9);
        expect(p.x).toBeLessThanOrEqual(hi + 1e-9);
        expect(p.y).toBeGreaterThanOrEqual(PLAYER_RADIUS_MM - 1e-9);
        expect(p.y).toBeLessThanOrEqual(GROUND_Y + 1e-9);
        expect(sideOf(c, p.x)).toBe(p.team);
        expect(Math.abs(p.x - c.netX)).toBeGreaterThanOrEqual(c.netHalfWidth + PLAYER_RADIUS_MM - 1e-9);
      });
    }
  });

  it('slimeXRange is the whole team side: [R, net - half - R] for coral, [net + half + R, width - R] for cyan', () => {
    expect(slimeXRange(c, 0)).toEqual({ lo: PLAYER_RADIUS_MM, hi: c.netX - c.netHalfWidth - PLAYER_RADIUS_MM });
    expect(slimeXRange(c, 1)).toEqual({ lo: c.netX + c.netHalfWidth + PLAYER_RADIUS_MM, hi: c.width - PLAYER_RADIUS_MM });
  });

  it('T7: in 2v2 the coral slime of phone 1 can glide through the open gap onto phone 2', () => {
    let s = still();
    const r1 = c.rects[1]!;
    let maxX = 0;
    let inGap = false;
    for (let t = 0; t < 120; t++) {
      s = step(s, t % 8 === 0 ? [swipe('p0', 1000, 0)] : []).state;
      const x = player(s, 'p0').x;
      maxX = Math.max(maxX, x);
      if (x > c.rects[0]!.x + c.rects[0]!.w && x < r1.x) inGap = true;
    }
    expect(inGap).toBe(true);
    expect(maxX).toBeGreaterThan(r1.x + PLAYER_RADIUS_MM);
    expect(player(s, 'p0').y).toBe(GROUND_Y);
  });

  it('the net plane is a wall for slimes over the full height, also high above the net top', () => {
    // p1 in the air well above the net top, moving fast toward the net
    let s = withPlayer(still(), 'p1', { x: 130, y: c.netTopY - 40, vx: 400, vy: 0, onGround: false });
    for (let t = 0; t < 60; t++) {
      s = step(s, []).state;
      const p = player(s, 'p1');
      expect(p.x).toBeLessThanOrEqual(c.netX - c.netHalfWidth - PLAYER_RADIUS_MM + 1e-9);
    }
    // the into-wall velocity is zeroed; the fall goes on (smooth boundary, no stick)
    expect(player(s, 'p1').vx).toBe(0);
    expect(player(s, 'p1').onGround).toBe(true);
  });

  it('T11: the ball flies over the net while slimes cannot cross it', () => {
    let s = rallyState(c, { x: c.netX - 30, y: 20, vx: 300, vy: 0 }, { serveHoldTicks: 0 });
    s = withPlayer(s, 'p1', { x: 130, vx: 400 });
    let crossed = false;
    for (let t = 0; t < 40; t++) {
      const r = step(s, t === 0 ? [swipe('p1', 900, -600)] : []);
      s = r.state;
      if (r.events.some((e) => e.type === 'cross' && e.toTeam === 1)) crossed = true;
      expect(sideOf(c, player(s, 'p1').x)).toBe(0);
    }
    expect(crossed).toBe(true);
    expect(s.ball.x).toBeGreaterThan(c.netX);
  });

  it('T8: every slime has the same hitbox radius PLAYER_RADIUS_MM', () => {
    for (const p of createMatch(c, { seed: 1 }).players) {
      const far = rallyState(c, { x: p.x, y: p.y - (RR + 0.3), vx: 0, vy: 0 }, { serveHoldTicks: 1e9 });
      // with the ball held, contact still releases the hold: a far ball is never touched
      expect(step(far, []).state.serveHoldTicks).toBe(1e9 - 1);
      const touching = rallyState(c, { x: p.x, y: p.y - (RR - 0.3), vx: 0, vy: 0 }, { serveHoldTicks: 1e9 });
      expect(step(touching, []).state.serveHoldTicks).toBe(0);
    }
  });
});

describe('control: swipe impulses', () => {
  it('swipe power is normalised between the minimum and maximum swipe speed', () => {
    expect(swipePower(0)).toBe(0);
    expect(swipePower(SWIPE_MIN_SPEED)).toBe(0);
    expect(swipePower((SWIPE_MIN_SPEED + SWIPE_MAX_SPEED) / 2)).toBeCloseTo(0.5, 9);
    expect(swipePower(SWIPE_MAX_SPEED)).toBe(1);
    expect(swipePower(1e9)).toBe(1);
    expect(impulseSpeed(0)).toBe(IMPULSE_MIN);
    expect(impulseSpeed(1)).toBe(IMPULSE_MAX);
    expect(impulseSpeed(7)).toBe(IMPULSE_MAX);
  });

  it('T1: a short horizontal ground swipe moves the slime horizontally with zero vertical motion', () => {
    let s = still();
    const r = step(s, [swipe('p1', 300, 0)]);
    expect(r.events).toContainEqual({ type: 'dash', playerId: 'p1', vx: expect.any(Number), vy: 0 });
    s = r.state;
    let prevX = 113;
    for (let t = 0; t < 90; t++) {
      const p = player(s, 'p1');
      expect(p.y).toBe(GROUND_Y);
      expect(p.vy).toBe(0);
      expect(p.onGround).toBe(true);
      expect(p.x).toBeGreaterThanOrEqual(prevX);
      prevX = p.x;
      s = step(s, []).state;
    }
    expect(prevX).toBeGreaterThan(113 + 3);
    expect(player(s, 'p1').facing).toBe(1);
  });

  it('a ground push glides, then settles smoothly (no instant stop, no teleport)', () => {
    const r0 = step(still(), [swipe('p1', -SWIPE_MAX_SPEED, 0)]);
    let s = r0.state;
    const v0 = dashOf(r0.events).vx;
    expect(v0).toBeCloseTo(-Math.min(IMPULSE_MAX, PLAYER_MAX_VX), 6);
    const s6 = run(s, 6).state; // 0.1 s later it is still clearly moving
    expect(player(s6, 'p1').vx).toBeLessThan(-0.5 * PLAYER_MAX_VX);
    let maxStep = 0;
    let prev = player(s, 'p1').x;
    for (let t = 0; t < 60; t++) {
      s = step(s, []).state;
      maxStep = Math.max(maxStep, Math.abs(player(s, 'p1').x - prev));
      prev = player(s, 'p1').x;
    }
    expect(player(s, 'p1').vx).toBe(0);
    expect(maxStep).toBeLessThanOrEqual((PLAYER_MAX_VX / 60) * 1.0001);
    // weak pushes glide less than strong ones
    const glide = (v: number) => {
      // p0 (outer coral phone) has ~100 mm of team side in front of it
      const q = run(step(still(), [swipe('p0', v, 0)]).state, 90).state;
      return player(q, 'p0').x - 35;
    };
    expect(glide(100)).toBeLessThan(glide(160));
    expect(glide(160)).toBeLessThan(glide(220));
  });

  it('on the ground: downward parts are ignored and near-horizontal swipes (under ~10 deg) slide, not jump', () => {
    const below = step(still(), [swipe('p1', 600, 600)]).state;
    expect(player(below, 'p1').onGround).toBe(true);
    expect(player(below, 'p1').vy).toBe(0);
    expect(player(below, 'p1').vx).toBeGreaterThan(0);
    const down = step(still(), [swipe('p1', 0, 900)]);
    expect(player(down.state, 'p1').x).toBe(113);
    expect(player(down.state, 'p1').vy).toBe(0);
    expect(count(down.events, 'dash')).toBe(1); // still a swing
    const a = (deg: number) => {
      const r = (deg * Math.PI) / 180;
      return player(step(still(), [swipe('p1', Math.cos(r) * 800, -Math.sin(r) * 800)]).state, 'p1');
    };
    expect(a(8).onGround).toBe(true);
    expect(a(8).vy).toBe(0);
    expect(a(12).onGround).toBe(false);
    expect(a(12).vy).toBeLessThan(0);
    expect(JUMP_MIN_ANGLE).toBeCloseTo((10 * Math.PI) / 180, 9);
  });

  it('T2: a strong upward swipe launches; airtime 0.8-1.0 s and the apex stays on the screen (y >= R)', () => {
    const r0 = step(still(), [swipe('p1', 0, -SWIPE_MAX_SPEED)]);
    let s = r0.state;
    expect(dashOf(r0.events).vy).toBeCloseTo(-PLAYER_JUMP_MAX_SPEED, 6);
    let ticks = 1;
    let minY = Infinity;
    while (!player(s, 'p1').onGround && ticks < 200) {
      s = step(s, []).state;
      minY = Math.min(minY, player(s, 'p1').y);
      ticks++;
    }
    expect(ticks * DT).toBeGreaterThanOrEqual(0.8);
    expect(ticks * DT).toBeLessThanOrEqual(1.0);
    expect(minY).toBeGreaterThan(PLAYER_RADIUS_MM);
    expect(player(s, 'p1').x).toBe(113);
  });

  it('a weak upward swipe gives a small hop: the launch is proportional, with no fixed minimum hop', () => {
    expect(PLAYER_JUMP_MIN_SPEED).toBeLessThanOrEqual(100);
    const r0 = step(still(), [swipe('p1', 0, -100)]);
    const s = r0.state;
    expect(dashOf(r0.events).vy).toBeCloseTo(-impulseSpeed(swipePower(100)), 6);
    const r = runUntil(s, (q) => player(q, 'p1').onGround, 200);
    expect(r.ticks * DT).toBeLessThan(0.45);
    expect(player(s, 'p1').vx).toBe(0);
  });

  it('a stronger upward swipe always jumps higher (until the cap)', () => {
    const apex = (v: number) => {
      let s = step(still(), [swipe('p1', 0, -v)]).state;
      let minY = Infinity;
      for (let t = 0; t < 90; t++) {
        minY = Math.min(minY, player(s, 'p1').y);
        s = step(s, []).state;
      }
      return GROUND_Y - minY;
    };
    const hs = [90, 130, 200, 300, 400].map(apex);
    for (let i = 1; i < hs.length; i++) expect(hs[i]!).toBeGreaterThan(hs[i - 1]!);
  });

  it('a ground launch follows the swipe direction (shallow ones too); the vertical cap keeps the direction', () => {
    for (const deg of [12, 15, 30, 45, 60, 75, 90, 105, 150, 168]) {
      for (const v of [100, 250, SWIPE_MAX_SPEED, 1e5]) {
        const a = (deg * Math.PI) / 180;
        const p = dashOf(step(still(), [swipe('p1', Math.cos(a) * v, -Math.sin(a) * v)]).events);
        const got = (Math.atan2(-p.vy, p.vx) * 180) / Math.PI;
        expect(Math.abs(got - deg)).toBeLessThan(5);
        expect(-p.vy).toBeLessThanOrEqual(PLAYER_JUMP_MAX_SPEED + 1e-9);
      }
    }
  });

  it('T3: a diagonal swipe gives a matching diagonal launch', () => {
    for (const deg of [35, 45, 60, 120, 135]) {
      const a = (deg * Math.PI) / 180;
      const s = step(still(), [swipe('p1', Math.cos(a) * SWIPE_MAX_SPEED, -Math.sin(a) * SWIPE_MAX_SPEED)]).state;
      const p = player(s, 'p1');
      const got = (Math.atan2(-p.vy, p.vx) * 180) / Math.PI;
      expect(Math.abs(got - deg)).toBeLessThan(4);
      expect(p.onGround).toBe(false);
    }
  });

  it('T4: the jump follows a gravity arc back to the ground and lands without bounce or jitter', () => {
    let s = step(still(), [swipe('p1', 400, -800)]).state;
    const ys: number[] = [];
    const landed = runUntil(s, (q, ev) => ev.some((e) => e.type === 'land' && e.playerId === 'p1'), 200);
    expect(landed.ticks).toBeGreaterThan(20);
    s = landed.state;
    expect(player(s, 'p1').y).toBe(GROUND_Y);
    expect(player(s, 'p1').vy).toBe(0);
    for (let t = 0; t < 30; t++) {
      s = step(s, []).state;
      ys.push(player(s, 'p1').y);
      expect(player(s, 'p1').onGround).toBe(true);
    }
    expect(new Set(ys).size).toBe(1);
    // the arc: rises, then falls (vy increases monotonically by gravity)
    let q = step(still(), [swipe('p1', 400, -800)]).state;
    let prevVy = player(q, 'p1').vy;
    for (let t = 0; t < 20; t++) {
      q = step(q, []).state;
      expect(player(q, 'p1').vy).toBeGreaterThan(prevVy);
      prevVy = player(q, 'p1').vy;
    }
  });

  it('T5: a downward swipe in the air dives: the slime lands sooner than without it', () => {
    const up = step(still(), [swipe('p1', 0, -SWIPE_MAX_SPEED)]).state;
    const apexish = run(up, 20).state;
    const free = runUntil(apexish, (q) => player(q, 'p1').onGround, 200).ticks;
    const dive = step(apexish, [swipe('p1', 0, SWIPE_MAX_SPEED)]);
    const dived = runUntil(dive.state, (q) => player(q, 'p1').onGround, 200).ticks + 1;
    expect(dived).toBeLessThan(free - 5);
  });

  it('in the air sideways swipes steer, and the speed is capped', () => {
    const air = run(step(still(), [swipe('p1', 0, -SWIPE_MAX_SPEED)]).state, 10).state;
    const r = step(air, [swipe('p1', SWIPE_MAX_SPEED, 0)]);
    const p = player(r.state, 'p1');
    expect(p.vx).toBeGreaterThan(0.5 * IMPULSE_MAX);
    expect(p.vx).toBeLessThanOrEqual(PLAYER_MAX_VX);
    expect(Math.hypot(p.vx, p.vy)).toBeLessThanOrEqual(PLAYER_MAX_SPEED + 1e-9);
  });

  it('one upward air boost per airtime (weaker than a ground jump), refilled on landing', () => {
    let s = step(still(), [swipe('p1', 0, -400)]).state;
    s = run(s, 15).state;
    const vyBefore = player(s, 'p1').vy;
    const rb = step(s, [swipe('p1', 0, -SWIPE_MAX_SPEED)]);
    s = rb.state;
    const boosted = player(s, 'p1');
    expect(boosted.vy).toBeLessThan(vyBefore);
    expect(dashOf(rb.events).vy).toBeCloseTo(-AIR_BOOST_FACTOR * PLAYER_JUMP_MAX_SPEED, 6);
    expect(-boosted.vy).toBeLessThan(PLAYER_JUMP_MAX_SPEED);
    expect(boosted.airBoostsLeft).toBe(0);
    s = run(s, 15).state;
    const vy2 = player(s, 'p1').vy;
    s = step(s, [swipe('p1', 0, -SWIPE_MAX_SPEED)]).state;
    expect(player(s, 'p1').vy).toBeGreaterThan(vy2); // second boost refused: only gravity acted
    s = runUntil(s, (q) => player(q, 'p1').onGround, 300).state;
    expect(player(s, 'p1').airBoostsLeft).toBe(AIR_BOOSTS);
  });

  it('impulses add to momentum: two equal swipes are faster than one, up to the cap', () => {
    const one = step(still(), [swipe('p1', 100, 0)]).state;
    const v1 = player(one, 'p1').vx;
    const two = step(run(one, SWIPE_COOLDOWN_TICKS - 1).state, [swipe('p1', 100, 0)]).state;
    expect(player(two, 'p1').vx).toBeGreaterThan(v1 * 1.5);
    let s = still();
    for (let i = 0; i < 6; i++) s = step(run(s, SWIPE_COOLDOWN_TICKS - 1).state, [swipe('p1', SWIPE_MAX_SPEED, 0)]).state;
    expect(player(s, 'p1').vx).toBeLessThanOrEqual(PLAYER_MAX_VX);
    // an opposite swipe brakes instead of replacing the velocity
    const brake = step(run(one, SWIPE_COOLDOWN_TICKS - 1).state, [swipe('p1', -100, 0)]).state;
    expect(Math.abs(player(brake, 'p1').vx)).toBeLessThan(v1);
  });

  it('T9: rapid swipes 80 ms apart all apply (no lock); the cooldown is ~70 ms', () => {
    expect(SWIPE_COOLDOWN_TICKS).toBe(Math.round(0.07 * TICK_HZ));
    const at = new Set([0, 1, 2, 3, 4, 5].map((k) => Math.round(k * 0.08 * TICK_HZ)));
    let s = still();
    let dashes = 0;
    for (let t = 0; t <= 30; t++) {
      const r = step(s, at.has(t) ? [swipe('p1', t % 2 ? 400 : -400, -300)] : []);
      dashes += r.events.filter((e) => e.type === 'dash' && e.playerId === 'p1').length;
      s = r.state;
    }
    expect(dashes).toBe(at.size);
    // within the cooldown a second swipe is ignored; other players are not affected
    const r1 = step(still(), [swipe('p1', 500, 0)]);
    const r2 = step(r1.state, [swipe('p1', -500, 0), swipe('p2', 500, 0)]);
    expect(r2.events.filter((e) => e.type === 'dash').map((e) => (e.type === 'dash' ? e.playerId : ''))).toEqual(['p2']);
  });

  it('taps and touches do nothing', () => {
    const s = still();
    const r = step(s, [tap('p1'), tap('p0')]);
    expect(r.events).toEqual([]);
    expect(r.state.players).toEqual(run(s, 1).state.players);
    expect(r.state.cooldownUntil).toEqual({});
  });

  it('ignores zero, non-finite and unknown-player swipes', () => {
    const s = still();
    for (const i of [swipe('p1', 0, 0), swipe('p1', NaN, 1), swipe('p1', Infinity, 0), swipe('nobody', 500, 0)]) {
      const r = step(s, [i]);
      expect(count(r.events, 'dash')).toBe(0);
      expect(r.state.players).toEqual(step(s, []).state.players);
    }
  });

  it('intents do nothing during the countdown', () => {
    const s = createMatch(c, { seed: 1 });
    const r = step(s, [swipe('p1', 900, -900), tap('p0')]);
    expect(r.events.filter((e) => e.type === 'dash')).toEqual([]);
    expect(r.state.players).toEqual(s.players);
  });

  it('a swipe opens a 0.35 s swing in the swipe direction with its power', () => {
    const s = still();
    const p = player(step(s, [swipe('p1', -600, 0)]).state, 'p1');
    expect(p.facing).toBe(-1);
    expect(p.swingUntil).toBe(s.tick + SWING_TICKS);
    expect(p.swingDirX).toBeCloseTo(-1, 12);
    expect(p.swingPower).toBeCloseTo(swipePower(600), 12);
    expect(SWING_TICKS * DT).toBeCloseTo(0.35, 9);
  });
});

/** Slime p1 floating at (113, 80); ball touching it at distance RR - 0.5 in direction (dx, dy). */
function contactSetup(dx: number, dy: number, ballV = { vx: 0, vy: 0 }): SimState {
  const l = Math.hypot(dx, dy);
  const s = rallyState(c, { x: 113 + (dx / l) * (RR - 0.5), y: 80 + (dy / l) * (RR - 0.5), ...ballV });
  return withPlayer(s, 'p1', { x: 113, y: 80, onGround: false });
}

describe('swing hits', () => {
  it('a swing hits the ball in the swipe direction', () => {
    for (const [vx, vy] of [
      [-900, 0],
      [-700, -700],
      [0, -900],
      [400, -900],
      [-300, -1200],
    ] as const) {
      const s = contactSetup(vx, vy);
      const r = step(s, [swipe('p1', vx, vy)]);
      const hits = r.events.filter((e) => e.type === 'hit');
      expect(hits).toHaveLength(1);
      const b = r.state.ball;
      const want = Math.atan2(vy, vx);
      const got = Math.atan2(b.vy, b.vx);
      expect(Math.abs(got - want)).toBeLessThan((3 * Math.PI) / 180);
      expect(r.state.lastHitBy).toBe('p1');
    }
  });

  it('T10: an airborne slime (after a jump) hits the ball', () => {
    // p1 jumps from the floor; ~0.3 s later it is high in the air and swipes at a ball beside its head
    let s = step(still(), [swipe('p1', 0, -SWIPE_MAX_SPEED)]).state;
    s = run(s, 18).state;
    const p = player(s, 'p1');
    expect(p.onGround).toBe(false);
    expect(GROUND_Y - p.y).toBeGreaterThan(50);
    s = { ...s, serveHoldTicks: 0, ball: { x: p.x + RR - 1, y: p.y - 2, vx: 0, vy: 0 } };
    const r = step(s, [swipe('p1', 800, -300)]);
    const hit = r.events.find((e) => e.type === 'hit');
    expect(hit).toMatchObject({ type: 'hit', playerId: 'p1' });
    expect(r.state.ball.vx).toBeGreaterThan(200);
  });

  it('the slime velocity is carried into the hit: a moving slime hits harder than a still one (capped)', () => {
    const still0 = -step(contactSetup(-1, 0), [swipe('p1', -150, 0)]).state.ball.vx;
    const moving = -step(withPlayer(contactSetup(-1, 0), 'p1', { vx: -300 }), [swipe('p1', -150, 0)]).state.ball.vx;
    expect(moving).toBeGreaterThan(still0 + 0.5 * HIT_CARRY * 300);
    const fast = step(withPlayer(contactSetup(-1, 0), 'p1', { vx: -PLAYER_MAX_VX }), [swipe('p1', -1e6, 0)]).state.ball;
    expect(Math.hypot(fast.vx, fast.vy)).toBeLessThanOrEqual(MAX_SPEED + 8);
  });

  it('hit speed rises from a gentle minimum to a capped maximum with swipe power', () => {
    const speeds = [50, 120, 180, 240, 300, 600, 5000, 1e6].map((v) => {
      const r = step(contactSetup(-1, 0), [swipe('p1', -v, 0)]);
      const hit = r.events.find((e) => e.type === 'hit');
      expect(hit && hit.type === 'hit' ? hit.power : -1).toBeCloseTo(swipePower(v), 12);
      return Math.hypot(r.state.ball.vx, r.state.ball.vy);
    });
    // power 0: HIT_MIN_SPEED plus the carried slime velocity (air steer of the weakest impulse)
    expect(speeds[0]).toBeGreaterThanOrEqual(HIT_MIN_SPEED);
    expect(speeds[0]).toBeLessThan(HIT_MIN_SPEED + HIT_CARRY * IMPULSE_MIN + 5);
    for (let i = 1; i < 5; i++) expect(speeds[i]!).toBeGreaterThan(speeds[i - 1]!);
    for (let i = 5; i < 8; i++) expect(speeds[i]!).toBeGreaterThanOrEqual(speeds[i - 1]! - 1e-6);
    expect(speeds[5]).toBeCloseTo(speeds[6]!, 6);
    expect(speeds[7]).toBeCloseTo(speeds[6]!, 6);
    for (const v of speeds) expect(v).toBeLessThanOrEqual(MAX_SPEED + 8);
    expect(hitSpeed(1)).toBe(MAX_SPEED);
  });

  it('the upward part of a hit is capped by scaling the whole vector (direction kept)', () => {
    const v = capBallVelocity(0, -MAX_SPEED);
    expect(v).toEqual({ vx: 0, vy: -MAX_UP_SPEED });
    const d = capBallVelocity(-400, -400);
    expect(d.vx).toBeCloseTo(d.vy, 12);
    expect(-d.vy).toBeLessThanOrEqual(MAX_UP_SPEED + 1e-9);
  });

  it('a hit high up the screen (slime jumped to the top) never sends the ball more than ~50 mm above the top edge', () => {
    let s = withPlayer(rallyState(c, { x: 113, y: PLAYER_RADIUS_MM - RR + 0.5 }), 'p1', { x: 113, y: PLAYER_RADIUS_MM, onGround: false });
    s = step(s, [swipe('p1', 0, -5000)]).state;
    let minY = s.ball.y;
    for (let i = 0; i < 120; i++) {
      s = step(s, []).state;
      minY = Math.min(minY, s.ball.y);
    }
    expect(minY).toBeGreaterThanOrEqual(-APEX_MAX_ABOVE_TOP_MM);
    expect(maxUpSpeedAt(-APEX_MAX_ABOVE_TOP_MM)).toBe(0);
    expect(maxUpSpeedAt(c.floorY)).toBe(MAX_UP_SPEED);
  });

  it('one swing hits at most once, even while the slime overlaps the ball for many ticks', () => {
    // slime on the floor, ball sitting on its head. The harness keeps putting the ball back onto the
    // slime's head for the whole swing window, so the bodies overlap on every tick.
    const onHead = (q: SimState) => ({ x: player(q, 'p1').x, y: player(q, 'p1').y - RR + 0.5, vx: 0, vy: 30 });
    let s = rallyState(c, { x: 113, y: GROUND_Y - RR + 0.5, vx: 0, vy: 0 });
    let r = step(s, [swipe('p1', 0, -400)]);
    const events: SimEvent[] = [...r.events];
    s = r.state;
    for (let i = 0; i < SWING_TICKS + 5; i++) {
      r = step({ ...s, ball: onHead(s) }, []);
      events.push(...r.events);
      s = r.state;
    }
    expect(count(events, 'hit')).toBe(1);
    expect(player(s, 'p1').swingUntil).toBe(0);
  });

  it('a swing expires after 0.35 s: a later touch is a passive bump', () => {
    let s = withPlayer(rallyState(c, { x: 35, y: -400 }), 'p1', { x: 113, y: 80, onGround: false });
    s = step(s, [swipe('p1', 0, 200)]).state; // gentle swipe down opens a swing, no ball nearby
    s = run(s, SWING_TICKS).state;
    const p = player(s, 'p1');
    s = { ...s, ball: { x: p.x, y: p.y - RR + 0.5, vx: 0, vy: 50 } };
    const r = step(s, []);
    expect(count(r.events, 'hit')).toBe(0);
  });

  it('touch counts hits by the same team in a row; it resets when the ball crosses the net', () => {
    let s = contactSetup(-1, -1);
    let r = step(s, [swipe('p1', -300, -300)]);
    expect(r.events.find((e) => e.type === 'hit')).toMatchObject({ playerId: 'p1', team: 0, touch: 1 });
    expect(r.state.touches).toEqual({ team: 0, count: 1 });
    // teammate p0 hits it next (ball moved next to p0 by the test harness)
    s = withPlayer(r.state, 'p0', { x: 50, y: 80, onGround: false });
    s = { ...s, ball: { x: 36, y: 75, vx: 0, vy: 0 } };
    r = step(s, [swipe('p0', -300, -900)]);
    expect(r.events.find((e) => e.type === 'hit')).toMatchObject({ playerId: 'p0', touch: 2 });
    // crossing the net resets possession
    const over = rallyState(c, { x: c.netX - 15, y: 20, vx: 300, vy: 0 }, { touches: { team: 0, count: 2 } });
    const crossed = runUntil(over, (_q, ev) => ev.some((e) => e.type === 'cross'), 30);
    expect(crossed.ticks).toBeGreaterThan(0);
    expect(crossed.state.touches).toEqual({ team: null, count: 0 });
  });

  it('hits give the ball spin in the hit direction; ballAngle integrates it and it decays', () => {
    const r = step(contactSetup(1, -1), [swipe('p1', 1000, -1000)]);
    expect(r.state.ballSpin).toBeGreaterThan(0);
    expect(r.state.ballAngle).toBeGreaterThan(0);
    const later = run(r.state, 30).state;
    expect(Math.abs(later.ballSpin)).toBeLessThan(r.state.ballSpin);
    const left = step(contactSetup(-1, -1), [swipe('p1', -1000, -1000)]);
    expect(left.state.ballSpin).toBeLessThan(0);
  });
});

describe('no tunnelling through a dashing slime', () => {
  it('a fast ball meeting a full-speed dash head-on never passes through the slime', () => {
    for (let deg = 0; deg < 360; deg += 15) {
      for (const swing of [true, false]) {
        const a = (deg * Math.PI) / 180;
        const ux = Math.cos(a);
        const uy = Math.sin(a);
        // slime at (98, 70) on p1; the ball starts 35 mm away, clear of the net and the walls
        let s = rallyState(c, { x: 98 + ux * (RR + 14), y: 70 + uy * (RR + 14), vx: -ux * MAX_SPEED, vy: -uy * MAX_SPEED });
        s = withPlayer(s, 'p1', { x: 98, y: 70, onGround: false });
        s = swing
          ? step(s, [swipe('p1', ux * 5000, uy * 5000)]).state
          : step(withPlayer(s, 'p1', { vx: ux * PLAYER_MAX_SPEED, vy: uy * PLAYER_MAX_SPEED }), []).state;
        for (let t = 0; t < 12 && s.phase === 'rally'; t++) {
          const p = player(s, 'p1');
          const rx = s.ball.x - p.x;
          const ry = s.ball.y - p.y;
          expect(Math.hypot(rx, ry)).toBeGreaterThanOrEqual(RR - 2 - 1e-6);
          // around the impact (first ticks) the ball stays on the side it came from, never behind the slime
          if (t < 3) expect(rx * ux + ry * uy).toBeGreaterThan(0);
          s = step(s, []).state;
        }
      }
    }
  });
});

describe('passive bump', () => {
  it('a ball touching a slime without a swing bounces off its round body', () => {
    const s = rallyState(c, { x: 113, y: GROUND_Y - RR - 1, vx: 0, vy: 200 });
    const r = run(s, 3);
    expect(count(r.events, 'hit')).toBe(0);
    expect(count(r.events, 'bump')).toBe(1);
    expect(r.state.ball.vy).toBeLessThan(-100); // bounced up (restitution 0.8)
    expect(r.state.ball.vy).toBeGreaterThan(-200);
    expect(r.state.lastHitBy).toBeNull();
    expect(r.state.touches).toEqual({ team: null, count: 0 });
  });

  it('a jumping slime carries its velocity into the bump', () => {
    let s = rallyState(c, { x: 113, y: 60, vx: 0, vy: 0 });
    s = withPlayer(s, 'p1', { y: 60 + RR + 1, vy: -400, onGround: false });
    const r = step(s, []);
    expect(count(r.events, 'bump')).toBe(1);
    expect(r.state.ball.vy).toBeLessThan(-300);
  });

  it('a ball resting on a slime does not spam bump events', () => {
    // ball dropped from just above the head of a still slime: it settles / rolls off
    const s = rallyState(c, { x: 113.5, y: GROUND_Y - RR - 0.2, vx: 0, vy: 0 });
    const r = run(s, 40);
    expect(count(r.events, 'bump')).toBeLessThanOrEqual(3);
  });
});

/** Ball dropped straight down at x, away from every slime (slimes stand at 35, 113, 191, 269). */
function dropAt(s: SimState, x: number): SimState {
  return { ...s, phase: 'rally', serveHoldTicks: 0, ball: { x, y: 60, vx: 0, vy: 0 }, players: s.players };
}

function scoreFor(s: SimState, team: Team): SimState {
  const target = team === 0 ? 240 : 60; // land on the OTHER team's side, between slimes
  const r = runUntil(dropAt(s, target), (_q, ev) => ev.some((e) => e.type === 'point' || e.type === 'matchEnd'), 600);
  expect(r.ticks).toBeGreaterThan(0);
  return r.state;
}

describe('scoring', () => {
  it('the ball touching the floor gives exactly one point to the team on the other side', () => {
    // landing spots clear of every slime (start x 35, 113, 191, 269); 230 is in the gap between p2 and p3
    for (const [x, landed] of [
      [240, 1],
      [60, 0],
      [230, 1],
      [75, 0],
    ] as const) {
      const r = run(rallyState(c, { x, y: 60 }), 200);
      const points = r.events.filter((e) => e.type === 'point');
      expect(points).toHaveLength(1);
      expect(points[0]).toEqual({ type: 'point', scorer: landed === 0 ? 1 : 0, reason: 'floor', score: landed === 0 ? [0, 1] : [1, 0] });
      expect(r.events.filter((e) => e.type === 'floor')).toEqual([{ type: 'floor', x: expect.any(Number), team: landed }]);
    }
  });

  it('enters the point pause and serves next with the team that lost the point', () => {
    const r = runUntil(rallyState(c, { x: 240, y: 60 }), (_q, ev) => ev.some((e) => e.type === 'point'));
    expect(r.state.phase).toBe('point');
    expect(r.state.phaseTicks).toBe(POINT_PAUSE_TICKS);
    expect(r.state.serving).toBe(1);
    expect(r.state.ball.vx).toBe(0);
    expect(r.state.ball.vy).toBe(0);
  });

  it('slimes touching the floor never score anything', () => {
    let s = rallyState(c, { x: 35, y: -2000, vx: 0, vy: 0 }, { serveHoldTicks: 10_000 });
    const all: SimEvent[] = [];
    for (let t = 0; t < 400; t++) {
      const r = step(s, s.players.filter((p) => p.id !== 'p0').map((p) => (t % 30 === 0 ? swipe(p.id, (t % 60 ? 1 : -1) * 900, -1200) : tap(p.id))));
      all.push(...r.events);
      s = r.state;
    }
    expect(count(all, 'land')).toBeGreaterThan(10);
    expect(count(all, 'point')).toBe(0);
    expect(count(all, 'floor')).toBe(0);
    expect(s.score).toEqual([0, 0]);
  });

  it('after the 1.5 s pause slimes return to their start spots and the ball hangs above the serving side', () => {
    let s = runUntil(rallyState(c, { x: 60, y: 60 }), (_q, ev) => ev.some((e) => e.type === 'point')).state;
    expect(s.serving).toBe(0);
    s = step(s, [swipe('p1', 900, -900)]).state; // slimes may still move during the pause
    let ev: SimEvent[] = [];
    for (let i = 1; i < POINT_PAUSE_TICKS; i++) {
      const r = step(s, []);
      s = r.state;
      ev = r.events;
    }
    expect(ev).toContainEqual({ type: 'serve', team: 0 });
    expect(s.phase).toBe('rally');
    expect(s.serveHoldTicks).toBe(SERVE_HOLD_TICKS);
    expect(s.players).toEqual(createMatch(c, { seed: 1 }).players);
    const sp = servePoint(c, 0);
    expect(s.ball).toEqual(sp);
    expect(sp.y).toBeCloseTo(SERVE_HEIGHT_FRACTION * c.height, 9);
    expect(sideOf(c, sp.x)).toBe(0);
  });

  it('the serve ball hangs for 1.5 s, then drops', () => {
    let s: SimState = { ...rallyState(c, servePoint(c, 1)), serving: 1, serveHoldTicks: SERVE_HOLD_TICKS };
    const start = s.ball;
    for (let i = 0; i < SERVE_HOLD_TICKS; i++) {
      s = step(s, []).state;
      expect(s.ball).toEqual(start);
    }
    expect(s.serveHoldTicks).toBe(0);
    s = run(s, 10).state;
    expect(s.ball.y).toBeGreaterThan(start.y);
    expect(s.ball.vy).toBeGreaterThan(0);
    expect(SERVE_HOLD_TICKS * DT).toBeCloseTo(1.5, 9);
  });

  it('a slime touch releases the serve hold early', () => {
    const sp = servePoint(c, 0);
    let s: SimState = { ...rallyState(c, sp), serving: 0, serveHoldTicks: SERVE_HOLD_TICKS };
    const server = s.players.find((p) => Math.abs(p.x - sp.x) < 10)!;
    s = step(s, [swipe(server.id, 0, -1500)]).state;
    const r = runUntil(s, (_q, ev) => ev.some((e) => e.type === 'hit' || e.type === 'bump'), SERVE_HOLD_TICKS);
    expect(r.ticks).toBeGreaterThan(0);
    expect(r.state.serveHoldTicks).toBe(0);
    expect(r.state.ball.vy).toBeLessThan(0);
  });

  it('the first serve goes to a random (seeded) team', () => {
    const teams = new Set<Team>();
    for (let seed = 0; seed < 40; seed++) {
      const s = createMatch(c, { seed });
      expect(createMatch(c, { seed }).serving).toBe(s.serving);
      expect(s.ball).toEqual(servePoint(c, s.serving));
      teams.add(s.serving);
    }
    expect(teams.size).toBe(2);
  });
});

describe('match', () => {
  it(`first to ${POINTS_TO_WIN} wins, no win-by-2`, () => {
    expect(POINTS_TO_WIN).toBe(5);
    let s = rallyState(c, {});
    for (let i = 0; i < 4; i++) {
      s = scoreFor(s, 0);
      s = scoreFor(s, 1);
    }
    expect(s.score).toEqual([4, 4]);
    expect(s.phase).toBe('point');
    s = scoreFor(s, 1);
    expect(s.score).toEqual([4, 5]);
    expect(s.phase).toBe('matchEnd');
    expect(s.winner).toBe(1);
    const r = step(s, [swipe('p0', 500, -500)]);
    expect(r.state).toBe(s);
    expect(r.events).toEqual([]);
  });

  it('pointsToWin can be configured', () => {
    let s: SimState = { ...createMatch(c, { seed: 2, pointsToWin: 2 }), phase: 'rally' };
    expect(s.pointsToWin).toBe(2);
    s = scoreFor(s, 0);
    expect(s.phase).toBe('point');
    s = scoreFor(s, 0);
    expect(s.phase).toBe('matchEnd');
    expect(s.winner).toBe(0);
  });

  it('matchEnd event carries the winner and the final score', () => {
    let s: SimState = { ...createMatch(c, { seed: 2, pointsToWin: 1 }), phase: 'rally' };
    const r = runUntil(dropAt(s, 60), (_q, ev) => ev.some((e) => e.type === 'matchEnd'));
    expect(r.events).toContainEqual({ type: 'matchEnd', winner: 1, score: [0, 1] });
    s = r.state;
    expect(s.winner).toBe(1);
  });

  it('there is no time limit by default; mood is always happy and goldenPoint always false', () => {
    expect(MATCH_SECONDS).toBe(0);
    const s0 = createMatch(c, { seed: 5 });
    expect(s0.clockTicks).toBe(0);
    // 10 minutes of rally with the ball parked out of reach: nothing ends the match
    let s = run({ ...quiet({ serveHoldTicks: 1e9 }), ball: { x: 35, y: -2000, vx: 0, vy: 0 } }, 36_000).state;
    expect(s.phase).toBe('rally');
    expect(s.clockTicks).toBe(0);
    expect(s.mood).toBe('happy');
    expect(s.goldenPoint).toBe(false);
    s = scoreFor({ ...s, phase: 'rally' }, 0);
    expect(s.mood).toBe('happy');
  });

  it('an optional match clock: the leader wins when it runs out; a tie means the next point wins', () => {
    const lead: SimState = { ...quiet(), clockTicks: 30, score: [2, 1] };
    const r = run(lead, 30);
    expect(r.state.phase).toBe('matchEnd');
    expect(r.state.winner).toBe(0);
    expect(createMatch(c, { seed: 1, matchSeconds: 2 }).clockTicks).toBe(2 * TICK_HZ);
    let tie: SimState = { ...quiet(), clockTicks: 5, score: [2, 2] };
    tie = run(tie, 5).state;
    expect(tie.phase).toBe('rally');
    expect(tie.goldenPoint).toBe(false);
    tie = scoreFor(tie, 1);
    expect(tie.phase).toBe('matchEnd');
    expect(tie.winner).toBe(1);
    expect(tie.score).toEqual([2, 3]);
  });
});

describe('countdown and pause', () => {
  it('counts down 3 s (3, 2, 1) and then serves', () => {
    const r = run(createMatch(c, { seed: 9 }), COUNTDOWN_TICKS);
    expect(r.events.filter((e) => e.type === 'countdown').map((e) => (e.type === 'countdown' ? e.secondsLeft : 0))).toEqual([3, 2, 1]);
    expect(r.events.at(-1)).toEqual({ type: 'serve', team: r.state.serving });
    expect(r.state.phase).toBe('rally');
    expect(r.state.serveHoldTicks).toBe(SERVE_HOLD_TICKS);
  });

  it('a paused match does not advance', () => {
    const s = setPaused(quiet(), true);
    const r = step(s, [swipe('p1', 900, 0)]);
    expect(r.state).toBe(s);
    expect(r.events).toEqual([]);
  });

  it('resuming resets slimes and ball to the serve setup and counts down again', () => {
    let s = run(quiet(), 5, (q) => (q.tick === 0 ? [swipe('p1', 900, -900)] : [])).state;
    s = { ...s, ball: { x: 200, y: 40, vx: 100, vy: 100 }, serving: 1 };
    s = setPaused(setPaused(s, true), false);
    expect(s.paused).toBe(false);
    expect(s.phase).toBe('countdown');
    expect(s.phaseTicks).toBe(COUNTDOWN_TICKS);
    expect(s.players).toEqual(createMatch(c, { seed: 1 }).players);
    expect(s.ball).toEqual(servePoint(c, 1));
    s = run(s, COUNTDOWN_TICKS).state;
    expect(s.phase).toBe('rally');
    expect(s.serveHoldTicks).toBe(SERVE_HOLD_TICKS);
  });

  it('setPaused is a no-op copy when the flag does not change, and matchEnd stays matchEnd', () => {
    const s = quiet();
    expect(setPaused(s, false)).toEqual(s);
    const end: SimState = { ...s, phase: 'matchEnd', winner: 0 };
    const resumed = setPaused(setPaused(end, true), false);
    expect(resumed.phase).toBe('matchEnd');
  });
});
