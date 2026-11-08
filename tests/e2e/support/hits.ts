import { GRAVITY, TICK_HZ, hitSpeed } from '@mobop/sim';
import type { Court, Phone } from './phone.js';

export interface HitSample {
  tick: number;
  playerId: string;
  team: 0 | 1;
  /** Swipe power 0..1 reported by the sim in the hit event. */
  power: number;
  /** Ball speed (mm/s) and direction (degrees, 0 = +x, positive = down, i.e. screen angle) in the first snapshot at or after the hit. */
  speed: number;
  angleDeg: number;
  vx: number;
  vy: number;
  /** hitSpeed(power) from the sim: what an uncapped hit should give. */
  expectedSpeed: number;
  /** Another contact (wall, net, bump, floor, second hit) happened within the tick window: velocity not a clean hit result. */
  contaminated: boolean;
}

interface SnapLike {
  tick: number;
  ball: { x: number; y: number; vx: number; vy: number };
}

/**
 * One sample per `hit` event this phone saw, with the ball velocity of the first snapshot at or after the hit tick.
 * Needs `phone.recordSnaps = true` while the match ran.
 */
export function hitSamples(phone: Phone, _court: Court): HitSample[] {
  const events = phone.simEvents();
  const snaps = phone.snaps.map((s) => s.payload as SnapLike).sort((a, b) => a.tick - b.tick);
  const out: HitSample[] = [];
  for (const h of events.filter((e) => e.ev.type === 'hit')) {
    const snap = snaps.find((s) => s.tick >= h.tick);
    if (!snap || snap.tick - h.tick > 3) continue;
    const others = events.filter((e) => e !== h && e.tick >= h.tick - 1 && e.tick <= snap.tick && ['wall', 'net', 'bump', 'floor', 'hit'].includes(e.ev.type));
    const power = h.ev.power as number;
    // The snapshot can be up to 3 ticks after the hit; remove the gravity added since, so the angle is the launch angle.
    const vyAtHit = snap.ball.vy - (GRAVITY * (snap.tick - h.tick)) / TICK_HZ;
    out.push({
      tick: h.tick,
      playerId: h.ev.playerId as string,
      team: h.ev.team as 0 | 1,
      power,
      speed: Math.hypot(snap.ball.vx, vyAtHit),
      angleDeg: (Math.atan2(vyAtHit, snap.ball.vx) * 180) / Math.PI,
      vx: snap.ball.vx,
      vy: vyAtHit,
      expectedSpeed: hitSpeed(power),
      contaminated: others.length > 0,
    });
  }
  return out;
}

/** Smallest absolute difference between two screen angles in degrees. */
export function angleDiffDeg(a: number, b: number): number {
  let d = (a - b) % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return Math.abs(d);
}

/** Screen angle (degrees) of a world vector. */
export const angleOf = (vx: number, vy: number): number => (Math.atan2(vy, vx) * 180) / Math.PI;

/**
 * Seconds until the ball (as this page renders it) comes down to hit height over a slime, like the bot's estimate.
 * Returns null while the ball is parked (serve hold) or not over this slime's phone on its team's side.
 */
export function contactEta(
  court: Court,
  me: { id: string; x: number; y: number },
  ball: { x: number; y: number; vx: number; vy: number },
  g = 450,
  slimeR = 12,
  ballR = 9,
): { t: number; bx: number } | null {
  const rect = court.rects.find((r) => r.playerId === me.id);
  if (!rect) return null;
  if (ball.vx === 0 && ball.vy === 0) return null;
  const dir = rect.team === 0 ? 1 : -1;
  const hitY = me.y - (slimeR + ballR) * 0.8;
  const dy = hitY - ball.y;
  const t = dy > 0 ? Math.min(2, (-ball.vy + Math.sqrt(ball.vy * ball.vy + 2 * g * dy)) / g) : 0;
  const bx = ball.x + ball.vx * t;
  const mine = bx > rect.x - 14 && bx < rect.x + rect.w + 14 && dir * (bx - court.netX) < 0;
  return mine ? { t, bx } : null;
}
