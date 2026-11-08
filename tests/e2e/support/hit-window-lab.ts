/**
 * Offline measurement: how forgiving are v2.1 hits for a human? A ball falls straight down at horizontal offset dx from a
 * standing slime (1v1 court, 70 mm phones). For every fixed swipe (angle, speed) and swipe time t we run the real sim and
 * record whether the swing hits the ball, and what the ball does afterwards (crosses the net or not).
 *
 *   node node_modules/tsx/dist/cli.mjs tests/e2e/support/hit-window-lab.ts
 */
import { buildCourt, createMatch, step, PLAYER_RADIUS_MM, type SimState, type SimEvent } from '@mobop/sim';

const court = buildCourt([
  { playerId: 'p1', team: 0, widthMm: 70, heightMm: 151.5 },
  { playerId: 'p2', team: 1, widthMm: 70, heightMm: 151.5 },
]);

interface Trial {
  hit: boolean;
  /** ball crossed the net after the hit */
  over: boolean;
  /** slime x at the hit */
  tHit: number;
  outVx: number;
  outVy: number;
}

function trial(dx: number, ballY0: number, angleDeg: number, speed: number, swipeAtS: number): Trial {
  let s: SimState = createMatch(court, { seed: 1, pointsToWin: 99 });
  const me = s.players[0]!;
  s = {
    ...s,
    phase: 'rally',
    phaseTicks: 0,
    serveHoldTicks: 0,
    ball: { x: me.x + dx, y: ballY0, vx: 0, vy: 0 },
    // keep the other slime far away and parked
  };
  const swipeTick = Math.round(swipeAtS * 60);
  const a = (angleDeg * Math.PI) / 180;
  let hit = false;
  let over = false;
  let tHit = -1;
  let outVx = 0;
  let outVy = 0;
  for (let t = 0; t < 240; t++) {
    const intents =
      t === swipeTick ? [{ kind: 'flick' as const, playerId: 'p1', touchX: 0, touchY: 0, vx: Math.cos(a) * speed, vy: -Math.sin(a) * speed, renderTick: s.tick }] : [];
    const r = step(s, intents);
    s = r.state;
    for (const ev of r.events as SimEvent[]) {
      if (ev.type === 'hit' && !hit) {
        hit = true;
        tHit = t / 60;
        outVx = s.ball.vx;
        outVy = s.ball.vy;
      }
      if (ev.type === 'cross' && hit && ev.toTeam === 1) over = true;
    }
    if (s.phase !== 'rally') break;
  }
  return { hit, over, tHit, outVx, outVy };
}

/** Seconds until the falling ball first touches the standing slime when nobody swipes (Infinity if it never does). */
function firstContact(dx: number, ballY0: number): number {
  let s: SimState = createMatch(court, { seed: 1, pointsToWin: 99 });
  const me = s.players[0]!;
  s = { ...s, phase: 'rally', phaseTicks: 0, serveHoldTicks: 0, ball: { x: me.x + dx, y: ballY0, vx: 0, vy: 0 } };
  for (let t = 0; t < 240; t++) {
    s = step(s, []).state;
    if (Math.hypot(s.ball.x - s.players[0]!.x, s.ball.y - s.players[0]!.y) < PLAYER_RADIUS_MM + 9 + 2) return t / 60;
    if (s.phase !== 'rally') break;
  }
  return Infinity;
}

function windowMs(dx: number, angle: number, speed: number): { lo: number; hi: number; widthMs: number; overShare: number } {
  const tc0 = firstContact(dx, 40);
  let lo = Infinity;
  let hi = -Infinity;
  let overN = 0;
  let n = 0;
  for (let t = 0; t <= Math.min(1.2, tc0); t += 1 / 60) {
    const r = trial(dx, 40, angle, speed, t);
    if (r.hit) {
      lo = Math.min(lo, t);
      hi = Math.max(hi, t);
      n++;
      if (r.over) overN++;
    }
  }
  return { lo: Number((lo * 1000).toFixed(0)), hi: Number((hi * 1000).toFixed(0)), widthMs: n * (1000 / 60), overShare: n ? overN / n : 0 };
}

console.log(`court: floorY ${court.floorY.toFixed(1)}, netTopY ${court.netTopY.toFixed(1)}, netX ${court.netX}, slime x0 ${court.rects[0]!.x + 35}, R ${PLAYER_RADIUS_MM}`);
console.log('angle = degrees above horizontal toward the net; columns: dx of the ball (mm, + toward net) -> [hit-window width ms | share of those hits that clear the net]');
const dxs = [-24, -16, -8, 0, 8, 16, 24];
for (const speed of [500, 800, 1100]) {
  for (const angle of [90, 75, 60, 45]) {
    const row = dxs.map((dx) => {
      const w = windowMs(dx, angle, speed);
      return `${w.widthMs.toFixed(0).padStart(4)}|${(w.overShare * 100).toFixed(0).padStart(3)}%`;
    });
    console.log(`speed ${String(speed).padStart(4)} angle ${String(angle).padStart(2)}: ${row.join('  ')}`);
  }
}



