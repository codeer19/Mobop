/**
 * QA-12: two phones must agree on the render tick in the first seconds of a match even when one
 * page's main thread is saturated (headless Chromium with 3-4 software-rendered pages).
 *
 * Measured in real headless Chromium (temporary probe, see the multiplayer-engineer report): the
 * clock estimates of all phones agreed within 2 ticks, but a busy page handled its socket
 * messages 100-600 ms late, so its newest snapshot was 14-36 ticks old and the render tick sat at
 * the extrapolation cap (newest + 3). This test reproduces that: client B gets its game:snap and
 * game:events in bursts (held 300 ms out of every 500 ms), while clock pings stay unaffected.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io as socketIo, type Socket } from 'socket.io-client';
import { silentLogger } from '../../../server/src/deps.js';
import { startGameServer, type GameServer } from '../../../server/src/game-server.js';
import { createNetClient, memoryStorage, type NetClient, type NetView } from '../../src/net/index.js';

const PHONE = { widthMm: 70, heightMm: 150, pxPerMm: 5.6 };
const HOLD_EVERY_MS = 500;
const HOLD_FOR_MS = 300;
const GATED = new Set(['game:snap', 'game:events']);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Delivers gated socket events late, in bursts, like a page whose main thread is busy. */
class BusyGate {
  private queue: (() => void)[] = [];
  private start: number | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  begin(durationMs: number): void {
    this.start = performance.now();
    this.timer = setInterval(() => {
      if (!this.closed()) this.flush();
      if (this.start !== null && performance.now() - this.start > durationMs) this.end();
    }, 5);
  }

  end(): void {
    this.start = null;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.flush();
  }

  run(fn: () => void): void {
    if (this.closed() || this.queue.length > 0) this.queue.push(fn);
    else fn();
  }

  private closed(): boolean {
    if (this.start === null) return false;
    return (performance.now() - this.start) % HOLD_EVERY_MS < HOLD_FOR_MS;
  }

  private flush(): void {
    const q = this.queue;
    this.queue = [];
    for (const fn of q) fn();
  }
}

let server: GameServer;
let url = '';
const clients: NetClient[] = [];

function newClient(gate?: BusyGate): NetClient {
  const factory = ((u: string, o: Parameters<typeof socketIo>[1]) => {
    const s = socketIo(u, o);
    if (gate) {
      const raw = s as unknown as { on(e: string, fn: (...a: unknown[]) => void): Socket };
      const on = raw.on.bind(s);
      raw.on = (e, fn) => on(e, GATED.has(e) ? (...a: unknown[]) => gate.run(() => fn(...a)) : fn);
    }
    return s;
  }) as typeof socketIo;
  const c = createNetClient({ url, storage: memoryStorage(), io: factory });
  clients.push(c);
  return c;
}

function waitView(c: NetClient, pred: (v: NetView) => boolean, timeoutMs = 4000): Promise<void> {
  if (pred(c.getView())) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      off();
      reject(new Error('timed out'));
    }, timeoutMs);
    const off = c.subscribe(() => {
      if (pred(c.getView())) {
        clearTimeout(timer);
        off();
        resolve();
      }
    });
  });
}

beforeAll(async () => {
  server = await startGameServer({ port: 0, host: '127.0.0.1', log: silentLogger });
  url = `http://127.0.0.1:${server.port}`;
});

afterAll(async () => {
  for (const c of clients) c.dispose();
  await server.close();
});

describe('QA-12: render tick agreement with a busy page', () => {
  it('a phone that gets snapshots late still agrees on the tick during the countdown', async () => {
    const gate = new BusyGate();
    const A = newClient();
    const B = newClient(gate);
    const { code } = await A.createRoom('Ana');
    await B.joinRoom(code, 'Ben');
    for (const c of [A, B]) {
      c.sendDevice(PHONE);
      c.setReady(true);
    }
    await waitView(A, (v) => !!v.room && v.room.players.length === 2 && v.room.players.every((p) => p.ready && p.device));
    await sleep(600); // let the clock warm-up pings land
    A.startGame();
    await waitView(B, (v) => v.room?.phase === 'arranging' && v.court !== null);
    A.confirmPlaced();
    B.confirmPlaced();
    await waitView(A, (v) => v.room?.phase === 'playing');
    gate.begin(3000);

    // Sample both phones at the same instant for 3 s (the match countdown is 3 s).
    const rows: { t: number; spread: number; phaseA: string; phaseB: string }[] = [];
    const t0 = performance.now();
    while (performance.now() - t0 < 3000) {
      const now = performance.now();
      const a = A.game.sample(now);
      const b = B.game.sample(now);
      A.game.drainEvents();
      B.game.drainEvents();
      if (a && b) rows.push({ t: now - t0, spread: Math.abs(a.tick - b.tick), phaseA: a.phase, phaseB: b.phase });
      await sleep(16);
    }
    gate.end();

    const countdown = rows.filter((r) => r.phaseA === 'countdown' && r.phaseB === 'countdown');
    const spreads = countdown.map((r) => r.spread).sort((x, y) => x - y);
    const median = spreads[Math.floor(spreads.length / 2)] ?? NaN;
    const max = spreads.at(-1) ?? NaN;
    const all = rows.map((r) => r.spread).sort((x, y) => x - y);
    const over3 = spreads.filter((s) => s > 3).length;
    console.log(
      `[measure] QA-12 busy page, first 3 s: countdown samples ${spreads.length}, spread median ${median.toFixed(1)} / max ${max.toFixed(1)} ticks, ${over3} samples > 3 ticks; all samples ${all.length}, median ${(all[Math.floor(all.length / 2)] ?? NaN).toFixed(1)} / max ${(all.at(-1) ?? NaN).toFixed(1)} ticks`,
    );
    expect(spreads.length).toBeGreaterThan(50);
    expect(median).toBeLessThanOrEqual(1);
    expect(over3).toBe(0);
  }, 20_000);
});
