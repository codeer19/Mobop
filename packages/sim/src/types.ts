/**
 * CONTRACT for @mobop/sim. Owned by the orchestrator: change it only through the orchestrator.
 * Server, protocol and client all compile against these types.
 *
 * Game (v2, 2026-11-07): every player controls a slime character on their own phone; one shared
 * volleyball flies across all phones. A swipe dashes your slime; a slime that touches the ball during
 * its swing hits the ball in the swipe direction. Only the BALL touching the floor scores.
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

/**
 * The world rectangle a phone shows (its camera). A slime starts at the centre of its own rect and may move anywhere on
 * its team's side (slimeXRange), including teammates' rects; the net plane is a wall for slimes.
 */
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

/** The volleyball (one per match). */
export interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/** A player's slime character. Touching the floor is harmless. */
export interface PlayerBody {
  id: string;
  team: Team;
  /** Centre of the slime's collision circle (radius PLAYER_RADIUS_MM). */
  x: number;
  y: number;
  vx: number;
  vy: number;
  onGround: boolean;
  /** -1 = facing left, 1 = facing right (drawing only). */
  facing: -1 | 1;
  /** The swing of the last swipe can hit the ball while tick < swingUntil (0 = no swing). One hit per swing. */
  swingUntil: number;
  /** Unit direction of the active swing (from the swipe). */
  swingDirX: number;
  swingDirY: number;
  /** Normalised swipe power of the active swing, 0..1. */
  swingPower: number;
  /** After a hit, this slime only separates from the ball (no velocity change) while tick < noBumpUntil, so the hit keeps its direction. */
  noBumpUntil: number;
  /** Upward air boosts left in the current airtime (refilled on landing). */
  airBoostsLeft: number;
}

/**
 * countdown: frozen, counting down to the first serve (match start, after resume).
 * rally:     ball in play (it may first hang at the serve point, see serveHoldTicks).
 * point:     short pause after the ball touched the floor; then players and ball reset.
 * matchEnd:  final; step() is a no-op.
 */
export type Phase = 'countdown' | 'rally' | 'point' | 'matchEnd';

export type PointReason = 'floor';

/** Kept for wire compatibility; v2 always reports 'happy' (characters derive expressions from events). */
export type Mood = 'happy' | 'excited' | 'angry' | 'shocked' | 'sad' | 'mischievous';

export interface SimState {
  tick: number;
  /** Seeded PRNG state. Never use Math.random in the sim. */
  rng: number;
  phase: Phase;
  /** Ticks left in the current countdown / point pause (0 during rally / matchEnd). */
  phaseTicks: number;
  /** Rally only: ticks the ball still hangs at the serve point (no gravity) before it drops. 0 = ball in play. */
  serveHoldTicks: number;
  paused: boolean;
  court: Court;
  ball: Ball;
  /** Ball rotation in radians (drawing; spin follows hits and rolling). */
  ballAngle: number;
  /** Ball angular velocity in rad/s. */
  ballSpin: number;
  /** One slime per player, in court.rects order. */
  players: PlayerBody[];
  /** Ball positions of the last LAG_HISTORY_TICKS ticks, newest last. */
  history: Ball[];
  score: [number, number];
  /** Team that serves next (the team that LOST the last point; random at match start). */
  serving: Team;
  /** Informational: hits by the team in possession this rally (no fault rule in v2). */
  touches: { team: Team | null; count: number };
  lastHitBy: string | null;
  /** Per-player tick before which a new swipe is ignored (input cooldown). */
  cooldownUntil: Record<string, number>;
  /** v2: 0 = no time limit (default). */
  clockTicks: number;
  /** First team to reach this many points wins (no win-by-2). Default POINTS_TO_WIN = 5. */
  pointsToWin: number;
  /** Always false in v2 (wire compatibility). */
  goldenPoint: boolean;
  winner: Team | null;
  mood: Mood;
}

/**
 * Player intents. Clients never send ball or slime positions.
 * flick = a swipe: adds an impulse to the slime's momentum in the swipe direction (applySwipe); its swing can hit the ball.
 * tap   = kept for wire compatibility only: a no-op in v2.1 (the client never sends it).
 * touchX/touchY are sent for diagnostics only and ignored by the v2 rules.
 */
export type Intent =
  | {
      kind: 'flick';
      playerId: string;
      touchX: number;
      touchY: number;
      /** Swipe velocity in world mm/s (screen displacement / duration, converted to mm). */
      vx: number;
      vy: number;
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
  | { type: 'hit'; playerId: string; team: Team; x: number; y: number; /** 0..1 */ power: number; touch: number }
  | { type: 'bump'; playerId: string; x: number; y: number }
  | { type: 'dash'; playerId: string; vx: number; vy: number }
  | { type: 'land'; playerId: string; x: number }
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
  /** 0 or undefined = no time limit. */
  matchSeconds?: number;
  /** Default POINTS_TO_WIN (5). */
  pointsToWin?: number;
}
