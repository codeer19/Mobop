import { insetLine, insideLine, type BashState, type Car } from '@mobop/bash-sim';

/** Keep this far inside the line, or the bot steers back toward the middle (brakes near the rim). */
export const BOT_RIM_MARGIN_MM = 12;

/** Tiny deterministic RNG (practice bots only; the sim keeps its own seeded RNG). */
export class BotRng {
  constructor(private s: number) {
    this.s = s >>> 0 || 1;
  }
  next(): number {
    this.s = (Math.imul(this.s, 1664525) + 1013904223) >>> 0;
    return this.s / 4294967296;
  }
}

/** Next decision tick for a bot: every 36..75 ticks (0.6..1.25 s), so a solo match lasts a while. */
export function botDelay(rng: BotRng): number {
  return 36 + Math.floor(rng.next() * 40);
}

/**
 * One practice-bot swipe (world mm/s), or null: toward the nearest other car on the floor with some aim noise;
 * near the rim it swipes back toward the middle of the arena instead.
 */
export function botSwipe(state: BashState, me: Car, rng: BotRng): { vx: number; vy: number } | null {
  if (me.state !== 'drive' || (state.phase !== 'battle' && state.phase !== 'overtime')) return null;
  const line = state.line;
  // gentle: one phone is a narrow arena (about 52 x 117 mm), where a full-power bump knocks a car straight out
  const speed = 90 + rng.next() * 110;
  if (!insideLine(insetLine(line, BOT_RIM_MARGIN_MM), me.x, me.y)) {
    const cx = (line.x0 + line.x1) / 2 - me.x;
    const cy = (line.y0 + line.y1) / 2 - me.y;
    const d = Math.hypot(cx, cy) || 1;
    return { vx: (cx / d) * speed, vy: (cy / d) * speed };
  }
  let best: Car | null = null;
  let bestD = Infinity;
  for (const c of state.cars) {
    if (c.playerId === me.playerId || c.state !== 'drive') continue;
    const d = Math.hypot(c.x - me.x, c.y - me.y);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  if (!best) return null;
  const a = Math.atan2(best.y - me.y, best.x - me.x) + (rng.next() - 0.5) * 0.7;
  return { vx: Math.cos(a) * speed, vy: Math.sin(a) * speed };
}
