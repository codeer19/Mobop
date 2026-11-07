/**
 * Multi-client integration test: real Socket.IO server on an ephemeral port, real socket.io-client
 * connections, fake sim (so it runs before @mobop/sim is implemented). Measures snapshot rate and latency.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { roomStateSchema, gameSnapSchema, type RoomState } from '@mobop/protocol';
import { silentLogger } from '../src/deps.js';
import { startGameServer, type GameServer } from '../src/game-server.js';
import { TestClient } from './helpers/client.js';
import { createFakeSim, type FakeSim } from './helpers/fake-sim.js';

const HOLD_MS = 600;
const PHONE = { widthMm: 70, heightMm: 150, pxPerMm: 5.6 };

let server: GameServer;
let url: string;
let sim: FakeSim;
const clients: TestClient[] = [];
const ids: Record<string, string> = {};
const tokens: Record<string, string> = {};
let code = '';
let A: TestClient, B: TestClient, C: TestClient, D: TestClient;

async function client(): Promise<TestClient> {
  const c = new TestClient(url);
  clients.push(c);
  await c.connected();
  return c;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pct = (xs: number[], p: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]!;
};
const fmt = (n: number) => n.toFixed(2);

beforeAll(async () => {
  sim = createFakeSim();
  server = await startGameServer({ port: 0, host: '127.0.0.1', sim, log: silentLogger, holdMs: HOLD_MS });
  url = `http://127.0.0.1:${server.port}`;
});

afterAll(async () => {
  for (const c of clients) c.close();
  await server.close();
});

describe('multi-client match flow', () => {
  it('serves GET /health', async () => {
    const res = await fetch(`${url}/health`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ok');
  });

  it('creates a room, seats 3 more players and rejects a 5th', async () => {
    A = await client();
    const created = await A.socket.emitWithAck('room:create', { name: 'Ana' });
    expect(created.ok).toBe(true);
    expect(created.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/);
    code = created.code;
    ids.A = created.playerId;
    tokens.A = created.seatToken;

    B = await client();
    C = await client();
    D = await client();
    for (const [name, c] of [['B', B], ['C', C], ['D', D]] as const) {
      const r = await c.socket.emitWithAck('room:join', { code: code.toLowerCase(), name });
      if (!r.ok) throw new Error(r.error);
      ids[name] = r.playerId;
      tokens[name] = r.seatToken;
    }
    const st = await A.waitFor('room:state', (s) => s.players.length === 4);
    expect(roomStateSchema.parse(st)).toEqual(st);
    expect(st.hostId).toBe(ids.A);
    expect(st.players.map((p) => p.avatar)).toEqual(['pip', 'zest', 'splash', 'jam']);

    const E = await client();
    expect(await E.socket.emitWithAck('room:join', { code, name: 'Eve' })).toEqual({ ok: false, error: 'full' });
    expect(await E.socket.emitWithAck('room:join', { code: 'ZZZZ', name: 'Eve' })).toEqual({
      ok: false,
      error: 'not_found',
    });
    E.close();
  });

  it('assigns 2v2 teams by join order and rejects player:team with teams_auto', async () => {
    const st = A.last('room:state') as RoomState;
    expect(st.players.map((p) => [p.id, p.team, p.slot])).toEqual([
      [ids.A, 0, 0],
      [ids.B, 0, 1],
      [ids.C, 1, 2],
      [ids.D, 1, 3],
    ]);
    B.socket.emit('player:team', { team: 1 });
    const err = await B.waitFor('error', (e) => e.code === 'teams_auto', 2000, { onlyNew: true });
    expect(err.message).toMatch(/automatic/i);
  });

  it('drops invalid payloads with an error', async () => {
    (A.socket as unknown as { emit(e: string, p: unknown): void }).emit('player:ready', { ready: 'yes' });
    const err = await A.waitFor('error', (e) => e.code === 'invalid_payload');
    expect(err.message).toContain('player:ready');
  });

  it('readies everyone, starts, sends the layout, and starts the match once all are placed', async () => {
    for (const c of [A, B, C, D]) {
      c.socket.emit('player:device', PHONE);
      c.socket.emit('player:ready', { ready: true });
    }
    await A.waitFor('room:state', (s) => s.players.every((p) => p.ready && p.device));
    A.socket.emit('game:start');
    const layouts = await Promise.all([A, B, C, D].map((c) => c.waitFor('game:layout')));
    for (const l of layouts) {
      expect(l.court.rects.map((r) => r.playerId)).toEqual([ids.A, ids.B, ids.C, ids.D]);
      expect(l.court.rects.map((r) => r.team)).toEqual([0, 0, 1, 1]);
    }

    for (const c of [A, B, C, D]) c.socket.emit('game:placed');
    await Promise.all([A, B, C, D].map((c) => c.waitFor('room:state', (s) => s.phase === 'playing')));
  });

  it('streams snapshots at ~30 Hz', async () => {
    await sleep(300);
    const start = performance.now();
    const before = A.received.length;
    await sleep(2000);
    const window = A.received.slice(before).filter((r) => r.event === 'game:snap');
    const elapsed = (performance.now() - start) / 1000;
    const rate = window.length / elapsed;
    const gaps = window.slice(1).map((r, i) => r.at - window[i]!.at);
    console.log(
      `[measure] snapshot rate ${fmt(rate)} Hz over ${fmt(elapsed)} s; inter-arrival median ${fmt(pct(gaps, 50))} ms, p95 ${fmt(pct(gaps, 95))} ms, max ${fmt(Math.max(...gaps))} ms`,
    );
    expect(rate).toBeGreaterThan(27);
    expect(rate).toBeLessThan(33);
    const snaps = A.all('game:snap');
    expect(gameSnapSchema.parse(snaps.at(-1))).toEqual(snaps.at(-1));
    expect(snaps.at(-1)?.players.map((p) => [p.id, p.team])).toEqual([
      [ids.A, 0],
      [ids.B, 0],
      [ids.C, 1],
      [ids.D, 1],
    ]);
    expect(typeof snaps.at(-1)?.ballAngle).toBe('number');
    const ticks = snaps.map((s) => s.tick);
    expect(ticks.every((t, i) => i === 0 || t > ticks[i - 1]!)).toBe(true);
  });

  it('answers clock:ping with monotonic server time and the current tick', async () => {
    const rtts: number[] = [];
    let lastServerTime = -1;
    for (let i = 0; i < 30; i++) {
      const t0 = performance.now();
      const pong = await A.socket.emitWithAck('clock:ping', { t0 });
      rtts.push(performance.now() - t0);
      expect(pong.t0).toBe(t0);
      expect(pong.serverTime).toBeGreaterThan(lastServerTime);
      expect(pong.tick).toBeGreaterThan(0);
      lastServerTime = pong.serverTime;
      await sleep(40);
    }
    console.log(`[measure] clock:ping RTT median ${fmt(pct(rtts, 50))} ms, p95 ${fmt(pct(rtts, 95))} ms, max ${fmt(Math.max(...rtts))} ms`);
    expect(pct(rtts, 50)).toBeLessThan(50);
  });

  it('routes flicks with the server-side player id (ignores a forged one) and measures input → event latency', async () => {
    const lat: number[] = [];
    for (let i = 0; i < 20; i++) {
      const touchX = 1000 + i;
      const t0 = performance.now();
      (B.socket as unknown as { emit(e: string, p: unknown): void }).emit('input:flick', {
        touchX,
        touchY: 50,
        vx: 100,
        vy: -900,
        renderTick: 1,
        playerId: ids.A, // forged; must be ignored
      });
      const ev = await B.waitFor('game:events', (e) => e.events.some((x) => x.type === 'hit' && x.x === touchX), 2000, {
        onlyNew: true,
      });
      lat.push(performance.now() - t0);
      const hit = ev.events.find((x) => x.type === 'hit');
      expect(hit).toMatchObject({ playerId: ids.B });
      await sleep(60);
    }
    console.log(`[measure] input:flick → game:events RTT median ${fmt(pct(lat, 50))} ms, p95 ${fmt(pct(lat, 95))} ms, max ${fmt(Math.max(...lat))} ms`);
    expect(sim.intents.filter((i) => i.playerId === ids.A)).toHaveLength(0);
  });

  it('rate-limits input floods to ~30 events/s per socket', async () => {
    const before = sim.intents.filter((i) => i.playerId === ids.C).length;
    for (let i = 0; i < 100; i++) C.socket.emit('input:tap', { touchX: 1, touchY: 1, renderTick: 1 });
    await sleep(300);
    const accepted = sim.intents.filter((i) => i.playerId === ids.C).length - before;
    expect(accepted).toBeGreaterThan(0);
    expect(accepted).toBeLessThanOrEqual(40);
  });

  it('pauses on a disconnect and restores the same slot and team on reconnect with the seat token', async () => {
    const stBefore = A.last('room:state') as RoomState;
    const cBefore = stBefore.players.find((p) => p.id === ids.C)!;
    C.close();
    const paused = await A.waitFor('game:paused', (p) => p.paused, 2000, { onlyNew: true });
    expect(paused.waitingFor).toEqual([ids.C]);
    expect(paused.secondsLeft).toBe(1);
    await A.waitFor('game:snap', (s) => s.paused, 1000, { onlyNew: true });

    const C2 = await client();
    const r = await C2.socket.emitWithAck('room:join', { code, name: 'C', seatToken: tokens.C! });
    expect(r).toEqual({ ok: true, playerId: ids.C, seatToken: tokens.C });
    await A.waitFor('game:paused', (p) => !p.paused, 2000);
    const st = await C2.waitFor('room:state', (s) => s.players.some((p) => p.id === ids.C && p.connected));
    const cAfter = st.players.find((p) => p.id === ids.C)!;
    expect([cAfter.slot, cAfter.team, cAfter.avatar]).toEqual([cBefore.slot, cBefore.team, cBefore.avatar]);
    expect(st.phase).toBe('playing');
    await C2.waitFor('game:layout');
    await C2.waitFor('game:snap', (s) => !s.paused);
    C = C2;
  });

  it('returns the room to the lobby when a held seat expires', async () => {
    D.close();
    await A.waitFor('game:paused', (p) => p.paused && p.waitingFor.includes(ids.D!), 2000, { onlyNew: true });
    const st = await A.waitFor('room:state', (s) => s.phase === 'lobby', HOLD_MS + 2000, { onlyNew: true });
    expect(st.players.map((p) => p.id).sort()).toEqual([ids.A, ids.B, ids.C].sort());
    expect(st.players.every((p) => !p.ready)).toBe(true);
    expect(server.rooms.get(code)?.isLoopRunning).toBe(false);
  });
});

describe('game:lobby over the socket', () => {
  it('rejects Back to Lobby in the lobby, accepts it while arranging and keeps seats', async () => {
    A.socket.emit('game:lobby');
    const err = await A.waitFor('error', (e) => e.code === 'wrong_phase', 2000, { onlyNew: true });
    expect(err.message).toMatch(/lobby/i);

    for (const c of [A, B, C]) c.socket.emit('player:ready', { ready: true });
    await A.waitFor('room:state', (s) => s.players.length === 3 && s.players.every((p) => p.ready), 2000);
    A.socket.emit('game:start');
    await A.waitFor('room:state', (s) => s.phase === 'arranging', 2000, { onlyNew: true });
    B.socket.emit('game:placed');
    await A.waitFor('room:state', (s) => s.players.some((p) => p.placed), 2000, { onlyNew: true });

    B.socket.emit('game:lobby');
    const st = await C.waitFor('room:state', (s) => s.phase === 'lobby', 2000, { onlyNew: true });
    expect(st.players.map((p) => p.id).sort()).toEqual([ids.A, ids.B, ids.C].sort());
    expect(st.players.every((p) => !p.ready && !p.placed)).toBe(true);
  });
});
