import type { Page } from '@playwright/test';
import type { Court, Frame, Phone } from './phone.js';

/** One rAF sample of the interpolated frame a phone renders. t is epoch ms. */
export interface Sample {
  t: number;
  tick: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  paused: boolean;
  phase: string;
  /** Every slime as rendered at the same moment (x, y), in court.rects order. */
  slimes: { x: number; y: number }[];
}

type TraceWindow = { __trace?: (number | string | number[])[][]; __traceOn?: boolean; __raf?: number; __t0?: number; __mobop?: { frame(): Frame | null } };

/**
 * Starts recording `__mobop.frame()` every 8 ms (the data a phone renders). Software-rendered headless Chromium only reaches
 * 7-12 animation frames per second with several phones open, so sampling on rAF would be far too coarse; the rAF count is
 * kept separately as the render frame rate.
 */
export async function startTrace(phone: Phone): Promise<void> {
  await phone.page.evaluate(() => {
    const w = window as unknown as TraceWindow;
    const rows: (number | string | number[])[][] = [];
    w.__trace = rows;
    w.__traceOn = true;
    w.__raf = 0;
    w.__t0 = performance.now();
    const timer = window.setInterval(() => {
      if (!w.__traceOn) {
        window.clearInterval(timer);
        return;
      }
      const f = w.__mobop?.frame();
      const last = rows[rows.length - 1];
      if (f && (!last || last[1] !== f.tick)) rows.push([performance.timeOrigin + performance.now(), f.tick, f.ball.x, f.ball.y, f.ball.vx, f.ball.vy, f.paused ? 1 : 0, f.phase, f.players.flatMap((p) => [p.x, p.y])]);
    }, 8);
    const loop = (): void => {
      if (!w.__traceOn) return;
      w.__raf = (w.__raf ?? 0) + 1;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
}

/** Stops the trace. `renderFps` is the page's animation-frame rate while it ran. */
export async function stopTrace(phone: Phone): Promise<Sample[]> {
  const res = await phone.page.evaluate(() => {
    const w = window as unknown as TraceWindow;
    w.__traceOn = false;
    return { rows: w.__trace ?? [], fps: (w.__raf ?? 0) / ((performance.now() - (w.__t0 ?? 0)) / 1000) };
  });
  phone.renderFps = res.fps;
  return res.rows.map((r) => ({ t: r[0] as number, tick: r[1] as number, x: r[2] as number, y: r[3] as number, vx: r[4] as number, vy: r[5] as number, paused: r[6] === 1, phase: r[7] as string, slimes: pairsOf(r[8] as number[]) }));
}
function pairsOf(flat: number[]): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push({ x: flat[i]!, y: flat[i + 1]! });
  return out;
}

export interface Continuity {
  samples: number;
  /** Consecutive-sample pairs that were evaluated (inside the window and the rally). */
  pairs: number;
  /** Mean sampling rate, Hz. */
  rateHz: number;
  /** Largest plain distance between two consecutive samples, mm (includes real motion). */
  maxStepMm: number;
  /** Largest deviation from the motion the ball's own velocity predicts, mm: a "jump" in the sense of R3.3. */
  maxJumpMm: number;
  /** Where the largest jump happened, for diagnosis. */
  worst: { tick: number; phase: string; a: Sample; b: Sample } | null;
  /** Largest tick gap between consecutive distinct samples. */
  maxTickGap: number;
}

/** Optionally restricted to steps inside onlyTicks. Compares each step with the displacement expected from the average of its two velocities. */
export function continuity(s: readonly Sample[], onlyTicks?: [number, number]): Continuity {
  let maxStep = 0;
  let maxJump = 0;
  let maxGap = 0;
  let pairs = 0;
  let worst: Continuity['worst'] = null;
  for (let i = 1; i < s.length; i++) {
    const a = s[i - 1]!;
    const b = s[i]!;
    // Only steps inside a rally: serve resets, point resets and pauses legitimately move the ball in one step.
    if (onlyTicks && (a.tick < onlyTicks[0] || b.tick > onlyTicks[1])) continue;
    if (b.tick <= a.tick || a.paused || b.paused || a.phase !== 'rally' || b.phase !== 'rally') continue;
    pairs++;
    const dt = (b.tick - a.tick) / 60;
    maxGap = Math.max(maxGap, b.tick - a.tick);
    maxStep = Math.max(maxStep, Math.hypot(b.x - a.x, b.y - a.y));
    const ex = a.x + ((a.vx + b.vx) / 2) * dt;
    const ey = a.y + ((a.vy + b.vy) / 2) * dt;
    const jump = Math.hypot(b.x - ex, b.y - ey);
    if (jump > maxJump) worst = { tick: b.tick, phase: b.phase, a, b };
    maxJump = Math.max(maxJump, jump);
  }
  const span = s.length > 1 ? (s[s.length - 1]!.t - s[0]!.t) / 1000 : 0;
  return { samples: s.length, pairs, rateHz: span > 0 ? s.length / span : 0, maxStepMm: maxStep, maxJumpMm: maxJump, worst, maxTickGap: maxGap };
}

/** Ball position of trace `b` at tick `tick` and the tick gap of the two samples it was interpolated from. */
function ballAtTickGap(b: readonly Sample[], tick: number): { x: number; y: number; gap: number; from: number; to: number } | null {
  for (let i = 1; i < b.length; i++) {
    const p = b[i - 1]!;
    const q = b[i]!;
    if (tick >= p.tick && tick <= q.tick && q.tick > p.tick) {
      const k = (tick - p.tick) / (q.tick - p.tick);
      return { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k, gap: q.tick - p.tick, from: p.tick, to: q.tick };
    }
  }
  return null;
}

/**
 * A sim event at tick c shows up in the rendered ball from about c - 3 (snapshots arrive every 2 ticks and the renderer blends the velocity of the two
 * snapshots around the sample) to c + 1. Pairs of samples whose span comes within this slack of an event are not continuity evidence.
 */
export const CONTACT_SLACK_TICKS = 3;

export interface Agreement {
  compared: number;
  maxDiffMm: number;
  /** The worst comparison: tick, the two positions, the sample gap on the other phone and what was near the ball. */
  worst: { tick: number; ax: number; ay: number; bx: number; by: number; gapTicks: number; slimeMm: number; netMm: number } | null;
}

/**
 * Largest disagreement (mm) between two phones about where the ball was at the same sim tick. Ticks within 3 of a contact event
 * are skipped. `court` is optional; when given, comparisons where the ball is within a slime's reach or the net body's reach
 * (a silent, un-evented contact is possible: bumps slower than 60 mm/s emit no event) are skipped as well and counted in `skippedNearContact`.
 */
export function crossPhoneAgreement(a: readonly Sample[], b: readonly Sample[], contactTicks: readonly number[] = [], court?: Court): Agreement & { skippedNearContact: number; maxDiffNearContactMm: number } {
  let max = 0;
  let maxNear = 0;
  let n = 0;
  let skipped = 0;
  let worst: Agreement['worst'] = null;
  for (const s of a) {
    // a contact between the two samples around this tick makes linear interpolation wrong, not the phones
    if (contactTicks.some((t) => Math.abs(t - s.tick) <= 3)) continue;
    const other = ballAtTickGap(b, s.tick);
    if (!other) continue;
    // the other phone's sample pair around this tick must not straddle a contact either (linear interpolation across it is wrong)
    if (contactTicks.some((t) => t >= other.from - CONTACT_SLACK_TICKS && t <= other.to + CONTACT_SLACK_TICKS)) continue;
    const diff = Math.hypot(s.x - other.x, s.y - other.y);
    const slimeMm = nearestSlimeMm(s);
    const netMm = court ? netGapMm(court, s) : Infinity;
    if (court && (slimeMm < PLAYER_REACH_MM || netMm < NET_REACH_MM)) {
      skipped++;
      maxNear = Math.max(maxNear, diff);
      continue;
    }
    n++;
    if (diff > max) worst = { tick: s.tick, ax: s.x, ay: s.y, bx: other.x, by: other.y, gapTicks: other.gap, slimeMm: Number(slimeMm.toFixed(1)), netMm: Number(netMm.toFixed(1)) };
    max = Math.max(max, diff);
  }
  return { compared: n, maxDiffMm: max, worst, skippedNearContact: skipped, maxDiffNearContactMm: maxNear };
}

/** Ball centre this close to a slime centre (slime radius 8 + ball radius 9 + 3 mm): a soft bump may have happened without an event. */
export const PLAYER_REACH_MM = 20;
/** Ball surface this close to the net body: a soft net bounce may have happened without an event. */
export const NET_REACH_MM = 12;
export interface DiskStats {
  /** Pixels inside the disk (screenshot pixels). */
  total: number;
  /** Bloop-lime pixels (lime-300 / 500 / 700 family: green clearly above blue and red). */
  lime: number;
  /** Volleyball panel colours: cream, sunny yellow, grape purple, and the ink outline. */
  cream: number;
  yellow: number;
  purple: number;
  ink: number;
}

/**
 * Colour census of a disk in a PNG screenshot. (cx, cy, r) are CSS px of the page; `dpr` is the screenshot scale.
 * Used to check that the ball drawn at a known position is the volleyball (cream / yellow / purple / ink) and not lime Bloop.
 */
export async function diskStats(page: Page, png: Buffer, cx: number, cy: number, r: number, dpr: number): Promise<DiskStats> {
  const b64 = png.toString('base64');
  return page.evaluate(
    async ([data, x0, y0, rr, scale]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data as string}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, c.width, c.height).data;
      const k = scale as number;
      const ox = (x0 as number) * k;
      const oy = (y0 as number) * k;
      const rad = (rr as number) * k;
      const out = { total: 0, lime: 0, cream: 0, yellow: 0, purple: 0, ink: 0 };
      for (let y = Math.max(0, Math.floor(oy - rad)); y < Math.min(c.height, Math.ceil(oy + rad)); y++) {
        for (let x = Math.max(0, Math.floor(ox - rad)); x < Math.min(c.width, Math.ceil(ox + rad)); x++) {
          if ((x - ox) ** 2 + (y - oy) ** 2 > rad * rad) continue;
          const i = (y * c.width + x) * 4;
          const r8 = px[i]!;
          const g8 = px[i + 1]!;
          const b8 = px[i + 2]!;
          out.total++;
          if (g8 >= 150 && g8 - b8 >= 70 && g8 - r8 >= 20 && r8 <= 235) out.lime++;
          else if (r8 >= 225 && g8 >= 200 && b8 >= 160 && r8 - b8 <= 75) out.cream++;
          else if (r8 >= 215 && g8 >= 145 && g8 <= 232 && b8 <= 140) out.yellow++;
          else if (b8 >= 150 && r8 <= 145 && g8 <= 100) out.purple++;
          else if (r8 <= 70 && g8 <= 50 && b8 <= 100) out.ink++;
        }
      }
      return out;
    },
    [b64, cx, cy, r, dpr] as const,
  );
}
/** Where a world point lands on a phone's screen (CSS px), using the game camera rule (uniform scale, floor at the bottom). */
export function worldToScreen(rect: { x: number; y: number; w: number; h: number }, vw: number, vh: number, x: number, y: number): { x: number; y: number } {
  const scale = vw / rect.w;
  const viewY = rect.y + rect.h - vh / scale;
  return { x: (x - rect.x) * scale, y: (y - viewY) * scale };
}

export interface SeamStats {
  /** Seam between rect i and rect i+1. */
  seam: number;
  /** Same team on both sides ("teammates") or the net. */
  kind: 'teammates' | 'net';
  /** Consecutive-sample pairs near the seam that had no contact between them. */
  pairs: number;
  /** Times the rendered ball went from one side of the seam centre to the other (left to right / right to left). */
  right: number;
  left: number;
  maxJumpMm: number;
  /** Pairs left out because the ball was within reach of a slime or the net body (an un-evented soft contact is possible). */
  skippedNearContact: number;
  /** Largest jump among those left-out pairs (reported, not asserted). */
  maxJumpNearContactMm: number;
  worst: { tickA: number; tickB: number; xa: number; xb: number; slimeMmA: number; slimeMmB: number; netMmA: number; netMmB: number } | null;
}

/**
 * Continuity of the rendered ball near each seam between two phones (R3.3: no jump above 4 mm). A pair of consecutive samples
 * counts when it is a rally pair within (gap / 2 + 20 mm) of the seam and no ball contact (hit, bump, wall, net, floor,
 * point, serve) happened between them; the jump is the deviation from the motion the ball's own velocity predicts.
 */
export function seamContinuity(samples: readonly Sample[], court: Court, contactTicks: readonly number[], skipNearContact = false): SeamStats[] {
  const out: SeamStats[] = [];
  for (let i = 0; i + 1 < court.rects.length; i++) {
    const a0 = court.rects[i]!;
    const b0 = court.rects[i + 1]!;
    const centre = (a0.x + a0.w + b0.x) / 2;
    const near = court.gapMm / 2 + 20;
    const st: SeamStats = { seam: i, kind: a0.team === b0.team ? 'teammates' : 'net', pairs: 0, right: 0, left: 0, maxJumpMm: 0, skippedNearContact: 0, maxJumpNearContactMm: 0, worst: null };
    for (let k = 1; k < samples.length; k++) {
      const a = samples[k - 1]!;
      const b = samples[k]!;
      if (b.tick <= a.tick || a.paused || b.paused || a.phase !== 'rally' || b.phase !== 'rally') continue;
      if (Math.min(Math.abs(a.x - centre), Math.abs(b.x - centre)) > near && (a.x - centre) * (b.x - centre) > 0) continue;
      if (contactTicks.some((t) => t >= a.tick - CONTACT_SLACK_TICKS && t <= b.tick + CONTACT_SLACK_TICKS)) continue;
      if ((a.x - centre) * (b.x - centre) < 0) {
        if (a.x < centre) st.right++;
        else st.left++;
      }
      const dt = (b.tick - a.tick) / 60;
      const jump = Math.hypot(b.x - (a.x + ((a.vx + b.vx) / 2) * dt), b.y - (a.y + ((a.vy + b.vy) / 2) * dt));
      if (skipNearContact && (Math.min(nearestSlimeMm(a), nearestSlimeMm(b)) < PLAYER_REACH_MM || Math.min(netGapMm(court, a), netGapMm(court, b)) < NET_REACH_MM)) {
        st.skippedNearContact++;
        st.maxJumpNearContactMm = Math.max(st.maxJumpNearContactMm, jump);
        continue;
      }
      st.pairs++;
      if (jump > st.maxJumpMm) {
        st.maxJumpMm = jump;
        st.worst = { tickA: a.tick, tickB: b.tick, xa: a.x, xb: b.x, slimeMmA: Number(nearestSlimeMm(a).toFixed(1)), slimeMmB: Number(nearestSlimeMm(b).toFixed(1)), netMmA: Number(netGapMm(court, a).toFixed(1)), netMmB: Number(netGapMm(court, b).toFixed(1)) };
      }
    }
    out.push(st);
  }
  return out;
}

/** Distance (mm) between the ball centre and the nearest slime centre of a sample. */
export function nearestSlimeMm(s: Sample): number {
  return s.slimes.reduce((m, p) => Math.min(m, Math.hypot(p.x - s.x, p.y - s.y)), Infinity);
}

/** Distance (mm) from the ball centre to the net body (a capsule from the net top to the floor). */
export function netGapMm(court: Court, s: Sample): number {
  const qy = Math.min(Math.max(s.y, court.netTopY), court.floorY);
  return Math.hypot(s.x - court.netX, s.y - qy) - court.netHalfWidth;
}

/** Ticks of every sim event that changes the ball's velocity or position outside the integrator. */
export function contactTicksOf(events: readonly { tick: number; ev: { type: string } }[]): number[] {
  const kinds = new Set(['hit', 'bump', 'wall', 'net', 'floor', 'point', 'serve', 'matchEnd']);
  return events.filter((e) => kinds.has(e.ev.type)).map((e) => e.tick);
}
/** True if a ball of radius 
 mm centred at (x, y) overlaps the phone's screen. */
export function ballOnScreen(rect: { x: number; y: number; w: number; h: number }, vw: number, vh: number, x: number, y: number, r = 8): boolean {
  const scale = vw / rect.w;
  const c = worldToScreen(rect, vw, vh, x, y);
  return c.x + r * scale > 0 && c.x - r * scale < vw && c.y + r * scale > 0 && c.y - r * scale < vh;
}




