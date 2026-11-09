/**
 * Integration: the real Socket.IO server (apps/server, imported by relative path from this test only)
 * running the real @mobop/chase-sim, driven by two real NetClients over websockets (Ghost Chase).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ChaseIntent } from '@mobop/chase-sim';
import type { GameId } from '@mobop/protocol';
import { realChaseSim, silentLogger, type ChaseSimApi } from '../../../server/src/deps.js';
import { startGameServer, type GameServer } from '../../../server/src/game-server.js';
import { createNetClient, memoryStorage, type ChaseTimedEvent, type NetClient, type NetView } from '../../src/net/index.js';

const PHONE = { widthMm: 70, heightMm: 150, pxPerMm: 5.6 };

let server: GameServer;
let url: string;
const intents: { serverTick: number; intent: ChaseIntent }[] = [];
let currentTick = 0;
const clients: NetClient[] = [];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function newClient(): NetClient {
  const c = createNetClient({ url, storage: memoryStorage() });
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
      if (pred(c.getView())) {
        clearTimeout(timer);
        off();
        resolve(c.getView());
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
  // The real chase sim, tapped to see what the server receives.
  const chaseSim: ChaseSimApi = {
    ...realChaseSim,
    step(state, input) {
      for (const intent of input) intents.push({ serverTick: state.tick, intent });
      const res = realChaseSim.step(state, input);
      currentTick = res.state.tick;
      return res;
    },
  };
  server = await startGameServer({ port: 0, host: '127.0.0.1', chaseSim, log: silentLogger, clientDist: null });
  url = `http://127.0.0.1:${server.port}`;
});

afterAll(async () => {
  for (const c of clients) c.dispose();
  await server.close();
});

describe('NetClient Ghost Chase against the real server', () => {
  let A: NetClient;
  let B: NetClient;
  let code = '';

  it('rejects an unknown game id locally', async () => {
    const c = newClient();
    await expect(c.createRoom('Ana', 'pong' as GameId)).rejects.toMatchObject({ code: 'invalid' });
    c.dispose();
  });

  it('createRoom(name, "ghost-chase"); a join by code lands in the chase room', async () => {
    A = newClient();
    B = newClient();
    const created = await A.createRoom('Ana', 'ghost-chase');
    code = created.code;
    await B.joinRoom(code, 'Ben');
    for (const c of [A, B]) {
      const v = await waitView(c, (x) => x.room?.players.length === 2, 4000, 'two players');
      expect(v.room?.gameId).toBe('ghost-chase');
      expect(v.track ?? null).toBeNull();
    }
    expect(A.chase.localPlayerId()).toBe(created.playerId);
    expect(A.chase.localSlot()).toBeNull();
    expect(A.chase.sample(performance.now())).toBeNull();
  });

  it('jump/slide are not sent outside play', async () => {
    A.chase.jump();
    B.chase.slide();
    await sleep(150);
    expect(intents).toHaveLength(0);
  });

  it('start → chase:layout (view.track, localSlot) → placed → playing with interpolated frames', async () => {
    for (const c of [A, B]) {
      c.sendDevice(PHONE);
      c.setReady(true);
    }
    await waitView(A, (v) => !!v.room?.players.every((p) => p.ready && p.device), 4000, 'all ready');
    A.startGame();
    for (const c of [A, B]) {
      const v = await waitView(c, (x) => !!x.track && x.room?.phase === 'arranging', 4000, 'track');
      expect(v.track?.rects.map((r) => r.playerId)).toEqual(v.room?.players.map((p) => p.id));
      expect(c.chase.track()).toBe(v.track);
      expect(v.court).toBeNull();
    }
    expect(A.chase.localSlot()).toBe(0);
    expect(B.chase.localSlot()).toBe(1);
    A.confirmPlaced();
    B.confirmPlaced();
    await waitView(A, (v) => v.room?.phase === 'playing', 4000, 'playing');
    const frame = await until(() => A.chase.sample(performance.now()), 3000, 'first frame');
    expect(frame.phase).toBe('countdown');
    expect(frame.distance).toBe(0);
    expect(A.game.sample(performance.now())).toBeNull();
  });

  it('renders ~100 ms behind the server', async () => {
    await sleep(600);
    const lags: number[] = [];
    for (let i = 0; i < 30; i++) {
      const f = A.chase.sample(performance.now());
      if (f) lags.push(currentTick - f.tick);
      await sleep(16);
    }
    lags.sort((a, b) => a - b);
    const median = lags[Math.floor(lags.length / 2)] ?? NaN;
    console.log(`[measure] chase render lag behind server tick: median ${median.toFixed(1)} ticks (${((median * 1000) / 60).toFixed(1)} ms)`);
    expect(median).toBeGreaterThanOrEqual(4);
    expect(median).toBeLessThanOrEqual(10);
  });

  it('jump/slide reach the sim tagged with the sender; Slime Volley input is not sent', async () => {
    const before = intents.length;
    A.chase.jump();
    B.chase.slide();
    A.game.tap({ touchX: 1, touchY: 1 });
    const got = await until(() => (intents.length >= before + 2 ? intents.slice(before) : null), 2000, 'intents');
    const ids = { A: A.getView().session?.playerId, B: B.getView().session?.playerId };
    expect(got.map((g) => g.intent)).toEqual(
      expect.arrayContaining([
        { kind: 'jump', playerId: ids.A },
        { kind: 'slide', playerId: ids.B },
      ]),
    );
    await sleep(100);
    expect(intents.length).toBe(before + 2);
  });

  it('jump/slide carry the fractional render tick of the frame the player saw (server tick base)', async () => {
    const seen: { event: string; renderTick: number }[] = [];
    for (const s of server.io.of('/').sockets.values()) {
      s.onAny((event: string, payload: { renderTick?: number }) => {
        if ((event === 'input:jump' || event === 'input:slide') && typeof payload?.renderTick === 'number') {
          seen.push({ event, renderTick: payload.renderTick });
        }
      });
    }
    await sleep(50);
    const frames: number[] = [];
    for (let i = 0; i < 3; i++) {
      const f = A.chase.sample(performance.now())!;
      frames.push(f.tick);
      A.chase.jump();
      await sleep(23);
    }
    await until(() => seen.length >= 3, 2000, 'jump payloads');
    expect(seen.map((s) => s.renderTick)).toEqual(frames);
    expect(frames.some((t) => !Number.isInteger(t))).toBe(true);
    // Server tick base: the shown tick is ~6 ticks (100 ms) behind the server's tick.
    const behind = currentTick - frames.at(-1)!;
    expect(behind).toBeGreaterThan(2);
    expect(behind).toBeLessThan(14);
  });

  it('an untouched ghost crashes: events released once at render time, latest() shows the end, results', async () => {
    const seen: ChaseTimedEvent[] = [];
    const end = performance.now() + 30_000;
    while (performance.now() < end && !seen.some((e) => e.event.type === 'runEnd')) {
      const f = A.chase.sample(performance.now());
      const drained = A.chase.drainEvents();
      for (const e of drained) expect(e.tick).toBeLessThanOrEqual(Math.ceil(f?.tick ?? 0));
      seen.push(...drained);
      await sleep(16);
    }
    const types = seen.map((e) => e.event.type);
    expect(types).toContain('go');
    expect(types).toContain('crash');
    expect(types.at(-1)).toBe('runEnd');
    const keys = seen.map((e) => `${e.tick}:${JSON.stringify(e.event)}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(seen.every((e, i) => i === 0 || e.tick >= seen[i - 1]!.tick)).toBe(true);

    await waitView(A, (v) => v.room?.phase === 'results', 3000, 'results');
    const last = A.chase.latest();
    expect(last?.phase).toBe('over');
    expect(last?.crashedInto).not.toBeNull();
    expect(last?.best).toBe(last?.distance);
    // B never sampled the run, so all of its events are still undelivered.
    expect(B.chase.latest()?.phase).toBe('over');
  }, 40_000);

  it('a rematch drops the old run: no stale events, tick restarts, best kept', async () => {
    const oldBest = A.chase.latest()?.best ?? 0;
    expect(oldBest).toBeGreaterThan(0);
    A.voteRematch();
    B.voteRematch();
    await waitView(B, (v) => v.room?.phase === 'playing', 4000, 'rematch playing');
    const frame = await until(() => B.chase.sample(performance.now()), 3000, 'new run frame');
    expect(frame.phase).toBe('countdown');
    expect(frame.best).toBe(oldBest);
    await sleep(300);
    B.chase.sample(performance.now());
    const drained = B.chase.drainEvents();
    expect(drained.map((e) => e.event.type)).not.toContain('runEnd');
    expect(drained.map((e) => e.event.type)).not.toContain('crash');
    expect(drained.every((e) => e.tick < 60)).toBe(true);
  });

  it('a leave sends the room to the lobby: track, frames and events are gone', async () => {
    B.leaveRoom();
    await waitView(A, (v) => v.room?.phase === 'lobby', 4000, 'lobby');
    expect(A.getView().track ?? null).toBeNull();
    expect(A.chase.track()).toBeNull();
    expect(A.chase.sample(performance.now())).toBeNull();
    expect(A.chase.latest()).toBeNull();
    expect(A.chase.drainEvents()).toEqual([]);
    expect(B.getView().session).toBeNull();
    expect(B.chase.latest()).toBeNull();
  });
});
