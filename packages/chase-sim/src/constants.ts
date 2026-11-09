/**
 * Ghost Chase tuning constants. Units: mm, s, mm/s, ticks (1/60 s). +y is DOWN in world space, but the
 * hitbox tables below are measured UP from the ground (art convention, design-preview/manifest.json
 * "ghostChase"). Starting values from decision 0008; tune on real phones.
 */
import type { ObstacleKind } from './types.js';

export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;

// ---- track ----
export const DEFAULT_GAP_MM = 8;
export const FLOOR_HEIGHT_MM = 18;
export const MAX_PHONES = 4;
export const MM_PER_METRE = 10;

// ---- phases ----
export const COUNTDOWN_SECONDS = 3;
export const COUNTDOWN_TICKS = COUNTDOWN_SECONDS * TICK_HZ;
/** Ghost start: this far left of the centre of phone 1. */
export const START_BACK_MM = 10;
/** The first obstacle's latest action moment comes at least this long after GO. */
export const FIRST_OBSTACLE_S = 1.2;

// ---- forward speed: speedAt(d) = START + (MAX - START) * easeOut(min(1, d / RAMP)) ----
export const SPEED_START = 80;
export const SPEED_MAX = 220;
/**
 * Distance (mm) at which the uncapped curve reaches SPEED_MAX (about 3 minutes of running). Each track may cap
 * the speed lower (trackSpeedAt, PACE_* below).
 */
export const SPEED_RAMP_MM = 28_000;

// ---- ghost physics ----
export const GRAVITY = 360;
export const JUMP_SPEED = 108;
/** 2 * JUMP_SPEED / GRAVITY = 0.6 s. */
export const JUMP_AIRTIME_S = (2 * JUMP_SPEED) / GRAVITY;
/** 0.6 s. */
export const SLIDE_TICKS = 36;
/** Gravity multiplier while fast-falling (swipe down in the air). */
export const FAST_FALL_GRAVITY_MULT = 3;
/** Substep so that the ghost moves at most this far per collision check (no tunnelling). */
export const MAX_SUBSTEP_MM = 2;

/** Ghost hitboxes, x from the anchor (+ = running direction), y UP from the anchor. Tail tip excluded. */
export const GHOST_RUN_HITBOX = { x0: -3.0, x1: 4.8, y0: 0.4, y1: 11.7 } as const;
export const GHOST_SLIDE_HITBOX = { x0: -4.6, x1: 7.5, y0: 0, y1: 6.05 } as const;
export const GHOST_HEIGHT_MM = 11;
export const GHOST_SLIDE_HEIGHT_MM = 6.05;

// ---- relay control ----
/** The previous phone keeps control this many ticks after a handoff (150 ms). */
export const HANDOFF_GRACE_TICKS = 9;

// ---- obstacles ----
/** Bottom edge of every overhead hazard above the ground. */
export const OVERHEAD_BOTTOM_MM = 8;

export interface ObstacleSpec {
  ground: boolean;
  /** Art height (mm). */
  heightMm: number;
  /** Hitbox: x from the anchor, y UP from the ground (ground) or from the bottom edge (overhead). */
  hitbox: { x0: number; x1: number; y0: number; y1: number };
  /** Distance (mm) after which the generator may pick this kind. */
  unlockMm: number;
  /** Name of the art file in design-preview/ghost-chase/obstacles (manifest key). */
  art: string;
}

/** Tier unlock distances (mm). Score metres = mm / 10. */
export const UNLOCK_TIER2_MM = 2_000;
export const UNLOCK_TIER3_MM = 6_000;

/** Numbers from design-preview/manifest.json "ghostChase.obstacles" (matched exactly). */
export const OBSTACLES: Readonly<Record<ObstacleKind, ObstacleSpec>> = {
  tombstone: { ground: true, heightMm: 8, hitbox: { x0: -3.4, x1: 3.4, y0: 0, y1: 8 }, unlockMm: 0, art: 'tombstone' },
  crate: { ground: true, heightMm: 7, hitbox: { x0: -3.5, x1: 3.5, y0: 0, y1: 7 }, unlockMm: 0, art: 'crate' },
  pumpkin: { ground: true, heightMm: 6.93, hitbox: { x0: -4.2, x1: 4.2, y0: 0, y1: 5.8 }, unlockMm: 0, art: 'pumpkin' },
  mushroom: { ground: true, heightMm: 9, hitbox: { x0: -3.6, x1: 3.6, y0: 0, y1: 9 }, unlockMm: UNLOCK_TIER2_MM, art: 'mushroom' },
  tree: { ground: true, heightMm: 12, hitbox: { x0: -1.6, x1: 1.8, y0: 0, y1: 12 }, unlockMm: UNLOCK_TIER3_MM, art: 'haunted-tree' },
  beam: { ground: false, heightMm: 3.6, hitbox: { x0: -12, x1: 12, y0: 0, y1: 3.6 }, unlockMm: UNLOCK_TIER2_MM, art: 'beam' },
  branch: { ground: false, heightMm: 11.4, hitbox: { x0: -7.8, x1: 7.8, y0: 0, y1: 11.4 }, unlockMm: UNLOCK_TIER2_MM, art: 'hanging-branch' },
  bat: { ground: false, heightMm: 5.9, hitbox: { x0: -2.4, x1: 2.4, y0: 0, y1: 5.9 }, unlockMm: UNLOCK_TIER3_MM, art: 'bat' },
  web: { ground: false, heightMm: 12.9, hitbox: { x0: -5.3, x1: 5.3, y0: 0, y1: 12.9 }, unlockMm: UNLOCK_TIER3_MM, art: 'spider-web' },
  garland: { ground: false, heightMm: 10.3, hitbox: { x0: -9.2, x1: 9.2, y0: 0, y1: 10.3 }, unlockMm: UNLOCK_TIER3_MM, art: 'lantern-garland' },
};

/** Fixed order (generator picks by index; never iterate object keys for determinism-relevant choices). */
export const OBSTACLE_KINDS: readonly ObstacleKind[] = [
  'tombstone', 'crate', 'pumpkin', 'mushroom', 'beam', 'branch', 'tree', 'bat', 'web', 'garland',
];

/** Widest obstacle hitbox (beam, 24 mm). */
export const MAX_OBSTACLE_WIDTH_MM = 24;

// ---- generator ----
/** No obstacle hitbox closer than this to a phone's left or right edge. Never in a gap. */
export const EDGE_MARGIN_MM = 6;
/** No obstacle hitbox within speed * ENTRY_SAFE_S after a phone's left (entry) edge ... */
export const ENTRY_SAFE_S = 0.7;
/** ... capped at this fraction of the phone width (otherwise no obstacle fits on a phone above ~90 mm/s). */
export const ENTRY_SAFE_MAX_FRAC = 0.4;
/**
 * Reaction time reaction(d), shrinking with distance. Every obstacle's LATEST feasible action tick comes at
 * least this long after (a) the ghost is free again after the latest action for the previous obstacle,
 * (b) the obstacle appeared, and (c) the acting phone got control (handoff).
 */
export const REACTION_START_S = 0.45;
export const REACTION_END_S = 0.3;
/** Random extra space between obstacles: rng * EXTRA_FRAC(d) * minimum spacing (narrows with distance). */
export const EXTRA_FRAC_START = 0.6;
export const EXTRA_FRAC_END = 0.2;
/** Occasional calm stretch: with this chance, CALM_MIN_S..CALM_MAX_S of extra running before an obstacle. */
export const CALM_CHANCE = 0.08;
export const CALM_MIN_S = 1.2;
export const CALM_MAX_S = 2.5;
export const CALM_UNLOCK_MM = 1_000;
/**
 * With this chance (narrowing with distance) the generator skips the first phone that could take the next
 * obstacle and uses the following one, so there is no fixed phone rhythm.
 */
export const SKIP_CHANCE_START = 0.35;
export const SKIP_CHANCE_END = 0.12;
/** Where inside a phone's free interval an obstacle goes: start + rng * JITTER_FRAC * interval width. */
export const JITTER_FRAC = 0.6;
/** Ground-then-overhead pairs (the overhead placed at the minimum clearable spacing). */
export const PAIR_UNLOCK_MM = 9_000;
export const PAIR_CHANCE_START = 0.15;
export const PAIR_CHANCE_END = 0.3;
/** An obstacle needs at least this many action ticks that clear it. */
export const MIN_WINDOW_TICKS = 3;

// ---- per-track speed cap (decision 0008 amendment, option A) ----
/**
 * The forward speed is also capped per track: at every reaction value, the speed must let each phone host a
 * PACE_KINDS obstacle whose whole action window lies inside that phone's control period, with the latest
 * action >= reaction after the handoff. PACE_SAFETY_TICKS of slack absorbs tick phase and interpolation.
 */
export const PACE_KINDS: readonly ObstacleKind[] = ['tombstone', 'branch'];
export const PACE_SAFETY_TICKS = 3;
export const PACE_SAMPLES = 16;
/** The cap never goes below this. */
export const SPEED_FLOOR = 40;
/** Passed obstacles are dropped once their hitbox ends this far behind the ghost anchor ... */
export const DROP_BEHIND_MM = 30;
/** ... or, on short loops, DROP_BEHIND_LOOP_FRAC of the loop length (at least GHOST_BACK_CLEAR_MM). */
export const DROP_BEHIND_LOOP_FRAC = 0.2;
/** Just behind the ghost's furthest-back hitbox edge (slide box, -4.6 mm). */
export const GHOST_BACK_CLEAR_MM = 6;
/** Search step (mm) when a candidate spot fails the exact check. */
export const PLACE_STEP_MM = 0.5;
