import {
  BALL_RADIUS_MM,
  FLICK_GAIN,
  HIT_COOLDOWN_TICKS,
  HIT_RADIUS_FACTOR,
  MAX_SPEED,
  MAX_UP_SPEED,
  MIN_UP_SPEED,
  TAP_KEEP_VX,
  TAP_UP_SPEED,
} from './constants.js';
import type { Ball, Intent, SimState } from './types.js';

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
 * Checks every hit rule except phase and touch counting (the caller handles those):
 * finite input, hitter owns a phone, cooldown passed, ball centre (at render time) over the hitter's
 * own rect, touch start within HIT_RADIUS_FACTOR * R of the ball at render time.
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
  if (ref.x < rect.x || ref.x > rect.x + rect.w) return false;
  const dx = intent.touchX - ref.x;
  const dy = intent.touchY - ref.y;
  const reach = HIT_RADIUS_FACTOR * BALL_RADIUS_MM;
  return dx * dx + dy * dy <= reach * reach;
}

export function cooldownEnd(tick: number): number {
  return tick + HIT_COOLDOWN_TICKS;
}

/** New ball velocity for a valid hit. Speed <= MAX_SPEED and MIN_UP_SPEED <= upward speed <= MAX_UP_SPEED. */
export function hitVelocity(intent: Intent, ball: Ball): { vx: number; vy: number } {
  if (intent.kind === 'tap') return clampHit(ball.vx * TAP_KEEP_VX, -TAP_UP_SPEED);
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
