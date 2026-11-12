import type { Phone } from './phone.js';
import { R, type BashRoom, type BashSnapLike } from './bash.js';

/** Column indexes of RecRow.cars[i]. */
export const C = { X: 0, Y: 1, VX: 2, VY: 3, ANG: 4, ST: 5, LIVES: 6, PROT: 7, KOS: 8 } as const;
export const STATE = ['drive', 'falling', 'respawning', 'out'] as const;

/** One animation frame of one phone: the interpolated frame (all cars, arena.rects order) and what the scene drew. */
export interface RecRow {
  /** Date.now() on the page (all phones share one machine clock). */
  w: number;
  /** Fractional bash tick of the interpolated frame. */
  tick: number;
  ph: string;
  pa: boolean;
  clock: number;
  line: number[];
  /** [x, y, vx, vy, angle, stateCode, lives, protected, kos] per car. */
  cars: number[][];
  /** [playerId, x, y, visible] per drawn car, or null while no scene is mounted. */
  dr: (string | number)[][] | null;
}
export interface Rec {
  rows: RecRow[];
  ids: string[];
}

const RECORDER = `(() => {
  if (window.__bashRec) return;
  const rec = { rows: [], on: true, ids: [] };
  const code = { drive: 0, falling: 1, respawning: 2, out: 3 };
  function loop() {
    if (!rec.on) return;
    const h = window.__mobopBash;
    const f = h && h.frame();
    if (f) {
      if (!rec.ids.length) rec.ids = f.cars.map((c) => c.playerId);
      const d = h.drawn();
      rec.rows.push({
        w: Date.now(), tick: f.tick, ph: f.phase, pa: f.paused, clock: f.clockTicks,
        line: [f.line.x0, f.line.y0, f.line.x1, f.line.y1, f.line.r],
        cars: f.cars.map((c) => [c.x, c.y, c.vx, c.vy, c.angle, code[c.state], c.lives, c.protected ? 1 : 0, c.kos]),
        dr: d ? d.cars.map((c) => [c.playerId, c.x, c.y, c.visible ? 1 : 0]) : null,
      });
    }
    requestAnimationFrame(loop);
  }
  window.__bashRec = rec;
  requestAnimationFrame(loop);
})()`;

type RecWin = { __bashRec?: { rows: RecRow[]; on: boolean; ids: string[] } };

export async function startBashRec(p: Phone): Promise<void> {
  await p.page.evaluate(RECORDER);
}

/** Stops the recorder and returns (and clears) what it saw. */
export async function stopBashRec(p: Phone): Promise<Rec> {
  return p.page.evaluate(() => {
    const w = window as unknown as RecWin;
    const r = w.__bashRec;
    if (!r) return { rows: [], ids: [] };
    r.on = false;
    delete w.__bashRec;
    return { rows: r.rows, ids: r.ids };
  });
}

export async function startAll(b: BashRoom): Promise<void> {
  await Promise.all(b.phones.map(startBashRec));
}
export async function stopAll(b: BashRoom): Promise<Rec[]> {
  return Promise.all(b.phones.map(stopBashRec));
}

// ------------------------------------------------------------------ analysis

export interface Stat {
  n: number;
  min: number;
  p50: number;
  p99: number;
  max: number;
}
export function stat(xs: readonly number[]): Stat | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const q = (f: number) => s[Math.min(s.length - 1, Math.floor(f * (s.length - 1) + 0.5))]!;
  return { n: s.length, min: s[0]!, p50: q(0.5), p99: q(0.99), max: s[s.length - 1]! };
}

/** Rows with a strictly increasing tick (a corrected snapshot can step the tick back). */
export function ascending(rows: readonly RecRow[]): RecRow[] {
  const out: RecRow[] = [];
  for (const r of rows) {
    const last = out[out.length - 1];
    if (last && r.tick <= last.tick) continue;
    out.push(r);
  }
  return out;
}

/** Linear interpolation of car `i` column `col` at tick `t` between the two rows around it; null outside, or when the car changed state between them. */
export function carAt(rows: readonly RecRow[], i: number, col: number, t: number): number | null {
  let lo = 0;
  let hi = rows.length - 1;
  if (hi < 1 || t < rows[0]!.tick || t > rows[hi]!.tick) return null;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (rows[mid]!.tick <= t) lo = mid;
    else hi = mid;
  }
  const a = rows[lo]!.cars[i]!;
  const b = rows[hi]!.cars[i]!;
  if (a[C.ST] !== b[C.ST]) return null;
  const ta = rows[lo]!.tick;
  const tb = rows[hi]!.tick;
  if (tb === ta) return a[col]!;
  return a[col]! + (b[col]! - a[col]!) * ((t - ta) / (tb - ta));
}

export interface Jump {
  /** Largest frame-to-frame displacement beyond what the speed allows (mm): jump - (v_a + v_b)/2 * dt. */
  maxResidualMm: number;
  p99ResidualMm: number;
  maxStepMm: number;
  maxStepTicks: number;
  /** Pairs skipped because the car changed state (fall / respawn). */
  skippedStateChange: number;
  pairs: number;
  /** Pairs whose displacement exceeds what MAX_SPEED (360 mm/s) allows over the elapsed ticks, plus 2 mm. */
  impossible: number;
  worst: { tick: number; car: number; stepMm: number; dtTicks: number } | null;
}

/** Teleport check on the interpolated frames of one phone: consecutive rows, same car, same state. */
/**
 * Ticks at which each car's velocity changed by a swipe or a collision (from drive and bump events), so the
 * "step = speed x dt" check can leave out the frame intervals that contain one.
 */
export function kickTicks(events: readonly { tick: number; ev: { type: string; playerId?: string; a?: string; b?: string } }[], ids: readonly string[]): number[][] {
  return ids.map((id) => events.filter((e) => (e.ev.type === 'drive' && e.ev.playerId === id) || (e.ev.type === 'bump' && (e.ev.a === id || e.ev.b === id))).map((e) => e.tick));
}
const kickedIn = (kicks: readonly number[][] | undefined, car: number, t0: number, t1: number): boolean => !!kicks?.[car]?.some((t) => t >= t0 - 1 && t <= t1 + 1);

export function jumps(rows: readonly RecRow[], only?: number, kicks?: readonly number[][]): Jump {
  const rs = ascending(rows);
  const residuals: number[] = [];
  let maxStep = 0;
  let maxStepTicks = 0;
  let skipped = 0;
  let impossible = 0;
  let worst: Jump['worst'] = null;
  let worstRes = -Infinity;
  for (let k = 1; k < rs.length; k++) {
    const a = rs[k - 1]!;
    const b = rs[k]!;
    const dt = b.tick - a.tick;
    for (let i = 0; i < b.cars.length; i++) {
      if (only !== undefined && only !== i) continue;
      const ca = a.cars[i]!;
      const cb = b.cars[i]!;
      if (ca[C.ST] !== cb[C.ST]) {
        skipped++;
        continue;
      }
      if (cb[C.ST] !== 0 && cb[C.ST] !== 1) continue; // respawning / out are not on the floor
      if (kickedIn(kicks, i, a.tick, b.tick)) {
        skipped++;
        continue;
      }
      const step = Math.hypot(cb[C.X]! - ca[C.X]!, cb[C.Y]! - ca[C.Y]!);
      const vAvg = (Math.hypot(ca[C.VX]!, ca[C.VY]!) + Math.hypot(cb[C.VX]!, cb[C.VY]!)) / 2;
      const res = step - (vAvg * dt) / 60;
      residuals.push(res);
      if (step > 360 * (dt / 60) + 2) impossible++;
      if (step > maxStep) {
        maxStep = step;
        maxStepTicks = dt;
      }
      if (res > worstRes) {
        worstRes = res;
        worst = { tick: b.tick, car: i, stepMm: step, dtTicks: dt };
      }
    }
  }
  const st = stat(residuals);
  return { maxResidualMm: st?.max ?? 0, p99ResidualMm: st?.p99 ?? 0, maxStepMm: maxStep, maxStepTicks, skippedStateChange: skipped, pairs: residuals.length, impossible, worst };
}

/** The same teleport check on what the scene DREW (rows[].dr), for every car or one. Respawn frames (visibility gaps) are skipped. */
export function drawnJumps(rows: readonly RecRow[], ids: readonly string[], only?: number, except?: number, kicks?: readonly number[][]): { pairs: number; maxStepMm: number; maxResidualMm: number; impossible: number } {
  const rs = ascending(rows).filter((r) => r.dr);
  let pairs = 0;
  let maxStep = 0;
  let maxRes = 0;
  let impossible = 0;
  for (let k = 1; k < rs.length; k++) {
    const a = rs[k - 1]!;
    const b = rs[k]!;
    const dt = b.tick - a.tick;
    ids.forEach((id, i) => {
      if (only !== undefined && only !== i) return;
      if (except !== undefined && except === i) return;
      if (a.cars[i]![C.ST] !== 0 || b.cars[i]![C.ST] !== 0) return;
      if (kickedIn(kicks, i, a.tick, b.tick)) return;
      const da = a.dr!.find((d) => d[0] === id);
      const db = b.dr!.find((d) => d[0] === id);
      if (!da || !db || !da[3] || !db[3]) return;
      const step = Math.hypot((db[1] as number) - (da[1] as number), (db[2] as number) - (da[2] as number));
      const vAvg = (Math.hypot(a.cars[i]![C.VX]!, a.cars[i]![C.VY]!) + Math.hypot(b.cars[i]![C.VX]!, b.cars[i]![C.VY]!)) / 2;
      pairs++;
      maxStep = Math.max(maxStep, step);
      maxRes = Math.max(maxRes, step - (vAvg * dt) / 60);
      if (step > 360 * (dt / 60) + 2) impossible++;
    });
  }
  return { pairs, maxStepMm: maxStep, maxResidualMm: maxRes, impossible };
}

export interface Sync {
  compared: number;
  /** |x| and |y| differences of the same car at the same tick between two phones (mm). */
  posP99: number;
  posMax: number;
  livesMismatch: number;
  stateMismatch: number;
  /** Wall-clock offset between the two phones' displayed ticks (ms): tick_B(w) - tick_A(w) at A's sample times. */
  clockOffsetMs: Stat | null;
}

/** Compares phone A's rows with phone B's interpolated at A's ticks (frames as drawn, no prediction). */
export function comparePhones(a: readonly RecRow[], b: readonly RecRow[], kicks?: readonly number[][]): Sync {
  const ra = ascending(a);
  const rb = ascending(b);
  const diffs: number[] = [];
  let livesMismatch = 0;
  let stateMismatch = 0;
  let compared = 0;
  // change ticks of lives / state per car in either series (compared with a +-4 tick guard)
  const changes = (rows: readonly RecRow[], n: number): number[][] => {
    const out: number[][] = Array.from({ length: n }, () => []);
    for (let k = 1; k < rows.length; k++) {
      for (let i = 0; i < n; i++) {
        const p = rows[k - 1]!.cars[i]!;
        const q = rows[k]!.cars[i]!;
        if (p[C.LIVES] !== q[C.LIVES] || p[C.ST] !== q[C.ST]) out[i]!.push(rows[k]!.tick);
      }
    }
    return out;
  };
  const n = ra[0]?.cars.length ?? 0;
  const chA = changes(ra, n);
  const chB = changes(rb, n);
  for (const row of ra) {
    if (row.ph === 'countdown') continue;
    if (!rb.length || row.tick < rb[0]!.tick || row.tick > rb[rb.length - 1]!.tick) continue;
    compared++;
    for (let i = 0; i < n; i++) {
      const nearChange = [...chA[i]!, ...chB[i]!].some((t) => Math.abs(t - row.tick) <= 4);
      const bx = carAt(rb, i, C.X, row.tick);
      const by = carAt(rb, i, C.Y, row.tick);
      // phone B's position is a straight-line blend of its two nearest samples; a swipe or hit between them bends the path
      const kinked = kickedIn(kicks, i, row.tick - 6, row.tick + 6);
      if (bx !== null && by !== null && !kinked) diffs.push(Math.max(Math.abs(bx - row.cars[i]![C.X]!), Math.abs(by - row.cars[i]![C.Y]!)));
      if (nearChange) continue;
      const bl = carAt(rb, i, C.LIVES, row.tick);
      if (bl !== null && Math.abs(bl - row.cars[i]![C.LIVES]!) > 1e-9) livesMismatch++;
      const bs = carAt(rb, i, C.ST, row.tick);
      if (bs !== null && Math.abs(bs - row.cars[i]![C.ST]!) > 1e-9) stateMismatch++;
    }
  }
  // displayed-tick offset in ms at the wall times of A's samples
  const offs: number[] = [];
  for (const row of ra) {
    if (row.ph === 'countdown') continue;
    let lo = 0;
    let hi = rb.length - 1;
    if (hi < 1 || row.w < rb[0]!.w || row.w > rb[hi]!.w) continue;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (rb[mid]!.w <= row.w) lo = mid;
      else hi = mid;
    }
    const x = rb[lo]!;
    const y = rb[hi]!;
    const tb = y.w === x.w ? x.tick : x.tick + (y.tick - x.tick) * ((row.w - x.w) / (y.w - x.w));
    offs.push(((tb - row.tick) * 1000) / 60);
  }
  const ds = stat(diffs);
  return { compared, posP99: ds?.p99 ?? 0, posMax: ds?.max ?? 0, livesMismatch, stateMismatch, clockOffsetMs: stat(offs.map(Math.abs)) };
}

// ------------------------------------------------------------------ server-snapshot analysis

export interface Overlap {
  samples: number;
  /** Smallest centre distance between two driving, unprotected cars (mm); Infinity if never two. */
  minDist: number;
  /** Snapshots with a pair closer than 2R - tol. */
  violations: number;
  worst: { tick: number; a: number; b: number; dist: number } | null;
}

/** No-overlap invariant on authoritative snapshots (both cars driving and unprotected: protected cars are not collidable). */
export function overlap(s: readonly BashSnapLike[], tol = 0.35): Overlap {
  let minDist = Infinity;
  let violations = 0;
  let samples = 0;
  let worst: Overlap['worst'] = null;
  for (const snap of s) {
    for (let i = 0; i < snap.cars.length; i++) {
      for (let j = i + 1; j < snap.cars.length; j++) {
        const a = snap.cars[i]!;
        const c = snap.cars[j]!;
        if (a.state !== 'drive' || c.state !== 'drive' || a.protected || c.protected) continue;
        samples++;
        const d = Math.hypot(a.x - c.x, a.y - c.y);
        if (d < minDist) {
          minDist = d;
          worst = { tick: snap.tick, a: i, b: j, dist: d };
        }
        if (d < 2 * R - tol) violations++;
      }
    }
  }
  return { samples, minDist, violations, worst };
}

/** Same invariant on the interpolated frames a phone drew. */
export function overlapFrames(rows: readonly RecRow[], tol = 1.0): Overlap {
  let minDist = Infinity;
  let violations = 0;
  let samples = 0;
  let worst: Overlap['worst'] = null;
  for (const r of ascending(rows)) {
    for (let i = 0; i < r.cars.length; i++) {
      for (let j = i + 1; j < r.cars.length; j++) {
        const a = r.cars[i]!;
        const c = r.cars[j]!;
        if (a[C.ST] !== 0 || c[C.ST] !== 0 || a[C.PROT] || c[C.PROT]) continue;
        samples++;
        const d = Math.hypot(a[C.X]! - c[C.X]!, a[C.Y]! - c[C.Y]!);
        if (d < minDist) {
          minDist = d;
          worst = { tick: r.tick, a: i, b: j, dist: d };
        }
        if (d < 2 * R - tol) violations++;
      }
    }
  }
  return { samples, minDist, violations, worst };
}

/** The snapshot nearest to `tick` (at or before when `before`, else at or after). */
export function snapAt(s: readonly BashSnapLike[], tick: number, before: boolean): BashSnapLike | null {
  if (before) {
    for (let i = s.length - 1; i >= 0; i--) if (s[i]!.tick <= tick) return s[i]!;
    return null;
  }
  return s.find((x) => x.tick >= tick) ?? null;
}
