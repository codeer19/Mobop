import { describe, expect, it } from 'vitest';
import { BALL_RADIUS_MM, GRAVITY, PLAYER_RADIUS_MM, TICK_HZ, buildCourt, createMatch, step } from '../src/index.js';
import type { SimState } from '../src/types.js';

const court = buildCourt([
  { playerId: 'a', team: 0, widthMm: 70, heightMm: 150 },
  { playerId: 'b', team: 1, widthMm: 70, heightMm: 150 },
]);

/** Rally state with the ball resting just in front of slime a, in direction (dx, dy). */
function setup(dx: number, dy: number): SimState {
  const m = createMatch(court, { seed: 1 });
  const p = m.players[0]!;
  const d = PLAYER_RADIUS_MM + BALL_RADIUS_MM + 0.5;
  return { ...m, phase: 'rally', phaseTicks: 0, serveHoldTicks: 0, ball: { x: p.x + dx * d, y: p.y + dy * d, vx: 0, vy: 0 } };
}

describe('a hit leaves in the swipe direction (regression: the hitter used to bump a slow ball off course)', () => {
  for (const [speed, dx] of [[200, 0.34], [500, -0.34], [1500, 0.34], [200, -0.45]] as const) {
    it(`swipe speed ${speed} mm/s, x ${dx}`, () => {
      const dir = { x: dx, y: -Math.sqrt(1 - dx * dx) };
      let s = setup(dir.x, dir.y);
      s = step(s, [{ kind: 'flick', playerId: 'a', touchX: 0, touchY: 0, vx: dir.x * speed, vy: dir.y * speed, renderTick: s.tick }]).state;
      const hitTick = s.tick;
      for (let i = 0; i < 4; i++) s = step(s, []).state;
      const vy0 = s.ball.vy - (GRAVITY * (s.tick - hitTick)) / TICK_HZ;
      const ang = (Math.atan2(vy0, s.ball.vx) * 180) / Math.PI;
      const want = (Math.atan2(dir.y, dir.x) * 180) / Math.PI;
      expect(Math.abs(ang - want)).toBeLessThan(5);
    });
  }
});
