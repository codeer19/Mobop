/**
 * CONTRACT for @mobop/bash-sim (Bumper Bash). Owned by the orchestrator: change it only through the orchestrator.
 * Server, protocol and client compile against these types. Design: docs/decisions/0009-bumper-bash.md.
 *
 * Top-down bumper-car battle, 2-4 players free-for-all on ONE arena spanning every phone (phones in one row,
 * portrait). Phone edges are open floor; only the arena's outer rim (a rounded rectangle) knocks a car out.
 * A swipe adds an impulse to your car. Two lives each. Last car with lives wins; 90 s, then most lives,
 * then sudden-death overtime with a shrinking arena.
 *
 * Coordinates: world millimetres, origin at the top-left of the leftmost phone, +x right, +y DOWN.
 * Velocities in mm/s, angles in radians (0 = +x, positive = clockwise on screen because +y is down).
 * One tick = 1/60 s. Deterministic: randomness only from `rng` in the state.
 */

/** One phone in the row, in left-to-right order (join order). */
export interface ArenaSlot {
  playerId: string;
  widthMm: number;
  heightMm: number;
}

/** The world rectangle a phone shows (its camera). */
export interface ArenaRect {
  playerId: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A rounded rectangle: the knockout line. A car whose CENTRE is outside it falls out. */
export interface RoundRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Corner radius (mm). */
  r: number;
}

export interface Arena {
  /** Left to right; rects[i].x = sum of (w_j + gapMm) for j < i. */
  rects: ArenaRect[];
  /** Total width (first phone's left edge to last phone's right edge) and height (the shortest phone). */
  width: number;
  height: number;
  gapMm: number;
  /** The knockout line at the start of a match (inset from the outer edges, top inset leaves room for the HUD). */
  line: RoundRect;
}

/** Car colour = seat order. Cosmetic only: every car has identical physics. */
export type CarColour = 'red' | 'blue' | 'green' | 'orange';

export type CarState =
  /** Driving on the floor. */
  | 'drive'
  /** Pushed over the rim: falling, no collisions, no input, until the fall ends. */
  | 'falling'
  /** Waiting to respawn (lives left > 0). Not on the floor. */
  | 'respawning'
  /** No lives left: out of the match for good. Not on the floor. */
  | 'out';

export interface Car {
  playerId: string;
  colour: CarColour;
  /** Index into arena.rects of this player's phone (its spawn area). */
  slot: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Facing angle (rad); turns smoothly toward the velocity. Drawing rotation comes from here. */
  angle: number;
  /** Angular velocity (rad/s): glancing hits spin the car; decays. */
  spin: number;
  state: CarState;
  /** Ticks spent in the current state. */
  stateTicks: number;
  lives: number;
  /** Spawn protection: no knockouts and no collisions with other cars while tick < protectedUntil. */
  protectedUntil: number;
  /** Next tick at which a swipe is accepted (input cooldown). */
  nextInputTick: number;
  /** Last car that hit this one, and when (knockout credit within KO_CREDIT_TICKS). */
  lastHitBy: string | null;
  lastHitTick: number;
  /** Knockouts this car caused this match. */
  kos: number;
  /** Tick at which this car lost its last life (ranking), or null. */
  outTick: number | null;
}

export type BashPhase = 'countdown' | 'battle' | 'overtime' | 'over';

export interface BashState {
  arena: Arena;
  tick: number;
  phase: BashPhase;
  /** Ticks spent in the current phase. */
  phaseTicks: number;
  paused: boolean;
  /** Seeded RNG state (the only source of randomness). */
  rng: number;
  /** One car per player, in arena.rects order. */
  cars: Car[];
  /** The current knockout line (shrinks during overtime). */
  line: RoundRect;
  /** Battle ticks left on the match clock (0 in overtime / over). */
  clockTicks: number;
  /** Winner's player id once phase is 'over' (null = draw, e.g. everyone out on the same tick). */
  winner: string | null;
  /** Final ranking (player ids, 1st first) once phase is 'over'; empty before. */
  ranking: string[];
}

/** Player inputs. Clients never send positions. playerId comes from the server's socket binding. */
export type BashIntent = {
  kind: 'drive';
  playerId: string;
  /** Swipe velocity, world mm/s (the client's measured average finger speed and direction). */
  vx: number;
  vy: number;
};

export type BashEvent =
  | { type: 'countdown'; secondsLeft: number }
  | { type: 'go' }
  /** A swipe was applied to this car. */
  | { type: 'drive'; playerId: string; vx: number; vy: number }
  /** Two cars collided. impulse = magnitude of the normal impulse (mm/s of velocity change, per unit mass), for FX size. */
  | { type: 'bump'; a: string; b: string; x: number; y: number; impulse: number }
  /** A car went over the rim. by = credited knocker (or null). livesLeft after this knockout. */
  | { type: 'ko'; playerId: string; by: string | null; x: number; y: number; livesLeft: number }
  | { type: 'respawn'; playerId: string; x: number; y: number }
  /** The car has no lives left. place = final place (n = last, ..., 2). */
  | { type: 'out'; playerId: string; place: number }
  | { type: 'overtime'; players: string[] }
  | { type: 'matchEnd'; winner: string | null; ranking: string[] };

export interface BashStepResult {
  state: BashState;
  events: BashEvent[];
}

export interface MatchOptions {
  seed: number;
  /** Match length in seconds before overtime (default MATCH_SECONDS = 90). */
  matchSeconds?: number;
  /** Lives per car (default LIVES = 2). */
  lives?: number;
}
