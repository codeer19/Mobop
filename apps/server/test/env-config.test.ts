/** QA-10: HOLD_MS / POINTS_TO_WIN / MATCH_SECONDS env overrides and their plumbing into createMatch. */
import { afterAll, describe, expect, it } from 'vitest';
import { POINTS_TO_WIN, TICK_HZ, type MatchOptions } from '@mobop/sim';
import { cryptoRandom, realSim, silentLogger, type SimApi } from '../src/deps.js';
import { matchConfig, parseEnvOverrides } from '../src/env-config.js';
import { startGameServer, type GameServer } from '../src/game-server.js';
import { Room, type MatchOverrides } from '../src/room.js';
import { createFakeSim } from './helpers/fake-sim.js';
import { ManualTime } from './helpers/manual-time.js';
import { RecordingSink } from './helpers/recording-sink.js';
import { TestClient } from './helpers/client.js';

describe('parseEnvOverrides', () => {
  it('returns nothing when the variables are unset or empty', () => {
    expect(parseEnvOverrides({})).toEqual({ overrides: {}, errors: [] });
    expect(parseEnvOverrides({ HOLD_MS: '', POINTS_TO_WIN: '  ' })).toEqual({ overrides: {}, errors: [] });
  });

  it('parses valid integers', () => {
    expect(parseEnvOverrides({ HOLD_MS: '3000', POINTS_TO_WIN: '2', MATCH_SECONDS: ' 20 ' })).toEqual({
      overrides: { holdMs: 3000, match: { pointsToWin: 2, matchSeconds: 20 } },
      errors: [],
    });
    expect(parseEnvOverrides({ POINTS_TO_WIN: '3' }).overrides).toEqual({ match: { pointsToWin: 3 } });
  });

  it('rejects non-integers and out-of-range values with a message and keeps the default', () => {
    const r = parseEnvOverrides({ HOLD_MS: '3e3', POINTS_TO_WIN: '0', MATCH_SECONDS: '-5' });
    expect(r.overrides).toEqual({});
    expect(r.errors).toHaveLength(3);
    expect(r.errors[0]).toContain('HOLD_MS');
    expect(parseEnvOverrides({ HOLD_MS: '1.5' }).errors).toHaveLength(1);
    expect(parseEnvOverrides({ HOLD_MS: '999' }).errors).toHaveLength(1);
    expect(parseEnvOverrides({ MATCH_SECONDS: '99999' }).errors).toHaveLength(1);
    expect(parseEnvOverrides({ POINTS_TO_WIN: 'seven' }).errors).toHaveLength(1);
  });
});

/** A fake sim that records the options of every createMatch call. */
function recordingSim(): { api: SimApi; calls: MatchOptions[] } {
  const fake = createFakeSim();
  const calls: MatchOptions[] = [];
  return {
    calls,
    api: {
      ...fake,
      createMatch: (court, opts) => {
        calls.push(opts);
        return fake.createMatch(court, opts);
      },
    },
  };
}

function playRoom(match?: MatchOverrides): MatchOptions[] {
  const time = new ManualTime();
  const { api, calls } = recordingSim();
  const room = new Room('ABCD', {
    sim: api,
    now: time.now,
    serverTime: time.now,
    timers: time,
    random: cryptoRandom,
    log: silentLogger,
    sink: new RecordingSink(),
    holdMs: 30_000,
    gapMm: 8,
    ...(match ? { match } : {}),
  });
  const ids: string[] = [];
  for (const n of ['Ana', 'Ben']) {
    const r = room.join(n);
    if (!r.ok) throw new Error('join');
    ids.push(r.playerId);
  }
  for (const id of ids) {
    room.setDevice(id, { widthMm: 70, heightMm: 150, pxPerMm: 5.6 });
    room.setReady(id, true);
  }
  expect(room.start(ids[0]!)).toBe(true);
  for (const id of ids) room.placed(id);
  expect(room.phase).toBe('playing');
  room.dispose();
  return calls;
}

describe('matchConfig (server defaults, v2 rules)', () => {
  it('defaults to the sim POINTS_TO_WIN and no time limit', () => {
    expect(matchConfig({})).toEqual({ pointsToWin: POINTS_TO_WIN });
    expect(POINTS_TO_WIN).toBe(5);
  });
  it('uses the env overrides when set', () => {
    expect(matchConfig({ match: { pointsToWin: 3 } })).toEqual({ pointsToWin: 3 });
    expect(matchConfig({ match: { matchSeconds: 60 } })).toEqual({ pointsToWin: POINTS_TO_WIN, matchSeconds: 60 });
  });
});

describe('match overrides reach createMatch', () => {
  it('passes only the seed by default (sim defaults apply)', () => {
    const calls = playRoom();
    expect(calls).toHaveLength(1);
    expect(Object.keys(calls[0]!)).toEqual(['seed']);
  });

  it('passes pointsToWin and matchSeconds when configured', () => {
    const calls = playRoom({ pointsToWin: 2, matchSeconds: 20 });
    expect(calls[0]).toMatchObject({ pointsToWin: 2, matchSeconds: 20 });
    expect(typeof calls[0]?.seed).toBe('number');
  });

  it('passes a single override without inventing the other', () => {
    const calls = playRoom({ matchSeconds: 45 });
    expect(calls[0]).toMatchObject({ matchSeconds: 45 });
    expect(calls[0]).not.toHaveProperty('pointsToWin');
  });
});

describe('startGameServer({ match }) with the real sim', () => {
  let server: GameServer | null = null;
  const clients: TestClient[] = [];
  afterAll(async () => {
    for (const c of clients) c.close();
    await server?.close();
  });

  it('every room starts with the configured clock', { timeout: 15_000 }, async () => {
    server = await startGameServer({
      port: 0,
      host: '127.0.0.1',
      sim: realSim,
      log: silentLogger,
      clientDist: null,
      match: { pointsToWin: 2, matchSeconds: 20 },
    });
    const url = `http://127.0.0.1:${server.port}`;
    const A = new TestClient(url);
    const B = new TestClient(url);
    clients.push(A, B);
    await Promise.all([A.connected(), B.connected()]);
    const created = await A.socket.emitWithAck('room:create', { name: 'Ana' });
    const joined = await B.socket.emitWithAck('room:join', { code: created.code, name: 'Ben' });
    expect(joined.ok).toBe(true);
    for (const c of [A, B]) {
      c.socket.emit('player:device', { widthMm: 70, heightMm: 150, pxPerMm: 5.6 });
      c.socket.emit('player:ready', { ready: true });
    }
    await A.waitFor('room:state', (s) => s.players.length === 2 && s.players.every((p) => p.ready && p.device));
    A.socket.emit('game:start');
    await A.waitFor('game:layout');
    A.socket.emit('game:placed');
    B.socket.emit('game:placed');
    const snap = await A.waitFor('game:snap');
    expect(snap.clockTicks).toBe(20 * TICK_HZ);
  });
});

describe('BASH_SECONDS / BASH_LIVES (Bumper Bash)', () => {
  it('parses in-range integers into overrides.bash and leaves the Slime Volley match alone', () => {
    expect(parseEnvOverrides({ BASH_SECONDS: '20', BASH_LIVES: '3' })).toEqual({
      overrides: { bash: { matchSeconds: 20, lives: 3 } },
      errors: [],
    });
    expect(parseEnvOverrides({ BASH_LIVES: '1' }).overrides).toEqual({ bash: { lives: 1 } });
    expect(parseEnvOverrides({ MATCH_SECONDS: '30' }).overrides).toEqual({ match: { matchSeconds: 30 } });
  });

  it('reports and ignores bad values', () => {
    const r = parseEnvOverrides({ BASH_SECONDS: '2', BASH_LIVES: 'x' });
    expect(r.overrides).toEqual({});
    expect(r.errors).toHaveLength(2);
    expect(parseEnvOverrides({ BASH_LIVES: '10' }).errors).toHaveLength(1);
  });
});
