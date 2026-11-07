/** Tunables. Values come from .kiro/steering/gameplay-rules.md and .kiro/specs/slime-volley/design.md. */
export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;

// court
export const DEFAULT_GAP_MM = 8;
export const FLOOR_HEIGHT_MM = 18;
export const NET_HEIGHT_FRACTION = 0.42;
export const NET_OVERLAP_MM = 4;

// ball / physics
export const BALL_RADIUS_MM = 8;
export const GRAVITY = 2600; // mm/s^2, +y is down
export const AIR_DRAG = 0.12; // fraction of velocity lost per second
export const RESTITUTION = 0.72; // walls and net
export const MAX_SPEED = 2100; // mm/s
export const MIN_UP_SPEED = 600; // every hit lifts Bloop at least this much (mm/s, upward)
export const FLICK_GAIN = 1.0; // swipe mm/s -> ball mm/s before clamping
export const TAP_UP_SPEED = 1500; // mm/s upward for a tap bump
export const TAP_KEEP_VX = 0.3;
export const SERVE_HEIGHT_FRACTION = 0.25; // serve drop height as a fraction of court height

// input rules
export const HIT_RADIUS_FACTOR = 1.6; // touch must start within 1.6 x ball radius
export const HIT_COOLDOWN_TICKS = 15; // 250 ms
export const LAG_HISTORY_TICKS = 9; // 150 ms at 60 Hz
export const MAX_TOUCHES = 3;

// match
export const POINTS_TO_WIN = 7;
export const WIN_BY = 2;
export const POINT_CAP = 11;
export const MATCH_SECONDS = 180;
export const COUNTDOWN_TICKS = 3 * TICK_HZ;
export const POINT_PAUSE_TICKS = Math.round(1.5 * TICK_HZ);

// moods
export const SHOCK_SPEED = 1200; // falling faster than this near the floor -> shocked
export const SHOCK_HEIGHT_MM = 45; // "near the floor"
export const POWER_HIT_SPEED = 1700; // hits at or above this -> angry
export const ANGRY_TICKS = Math.round(0.5 * TICK_HZ); // angry lasts 0.5 s after a power hit
export const SAD_MOOD_TICKS = Math.round(0.5 * TICK_HZ); // after a floor point: sad first, then excited

// integration (added by game-engineer)
export const MIN_SUBSTEPS = 4;
export const MAX_SUBSTEP_MM = 2; // the ball moves at most this far per substep (far below net radius + ball radius)
export const MIN_BOUNCE_EVENT_SPEED = 60; // mm/s; slower contacts bounce silently (no event spam when resting)
export const NET_TIE_EPS_MM = 0.01; // a ball exactly on the net's centre line is nudged so it cannot balance forever
