import { controlSlotAt, type Track } from '@mobop/chase-sim';
import { at, runSamples, stats } from './chase.js';
import type { RecSample } from './chase-bot.js';
import type { ChaseTrackLike } from './phone.js';

/** Pure analysis of the per-frame recordings (support/chase-brain.ts). All distances in mm, ticks are the fractional shown chase tick. */

const toTrack = (t: ChaseTrackLike): Track => t as unknown as Track;
const wrap = (t: ChaseTrackLike, x: number): number => ((x % t.length) + t.length) % t.length;

/** Margin of the ghost art around its anchor (client chase-view GHOST_DRAW_MARGIN_MM). */
export const GHOST_MARGIN_MM = 7;

/** drawXOnRect of the client (wrapped x and one loop to either side), restated here as the oracle. */
export function expectedDrawX(t: ChaseTrackLike, rect: { x: number; w: number }, x: number, margin = GHOST_MARGIN_MM): number | null {
  const l = t.length;
  const w = wrap(t, x);
  for (const c of [w, w - l, w + l]) if (c + margin > rect.x && c - margin < rect.x + rect.w) return c;
  return null;
}

export interface Continuity {
  frames: number;
  /** Largest |dx - speed * dtick / 60| between two consecutive drawn frames (mm). 0 = perfectly smooth. */
  maxResidualMm: number;
  p99ResidualMm: number;
  /** Largest x step between two consecutive frames (mm) and the ticks it took. */
  maxStepMm: number;
  maxStepTicks: number;
  /** Frames where x went backwards. */
  backwards: number;
  /** Frames whose residual exceeds 0.5 mm (a visible hitch: 0.5 mm is about 3 px). */
  hitches: number;
}

/** Smoothness of the unwrapped ghost x as drawn by one phone. */
export function continuity(samples: readonly RecSample[]): Continuity {
  const rs = runSamples(samples);
  const resid: number[] = [];
  let maxStep = 0;
  let maxStepTicks = 0;
  let backwards = 0;
  let hitches = 0;
  for (let i = 1; i < rs.length; i++) {
    const a = rs[i - 1]!;
    const b = rs[i]!;
    const dt = b.tick - a.tick;
    const dx = b.x - a.x;
    if (dx < -0.001) backwards++;
    resid.push(Math.abs(dx - ((a.sp + b.sp) / 2) * (dt / 60)));
    if (resid[resid.length - 1]! > 0.5) hitches++;
    if (dx > maxStep) {
      maxStep = dx;
      maxStepTicks = dt;
    }
  }
  const s = stats(resid);
  const sorted = [...resid].sort((p, q) => p - q);
  return {
    frames: rs.length,
    maxResidualMm: s?.max ?? 0,
    p99ResidualMm: sorted[Math.floor(sorted.length * 0.99)] ?? 0,
    maxStepMm: maxStep,
    maxStepTicks,
    backwards,
    hitches,
  };
}

export interface PairDiff {
  compared: number;
  xMax: number;
  xP99: number;
  yMax: number;
  yP99: number;
  distMax: number;
  speedMax: number;
  obstacleIdMismatch: number;
  obstacleXMismatch: number;
  obstacleChecks: number;
  activeMismatch: number;
}

/** Compares phone B with phone A at A's frame ticks (B interpolated to the same tick). */
export function comparePhones(a: readonly RecSample[], b: readonly RecSample[]): PairDiff {
  const ra = runSamples(a);
  const rb = runSamples(b);
  const dx: number[] = [];
  const dy: number[] = [];
  let distMax = 0;
  let speedMax = 0;
  let idMis = 0;
  let xMis = 0;
  let checks = 0;
  let actMis = 0;
  for (const s of ra) {
    const bx = at(rb, s.tick, (q) => q.x);
    if (bx === null) continue;
    // B's neighbours must be close in ticks, or the linear interpolation says little
    let lo = 0;
    let hi = rb.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (rb[mid]!.tick <= s.tick) lo = mid;
      else hi = mid;
    }
    const near = rb[lo]!;
    const next = rb[hi]!;
    if (next.tick - near.tick > 4) continue;
    dx.push(Math.abs(bx - s.x));
    const by = at(rb, s.tick, (q) => q.y);
    if (by !== null) dy.push(Math.abs(by - s.y));
    distMax = Math.max(distMax, Math.abs((at(rb, s.tick, (q) => q.d) ?? s.d) - s.d));
    speedMax = Math.max(speedMax, Math.abs((at(rb, s.tick, (q) => q.sp) ?? s.sp) - s.sp));
    const ref = Math.abs(s.tick - near.tick) <= Math.abs(s.tick - next.tick) ? near : next;
    if (Math.abs(ref.tick - s.tick) <= 1.5) {
      const inRange = (o: [number, string, number], f: RecSample) => o[2] > f.x - 30 && o[2] < f.x + 90;
      const A = new Map(s.obs.filter((o) => inRange(o, s)).map((o) => [o[0], o[2]] as const));
      const B = new Map(ref.obs.filter((o) => inRange(o, ref)).map((o) => [o[0], o[2]] as const));
      checks++;
      for (const [id, x] of A) {
        if (!B.has(id)) {
          // an obstacle that sits right at the window edge can legitimately fall out of B's window (B's ghost is a little behind or ahead)
          if (x > s.x - 28 && x < s.x + 88) idMis++;
        } else if (Math.abs(B.get(id)! - x) > 1e-6) xMis++;
      }
      for (const [id, x] of B) if (!A.has(id) && x > ref.x - 28 && x < ref.x + 88) idMis++;
    }
    if (Math.abs(ref.tick - s.tick) <= 0.5 && ref.a !== s.a) actMis++;
  }
  const p99 = (v: number[]) => [...v].sort((p, q) => p - q)[Math.floor(v.length * 0.99)] ?? 0;
  return {
    compared: dx.length,
    xMax: Math.max(0, ...dx),
    xP99: p99(dx),
    yMax: Math.max(0, ...dy),
    yP99: p99(dy),
    distMax,
    speedMax,
    obstacleIdMismatch: idMis,
    obstacleXMismatch: xMis,
    obstacleChecks: checks,
    activeMismatch: actMis,
  };
}

export interface DrawCheck {
  samples: number;
  visibleMismatch: number;
  xMismatch: number;
  maxDrawnDxResidual: number;
}

/** The drawn ghost of one phone against the oracle drawXOnRect applied to the frame it was drawn from. */
export function drawnVsFrame(samples: readonly RecSample[], track: ChaseTrackLike): DrawCheck {
  let n = 0;
  let vis = 0;
  let xm = 0;
  let maxRes = 0;
  let prev: { x: number; dx: number } | null = null;
  for (const s of runSamples(samples)) {
    if (!s.dr || s.slot === null) continue;
    const rect = track.rects[s.slot]!;
    const exp = expectedDrawX(track, rect, s.x);
    n++;
    if ((exp !== null) !== s.dr.v) vis++;
    else if (exp !== null && Math.abs(exp - s.dr.x) > 0.05) xm++;
    if (s.dr.v) {
      if (prev) maxRes = Math.max(maxRes, Math.abs(s.dr.x - prev.dx - (s.x - prev.x)));
      prev = { x: s.x, dx: s.dr.x };
    } else prev = null;
  }
  return { samples: n, visibleMismatch: vis, xMismatch: xm, maxDrawnDxResidual: maxRes };
}

export interface SeamCrossing {
  /** Seam between slot `from` and `to` (to = 0 for the loop seam). */
  from: number;
  to: number;
  loop: number;
  tick: number;
  /** Phones that drew the ghost at the middle of the gap (nearest frame within 1.5 ticks). */
  drewFrom: boolean | null;
  drewTo: boolean | null;
  /** Largest unwrapped x residual in the 12 ticks around the crossing (mm). */
  residualMm: number;
}

export interface SeamReport {
  crossings: SeamCrossing[];
  /** Ticks (sampled at every integer tick of phone 0) at which NO phone with a frame near that tick drew the ghost. */
  vanished: number;
  checkedTicks: number;
  loops: number;
}

/** Walks the unwrapped x of the reference phone and checks every seam crossing (including the loop seam). */
export function seams(bySlot: readonly (readonly RecSample[])[], track: ChaseTrackLike): SeamReport {
  const n = track.rects.length;
  const ref = runSamples(bySlot[0]!);
  const crossings: SeamCrossing[] = [];
  const nearest = (rs: readonly RecSample[], tick: number): RecSample | null => {
    let lo = 0;
    let hi = rs.length - 1;
    if (hi < 0) return null;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (rs[mid]!.tick <= tick) lo = mid;
      else hi = mid;
    }
    const c = Math.abs(rs[lo]!.tick - tick) <= Math.abs(rs[hi]!.tick - tick) ? rs[lo]! : rs[hi]!;
    return Math.abs(c.tick - tick) <= 1.5 ? c : null;
  };
  const rsBySlot = bySlot.map((s) => runSamples(s));
  const xStart = ref[0]!.x;
  const xEnd = ref[ref.length - 1]!.x;
  const loops = Math.floor((xEnd - xStart) / track.length);
  const firstLoop = Math.floor(xStart / track.length);
  const lastLoop = Math.floor(xEnd / track.length);
  for (let L = firstLoop; L <= lastLoop; L++) {
    for (let i = 0; i < n; i++) {
      const r = track.rects[i]!;
      const midGap = L * track.length + r.x + r.w + track.gapMm / 2;
      if (midGap < xStart + 6 || midGap > xEnd - 6) continue;
      const tick = tickAtUnwrappedX(ref, midGap);
      if (tick === null) continue;
      const to = (i + 1) % n;
      // the frame of each phone whose ghost x is closest to the middle of the gap (within 3 mm): the ghost art reaches 7 mm
      // around its anchor, so at the middle of an 8 mm gap both neighbours must draw it
      const byX = (rs: readonly RecSample[]): RecSample | null => {
        let best: RecSample | null = null;
        for (const s of rs) if (Math.abs(s.x - midGap) <= 3 && (!best || Math.abs(s.x - midGap) < Math.abs(best.x - midGap))) best = s;
        return best;
      };
      const sFrom = byX(rsBySlot[i]!);
      const sTo = byX(rsBySlot[to]!);
      let res = 0;
      for (const s of ref) if (Math.abs(s.tick - tick) <= 12) {
        const j = ref.indexOf(s);
        if (j > 0) res = Math.max(res, Math.abs(s.x - ref[j - 1]!.x - ((s.sp + ref[j - 1]!.sp) / 2) * ((s.tick - ref[j - 1]!.tick) / 60)));
      }
      crossings.push({ from: i, to, loop: L, tick, drewFrom: sFrom?.dr ? sFrom.dr.v : null, drewTo: sTo?.dr ? sTo.dr.v : null, residualMm: res });
    }
  }
  // every tick of the reference: someone draws the ghost
  let vanished = 0;
  let checked = 0;
  for (let T = Math.ceil(ref[0]!.tick); T < ref[ref.length - 1]!.tick; T++) {
    const vs = rsBySlot.map((rs) => nearest(rs, T));
    if (vs.some((v) => v === null || !v.dr)) continue; // a phone has no frame near this tick: cannot say
    checked++;
    if (!vs.some((v) => v!.dr!.v)) vanished++;
  }
  return { crossings, vanished, checkedTicks: checked, loops };
}

function tickAtUnwrappedX(rs: readonly RecSample[], x: number): number | null {
  for (let i = 1; i < rs.length; i++) {
    const a = rs[i - 1]!;
    const b = rs[i]!;
    if (a.x <= x && b.x >= x) return b.x > a.x ? a.tick + ((x - a.x) / (b.x - a.x)) * (b.tick - a.tick) : a.tick;
  }
  return null;
}

export interface ActiveReport {
  /** Frames where the active slot the frame names differs from where the ghost is (+-4 ticks of motion). */
  slotWrong: number;
  slotChecked: number;
  handoffs: { from: number; to: number; tick: number; xAtTickMinusMidGapMm: number }[];
  handoffOrderWrong: number;
  /** Matched ticks (outside +-9 ticks of a handoff) where the number of phones with the active badge is not exactly 1. */
  hudNotOne: number;
  hudChecked: number;
  nextUpWrong: number;
  glowWrong: number;
  edgeWrong: number;
  /** Ticks from a handoff event until the new active phone shows its badge / the old one hides it: median, max. */
  badgeOnLag: { n: number; median: number; max: number } | null;
  badgeOffLag: { n: number; median: number; max: number } | null;
}

/** Active / next-up logic against the geometry of the track and the handoff events. */
export function activeChecks(bySlot: readonly (readonly RecSample[])[], track: ChaseTrackLike, handoffs: readonly { tick: number; from: number; to: number }[]): ActiveReport {
  const n = track.rects.length;
  const t = toTrack(track);
  const ref = runSamples(bySlot[0]!);
  let slotWrong = 0;
  let slotChecked = 0;
  for (const s of ref) {
    const eps = (s.sp / 60) * 4;
    const set = new Set([controlSlotAt(t, s.x - eps), controlSlotAt(t, s.x), controlSlotAt(t, s.x + eps)]);
    slotChecked++;
    if (!set.has(s.a)) slotWrong++;
  }
  const hs: ActiveReport['handoffs'] = [];
  let orderWrong = 0;
  for (const h of handoffs) {
    const x = at(ref, h.tick, (q) => q.x);
    if (x === null) continue;
    const toRect = track.rects[h.to]!;
    const mid = h.to === 0 ? track.length - track.gapMm / 2 : toRect.x - track.gapMm / 2;
    const w = wrap(track, x);
    let d = w - mid;
    if (d > track.length / 2) d -= track.length;
    if (d < -track.length / 2) d += track.length;
    hs.push({ from: h.from, to: h.to, tick: h.tick, xAtTickMinusMidGapMm: d });
    if (h.to !== (h.from + 1) % n) orderWrong++;
  }
  // the HUD polls the drawn frame every 100 ms and React renders after that: allow it 20 ticks around a handoff
  const near = (tick: number) => handoffs.some((h) => Math.abs(h.tick - tick) <= 20);
  let notOne = 0;
  let checked = 0;
  let nextWrong = 0;
  let glowWrong = 0;
  let edgeWrong = 0;
  const per = bySlot.map((s) => runSamples(s));
  const pick = (rs: readonly RecSample[], tick: number): RecSample | null => {
    let lo = 0;
    let hi = rs.length - 1;
    if (hi < 0) return null;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (rs[mid]!.tick <= tick) lo = mid;
      else hi = mid;
    }
    const c = Math.abs(rs[lo]!.tick - tick) <= Math.abs(rs[hi]!.tick - tick) ? rs[lo]! : rs[hi]!;
    return Math.abs(c.tick - tick) <= 2 ? c : null;
  };
  for (let T = Math.ceil(ref[0]!.tick) + 12; T < ref[ref.length - 1]!.tick; T += 2) {
    if (near(T)) continue;
    const ss = per.map((rs) => pick(rs, T));
    if (ss.some((s) => s === null)) continue;
    checked++;
    const activeCount = ss.filter((s) => s!.hud.active).length;
    if (activeCount !== 1) notOne++;
    const a = ss[0]!.a;
    for (const [slot, s] of ss.entries()) {
      const wantNext = n > 1 && slot === (a + 1) % n;
      if (s!.hud.next !== wantNext) nextWrong++;
      if (s!.hud.glow !== s!.hud.active) glowWrong++;
      if (s!.hud.edge !== s!.hud.next) edgeWrong++;
    }
  }
  const lagOf = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    return s.length ? { n: s.length, median: s[(s.length - 1) >> 1]!, max: s[s.length - 1]! } : null;
  };
  const on: number[] = [];
  const off: number[] = [];
  for (const h of handoffs) {
    const toS = per[h.to]?.find((s) => s.tick >= h.tick && s.hud.active);
    const fromS = per[h.from]?.find((s) => s.tick >= h.tick && !s.hud.active);
    if (toS && toS.tick - h.tick < 60) on.push(toS.tick - h.tick);
    if (fromS && fromS.tick - h.tick < 60) off.push(fromS.tick - h.tick);
  }
  return { slotWrong, slotChecked, handoffs: hs, handoffOrderWrong: orderWrong, hudNotOne: notOne, hudChecked: checked, nextUpWrong: nextWrong, glowWrong, edgeWrong, badgeOnLag: lagOf(on), badgeOffLag: lagOf(off) };
}

export interface HudDistanceReport {
  checked: number;
  mismatches: number;
  /** How many ticks older than the drawn frame the HUD digits were (own phone): median / p95 / max. */
  lagTicks: { median: number; p95: number; max: number } | null;
  worst: { slot: number; digits: string; tick: number } | null;
}

/** The HUD distance text of every phone against the distance of that tick (cross-phone, allowing the 100 ms HUD poll). */
export function hudDistance(bySlot: readonly (readonly RecSample[])[]): HudDistanceReport {
  const per = bySlot.map((s) => runSamples(s));
  let checked = 0;
  let mis = 0;
  let worst: HudDistanceReport['worst'] = null;
  const lags: number[] = [];
  for (const [slot, rs] of per.entries()) {
    for (const s of rs) {
      if (s.hud.digits === null || s.hud.digits === '') continue;
      const shown = Number(s.hud.digits);
      if (!Number.isFinite(shown)) continue;
      // The HUD polls the drawn frame at 10 Hz, so its digits come from a frame up to ~8 ticks older than this one.
      // Every phone (this one included) must have had that many whole metres at one of those ticks.
      for (const [k, other] of per.entries()) {
        checked++;
        let ok = false;
        for (let dt = -1; dt <= 20 && !ok; dt += 0.5) {
          const d = at(other, s.tick - dt, (q) => q.d);
          if (d !== null && Math.floor(d / 10) === shown) {
            ok = true;
            if (k === slot) lags.push(dt);
          }
        }
        if (!ok) {
          mis++;
          worst ??= { slot, digits: s.hud.digits, tick: s.tick };
        }
        void k;
      }
    }
  }
  const sorted = [...lags].sort((a, b) => a - b);
  return {
    checked,
    mismatches: mis,
    lagTicks: sorted.length ? { median: sorted[(sorted.length - 1) >> 1]!, p95: sorted[Math.floor(sorted.length * 0.95)]!, max: sorted[sorted.length - 1]! } : null,
    worst,
  };
}
