/**
 * Integration: the real Socket.IO server (apps/server, imported by relative path from this test only)
 * running the real @mobop/bash-sim, driven by two real NetClients over websockets (Bumper Bash).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BashIntent } from '@mobop/bash-sim';
import { carColourForSlot } from '@mobop/protocol';
import { realBashSim, silentLogger, type BashSimApi } from '../../../server/src/deps.js';
import { startGameServer, type GameServer } from '../../../server/src/game-server.js';
import { createNetClient, memoryStorage, type BashTimedEvent, type NetClient, type NetView } from '../../src/net/index.js';

const PHONE = { widthMm: 70, heightMm: 150, pxPerMm: 5.6 };

let server: GameServer;
let url: string;
const intents: { serverTick: number; intent: BashIntent }[] = [];
let currentTick = 0;
/** When set, the next step of the real sim ends the match (to test results and rematch quickly). */
let forceEnd = false;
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
  // The real bash sim, tapped to see what the server receives (and to end a match on demand).
  const bashSim: BashSimApi = {
    ...realBashSim,
    step(state, input) {
      for (const intent of input) intents.push({ serverTick: state.tick, intent });
      const res = realBashSim.step(state, input);
      currentTick = res.state.tick;
      if (forceEnd && res.state.phase !== 'over') {
        forceEnd = false;
        const ranking = res.state.cars.map((c) => c.playerId);
        const winner = ranking[0] ?? null;
        return {
          state: { ...res.state, phase: 'over', phaseTicks: 0, winner, ranking },
          events: [...res.events, { type: 'matchEnd', winner, ranking }],
        };
      }
      return res;
    },
  };
  server = await startGameServer({ port: 0, host: '127.0.0.1', bashSim, log: silentLogger, clientDist: null });
  url = `http://127.0.0.1:${server.port}`;
});

afterAll(async () => {
  for (const c of clients) c.dispose();
  await server.close();
});

describe('NetClient Bumper Bash against the real server', () => {
  let A: NetClient;
  let B: NetClient;
  let code = '';

  it('createRoom(name, "bumper-bash"); a join by code lands in the bash room', async () => {
    A = newClient();
    B = newClient();
    const created = await A.createRoom('Ana', 'bumper-bash');
    code = created.code;
    await B.joinRoom(code, 'Ben');
    for (const c of [A, B]) {
      const v = await waitView(c, (x) => x.room?.players.length === 2, 4000, 'two players');
      expect(v.room?.gameId).toBe('bumper-bash');
      expect(v.arena ?? null).toBeNull();
      expect(v.room?.players.map((p) => carColourForSlot(p.slot))).toEqual(['red', 'blue']);
    }
    expect(A.bash.localPlayerId()).toBe(created.playerId);
    expect(A.bash.localSlot()).toBeNull();
    expect(A.bash.sample(performance.now())).toBeNull();
    expect(A.bash.latest()).toBeNull();
  });

  it('drive is not sent outside play', async () => {
    A.bash.drive(300, 0);
    B.bash.drive(-300, 0);
    await sleep(150);
    expect(intents).toHaveLength(0);
  });

  it('start → bash:layout (view.arena, localSlot) → placed → playing with interpolated frames', async () => {
    for (const c of [A, B]) {
      c.sendDevice(PHONE);
      c.setReady(true);
    }
    await waitView(A, (v) => !!v.room?.players.every((p) => p.ready && p.device), 4000, 'all ready');
    A.startGame();
    for (const c of [A, B]) {
      const v = await waitView(c, (x) => !!x.arena && x.room?.phase === 'arranging', 4000, 'arena');
      expect(v.arena?.rects.map((r) => r.playerId)).toEqual(v.room?.players.map((p) => p.id));
      expect(c.bash.arena()).toBe(v.arena);
      expect(v.court).toBeNull();
      expect(v.track ?? null).toBeNull();
    }
    expect(A.bash.localSlot()).toBe(0);
    expect(B.bash.localSlot()).toBe(1);
    A.confirmPlaced();
    B.confirmPlaced();
    await waitView(A, (v) => v.room?.phase === 'playing', 4000, 'playing');
    const frame = await until(() => A.bash.sample(performance.now()), 3000, 'first frame');
    expect(frame.phase).toBe('countdown');
    expect(frame.cars.map((c) => [c.colour, c.slot])).toEqual([
      ['red', 0],
      ['blue', 1],
    ]);
    expect(A.game.sample(performance.now())).toBeNull();
    expect(A.chase.sample(performance.now())).toBeNull();
  });

  it('renders ~100 ms behind the server', async () => {
    await sleep(600);
    const lags: number[] = [];
    for (let i = 0; i < 30; i++) {
      const f = A.bash.sample(performance.now());
      if (f) lags.push(currentTick - f.tick);
      await sleep(16);
    }
    lags.sort((a, b) => a - b);
    const median = lags[Math.floor(lags.length / 2)] ?? NaN;
    console.log(`[measure] bash render lag behind server tick: median ${median.toFixed(1)} ticks (${((median * 1000) / 60).toFixed(1)} ms)`);
    expect(median).toBeGreaterThanOrEqual(4);
    expect(median).toBeLessThanOrEqual(10);
  });

  it('drive reaches the sim tagged with the sender, with renderTick on the wire; other games\' input is not sent', async () => {
    // Wait for the battle (after the countdown) so the swipes are applied and show as drive events.
    await until(() => A.bash.latest()?.phase === 'battle', 6000, 'battle');
    const seen: { vx: number; vy: number; renderTick: number }[] = [];
    for (const s of server.io.of('/').sockets.values()) {
      s.onAny((event: string, payload: { vx: number; vy: number; renderTick: number }) => {
        if (event === 'input:drive') seen.push(payload);
      });
    }
    const before = intents.length;
    const shown = A.bash.sample(performance.now())!.tick;
    A.bash.drive(320, -40);
    B.bash.drive(-280, 60);
    A.chase.jump();
    A.game.tap({ touchX: 1, touchY: 1 });
    B.bash.drive(NaN, 0); // dropped locally
    const got = await until(() => (intents.length >= before + 2 ? intents.slice(before) : null), 2000, 'intents');
    const ids = { A: A.getView().session?.playerId, B: B.getView().session?.playerId };
    expect(got.map((g) => g.intent)).toEqual(
      expect.arrayContaining([
        { kind: 'drive', playerId: ids.A, vx: 320, vy: -40 },
        { kind: 'drive', playerId: ids.B, vx: -280, vy: 60 },
      ]),
    );
    await sleep(100);
    expect(intents.length).toBe(before + 2);
    expect(seen).toHaveLength(2);
    expect(seen.find((p) => p.vx === 320)?.renderTick).toBe(shown);
    // Oversized swipes are clamped to the wire bound, not dropped.
    A.bash.drive(1e6, 0);
    const big = await until(() => intents.find((i, k) => k >= before + 2 && i.intent.vx > 1000), 2000, 'clamped drive');
    expect(big.intent.vx).toBe(5000);
  });

  it('events are released once, in tick order, at render time', async () => {
    const seen: BashTimedEvent[] = [];
    const end = performance.now() + 1500;
    while (performance.now() < end) {
      const f = A.bash.sample(performance.now());
      const drained = A.bash.drainEvents();
      for (const e of drained) expect(e.tick).toBeLessThanOrEqual(Math.ceil(f?.tick ?? 0));
      seen.push(...drained);
      await sleep(16);
    }
    const types = seen.map((e) => e.event.type);
    expect(types).toContain('drive');
    const keys = seen.map((e) => `${e.tick}:${JSON.stringify(e.event)}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(seen.every((e, i) => i === 0 || e.tick >= seen[i - 1]!.tick)).toBe(true);
    expect(A.bash.drainEvents()).toEqual([]);
  });

  it('matchEnd → results; latest() shows the winner; a rematch drops stale events and restarts the ticks', async () => {
    forceEnd = true;
    for (const c of [A, B]) await waitView(c, (v) => v.room?.phase === 'results', 3000, 'results');
    const last = A.bash.latest()!;
    expect(last.phase).toBe('over');
    expect(last.winner).toBe(A.getView().session?.playerId);
    expect(last.ranking).toHaveLength(2);
    const endTick = last.tick;
    // B never sampled, so its matchEnd event is still undelivered when the rematch starts.
    A.voteRematch();
    B.voteRematch();
    await waitView(B, (v) => v.room?.phase === 'playing', 4000, 'rematch playing');
    const frame = await until(() => B.bash.sample(performance.now()), 3000, 'new match frame');
    expect(frame.phase).toBe('countdown');
    expect(frame.winner).toBeNull();
    expect(frame.tick).toBeLessThan(endTick);
    await sleep(300);
    B.bash.sample(performance.now());
    const drained = B.bash.drainEvents();
    expect(drained.map((e) => e.event.type)).not.toContain('matchEnd');
    expect(drained.map((e) => e.event.type)).not.toContain('drive');
    expect(drained.every((e) => e.tick < 60)).toBe(true);
    expect(B.bash.latest()?.phase).not.toBe('over');
  });

  it('a leave sends the room to the lobby: arena, frames and events are gone', async () => {
    B.leaveRoom();
    await waitView(A, (v) => v.room?.phase === 'lobby', 4000, 'lobby');
    expect(A.getView().arena ?? null).toBeNull();
    expect(A.bash.arena()).toBeNull();
    expect(A.bash.localSlot()).toBeNull();
    expect(A.bash.sample(performance.now())).toBeNull();
    expect(A.bash.latest()).toBeNull();
    expect(A.bash.drainEvents()).toEqual([]);
    expect(B.getView().session).toBeNull();
    expect(B.getView().arena ?? null).toBeNull();
    expect(B.bash.latest()).toBeNull();
    // Drive after leaving is not sent.
    const n = intents.length;
    A.bash.drive(100, 0);
    await sleep(100);
    expect(intents.length).toBe(n);
  });
});
