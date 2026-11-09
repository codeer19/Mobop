/**
 * Ghost Chase wire schemas (decision 0008). Separate events from Slime Volley (`chase:*`,
 * `input:jump`, `input:slide`); the Slime Volley schemas are untouched.
 */
import { z } from 'zod';
import type {
  ChaseEvent,
  ChaseIntent,
  ChasePhase,
  ChaseState,
  Ghost,
  GhostState,
  Obstacle,
  ObstacleKind,
  Track,
  TrackRect,
} from '@mobop/chase-sim';
import { CHASE_LIMITS, MAX_PLAYERS } from './constants.js';
import { playerIdSchema, type InputJump, type InputSlide } from './client-messages.js';
import type { Assert, Mutual } from './type-checks.js';

const finite = z.number();
const nonNegative = z.number().min(0);
const positive = z.number().positive();
const tick = z.number().int().min(0);
/** Index into track.rects. */
const slotIndex = z.number().int().min(0).max(MAX_PLAYERS - 1);
const obstacleId = z.number().int().min(0);

// ---------- sim shapes ----------

export const trackRectSchema = z.object({
  playerId: playerIdSchema,
  x: nonNegative,
  y: finite,
  w: positive,
  h: positive,
});

/** 1 rect is allowed for a future solo mode; rooms still need MIN_PLAYERS to start. */
export const trackSchema = z.object({
  rects: z.array(trackRectSchema).min(1).max(MAX_PLAYERS),
  length: positive,
  height: positive,
  floorY: finite,
  gapMm: nonNegative,
});

export const obstacleKindSchema = z.enum([
  'tombstone',
  'crate',
  'pumpkin',
  'tree',
  'mushroom',
  'branch',
  'bat',
  'web',
  'beam',
  'garland',
]);

export const obstacleSchema = z.object({ id: obstacleId, kind: obstacleKindSchema, x: finite });

export const ghostStateSchema = z.enum(['run', 'jump', 'slide', 'crash']);

export const ghostSchema = z.object({
  /** UNWRAPPED track x; draw at wrapX(track, x). */
  x: finite,
  y: finite,
  vy: finite,
  onGround: z.boolean(),
  state: ghostStateSchema,
  stateTicks: tick,
  fastFall: z.boolean(),
});

export const chasePhaseSchema = z.enum(['countdown', 'run', 'over']);

export const chaseEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('countdown'), secondsLeft: z.number().int().min(0) }),
  z.object({ type: z.literal('go') }),
  z.object({ type: z.literal('jump'), x: finite }),
  z.object({ type: z.literal('slide'), x: finite }),
  z.object({ type: z.literal('land'), x: finite }),
  z.object({ type: z.literal('handoff'), from: slotIndex, to: slotIndex }),
  z.object({ type: z.literal('crash'), x: finite, obstacleId, kind: obstacleKindSchema, slot: slotIndex }),
  z.object({ type: z.literal('runEnd'), distance: nonNegative }),
]);

// ---------- server → client ----------

/** Sent to everyone when arranging starts, and to a reconnecting player. */
export const chaseLayoutSchema = z.object({ track: trackSchema });

/** 30 Hz while playing, plus one final snapshot when the run ends. */
export const chaseSnapSchema = z.object({
  tick,
  /** Server monotonic ms since server start, at the moment the snapshot was built. */
  serverTime: nonNegative,
  phase: chasePhaseSchema,
  phaseTicks: tick,
  paused: z.boolean(),
  ghost: ghostSchema,
  speed: nonNegative,
  /** Distance run this run (mm). Score = Math.floor(distance / MM_PER_METRE). */
  distance: nonNegative,
  /** Obstacles from ghost.x − CHASE_LIMITS.obstaclesBehindMm to the generated end, increasing x. */
  obstacles: z.array(obstacleSchema).max(CHASE_LIMITS.maxObstacles),
  activeSlot: slotIndex,
  graceSlot: slotIndex.nullable(),
  crashedInto: obstacleId.nullable(),
  /**
   * Best finished-run distance in this room (mm) since it last left the lobby: kept across rematches,
   * reset to 0 when the room returns to the lobby. Includes the current run once it has ended.
   */
  best: nonNegative,
  /**
   * Lag compensation: present on the first broadcast snapshot after the server re-ran past ticks with a
   * late input. Snapshots the client holds with tick >= correctedFrom are outdated and must be replaced
   * (the client blends from what it shows now to this snapshot, so there is no pop).
   */
  correctedFrom: tick.optional(),
});

export const chaseEventsSchema = z.object({
  tick,
  events: z.array(chaseEventSchema).min(1).max(CHASE_LIMITS.maxEvents),
});

// ---------- types ----------

export type ChaseLayout = z.output<typeof chaseLayoutSchema>;
export type ChaseSnap = z.output<typeof chaseSnapSchema>;
export type ChaseEvents = z.output<typeof chaseEventsSchema>;

/** The ChaseState fields copied into every snapshot (obstacles are filtered, graceSlot as is). */
export const CHASE_SNAP_FIELDS = [
  'tick',
  'phase',
  'phaseTicks',
  'paused',
  'ghost',
  'speed',
  'distance',
  'obstacles',
  'activeSlot',
  'graceSlot',
  'crashedInto',
] as const satisfies readonly (keyof ChaseState)[];
type ChaseSnapFields = (typeof CHASE_SNAP_FIELDS)[number];

// Compile-time checks: the wire shapes are exactly the chase-sim contract types.
export type _TrackRectMatchesSim = Assert<Mutual<z.output<typeof trackRectSchema>, TrackRect>>;
export type _TrackMatchesSim = Assert<Mutual<z.output<typeof trackSchema>, Track>>;
export type _ObstacleKindMatchesSim = Assert<Mutual<z.output<typeof obstacleKindSchema>, ObstacleKind>>;
export type _ObstacleMatchesSim = Assert<Mutual<z.output<typeof obstacleSchema>, Obstacle>>;
export type _GhostStateMatchesSim = Assert<Mutual<z.output<typeof ghostStateSchema>, GhostState>>;
export type _GhostMatchesSim = Assert<Mutual<z.output<typeof ghostSchema>, Ghost>>;
export type _ChasePhaseMatchesSim = Assert<Mutual<z.output<typeof chasePhaseSchema>, ChasePhase>>;
export type _ChaseEventMatchesSim = Assert<Mutual<z.output<typeof chaseEventSchema>, ChaseEvent>>;
export type _ChaseSnapMatchesSim = Assert<
  Mutual<ChaseSnap, Pick<ChaseState, ChaseSnapFields> & { serverTime: number; best: number; correctedFrom?: number }>
>;
// Inputs carry only renderTick on the wire; kind comes from the event name, playerId from the socket binding.
type JumpIntent = Extract<ChaseIntent, { kind: 'jump' }>;
type SlideIntent = Extract<ChaseIntent, { kind: 'slide' }>;
export type _JumpMatchesSim = Assert<Mutual<Omit<InputJump, 'renderTick'>, Omit<JumpIntent, 'kind' | 'playerId'>>>;
export type _SlideMatchesSim = Assert<Mutual<Omit<InputSlide, 'renderTick'>, Omit<SlideIntent, 'kind' | 'playerId'>>>;

/**
 * Wire form of a run: the snapshot fields, obstacles near the ghost only, plus server time and the room
 * best, and `correctedFrom` when given (lag compensation rewrote ticks >= it).
 */
export function toChaseSnap(s: ChaseState, serverTime: number, best: number, correctedFrom: number | null = null): ChaseSnap {
  const from = s.ghost.x - CHASE_LIMITS.obstaclesBehindMm;
  const obstacles: Obstacle[] = [];
  for (const o of s.obstacles) {
    if (o.x < from) continue;
    if (obstacles.length >= CHASE_LIMITS.maxObstacles) break;
    obstacles.push({ id: o.id, kind: o.kind, x: o.x });
  }
  const g = s.ghost;
  return {
    tick: s.tick,
    serverTime,
    phase: s.phase,
    phaseTicks: s.phaseTicks,
    paused: s.paused,
    ghost: { x: g.x, y: g.y, vy: g.vy, onGround: g.onGround, state: g.state, stateTicks: g.stateTicks, fastFall: g.fastFall },
    speed: s.speed,
    distance: s.distance,
    obstacles,
    activeSlot: s.activeSlot,
    graceSlot: s.graceSlot,
    crashedInto: s.crashedInto,
    best,
    ...(correctedFrom === null ? {} : { correctedFrom }),
  };
}
