/**
 * Socket.IO implementation of the NetClient contract (./contract.ts).
 * Every server → client payload and every ack is validated with @mobop/protocol before use.
 */
import { io as socketIo, type Socket } from 'socket.io-client';
import type { Court, Team } from '@mobop/sim';
import {
  INPUT_LIMITS,
  clockPingAckSchema,
  deviceInfoSchema,
  inputFlickSchema,
  inputTapSchema,
  playerNameSchema,
  roomCodeSchema,
  roomCreateAckSchema,
  roomJoinAckSchema,
  serverEventSchemas,
  teamSchema,
  type ClientToServerEvents,
  type RoomState,
  type ServerEventPayload,
  type ServerToClientEvents,
} from '@mobop/protocol';
import {
  JoinError,
  type DeviceMetrics,
  type GameStateSource,
  type NetClient,
  type NetView,
  type RoomSession,
} from './contract.js';
import { ClockSync } from './clock-sync.js';
import { SnapshotInterpolator } from './interpolation.js';
import { SessionStore, defaultStorage, type SessionStorage } from './session-store.js';

export interface NetClientOptions {
  url: string;
  storage?: SessionStorage;
  /** Monotonic client clock in ms. Default performance.now(). */
  now?: () => number;
  /** Socket factory (tests inject one to reach the raw socket). */
  io?: typeof socketIo;
}

type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
type ServerEvent = keyof typeof serverEventSchemas;

/** Ack timeout for room:create / room:join. */
export const ACK_TIMEOUT_MS = 5000;
/** Wait this long for a connection before a join fails with 'offline'. */
export const CONNECT_TIMEOUT_MS = 8000;
export const CLOCK_PING_INTERVAL_MS = 2000;
/** Right after connecting, ping this often until the regular interval takes over (QA-12). */
export const CLOCK_WARMUP_SPACING_MS = 200;
/** Length of the fast-ping warm-up after each connect. */
export const CLOCK_WARMUP_MS = 2000;
const CLOCK_PING_TIMEOUT_MS = 2000;
const ERROR_VISIBLE_MS = 4000;
/** After this many failed reconnect attempts the status becomes 'offline' (it keeps retrying). */
const OFFLINE_AFTER_ATTEMPTS = 4;
const REJOIN_RETRY_MS = 1000;

interface RawSocket {
  on(event: string, listener: (payload: unknown) => void): void;
}

const clamp = (v: number, limit: number): number => Math.min(limit, Math.max(-limit, v));

export function createNetClient(opts: NetClientOptions): NetClient {
  return new SocketNetClient(opts);
}

class SocketNetClient implements NetClient {
  private readonly now: () => number;
  private readonly store: SessionStore;
  private readonly makeSocket: typeof socketIo;
  private readonly url: string;
  private socket: GameSocket | null = null;
  private view: NetView = { status: 'idle', session: null, room: null, court: null, paused: null, lastError: null };
  private readonly listeners = new Set<() => void>();
  private readonly clock = new ClockSync();
  private readonly interp: SnapshotInterpolator;
  /** Display name used for the current session (needed to re-join). */
  private name = '';
  /** True once the server has (re)seated this socket in the session's room. */
  private joined = false;
  private everConnected = false;
  private lastDevice: DeviceMetrics | null = null;
  /** room:state that arrived before the ack that tells us its code. */
  private orphanRoomState: RoomState | null = null;
  /** game:layout that arrived before the ack (applied together with orphanRoomState). */
  private orphanCourt: Court | null = null;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private pingInterval: ReturnType<typeof setInterval> | null = null;
  private errorTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  /** Bumped on every (re)connect and disconnect; warm-up pings of an old connection check it. */
  private connectEpoch = 0;
  /** In-flight or finished restoreSession() (idempotent). */
  private restoring: Promise<RoomSession | null> | null = null;

  readonly game: GameStateSource;

  constructor(opts: NetClientOptions) {
    this.url = opts.url;
    this.now = opts.now ?? (() => performance.now());
    this.store = new SessionStore(opts.storage ?? defaultStorage());
    this.makeSocket = opts.io ?? socketIo;
    this.interp = new SnapshotInterpolator({ serverTimeAt: (t) => this.clock.serverTimeAt(t) });
    this.game = this.createGameSource();
  }

  // ---------- view store ----------

  getView(): NetView {
    return this.view;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private patch(p: Partial<NetView>): void {
    this.view = { ...this.view, ...p };
    for (const l of [...this.listeners]) l();
  }

  // ---------- rooms ----------

  async createRoom(name: string): Promise<RoomSession> {
    const parsedName = playerNameSchema.safeParse(name);
    if (!parsedName.success) throw new JoinError('invalid');
    await this.ensureConnected();
    const ack = await this.request('room:create', { name: parsedName.data }, roomCreateAckSchema);
    this.adoptSession({ code: ack.code, playerId: ack.playerId, seatToken: ack.seatToken }, parsedName.data);
    return { code: ack.code, playerId: ack.playerId, seatToken: ack.seatToken };
  }

  async joinRoom(code: string, name: string): Promise<RoomSession> {
    const parsedCode = roomCodeSchema.safeParse(code);
    const parsedName = playerNameSchema.safeParse(name);
    if (!parsedCode.success || !parsedName.success) throw new JoinError('invalid');
    const roomCode = parsedCode.data;
    const current = this.view.session;
    const seatToken =
      this.store.get(roomCode)?.seatToken ?? (current?.code === roomCode ? current.seatToken : undefined);

    await this.ensureConnected();
    const payload = seatToken ? { code: roomCode, name: parsedName.data, seatToken } : { code: roomCode, name: parsedName.data };
    const ack = await this.request('room:join', payload, roomJoinAckSchema);
    if (!ack.ok) {
      // A stored token for a room that is gone or already playing without us is useless now.
      this.store.remove(roomCode);
      throw new JoinError(ack.error);
    }
    const session = { code: roomCode, playerId: ack.playerId, seatToken: ack.seatToken };
    this.adoptSession(session, parsedName.data);
    return session;
  }

  restoreSession(): Promise<RoomSession | null> {
    this.restoring ??= this.doRestore().catch((err: unknown) => {
      console.warn('[net] restoreSession failed', err);
      return null;
    });
    return this.restoring;
  }

  private async doRestore(): Promise<RoomSession | null> {
    if (this.disposed) return null;
    if (this.view.session) return { ...this.view.session };
    const stored = this.store.latest();
    if (!stored) return null;
    const name = playerNameSchema.safeParse(stored.name);
    if (!name.success) {
      this.store.remove(stored.code);
      return null;
    }
    try {
      await this.ensureConnected();
      const ack = await this.request(
        'room:join',
        { code: stored.code, name: name.data, seatToken: stored.seatToken },
        roomJoinAckSchema,
      );
      if (!ack.ok) {
        // not_found / full / in_game: that seat is gone for good.
        this.store.remove(stored.code);
        return null;
      }
      if (this.disposed) return null;
      if (ack.playerId !== stored.playerId) {
        // QA-14: the hold expired and the server seated us as a NEW player. Restoring may only
        // reclaim the stored seat, so give that new seat straight back and stay on the menu.
        if (!this.view.session && this.socket?.connected) this.socket.emit('room:leave', {});
        this.store.remove(stored.code);
        if (this.orphanRoomState?.code === stored.code) {
          this.orphanRoomState = null;
          this.orphanCourt = null;
        }
        return null;
      }
      const current = this.getView().session; // re-read: it may have changed while awaiting
      if (current && current.code !== stored.code) {
        // The player created or joined another room while this was in flight; that one wins.
        return null;
      }
      const session = { code: stored.code, playerId: ack.playerId, seatToken: ack.seatToken };
      this.adoptSession(session, name.data);
      if (this.lastDevice) this.socket?.emit('player:device', this.lastDevice);
      return session;
    } catch (err) {
      // An unreadable ack means the entry cannot be used; offline or timeout may be temporary.
      if (err instanceof JoinError && err.code === 'invalid') this.store.remove(stored.code);
      return null;
    }
  }

  leaveRoom(): void {
    const s = this.view.session;
    if (!s) return;
    if (this.socket?.connected) this.socket.emit('room:leave', {});
    this.store.remove(s.code);
    this.dropSession();
  }

  // ---------- lobby / match commands ----------

  sendDevice(metrics: DeviceMetrics): void {
    const parsed = deviceInfoSchema.safeParse(metrics);
    if (!parsed.success) {
      console.warn('[net] device metrics out of range, not sent', metrics);
      return;
    }
    this.lastDevice = parsed.data;
    if (this.canSend()) this.socket?.emit('player:device', parsed.data);
  }

  setReady(ready: boolean): void {
    if (this.canSend()) this.socket?.emit('player:ready', { ready });
  }

  /** v2: teams are automatic; the server answers `player:team` with error 'teams_auto'. Kept for the contract. */
  setTeam(team: Team): void {
    if (!teamSchema.safeParse(team).success) return;
    if (this.canSend()) this.socket?.emit('player:team', { team });
  }

  startGame(): void {
    if (this.canSend()) this.socket?.emit('game:start', {});
  }

  confirmPlaced(): void {
    if (this.canSend()) this.socket?.emit('game:placed', {});
  }

  voteRematch(): void {
    if (this.canSend()) this.socket?.emit('game:rematch', {});
  }

  backToLobby(): void {
    if (this.canSend()) this.socket?.emit('game:lobby', {});
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopPings();
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    if (this.errorTimer) clearTimeout(this.errorTimer);
    const s = this.socket;
    this.socket = null;
    if (s) {
      s.io.removeAllListeners();
      s.removeAllListeners();
      s.disconnect();
    }
    this.listeners.clear();
  }

  // ---------- game source ----------

  private createGameSource(): GameStateSource {
    return {
      sample: (nowMs) => this.interp.sample(nowMs),
      drainEvents: () => this.interp.drainEvents(),
      latest: () => this.interp.latest(),
      court: () => this.view.court,
      localPlayerId: () => this.view.session?.playerId ?? null,
      flick: (input) => {
        const parsed = inputFlickSchema.safeParse({
          touchX: clamp(input.touchX, INPUT_LIMITS.coordMm),
          touchY: clamp(input.touchY, INPUT_LIMITS.coordMm),
          vx: clamp(input.vx, INPUT_LIMITS.speedMmS),
          vy: clamp(input.vy, INPUT_LIMITS.speedMmS),
          renderTick: this.currentRenderTick(),
        });
        if (parsed.success && this.canSendInput()) this.socket?.emit('input:flick', parsed.data);
      },
      tap: (input) => {
        const parsed = inputTapSchema.safeParse({
          touchX: clamp(input.touchX, INPUT_LIMITS.coordMm),
          touchY: clamp(input.touchY, INPUT_LIMITS.coordMm),
          renderTick: this.currentRenderTick(),
        });
        if (parsed.success && this.canSendInput()) this.socket?.emit('input:tap', parsed.data);
      },
    };
  }

  /** The tick the player was looking at: the last sampled render tick, floored. */
  private currentRenderTick(): number {
    const t = this.interp.renderTick ?? this.interp.renderTickAt(this.now()) ?? 0;
    return Math.max(0, Math.floor(t));
  }

  private canSend(): boolean {
    return !this.disposed && this.joined && this.socket?.connected === true;
  }

  private canSendInput(): boolean {
    return this.canSend() && this.view.room?.phase === 'playing';
  }

  // ---------- session ----------

  private adoptSession(session: RoomSession, name: string): void {
    const previous = this.view.session;
    if (previous && previous.code !== session.code) this.store.remove(previous.code); // the server left that seat
    this.store.put({ ...session, name });
    this.name = name;
    this.joined = true;
    const switched = !previous || previous.code !== session.code || previous.playerId !== session.playerId;
    if (switched) this.interp.reset();
    const orphan = this.orphanRoomState?.code === session.code ? this.orphanRoomState : null;
    const orphanCourt = orphan && orphan.phase !== 'lobby' ? this.orphanCourt : null;
    this.orphanRoomState = null;
    this.orphanCourt = null;
    if (switched) this.interp.setCourt(orphanCourt);
    this.patch({
      session: { ...session },
      status: this.socket?.connected ? 'connected' : this.view.status,
      ...(switched ? { room: orphan, court: orphanCourt, paused: null } : {}),
    });
  }

  private dropSession(): void {
    this.joined = false;
    this.interp.reset();
    this.orphanRoomState = null;
    this.orphanCourt = null;
    this.patch({ session: null, room: null, court: null, paused: null });
  }

  /** After a reconnect: reclaim the held seat with the stored token. */
  private rejoin(): void {
    const s = this.view.session;
    const socket = this.socket;
    if (!s || !socket?.connected || this.disposed) return;
    this.joined = false;
    this.patch({ status: 'reconnecting' });
    const name = this.name || this.store.get(s.code)?.name || 'Player';
    this.request('room:join', { code: s.code, name, seatToken: s.seatToken }, roomJoinAckSchema).then(
      (ack) => {
        if (this.view.session?.code !== s.code || this.disposed) return;
        if (!ack.ok) {
          this.store.remove(s.code);
          this.dropSession();
          this.showError({ code: 'session_lost', message: 'Your seat was given up. Join the room again.' });
          if (this.socket?.connected) this.patch({ status: 'connected' });
          return;
        }
        this.adoptSession({ code: s.code, playerId: ack.playerId, seatToken: ack.seatToken }, name);
        if (this.lastDevice) this.socket?.emit('player:device', this.lastDevice);
      },
      () => {
        // Ack timed out or was invalid: try again while the socket is up.
        this.later(() => {
          if (this.socket?.connected && !this.joined) this.rejoin();
        }, REJOIN_RETRY_MS);
      },
    );
  }

  // ---------- socket ----------

  private ensureSocket(): GameSocket {
    if (this.disposed) throw new JoinError('offline');
    if (this.socket) return this.socket;
    const socket: GameSocket = this.makeSocket(this.url, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 300,
      reconnectionDelayMax: 3000,
      timeout: 5000,
      autoConnect: false,
    });
    this.socket = socket;
    this.wire(socket);
    this.patch({ status: 'connecting' });
    socket.connect();
    return socket;
  }

  private ensureConnected(): Promise<void> {
    const socket = this.ensureSocket();
    if (socket.connected) return Promise.resolve();
    if (!socket.active) socket.connect(); // e.g. after an 'io server disconnect'
    return new Promise((resolve, reject) => {
      const done = (err?: JoinError): void => {
        clearTimeout(timer);
        this.timers.delete(timer);
        socket.off('connect', onConnect);
        if (err) reject(err);
        else resolve();
      };
      const onConnect = (): void => done();
      const timer = setTimeout(() => done(new JoinError('offline')), CONNECT_TIMEOUT_MS);
      this.timers.add(timer);
      socket.on('connect', onConnect);
    });
  }

  private wire(socket: GameSocket): void {
    socket.on('connect', () => {
      this.everConnected = true;
      this.clock.reset();
      this.startPings();
      if (this.view.session) this.rejoin();
      else this.patch({ status: 'connected' });
    });

    socket.on('disconnect', (reason) => {
      this.joined = false;
      this.stopPings();
      if (this.disposed) return;
      // 'io server disconnect': the server dropped us on purpose (e.g. this seat was opened elsewhere).
      // Socket.IO does not retry then, and retrying would steal the seat back.
      this.patch({ status: reason === 'io server disconnect' || reason === 'io client disconnect' ? 'offline' : 'reconnecting' });
    });

    socket.on('connect_error', () => {
      if (this.disposed) return;
      if (!this.everConnected && this.view.status === 'idle') this.patch({ status: 'connecting' });
    });

    socket.io.on('reconnect_attempt', (attempt) => {
      if (this.disposed) return;
      this.patch({ status: attempt >= OFFLINE_AFTER_ATTEMPTS ? 'offline' : this.everConnected ? 'reconnecting' : 'connecting' });
    });

    this.listen(socket, 'room:state', (room) => {
      const s = this.view.session;
      if (!s || room.code !== s.code) {
        // Can arrive before the create/join ack has been processed; adoptSession() picks it up.
        this.orphanRoomState = room;
        return;
      }
      const leftMatch = room.phase === 'lobby';
      if (leftMatch) this.interp.reset();
      this.patch({
        room,
        ...(leftMatch ? { court: null } : {}),
        ...(room.phase !== 'playing' ? { paused: null } : {}),
      });
    });

    this.listen(socket, 'game:layout', (layout) => {
      if (!this.view.session) {
        // Can arrive before the join ack has been processed (e.g. batched polling packets).
        this.orphanCourt = layout.court;
        return;
      }
      this.interp.reset();
      this.interp.setCourt(layout.court);
      this.patch({ court: layout.court });
    });

    this.listen(socket, 'game:snap', (snap) => {
      if (!this.view.session) return;
      this.interp.pushSnapshot(snap, this.now());
    });

    this.listen(socket, 'game:events', (msg) => {
      if (!this.view.session) return;
      this.interp.pushEvents(msg.tick, msg.events);
    });

    this.listen(socket, 'game:paused', (paused) => {
      if (!this.view.session) return;
      this.patch({ paused });
    });

    this.listen(socket, 'error', (err) => this.showError(err));
  }

  /** Validate a server → client payload; drop and warn when invalid. */
  private listen<E extends ServerEvent>(socket: GameSocket, event: E, handler: (data: ServerEventPayload<E>) => void): void {
    (socket as unknown as RawSocket).on(event, (raw: unknown) => {
      const parsed = serverEventSchemas[event].safeParse(raw);
      if (!parsed.success) {
        console.warn(`[net] dropped invalid ${event}`, parsed.error.issues.slice(0, 3));
        return;
      }
      if (!this.disposed) handler(parsed.data as ServerEventPayload<E>);
    });
  }

  /** Emit with an ack, a timeout and schema validation of the reply. */
  private async request<T>(
    event: 'room:create' | 'room:join',
    payload: unknown,
    schema: { safeParse(v: unknown): { success: true; data: T } | { success: false } },
  ): Promise<T> {
    const socket = this.socket;
    if (!socket?.connected) throw new JoinError('offline');
    let reply: unknown;
    try {
      const emitter = socket.timeout(ACK_TIMEOUT_MS) as unknown as {
        emitWithAck(e: string, p: unknown): Promise<unknown>;
      };
      reply = await emitter.emitWithAck(event, payload);
    } catch {
      throw new JoinError('timeout');
    }
    const parsed = schema.safeParse(reply);
    if (!parsed.success) {
      console.warn(`[net] invalid ${event} ack`, reply);
      throw new JoinError('invalid');
    }
    return parsed.data;
  }

  // ---------- clock sync ----------

  private startPings(): void {
    this.stopPings();
    // Pings at 0, 200, … 1800 ms, then every 2 s from the interval. Early RTTs are often inflated
    // (page still loading), so more samples in the first seconds let the min-RTT filter converge.
    const epoch = this.connectEpoch;
    for (let at = 0; at < CLOCK_WARMUP_MS; at += CLOCK_WARMUP_SPACING_MS) {
      this.later(() => {
        if (epoch === this.connectEpoch) this.ping();
      }, at);
    }
    this.pingInterval = setInterval(() => this.ping(), CLOCK_PING_INTERVAL_MS);
  }

  private stopPings(): void {
    this.connectEpoch++; // cancels pending warm-up pings of the previous connection
    if (this.pingInterval) clearInterval(this.pingInterval);
    this.pingInterval = null;
  }

  private ping(): void {
    const socket = this.socket;
    if (!socket?.connected || this.disposed) return;
    const t0 = this.now();
    const emitter = socket.timeout(CLOCK_PING_TIMEOUT_MS) as unknown as {
      emitWithAck(e: string, p: unknown): Promise<unknown>;
    };
    emitter.emitWithAck('clock:ping', { t0 }).then(
      (reply) => {
        const t1 = this.now();
        const parsed = clockPingAckSchema.safeParse(reply);
        if (!parsed.success || parsed.data.t0 !== t0) {
          if (!parsed.success) console.warn('[net] invalid clock:ping ack', reply);
          return;
        }
        this.clock.add({ t0, t1, serverTime: parsed.data.serverTime, tick: parsed.data.tick });
      },
      () => undefined, // a lost ping is simply skipped
    );
  }

  // ---------- helpers ----------

  private showError(err: { code: string; message: string }): void {
    if (this.errorTimer) clearTimeout(this.errorTimer);
    this.patch({ lastError: { code: err.code, message: err.message } });
    this.errorTimer = setTimeout(() => {
      this.errorTimer = null;
      if (!this.disposed) this.patch({ lastError: null });
    }, ERROR_VISIBLE_MS);
  }

  private later(fn: () => void, ms: number): void {
    const t = setTimeout(() => {
      this.timers.delete(t);
      if (!this.disposed) fn();
    }, ms);
    this.timers.add(t);
  }

  /** Diagnostics for tests and a debug overlay. */
  debugStats(): NetDebugStats {
    const now = this.now();
    const received = this.interp.newestReceivedAt();
    return {
      rttMs: this.clock.rtt(),
      offsetMs: this.clock.offset(),
      clockSamples: this.clock.sampleCount,
      renderTick: this.interp.renderTick,
      estimatedServerTick: this.interp.estimateServerTick(now),
      newestTick: this.interp.newest()?.tick ?? null,
      newestAgeMs: received === null ? null : now - received,
      buffered: this.interp.size,
    };
  }
}

export interface NetDebugStats {
  rttMs: number | null;
  offsetMs: number | null;
  clockSamples: number;
  renderTick: number | null;
  /** Server tick estimated from the clock and the newest snapshot (no delay, no cap). */
  estimatedServerTick: number | null;
  newestTick: number | null;
  /** How long ago the newest snapshot was handed to the interpolator. */
  newestAgeMs: number | null;
  buffered: number;
}

/** Diagnostics accessor that does not widen the NetClient contract. */
export function netDebugStats(client: NetClient): NetDebugStats | null {
  return client instanceof SocketNetClient ? client.debugStats() : null;
}
