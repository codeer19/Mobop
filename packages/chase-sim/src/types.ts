/**
 * CONTRACT for @mobop/chase-sim (Ghost Chase). Owned by the orchestrator: change it only through the orchestrator.
 * Server, protocol and client compile against these types. Design: docs/decisions/0008-arcade-and-ghost-chase.md.
 *
 * One tiny ghost runs on its own along ONE track that spans every phone left to right and loops from the
 * last phone back to the first (through one gap, "under the bezel"). Tap = jump, swipe down = slide.
 * The phone that currently shows the ghost controls it (relay). One crash ends the run.
 *
 * Coordinates: world millimetres, +x = running direction, +y DOWN (like @mobop/sim).
 * Track positions are UNWRAPPED: they grow without limit; a phone shows them at wrapX(track, x).
 * Velocities in mm/s. One tick = 1/60 s. Deterministic: randomness only from `rng` in the state.
 */

/** One phone in the row, in left-to-right order (join order). */
export interface TrackSlot {
  playerId: string;
  widthMm: number;
  heightMm: number;
}

/** The world rectangle a phone shows (its camera), within one loop: 0 <= x < track.length. */
export interface TrackRect {
  playerId: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Track {
  /** Left to right; rects[i].x = sum of (w_j + gapMm) for j < i. */
  rects: TrackRect[];
  /** Length of one loop: sum of all rect widths + rects.length * gapMm (the last gap leads back to phone 1). */
  length: number;
  /** Track height = the shortest phone's height. */
  height: number;
  /** y of the ground surface (height - FLOOR_HEIGHT_MM). */
  floorY: number;
  gapMm: number;
}

export type ObstacleKind =
  // ground: jump over
  | 'tombstone'
  | 'crate'
  | 'pumpkin'
  | 'tree'
  | 'mushroom'
  // overhead: slide under
  | 'branch'
  | 'bat'
  | 'web'
  | 'beam'
  | 'garland';

export interface Obstacle {
  /** Unique within a run, increasing. */
  id: number;
  kind: ObstacleKind;
  /** Unwrapped track x of the obstacle's anchor (horizontal centre). Obstacles never move. */
  x: number;
}

export type GhostState = 'run' | 'jump' | 'slide' | 'crash';

export interface Ghost {
  /** Unwrapped track x of the ghost's anchor (the ground point under its body). */
  x: number;
  /** y of the anchor (feet); floorY when on the ground, smaller when in the air. */
  y: number;
  /** Vertical speed (mm/s, +down). Forward speed is ChaseState.speed. */
  vy: number;
  onGround: boolean;
  state: GhostState;
  /** Ticks spent in the current state (animations, slide duration). */
  stateTicks: number;
  /** Swipe-down in the air: falling fast, slides on landing. */
  fastFall: boolean;
}

export type ChasePhase = 'countdown' | 'run' | 'over';

export interface ChaseState {
  track: Track;
  tick: number;
  phase: ChasePhase;
  /** Ticks spent in the current phase. */
  phaseTicks: number;
  paused: boolean;
  /** Seeded RNG state (the only source of randomness). */
  rng: number;
  ghost: Ghost;
  /** Current forward speed (mm/s); ramps up with distance. */
  speed: number;
  /** Distance run this run (mm). The score shown is Math.floor(distance / MM_PER_METRE). */
  distance: number;
  /** Obstacles ahead of the ghost (and just passed), in increasing x. */
  obstacles: Obstacle[];
  nextObstacleId: number;
  /** Unwrapped x up to which obstacles have been generated. */
  spawnedTo: number;
  /** Index into track.rects of the phone that controls the ghost now. */
  activeSlot: number;
  /** The previous active phone keeps control until this tick (lag grace after a handoff). */
  graceSlot: number | null;
  graceUntil: number;
  /** The obstacle that ended the run (phase 'over'), or null. */
  crashedInto: number | null;
}

/** Player inputs. Clients never send positions. playerId comes from the server's socket binding. */
export type ChaseIntent = { kind: 'jump'; playerId: string } | { kind: 'slide'; playerId: string };

export type ChaseEvent =
  | { type: 'countdown'; secondsLeft: number }
  | { type: 'go' }
  | { type: 'jump'; x: number }
  | { type: 'slide'; x: number }
  | { type: 'land'; x: number }
  | { type: 'handoff'; from: number; to: number }
  | { type: 'crash'; x: number; obstacleId: number; kind: ObstacleKind; slot: number }
  | { type: 'runEnd'; distance: number };

export interface ChaseStepResult {
  state: ChaseState;
  events: ChaseEvent[];
}

export interface RunOptions {
  seed: number;
}
