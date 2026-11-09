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

/** Where a room's outgoing messages go. `to === null` means every player in the room. */
export interface RoomSink {
  send<E extends keyof ServerToClientEvents>(to: string | null, event: E, payload: ServerEventPayload<E>): void;
}

/** Every intent a room can queue. playerId always comes from the server's socket binding. */
export type GameIntent = Intent | ChaseIntent;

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

  constructor(
    readonly driver: GameDriver<G, L, S, I, E, Snap>,
    private readonly sink: RoomSink,
    private readonly serverTime: () => number,
  ) {}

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
    return true;
  }

  /** Back to the lobby: drop layout, state and the best. */
  clear(): void {
    this.layout = null;
    this.state = null;
    this.best = 0;
  }

  setPaused(paused: boolean): void {
    if (this.state !== null) this.state = this.driver.setPaused(this.state, paused);
  }

  /** One sim step; broadcasts its events. Returns true when the match/run ended on this step. */
  step(intents: readonly GameIntent[]): boolean {
    if (this.state === null) return false;
    const mine = intents.filter((i): i is I => this.driver.accepts(i));
    const r = this.driver.step(this.state, mine);
    this.state = r.state;
    if (r.events.length > 0) this.driver.sendEvents(this.sink, this.driver.tickOf(r.state), r.events);
    if (r.over) {
      const score = this.driver.finalScore(r.state);
      if (score !== null) this.best = Math.max(this.best, score);
    }
    return r.over;
  }

  sendLayout(to: string | null): void {
    if (this.layout !== null) this.driver.sendLayout(this.sink, to, this.layout);
  }

  sendSnap(to: string | null): void {
    if (this.state === null) return;
    this.driver.sendSnap(this.sink, to, this.driver.snapshot(this.state, { serverTime: this.serverTime(), best: this.best }));
  }
}
