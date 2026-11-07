import type { Team } from '@mobop/sim';
import type { RenderFrame } from '../net/contract.js';

export interface PointMark {
  scorer: Team;
  /** Sim tick of the point event. */
  tick: number;
  score: [number, number];
}

/**
 * HUD score and POINT banner. The polled frame refreshes every 100 ms; a released point event
 * updates both at once (QA-11) and wins until the polled frame has reached the event's tick.
 */
export function hudFromEvents(frame: RenderFrame | null, point: PointMark | null): { score: [number, number]; showPoint: boolean } {
  const behind = point !== null && (frame === null || frame.tick < point.tick);
  const score: [number, number] = behind ? point.score : frame ? [frame.score[0], frame.score[1]] : [0, 0];
  const showPoint = point !== null && (behind || frame?.phase === 'point');
  return { score, showPoint };
}

/** Text of the HUD goal pill (no clock in v2). */
export function goalText(pointsToWin: number): string {
  return `FIRST TO ${Math.max(1, Math.floor(pointsToWin))}`;
}
