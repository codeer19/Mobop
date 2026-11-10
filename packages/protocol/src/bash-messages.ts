/**
 * Bumper Bash wire schemas (decision 0009). Separate events from the other games (`bash:*`,
 * `input:drive`); the Slime Volley and Ghost Chase schemas are untouched.
 */
import { z } from 'zod';
import type {
  Arena,
  ArenaRect,
  BashEvent,
  BashIntent,
  BashPhase,
  BashState,
  Car,
  CarColour,
  CarState,
  RoundRect,
} from '@mobop/bash-sim';
import { BASH_CAR_COLOURS, BASH_LIMITS, MAX_PLAYERS } from './constants.js';
import { playerIdSchema, type InputDrive } from './client-messages.js';
import type { Assert, Mutual } from './type-checks.js';

const finite = z.number();
const nonNegative = z.number().min(0);
const positive = z.number().positive();
const tick = z.number().int().min(0);
const lives = z.number().int().min(0).max(BASH_LIMITS.maxLives);
/** Index into arena.rects. */
const slotIndex = z.number().int().min(0).max(MAX_PLAYERS - 1);
const playerList = z.array(playerIdSchema).max(MAX_PLAYERS);

// ---------- sim shapes ----------

export const arenaRectSchema = z.object({
  playerId: playerIdSchema,
  x: nonNegative,
  y: finite,
  w: positive,
  h: positive,
});

export const roundRectSchema = z.object({
  x0: finite,
  y0: finite,
  x1: finite,
  y1: finite,
  r: nonNegative,
});

/** 1 rect is allowed for a future solo/practice mode; rooms still need MIN_PLAYERS to start. */
export const arenaSchema = z.object({
  rects: z.array(arenaRectSchema).min(1).max(MAX_PLAYERS),
  width: positive,
  height: positive,
  gapMm: nonNegative,
  line: roundRectSchema,
});

export const carColourSchema = z.enum(BASH_CAR_COLOURS);
export const carStateSchema = z.enum(['drive', 'falling', 'respawning', 'out']);
export const bashPhaseSchema = z.enum(['countdown', 'battle', 'overtime', 'over']);

/** A car as sent in snapshots. `protected` = the sim's `tick < protectedUntil` (spawn protection). */
export const snapCarSchema = z.object({
  playerId: playerIdSchema,
  colour: carColourSchema,
  slot: slotIndex,
  x: finite,
  y: finite,
  vx: finite,
  vy: finite,
  angle: finite,
  spin: finite,
  state: carStateSchema,
  stateTicks: tick,
  lives,
  protected: z.boolean(),
  kos: z.number().int().min(0),
});

export const bashEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('countdown'), secondsLeft: z.number().int().min(0) }),
  z.object({ type: z.literal('go') }),
  z.object({ type: z.literal('drive'), playerId: playerIdSchema, vx: finite, vy: finite }),
  z.object({
    type: z.literal('bump'),
    a: playerIdSchema,
    b: playerIdSchema,
    x: finite,
    y: finite,
    impulse: nonNegative,
  }),
  z.object({
    type: z.literal('ko'),
    playerId: playerIdSchema,
    by: playerIdSchema.nullable(),
    x: finite,
    y: finite,
    livesLeft: lives,
  }),
  z.object({ type: z.literal('respawn'), playerId: playerIdSchema, x: finite, y: finite }),
  z.object({ type: z.literal('out'), playerId: playerIdSchema, place: z.number().int().min(1).max(MAX_PLAYERS) }),
  z.object({ type: z.literal('overtime'), players: playerList }),
  z.object({ type: z.literal('matchEnd'), winner: playerIdSchema.nullable(), ranking: playerList }),
]);

// ---------- server → client ----------

/** Sent to everyone when arranging starts, and to a reconnecting player. */
export const bashLayoutSchema = z.object({ arena: arenaSchema });

/** 30 Hz while playing, plus one final snapshot when the match ends. */
export const bashSnapSchema = z.object({
  tick,
  /** Server monotonic ms since server start, at the moment the snapshot was built. */
  serverTime: nonNegative,
  phase: bashPhaseSchema,
  phaseTicks: tick,
  paused: z.boolean(),
  /** The current knockout line (shrinks during overtime). */
  line: roundRectSchema,
  /** Battle ticks left on the match clock (0 in overtime / over). */
  clockTicks: tick,
  /** Every car, in arena.rects order (cars[i].slot === i). */
  cars: z.array(snapCarSchema).max(MAX_PLAYERS),
  winner: playerIdSchema.nullable(),
  ranking: playerList,
});

export const bashEventsSchema = z.object({
  tick,
  events: z.array(bashEventSchema).min(1).max(BASH_LIMITS.maxEvents),
});

// ---------- types ----------

export type BashLayout = z.output<typeof bashLayoutSchema>;
export type BashSnap = z.output<typeof bashSnapSchema>;
export type SnapCar = z.output<typeof snapCarSchema>;
export type BashEvents = z.output<typeof bashEventsSchema>;

/** The BashState fields copied into every snapshot (plus serverTime and the cars). */
export const BASH_SNAP_FIELDS = [
  'tick',
  'phase',
  'phaseTicks',
  'paused',
  'line',
  'clockTicks',
  'winner',
  'ranking',
] as const satisfies readonly (keyof BashState)[];
type BashSnapFields = (typeof BASH_SNAP_FIELDS)[number];

/** The Car fields copied into every snapshot car (plus the derived `protected`). */
export const SNAP_CAR_FIELDS = [
  'playerId',
  'colour',
  'slot',
  'x',
  'y',
  'vx',
  'vy',
  'angle',
  'spin',
  'state',
  'stateTicks',
  'lives',
  'kos',
] as const satisfies readonly (keyof Car)[];
type SnapCarFields = (typeof SNAP_CAR_FIELDS)[number];

// Compile-time checks: the wire shapes are exactly the bash-sim contract types.
export type _ArenaRectMatchesSim = Assert<Mutual<z.output<typeof arenaRectSchema>, ArenaRect>>;
export type _RoundRectMatchesSim = Assert<Mutual<z.output<typeof roundRectSchema>, RoundRect>>;
export type _ArenaMatchesSim = Assert<Mutual<z.output<typeof arenaSchema>, Arena>>;
export type _CarColourMatchesSim = Assert<Mutual<z.output<typeof carColourSchema>, CarColour>>;
export type _CarStateMatchesSim = Assert<Mutual<z.output<typeof carStateSchema>, CarState>>;
export type _BashPhaseMatchesSim = Assert<Mutual<z.output<typeof bashPhaseSchema>, BashPhase>>;
export type _BashEventMatchesSim = Assert<Mutual<z.output<typeof bashEventSchema>, BashEvent>>;
export type _SnapCarMatchesSim = Assert<Mutual<SnapCar, Pick<Car, SnapCarFields> & { protected: boolean }>>;
export type _BashSnapMatchesSim = Assert<
  Mutual<BashSnap, Pick<BashState, BashSnapFields> & { serverTime: number; cars: SnapCar[] }>
>;
// Input carries vx, vy and renderTick; kind comes from the event name, playerId from the socket binding.
export type _DriveMatchesSim = Assert<
  Mutual<Omit<InputDrive, 'renderTick'>, Omit<Extract<BashIntent, { kind: 'drive' }>, 'kind' | 'playerId'>>
>;

/** Wire form of one car: the drawing fields plus `protected` (tick < protectedUntil). */
export function toSnapCar(c: Car, tick: number): SnapCar {
  return {
    playerId: c.playerId,
    colour: c.colour,
    slot: c.slot,
    x: c.x,
    y: c.y,
    vx: c.vx,
    vy: c.vy,
    angle: c.angle,
    spin: c.spin,
    state: c.state,
    stateTicks: c.stateTicks,
    lives: c.lives,
    protected: tick < c.protectedUntil,
    kos: c.kos,
  };
}

/** Wire form of a match state. */
export function toBashSnap(s: BashState, serverTime: number): BashSnap {
  const l = s.line;
  return {
    tick: s.tick,
    serverTime,
    phase: s.phase,
    phaseTicks: s.phaseTicks,
    paused: s.paused,
    line: { x0: l.x0, y0: l.y0, x1: l.x1, y1: l.y1, r: l.r },
    clockTicks: s.clockTicks,
    cars: s.cars.slice(0, MAX_PLAYERS).map((c) => toSnapCar(c, s.tick)),
    winner: s.winner,
    ranking: s.ranking.slice(0, MAX_PLAYERS),
  };
}
