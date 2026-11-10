import { z } from 'zod';
import type { Intent } from '@mobop/sim';
import {
  AVATARS,
  BASH_LIMITS,
  DEVICE_LIMITS,
  GAME_IDS,
  INPUT_LIMITS,
  NAME_MAX_LENGTH,
  NAME_MIN_LENGTH,
  PLAYER_ID_MAX_LENGTH,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  ROOM_CODE_REGEX,
  SEAT_TOKEN_REGEX,
} from './constants.js';
import type { Assert, Mutual } from './type-checks.js';

// ---------- primitives ----------

/** 0 = Team Coral (left), 1 = Team Cyan (right). Same as `Team` in @mobop/sim. */
export const teamSchema = z.union([z.literal(0), z.literal(1)]);

/** Display name: trimmed, 1–16 chars, no control characters. */
export const playerNameSchema = z
  .string()
  .max(256) // reject huge strings before trimming work
  .trim()
  .min(NAME_MIN_LENGTH)
  .max(NAME_MAX_LENGTH)
  .regex(/^[^\p{Cc}]*$/u, 'control characters are not allowed');

/** 4 letters from ROOM_CODE_ALPHABET. Lower case is accepted and upper-cased. */
export const roomCodeSchema = z
  .string()
  .length(ROOM_CODE_LENGTH)
  .toUpperCase()
  .regex(ROOM_CODE_REGEX, `room code must be ${ROOM_CODE_LENGTH} letters from ${ROOM_CODE_ALPHABET}`);

export const seatTokenSchema = z.string().regex(SEAT_TOKEN_REGEX);
export const playerIdSchema = z.string().min(1).max(PLAYER_ID_MAX_LENGTH);
export const avatarSchema = z.enum(AVATARS);
export const gameIdSchema = z.enum(GAME_IDS);

/** z.number() in zod 4 already rejects NaN and ±Infinity. */
const boundedNumber = (limit: number) => z.number().min(-limit).max(limit);
const coordMm = boundedNumber(INPUT_LIMITS.coordMm);
const speedMmS = boundedNumber(INPUT_LIMITS.speedMmS);
const renderTick = z.number().int().min(0).max(INPUT_LIMITS.renderTickMax);

/** Payload `{}`. A missing payload (emit with no args) is accepted as `{}`. */
const emptySchema = z.object({}).default({});

// ---------- client → server ----------

/** `gameId` omitted = DEFAULT_GAME_ID (the server applies the default, so old payloads parse unchanged). */
export const roomCreateSchema = z.object({ name: playerNameSchema, gameId: gameIdSchema.optional() });

export const roomJoinSchema = z.object({
  code: roomCodeSchema,
  name: playerNameSchema,
  seatToken: seatTokenSchema.optional(),
});

export const roomLeaveSchema = emptySchema;

export const deviceInfoSchema = z.object({
  widthMm: z.number().min(DEVICE_LIMITS.widthMm.min).max(DEVICE_LIMITS.widthMm.max),
  heightMm: z.number().min(DEVICE_LIMITS.heightMm.min).max(DEVICE_LIMITS.heightMm.max),
  pxPerMm: z.number().min(DEVICE_LIMITS.pxPerMm.min).max(DEVICE_LIMITS.pxPerMm.max),
});
export const playerDeviceSchema = deviceInfoSchema;

export const playerReadySchema = z.object({ ready: z.boolean() });
export const playerTeamSchema = z.object({ team: teamSchema });
export const gameStartSchema = emptySchema;
export const gamePlacedSchema = emptySchema;

export const inputFlickSchema = z.object({
  touchX: coordMm,
  touchY: coordMm,
  vx: speedMmS,
  vy: speedMmS,
  renderTick,
});

export const inputTapSchema = z.object({
  touchX: coordMm,
  touchY: coordMm,
  renderTick,
});

/**
 * Ghost Chase: tap = jump, swipe down = slide. renderTick is the FRACTIONAL chase tick of the frame the
 * phone was showing when the player acted. The server applies the intent at round(renderTick), at most
 * CHASE_LIMITS.rewindMaxTicks in the past (lag compensation); relay control is decided by the sim at that tick.
 */
const chaseRenderTick = z.number().min(0).max(INPUT_LIMITS.renderTickMax);
export const inputJumpSchema = z.object({ renderTick: chaseRenderTick });
export const inputSlideSchema = z.object({ renderTick: chaseRenderTick });

/**
 * Bumper Bash: one swipe = one drive impulse. vx, vy are the swipe's average finger velocity in world mm/s
 * (finite, |v| <= BASH_LIMITS.driveSpeedMmS per axis). renderTick is the fractional bash tick the phone
 * showed; v1 has no lag compensation (decision 0009) so the server applies the swipe on its current tick,
 * but the field is validated now so compensation can be added without a wire change.
 */
const driveSpeed = boundedNumber(BASH_LIMITS.driveSpeedMmS);
export const inputDriveSchema = z.object({ vx: driveSpeed, vy: driveSpeed, renderTick: chaseRenderTick });
export const gameRematchSchema = emptySchema;

/** Back to Lobby: allowed in `results` or `arranging`. Sends the whole room to the lobby. */
export const gameLobbySchema = emptySchema;

/** t0 is the client's own clock (ms); it is echoed back unchanged. */
export const clockPingSchema = z.object({ t0: z.number() });

// ---------- acks (server → client, via Socket.IO acknowledgements) ----------

export const roomCreateAckSchema = z.object({
  ok: z.literal(true),
  code: roomCodeSchema,
  seatToken: seatTokenSchema,
  playerId: playerIdSchema,
});

export const roomJoinErrorSchema = z.enum(['not_found', 'full', 'in_game']);

export const roomJoinAckSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), seatToken: seatTokenSchema, playerId: playerIdSchema }),
  z.object({ ok: z.literal(false), error: roomJoinErrorSchema }),
]);

export const clockPingAckSchema = z.object({
  t0: z.number(),
  /** Server monotonic time in ms since server start. */
  serverTime: z.number().min(0),
  /** Current sim tick of the caller's room (0 when not playing). */
  tick: z.number().int().min(0),
});

// ---------- types ----------

export type RoomCreate = z.output<typeof roomCreateSchema>;
export type RoomJoin = z.output<typeof roomJoinSchema>;
export type RoomLeave = z.output<typeof roomLeaveSchema>;
export type DeviceInfo = z.output<typeof deviceInfoSchema>;
export type PlayerDevice = DeviceInfo;
export type PlayerReady = z.output<typeof playerReadySchema>;
export type PlayerTeam = z.output<typeof playerTeamSchema>;
export type GameStart = z.output<typeof gameStartSchema>;
export type GamePlaced = z.output<typeof gamePlacedSchema>;
export type InputFlick = z.output<typeof inputFlickSchema>;
export type InputTap = z.output<typeof inputTapSchema>;
export type InputJump = z.output<typeof inputJumpSchema>;
export type InputSlide = z.output<typeof inputSlideSchema>;
export type InputDrive = z.output<typeof inputDriveSchema>;
export type GameRematch = z.output<typeof gameRematchSchema>;
export type GameLobby = z.output<typeof gameLobbySchema>;
export type ClockPing = z.output<typeof clockPingSchema>;
export type RoomCreateAck = z.output<typeof roomCreateAckSchema>;
export type RoomJoinError = z.output<typeof roomJoinErrorSchema>;
export type RoomJoinAck = z.output<typeof roomJoinAckSchema>;
export type ClockPingAck = z.output<typeof clockPingAckSchema>;
export type Avatar = z.output<typeof avatarSchema>;
export type _GameIdMatchesConstants = Assert<Mutual<z.output<typeof gameIdSchema>, (typeof GAME_IDS)[number]>>;

// Compile-time checks: input payloads match the sim's Intent shapes (minus server-owned fields).
type FlickIntent = Extract<Intent, { kind: 'flick' }>;
type TapIntent = Extract<Intent, { kind: 'tap' }>;
export type _FlickMatchesSim = Assert<Mutual<InputFlick, Omit<FlickIntent, 'kind' | 'playerId'>>>;
export type _TapMatchesSim = Assert<Mutual<InputTap, Omit<TapIntent, 'kind' | 'playerId'>>>;
