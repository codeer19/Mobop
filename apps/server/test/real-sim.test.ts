/**
 * End-to-end match against the REAL @mobop/sim (no fakes): 2 clients play from lobby to the first point.
 * Timeouts are derived from sim constants or kept generous, so physics retunes don't break it.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COUNTDOWN_TICKS, TICK_HZ } from '@mobop/sim';
import { gameEventsSchema, gameLayoutSchema, gameSnapSchema } from '@mobop/protocol';
import { silentLogger } from '../src/deps.js';
import { startGameServer, type GameServer } from '../src/game-server.js';
import { TestClient } from './helpers/client.js';

let server: GameServer;
let url: string;
const clients: TestClient[] = [];

beforeAll(async () => {
  server = await startGameServer({ port: 0, host: '127.0.0.1', log: silentLogger });
  url = `http://127.0.0.1:${server.port}`;
});

afterAll(async () => {
  for (const c of clients) c.close();
  await server.close();
});

async function client(): Promise<TestClient> {
  const c = new TestClient(url);
  clients.push(c);
  await c.connected();
  return c;
}

describe('real sim end-to-end', () => {
  it('plays from lobby through countdown and rally to the first point', { timeout: 40_000 }, async () => {
    const A = await client();
    const B = await client();
    const created = await A.socket.emitWithAck('room:create', { name: 'Ana' });
    const joined = await B.socket.emitWithAck('room:join', { code: created.code, name: 'Ben' });
    expect(joined.ok).toBe(true);

    for (const c of [A, B]) {
      c.socket.emit('player:device', { widthMm: 70, heightMm: 150, pxPerMm: 5.6 });
      c.socket.emit('player:ready', { ready: true });
    }
    await A.waitFor('room:state', (s) => s.players.length === 2 && s.players.every((p) => p.ready && p.device));
    A.socket.emit('game:start');

    const layout = await A.waitFor('game:layout');
    expect(gameLayoutSchema.parse(layout)).toEqual(layout);
    expect(layout.court.rects).toHaveLength(2);
    expect(layout.court.rects[0]?.playerId).toBe(created.playerId);

    A.socket.emit('game:placed');
    B.socket.emit('game:placed');
    await A.waitFor('room:state', (s) => s.phase === 'playing');

    const first = await A.waitFor('game:snap');
    expect(gameSnapSchema.parse(first)).toEqual(first);
    expect(first.score).toEqual([0, 0]);
    // v2: one slime per player in court order, 1v1 = Coral (host) | Cyan.
    expect(first.players.map((p) => [p.id, p.team])).toEqual([
      [created.playerId, 0],
      [joined.ok ? joined.playerId : '', 1],
    ]);
    expect(Number.isFinite(first.ballAngle)).toBe(true);

    // Countdown is COUNTDOWN_TICKS; then the ball hangs at the serve point, drops and, untouched,
    // hits the floor (or bounces off an idle slime first).
    const rally = await A.waitFor('game:snap', (s) => s.phase === 'rally', ((COUNTDOWN_TICKS / TICK_HZ) + 2) * 1000);
    expect(rally.tick).toBeGreaterThanOrEqual(COUNTDOWN_TICKS);

    // Generous bound so physics retunes (gravity, serve toss) don't break this end-to-end check.
    const pointMsg = await B.waitFor('game:events', (e) => e.events.some((x) => x.type === 'point'), 20_000);
    expect(gameEventsSchema.parse(pointMsg)).toEqual(pointMsg);
    const point = pointMsg.events.find((x) => x.type === 'point');
    expect(point && point.type === 'point' && point.reason).toBe('floor');

    const after = await A.waitFor('game:snap', (s) => s.score[0] + s.score[1] === 1, 2000);
    expect(after.score[0] + after.score[1]).toBe(1);
  });
});
