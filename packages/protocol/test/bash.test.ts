import { describe, expect, it } from 'vitest';
import type { BashState, Car } from '@mobop/bash-sim';
import {
  BASH_CAR_COLOURS,
  BASH_LIMITS,
  carColourForSlot,
  clientEventSchemas,
  gameIdSchema,
  serverEventSchemas,
  toBashSnap,
  toSnapCar,
} from '../src/index.js';
import { allBashEvents, arena, bashSnap } from './bash-fixtures.js';

const ok = (schema: { safeParse(v: unknown): { success: boolean } }, v: unknown) => schema.safeParse(v).success;
const layout = serverEventSchemas['bash:layout'];
const snapS = serverEventSchemas['bash:snap'];
const events = serverEventSchemas['bash:events'];
const drive = clientEventSchemas['input:drive'];
const rect0 = arena.rects[0]!;
const car0 = bashSnap.cars[0]!;

describe('game id and colours', () => {
  it('bumper-bash is a game id and room:create accepts it', () => {
    expect(gameIdSchema.parse('bumper-bash')).toBe('bumper-bash');
    expect(clientEventSchemas['room:create'].parse({ name: 'Ana', gameId: 'bumper-bash' })).toEqual({
      name: 'Ana',
      gameId: 'bumper-bash',
    });
  });

  it('seat → colour: red, blue, green, orange by slot', () => {
    expect(BASH_CAR_COLOURS).toEqual(['red', 'blue', 'green', 'orange']);
    expect([0, 1, 2, 3].map(carColourForSlot)).toEqual(['red', 'blue', 'green', 'orange']);
    expect(carColourForSlot(4)).toBe('red');
    expect(carColourForSlot(-1)).toBe('orange');
  });
});

describe('input:drive', () => {
  it('accepts finite bounded speeds and a fractional renderTick; strips playerId/kind', () => {
    const lim = BASH_LIMITS.driveSpeedMmS;
    expect(drive.parse({ vx: 0, vy: 0, renderTick: 0 })).toEqual({ vx: 0, vy: 0, renderTick: 0 });
    expect(drive.parse({ vx: lim, vy: -lim, renderTick: 12.5 })).toEqual({ vx: lim, vy: -lim, renderTick: 12.5 });
    expect(drive.parse({ vx: 1, vy: 2, renderTick: 3, playerId: 'someone-else', kind: 'drive' })).toEqual({
      vx: 1,
      vy: 2,
      renderTick: 3,
    });
  });

  it('rejects NaN, infinities, out-of-range speeds, missing fields and bad ticks', () => {
    const lim = BASH_LIMITS.driveSpeedMmS;
    const base = { vx: 100, vy: 100, renderTick: 10 };
    for (const bad of [NaN, Infinity, -Infinity, lim + 0.001, -lim - 1, 20000, '100', null]) {
      expect(ok(drive, { ...base, vx: bad })).toBe(false);
      expect(ok(drive, { ...base, vy: bad })).toBe(false);
    }
    for (const bad of [-1, NaN, Infinity, 2_147_483_648, '5', null]) expect(ok(drive, { ...base, renderTick: bad })).toBe(false);
    expect(ok(drive, { vx: 1, vy: 1 })).toBe(false);
    expect(ok(drive, { vx: 1, renderTick: 1 })).toBe(false);
    expect(ok(drive, {})).toBe(false);
    expect(ok(drive, undefined)).toBe(false);
  });
});

describe('bash:layout', () => {
  it('accepts 1 to 4 rects', () => {
    expect(ok(layout, { arena: { ...arena, rects: [rect0] } })).toBe(true);
    expect(ok(layout, { arena: { ...arena, rects: [rect0, rect0, rect0, rect0] } })).toBe(true);
    expect(ok(layout, { arena: { ...arena, rects: [] } })).toBe(false);
    expect(ok(layout, { arena: { ...arena, rects: [rect0, rect0, rect0, rect0, rect0] } })).toBe(false);
  });

  it('rejects bad geometry and a missing line', () => {
    expect(ok(layout, { arena: { ...arena, width: 0 } })).toBe(false);
    expect(ok(layout, { arena: { ...arena, height: -1 } })).toBe(false);
    expect(ok(layout, { arena: { ...arena, gapMm: -1 } })).toBe(false);
    expect(ok(layout, { arena: { ...arena, line: { ...arena.line, r: -1 } } })).toBe(false);
    expect(ok(layout, { arena: { ...arena, line: { ...arena.line, x0: NaN } } })).toBe(false);
    const { line: _l, ...noLine } = arena;
    expect(ok(layout, { arena: noLine })).toBe(false);
    expect(ok(layout, { arena: { ...arena, rects: [{ ...rect0, w: 0 }] } })).toBe(false);
    expect(ok(layout, { arena: { ...arena, rects: [{ ...rect0, x: -1 }] } })).toBe(false);
    expect(ok(layout, { arena: { ...arena, rects: [{ ...rect0, playerId: '' }] } })).toBe(false);
  });
});

describe('bash:snap', () => {
  it('round-trips the fixture', () => {
    expect(snapS.parse(JSON.parse(JSON.stringify(bashSnap)))).toEqual(bashSnap);
  });

  it('accepts every phase and car state, 0 to 4 cars, a winner and a ranking', () => {
    for (const phase of ['countdown', 'battle', 'overtime', 'over']) expect(ok(snapS, { ...bashSnap, phase })).toBe(true);
    for (const state of ['drive', 'falling', 'respawning', 'out']) {
      expect(ok(snapS, { ...bashSnap, cars: [{ ...car0, state }] })).toBe(true);
    }
    expect(ok(snapS, { ...bashSnap, cars: [] })).toBe(true);
    expect(ok(snapS, { ...bashSnap, cars: [car0, car0, car0, car0] })).toBe(true);
    expect(ok(snapS, { ...bashSnap, phase: 'over', winner: 'p1', ranking: ['p1', 'p2'] })).toBe(true);
  });

  it('rejects bad values', () => {
    expect(ok(snapS, { ...bashSnap, phase: 'rally' })).toBe(false);
    expect(ok(snapS, { ...bashSnap, tick: -1 })).toBe(false);
    expect(ok(snapS, { ...bashSnap, tick: 1.5 })).toBe(false);
    expect(ok(snapS, { ...bashSnap, clockTicks: -1 })).toBe(false);
    expect(ok(snapS, { ...bashSnap, serverTime: -1 })).toBe(false);
    expect(ok(snapS, { ...bashSnap, cars: [car0, car0, car0, car0, car0] })).toBe(false);
    expect(ok(snapS, { ...bashSnap, ranking: ['a', 'b', 'c', 'd', 'e'] })).toBe(false);
    expect(ok(snapS, { ...bashSnap, winner: '' })).toBe(false);
    const badCars: Record<string, unknown>[] = [
      { colour: 'purple' },
      { colour: 'tangerine' },
      { state: 'flying' },
      { slot: 4 },
      { slot: -1 },
      { lives: -1 },
      { lives: 1.5 },
      { lives: BASH_LIMITS.maxLives + 1 },
      { kos: -1 },
      { stateTicks: -1 },
      { x: NaN },
      { angle: Infinity },
      { protected: 1 },
      { playerId: '' },
    ];
    for (const bad of badCars) expect(ok(snapS, { ...bashSnap, cars: [{ ...car0, ...bad }] }), JSON.stringify(bad)).toBe(false);
    const { protected: _p, ...noProtected } = car0;
    expect(ok(snapS, { ...bashSnap, cars: [noProtected] })).toBe(false);
  });

  it('toBashSnap copies the state, derives protected from protectedUntil and drops server-only fields', () => {
    const car = (over: Partial<Car>): Car => ({
      playerId: 'p1',
      colour: 'red',
      slot: 0,
      x: 30,
      y: 80,
      vx: 1,
      vy: 2,
      angle: 0.5,
      spin: 0.1,
      state: 'drive',
      stateTicks: 3,
      lives: 2,
      protectedUntil: 0,
      nextInputTick: 0,
      lastHitBy: null,
      lastHitTick: 0,
      kos: 0,
      outTick: null,
      ...over,
    });
    const state: BashState = {
      arena,
      tick: 100,
      phase: 'battle',
      phaseTicks: 10,
      paused: false,
      rng: 42,
      cars: [
        car({ protectedUntil: 101, nextInputTick: 104, lastHitBy: 'p2', lastHitTick: 90 }),
        car({ playerId: 'p2', colour: 'blue', slot: 1, protectedUntil: 100, outTick: null }),
      ],
      line: { ...arena.line },
      clockTicks: 5300,
      winner: null,
      ranking: [],
    };
    const snap = toBashSnap(state, 1234.5);
    expect(snapS.safeParse(snap).success).toBe(true);
    expect(snap).toMatchObject({ tick: 100, serverTime: 1234.5, phase: 'battle', phaseTicks: 10, clockTicks: 5300 });
    expect(snap.cars.map((c) => c.protected)).toEqual([true, false]);
    expect(snap.cars[0]).not.toHaveProperty('protectedUntil');
    expect(snap.cars[0]).not.toHaveProperty('lastHitBy');
    expect(snap.cars[0]).not.toHaveProperty('nextInputTick');
    expect(snap).not.toHaveProperty('rng');
    expect(snap).not.toHaveProperty('arena');
    expect(snap.line).not.toBe(state.line);
    expect(toSnapCar(state.cars[1]!, 100)).toEqual(snap.cars[1]);
  });
});

describe('bash:events', () => {
  it('accepts every event type, 1 to maxEvents per message', () => {
    expect(events.parse({ tick: 5, events: allBashEvents }).events).toEqual(allBashEvents);
    const many = Array.from({ length: BASH_LIMITS.maxEvents }, () => ({ type: 'go' }));
    expect(ok(events, { tick: 5, events: many })).toBe(true);
    expect(ok(events, { tick: 5, events: [...many, { type: 'go' }] })).toBe(false);
    expect(ok(events, { tick: 5, events: [] })).toBe(false);
  });

  it('rejects malformed events', () => {
    const bad: unknown[] = [
      { type: 'boom' },
      { type: 'bump', a: 'p1', b: 'p2', x: 1, y: 1, impulse: -1 },
      { type: 'bump', a: 'p1', x: 1, y: 1, impulse: 1 },
      { type: 'ko', playerId: 'p1', x: 1, y: 1, livesLeft: 1 },
      { type: 'ko', playerId: 'p1', by: null, x: 1, y: 1, livesLeft: -1 },
      { type: 'out', playerId: 'p1', place: 0 },
      { type: 'out', playerId: 'p1', place: 5 },
      { type: 'overtime', players: ['a', 'b', 'c', 'd', 'e'] },
      { type: 'matchEnd', ranking: [] },
      { type: 'drive', playerId: 'p1', vx: NaN, vy: 0 },
      { type: 'countdown', secondsLeft: 1.5 },
    ];
    for (const e of bad) expect(ok(events, { tick: 5, events: [e] }), JSON.stringify(e)).toBe(false);
  });
});
