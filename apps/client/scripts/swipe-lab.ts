// Swipe lab: what a human-like finger swipe does to a slime with the CURRENT gesture + sim code.
// Feeds minimum-jerk finger swipes at 120 Hz through gesture.ts SwipeTracker (exactly like court-scene),
// then the sim's own applySwipe + slimeSubstep on a standing slime. Offline, deterministic.
// Run: npx tsx apps/client/scripts/swipe-lab.ts
import { applySwipe, buildCourt, slimeSubstep, PLAYER_RADIUS_MM, type SimEvent } from '@mobop/sim';
import { SwipeTracker, type PointerSample } from '../src/game/gesture.js';
import type { Camera } from '../src/game/camera.js';

const scale = 390 / 70; // CSS px per mm on a 70 mm wide phone
const cam = { scale, viewX: 0, viewY: 0 } as unknown as Camera;
// A wide coral side (4 phones) so the free slide / flight distance is measured without hitting the net wall.
const court = buildCourt([
  { playerId: 'a', team: 0, widthMm: 70, heightMm: 150 },
  { playerId: 'b', team: 0, widthMm: 70, heightMm: 150 },
  { playerId: 'c', team: 0, widthMm: 70, heightMm: 150 },
  { playerId: 'd', team: 0, widthMm: 70, heightMm: 150 },
  { playerId: 'e', team: 1, widthMm: 70, heightMm: 150 },
]);
const X0 = 20;

/** Minimum-jerk finger path: L mm in T ms at `deg` above horizontal (rightward), sampled at hz. */
function finger(L: number, T: number, deg: number, hz: number): PointerSample[] {
  const a = (deg * Math.PI) / 180;
  const out: PointerSample[] = [];
  const x0 = 100;
  const y0 = 600;
  for (let t = 0; t <= T + 1e-9; t += 1000 / hz) {
    const k = t / T;
    const s = L * (10 * k ** 3 - 15 * k ** 4 + 6 * k ** 5) * scale;
    out.push({ x: x0 + Math.cos(a) * s, y: y0 - Math.sin(a) * s, t });
  }
  // the pointerup is exactly at T (the 120 Hz grid may stop a few ms early)
  if (out[out.length - 1]!.t < T) out.push({ x: x0 + Math.cos(a) * L * scale, y: y0 - Math.sin(a) * L * scale, t: T });
  return out;
}

export interface LabRow {
  name: string;
  deg: number;
  sentAtMs: number;
  sentSpeed: number;
  sentDeg: number;
  power: number;
  launchVx: number;
  launchVy: number;
  launchDeg: number;
  dx: number;
  height: number;
  settleS: number;
}

export function runSwipe(L: number, T: number, deg: number): Omit<LabRow, 'name'> | null {
  const tr = new SwipeTracker();
  const s = finger(L, T, deg, 120);
  tr.down(s[0]!);
  let g = null;
  let sentAt = -1;
  for (let i = 1; i < s.length - 1 && !g; i++) {
    g = tr.move(s[i]!, cam);
    if (g) sentAt = s[i]!.t;
  }
  if (!g) {
    g = tr.up(s[s.length - 1]!, cam);
    sentAt = T;
  }
  if (!g) return null;
  const p = { id: 'a', team: 0 as const, x: X0, y: court.floorY - PLAYER_RADIUS_MM, vx: 0, vy: 0, onGround: true, airBoostsLeft: 1, facing: 1 as -1 | 1 };
  const r = applySwipe(p, g.vx, g.vy)!;
  const v0 = { vx: p.vx, vy: p.vy };
  const ev: SimEvent[] = [];
  let maxH = 0;
  let settle = -1;
  for (let i = 0; i < 240; i++) {
    for (let k = 0; k < 4; k++) {
      slimeSubstep(court, p, 1 / 240, ev);
      maxH = Math.max(maxH, court.floorY - PLAYER_RADIUS_MM - p.y);
    }
    if (settle < 0 && p.onGround && p.vx === 0) settle = (i + 1) / 60;
  }
  return {
    deg,
    sentAtMs: sentAt,
    sentSpeed: Math.hypot(g.vx, g.vy),
    sentDeg: (Math.atan2(-g.vy, g.vx) * 180) / Math.PI,
    power: r.power,
    launchVx: v0.vx,
    launchVy: v0.vy,
    launchDeg: (Math.atan2(-v0.vy, v0.vx) * 180) / Math.PI,
    dx: p.x - X0,
    height: maxH,
    settleS: settle,
  };
}

export const SWIPES = [
  { name: 'gentle 20mm/150ms', L: 20, T: 150 },
  { name: 'medium 25mm/110ms', L: 25, T: 110 },
  { name: 'brisk 30mm/80ms', L: 30, T: 80 },
  { name: 'long 40mm/150ms', L: 40, T: 150 },
] as const;
export const ANGLES = [0, 15, 30, 45, 60, 90] as const;

function main(): void {
  const f = (n: number, d = 0) => n.toFixed(d);
  console.log('| swipe | angle | sent at | sent speed (angle) | power | launch v (angle) | moved dx | jump height | settled |');
  console.log('|---|---|---|---|---|---|---|---|---|');
  for (const sw of SWIPES) {
    for (const deg of ANGLES) {
      const r = runSwipe(sw.L, sw.T, deg);
      if (!r) {
        console.log(`| ${sw.name} | ${deg} deg | no swipe |`);
        continue;
      }
      console.log(
        `| ${sw.name} | ${deg} deg | ${f(r.sentAtMs)} ms | ${f(r.sentSpeed)} mm/s (${f(r.sentDeg)} deg) | ${f(r.power, 2)} | ` +
          `(${f(r.launchVx)}, ${f(-r.launchVy)}) ${f(r.launchDeg)} deg | ${f(r.dx, 1)} mm | ${f(r.height, 1)} mm | ${r.settleS < 0 ? '>4' : f(r.settleS, 2)} s |`,
      );
    }
  }
}

main();
