/**
 * CONTRACT between the network layer (apps/client/src/net, multiplayer-engineer) and the
 * game/UI layers (apps/client/src/game + ui, game-engineer). Owned by the orchestrator.
 * Phaser scenes and React screens depend ONLY on these interfaces, never on socket.io.
 */
import type { Ball, Court, Mood, Phase, SimEvent, Team } from '@mobop/sim';
import type { ChaseEvent, ChasePhase, Ghost, Obstacle, Track } from '@mobop/chase-sim';
import type { Arena, BashEvent, BashPhase, RoundRect } from '@mobop/bash-sim';
import type { GameId, GamePaused, RoomState, SnapCar } from '@mobop/protocol';

/** Physical screen metrics of this phone. */
export interface DeviceMetrics {
  widthMm: number;
  heightMm: number;
  /** CSS px per mm on this screen. */
  pxPerMm: number;
}

export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'offline';

export interface RoomSession {
  code: string;
  playerId: string;
  seatToken: string;
}

export type JoinErrorCode = 'not_found' | 'full' | 'in_game' | 'timeout' | 'offline' | 'invalid';

export class JoinError extends Error {
  constructor(readonly code: JoinErrorCode) {
    super(code);
    this.name = 'JoinError';
  }
}

/** Immutable view for React (useSyncExternalStore). A new object on every change. */
export interface NetView {
  status: ConnectionStatus;
  session: RoomSession | null;
  room: RoomState | null;
  court: Court | null;
  /**
   * Ghost Chase track (chase:layout), or null. Always present on views from NetClient; optional only so
   * static placeholder views written before Ghost Chase (e.g. NO_SERVER_VIEW) stay valid. Read as `view.track ?? null`.
   */
  track?: Track | null;
  /**
   * Bumper Bash arena (bash:layout), or null. Always present on views from NetClient; optional for the same
   * reason as `track`. Read as `view.arena ?? null`.
   */
  arena?: Arena | null;
  paused: GamePaused | null;
  /** Latest server error message (cleared after 4 s). */
  lastError: { code: string; message: string } | null;
}

/** A slime as drawn (interpolated like the ball). */
export interface RenderPlayer {
  id: string;
  team: Team;
  x: number;
  y: number;
  vx: number;
  vy: number;
  onGround: boolean;
  facing: -1 | 1;
  /** True while the slime's swing can still hit the ball. */
  swinging: boolean;
}

/** One interpolated frame for rendering. */
export interface RenderFrame {
  /** Fractional sim tick being shown (server tick minus the interpolation delay). */
  tick: number;
  /** The volleyball. */
  ball: Ball;
  /** Ball rotation in radians. */
  ballAngle: number;
  /** Every player's slime (all phones' slimes; each phone draws the ones inside its rect). */
  players: RenderPlayer[];
  phase: Phase;
  phaseTicks: number;
  paused: boolean;
  score: [number, number];
  serving: Team;
  touches: { team: Team | null; count: number };
  clockTicks: number;
  goldenPoint: boolean;
  winner: Team | null;
  mood: Mood;
}

export interface TimedEvent {
  tick: number;
  event: SimEvent;
}

/** What the Phaser court scene consumes. Implemented by the network layer and by LocalGameSource (practice). */
export interface GameStateSource {
  /** Interpolated state for "now" (performance.now() ms), about 100 ms behind the server. null before the first snapshot. */
  sample(nowMs: number): RenderFrame | null;
  /** Events not yet delivered, in tick order. Each event is returned exactly once. */
  drainEvents(): TimedEvent[];
  /** The board layout, or null before game:layout. */
  court(): Court | null;
  /** This phone's player id (the scene picks its camera rect with it). */
  localPlayerId(): string | null;
  /**
   * The newest authoritative state with no interpolation delay (latest snapshot, plus any later
   * point/matchEnd event already received applied to score/winner/phase). Use it for final results.
   * Null before the first snapshot.
   */
  latest(): RenderFrame | null;
  /** Send a flick in world mm / mm/s. The source adds renderTick. */
  flick(input: { touchX: number; touchY: number; vx: number; vy: number }): void;
  /** Send a tap in world mm. */
  tap(input: { touchX: number; touchY: number }): void;
}

/** One interpolated Ghost Chase frame for rendering. */
export interface ChaseFrame {
  /** Fractional chase tick being shown (about 100 ms behind the server). */
  tick: number;
  phase: ChasePhase;
  phaseTicks: number;
  paused: boolean;
  /**
   * The ghost. `x` is UNWRAPPED (grows without limit, continuous across the loop): draw it at
   * wrapX(track, x). x, y and vy are interpolated; the other fields come from the older snapshot.
   */
  ghost: Ghost;
  /** Forward speed (mm/s), interpolated. */
  speed: number;
  /** Distance this run (mm), interpolated. Score = scoreMetres(distance). */
  distance: number;
  /** Obstacles (unwrapped x, fixed in the world) from the newer snapshot. */
  obstacles: Obstacle[];
  /** Index into track.rects of the phone in control (newer snapshot). */
  activeSlot: number;
  /** The previous phone while its lag grace lasts, else null (newer snapshot). */
  graceSlot: number | null;
  /** Obstacle id that ended the run, or null (newer snapshot). */
  crashedInto: number | null;
  /** Best finished distance in this room this session (mm). */
  best: number;
}

export interface ChaseTimedEvent {
  tick: number;
  event: ChaseEvent;
}

/** What the Ghost Chase scene consumes. Implemented by the network layer (and a practice source). */
export interface ChaseStateSource {
  /** Interpolated state for "now" (performance.now() ms), about 100 ms behind the server. null before the first snapshot. */
  sample(nowMs: number): ChaseFrame | null;
  /**
   * The newest authoritative state with no delay (latest snapshot, plus a later crash/runEnd event
   * already received applied). Use it for the game-over screen. Null before the first snapshot.
   */
  latest(): ChaseFrame | null;
  /** Events whose tick the render tick has reached, in tick order. Each event is returned exactly once. */
  drainEvents(): ChaseTimedEvent[];
  /** The track, or null before chase:layout. */
  track(): Track | null;
  /** This phone's player id. */
  localPlayerId(): string | null;
  /** This phone's index in track.rects, or null. */
  localSlot(): number | null;
  /** Tap: jump. Sent only while the room is playing Ghost Chase. */
  jump(): void;
  /** Swipe down: slide. Sent only while the room is playing Ghost Chase. */
  slide(): void;
}

/**
 * A Bumper Bash car as drawn: the snapshot car (playerId, colour, slot, x, y, vx, vy, angle, spin, state,
 * stateTicks, lives, protected, kos). x, y, vx, vy, angle and spin are interpolated.
 */
export type RenderCar = SnapCar;

/** One interpolated Bumper Bash frame for rendering. */
export interface BashFrame {
  /** Fractional bash tick being shown (about 100 ms behind the server). */
  tick: number;
  phase: BashPhase;
  phaseTicks: number;
  paused: boolean;
  /** The current knockout line (newer snapshot; it shrinks during overtime). */
  line: RoundRect;
  /** Battle ticks left on the clock (newer snapshot). Seconds shown = Math.ceil(clockTicks / 60). */
  clockTicks: number;
  /** Every car in arena.rects order (cars[i].slot === i), including falling / respawning / out ones. */
  cars: RenderCar[];
  /** Winner's player id once phase is 'over' (null = draw or not over). */
  winner: string | null;
  /** Final ranking once phase is 'over' (1st first); empty before. */
  ranking: string[];
}

export interface BashTimedEvent {
  tick: number;
  event: BashEvent;
}

/** What the Bumper Bash scene consumes. Implemented by the network layer (and a practice source). */
export interface BashStateSource {
  /** Interpolated state for "now" (performance.now() ms), about 100 ms behind the server. null before the first snapshot. */
  sample(nowMs: number): BashFrame | null;
  /**
   * The newest authoritative state with no delay (latest snapshot, plus later ko/out/matchEnd events
   * already received applied). Use it for the results screen. Null before the first snapshot.
   */
  latest(): BashFrame | null;
  /** Events whose tick the render tick has reached, in tick order. Each event is returned exactly once. */
  drainEvents(): BashTimedEvent[];
  /** The arena, or null before bash:layout. */
  arena(): Arena | null;
  /** This phone's player id. */
  localPlayerId(): string | null;
  /** This phone's index in arena.rects (= its car's slot and colour seat), or null. */
  localSlot(): number | null;
  /** One swipe: average finger velocity in world mm/s. Sent only while the room is playing Bumper Bash. */
  drive(vx: number, vy: number): void;
}

/** The client's network facade. */
export interface NetClient {
  getView(): NetView;
  subscribe(listener: () => void): () => void;
  /** Create a room for `gameId` (default: Slime Volley). The room's game is in `view.room.gameId`. */
  createRoom(name: string, gameId?: GameId): Promise<RoomSession>;
  /** Reuses a stored seat token for this code automatically (reconnect after reload). */
  joinRoom(code: string, name: string): Promise<RoomSession>;
  /**
   * App start: if storage holds a session (most recent room), rejoin it with its seat token.
   * Resolves the session when the seat was reclaimed, null when there was nothing to restore or the
   * seat is gone (the stale entry is then removed). Never throws.
   */
  restoreSession(): Promise<RoomSession | null>;
  leaveRoom(): void;
  sendDevice(metrics: DeviceMetrics): void;
  setReady(ready: boolean): void;
  setTeam(team: Team): void;
  startGame(): void;
  confirmPlaced(): void;
  voteRematch(): void;
  backToLobby(): void;
  /** Slime Volley state. */
  readonly game: GameStateSource;
  /** Ghost Chase state. */
  readonly chase: ChaseStateSource;
  /** Bumper Bash state. */
  readonly bash: BashStateSource;
  dispose(): void;
}
