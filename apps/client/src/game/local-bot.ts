import { BALL_RADIUS_MM, PLAYER_RADIUS_MM, TICK_HZ, type Intent, type SimState } from '@mobop/sim';

/*
 * Practice bot (v2): a slime on the invisible second phone. Simple and beatable:
 * - it only thinks every BOT_THINK_TICKS (a reaction delay),
 * - when the ball is over its phone it dashes along the floor to stand under the ball, a little on the
 *   far side so the hit goes toward the net,
 * - when the ball comes down near its head it swipes up and toward the net (one swing hits once),
 * - otherwise it walks back to the middle of its phone.
 * The sim validates every intent like a real player's.
 */

/** The bot decides at most this often (ticks). */
export const BOT_THINK_TICKS = 6;
/** Swipe up-and-toward-the-net once the ball centre is this close to the slime centre (mm). */
export const BOT_HIT_RANGE_MM = PLAYER_RADIUS_MM + BALL_RADIUS_MM + 14;
/** The hit swipe (mm/s, before swipePower): x toward the net, y up. */
export const BOT_HIT_SWIPE = { x: 560, y: -1000 } as const;
/** Stand this far behind the ball (away from the net) so the hit sends it netward (mm). */
export const BOT_BEHIND_MM = 4;
/** No dash when already this close to the target x (mm). */
export const BOT_DEADZONE_MM = 6;
/** Horizontal dash swipe speed per mm of distance, and its cap (mm/s). */
const MOVE_GAIN = 14;
const MOVE_MAX = 900;
const MOVE_MIN = 200;

export function botIntent(state: SimState, botId: string): Intent | null {
  if (state.phase !== 'rally' || state.paused) return null;
  if (state.tick % BOT_THINK_TICKS !== 0) return null;
  const rect = state.court.rects.find((r) => r.playerId === botId);
  const me = state.players.find((p) => p.id === botId);
  if (!rect || !me) return null;
  const until = state.cooldownUntil[botId];
  if (until !== undefined && state.tick < until) return null;

  const { ball, court } = state;
  const towardNet = rect.x + rect.w / 2 < court.netX ? 1 : -1;
  const over = ball.x >= rect.x && ball.x <= rect.x + rect.w;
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

  const target = over ? ball.x - towardNet * BOT_BEHIND_MM : rect.x + rect.w / 2;
  const d = target - me.x;
  if (Math.abs(d) <= BOT_DEADZONE_MM) return null;
  // Don't dash into a ball that is already low and close (the dash swing would hit it sideways).
  if (over && Math.abs(dx) < PLAYER_RADIUS_MM + BALL_RADIUS_MM && dy > -PLAYER_RADIUS_MM * 3) return null;
  const speed = Math.min(MOVE_MAX, Math.max(MOVE_MIN, Math.abs(d) * MOVE_GAIN));
  return swipe(Math.sign(d) * speed, 0);
}

/** Bot reaction delay in seconds (documentation / tests). */
export const BOT_REACTION_S = BOT_THINK_TICKS / TICK_HZ;
