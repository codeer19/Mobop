/**
 * Bumper Bash over real Socket.IO connections (fake bash sim): create with gameId, join by code,
 * start, drive with the bound player id, validation, rate limit, pause/resume, match end, rematch, leave.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bashEventsSchema, bashLayoutSchema, bashSnapSchema, roomStateSchema } from '@mobop/protocol';
import { silentLogger } from '../src/deps.js';
import { startGameServer, type GameServer } from '../src/game-server.js';
import { TestClient } from './helpers/client.js';
import { createFakeBashSim, type FakeBashSim } from './helpers/fake-bash-sim.js';
import { createFakeSim } from './helpers/fake-sim.js';

const PHONE = { widthMm: 70, heightMm: 150, pxPerMm: 5.6 };
const HOLD_MS = 800;

let server: GameServer;
let url: string;
let bash: FakeBashSim;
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
  bash = createFakeBashSim();
  server = await startGameServer({
    port: 0,
    host: '127.0.0.1',
    sim: createFakeSim(),
    bashSim: bash,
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

describe('Bumper Bash over sockets', () => {
  it('creates a bumper-bash room; a join by code lands in it', async () => {
    A = await client();
    const created = await A.socket.emitWithAck('room:create', { name: 'Ana', gameId: 'bumper-bash' });
    code = created.code;
    ids.A = created.playerId;
    expect(server.rooms.get(code)?.gameId).toBe('bumper-bash');
    B = await client();
    const j = await B.socket.emitWithAck('room:join', { code, name: 'Ben' });
    if (!j.ok) throw new Error(j.error);
    ids.B = j.playerId;
    tokens.B = j.seatToken;
    const st = await B.waitFor('room:state', (s) => s.players.length === 2);
    expect(roomStateSchema.parse(st)).toEqual(st);
    expect(st.gameId).toBe('bumper-bash');
    expect(st.players.map((p) => [p.id, p.team, p.slot, p.avatar])).toEqual([
      [ids.A, 0, 0, 'pip'],
      [ids.B, 0, 1, 'splash'],
    ]);
  });

  it('start → bash:layout → placed → playing with bash:snap at ~30 Hz', async () => {
    for (const c of [A, B]) {
      c.socket.emit('player:device', PHONE);
      c.socket.emit('player:ready', { ready: true });
    }
    await A.waitFor('room:state', (s) => s.players.every((p) => p.ready && p.device));
    A.socket.emit('game:start');
    const layouts = await Promise.all([A, B].map((c) => c.waitFor('bash:layout')));
    for (const l of layouts) {
      expect(bashLayoutSchema.parse(l)).toEqual(l);
      expect(l.arena.rects.map((r) => r.playerId)).toEqual([ids.A, ids.B]);
    }
    expect(A.all('game:layout')).toHaveLength(0);
    expect(A.all('chase:layout')).toHaveLength(0);
    for (const c of [A, B]) c.socket.emit('game:placed');
    await Promise.all([A, B].map((c) => c.waitFor('room:state', (s) => s.phase === 'playing')));
    const before = B.all('bash:snap').length;
    await sleep(1000);
    const n = B.all('bash:snap').length - before;
    expect(n).toBeGreaterThan(24);
    expect(n).toBeLessThan(36);
    const last = B.last('bash:snap')!;
    expect(bashSnapSchema.parse(last)).toEqual(last);
    expect(last.cars.map((c) => [c.playerId, c.colour])).toEqual([
      [ids.A, 'red'],
      [ids.B, 'blue'],
    ]);
    expect(A.all('game:snap')).toHaveLength(0);
    expect(A.all('chase:snap')).toHaveLength(0);
  });

  it('forwards input:drive with the bound player id (a forged one is ignored) and measures RTT', async () => {
    const t0 = performance.now();
    (B.socket as unknown as Raw).emit('input:drive', { vx: 250, vy: -80, renderTick: 3.5, playerId: ids.A });
    const ev = await B.waitFor('bash:events', (e) => e.events.some((x) => x.type === 'drive'), 2000);
    console.log(`[measure] input:drive → bash:events RTT ${(performance.now() - t0).toFixed(2)} ms`);
    expect(bashEventsSchema.parse(ev)).toEqual(ev);
    expect(ev.events).toContainEqual({ type: 'drive', playerId: ids.B, vx: 250, vy: -80 });
    expect(bash.intents).toEqual([{ kind: 'drive', playerId: ids.B, vx: 250, vy: -80 }]);
  });

  it('rejects NaN / oversized / missing drive payloads as invalid_payload; other games\' inputs are dropped', async () => {
    const before = bash.intents.length;
    const bad: unknown[] = [
      { vx: 6000, vy: 0, renderTick: 1 },
      { vx: 0, vy: -5001, renderTick: 1 },
      { vx: 'fast', vy: 0, renderTick: 1 },
      { vx: 1, vy: 1 },
      { vx: 1, vy: 1, renderTick: -1 },
      null,
    ];
    for (const p of bad) (A.socket as unknown as Raw).emit('input:drive', p);
    // NaN serialises to null in JSON, so it arrives as null and fails too.
    (A.socket as unknown as Raw).emit('input:drive', { vx: NaN, vy: 0, renderTick: 1 });
    await sleep(200);
    const errors = A.all('error').filter((e) => e.code === 'invalid_payload' && e.message.includes('input:drive'));
    expect(errors.length).toBe(bad.length + 1);
    A.socket.emit('input:tap', { touchX: 1, touchY: 1, renderTick: 1 });
    A.socket.emit('input:jump', { renderTick: 1 });
    await sleep(100);
    expect(bash.intents.length).toBe(before);
  });

  it('rate-limits drive floods per socket (shared input bucket)', async () => {
    await sleep(1100); // refill after the previous test
    const mine = () => bash.intents.filter((i) => i.playerId === ids.B).length;
    const before = mine();
    // The bucket is shared with the other input events: 10 jumps first eat 10 of the 30 tokens.
    for (let i = 0; i < 10; i++) B.socket.emit('input:jump', { renderTick: 1 });
    for (let i = 0; i < 100; i++) B.socket.emit('input:drive', { vx: i, vy: 0, renderTick: 1 });
    await sleep(300);
    const accepted = mine() - before;
    expect(accepted).toBeGreaterThan(0);
    expect(accepted).toBeLessThanOrEqual(25);
    await sleep(1100);
  });

  it('rejects a late join with in_game', async () => {
    const C = await client();
    expect(await C.socket.emitWithAck('room:join', { code, name: 'Cy' })).toEqual({ ok: false, error: 'in_game' });
    C.close();
  });

  it('pauses on a disconnect and resumes on reconnect with layout + snap catch-up', async () => {
    B.close();
    await A.waitFor('game:paused', (p) => p.paused && p.waitingFor.includes(ids.B!), 2000, { onlyNew: true });
    await A.waitFor('bash:snap', (s) => s.paused, 1000, { onlyNew: true });
    const B2 = await client();
    const r = await B2.socket.emitWithAck('room:join', { code, name: 'Ben', seatToken: tokens.B! });
    expect(r).toEqual({ ok: true, playerId: ids.B, seatToken: tokens.B });
    await A.waitFor('game:paused', (p) => !p.paused, 2000, { onlyNew: true });
    await B2.waitFor('bash:layout');
    const snap = await B2.waitFor('bash:snap');
    expect(snap.cars[1]).toMatchObject({ playerId: ids.B, colour: 'blue', slot: 1 });
    B = B2;
  });

  it('matchEnd goes to results with a final snap; a rematch restarts at tick 0', async () => {
    const tick = A.last('bash:snap')?.tick ?? 0;
    bash.matchEndAtTick = tick + 10;
    const st = await A.waitFor('room:state', (s) => s.phase === 'results', 3000, { onlyNew: true });
    expect(st.gameId).toBe('bumper-bash');
    const final = A.last('bash:snap')!;
    expect(final).toMatchObject({ phase: 'over', winner: ids.A, ranking: [ids.A, ids.B] });
    expect(A.last('bash:events')?.events.at(-1)).toEqual({ type: 'matchEnd', winner: ids.A, ranking: [ids.A, ids.B] });
    bash.matchEndAtTick = Infinity;
    A.socket.emit('game:rematch');
    B.socket.emit('game:rematch');
    await A.waitFor('room:state', (s) => s.phase === 'playing', 2000, { onlyNew: true });
    const fresh = await A.waitFor('bash:snap', (s) => s.tick < 5, 2000, { onlyNew: true });
    expect(fresh).toMatchObject({ phase: expect.stringMatching(/countdown|battle/), winner: null, ranking: [] });
  });

  it('a leave mid-match sends the room back to the lobby', async () => {
    B.socket.emit('room:leave');
    const st = await A.waitFor('room:state', (s) => s.phase === 'lobby', 2000, { onlyNew: true });
    expect(st.players.map((p) => p.id)).toEqual([ids.A]);
    expect(server.rooms.get(code)?.isLoopRunning).toBe(false);
    expect(server.rooms.get(code)?.currentArena).toBeNull();
  });
});
