/**
 * CONTRACT for @mobop/sim. Owned by the orchestrator: change it only through the orchestrator.
 * Server, protocol and client all compile against these types.
 *
 * Coordinates: world millimetres, origin at the top-left of the court, +x right, +y DOWN.
 * Velocities in mm/s. One tick = 1/60 s.
 */

/** 0 = Team Coral (left side), 1 = Team Cyan (right side). */
export type Team = 0 | 1;

/** One phone in the row, as reported in the lobby. Order in the array = left-to-right order on the table. */
export interface DeviceSlot {
  playerId: string;
  team: Team;
  widthMm: number;
  heightMm: number;
}

/** The world rectangle a phone shows (its camera). */
export interface CourtRect {
  playerId: string;
  team: Team;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Court {
  /** Left-to-right; all team 0 rects come before all team 1 rects. */
  rects: CourtRect[];
  /** Total width from the left edge of the first phone to the right edge of the last phone. */
  width: number;
  /** Court height = the shortest phone's height. */
  height: number;
  /** y of the floor surface (court.height - FLOOR_HEIGHT_MM). */
  floorY: number;
  /** x of the net centre line (middle of the gap between the two teams' phones). */
  netX: number;
  /** Half the width of the net's collision body (gap / 2 + NET_OVERLAP_MM). */
  netHalfWidth: number;
  /** y of the top of the net (its round cap is centred here). */
  netTopY: number;
  /** Gap between neighbouring phones (bezels + air), in mm. */
  gapMm: number;
}

export interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/**
 * countdown: frozen, counting down to a serve (match start, after resume).
 * rally:     ball in play.
 * point:     short celebration pause after a point; then the next serve starts a rally.
 * matchEnd:  final; step() is a no-op.
 */
export type Phase = 'countdown' | 'rally' | 'point' | 'matchEnd';

export type PointReason = 'floor' | 'fault';

/** Bloop's mood, derived by the sim so all phones agree. */
export type Mood = 'happy' | 'excited' | 'angry' | 'shocked' | 'sad' | 'mischievous';

export interface SimState {
  tick: number;
  /** Seeded PRNG state (mulberry32 or similar). Never use Math.random in the sim. */
  rng: number;
  phase: Phase;
  /** Ticks left in the current countdown / point pause (0 during rally / matchEnd). */
  phaseTicks: number;
  /**
   * Rally only: ticks left before the automatic serve toss while Bloop waits, at rest, at the serve
   * point. 0 when not holding (ball in play, or any other phase).
   */
  serveHoldTicks: number;
  paused: boolean;
  court: Court;
  ball: Ball;
  /** Ball positions of the last LAG_HISTORY_TICKS ticks, newest last (for lag-compensated hit checks). */
  history: Ball[];
  score: [number, number];
  serving: Team;
  /** Touches in the current possession. team = null before the first touch of a rally. */
  touches: { team: Team | null; count: number };
  lastHitBy: string | null;
  /** Per-player tick at which that player may hit again. */
  cooldownUntil: Record<string, number>;
  /** Remaining match time in ticks (counts down during rally only). */
  clockTicks: number;
  /** Points needed to win (MatchOptions.pointsToWin ?? POINTS_TO_WIN). Win-by-2 and the cap still apply. */
  pointsToWin: number;
  goldenPoint: boolean;
  winner: Team | null;
  mood: Mood;
}

/** Player intents. Clients never send ball positions. */
export type Intent =
  | {
      kind: 'flick';
      playerId: string;
      /** Where the swipe started, in world mm (client converts from its screen). */
      touchX: number;
      touchY: number;
      /** Swipe velocity in world mm/s. */
      vx: number;
      vy: number;
      /** The sim tick the client was rendering when the touch began (lag compensation). */
      renderTick: number;
    }
  | {
      kind: 'tap';
      playerId: string;
      touchX: number;
      touchY: number;
      renderTick: number;
    };

export type SimEvent =
  | { type: 'hit'; playerId: string; team: Team; x: number; y: number; power: number; touch: number }
  | { type: 'wall'; x: number; y: number }
  | { type: 'net'; x: number; y: number }
  | { type: 'cross'; toTeam: Team }
  | { type: 'floor'; x: number; team: Team }
  | { type: 'point'; scorer: Team; reason: PointReason; score: [number, number] }
  | { type: 'serve'; team: Team }
  | { type: 'countdown'; secondsLeft: number }
  | { type: 'goldenPoint' }
  | { type: 'matchEnd'; winner: Team; score: [number, number] };

export interface StepResult {
  state: SimState;
  events: SimEvent[];
}

export interface MatchOptions {
  seed: number;
  /** Overrides for tests. */
  matchSeconds?: number;
  pointsToWin?: number;
}
