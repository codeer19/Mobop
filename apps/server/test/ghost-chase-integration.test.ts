/**
 * Ghost Chase over real Socket.IO connections (fake chase sim): create with gameId, join by code,
 * start, relay inputs with the bound player id, run end, rematch, pause/resume and late joins.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chaseEventsSchema, chaseLayoutSchema, chaseSnapSchema, roomStateSchema } from '@mobop/protocol';
import { silentLogger } from '../src/deps.js';
import { startGameServer, type GameServer } from '../src/game-server.js';
import { TestClient } from './helpers/client.js';
import { createFakeChaseSim, type FakeChaseSim } from './helpers/fake-chase-sim.js';
import { createFakeSim } from './helpers/fake-sim.js';

const PHONE = { widthMm: 70, heightMm: 150, pxPerMm: 5.6 };
const HOLD_MS = 800;

let server: GameServer;
let url: string;
let chase: FakeChaseSim;
const clients: TestClient[] = [];
const ids: Record<string, string> = {};
const tokens: Record<string, string> = {};
let code = '';
let A: TestClient, B: TestClient;

async function client(): Promise<TestClient> {
  const c = new TestClient(url);
  clients.push(c);
  await c.connected();
  return c;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Raw = { emit(e: string, p: unknown): void };

beforeAll(async () => {
  chase = createFakeChaseSim();
  server = await startGameServer({
    port: 0,
    host: '127.0.0.1',
    sim: createFakeSim(),
    chaseSim: chase,
    log: silentLogger,
    holdMs: HOLD_MS,
    clientDist: null,
  });
  url = `http://127.0.0.1:${server.port}`;
});

afterAll(async () => {
  for (const c of clients) c.close();
  await server.close();
});

describe('room:create gameId', () => {
  it('without a gameId creates a Slime Volley room', async () => {
    const c = await client();
    const r = await c.socket.emitWithAck('room:create', { name: 'Old' });
    const st = await c.waitFor('room:state', (s) => s.code === r.code);
    expect(st.gameId).toBe('slime-volley');
    expect(server.rooms.get(r.code)?.gameId).toBe('slime-volley');
    c.close();
  });

  it('rejects an unknown gameId as invalid_payload', async () => {
    const c = await client();
    (c.socket as unknown as Raw).emit('room:create', { name: 'X', gameId: 'pong' });
    const err = await c.waitFor('error', (e) => e.code === 'invalid_payload');
    expect(err.message).toContain('room:create');
    c.close();
  });
});

describe('Ghost Chase over sockets', () => {
  it('creates a ghost-chase room; a join by code lands in it', async () => {
    A = await client();
    const created = await A.socket.emitWithAck('room:create', { name: 'Ana', gameId: 'ghost-chase' });
    code = created.code;
    ids.A = created.playerId;
    B = await client();
    const j = await B.socket.emitWithAck('room:join', { code, name: 'Ben' });
    if (!j.ok) throw new Error(j.error);
    ids.B = j.playerId;
    tokens.B = j.seatToken;
    const st = await B.waitFor('room:state', (s) => s.players.length === 2);
    expect(roomStateSchema.parse(st)).toEqual(st);
    expect(st.gameId).toBe('ghost-chase');
    expect(st.players.map((p) => [p.id, p.team, p.slot, p.avatar])).toEqual([
      [ids.A, 0, 0, 'pip'],
      [ids.B, 0, 1, 'splash'],
    ]);
  });

  it('start → chase:layout → placed → playing with chase:snap at ~30 Hz', async () => {
    for (const c of [A, B]) {
      c.socket.emit('player:device', PHONE);
      c.socket.emit('player:ready', { ready: true });
    }
    await A.waitFor('room:state', (s) => s.players.every((p) => p.ready && p.device));
    A.socket.emit('game:start');
    const layouts = await Promise.all([A, B].map((c) => c.waitFor('chase:layout')));
    for (const l of layouts) {
      expect(chaseLayoutSchema.parse(l)).toEqual(l);
      expect(l.track.rects.map((r) => r.playerId)).toEqual([ids.A, ids.B]);
    }
    expect(A.all('game:layout')).toHaveLength(0);
    for (const c of [A, B]) c.socket.emit('game:placed');
    await Promise.all([A, B].map((c) => c.waitFor('room:state', (s) => s.phase === 'playing')));
    const before = B.all('chase:snap').length;
    await sleep(1000);
    const n = B.all('chase:snap').length - before;
    expect(n).toBeGreaterThan(24);
    expect(n).toBeLessThan(36);
    const last = B.last('chase:snap')!;
    expect(chaseSnapSchema.parse(last)).toEqual(last);
    expect(A.all('game:snap')).toHaveLength(0);
  });

  it('forwards jump/slide with the bound player id (a forged one is ignored)', async () => {
    const t0 = performance.now();
    // renderTick far ahead = "now" (no rewind; the fake records every replayed intent, see lag-compensation tests).
    (B.socket as unknown as Raw).emit('input:jump', { renderTick: 1e9, playerId: ids.A });
    const ev = await B.waitFor('chase:events', (e) => e.events.some((x) => x.type === 'jump'), 2000);
    console.log(`[measure] input:jump → chase:events RTT ${(performance.now() - t0).toFixed(2)} ms`);
    expect(chaseEventsSchema.parse(ev)).toEqual(ev);
    A.socket.emit('input:slide', { renderTick: 1e9 });
    await A.waitFor('chase:events', (e) => e.events.some((x) => x.type === 'slide'), 2000);
    expect(chase.intents).toEqual([
      { kind: 'jump', playerId: ids.B },
      { kind: 'slide', playerId: ids.A },
    ]);
    // Slime Volley inputs are accepted by the schema but dropped by a chase room.
    A.socket.emit('input:tap', { touchX: 1, touchY: 1, renderTick: 1 });
    (A.socket as unknown as Raw).emit('input:jump', { renderTick: -1 });
    await A.waitFor('error', (e) => e.code === 'invalid_payload', 2000);
    await sleep(100);
    expect(chase.intents).toHaveLength(2);
  });

  it('rate-limits jump/slide floods per socket (shared input bucket)', async () => {
    const mine = () => chase.intents.filter((i) => i.playerId === ids.B).length;
    const before = mine();
    // A renderTick far ahead is clamped to "now": no rewind, so the fake records each intent once.
    for (let i = 0; i < 100; i++) B.socket.emit(i % 2 ? 'input:slide' : 'input:jump', { renderTick: 1e9 });
    await sleep(300);
    const accepted = mine() - before;
    expect(accepted).toBeGreaterThan(0);
    expect(accepted).toBeLessThanOrEqual(40);
    await sleep(1100); // refill the bucket for the following tests
  });

  it('rejects a late join with in_game', async () => {
    const C = await client();
    expect(await C.socket.emitWithAck('room:join', { code, name: 'Cy' })).toEqual({ ok: false, error: 'in_game' });
    C.close();
  });

  it('pauses on a disconnect and resumes on reconnect with layout + snap catch-up', async () => {
    B.close();
    await A.waitFor('game:paused', (p) => p.paused && p.waitingFor.includes(ids.B!), 2000, { onlyNew: true });
    const B2 = await client();
    const r = await B2.socket.emitWithAck('room:join', { code, name: 'Ben', seatToken: tokens.B! });
    expect(r).toEqual({ ok: true, playerId: ids.B, seatToken: tokens.B });
    await A.waitFor('game:paused', (p) => !p.paused, 2000, { onlyNew: true });
    await B2.waitFor('chase:layout');
    await B2.waitFor('chase:snap');
    B = B2;
  });

  it('a run end goes to results; a rematch restarts the run at tick 0 with the best kept', async () => {
    const tick = A.last('chase:snap')?.tick ?? 0;
    chase.runEndAtTick = tick + 10;
    const st = await A.waitFor('room:state', (s) => s.phase === 'results', 3000, { onlyNew: true });
    expect(st.gameId).toBe('ghost-chase');
    const final = A.last('chase:snap')!;
    expect(final.phase).toBe('over');
    expect(final.best).toBe(final.distance);
    chase.runEndAtTick = Infinity;
    A.socket.emit('game:rematch');
    B.socket.emit('game:rematch');
    await A.waitFor('room:state', (s) => s.phase === 'playing', 2000, { onlyNew: true });
    const fresh = await A.waitFor('chase:snap', (s) => s.tick < 5, 2000, { onlyNew: true });
    expect(fresh.best).toBe(final.best);
    expect(fresh.distance).toBeLessThan(final.distance);
  });

  it('a leave mid-run sends the room back to the lobby', async () => {
    B.socket.emit('room:leave');
    const st = await A.waitFor('room:state', (s) => s.phase === 'lobby', 2000, { onlyNew: true });
    expect(st.players.map((p) => p.id)).toEqual([ids.A]);
    expect(server.rooms.get(code)?.isLoopRunning).toBe(false);
  });
});
