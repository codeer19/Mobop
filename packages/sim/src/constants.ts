/**
 * Tunables for Slime Volley v2 (.kiro/steering/gameplay-rules.md, docs/decisions/0006-v2-slimes-and-volleyball.md).
 * World units: mm, s, mm/s. +y is DOWN. Physics is scaled to a ~150 mm tall phone court
 * (docs/decisions/0004-physics-tuning.md); final tuning happens on real phones (task 16).
 */
export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;

// ---------------------------------------------------------------- court
export const DEFAULT_GAP_MM = 8;
export const FLOOR_HEIGHT_MM = 18;
export const NET_HEIGHT_FRACTION = 0.42;
export const NET_OVERLAP_MM = 4;

// ---------------------------------------------------------------- volleyball
/** Collision radius of the volleyball. */
export const BALL_RADIUS_MM = 9;
/** Ball gravity (mm/s^2). The ball is floaty. */
export const GRAVITY = 450;
/** Fraction of ball velocity lost per second. */
export const AIR_DRAG = 0.12;
/** Ball restitution against the outer walls and the net. */
export const RESTITUTION = 0.72;
/**
 * Ball speed cap after any hit or bump (mm/s). 520 mm/s = 8.7 mm per frame, far under the
 * 40%-of-a-70-mm-phone (28 mm) readability limit. Also the hit speed at full swipe power.
 */
export const MAX_SPEED = 520;
/**
 * Cap on the upward component of the ball after a hit or bump (mm/s). A faster upward vector is scaled
 * down as a whole, so the direction is kept. Keeps the apex of a full-power hit from mid height
 * within ~55 mm above the top edge of the screens.
 */
export const MAX_UP_SPEED = 340;
/**
 * Hits and bumps never give the ball more upward speed than reaches this far above the top edge of the
 * screens (drag-free apex). Slimes can jump to the top of the screen, so without this a hit from up there
 * would spend seconds off-screen.
 */
export const APEX_MAX_ABOVE_TOP_MM = 50;
/** Hit speed at swipe power 0 (mm/s). */
export const HIT_MIN_SPEED = 220;
/** Hit speed at swipe power 1 (mm/s). */
export const HIT_MAX_SPEED = MAX_SPEED;
/** Spin given by a hit: SPIN_MIN + (SPIN_MAX - SPIN_MIN) * power rad/s, signed by the hit's x direction. */
export const HIT_SPIN_MIN = 3;
export const HIT_SPIN_MAX = 14;
/** Absolute cap on ball spin (rad/s). */
export const MAX_SPIN = 16;
/** Fraction of spin lost per second. */
export const SPIN_DECAY = 0.6;
/** Bump spin: tangential slip speed (mm/s) / BALL_RADIUS_MM times this factor (rad/s). */
export const BUMP_SPIN_FACTOR = 0.5;

// ---------------------------------------------------------------- slimes
/** Collision radius of each player's slime. Start spot: centre of its phone, standing on the floor. */
export const PLAYER_RADIUS_MM = 12;
/** Slime gravity (mm/s^2). Slimes are snappy. */
export const PLAYER_GRAVITY = 1400;
/** Deceleration of a slime's horizontal speed while on the ground (mm/s^2): dashes stop quickly. */
export const GROUND_DECEL = 1800;
/** Fraction of slime velocity lost per second in the air. */
export const PLAYER_AIR_DRAG = 0.5;
/** Dash speed at swipe power 0 and 1 (mm/s), along the swipe direction. */
export const DASH_MIN_SPEED = 160;
export const DASH_MAX_SPEED = 460;
/** Upward speed of a tap hop (mm/s); only when the slime is on the ground. */
export const HOP_SPEED = 260;
/** Swing of a tap: direction normalize(towardNet * TAP_SWING_X, -1) with this power. */
export const TAP_SWING_X = 0.35;
export const TAP_SWING_POWER = 0.3;

// ---------------------------------------------------------------- swipe input
/** Swipe speeds (mm/s) mapped to power 0 and 1; slower/faster swipes clamp. */
export const SWIPE_MIN_SPEED = 150;
export const SWIPE_MAX_SPEED = 1500;
/** A swipe's swing can hit the ball for this many ticks (0.35 s). One hit per swing. */
export const SWING_TICKS = 21;
/** 120 ms between inputs (swipes and taps) per player. */
export const SWIPE_COOLDOWN_TICKS = Math.round(0.12 * TICK_HZ);
/** Restitution of a passive bump (ball against a slime's round body without a swing). */
export const BUMP_RESTITUTION = 0.8;
/** After a hit, the hitter's body does not bump the ball for this many ticks (only separates), so the ball leaves in the swipe direction. */
export const POST_HIT_NO_BUMP_TICKS = 8;

// ---------------------------------------------------------------- match
/** Ball positions kept in SimState.history (diagnostics / client lag compensation; 150 ms). */
export const LAG_HISTORY_TICKS = 9;
/** v1 3-touch rule. v2 has no touch limit; kept as an export for wire/UI compatibility only. */
export const MAX_TOUCHES = 3;
/** First team to this many points wins (no win-by-2). */
export const POINTS_TO_WIN = 5;
/** 0 = no time limit (v2 default). */
export const MATCH_SECONDS = 0;
export const COUNTDOWN_TICKS = 3 * TICK_HZ;
export const POINT_PAUSE_TICKS = Math.round(1.5 * TICK_HZ);
/** The serve ball hangs (no gravity) for up to this many ticks before it drops; a slime touch releases it. */
export const SERVE_HOLD_TICKS = Math.round(1.5 * TICK_HZ);
/** Serve point height as a fraction of court height (from the top). */
export const SERVE_HEIGHT_FRACTION = 0.35;
/** The serve point sits this far from the serving phone's centre, toward the net (off the slime's head). */
export const SERVE_OFFSET_MM = 4;
/** A ball within this distance of a slime's vertical centre line is tipped toward the net on a bump. */
export const BALANCE_EPS_MM = 0.05;
/** x component of the contact normal used for that tip (about 1 mm sideways at contact distance). */
export const BALANCE_NUDGE = 0.05;

// ---------------------------------------------------------------- integration
export const MIN_SUBSTEPS = 4;
/** Ball and slimes move at most this far relative to each other per substep (no tunnelling). */
export const MAX_SUBSTEP_MM = 2;
/** mm/s; slower contacts bounce silently (no event spam while resting). */
export const MIN_BOUNCE_EVENT_SPEED = 60;
/** Slimes landing slower than this (mm/s) emit no 'land' event. */
export const MIN_LAND_EVENT_SPEED = 40;
/** A ball exactly on the net's centre line is nudged so it cannot balance forever. */
export const NET_TIE_EPS_MM = 0.01;
