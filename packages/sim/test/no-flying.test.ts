import { describe, expect, it } from 'vitest';
import { buildCourt, createMatch, step } from '../src/index.js';
import type { Intent, SimState } from '../src/types.js';

const court = buildCourt([
  { playerId: 'a', team: 0, widthMm: 70, heightMm: 150 },
  { playerId: 'b', team: 1, widthMm: 70, heightMm: 150 },
]);
const up = (id: string, s: SimState): Intent => ({ kind: 'flick', playerId: id, touchX: 0, touchY: 0, vx: 0, vy: -300, renderTick: s.tick });

describe('slimes cannot fly (regression, real-phone e2e 2026-11-07)', () => {
  it('repeated up-swipes in the air add no lift; the slime keeps landing', () => {
    let s = createMatch(court, { seed: 3 });
    let lands = 0;
    let minY = Infinity;
    for (let t = 0; t < 1800; t++) {
      const r = step(s, t % 14 === 0 ? [up('a', s)] : []);
      s = r.state;
      lands += r.events.filter((e) => e.type === 'land' && e.playerId === 'a').length;
      if (s.phase === 'rally') minY = Math.min(minY, s.players[0]!.y);
    }
    expect(lands).toBeGreaterThan(30);
    // a ground jump at this power rises ~13 mm; flying used to reach the top edge (y = 12)
    expect(court.floorY - 12 - minY).toBeLessThan(25);
  });
});
