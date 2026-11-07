import {
  AVATARS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  autoTeam,
  toSnapPlayer,
  type Avatar,
  type DeviceInfo,
  type ErrorCode,
  type GameSnap,
  type RoomJoinError,
  type RoomPhase,
  type RoomState,
  type ServerEventPayload,
  type ServerToClientEvents,
} from '@mobop/protocol';
import type { Court, DeviceSlot, Intent, SimState, Team } from '@mobop/sim';
import {
  newPlayerId,
  newSeatToken,
  newSeed,
  type Clock,
  type Logger,
  type Random,
  type SimApi,
  type TimerHandle,
  type Timers,
} from './deps.js';
import { FixedStepLoop } from './fixed-step-loop.js';

/** Where a room's outgoing messages go. `to === null` means every player in the room. */
export interface RoomSink {
  send<E extends keyof ServerToClientEvents>(to: string | null, event: E, payload: ServerEventPayload<E>): void;
}

export interface RoomDeps {
  sim: SimApi;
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
  /** Match length overrides passed to createMatch (test/dev env). Omitted = sim defaults. */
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

export interface MatchOverrides {
  pointsToWin?: number;
  matchSeconds?: number;
}

export type JoinResult =
  | { ok: true; playerId: string; seatToken: string; reclaimed: boolean }
  | { ok: false; error: RoomJoinError };

const STEP_MS = 1000 / 60;
const MAX_PENDING_INTENTS = 64;

/**
 * One room: membership, lobby rules, phase machine and (while playing) the authoritative match.
 * Transport-agnostic: it receives already-validated intents tagged with a server-known playerId,
 * and writes outgoing messages to a RoomSink.
 */
export class Room {
  phase: RoomPhase = 'lobby';
  hostId = '';
  /** Insertion order = join order. */
  private readonly seats = new Map<string, Seat>();
  private readonly rematchVotes = new Set<string>();
  private court: Court | null = null;
  private sim: SimState | null = null;
  private pending: Intent[] = [];
  private loopSteps = 0;
  private pauseTicker: TimerHandle | null = null;
  private readonly loop: FixedStepLoop;

  constructor(
    readonly code: string,
    private readonly d: RoomDeps,
  ) {
    this.loop = new FixedStepLoop({ now: d.now, timers: d.timers, stepMs: STEP_MS, onStep: () => this.tick() });
  }

  // ---------- read side ----------

  get size(): number {
    return this.seats.size;
  }

  get isLoopRunning(): boolean {
    return this.loop.isRunning;
  }

  get simState(): SimState | null {
    return this.sim;
  }

  get currentCourt(): Court | null {
    return this.court;
  }

  currentTick(): number {
    return this.sim?.tick ?? 0;
  }

  hasPlayer(id: string): boolean {
    return this.seats.has(id);
  }

  state(): RoomState {
    const slots = this.slotOrder();
    return {
      code: this.code,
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
    this.rebalanceTeams();
    return { ok: true, playerId: seat.id, seatToken: seat.seatToken, reclaimed: false };
  }

  /** After the transport has bound the player: broadcast state and catch the player up. */
  announce(playerId: string): void {
    this.migrateHostIfNeeded();
    if (this.court && this.phase !== 'lobby') this.d.sink.send(playerId, 'game:layout', { court: this.court });
    if (this.phase === 'arranging' && this.allPlacedAndConnected()) {
      this.startMatch();
      return;
    }
    this.broadcastState();
    if (this.phase === 'playing' && this.sim) {
      if (this.sim.paused && this.waitingFor().length === 0) this.resume();
      else this.sendPauseStatus();
      this.d.sink.send(playerId, 'game:snap', this.snap());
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
    if (this.phase === 'playing' && this.sim && !this.sim.paused) {
      this.sim = this.d.sim.setPaused(this.sim, true);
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

  /** v2: teams follow the player count (rebalanceTeams); a manual switch is always rejected. */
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
    const counts = this.teamCounts();
    if (counts[0] === 0 || counts[1] === 0) return this.fail(playerId, 'team_empty', 'Both teams need a player.');
    if (seats.some((s) => !s.device)) return this.fail(playerId, 'missing_device', 'A phone has not sent its size.');

    const slots: DeviceSlot[] = this.slotOrder().map((s) => ({
      playerId: s.id,
      team: s.team,
      widthMm: s.device?.widthMm ?? 0,
      heightMm: s.device?.heightMm ?? 0,
    }));
    try {
      this.court = this.d.sim.buildCourt(slots, { gapMm: this.d.gapMm });
    } catch (err) {
      return this.simFailure(playerId, 'buildCourt', err);
    }
    for (const s of seats) s.placed = false;
    this.phase = 'arranging';
    this.broadcastState();
    this.d.sink.send(null, 'game:layout', { court: this.court });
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

  /** Queue a validated intent. playerId always comes from the server's socket binding. */
  input(intent: Intent): void {
    const seat = this.seats.get(intent.playerId);
    if (!seat || !seat.connected || this.phase !== 'playing' || !this.sim || this.sim.paused) return;
    if (this.pending.length >= MAX_PENDING_INTENTS) return;
    this.pending.push(intent);
  }

  /** One authoritative 60 Hz step. Public for tests; normally driven by the fixed-step loop. */
  tick(): void {
    if (!this.sim) return;
    const intents = this.pending;
    this.pending = [];
    let result;
    try {
      result = this.d.sim.step(this.sim, intents);
    } catch (err) {
      this.simFailure(null, 'step', err);
      return;
    }
    this.sim = result.state;
    this.loopSteps++;
    if (result.events.length > 0) {
      this.d.sink.send(null, 'game:events', { tick: this.sim.tick, events: result.events });
    }
    if (result.events.some((e) => e.type === 'matchEnd')) {
      this.endMatch();
      return;
    }
    if (this.loopSteps % 2 === 0) this.d.sink.send(null, 'game:snap', this.snap());
  }

  dispose(): void {
    this.loop.stop();
    this.stopPauseTicker();
    for (const s of this.seats.values()) this.clearHold(s);
  }

  // ---------- internals ----------

  private startMatch(): boolean {
    if (!this.court) return false;
    try {
      const m = this.d.match;
      this.sim = this.d.sim.createMatch(this.court, {
        seed: newSeed(this.d.random),
        ...(m?.pointsToWin !== undefined ? { pointsToWin: m.pointsToWin } : {}),
        ...(m?.matchSeconds !== undefined ? { matchSeconds: m.matchSeconds } : {}),
      });
    } catch (err) {
      return this.simFailure(null, 'createMatch', err);
    }
    this.phase = 'playing';
    this.rematchVotes.clear();
    this.pending = [];
    this.loopSteps = 0;
    if (this.waitingFor().length > 0) {
      this.sim = this.d.sim.setPaused(this.sim, true);
      this.startPauseTicker();
    }
    this.broadcastState();
    this.d.sink.send(null, 'game:snap', this.snap());
    this.loop.start();
    this.d.log.info('match started', { room: this.code, players: this.seats.size });
    return true;
  }

  private endMatch(): void {
    this.loop.stop();
    this.stopPauseTicker();
    this.phase = 'results';
    this.rematchVotes.clear();
    if (this.sim) this.d.sink.send(null, 'game:snap', this.snap());
    this.broadcastState();
  }

  private resume(): void {
    if (!this.sim) return;
    this.sim = this.d.sim.setPaused(this.sim, false);
    this.stopPauseTicker();
    this.d.sink.send(null, 'game:paused', { paused: false, waitingFor: [], secondsLeft: 0 });
  }

  private resetToLobby(reason: string): void {
    this.loop.stop();
    this.stopPauseTicker();
    this.sim = null;
    this.court = null;
    this.pending = [];
    this.rematchVotes.clear();
    this.phase = 'lobby';
    for (const s of this.seats.values()) {
      s.ready = false;
      s.placed = false;
    }
    this.rebalanceTeams();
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
    // Outside the lobby the caller resets to the lobby, which rebalances.
    if (this.phase === 'lobby') this.rebalanceTeams();
  }

  /**
   * Automatic teams (gameplay-rules.md v2) by join order, host first:
   * 2 players → Coral, Cyan; 3 → Coral, Cyan, Cyan; 4 → Coral, Coral, Cyan, Cyan.
   * Only changes teams in the lobby; a running match keeps the teams it started with.
   */
  private rebalanceTeams(): void {
    if (this.phase !== 'lobby') return;
    const all = [...this.seats.values()];
    // Slimes match their team: Coral plays Pip then Zest, Cyan plays Splash then Jam.
    const byTeam: Record<Team, Avatar[]> = { 0: ['pip', 'zest'], 1: ['splash', 'jam'] };
    const used: Record<Team, number> = { 0: 0, 1: 0 };
    all.forEach((s, i) => {
      s.team = autoTeam(i, all.length);
      s.avatar = byTeam[s.team][used[s.team]++] ?? s.avatar;
    });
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
      paused: this.sim?.paused ?? false,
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

  /** Left-to-right order: coral (team 0) in join order, then cyan in join order. */
  private slotOrder(): Seat[] {
    const all = [...this.seats.values()];
    return [...all.filter((s) => s.team === 0), ...all.filter((s) => s.team === 1)];
  }

  private teamCounts(): [number, number] {
    const c: [number, number] = [0, 0];
    for (const s of this.seats.values()) c[s.team]++;
    return c;
  }

  private snap(): GameSnap {
    const s = this.sim;
    if (!s) throw new Error('snap() without a match');
    return {
      tick: s.tick,
      serverTime: this.d.serverTime(),
      phase: s.phase,
      phaseTicks: s.phaseTicks,
      paused: s.paused,
      ball: { x: s.ball.x, y: s.ball.y, vx: s.ball.vx, vy: s.ball.vy },
      ballAngle: s.ballAngle,
      players: s.players.slice(0, MAX_PLAYERS).map((p) => toSnapPlayer(p, s.tick)),
      score: [s.score[0], s.score[1]],
      serving: s.serving,
      touches: { team: s.touches.team, count: s.touches.count },
      clockTicks: s.clockTicks,
      goldenPoint: s.goldenPoint,
      winner: s.winner,
      mood: s.mood,
    };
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
