import type { Team } from '@mobop/sim';
import type { RenderFrame } from '../net/contract.js';

export interface PointMark {
  scorer: Team;
  /** Sim tick of the point event. */
  tick: number;
  score: [number, number];
}

/**
 * How far (in sim ticks) a released point event may lead the polled frame and still count.
 * Events are released at render time, so the real lead is about 6 ticks (one 100 ms HUD poll).
 */
export const POINT_MAX_LEAD_TICKS = 30;

/**
 * True when the point mark is far ahead of the frame, which only happens when it belongs to a
 * previous match (ticks restart at 0 on rematch, BUG-1).
 */
export function isStalePoint(frame: RenderFrame | null, point: PointMark | null): boolean {
  return frame !== null && point !== null && point.tick - frame.tick > POINT_MAX_LEAD_TICKS;
}

/**
 * True when the frame shows a new match starting (countdown at 0-0), so no point mark of the
 * running match can exist yet.
 */
export function isFreshMatch(frame: RenderFrame | null): boolean {
  return frame !== null && frame.phase === 'countdown' && frame.score[0] === 0 && frame.score[1] === 0;
}

/**
 * HUD score and POINT banner. The polled frame refreshes every 100 ms; a released point event
 * updates both at once (QA-11) and wins while it is slightly ahead of the polled frame
 * (at most POINT_MAX_LEAD_TICKS). A mark further ahead is stale and ignored (BUG-1).
 */
export function hudFromEvents(frame: RenderFrame | null, rawPoint: PointMark | null): { score: [number, number]; showPoint: boolean } {
  const point = isStalePoint(frame, rawPoint) ? null : rawPoint;
  const behind = point !== null && (frame === null || frame.tick < point.tick);
  const score: [number, number] = behind ? point.score : frame ? [frame.score[0], frame.score[1]] : [0, 0];
  const showPoint = point !== null && (behind || frame?.phase === 'point');
  return { score, showPoint };
}

/** Text of the HUD goal pill (no clock in v2). */
export function goalText(pointsToWin: number): string {
  return `FIRST TO ${Math.max(1, Math.floor(pointsToWin))}`;
}
