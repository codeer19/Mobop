import { z } from 'zod';
import type { Ball, Court, CourtRect, Mood, Phase, PlayerBody, SimEvent, SimState } from '@mobop/sim';
import { ERROR_MESSAGE_MAX_LENGTH, MAX_PLAYERS } from './constants.js';
import {
  avatarSchema,
  deviceInfoSchema,
  gameIdSchema,
  playerIdSchema,
  roomCodeSchema,
  teamSchema,
} from './client-messages.js';
import type { Assert, Mutual } from './type-checks.js';

const finite = z.number();
const tick = z.number().int().min(0);
const scoreSchema = z.tuple([z.number().int().min(0), z.number().int().min(0)]);

// ---------- sim shapes ----------

export const courtRectSchema = z.object({
  playerId: playerIdSchema,
  team: teamSchema,
  x: finite,
  y: finite,
  w: finite,
  h: finite,
});

export const courtSchema = z.object({
  rects: z.array(courtRectSchema).min(2).max(MAX_PLAYERS),
  width: finite,
  height: finite,
  floorY: finite,
  netX: finite,
  netHalfWidth: finite,
  netTopY: finite,
  gapMm: finite,
});

export const ballSchema = z.object({ x: finite, y: finite, vx: finite, vy: finite });

export const simPhaseSchema = z.enum(['countdown', 'rally', 'point', 'matchEnd']);
export const moodSchema = z.enum(['happy', 'excited', 'angry', 'shocked', 'sad', 'mischievous']);
export const pointReasonSchema = z.enum(['floor']);

/** A slime as sent in snapshots. `swinging` = the sim's `tick < swingUntil`. */
export const snapPlayerSchema = z.object({
  id: playerIdSchema,
  team: teamSchema,
  x: finite,
  y: finite,
  vx: finite,
  vy: finite,
  onGround: z.boolean(),
  facing: z.union([z.literal(-1), z.literal(1)]),
  swinging: z.boolean(),
});

export const simEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('hit'),
    playerId: playerIdSchema,
    team: teamSchema,
    x: finite,
    y: finite,
    power: finite,
    touch: z.number().int().min(0),
  }),
  z.object({ type: z.literal('bump'), playerId: playerIdSchema, x: finite, y: finite }),
  z.object({ type: z.literal('dash'), playerId: playerIdSchema, vx: finite, vy: finite }),
  z.object({ type: z.literal('land'), playerId: playerIdSchema, x: finite }),
  z.object({ type: z.literal('wall'), x: finite, y: finite }),
  z.object({ type: z.literal('net'), x: finite, y: finite }),
  z.object({ type: z.literal('cross'), toTeam: teamSchema }),
  z.object({ type: z.literal('floor'), x: finite, team: teamSchema }),
  z.object({ type: z.literal('point'), scorer: teamSchema, reason: pointReasonSchema, score: scoreSchema }),
  z.object({ type: z.literal('serve'), team: teamSchema }),
  z.object({ type: z.literal('countdown'), secondsLeft: z.number().int().min(0) }),
  z.object({ type: z.literal('goldenPoint') }),
  z.object({ type: z.literal('matchEnd'), winner: teamSchema, score: scoreSchema }),
]);

// ---------- server → client ----------

export const roomPhaseSchema = z.enum(['lobby', 'arranging', 'playing', 'results']);

export const roomPlayerSchema = z.object({
  id: playerIdSchema,
  name: z.string().min(1).max(16),
  team: teamSchema,
  ready: z.boolean(),
  connected: z.boolean(),
  placed: z.boolean(),
  /** Left-to-right position on the table, coral first. */
  slot: z.number().int().min(0).max(MAX_PLAYERS - 1),
  avatar: avatarSchema,
  device: deviceInfoSchema.optional(),
});

export const roomStateSchema = z.object({
  code: roomCodeSchema,
  /** The game this room was created for (fixed for the room's life). */
  gameId: gameIdSchema,
  phase: roomPhaseSchema,
  hostId: playerIdSchema,
  players: z.array(roomPlayerSchema).max(MAX_PLAYERS),
  rematchVotes: z.array(playerIdSchema).max(MAX_PLAYERS),
});

export const gameLayoutSchema = z.object({ court: courtSchema });

export const gameSnapSchema = z.object({
  tick,
  /** Server monotonic ms since server start, at the moment the snapshot was built. */
  serverTime: z.number().min(0),
  phase: simPhaseSchema,
  phaseTicks: tick,
  paused: z.boolean(),
  ball: ballSchema,
  /** Ball rotation in radians. */
  ballAngle: finite,
  /** Every slime, in court.rects order. */
  players: z.array(snapPlayerSchema).max(MAX_PLAYERS),
  score: scoreSchema,
  serving: teamSchema,
  touches: z.object({ team: teamSchema.nullable(), count: z.number().int().min(0) }),
  clockTicks: tick,
  goldenPoint: z.boolean(),
  winner: teamSchema.nullable(),
  mood: moodSchema,
});

export const gameEventsSchema = z.object({
  tick,
  events: z.array(simEventSchema).min(1).max(64),
});

export const gamePausedSchema = z.object({
  paused: z.boolean(),
  /** Player ids whose seats are being held. */
  waitingFor: z.array(playerIdSchema).max(MAX_PLAYERS),
  /** Whole seconds until the first held seat expires (0 when not paused). */
  secondsLeft: z.number().int().min(0),
});

export const errorMessageSchema = z.object({
  code: z.string().min(1).max(32),
  message: z.string().max(ERROR_MESSAGE_MAX_LENGTH),
});

// ---------- types ----------

export type RoomPhase = z.output<typeof roomPhaseSchema>;
export type RoomPlayer = z.output<typeof roomPlayerSchema>;
export type RoomState = z.output<typeof roomStateSchema>;
export type GameLayout = z.output<typeof gameLayoutSchema>;
export type GameSnap = z.output<typeof gameSnapSchema>;
export type SnapPlayer = z.output<typeof snapPlayerSchema>;
export type GameEvents = z.output<typeof gameEventsSchema>;
export type GamePaused = z.output<typeof gamePausedSchema>;
export type ErrorMessage = z.output<typeof errorMessageSchema>;

/** The SimState fields copied into every snapshot. */
export const SNAP_FIELDS = [
  'tick',
  'phase',
  'phaseTicks',
  'paused',
  'ball',
  'ballAngle',
  'score',
  'serving',
  'touches',
  'clockTicks',
  'goldenPoint',
  'winner',
  'mood',
] as const satisfies readonly (keyof SimState)[];
type SnapFields = (typeof SNAP_FIELDS)[number];

/** The PlayerBody fields copied into every snapshot (plus the derived `swinging`). */
export const SNAP_PLAYER_FIELDS = [
  'id',
  'team',
  'x',
  'y',
  'vx',
  'vy',
  'onGround',
  'facing',
] as const satisfies readonly (keyof PlayerBody)[];
type SnapPlayerFields = (typeof SNAP_PLAYER_FIELDS)[number];

// Compile-time checks: the wire shapes are exactly the sim contract types.
export type _CourtRectMatchesSim = Assert<Mutual<z.output<typeof courtRectSchema>, CourtRect>>;
export type _CourtMatchesSim = Assert<Mutual<z.output<typeof courtSchema>, Court>>;
export type _BallMatchesSim = Assert<Mutual<z.output<typeof ballSchema>, Ball>>;
export type _PhaseMatchesSim = Assert<Mutual<z.output<typeof simPhaseSchema>, Phase>>;
export type _MoodMatchesSim = Assert<Mutual<z.output<typeof moodSchema>, Mood>>;
export type _EventMatchesSim = Assert<Mutual<z.output<typeof simEventSchema>, SimEvent>>;
export type _PlayerMatchesSim = Assert<
  Mutual<SnapPlayer, Pick<PlayerBody, SnapPlayerFields> & { swinging: boolean }>
>;
export type _SnapMatchesSim = Assert<
  Mutual<GameSnap, Pick<SimState, SnapFields> & { serverTime: number; players: SnapPlayer[] }>
>;

/** Wire form of one slime: the drawing fields plus `swinging` (tick < swingUntil). */
export function toSnapPlayer(p: PlayerBody, tick: number): SnapPlayer {
  return {
    id: p.id,
    team: p.team,
    x: p.x,
    y: p.y,
    vx: p.vx,
    vy: p.vy,
    onGround: p.onGround,
    facing: p.facing,
    swinging: tick < p.swingUntil,
  };
}
