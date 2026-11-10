import {
  AVATARS,
  DEFAULT_GAME_ID,
  MAX_PLAYERS,
  MIN_PLAYERS,
  type Avatar,
  type BashSnap,
  type ChaseSnap,
  type DeviceInfo,
  type ErrorCode,
  type GameId,
  type GameSnap,
  type RoomJoinError,
  type RoomPhase,
  type RoomState,
} from '@mobop/protocol';
import type { Court, Intent, SimEvent, SimState, Team } from '@mobop/sim';
import type { ChaseEvent, ChaseIntent, ChaseState, Track } from '@mobop/chase-sim';
import type { Arena, BashEvent, BashIntent, BashState } from '@mobop/bash-sim';
import {
  newPlayerId,
  newSeatToken,
  newSeed,
  realBashSim,
  realChaseSim,
  type BashSimApi,
  type ChaseSimApi,
  type Clock,
  type Logger,
  type Random,
  type SimApi,
  type TimerHandle,
  type Timers,
} from './deps.js';
import { FixedStepLoop } from './fixed-step-loop.js';
import { GameRuntime, type DriverSlot, type GameIntent, type RoomSink, type TimedIntent } from './game-driver.js';
import { createBumperBashDriver, type BashOverrides } from './bumper-bash-driver.js';
import { createGhostChaseDriver } from './ghost-chase-driver.js';
import type { LagStats } from './lag-compensation.js';
import { createSlimeVolleyDriver } from './slime-volley-driver.js';

export type { RoomSink } from './game-driver.js';
export type { MatchOverrides } from './slime-volley-driver.js';
export type { BashOverrides } from './bumper-bash-driver.js';
import type { MatchOverrides } from './slime-volley-driver.js';

export interface RoomDeps {
  sim: SimApi;
  /** Ghost Chase sim. Default: the real @mobop/chase-sim. */
  chaseSim?: ChaseSimApi;
  /** Bumper Bash sim. Default: the real @mobop/bash-sim. */
  bashSim?: BashSimApi;
  /** Bumper Bash match length / lives overrides (test/dev env). Omitted = sim defaults. */
  bash?: BashOverrides;
  /** Monotonic ms, drives the game loop and seat holds. */
  now: Clock;
  /** Monotonic ms since server start, stamped on snapshots. */
  serverTime: Clock;
  timers: Timers;
  random: Random;
  log: Logger;
  sink: RoomSink;
  /** Seat hold after a disconnect (30 000 ms in production). */
  holdMs: number;
  gapMm: number;
  /** Slime Volley match length overrides passed to createMatch (test/dev env). Omitted = sim defaults. */
  match?: MatchOverrides;
  /** Called whenever the last seat is removed. */
  onEmpty?: () => void;
}

interface Seat {
  id: string;
  name: string;
  team: Team;
  ready: boolean;
  connected: boolean;
  placed: boolean;
  avatar: Avatar;
  device?: DeviceInfo;
  seatToken: string;
  heldUntil: number | null;
  holdTimer: TimerHandle | null;
}

export type JoinResult =
  | { ok: true; playerId: string; seatToken: string; reclaimed: boolean }
  | { ok: false; error: RoomJoinError };

type SlimeRuntime = GameRuntime<'slime-volley', Court, SimState, Intent, SimEvent, GameSnap>;
type ChaseRuntime = GameRuntime<'ghost-chase', Track, ChaseState, ChaseIntent, ChaseEvent, ChaseSnap>;
type BashRuntime = GameRuntime<'bumper-bash', Arena, BashState, BashIntent, BashEvent, BashSnap>;
type AnyRuntime = SlimeRuntime | ChaseRuntime | BashRuntime;

const STEP_MS = 1000 / 60;
const MAX_PENDING_INTENTS = 64;

function createRuntime(gameId: GameId, d: RoomDeps): AnyRuntime {
  if (gameId === 'ghost-chase') return new GameRuntime(createGhostChaseDriver(d.chaseSim ?? realChaseSim), d.sink, d.serverTime);
  if (gameId === 'bumper-bash') {
    return new GameRuntime(createBumperBashDriver(d.bashSim ?? realBashSim, d.bash), d.sink, d.serverTime);
  }
  return new GameRuntime(createSlimeVolleyDriver(d.sim, d.match), d.sink, d.serverTime);
}

/**
 * One room: membership, lobby rules, phase machine and (while playing) the authoritative match.
 * Transport-agnostic: it receives already-validated intents tagged with a server-known playerId,
 * and writes outgoing messages to a RoomSink. Everything game-specific goes through the room's
 * GameDriver (decision 0008); the game is fixed when the room is created.
 */
export class Room {
  phase: RoomPhase = 'lobby';
  hostId = '';
  readonly gameId: GameId;
  /** Insertion order = join order. */
  private readonly seats = new Map<string, Seat>();
  private readonly rematchVotes = new Set<string>();
  private readonly game: AnyRuntime;
  private pending: TimedIntent<GameIntent>[] = [];
  private loopSteps = 0;
  private pauseTicker: TimerHandle | null = null;
  private readonly loop: FixedStepLoop;

  constructor(
    readonly code: string,
    private readonly d: RoomDeps,
    gameId: GameId = DEFAULT_GAME_ID,
  ) {
    this.gameId = gameId;
    this.game = createRuntime(gameId, d);
    this.loop = new FixedStepLoop({ now: d.now, timers: d.timers, stepMs: STEP_MS, onStep: () => this.tick() });
  }

  // ---------- read side ----------

  get size(): number {
    return this.seats.size;
  }

  get isLoopRunning(): boolean {
    return this.loop.isRunning;
  }

  /** Slime Volley match state (null in a Ghost Chase room). */
  get simState(): SimState | null {
    const g = this.game;
    return g.gameId === 'slime-volley' ? g.state : null;
  }

  /** Slime Volley court (null in a Ghost Chase room). */
  get currentCourt(): Court | null {
    const g = this.game;
    return g.gameId === 'slime-volley' ? g.layout : null;
  }

  /** Ghost Chase run state (null in a Slime Volley room). */
  get chaseState(): ChaseState | null {
    const g = this.game;
    return g.gameId === 'ghost-chase' ? g.state : null;
  }

  /** Ghost Chase track (null in a Slime Volley room). */
  get currentTrack(): Track | null {
    const g = this.game;
    return g.gameId === 'ghost-chase' ? g.layout : null;
  }

  /** Bumper Bash match state (null in other rooms). */
  get bashState(): BashState | null {
    const g = this.game;
    return g.gameId === 'bumper-bash' ? g.state : null;
  }

  /** Bumper Bash arena (null in other rooms). */
  get currentArena(): Arena | null {
    const g = this.game;
    return g.gameId === 'bumper-bash' ? g.layout : null;
  }

  /** Best finished Ghost Chase distance in this room (mm); 0 for Slime Volley. */
  get best(): number {
    return this.game.best;
  }

  currentTick(): number {
    return this.game.tick();
  }

  hasPlayer(id: string): boolean {
    return this.seats.has(id);
  }

  state(): RoomState {
    const slots = this.slotOrder();
    return {
      code: this.code,
      gameId: this.gameId,
      phase: this.phase,
      hostId: this.hostId,
      players: [...this.seats.values()].map((s) => ({
        id: s.id,
        name: s.name,
        team: s.team,
        ready: s.ready,
        connected: s.connected,
        placed: s.placed,
        slot: slots.indexOf(s),
        avatar: s.avatar,
        ...(s.device ? { device: { ...s.device } } : {}),
      })),
      rematchVotes: [...this.rematchVotes],
    };
  }

  // ---------- membership ----------

  /** Seat a new player, or reclaim a held seat when `seatToken` matches. Does not broadcast; call announce(). */
  join(name: string, seatToken?: string): JoinResult {
    if (seatToken !== undefined) {
      const seat = [...this.seats.values()].find((s) => s.seatToken === seatToken);
      if (seat) {
        this.clearHold(seat);
        seat.connected = true;
        seat.name = name;
        this.d.log.info('seat reclaimed', { room: this.code, playerId: seat.id });
        return { ok: true, playerId: seat.id, seatToken: seat.seatToken, reclaimed: true };
      }
    }
    if (this.phase !== 'lobby') return { ok: false, error: 'in_game' };
    if (this.seats.size >= MAX_PLAYERS) return { ok: false, error: 'full' };

    const used = new Set([...this.seats.values()].map((s) => s.avatar));
    const avatar = AVATARS.find((a) => !used.has(a)) ?? AVATARS[0];
    const seat: Seat = {
      id: newPlayerId(this.d.random),
      name,
      team: 0,
      ready: false,
      connected: true,
      placed: false,
      avatar,
      seatToken: newSeatToken(this.d.random),
      heldUntil: null,
      holdTimer: null,
    };
    this.seats.set(seat.id, seat);
    if (!this.hostId || !this.seats.has(this.hostId)) this.hostId = seat.id;
    this.assignSeats();
    return { ok: true, playerId: seat.id, seatToken: seat.seatToken, reclaimed: false };
  }

  /** After the transport has bound the player: broadcast state and catch the player up. */
  announce(playerId: string): void {
    this.migrateHostIfNeeded();
    if (this.game.hasLayout && this.phase !== 'lobby') this.game.sendLayout(playerId);
    if (this.phase === 'arranging' && this.allPlacedAndConnected()) {
      this.startMatch();
      return;
    }
    this.broadcastState();
    if (this.phase === 'playing' && this.game.running) {
      if (this.game.paused && this.waitingFor().length === 0) this.resume();
      else this.sendPauseStatus();
      this.game.sendSnap(playerId);
    }
  }

  /** Socket dropped: hold the seat for holdMs; pause a running match. */
  disconnect(playerId: string): void {
    const seat = this.seats.get(playerId);
    if (!seat || !seat.connected) return;
    seat.connected = false;
    seat.heldUntil = this.d.now() + this.d.holdMs;
    seat.holdTimer = this.d.timers.setTimeout(() => this.expire(playerId), this.d.holdMs);
    this.d.log.info('seat held', { room: this.code, playerId, holdMs: this.d.holdMs });
    this.migrateHostIfNeeded();
    if (this.phase === 'playing' && this.game.running && !this.game.paused) {
      this.game.setPaused(true);
      this.startPauseTicker();
    }
    this.broadcastState();
    if (this.phase === 'playing') this.sendPauseStatus();
  }

  /** Explicit room:leave. A leave during a match sends everyone back to the lobby. */
  leave(playerId: string): void {
    if (!this.seats.has(playerId)) return;
    this.removeSeat(playerId);
    if (this.phase !== 'lobby') this.resetToLobby('player left');
    else this.broadcastState();
    this.checkEmpty();
  }

  // ---------- lobby ----------

  setDevice(playerId: string, device: DeviceInfo): void {
    const seat = this.seats.get(playerId);
    if (!seat) return;
    seat.device = { ...device };
    this.broadcastState();
  }

  setReady(playerId: string, ready: boolean): boolean {
    const seat = this.seats.get(playerId);
    if (!seat) return false;
    if (this.phase !== 'lobby') return this.fail(playerId, 'wrong_phase', 'Ready can only change in the lobby.');
    seat.ready = ready;
    this.broadcastState();
    return true;
  }

  /** Teams follow the player count (Slime Volley) or do not exist (Ghost Chase, Bumper Bash): a manual switch is always rejected. */
  setTeam(playerId: string, _team: Team): boolean {
    if (!this.seats.has(playerId)) return false;
    return this.fail(playerId, 'teams_auto', 'Teams are picked automatically from the number of players.');
  }

  start(playerId: string): boolean {
    if (this.phase !== 'lobby') return this.fail(playerId, 'wrong_phase', 'The game has already started.');
    if (playerId !== this.hostId) return this.fail(playerId, 'not_host', 'Only the host can start the game.');
    const seats = [...this.seats.values()];
    if (seats.length < MIN_PLAYERS) return this.fail(playerId, 'not_enough_players', 'Need at least 2 players.');
    if (seats.some((s) => !s.connected)) return this.fail(playerId, 'player_disconnected', 'A player is reconnecting.');
    if (seats.some((s) => !s.ready)) return this.fail(playerId, 'not_all_ready', 'Everyone must be ready.');
    const gameError = this.game.driver.checkStart(seats);
    if (gameError) return this.fail(playerId, gameError.code, gameError.message);
    if (seats.some((s) => !s.device)) return this.fail(playerId, 'missing_device', 'A phone has not sent its size.');

    const slots: DriverSlot[] = this.slotOrder().map((s) => ({
      playerId: s.id,
      team: s.team,
      widthMm: s.device?.widthMm ?? 0,
      heightMm: s.device?.heightMm ?? 0,
    }));
    try {
      this.game.build(slots, this.d.gapMm);
    } catch (err) {
      return this.simFailure(playerId, this.game.driver.simNames.build, err);
    }
    for (const s of seats) s.placed = false;
    this.phase = 'arranging';
    this.broadcastState();
    this.game.sendLayout(null);
    return true;
  }

  placed(playerId: string): boolean {
    const seat = this.seats.get(playerId);
    if (!seat) return false;
    if (this.phase !== 'arranging') return this.fail(playerId, 'wrong_phase', 'Not arranging phones.');
    seat.placed = true;
    if (this.allPlacedAndConnected()) return this.startMatch();
    this.broadcastState();
    return true;
  }

  rematch(playerId: string): boolean {
    if (!this.seats.has(playerId)) return false;
    if (this.phase !== 'results') return this.fail(playerId, 'wrong_phase', 'The match is not over.');
    this.rematchVotes.add(playerId);
    const connected = [...this.seats.values()].filter((s) => s.connected);
    if (connected.every((s) => this.rematchVotes.has(s.id))) return this.startMatch();
    this.broadcastState();
    return true;
  }

  /** Back to Lobby (results or arranging): whole room to the lobby, ready + placed cleared, seats and teams kept. */
  backToLobby(playerId: string): boolean {
    if (!this.seats.has(playerId)) return false;
    if (this.phase !== 'results' && this.phase !== 'arranging') {
      return this.fail(playerId, 'wrong_phase', 'Back to Lobby is only possible on the results or arrange screen.');
    }
    this.resetToLobby(`back to lobby by ${playerId}`);
    return true;
  }

  // ---------- match ----------

  /**
   * Queue a validated intent. playerId always comes from the server's socket binding. Other games' intents
   * are dropped. `renderTick` (Ghost Chase): the tick the phone showed; the driver's lag compensation
   * applies the intent there (at most CHASE_LIMITS.rewindMaxTicks back). null = the current tick.
   */
  input(intent: GameIntent, renderTick: number | null = null): void {
    const seat = this.seats.get(intent.playerId);
    if (!seat || !seat.connected || this.phase !== 'playing' || !this.game.running || this.game.paused) return;
    if (!this.game.driver.accepts(intent)) return;
    if (this.pending.length >= MAX_PENDING_INTENTS) return;
    this.pending.push({ intent, renderTick });
  }

  /** Lag compensation counters of this room (Ghost Chase), or null. */
  get lagStats(): LagStats | null {
    return this.game.lagStats;
  }

  /** One authoritative 60 Hz step. Public for tests; normally driven by the fixed-step loop. */
  tick(): void {
    // Only a playing room steps (the loop is stopped at results; a stray call must not send anything).
    if (!this.game.running || this.phase !== 'playing') return;
    const intents = this.pending;
    this.pending = [];
    let over: boolean;
    try {
      over = this.game.step(intents);
    } catch (err) {
      this.simFailure(null, 'step', err);
      return;
    }
    this.loopSteps++;
    if (over) {
      this.endMatch();
      return;
    }
    // A rewind rewrote the past: send the correction at once instead of waiting for the 30 Hz slot.
    if (this.loopSteps % 2 === 0 || this.game.snapDue) this.game.sendSnap(null);
  }

  dispose(): void {
    this.loop.stop();
    this.stopPauseTicker();
    for (const s of this.seats.values()) this.clearHold(s);
  }

  // ---------- internals ----------

  private startMatch(): boolean {
    if (!this.game.hasLayout) return false;
    try {
      this.game.create(newSeed(this.d.random));
    } catch (err) {
      return this.simFailure(null, this.game.driver.simNames.create, err);
    }
    this.phase = 'playing';
    this.rematchVotes.clear();
    this.pending = [];
    this.loopSteps = 0;
    if (this.waitingFor().length > 0) {
      this.game.setPaused(true);
      this.startPauseTicker();
    }
    this.broadcastState();
    this.game.sendSnap(null);
    this.loop.start();
    this.d.log.info('match started', { room: this.code, game: this.gameId, players: this.seats.size });
    return true;
  }

  private endMatch(): void {
    this.loop.stop();
    this.stopPauseTicker();
    this.phase = 'results';
    this.rematchVotes.clear();
    this.game.sendSnap(null);
    this.broadcastState();
  }

  private resume(): void {
    if (!this.game.running) return;
    this.game.setPaused(false);
    this.stopPauseTicker();
    this.d.sink.send(null, 'game:paused', { paused: false, waitingFor: [], secondsLeft: 0 });
  }

  private resetToLobby(reason: string): void {
    this.loop.stop();
    this.stopPauseTicker();
    this.game.clear();
    this.pending = [];
    this.rematchVotes.clear();
    this.phase = 'lobby';
    for (const s of this.seats.values()) {
      s.ready = false;
      s.placed = false;
    }
    this.assignSeats();
    this.d.log.info('room back to lobby', { room: this.code, reason });
    this.broadcastState();
  }

  private expire(playerId: string): void {
    const seat = this.seats.get(playerId);
    if (!seat || seat.connected) return;
    seat.holdTimer = null;
    this.d.log.info('seat expired', { room: this.code, playerId });
    this.removeSeat(playerId);
    if (this.phase !== 'lobby') this.resetToLobby('seat expired');
    else this.broadcastState();
    this.checkEmpty();
  }

  private removeSeat(playerId: string): void {
    const seat = this.seats.get(playerId);
    if (!seat) return;
    this.clearHold(seat);
    this.seats.delete(playerId);
    this.rematchVotes.delete(playerId);
    this.migrateHostIfNeeded();
    // Outside the lobby the caller resets to the lobby, which reassigns.
    if (this.phase === 'lobby') this.assignSeats();
  }

  /** Teams and avatars by join order (driver rules). Only in the lobby; a running match keeps its seats. */
  private assignSeats(): void {
    if (this.phase !== 'lobby') return;
    this.game.driver.assignSeats([...this.seats.values()]);
  }

  private checkEmpty(): void {
    if (this.seats.size === 0) {
      this.dispose();
      this.d.onEmpty?.();
    }
  }

  private clearHold(seat: Seat): void {
    if (seat.holdTimer) this.d.timers.clearTimeout(seat.holdTimer);
    seat.holdTimer = null;
    seat.heldUntil = null;
  }

  private migrateHostIfNeeded(): void {
    const host = this.seats.get(this.hostId);
    if (host?.connected) return;
    let next = [...this.seats.values()].find((s) => s.connected);
    // Nobody is connected: keep a held host; otherwise fall back to the oldest seat.
    if (!next && !host) next = this.seats.values().next().value;
    if (next && next.id !== this.hostId) {
      this.hostId = next.id;
      this.d.log.info('host migrated', { room: this.code, hostId: next.id });
    }
  }

  private allPlacedAndConnected(): boolean {
    return [...this.seats.values()].every((s) => s.placed && s.connected);
  }

  private waitingFor(): string[] {
    return [...this.seats.values()].filter((s) => !s.connected).map((s) => s.id);
  }

  private secondsLeft(): number {
    const deadlines = [...this.seats.values()].flatMap((s) => (s.heldUntil === null ? [] : [s.heldUntil]));
    if (deadlines.length === 0) return 0;
    return Math.max(0, Math.ceil((Math.min(...deadlines) - this.d.now()) / 1000));
  }

  private sendPauseStatus(): void {
    const waitingFor = this.waitingFor();
    this.d.sink.send(null, 'game:paused', {
      paused: this.game.paused,
      waitingFor,
      secondsLeft: this.secondsLeft(),
    });
  }

  private startPauseTicker(): void {
    if (this.pauseTicker) return;
    const tickPause = (): void => {
      this.pauseTicker = null;
      if (this.phase !== 'playing' || this.waitingFor().length === 0) return;
      this.sendPauseStatus();
      this.pauseTicker = this.d.timers.setTimeout(tickPause, 1000);
    };
    this.pauseTicker = this.d.timers.setTimeout(tickPause, 1000);
  }

  private stopPauseTicker(): void {
    if (this.pauseTicker) this.d.timers.clearTimeout(this.pauseTicker);
    this.pauseTicker = null;
  }

  /** Left-to-right table order (driver rules). */
  private slotOrder(): Seat[] {
    return this.game.driver.slotOrder([...this.seats.values()]);
  }

  private broadcastState(): void {
    this.d.sink.send(null, 'room:state', this.state());
  }

  private fail(playerId: string, code: ErrorCode, message: string): false {
    this.d.sink.send(playerId, 'error', { code, message });
    return false;
  }

  private simFailure(playerId: string | null, where: string, err: unknown): false {
    const message = err instanceof Error ? err.message : String(err);
    this.d.log.warn(`sim ${where} failed`, { room: this.code, error: message });
    this.d.sink.send(playerId, 'error', { code: 'sim_error', message: `${where}: ${message}`.slice(0, 200) });
    if (this.phase !== 'lobby') this.resetToLobby(`sim ${where} failed`);
    return false;
  }
}
