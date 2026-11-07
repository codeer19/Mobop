import { BALL_RADIUS_MM, type Intent, type SimState } from '@mobop/sim';

/** The bot hits once the falling ball is lower than this (world mm from the top). */
export const BOT_HIT_BELOW_Y = 60;
/** Swipe the bot "makes" (before the sim's FLICK_GAIN and clamps): back over the net, high. */
export const BOT_SWIPE = { vx: 650, vy: -900 } as const;

/**
 * Practice bot: when the ball is over the bot's own phone (not the gap), falling and below
 * BOT_HIT_BELOW_Y, flick it back toward the net. Returns null otherwise. The sim still validates it.
 */
export function botIntent(state: SimState, botId: string): Intent | null {
  if (state.phase !== 'rally' || state.paused) return null;
  const rect = state.court.rects.find((r) => r.playerId === botId);
  if (!rect) return null;
  const { ball } = state;
  if (ball.x < rect.x || ball.x > rect.x + rect.w) return null;
  if (ball.vy <= 0 || ball.y < BOT_HIT_BELOW_Y) return null;
  const until = state.cooldownUntil[botId];
  if (until !== undefined && state.tick < until) return null;
  const towardNet = rect.x + rect.w / 2 < state.court.netX ? 1 : -1;
  // Hit a little further when far from the net so the ball still clears it.
  const distance = Math.abs(state.court.netX - ball.x);
  const reach = Math.min(1.4, 0.8 + distance / Math.max(1, rect.w));
  return {
    kind: 'flick',
    playerId: botId,
    // Touch just under the ball centre (well inside the hit radius).
    touchX: ball.x,
    touchY: ball.y + BALL_RADIUS_MM * 0.5,
    vx: towardNet * BOT_SWIPE.vx * reach,
    vy: BOT_SWIPE.vy,
    renderTick: state.tick,
  };
}
