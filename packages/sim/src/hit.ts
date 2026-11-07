import {
  BALL_RADIUS_MM,
  FLICK_GAIN,
  HIT_COOLDOWN_TICKS,
  MAX_SPEED,
  MAX_UP_SPEED,
  MIN_UP_SPEED,
  TAP_TOWARD_NET_SPEED,
  TAP_UP_SPEED,
} from './constants.js';
import type { Ball, Court, CourtRect, Intent, SimState } from './types.js';

/**
 * Ball position the client saw at `renderTick`, clamped into the available history window.
 * history[k] is the ball at tick (state.tick - history.length + k); state.ball is the ball at state.tick.
 */
export function ballAt(state: SimState, renderTick: number): Ball {
  const hist = state.history;
  const t = Math.min(state.tick, Math.max(state.tick - hist.length, Math.floor(renderTick)));
  if (t === state.tick) return state.ball;
  return hist[hist.length - (state.tick - t)] ?? state.ball;
}

/**
 * True when a ball centred at (x, y) can be hit from `rect`: x over the phone (not a gap) and the
 * centre at most one ball radius above the top edge of the screen (y >= -BALL_RADIUS_MM).
 */
export function ballOverRect(rect: Pick<CourtRect, 'x' | 'y' | 'w'>, x: number, y: number): boolean {
  return x >= rect.x && x <= rect.x + rect.w && y >= rect.y - BALL_RADIUS_MM;
}

/**
 * Checks every hit rule except phase, serve and touch counting (the caller handles those):
 * finite input, hitter owns a phone, cooldown passed, and the ball centre at the lag-compensated
 * render tick is over the hitter's own phone. Where the finger touched does not matter: the whole
 * screen is the player's zone (gameplay-rules.md, Control).
 */
export function isValidHit(state: SimState, intent: Intent, cooldownUntil: Record<string, number>): boolean {
  if (!Number.isFinite(intent.touchX) || !Number.isFinite(intent.touchY) || !Number.isFinite(intent.renderTick)) {
    return false;
  }
  if (intent.kind === 'flick' && !(Number.isFinite(intent.vx) && Number.isFinite(intent.vy))) return false;
  const rect = state.court.rects.find((r) => r.playerId === intent.playerId);
  if (!rect) return false;
  const until = cooldownUntil[intent.playerId];
  if (until !== undefined && state.tick < until) return false;
  const ref = ballAt(state, intent.renderTick);
  return ballOverRect(rect, ref.x, ref.y);
}

export function cooldownEnd(tick: number): number {
  return tick + HIT_COOLDOWN_TICKS;
}

/**
 * New ball velocity for a valid hit. Speed <= MAX_SPEED and MIN_UP_SPEED <= upward speed <= MAX_UP_SPEED.
 * Tap: a bump up and toward the net. Swipe: the swipe direction, speed x FLICK_GAIN, clamped.
 */
export function hitVelocity(intent: Intent, ball: Ball, court: Court): { vx: number; vy: number } {
  if (intent.kind === 'tap') return clampHit(Math.sign(court.netX - ball.x) * TAP_TOWARD_NET_SPEED, -TAP_UP_SPEED);
  return clampHit(intent.vx * FLICK_GAIN, intent.vy * FLICK_GAIN);
}

export function clampHit(vx: number, vy: number): { vx: number; vy: number } {
  let x = vx;
  let y = vy;
  const mag = Math.sqrt(x * x + y * y);
  if (mag > MAX_SPEED) {
    x = (x / mag) * MAX_SPEED;
    y = (y / mag) * MAX_SPEED;
  }
  if (y > -MIN_UP_SPEED) y = -MIN_UP_SPEED;
  if (y < -MAX_UP_SPEED) y = -MAX_UP_SPEED;
  const maxVx = Math.sqrt(MAX_SPEED * MAX_SPEED - y * y);
  if (Math.abs(x) > maxVx) x = Math.sign(x) * maxVx;
  return { vx: x, vy: y };
}
