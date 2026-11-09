/**
 * Slime Volley task 34: a rematch must not deliver undelivered events of the previous match.
 * Real server + real @mobop/sim with first-to-1, two real NetClients. Client B never samples the
 * first match, so every event of it is still pending when the rematch starts.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { silentLogger } from '../../../server/src/deps.js';
import { startGameServer, type GameServer } from '../../../server/src/game-server.js';
import { createNetClient, memoryStorage, type NetClient, type NetView } from '../../src/net/index.js';

const PHONE = { widthMm: 70, heightMm: 150, pxPerMm: 5.6 };
let server: GameServer;
let url: string;
const clients: NetClient[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function waitView(c: NetClient, pred: (v: NetView) => boolean, timeoutMs: number, what: string): Promise<NetView> {
  if (pred(c.getView())) return Promise.resolve(c.getView());
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      off();
      reject(new Error(`timed out waiting for ${what}`));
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

beforeAll(async () => {
  server = await startGameServer({ port: 0, host: '127.0.0.1', match: { pointsToWin: 1 }, log: silentLogger, clientDist: null });
  url = `http://127.0.0.1:${server.port}`;
});

afterAll(async () => {
  for (const c of clients) c.dispose();
  await server.close();
});

describe('Slime Volley rematch drops pending events (task 34)', () => {
  it('no point/matchEnd of the old match is drained after the rematch', async () => {
    const A = createNetClient({ url, storage: memoryStorage() });
    const B = createNetClient({ url, storage: memoryStorage() });
    clients.push(A, B);
    const { code } = await A.createRoom('Ana');
    await B.joinRoom(code, 'Ben');
    await waitView(A, (v) => v.room?.players.length === 2, 4000, 'two players');
    for (const c of [A, B]) {
      c.sendDevice(PHONE);
      c.setReady(true);
    }
    await waitView(A, (v) => !!v.room?.players.every((p) => p.ready && p.device), 4000, 'ready');
    A.startGame();
    await waitView(B, (v) => v.room?.phase === 'arranging', 4000, 'arranging');
    A.confirmPlaced();
    B.confirmPlaced();
    // Untouched serve → point → first to 1 ends the match.
    await waitView(B, (v) => v.room?.phase === 'results', 30_000, 'results');
    expect(B.game.latest()?.phase).toBe('matchEnd');

    A.voteRematch();
    B.voteRematch();
    await waitView(B, (v) => v.room?.phase === 'playing', 4000, 'rematch');
    const drained = [];
    const end = performance.now() + 800;
    while (performance.now() < end) {
      B.game.sample(performance.now());
      drained.push(...B.game.drainEvents());
      await sleep(16);
    }
    const types = drained.map((e) => e.event.type);
    expect(types).not.toContain('matchEnd');
    expect(types).not.toContain('point');
    expect(B.game.latest()?.score).toEqual([0, 0]);
  }, 45_000);
});
