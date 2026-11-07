/**
 * QA-1: NetClient.restoreSession() against a scripted fake socket (no server).
 * Covers: stored → reclaimed, stale → removed, offline/timeout → kept, idempotence, never throws.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { io as socketIo } from 'socket.io-client';
import { CONNECT_TIMEOUT_MS, createNetClient } from '../../src/net/net-client.js';
import { SessionStore, memoryStorage, type SessionStorage } from '../../src/net/session-store.js';
import type { NetClient } from '../../src/net/contract.js';

type Handler = (payload?: unknown) => void;
type AckFn = (event: string, payload: unknown) => Promise<unknown>;

/** Just enough of a socket.io-client Socket for SocketNetClient. */
class FakeSocket {
  connected = false;
  active = false;
  readonly calls: { event: string; payload: unknown }[] = [];
  private readonly handlers = new Map<string, Set<Handler>>();
  readonly io = { on: () => undefined, removeAllListeners: () => undefined };

  constructor(
    private readonly canConnect: boolean,
    private readonly ack: AckFn,
  ) {}

  connect(): this {
    this.active = true;
    if (this.canConnect && !this.connected) {
      queueMicrotask(() => {
        this.connected = true;
        this.fire('connect');
      });
    }
    return this;
  }
  disconnect(): this {
    this.connected = false;
    this.active = false;
    return this;
  }
  on(event: string, fn: Handler): this {
    let set = this.handlers.get(event);
    if (!set) this.handlers.set(event, (set = new Set()));
    set.add(fn);
    return this;
  }
  off(event: string, fn: Handler): this {
    this.handlers.get(event)?.delete(fn);
    return this;
  }
  removeAllListeners(): this {
    this.handlers.clear();
    return this;
  }
  emit(event: string, payload: unknown): this {
    this.calls.push({ event, payload });
    return this;
  }
  timeout(): { emitWithAck: AckFn } {
    return {
      emitWithAck: (event, payload) => {
        this.calls.push({ event, payload });
        return this.ack(event, payload);
      },
    };
  }
  fire(event: string, payload?: unknown): void {
    for (const fn of [...(this.handlers.get(event) ?? [])]) fn(payload);
  }
}

const TOKEN = 'a'.repeat(32);
const NEW_TOKEN = 'b'.repeat(32);

function seeded(...codes: string[]): SessionStorage {
  const storage = memoryStorage();
  const store = new SessionStore(storage);
  codes.forEach((code, i) => store.put({ code, playerId: `p_${i}`, seatToken: TOKEN, name: `Name${i}` }));
  return storage;
}

const clients: NetClient[] = [];
afterEach(() => {
  for (const c of clients.splice(0)) c.dispose();
  vi.useRealTimers();
});

function setup(storage: SessionStorage, opts: { connect?: boolean; join?: (payload: unknown) => Promise<unknown> } = {}) {
  const sockets: FakeSocket[] = [];
  const ack: AckFn = (event, payload) => {
    if (event === 'clock:ping') return Promise.resolve({ t0: (payload as { t0: number }).t0, serverTime: 1, tick: 0 });
    if (event === 'room:join') return opts.join ? opts.join(payload) : Promise.resolve({ ok: true, seatToken: NEW_TOKEN, playerId: 'p_1' });
    return Promise.reject(new Error(`unexpected ${event}`));
  };
  const factory = (() => {
    const s = new FakeSocket(opts.connect ?? true, ack);
    sockets.push(s);
    return s;
  }) as unknown as typeof socketIo;
  const client = createNetClient({ url: 'http://fake', storage, io: factory, now: () => 0 });
  clients.push(client);
  const joins = () => sockets.flatMap((s) => s.calls.filter((c) => c.event === 'room:join').map((c) => c.payload));
  return { client, sockets, joins, store: new SessionStore(storage) };
}

describe('restoreSession', () => {
  it('resolves null and opens no socket when nothing is stored', async () => {
    const { client, sockets } = setup(memoryStorage());
    await expect(client.restoreSession()).resolves.toBeNull();
    expect(sockets).toHaveLength(0);
    expect(client.getView().session).toBeNull();
  });

  it('rejoins the most recent stored room with its name and seat token', async () => {
    const { client, joins, store } = setup(seeded('ABCD', 'WXYZ'));
    const session = await client.restoreSession();
    expect(session).toEqual({ code: 'WXYZ', playerId: 'p_1', seatToken: NEW_TOKEN });
    expect(joins()).toEqual([{ code: 'WXYZ', name: 'Name1', seatToken: TOKEN }]);
    expect(client.getView().session).toEqual(session);
    expect(client.game.localPlayerId()).toBe('p_1');
    expect(store.get('WXYZ')?.seatToken).toBe(NEW_TOKEN); // refreshed entry
    expect(store.get('ABCD')).not.toBeNull(); // other rooms untouched
  });

  it('is idempotent: a second call returns the same result without a second join', async () => {
    const { client, joins } = setup(seeded('ABCD'), {
      join: () => Promise.resolve({ ok: true, seatToken: NEW_TOKEN, playerId: 'p_0' }),
    });
    const [a, b] = await Promise.all([client.restoreSession(), client.restoreSession()]);
    const c = await client.restoreSession();
    expect(a).toEqual(b);
    expect(c).toEqual(a);
    expect(joins()).toHaveLength(1);
  });

  it.each(['not_found', 'full', 'in_game'] as const)('removes the stale entry and resolves null on %s', async (error) => {
    const { client, store } = setup(seeded('ABCD'), { join: () => Promise.resolve({ ok: false, error }) });
    await expect(client.restoreSession()).resolves.toBeNull();
    expect(store.get('ABCD')).toBeNull();
    expect(client.getView().session).toBeNull();
  });

  it('QA-14: gives back a NEW seat (hold expired), removes the entry and resolves null', async () => {
    // Stored seat is p_0; the server no longer knows the token and seats us as p_9 in its lobby.
    const { client, sockets, store } = setup(seeded('ABCD'), {
      join: () => Promise.resolve({ ok: true, seatToken: NEW_TOKEN, playerId: 'p_9' }),
    });
    await expect(client.restoreSession()).resolves.toBeNull();
    const calls = sockets.flatMap((s) => s.calls.map((c) => c.event));
    expect(calls.filter((e) => e === 'room:leave')).toHaveLength(1);
    expect(calls.lastIndexOf('room:leave')).toBeGreaterThan(calls.indexOf('room:join'));
    expect(store.get('ABCD')).toBeNull();
    expect(client.getView().session).toBeNull();
    expect(client.getView().room).toBeNull();
    expect(client.game.localPlayerId()).toBeNull();
    // A later room:state for that room (sent by the server before it saw the leave) is not adopted.
    sockets[0]?.fire('room:state', {
      code: 'ABCD',
      phase: 'lobby',
      hostId: 'p_1',
      players: [],
      rematchVotes: [],
    });
    expect(client.getView().room).toBeNull();
    // Idempotent: no second join.
    await expect(client.restoreSession()).resolves.toBeNull();
    expect(sockets.flatMap((s) => s.calls).filter((c) => c.event === 'room:join')).toHaveLength(1);
  });

  it('removes the entry when the ack is invalid', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { client, store } = setup(seeded('ABCD'), { join: () => Promise.resolve({ ok: true, seatToken: 'short' }) });
    await expect(client.restoreSession()).resolves.toBeNull();
    expect(store.get('ABCD')).toBeNull();
    warn.mockRestore();
  });

  it('keeps the entry when the ack times out', async () => {
    const { client, store } = setup(seeded('ABCD'), { join: () => Promise.reject(new Error('operation has timed out')) });
    await expect(client.restoreSession()).resolves.toBeNull();
    expect(store.get('ABCD')?.seatToken).toBe(TOKEN);
  });

  it('keeps the entry when offline (no connection within the connect timeout)', async () => {
    vi.useFakeTimers();
    const { client, store, joins } = setup(seeded('ABCD'), { connect: false });
    const p = client.restoreSession();
    await vi.advanceTimersByTimeAsync(CONNECT_TIMEOUT_MS + 10);
    await expect(p).resolves.toBeNull();
    expect(joins()).toHaveLength(0);
    expect(store.get('ABCD')?.seatToken).toBe(TOKEN);
  });

  it('removes an entry whose stored name is no longer valid, without contacting the server', async () => {
    const storage = memoryStorage();
    new SessionStore(storage).put({ code: 'ABCD', playerId: 'p_0', seatToken: TOKEN, name: '' });
    const { client, sockets, store } = setup(storage);
    await expect(client.restoreSession()).resolves.toBeNull();
    expect(sockets).toHaveLength(0);
    expect(store.get('ABCD')).toBeNull();
  });

  it('never throws, even after dispose', async () => {
    const { client } = setup(seeded('ABCD'));
    client.dispose();
    await expect(client.restoreSession()).resolves.toBeNull();
  });
});
