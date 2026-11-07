/** Tunables. Values come from .kiro/steering/gameplay-rules.md and .kiro/specs/slime-volley/design.md. */
export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;

// court
export const DEFAULT_GAP_MM = 8;
export const FLOOR_HEIGHT_MM = 18;
export const NET_HEIGHT_FRACTION = 0.42;
export const NET_OVERLAP_MM = 4;

// ball / physics
export const BALL_RADIUS_MM = 11; // drawn like a volleyball (gameplay-rules.md, revised 2026-11-07)
// Physics is scaled to a ~150 mm court (docs/decisions/0004-physics-tuning.md).
export const GRAVITY = 450; // mm/s^2, +y is down
export const AIR_DRAG = 0.12; // fraction of velocity lost per second
export const RESTITUTION = 0.72; // walls and net
export const MAX_SPEED = 520; // mm/s; 8.7 mm/frame, far under 40% of a 70 mm phone (28 mm)
export const MAX_UP_SPEED = 360; // cap on the upward component of any hit (mm/s)
export const MIN_UP_SPEED = 220; // every hit lifts Bloop at least this much (mm/s, upward)
export const FLICK_GAIN = 0.4; // swipe mm/s -> ball mm/s before clamping
// Tap = bump up and toward the net. Tuned (test/tuning.test.ts) so a tap from anywhere in the lower
// half of a 70 x 150 mm phone clears the net and lands on the other side in ~1.5 s, apex <= 40 mm above the top.
export const TAP_UP_SPEED = 340; // mm/s upward for a tap bump
export const TAP_TOWARD_NET_SPEED = 120; // mm/s horizontal for a tap, always toward the net
export const SERVE_HEIGHT_FRACTION = 0.45; // serve point height as a fraction of court height (low enough that a tap serve stays near the screen)
export const SERVE_TOSS_SPEED = 250; // mm/s upward auto-toss when nobody served in time
export const SERVE_HOLD_TICKS = 4 * TICK_HZ; // Bloop waits this long at the serve point for a serve

// input rules (a touch anywhere on your own phone hits while Bloop is over it)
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
export const SHOCK_SPEED = 300; // falling faster than this near the floor -> shocked
export const SHOCK_HEIGHT_MM = 30; // "near the floor"
export const POWER_HIT_SPEED = 440; // hits at or above this -> angry
export const ANGRY_TICKS = Math.round(0.5 * TICK_HZ); // angry lasts 0.5 s after a power hit
export const SAD_MOOD_TICKS = Math.round(0.5 * TICK_HZ); // after a floor point: sad first, then excited

// integration (added by game-engineer)
export const MIN_SUBSTEPS = 4;
export const MAX_SUBSTEP_MM = 2; // the ball moves at most this far per substep (far below net radius + ball radius)
export const MIN_BOUNCE_EVENT_SPEED = 60; // mm/s; slower contacts bounce silently (no event spam when resting)
export const NET_TIE_EPS_MM = 0.01; // a ball exactly on the net's centre line is nudged so it cannot balance forever
