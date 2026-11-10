/** Shared protocol constants. Event names match `.kiro/specs/slime-volley/design.md` ("Protocol"). */

/** Room code alphabet: A–Z without the ambiguous I, L and O. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ';
export const ROOM_CODE_LENGTH = 4;
export const ROOM_CODE_REGEX = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;

/** Games in the arcade. A room's game is fixed when it is created (decision 0008). */
export const GAME_IDS = ['slime-volley', 'ghost-chase', 'bumper-bash'] as const;
export type GameId = (typeof GAME_IDS)[number];
/** `room:create` without a gameId creates a Slime Volley room (old clients, e2e). */
export const DEFAULT_GAME_ID: GameId = 'slime-volley';

/** Ghost Chase wire limits. */
export const CHASE_LIMITS = {
  /** Snapshots carry obstacles from ghost.x − this (just passed, still on screen) to the generated end. */
  obstaclesBehindMm: 40,
  /** At most this many obstacles per snapshot (nearest first). */
  maxObstacles: 64,
  /** At most this many events per chase:events message. */
  maxEvents: 64,
  /**
   * Lag compensation (architecture.md: 150 ms cap): the server applies input:jump / input:slide at the
   * render tick the phone showed, at most this many ticks in the past. A run end is held this many
   * ticks before crash/runEnd and results go out, so a late input in the window can still undo it.
   */
  rewindMaxTicks: 9,
} as const;

/** Bumper Bash wire limits (decision 0009). */
export const BASH_LIMITS = {
  /** |vx|, |vy| of an input:drive swipe in world mm/s. The sim maps speed to power and caps it far lower. */
  driveSpeedMmS: 5000,
  /** At most this many events per bash:events message. */
  maxEvents: 64,
  /** Sanity bound on lives on the wire (the sim default is 2). */
  maxLives: 99,
} as const;

/**
 * Bumper Bash car colour by seat. The seat is the player's `slot` in room:state (join order, left to right),
 * which is also the car's index in arena.rects / bash:snap cars. Seat 0 red, 1 blue, 2 green, 3 orange.
 */
export const BASH_CAR_COLOURS = ['red', 'blue', 'green', 'orange'] as const;

/** Car colour of the player in seat `slot` (0-based). Out-of-range slots wrap (never happens: max 4 players). */
export function carColourForSlot(slot: number): (typeof BASH_CAR_COLOURS)[number] {
  const n = BASH_CAR_COLOURS.length;
  const i = ((Math.trunc(slot) % n) + n) % n;
  return BASH_CAR_COLOURS[i] ?? 'red';
}

export const NAME_MIN_LENGTH = 1;
export const NAME_MAX_LENGTH = 16;

/** Seat tokens are 128-bit random values, hex encoded. */
export const SEAT_TOKEN_REGEX = /^[0-9a-f]{32}$/;

/** Lobby avatars, assigned in join order. Bloop is always the ball, never an avatar. */
export const AVATARS = ['pip', 'splash', 'jam', 'zest'] as const;

/** How long a disconnected player's seat is held. */
export const SEAT_HOLD_SECONDS = 30;

export const SIM_HZ = 60;
export const SNAPSHOT_HZ = 30;

/** Sane physical screen ranges (mm) and CSS px per mm. */
export const DEVICE_LIMITS = {
  widthMm: { min: 40, max: 200 },
  heightMm: { min: 80, max: 300 },
  pxPerMm: { min: 1, max: 50 },
} as const;

/** Bounds on input intents. The sim clamps further; these only stop absurd values. */
export const INPUT_LIMITS = {
  /** |touchX|, |touchY| in world mm. Four 200 mm phones plus gaps fit easily. */
  coordMm: 5000,
  /** |vx|, |vy| of a swipe in world mm/s. */
  speedMmS: 20000,
  renderTickMax: 2_147_483_647,
} as const;

export const PLAYER_ID_MAX_LENGTH = 64;
export const ERROR_MESSAGE_MAX_LENGTH = 200;

/** Client → server event names. */
export const C2S = {
  roomCreate: 'room:create',
  roomJoin: 'room:join',
  roomLeave: 'room:leave',
  playerDevice: 'player:device',
  playerReady: 'player:ready',
  playerTeam: 'player:team',
  gameStart: 'game:start',
  gamePlaced: 'game:placed',
  inputFlick: 'input:flick',
  inputTap: 'input:tap',
  inputJump: 'input:jump',
  inputSlide: 'input:slide',
  inputDrive: 'input:drive',
  gameRematch: 'game:rematch',
  gameLobby: 'game:lobby',
  clockPing: 'clock:ping',
} as const;

/** Server → client event names. */
export const S2C = {
  roomState: 'room:state',
  gameLayout: 'game:layout',
  gameSnap: 'game:snap',
  gameEvents: 'game:events',
  gamePaused: 'game:paused',
  chaseLayout: 'chase:layout',
  chaseSnap: 'chase:snap',
  chaseEvents: 'chase:events',
  bashLayout: 'bash:layout',
  bashSnap: 'bash:snap',
  bashEvents: 'bash:events',
  error: 'error',
} as const;

/**
 * Automatic teams by player count (gameplay-rules.md v2), indexed by join order (host first).
 * 0 = Coral (left), 1 = Cyan (right). 1 player: Coral. 2: 1v1. 3: 1v2. 4: 2v2.
 */
export function autoTeam(joinIndex: number, count: number): 0 | 1 {
  if (count <= 1) return 0;
  return joinIndex < Math.floor(count / 2) ? 0 : 1;
}

export type ClientEventName = (typeof C2S)[keyof typeof C2S];
export type ServerEventName = (typeof S2C)[keyof typeof S2C];

/** Codes sent in the server `error` event. */
export const ERROR_CODES = [
  'invalid_payload',
  'not_in_room',
  'not_host',
  'wrong_phase',
  'not_enough_players',
  'not_all_ready',
  'team_empty',
  /** v2: teams are assigned automatically from the player count; `player:team` is always rejected. */
  'teams_auto',
  'missing_device',
  'player_disconnected',
  'sim_error',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
