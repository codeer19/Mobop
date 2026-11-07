import { SERVE_HOLD_TICKS, TICK_HZ, type Intent, type SimState } from '@mobop/sim';

/** The bot hits once the falling ball is lower than this (world mm from the top). */
export const BOT_HIT_BELOW_Y = 60;
/** Swipe the bot "makes" (before the sim's FLICK_GAIN and clamps): back over the net, high. */
export const BOT_SWIPE = { vx: 650, vy: -900 } as const;
/** Closer to the net than this (mm), the bot taps: a tap is tuned to clear the net from any height. */
export const BOT_TAP_NEAR_NET_MM = 45;
/** The bot serves after waiting this long (ticks), so the player sees "WAITING FOR SERVE". */
export const BOT_SERVE_DELAY_TICKS = Math.round(1.2 * TICK_HZ);

/**
 * Practice bot. Serves (a tap) when its team serves, BOT_SERVE_DELAY_TICKS into the serve hold.
 * In the rally: when the ball is over the bot's own phone (not the gap), falling and below
 * BOT_HIT_BELOW_Y, sends it back over the net. Returns null otherwise. The sim still validates it.
 */
export function botIntent(state: SimState, botId: string): Intent | null {
  if (state.phase !== 'rally' || state.paused) return null;
  const rect = state.court.rects.find((r) => r.playerId === botId);
  if (!rect) return null;
  const { ball } = state;
  if (ball.x < rect.x || ball.x > rect.x + rect.w) return null;
  const until = state.cooldownUntil[botId];
  if (until !== undefined && state.tick < until) return null;
  const tap: Intent = { kind: 'tap', playerId: botId, touchX: rect.x + rect.w / 2, touchY: state.court.floorY, renderTick: state.tick };
  if (state.serveHoldTicks > 0) {
    if (state.serving !== rect.team) return null;
    return SERVE_HOLD_TICKS - state.serveHoldTicks >= BOT_SERVE_DELAY_TICKS ? tap : null;
  }
  if (ball.vy <= 0 || ball.y < BOT_HIT_BELOW_Y) return null;
  const distance = Math.abs(state.court.netX - ball.x);
  if (distance < BOT_TAP_NEAR_NET_MM) return tap;
  const towardNet = rect.x + rect.w / 2 < state.court.netX ? 1 : -1;
  // Hit a little further when far from the net so the ball still clears it.
  const reach = Math.min(1.4, 0.8 + distance / Math.max(1, rect.w));
  return {
    kind: 'flick',
    playerId: botId,
    // Where the finger lands does not matter to the sim; use the middle of the bot's phone.
    touchX: rect.x + rect.w / 2,
    touchY: state.court.floorY,
    vx: towardNet * BOT_SWIPE.vx * reach,
    vy: BOT_SWIPE.vy,
    renderTick: state.tick,
  };
}
