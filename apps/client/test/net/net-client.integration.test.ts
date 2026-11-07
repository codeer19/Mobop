/**
 * Integration: the real Socket.IO server (apps/server, imported by relative path from this test only)
 * running the real @mobop/sim, driven by two real NetClients over websockets.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { io as socketIo, type Socket } from 'socket.io-client';
import type { Intent } from '@mobop/sim';
import { realSim, silentLogger, type SimApi } from '../../../server/src/deps.js';
import { startGameServer, type GameServer } from '../../../server/src/game-server.js';
import { createNetClient, memoryStorage, type NetClient, type NetView, type TimedEvent } from '../../src/net/index.js';
import { netDebugStats } from '../../src/net/net-client.js';

const PHONE = { widthMm: 70, heightMm: 150, pxPerMm: 5.6 };

let server: GameServer;
let url: string;
const intents: { at: number; serverTick: number; intent: Intent }[] = [];
let currentTick = 0;
const clients: NetClient[] = [];
const sockets = new Map<NetClient, Socket[]>();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fmt = (n: number) => n.toFixed(1);

function newClient(storage = memoryStorage()): NetClient {
  const own: Socket[] = [];
  const capture = ((u: string, o: Parameters<typeof socketIo>[1]) => {
    const s = socketIo(u, o);
    own.push(s);
    return s;
  }) as typeof socketIo;
  const c = createNetClient({ url, storage, io: capture });
  sockets.set(c, own);
  clients.push(c);
  return c;
}

function waitView(c: NetClient, pred: (v: NetView) => boolean, timeoutMs = 4000, what = 'view'): Promise<NetView> {
  if (pred(c.getView())) return Promise.resolve(c.getView());
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      off();
      reject(new Error(`timed out waiting for ${what}; last view: ${JSON.stringify(c.getView()).slice(0, 400)}`));
    }, timeoutMs);
    const off = c.subscribe(() => {
      const v = c.getView();
      if (pred(v)) {
        clearTimeout(timer);
        off();
        resolve(v);
      }
    });
  });
}

async function until<T>(fn: () => T | null | undefined | false, timeoutMs = 4000, what = 'condition'): Promise<T> {
  const end = performance.now() + timeoutMs;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (performance.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(10);
  }
}

beforeAll(async () => {
  // The real sim, with a tap on step() to see what the server receives.
  const sim: SimApi = {
    ...realSim,
    step(state, input) {
      for (const intent of input) intents.push({ at: performance.now(), serverTick: state.tick, intent });
      const res = realSim.step(state, input);
      currentTick = res.state.tick;
      return res;
    },
  };
  server = await startGameServer({ port: 0, host: '127.0.0.1', sim, log: silentLogger });
  url = `http://127.0.0.1:${server.port}`;
});

afterAll(async () => {
  for (const c of clients) c.dispose();
  await server.close();
});

describe('NetClient against the real server', () => {
  let A: NetClient;
  let B: NetClient;
  let code = '';
  const storageB = memoryStorage();

  it('rejects bad input locally and reports unknown rooms', async () => {
    const c = newClient();
    await expect(c.joinRoom('IOL!', 'x')).rejects.toMatchObject({ code: 'invalid' });
    await expect(c.joinRoom('ZZZZ', 'Zed')).rejects.toMatchObject({ code: 'not_found' });
    expect(c.getView().status).toBe('connected');
    c.dispose();
  });

  it('creates and joins a room; both views converge on the room state', async () => {
    A = newClient();
    B = newClient(storageB);
    expect(A.getView().status).toBe('idle');
    const created = await A.createRoom('Ana');
    code = created.code;
    expect(A.getView().session).toEqual(created);
    expect(A.game.localPlayerId()).toBe(created.playerId);

    const joined = await B.joinRoom(code.toLowerCase(), 'Ben');
    expect(joined.code).toBe(code);
    expect(storageB.getItem('mobop.session')).toContain(joined.seatToken);

    for (const c of [A, B]) {
      const v = await waitView(c, (x) => x.room?.players.length === 2, 4000, 'two players');
      expect(v.status).toBe('connected');
      expect(v.room?.hostId).toBe(created.playerId);
    }
  });

  it('device, ready, start, layout, placed → playing with snapshots', async () => {
    for (const c of [A, B]) {
      c.sendDevice(PHONE);
      c.setReady(true);
    }
    await waitView(A, (v) => !!v.room?.players.every((p) => p.ready && p.device), 4000, 'all ready');
    A.startGame();
    for (const c of [A, B]) {
      const v = await waitView(c, (x) => x.court !== null && x.room?.phase === 'arranging', 4000, 'layout');
      expect(v.court?.rects.map((r) => r.playerId)).toEqual(v.room?.players.map((p) => p.id));
      expect(c.game.court()).toBe(v.court);
    }
    A.confirmPlaced();
    B.confirmPlaced();
    await waitView(A, (v) => v.room?.phase === 'playing', 4000, 'playing');

    const frame = await until(() => A.game.sample(performance.now()), 3000, 'first frame');
    expect(frame.phase).toBe('countdown');
    expect(frame.score).toEqual([0, 0]);
  });

  it('renders ~100 ms behind the server, from a synced clock', async () => {
    await sleep(800); // clock burst and a buffer of snapshots
    const lags: number[] = [];
    for (let i = 0; i < 30; i++) {
      const f = A.game.sample(performance.now());
      if (f) lags.push(currentTick - f.tick);
      await sleep(16);
    }
    lags.sort((a, b) => a - b);
    const median = lags[Math.floor(lags.length / 2)] ?? NaN;
    const stats = netDebugStats(A);
    console.log(
      `[measure] render lag behind server tick: median ${fmt(median)} ticks (${fmt((median * 1000) / 60)} ms); clock RTT ${fmt(stats?.rttMs ?? NaN)} ms, offset ${fmt(stats?.offsetMs ?? NaN)} ms, buffered ${stats?.buffered}`,
    );
    expect(stats?.offsetMs).not.toBeNull();
    expect(median).toBeGreaterThanOrEqual(4);
    expect(median).toBeLessThanOrEqual(10);
  });

  it('sends flicks with renderTick = floor(render tick) and the server tags the sender', async () => {
    const before = intents.length;
    const f = B.game.sample(performance.now());
    expect(f).not.toBeNull();
    const sentAt = performance.now();
    B.game.flick({ touchX: 120, touchY: 60, vx: 400, vy: -800 });
    B.game.tap({ touchX: 121, touchY: 61 });
    const got = await until(() => (intents.length >= before + 2 ? intents.slice(before) : null), 2000, 'intents');
    const flick = got.find((g) => g.intent.kind === 'flick');
    const tap = got.find((g) => g.intent.kind === 'tap');
    const bId = B.getView().session?.playerId;
    expect(flick?.intent).toMatchObject({ kind: 'flick', playerId: bId, touchX: 120, vx: 400, renderTick: Math.floor(f!.tick) });
    expect(tap?.intent).toMatchObject({ kind: 'tap', playerId: bId, renderTick: Math.floor(f!.tick) });
    const behind = (flick?.serverTick ?? 0) - (flick?.intent.renderTick ?? 0);
    console.log(
      `[measure] flick client → server sim ${fmt((flick?.at ?? 0) - sentAt)} ms; renderTick ${behind} ticks behind the server tick on arrival`,
    );
    expect(behind).toBeGreaterThanOrEqual(0);
    expect(behind).toBeLessThanOrEqual(15);
  });

  it('releases events once, after the render tick reaches them', async () => {
    // Let the countdown run out (real sim: serve toss and an untouched rally ending in a point).
    const seen: TimedEvent[] = [];
    const end = performance.now() + 20_000;
    while (performance.now() < end && !seen.some((e) => e.event.type === 'point')) {
      const f = A.game.sample(performance.now());
      const drained = A.game.drainEvents();
      for (const e of drained) expect(e.tick).toBeLessThanOrEqual(Math.ceil(f?.tick ?? 0));
      seen.push(...drained);
      await sleep(16);
    }
    const types = seen.map((e) => e.event.type);
    expect(types).toContain('serve');
    expect(types).toContain('point');
    const keys = seen.map((e) => `${e.tick}:${JSON.stringify(e.event)}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(seen.every((e, i) => i === 0 || e.tick >= seen[i - 1]!.tick)).toBe(true);
  }, 30_000);

  it('drops invalid server payloads with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const raw = server.io as unknown as { emit(e: string, p: unknown): void };
    raw.emit('game:snap', { tick: -1, nonsense: true });
    raw.emit('room:state', { code: 'nope' });
    await until(() => warn.mock.calls.length >= 2, 2000, 'warnings');
    expect(String(warn.mock.calls[0]?.[0])).toContain('dropped invalid');
    expect(A.getView().room?.code).toBe(code);
    warn.mockRestore();
  });

  it('auto-reconnects a dropped socket and reclaims the same seat with the stored token', async () => {
    const bId = B.getView().session?.playerId;
    const statuses: string[] = [];
    const off = B.subscribe(() => {
      const s = B.getView().status;
      if (statuses.at(-1) !== s) statuses.push(s);
    });
    const socket = sockets.get(B)?.[0];
    expect(socket).toBeDefined();
    const t0 = performance.now();
    socket!.io.engine.close(); // simulate a network drop (not a clean disconnect)

    const paused = await waitView(A, (v) => v.paused?.paused === true, 4000, 'A sees pause');
    expect(paused.paused?.waitingFor).toEqual([bId]);

    await waitView(B, (v) => v.status === 'connected', 8000, 'B reconnected');
    const reconnectMs = performance.now() - t0;
    off();
    expect(statuses).toContain('reconnecting');
    expect(B.getView().session?.playerId).toBe(bId);

    const room = await waitView(A, (v) => !!v.room?.players.every((p) => p.connected), 4000, 'B connected again');
    expect(room.room?.players.find((p) => p.id === bId)?.team).toBe(1);
    await waitView(A, (v) => v.paused?.paused === false, 4000, 'resumed');
    console.log(`[measure] socket drop → seat reclaimed and status connected in ${fmt(reconnectMs)} ms`);

    // Snapshots keep flowing to the reconnected client.
    const tickBefore = B.game.sample(performance.now())?.tick ?? 0;
    await sleep(300);
    expect(B.game.sample(performance.now())?.tick ?? 0).toBeGreaterThan(tickBefore);
  });

  it('a fresh client with the same storage (page reload) gets the same seat back', async () => {
    const bId = B.getView().session?.playerId;
    // Drop B for good, then "reload": a new NetClient with the same storage joins the same code.
    for (const s of sockets.get(B) ?? []) s.io.engine.close();
    B.dispose();
    const B2 = newClient(storageB);
    const again = await B2.joinRoom(code, 'Ben');
    expect(again.playerId).toBe(bId);
    await waitView(A, (v) => v.paused?.paused === false && !!v.room?.players.every((p) => p.connected), 6000, 'resumed');
    B = B2;
  });

  it('restoreSession() after a reload (no code typed) reclaims the seat, gets the layout and resumes', async () => {
    const bId = B.getView().session?.playerId;
    const court = B.getView().court;
    expect(court).not.toBeNull();
    // Kill the app: drop the socket without room:leave, so the server holds the seat.
    for (const s of sockets.get(B) ?? []) s.io.engine.close();
    B.dispose();
    await waitView(A, (v) => v.paused?.paused === true, 4000, 'A sees pause');

    const t0 = performance.now();
    const B3 = newClient(storageB);
    const restoring = B3.restoreSession();
    expect(B3.restoreSession()).toBe(restoring); // idempotent
    const session = await restoring;
    const restoreMs = performance.now() - t0;
    expect(session?.code).toBe(code);
    expect(session?.playerId).toBe(bId);
    expect(B3.getView().session).toEqual(session);
    const v = await waitView(B3, (x) => x.court !== null && x.room?.phase === 'playing', 4000, 'layout after restore');
    expect(v.court).toEqual(court);
    await waitView(A, (x) => x.paused?.paused === false && !!x.room?.players.every((p) => p.connected), 6000, 'resumed');
    const latest = await until(() => B3.game.latest(), 2000, 'latest frame');
    expect(latest.tick).toBeGreaterThan(0);
    console.log(`[measure] restoreSession after reload: seat reclaimed in ${fmt(restoreMs)} ms`);
    B = B3;
  });

  it('latest() is ahead of sample() by about the interpolation delay', async () => {
    const lead: number[] = [];
    for (let i = 0; i < 20; i++) {
      const s = A.game.sample(performance.now());
      const l = A.game.latest();
      if (s && l && !l.paused) lead.push(l.tick - s.tick);
      await sleep(16);
    }
    lead.sort((a, b) => a - b);
    const median = lead[Math.floor(lead.length / 2)] ?? NaN;
    console.log(`[measure] latest() leads sample() by median ${fmt(median)} ticks`);
    expect(median).toBeGreaterThanOrEqual(2);
    expect(median).toBeLessThanOrEqual(10);
  });

  it('reports server errors in the view (Back to Lobby is wrong_phase while playing)', async () => {
    A.backToLobby();
    const v = await waitView(A, (x) => x.lastError?.code === 'wrong_phase', 2000, 'wrong_phase');
    expect(v.room?.phase).toBe('playing');
  });

  it('leaveRoom clears the session and the stored token; the room returns to the lobby', async () => {
    B.leaveRoom();
    expect(B.getView().session).toBeNull();
    expect(storageB.getItem('mobop.session')).toBeNull();
    const v = await waitView(A, (x) => x.room?.phase === 'lobby', 4000, 'lobby');
    expect(v.court).toBeNull();
    expect(v.room?.players).toHaveLength(1);
    expect(A.game.sample(performance.now())).toBeNull();
  });
});

describe('QA-14: restoreSession() only reclaims the stored seat', () => {
  const HOLD_MS = 300;
  let shortServer: GameServer;
  let shortUrl = '';
  const own: NetClient[] = [];
  const shortSockets = new Map<NetClient, Socket[]>();

  function client(storage = memoryStorage()): NetClient {
    const list: Socket[] = [];
    const capture = ((u: string, o: Parameters<typeof socketIo>[1]) => {
      const s = socketIo(u, o);
      list.push(s);
      return s;
    }) as typeof socketIo;
    const c = createNetClient({ url: shortUrl, storage, io: capture });
    shortSockets.set(c, list);
    own.push(c);
    return c;
  }

  beforeAll(async () => {
    shortServer = await startGameServer({ port: 0, host: '127.0.0.1', holdMs: HOLD_MS, log: silentLogger });
    shortUrl = `http://127.0.0.1:${shortServer.port}`;
  });

  afterAll(async () => {
    for (const c of own) c.dispose();
    await shortServer.close();
  });

  it('after the hold expired: resolves null, keeps the user on the menu and adds no player to the room', async () => {
    const host = client();
    const storage = memoryStorage();
    const guest = client(storage);
    const { code } = await host.createRoom('Ana');
    const seat = await guest.joinRoom(code, 'Ben');
    await waitView(host, (v) => v.room?.players.length === 2, 4000, 'two players');

    // Kill the guest app without room:leave; the server holds the seat for HOLD_MS, then frees it.
    for (const s of shortSockets.get(guest) ?? []) s.io.engine.close();
    guest.dispose();
    await waitView(host, (v) => v.room?.players.length === 1, 4000, 'hold expired');
    expect(storage.getItem('mobop.session')).toContain(seat.seatToken); // the stale entry is still stored

    // Reopen the app: restore must not seat a new player in the old room.
    const reopened = client(storage);
    await expect(reopened.restoreSession()).resolves.toBeNull();
    expect(reopened.getView().session).toBeNull();
    expect(reopened.getView().room).toBeNull();
    expect(storage.getItem('mobop.session')).toBeNull();

    // The server saw join + leave; give it a moment, then check the room from both sides.
    await sleep(150);
    const room = shortServer.rooms.get(code);
    expect(room?.size).toBe(1);
    expect(room?.hasPlayer(seat.playerId)).toBe(false);
    expect(host.getView().room?.players.map((p) => p.name)).toEqual(['Ana']);
    expect(reopened.getView().room).toBeNull();
  });
});
