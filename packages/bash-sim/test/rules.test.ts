import { describe, expect, it } from 'vitest';
import {
  CAR_RADIUS_MM,
  COUNTDOWN_TICKS,
  FALL_TICKS,
  KO_CREDIT_TICKS,
  LIVES,
  MATCH_SECONDS,
  OVERTIME_MIN_SCALE,
  RESPAWN_DELAY_TICKS,
  SPAWN_EDGE_MARGIN_MM,
  SPAWN_PROTECT_TICKS,
  TICK_HZ,
  carTick,
  createMatch,
  insetLine,
  insideLine,
  setPaused,
  step,
  type BashEvent,
  type BashState,
} from '../src/index.js';
import { arenaN, deepFreeze, drive, players, runTicks, started, withCars } from './helpers.js';

const CY = 83;
const of = <T extends BashEvent['type']>(events: BashEvent[], type: T): Extract<BashEvent, { type: T }>[] =>
  events.filter((e): e is Extract<BashEvent, { type: T }> => e.type === type);

/** Car i placed just inside the right edge of the line, sliding out. */
function pushOut(s: BashState, i: number, extra: Record<string, unknown> = {}): BashState {
  const patch: (Record<string, unknown> | null)[] = s.cars.map(() => null);
  patch[i] = { x: s.line.x1 - 2, y: CY, vx: 250, vy: 0, ...extra };
  return withCars(s, patch);
}

describe('countdown, pause and intents', () => {
  it('counts down 3, 2, 1 then GO, and ignores intents meanwhile', () => {
    const arena = arenaN(2);
    let s = createMatch(arena, players(arena), { seed: 5 });
    expect(s.phase).toBe('countdown');
    expect(s.clockTicks).toBe(MATCH_SECONDS * TICK_HZ);
    const events: BashEvent[] = [];
    for (let t = 0; t < COUNTDOWN_TICKS; t++) {
      const r = step(s, [drive('p1', 400, 0)]);
      events.push(...r.events);
      s = r.state;
    }
    expect(events).toEqual([
      { type: 'countdown', secondsLeft: 3 },
      { type: 'countdown', secondsLeft: 2 },
      { type: 'countdown', secondsLeft: 1 },
      { type: 'go' },
    ]);
    expect(s.phase).toBe('battle');
    expect(s.cars[0]!.vx).toBe(0);
    expect(s.clockTicks).toBe(MATCH_SECONDS * TICK_HZ);
  });

  it('paused: step returns the same state and no events', () => {
    const s = setPaused(started(2), true);
    const r = step(s, [drive('p1', 400, 0)]);
    expect(r.state).toBe(s);
    expect(r.events).toEqual([]);
    expect(setPaused(r.state, false).paused).toBe(false);
  });

  it('ignores intents for cars that are not driving', () => {
    const s = withCars(started(2), [{ state: 'respawning', stateTicks: 0 }]);
    const r = step(s, [drive('p1', 400, 0)]);
    expect(r.events.some((e) => e.type === 'drive')).toBe(false);
    expect(r.state.cars[0]!.vx).toBe(0);
  });

  it('the clock counts down only in battle', () => {
    const s = started(2);
    expect(runTicks(s, 60).state.clockTicks).toBe(s.clockTicks - 60);
  });
});

describe('open floor and the knockout line', () => {
  it('phone edges and the gap are not walls', () => {
    let s = withCars(started(2), [{ x: 60, y: CY, vx: 250, vy: 0 }, { x: 125, y: 40 }]);
    let ref = s.cars[0]!;
    for (let t = 0; t < 30; t++) {
      s = step(s, []).state;
      ref = carTick(ref);
      expect(s.cars[0]!.x).toBe(ref.x);
    }
    expect(s.cars[0]!.x).toBeGreaterThan(78); // crossed phone 1's edge (70) and the gap (70..78)
    expect(s.cars[0]!.state).toBe('drive');
  });

  it('only the line knocks out: a car crossing it falls and loses a life', () => {
    const s = pushOut(started(2), 0);
    const r = runTicks(s, 3);
    const ko = of(r.events, 'ko');
    expect(ko).toHaveLength(1);
    expect(ko[0]).toMatchObject({ playerId: 'p1', by: null, livesLeft: LIVES - 1 });
    expect(r.state.cars[0]!.state).toBe('falling');
    expect(r.state.cars[0]!.lives).toBe(LIVES - 1);
  });

  it('a falling car keeps sliding outward and never collides', () => {
    let s = runTicks(pushOut(started(2), 0), 3).state;
    expect(s.cars[0]!.state).toBe('falling');
    // overlap the falling car with a driving car just inside the line
    const x0 = s.line.x1 - 10;
    s = withCars(s, [{ x: x0, y: CY, vx: 60 }, { x: s.line.x1 - 6, y: CY, vx: 0 }]);
    const r = runTicks(s, 10);
    expect(r.state.cars[0]!.x).toBeGreaterThan(x0);
    expect(r.state.cars[1]!.vx).toBe(0);
    expect(of(r.events, 'bump')).toHaveLength(0);
  });

  it('a car inside the line near the rim is safe', () => {
    const s = withCars(started(2), [{ x: started(2).line.x1 - 1, y: CY, vx: 0 }]);
    const r = runTicks(s, 30);
    expect(r.state.cars[0]!.state).toBe('drive');
    expect(of(r.events, 'ko')).toHaveLength(0);
  });

  it('credits the last hitter within KO_CREDIT_TICKS, nobody after that', () => {
    const base = started(2);
    const credited = runTicks(pushOut(base, 0, { lastHitBy: 'p2', lastHitTick: base.tick - 10 }), 3);
    expect(of(credited.events, 'ko')[0]!.by).toBe('p2');
    expect(credited.state.cars[1]!.kos).toBe(1);
    const late = runTicks(pushOut(base, 0, { lastHitBy: 'p2', lastHitTick: base.tick - KO_CREDIT_TICKS - 5 }), 3);
    expect(of(late.events, 'ko')[0]!.by).toBeNull();
    expect(late.state.cars[1]!.kos).toBe(0);
  });

  it('a real ram over the rim credits the rammer', () => {
    const s = withCars(started(2), [
      { x: 100, y: CY, vx: 0 },
      { x: 100 - 3 * CAR_RADIUS_MM, y: CY, vx: 0 },
    ]);
    // p2 is left of p1 here and rams it to the right, over the line at x = 139.
    const r = runTicks(s, 90, (_st, i) => (i === 0 ? [drive('p2', 600, 0)] : []));
    const ko = of(r.events, 'ko');
    expect(ko[0]).toMatchObject({ playerId: 'p1', by: 'p2' });
    expect(r.state.cars[1]!.kos).toBe(1);
  });
});

describe('respawn', () => {
  it('respawns after the fall and the delay, at a safe spot inside the line, protected', () => {
    let s = pushOut(started(2), 0);
    // park p2 on p1's home phone: the spawn must keep away from it
    s = withCars(s, [null, { x: 35, y: CY, vx: 0 }]);
    const r = runTicks(s, 2 + FALL_TICKS + RESPAWN_DELAY_TICKS + 2);
    const sp = of(r.events, 'respawn');
    expect(sp).toHaveLength(1);
    const c = r.state.cars[0]!;
    expect(c.state).toBe('drive');
    expect(c.vx).toBe(0);
    expect(c.lastHitBy).toBeNull();
    expect(insideLine(insetLine(r.state.line, SPAWN_EDGE_MARGIN_MM - 1e-6), c.x, c.y)).toBe(true);
    expect(Math.hypot(c.x - 35, c.y - CY)).toBeGreaterThan(40);
    expect(c.protectedUntil - r.state.tick).toBeGreaterThan(SPAWN_PROTECT_TICKS - 5);
    expect(c.protectedUntil - r.state.tick).toBeLessThanOrEqual(SPAWN_PROTECT_TICKS);
  });

  it('prefers the own phone when it is safe', () => {
    const r = runTicks(pushOut(started(2), 0), 2 + FALL_TICKS + RESPAWN_DELAY_TICKS + 2);
    const c = r.state.cars[0]!;
    expect(c.x).toBeGreaterThanOrEqual(0);
    expect(c.x).toBeLessThanOrEqual(70);
  });

  it('respawn timing: falling for FALL_TICKS, then respawning for RESPAWN_DELAY_TICKS', () => {
    let s = runTicks(pushOut(started(2), 0), 1).state;
    let ticks = 0;
    while (s.cars[0]!.state === 'drive' && ticks < 5) {
      s = step(s, []).state;
      ticks++;
    }
    expect(s.cars[0]!.state).toBe('falling');
    let n = 0;
    while (s.cars[0]!.state === 'falling') {
      s = step(s, []).state;
      n++;
    }
    expect(n).toBe(FALL_TICKS);
    expect(s.cars[0]!.state).toBe('respawning');
    n = 0;
    while (s.cars[0]!.state === 'respawning') {
      s = step(s, []).state;
      n++;
    }
    expect(n).toBe(RESPAWN_DELAY_TICKS);
  });

  it('protected cars cannot be knocked out and do not collide', () => {
    let s = started(2);
    s = withCars(s, [{ x: s.line.x1 - 3, y: CY, vx: 300, protectedUntil: s.tick + 60 }]);
    const r = runTicks(s, 30);
    expect(of(r.events, 'ko')).toHaveLength(0);
    expect(r.state.cars[0]!.state).toBe('drive');
    expect(insideLine(r.state.line, r.state.cars[0]!.x, r.state.cars[0]!.y)).toBe(true);
    // pass-through
    let t = started(2);
    t = withCars(t, [{ x: 60, y: CY, vx: 200, protectedUntil: t.tick + 60 }, { x: 80, y: CY, vx: -200 }]);
    const r2 = runTicks(t, 20);
    expect(of(r2.events, 'bump')).toHaveLength(0);
    expect(r2.state.cars[0]!.vx).toBeGreaterThan(0);
    expect(r2.state.cars[1]!.vx).toBeLessThan(0);
  });

  it('protection runs out: the car can then be knocked out', () => {
    let s = started(2);
    s = withCars(s, [{ x: s.line.x1 - 3, y: CY, vx: 0, protectedUntil: s.tick + 5 }]);
    const r = runTicks(s, 30, (st) => (st.tick === s.tick + 6 ? [drive('p1', 500, 0)] : []));
    expect(of(r.events, 'ko')).toHaveLength(1);
  });
});

describe('lives, out and match end', () => {
  it('the second knockout puts the car out; the last car with lives wins (2 players)', () => {
    const s = pushOut(started(2), 0, { lives: 1 });
    const r = runTicks(s, 3 + FALL_TICKS + 5);
    expect(of(r.events, 'ko')[0]!.livesLeft).toBe(0);
    expect(of(r.events, 'out')).toEqual([{ type: 'out', playerId: 'p1', place: 2 }]);
    expect(of(r.events, 'matchEnd')).toEqual([{ type: 'matchEnd', winner: 'p2', ranking: ['p2', 'p1'] }]);
    expect(r.state.phase).toBe('over');
    expect(r.state.winner).toBe('p2');
    expect(r.state.ranking).toEqual(['p2', 'p1']);
    expect(r.state.cars[0]!.state).toBe('out');
    expect(r.state.cars[0]!.outTick).not.toBeNull();
  });

  it('out cars never move or collide', () => {
    let s = started(3);
    s = withCars(s, [{ state: 'out', lives: 0, outTick: 1, x: 100, y: CY, vx: 0 }, { x: 70, y: CY, vx: 250 }]);
    const r = runTicks(s, 30);
    expect(r.state.cars[0]!.x).toBe(100);
    expect(r.state.cars[0]!.y).toBe(CY);
    expect(of(r.events, 'bump')).toHaveLength(0);
    expect(r.state.cars[1]!.x).toBeGreaterThan(100);
  });

  it('3 players: places and ranking follow the knockout order', () => {
    let s = started(3, { lives: 1 });
    s = pushOut(s, 2);
    let r = runTicks(s, 10);
    expect(of(r.events, 'ko')[0]!.playerId).toBe('p3');
    r = runTicks(r.state, FALL_TICKS);
    expect(of(r.events, 'out')).toEqual([{ type: 'out', playerId: 'p3', place: 3 }]);
    expect(r.state.phase).toBe('battle');
    s = withCars(r.state, [{ x: r.state.line.x0 + 2, y: CY, vx: -250 }]);
    r = runTicks(s, FALL_TICKS + 10);
    expect(of(r.events, 'out')).toEqual([{ type: 'out', playerId: 'p1', place: 2 }]);
    expect(of(r.events, 'matchEnd')).toEqual([{ type: 'matchEnd', winner: 'p2', ranking: ['p2', 'p1', 'p3'] }]);
  });

  it('4 players: winner first, then later knockouts rank higher', () => {
    let s = started(4, { lives: 1 });
    const events: BashEvent[] = [];
    for (const i of [0, 2, 3]) {
      const line = s.line;
      const patch: (Record<string, unknown> | null)[] = [null, null, null, null];
      patch[i] = i === 0 ? { x: line.x0 + 2, y: CY, vx: -250 } : { x: s.cars[i]!.x, y: line.y1 - 2, vx: 0, vy: 250 };
      const r = runTicks(withCars(s, patch), FALL_TICKS + 10);
      events.push(...r.events);
      s = r.state;
    }
    expect(of(events, 'out').map((e) => [e.playerId, e.place])).toEqual([
      ['p1', 4],
      ['p3', 3],
      ['p4', 2],
    ]);
    expect(of(events, 'matchEnd')).toEqual([{ type: 'matchEnd', winner: 'p2', ranking: ['p2', 'p4', 'p3', 'p1'] }]);
  });

  it('matchEnd is emitted exactly once; after over only phaseTicks advances', () => {
    const r = runTicks(pushOut(started(2), 0, { lives: 1 }), 3 + FALL_TICKS + 5);
    expect(of(r.events, 'matchEnd')).toHaveLength(1);
    const after = runTicks(r.state, 120, () => [drive('p2', 400, 0)]);
    expect(after.events).toEqual([]);
    expect(after.state.cars).toEqual(r.state.cars);
    expect(after.state.phaseTicks).toBe(r.state.phaseTicks + 120);
  });

  it('everyone out on the same tick is a draw', () => {
    let s = started(2, { lives: 1 });
    s = withCars(s, [
      { x: s.line.x0 + 2, y: CY, vx: -250 },
      { x: s.line.x1 - 2, y: CY, vx: 250 },
    ]);
    const r = runTicks(s, FALL_TICKS + 10);
    expect(of(r.events, 'matchEnd')).toEqual([{ type: 'matchEnd', winner: null, ranking: ['p1', 'p2'] }]);
    expect(r.state.winner).toBeNull();
  });
});

describe('clock and overtime', () => {
  it('at time-out the player with the most lives wins', () => {
    let s = started(3, { matchSeconds: 1 });
    s = withCars(s, [{ lives: 1 }, null, { lives: 1 }]);
    const r = runTicks(s, TICK_HZ);
    expect(of(r.events, 'matchEnd')).toEqual([{ type: 'matchEnd', winner: 'p2', ranking: ['p2', 'p1', 'p3'] }]);
    expect(r.state.phase).toBe('over');
    expect(r.state.clockTicks).toBe(0);
  });

  it('a tie goes to overtime: the others are out, the line shrinks, one knockout eliminates', () => {
    let s = started(3, { matchSeconds: 1 });
    s = withCars(s, [null, null, { lives: 1, kos: 3 }]);
    let r = runTicks(s, TICK_HZ);
    expect(of(r.events, 'overtime')).toEqual([{ type: 'overtime', players: ['p1', 'p2'] }]);
    expect(of(r.events, 'out')).toEqual([{ type: 'out', playerId: 'p3', place: 3 }]);
    expect(r.state.phase).toBe('overtime');
    expect(r.state.clockTicks).toBe(0);
    expect(r.state.cars[2]!.state).toBe('out');
    const start = r.state.arena.line;
    r = runTicks(r.state, TICK_HZ);
    const w1 = r.state.line.x1 - r.state.line.x0;
    expect(w1).toBeLessThan(start.x1 - start.x0);
    r = runTicks(r.state, TICK_HZ);
    expect(r.state.line.x1 - r.state.line.x0).toBeLessThan(w1);
    expect(r.state.phase).toBe('overtime');
    // sudden death: p1 (2 lives) loses one -> out
    const st = r.state;
    const r2 = runTicks(withCars(st, [{ x: st.line.x0 + 2, y: CY, vx: -250 }]), FALL_TICKS + 10);
    expect(of(r2.events, 'ko')[0]).toMatchObject({ playerId: 'p1', livesLeft: 0 });
    expect(of(r2.events, 'respawn')).toHaveLength(0);
    expect(of(r2.events, 'out')).toEqual([{ type: 'out', playerId: 'p1', place: 2 }]);
    expect(of(r2.events, 'matchEnd')).toEqual([{ type: 'matchEnd', winner: 'p2', ranking: ['p2', 'p1', 'p3'] }]);
  });

  it('the overtime line stops at the minimum size and squeezes protected cars inward', () => {
    let s = started(2, { matchSeconds: 1 });
    s = runTicks(s, TICK_HZ).state;
    expect(s.phase).toBe('overtime');
    s = withCars(s, [
      { x: 30, y: CY, protectedUntil: 1e9 },
      { x: 120, y: CY, protectedUntil: 1e9 },
    ]);
    const r = runTicks(s, 60 * TICK_HZ);
    const a = r.state.arena.line;
    expect(r.state.line.x1 - r.state.line.x0).toBeCloseTo((a.x1 - a.x0) * OVERTIME_MIN_SCALE, 6);
    for (const c of r.state.cars) expect(insideLine(r.state.line, c.x, c.y)).toBe(true);
  });

  it('cars outside the shrinking line fall out', () => {
    let s = started(2, { matchSeconds: 1 });
    s = runTicks(s, TICK_HZ).state;
    s = withCars(s, [{ x: s.line.x0 + 1, y: CY, vx: 0 }]);
    const r = runTicks(s, 2 * TICK_HZ);
    expect(of(r.events, 'ko')[0]).toMatchObject({ playerId: 'p1', by: null, livesLeft: 0 });
  });
});

describe('purity and determinism', () => {
  it('step never mutates its input (deep-frozen states, with contacts and knockouts)', () => {
    let s = started(4);
    s = withCars(s, [
      { x: 140, y: CY, vx: 300 },
      { x: 160, y: CY, vx: -300 },
      { x: s.line.x1 - 2, y: CY, vx: 250 },
    ]);
    for (let t = 0; t < 200; t++) {
      const frozen = deepFreeze(s);
      const copy = JSON.stringify(frozen);
      const r = step(frozen, t % 7 === 0 ? [drive('p1', 300, 100), drive('p4', -200, -300)] : []);
      expect(JSON.stringify(frozen)).toBe(copy);
      s = r.state;
    }
  });

  it('createMatch twice gives independent states', () => {
    const arena = arenaN(2);
    const a = createMatch(arena, players(arena), { seed: 1 });
    const b = createMatch(arena, players(arena), { seed: 1 });
    expect(a).toEqual(b);
    expect(a.cars).not.toBe(b.cars);
    expect(a.cars[0]).not.toBe(b.cars[0]);
    a.cars[0]!.x = 999;
    expect(b.cars[0]!.x).not.toBe(999);
  });

  it('createMatch validates its input', () => {
    const arena = arenaN(2);
    expect(() => createMatch(arena, [], { seed: 1 })).toThrow();
    expect(() => createMatch(arena, [{ playerId: 'a', colour: 'red' }, { playerId: 'a', colour: 'blue' }], { seed: 1 })).toThrow();
    expect(() => createMatch(arena, players(arena), { seed: Number.NaN })).toThrow();
    expect(() => createMatch(arena, players(arena), { seed: 1, lives: 0 })).toThrow();
    expect(() => createMatch(arena, players(arena), { seed: 1, matchSeconds: 0 })).toThrow();
  });

  it('spawns car i on phone i, facing the centre; extra cars on one phone are spread out', () => {
    const s = started(4);
    s.cars.forEach((c, i) => {
      expect(c.slot).toBe(i);
      expect(c.x).toBe(i * 78 + 35);
      expect(c.angle).toBe(i < 2 ? 0 : Math.PI);
    });
    const solo = buildSolo();
    expect(solo.cars).toHaveLength(2);
    expect(Math.abs(solo.cars[0]!.x - solo.cars[1]!.x)).toBeGreaterThan(2 * CAR_RADIUS_MM);
    for (const c of solo.cars) expect(insideLine(solo.line, c.x, c.y)).toBe(true);
  });

  it('same seed and intents give identical states', () => {
    const run = (): BashState[] => {
      let s = started(4, { seed: 42 });
      const out: BashState[] = [];
      for (let t = 0; t < 600; t++) {
        const k = t % 23;
        const intents = k === 0 ? [drive('p1', 400, 50)] : k === 5 ? [drive('p3', -300, 200)] : k === 11 ? [drive('p2', 200, -400), drive('p4', -500, 0)] : [];
        s = step(s, intents).state;
        if (t % 50 === 0) out.push(s);
      }
      out.push(s);
      return out;
    };
    expect(run()).toEqual(run());
  });
});

function buildSolo(): BashState {
  const arena = arenaN(1);
  return createMatch(arena, [
    { playerId: 'me', colour: 'red' },
    { playerId: 'bot', colour: 'blue' },
  ], { seed: 1 });
}
