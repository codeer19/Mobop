import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server, type Socket } from 'socket.io';
import { DEFAULT_GAP_MM } from '@mobop/sim';
import {
  DEFAULT_GAME_ID,
  SEAT_HOLD_SECONDS,
  clientEventSchemas,
  type Ack,
  type ClientEventData,
  type ClientToServerEvents,
  type ClockPingAck,
  type RoomCreateAck,
  type RoomJoinAck,
  type ServerToClientEvents,
} from '@mobop/protocol';
import {
  consoleLogger,
  cryptoRandom,
  realSim,
  systemClock,
  systemTimers,
  type Clock,
  type Logger,
  type BashSimApi,
  type ChaseSimApi,
  type Random,
  type SimApi,
  type Timers,
} from './deps.js';
import { RoomRegistry } from './room-registry.js';
import type { BashOverrides, MatchOverrides, Room, RoomSink } from './room.js';
import { TokenBucket } from './token-bucket.js';
import { clientDistFromEnv, createStaticHandler } from './static-files.js';

export interface GameServerOptions {
  /** 0 = ephemeral port. */
  port?: number;
  host?: string;
  /** Allowed CORS origin(s). Default '*' (any origin; dev). */
  corsOrigin?: string | string[];
  holdMs?: number;
  /** Points to win / match length overrides for every room (env POINTS_TO_WIN, MATCH_SECONDS). */
  match?: MatchOverrides;
  emptyRoomMs?: number;
  gapMm?: number;
  sim?: SimApi;
  /** Ghost Chase sim. Default: the real @mobop/chase-sim. */
  chaseSim?: ChaseSimApi;
  /** Bumper Bash sim. Default: the real @mobop/bash-sim. */
  bashSim?: BashSimApi;
  /** Bumper Bash match length / lives overrides for every room (env BASH_SECONDS, BASH_LIVES). */
  bash?: BashOverrides;
  log?: Logger;
  now?: Clock;
  timers?: Timers;
  random?: Random;
  /** Max input events (flick + tap + jump + slide + drive) per socket per second. */
  inputsPerSecond?: number;
  /**
   * Folder with the built web client to serve over HTTP (SPA fallback to index.html).
   * Default: env CLIENT_DIST, else apps/client/dist. `null` disables static serving.
   */
  clientDist?: string | null;
}

/** Origins of the Capacitor app's bundled web view (androidScheme 'http'; the others cover config changes and iOS). */
export const APP_ORIGINS: readonly string[] = ['http://localhost', 'https://localhost', 'capacitor://localhost'];

/** An explicit origin list always also admits the Android app; '*' already admits everything. */
export function withAppOrigins(origin: string | string[]): string | string[] {
  if (origin === '*') return '*';
  const list = Array.isArray(origin) ? origin : [origin];
  return [...new Set([...list, ...APP_ORIGINS])];
}

export function isOriginAllowed(origin: string, allowed: string | string[]): boolean {
  if (allowed === '*') return true;
  return (Array.isArray(allowed) ? allowed : [allowed]).includes(origin);
}

export interface GameServer {
  readonly port: number;
  readonly http: HttpServer;
  readonly io: Server<ClientToServerEvents, ServerToClientEvents>;
  readonly rooms: RoomRegistry;
  close(): Promise<void>;
}

type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents>;
type ClientEvent = keyof typeof clientEventSchemas;
type Parsed<E extends ClientEvent> = ClientEventData<E>;

interface Binding {
  room: Room;
  playerId: string;
}

/** Untyped view used at the trust boundary: every payload arrives as `unknown` and is parsed by zod. */
interface RawSocket {
  on(event: string, listener: (...args: unknown[]) => void): void;
}
interface RawEmitter {
  emit(event: string, payload: unknown): boolean;
}

const channel = (code: string): string => `room:${code}`;

export async function startGameServer(opts: GameServerOptions = {}): Promise<GameServer> {
  const log = opts.log ?? consoleLogger;
  const now = opts.now ?? systemClock;
  const timers = opts.timers ?? systemTimers;
  const t0 = now();
  const serverTime: Clock = () => now() - t0;
  const inputsPerSecond = opts.inputsPerSecond ?? 30;

  const corsOrigin = withAppOrigins(opts.corsOrigin ?? '*');
  const clientDist = opts.clientDist === undefined ? clientDistFromEnv() : opts.clientDist;
  const serveStatic = clientDist === null ? null : createStaticHandler({ root: clientDist, log });
  serveStatic?.ready(); // logs the build hint once at startup when the dist folder is missing

  const http = createServer((req, res) => {
    const pathname = (req.url ?? '/').split('?')[0];
    if (pathname === '/health') {
      const origin = req.headers.origin;
      const headers: Record<string, string> = { 'content-type': 'text/plain', 'cache-control': 'no-store' };
      if (origin !== undefined && isOriginAllowed(origin, corsOrigin)) {
        headers['access-control-allow-origin'] = corsOrigin === '*' ? '*' : origin;
        headers.vary = 'Origin';
      }
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { ...headers, 'access-control-allow-methods': 'GET' }).end();
        return;
      }
      if (req.method === 'GET' || req.method === 'HEAD') {
        res.writeHead(200, headers).end(req.method === 'HEAD' ? undefined : 'ok');
        return;
      }
    }
    if (serveStatic?.(req, res)) return;
    res.writeHead(404, { 'content-type': 'text/plain' }).end('not found');
  });

  const io = new Server<ClientToServerEvents, ServerToClientEvents>(http, {
    cors: { origin: corsOrigin },
    serveClient: false,
    maxHttpBufferSize: 16 * 1024,
  });

  let closing = false;
  const sockets = new Map<string, GameSocket>(); // playerId -> socket
  const bindings = new WeakMap<GameSocket, Binding>();

  const sinkFor = (code: string): RoomSink => ({
    send(to, event, payload) {
      if (to === null) {
        (io.to(channel(code)) as unknown as RawEmitter).emit(event, payload);
      } else {
        const s = sockets.get(to);
        if (s) (s as unknown as RawEmitter).emit(event, payload);
      }
    },
  });

  const rooms = new RoomRegistry({
    sim: opts.sim ?? realSim,
    ...(opts.chaseSim ? { chaseSim: opts.chaseSim } : {}),
    ...(opts.bashSim ? { bashSim: opts.bashSim } : {}),
    ...(opts.bash ? { bash: { ...opts.bash } } : {}),
    now,
    serverTime,
    timers,
    random: opts.random ?? cryptoRandom,
    log,
    holdMs: opts.holdMs ?? SEAT_HOLD_SECONDS * 1000,
    gapMm: opts.gapMm ?? DEFAULT_GAP_MM,
    ...(opts.match ? { match: { ...opts.match } } : {}),
    emptyRoomMs: opts.emptyRoomMs ?? 60_000,
    sinkFor,
  });

  const bind = (socket: GameSocket, room: Room, playerId: string): void => {
    const previous = sockets.get(playerId);
    if (previous && previous !== socket) {
      // Same seat opened from a new connection: retire the old one without marking the seat disconnected.
      bindings.delete(previous);
      void previous.leave(channel(room.code));
      previous.disconnect(true);
    }
    sockets.set(playerId, socket);
    bindings.set(socket, { room, playerId });
    void socket.join(channel(room.code));
    rooms.touch(room.code);
  };

  const unbind = (socket: GameSocket): Binding | undefined => {
    const b = bindings.get(socket);
    if (!b) return undefined;
    bindings.delete(socket);
    if (sockets.get(b.playerId) === socket) sockets.delete(b.playerId);
    void socket.leave(channel(b.room.code));
    return b;
  };

  io.on('connection', (socket) => {
    const inputBucket = new TokenBucket(inputsPerSecond, inputsPerSecond, now);
    const controlBucket = new TokenBucket(40, 20, now);
    let lastRateLog = -Infinity;

    const on = <E extends ClientEvent, R = never>(
      event: E,
      bucket: TokenBucket,
      handler: (data: Parsed<E>, ack: Ack<R> | null) => void,
    ): void => {
      (socket as unknown as RawSocket).on(event, (raw: unknown, ack: unknown) => {
        if (!bucket.take()) {
          const t = now();
          if (t - lastRateLog > 1000) {
            lastRateLog = t;
            log.warn('rate limited', { socket: socket.id, event });
          }
          return;
        }
        const parsed = clientEventSchemas[event].safeParse(raw);
        if (!parsed.success) {
          log.warn('invalid payload dropped', {
            socket: socket.id,
            event,
            issues: parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`),
          });
          socket.emit('error', { code: 'invalid_payload', message: `${event}: invalid payload` });
          return;
        }
        try {
          handler(parsed.data as Parsed<E>, typeof ack === 'function' ? (ack as Ack<R>) : null);
        } catch (err) {
          log.warn('handler failed', { event, error: err instanceof Error ? err.message : String(err) });
        }
      });
    };

    const bound = (): Binding | null => {
      const b = bindings.get(socket) ?? null;
      if (!b) socket.emit('error', { code: 'not_in_room', message: 'Join a room first.' });
      return b;
    };

    const leaveCurrent = (): void => {
      const b = unbind(socket);
      if (b) b.room.leave(b.playerId);
    };

    on<'room:create', RoomCreateAck>('room:create', controlBucket, (data, ack) => {
      leaveCurrent();
      const room = rooms.create(data.gameId ?? DEFAULT_GAME_ID);
      const res = room.join(data.name);
      if (!res.ok) return; // cannot happen for a fresh room
      bind(socket, room, res.playerId);
      ack?.({ ok: true, code: room.code, seatToken: res.seatToken, playerId: res.playerId });
      room.announce(res.playerId);
    });

    on<'room:join', RoomJoinAck>('room:join', controlBucket, (data, ack) => {
      const room = rooms.get(data.code);
      if (!room) {
        ack?.({ ok: false, error: 'not_found' });
        return;
      }
      const current = bindings.get(socket);
      if (current && !(current.room === room && data.seatToken !== undefined)) leaveCurrent();
      const res = room.join(data.name, data.seatToken);
      if (!res.ok) {
        ack?.({ ok: false, error: res.error });
        return;
      }
      bind(socket, room, res.playerId);
      ack?.({ ok: true, seatToken: res.seatToken, playerId: res.playerId });
      room.announce(res.playerId);
    });

    on('room:leave', controlBucket, () => leaveCurrent());

    on('player:device', controlBucket, (data) => {
      const b = bound();
      if (b) b.room.setDevice(b.playerId, data);
    });
    on('player:ready', controlBucket, (data) => {
      const b = bound();
      if (b) b.room.setReady(b.playerId, data.ready);
    });
    on('player:team', controlBucket, (data) => {
      const b = bound();
      if (b) b.room.setTeam(b.playerId, data.team);
    });
    on('game:start', controlBucket, () => {
      const b = bound();
      if (b) b.room.start(b.playerId);
    });
    on('game:placed', controlBucket, () => {
      const b = bound();
      if (b) b.room.placed(b.playerId);
    });
    on('game:rematch', controlBucket, () => {
      const b = bound();
      if (b) b.room.rematch(b.playerId);
    });
    on('game:lobby', controlBucket, () => {
      const b = bound();
      if (b) b.room.backToLobby(b.playerId);
    });

    on('input:flick', inputBucket, (data) => {
      const b = bindings.get(socket);
      if (b) b.room.input({ kind: 'flick', playerId: b.playerId, ...data });
    });
    on('input:tap', inputBucket, (data) => {
      const b = bindings.get(socket);
      if (b) b.room.input({ kind: 'tap', playerId: b.playerId, ...data });
    });
    // Ghost Chase: lag compensation applies the intent at renderTick (clamped to <= 150 ms back);
    // relay control at that tick is decided by the sim. playerId comes from the binding only.
    on('input:jump', inputBucket, (data) => {
      const b = bindings.get(socket);
      if (b) b.room.input({ kind: 'jump', playerId: b.playerId }, data.renderTick);
    });
    on('input:slide', inputBucket, (data) => {
      const b = bindings.get(socket);
      if (b) b.room.input({ kind: 'slide', playerId: b.playerId }, data.renderTick);
    });

    // Bumper Bash: one swipe = one drive impulse. Shares the per-socket input bucket. No lag compensation in v1:
    // renderTick is validated and passed on, and the driver applies the swipe on the current tick.
    on('input:drive', inputBucket, (data) => {
      const b = bindings.get(socket);
      if (b) b.room.input({ kind: 'drive', playerId: b.playerId, vx: data.vx, vy: data.vy }, data.renderTick);
    });

    on<'clock:ping', ClockPingAck>('clock:ping', controlBucket, (data, ack) => {
      ack?.({ t0: data.t0, serverTime: serverTime(), tick: bindings.get(socket)?.room.currentTick() ?? 0 });
    });

    socket.on('disconnect', () => {
      const b = unbind(socket);
      if (b && !closing) b.room.disconnect(b.playerId);
    });
  });

  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(opts.port ?? 0, opts.host, () => {
      http.off('error', reject);
      resolve();
    });
  });
  const port = (http.address() as AddressInfo).port;

  return {
    port,
    http,
    io,
    rooms,
    close: async () => {
      closing = true;
      await new Promise<void>((resolve) => {
        void io.close(() => resolve());
      });
      rooms.dispose();
    },
  };
}
