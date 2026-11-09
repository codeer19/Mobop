/**
 * Lag compensation over real Socket.IO with the REAL @mobop/chase-sim and two phones whose every message
 * is delayed by 50 ms each way (RTT 100 ms). Each phone renders like the net client: clock sync by
 * clock:ping, render tick = estimated server tick − 6 (100 ms), extrapolation capped at 3 ticks.
 *
 * A bot acts on every obstacle at the LATEST feasible tick it sees (chase-sim obstacleWindow), from the
 * phone in control, and sends the fractional render tick it saw. With lag compensation it must survive
 * at least 30 s; the same bot whose inputs are applied on arrival (renderTick far ahead = "now", the old
 * behaviour) crashes.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io, type Socket } from 'socket.io-client';
import { SIM_HZ, type ChaseSnap, type ClientToServerEvents, type ServerToClientEvents } from '@mobop/protocol';
import { isGround, obstacleWindow, scoreMetres, type ChaseEvent, type Track } from '@mobop/chase-sim';
import { silentLogger } from '../src/deps.js';
import { startGameServer, type GameServer } from '../src/game-server.js';

const ONE_WAY_MS = 50;
const DELAY_TICKS = 6;
const MAX_EXTRAPOLATE = 3;
const PHONE = { widthMm: 70, heightMm: 150, pxPerMm: 5.6 };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Sock = Socket<ServerToClientEvents, ClientToServerEvents>;
type Raw = { emit(e: string, ...a: unknown[]): void };

/**
 * A FIFO delay of exactly ONE_WAY_MS. Plain setTimeout is ~15 ms coarse on Windows (50 ms became ~62 ms),
 * so the last stretch spins on setImmediate (yields to I/O every turn; test only).
 */
class DelayLine {
  private q: { due: number; fn: () => void }[] = [];
  private running = false;
  push(fn: () => void): void {
    this.q.push({ due: performance.now() + ONE_WAY_MS, fn });
    if (!this.running) {
      this.running = true;
      this.pump();
    }
  }
  private readonly pump = (): void => {
    const now = performance.now();
    while (this.q.length > 0 && this.q[0]!.due <= now) this.q.shift()!.fn();
    const head = this.q[0];
    if (!head) {
      this.running = false;
      return;
    }
    const wait = head.due - now;
    if (wait > 20) setTimeout(this.pump, wait - 18);
    else setImmediate(this.pump);
  };
}

/** A phone behind a symmetric artificial delay. */
class DelayedPhone {
  private readonly up = new DelayLine();
  private readonly down = new DelayLine();
  readonly socket: Sock;
  snaps: ChaseSnap[] = [];
  track: Track | null = null;
  events: { tick: number; event: ChaseEvent }[] = [];
  phase = '';
  offset = 0;
  private bestRtt = Infinity;

  constructor(url: string) {
    this.socket = io(url, { transports: ['websocket'], forceNew: true, reconnection: false });
    this.socket.onAny((event: string, payload: unknown) => {
      this.down.push(() => this.receive(event, payload));
    });
  }

  private receive(event: string, payload: unknown): void {
    if (event === 'chase:layout') this.track = (payload as { track: Track }).track;
    else if (event === 'chase:snap') {
      const s = payload as ChaseSnap;
      if (s.correctedFrom !== undefined) this.snaps = this.snaps.filter((x) => x.tick < s.correctedFrom!);
      if (this.snaps.length && s.tick < this.snaps.at(-1)!.tick) this.snaps = [];
      this.snaps.push(s);
      if (this.snaps.length > 64) this.snaps.shift();
    } else if (event === 'chase:events') {
      const m = payload as { tick: number; events: ChaseEvent[] };
      for (const e of m.events) this.events.push({ tick: m.tick, event: e });
    } else if (event === 'room:state') this.phase = (payload as { phase: string }).phase;
  }

  /** Delayed emit (with an optional delayed ack). */
  send(event: string, payload?: unknown, ack?: (r: never) => void): void {
    this.up.push(() => {
      const raw = this.socket as unknown as Raw;
      if (ack) raw.emit(event, payload, (r: never) => this.down.push(() => ack(r)));
      else raw.emit(event, payload);
    });
  }

  /** Clock sync like the net client: offset from the fastest ping. */
  async sync(n = 8): Promise<void> {
    for (let i = 0; i < n; i++) {
      await new Promise<void>((resolve) => {
        const t0 = performance.now();
        this.send('clock:ping', { t0 }, ((r: { t0: number; serverTime: number }) => {
          const t1 = performance.now();
          const rtt = t1 - t0;
          if (rtt < this.bestRtt) {
            this.bestRtt = rtt;
            this.offset = r.serverTime + rtt / 2 - t1;
          }
          resolve();
        }) as (r: never) => void);
      });
    }
  }

  get rtt(): number {
    return this.bestRtt;
  }

  /** The fractional tick this phone shows now, or null. */
  renderTick(now = performance.now()): number | null {
    const s = this.snaps.at(-1);
    if (!s) return null;
    const est = s.tick + ((now + this.offset - s.serverTime) * SIM_HZ) / 1000;
    return Math.max(0, Math.min(est - DELAY_TICKS, s.tick + MAX_EXTRAPOLATE));
  }

  /** The newest snapshot at or before tick t. */
  snapAt(t: number): ChaseSnap | null {
    let best: ChaseSnap | null = null;
    for (const s of this.snaps) if (s.tick <= t) best = s;
    return best ?? this.snaps[0] ?? null;
  }

  close(): void {
    this.socket.disconnect();
  }
}

let server: GameServer;
let url: string;
beforeAll(async () => {
  server = await startGameServer({ port: 0, host: '127.0.0.1', log: silentLogger, clientDist: null });
  url = `http://127.0.0.1:${server.port}`;
});
afterAll(async () => {
  await server.close();
});

interface RunResult {
  survivedS: number;
  crashed: boolean;
  actions: number;
  /** Actions where the bot's loop stalled past the frame showing the latest tick (harness timing). */
  late: number;
  lagStats: unknown;
  rtt: number;
  metres: number;
}

async function runBot(compensated: boolean, maxRunS: number): Promise<RunResult> {
  const phones = [new DelayedPhone(url), new DelayedPhone(url)];
  try {
    await Promise.all(phones.map((p) => new Promise<void>((r) => p.socket.once('connect', () => r()))));
    const [A, B] = phones as [DelayedPhone, DelayedPhone];
    const code = await new Promise<string>((resolve) =>
      A.send('room:create', { name: 'Ana', gameId: 'ghost-chase' }, ((r: { code: string }) => resolve(r.code)) as (r: never) => void),
    );
    await new Promise<void>((resolve) => B.send('room:join', { code, name: 'Ben' }, (() => resolve()) as (r: never) => void));
    for (const p of phones) {
      p.send('player:device', PHONE);
      p.send('player:ready', { ready: true });
    }
    await sleep(4 * ONE_WAY_MS);
    A.send('game:start', {});
    for (let i = 0; i < 400 && (!A.track || !B.track); i++) await sleep(5);
    if (!A.track || !B.track) throw new Error(`no track; phase ${A.phase}`);
    await Promise.all(phones.map((p) => p.sync()));
    for (const p of phones) p.send('game:placed', {});

    const acted = new Set<number>();
    let actions = 0;
    let late = 0;
    let goAt: number | null = null;
    let endAt: number | null = null;
    const track = A.track;
    const startedAt = performance.now();
    for (;;) {
      await sleep(2);
      const now = performance.now();
      if (A.events.some((e) => e.event.type === 'crash') || A.phase === 'results') {
        endAt = now;
        break;
      }
      if (now - startedAt > (maxRunS + 10) * 1000) throw new Error(`bot stuck; phase ${A.phase}, snaps ${A.snaps.length}`);
      const r = A.renderTick(now);
      const shown = r === null ? null : A.snapAt(r);
      if (shown && shown.phase === 'countdown') {
        // Warm the (memoised, CPU-heavy) window computation before the run, so the bot loop never stalls on it.
        for (const o of A.snaps.at(-1)!.obstacles) obstacleWindow(track, o);
      }
      if (r === null || !shown || shown.phase !== 'run') continue;
      goAt ??= now;
      if ((now - goAt) / 1000 >= maxRunS) break;
      const offset = shown.tick - shown.phaseTicks;
      let looked = 0;
      for (const o of A.snaps.at(-1)!.obstacles) {
        if (acted.has(o.id) || o.x < shown.ghost.x - 1) continue;
        if (++looked > 2) break; // only the next two obstacles (new ones get their window computed here)
        const w = obstacleWindow(track, o);
        if (!w) continue;
        const latest = offset + w.latest;
        if (r < latest - 0.5) continue;
        acted.add(o.id);
        actions++;
        // The phone in control at that tick acts; the phone shows the same render tick as A (synced clocks).
        const p = phones[shown.activeSlot]!;
        let pr = p.renderTick(now) ?? r;
        // The test thread also runs the server; if this loop stalled past the frame showing `latest`, the bot
        // still taps on that frame (like a phone whose touch handler ran late). The extra delay counts
        // against the 150 ms cap like any other latency.
        if (Math.round(pr) > latest) {
          late++;
          pr = latest + 0.49;
        }
        p.send(isGround(o.kind) ? 'input:jump' : 'input:slide', { renderTick: compensated ? pr : 1e9 });
      }
    }
    const room = server.rooms.get(code);
    const final = A.snaps.at(-1);
    return {
      survivedS: goAt === null ? 0 : ((endAt ?? performance.now()) - goAt) / 1000,
      crashed: endAt !== null,
      actions,
      late,
      lagStats: room?.lagStats ? { ...room.lagStats } : null,
      rtt: Math.max(A.rtt, B.rtt),
      metres: final ? scoreMetres(final.distance) : 0,
    };
  } finally {
    for (const p of phones) p.close();
  }
}

describe('lag compensation over delayed sockets (RTT 100 ms)', () => {
  it('a bot acting at the latest feasible tick it sees survives >= 30 s; uncompensated it crashes', async () => {
    const on = await runBot(true, 30);
    console.log(`[measure] compensated: ${JSON.stringify(on)}`);
    expect(on.rtt).toBeGreaterThanOrEqual(2 * ONE_WAY_MS);
    expect(on.crashed).toBe(false);
    expect(on.survivedS).toBeGreaterThanOrEqual(30);
    expect(on.actions).toBeGreaterThanOrEqual(5);

    const off = await runBot(false, 30);
    console.log(`[measure] uncompensated (applied on arrival): ${JSON.stringify(off)}`);
    expect(off.crashed).toBe(true);
  }, 90_000);
});
