/**
 * CONTRACT between the network layer (apps/client/src/net, multiplayer-engineer) and the
 * game/UI layers (apps/client/src/game + ui, game-engineer). Owned by the orchestrator.
 * Phaser scenes and React screens depend ONLY on these interfaces, never on socket.io.
 */
import type { Ball, Court, Mood, Phase, SimEvent, Team } from '@mobop/sim';
import type { GamePaused, RoomState } from '@mobop/protocol';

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

/** The client's network facade. */
export interface NetClient {
  getView(): NetView;
  subscribe(listener: () => void): () => void;
  createRoom(name: string): Promise<RoomSession>;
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
  readonly game: GameStateSource;
  dispose(): void;
}
