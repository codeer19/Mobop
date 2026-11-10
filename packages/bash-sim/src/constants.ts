/**
 * Bumper Bash tuning constants. Units: mm, s, mm/s, ticks (1/60 s). +y is DOWN.
 * Arena numbers come from the approved art (design-preview/bumper-bash/README.md, manifest "bumperBash").
 * Physics values are starting points measured by scripts/lab.ts; tune on real phones.
 */
export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;

// ---- arena ----
export const DEFAULT_GAP_MM = 8;
export const MIN_PHONES = 1;
export const MAX_PHONES = 4;
/** Knockout line insets from the outer screen edges of the row (art: 50 px / 139 px at 5.571 px/mm). */
export const LINE_INSET_SIDE_MM = 9;
export const LINE_INSET_BOTTOM_MM = 9;
export const LINE_INSET_TOP_MM = 25;
/** Corner radius of the knockout line. */
export const LINE_CORNER_RADIUS_MM = 21;
/** Danger kerb drawn inside the line (cosmetic; used to keep spawn points off it). */
export const KERB_MM = 3.9;
/** The knockout line must be at least this big in both directions (4 car radii). */
export const MIN_LINE_SIZE_MM = 28;

// ---- car ----
/** Collision radius = outer edge of the bumper ring (14 mm diameter in the art). */
export const CAR_RADIUS_MM = 7;
export const CAR_MASS = 1;
/** Top speed (mm/s). Swipes never push |v| past this; collisions are clamped to it too. */
export const MAX_SPEED = 360;

// ---- swipe ----
/** Swipe speed (mm/s) mapped to power 0..1 (same mapping as Slime Volley v2.2). */
export const SWIPE_MIN_SPEED = 80;
export const SWIPE_MAX_SPEED = 500;
/** Impulse (mm/s added to the velocity) at power 0 and 1. */
export const IMPULSE_MIN = 60;
export const IMPULSE_MAX = 260;
/** Ticks between accepted swipes per car (5 = 83 ms). */
export const DRIVE_COOLDOWN_TICKS = 5;

// ---- friction: dv/dt = -FRICTION_LINEAR * v - FRICTION_DECEL (along v, until stopped) ----
export const FRICTION_LINEAR = 1.2;
export const FRICTION_DECEL = 150;

// ---- facing ----
/** Turn rate toward the velocity (rad/s) per mm/s of speed, capped at MAX_TURN_RATE. */
export const TURN_RATE_PER_SPEED = 0.06;
export const MAX_TURN_RATE = 12;
/** Below this speed the car keeps its facing. */
export const MIN_TURN_SPEED = 5;

// ---- collisions ----
export const RESTITUTION = 0.85;
/** Fraction of the tangential relative velocity removed at a contact (glancing hits deflect). */
export const TANGENT_FRICTION = 0.3;
/** Tangential impulse is at most this times the normal impulse (Coulomb cap). */
export const TANGENT_MU = 0.4;
/** Spin (rad/s) added to both cars per mm/s of tangential impulse. */
export const SPIN_PER_IMPULSE = 0.15;
export const MAX_SPIN = 14;
/** Spin decay rate (1/s): spin *= exp(-SPIN_DECAY * dt). */
export const SPIN_DECAY = 2.5;
/** Largest relative motion of two cars per substep (mm); sets the substep count (no tunnelling). */
export const MAX_REL_STEP_MM = 2;
export const SUBSTEPS = Math.ceil((2 * MAX_SPEED * DT) / MAX_REL_STEP_MM);
/** Position-correction passes per substep (pile-ups of 3-4 cars). */
export const POSITION_ITERATIONS = 6;
/** Two cars within this distance beyond touching at the start of a tick count as "already in contact". */
export const CONTACT_SLOP_MM = 0.25;
/**
 * A pair already in contact at the start of a tick gets a new 'bump' event only for an impulse at least
 * this big (mm/s), i.e. a real new hit, not resting-contact chatter.
 */
export const BUMP_RETOUCH_IMPULSE = 30;
/** A contact impulse below this (mm/s) does not record lastHitBy. */
export const HIT_CREDIT_MIN_IMPULSE = 5;
/** Protected cars bounce off the line with this restitution (they can't fall out). */
export const WALL_RESTITUTION = 0.4;

// ---- lives, knockouts, respawn ----
export const MATCH_SECONDS = 90;
export const LIVES = 2;
export const COUNTDOWN_SECONDS = 3;
export const COUNTDOWN_TICKS = COUNTDOWN_SECONDS * TICK_HZ;
/** Fall animation: 8 frames at 12 fps in the art. */
export const FALL_TICKS = 40;
export const RESPAWN_DELAY_TICKS = 45;
export const SPAWN_PROTECT_TICKS = 90;
export const KO_CREDIT_TICKS = 180;
/** A knocked-out car slides outward at least this fast while falling. */
export const FALL_MIN_OUT_SPEED = 60;

// ---- respawn spot search ----
export const SPAWN_GRID_MM = 7;
/** Spawn points keep this far inside the line (car radius + kerb + a little). */
export const SPAWN_EDGE_MARGIN_MM = CAR_RADIUS_MM + KERB_MM + 6;
/** Distances to other cars beyond this all count as "safe". */
export const SPAWN_SAFE_CAP_MM = 60;
export const SPAWN_OWN_PHONE_BONUS_MM = 20;
/** Penalty per mm of distance from the centre of the car's own phone (tie-break toward home). */
export const SPAWN_HOME_WEIGHT = 0.1;

// ---- overtime ----
/** Line scale shrinks by this fraction of the start size per second, down to OVERTIME_MIN_SCALE. */
export const OVERTIME_SHRINK_PER_S = 0.04;
export const OVERTIME_MIN_SCALE = 0.4;
