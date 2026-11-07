import { describe, expect, it } from 'vitest';
import { COUNTDOWN_TICKS, DT } from '../src/constants.js';
import { createMatch, servePoint, step } from '../src/match.js';
import type { SimState } from '../src/types.js';
import { court4, flick, rallyState } from './helpers.js';

// The sim tsconfig has no DOM/node types on purpose; tests only need console.log.
declare const console: { log(...args: unknown[]): void };

/**
 * Measurements against the feel targets in gameplay-rules.md (not pass/fail gates; the numbers are
 * reported to the orchestrator). 4-phone court of 70 x 150 mm phones, 8 mm gap.
 */
const c = court4();

function flight(s0: SimState): { seconds: number; minY: number; maxStepMm: number } {
  let s = s0;
  let minY = s.ball.y;
  let maxStep = 0;
  let ticks = 0;
  while (s.phase === 'rally' && ticks < 2000) {
    const next = step(s, []).state;
    maxStep = Math.max(maxStep, Math.hypot(next.ball.x - s.ball.x, next.ball.y - s.ball.y));
    minY = Math.min(minY, next.ball.y);
    s = next;
    ticks++;
  }
  return { seconds: ticks * DT, minY, maxStepMm: maxStep };
}

function hitFrom(x: number, y: number, vx: number, vy: number): SimState {
  const s = rallyState(c, { x, y });
  const pid = c.rects.find((r) => x >= r.x && x <= r.x + r.w)!.playerId;
  return step(s, [flick(pid, s.ball, vx, vy, s.tick)]).state;
}

describe('tuning measurements', () => {
  it('reports hit arc durations, apex heights and per-frame travel', () => {
    const typical = flight(hitFrom(113, 100, 500, -1500)); // inner coral phone, over the net
    const max45 = flight(hitFrom(113, 100, 1485, -1485)); // full power at 45 degrees
    const lob = flight(hitFrom(113, 100, 300, -1000));
    const serve = (() => {
      let s: SimState = { ...createMatch(c, { seed: 1 }), serving: 0, ball: servePoint(c, 0) };
      for (let i = 0; i < COUNTDOWN_TICKS; i++) s = step(s, []).state;
      return flight(s);
    })();
    const report = {
      typicalHit_500_m1500: typical,
      maxPower45deg: max45,
      softLob_300_m1000: lob,
      untouchedServeDrop: serve,
      phoneWidthMm: 70,
      fortyPercentOfPhoneMm: 28,
    };
    console.log('TUNING', JSON.stringify(report, null, 2));
    expect(typical.seconds).toBeGreaterThan(0);
  });
});
