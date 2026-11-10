import { describe, expect, it } from 'vitest';
import type { ChaseState } from '@mobop/chase-sim';
import {
  CHASE_LIMITS,
  DEFAULT_GAME_ID,
  GAME_IDS,
  clientEventSchemas,
  gameIdSchema,
  roomStateSchema,
  serverEventSchemas,
  toChaseSnap,
} from '../src/index.js';
import { allChaseEvents, chaseSnap, track } from './chase-fixtures.js';

const ok = (schema: { safeParse(v: unknown): { success: boolean } }, v: unknown) => schema.safeParse(v).success;
const layout = serverEventSchemas['chase:layout'];
const snapS = serverEventSchemas['chase:snap'];
const events = serverEventSchemas['chase:events'];
const rect0 = track.rects[0]!;

describe('game id', () => {
  it('lists every game, defaults to slime-volley', () => {
    expect(GAME_IDS).toEqual(['slime-volley', 'ghost-chase', 'bumper-bash']);
    expect(DEFAULT_GAME_ID).toBe('slime-volley');
    for (const g of GAME_IDS) expect(gameIdSchema.parse(g)).toBe(g);
    for (const bad of ['', 'Slime-Volley', 'pong', 1, null]) expect(ok(gameIdSchema, bad)).toBe(false);
  });

  it('room:create accepts an optional gameId and leaves it absent when omitted', () => {
    const create = clientEventSchemas['room:create'];
    expect(create.parse({ name: 'Ana' })).toEqual({ name: 'Ana' });
    expect(create.parse({ name: 'Ana', gameId: 'ghost-chase' })).toEqual({ name: 'Ana', gameId: 'ghost-chase' });
    expect(ok(create, { name: 'Ana', gameId: 'tetris' })).toBe(false);
    expect(ok(create, { name: 'Ana', gameId: null })).toBe(false);
  });

  it('room:state requires a valid gameId', () => {
    const st = { code: 'ABCD', gameId: 'ghost-chase', phase: 'lobby', hostId: 'p1', players: [], rematchVotes: [] };
    expect(ok(roomStateSchema, st)).toBe(true);
    const { gameId: _drop, ...noGame } = st;
    expect(ok(roomStateSchema, noGame)).toBe(false);
    expect(ok(roomStateSchema, { ...st, gameId: 'pong' })).toBe(false);
  });
});

describe('input:jump / input:slide', () => {
  for (const e of ['input:jump', 'input:slide'] as const) {
    it(`${e} validates renderTick and strips everything else`, () => {
      const s = clientEventSchemas[e];
      expect(s.parse({ renderTick: 0 })).toEqual({ renderTick: 0 });
      expect(s.parse({ renderTick: 2_147_483_647 })).toEqual({ renderTick: 2_147_483_647 });
      expect(s.parse({ renderTick: 5, playerId: 'someone-else', kind: 'slide' })).toEqual({ renderTick: 5 });
      // Fractional: the interpolated tick the phone showed (lag compensation rounds it on the server).
      expect(s.parse({ renderTick: 1234.375 })).toEqual({ renderTick: 1234.375 });
      for (const bad of [-1, -0.5, 2_147_483_648, NaN, Infinity, '5', null]) expect(ok(s, { renderTick: bad })).toBe(false);
      expect(ok(s, {})).toBe(false);
      expect(ok(s, undefined)).toBe(false);
    });
  }
});

describe('chase:layout', () => {
  it('accepts 1 to 4 rects', () => {
    expect(ok(layout, { track: { ...track, rects: [rect0] } })).toBe(true);
    expect(ok(layout, { track: { ...track, rects: [rect0, rect0, rect0, rect0] } })).toBe(true);
    expect(ok(layout, { track: { ...track, rects: [] } })).toBe(false);
    expect(ok(layout, { track: { ...track, rects: [rect0, rect0, rect0, rect0, rect0] } })).toBe(false);
  });

  it('rejects bad geometry', () => {
    expect(ok(layout, { track: { ...track, length: 0 } })).toBe(false);
    expect(ok(layout, { track: { ...track, height: -1 } })).toBe(false);
    expect(ok(layout, { track: { ...track, gapMm: -1 } })).toBe(false);
    expect(ok(layout, { track: { ...track, floorY: NaN } })).toBe(false);
    expect(ok(layout, { track: { ...track, rects: [{ ...rect0, w: 0 }] } })).toBe(false);
    expect(ok(layout, { track: { ...track, rects: [{ ...rect0, x: -1 }] } })).toBe(false);
    expect(ok(layout, { track: { ...track, rects: [{ ...rect0, playerId: '' }] } })).toBe(false);
    expect(ok(layout, { track: { ...track, rects: [{ ...rect0, team: 0 }] } })).toBe(true); // extra keys are stripped
    expect(layout.parse({ track: { ...track, rects: [{ ...rect0, team: 0 }] } }).track.rects[0]).not.toHaveProperty('team');
  });
});

describe('chase:snap', () => {
  const withGhost = (g: Record<string, unknown>) => ({ ...chaseSnap, ghost: { ...chaseSnap.ghost, ...g } });

  it('round-trips the fixture and accepts null grace/crash', () => {
    expect(snapS.parse(JSON.parse(JSON.stringify(chaseSnap)))).toEqual(chaseSnap);
    expect(ok(snapS, { ...chaseSnap, graceSlot: null, crashedInto: 4, phase: 'over' })).toBe(true);
    expect(ok(snapS, { ...chaseSnap, obstacles: [] })).toBe(true);
  });

  it('caps obstacles at 64', () => {
    const o = { id: 1, kind: 'crate', x: 10 };
    expect(ok(snapS, { ...chaseSnap, obstacles: Array.from({ length: CHASE_LIMITS.maxObstacles }, () => o) })).toBe(true);
    expect(ok(snapS, { ...chaseSnap, obstacles: Array.from({ length: CHASE_LIMITS.maxObstacles + 1 }, () => o) })).toBe(false);
  });

  it('rejects bad fields', () => {
    expect(ok(snapS, { ...chaseSnap, phase: 'rally' })).toBe(false);
    expect(ok(snapS, { ...chaseSnap, tick: -1 })).toBe(false);
    expect(ok(snapS, { ...chaseSnap, speed: -1 })).toBe(false);
    expect(ok(snapS, { ...chaseSnap, distance: NaN })).toBe(false);
    expect(ok(snapS, { ...chaseSnap, best: -1 })).toBe(false);
    expect(ok(snapS, { ...chaseSnap, activeSlot: 4 })).toBe(false);
    expect(ok(snapS, { ...chaseSnap, activeSlot: -1 })).toBe(false);
    expect(ok(snapS, { ...chaseSnap, graceSlot: 4 })).toBe(false);
    expect(ok(snapS, { ...chaseSnap, graceSlot: undefined })).toBe(false);
    expect(ok(snapS, { ...chaseSnap, crashedInto: 1.5 })).toBe(false);
    expect(ok(snapS, { ...chaseSnap, obstacles: [{ id: 1, kind: 'ufo', x: 1 }] })).toBe(false);
    expect(ok(snapS, { ...chaseSnap, obstacles: [{ id: -1, kind: 'crate', x: 1 }] })).toBe(false);
    expect(ok(snapS, withGhost({ x: Infinity }))).toBe(false);
    expect(ok(snapS, withGhost({ state: 'fly' }))).toBe(false);
    expect(ok(snapS, withGhost({ stateTicks: 0.5 }))).toBe(false);
    expect(ok(snapS, withGhost({ fastFall: 'no' }))).toBe(false);
    const { best: _b, ...noBest } = chaseSnap;
    expect(ok(snapS, noBest)).toBe(false);
  });

  it('correctedFrom is optional, a whole tick, and round-trips', () => {
    expect(snapS.parse(chaseSnap)).not.toHaveProperty('correctedFrom');
    const c = { ...chaseSnap, correctedFrom: 3 };
    expect(snapS.parse(JSON.parse(JSON.stringify(c)))).toEqual(c);
    for (const bad of [-1, 1.5, NaN, '3', null]) expect(ok(snapS, { ...chaseSnap, correctedFrom: bad })).toBe(false);
  });
});

describe('chase:events', () => {
  it('accepts every event type and 1..64 events', () => {
    expect(events.parse({ tick: 1, events: allChaseEvents }).events).toEqual(allChaseEvents);
    const go = { type: 'go' };
    expect(ok(events, { tick: 1, events: Array.from({ length: CHASE_LIMITS.maxEvents }, () => go) })).toBe(true);
    expect(ok(events, { tick: 1, events: Array.from({ length: CHASE_LIMITS.maxEvents + 1 }, () => go) })).toBe(false);
    expect(ok(events, { tick: 1, events: [] })).toBe(false);
  });

  it('rejects unknown or malformed events', () => {
    for (const e of [
      { type: 'teleport' },
      { type: 'jump' },
      { type: 'handoff', from: 0, to: 4 },
      { type: 'crash', x: 1, obstacleId: 1, kind: 'ufo', slot: 0 },
      { type: 'crash', x: 1, obstacleId: 1, kind: 'bat' },
      { type: 'runEnd', distance: -5 },
      { type: 'countdown', secondsLeft: 1.5 },
      // a Slime Volley event is not a chase event
      { type: 'matchEnd', winner: 0, score: [5, 0] },
    ]) {
      expect(ok(events, { tick: 1, events: [e] }), JSON.stringify(e)).toBe(false);
    }
  });
});

describe('toChaseSnap', () => {
  const state = (ghostX: number, xs: number[]): ChaseState => ({
    track,
    tick: 10,
    phase: 'run',
    phaseTicks: 5,
    paused: false,
    rng: 123,
    ghost: { x: ghostX, y: 132, vy: 0, onGround: true, state: 'run', stateTicks: 3, fastFall: false },
    speed: 80,
    distance: ghostX,
    obstacles: xs.map((x, i) => ({ id: i, kind: 'crate', x })),
    nextObstacleId: xs.length,
    spawnedTo: 2000,
    activeSlot: 0,
    graceSlot: null,
    graceUntil: 0,
    crashedInto: null,
  });

  it('keeps obstacles from ghost.x - 40 mm on, nearest first, at most 64, and drops server-only fields', () => {
    const s = toChaseSnap(state(500, [100, 459.9, 460, 600]), 77, 900);
    expect(s.obstacles.map((o) => o.x)).toEqual([460, 600]);
    expect(snapS.safeParse(s).success).toBe(true);
    expect(s).not.toHaveProperty('rng');
    expect(s).not.toHaveProperty('track');
    expect(s).toMatchObject({ serverTime: 77, best: 900, tick: 10, activeSlot: 0 });

    const many = toChaseSnap(state(0, Array.from({ length: 100 }, (_, i) => i * 10)), 0, 0);
    expect(many.obstacles).toHaveLength(64);
    expect(many.obstacles[0]?.x).toBe(0);
    expect(snapS.safeParse(many).success).toBe(true);
  });
});
