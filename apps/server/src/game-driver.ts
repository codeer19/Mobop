/**
 * Game drivers (decision 0008): everything game-specific a Room needs, behind one interface.
 * The Room keeps membership, the phase machine, seat holds, votes and the 60 Hz loop; the driver
 * supplies seat rules, start checks, the sim calls and the wire messages of its game.
 */
import type {
  Avatar,
  DeviceInfo,
  ErrorCode,
  GameId,
  ServerEventPayload,
  ServerToClientEvents,
} from '@mobop/protocol';
import type { Intent, Team } from '@mobop/sim';
import type { ChaseIntent } from '@mobop/chase-sim';
import type { BashIntent } from '@mobop/bash-sim';
import { LagCompensator, type LagCompSpec, type LagStats, type TimedIntent } from './lag-compensation.js';

export type { TimedIntent } from './lag-compensation.js';

/** Where a room's outgoing messages go. `to === null` means every player in the room. */
export interface RoomSink {
  send<E extends keyof ServerToClientEvents>(to: string | null, event: E, payload: ServerEventPayload<E>): void;
}

/** Every intent a room can queue. playerId always comes from the server's socket binding. */
export type GameIntent = Intent | ChaseIntent | BashIntent;

/** The seat fields a driver may read, and (in assignSeats) write. */
export interface DriverSeat {
  readonly id: string;
  team: Team;
  avatar: Avatar;
  readonly device?: DeviceInfo;
}

/** One phone in table order (left to right). */
export interface DriverSlot {
  playerId: string;
  team: Team;
  widthMm: number;
  heightMm: number;
}

export interface StartError {
  code: ErrorCode;
  message: string;
}

export interface SnapContext {
  /** Server monotonic ms, stamped on the snapshot. */
  serverTime: number;
  /** Best finished score in this room this session (Ghost Chase distance, mm). */
  best: number;
  /** Lag compensation: first tick rewritten since the last broadcast snapshot, or null. */
  correctedFrom: number | null;
}

export interface DriverStep<S, E> {
  state: S;
  events: readonly E[];
  /** The match/run is over (Slime Volley matchEnd, Ghost Chase runEnd): the room goes to results. */
  over: boolean;
}

/**
 * G = game id, L = layout (Court / Track), S = sim state, I = intent, E = sim event, Snap = wire snapshot.
 */
export interface GameDriver<G extends GameId, L, S, I extends GameIntent, E, Snap> {
  readonly gameId: G;
  /** Names used in sim_error messages ("buildCourt: …"). */
  readonly simNames: { build: string; create: string };
  /** Lobby only: set team and avatar of every seat (join order). */
  assignSeats(seats: readonly DriverSeat[]): void;
  /** Left-to-right table order. */
  slotOrder<T extends DriverSeat>(seats: readonly T[]): T[];
  /** Game-specific start rules, checked after host/count/connected/ready and before devices. */
  checkStart(seats: readonly DriverSeat[]): StartError | null;
  buildLayout(slots: readonly DriverSlot[], gapMm: number): L;
  create(layout: L, seed: number): S;
  step(state: S, intents: readonly I[]): DriverStep<S, E>;
  setPaused(state: S, paused: boolean): S;
  isPaused(state: S): boolean;
  tickOf(state: S): number;
  /** The score kept as the room best when the run ends, or null (no best for this game). */
  finalScore(state: S): number | null;
  accepts(intent: GameIntent): intent is I;
  snapshot(state: S, ctx: SnapContext): Snap;
  sendLayout(sink: RoomSink, to: string | null, layout: L): void;
  sendSnap(sink: RoomSink, to: string | null, snap: Snap): void;
  sendEvents(sink: RoomSink, tick: number, events: readonly E[]): void;
  /** Server-side lag compensation (Ghost Chase). Absent: every intent applies on the current tick. */
  readonly lagComp?: LagCompSpec<S, E>;
}

/**
 * One room's game: the driver plus its current layout and state. Non-generic methods, so a Room can
 * hold a union of runtimes and call them without knowing the game. Exceptions from the sim propagate.
 */
export class GameRuntime<G extends GameId, L, S, I extends GameIntent, E, Snap> {
  layout: L | null = null;
  state: S | null = null;
  /** Best finished score of this room's current session of matches: kept across rematches, reset when the room returns to the lobby. */
  best = 0;

  /** Lag compensation history, when the driver asks for it (Ghost Chase). */
  private readonly lag: LagCompensator<S, I, E> | null;

  constructor(
    readonly driver: GameDriver<G, L, S, I, E, Snap>,
    private readonly sink: RoomSink,
    private readonly serverTime: () => number,
  ) {
    this.lag = driver.lagComp ? new LagCompensator(driver.lagComp, (s, i) => driver.step(s, i)) : null;
  }

  /** A snapshot should go out on this step regardless of the 30 Hz cadence (a rewind rewrote the past). */
  get snapDue(): boolean {
    return this.lag !== null && this.lag.correctedFrom !== null && !this.lag.holdingEnd;
  }

  /** Lag compensation counters (null without lag compensation). */
  get lagStats(): LagStats | null {
    return this.lag?.stats ?? null;
  }

  get gameId(): G {
    return this.driver.gameId;
  }

  get hasLayout(): boolean {
    return this.layout !== null;
  }

  get running(): boolean {
    return this.state !== null;
  }

  get paused(): boolean {
    return this.state !== null && this.driver.isPaused(this.state);
  }

  tick(): number {
    return this.state === null ? 0 : this.driver.tickOf(this.state);
  }

  build(slots: readonly DriverSlot[], gapMm: number): void {
    this.layout = this.driver.buildLayout(slots, gapMm);
    this.state = null;
  }

  /** New match/run on the current layout. Returns false without a layout. */
  create(seed: number): boolean {
    if (this.layout === null) return false;
    this.state = this.driver.create(this.layout, seed);
    this.lag?.reset(this.state);
    return true;
  }

  /** Back to the lobby: drop layout, state and the best. */
  clear(): void {
    this.layout = null;
    this.state = null;
    this.best = 0;
  }

  setPaused(paused: boolean): void {
    if (this.state === null) return;
    const was = this.driver.isPaused(this.state);
    this.state = this.driver.setPaused(this.state, paused);
    // No rewind may cross a pause.
    if (was !== paused) this.lag?.dropHistory();
  }

  /** One sim step; broadcasts its events. Returns true when the match/run ended on this step. */
  step(inputs: readonly TimedIntent<GameIntent>[]): boolean {
    if (this.state === null) return false;
    const mine: TimedIntent<I>[] = [];
    for (const t of inputs) if (this.driver.accepts(t.intent)) mine.push({ intent: t.intent, renderTick: t.renderTick });
    let over: boolean;
    if (this.lag) {
      const r = this.lag.step(this.state, mine, this.driver.isPaused(this.state));
      this.state = r.state;
      for (const b of r.send) this.driver.sendEvents(this.sink, b.tick, b.events);
      over = r.over;
    } else {
      const r = this.driver.step(this.state, mine.map((t) => t.intent));
      this.state = r.state;
      if (r.events.length > 0) this.driver.sendEvents(this.sink, this.driver.tickOf(r.state), r.events);
      over = r.over;
    }
    if (over) {
      const score = this.driver.finalScore(this.state);
      if (score !== null) this.best = Math.max(this.best, score);
    }
    return over;
  }

  sendLayout(to: string | null): void {
    if (this.layout !== null) this.driver.sendLayout(this.sink, to, this.layout);
  }

  /**
   * Snapshot to one player or (to === null) everyone. While a run end is held (lag compensation), nothing
   * is broadcast, and a player catching up gets the last state before the end.
   */
  sendSnap(to: string | null): void {
    if (this.state === null) return;
    let state = this.state;
    let correctedFrom: number | null = null;
    if (this.lag) {
      if (this.lag.holdingEnd) {
        const pre = this.lag.preEndState();
        if (to === null || pre === null) return;
        state = pre;
      } else if (to === null) {
        correctedFrom = this.lag.correctedFrom;
      }
    }
    const snap = this.driver.snapshot(state, { serverTime: this.serverTime(), best: this.best, correctedFrom });
    this.driver.sendSnap(this.sink, to, snap);
    this.lag?.snapshotSent(this.driver.tickOf(state), to === null);
  }
}
