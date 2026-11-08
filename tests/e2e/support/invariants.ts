import type { Court, SimEventLike } from './phone.js';

export interface ScoringReport {
  floors: number;
  points: number;
  /** Point events with no floor event in the same server message (same tick). */
  pointsWithoutFloor: number;
  /** Floor events with no point event in the same tick (a landing that scored nothing or was dropped). */
  floorsWithoutPoint: number;
  /** Point events whose scorer is the team whose floor was hit (should be the other team). */
  wrongScorer: number;
  /** Floor events whose team does not match the side of the net the ball landed on (needs the court). */
  wrongSide: number;
  /** Point events whose score is not exactly the previous score plus one for the scorer. */
  badScoreSteps: number;
  /** Two point events on the same tick (more than one point for one landing). */
  doublePoints: number;
  finalScore: [number, number];
  /** Score after each point, in order. */
  scoreSeries: string[];
}

/** Checks gameplay-rules.md scoring on a list of sim events: exactly one point per ball-floor landing, to the other side. */
export function checkScoring(events: readonly { tick: number; ev: SimEventLike }[], court?: Court): ScoringReport {
  const floors = events.filter((e) => e.ev.type === 'floor');
  const points = events.filter((e) => e.ev.type === 'point');
  let wrongScorer = 0;
  let wrongSide = 0;
  let badScoreSteps = 0;
  let doublePoints = 0;
  let pointsWithoutFloor = 0;
  let prev: [number, number] = [0, 0];
  const seenTicks = new Set<number>();
  const series: string[] = [];
  for (const p of points) {
    const f = floors.find((x) => x.tick === p.tick);
    if (!f) pointsWithoutFloor++;
    else if (f.ev.team === p.ev.scorer) wrongScorer++;
    if (seenTicks.has(p.tick)) doublePoints++;
    seenTicks.add(p.tick);
    const score = p.ev.score as [number, number];
    const scorer = p.ev.scorer as 0 | 1;
    const expected: [number, number] = [prev[0] + (scorer === 0 ? 1 : 0), prev[1] + (scorer === 1 ? 1 : 0)];
    if (score[0] !== expected[0] || score[1] !== expected[1]) badScoreSteps++;
    prev = score;
    series.push(`${score[0]}-${score[1]}`);
  }
  const pointTicks = new Set(points.map((p) => p.tick));
  const floorsWithoutPoint = floors.filter((f) => !pointTicks.has(f.tick)).length;
  if (court) for (const f of floors) if (((f.ev.x as number) < court.netX ? 0 : 1) !== f.ev.team) wrongSide++;
  return { floors: floors.length, points: points.length, pointsWithoutFloor, floorsWithoutPoint, wrongScorer, wrongSide, badScoreSteps, doublePoints, finalScore: prev, scoreSeries: series };
}
