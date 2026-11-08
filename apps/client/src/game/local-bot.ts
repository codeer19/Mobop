import {
  BALL_RADIUS_MM,
  GROUND_FRICTION,
  IMPULSE_MAX,
  IMPULSE_MIN,
  PLAYER_RADIUS_MM,
  SWIPE_MAX_SPEED,
  SWIPE_MIN_SPEED,
  TICK_HZ,
  slimeXRange,
  type Intent,
  type SimState,
} from '@mobop/sim';

/*
 * Practice bot (v2.1, impulse controls): a slime on the invisible second phone. Simple and beatable:
 * - it only thinks every BOT_THINK_TICKS (a reaction delay),
 * - when the ball is on its side it pushes itself along the floor to stand under the ball, a little on
 *   the far side so the hit goes toward the net. A push is an impulse that adds to its momentum, so it
 *   asks for just the velocity change that makes it glide (ground friction) to the target, and brakes
 *   with an opposite swipe when it would overshoot,
 * - when the ball comes down near its head it swipes up and toward the net (jump + swing; one swing hits once),
 * - otherwise it glides back to the middle of its phone.
 * The sim validates every intent like a real player's.
 */

/** The bot decides at most this often (ticks). */
export const BOT_THINK_TICKS = 6;
/** Swipe up-and-toward-the-net once the ball centre is this close to the slime centre (mm). */
export const BOT_HIT_RANGE_MM = PLAYER_RADIUS_MM + BALL_RADIUS_MM + 16;
/** The hit swipe (mm/s, before swipePower; ~381 mm/s = power ~0.7, a brisk human swipe): x toward the net, y up. */
export const BOT_HIT_SWIPE = { x: 150, y: -350 } as const;
/** Stand this far behind the ball (away from the net) so the hit sends it netward (mm). */
export const BOT_BEHIND_MM = 3;
/** No push when already this close to the target x (mm)... */
export const BOT_DEADZONE_MM = 5;
/** ...or when the velocity change it needs is this small (mm/s; the weakest impulse is IMPULSE_MIN). */
const MIN_DELTA_V = 0.75 * IMPULSE_MIN;

/** Swipe speed (mm/s) whose impulse is `dv` (mm/s): inverse of impulseSpeed(swipePower(speed)). */
export function swipeSpeedForImpulse(dv: number): number {
  const k = Math.min(1, Math.max(0, (dv - IMPULSE_MIN) / (IMPULSE_MAX - IMPULSE_MIN)));
  return SWIPE_MIN_SPEED + k * (SWIPE_MAX_SPEED - SWIPE_MIN_SPEED);
}

export function botIntent(state: SimState, botId: string): Intent | null {
  if (state.phase !== 'rally' || state.paused) return null;
  if (state.tick % BOT_THINK_TICKS !== 0) return null;
  const rect = state.court.rects.find((r) => r.playerId === botId);
  const me = state.players.find((p) => p.id === botId);
  if (!rect || !me) return null;
  const until = state.cooldownUntil[botId];
  if (until !== undefined && state.tick < until) return null;

  const { ball, court } = state;
  const towardNet = me.team === 0 ? 1 : -1;
  const range = slimeXRange(court, me.team);
  const over = me.team === 0 ? ball.x < court.netX : ball.x > court.netX;
  const swipe = (vx: number, vy: number): Intent => ({
    kind: 'flick',
    playerId: botId,
    // Where the finger lands does not matter to the sim; use the slime.
    touchX: me.x,
    touchY: me.y,
    vx,
    vy,
    renderTick: state.tick,
  });

  const dx = ball.x - me.x;
  const dy = ball.y - me.y;
  const near = Math.hypot(dx, dy) < BOT_HIT_RANGE_MM;
  // ball above the slime (or level with it) and not flying away upward fast
  if (over && near && dy < PLAYER_RADIUS_MM * 0.5 && ball.vy > -120 && me.onGround) {
    return swipe(towardNet * BOT_HIT_SWIPE.x, BOT_HIT_SWIPE.y);
  }
  if (!me.onGround) return null;

  const home = Math.min(range.hi, Math.max(range.lo, rect.x + rect.w / 2));
  const target = Math.min(range.hi, Math.max(range.lo, over ? ball.x - towardNet * BOT_BEHIND_MM : home));
  const d = target - me.x;
  // Don't push into a ball that is already low and close (the swing would hit it sideways).
  if (over && Math.abs(dx) < PLAYER_RADIUS_MM + BALL_RADIUS_MM && dy > -PLAYER_RADIUS_MM * 3) return null;
  // velocity that glides exactly to the target under ground friction: v = sqrt(2 a d)
  const want = Math.abs(d) <= BOT_DEADZONE_MM ? 0 : Math.sign(d) * Math.sqrt(2 * GROUND_FRICTION * Math.abs(d));
  const dv = want - me.vx;
  if (Math.abs(dv) < MIN_DELTA_V || (want === 0 && Math.abs(me.vx) < MIN_DELTA_V)) return null;
  return swipe(Math.sign(dv) * swipeSpeedForImpulse(Math.abs(dv)), 0);
}

/** Bot reaction delay in seconds (documentation / tests). */
export const BOT_REACTION_S = BOT_THINK_TICKS / TICK_HZ;
