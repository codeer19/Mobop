import type { Page } from '@playwright/test';
import { sleep, type Court, type Frame, type Phone } from './phone.js';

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
}

type TraceWindow = { __trace?: (number | string)[][]; __traceOn?: boolean; __raf?: number; __t0?: number; __mobop?: { frame(): Frame | null } };

/**
 * Starts recording `__mobop.frame()` every 8 ms (the data a phone renders). Software-rendered headless Chromium only reaches
 * 7-12 animation frames per second with several phones open, so sampling on rAF would be far too coarse; the rAF count is
 * kept separately as the render frame rate.
 */
export async function startTrace(phone: Phone): Promise<void> {
  await phone.page.evaluate(() => {
    const w = window as unknown as TraceWindow;
    const rows: (number | string)[][] = [];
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
      if (f && (!last || last[1] !== f.tick)) rows.push([performance.timeOrigin + performance.now(), f.tick, f.ball.x, f.ball.y, f.ball.vx, f.ball.vy, f.paused ? 1 : 0, f.phase]);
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
  return res.rows.map((r) => ({ t: r[0] as number, tick: r[1] as number, x: r[2] as number, y: r[3] as number, vx: r[4] as number, vy: r[5] as number, paused: r[6] === 1, phase: r[7] as string }));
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

/** Ball position of trace `b` at tick `tick`, linearly interpolated, or null outside its range. */
function ballAtTick(b: readonly Sample[], tick: number): { x: number; y: number } | null {
  for (let i = 1; i < b.length; i++) {
    const p = b[i - 1]!;
    const q = b[i]!;
    if (tick >= p.tick && tick <= q.tick && q.tick > p.tick) {
      const k = (tick - p.tick) / (q.tick - p.tick);
      return { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k };
    }
  }
  return null;
}

/** Largest disagreement (mm) between two phones about where the ball was at the same sim tick. */
export function crossPhoneAgreement(a: readonly Sample[], b: readonly Sample[]): { compared: number; maxDiffMm: number } {
  let max = 0;
  let n = 0;
  for (const s of a) {
    const other = ballAtTick(b, s.tick);
    if (!other) continue;
    n++;
    max = Math.max(max, Math.hypot(s.x - other.x, s.y - other.y));
  }
  return { compared: n, maxDiffMm: max };
}

export interface LimeBlob {
  count: number;
  /** Centroid in CSS px of the screenshot, or null if no lime pixels. */
  cx: number | null;
  cy: number | null;
}

/** Counts Bloop-lime pixels (lime-300/500/700 family) in a PNG screenshot and returns their centroid in CSS px. */
export async function limeBlob(page: Page, png: Buffer, dpr = 2): Promise<LimeBlob> {
  const b64 = png.toString('base64');
  return page.evaluate(
    async ([data, scale]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data as string}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      let sx = 0;
      let sy = 0;
      for (let i = 0; i < px.length; i += 4) {
        const r = px[i]!;
        const gr = px[i + 1]!;
        const b = px[i + 2]!;
        // Any of Bloop's three lime tones (lime-300 / 500 / 700): green clearly above blue and red.
        if (gr >= 150 && gr - b >= 70 && gr - r >= 20 && r <= 235) {
          const p = i / 4;
          sx += p % c.width;
          sy += Math.floor(p / c.width);
          n++;
        }
      }
      const k = scale as number;
      return { count: n, cx: n ? sx / n / k : null, cy: n ? sy / n / k : null };
    },
    [b64, dpr] as const,
  );
}

/** Where a world point lands on a phone's screen (CSS px), using the game camera rule (uniform scale, floor at the bottom). */
export function worldToScreen(rect: { x: number; y: number; w: number; h: number }, vw: number, vh: number, x: number, y: number): { x: number; y: number } {
  const scale = vw / rect.w;
  const viewY = rect.y + rect.h - vh / scale;
  return { x: (x - rect.x) * scale, y: (y - viewY) * scale };
}

export interface DriveResult {
  /** Index in `phones` of the phone that hit. */
  hitter: number;
  hitAt: number;
  /** The frame of the receiving net-side phone when the ball was rendered past the net. */
  crossFrame: Frame;
  hitCount: number;
}

/**
 * Plays the ball over the net with one gentle flick from whichever phone currently has the ball over its own screen.
 * Returns once the receiving net-side phone renders the ball at least `pastNetMm` beyond the net.
 */
export async function driveAcrossNet(phones: readonly Phone[], court: Court, opts: { pastNetMm?: number; timeoutMs?: number } = {}): Promise<DriveResult> {
  const pastNet = opts.pastNetMm ?? 4;
  const deadline = Date.now() + (opts.timeoutMs ?? 30_000);
  const hits: { phone: number; at: number }[] = [];
  const rectOf = new Map<string, number>();
  const ids = await Promise.all(phones.map((p) => p.playerId()));
  ids.forEach((id, i) => rectOf.set(id, i));
  let flickedTeam: 0 | 1 | null = null;
  while (Date.now() < deadline) {
    const frames = await Promise.all(phones.map((p) => p.frame()));
    // Success: some phone renders the ball past the net, on the far side from the team that hit.
    if (flickedTeam !== null) {
      for (let i = 0; i < phones.length; i++) {
        const f = frames[i];
        const r = court.rects.find((q) => q.playerId === ids[i]);
        if (!f || !r || r.team === flickedTeam) continue;
        const beyond = flickedTeam === 0 ? f.ball.x - court.netX : court.netX - f.ball.x;
        const nearNet = flickedTeam === 0 ? court.rects.find((q) => q.team === 1) : [...court.rects].reverse().find((q) => q.team === 0);
        if (beyond >= pastNet && nearNet && r.playerId === nearNet.playerId) {
          const h = hits[0]!;
          return { hitter: h.phone, hitAt: h.at, crossFrame: f, hitCount: hits.length };
        }
      }
    }
    const crossed = phones[0]!.simEvents().some((e) => e.ev.type === 'cross');
    if (!crossed && (hits.length === 0 || Date.now() - hits[hits.length - 1]!.at > 1500)) {
      for (let i = 0; i < phones.length; i++) {
        const f = frames[i];
        const r = court.rects.find((q) => q.playerId === ids[i]);
        if (!f || !r || f.phase !== 'rally' || f.paused) continue;
        const inside = f.ball.x > r.x + 5 && f.ball.x < r.x + r.w - 5;
        // Hit a falling ball while it is still well above net height. The server ball is ~100 ms (25-30 mm) ahead of the rendered one,
        // so the window is shifted up; with the minimum lift (220 mm/s) Bloop then peaks on screen and clears the net.
        if (!inside || f.ball.vy <= 0 || f.ball.y > court.netTopY - 40 || f.ball.y < court.netTopY - 62) continue;
        if (f.touches.team === r.team && f.touches.count >= 2) continue;
        const dir = r.team === 0 ? 1 : -1;
        await phones[i]!.flickAtBall(dir * 400, -550);
        flickedTeam = r.team;
        hits.push({ phone: i, at: Date.now() });
        break;
      }
    }
    await sleep(20);
  }
  const last = await Promise.all(phones.map((p) => p.frame()));
  const evs = phones[0]!.simEvents().map((e) => `${e.tick}:${e.ev.type}`);
  throw new Error(`driveAcrossNet: the ball never crossed the net. flicks=${hits.length} lastFrames=${JSON.stringify(last)} events=${evs.join(',')} netTopY=${court.netTopY}`);
}

/** True if a ball of radius  mm centred at (x, y) overlaps the phone's screen. */
export function ballOnScreen(rect: { x: number; y: number; w: number; h: number }, vw: number, vh: number, x: number, y: number, r = 8): boolean {
  const scale = vw / rect.w;
  const c = worldToScreen(rect, vw, vh, x, y);
  return c.x + r * scale > 0 && c.x - r * scale < vw && c.y + r * scale > 0 && c.y - r * scale < vh;
}
