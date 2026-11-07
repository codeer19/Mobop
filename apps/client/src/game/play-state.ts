import { BALL_RADIUS_MM, type Ball, type Team } from '@mobop/sim';
import type { RenderFrame } from '../net/contract.js';

/** The fields of a frame the helpers below read. */
export type PlayFrame = Pick<RenderFrame, 'phase' | 'paused' | 'touches' | 'ball' | 'serving'>;

/** The parts of this phone's court rect the helpers read. */
export interface PhoneRect {
  x: number;
  y: number;
  w: number;
  team: Team;
}

/**
 * True while Bloop waits at the serve point for the serve. The snapshot does not carry the sim's
 * serveHoldTicks, so it is inferred: rally phase, no touch yet, and Bloop at rest. (A ball in play is
 * never exactly at rest: after a serve hit touches.count is 1, after the auto toss vy is not 0.)
 */
export function isWaitingForServe(f: PlayFrame): boolean {
  return f.phase === 'rally' && f.touches.count === 0 && f.ball.vx === 0 && f.ball.vy === 0;
}

/**
 * Mirrors the sim's hit zone: the ball centre is over this phone (not a gap) and at most one ball
 * radius above the top edge of the screen.
 */
export function ballOverPhone(ball: Pick<Ball, 'x' | 'y'>, rect: Omit<PhoneRect, 'team'>): boolean {
  return ball.x >= rect.x && ball.x <= rect.x + rect.w && ball.y >= rect.y - BALL_RADIUS_MM;
}

/**
 * Whether a touch on this phone would hit Bloop right now (as far as the client can tell; the
 * server still decides, e.g. on cooldowns). Drives cosmetic prediction and haptics only.
 */
export function canHitNow(f: PlayFrame | null, rect: PhoneRect | null): boolean {
  if (!f || !rect || f.paused || f.phase !== 'rally') return false;
  if (!ballOverPhone(f.ball, rect)) return false;
  return !isWaitingForServe(f) || rect.team === f.serving;
}

/**
 * The on-court prompt for this phone:
 * - 'serve': waiting for the serve, this team serves and Bloop is over this phone ("YOUR SERVE — TAP!")
 * - 'serveTeam': this team serves but Bloop waits over a teammate's phone ("YOUR SERVE")
 * - 'waitServe': the other team serves ("WAITING FOR SERVE")
 * - 'tap': Bloop is over this phone during the rally ("TAP!")
 */
export type PlayPrompt = 'serve' | 'serveTeam' | 'waitServe' | 'tap' | null;

export function playPrompt(f: PlayFrame | null, rect: PhoneRect | null): PlayPrompt {
  if (!f || !rect || f.paused || f.phase !== 'rally') return null;
  const over = ballOverPhone(f.ball, rect);
  if (isWaitingForServe(f)) {
    if (rect.team !== f.serving) return 'waitServe';
    return over ? 'serve' : 'serveTeam';
  }
  return over ? 'tap' : null;
}
