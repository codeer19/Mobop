import { describe, expect, it } from 'vitest';
import { AIR_BOOST_FACTOR, PLAYER_GRAVITY, PLAYER_RADIUS_MM, buildCourt, createMatch, jumpSpeed, impulseSpeed, step, swipePower } from '../src/index.js';
import type { Intent, SimState } from '../src/types.js';

const court = buildCourt([
  { playerId: 'a', team: 0, widthMm: 70, heightMm: 150 },
  { playerId: 'b', team: 1, widthMm: 70, heightMm: 150 },
]);
const up = (id: string, s: SimState): Intent => ({ kind: 'flick', playerId: id, touchX: 0, touchY: 0, vx: 0, vy: -160, renderTick: s.tick });

describe('slimes cannot fly (regression, real-phone e2e 2026-11-07; v2.1 allows one air boost per airtime)', () => {
  it('repeated up-swipes add at most one boost per airtime; the slime keeps landing', () => {
    let s = createMatch(court, { seed: 3 });
    let lands = 0;
    let minY = Infinity;
    for (let t = 0; t < 1800; t++) {
      const r = step(s, t % 14 === 0 ? [up('a', s)] : []);
      s = r.state;
      lands += r.events.filter((e) => e.type === 'land' && e.playerId === 'a').length;
      if (s.phase === 'rally') minY = Math.min(minY, s.players[0]!.y);
    }
    expect(lands).toBeGreaterThan(20);
    // drag-free bound: a ground jump plus one boost from its apex
    const v = jumpSpeed(impulseSpeed(swipePower(160)));
    const bound = (v * v + (AIR_BOOST_FACTOR * v) ** 2) / (2 * PLAYER_GRAVITY);
    expect(court.floorY - PLAYER_RADIUS_MM - minY).toBeLessThanOrEqual(bound + 0.5);
    expect(court.floorY - PLAYER_RADIUS_MM - minY).toBeGreaterThan(10);
  });
});
