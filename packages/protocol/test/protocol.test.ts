import { describe, expect, it } from 'vitest';
import type { Court, PlayerBody, SimEvent } from '@mobop/sim';
import {
  C2S,
  ERROR_CODES,
  autoTeam,
  toSnapPlayer,
  ROOM_CODE_ALPHABET,
  S2C,
  clientEventSchemas,
  clockPingAckSchema,
  roomCreateAckSchema,
  roomJoinAckSchema,
  serverEventSchemas,
  type Assert,
  type Mutual,
  type ServerToClientEvents,
} from '../src/index.js';
import { allChaseEvents, chaseSnap, track } from './chase-fixtures.js';
import { allBashEvents, arena, bashSnap } from './bash-fixtures.js';

const TOKEN = '0123456789abcdef0123456789abcdef';

const court: Court = {
  rects: [
    { playerId: 'p1', team: 0, x: 0, y: 0, w: 70, h: 150 },
    { playerId: 'p2', team: 1, x: 78, y: 0, w: 70, h: 150 },
  ],
  width: 148,
  height: 150,
  floorY: 132,
  netX: 74,
  netHalfWidth: 8,
  netTopY: 69,
  gapMm: 8,
};

const allEvents: SimEvent[] = [
  { type: 'hit', playerId: 'p1', team: 0, x: 10, y: 20, power: 1500, touch: 1 },
  { type: 'bump', playerId: 'p2', x: 90, y: 110 },
  { type: 'dash', playerId: 'p1', vx: -300, vy: -200 },
  { type: 'land', playerId: 'p1', x: 35 },
  { type: 'wall', x: 0, y: 30 },
  { type: 'net', x: 74, y: 80 },
  { type: 'cross', toTeam: 1 },
  { type: 'floor', x: 100, team: 1 },
  { type: 'point', scorer: 0, reason: 'floor', score: [1, 0] },
  { type: 'serve', team: 1 },
  { type: 'countdown', secondsLeft: 3 },
  { type: 'goldenPoint' },
  { type: 'matchEnd', winner: 0, score: [7, 3] },
];

/** One valid example payload per event, client → server. */
const clientSamples: { [K in keyof typeof clientEventSchemas]: unknown } = {
  'room:create': { name: 'Ana' },
  'room:join': { code: 'ABCD', name: 'Ben', seatToken: TOKEN },
  'room:leave': {},
  'player:device': { widthMm: 70.5, heightMm: 152, pxPerMm: 5.6 },
  'player:ready': { ready: true },
  'player:team': { team: 1 },
  'game:start': {},
  'game:placed': {},
  'input:flick': { touchX: 30, touchY: 100, vx: 800, vy: -1200, renderTick: 120 },
  'input:tap': { touchX: 30, touchY: 100, renderTick: 121 },
  'input:jump': { renderTick: 122 },
  'input:slide': { renderTick: 123 },
  'input:drive': { vx: 420.5, vy: -310, renderTick: 124.5 },
  'game:rematch': {},
  'game:lobby': {},
  'clock:ping': { t0: 12345.678 },
};

const serverSamples: { [K in keyof ServerToClientEvents]: unknown } = {
  'room:state': {
    code: 'WXYZ',
    gameId: 'slime-volley',
    phase: 'lobby',
    hostId: 'p1',
    players: [
      { id: 'p1', name: 'Ana', team: 0, ready: false, connected: true, placed: false, slot: 0, avatar: 'pip' },
      {
        id: 'p2',
        name: 'Ben',
        team: 1,
        ready: true,
        connected: false,
        placed: false,
        slot: 1,
        avatar: 'splash',
        device: { widthMm: 70, heightMm: 150, pxPerMm: 5.5 },
      },
    ],
    rematchVotes: ['p2'],
  },
  'game:layout': { court },
  'game:snap': {
    tick: 10,
    serverTime: 1000.5,
    phase: 'rally',
    phaseTicks: 0,
    paused: false,
    ball: { x: 1, y: 2, vx: 3, vy: -4 },
    ballAngle: -2.5,
    players: [
      { id: 'p1', team: 0, x: 35, y: 120, vx: 0, vy: 0, onGround: true, facing: 1, swinging: false },
      { id: 'p2', team: 1, x: 110, y: 90, vx: -200, vy: 150, onGround: false, facing: -1, swinging: true },
    ],
    score: [2, 3],
    serving: 1,
    touches: { team: null, count: 0 },
    clockTicks: 10000,
    goldenPoint: false,
    winner: null,
    mood: 'happy',
  },
  'game:events': { tick: 11, events: allEvents },
  'game:paused': { paused: true, waitingFor: ['p2'], secondsLeft: 29 },
  'chase:layout': { track },
  'chase:snap': chaseSnap,
  'chase:events': { tick: 401, events: allChaseEvents },
  'bash:layout': { arena },
  'bash:snap': bashSnap,
  'bash:events': { tick: 901, events: allBashEvents },
  error: { code: 'not_host', message: 'Only the host can start the game.' },
};

describe('event names', () => {
  it('cover every schema exactly once', () => {
    expect(Object.values(C2S).sort()).toEqual(Object.keys(clientEventSchemas).sort());
    expect(Object.values(S2C).sort()).toEqual(Object.keys(serverEventSchemas).sort());
  });

  it('room code alphabet excludes I, L, O', () => {
    expect(ROOM_CODE_ALPHABET).toHaveLength(23);
    expect(ROOM_CODE_ALPHABET).not.toMatch(/[ILO]/);
  });
});

describe('round trip', () => {
  for (const [event, schema] of Object.entries(clientEventSchemas)) {
    it(`client → server ${event}`, () => {
      const sample = clientSamples[event as keyof typeof clientSamples];
      const wire: unknown = JSON.parse(JSON.stringify(sample));
      expect(schema.parse(wire)).toEqual(sample);
    });
  }

  for (const [event, schema] of Object.entries(serverEventSchemas)) {
    it(`server → client ${event}`, () => {
      const sample = serverSamples[event as keyof typeof serverSamples];
      const wire: unknown = JSON.parse(JSON.stringify(sample));
      expect(schema.parse(wire)).toEqual(sample);
    });
  }

  it('acks', () => {
    const create = { ok: true, code: 'QRST', seatToken: TOKEN, playerId: 'p1' };
    expect(roomCreateAckSchema.parse(create)).toEqual(create);
    const joinOk = { ok: true, seatToken: TOKEN, playerId: 'p3' };
    expect(roomJoinAckSchema.parse(joinOk)).toEqual(joinOk);
    for (const error of ['not_found', 'full', 'in_game']) {
      expect(roomJoinAckSchema.parse({ ok: false, error })).toEqual({ ok: false, error });
    }
    const pong = { t0: 5, serverTime: 77.25, tick: 300 };
    expect(clockPingAckSchema.parse(pong)).toEqual(pong);
  });

  it('empty payloads accept a missing argument', () => {
    expect(clientEventSchemas['room:leave'].parse(undefined)).toEqual({});
    expect(clientEventSchemas['game:start'].parse(undefined)).toEqual({});
    expect(clientEventSchemas['game:lobby'].parse(undefined)).toEqual({});
  });

  it('trims names and upper-cases room codes', () => {
    expect(clientEventSchemas['room:create'].parse({ name: '  Zoë  ' })).toEqual({ name: 'Zoë' });
    expect(clientEventSchemas['room:join'].parse({ code: 'abcd', name: 'x' }).code).toBe('ABCD');
  });
});

describe('rejects malformed payloads', () => {
  const reject = (event: keyof typeof clientEventSchemas, payload: unknown) =>
    expect(clientEventSchemas[event].safeParse(payload).success, JSON.stringify(payload)).toBe(false);

  it('names', () => {
    reject('room:create', {});
    reject('room:create', { name: '' });
    reject('room:create', { name: '    ' });
    reject('room:create', { name: 'x'.repeat(17) });
    reject('room:create', { name: 'x'.repeat(100_000) });
    reject('room:create', { name: 42 });
    reject('room:create', { name: 'bad\u0000name' });
    reject('room:create', null);
    reject('room:create', 'Ana');
  });

  it('room codes', () => {
    for (const code of ['ABC', 'ABCDE', 'ABCI', 'LOLA', 'AB1D', 'AB D', '', 1234, null]) {
      reject('room:join', { code, name: 'Ana' });
    }
  });

  it('seat tokens', () => {
    for (const seatToken of ['short', TOKEN.toUpperCase(), `${TOKEN}0`, 'z'.repeat(32), 7]) {
      reject('room:join', { code: 'ABCD', name: 'Ana', seatToken });
    }
  });

  it('device sizes', () => {
    reject('player:device', { widthMm: 39, heightMm: 150, pxPerMm: 5 });
    reject('player:device', { widthMm: 201, heightMm: 150, pxPerMm: 5 });
    reject('player:device', { widthMm: 70, heightMm: 79, pxPerMm: 5 });
    reject('player:device', { widthMm: 70, heightMm: 301, pxPerMm: 5 });
    reject('player:device', { widthMm: 70, heightMm: 150, pxPerMm: 0 });
    reject('player:device', { widthMm: '70', heightMm: 150, pxPerMm: 5 });
    reject('player:device', { widthMm: 70, heightMm: 150 });
  });

  it('non-finite numbers', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      reject('input:flick', { touchX: bad, touchY: 1, vx: 1, vy: 1, renderTick: 1 });
      reject('input:flick', { touchX: 1, touchY: 1, vx: bad, vy: 1, renderTick: 1 });
      reject('input:tap', { touchX: 1, touchY: bad, renderTick: 1 });
      reject('player:device', { widthMm: bad, heightMm: 150, pxPerMm: 5 });
      reject('clock:ping', { t0: bad });
    }
  });

  it('input bounds and types', () => {
    reject('input:flick', { touchX: 1, touchY: 1, vx: 20_001, vy: 1, renderTick: 1 });
    reject('input:flick', { touchX: 1, touchY: 1, vx: 1, vy: -20_001, renderTick: 1 });
    reject('input:flick', { touchX: 5001, touchY: 1, vx: 1, vy: 1, renderTick: 1 });
    reject('input:flick', { touchX: 1, touchY: 1, vx: 1, vy: 1, renderTick: -1 });
    reject('input:flick', { touchX: 1, touchY: 1, vx: 1, vy: 1, renderTick: 1.5 });
    reject('input:flick', { touchX: 1, touchY: 1, vx: 1, renderTick: 1 });
    reject('input:tap', { touchX: '1', touchY: 1, renderTick: 1 });
  });

  it('booleans and teams', () => {
    reject('player:ready', { ready: 'yes' });
    reject('player:ready', { ready: 1 });
    reject('player:team', { team: 2 });
    reject('player:team', { team: 'coral' });
    reject('game:start', 'go');
    reject('game:start', null);
  });

  it('strips fields a client must not set', () => {
    const parsed = clientEventSchemas['input:flick'].parse({
      touchX: 1,
      touchY: 2,
      vx: 3,
      vy: 4,
      renderTick: 5,
      playerId: 'someone-else',
    });
    expect(parsed).not.toHaveProperty('playerId');
  });

  it('server messages', () => {
    const snap = serverSamples['game:snap'] as Record<string, unknown>;
    expect(serverEventSchemas['game:snap'].safeParse({ ...snap, ball: { x: NaN, y: 0, vx: 0, vy: 0 } }).success).toBe(false);
    expect(serverEventSchemas['game:snap'].safeParse({ ...snap, mood: 'grumpy' }).success).toBe(false);
    expect(serverEventSchemas['game:events'].safeParse({ tick: 1, events: [{ type: 'teleport' }] }).success).toBe(false);
    const fault = { type: 'point', scorer: 0, reason: 'fault', score: [1, 0] };
    expect(serverEventSchemas['game:events'].safeParse({ tick: 1, events: [fault] }).success).toBe(false);
    expect(serverEventSchemas['game:events'].safeParse({ tick: 1, events: [{ type: 'land', playerId: '', x: 1 }] }).success).toBe(false);
    expect(serverEventSchemas['game:layout'].safeParse({ court: { ...court, rects: [] } }).success).toBe(false);
    expect(roomJoinAckSchema.safeParse({ ok: false, error: 'nope' }).success).toBe(false);
  });
});

describe('snapshot players', () => {
  const snap = serverSamples['game:snap'] as { players: Record<string, unknown>[] } & Record<string, unknown>;
  const p0 = snap.players[0] as Record<string, unknown>;
  const parse = (players: unknown, extra: Record<string, unknown> = {}) =>
    serverEventSchemas['game:snap'].safeParse({ ...snap, ...extra, players }).success;

  it('accepts 0..4 players and rejects more', () => {
    expect(parse([])).toBe(true);
    expect(parse([p0, p0, p0, p0])).toBe(true);
    expect(parse([p0, p0, p0, p0, p0])).toBe(false);
  });

  it('rejects bad player fields', () => {
    for (const bad of [NaN, Infinity, -Infinity, '1']) {
      expect(parse([{ ...p0, x: bad }])).toBe(false);
      expect(parse([{ ...p0, vy: bad }])).toBe(false);
    }
    expect(parse([{ ...p0, facing: 0 }])).toBe(false);
    expect(parse([{ ...p0, facing: 2 }])).toBe(false);
    expect(parse([{ ...p0, team: 2 }])).toBe(false);
    expect(parse([{ ...p0, swinging: 1 }])).toBe(false);
    expect(parse([{ ...p0, onGround: undefined }])).toBe(false);
    expect(parse([{ ...p0, id: '' }])).toBe(false);
  });

  it('requires a finite ballAngle', () => {
    expect(parse(snap.players, { ballAngle: NaN })).toBe(false);
    expect(parse(snap.players, { ballAngle: undefined })).toBe(false);
  });

  it('toSnapPlayer derives swinging from swingUntil', () => {
    const body: PlayerBody = {
      id: 'p1',
      team: 0,
      x: 1,
      y: 2,
      vx: 3,
      vy: 4,
      onGround: false,
      facing: -1,
      swingUntil: 100,
      swingDirX: 0.6,
      swingDirY: -0.8,
      swingPower: 0.5,
      noBumpUntil: 0,
      airBoostsLeft: 1,
    };
    expect(toSnapPlayer(body, 99)).toEqual({ id: 'p1', team: 0, x: 1, y: 2, vx: 3, vy: 4, onGround: false, facing: -1, swinging: true });
    expect(toSnapPlayer(body, 100).swinging).toBe(false);
    expect(toSnapPlayer({ ...body, swingUntil: 0 }, 0).swinging).toBe(false);
  });
});

describe('automatic teams', () => {
  const teams = (n: number) => Array.from({ length: n }, (_, i) => autoTeam(i, n));
  it('follows the player-count table', () => {
    expect(teams(1)).toEqual([0]);
    expect(teams(2)).toEqual([0, 1]);
    expect(teams(3)).toEqual([0, 1, 1]);
    expect(teams(4)).toEqual([0, 0, 1, 1]);
  });
  it('lists teams_auto as an error code', () => {
    expect(ERROR_CODES).toContain('teams_auto');
  });
});

describe('type helpers', () => {
  it('Mutual detects mismatches', () => {
    type Good = Assert<Mutual<{ a: 1 }, { a: 1 }>>;
    // @ts-expect-error different shapes must fail the assertion
    type Bad = Assert<Mutual<{ a: 1 }, { a: 2 }>>;
    const good: Good = true;
    expect(good).toBe(true);
    expect(null as Bad | null).toBeNull();
  });
});
